/** 单位详情「各文明满科技对照」已计入独特科技披露派生（纯领域模块，逐项只撤本项重算）。 */
import { militaryTechAge } from './availabilityAge';
import { costSum } from './duel';
import { quoteTraining, type TrainingAgeMarker, type TrainingCostTech, type TrainingQuote } from './duelTrainingCost';
import { finiteOr } from './shared/formatNumbers';
import { simulate, type SimContext, type SimTech } from './simulator';
import type { Tech, Unit } from './types';
import { RANK_METRIC_COLS, type RankMetricCol } from './unitCivRankMeta';
import { formatIgnoreArmorDetail, type UnitCivRankModeledMech } from './unitCivRankModeled';
import { rankCombatSnapshot, rankMetricDifference } from './unitCivRankSources';

export interface UTechMetricDiff {
  col: RankMetricCol;
  before: number;
  after: number;
}
export interface UnitCivRankUniqueTech {
  techId: number;
  zh: string;
  researchAge: number;
  buildingZh: string;
  metrics: UTechMetricDiff[];
  estimatedBefore: boolean;
  estimatedAfter: boolean;
  mechDetails: string[];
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

const DISCLOSURE_COLS: readonly RankMetricCol[] = [...RANK_METRIC_COLS.map((m) => m.col).filter((c) => c !== 'dps'), 'dps'];
const estimatedFromQuote = (costs: readonly TrainingCostTech[], training: TrainingQuote) =>
  costs.some((c) => c.partial || !c.supported) || training.price.undecoded.length > 0 || training.price.discount.unsupported.length > 0;

/** 逐项重算行内实际选入的独特科技：右值就是本行满科技面板，左值只撤本项、其余条件完全不变。 */
export function deriveRowUniqueTechs(input: DeriveRowUniqueTechsInput): UnitCivRankUniqueTech[] {
  const { ctx, unit, civ, age, combatKind, hasRange = true, avail, costs, sel, selTechIds, validTechIds, earlyAgeMarker, after } = input;
  const techById = new Map<number, Tech>([...avail.map((i) => [i.t.id, i.t] as const), ...costs.map((i) => [i.tech.id, i.tech] as const)]);
  const costTechIds = new Set(costs.map((i) => i.tech.id)),
    out: UnitCivRankUniqueTech[] = [];

  for (const techId of selTechIds) {
    const tech = techById.get(techId);
    if (!tech || tech.type !== 'UniqueTech') continue;
    const selWithout = new Set(sel);
    selWithout.delete(techId);
    const statsBefore = simulate(ctx, unit, civ, age, selWithout, new Set(), undefined, 0);
    const beforeCombat = rankCombatSnapshot(statsBefore, combatKind, finiteOr, hasRange);

    let totalCostBefore = after.totalCost,
      goldBefore = after.gold,
      estimatedBefore = after.estimatedCost;
    if (costTechIds.has(techId)) {
      const trainingBefore = quoteTraining(unit, civ, age, selWithout, costs, validTechIds, earlyAgeMarker);
      totalCostBefore = finiteOr(costSum(trainingBefore.price.cost));
      goldBefore = finiteOr(trainingBefore.price.cost.Gold ?? 0);
      estimatedBefore = estimatedFromQuote(costs, trainingBefore);
    }

    const beforeValues: Record<RankMetricCol, number | null> = { ...beforeCombat, totalCost: totalCostBefore, gold: goldBefore };
    const metrics = DISCLOSURE_COLS.flatMap((col) => rankMetricDifference(col, beforeValues[col], after[col]) ?? []);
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

/** 兼有常规面板命中与机制说明的独特科技按 techId 合并来源；纯机制行不受影响。 */
export function mergeUniqueTechModeledMechs(
  rows: readonly { uniqueTechs?: UnitCivRankUniqueTech[]; modeledMechs?: UnitCivRankModeledMech[]; ignoreArmorTech?: string }[],
): void {
  for (const row of rows) {
    if (!row.uniqueTechs?.length) continue;
    const byId = new Map(row.uniqueTechs.map((tech) => [tech.techId, tech]));
    if (row.modeledMechs?.length) {
      const kept = row.modeledMechs.filter((mech) => {
        const target = mech.techId !== undefined ? byId.get(mech.techId) : undefined;
        if (!target) return true;
        target.mechDetails.push(mech.detail);
        return false;
      });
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
