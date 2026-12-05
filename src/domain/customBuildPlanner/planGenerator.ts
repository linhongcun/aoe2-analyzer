/** Step B：由求解参数生成仅在自然操作节点调整分配的标准 BuildOrder。 */
import type { Action, BuildOrder, Task } from '../buildOrder';
import { civNoHouses, type EcoData } from '../buildSim';
import type { BuilderPlan, NormalizedCustomBuildGoal, PlanParams, SteadyStateSummary } from './types';
import { freeEcoTechIds } from './steadyState';
import {
  castlePrereqIds,
  castleResearchSplit,
  createPlanWriter,
  DEFAULT_FEUDAL_BUILDINGS,
  fitSplit,
  HEAVY_IDS,
  meatSum,
  planHeavyReturn,
  RES4,
  resOf,
  splitOfAlloc,
  startVillagersFor,
  totalBuildingStoneNeed,
} from './planHelpers';

const SOURCE = {
  title: 'AoE2 Analyzer custom planner model',
  url: 'https://github.com/linhongcun/aoe2-analyzer',
  author: 'aoe2-analyzer',
  accessed: '2026-12-05',
};

interface GeneratedPlan {
  order: BuildOrder;
  builderPlans: BuilderPlan[];
  transitionFarmsPlanned: number;
}

