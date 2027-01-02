/** Main pure entrypoint for deterministic 6-axis naval civilization evaluation across 3 ages. */
import { buildNavalRubric } from './civEvaluationMeta';
import { evaluateNavalCombatAxes } from './civEvaluationNavalCombat';
import { evaluateNavalWaterEcoAxis } from './civEvaluationNavalEco';
import {
  assembleEvalCivs, buildEvalSliceMeta, NAVAL_AXES, topAxesByScore,
  type CivEvalContext, type EvalAge, type NavalAxisKey, type NavalAxisMeta, type NavalCivEvalEntry, type NavalCivEvalRuntimeEntry, type NavalEvaluationData, type UnitRankCache,
} from './civEvaluationTypes';
import { makeSimContext } from './simulator';

export interface EvaluateNavalCivsOptions { civList?: readonly string[]; unitRankCache?: UnitRankCache }

export const topNavalAxes = (entry: Pick<NavalCivEvalRuntimeEntry, 'scores'>, axes: readonly NavalAxisMeta[] = NAVAL_AXES, limit = 3): { key: NavalAxisKey; zh: string; shareLabel: string; score: number }[] =>
  topAxesByScore(entry.scores, axes, limit);

export function evaluateNavalCivs(ctx: CivEvalContext, age: EvalAge = 4, opts: EvaluateNavalCivsOptions = {}): NavalEvaluationData {
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const unitRankCache: UnitRankCache = opts.unitRankCache ?? new Map();
  const combat = evaluateNavalCombatAxes(ctx, simCtx, age, unitRankCache);
  const waterEco = evaluateNavalWaterEcoAxis(ctx, simCtx, age, unitRankCache);
  const civEntries = assembleEvalCivs(ctx, opts.civList, (en): NavalCivEvalEntry => {
    const axes = { galley: combat.galley[en]!, fire: combat.fire[en]!, hulk: combat.hulk[en]!, demo: combat.demo[en]!, siege_ship: combat.siege_ship[en]!, water_eco: waterEco[en]! };
    return { scores: [axes.galley.score, axes.fire.score, axes.hulk.score, axes.demo.score, axes.siege_ship.score, axes.water_eco.score], axes };
  });
  return {
    schemaVersion: 1,
    meta: buildEvalSliceMeta(ctx, Object.keys(civEntries).length, { age, goldState: 'full', theater: 'naval' }),
    axes: NAVAL_AXES.map((a) => (a.radarLines ? { ...a, radarLines: [...a.radarLines] as [string, string] } : { ...a })),
    rubric: buildNavalRubric(ctx.metaSource.patch, ctx.metaSource.date, age),
    civs: civEntries,
  };
}
