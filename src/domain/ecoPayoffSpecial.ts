/** issue 2614：推车 TC 占用模型与农田系列稳态补种省木模型。 */
import { ECO as eco } from '../data/eco';
import type { Core } from '../data';
import { discountedCost } from './costDiscount';
import { TC_BY_AGE, VILLAGER_UNIT_ID } from './gameIds';
import { FARM_BUILDING_ID } from './foodAmountFacts';
import { unitCost } from './unitCost';

export interface PayoffTcOccupancy {
  readonly researchSeconds: number;
  readonly tcWorkRate: number;
  readonly villagerTrainSeconds: number;
  readonly forgoneVillagers: number;
  readonly villagerFoodCost: number;
  readonly equivalentVillagerFood: number;
  readonly netLabourEquivalentVillagers: number | null;
  readonly farmZeroWarning: boolean;
}

export interface PayoffFarmReseed {
  readonly beforeFoodAmount: number;
  readonly afterFoodAmount: number;
  readonly farmWoodCost: number;
  readonly immediateFoodGainPerMin: number;
  readonly immediateWindowFoodGain: number;
  readonly woodSavedPerMin: number;
  readonly windowWoodSaved: number;
  readonly reseedLabourGainPerSec: number;
  readonly immediateLabourGainPerSec: number;
  readonly singleFarmLifespanSec: number;
  readonly zeroFarmers: boolean;
}

/** 读取指定文明与时代城镇中心的 workRate 倍率（DE 188329 仅波斯 tech 409 非 1）。 */
export function payoffTcWorkRate(civ: string, age: number): number {
  const tcUnitId = TC_BY_AGE[Math.max(0, Math.min(TC_BY_AGE.length - 1, age - 1))] ?? TC_BY_AGE[0]!;
  const target = `unit:${tcUnitId}`;
  let rate = 1;
  const rows = [...(Object.hasOwn(eco.civEco, civ) ? (eco.civEco[civ] ?? []) : [])].filter((r) => r.age <= age).sort((a, b) => a.age - b.age);
  for (const row of rows) {
    for (const e of row.effects) {
      if (e.kind === 'attr' && e.attr === 'workRate' && e.target === target && typeof e.v === 'number' && Number.isFinite(e.v)) {
        if (e.op === 'mul') rate *= e.v;
        else if (e.op === 'set') rate = e.v;
      }
    }
  }
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

/** 读取指定文明与时代的农田木材费用（条顿 36，其余农田文明 60）。 */
export function payoffFarmWoodCost(core: Core, civ: string, age: number): number {
  const farm = core.buildingById[FARM_BUILDING_ID];
  if (!farm) return 60;
  return discountedCost(farm, civ, age).cost.Wood ?? farm.cost.Wood ?? 60;
}

/** 读取指定文明与时代的单名村民食物费用（印度斯坦折价，其余 50F）。 */
export function payoffVillagerFoodCost(core: Core, civ: string, age: number): number {
  const vil = core.unitById[VILLAGER_UNIT_ID];
  if (!vil) return 50;
  return unitCost(vil, civ, age).cost.Food ?? vil.cost.Food ?? 50;
}

export function buildTcOccupancy(input: {
  core: Core;
  civ: string;
  age: number;
  researchSeconds: number;
  tcWorkRate: number;
  farmTiles: number;
  foodWorkers: number;
  labourGainPerSecond: number;
  blocked: boolean;
}): PayoffTcOccupancy {
  const baseTrain = eco.villager.trainTime;
  const villagerTrainSeconds = baseTrain / input.tcWorkRate;
  const forgoneVillagers = villagerTrainSeconds > 0 ? input.researchSeconds / villagerTrainSeconds : 0;
  const villagerFoodCost = payoffVillagerFoodCost(input.core, input.civ, input.age);
  return {
    researchSeconds: input.researchSeconds,
    tcWorkRate: input.tcWorkRate,
    villagerTrainSeconds,
    forgoneVillagers,
    villagerFoodCost,
    equivalentVillagerFood: forgoneVillagers * villagerFoodCost,
    netLabourEquivalentVillagers: input.blocked ? null : input.labourGainPerSecond,
    farmZeroWarning: input.farmTiles === 0 && input.foodWorkers > 0,
  };
}

export function buildFarmReseed(input: {
  core: Core;
  civ: string;
  age: number;
  beforeFoodAmount: number;
  afterFoodAmount: number;
  foodWorkers: number;
  beforeFarmRate: number;
  afterFarmRate: number;
  beforeWoodRate: number;
  effectiveWindowSec: number;
}): PayoffFarmReseed {
  const farmWoodCost = payoffFarmWoodCost(input.core, input.civ, input.age);
  const zeroFarmers = input.foodWorkers === 0;
  const immediateFoodDeltaPerSec = zeroFarmers ? 0 : input.foodWorkers * (input.afterFarmRate - input.beforeFarmRate);
  const immediateFoodGainPerMin = immediateFoodDeltaPerSec * 60;
  const immediateLabourGainPerSec = input.beforeFarmRate > 0 ? immediateFoodDeltaPerSec / input.beforeFarmRate : 0;

  const afterFoodPerMin = zeroFarmers ? 0 : input.foodWorkers * input.afterFarmRate * 60;
  const invDiff = input.beforeFoodAmount > 0 && input.afterFoodAmount > 0 ? 1 / input.beforeFoodAmount - 1 / input.afterFoodAmount : 0;
  const woodSavedPerMin = Math.max(0, afterFoodPerMin * farmWoodCost * invDiff);
  const reseedLabourGainPerSec = input.beforeWoodRate > 0 ? woodSavedPerMin / 60 / input.beforeWoodRate : 0;
  const singleFarmLifespanSec = input.afterFarmRate > 0 ? input.beforeFoodAmount / input.afterFarmRate : 0;
  const effSec = Math.max(0, input.effectiveWindowSec);

  return {
    beforeFoodAmount: input.beforeFoodAmount,
    afterFoodAmount: input.afterFoodAmount,
    farmWoodCost,
    immediateFoodGainPerMin,
    immediateWindowFoodGain: immediateFoodDeltaPerSec * effSec,
    woodSavedPerMin,
    windowWoodSaved: (woodSavedPerMin / 60) * effSec,
    reseedLabourGainPerSec,
    immediateLabourGainPerSec,
    singleFarmLifespanSec,
    zeroFarmers,
  };
}
