/** 市场策略与封建军事过渡排程辅助模块（issue 1846）。 */
import type { Action, Task } from '../buildOrder';
import type { EcoData, Res, Stock } from '../buildSim';
import { applyEffects, applyMod, baseMods, UPGRADE_TECH_ID } from '../buildSimEffects';
import { effectiveTcWoodCost } from '../buildSimMacro';
import { estimateMarketOrdersDelta } from '../buildSimMarket';
import type { CampResourceTask } from '../buildSimCampSlots';
import { isGsEcoRow } from '../gameIds';
import type {
  BuilderPlan,
  CustomMarketOrder,
  FeudalTransitionGoal,
  MarketTradeTiming,
  NormalizedCustomBuildGoal,
  NormalizedMarketGoal,
  PlanParams,
} from './types';
import { maybeEmitLandingCampExpansions, type CivCampPhysicsSnapshot } from './planCampExpansion';
import { HEAVY_IDS, planHeavyReturn, resOf, totalBuildingStoneNeed, type createPlanWriter } from './planHelpers';
import { freeEcoTechIds } from './steadyState';

const MARKET_RES_ZH = { Food: '食物', Wood: '木材', Stone: '石料' } as const;
const TIMING_NOTE_PREFIX: Record<MarketTradeTiming, string> = {
  'feudal-market': '封建市场完工后',
  'castle-research': '升城途中经市场',
  'castle-arrival': '到达城堡后经市场',
};

/** 启用任一市场策略或研究行会 15（即使无市场策略）均须建造市场 84。 */
export function needsMarketBuilding(goal: NormalizedCustomBuildGoal): boolean {
  return goal.market.strategy !== 'none' || goal.techs.effectiveEcoTechs.includes(15);
}

export function marketOrdersForTiming(market: NormalizedMarketGoal, timing: MarketTradeTiming): CustomMarketOrder[] {
  return market.orders.filter((o) => o.timing === timing);
}

/** 计算考虑市场买石与卖初始石后的实际需采石料净缺口（卖出石料严格从 200 初始石扣减）。 */
export function marketStonePlan(goal: NormalizedCustomBuildGoal, eco: EcoData) {
  const totalStoneNeed = totalBuildingStoneNeed(goal, eco);
  const preTimings = new Set<MarketTradeTiming>(
    goal.targetAge === 4 ? ['feudal-market', 'castle-research', 'castle-arrival'] : ['feudal-market', 'castle-research'],
  );
  let soldStone = 0;
  let boughtStone = 0;
  for (const o of goal.market.orders) {
    if (!preTimings.has(o.timing) || o.resource !== 'Stone') continue;
    if (o.direction === 'sell') soldStone += o.lots * 100;
    else boughtStone += o.lots * 100;
  }
  const startingStoneAvailable = Math.max(0, 200 - soldStone);
  const netStoneNeed = Math.max(0, totalStoneNeed - startingStoneAvailable - boughtStone);
  return { totalStoneNeed, soldStone, boughtStone, startingStoneAvailable, netStoneNeed };
}

/** 预估到达目标时代前市场操作带来的黄金与食物净变化（复用同源 marketQuote）。 */
export function marketPreTargetDelta(goal: NormalizedCustomBuildGoal): { fee: number; delta: Stock; extraGoldNeeded: number; savedGold: number } {
  const preTimings = new Set<MarketTradeTiming>(
    goal.targetAge === 4 ? ['feudal-market', 'castle-research', 'castle-arrival'] : ['feudal-market', 'castle-research'],
  );
  const orders = goal.market.orders.filter((o) => preTimings.has(o.timing));
  if (!orders.length) return { fee: 0.3, delta: { food: 0, wood: 0, gold: 0, stone: 0 }, extraGoldNeeded: 0, savedGold: 0 };
  const doneTechs = new Set<number>();
  if (goal.targetAge === 4 && goal.techs.effectiveEcoTechs.includes(15)) doneTechs.add(15);
  const { fee, delta } = estimateMarketOrdersDelta(goal.civ, doneTechs, orders);
  return { fee, delta, extraGoldNeeded: Math.max(0, -delta.gold), savedGold: Math.max(0, delta.gold) };
}

