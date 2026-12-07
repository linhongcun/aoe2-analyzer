/**
 * 沙盘竞技场策略专属按需圣物数据加载 Hook（issue 1989）。
 * 仅在竞技场展开态动态 import('../../../data/relicIncome')，保持沙盘首页、通用陆图、
 * A/B 对照与阿拉伯策略对圣物分包零请求，同时守住全站唯一 assets/relicIncome-*.js。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { validRelicIncomeData, type RelicIncomeData } from '../../../domain/relicIncome';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';

type BuildRelicLoadStatus = 'loading' | 'ready' | 'error';

interface BuildRelicLoadState {
  readonly data: RelicIncomeData | null;
  readonly status: BuildRelicLoadStatus;
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => void;
}

let cachedRelicData: RelicIncomeData | null = null;

export function useBuildRelicData(enabled = true): BuildRelicLoadState {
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
    import('../../../data/relicIncome')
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

  const status: BuildRelicLoadStatus = state.data ? 'ready' : state.error ? 'error' : 'loading';
  return { ...state, status, retry };
}
