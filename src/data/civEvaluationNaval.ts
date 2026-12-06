/**
 * Issue 1565: On-demand per-age lazy loader for all 3 independent naval evaluation slices.
 * Dynamically imported by useNavalEvaluation.ts so default land #/compare bundles 0 bytes
 * of naval JSON URLs (full JSON Schema is enforced at build time by npm run content:check -- --strict).
 */
import navalA2Url from '../../data/game/civ_evaluation_naval_a2.json?url';
import navalA3Url from '../../data/game/civ_evaluation_naval_a3.json?url';
import navalA4Url from '../../data/game/civ_evaluation_naval_a4.json?url';
import { navalSliceKey, type EvalAge, type NavalEvalSliceKey, type NavalEvaluationData } from '../domain/civEvaluationTypes';

const NAVAL_SLICE_URLS: Readonly<Record<NavalEvalSliceKey, string>> = {
  naval_a4: navalA4Url,
  naval_a3: navalA3Url,
  naval_a2: navalA2Url,
};

function assertNavalEvaluationPayload(value: unknown, expectedAge: EvalAge): NavalEvaluationData {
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
    v.meta.slice?.age !== expectedAge ||
    v.meta.slice?.goldState !== 'full' ||
    v.meta.slice?.theater !== 'naval' ||
    !Array.isArray(v.axes) ||
    !v.civs ||
    typeof v.civs !== 'object' ||
    Array.isArray(v.civs)
  ) {
    throw new Error('数据校验失败（海战能力评估数据）：切片结构或 schemaVersion 无效');
  }
  return v as NavalEvaluationData;
}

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
      const parsed = assertNavalEvaluationPayload(await response.json(), age);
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
