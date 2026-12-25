/** 3 期扩展目标校验：市场 4 档策略、封建军事过渡与第 4 时代火药/大干道准入（issue 1846）。 */
import { litTreeIds, militaryTechAge } from '../availabilityAge';
import { productionBuildings } from '../production';
import { requiredTrainingUnlockTech } from '../trainingUnlocks';
import { resolveCivBuildingQuote, type EcoData } from '../buildSim';
import type {
  CustomBuildGoal,
  CustomBuildPlannerContext,
  CustomMarketOrder,
  FeudalTransitionGoal,
  GoalValidationError,
  MilestoneBuildingGoal,
  NormalizedMarketGoal,
} from './types';

const err = (code: GoalValidationError['code'], field: string, messageZh: string): GoalValidationError => ({ code, field, messageZh });
const int = (x: unknown, min: number, max: number) => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;

export const MARKET_STRATEGIES = ['none', 'buy-stone-castle', 'sell-stone-fast-castle', 'custom'] as const;
export const MARKET_TIMINGS = ['feudal-market', 'castle-research', 'castle-arrival'] as const;
export const FEUDAL_TRANSITION_BUILDINGS = new Set<number>([12, 87, 101]);

export function isHindustaniGrandTrunk(civ: string, targetAge: number, techId: number): boolean {
  return techId === 506 && civ === 'Hindustanis' && targetAge >= 3;
}

export function checkGunpowderUnlock(
  ctx: CustomBuildPlannerContext,
  civ: string,
  targetAge: number,
  unitId: number,
  buildingId: number,
): { requiresChemistry: boolean; chemistryAllowed: boolean } {
  const unlock = requiredTrainingUnlockTech(unitId, buildingId);
  if (unlock !== 47) return { requiresChemistry: false, chemistryAllowed: true };
  const chemAge = militaryTechAge(civ, 47, 4);
  const chemTech = ctx.core.techById[47];
  const lit = civ === 'Generic' ? targetAge >= 4 : !!chemTech && chemTech.civs.includes(civ) && litTreeIds(ctx.trees, civ, 't').has(47);
  return { requiresChemistry: true, chemistryAllowed: lit && chemAge <= targetAge };
}

function stoneCostOf(eco: EcoData, civ: string, id: number, age: 1 | 2 | 3 | 4): number {
  const base = eco.buildings[id]?.cost.Stone ?? 0;
  if (!base) return 0;
  return civ === 'Generic' ? base : resolveCivBuildingQuote(civ, eco, id, age).cost.stone;
}

