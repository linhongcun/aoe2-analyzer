/** 帝王 200 人口稳态求解内部纯域助手：同源快评、离散座数择优、无根拦截与减人口单调护栏。 */
import { DAT } from './datEffects';
import { ratePerMinute } from './formatTime';
import {
  allocateFormationPop,
  type FormationBatchRole,
  type FormationPopRowConstraint,
} from './formationBatchAlloc';
import type { FormationSteadyQueryValues } from './formationSteadyRoute';
import { BUILDING_LIMIT } from './production';
import { readCivSupplyData } from './productionCivSupply';
import type { FoodGatherTask, ProductionSupplyConfig } from './productionSupplyTypes';
import type { GatherRes } from './realCost';
import { resolveEffectiveUnitPopSpaceMilli, validPopulationEffectsOf, type UnitPopSpaceContext } from './unitPopulation';

export const RES_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const EPS = 1e-9;
export const STEADY_TIE_EPS = 1e-12;
const TIE_EPS = STEADY_TIE_EPS;
const SPLIT_P_MIN = 1e-4;
const SPLIT_P_MAX = 1e5;
const MAX_CARTESIAN_CANDIDATES = 64;

export interface SteadyProbeLine {
  readonly seconds: number;
  readonly trainCount: number;
  readonly costPerBatch: Record<GatherRes, number>;
  readonly perMinPerBldg: number;
  readonly spendPerBldg: Record<GatherRes, number>;
}

export interface SteadyProbeSummary {
  readonly lines: readonly SteadyProbeLine[];
  readonly supplyActive: boolean;
  readonly external: Record<GatherRes, number>;
  readonly income: Record<GatherRes, number>;
  readonly byproductEdges: readonly { readonly source: GatherRes; readonly target: GatherRes; readonly ratio: number }[];
  readonly topoOrder: readonly GatherRes[];
  readonly facilityPopMilli: number;
  readonly fishingShipPopMilli: number;
  readonly foodTask: FoodGatherTask;
  readonly closeFarmReseed: boolean;
  readonly canModelReseed: boolean;
  readonly farmWoodCost: number;
  readonly foodPerFarm: number;
}

export interface SteadyRowMeta {
  readonly unitId: number;
  readonly role: FormationBatchRole;
  readonly popPerUnit: number;
  readonly popPerUnitMilli: number;
  readonly maxPop: number;
  readonly maxQty: number | null;
  readonly perMinPerBldg: number;
  readonly villagersPerArmyPop: number;
  readonly trainCount: number;
  readonly costPerBatch: Record<GatherRes, number>;
}

interface ContinuousRow {
  readonly unitId: number;
  readonly role: FormationBatchRole;
  readonly popPerUnit: number;
  readonly maxPop: number;
}

interface CandidateEval {
  readonly counts: number[];
  readonly logErr: number;
  readonly absErr: number;
  readonly totalQty: number;
  readonly totalBldg: number;
  readonly villagerPopMilli: number;
}

export interface SteadySolvePlan {
  readonly theoreticalRebuildMinutes: number | null;
  readonly theoreticalDistribution: number[];
  readonly theoreticalCounts: (number | null)[];
  readonly selectedCounts: number[];
  readonly needsTrim: boolean;
}

