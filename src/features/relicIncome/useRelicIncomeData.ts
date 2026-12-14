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
type RelicModuleUrlObserver = { takeUrl: () => string | null; disconnect: () => void };

const RELIC_RESOURCES = ['Gold', 'Food', 'Wood', 'Stone'] as const;
const sessionRelicModuleUrl: { current: string | null } = { current: null };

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

function relicModuleUrlFromError(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = message.match(/https?:\/\/\S+\/(?:assets\/relicIncome-[^/\s"'()]+\.js|src\/data\/relicIncome\.ts)(?:\?[^\s"'()]*)?/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (typeof window !== 'undefined' && parsed.origin !== window.location.origin) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function relicModuleUrlFromEntries(entries: readonly PerformanceEntry[]): string | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const url = relicModuleUrlFromError(entries[index]?.name ?? '');
    if (url) return url;
  }
  return null;
}

function relicModuleUrlFromPerformance(): string | null {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return null;
  return relicModuleUrlFromEntries(performance.getEntriesByType('resource'));
}

function observeRelicModuleUrl(onUrl: (url: string) => void): RelicModuleUrlObserver | null {
  if (typeof PerformanceObserver !== 'function') return null;
  try {
    const observer = new PerformanceObserver((list) => {
      const url = relicModuleUrlFromEntries(list.getEntries());
      if (url) {
        onUrl(url);
        observer.disconnect();
      }
    });
    observer.observe({ type: 'resource' });
    return {
      takeUrl: () => (typeof observer.takeRecords === 'function' ? relicModuleUrlFromEntries(observer.takeRecords()) : null),
      disconnect: () => observer.disconnect(),
    };
  } catch {
    return null;
  }
}

export function useRelicIncomeData(active = true): RelicIncomeLoadState {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RelicState>({ data: null, status: 'idle' });
  const stateRef = useRef(state);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const inflightAttemptRef = useRef<number | null>(null);
  const moduleUrlRef = useRef<string | null>(sessionRelicModuleUrl.current);
  const observerRef = useRef<RelicModuleUrlObserver | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      observerRef.current?.disconnect();
      observerRef.current = null;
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

    if (manual && !moduleUrlRef.current) {
      const observedPendingUrl = observerRef.current?.takeUrl() ?? sessionRelicModuleUrl.current;
      if (observedPendingUrl) {
        moduleUrlRef.current = observedPendingUrl;
        sessionRelicModuleUrl.current = observedPendingUrl;
        observerRef.current?.disconnect();
        observerRef.current = null;
      }
    }
    if (!moduleUrlRef.current && !observerRef.current) {
      observerRef.current = observeRelicModuleUrl((observedUrl) => {
        if (!moduleUrlRef.current) moduleUrlRef.current = observedUrl;
        if (!sessionRelicModuleUrl.current) sessionRelicModuleUrl.current = observedUrl;
        observerRef.current = null;
      });
    }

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
        const loadedModuleUrl = typeof module.RELIC_INCOME_MODULE_URL === 'string' ? relicModuleUrlFromError(module.RELIC_INCOME_MODULE_URL) : null;
        if (loadedModuleUrl) {
          moduleUrlRef.current = loadedModuleUrl;
          sessionRelicModuleUrl.current = loadedModuleUrl;
          observerRef.current?.disconnect();
          observerRef.current = null;
        }
        const data = module.RELIC_INCOME_RAW;
        if (!isValidRelicSnapshot(data)) throw new Error('Invalid relic income data');
        if (requestRef.current === requestId) inflightAttemptRef.current = null;
        commit(requestId, { data, status: 'ready' });
      })
      .catch((error: unknown) => {
        const failedModuleUrl = observerRef.current?.takeUrl() ?? relicModuleUrlFromPerformance() ?? relicModuleUrlFromError(error);
        if (failedModuleUrl && !moduleUrlRef.current) {
          moduleUrlRef.current = failedModuleUrl;
          sessionRelicModuleUrl.current = failedModuleUrl;
        }
        if (moduleUrlRef.current) {
          observerRef.current?.disconnect();
          observerRef.current = null;
        }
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
