/** 第 4 时代直帝（Fast Imperial）计划生成模块（issue 1846）。 */
import type { Action, Task } from '../buildOrder';
import type { EcoData } from '../buildSim';
import { MARKET_DATA } from '../market';
import type { BuilderPlan, NormalizedCustomBuildGoal, PlanParams } from './types';
import { emitMarketTrades, marketStonePlan, needsMarketBuilding } from './planAdvanced';
import { maybeEmitLandingCampExpansions, type CivCampPhysicsSnapshot } from './planCampExpansion';
import { fitSplit, HEAVY_IDS, planHeavyReturn, RES4, resOf, splitOfAlloc } from './planHelpers';
import type { createPlanWriter } from './planHelpers';

const CHURCH_CIVS = new Set(['Armenians', 'Georgians']);
const IMPERIAL_PREREQ_POOL = [209, 49, 104, 1806, 82, 1251] as const;

export function hasFreeChemistry(eco: EcoData, civ: string): boolean {
  if (civ === 'Generic') return false;
  const chemEn = ((eco.techs[47] as { en?: string } | undefined)?.en ?? 'chemistry').toLowerCase();
  return (eco.civEco[civ] ?? []).some(
    (r) => r.source !== 'team' && r.effects.some((e) => e.kind === 'freeTech' && (e.techName ?? '').toLowerCase() === chemEn),
  );
}

export function hasFreeGuilds(eco: EcoData, civ: string): boolean {
  if (civ === 'Generic' || !(MARKET_DATA.guilds.civs as readonly string[]).includes(civ)) return false;
  const guildsEn = ((eco.techs[15] as { en?: string } | undefined)?.en ?? 'guilds').toLowerCase();
  return (eco.civEco[civ] ?? []).some(
    (r) =>
      r.source !== 'team' &&
      (r.effects.some((e) => e.kind === 'freeTech' && (e.techName ?? '').toLowerCase() === guildsEn) ||
        (r.effects.some((e) => e.kind === 'techTime' && e.tech === 15 && e.op === 'set' && e.v === 0) &&
          r.effects.some((e) => e.kind === 'techCost' && e.tech === 15 && e.op === 'set' && e.v === 0))),
  );
}

/** 选定升帝前置建筑（遵循 eco.ageReq["4"]：高棉免前置；单城堡/营垒满足；否则 2 座不同类城堡建筑）。 */
export function imperialPrereqIds(goal: NormalizedCustomBuildGoal, eco: EcoData): number[] {
  const needsChem = goal.techs.requiredUnlockTechs.includes(47) && !hasFreeChemistry(eco, goal.civ);
  if (goal.civ === 'Khmer') return needsChem ? [209] : [];

  const hasCastleOrKrepost = goal.requiredBuildings.some((x) => x.buildingId === 82 || x.buildingId === 1251);
  if (hasCastleOrKrepost) return needsChem ? [209] : [];

  const prereqs: number[] = [];
  const pushUnique = (id: number) => {
    if (!prereqs.includes(id)) prereqs.push(id);
  };
  for (const id of IMPERIAL_PREREQ_POOL) {
    if (goal.requiredBuildings.some((x) => x.buildingId === id) && prereqs.length < 2) pushUnique(id);
  }
  if (needsChem) pushUnique(209);
  const wantsSiege = goal.steadyProduction.some((x) => x.buildingId === 49) || goal.requiredBuildings.some((x) => x.buildingId === 49);
  if (wantsSiege && prereqs.length < 2) pushUnique(49);

  // 亚美尼亚 / 格鲁吉亚默认选 209 + 49 避开非请求强化教堂降级；其余文明火药优先 209 + 49，普通默认 209 + 104
  const fallback = CHURCH_CIVS.has(goal.civ) || goal.techs.requiredUnlockTechs.includes(47) ? [209, 49] : [209, 104];
  for (const id of fallback) {
    if (prereqs.length < 2) pushUnique(id);
  }
  return prereqs;
}

