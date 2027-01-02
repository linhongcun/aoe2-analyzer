/** Main pure entrypoint for deterministic 7-axis land civilization evaluation across 3 ages x 2 gold states. */
import type { Core } from '../data/core';
import { evaluateEconomyAxis } from './civEvaluationEco';
import { buildLandRubric, buildSliceSummary } from './civEvaluationMeta';
import { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, evaluateMilitaryAxes } from './civEvaluationMilitary';
import { evaluateDefenseAxis, evaluateMonkAxis, RELIGIOUS_UNIT_IDS } from './civEvaluationSystems';
import {
  assembleEvalCivs, buildEvalSliceMeta, DEFAULT_LAND_SLICE, LAND_AXES, topAxesByScore,
  type CivEvalContext, type CivEvalEntry, type CivEvalRuntimeEntry, type CivEvalSlice, type CivEvaluationData, type EvalAxisMeta, type EvalDeltaTuple, type LandAxisKey, type UnitRankCache,
} from './civEvaluationTypes';
import { makeSimContext } from './simulator';

export { buildLandRubric, buildSliceSummary };

export interface PoolAuditResult {
  totalUnits: number; navalCount: number; religiousCount: number; excludedCount: number;
  assignedCount: number; duplicates: number[]; unassigned: number[]; missingInCore: number[];
}
export interface EvaluateCivsOptions { civList?: readonly string[]; fullRef?: CivEvaluationData; unitRankCache?: UnitRankCache }

/** Verifies 100% deterministic coverage of all trainable land combat units with 0 duplicates and 0 omissions. */
export function auditMilitaryUnitPool(core: Pick<Core, 'units' | 'unitById'>): PoolAuditResult {
  const seen = new Set<number>(), duplicates: number[] = [], missingInCore: number[] = [];
  for (const id of Object.values(ALL_MIL_BRANCHES).flat().flatMap((b) => b.unitIds)) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
    if (!core.unitById[id]) missingInCore.push(id);
  }
  let navalCount = 0, religiousCount = 0, excludedCount = 0;
  const unassigned: number[] = [];
  for (const u of core.units) {
    if (u.b === 45) navalCount++;
    else if (RELIGIOUS_UNIT_IDS.has(u.id)) religiousCount++;
    else if (EXCLUDED_MIL_UNIT_IDS.has(u.id)) excludedCount++;
    else if (!seen.has(u.id)) unassigned.push(u.id);
  }
  return { totalUnits: core.units.length, navalCount, religiousCount, excludedCount, assignedCount: seen.size, duplicates, unassigned, missingInCore };
}

export const topLandAxes = (entry: Pick<CivEvalRuntimeEntry, 'scores'>, axes: readonly EvalAxisMeta[] = LAND_AXES, limit = 3): { key: LandAxisKey; zh: string; shareLabel: string; score: number }[] =>
  topAxesByScore(entry.scores, axes, limit);

export function evaluateCivs(ctx: CivEvalContext, slice: CivEvalSlice = DEFAULT_LAND_SLICE, opts: EvaluateCivsOptions = {}): CivEvaluationData {
  if (slice.theater !== 'land') throw new Error(`Unsupported theater "${slice.theater}" in land evaluator`);
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const unitRankCache: UnitRankCache = opts.unitRankCache ?? new Map();
  let fullRef: CivEvaluationData | undefined;
  if (slice.goldState === 'none') {
    const c = opts.fullRef;
    fullRef = c && c.meta.slice.age === slice.age && c.meta.slice.goldState === 'full' && c.meta.slice.theater === 'land' && c.meta.civCount === ctx.civs.length
      ? c : evaluateCivs(ctx, { age: slice.age, goldState: 'full', theater: 'land' }, { unitRankCache });
  }
  const mil = evaluateMilitaryAxes(ctx, simCtx, slice.age, slice.goldState, unitRankCache);
  const monk = evaluateMonkAxis(ctx, simCtx, slice.age, unitRankCache, slice.goldState);
  const defense = evaluateDefenseAxis(ctx, simCtx, slice.age, slice.goldState);
  const economy = evaluateEconomyAxis(ctx, slice.age, slice.goldState);

  const civEntries = assembleEvalCivs(ctx, opts.civList, (en): CivEvalEntry => {
    const axes = { cavalry: mil.cavalry[en]!, ranged: mil.ranged[en]!, infantry: mil.infantry[en]!, siege: mil.siege[en]!, monk: monk[en]!, defense: defense[en]!, economy: economy[en]! };
    const scores: CivEvalEntry['scores'] = [axes.cavalry.score, axes.ranged.score, axes.infantry.score, axes.siege.score, axes.monk.score, axes.defense.score, axes.economy.score];
    const entry: CivEvalEntry = { scores, axes };
    if (slice.goldState === 'none' && fullRef) {
      const fullEntry = fullRef.civs[en]!;
      entry.deltas = LAND_AXES.map((m, idx) => {
        if (axes[m.key].status !== 'ok' || fullEntry.axes[m.key].status !== 'ok') return null;
        const diff = Math.round((scores[idx]! - fullEntry.scores[idx]!) * 10) / 10;
        return Object.is(diff, -0) ? 0 : diff;
      }) as EvalDeltaTuple;
    }
    return entry;
  });

  return {
    schemaVersion: 1,
    meta: buildEvalSliceMeta(ctx, Object.keys(civEntries).length, { ...slice }),
    axes: LAND_AXES.map((a) => ({ ...a })),
    rubric: buildLandRubric(ctx.metaSource.patch, ctx.metaSource.date, slice),
    civs: civEntries,
  };
}