export function uniqueSortedIds(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

/** 将激活文明供给（vineyards/paperMoney/tuntian）同步为去程 productionConfig.techs 唯一真源。 */
export function syncSupplyTechsForSteady(
  baseTechIds: readonly number[],
  civ: string,
  availableProdTechIds: ReadonlySet<number>,
  effectiveSupply: ProductionSupplyConfig | undefined,
): number[] {
  const csData = readCivSupplyData();
  if (!csData) return uniqueSortedIds(baseTechIds);
  const set = new Set(baseTechIds);
  const entries = [
    ['vineyards', csData.vineyards],
    ['paperMoney', csData.paperMoney],
    ['tuntian', csData.tuntian],
  ] as const;
  for (const [kind, entry] of entries) {
    const shouldEnable =
      civ === entry.civ &&
      effectiveSupply?.enabled === true &&
      effectiveSupply.civSpecific?.[kind] === true &&
      availableProdTechIds.has(entry.tech);
    if (shouldEnable) set.add(entry.tech);
    else set.delete(entry.tech);
  }
  return [...set].sort((a, b) => a - b);
}

/** 数据驱动识别生效的单位减人口科技（仅匹配 attr === 110 且实际降低至少一个目标单位人口空间）。 */
export function findUnitPopReducingTechIds(
  activeCostTechIds: readonly number[],
  targetUnitIds: readonly number[],
  civ: string,
  popCtx: UnitPopSpaceContext,
): number[] {
  return activeCostTechIds.filter((techId) => {
    const tech = popCtx.techById[techId];
    if (!tech || !tech.civs.includes(civ)) return false;
    const effects = validPopulationEffectsOf(DAT.techs[tech.en]?.eco ?? []);
    if (!effects.some((e) => Math.abs(e.v) < 1)) return false;
    return targetUnitIds.some(
      (uid) =>
        resolveEffectiveUnitPopSpaceMilli(uid, civ, [techId], popCtx) <
        resolveEffectiveUnitPopSpaceMilli(uid, civ, [], popCtx),
    );
  });
}

function roleGroupOf(role: FormationBatchRole): 'main' | 'siege' | 'aura' | 'other' {
  if (role === 'field' || role === 'field-heavy') return 'main';
  if (role === 'aura-support') return 'aura';
  if (role.startsWith('siege-')) return 'siege';
  return 'other';
}

export function continuousDistribution(rows: readonly ContinuousRow[], totalPop: number): number[] {
  if (!rows.length || totalPop <= 0) return rows.map(() => 0);
  const mainIdx = rows.flatMap((row, index) => (roleGroupOf(row.role) === 'main' ? [index] : []));
  if (!mainIdx.length) {
    const maxes = rows.map((row) => row.maxPop);
    const sumMax = maxes.reduce((sum, value) => sum + value, 0);
    if (totalPop >= sumMax) return [...maxes];
    let lo = 0;
    let hi = Math.max(...maxes, 1);
    const sumAt = (lambda: number) => maxes.reduce((sum, max) => sum + Math.min(max, Math.max(0, lambda)), 0);
    for (let i = 0; i < 64; i += 1) {
      const mid = (lo + hi) / 2;
      if (sumAt(mid) < totalPop) lo = mid;
      else hi = mid;
    }
    return maxes.map((max) => Math.min(max, Math.max(0, (lo + hi) / 2)));
  }

  const out = rows.map(() => 0);
  const siegeIdx = rows.flatMap((row, index) => (roleGroupOf(row.role) === 'siege' ? [index] : []));
  const auraIdx = rows.flatMap((row, index) => (roleGroupOf(row.role) === 'aura' ? [index] : []));
  let siegeTotal = 0;
  for (const index of siegeIdx) {
    const row = rows[index]!;
    let target = 0;
    if (row.role === 'siege-anchor-ranged') target = Math.min(5, totalPop / 15) * row.popPerUnit;
    else if (row.role === 'siege-anchor-push') target = Math.min(6, totalPop / 10) * row.popPerUnit;
    else if (row.role === 'siege-burst') target = Math.min(totalPop * 0.1, 8 * row.popPerUnit);
    else if (row.role === 'siege-field') target = Math.min(totalPop * 0.2, 16 * row.popPerUnit);
    else if (row.role === 'siege-shield') target = Math.min(totalPop * 0.15, 12 * row.popPerUnit);
    target = Math.min(row.maxPop, target);
    out[index] = target;
    siegeTotal += target;
  }
  const siegeCap = totalPop * 0.35;
  if (siegeTotal > siegeCap && siegeTotal > 0) {
    const ratio = siegeCap / siegeTotal;
    siegeTotal = 0;
    for (const index of siegeIdx) {
      out[index] = out[index]! * ratio;
      siegeTotal += out[index]!;
    }
  }

  let auraTotal = 0;
  for (const index of auraIdx) {
    const row = rows[index]!;
    const target = Math.min(row.maxPop, Math.min(totalPop * 0.12, 8 * row.popPerUnit));
    out[index] = target;
    auraTotal += target;
  }

  const mainRest = Math.max(0, totalPop - siegeTotal - auraTotal);
  const hasNonElephantField = mainIdx.some((index) => rows[index]!.role === 'field' && rows[index]!.unitId !== 873 && rows[index]!.unitId !== 875);
  const weights = mainIdx.map((index) => (rows[index]!.role === 'field-heavy' ? (hasNonElephantField ? 1 : 2) : 2));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  mainIdx.forEach((index, order) => {
    out[index] = weightSum > 0 ? (mainRest * weights[order]!) / weightSum : 0;
  });
  return out;
}

export function evalVillagersFromSpend(
  summary: SteadyProbeSummary,
  spend: Record<GatherRes, number>,
): { totalCont: number; baseVillagers: number; reseedVillagers: number; totalVillagers: number } {
  const byproductIncoming: Record<GatherRes, number> = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  let baseCont = 0;
  let baseVillagers = 0;
  let foodNetGap = 0;
  for (const res of summary.topoOrder) {
    const gap = Math.max(0, spend[res] - summary.external[res] - byproductIncoming[res]);
    if (res === 'Food') foodNetGap = gap;
    const inc = summary.income[res];
    if (gap > 0 && inc > 0) {
      const v = gap / inc;
      baseCont += v;
      baseVillagers += Math.max(0, Math.ceil(v - EPS));
    }
    if (gap > 0 && summary.byproductEdges.length > 0) {
      for (const edge of summary.byproductEdges) {
        if (edge.source === res) byproductIncoming[edge.target] += gap * edge.ratio;
      }
    }
  }
  let reseedCont = 0;
  let reseedVillagers = 0;
  if (summary.closeFarmReseed && summary.canModelReseed && summary.foodTask === 'farm' && foodNetGap > 0) {
    reseedCont = (foodNetGap * summary.farmWoodCost) / (summary.foodPerFarm * summary.income.Wood);
    reseedVillagers = Math.max(0, Math.ceil(reseedCont - EPS));
  }
  return {
    totalCont: baseCont + reseedCont,
    baseVillagers,
    reseedVillagers,
    totalVillagers: baseVillagers + reseedVillagers,
  };
}

export function spendForCounts(summary: SteadyProbeSummary, counts: readonly number[]): Record<GatherRes, number> {
  const spend: Record<GatherRes, number> = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  for (let i = 0; i < summary.lines.length; i += 1) {
    const line = summary.lines[i]!;
    const batchesPerMin = ratePerMinute(counts[i]!, line.seconds);
    for (const res of RES_KEYS) spend[res] += line.costPerBatch[res] * batchesPerMin;
  }
  return spend;
}

function clampBuildingCount(value: number): number {
  return Math.min(BUILDING_LIMIT, Math.max(1, value));
}

function buildCandidateVectors(theoreticalCounts: readonly (number | null)[]): { vectors: number[][]; lower: number[] } {
  const lower: number[] = [];
  const upper: number[] = [];
  const rounded: number[] = [];
  let product = 1;
  for (const t of theoreticalCounts) {
    const safe = t !== null && Number.isFinite(t) && t > 0 ? t : 1;
    const lo = clampBuildingCount(Math.floor(safe));
    const hi = clampBuildingCount(Math.ceil(safe));
    const rd = clampBuildingCount(Math.round(safe));
    lower.push(lo);
    upper.push(hi);
    rounded.push(rd);
    if (lo !== hi && product <= MAX_CARTESIAN_CANDIDATES) product *= 2;
  }
  if (product <= MAX_CARTESIAN_CANDIDATES) {
    let vectors: number[][] = [[]];
    for (let i = 0; i < lower.length; i += 1) {
      const choices = lower[i] === upper[i] ? [lower[i]!] : [lower[i]!, upper[i]!];
      const next: number[][] = [];
      for (const prefix of vectors) {
        for (const choice of choices) next.push([...prefix, choice]);
      }
      vectors = next;
    }
    return { vectors, lower };
  }
  const seen = new Set<string>();
  const vectors: number[][] = [];
  const push = (vec: number[]) => {
    const key = vec.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    vectors.push(vec);
  };
  push(lower);
  push(upper);
  push(rounded);
  for (let i = 0; i < rounded.length; i += 1) {
    if (lower[i] !== rounded[i]) {
      const flip = [...rounded];
      flip[i] = lower[i]!;
      push(flip);
    }
    if (upper[i] !== rounded[i]) {
      const flip = [...rounded];
      flip[i] = upper[i]!;
      push(flip);
    }
  }
  return { vectors, lower };
}

function evaluateDiscreteCandidate(
  summary: SteadyProbeSummary,
  counts: number[],
  targetMinutes: number,
  pvMilli: number,
  popPoolMilli: number,
  minExactMilli: number,
  constraints: readonly FormationPopRowConstraint[],
  roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined,
  maxPop?: number,
): CandidateEval | null {
  const vil = evalVillagersFromSpend(summary, spendForCounts(summary, counts));
  const villagerPopMilli = vil.totalVillagers * pvMilli;
  if (villagerPopMilli >= popPoolMilli) return null;
  const remainingPopMilli = popPoolMilli - villagerPopMilli;
  if (remainingPopMilli < minExactMilli) return null;
  const alloc = allocateFormationPop(4, remainingPopMilli / 1000, constraints, { roleOverrides, ...(maxPop !== undefined ? { maxPop } : {}) });
  if (!alloc.ok) return null;
  let actualRebuild = 0;
  for (let i = 0; i < counts.length; i += 1) {
    const line = summary.lines[i]!;
    const perMinute = ratePerMinute(counts[i]!, line.seconds) * line.trainCount;
    if (!(perMinute > 0) || !Number.isFinite(perMinute)) return null;
    const minutes = alloc.rows[i]!.qty / perMinute;
    if (!(minutes > 0) || !Number.isFinite(minutes)) return null;
    if (minutes > actualRebuild) actualRebuild = minutes;
  }
  if (!(actualRebuild > 0) || !Number.isFinite(actualRebuild)) return null;
  return {
    counts,
    logErr: Math.abs(Math.log(actualRebuild / targetMinutes)),
    absErr: Math.abs(actualRebuild - targetMinutes),
    totalQty: alloc.totalQty,
    totalBldg: counts.reduce((sum, count) => sum + count, 0),
    villagerPopMilli,
  };
}

function isBetterCandidate(a: CandidateEval, b: CandidateEval): boolean {
  if (Math.abs(a.logErr - b.logErr) > TIE_EPS) return a.logErr < b.logErr;
  if (Math.abs(a.absErr - b.absErr) > TIE_EPS) return a.absErr < b.absErr;
  if (a.totalQty !== b.totalQty) return a.totalQty > b.totalQty;
  if (a.totalBldg !== b.totalBldg) return a.totalBldg < b.totalBldg;
  for (let i = 0; i < a.counts.length; i += 1) {
    if (a.counts[i] !== b.counts[i]) return a.counts[i]! < b.counts[i]!;
  }
  return false;
}

function pickBestCandidate(list: readonly CandidateEval[]): CandidateEval {
  let best = list[0]!;
  for (let i = 1; i < list.length; i += 1) {
    if (isBetterCandidate(list[i]!, best)) best = list[i]!;
  }
  return best;
}

function trimCountsFast(
  summary: SteadyProbeSummary,
  initialCounts: readonly number[],
  theoreticalCounts: readonly (number | null)[],
  pvMilli: number,
  popPoolMilli: number,
  minExactMilli: number,
  constraints: readonly FormationPopRowConstraint[],
  roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined,
  maxPop?: number,
): { readonly counts: number[]; readonly totalQty: number | null } {
  const counts = [...initialCounts];
  for (let guard = 0; guard < 1200; guard += 1) {
    const vil = evalVillagersFromSpend(summary, spendForCounts(summary, counts));
    if (vil.totalVillagers * pvMilli + minExactMilli <= popPoolMilli) break;
    let picked = -1;
    let bestOverflow = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i]! <= 1) continue;
      const overflow = counts[i]! - (theoreticalCounts[i] ?? counts[i]!);
      if (overflow > bestOverflow) {
        bestOverflow = overflow;
        picked = i;
      }
    }
    if (picked < 0) break;
    counts[picked] = counts[picked]! - 1;
  }
  const vil = evalVillagersFromSpend(summary, spendForCounts(summary, counts));
  const villagerPopMilli = vil.totalVillagers * pvMilli;
  if (villagerPopMilli >= popPoolMilli) return { counts, totalQty: null };
  const remainingPopMilli = popPoolMilli - villagerPopMilli;
  if (remainingPopMilli < minExactMilli) return { counts, totalQty: null };
  const alloc = allocateFormationPop(4, remainingPopMilli / 1000, constraints, { roleOverrides, ...(maxPop !== undefined ? { maxPop } : {}) });
  return { counts, totalQty: alloc.ok ? alloc.totalQty : null };
}

