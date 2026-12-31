/** 帝王稳态农军分配人口池与边界校验单源纯函数（零 core / eco / production / React 依赖）。 */

export const SPLIT_NO_FACILITY_MIN = 20;
export const SPLIT_NO_FACILITY_ARMY_RESERVE = 20;

export type FormationSteadyBlockReason =
  | 'facility-full'
  | 'pool-below-min-army'
  | 'split-exceeds-pool'
  | 'split-below-min'
  | 'split-zero-vil-short'
  | 'building-insufficient-army'
  | 'building-unreachable';

export interface SplitPopPoolInput {
  readonly popCapMilli: number;
  readonly heroPopMilli?: number;
  readonly facilityPopMilli?: number;
  readonly fishingShipPopMilli?: number;
  readonly minExactMilli: number;
}

export interface SplitTargetBounds {
  readonly popCap: number;
  readonly popCapMilli: number;
  readonly heroPopMilli: number;
  readonly facilityPopMilli: number;
  readonly fishingShipPopMilli: number;
  readonly popPoolMilli: number;
  readonly popPool: number;
  readonly minExactMilli: number;
  readonly minExact: number;
  readonly hasFacility: boolean;
  readonly canFieldArmy: boolean;
  readonly minSplit: number;
  readonly maxSplit: number;
}

export type SplitTargetValidation =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: 'facility-full' | 'pool-below-min-army' | 'invalid-integer' | 'split-below-min' | 'split-exceeds-pool';
    };

/** 以精确毫人口统一计算可用人口池、能否编军与目标村民整数范围。 */
export function computeSplitTargetBounds(input: SplitPopPoolInput): SplitTargetBounds {
  const popCapMilli = Math.max(0, Math.round(input.popCapMilli));
  const popCap = Math.floor(popCapMilli / 1000);
  const heroPopMilli = Math.max(0, Math.round(input.heroPopMilli ?? 0));
  const facilityPopMilli = Math.max(0, Math.round(input.facilityPopMilli ?? 0));
  const fishingShipPopMilli = Math.max(0, Math.round(input.fishingShipPopMilli ?? 0));
  const minExactMilli = Math.max(0, Math.round(input.minExactMilli));
  const popPoolMilli = Math.max(0, popCapMilli - heroPopMilli - facilityPopMilli - fishingShipPopMilli);
  const popPool = Math.floor(popPoolMilli / 1000);
  const minExact = Math.max(1, Math.ceil(minExactMilli / 1000));
  const hasFacility = facilityPopMilli > 0;
  const minSplit = hasFacility ? 0 : SPLIT_NO_FACILITY_MIN;
  const maxByPool = popPoolMilli > 0 && popPoolMilli >= minExactMilli ? Math.floor((popPoolMilli - minExactMilli) / 1000) : -1;
  const rawMax = hasFacility
    ? maxByPool
    : Math.min(Math.max(SPLIT_NO_FACILITY_MIN, popCap - SPLIT_NO_FACILITY_ARMY_RESERVE), maxByPool);
  const canFieldArmy = popPoolMilli > 0 && popPoolMilli >= minExactMilli && rawMax >= minSplit;
  return {
    popCap,
    popCapMilli,
    heroPopMilli,
    facilityPopMilli,
    fishingShipPopMilli,
    popPoolMilli,
    popPool,
    minExactMilli,
    minExact,
    hasFacility,
    canFieldArmy,
    minSplit,
    maxSplit: canFieldArmy ? rawMax : 0,
  };
}

export function computeSplitTargetArmyPopMilli(bounds: SplitTargetBounds, splitVillagerPop: number): number {
  return Math.max(0, bounds.popPoolMilli - splitVillagerPop * 1000);
}

export function validateSplitTarget(value: number, bounds: SplitTargetBounds): SplitTargetValidation {
  if (!bounds.canFieldArmy) {
    return { ok: false, reason: bounds.facilityPopMilli >= bounds.popCapMilli ? 'facility-full' : 'pool-below-min-army' };
  }
  if (!Number.isSafeInteger(value)) return { ok: false, reason: 'invalid-integer' };
  if (value < bounds.minSplit) return { ok: false, reason: 'split-below-min' };
  if (value > bounds.maxSplit) return { ok: false, reason: 'split-exceeds-pool' };
  return { ok: true };
}

/** 唯一显式写出 feit=0 哨兵的谓词：仅葡萄牙、split 模式、已提交 0..19 安全整数且最终零座。 */
export function shouldEmitExplicitZeroFeitoria(input: {
  readonly civ: string | undefined;
  readonly mode: 'pace' | 'split' | 'bldg';
  readonly splitVillagerPop: number | undefined;
  readonly feitoria: number;
}): boolean {
  return (
    input.civ === 'Portuguese' &&
    input.mode === 'split' &&
    input.splitVillagerPop !== undefined &&
    Number.isSafeInteger(input.splitVillagerPop) &&
    input.splitVillagerPop >= 0 &&
    input.splitVillagerPop < SPLIT_NO_FACILITY_MIN &&
    input.feitoria === 0
  );
}

export interface AutoClampOnFeitoriaIncreaseInput {
  readonly mode: 'pace' | 'split' | 'bldg';
  readonly prevFeitoria: number;
  readonly nextFeitoria: number;
  readonly currentSplit: number;
  readonly hasBadDraft: boolean;
  readonly feitoriaUnitPopMilli: number | null;
  readonly popCapMilli: number;
  readonly heroPopMilli?: number;
  readonly fishingShipPopMilli?: number;
  readonly minExactMilli: number;
}

export type AutoClampOnFeitoriaIncreaseResult =
  | { readonly shouldClamp: false }
  | { readonly shouldClamp: true; readonly fromSplit: number; readonly toSplit: number; readonly nextFeitoria: number };

/** 仅在页内主动增座、原目标合法且无坏草稿、新池仍可编军且原目标超新上限时钳回。 */
export function computeAutoClampedSplitOnFeitoriaIncrease(
  input: AutoClampOnFeitoriaIncreaseInput,
): AutoClampOnFeitoriaIncreaseResult {
  if (
    input.mode !== 'split' ||
    input.feitoriaUnitPopMilli === null ||
    !Number.isFinite(input.feitoriaUnitPopMilli) ||
    input.feitoriaUnitPopMilli <= 0 ||
    input.nextFeitoria <= input.prevFeitoria ||
    input.hasBadDraft
  ) {
    return { shouldClamp: false };
  }
  const prevBounds = computeSplitTargetBounds({
    popCapMilli: input.popCapMilli,
    heroPopMilli: input.heroPopMilli,
    facilityPopMilli: input.prevFeitoria * input.feitoriaUnitPopMilli,
    fishingShipPopMilli: input.fishingShipPopMilli,
    minExactMilli: input.minExactMilli,
  });
  if (!validateSplitTarget(input.currentSplit, prevBounds).ok) return { shouldClamp: false };
  const nextBounds = computeSplitTargetBounds({
    popCapMilli: input.popCapMilli,
    heroPopMilli: input.heroPopMilli,
    facilityPopMilli: input.nextFeitoria * input.feitoriaUnitPopMilli,
    fishingShipPopMilli: input.fishingShipPopMilli,
    minExactMilli: input.minExactMilli,
  });
  if (!nextBounds.canFieldArmy || input.currentSplit <= nextBounds.maxSplit) return { shouldClamp: false };
  return {
    shouldClamp: true,
    fromSplit: input.currentSplit,
    toSplit: nextBounds.maxSplit,
    nextFeitoria: input.nextFeitoria,
  };
}
