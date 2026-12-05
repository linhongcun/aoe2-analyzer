import { useCallback, useEffect, useRef, useState } from 'react';
import { civs } from '../../data';
import type { RelicIncomeData } from '../../domain/relicIncome';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

export interface RelicIncomeLoadState {
  data: RelicIncomeData | null;
  loading: boolean;
  error: boolean;
  retry: () => void;
}

const RELIC_RESOURCES = ['Gold', 'Food', 'Wood', 'Stone'] as const;

/** 本地结构校验（不静态引入 domain/relicIncome，确保生产页零预加载且 /assets/relicIncome-*.js 唯一对应数据分包）。 */
function isValidRelicSnapshot(value: unknown): value is RelicIncomeData {
  if (!value || typeof value !== 'object') return false;
  const d = value as RelicIncomeData;
  return Boolean(
    d.meta?.datSha256 &&
    d.meta?.datSource?.commit &&
    d.meta.engineVerifiedInPinnedBuild === false &&
    d.civs &&
    civs.every((c) => d.civs[c.en]) &&
    d.resourceIds &&
    RELIC_RESOURCES.every((r) => Number.isSafeInteger(d.resourceIds[r]) && d.resourceIds[r] >= 0 && Number.isFinite(d.baseRates?.[r]) && d.baseRates[r] >= 0) &&
    new Set(RELIC_RESOURCES.map((r) => d.resourceIds[r])).size === RELIC_RESOURCES.length &&
    ['aztecs', 'burgundians', 'grandTrunkRoad', 'atheism'].every((id) => {
      const m = d.modifiers?.[id as keyof RelicIncomeData['modifiers']];
      return m && Array.isArray(m.resources) && ['mul', 'set'].includes(m.operation) && Number.isFinite(m.value) && m.value >= 0;
    }) &&
    Array.isArray(d.lithuanians?.thresholds) &&
    d.audit &&
    Number.isSafeInteger(d.audit.unitTaskCount),
  );
}

/** 仅在面板展开或供给启用后动态加载圣物固定数据，保持冷载生产页零请求并保留唯一异步分包。 */
export function useRelicIncomeData(active: boolean): RelicIncomeLoadState {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data: RelicIncomeData | null; loading: boolean; error: boolean }>({ data: null, loading: false, error: false });
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!active || loadedRef.current) return;
    let live = true;
    queueMicrotask(() => {
      if (live) setState((current) => ({ data: current.data, loading: true, error: false }));
    });
    import('../../data/relicIncome')
      .then((module) => {
        const data = module.RELIC_INCOME_RAW;
        if (!isValidRelicSnapshot(data)) throw new Error('Invalid relic income data');
        loadedRef.current = true;
        if (live) setState({ data, loading: false, error: false });
      })
      .catch((error: unknown) => {
        if (!live) return;
        handleDynamicImportError(error, () => live && setState({ data: null, loading: false, error: true }), {
          manual: attempt > 0,
          shouldProceed: () => live,
        });
      });
    return () => {
      live = false;
    };
  }, [active, attempt]);
  const retry = useCallback(() => {
    loadedRef.current = false;
    setAttempt((value) => value + 1);
  }, []);
  return { ...state, retry };
}