export function emitMarketTrades(addSame: (note: string, actions: Action[]) => void, market: NormalizedMarketGoal, timing: MarketTradeTiming): boolean {
  const orders = marketOrdersForTiming(market, timing);
  if (!orders.length) return false;
  const actions: Action[] = orders.map((o) => ({
    type: 'marketTrade',
    resource: o.resource,
    direction: o.direction,
    lots: o.lots,
  }));
  const summary = orders.map((o) => `${o.direction === 'buy' ? '买入' : '卖出'} ${o.lots} 手${MARKET_RES_ZH[o.resource]}`).join('、');
  addSame(`${TIMING_NOTE_PREFIX[timing]}${summary}。`, actions);
  return true;
}

const FEUDAL_UPGRADE_BASE: Readonly<Record<number, readonly [number, number, number]>> = {
  75: [100, 40, 40],
  2588: [90, 60, 40],
};

export interface FeudalTransitionBudget {
  food: number;
  wood: number;
  gold: number;
  needsUpgrade: boolean;
  needsBarracks: boolean;
  extraFeudalVils: number;
  feudalGoldTarget: number;
  feudalWoodBonus: number;
  trainTimeTotal: number;
}

export function feudalTransitionBudget(ft: FeudalTransitionGoal | null, eco: EcoData, civ: string): FeudalTransitionBudget | null {
  if (!ft) return null;
  const u = eco.units[ft.unitId];
  const baseUp = FEUDAL_UPGRADE_BASE[ft.unitId];
  const upTechId = UPGRADE_TECH_ID[ft.unitId];
  let upFood = baseUp?.[0] ?? 0;
  let upGold = baseUp?.[1] ?? 0;
  let upTime = baseUp?.[2] ?? 0;
  if (baseUp && upTechId !== undefined) {
    const m = baseMods();
    const rows = eco.civEco[civ] ?? [];
    for (const a of [1, 2]) {
      for (const r of rows) {
        if (r.age === a && r.source !== 'team' && !isGsEcoRow(r)) applyEffects(m, r.effects);
      }
    }
    const tm = m.techCost[upTechId] ?? {};
    upFood = Math.max(0, Math.round(applyMod(applyMod(upFood * m.techCostAll, tm.all), tm.food)));
    upGold = Math.max(0, Math.round(applyMod(applyMod(upGold * m.techCostAll, tm.all), tm.gold)));
    upTime = (Math.max(0, applyMod(upTime, m.techTime[upTechId])) * m.techTimeAll) / (m.rate['unit:' + (u?.at[0] ?? ft.buildingId)] ?? 1);
  }
  const unitFood = (u?.cost.Food ?? 0) * ft.count;
  const unitWood = (u?.cost.Wood ?? 0) * ft.count;
  const unitGold = (u?.cost.Gold ?? 0) * ft.count;
  const food = unitFood + upFood;
  const wood = unitWood + (eco.buildings[ft.buildingId]?.cost.Wood ?? 175) * ft.buildingCount;
  const gold = unitGold + upGold;
  const trainCycleSec = u?.trainTime ?? 30;
  const trainTimeTotal = Math.ceil((trainCycleSec * ft.count) / ft.buildingCount) + Math.ceil(upTime);
  const needsBarracks = ft.buildingId === 12 || (civ !== 'Khmer' && (ft.buildingId === 87 || ft.buildingId === 101));
  const extraFeudalVils = Math.max(3, Math.min(10, Math.ceil(trainTimeTotal / 28) + (food >= 280 ? 2 : 1)));
  const feudalGoldTarget = gold > 0 ? Math.min(6, Math.max(3, Math.ceil((gold + 200) / 110))) : 2;
  const feudalWoodBonus = unitWood > 0 || ft.buildingCount > 1 ? 2 : 0;
  return { food, wood, gold, needsUpgrade: !!baseUp, needsBarracks, extraFeudalVils, feudalGoldTarget, feudalWoodBonus, trainTimeTotal };
}