export function appendImperialStages(input: {
  goal: NormalizedCustomBuildGoal;
  params: PlanParams;
  eco: EcoData;
  writer: ReturnType<typeof createPlanWriter>;
  castleClick: number;
  imperialClick: number;
  finalVils: number;
  freeAtCastle: number;
  freeAtImperial: number;
  needResearchTech: (id: number) => boolean;
  builderPlans: BuilderPlan[];
  deferredFeudalBuilds: { buildingId: number; count: number }[];
  campPhysics?: CivCampPhysicsSnapshot;
}) {
  const {
    goal,
    params,
    eco,
    writer,
    castleClick,
    imperialClick,
    finalVils,
    freeAtCastle,
    freeAtImperial,
    needResearchTech,
    builderPlans,
    deferredFeudalBuilds,
    campPhysics,
  } = input;
  const { alloc, builtCounts, state, addQueue, addSame, safeTransfer, addGradualFarms, campOnce } = writer;
  const freeChem = hasFreeChemistry(eco, goal.civ);
  const freeGuilds = hasFreeGuilds(eco, goal.civ);
  const needsChem = goal.techs.requiredUnlockTechs.includes(47);
  const bohemiansCastleChem = goal.civ === 'Bohemians' && needsChem;
  const impPrereqs = imperialPrereqIds(goal, eco);
  const castleHeavy = goal.requiredBuildings.filter((x) => HEAVY_IDS.has(x.buildingId));
  const { netStoneNeed } = marketStonePlan(goal, eco);

  // 1) 城堡到着：建造升帝前置、重型建筑与城堡科技
  const castleActs: Action[] = [];
  for (const h of castleHeavy) castleActs.push({ type: 'build', building: h.buildingId, count: h.count });
  for (const id of impPrereqs) {
    if (HEAVY_IDS.has(id)) continue;
    const req = Math.max(1, goal.requiredBuildings.find((x) => x.buildingId === id)?.count ?? 1);
    const missing = Math.max(0, req - (builtCounts.get(id) ?? 0));
    if (missing > 0) castleActs.push({ type: 'build', building: id, count: 1 });
  }
  if (needsMarketBuilding(goal) && (builtCounts.get(84) ?? 0) === 0) {
    castleActs.push({ type: 'build', building: 84, count: 1 });
  }
  for (const t of goal.techs.effectiveEcoTechs) {
    const tAge = (eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? (t === 506 ? 3 : 1);
    if (tAge === 3 && needResearchTech(t)) castleActs.push({ type: 'research', tech: t });
  }
  addSame('到达城堡时代，建造升帝前置与城堡关键建筑。', castleActs.length ? castleActs : [{ type: 'lure', target: 'deer' }], 'castle');
  emitMarketTrades(addSame, goal.market, 'castle-arrival');

  // 2) 城堡补民与攒 1000 食 800 金点帝
  const impGold = Math.min(Math.max(8, params.landing.gold), Math.max(7, Math.floor(imperialClick * 0.34)));
  const impWood = Math.min(Math.max(10, params.landing.wood), Math.max(7, Math.floor(imperialClick * 0.28)));
  const impStone = netStoneNeed > 0 ? Math.min(4, Math.max(0, params.landing.stone)) : 0;
  const castleSplit = fitSplit(imperialClick, { wood: impWood, gold: impGold, stone: impStone }, params.phaseSplits.castle ?? {});

  // 城堡重型建筑返工（若城堡阶段需拍城堡 82 / 营垒 1251）
  if (castleHeavy.length) {
    for (const h of castleHeavy) {
      builderPlans.push({
        buildingId: h.buildingId,
        builders: params.heavyBuilders,
        fromPriority: h.buildingId === 109 ? ['wood', 'stone', 'gold', 'hunt', 'berries', 'farm'] : ['stone', 'wood', 'gold', 'hunt', 'berries', 'farm'],
        returnPlan: { gold: Math.min(params.heavyBuilders, 2), farm: Math.max(0, params.heavyBuilders - 2) },
      });
    }
  }

  const preCastleMove = safeTransfer(fitSplit(state.assigned, castleSplit), 'farm');
  if (preCastleMove.length) addSame('调整城堡期分民以筹备 1000 食 800 金升帝。', preCastleMove);

  const targetCastleAssigned = Math.max(castleClick + freeAtCastle, imperialClick);
  while (state.assigned < targetCastleAssigned) {
    const nextVil = state.assigned + 1;
    const instantFreeCastle = freeAtCastle > 0 && nextVil <= castleClick + freeAtCastle;
    const now = resOf(alloc);
    let task: Task;
    let extra: Action[] = [];
    if (now.gold < castleSplit.gold) {
      task = 'gold';
      extra = campOnce('gold');
    } else if (now.wood < castleSplit.wood || instantFreeCastle) {
      task = 'wood';
    } else {
      task = 'farm';
      if (alloc.farm >= state.farmsPlanned) extra = [{ type: 'build', building: 50, count: 1 }];
    }
    addQueue(1, task, '城堡期补充升帝经济村民。', extra);
  }

  if (bohemiansCastleChem) addSame('波希米亚城堡时代提前研究化学。', [{ type: 'research', tech: 47 }]);

  if (Object.keys(params.phaseSplits.castle ?? {}).length) {
    const lockMove = safeTransfer(castleSplit, 'farm');
    if (lockMove.length) addSame('按城堡覆写分配调整点帝前村民岗位。', lockMove);
  }
  addSame('备足资源与升帝前置后点击帝王时代。', [{ type: 'ageUp', age: 4 }], 'imperial-click', { split: splitOfAlloc(alloc) });

  // 3) 升帝途中（190s 黄金窗口）：补齐所有产兵建筑、大学/市场、稳态农田并转向帝王落地配比
  const impWindowBuilds: Action[] = [];
  for (const def of deferredFeudalBuilds) {
    const missing = Math.max(0, def.count - (builtCounts.get(def.buildingId) ?? 0));
    if (missing > 0) impWindowBuilds.push({ type: 'build', building: def.buildingId, count: missing });
  }
  for (const b of goal.requiredBuildings) {
    if (HEAVY_IDS.has(b.buildingId) || [70, 50].includes(b.buildingId)) continue;
    const missing = Math.max(0, b.count - (builtCounts.get(b.buildingId) ?? 0));
    if (missing > 0) impWindowBuilds.push({ type: 'build', building: b.buildingId, count: missing });
  }
  if (needsChem && !freeChem && (builtCounts.get(209) ?? 0) === 0) impWindowBuilds.push({ type: 'build', building: 209, count: 1 });
  if (goal.techs.effectiveEcoTechs.includes(15) && !freeGuilds && (builtCounts.get(84) ?? 0) === 0) impWindowBuilds.push({ type: 'build', building: 84, count: 1 });

  const impWindowSplit = fitSplit(state.assigned, {
    food: params.landing.food,
    wood: Math.max(params.landing.wood, impWindowBuilds.length > 0 ? 8 : 6),
    gold: Math.max(params.landing.gold, needsChem && !freeChem ? 8 : 6),
    stone: params.landing.stone,
  });
  const impWindowActs: Action[] = [...safeTransfer(impWindowSplit, 'farm'), ...impWindowBuilds];
  if (impWindowActs.length) addSame('升帝途中调配分民并提前落成全部产兵与研究建筑。', impWindowActs);

  const farmsLeftBeforeImp = Math.max(0, Math.min(params.landing.food, state.farmsPlanned + 6) - state.farmsPlanned);
  if (farmsLeftBeforeImp > 0) addGradualFarms(farmsLeftBeforeImp, 1, '升帝途中补齐帝王稳态农田。', Math.max(7, params.landing.wood));

  // 4) 到达帝王时代：研究化学（非免费且未提前研）与帝王经济科技
  const impActs: Action[] = [];
  if (needsChem && !freeChem && !bohemiansCastleChem) impActs.push({ type: 'research', tech: 47 });
  for (const t of goal.techs.effectiveEcoTechs) {
    const tAge = (eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? 1;
    if (tAge === 4 && needResearchTech(t) && !(t === 15 && freeGuilds)) impActs.push({ type: 'research', tech: t });
  }
  const impNote =
    needsChem && freeChem
      ? '到达帝王时代，自动免费获得化学并衔接火药与攻城产出。'
      : needsChem && !bohemiansCastleChem
        ? '到达帝王时代，立即在大学研究化学并衔接帝王经济。'
        : '到达帝王时代，衔接帝王经济科技与主力产出。';
  addSame(impNote, impActs.length ? impActs : [{ type: 'lure', target: 'deer' }], 'imperial');

  // 5) 帝王补民与稳态落地
  const postFinalVils = Math.max(finalVils, state.assigned + freeAtImperial);
  if (state.assigned < postFinalVils) {
    const extraFarms = Math.max(0, params.landing.food - state.farmsPlanned);
    if (extraFarms > 0) addGradualFarms(extraFarms, 1, '帝王落地补齐农田。', Math.max(5, params.landing.wood));
    const landingTotals = RES4.reduce((s, r) => s + params.landing[r], 0);
    const targetSplit = landingTotals === postFinalVils ? params.landing : fitSplit(postFinalVils, params.landing, params.phaseSplits.imperial ?? {});
    while (state.assigned < postFinalVils) {
      const now = resOf(alloc);
      const task: Task =
        now.gold < targetSplit.gold ? 'gold' : now.wood < targetSplit.wood ? 'wood' : now.stone < targetSplit.stone ? 'stone' : 'farm';
      addQueue(1, task, '到达帝王后补齐稳态村民。');
    }
    const finalMove = safeTransfer(targetSplit, 'farm');
    if (finalMove.length) addSame('调整至帝王稳态村民分配。', finalMove);
  } else {
    const finalMove = safeTransfer(fitSplit(state.assigned, params.landing, params.phaseSplits.imperial ?? {}), 'farm');
    if (finalMove.length) addSame('调整至帝王稳态村民分配。', finalMove);
  }

  const impLateCamps: Action[] = [
    ...(params.landing.gold > 0 ? campOnce('gold') : []),
    ...(params.landing.stone > 0 ? campOnce('stone') : []),
  ];
  if (impLateCamps.length) addSame('补建帝王矿区交存营地。', impLateCamps);
  if (campPhysics) {
    maybeEmitLandingCampExpansions({ goal, alloc: params.landing, estCurrentSec: 1380, physics: campPhysics, writer });
  }

  // 6) 首轮帝王主力训练（依赖化学的单位自动等待化学完工）
  const trainActs: Action[] = goal.steadyProduction.filter((r) => r.unitId !== 83).map((r) => ({ type: 'train', unit: r.unitId, count: r.count }));
  if (trainActs.length) addSame('产兵条件就绪后启动首轮帝王主力持续训练。', trainActs);
  void planHeavyReturn;
}
