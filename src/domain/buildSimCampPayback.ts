/**
 * 沙盘一期（issue 2387）规划器与多 TC 延展统一净回本评估、文明营地建筑解析与稳态营地数估算。
 * 纯领域模块：零 React / CORE / JSON 依赖，文明营地映射集中于此以遵守 buildSim815 词法守卫。
 */
import type { Stock } from './buildSim';
import {
  EXPANDABLE_CAMP_TASKS,
  MAX_EXPANDABLE_CAMPS_BY_TASK,
  computeOuterWorkerRatePerSec,
  computeTaskTotalRatePerSec,
  type CampResourceTask,
  type ExpandableCampTask,
} from './buildSimCampSlots';

const MULE_CART_CIVS: ReadonlySet<string> = new Set(['Armenians', 'Georgians']);
const SETTLEMENT_CIVS: ReadonlySet<string> = new Set(['Incas', 'Mapuche', 'Muisca', 'Tupi']);
const FOLWARK_CIVS: ReadonlySet<string> = new Set(['Poles']);

export const CAMP_PAYBACK_DEFAULTS = {
  safetyMargin: 1.15,
  minWoodReserveAfterCamp: 120,
  minFoodReserveAfterCamp: 100,
  defaultSteadyRemainSec: 210,
} as const;

export interface CampExpansionEvalInput {
  readonly task: ExpandableCampTask;
  readonly workerCount: number;
  readonly currentCamps: number;
  readonly buildingCampsInFlight: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul?: number;
  readonly walkTiles: number;
  readonly campCost: Readonly<Stock>;
  readonly campBuildTimeSec: number;
  readonly builderMultiplier?: number;
  readonly remainingWindowSec: number;
  readonly margin?: number;
  readonly maxCamps?: number;
}

export type CampExpansionRejectReason =
  | 'ok'
  | 'no_base_camp'
  | 'already_building'
  | 'at_max_camps'
  | 'no_crowding_gain'
  | 'window_shorter_than_build'
  | 'negative_or_below_margin_payback';

export interface CampExpansionEvalResult {
  readonly shouldExpand: boolean;
  readonly rejectReason: CampExpansionRejectReason;
  readonly deltaGrossRatePerSec: number;
  readonly builderOpportunityCost: number;
  readonly campCostEquiv: number;
  readonly effectiveBuildSec: number;
  readonly remainingGatherSec: number;
  readonly expectedGrossGain: number;
  readonly requiredGrossGain: number;
  readonly breakevenSec: number;
}

const EPS = 1e-9;

/** 按文明与目标工种解析对应的固定 DE 188329 营地建筑 ID（56 国全覆盖，零 buildSim 内嵌文明硬编码）。 */
export function resolveCampBuildingForTask(civ: string, task: CampResourceTask): number {
  if (task === 'berries') {
    if (SETTLEMENT_CIVS.has(civ)) return 2556;
    if (FOLWARK_CIVS.has(civ)) return 1734;
    return 68;
  }
  if (MULE_CART_CIVS.has(civ)) return 1808;
  if (SETTLEMENT_CIVS.has(civ)) return 2556;
  return task === 'wood' ? 562 : 584;
}

/**
 * 统一净回本评估（规划器与多 TC 延展期共享）：
 * 比较完工后剩余采集窗毛增产 `ΔR_gross * T_remain` 与 `(C_camp_equiv + C_build) * margin`。
 */
