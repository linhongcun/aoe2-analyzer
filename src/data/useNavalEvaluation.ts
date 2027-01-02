/**
 * Issue 1565: Lightweight dynamic lazy-loading Hook for independent naval evaluation slices.
 * Zero static imports of civEvaluationNaval.ts (or civ-evaluation-naval.mjs), preserving 0-byte
 * cold-load impact on default land #/dashboards/civ-model.
 * Enforces all 3 naval concurrency protections:
 * 1) activeSlot = enabled ? key : null synchronously resets stale error on same-age fail->land->naval;
 * 2) WeakMap caches resolved module references only (never caches rejected chunk Promises), enabling
 *    synchronous peekNavalEvaluation() hit on in-flight naval->land->200->naval with 0 skeleton flash;
 * 3) retry() safely guards optional cachedMod?.clearNavalEvaluationSlice(key) when chunk import failed.
 */
import { useEffect, useState } from 'react';
import { navalSliceKey, type EvalAge, type NavalEvalSliceKey, type NavalEvaluationRuntimeData } from '../domain/civEvaluationTypes';
import { handleDynamicImportError } from '../shared/utils/chunkRecoveryBrowser';

export type NavalLoaderMod = typeof import('./civEvaluationNaval');

export interface NavalEvaluationState {
  data: NavalEvaluationRuntimeData | null;
  error: boolean;
  retry: () => void;
}

const resolvedMods = new WeakMap<() => Promise<NavalLoaderMod>, NavalLoaderMod>();
const defaultLoadNavalModule = (): Promise<NavalLoaderMod> => import('./civEvaluationNaval');

export function useNavalEvaluation(
  age: EvalAge,
  enabled: boolean,
  initialData?: NavalEvaluationRuntimeData,
  loadModule: () => Promise<NavalLoaderMod> = defaultLoadNavalModule,
): NavalEvaluationState {
  const key = navalSliceKey(age);
  const activeSlot: NavalEvalSliceKey | null = enabled ? key : null;
  const matchingInitial = initialData && initialData.meta.slice.age === age ? initialData : undefined;
  const loadedMod = resolvedMods.get(loadModule) ?? null;

  const [trackedSlot, setTrackedSlot] = useState<NavalEvalSliceKey | null>(activeSlot);
  const [state, setState] = useState<{ slot: NavalEvalSliceKey | null; data: NavalEvaluationRuntimeData | null; error: boolean }>(() => ({
    slot: activeSlot,
    data: enabled ? (matchingInitial ?? loadedMod?.peekNavalEvaluation(key) ?? null) : null,
    error: false,
  }));
  const [retryCounts, setRetryCounts] = useState<Partial<Record<NavalEvalSliceKey, number>>>({});

  if (trackedSlot !== activeSlot) {
    setTrackedSlot(activeSlot);
    setState({
      slot: activeSlot,
      data: enabled ? (matchingInitial ?? loadedMod?.peekNavalEvaluation(key) ?? null) : null,
      error: false,
    });
  }

  const sliceRetryCount = retryCounts[key] ?? 0;
  const useInitial = enabled && matchingInitial && sliceRetryCount === 0 ? matchingInitial : null;

  useEffect(() => {
    const existingMod = resolvedMods.get(loadModule) ?? null;
    if (!enabled || useInitial || existingMod?.peekNavalEvaluation(key)) return;
    let active = true;
    const loaderPromise = existingMod ? Promise.resolve(existingMod) : loadModule();
    loaderPromise
      .then((mod) => {
        resolvedMods.set(loadModule, mod);
        return mod.loadNavalEvaluation(age, sliceRetryCount > 0);
      })
      .then(
        (loaded) => {
          if (active) setState({ slot: key, data: loaded, error: false });
        },
        (error: unknown) => {
          if (!active) return;
          handleDynamicImportError(error, () => active && setState({ slot: key, data: null, error: true }), {
            manual: sliceRetryCount > 0,
            shouldProceed: () => active,
          });
        },
      );
    return () => {
      active = false;
      setState((prev) => (prev.slot === key && prev.error ? { slot: key, data: null, error: false } : prev));
    };
  }, [age, enabled, key, loadModule, sliceRetryCount, useInitial]);

  const cached = enabled ? (loadedMod?.peekNavalEvaluation(key) ?? null) : null;
  const effectiveData = !enabled ? null : (useInitial ?? cached ?? (state.slot === key ? state.data : null));
  const effectiveError = !enabled || useInitial || cached ? false : state.slot === key ? state.error : false;

  return {
    data: effectiveData,
    error: effectiveError,
    retry: () => {
      resolvedMods.get(loadModule)?.clearNavalEvaluationSlice(key);
      setState({ slot: activeSlot, data: null, error: false });
      setRetryCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    },
  };
}
