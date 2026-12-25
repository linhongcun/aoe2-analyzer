/**
 * 沙盘二期（Issue 2388）多圈农田走距阶梯、有效农田锚点统计、自动补农田交存点与四类延展统一择优纯领域模块。
 * 零 React / CORE / JSON 依赖；集中存放文明农田锚点映射以严格遵守 buildSim815 词法守卫。
 */
import type { Stock } from './buildSim';
import type { SelectedAutoCampCandidate } from './buildSimCampPayback';
import { FOLWARK_IDS, MILL_IDS, type ExpandableCampTask } from './buildSimCampSlots';
import {
  TOWN_CENTER_IDS,
  WOODLINE_DEGRADATION_CONFIG,
  isSettlementBuilding,
  type CampAssignmentTask,
  type MuleRelocateEvalResult,
  type WoodlineRefreshEvalResult,
} from './buildSimWoodline';

export type FarmRingIndex = 0 | 1 | 2;

export interface FarmRingEndSummary {
  readonly anchors: number;
  readonly activeFarmers: number;
  readonly ringCounts: readonly [number, number, number];
  readonly directDeposit: boolean;
}

export interface FarmPlotEndLike {
  readonly active: boolean;
  readonly remainingFood: number;
  readonly ownerWorkerId: number | null;
}

/** 终点实际在岗农田匹配：可工作有粮田与合格未借工未受扰农夫真实配对（issue 2587）。 */
export function summarizeEndFarmRings(input: {
  readonly anchors: number;
  readonly eligibleFarmerIds: readonly number[];
  readonly farmPlots: readonly FarmPlotEndLike[] | null;
  readonly directDeposit: boolean;
}): FarmRingEndSummary {
  const { anchors, eligibleFarmerIds, farmPlots, directDeposit } = input;
  let activeFarmers: number;
  if (farmPlots === null) {
    activeFarmers = eligibleFarmerIds.length;
  } else {
    const eligibleSet = new Set(eligibleFarmerIds);
    let boundCount = 0;
    let unassignedWorkable = 0;
    for (let i = 0; i < farmPlots.length; i++) {
      const p = farmPlots[i]!;
      if (!p.active || !(p.remainingFood > 1e-9)) continue;
      if (p.ownerWorkerId !== null) {
        if (eligibleSet.has(p.ownerWorkerId)) boundCount++;
      } else {
        unassignedWorkable++;
      }
    }
    const unmatchedEligible = Math.max(0, eligibleFarmerIds.length - boundCount);
    activeFarmers = boundCount + Math.min(unassignedWorkable, unmatchedEligible);
  }
  let ringCounts: readonly [number, number, number];
  if (activeFarmers <= 0) {
    ringCounts = [0, 0, 0];
  } else if (!Number.isFinite(anchors) || anchors <= 0) {
    ringCounts = [0, 0, activeFarmers];
  } else {
    const a = Math.floor(anchors);
    const r1 = Math.min(activeFarmers, FARM_RING_CONFIG.ring1PerAnchor * a);
    const r2 = Math.min(activeFarmers - r1, FARM_RING_CONFIG.ring2PerAnchor * a);
    ringCounts = [r1, r2, activeFarmers - r1 - r2];
  }
  return { anchors: Math.max(0, Math.floor(Number.isFinite(anchors) ? anchors : 0)), activeFarmers, ringCounts, directDeposit };
}

export const FARM_RING_CONFIG = {
  ring1PerAnchor: 8,
  ring2PerAnchor: 12,
  extraTilesByRing: [0.0, 3.0, 6.0] as readonly [number, number, number],
  fallbackRingWhenZeroAnchors: 2 as FarmRingIndex,
  inPlotWalkTilesPerFood: 0.25,
  edgeOffsetTiles: 1.0,
  baseSupplyCap: 0.4,
  autoAnchorSafetyMargin: 1.15,
  minWoodReserveAfterAnchor: 120,
} as const;

const MULE_CART_CIVS: ReadonlySet<string> = new Set(['Armenians', 'Georgians']);
const SETTLEMENT_CIVS: ReadonlySet<string> = new Set(['Incas', 'Mapuche', 'Muisca', 'Tupi']);
const FOLWARK_CIVS: ReadonlySet<string> = new Set(['Poles']);
const KHMER_CIV = 'Khmer';

