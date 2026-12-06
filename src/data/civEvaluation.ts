/**
 * Issue 1563 / Issue 1564: On-demand per-slice lazy loader for all 6 land evaluation snapshots.
 * Uses ?url + fetch() + lightweight entry guard (full JSON Schema is enforced at build time by
 * npm run content:check -- --strict) so #/compare never bundles trees/effects/eco/garrison_general
 * or the evaluation JSON payloads into JS chunks.
 */
import { useEffect, useState } from 'react';
import evalA2FullUrl from '../../data/game/civ_evaluation_a2_full.json?url';
import evalA2NoneUrl from '../../data/game/civ_evaluation_a2_none.json?url';
import evalA3FullUrl from '../../data/game/civ_evaluation_a3_full.json?url';
import evalA3NoneUrl from '../../data/game/civ_evaluation_a3_none.json?url';
import evalA4NoneUrl from '../../data/game/civ_evaluation_a4_none.json?url';
import evalA4FullUrl from '../../data/game/civ_evaluation.json?url';
import { DEFAULT_LAND_SLICE, landSliceKey, type CivEvaluationData, type EvalAge, type GoldState, type LandEvalSliceKey } from '../domain/civEvaluationTypes';

const SLICE_URLS: Readonly<Record<LandEvalSliceKey, string>> = {
  a4_full: evalA4FullUrl,
  a4_none: evalA4NoneUrl,
  a3_full: evalA3FullUrl,
  a3_none: evalA3NoneUrl,
  a2_full: evalA2FullUrl,
  a2_none: evalA2NoneUrl,
};

function assertCivEvaluationPayload(value: unknown, expected: { age: EvalAge; goldState: GoldState }): CivEvaluationData {
  const v = value as {
    schemaVersion?: unknown;
    meta?: { slice?: { age?: unknown; goldState?: unknown; theater?: unknown } };
    axes?: unknown;
    civs?: unknown;
  } | null;
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    v.schemaVersion !== 1 ||
    !v.meta ||
    typeof v.meta !== 'object' ||
    v.meta.slice?.age !== expected.age ||
    v.meta.slice?.goldState !== expected.goldState ||
    v.meta.slice?.theater !== 'land' ||
    !Array.isArray(v.axes) ||
    !v.civs ||
    typeof v.civs !== 'object' ||
    Array.isArray(v.civs)
  ) {
    throw new Error('数据校验失败（客观能力评估数据）：切片结构或 schemaVersion 无效');
  }
  return v as CivEvaluationData;
}

const pending = new Map<LandEvalSliceKey, Promise<CivEvaluationData>>();
const resolved = new Map<LandEvalSliceKey, CivEvaluationData>();

/** Targeted cache invalidation for a single slice (prevents retry from evicting unrelated cached slices). */
export function clearCivEvaluationSlice(key: LandEvalSliceKey): void {
  pending.delete(key);
  resolved.delete(key);
}

/** Fetches and validates one precomputed land evaluation slice; failed requests are never cached. */
export function loadCivEvaluation(reload?: boolean): Promise<CivEvaluationData>;
export function loadCivEvaluation(slice: { age: EvalAge; goldState: GoldState }, reload?: boolean): Promise<CivEvaluationData>;
export function loadCivEvaluation(
  sliceOrReload: boolean | { age: EvalAge; goldState: GoldState } = DEFAULT_LAND_SLICE,
  reload = false,
): Promise<CivEvaluationData> {
  const isBool = typeof sliceOrReload === 'boolean';
  const slice = isBool ? DEFAULT_LAND_SLICE : sliceOrReload;
  const forceReload = isBool ? sliceOrReload : reload;
  const key = landSliceKey(slice.age, slice.goldState);

  if (forceReload) {
    pending.delete(key);
    resolved.delete(key);
  } else {
    const cached = resolved.get(key);
    if (cached) return Promise.resolve(cached);
    const inflight = pending.get(key);
    if (inflight) return inflight;
  }

  const request = fetch(SLICE_URLS[key])
    .then(async (response) => {
      if (!response.ok) throw new Error('客观能力评估数据读取失败');
      const parsed = assertCivEvaluationPayload(await response.json(), slice);
      if (pending.get(key) === request) {
        pending.delete(key);
        resolved.set(key, parsed);
      }
      return parsed;
    })
    .catch((error: unknown) => {
      if (pending.get(key) === request) pending.delete(key);
      throw error;
    });
  pending.set(key, request);
  return request;
}