export function evaluateCampExpansion(input: CampExpansionEvalInput): CampExpansionEvalResult {
  const depositMul = input.depositBonusMul ?? 1;
  const builderMul = Math.max(EPS, input.builderMultiplier ?? 1);
  const margin = input.margin ?? CAMP_PAYBACK_DEFAULTS.safetyMargin;
  const maxCamps = input.maxCamps ?? MAX_EXPANDABLE_CAMPS_BY_TASK[input.task];
  const campCostEquiv =
    Math.max(0, input.campCost.food) +
    Math.max(0, input.campCost.wood) +
    Math.max(0, input.campCost.gold) +
    Math.max(0, input.campCost.stone);
  const effectiveBuildSec = Math.max(0, input.campBuildTimeSec) / builderMul;
  const remainingGatherSec = Math.max(0, input.remainingWindowSec - effectiveBuildSec);

  const reject = (
    reason: CampExpansionRejectReason,
    deltaGrossRatePerSec = 0,
    builderOpportunityCost = 0,
    expectedGrossGain = 0,
    requiredGrossGain = campCostEquiv * margin,
    breakevenSec = Infinity,
  ): CampExpansionEvalResult => ({
    shouldExpand: false,
    rejectReason: reason,
    deltaGrossRatePerSec,
    builderOpportunityCost,
    campCostEquiv,
    effectiveBuildSec,
    remainingGatherSec,
    expectedGrossGain,
    requiredGrossGain,
    breakevenSec,
  });

  if (input.currentCamps < 1) return reject('no_base_camp');
  if (input.buildingCampsInFlight > 0) return reject('already_building');
  if (input.currentCamps >= maxCamps) return reject('at_max_camps');

  const n = Math.floor(input.workerCount);
  if (n <= 1) return reject('no_crowding_gain');

  const baseRate =
    computeTaskTotalRatePerSec({
      task: input.task,
      workerCount: n,
      effectiveCamps: input.currentCamps,
      workRate: input.workRate,
      carry: input.carry,
      speed: input.speed,
      walkTiles: input.walkTiles,
    }) * depositMul;
  const expandedRate =
    computeTaskTotalRatePerSec({
      task: input.task,
      workerCount: n,
      effectiveCamps: input.currentCamps + 1,
      workRate: input.workRate,
      carry: input.carry,
      speed: input.speed,
      walkTiles: input.walkTiles,
    }) * depositMul;
  const deltaGrossRatePerSec = Math.max(0, expandedRate - baseRate);

  const outerRate =
    computeOuterWorkerRatePerSec({
      task: input.task,
      workerCount: n,
      effectiveCamps: input.currentCamps,
      workRate: input.workRate,
      carry: input.carry,
      speed: input.speed,
      walkTiles: input.walkTiles,
    }) * depositMul;
  const builderOpportunityCost = outerRate * effectiveBuildSec;
  const totalCost = campCostEquiv + builderOpportunityCost;
  const requiredGrossGain = totalCost * margin;

  if (deltaGrossRatePerSec <= EPS) {
    return reject('no_crowding_gain', 0, builderOpportunityCost, 0, requiredGrossGain, Infinity);
  }
  const breakevenSec = effectiveBuildSec + totalCost / deltaGrossRatePerSec;
  if (remainingGatherSec <= EPS) {
    return reject('window_shorter_than_build', deltaGrossRatePerSec, builderOpportunityCost, 0, requiredGrossGain, breakevenSec);
  }

  const expectedGrossGain = deltaGrossRatePerSec * remainingGatherSec;
  if (expectedGrossGain + EPS < requiredGrossGain) {
    return reject(
      'negative_or_below_margin_payback',
      deltaGrossRatePerSec,
      builderOpportunityCost,
      expectedGrossGain,
      requiredGrossGain,
      breakevenSec,
    );
  }

  return {
    shouldExpand: true,
    rejectReason: 'ok',
    deltaGrossRatePerSec,
    builderOpportunityCost,
    campCostEquiv,
    effectiveBuildSec,
    remainingGatherSec,
    expectedGrossGain,
    requiredGrossGain,
    breakevenSec,
  };
}

/** 稳态预估同源营地数 K_est：从 K=1 起逐座校验净回本直至不再扩容或达 K_max。 */
export function estimateSteadyEffectiveCamps(input: {
  readonly task: ExpandableCampTask;
  readonly workerCount: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul?: number;
  readonly walkTiles: number;
  readonly campCost: Readonly<Stock>;
  readonly campBuildTimeSec: number;
  readonly builderMultiplier?: number;
  readonly remainingWindowSec: number;
  readonly margin?: number;
  readonly maxCamps?: number;
}): number {
  const maxCamps = input.maxCamps ?? MAX_EXPANDABLE_CAMPS_BY_TASK[input.task];
  let k = 1;
  while (k < maxCamps) {
    const res = evaluateCampExpansion({
      ...input,
      currentCamps: k,
      buildingCampsInFlight: 0,
      maxCamps,
    });
    if (!res.shouldExpand) break;
    k++;
  }
  return k;
}

export interface AutoCampCandidateInput {
  readonly task: ExpandableCampTask;
  readonly buildingId: number;
  readonly workerCount: number;
  readonly currentCamps: number;
  readonly buildingCampsInFlight: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly depositBonusMul?: number;
  readonly walkTiles: number;
  readonly campCost: Readonly<Stock>;
  readonly campBuildTimeSec: number;
  readonly builderMultiplier?: number;
  readonly remainingWindowSec: number;
}

export interface SelectedAutoCampCandidate {
  readonly task: ExpandableCampTask;
  readonly buildingId: number;
  readonly campCost: Readonly<Stock>;
  readonly evaluation: CampExpansionEvalResult;
  readonly expectedNetGain: number;
}

/**
 * 多 TC 延展期单 tick 候选评估与排序：
 * - 校验可支付且保留木材/食物底线；
 * - 按期望净收益降序选 1 座，同值按 wood -> gold -> stone 确定性破平。
 */
export function selectBestAutoCampExpansion(
  stock: Readonly<Stock>,
  candidates: readonly AutoCampCandidateInput[],
): SelectedAutoCampCandidate | null {
  let best: SelectedAutoCampCandidate | null = null;
  for (const task of EXPANDABLE_CAMP_TASKS) {
    const c = candidates.find((x) => x.task === task);
    if (!c) continue;
    if (
      stock.food + EPS < c.campCost.food ||
      stock.wood + EPS < c.campCost.wood ||
      stock.gold + EPS < c.campCost.gold ||
      stock.stone + EPS < c.campCost.stone
    ) {
      continue;
    }
    if (stock.wood - c.campCost.wood + EPS < CAMP_PAYBACK_DEFAULTS.minWoodReserveAfterCamp) continue;
    if (c.campCost.food > 0 && stock.food - c.campCost.food + EPS < CAMP_PAYBACK_DEFAULTS.minFoodReserveAfterCamp) continue;

    const evaluation = evaluateCampExpansion(c);
    if (!evaluation.shouldExpand) continue;
    const expectedNetGain = evaluation.expectedGrossGain - (evaluation.campCostEquiv + evaluation.builderOpportunityCost);
    if (!best || expectedNetGain > best.expectedNetGain + EPS) {
      best = {
        task: c.task,
        buildingId: c.buildingId,
        campCost: c.campCost,
        evaluation,
        expectedNetGain,
      };
    }
  }
  return best;
}