export function generateCandidatePlan(
  goal: NormalizedCustomBuildGoal,
  _steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  buildingAge?: Record<number, number>,
): GeneratedPlan {
  const noHouses = civNoHouses(eco, goal.civ);
  const startVils = startVillagersFor(goal.civ);
  const click = params.feudalClickVils;
  const castleClick = goal.targetAge === 3 ? click + params.feudalAddedVils : click;
  const freeAtCastle = goal.targetAge === 3 && goal.civ === 'Bengalis' ? 2 : 0;
  const landingTotal = RES4.reduce((s, r) => s + params.landing[r], 0);
  const finalVils = Math.max(castleClick + freeAtCastle, landingTotal);
  const { steps, alloc, builtCounts, state, emit, addQueue, addSame, safeMove, safeTransfer, addGradualFarms, campOnce } = createPlanWriter(goal.civ);
  const autoFreeTechs = new Set(freeEcoTechIds(eco, goal.civ, goal.targetAge, goal.simParams.team));
  const explicitTechSet = new Set(goal.techs.ecoTechs);
  const needResearchTech = (id: number) => !autoFreeTechs.has(id) || explicitTechSet.has(id);

  // --- 1) 黑暗开局 ---
  const loomAtOpening = !noHouses && (goal.civ === 'Chinese' || goal.civ === 'Mayans') && goal.techs.loom === 'dark';
  const isChinese = goal.civ === 'Chinese';
  const openingBuilders = noHouses || isChinese ? 0 : 1;
  const openingHouses = noHouses ? 0 : isChinese ? 1 : 2;
  const openingActs: Action[] = [];
  if (isChinese) {
    openingActs.push({ type: 'gather', task: 'hunt', count: startVils }, { type: 'build', building: 70, count: 1 });
  } else {
    if (openingBuilders > 0) openingActs.push({ type: 'gather', task: 'build', count: openingBuilders }, { type: 'build', building: 70, count: openingHouses });
    if (startVils > openingBuilders) openingActs.push({ type: 'gather', task: 'hunt', count: startVils - openingBuilders });
  }
  if (loomAtOpening) openingActs.push({ type: 'research', tech: 22 });
  const openingNote = noHouses
    ? '匈奴开局零造房，全部村民立即吃肉。'
    : isChinese
      ? '中国开局全员吃羊并立即织布，盖 1 座房子。'
      : `开局 ${openingBuilders} 人盖 ${openingHouses} 座房子，其余村民立即吃肉。`;
  emit(startVils, openingActs, openingNote, undefined, openingHouses ? { houseText: [`盖 ${openingHouses} 座房子`] } : {});

  const room = () => Math.max(0, click - state.assigned);
  const firstMeatAdd = isChinese ? 2 : goal.civ === 'Mayans' ? 2 : 3;
  addQueue(
    Math.min(firstMeatAdd, room()),
    'hunt',
    openingBuilders ? '盖房村民归队吃肉，新村民继续吃羊。' : '新村民继续吃羊。',
    openingBuilders ? safeMove('build', 'hunt', openingBuilders) : [],
  );
  const earlyWood = noHouses && goal.targetAge === 2 ? 2 : 3;
  addQueue(Math.min(earlyWood, room()), 'wood', '新村民去伐木并建伐木场。', campOnce('lumber'));
  if (goal.mapFood.boar > 0) addQueue(Math.min(1, room()), 'boar', '一名村民引第一头野猪。', [{ type: 'lure', target: 'boar' }]);
  const berryTask: Task = goal.mapFood.berries > 0 ? 'berries' : 'hunt';
  const needBarracks =
    goal.requiredBuildings.some((x) => x.buildingId === 12) ||
    (goal.civ !== 'Khmer' && goal.requiredBuildings.some((x) => x.buildingId === 101 || x.buildingId === 87));
  const netStoneNeed = Math.max(0, totalBuildingStoneNeed(goal, eco) - 200);
  const wantStonePre = netStoneNeed > 0 || params.landing.stone > 0;
  const wantGoldPre = goal.targetAge === 3 || params.landing.gold > 0;
  const availStoneSec =
    params.stoneStartVil <= castleClick
      ? Math.max(
          120,
          Math.max(0, click - params.stoneStartVil) * 25 +
            130 +
            Math.max(0, castleClick - Math.max(click, params.stoneStartVil)) * 25 +
            (goal.targetAge === 3 ? 160 : 0),
        )
      : 0;
  const stoneMinersTotal =
    wantStonePre && params.stoneStartVil <= castleClick ? Math.min(8, Math.max(2, Math.ceil((netStoneNeed + 60) / (availStoneSec * 0.28)))) : 0;
  const darkStoneTarget =
    wantStonePre && params.stoneStartVil <= click
      ? Math.min(4, Math.max(2, Math.min(click - params.stoneStartVil + 1, Math.ceil(stoneMinersTotal * 0.5) + (params.stoneStartVil <= 15 ? 1 : 0))))
      : 0;
  const darkGoldTarget = wantGoldPre && params.goldStartVil <= click ? (goal.targetAge === 3 ? 2 : Math.min(3, Math.max(1, params.landing.gold))) : 0;
  const darkWoodTarget = goal.targetAge === 3 ? Math.min(7, Math.max(5, click - 15)) : noHouses ? 2 : 4;
  const darkSplit = fitSplit(click, { wood: darkWoodTarget, gold: darkGoldTarget, stone: darkStoneTarget }, params.phaseSplits.dark ?? {});

  const lureActsForDark = () => {
    const lureActs: Action[] = [];
    if (goal.mapFood.boar > 1) lureActs.push({ type: 'lure', target: 'boar' });
    if (goal.mapFood.deerCount > 0) lureActs.push({ type: 'lure', target: 'deer', count: goal.mapFood.deerCount });
    return lureActs;
  };
  if (goal.targetAge === 3) {
    if (isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0))
      addQueue(Math.min(2, room()), 'hunt', '中国低起始木先补吃肉村民再建磨坊。', lureActsForDark());
    addQueue(Math.min(1, room()), berryTask, '建磨坊并开始采浆果。', campOnce('mill'));
    if (!isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0))
      addQueue(Math.min(2, room()), 'hunt', '补充吃肉村民并继续引猪推鹿。', lureActsForDark());
    const preBerry = wantStonePre && params.stoneStartVil <= 15 ? 2 : 3;
    if (goal.mapFood.berries > 0 && room() > 0) addQueue(Math.min(preBerry, room()), 'berries', '补充浆果采集村民。');
  } else {
    if (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0)
      addQueue(Math.min(isChinese ? 4 : 6, room()), 'hunt', '优先集中吃肉并引第二头野猪。', lureActsForDark());
    if (room() > 0) addQueue(Math.min(1, room()), berryTask, '木材就绪后建磨坊补足封建前置。', campOnce('mill'));
  }

  let darkFarmsBuilt = 0;
  const maxDarkFarms = goal.targetAge === 3 ? (wantStonePre && click <= 23 ? 1 : Math.min(2, Math.max(0, params.transitionFarms - 1))) : 0;
  while (state.assigned < click) {
    const nextVil = state.assigned + 1;
    if (goal.targetAge === 3 && darkFarmsBuilt < maxDarkFarms && alloc.wood >= 4) {
      if ((darkFarmsBuilt === 0 && state.assigned >= 19) || (darkFarmsBuilt === 1 && state.assigned >= 21)) {
        addGradualFarms(1, 1, '自然食物消耗过半后间隔铺设 1 块过渡农田。', 4, undefined, true);
        darkFarmsBuilt += 1;
      }
    }
    if (!noHouses && (params.extraDarkHouses ?? 0) > 0 && state.assigned === Math.min(click - 1, 14)) {
      addSame('提前补建房屋避免人口阻塞。', [{ type: 'build', building: 70, count: params.extraDarkHouses! }], undefined, { houseText: ['提前补建房屋'] });
    }
    const now = resOf(alloc);
    let task: Task = 'hunt';
    let extra: Action[] = [];
    if (goal.targetAge === 3 && now.wood < Math.min(4, darkSplit.wood) && state.assigned >= 16) task = 'wood';
    else if (wantStonePre && nextVil >= params.stoneStartVil && now.stone < darkSplit.stone) {
      task = 'stone';
      extra = campOnce('mining');
    } else if (wantGoldPre && nextVil >= params.goldStartVil && now.gold < darkSplit.gold) {
      task = 'gold';
      extra = campOnce('mining');
    } else if (now.wood < darkSplit.wood && state.assigned >= 16) task = 'wood';
    addQueue(
      1,
      task,
      task === 'stone' ? '按采石起点补采石村民。' : task === 'gold' ? '按采金起点补采金村民。' : task === 'wood' ? '补充伐木村民。' : '继续补食物村民。',
      extra,
    );
  }

  // --- 2) 点击封建（绝不在 ageUp 前压入农田；先落调人步骤再写检查点确保 step.split 与动作后 alloc 一致） ---
  if (Object.keys(params.phaseSplits.dark ?? {}).length) {
    const darkMove = safeTransfer(darkSplit, 'hunt');
    if (darkMove.length) addSame('按黑暗覆写分配调整点封前村民岗位。', darkMove);
  }
  const clickActions: Action[] = [];
  if (goal.techs.loom === 'dark' && !loomAtOpening) clickActions.push({ type: 'research', tech: 22 });
  clickActions.push({ type: 'ageUp', age: 2 });
  addSame('达到点封人口后立即点击封建时代。', clickActions, 'feudal-click', { split: splitOfAlloc(alloc) });

  // --- 3) 升级封建途中（130s 黄金窗口） ---
  const feudalResearchWood =
    goal.targetAge === 2
      ? Math.min(click - 6, Math.max(9, params.landing.wood + 3))
      : goal.civ === 'Khmer' && params.feudalAddedVils === 0
        ? Math.min(7, Math.max(5, click - 18))
        : Math.min(Math.max(8, click - 12), needBarracks ? 10 : 9);
  const feudalResearchStone =
    wantStonePre && params.stoneStartVil <= click ? Math.min(click <= 23 ? 2 : 3, Math.max(darkSplit.stone, params.stoneStartVil <= 15 ? 3 : 2)) : 0;
  const feudalResearchGold =
    wantGoldPre && (goal.targetAge === 2 ? params.goldStartVil <= click + 1 : params.goldStartVil <= click)
      ? Math.max(darkSplit.gold, goal.targetAge === 2 ? Math.min(params.landing.gold, Math.max(2, Math.ceil(params.landing.gold * 0.6))) : 2)
      : 0;
  const feudalResearchSplit = fitSplit(click, { wood: feudalResearchWood, gold: feudalResearchGold, stone: feudalResearchStone });
  const researchActs: Action[] = [...safeTransfer(feudalResearchSplit, 'hunt')];
  const needMiningNow = (feudalResearchSplit.gold > 0 || feudalResearchSplit.stone > 0) && campOnce('mining').length > 0;
  if (needMiningNow && !needBarracks) researchActs.push(...campOnce('mining'));
  addSame('升封途中调配木石金为封建建筑与过渡田备料。', researchActs);
  if (goal.targetAge === 2 && goal.mapFood.berries > 0 && alloc.berries < 4 && meatSum(alloc) > 2) {
    const toBerries = safeMove('hunt', 'berries', Math.min(4 - alloc.berries, meatSum(alloc) - 2));
    if (toBerries.length) addSame('升封途中补充浆果采集村民。', toBerries);
  }
  if (needBarracks) {
    const reqBarracks = Math.max(1, goal.requiredBuildings.find((x) => x.buildingId === 12)?.count ?? 0);
    const addB = Math.max(0, reqBarracks - (builtCounts.get(12) ?? 0));
    if (addB > 0) addSame('升封途中建造兵营，到达封建即可直接起产地。', [{ type: 'build', building: 12, count: addB }]);
  }
  if (needMiningNow && needBarracks && campOnce('mining').length > 0) addSame('兵营开工后补建采矿营地。', campOnce('mining'));
  const remTransition = Math.max(0, params.transitionFarms - state.transitionFarmsPlanned);
  if (goal.targetAge === 2 && remTransition >= 1) {
    const preFeudalCap = params.landing.gold > 0 ? Math.min(remTransition, 2) : remTransition;
    if (preFeudalCap > 0) addGradualFarms(preFeudalCap, 1, '兵营开工后渐进补建过渡农田衔接自然粮。', Math.max(params.landing.wood + 1, 7), undefined, true);
  } else if (goal.targetAge === 3 && remTransition >= 1) {
    addGradualFarms(Math.min(remTransition, 2), 1, '升封途中补建过渡农田衔接自然粮。', 8, undefined, true);
  }

  // --- 4) 到达封建（独立步骤，feudalAddedVils === 0 亦合法） ---
  const castlePrereqs = castlePrereqIds(goal);
  const feudalStepActs: Action[] = [];
  if (goal.techs.loom === 'feudal') feudalStepActs.push({ type: 'research', tech: 22 });
  const deferredFeudalBuilds: { buildingId: number; count: number }[] = [];
  const feudalHeavy: { buildingId: number; count: number }[] = [];

  if (goal.targetAge === 2) {
    for (const b of goal.requiredBuildings) {
      if (HEAVY_IDS.has(b.buildingId)) {
        feudalHeavy.push(b);
        feudalStepActs.push({ type: 'build', building: b.buildingId, count: b.count });
      }
    }
    for (const b of goal.requiredBuildings) {
      if (HEAVY_IDS.has(b.buildingId) || [70, 50].includes(b.buildingId)) continue;
      const missing = Math.max(0, b.count - (builtCounts.get(b.buildingId) ?? 0));
      if (missing > 0) feudalStepActs.push({ type: 'build', building: b.buildingId, count: missing });
    }
  } else {
    for (const id of castlePrereqs) {
      const req = goal.requiredBuildings.find((x) => x.buildingId === id)?.count ?? 1;
      const missing = Math.max(0, req - (builtCounts.get(id) ?? 0));
      if (missing <= 0) continue;
      feudalStepActs.push({ type: 'build', building: id, count: 1 });
      if (missing > 1) deferredFeudalBuilds.push({ buildingId: id, count: missing - 1 });
    }
    if (goal.civ === 'Khmer') {
      for (const b of goal.requiredBuildings) {
        const bAge = buildingAge?.[b.buildingId] ?? (DEFAULT_FEUDAL_BUILDINGS.has(b.buildingId) ? 2 : 3);
        if (bAge <= 2 && !HEAVY_IDS.has(b.buildingId) && ![70, 50].includes(b.buildingId)) {
          const missing = Math.max(0, b.count - (builtCounts.get(b.buildingId) ?? 0));
          if (missing > 0) deferredFeudalBuilds.push({ buildingId: b.buildingId, count: missing });
        }
      }
    }
  }
  for (const t of goal.techs.effectiveEcoTechs) {
    if (((eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? 1) === 2 && needResearchTech(t)) feudalStepActs.push({ type: 'research', tech: t });
  }
  addSame('到达封建时代，建造核心建筑并推进封建经济。', feudalStepActs.length ? feudalStepActs : [{ type: 'lure', target: 'deer' }], 'feudal');

  // --- 5) 目标封建 vs 目标城堡收尾 ---
  const builderPlans: BuilderPlan[] = [];
  if (goal.targetAge === 2) {
    if (feudalHeavy.length) {
      const { queuedFuture, nonLockedTransfer, simAfterLock } = planHeavyReturn(feudalHeavy, alloc, state.assigned, finalVils, 0, params, builderPlans);
      if (nonLockedTransfer.length) addSame('调整非锁定村民岗位。', nonLockedTransfer);
      const farmsStill = Math.max(0, params.landing.food - state.farmsPlanned);
      if (farmsStill > 0) addGradualFarms(farmsStill, 1, '渐进补齐封建稳态农田。', 4, simAfterLock, false);
      for (const task of queuedFuture) addQueue(1, task, '封建期补充稳态村民。');
    } else {
      const keepWood = Math.max(params.landing.wood + 1, Math.min(feudalResearchWood, params.landing.wood + 2));
      const remTrans = Math.max(0, params.transitionFarms - state.transitionFarmsPlanned);
      if (remTrans > 0) addGradualFarms(remTrans, 1, '到达封建后补建过渡农田。', keepWood, undefined, true);
      const farmsStill = Math.max(0, params.landing.food - state.farmsPlanned);
      const firstWave = Math.min(farmsStill, Math.max(1, Math.min(2, Math.floor(farmsStill * 0.5))));
      if (firstWave > 0) addGradualFarms(firstWave, 1, '渐进铺设封建稳态农田。', keepWood);
      while (state.assigned < finalVils) {
        const now = resOf(alloc);
        const task: Task =
          now.wood < params.landing.wood ? 'wood' : now.gold < params.landing.gold ? 'gold' : now.stone < params.landing.stone ? 'stone' : 'farm';
        addQueue(1, task, '封建期继续补齐稳态村民。');
      }
      const moreFarms = Math.max(0, params.landing.food - state.farmsPlanned);
      if (moreFarms > 0) addGradualFarms(moreFarms, 1, '继续补齐全部稳态农田。', Math.max(params.landing.wood, 6));
      const finalMove = safeTransfer(params.landing, 'farm');
      if (finalMove.length) addSame('调整至封建稳态分配。', finalMove);
    }
    const trainActs: Action[] = goal.steadyProduction.filter((r) => r.unitId !== 83).map((r) => ({ type: 'train', unit: r.unitId, count: r.count }));
    if (trainActs.length) addSame('产地就绪后启动首轮稳态军事训练。', trainActs);
  } else {
    const feudalGoldTarget =
      wantGoldPre && params.goldStartVil <= castleClick ? Math.min(Math.max(2, Math.ceil(params.landing.gold * 0.45)), Math.max(2, castleClick - 16)) : 0;
    const feudalStoneTarget =
      wantStonePre && params.stoneStartVil <= castleClick ? Math.min(5, Math.max(feudalResearchStone, Math.ceil(stoneMinersTotal * 0.6))) : 0;
    const feudalWoodTarget = Math.min(8, Math.max(6, castleClick - 16 - feudalGoldTarget - feudalStoneTarget));
    const feudalSplit = fitSplit(castleClick, { wood: feudalWoodTarget, gold: feudalGoldTarget, stone: feudalStoneTarget }, params.phaseSplits.feudal ?? {});
    while (state.assigned < castleClick) {
      const nextVil = state.assigned + 1;
      const now = resOf(alloc);
      let task: Task;
      let extra: Action[] = [];
      if (wantStonePre && nextVil >= params.stoneStartVil && now.stone < feudalSplit.stone) {
        task = 'stone';
        extra = campOnce('mining');
      } else if (wantGoldPre && nextVil >= params.goldStartVil && now.gold < feudalSplit.gold) {
        task = 'gold';
        extra = campOnce('mining');
      } else if (now.wood < feudalSplit.wood) task = 'wood';
      else {
        task = state.farmsPlanned < Math.max(params.transitionFarms, Math.min(params.landing.food, 8)) ? 'farm' : 'hunt';
        if (task === 'farm' && alloc.farm >= state.farmsPlanned) extra = [{ type: 'build', building: 50, count: 1 }];
      }
      addQueue(1, task, '封建期按城堡配比补充村民。', extra);
    }
    const feudalFarmGoal = Math.min(params.landing.food, Math.max(params.transitionFarms, Math.floor(params.landing.food * 0.55)));
    if (state.farmsPlanned < feudalFarmGoal && goal.overrides.feudalAddedVils !== 0 && params.feudalAddedVils >= 5) {
      addGradualFarms(
        Math.min(3, feudalFarmGoal - state.farmsPlanned),
        1,
        '长封建期点城前渐进补足农田。',
        7,
        undefined,
        state.transitionFarmsPlanned < params.transitionFarms,
      );
    }
    if (Object.keys(params.phaseSplits.feudal ?? {}).length) {
      const feudalMove = safeTransfer(feudalSplit, state.farmsPlanned > 0 ? 'farm' : 'hunt');
      if (feudalMove.length) addSame('按封建覆写分配调整点城前村民岗位。', feudalMove);
    }
    addSame('备足资源与前置后点击城堡时代。', [{ type: 'ageUp', age: 3 }], 'castle-click', { split: splitOfAlloc(alloc) });

    // --- 城堡研究 160s 黄金窗口 ---
    const castleHeavy = goal.requiredBuildings.filter((x) => HEAVY_IDS.has(x.buildingId));
    const castleWoodNeed =
      castleHeavy.filter((x) => x.buildingId === 109).reduce((s, x) => s + 275 * x.count, 0) +
      deferredFeudalBuilds.reduce((s, x) => s + (eco.buildings[x.buildingId]?.cost.Wood ?? 175) * x.count, 0) +
      goal.requiredBuildings
        .filter((x) => !HEAVY_IDS.has(x.buildingId) && ![70, 50].includes(x.buildingId))
        .reduce((s, x) => s + Math.max(0, x.count - (builtCounts.get(x.buildingId) ?? 0)) * (eco.buildings[x.buildingId]?.cost.Wood ?? 175), 0);
    const { wood: castleResearchWood, split: researchTarget } = castleResearchSplit(params, {
      click,
      castleClick,
      wantStonePre,
      wantGoldPre,
      netStoneNeed,
      darkStoneTarget,
      feudalResearchStone,
      feudalStoneTarget,
      castleWoodNeed,
      farmsPlanned: state.farmsPlanned,
    });
    const researchMoveActs = safeTransfer(researchTarget, state.farmsPlanned > 0 ? 'farm' : 'hunt');
    if ((researchTarget.gold > 0 || researchTarget.stone > 0) && campOnce('mining').length) researchMoveActs.push(...campOnce('mining'));
    for (const def of deferredFeudalBuilds) {
      const missing = Math.max(0, def.count - Math.max(0, (builtCounts.get(def.buildingId) ?? 0) - 1));
      if (missing > 0) researchMoveActs.push({ type: 'build', building: def.buildingId, count: missing });
    }
    addSame('升城途中调配木金石并补全封建产地建筑。', researchMoveActs);

    const reserveFarmsForPostCastle = castleWoodNeed >= 250 ? Math.min(4, Math.max(0, params.landing.food - state.farmsPlanned)) : 0;
    const woodBudgetFarms = Math.max(1, Math.floor(Math.max(0, castleResearchWood * 50 - castleWoodNeed - 80) / 60));
    const castleWindowFarms = Math.min(woodBudgetFarms, Math.max(0, params.landing.food - state.farmsPlanned - reserveFarmsForPostCastle));
    if (castleWindowFarms > 0) addGradualFarms(castleWindowFarms, 1, '升城途中渐进铺设城堡稳态农田。', Math.max(7, castleResearchWood));

    const castleActs: Action[] = [];
    for (const h of castleHeavy) castleActs.push({ type: 'build', building: h.buildingId, count: h.count });
    for (const b of goal.requiredBuildings) {
      if (HEAVY_IDS.has(b.buildingId) || [70, 50].includes(b.buildingId)) continue;
      const missing = Math.max(0, b.count - (builtCounts.get(b.buildingId) ?? 0));
      if (missing > 0) castleActs.push({ type: 'build', building: b.buildingId, count: missing });
    }
    for (const t of goal.techs.effectiveEcoTechs) {
      if (((eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? 1) === 3 && needResearchTech(t)) castleActs.push({ type: 'research', tech: t });
    }
    if (wantStonePre && params.stoneStartVil > castleClick) {
      const moveSt = safeMove('wood', 'stone', 2).length ? safeMove('wood', 'stone', 2) : safeMove('hunt', 'stone', 2);
      if (moveSt.length) addSame('采石起点延后，升城前夕紧急调人采石。', moveSt);
    }
    if (wantGoldPre && params.goldStartVil > castleClick) {
      const moveG = safeMove('wood', 'gold', 2).length ? safeMove('wood', 'gold', 2) : safeMove('hunt', 'gold', 2);
      if (moveG.length) addSame('采金起点延后，升城前夕紧急调人采金。', moveG);
    }
    addSame('到达城堡时代，立即开工重型与城堡目标建筑。', castleActs.length ? castleActs : [{ type: 'lure', target: 'deer' }], 'castle');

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
    const trainActs: Action[] = goal.steadyProduction.filter((r) => r.unitId !== 83).map((r) => ({ type: 'train', unit: r.unitId, count: r.count }));
    if (trainActs.length) addSame('产地就绪后启动首轮稳态军事训练。', trainActs);
  }

  return {
    order: {
      id: `custom-${goal.civ.toLowerCase()}-${goal.targetAge}`,
      name: { zh: `${goal.civ} 自定义目标开局`, en: `${goal.civ} custom build` },
      style: goal.steadyProduction.some((x) => x.unitId === 448) ? 'scouts' : 'fast-castle',
      civs: goal.civ === 'Generic' ? [] : [goal.civ],
      map: '自定义陆图',
      difficulty: 'advanced',
      target: { age: goal.targetAge, vils: goal.targetAge === 2 ? click : castleClick },
      summary: '由目标导向求解器生成的自定义开局。',
      sources: [SOURCE],
      license: 'MIT；模型生成方案，可按同一输入确定性复现。',
      review: { status: 'draft', notes: '自定义求解器输出' },
      steps,
    },
    builderPlans,
    transitionFarmsPlanned: state.transitionFarmsPlanned,
  };
}

export function generateCandidateOrder(
  goal: NormalizedCustomBuildGoal,
  steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  buildingAge?: Record<number, number>,
): BuildOrder {
  return generateCandidatePlan(goal, steady, params, eco, buildingAge).order;
}
