/**
 * Issue 1563: Main pure entrypoint for deterministic 7-axis land civilization evaluation.
 * Composes military, systems (monk + defense), and economy modules with zero React/UI imports
 * and zero direct core JSON imports (all data injected via CivEvalContext).
 */
import type { Core } from '../data/core';
import { makeSimContext } from './simulator';
import type { UnitCivRankResult } from './unitCivRank';
import { evaluateEconomyAxis } from './civEvaluationEco';
import { ALL_MIL_BRANCHES, EXCLUDED_MIL_UNIT_IDS, evaluateMilitaryAxes } from './civEvaluationMilitary';
import { evaluateDefenseAxis, evaluateMonkAxis, RELIGIOUS_UNIT_IDS } from './civEvaluationSystems';
import {
  DEFAULT_LAND_SLICE,
  LAND_AXES,
  type CivEvalContext,
  type CivEvalEntry,
  type CivEvalSlice,
  type CivEvaluationData,
  type CivEvaluationRubric,
  type EvalAxisMeta,
  type LandAxisKey,
} from './civEvaluationTypes';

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

export function buildLandRubric(version: string, date: string): CivEvaluationRubric {
  return {
    version,
    date,
    summary: `基于 DE ${version} 游戏数据自动派生，0–10 模型指数不是胜率或精确战力；本区评估陆战 7 维，海战另见独立海战视图。`,
    cards: [
      {
        title: '1. 数据来源与非胜率声明',
        body: `基于本站当前 DE ${version} 游戏数据确定性派生，输出 0–10 一位小数模型指数，仅反映满科技面板与体系完整度，不代表对局胜率或精确战力。`,
      },
      {
        title: '2. 陆海解耦边界',
        body: '本区仅评估陆战 7 维（骑兵、远程、步兵、攻城、僧侣、防御、经济）；船坞与战船能力在独立海战评估视图另行提供，不混入陆战雷达。',
      },
      {
        title: '3. 军事 4 轴聚合规则',
        body: '候选池排除零造价限量召唤兵种（如库曼雇佣兵）；以最强可用支线满科技分位主导上限（80%），辅以可用支线覆盖度与关键升级完整度修正（20%）。',
      },
      {
        title: '4. 僧侣 / 防御 / 经济口径',
        body: '僧侣轴中性呈现 10 项差异化修道院科技清单与属性（不把缺异教/信念标为大后期弱点）；防御轴涵盖满科技通用与特色防御建筑；经济轴采用多因子结构化评估，明确区分「已计入客观因子」与「已生效未折算特殊机制」。',
      },
    ],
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

/**
 * Pure deterministic evaluation entrypoint.
 * Issue 1563 computes { age: 4, goldState: 'full', theater: 'land' }.
 * Full 56-civ cross-section is always computed first so percentiles remain invariant when opts.civList filters output.
 */
export function evaluateCivs(ctx: CivEvalContext, slice: CivEvalSlice = DEFAULT_LAND_SLICE, opts?: { civList?: readonly string[] }): CivEvaluationData {
  if (slice.theater !== 'land') {
    throw new Error(`Unsupported theater "${slice.theater}" in Issue 1563 land evaluator (reserved for Issue 1565)`);
  }
  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const unitRankCache = new Map<number, UnitCivRankResult>();

  const mil = evaluateMilitaryAxes(ctx, simCtx, slice.age, slice.goldState, unitRankCache);
  const monk = evaluateMonkAxis(ctx, simCtx, slice.age, unitRankCache);
  const defense = evaluateDefenseAxis(ctx, simCtx, slice.age);
  const economy = evaluateEconomyAxis(ctx, slice.age);

  const selectedSet = opts?.civList ? new Set(opts.civList) : null;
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
    civEntries[c.en] = {
      scores: [cav.score, rng.score, inf.score, sge.score, mnk.score, def.score, eco.score],
      axes: { cavalry: cav, ranged: rng, infantry: inf, siege: sge, monk: mnk, defense: def, economy: eco },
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
      slice: { ...slice },
    },
    axes: LAND_AXES.map((a) => ({ ...a })),
    rubric: buildLandRubric(ctx.metaSource.patch, ctx.metaSource.date),
    civs: civEntries,
  };
}
