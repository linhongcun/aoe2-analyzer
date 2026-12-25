/**
 * 沙盘二期（Issue 2388）林线累计毛消耗、玛雅耐久折算、固定木营地局部刷新与伐木骡车零费前移纯领域模块。
 * 零 React / CORE / JSON 依赖，严格对齐 PHASE2-CONTRACT.ts 冻结契约与标定常数。
 */
import type { Stock } from './buildSim';
import {
  FOLWARK_IDS,
  LUMBER_CAMP_IDS,
  MILL_IDS,
  MINING_CAMP_IDS,
  MULE_CART_IDS,
  SETTLEMENT_IDS,
  campDropWalkTiles,
  type CampResourceTask,
} from './buildSimCampSlots';

export type CampAssignmentTask = CampResourceTask | 'farm';

export const CAMP_ASSIGNMENT_LABEL_ZH: Readonly<Record<CampAssignmentTask, string>> = {
  wood: '伐木',
  gold: '采金',
  stone: '采石',
  berries: '采果',
  farm: '农田',
};

export const TOWN_CENTER_IDS = [109, 71, 141, 142] as const;

export const FIXED_WOOD_CAMP_IDS: ReadonlySet<number> = new Set<number>([...LUMBER_CAMP_IDS, ...SETTLEMENT_IDS]);

export const FARM_ANCHOR_ASSIGNABLE_BUILDING_IDS: ReadonlySet<number> = new Set<number>([
  ...MILL_IDS,
  ...FOLWARK_IDS,
  ...SETTLEMENT_IDS,
]);

export const CAMP_ASSIGNMENT_ALLOWED_TASKS_BY_BUILDING: Readonly<Record<number, readonly CampAssignmentTask[]>> = {
  562: ['wood'],
  563: ['wood'],
  564: ['wood'],
  565: ['wood'],
  584: ['gold', 'stone'],
  585: ['gold', 'stone'],
  586: ['gold', 'stone'],
  587: ['gold', 'stone'],
  68: ['berries', 'farm'],
  129: ['berries', 'farm'],
  130: ['berries', 'farm'],
  131: ['berries', 'farm'],
  1734: ['berries', 'farm'],
  1711: ['berries', 'farm'],
  1720: ['berries', 'farm'],
  1808: ['wood', 'gold', 'stone'],
  2556: ['wood', 'gold', 'stone', 'berries', 'farm'],
  2558: ['wood', 'gold', 'stone', 'berries', 'farm'],
  2560: ['wood', 'gold', 'stone', 'berries', 'farm'],
};

export function isCampAssignmentTask(task: string): task is CampAssignmentTask {
  return task === 'wood' || task === 'gold' || task === 'stone' || task === 'berries' || task === 'farm';
}

export function isFixedWoodCampBuilding(buildingId: number): boolean {
  return FIXED_WOOD_CAMP_IDS.has(buildingId);
}

export function isFarmAnchorAssignableBuilding(buildingId: number): boolean {
  return FARM_ANCHOR_ASSIGNABLE_BUILDING_IDS.has(buildingId);
}

export function allowedCampAssignmentsForBuilding(buildingId: number): readonly CampAssignmentTask[] {
  return CAMP_ASSIGNMENT_ALLOWED_TASKS_BY_BUILDING[buildingId] ?? [];
}

export function canBuildingServeCampAssignment(buildingId: number, task: CampAssignmentTask): boolean {
  return allowedCampAssignmentsForBuilding(buildingId).includes(task);
}

export function isMuleCartBuilding(buildingId: number): boolean {
  return MULE_CART_IDS.includes(buildingId as 1808);
}

export function isSettlementBuilding(buildingId: number): boolean {
  return buildingId === 2556 || buildingId === 2558 || buildingId === 2560;
}

export function isMiningCampBuilding(buildingId: number): boolean {
  return MINING_CAMP_IDS.includes(buildingId as 584 | 585 | 586 | 587);
}

export const WOODLINE_DEGRADATION_CONFIG = {
  layerGrossWood: 600,
  stepTilesPerLayer: 1.0,
  maxExtraTiles: 6.0,
  safetyMargin: 1.15,
  minWoodReserveAfterAction: 120,
  minFoodReserveAfterAction: 100,
} as const;

