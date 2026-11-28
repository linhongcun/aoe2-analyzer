/**
 * Issue 1563 / Issue 1564: Main pure entrypoint for deterministic 7-axis land civilization evaluation
 * across 3 ages (Feudal / Castle / Imperial) x 2 gold states (full / none).
 * Composes military, systems (monk + defense), and economy modules with zero React/UI imports
 * and zero direct core JSON imports (all data injected via CivEvalContext).
 */
import type { Core } from '../data/core';
import { evaluateEconomyAxis } from './civEvaluationEco';
import { buildLandRubric, buildSliceSummary } from './civEvaluationMeta';
import { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, evaluateMilitaryAxes } from './civEvaluationMilitary';
import { evaluateDefenseAxis, evaluateMonkAxis, RELIGIOUS_UNIT_IDS } from './civEvaluationSystems';
import {
  DEFAULT_LAND_SLICE,
  LAND_AXES,
  type CivEvalContext,
  type CivEvalEntry,
  type CivEvalSlice,
  type CivEvaluationData,
  type EvalAxisMeta,
  type EvalDeltaTuple,
  type LandAxisKey,
  type UnitRankCache,
} from './civEvaluationTypes';
import { makeSimContext } from './simulator';

export { buildLandRubric, buildSliceSummary };

export interface PoolAuditResult {
  totalUnits: number;
  navalCount: number;
  religiousCount: number;
  excludedCount: number;
  assignedCount: number;
  duplicates: number[];
  unassigned: number[];
  missingInCore: number[];
}

/** Verifies 100% deterministic coverage of all trainable land combat units with 0 duplicates and 0 omissions. */
export function auditMilitaryUnitPool(core: Pick<Core, 'units' | 'unitById'>): PoolAuditResult {
  const assignedList: number[] = [];
  for (const branches of Object.values(ALL_MIL_BRANCHES)) {
    for (const b of branches) assignedList.push(...b.unitIds);
  }
  const seen = new Set<number>();
  const duplicates: number[] = [];
  const missingInCore: number[] = [];
  for (const id of assignedList) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
    if (!core.unitById[id]) missingInCore.push(id);
  }
  let navalCount = 0;
  let religiousCount = 0;
  let excludedCount = 0;
  const unassigned: number[] = [];
  for (const u of core.units) {
    if (u.b === 45) {
      navalCount++;
      continue;
    }
    if (RELIGIOUS_UNIT_IDS.has(u.id)) {
      religiousCount++;
      continue;
    }
    if (EXCLUDED_MIL_UNIT_IDS.has(u.id)) {
      excludedCount++;
      continue;
    }
    if (!seen.has(u.id)) unassigned.push(u.id);
  }
  return {
    totalUnits: core.units.length,
    navalCount,
    religiousCount,
    excludedCount,
    assignedCount: seen.size,
    duplicates,
    unassigned,
    missingInCore,
  };
}

/** Returns top-N land axes for a civilization (stable tie-break by fixed axis order). */
export function topLandAxes(
  entry: CivEvalEntry,
  axes: readonly EvalAxisMeta[] = LAND_AXES,
  limit = 3,
): { key: LandAxisKey; zh: string; shareLabel: string; score: number }[] {
  return axes
    .map((meta, idx) => ({ ...meta, idx, score: entry.scores[idx] ?? 0 }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map(({ key, zh, shareLabel, score }) => ({ key, zh, shareLabel, score }));
}

export interface EvaluateCivsOptions {
  civList?: readonly string[];
  fullRef?: CivEvaluationData;
  unitRankCache?: UnitRankCache;
}

/**
 * Pure deterministic evaluation entrypoint across all 6 land slices (age 2|3|4 x goldState full|none).
 * Self-sufficient contract: when goldState='none' and fullRef is omitted (or partial/mismatched),
 * automatically computes the full 56-civ same-age full reference first using the shared age-keyed cache.
 */
export function evaluateCivs(ctx: CivEvalContext, slice: CivEvalSlice = DEFAULT_LAND_SLICE, opts: EvaluateCivsOptions = {}): CivEvaluationData {
  if (slice.theater !== 'land') {
    throw new Error(`Unsupported theater "${slice.theater}" in land evaluator (reserved for Issue 1565)`);
  }
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const unitRankCache: UnitRankCache = opts.unitRankCache ?? new Map();

  let fullRef: CivEvaluationData | undefined;
  if (slice.goldState === 'none') {
    const candidate = opts.fullRef;
    const validFullRef =
      candidate &&
      candidate.meta.slice.age === slice.age &&
      candidate.meta.slice.goldState === 'full' &&
      candidate.meta.slice.theater === 'land' &&
      candidate.meta.civCount === ctx.civs.length;
    fullRef = validFullRef ? candidate : evaluateCivs(ctx, { age: slice.age, goldState: 'full', theater: 'land' }, { unitRankCache });
  }

  const mil = evaluateMilitaryAxes(ctx, simCtx, slice.age, slice.goldState, unitRankCache);
  const monk = evaluateMonkAxis(ctx, simCtx, slice.age, unitRankCache, slice.goldState);
  const defense = evaluateDefenseAxis(ctx, simCtx, slice.age, slice.goldState);
  const economy = evaluateEconomyAxis(ctx, slice.age, slice.goldState);

  const selectedSet = opts.civList ? new Set(opts.civList) : null;
  const sortedCivs = [...ctx.civs].sort((a, b) => a.en.localeCompare(b.en));
  const civEntries: Record<string, CivEvalEntry> = {};

  for (const c of sortedCivs) {
    if (selectedSet && !selectedSet.has(c.en)) continue;
    const cav = mil.cavalry[c.en]!;
    const rng = mil.ranged[c.en]!;
    const inf = mil.infantry[c.en]!;
    const sge = mil.siege[c.en]!;
    const mnk = monk[c.en]!;
    const def = defense[c.en]!;
    const eco = economy[c.en]!;
    const scores: CivEvalEntry['scores'] = [cav.score, rng.score, inf.score, sge.score, mnk.score, def.score, eco.score];
    const axesObj = { cavalry: cav, ranged: rng, infantry: inf, siege: sge, monk: mnk, defense: def, economy: eco };
    const entry: CivEvalEntry = { scores, axes: axesObj };
    if (slice.goldState === 'none' && fullRef) {
      const fullEntry = fullRef.civs[c.en]!;
      const deltas = LAND_AXES.map((meta, idx) => {
        const curAxis = axesObj[meta.key];
        const fullAxis = fullEntry.axes[meta.key];
        if (curAxis.status === 'ok' && fullAxis.status === 'ok') {
          const diff = Math.round((scores[idx]! - fullEntry.scores[idx]!) * 10) / 10;
          return Object.is(diff, -0) ? 0 : diff;
        }
        return null;
      }) as EvalDeltaTuple;
      entry.deltas = deltas;
    }
    civEntries[c.en] = entry;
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
      slice: { ...slice },
    },
    axes: LAND_AXES.map((a) => ({ ...a })),
    rubric: buildLandRubric(ctx.metaSource.patch, ctx.metaSource.date, slice),
    civs: civEntries,
  };
}
