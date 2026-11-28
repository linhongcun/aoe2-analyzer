/**
 * Issue 1565: On-demand per-age lazy loader for all 3 independent naval evaluation slices.
 * Dynamically imported by useNavalEvaluation.ts so default land #/compare bundles 0 bytes
 * of naval JSON URLs or the standalone civ-evaluation-naval Ajv validator.
 */
import navalA2Url from '../../data/game/civ_evaluation_naval_a2.json?url';
import navalA3Url from '../../data/game/civ_evaluation_naval_a3.json?url';
import navalA4Url from '../../data/game/civ_evaluation_naval_a4.json?url';
import validate from '../content/schema/compiled/civ-evaluation-naval.mjs';
import { navalSliceKey, type EvalAge, type NavalEvalSliceKey, type NavalEvaluationData } from '../domain/civEvaluationTypes';
import { readValidatedJson } from './validatedJson';

const NAVAL_SLICE_URLS: Readonly<Record<NavalEvalSliceKey, string>> = {
  naval_a4: navalA4Url,
  naval_a3: navalA3Url,
  naval_a2: navalA2Url,
};

const pending = new Map<NavalEvalSliceKey, Promise<NavalEvaluationData>>();
const resolved = new Map<NavalEvalSliceKey, NavalEvaluationData>();

/** Synchronous cache lookup for zero-skeleton-flash renders when switching back to a loaded naval age. */
export function peekNavalEvaluation(key: NavalEvalSliceKey): NavalEvaluationData | null {
  return resolved.get(key) ?? null;
}

/** Targeted cache invalidation for a single naval slice without evicting other cached ages. */
export function clearNavalEvaluationSlice(key: NavalEvalSliceKey): void {
  pending.delete(key);
  resolved.delete(key);
}

/** Fetches and validates one precomputed naval evaluation slice; failed requests are never cached. */
export function loadNavalEvaluation(age: EvalAge = 4, reload = false): Promise<NavalEvaluationData> {
  const key = navalSliceKey(age);

  if (reload) {
    pending.delete(key);
    resolved.delete(key);
  } else {
    const cached = resolved.get(key);
    if (cached) return Promise.resolve(cached);
    const inflight = pending.get(key);
    if (inflight) return inflight;
  }

  const request = fetch(NAVAL_SLICE_URLS[key])
    .then(async (response) => {
      if (!response.ok) throw new Error('海战能力评估数据读取失败');
      const parsed = readValidatedJson(await response.json(), validate, '海战能力评估数据');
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