export function woodDropWalkTiles(rank: number, walkTiles: number, extraWoodlineTiles: number): number {
  const extra = Number.isFinite(extraWoodlineTiles)
    ? Math.min(WOODLINE_DEGRADATION_CONFIG.maxExtraTiles, Math.max(0, extraWoodlineTiles))
    : 0;
  return campDropWalkTiles('wood', rank, walkTiles, extra);
}

export function computeWoodlineGrossDelta(rawWoodDepositAmount: number, mayanWoodProductivityMul = 1): number {
  if (!(rawWoodDepositAmount > 0)) return 0;
  const mul = Number.isFinite(mayanWoodProductivityMul) && mayanWoodProductivityMul > 1e-9 ? mayanWoodProductivityMul : 1;
  return rawWoodDepositAmount / mul;
}

export function computeWoodlineExtraTiles(grossWoodExtracted: number): number {
  if (!Number.isFinite(grossWoodExtracted) || grossWoodExtracted <= 0) return 0;
  const layers = Math.floor(grossWoodExtracted / WOODLINE_DEGRADATION_CONFIG.layerGrossWood);
  return Math.min(WOODLINE_DEGRADATION_CONFIG.maxExtraTiles, layers * WOODLINE_DEGRADATION_CONFIG.stepTilesPerLayer);
}

export interface WoodlineZoneState {
  readonly campId: number;
  readonly zoneIndex: number;
  readonly buildingId: number;
  readonly grossWoodExtracted: number;
  readonly extraWoodlineTiles: number;
  readonly refreshInFlight: boolean;
  readonly relocatingUntil: number | null;
  readonly relocateStartedAt: number | null;
}

export interface WoodlineRefreshEvalInput {
  readonly campId: number;
  readonly zoneIndex: number;
  readonly buildingId: number;
  readonly zoneWorkerCount: number;
  readonly grossWoodExtracted: number;
  readonly extraWoodlineTiles: number;
  readonly refreshInFlight: boolean;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul?: number;
  readonly mayanWoodMul?: number;
  readonly walkTiles: number;
  readonly campCost: Readonly<Stock>;
  readonly campBuildTimeSec: number;
  readonly builderMultiplier?: number;
  readonly remainingWindowSec: number;
  readonly margin?: number;
}

export type WoodlineRefreshRejectReason =
  | 'ok'
  | 'not_fixed_wood_camp'
  | 'already_refreshing'
  | 'no_degradation'
  | 'no_workers'
  | 'window_shorter_than_build'
  | 'negative_or_below_margin_payback';

export interface WoodlineRefreshEvalResult {
  readonly shouldRefresh: boolean;
  readonly rejectReason: WoodlineRefreshRejectReason;
  readonly deltaGrossRatePerSec: number;
  readonly campCostEquiv: number;
  readonly builderOpportunityCost: number;
  readonly effectiveBuildSec: number;
  readonly effectiveBenefitSec: number;
  readonly expectedGrossGain: number;
  readonly requiredGrossGain: number;
  readonly expectedNetGain: number;
}

export function computeWoodZoneTotalRatePerSec(input: {
  readonly workerCount: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly walkTiles: number;
  readonly extraWoodlineTiles: number;
  readonly depositBonusMul?: number;
}): number {
  const { workerCount, workRate, carry, speed, walkTiles, extraWoodlineTiles, depositBonusMul = 1 } = input;
  if (workerCount <= 0 || !(workRate > 1e-9) || !(carry > 1e-9) || !(speed > 1e-9)) return 0;
  let sum = 0;
  for (let rank = 0; rank < workerCount; rank++) {
    const dTiles = woodDropWalkTiles(rank, walkTiles, extraWoodlineTiles);
    sum += carry / (carry / workRate + (2 * dTiles) / speed);
  }
  return sum * depositBonusMul;
}

