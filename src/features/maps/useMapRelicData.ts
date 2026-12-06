/**
 * 地图物理工作台按需动态加载固定圣物数据 Hook（issue 1867）。
 * 独立动态 import('../../data/relicIncome')，保持 82 张普通地图零冷载请求且不跨 feature 引用 production。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { validRelicIncomeData, type RelicIncomeData } from '../../domain/relicIncome';
import { handleDynamicImportError } from '../../shared/utils/chunkRecoveryBrowser';
import type { MapRelicLoadStatus } from './mapWorkbenchContract';

export interface MapRelicLoadState {
  readonly data: RelicIncomeData | null;
  readonly status: MapRelicLoadStatus;
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => void;
}

let cachedRelicData: RelicIncomeData | null = null;

export function useMapRelicData(enabled = true): MapRelicLoadState {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data: RelicIncomeData | null; loading: boolean; error: boolean }>(() =>
    cachedRelicData ? { data: cachedRelicData, loading: false, error: false } : { data: null, loading: enabled, error: false },
  );
  const loadedRef = useRef(Boolean(cachedRelicData));

  useEffect(() => {
    if (!enabled || loadedRef.current) return;
    let live = true;
    queueMicrotask(() => {
      if (live) setState((current) => (current.data ? current : { data: null, loading: true, error: false }));
    });
    import('../../data/relicIncome')
      .then((module) => {
        const data = module.RELIC_INCOME_RAW;
        if (!validRelicIncomeData(data)) throw new Error('Invalid relic income data');
        cachedRelicData = data;
        loadedRef.current = true;
        if (live) setState({ data, loading: false, error: false });
      })
      .catch((error: unknown) => {
        if (!live) return;
        handleDynamicImportError(
          error,
          () => {
            if (live) setState({ data: null, loading: false, error: true });
          },
          { manual: attempt > 0, shouldProceed: () => live },
        );
      });
    return () => {
      live = false;
    };
  }, [attempt, enabled]);

  const retry = useCallback(() => {
    if (!enabled || loadedRef.current) return;
    setAttempt((value) => value + 1);
  }, [enabled]);

  const status: MapRelicLoadStatus = state.data ? 'ready' : state.error ? 'error' : 'loading';
  return { ...state, status, retry };
}
