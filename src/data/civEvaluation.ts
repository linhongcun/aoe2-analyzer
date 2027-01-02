/**
 * Issue 1563 / Issue 1564: On-demand per-slice lazy loader for all 6 land evaluation snapshots,
 * plus shared generic slice-cache/validator factory reused by civEvaluationNaval.ts.
 */
import { useEffect, useState } from 'react';
import evalA2FullUrl from '../../data/game/civ_evaluation_a2_full.json?url';
import evalA2NoneUrl from '../../data/game/civ_evaluation_a2_none.json?url';
import evalA3FullUrl from '../../data/game/civ_evaluation_a3_full.json?url';
import evalA3NoneUrl from '../../data/game/civ_evaluation_a3_none.json?url';
import evalA4NoneUrl from '../../data/game/civ_evaluation_a4_none.json?url';
import evalA4FullUrl from '../../data/game/civ_evaluation.json?url';
import {
  DEFAULT_LAND_SLICE,
  landSliceKey,
  type CivEvaluationRuntimeData,
  type EvalAge,
  type EvalTheater,
  type GoldState,
  type LandEvalSliceKey,
} from '../domain/civEvaluationTypes';

export function createEvalSliceStore<K extends string, T>(cfg: { urls: Readonly<Record<K, string>>; theater: EvalTheater; label: string }) {
  const pending = new Map<K, Promise<T>>();
  const resolved = new Map<K, T>();

  const assertPayload = (value: unknown, expected: { age: EvalAge; goldState: GoldState }): T => {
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
      v.meta.slice?.theater !== cfg.theater ||
      !Array.isArray(v.axes) ||
      !v.civs ||
      typeof v.civs !== 'object' ||
      Array.isArray(v.civs)
    ) {
      throw new Error(`数据校验失败（${cfg.label}）：切片结构或 schemaVersion 无效`);
    }
    return v as T;
  };

  const clear = (key: K) => {
    pending.delete(key);
    resolved.delete(key);
  };

  const peek = (key: K): T | null => resolved.get(key) ?? null;

  const load = (key: K, expected: { age: EvalAge; goldState: GoldState }, reload = false): Promise<T> => {
    if (reload) clear(key);
    else {
      const cached = resolved.get(key);
      if (cached) return Promise.resolve(cached);
      const inflight = pending.get(key);
      if (inflight) return inflight;
    }
    const request = fetch(cfg.urls[key], reload ? { cache: 'reload' } : undefined)
      .then(async (response) => {
        if (!response.ok) throw new Error(`${cfg.label}读取失败`);
        const parsed = assertPayload(await response.json(), expected);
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
  };

  return { clear, peek, load };
}

const landStore = createEvalSliceStore<LandEvalSliceKey, CivEvaluationRuntimeData>({
  urls: { a4_full: evalA4FullUrl, a4_none: evalA4NoneUrl, a3_full: evalA3FullUrl, a3_none: evalA3NoneUrl, a2_full: evalA2FullUrl, a2_none: evalA2NoneUrl },
  theater: 'land',
  label: '客观能力评估数据',
});

export const clearCivEvaluationSlice = (key: LandEvalSliceKey): void => landStore.clear(key);

export function loadCivEvaluation(reload?: boolean): Promise<CivEvaluationRuntimeData>;
export function loadCivEvaluation(slice: { age: EvalAge; goldState: GoldState }, reload?: boolean): Promise<CivEvaluationRuntimeData>;
export function loadCivEvaluation(
  sliceOrReload: boolean | { age: EvalAge; goldState: GoldState } = DEFAULT_LAND_SLICE,
  reload = false,
): Promise<CivEvaluationRuntimeData> {
  const isBool = typeof sliceOrReload === 'boolean';
  const slice = isBool ? DEFAULT_LAND_SLICE : sliceOrReload;
  return landStore.load(landSliceKey(slice.age, slice.goldState), slice, isBool ? sliceOrReload : reload);
}

export interface CivEvaluationState {
  data: CivEvaluationRuntimeData | null;
  error: boolean;
  retry: () => void;
}

const isEvaluationData = (v: unknown): v is CivEvaluationRuntimeData => !!v && typeof v === 'object' && 'schemaVersion' in v && 'civs' in v;

export function useCivEvaluation(initialData?: CivEvaluationRuntimeData): CivEvaluationState;
export function useCivEvaluation(slice: { age: EvalAge; goldState: GoldState; enabled?: boolean }, initialData?: CivEvaluationRuntimeData): CivEvaluationState;
export function useCivEvaluation(
  sliceOrInitial?: CivEvaluationRuntimeData | { age: EvalAge; goldState: GoldState; enabled?: boolean },
  initialDataArg?: CivEvaluationRuntimeData,
): CivEvaluationState {
  const initialData = isEvaluationData(sliceOrInitial) ? sliceOrInitial : initialDataArg;
  const age: EvalAge = !isEvaluationData(sliceOrInitial) && sliceOrInitial ? sliceOrInitial.age : DEFAULT_LAND_SLICE.age;
  const goldState: GoldState = !isEvaluationData(sliceOrInitial) && sliceOrInitial ? sliceOrInitial.goldState : DEFAULT_LAND_SLICE.goldState;
  const enabled = !isEvaluationData(sliceOrInitial) && sliceOrInitial?.enabled !== undefined ? sliceOrInitial.enabled : true;
  const key = landSliceKey(age, goldState);
  const matchingInitial = initialData && initialData.meta.slice.age === age && initialData.meta.slice.goldState === goldState ? initialData : undefined;

  const [trackedKey, setTrackedKey] = useState<LandEvalSliceKey>(key);
  const [state, setState] = useState<{ key: LandEvalSliceKey; data: CivEvaluationRuntimeData | null; error: boolean }>(() => ({
    key,
    data: matchingInitial ?? landStore.peek(key),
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
    if (!enabled || useInitial || landStore.peek(key)) return;
    let active = true;
    loadCivEvaluation({ age, goldState }, sliceRetryCount > 0).then(
      (loaded) => active && setState({ key, data: loaded, error: false }),
      () => active && setState({ key, data: null, error: true }),
    );
    return () => {
      active = false;
      setState((prev) => (prev.key === key && prev.error ? { key, data: null, error: false } : prev));
    };
  }, [age, enabled, goldState, key, sliceRetryCount, useInitial]);

  const cached = landStore.peek(key);
  return {
    data: useInitial ?? cached ?? (state.key === key ? state.data : null),
    error: useInitial || cached ? false : state.key === key ? state.error : false,
    retry: () => {
      clearCivEvaluationSlice(key);
      setState({ key, data: null, error: false });
      setRetryCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
    },
  };
}
