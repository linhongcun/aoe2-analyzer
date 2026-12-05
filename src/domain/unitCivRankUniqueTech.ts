/**
 * issue 1697：单位详情「各文明满科技对照」已计入独特科技披露派生。
 * 纯领域模块，无 React / UI / features 依赖；逐项只撤本项重算，不写死单位、文明或科技名单。
 */
import { militaryTechAge } from './availabilityAge';
import { finiteOr } from './civRankShared';
import { costSum } from './duel';
import { quoteTraining, type TrainingAgeMarker, type TrainingCostTech, type TrainingQuote } from './duelTrainingCost';
import { simulate, type SimContext, type SimTech } from './simulator';
import type { Tech, Unit } from './types';
import { RANK_METRIC_COLS, type RankMetricCol } from './unitCivRankMeta';
import { formatIgnoreArmorDetail, type UnitCivRankModeledMech } from './unitCivRankModeled';
import { rankCombatSnapshot, rankMetricDifference } from './unitCivRankSources';

export interface UTechMetricDiff {
  col: RankMetricCol;
  /** 仅撤本项（未研发）原始值 */
  before: number;
  /** 本行满科技（已研发）原始值 */
  after: number;
}

export interface UnitCivRankUniqueTech {
  techId: number;
  zh: string;
  /** 与选入判定同源的实际可研发时代（militaryTechAge） */
  researchAge: number;
  /** 科技目录研发建筑中文名 */
  buildingZh: string;
  /** 表格展示精度下可见变化的指标；直接属性按表列序，裸 DPS 恒在最后 */
  metrics: UTechMetricDiff[];
  /** 未研发侧费用估算标记（仅费用差异行有展示意义） */
  estimatedBefore: boolean;
  /** 已研发侧费用估算标记（与行级 estimatedCost 同口径） */
  estimatedAfter: boolean;
  /** 兼有机制效果时按 techId 归并入本组的机制说明全文 */
  mechDetails: string[];
  /** 同行自动来源改变双甲，但仅撤本科技时，两甲仍显示同一个数值。 */
  unchangedArmor?: number;
}

export interface UnitCivRankMetricSnapshot {
  hp: number;
  atk: number | null;
  rof: number | null;
  dps: number | null;
  ma: number;
  pa: number;
  rng: number | null;
  spd: number;
  totalCost: number;
  gold: number;
  bt: number;
  estimatedCost: boolean;
}

export interface DeriveRowUniqueTechsInput {
  ctx: SimContext;
  unit: Unit;
  civ: string;
  age: number;
  combatKind: 'normal' | 'suicide' | 'non-attacking';
  hasRange?: boolean;
  avail: readonly SimTech[];
  costs: readonly TrainingCostTech[];
  sel: ReadonlySet<number>;
  selTechIds: readonly number[];
  validTechIds: ReadonlySet<number>;
  earlyAgeMarker?: TrainingAgeMarker;
  automaticArmor?: boolean;
  after: UnitCivRankMetricSnapshot;
}

type MetricValues = Record<RankMetricCol, number | null>;

const DISCLOSURE_COLS: readonly RankMetricCol[] = [...RANK_METRIC_COLS.map((meta) => meta.col).filter((col) => col !== 'dps'), 'dps'];

function estimatedFromQuote(costs: readonly TrainingCostTech[], training: TrainingQuote): boolean {
  return costs.some((c) => c.partial || !c.supported) || training.price.undecoded.length > 0 || training.price.discount.unsupported.length > 0;
}