export function isMuleCartCiv(civ: string): boolean {
  return MULE_CART_CIVS.has(civ);
}

export function isSettlementCiv(civ: string): boolean {
  return SETTLEMENT_CIVS.has(civ);
}

export function isKhmerCiv(civ: string): boolean {
  return civ === KHMER_CIV;
}

/** 文明对应的延展自动补农田交存点建筑 ID（56 国全覆盖，隔离于 buildSim.ts 正文之外）。 */
export function resolveFarmAnchorBuildingForCiv(civ: string): number {
  if (FOLWARK_CIVS.has(civ)) return 1734;
  if (SETTLEMENT_CIVS.has(civ)) return 2556;
  return 68;
}

export function farmRingForOrdinal(ordinal0Based: number, farmAnchors: number): FarmRingIndex {
  if (!Number.isFinite(farmAnchors) || farmAnchors <= 0) return FARM_RING_CONFIG.fallbackRingWhenZeroAnchors;
  const a = Math.floor(farmAnchors);
  const idx = Number.isFinite(ordinal0Based) ? Math.max(0, Math.floor(ordinal0Based)) : 0;
  const cap1 = FARM_RING_CONFIG.ring1PerAnchor * a;
  if (idx < cap1) return 0;
  const cap2 = cap1 + FARM_RING_CONFIG.ring2PerAnchor * a;
  if (idx < cap2) return 1;
  return 2;
}

export function farmRingExtraWalkTiles(ring: FarmRingIndex, farmNoWalk = false): number {
  if (farmNoWalk) return 0;
  return FARM_RING_CONFIG.extraTilesByRing[ring];
}

export interface CalibratedFarmRingInput {
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly nearTiles: number;
  readonly ring: FarmRingIndex;
  readonly farmNoWalk?: boolean;
  readonly supplyCap?: number;
}

export interface CalibratedFarmRingTrip {
  readonly ring: FarmRingIndex;
  readonly extraRingTiles: number;
  readonly dropWalkTiles: number;
  readonly dropSec: number;
  readonly rawRate: number;
  readonly effectiveRate: number;
  readonly cycleSec: number;
  readonly gatherSec: number;
  readonly fillRate: number;
  readonly directDeposit: boolean;
}

export function calibratedFarmRingTrip(input: CalibratedFarmRingInput): CalibratedFarmRingTrip {
  const farmNoWalk = !!input.farmNoWalk;
  const supplyCap = input.supplyCap ?? FARM_RING_CONFIG.baseSupplyCap;
  const extraRingTiles = farmRingExtraWalkTiles(input.ring, farmNoWalk);
  if (!(input.workRate > 0) || !(input.carry > 0) || !(input.speed > 0)) {
    return {
      ring: input.ring,
      extraRingTiles,
      dropWalkTiles: 0,
      dropSec: 0,
      rawRate: 0,
      effectiveRate: 0,
      cycleSec: 0,
      gatherSec: 0,
      fillRate: 0,
      directDeposit: farmNoWalk,
    };
  }
  const near = Math.max(0, input.nearTiles);
  const workSec = input.carry / input.workRate;
  const inFarmWalkSec = (FARM_RING_CONFIG.inPlotWalkTilesPerFood * input.carry) / input.speed;
  const dropWalkTiles = farmNoWalk ? 0 : near + FARM_RING_CONFIG.edgeOffsetTiles + extraRingTiles;
  const dropSec = dropWalkTiles / input.speed;
  const rawRate = input.carry / (workSec + inFarmWalkSec + 2 * dropSec);
  const effectiveRate = Number.isFinite(supplyCap) ? Math.min(rawRate, supplyCap) : rawRate;
  const cycleSec = effectiveRate > 1e-9 ? input.carry / effectiveRate : 0;
  const gatherSec = Math.max(1e-9, cycleSec - 2 * dropSec);
  const fillRate = effectiveRate > 1e-9 ? (farmNoWalk ? effectiveRate : input.carry / gatherSec) : 0;
  return {
    ring: input.ring,
    extraRingTiles,
    dropWalkTiles,
    dropSec,
    rawRate,
    effectiveRate,
    cycleSec,
    gatherSec,
    fillRate,
    directDeposit: farmNoWalk,
  };
}