export function solveContinuousAndLand(params: {
  readonly summary: SteadyProbeSummary;
  readonly metas: readonly SteadyRowMeta[];
  readonly constraints: readonly FormationPopRowConstraint[];
  readonly roleOverrides: Readonly<Record<string, FormationBatchRole>> | undefined;
  readonly steady: FormationSteadyQueryValues;
  readonly pvMilli: number;
  readonly popPoolMilli: number;
  readonly minExactMilli: number;
  readonly baselineGuard?: { readonly totalQty: number; readonly counts: readonly number[] } | null;
  readonly isBaseline?: boolean;
  readonly maxPop?: number;
}): SteadySolvePlan & { readonly bestTotalQty: number | null } {
  const { summary, metas, constraints, roleOverrides, steady, pvMilli, popPoolMilli, minExactMilli, baselineGuard, isBaseline, maxPop } = params;
  const pv = pvMilli / 1000;
  const continuousRows: ContinuousRow[] = metas.map((m) => ({ unitId: m.unitId, role: m.role, popPerUnit: m.popPerUnit, maxPop: m.maxPop }));
  const continuousAt = (armyPop: number) => continuousDistribution(continuousRows, armyPop);
  const spendForArmyAtPace = (armyPop: number, pace: number): Record<GatherRes, number> => {
    const dist = continuousAt(armyPop);
    const spend: Record<GatherRes, number> = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
    for (let i = 0; i < metas.length; i += 1) {
      const m = metas[i]!;
      const batchesPerMin = dist[i]! / (pace * m.popPerUnit * m.trainCount);
      for (const res of RES_KEYS) spend[res] += m.costPerBatch[res] * batchesPerMin;
    }
    return spend;
  };
  const scaleSpend = (spend: Record<GatherRes, number>, factor: number): Record<GatherRes, number> => ({
    Food: spend.Food * factor,
    Wood: spend.Wood * factor,
    Gold: spend.Gold * factor,
    Stone: spend.Stone * factor,
  });

  const hasUncappedMain = metas.some((meta) => meta.role === 'field' || meta.role === 'field-heavy');
  const cappedMaxPop = metas.reduce((sum, meta) => sum + (Number.isFinite(meta.maxPop) ? meta.maxPop : 0), 0);
  const popPool = popPoolMilli / 1000;
  const maxArmyPop = hasUncappedMain ? popPool : Math.min(popPool, cappedMaxPop);

  let theoreticalRebuildMinutes: number | null = null;
  let targetArmyPop = 0;
  if (steady.mode !== 'bldg' && popPoolMilli >= minExactMilli && popPoolMilli > 0) {
    if (steady.mode === 'pace') {
      const pace = steady.paceMinutes;
      const totalUse = (armyPop: number) => armyPop + pv * evalVillagersFromSpend(summary, spendForArmyAtPace(armyPop, pace)).totalCont;
      if (totalUse(maxArmyPop) <= popPool) targetArmyPop = maxArmyPop;
      else {
        let lo = 0;
        let hi = maxArmyPop;
        for (let step = 0; step < 64; step += 1) {
          const mid = (lo + hi) / 2;
          if (totalUse(mid) <= popPool) lo = mid;
          else hi = mid;
        }
        targetArmyPop = lo;
      }
      theoreticalRebuildMinutes = pace;
    } else {
      targetArmyPop = Math.min(maxArmyPop, Math.max(0, popPool - steady.splitVillagerPop));
      const targetVil = steady.splitVillagerPop / pv;
      const spendAt1 = spendForArmyAtPace(targetArmyPop, 1);
      const totalSpendAt1 = RES_KEYS.reduce((s, r) => s + spendAt1[r], 0);
      if (targetArmyPop > 0 && targetVil > 0 && totalSpendAt1 > 0) {
        if (!summary.supplyActive) {
          const vAt1 = evalVillagersFromSpend(summary, spendAt1).totalCont;
          theoreticalRebuildMinutes = vAt1 > 0 && Number.isFinite(vAt1) ? vAt1 / targetVil : null;
        } else {
          const vilAtPace = (p: number) => evalVillagersFromSpend(summary, scaleSpend(spendAt1, 1 / p)).totalCont;
          const fLo = vilAtPace(SPLIT_P_MIN);
          if (Number.isFinite(fLo) && fLo >= targetVil) {
            let hi = 10;
            while (hi < SPLIT_P_MAX && vilAtPace(hi) > targetVil) hi = Math.min(SPLIT_P_MAX, hi * 2);
            const fHi = vilAtPace(hi);
            if (Number.isFinite(fHi) && fHi <= targetVil) {
              let lo = SPLIT_P_MIN;
              for (let step = 0; step < 64; step += 1) {
                const mid = (lo + hi) / 2;
                if (vilAtPace(mid) >= targetVil) lo = mid;
                else hi = mid;
              }
              theoreticalRebuildMinutes = (lo + hi) / 2;
            }
          }
        }
      }
    }
  }

  const theoreticalDistribution = steady.mode === 'bldg' ? metas.map(() => 0) : continuousAt(targetArmyPop);
  if (steady.mode === 'bldg') {
    return {
      theoreticalRebuildMinutes: null,
      theoreticalDistribution,
      theoreticalCounts: metas.map(() => null),
      selectedCounts: metas.map(() => 1),
      needsTrim: false,
      bestTotalQty: null,
    };
  }
  if (theoreticalRebuildMinutes === null || !Number.isFinite(theoreticalRebuildMinutes) || theoreticalRebuildMinutes <= 0) {
    return {
      theoreticalRebuildMinutes: null,
      theoreticalDistribution,
      theoreticalCounts: metas.map(() => null),
      selectedCounts: metas.map(() => 1),
      needsTrim: false,
      bestTotalQty: null,
    };
  }

  const theoreticalCounts = metas.map((meta, index) => {
    const denom = theoreticalRebuildMinutes! * meta.popPerUnit * meta.perMinPerBldg;
    return denom > 0 && Number.isFinite(denom) ? theoreticalDistribution[index]! / denom : null;
  });

  const { vectors, lower } = buildCandidateVectors(theoreticalCounts);
  const feasible: CandidateEval[] = [];
  for (const counts of vectors) {
    const evaluated = evaluateDiscreteCandidate(
      summary, counts, theoreticalRebuildMinutes, pvMilli, popPoolMilli, minExactMilli, constraints, roleOverrides, maxPop,
    );
    if (evaluated) feasible.push(evaluated);
  }
  if (!feasible.length) {
    if (isBaseline) {
      const fastTrim = trimCountsFast(summary, lower, theoreticalCounts, pvMilli, popPoolMilli, minExactMilli, constraints, roleOverrides, maxPop);
      return {
        theoreticalRebuildMinutes,
        theoreticalDistribution,
        theoreticalCounts,
        selectedCounts: fastTrim.counts,
        needsTrim: true,
        bestTotalQty: fastTrim.totalQty,
      };
    }
    if (baselineGuard) {
      const fastTrim = trimCountsFast(summary, lower, theoreticalCounts, pvMilli, popPoolMilli, minExactMilli, constraints, roleOverrides, maxPop);
      if (fastTrim.totalQty === null || fastTrim.totalQty < baselineGuard.totalQty) {
        const baseCandidate = evaluateDiscreteCandidate(
          summary, [...baselineGuard.counts], theoreticalRebuildMinutes, pvMilli, popPoolMilli, minExactMilli, constraints, roleOverrides, maxPop,
        );
        if (baseCandidate && baseCandidate.totalQty >= baselineGuard.totalQty) {
          return {
            theoreticalRebuildMinutes,
            theoreticalDistribution,
            theoreticalCounts,
            selectedCounts: [...baselineGuard.counts],
            needsTrim: false,
            bestTotalQty: baseCandidate.totalQty,
          };
        }
      }
    }
    return {
      theoreticalRebuildMinutes,
      theoreticalDistribution,
      theoreticalCounts,
      selectedCounts: lower,
      needsTrim: true,
      bestTotalQty: null,
    };
  }

  let winner: CandidateEval;
  if (baselineGuard) {
    const ge = feasible.filter((item) => item.totalQty >= baselineGuard.totalQty);
    if (ge.length > 0) winner = pickBestCandidate(ge);
    else {
      const baseCandidate = evaluateDiscreteCandidate(
        summary, [...baselineGuard.counts], theoreticalRebuildMinutes, pvMilli, popPoolMilli, minExactMilli, constraints, roleOverrides, maxPop,
      );
      winner = baseCandidate && baseCandidate.totalQty >= baselineGuard.totalQty ? baseCandidate : pickBestCandidate(feasible);
    }
  } else {
    winner = pickBestCandidate(feasible);
  }
  return {
    theoreticalRebuildMinutes,
    theoreticalDistribution,
    theoreticalCounts,
    selectedCounts: winner.counts,
    needsTrim: false,
    bestTotalQty: winner.totalQty,
  };
}