/** 在封建补民流程中交错排入过渡兵升级与逐批训练，同时渐进把多余伐木工转入农田，避免一次性集中扣费导致 TC 断农或点城缺粮。 */
export function emitFeudalTransitionLoop(input: {
  ft: FeudalTransitionGoal;
  castleClick: number;
  feudalSplit: Record<Res, number>;
  wantStonePre: boolean;
  wantGoldPre: boolean;
  stoneStartVil: number;
  goldStartVil: number;
  transitionFarms: number;
  landingFood: number;
  unitWoodCost: number;
  alloc: Record<Task, number>;
  state: { assigned: number; farmsPlanned: number; transitionFarmsPlanned: number };
  campOnce: (kind: CampResourceTask | 'mill' | 'lumber' | 'mining') => Action[];
  addQueue: (count: number, task: Task, note: string, extra?: Action[]) => void;
  addSame: (note: string, actions: Action[]) => void;
  addGradualFarms: (count: number, batch: number, note: string, minWood?: number) => void;
}) {
  const {
    ft,
    castleClick,
    feudalSplit,
    wantStonePre,
    wantGoldPre,
    stoneStartVil,
    goldStartVil,
    transitionFarms,
    landingFood,
    unitWoodCost,
    alloc,
    state,
    campOnce,
    addQueue,
    addSame,
    addGradualFarms,
  } = input;
  const needsUpgrade = ft.unitId === 75 || ft.unitId === 2588;
  if (needsUpgrade) addSame('升级封建过渡兵种。', [{ type: 'upgrade', unit: ft.unitId }]);

  const addedTotal = Math.max(0, castleClick - state.assigned);
  if (addedTotal === 0) {
    addSame(`训练 ${ft.count} 名封建过渡兵种（新训不含开局斥候）。`, [{ type: 'train', unit: ft.unitId, count: ft.count }]);
    return;
  }

  // 从第 2 个封建补民起（建筑完工窗口）开始分散排入过渡兵，最后 1 个补民前确保全部 count 只入队
  const startOffset = addedTotal >= 3 ? 1 : 0;
  const slots = Math.max(1, addedTotal - startOffset);
  let remainingUnits = ft.count;
  const minWoodForFtFarms = unitWoodCost > 0 ? Math.max(feudalSplit.wood, 7) : Math.max(5, Math.min(feudalSplit.wood, 6));
  const feudalFarmCap =
    unitWoodCost > 0
      ? Math.max(transitionFarms + 2, Math.min(Math.max(landingFood + 2, 8), 10))
      : Math.max(transitionFarms + 4, Math.min(Math.max(landingFood, 10), 14));

  for (let stepIdx = 0; stepIdx < addedTotal; stepIdx++) {
    const nextVil = state.assigned + 1;
    const now = resOf(alloc);
    let task: Task;
    let extra: Action[] = [];
    if (wantStonePre && nextVil >= stoneStartVil && now.stone < feudalSplit.stone) {
      task = 'stone';
      extra = campOnce('stone');
    } else if (wantGoldPre && nextVil >= goldStartVil && now.gold < feudalSplit.gold) {
      task = 'gold';
      extra = campOnce('gold');
    } else if (now.wood < feudalSplit.wood) {
      task = 'wood';
    } else if (state.farmsPlanned < feudalFarmCap) {
      task = 'farm';
      if (alloc.farm >= state.farmsPlanned) extra = [{ type: 'build', building: 50, count: 1 }];
    } else {
      task = 'wood';
    }

    if (stepIdx >= startOffset && remainingUnits > 0) {
      const slotsLeft = addedTotal - stepIdx;
      const batch = stepIdx === addedTotal - 1 ? remainingUnits : Math.min(remainingUnits, Math.max(1, Math.ceil(remainingUnits / Math.min(slots, slotsLeft))));
      if (batch > 0) {
        extra = [...extra, { type: 'train', unit: ft.unitId, count: batch }];
        remainingUnits -= batch;
      }
    }
    addQueue(1, task, '封建过渡期补民并持续训练压制兵种。', extra);

    // 封建早期把升封阶段积攒的多余伐木/吃肉闲置村民渐进转入农田，确保过渡兵与点城 800 食物同步达标
    if (stepIdx >= 1 && stepIdx % 2 === 1 && state.farmsPlanned < feudalFarmCap && alloc.wood > minWoodForFtFarms) {
      const batchFarms = Math.min(2, feudalFarmCap - state.farmsPlanned, alloc.wood - minWoodForFtFarms);
      if (batchFarms > 0) addGradualFarms(batchFarms, 1, '封建过渡期将多余伐木工渐进转田保障食物供给。', minWoodForFtFarms);
    }
  }
  if (remainingUnits > 0) addSame(`补齐剩余 ${remainingUnits} 名封建过渡兵入队。`, [{ type: 'train', unit: ft.unitId, count: remainingUnits }]);
}