export interface MultiRingFarmRateSummary {
  readonly farmCount: number;
  readonly farmAnchors: number;
  readonly ringCounts: readonly [number, number, number];
  readonly totalPerSec: number;
  readonly totalPerMin: number;
  readonly avgPerVilPerMin: number;
}

export function computeMultiRingFarmRates(input: {
  readonly farmCount: number;
  readonly farmAnchors: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly nearTiles: number;
  readonly farmNoWalk?: boolean;
  readonly depositBonusMul?: number;
  readonly resolveEffectiveRate?: (rawRate: number) => number;
}): MultiRingFarmRateSummary {
  const { farmCount, farmAnchors, workRate, carry, speed, nearTiles, farmNoWalk = false, depositBonusMul = 1, resolveEffectiveRate } = input;
  const n = Math.max(0, Math.floor(farmCount));
  if (n <= 0) {
    return { farmCount: 0, farmAnchors, ringCounts: [0, 0, 0], totalPerSec: 0, totalPerMin: 0, avgPerVilPerMin: 0 };
  }
  const perRingEff: [number, number, number] = [0, 0, 0];
  for (const ring of [0, 1, 2] as const) {
    const trip = calibratedFarmRingTrip({
      workRate,
      carry,
      speed,
      nearTiles,
      ring,
      farmNoWalk,
      supplyCap: resolveEffectiveRate ? Number.POSITIVE_INFINITY : FARM_RING_CONFIG.baseSupplyCap,
    });
    const eff = resolveEffectiveRate ? resolveEffectiveRate(trip.rawRate) : trip.effectiveRate;
    perRingEff[ring] = eff * depositBonusMul;
  }
  let c0 = 0;
  let c1 = 0;
  let c2 = 0;
  if (farmNoWalk) {
    c0 = n;
  } else if (farmAnchors <= 0) {
    c2 = n;
  } else {
    const a = Math.floor(farmAnchors);
    c0 = Math.min(n, FARM_RING_CONFIG.ring1PerAnchor * a);
    c1 = Math.min(n - c0, FARM_RING_CONFIG.ring2PerAnchor * a);
    c2 = Math.max(0, n - c0 - c1);
  }
  const totalPerSec = c0 * perRingEff[0] + c1 * perRingEff[1] + c2 * perRingEff[2];
  return {
    farmCount: n,
    farmAnchors,
    ringCounts: [c0, c1, c2],
    totalPerSec,
    totalPerMin: totalPerSec * 60,
    avgPerVilPerMin: (totalPerSec * 60) / n,
  };
}

export interface AutoFarmAnchorEvalInput {
  readonly activeFarmers: number;
  readonly currentFarmAnchors: number;
  readonly farmAnchorsInFlight: number;
  readonly farmNoWalk: boolean;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly nearTiles: number;
  readonly depositBonusMul?: number;
  readonly resolveEffectiveRate?: (rawRate: number) => number;
  readonly anchorCost: Readonly<Stock>;
  readonly anchorBuildTimeSec: number;
  readonly builderMultiplier?: number;
  readonly remainingWindowSec: number;
  readonly margin?: number;
}

export type AutoFarmAnchorRejectReason =
  | 'ok'
  | 'khmer_no_walk'
  | 'already_building'
  | 'no_outer_ring_overflow'
  | 'window_shorter_than_build'
  | 'negative_or_below_margin_payback';

export interface AutoFarmAnchorEvalResult {
  readonly shouldBuild: boolean;
  readonly rejectReason: AutoFarmAnchorRejectReason;
  readonly deltaFoodRatePerSec: number;
  readonly anchorCostEquiv: number;
  readonly builderOpportunityCost: number;
  readonly effectiveBuildSec: number;
  readonly remainingGatherSec: number;
  readonly expectedGrossGain: number;
  readonly requiredGrossGain: number;
  readonly expectedNetGain: number;
}