export function evaluateWoodlineRefresh(input: WoodlineRefreshEvalInput): WoodlineRefreshEvalResult {
  const zeroOut = (rejectReason: WoodlineRefreshRejectReason): WoodlineRefreshEvalResult => ({
    shouldRefresh: false,
    rejectReason,
    deltaGrossRatePerSec: 0,
    campCostEquiv: 0,
    builderOpportunityCost: 0,
    effectiveBuildSec: 0,
    effectiveBenefitSec: 0,
    expectedGrossGain: 0,
    requiredGrossGain: 0,
    expectedNetGain: 0,
  });
  if (!isFixedWoodCampBuilding(input.buildingId)) return zeroOut('not_fixed_wood_camp');
  if (input.refreshInFlight) return zeroOut('already_refreshing');
  if (!(input.extraWoodlineTiles > 1e-9)) return zeroOut('no_degradation');
  if (input.zoneWorkerCount <= 0) return zeroOut('no_workers');

  const depositBonusMul = input.depositBonusMul ?? 1;
  const mayanWoodMul = input.mayanWoodMul ?? 1;
  const margin = input.margin ?? WOODLINE_DEGRADATION_CONFIG.safetyMargin;
  const effectiveBuildSec = input.campBuildTimeSec / Math.max(1e-9, input.builderMultiplier ?? 1);
  const remainAfterBuild = Math.max(0, input.remainingWindowSec - effectiveBuildSec);
  if (remainAfterBuild <= 1e-9) return zeroOut('window_shorter_than_build');

  const rateCur = computeWoodZoneTotalRatePerSec({
    workerCount: input.zoneWorkerCount,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    walkTiles: input.walkTiles,
    extraWoodlineTiles: input.extraWoodlineTiles,
    depositBonusMul,
  });
  const rateFresh = computeWoodZoneTotalRatePerSec({
    workerCount: input.zoneWorkerCount,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    walkTiles: input.walkTiles,
    extraWoodlineTiles: 0,
    depositBonusMul,
  });
  const deltaGrossRatePerSec = Math.max(0, rateFresh - rateCur);
  if (deltaGrossRatePerSec <= 1e-9) return zeroOut('no_degradation');

  const outerRank = input.zoneWorkerCount - 1;
  const outerDist = woodDropWalkTiles(outerRank, input.walkTiles, input.extraWoodlineTiles);
  const outerRate = (input.carry / (input.carry / input.workRate + (2 * outerDist) / input.speed)) * depositBonusMul;
  const builderOpportunityCost = outerRate * effectiveBuildSec;
  const campCostEquiv = input.campCost.food + input.campCost.wood + input.campCost.gold + input.campCost.stone;

  const clearedLayers = Math.max(1, Math.floor(input.grossWoodExtracted / WOODLINE_DEGRADATION_CONFIG.layerGrossWood));
  const renewalCycleSec = (clearedLayers * WOODLINE_DEGRADATION_CONFIG.layerGrossWood * mayanWoodMul) / rateFresh;
  const effectiveBenefitSec = Math.min(remainAfterBuild, renewalCycleSec);
  const expectedGrossGain = deltaGrossRatePerSec * effectiveBenefitSec;
  const totalCost = campCostEquiv + builderOpportunityCost;
  const requiredGrossGain = totalCost * margin;
  const expectedNetGain = expectedGrossGain - totalCost;
  const shouldRefresh = expectedGrossGain + 1e-9 >= requiredGrossGain;

  return {
    shouldRefresh,
    rejectReason: shouldRefresh ? 'ok' : 'negative_or_below_margin_payback',
    deltaGrossRatePerSec,
    campCostEquiv,
    builderOpportunityCost,
    effectiveBuildSec,
    effectiveBenefitSec,
    expectedGrossGain,
    requiredGrossGain,
    expectedNetGain,
  };
}

export const MULE_RELOCATE_CONFIG = {
  baseDowntimeSec: 5.0,
  minDowntimeSec: 1.0,
  minSpeedMul: 0.5,
  safetyMargin: 1.15,
  displayMinSec: 4.1,
  displayMaxSec: 5,
} as const;

export function computeMuleRelocateDowntimeSec(unit1808SpeedMul = 1): number {
  const mul = Number.isFinite(unit1808SpeedMul) ? Math.max(MULE_RELOCATE_CONFIG.minSpeedMul, unit1808SpeedMul) : 1;
  const raw = MULE_RELOCATE_CONFIG.baseDowntimeSec / mul;
  return Math.max(MULE_RELOCATE_CONFIG.minDowntimeSec, Math.round(raw * 10) / 10);
}