/** 城堡时代落地收尾（从城堡到达步骤至首轮稳态军事训练，含升城前买石与到城市场交易）。 */
export function appendCastleLanding(input: {
  goal: NormalizedCustomBuildGoal;
  params: PlanParams;
  eco: EcoData;
  writer: ReturnType<typeof createPlanWriter>;
  castleClick: number;
  finalVils: number;
  freeAtCastle: number;
  wantStonePre: boolean;
  wantGoldPre: boolean;
  needResearchTech: (id: number) => boolean;
  castleHeavy: { buildingId: number; count: number }[];
  castleResearchBuys: CustomMarketOrder[];
  builderPlans: BuilderPlan[];
  campPhysics?: CivCampPhysicsSnapshot;
}) {
  const {
    goal,
    params,
    eco,
    writer,
    castleClick,
    finalVils,
    freeAtCastle,
    wantStonePre,
    wantGoldPre,
    needResearchTech,
    castleHeavy,
    castleResearchBuys,
    builderPlans,
    campPhysics,
  } = input;
  const { alloc, builtCounts, state, addQueue, addSame, safeMove, safeTransfer, addGradualFarms, campOnce } = writer;

  const castleActs: Action[] = [];
  for (const o of castleResearchBuys) {
    castleActs.push({ type: 'marketTrade', resource: o.resource, direction: o.direction, lots: o.lots });
  }
  for (const h of castleHeavy) castleActs.push({ type: 'build', building: h.buildingId, count: h.count });
  for (const b of goal.requiredBuildings) {
    if (HEAVY_IDS.has(b.buildingId) || [70, 50].includes(b.buildingId)) continue;
    const missing = Math.max(0, b.count - (builtCounts.get(b.buildingId) ?? 0));
    if (missing > 0) castleActs.push({ type: 'build', building: b.buildingId, count: missing });
  }
  const castleEcoTechActs: Action[] = [];
  for (const t of goal.techs.effectiveEcoTechs) {
    const tAge = (eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? (t === 506 ? 3 : 1);
    if (tAge === 3 && needResearchTech(t)) (castleHeavy.length ? castleEcoTechActs : castleActs).push({ type: 'research', tech: t });
  }
  const bohemianChemTail: Action[] = [];
  if (goal.civ === 'Bohemians' && goal.techs.requiredUnlockTechs.includes(47)) {
    if ((builtCounts.get(209) ?? 0) === 0 && !castleActs.some((a) => a.type === 'build' && a.building === 209)) {
      bohemianChemTail.push({ type: 'build', building: 209, count: 1 });
    }
    bohemianChemTail.push({ type: 'research', tech: 47 });
  }
  const splitCastleEcoStep = castleHeavy.length > 0 && castleEcoTechActs.length > 0;
  if (!splitCastleEcoStep && bohemianChemTail.length) castleActs.push(...bohemianChemTail);
  if (wantStonePre && params.stoneStartVil > castleClick) {
    const moveSt = safeMove('wood', 'stone', 2).length ? safeMove('wood', 'stone', 2) : safeMove('hunt', 'stone', 2);
    if (moveSt.length) addSame('采石起点延后，升城前夕紧急调人采石。', [...moveSt, ...campOnce('stone')]);
  }
  if (wantGoldPre && params.goldStartVil > castleClick) {
    const moveG = safeMove('wood', 'gold', 2).length ? safeMove('wood', 'gold', 2) : safeMove('hunt', 'gold', 2);
    if (moveG.length) addSame('采金起点延后，升城前夕紧急调人采金。', [...moveG, ...campOnce('gold')]);
  }
  addSame('到达城堡时代，立即开工重型与城堡目标建筑。', castleActs.length ? castleActs : [{ type: 'lure', target: 'deer' }], 'castle');
  if (splitCastleEcoStep) addSame('重型建筑开工后研究城堡经济科技。', [...castleEcoTechActs, ...bohemianChemTail]);
  emitMarketTrades(addSame, goal.market, 'castle-arrival');

  if (castleHeavy.length) {
    const { queuedFuture, nonLockedTransfer, simAfterLock } = planHeavyReturn(
      castleHeavy,
      alloc,
      state.assigned,
      finalVils,
      freeAtCastle,
      params,
      builderPlans,
    );
    if (nonLockedTransfer.length) addSame('重型建筑已锁定施工，其余村民调整至稳态岗位。', nonLockedTransfer);
    const tailFarms = Math.max(0, params.landing.food - state.farmsPlanned);
    if (tailFarms > 0) addGradualFarms(tailFarms, 1, '重型建筑开工后补齐剩余稳态农田。', Math.max(6, params.landing.wood + 1), simAfterLock);
    for (const task of queuedFuture) addQueue(1, task, '城堡施工与过渡期继续补充稳态村民。');
  } else {
    const tailFarms = Math.max(0, params.landing.food - state.farmsPlanned);
    if (tailFarms > 0) addGradualFarms(tailFarms, 1, '到达城堡后补齐剩余稳态农田。', Math.max(6, params.landing.wood + 1));
    while (state.assigned < finalVils) {
      const now = resOf(alloc);
      const task: Task =
        now.gold < params.landing.gold ? 'gold' : now.wood < params.landing.wood ? 'wood' : now.stone < params.landing.stone ? 'stone' : 'farm';
      addQueue(1, task, '升城后补齐稳态村民。');
    }
    const finalMove = safeTransfer(params.landing, 'farm');
    if (finalMove.length) addSame('调整至城堡稳态村民分配。', finalMove);
  }
  const lateMineCamps: Action[] = [
    ...(params.landing.gold > 0 ? campOnce('gold') : []),
    ...(params.landing.stone > 0 ? campOnce('stone') : []),
  ];
  if (lateMineCamps.length) addSame('补建稳态矿区交存营地。', lateMineCamps);
  if (campPhysics) {
    maybeEmitLandingCampExpansions({ goal, alloc: params.landing, estCurrentSec: 1050, physics: campPhysics, writer });
  }
  const trainActs: Action[] = goal.steadyProduction.filter((r) => r.unitId !== 83).map((r) => ({ type: 'train', unit: r.unitId, count: r.count }));
  if (trainActs.length) addSame('产地就绪后启动首轮稳态军事训练。', trainActs);
}

export const CUSTOM_PLANNER_SOURCE = {
  title: 'AoE2 Analyzer custom planner model',
  url: 'https://github.com/linhongcun/aoe2-analyzer',
  author: 'aoe2-analyzer',
  accessed: '2026-12-05',
};

export function makeGeneratedBuildOrder(goal: NormalizedCustomBuildGoal, targetVils: number, steps: import('../buildOrder').Step[]) {
  return {
    id: `custom-${goal.civ.toLowerCase()}-${goal.targetAge}`,
    name: { zh: `${goal.civ} 自定义目标开局`, en: `${goal.civ} custom build` },
    style: goal.steadyProduction.some((x) => x.unitId === 448) ? ('scouts' as const) : ('fast-castle' as const),
    civs: goal.civ === 'Generic' ? [] : [goal.civ],
    map: '自定义陆图',
    difficulty: 'advanced' as const,
    target: { age: goal.targetAge, vils: targetVils },
    summary: '由目标导向求解器生成的自定义开局。',
    sources: [CUSTOM_PLANNER_SOURCE],
    license: 'MIT；模型生成方案，可按同一输入确定性复现。',
    review: { status: 'draft' as const, notes: '自定义求解器输出' },
    steps,
  };
}

export function castleWindowWoodNeed(input: {
  goal: NormalizedCustomBuildGoal;
  eco: EcoData;
  castleHeavy: { buildingId: number; count: number }[];
  deferredFeudalBuilds: { buildingId: number; count: number }[];
  builtCounts: Map<number, number>;
  impPrereqIds: number[];
  needResearchTech: (id: number) => boolean;
}): number {
  const { goal, eco, castleHeavy, deferredFeudalBuilds, builtCounts, impPrereqIds, needResearchTech } = input;
  const impPrereqWood =
    goal.targetAge === 4
      ? impPrereqIds.filter((id) => !HEAVY_IDS.has(id) && (builtCounts.get(id) ?? 0) === 0).reduce((s, id) => s + (eco.buildings[id]?.cost.Wood ?? 175), 0)
      : 0;
  const autoFree = new Set(freeEcoTechIds(eco, goal.civ, goal.targetAge, goal.simParams.team));
  const castleTechWood = goal.techs.effectiveEcoTechs
    .filter((t) => ((eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? 1) === 3 && !autoFree.has(t) && needResearchTech(t))
    .reduce((s, t) => s + (eco.techs[t]?.cost.Wood ?? 0), 0);
  const tcWood = effectiveTcWoodCost(eco, goal.civ, goal.targetAge);
  return (
    castleHeavy.filter((x) => x.buildingId === 109).reduce((s, x) => s + tcWood * x.count, 0) +
    deferredFeudalBuilds.reduce((s, x) => s + (eco.buildings[x.buildingId]?.cost.Wood ?? 175) * x.count, 0) +
    impPrereqWood +
    castleTechWood +
    goal.requiredBuildings
      .filter((x) => !HEAVY_IDS.has(x.buildingId) && ![70, 50].includes(x.buildingId))
      .reduce((s, x) => s + Math.max(0, x.count - (builtCounts.get(x.buildingId) ?? 0)) * (eco.buildings[x.buildingId]?.cost.Wood ?? 175), 0)
  );
}

/** 封建时代目标落地收尾（含封建市场交易、重型建筑返工与首轮稳态军事训练）。 */
export function appendFeudalLanding(input: {
  goal: NormalizedCustomBuildGoal;
  params: PlanParams;
  writer: ReturnType<typeof createPlanWriter>;
  feudalHeavy: { buildingId: number; count: number }[];
  deferredFeudalBuilds?: { buildingId: number; count: number }[];
  feudalResearchWood: number;
  finalVils: number;
  builderPlans: BuilderPlan[];
  campPhysics?: CivCampPhysicsSnapshot;
}) {
  const { goal, params, writer, feudalHeavy, deferredFeudalBuilds = [], feudalResearchWood, finalVils, builderPlans, campPhysics } = input;
  const { alloc, state, addQueue, addSame, safeTransfer, addGradualFarms, campOnce } = writer;
  emitMarketTrades(addSame, goal.market, 'feudal-market');
  if (feudalHeavy.length) {
    const { queuedFuture, nonLockedTransfer, simAfterLock } = planHeavyReturn(feudalHeavy, alloc, state.assigned, finalVils, 0, params, builderPlans);
    if (nonLockedTransfer.length) addSame('调整非锁定村民岗位。', nonLockedTransfer);
    const farmsStill = Math.max(0, params.landing.food - state.farmsPlanned);
    if (farmsStill > 0) addGradualFarms(farmsStill, 1, '渐进补齐封建稳态农田。', 4, simAfterLock, false);
    for (const task of queuedFuture) addQueue(1, task, '封建期补充稳态村民。');
  } else {
    const foodHeavyFeudal = params.landing.gold === 0 && params.landing.food >= 12;
    const keepWood = foodHeavyFeudal
      ? Math.max(7, Math.min(feudalResearchWood, params.landing.wood + 1))
      : Math.max(params.landing.wood + 1, Math.min(feudalResearchWood, params.landing.wood + 2));
    const remTrans = Math.max(0, params.transitionFarms - state.transitionFarmsPlanned);
    if (remTrans > 0) addGradualFarms(remTrans, 1, '到达封建后补建过渡农田。', keepWood, undefined, true, foodHeavyFeudal);
    const farmsStill = Math.max(0, params.landing.food - state.farmsPlanned);
    const firstWave = Math.min(farmsStill, Math.max(2, Math.floor(farmsStill * (foodHeavyFeudal ? 0.5 : 0.6))));
    if (firstWave > 0) addGradualFarms(firstWave, 1, '渐进铺设封建稳态农田。', keepWood, undefined, false, foodHeavyFeudal);
    if (deferredFeudalBuilds.length) {
      addSame(
        '农田基底成形后建造封建军事产地建筑。',
        deferredFeudalBuilds.map((b) => ({ type: 'build' as const, building: b.buildingId, count: b.count })),
      );
    }
    while (state.assigned < finalVils) {
      const now = resOf(alloc);
      const task: Task = foodHeavyFeudal
        ? now.food < params.landing.food
          ? 'farm'
          : 'wood'
        : now.wood < params.landing.wood
          ? 'wood'
          : now.gold < params.landing.gold
            ? 'gold'
            : now.stone < params.landing.stone
              ? 'stone'
              : 'farm';
      const extra: Action[] = task === 'farm' && alloc.farm >= state.farmsPlanned ? [{ type: 'build', building: 50, count: 1 }] : [];
      addQueue(1, task, '封建期继续补齐稳态村民。', extra);
    }
    const moreFarms = Math.max(0, params.landing.food - state.farmsPlanned);
    if (moreFarms > 0) addGradualFarms(moreFarms, 1, '继续补齐全部稳态农田。', Math.max(params.landing.wood, 6));
    const finalMove = safeTransfer(params.landing, 'farm');
    if (finalMove.length) addSame('调整至封建稳态分配。', finalMove);
  }
  const feudalLateCamps: Action[] = [
    ...(params.landing.gold > 0 ? campOnce('gold') : []),
    ...(params.landing.stone > 0 ? campOnce('stone') : []),
  ];
  if (feudalLateCamps.length) addSame('补建稳态矿区交存营地。', feudalLateCamps);
  if (campPhysics) {
    maybeEmitLandingCampExpansions({ goal, alloc: params.landing, estCurrentSec: 750, physics: campPhysics, writer });
  }
  const trainActs: Action[] = goal.steadyProduction.filter((r) => r.unitId !== 83).map((r) => ({ type: 'train', unit: r.unitId, count: r.count }));
  if (trainActs.length) addSame('产地就绪后启动首轮稳态军事训练。', trainActs);
}