export function evaluateAutoFarmAnchor(input: AutoFarmAnchorEvalInput): AutoFarmAnchorEvalResult {
  const zeroOut = (rejectReason: AutoFarmAnchorRejectReason): AutoFarmAnchorEvalResult => ({
    shouldBuild: false,
    rejectReason,
    deltaFoodRatePerSec: 0,
    anchorCostEquiv: 0,
    builderOpportunityCost: 0,
    effectiveBuildSec: 0,
    remainingGatherSec: 0,
    expectedGrossGain: 0,
    requiredGrossGain: 0,
    expectedNetGain: 0,
  });
  if (input.farmNoWalk) return zeroOut('khmer_no_walk');
  if (input.farmAnchorsInFlight > 0) return zeroOut('already_building');
  const cap1 = Math.max(0, Math.floor(input.currentFarmAnchors)) * FARM_RING_CONFIG.ring1PerAnchor;
  if (input.activeFarmers <= cap1) return zeroOut('no_outer_ring_overflow');

  const effectiveBuildSec = input.anchorBuildTimeSec / Math.max(1e-9, input.builderMultiplier ?? 1);
  const remainingGatherSec = Math.max(0, input.remainingWindowSec - effectiveBuildSec);
  if (remainingGatherSec <= 1e-9) return zeroOut('window_shorter_than_build');

  const before = computeMultiRingFarmRates({
    farmCount: input.activeFarmers,
    farmAnchors: input.currentFarmAnchors,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    nearTiles: input.nearTiles,
    farmNoWalk: false,
    depositBonusMul: input.depositBonusMul,
    resolveEffectiveRate: input.resolveEffectiveRate,
  });
  const after = computeMultiRingFarmRates({
    farmCount: input.activeFarmers,
    farmAnchors: input.currentFarmAnchors + 1,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    nearTiles: input.nearTiles,
    farmNoWalk: false,
    depositBonusMul: input.depositBonusMul,
    resolveEffectiveRate: input.resolveEffectiveRate,
  });
  const deltaFoodRatePerSec = Math.max(0, after.totalPerSec - before.totalPerSec);
  if (deltaFoodRatePerSec <= 1e-9) return zeroOut('no_outer_ring_overflow');

  const outerRing = farmRingForOrdinal(input.activeFarmers - 1, input.currentFarmAnchors);
  const outerTrip = calibratedFarmRingTrip({
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    nearTiles: input.nearTiles,
    ring: outerRing,
    farmNoWalk: false,
    supplyCap: input.resolveEffectiveRate ? Number.POSITIVE_INFINITY : FARM_RING_CONFIG.baseSupplyCap,
  });
  const outerRate =
    (input.resolveEffectiveRate ? input.resolveEffectiveRate(outerTrip.rawRate) : outerTrip.effectiveRate) *
    (input.depositBonusMul ?? 1);
  const builderOpportunityCost = outerRate * effectiveBuildSec;
  const anchorCostEquiv = input.anchorCost.food + input.anchorCost.wood + input.anchorCost.gold + input.anchorCost.stone;
  const totalCost = anchorCostEquiv + builderOpportunityCost;
  const margin = input.margin ?? FARM_RING_CONFIG.autoAnchorSafetyMargin;
  const expectedGrossGain = deltaFoodRatePerSec * remainingGatherSec;
  const requiredGrossGain = totalCost * margin;
  const expectedNetGain = expectedGrossGain - totalCost;
  const shouldBuild = expectedGrossGain + 1e-9 >= requiredGrossGain;

  return {
    shouldBuild,
    rejectReason: shouldBuild ? 'ok' : 'negative_or_below_margin_payback',
    deltaFoodRatePerSec,
    anchorCostEquiv,
    builderOpportunityCost,
    effectiveBuildSec,
    remainingGatherSec,
    expectedGrossGain,
    requiredGrossGain,
    expectedNetGain,
  };
}

