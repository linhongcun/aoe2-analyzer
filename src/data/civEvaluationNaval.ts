/**
 * Issue 1565: On-demand per-age lazy loader for all 3 independent naval evaluation slices.
 * Dynamically imported by useNavalEvaluation.ts so default land #/dashboards/civ-model bundles 0 bytes of naval JSON URLs.
 */
import navalA2Url from '../../data/game/civ_evaluation_naval_a2.json?url';
import navalA3Url from '../../data/game/civ_evaluation_naval_a3.json?url';
import navalA4Url from '../../data/game/civ_evaluation_naval_a4.json?url';
import { navalSliceKey, type EvalAge, type NavalEvalSliceKey, type NavalEvaluationRuntimeData } from '../domain/civEvaluationTypes';
import { createEvalSliceStore } from './civEvaluation';

const navalStore = createEvalSliceStore<NavalEvalSliceKey, NavalEvaluationRuntimeData>({
  urls: { naval_a4: navalA4Url, naval_a3: navalA3Url, naval_a2: navalA2Url },
  theater: 'naval',
  label: '海战能力评估数据',
});

export const peekNavalEvaluation = (key: NavalEvalSliceKey): NavalEvaluationRuntimeData | null => navalStore.peek(key);
export const clearNavalEvaluationSlice = (key: NavalEvalSliceKey): void => navalStore.clear(key);
export const loadNavalEvaluation = (age: EvalAge = 4, reload = false): Promise<NavalEvaluationRuntimeData> =>
  navalStore.load(navalSliceKey(age), { age, goldState: 'full' }, reload);
