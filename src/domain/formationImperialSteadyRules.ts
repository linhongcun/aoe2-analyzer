/** 帝王稳态人口上限与农田补种局部规则（issue 2621）；不触碰 foodAmountFacts.ts 与 realCost.ts。 */
import { ECO } from '../data/eco';
import { DAT } from './datEffects';
import { evaluateFarmFood, FARM_BUILDING_ID } from './foodAmountFacts';
import { FORMATION_STEADY_POP_CAP_MILLI } from './formationSteadyRoute';
import { khitanPastureFoodForAge, readKhitanPastureSpec } from './khitanPasture';
import type { ProductionContext, ProductionResult } from './production';
import type { ProductionSupplyConfig } from './productionSupplyTypes';

export type FormationFarmReseedEstimate =
  | {
      readonly kind: 'ok';
      readonly foodPerFarm: number;
      readonly farmWoodCost: number;
      readonly woodPerMin: number;
      readonly villagersExact: number;
      readonly villagers: number;
      readonly referenceVillagerPopMilli: number;
      readonly referenceArmyPopMilli: number;
      readonly polishNote: boolean;
      readonly mayanDatNote: boolean;
      readonly isPasture: boolean;
      readonly pastureAnimals?: number;
    }
  | { readonly kind: 'zero-food' }
  | { readonly kind: 'unmodeled-khitans' }
  | { readonly kind: 'unmodeled-pending' }
  | { readonly kind: 'unavailable' };

export type ImperialFarmFoodResolution =
  | { readonly status: 'known'; readonly value: number; readonly mayanDatEstimated: boolean; readonly isPasture: boolean }
  | { readonly status: 'pending' };

export interface ImperialFarmReseedAvailability {
  readonly applicable: boolean;
  readonly reason: string | null;
  readonly mayanDatNote: boolean;
}

const EPS = 1e-9;

/** 数据驱动读取文明帝王阶段前已生效的被动人口上限加成（ECO.civEco bonus res: 32 add）。 */
export function resolveImperialSteadyPopCapMilli(civ: string): number {
  const rows = Object.hasOwn(ECO.civEco, civ) ? (ECO.civEco[civ] ?? []) : [];
  let bonus = 0;
  for (const entry of rows) {
    if (entry.source !== 'bonus' || entry.age > 4) continue;
    for (const fx of entry.effects ?? []) {
      if (fx.kind === 'res' && fx.res === 32 && fx.op === 'add' && typeof fx.v === 'number' && Number.isFinite(fx.v) && fx.v > 0) {
        bonus += fx.v;
      }
    }
  }
  return FORMATION_STEADY_POP_CAP_MILLI + Math.round(bonus * 1000);
}

/** 帝王稳态按农军人口模式下的最大村民人口（popCap - 20；哥特 190，其余 55 国 180）。 */
export function resolveImperialSteadyMaxSplit(civ: string): number {
  return Math.max(20, Math.floor(resolveImperialSteadyPopCapMilli(civ) / 1000) - 20);
}

export function isKhitanPastureUnclosed(civ: string): boolean {
  return civ === 'Khitans' && readKhitanPastureSpec(ECO) === null;
}

export function imperialFarmWoodCost(ctx: ProductionContext, civ: string): number {
  if (civ === 'Khitans') {
    const spec = readKhitanPastureSpec(ECO);
    return spec ? spec.woodCost : 0;
  }
  let cost = ctx.core.buildingById[FARM_BUILDING_ID]?.cost.Wood ?? 60;
  for (const entry of Object.hasOwn(DAT.civs, civ) ? (DAT.civs[civ]?.bonus ?? []) : []) {
    if (entry.age > 4) continue;
    for (const effect of entry.eco) {
      if (effect.a !== 100 && effect.a !== 104) continue;
      if (!(effect.t?.includes(FARM_BUILDING_ID) || effect.unit === FARM_BUILDING_ID)) continue;
      if (!Number.isFinite(effect.v)) continue;
      if (effect.op === 'mul' && effect.v > 0) cost *= effect.v;
      else if (effect.op === 'add') cost += effect.v;
      else if (effect.op === 'set' && effect.v >= 0) cost = effect.v;
    }
  }
  return Math.round(cost * 1e6) / 1e6;
}

/**
 * 帝王稳态农田单块可用粮量（局部封装玛雅 res 190 = ×1.15）。
 * 严禁修改共享 foodAmountFacts.ts；异常倍率/缺失/重复严格退回 pending。
 */