/** 严格单一真源统计有效农田交存锚点数 A_farm（严禁计入骡车、木矿聚落、未绑定聚落或退役聚落）。 */
export function countEligibleFarmAnchorsFromEntities(
  built: ReadonlyMap<number, number>,
  camps: readonly { readonly buildingId: number; readonly status: string; readonly task: CampAssignmentTask | null }[],
): number {
  let total = 0;
  for (let i = 0; i < TOWN_CENTER_IDS.length; i++) total += built.get(TOWN_CENTER_IDS[i]!) ?? 0;
  for (let i = 0; i < MILL_IDS.length; i++) total += built.get(MILL_IDS[i]!) ?? 0;
  for (let i = 0; i < FOLWARK_IDS.length; i++) total += built.get(FOLWARK_IDS[i]!) ?? 0;
  for (let i = 0; i < camps.length; i++) {
    const c = camps[i]!;
    if (c.status === 'active' && isSettlementBuilding(c.buildingId) && (c.task === 'berries' || c.task === 'farm')) {
      total += 1;
    }
  }
  return total;
}

export type Phase2AutoActionCandidate =
  | { readonly kind: 'auto_camp'; readonly task: ExpandableCampTask; readonly chosen: SelectedAutoCampCandidate; readonly expectedNetGain: number }
  | {
      readonly kind: 'auto_wood_refresh';
      readonly campId: number;
      readonly zoneIndex: number;
      readonly buildingId: number;
      readonly campCost: Readonly<Stock>;
      readonly evaluation: WoodlineRefreshEvalResult;
      readonly expectedNetGain: number;
    }
  | {
      readonly kind: 'mule_relocate';
      readonly campId: number;
      readonly zoneIndex: number;
      readonly downtimeSec: number;
      readonly evaluation: MuleRelocateEvalResult;
      readonly expectedNetGain: number;
    }
  | {
      readonly kind: 'auto_farm_anchor';
      readonly buildingId: number;
      readonly anchorCost: Readonly<Stock>;
      readonly evaluation: AutoFarmAnchorEvalResult;
      readonly expectedNetGain: number;
    };

const EPS = 1e-9;

function canAffordWithReserves(stock: Readonly<Stock>, cost: Readonly<Stock>, minWoodReserve: number, minFoodReserve: number): boolean {
  if (
    stock.food + EPS < cost.food ||
    stock.wood + EPS < cost.wood ||
    stock.gold + EPS < cost.gold ||
    stock.stone + EPS < cost.stone
  ) {
    return false;
  }
  if (stock.wood - cost.wood + EPS < minWoodReserve) return false;
  if (cost.food > 0 && stock.food - cost.food + EPS < minFoodReserve) return false;
  return true;
}

function candidateTieRank(c: Phase2AutoActionCandidate): number {
  if (c.kind === 'auto_camp') return c.task === 'wood' ? 0 : c.task === 'gold' ? 1 : 2;
  if (c.kind === 'auto_wood_refresh') return 3;
  if (c.kind === 'mule_relocate') return 4;
  return 5;
}

/**
 * 四类互斥自动调度单 tick 择优器（同值破平序：auto_camp(wood/gold/stone) -> auto_wood_refresh -> mule_relocate -> auto_farm_anchor）。
 */
export function selectBestPhase2AutoAction(
  stock: Readonly<Stock>,
  candidates: readonly Phase2AutoActionCandidate[],
): Phase2AutoActionCandidate | null {
  let best: Phase2AutoActionCandidate | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    if (c.kind === 'auto_wood_refresh') {
      if (!c.evaluation.shouldRefresh) continue;
      if (
        !canAffordWithReserves(
          stock,
          c.campCost,
          WOODLINE_DEGRADATION_CONFIG.minWoodReserveAfterAction,
          WOODLINE_DEGRADATION_CONFIG.minFoodReserveAfterAction,
        )
      ) {
        continue;
      }
    } else if (c.kind === 'mule_relocate') {
      if (!c.evaluation.shouldRelocate) continue;
    } else if (c.kind === 'auto_farm_anchor') {
      if (!c.evaluation.shouldBuild) continue;
      if (
        !canAffordWithReserves(
          stock,
          c.anchorCost,
          FARM_RING_CONFIG.minWoodReserveAfterAnchor,
          WOODLINE_DEGRADATION_CONFIG.minFoodReserveAfterAction,
        )
      ) {
        continue;
      }
    }
    if (
      !best ||
      c.expectedNetGain > best.expectedNetGain + EPS ||
      (Math.abs(c.expectedNetGain - best.expectedNetGain) <= EPS && candidateTieRank(c) < candidateTieRank(best))
    ) {
      best = c;
    }
  }
  return best;
}
