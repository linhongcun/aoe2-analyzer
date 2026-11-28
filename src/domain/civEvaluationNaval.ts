/**
 * Issue 1565: Main pure entrypoint for deterministic 6-axis naval civilization evaluation
 * across 3 ages (Feudal / Castle / Imperial, goldState='full').
 * Composes naval combat (5 axes) and water economy / dock defense (1 axis) with zero React/UI
 * imports and zero direct core JSON imports (all data injected via CivEvalContext).
 */
import { buildNavalRubric, buildNavalSliceSummary } from './civEvaluationMeta';
import { evaluateNavalCombatAxes } from './civEvaluationNavalCombat';
import { evaluateNavalWaterEcoAxis } from './civEvaluationNavalEco';
import { auditNavalUnitPool } from './civEvaluationNavalPool';
import {
  NAVAL_AXES,
  type CivEvalContext,
  type EvalAge,
  type NavalAxisKey,
  type NavalAxisMeta,
  type NavalCivEvalEntry,
  type NavalEvaluationData,
  type UnitRankCache,
} from './civEvaluationTypes';
import { makeSimContext } from './simulator';

export { auditNavalUnitPool, buildNavalRubric, buildNavalSliceSummary };

/** Returns top-N naval axes for a civilization (stable tie-break by fixed 6-axis order). */
export function topNavalAxes(
  entry: NavalCivEvalEntry,
  axes: readonly NavalAxisMeta[] = NAVAL_AXES,
  limit = 3,
): { key: NavalAxisKey; zh: string; shareLabel: string; score: number }[] {
  return axes
    .map((meta, idx) => ({ ...meta, idx, score: entry.scores[idx] ?? 0 }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map(({ key, zh, shareLabel, score }) => ({ key, zh, shareLabel, score }));
}

export interface EvaluateNavalCivsOptions {
  civList?: readonly string[];
  unitRankCache?: UnitRankCache;
}

/** Pure deterministic 6-axis naval evaluation entrypoint for Feudal (2), Castle (3), or Imperial (4). */
export function evaluateNavalCivs(ctx: CivEvalContext, age: EvalAge = 4, opts: EvaluateNavalCivsOptions = {}): NavalEvaluationData {
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const unitRankCache: UnitRankCache = opts.unitRankCache ?? new Map();

  const combat = evaluateNavalCombatAxes(ctx, simCtx, age, unitRankCache);
  const waterEco = evaluateNavalWaterEcoAxis(ctx, simCtx, age, unitRankCache);

  const selectedSet = opts.civList ? new Set(opts.civList) : null;
  const sortedCivs = [...ctx.civs].sort((a, b) => a.en.localeCompare(b.en));
  const civEntries: Record<string, NavalCivEvalEntry> = {};

  for (const c of sortedCivs) {
    if (selectedSet && !selectedSet.has(c.en)) continue;
    const gal = combat.galley[c.en]!;
    const fir = combat.fire[c.en]!;
    const hlk = combat.hulk[c.en]!;
    const dem = combat.demo[c.en]!;
    const sge = combat.siege_ship[c.en]!;
    const wec = waterEco[c.en]!;
    civEntries[c.en] = {
      scores: [gal.score, fir.score, hlk.score, dem.score, sge.score, wec.score],
      axes: {
        galley: gal,
        fire: fir,
        hulk: hlk,
        demo: dem,
        siege_ship: sge,
        water_eco: wec,
      },
    };
  }

  return {
    schemaVersion: 1,
    meta: {
      generatedBy: 'scripts/civ_evaluation_build.ts',
      patch: ctx.metaSource.patch,
      date: ctx.metaSource.date,
      commit: ctx.metaSource.commit,
      sha256: ctx.metaSource.sha256,
      civCount: Object.keys(civEntries).length,
      slice: { age, goldState: 'full', theater: 'naval' },
    },
    axes: NAVAL_AXES.map((a) => (a.radarLines ? { ...a, radarLines: [...a.radarLines] as [string, string] } : { ...a })),
    rubric: buildNavalRubric(ctx.metaSource.patch, ctx.metaSource.date, age),
    civs: civEntries,
  };
}