export interface MuleRelocateEvalInput {
  readonly campId: number;
  readonly zoneIndex: number;
  readonly buildingId: number;
  readonly campTask: CampAssignmentTask | null;
  readonly campStatus: 'queued' | 'building' | 'active' | 'retired';
  readonly zoneWorkerCount: number;
  readonly grossWoodExtracted: number;
  readonly extraWoodlineTiles: number;
  readonly alreadyRelocating: boolean;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul?: number;
  readonly mayanWoodMul?: number;
  readonly walkTiles: number;
  readonly unit1808SpeedMul?: number;
  readonly overrideDowntimeSec?: number;
  readonly remainingWindowSec: number;
  readonly margin?: number;
}

export type MuleRelocateRejectReason =
  | 'ok'
  | 'not_wood_mule_cart'
  | 'already_relocating'
  | 'no_degradation'
  | 'no_workers'
  | 'window_shorter_than_downtime'
  | 'negative_or_below_margin_payback';

export interface MuleRelocateEvalResult {
  readonly shouldRelocate: boolean;
  readonly rejectReason: MuleRelocateRejectReason;
  readonly downtimeSec: number;
  readonly deltaGrossRatePerSec: number;
  readonly stopOpportunityCost: number;
  readonly effectiveBenefitSec: number;
  readonly expectedGrossGain: number;
  readonly requiredGrossGain: number;
  readonly expectedNetGain: number;
}

export function evaluateMuleRelocate(input: MuleRelocateEvalInput): MuleRelocateEvalResult {
  const zeroOut = (rejectReason: MuleRelocateRejectReason, downtimeSec = 0): MuleRelocateEvalResult => ({
    shouldRelocate: false,
    rejectReason,
    downtimeSec,
    deltaGrossRatePerSec: 0,
    stopOpportunityCost: 0,
    effectiveBenefitSec: 0,
    expectedGrossGain: 0,
    requiredGrossGain: 0,
    expectedNetGain: 0,
  });
  if (input.buildingId !== 1808 || input.campTask !== 'wood' || input.campStatus !== 'active') {
    return zeroOut('not_wood_mule_cart');
  }
  if (input.alreadyRelocating) return zeroOut('already_relocating');
  if (!(input.extraWoodlineTiles > 1e-9)) return zeroOut('no_degradation');
  if (input.zoneWorkerCount <= 0) return zeroOut('no_workers');

  const downtimeSec =
    input.overrideDowntimeSec !== undefined && Number.isFinite(input.overrideDowntimeSec)
      ? Math.max(0, Math.round(input.overrideDowntimeSec * 10) / 10)
      : computeMuleRelocateDowntimeSec(input.unit1808SpeedMul ?? 1);
  const remainAfter = Math.max(0, input.remainingWindowSec - downtimeSec);
  if (remainAfter <= 1e-9) return zeroOut('window_shorter_than_downtime', downtimeSec);

  const depositBonusMul = input.depositBonusMul ?? 1;
  const mayanWoodMul = input.mayanWoodMul ?? 1;
  const margin = input.margin ?? MULE_RELOCATE_CONFIG.safetyMargin;

  const rateCur = computeWoodZoneTotalRatePerSec({
    workerCount: input.zoneWorkerCount,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    walkTiles: input.walkTiles,
    extraWoodlineTiles: input.extraWoodlineTiles,
    depositBonusMul,
  });
  const rateFresh = computeWoodZoneTotalRatePerSec({
    workerCount: input.zoneWorkerCount,
    workRate: input.workRate,
    carry: input.carry,
    speed: input.speed,
    walkTiles: input.walkTiles,
    extraWoodlineTiles: 0,
    depositBonusMul,
  });
  const deltaGrossRatePerSec = Math.max(0, rateFresh - rateCur);
  if (deltaGrossRatePerSec <= 1e-9) return zeroOut('no_degradation', downtimeSec);

  const stopOpportunityCost = rateCur * downtimeSec;
  const clearedLayers = Math.max(1, Math.floor(input.grossWoodExtracted / WOODLINE_DEGRADATION_CONFIG.layerGrossWood));
  const renewalCycleSec = (clearedLayers * WOODLINE_DEGRADATION_CONFIG.layerGrossWood * mayanWoodMul) / rateFresh;
  const effectiveBenefitSec = Math.min(remainAfter, renewalCycleSec);
  const expectedGrossGain = deltaGrossRatePerSec * effectiveBenefitSec;
  const requiredGrossGain = stopOpportunityCost * margin;
  const expectedNetGain = expectedGrossGain - stopOpportunityCost;
  const shouldRelocate = expectedGrossGain + 1e-9 >= requiredGrossGain;

  return {
    shouldRelocate,
    rejectReason: shouldRelocate ? 'ok' : 'negative_or_below_margin_payback',
    downtimeSec,
    deltaGrossRatePerSec,
    stopOpportunityCost,
    effectiveBenefitSec,
    expectedGrossGain,
    requiredGrossGain,
    expectedNetGain,
  };
}