export interface CivEvaluationState {
  data: CivEvaluationData | null;
  error: boolean;
  retry: () => void;
}

function isEvaluationData(v: unknown): v is CivEvaluationData {
  return !!v && typeof v === 'object' && 'schemaVersion' in v && 'civs' in v;
}

export function useCivEvaluation(initialData?: CivEvaluationData): CivEvaluationState;
export function useCivEvaluation(slice: { age: EvalAge; goldState: GoldState; enabled?: boolean }, initialData?: CivEvaluationData): CivEvaluationState;
export function useCivEvaluation(
  sliceOrInitial?: CivEvaluationData | { age: EvalAge; goldState: GoldState; enabled?: boolean },
  initialDataArg?: CivEvaluationData,
): CivEvaluationState {
  const initialData = isEvaluationData(sliceOrInitial) ? sliceOrInitial : initialDataArg;
  const age: EvalAge = !isEvaluationData(sliceOrInitial) && sliceOrInitial ? sliceOrInitial.age : DEFAULT_LAND_SLICE.age;
  const goldState: GoldState = !isEvaluationData(sliceOrInitial) && sliceOrInitial ? sliceOrInitial.goldState : DEFAULT_LAND_SLICE.goldState;
  const enabled = !isEvaluationData(sliceOrInitial) && sliceOrInitial && sliceOrInitial.enabled !== undefined ? sliceOrInitial.enabled : true;
  const key = landSliceKey(age, goldState);
  const matchingInitial = initialData && initialData.meta.slice.age === age && initialData.meta.slice.goldState === goldState ? initialData : undefined;

  const [trackedKey, setTrackedKey] = useState<LandEvalSliceKey>(key);
  const [state, setState] = useState<{ key: LandEvalSliceKey; data: CivEvaluationData | null; error: boolean }>(() => ({
    key,
    data: matchingInitial ?? resolved.get(key) ?? null,
    error: false,
  }));
  const [retryCounts, setRetryCounts] = useState<Partial<Record<LandEvalSliceKey, number>>>({});

  if (trackedKey !== key) {
    setTrackedKey(key);
    setState({ key, data: null, error: false });
  }

  const sliceRetryCount = retryCounts[key] ?? 0;
  const useInitial = matchingInitial && sliceRetryCount === 0 ? matchingInitial : null;

  useEffect(() => {
    if (!enabled || useInitial || resolved.has(key)) return;
    let active = true;
    // Always call reload=false; targeted invalidation happens only inside retry() for the active slice key.
    loadCivEvaluation({ age, goldState }, false).then(
      (loaded) => {
        if (active) setState({ key, data: loaded, error: false });
      },
      () => {
        if (active) setState({ key, data: null, error: true });
      },
    );
    return () => {
      active = false;
      setState((prev) => (prev.key === key && prev.error ? { key, data: null, error: false } : prev));
    };
  }, [age, enabled, goldState, key, sliceRetryCount, useInitial]);

  const cached = resolved.get(key);
  const effectiveData = useInitial ?? cached ?? (state.key === key ? state.data : null);
  const effectiveError = useInitial || cached ? false : state.key === key ? state.error : false;

  return {
    data: effectiveData,
    error: effectiveError,
    retry: () => {
      clearCivEvaluationSlice(key);
      setState({ key, data: null, error: false });
      setRetryCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    },
  };
}