/** 逐项重算行内实际选入的独特科技：右值就是本行满科技面板，左值只撤本项、其余条件完全不变。 */
export function deriveRowUniqueTechs(input: DeriveRowUniqueTechsInput): UnitCivRankUniqueTech[] {
  const { ctx, unit, civ, age, combatKind, hasRange = true, avail, costs, sel, selTechIds, validTechIds, earlyAgeMarker, after } = input;
  const techById = new Map<number, Tech>();
  for (const item of avail) techById.set(item.t.id, item.t);
  for (const item of costs) techById.set(item.tech.id, item.tech);

  const costTechIds = new Set(costs.map((item) => item.tech.id));
  const out: UnitCivRankUniqueTech[] = [];

  for (const techId of selTechIds) {
    const tech = techById.get(techId);
    if (!tech || tech.type !== 'UniqueTech') continue;

    const selWithout = new Set(sel);
    selWithout.delete(techId);
    const statsBefore = simulate(ctx, unit, civ, age, selWithout, new Set(), undefined, 0);
    const beforeCombat = rankCombatSnapshot(statsBefore, combatKind, finiteOr, hasRange);

    let totalCostBefore = after.totalCost;
    let goldBefore = after.gold;
    let estimatedBefore = after.estimatedCost;
    if (costTechIds.has(techId)) {
      const trainingBefore = quoteTraining(unit, civ, age, selWithout, costs, validTechIds, earlyAgeMarker);
      totalCostBefore = finiteOr(costSum(trainingBefore.price.cost));
      goldBefore = finiteOr(trainingBefore.price.cost.Gold ?? 0);
      estimatedBefore = estimatedFromQuote(costs, trainingBefore);
    }

    const beforeValues: MetricValues = {
      ...beforeCombat,
      totalCost: totalCostBefore,
      gold: goldBefore,
    };
    const afterValues: MetricValues = {
      hp: after.hp,
      atk: after.atk,
      rof: after.rof,
      dps: after.dps,
      ma: after.ma,
      pa: after.pa,
      rng: after.rng,
      spd: after.spd,
      totalCost: after.totalCost,
      gold: after.gold,
      bt: after.bt,
    };

    const metrics: UTechMetricDiff[] = [];
    for (const col of DISCLOSURE_COLS) {
      const diff = rankMetricDifference(col, beforeValues[col], afterValues[col]);
      if (diff) metrics.push(diff);
    }
    if (!metrics.length) continue;

    const unchangedArmor =
      input.automaticArmor &&
      Number.isFinite(statsBefore.ma) &&
      Number.isFinite(statsBefore.pa) &&
      Math.round(after.ma) === Math.round(after.pa) &&
      Math.round(statsBefore.ma) === Math.round(after.ma) &&
      Math.round(statsBefore.pa) === Math.round(after.pa)
        ? Math.round(after.ma)
        : undefined;
    out.push({
      techId,
      zh: tech.zh,
      researchAge: militaryTechAge(civ, tech.id, tech.age),
      buildingZh: tech.bz.trim(),
      metrics,
      estimatedBefore,
      estimatedAfter: after.estimatedCost,
      mechDetails: [],
      ...(unchangedArmor !== undefined ? { unchangedArmor } : {}),
    });
  }

  return out.sort((a, b) => a.researchAge - b.researchAge || a.techId - b.techId);
}

interface UniqueTechMergeRow {
  uniqueTechs?: UnitCivRankUniqueTech[];
  modeledMechs?: UnitCivRankModeledMech[];
  ignoreArmorTech?: string;
}

/** 兼有常规面板命中与机制说明的独特科技按 techId 合并来源；纯机制行不受影响。 */
export function mergeUniqueTechModeledMechs(rows: readonly UniqueTechMergeRow[]): void {
  for (const row of rows) {
    if (!row.uniqueTechs?.length) continue;
    const byId = new Map(row.uniqueTechs.map((tech) => [tech.techId, tech]));

    if (row.modeledMechs?.length) {
      const kept: UnitCivRankModeledMech[] = [];
      for (const mech of row.modeledMechs) {
        const target = mech.techId !== undefined ? byId.get(mech.techId) : undefined;
        if (target) target.mechDetails.push(mech.detail);
        else kept.push(mech);
      }
      if (kept.length) row.modeledMechs = kept;
      else delete row.modeledMechs;
    }

    if (row.ignoreArmorTech) {
      const target = row.uniqueTechs.find((tech) => tech.zh === row.ignoreArmorTech);
      if (target) {
        target.mechDetails.push(formatIgnoreArmorDetail(row.ignoreArmorTech));
        delete row.ignoreArmorTech;
      }
    }
  }
}