export interface WoodlineEndZoneSnapshot {
  readonly zoneIndex: number;
  readonly campId: number;
  readonly buildingId: number;
  readonly extraTiles: number;
  readonly peakExtraTiles: number;
  readonly wasReset: boolean;
}

export interface WoodlineEndZoneSnapshot {
  readonly zoneIndex: number;
  readonly campId: number;
  readonly buildingId: number;
  readonly extraTiles: number;
  readonly peakExtraTiles: number;
  readonly wasReset: boolean;
}

export function buildWoodlineEndZoneSnapshots(
  entities: readonly { readonly status: string; readonly task: CampAssignmentTask | null; readonly zoneIndex: number | null; readonly campId: number; readonly buildingId: number; readonly extraZoneTiles: number }[],
  peakExtra: ReadonlyMap<number, number>,
  wasReset: ReadonlySet<number>,
): WoodlineEndZoneSnapshot[] {
  const out: WoodlineEndZoneSnapshot[] = [];
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i]!;
    if (e.status !== 'active' || e.task !== 'wood' || e.zoneIndex === null) continue;
    const z = e.zoneIndex;
    out.push({ zoneIndex: z, campId: e.campId, buildingId: e.buildingId, extraTiles: e.extraZoneTiles, peakExtraTiles: Math.max(peakExtra.get(z) ?? 0, e.extraZoneTiles), wasReset: wasReset.has(z) });
  }
  return out.sort((a, b) => a.zoneIndex - b.zoneIndex || a.campId - b.campId);
}

export interface MuleRelocationLifecycleRecord {
  readonly id: number;
  readonly campId: number;
  readonly zoneIndex: number;
  readonly buildingId: 1808;
  readonly startedAt: number;
  readonly resumedAt: number | null;
  readonly downtimeSec: number;
  readonly downtimeVilSec: number;
  readonly cashflowSeq: number;
}

export interface BuildSimPhase2PolicyOptions {
  readonly disableWoodlineDegradation?: boolean;
  readonly disableAutoWoodRefresh?: boolean;
  readonly disableMuleRelocate?: boolean;
  readonly disableMultiRingFarm?: boolean;
  readonly disableAutoFarmAnchor?: boolean;
  readonly overrideMuleDowntimeSec?: number;
}

/** 选取最退化的可替换固定木区（显式 campRefresh 步骤与运行时自动刷新共用确定性排序）。 */
export function pickMostDegradedFixedWoodZone(
  zones: readonly WoodlineZoneState[],
  matchBuildingFamily?: number,
): WoodlineZoneState | null {
  const familyIsSettlement = matchBuildingFamily !== undefined ? isSettlementBuilding(matchBuildingFamily) : null;
  let best: WoodlineZoneState | null = null;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i]!;
    if (!isFixedWoodCampBuilding(z.buildingId) || z.refreshInFlight || z.relocatingUntil !== null) continue;
    if (familyIsSettlement !== null && isSettlementBuilding(z.buildingId) !== familyIsSettlement) continue;
    if (
      !best ||
      z.extraWoodlineTiles > best.extraWoodlineTiles + 1e-9 ||
      (Math.abs(z.extraWoodlineTiles - best.extraWoodlineTiles) <= 1e-9 &&
        (z.grossWoodExtracted > best.grossWoodExtracted + 1e-9 ||
          (Math.abs(z.grossWoodExtracted - best.grossWoodExtracted) <= 1e-9 && z.zoneIndex < best.zoneIndex)))
    ) {
      best = z;
    }
  }
  return best;
}