export function resolveImperialFarmFood(ctx: ProductionContext, civ: string): ImperialFarmFoodResolution {
  if (civ === 'Khitans') {
    const food = khitanPastureFoodForAge(4, ECO);
    return food !== null && food > 0 ? { status: 'known', value: food, mayanDatEstimated: false, isPasture: true } : { status: 'pending' };
  }
  const farm = evaluateFarmFood(ctx, civ, 4);
  if (farm.status === 'known' && farm.value !== null && farm.value > 0) {
    return { status: 'known', value: farm.value, mayanDatEstimated: false, isPasture: false };
  }
  if (
    civ === 'Mayans' &&
    farm.pendingReason === '资源持续更久，耗尽前实收待核' &&
    farm.evidence.baseResource36 !== null &&
    Number.isFinite(farm.evidence.baseResource36)
  ) {
    const matches: number[] = [];
    for (const entry of ECO.civEco.Mayans ?? []) {
      if (entry.source !== 'tree') continue;
      for (const fx of entry.effects ?? []) {
        if (fx.kind === 'res' && fx.res === 190 && fx.op === 'mul' && typeof fx.v === 'number') matches.push(fx.v);
      }
    }
    const mul = matches[0];
    if (matches.length === 1 && mul !== undefined && Number.isFinite(mul) && mul > 0) {
      const nominal = farm.contributions.reduce(
        (sum, item) => (item.active ? sum + item.add : sum),
        farm.evidence.baseResource36,
      );
      if (nominal > 0 && Number.isFinite(nominal)) {
        return {
          status: 'known',
          value: Math.round(nominal * mul * 1e6) / 1e6,
          mayanDatEstimated: true,
          isPasture: false,
        };
      }
    }
  }
  return { status: 'pending' };
}

/** 供稳态面板与混编载入弹窗共用的农田/牧场补种可用性判定（issue 2621 / issue 2627）。 */
export function resolveImperialFarmReseedAvailability(
  ctx: ProductionContext,
  civ: string,
): ImperialFarmReseedAvailability {
  if (isKhitanPastureUnclosed(civ)) {
    return { applicable: false, reason: '缺少牧场储量数据，暂未估算补种木耗。', mayanDatNote: false };
  }
  const farm = resolveImperialFarmFood(ctx, civ);
  if (farm.status === 'known') {
    return { applicable: true, reason: null, mayanDatNote: farm.mayanDatEstimated };
  }
  return { applicable: false, reason: '持久农田实收待核，暂不估算补种木耗。', mayanDatNote: false };
}

export function estimateImperialFarmReseed({
  ctx,
  civ,
  productionResult,
  villagers,
  pvMilli,
  popPoolMilli,
  foodTask = 'farm',
}: {
  readonly ctx: ProductionContext;
  readonly civ: string;
  readonly productionResult: ProductionResult;
  readonly villagers: number;
  readonly pvMilli: number;
  readonly popPoolMilli: number;
  readonly foodTask?: ProductionSupplyConfig['foodTask'];
}): FormationFarmReseedEstimate {
  const food = productionResult.resources.find((row) => row.key === 'Food');
  const wood = productionResult.resources.find((row) => row.key === 'Wood');
  const farmFoodPerMin = productionResult.supply
    ? (foodTask === 'farm' ? (productionResult.supply.resources.find((row) => row.key === 'Food')?.netGap ?? 0) : 0)
    : (food?.netGap ?? food?.spend ?? 0);
  if (!(farmFoodPerMin > 0)) return { kind: 'zero-food' };
  if (isKhitanPastureUnclosed(civ)) return { kind: 'unmodeled-khitans' };
  const farm = resolveImperialFarmFood(ctx, civ);
  if (farm.status !== 'known' || !(farm.value > 0)) return { kind: 'unmodeled-pending' };
  const woodIncome = wood?.income ?? 0;
  if (!(woodIncome > 0) || !Number.isFinite(woodIncome)) return { kind: 'unavailable' };
  const farmWoodCost = imperialFarmWoodCost(ctx, civ);
  if (!(farmWoodCost > 0)) return { kind: 'unavailable' };
  const pastureSpec = farm.isPasture ? readKhitanPastureSpec(ECO) : null;
  const woodPerMin = (farmFoodPerMin * farmWoodCost) / farm.value;
  const villagersExact = woodPerMin / woodIncome;
  const reseedVillagers = Math.max(0, Math.ceil(villagersExact - EPS));
  const referenceVillagerPopMilli = (villagers + reseedVillagers) * pvMilli;
  return {
    kind: 'ok',
    foodPerFarm: farm.value,
    farmWoodCost,
    woodPerMin,
    villagersExact,
    villagers: reseedVillagers,
    referenceVillagerPopMilli,
    referenceArmyPopMilli: Math.max(0, popPoolMilli - referenceVillagerPopMilli),
    polishNote: civ === 'Poles',
    mayanDatNote: farm.mayanDatEstimated,
    isPasture: farm.isPasture,
    ...(pastureSpec ? { pastureAnimals: pastureSpec.ageAnimals[3] } : {}),
  };
}