export function validateMarketGoal(
  raw: CustomBuildGoal['market'],
  targetAge: 2 | 3 | 4,
  milestones: readonly MilestoneBuildingGoal[],
  required: readonly MilestoneBuildingGoal[],
  eco: EcoData,
  civ: string,
  errors: GoalValidationError[],
  notes: string[],
): NormalizedMarketGoal {
  const empty: NormalizedMarketGoal = { strategy: 'none', buyStoneLots: 0, sellStoneLots: 0, buyFoodLots: 0, orders: [] };
  if (!raw || raw.strategy === 'none') return empty;
  if (!(MARKET_STRATEGIES as readonly string[]).includes(raw.strategy)) {
    errors.push(err('invalid_market', 'market.strategy', '市场策略选项无效。'));
    return empty;
  }

  const hasFort =
    milestones.some((x) => x.buildingId === 82 || x.buildingId === 1251) ||
    required.some((x) => x.buildingId === 82 || x.buildingId === 1251);

  if (raw.strategy === 'buy-stone-castle') {
    if (targetAge < 3 || !hasFort) {
      errors.push(err('invalid_market', 'market.strategy', '用金买石拍堡仅在落地目标包含城堡或营垒时可用。'));
      return empty;
    }
    const totalStone = required.reduce((s, x) => s + stoneCostOf(eco, civ, x.buildingId, targetAge) * x.count, 0);
    const deficit = Math.max(0, totalStone - 200);
    const autoLots = Math.max(1, Math.min(3, deficit >= 200 ? 2 : 1));
    const lots = raw.buyStoneLots ?? autoLots;
    if (!int(lots, 1, 3)) {
      errors.push(err('invalid_market', 'market.buyStoneLots', '用金买石拍堡手数须为 1–3 手的整数。'));
      return empty;
    }
    notes.push('已自动安排建造市场（84）并锁定成交前置，升城途中用金买石补齐拍堡石料缺口。');
    return {
      strategy: 'buy-stone-castle',
      buyStoneLots: lots,
      sellStoneLots: 0,
      buyFoodLots: 0,
      orders: [{ timing: 'castle-research', resource: 'Stone', direction: 'buy', lots }],
    };
  }

  if (raw.strategy === 'sell-stone-fast-castle') {
    if (targetAge < 3 || hasFort) {
      errors.push(err('invalid_market', 'market.strategy', '卖初始石抢升城仅在城堡或帝王目标且不保留初始石拍堡时可用。'));
      return empty;
    }
    const sellStoneLots = raw.sellStoneLots ?? 2;
    const buyFoodLots = raw.buyFoodLots ?? 0;
    if (!int(sellStoneLots, 1, 2)) errors.push(err('invalid_market', 'market.sellStoneLots', '卖初始石手数须为 1–2 手的整数。'));
    if (!int(buyFoodLots, 0, 1)) errors.push(err('invalid_market', 'market.buyFoodLots', '补买食物手数须为 0–1 手的整数。'));
    const orders: CustomMarketOrder[] = [
      { timing: 'feudal-market', resource: 'Stone', direction: 'sell', lots: Math.max(1, Math.min(2, sellStoneLots)) },
    ];
    if (buyFoodLots === 1) orders.push({ timing: 'feudal-market', resource: 'Food', direction: 'buy', lots: 1 });
    notes.push('已自动安排建造市场（84），卖出初始石后将从可用起始 200 石中严格扣减，不可再用于拍堡。');
    return { strategy: 'sell-stone-fast-castle', buyStoneLots: 0, sellStoneLots, buyFoodLots, orders };
  }

  // custom
  const rawOrders = raw.orders ?? [];
  if (!Array.isArray(rawOrders) || rawOrders.length < 1 || rawOrders.length > 4) {
    errors.push(err('invalid_market', 'market.orders', '自定义市场交易须配置 1–4 项批次。'));
    return empty;
  }
  const orders: CustomMarketOrder[] = [];
  let totalLots = 0;
  for (const [i, item] of rawOrders.entries()) {
    const field = `market.orders[${i}]`;
    if (
      !(MARKET_TIMINGS as readonly string[]).includes(item.timing) ||
      !['Food', 'Wood', 'Stone'].includes(item.resource) ||
      !['buy', 'sell'].includes(item.direction) ||
      !int(item.lots, 1, 5)
    ) {
      errors.push(err('invalid_market', field, '自定义市场批次时机、资源、方向或手数（1–5）无效。'));
      continue;
    }
    if (targetAge === 2 && item.timing !== 'feudal-market') {
      errors.push(err('invalid_market', field, '封建目标自定义市场交易仅允许挂靠在封建市场建成后节点。'));
      continue;
    }
    totalLots += item.lots;
    orders.push({ timing: item.timing, resource: item.resource, direction: item.direction, lots: item.lots });
  }
  if (totalLots > 10) errors.push(err('invalid_market', 'market.orders', '交易总手数超出上限：全方案合计上限 10 手（最多 4 项）。'));
  if (orders.length > 0 && totalLots <= 10) notes.push('已自动安排建造市场（84）并锁定成交前置；余额不足时沿用当手即停口径。');
  return { strategy: 'custom', buyStoneLots: 0, sellStoneLots: 0, buyFoodLots: 0, orders };
}

export function validateFeudalTransition(
  ctx: CustomBuildPlannerContext,
  eco: EcoData,
  civ: string,
  targetAge: 2 | 3 | 4,
  raw: CustomBuildGoal['feudalTransition'],
  errors: GoalValidationError[],
  notes: string[],
): FeudalTransitionGoal | null {
  if (!raw) return null;
  if (targetAge !== 3) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition', '封建军事过渡仅在目标时代为城堡时代时开放。'));
    return null;
  }
  if (!FEUDAL_TRANSITION_BUILDINGS.has(raw.buildingId)) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition.buildingId', '封建过渡产兵建筑仅支持兵营、靶场或马厩。'));
    return null;
  }
  if (raw.buildingCount !== 1 && raw.buildingCount !== 2) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition.buildingCount', '封建过渡产兵建筑数量须为 1–2 座。'));
    return null;
  }
  if (!int(raw.count, 2, 10)) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition.count', '封建过渡新训数量须为 2–10 个。'));
    return null;
  }
  const unit = ctx.core.unitById[raw.unitId];
  const ecoUnit = eco.units[raw.unitId];
  if (!unit || !ecoUnit) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition.unitId', `封建过渡单位 ${raw.unitId} 不存在。`));
    return null;
  }
  const allowed =
    civ === 'Generic'
      ? unit.civs.length >= 40 && unit.age <= 2 && ecoUnit.at.includes(raw.buildingId)
      : productionBuildings(ctx, { civ, age: 2, techs: [], walk: 4, farm: 2, rows: [] }, unit).includes(raw.buildingId);
  if (!allowed) {
    errors.push(err('invalid_feudal_transition', 'feudalTransition.unitId', `${civ} 在封建时代不能于该建筑训练 ${unit.zh}。`));
    return null;
  }
  notes.push('新训数量不含初始侦察单位（开局侦察单列计入总人口），默认末兵入队即点城堡（队列重叠）。');
  return { unitId: raw.unitId, buildingId: raw.buildingId, buildingCount: raw.buildingCount, count: raw.count };
}
