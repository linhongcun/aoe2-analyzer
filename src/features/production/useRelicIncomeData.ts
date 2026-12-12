import { useCallback, useEffect, useRef, useState } from 'react';
import { civs } from '../../data';
import type { RelicIncomeData } from '../../domain/relicIncome';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';

export type RelicIncomeStatus = 'idle' | 'loading' | 'retrying' | 'ready' | 'error';

export interface RelicIncomeLoadState {
  data: RelicIncomeData | null;
  status: RelicIncomeStatus;
  loading: boolean;
  error: boolean;
  retry: () => void;
}

type RelicState = { data: RelicIncomeData | null; status: RelicIncomeStatus };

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

/** 浏览器分包网络错误通常带有实际 URL；记住它可在首败后绕开失败模块缓存，确保用户重试发出真实请求。 */
function relicModuleUrlFromError(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = message.match(/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i);
  if (!match) return null;
  try {
    return new URL(match[0]).href;
  } catch {
    return null;
  }
}

function relicModuleUrlFromPerformance(): string | null {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return null;
  const entries = performance.getEntriesByType('resource');
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const url = relicModuleUrlFromError(entries[index]?.name ?? '');
    if (url) return url;
  }
  return null;
}

/** 仅在面板展开或供给启用后动态加载圣物固定数据；收起不取消已发起请求，响应只按请求序号入账。 */
export function useRelicIncomeData(active: boolean): RelicIncomeLoadState {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RelicState>({ data: null, status: 'idle' });
  const stateRef = useRef(state);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const inflightAttemptRef = useRef<number | null>(null);
  const moduleUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const commit = useCallback((requestId: number, next: RelicState) => {
    if (!mountedRef.current || requestRef.current !== requestId) return;
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!active) return;
    const current = stateRef.current;
    if (current.status === 'ready' || current.status === 'error') return;
    if (inflightAttemptRef.current === attempt) return;

    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    inflightAttemptRef.current = attempt;
    const manual = attempt > 0;
    commit(requestId, { data: null, status: manual ? 'retrying' : 'loading' });

    const loadModule = (): Promise<typeof import('../../data/relicIncome')> => {
      const base = manual ? moduleUrlRef.current : null;
      if (base) {
        try {
          const retryUrl = new URL(base, window.location.href);
          const sameRelicAsset =
            retryUrl.origin === window.location.origin && /\/(?:assets\/relicIncome-[^/]+\.js|src\/data\/relicIncome\.ts)$/.test(retryUrl.pathname);
          if (sameRelicAsset) {
            retryUrl.search = '';
            retryUrl.hash = '';
            retryUrl.searchParams.set('relic-retry', `${attempt}-${requestId}`);
            return import(/* @vite-ignore */ retryUrl.href) as Promise<typeof import('../../data/relicIncome')>;
          }
        } catch {
          /* 回退普通分包重试。 */
        }
      }
      return import('../../data/relicIncome');
    };

    loadModule()
      .then((module) => {
        if (typeof module.RELIC_INCOME_MODULE_URL === 'string') moduleUrlRef.current = module.RELIC_INCOME_MODULE_URL;
        const data = module.RELIC_INCOME_RAW;
        if (!isValidRelicSnapshot(data)) throw new Error('Invalid relic income data');
        if (requestRef.current === requestId) inflightAttemptRef.current = null;
        commit(requestId, { data, status: 'ready' });
      })
      .catch((error: unknown) => {
        const failedModuleUrl = relicModuleUrlFromPerformance() ?? relicModuleUrlFromError(error);
        if (failedModuleUrl && !moduleUrlRef.current) moduleUrlRef.current = failedModuleUrl;
        handleDynamicImportError(
          error,
          () => {
            if (requestRef.current === requestId) inflightAttemptRef.current = null;
            commit(requestId, { data: null, status: 'error' });
          },
          {
            manual,
            shouldProceed: () => mountedRef.current && requestRef.current === requestId,
          },
        );
      });
  }, [active, attempt, commit]);

  const retry = useCallback(() => {
    const current = stateRef.current;
    if (current.status === 'ready' || current.status === 'loading' || current.status === 'retrying') return;
    requestRef.current += 1;
    inflightAttemptRef.current = null;
    const next: RelicState = { data: null, status: 'retrying' };
    stateRef.current = next;
    setState(next);
    setAttempt((value) => value + 1);
  }, []);

  return {
    data: state.data,
    status: state.status,
    loading: state.status === 'loading' || state.status === 'retrying',
    error: state.status === 'error',
    retry,
  };
}
