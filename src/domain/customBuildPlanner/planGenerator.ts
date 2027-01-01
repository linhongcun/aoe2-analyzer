/** Step B：由求解参数生成仅在自然操作节点调整分配的标准 BuildOrder。 */
import type { Action, BuildOrder, Task } from '../buildOrder';
import { civNoHouses, type EcoData } from '../buildSim';
import type { Trees } from '../types';
import type { BuilderPlan, NormalizedCustomBuildGoal, PlanParams, SteadyStateSummary } from './types';
import { freeEcoTechIds } from './steadyState';
import { buildCivCampPhysicsSnapshot, maybeEmitPlannedCampExpansion, plannedCampRemainingWindowSec } from './planCampExpansion';
import { emitOpeningSteps } from './planOpening';
import {
  appendCastleLanding,
  appendFeudalLanding,
  castleWindowWoodNeed,
  emitFeudalTransitionLoop,
  emitMarketTrades,
  feudalTransitionBudget,
  makeGeneratedBuildOrder,
  marketOrdersForTiming,
  marketPreTargetDelta,
  marketStonePlan,
  needsMarketBuilding,
} from './planAdvanced';
import { appendImperialStages, imperialPrereqIds } from './planImperial';
import {
  campLabelForTask,
  campMeasureForTask,
  castlePrereqIds,
  castleResearchSplit,
  createPlanWriter,
  DEFAULT_FEUDAL_BUILDINGS,
  fitSplit,
  HEAVY_IDS,
  meatSum,
  RES4,
  resOf,
  splitOfAlloc,
} from './planHelpers';

interface GeneratedPlan {
  order: BuildOrder;
  builderPlans: BuilderPlan[];
  transitionFarmsPlanned: number;
}

export function generateCandidatePlan(
  goal: NormalizedCustomBuildGoal,
  steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  buildingAge?: Record<number, number>,
  trees?: Trees,
  precomputed?: { readonly noHouses: boolean; readonly autoFreeTechs: ReadonlySet<number>; readonly campPhysics: ReturnType<typeof buildCivCampPhysicsSnapshot> },
): GeneratedPlan {
  const noHouses = precomputed ? precomputed.noHouses : civNoHouses(eco, goal.civ);
  const click = params.feudalClickVils;
  const castleClick = goal.targetAge >= 3 ? click + params.feudalAddedVils : click;
  const freeAtCastle = goal.targetAge >= 3 && goal.civ === 'Bengalis' ? 2 : 0;
  const castleAdded = goal.targetAge === 4 ? Math.max(freeAtCastle, params.castleAddedVils ?? 4) : 0;
  const imperialClick = goal.targetAge === 4 ? castleClick + castleAdded : castleClick;
  const freeAtImperial = goal.targetAge === 4 && goal.civ === 'Bengalis' ? 2 : 0;
  const landingTotal = RES4.reduce((s, r) => s + params.landing[r], 0);
  const finalVils = goal.targetAge === 4 ? Math.max(imperialClick + freeAtImperial, landingTotal) : Math.max(castleClick + freeAtCastle, landingTotal);
  const freeCampBuildings = [...goal.opening.startingBuildings, ...goal.opening.deferredOnFirstTc.bonusBuildings];
  const writer = createPlanWriter(goal.civ, goal.opening.townCenterCount, freeCampBuildings);
  const { steps, alloc, builtCounts, state, emit, addQueue, addSame, safeMove, safeTransfer, addGradualFarms, bindFreeCamp, campOnce } = writer;
  const builderPlans: BuilderPlan[] = [];
  const autoFreeTechs = precomputed ? precomputed.autoFreeTechs : new Set(freeEcoTechIds(eco, goal.civ, goal.targetAge, goal.simParams.team));
  const campPhysics = precomputed ? precomputed.campPhysics : buildCivCampPhysicsSnapshot(eco, goal, [...new Set([...goal.techs.effectiveEcoTechs, ...autoFreeTechs])]);
  const explicitTechSet = new Set(goal.techs.ecoTechs);
  const needResearchTech = (id: number) => !autoFreeTechs.has(id) || explicitTechSet.has(id);
  const ftBudget = feudalTransitionBudget(goal.feudalTransition, eco, goal.civ);
  const mktDelta = marketPreTargetDelta(goal);
  const extraMktGoldVils = mktDelta.extraGoldNeeded > 0 ? Math.min(4, Math.ceil(mktDelta.extraGoldNeeded / 140)) : 0;

  // --- 1) 黑暗开局（标准快路径保持零退化，非标准开局委托 planOpening） ---
  const isChinese = goal.civ === 'Chinese';
  const herdWord = goal.mapFood.herd === 'cow' ? '牛' : '羊';
  const { openingBuilders, loomAtOpening, extraWaitForTc } = emitOpeningSteps({
    goal,
    eco,
    trees,
    writer,
    noHouses,
    builderPlans,
  });

  const isNonStandardOpening = goal.opening.config.preset !== 'standard' || goal.opening.isCustomized;
  const postTcOpeningWood =
    goal.opening.townCenterCount === 0
      ? Math.max(0, goal.opening.stock.wood - goal.opening.firstTcEffectiveCost.wood)
      : goal.opening.stock.wood;
  const lowPostTcWood = isNonStandardOpening && postTcOpeningWood < 100;
  const room = () => Math.max(0, click - state.assigned);
  const baseFirstMeatAdd = isChinese ? 2 : goal.civ === 'Mayans' ? 2 : 3;
  const firstMeatAdd =
    isNonStandardOpening && (goal.opening.villagers < 3 || goal.opening.stock.food < 50)
      ? Math.max(baseFirstMeatAdd, Math.max(0, 7 - (alloc.hunt + alloc.sheep)))
      : baseFirstMeatAdd;
  const firstMeatCount = Math.min(firstMeatAdd, room());
  if (lowPostTcWood && goal.opening.stock.food >= 50 && firstMeatCount > 2) {
    emit(
      state.assigned + 2,
      [{ type: 'gather', task: 'hunt', count: 2 }, ...(openingBuilders ? safeMove('build', 'hunt', openingBuilders) : [])],
      `新村民继续吃${herdWord}。`,
      undefined,
      extraWaitForTc ? { waitForBuilt: [109] } : {},
    );
    const earlyWoodBoost = Math.min(2, room());
    if (earlyWoodBoost > 0) addQueue(earlyWoodBoost, 'wood', '先补充伐木村民积攒木材。');
    const remMeat = Math.min(firstMeatCount - 2, room());
    if (remMeat > 0) addQueue(remMeat, 'hunt', `继续补充吃${herdWord}村民。`);
  } else if (firstMeatCount > 0) {
    emit(
      state.assigned + firstMeatCount,
      [{ type: 'gather', task: 'hunt', count: firstMeatCount }, ...(openingBuilders ? safeMove('build', 'hunt', openingBuilders) : [])],
      openingBuilders ? `盖房村民归队吃肉，新村民继续吃${herdWord}。` : `新村民继续吃${herdWord}。`,
      undefined,
      extraWaitForTc ? { waitForBuilt: [109] } : {},
    );
  }
  const lureActsForDark = () => {
    const lureActs: Action[] = [];
    if (goal.mapFood.boar > 1) lureActs.push({ type: 'lure', target: 'boar' });
    if (goal.mapFood.deerCount > 0) lureActs.push({ type: 'lure', target: 'deer', count: goal.mapFood.deerCount });
    return lureActs;
  };
  const earlyWood = noHouses && goal.targetAge === 2 ? 2 : isChinese ? 3 : 4;
  if (lowPostTcWood) {
    const hasWoodCamp = (builtCounts.get(562) ?? 0) > 0 || (builtCounts.get(1808) ?? 0) > 0 || (builtCounts.get(2556) ?? 0) > 0;
    if (hasWoodCamp) bindFreeCamp('wood');
    if (goal.mapFood.boar > 0) addQueue(Math.min(1, room()), 'boar', '一名村民引第一头野猪。', [{ type: 'lure', target: 'boar' }]);
    const wantPreWood = Math.max(3, 5 - alloc.wood);
    const preWood = Math.min(wantPreWood, room());
    if (preWood > 0) addQueue(preWood, 'wood', hasWoodCamp ? '补充伐木村民备料。' : `先补充伐木村民积攒首${campMeasureForTask(goal.civ, 'wood')}${campLabelForTask(goal.civ, 'wood')}木材。`);
    if (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0) {
      addQueue(Math.min(2, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '补充吃肉村民并引第二头野猪。', lureActsForDark());
    }
    if (!hasWoodCamp && room() > 0) addQueue(1, 'wood', `木材就绪后建${campLabelForTask(goal.civ, 'wood')}并继续伐木。`, campOnce('wood'));
  } else {
    const usedFreeWood = bindFreeCamp('wood');
    const woodActs = usedFreeWood ? [] : campOnce('wood');
    const woodCamp = campLabelForTask(goal.civ, 'wood');
    const woodNote = woodActs.length > 0 ? `新村民去伐木并建${woodCamp}。` : usedFreeWood ? `新村民用开局免费${woodCamp}伐木。` : `新村民用已有${woodCamp}伐木。`;
    addQueue(Math.min(earlyWood, room()), 'wood', woodNote, woodActs);
    if (goal.mapFood.boar > 0) addQueue(Math.min(1, room()), 'boar', '一名村民引第一头野猪。', [{ type: 'lure', target: 'boar' }]);
  }
  const berryTask: Task = goal.mapFood.berries > 0 ? 'berries' : 'hunt';
  const needBarracks =
    goal.requiredBuildings.some((x) => x.buildingId === 12) ||
    (goal.civ !== 'Khmer' && goal.requiredBuildings.some((x) => x.buildingId === 101 || x.buildingId === 87)) ||
    !!ftBudget?.needsBarracks;
  const { netStoneNeed } = marketStonePlan(goal, eco);
  const wantStonePre = netStoneNeed > 0 || params.landing.stone > 0;
  const needLoomGold = isNonStandardOpening && goal.techs.loom === 'dark' && goal.opening.stock.gold < 50;
  const onlyLoomGold = needLoomGold && goal.targetAge === 2 && steady.landingVillagers.gold === 0 && (ftBudget?.gold ?? 0) === 0 && mktDelta.extraGoldNeeded === 0;
  const wantGoldPre = goal.targetAge >= 3 || params.landing.gold > 0 || mktDelta.extraGoldNeeded > 0 || (ftBudget?.gold ?? 0) > 0 || needLoomGold;
  const availStoneSec =
    params.stoneStartVil <= castleClick
      ? Math.max(
          120,
          Math.max(0, click - params.stoneStartVil) * 25 +
            130 +
            Math.max(0, castleClick - Math.max(click, params.stoneStartVil)) * 25 +
            (goal.targetAge >= 3 ? 160 : 0),
        )
      : 0;
  const stoneMinersTotal =
    wantStonePre && params.stoneStartVil <= castleClick ? Math.min(8, Math.max(2, Math.ceil((netStoneNeed + 60) / (availStoneSec * 0.24)))) : 0;
  const darkStoneTarget =
    wantStonePre && params.stoneStartVil <= click
      ? Math.min(4, Math.max(2, Math.min(click - params.stoneStartVil + 1, Math.ceil(stoneMinersTotal * 0.5) + (params.stoneStartVil <= 15 ? 1 : 0))))
      : 0;
  const darkGoldTarget =
    wantGoldPre && params.goldStartVil <= click
      ? goal.targetAge >= 3
        ? Math.min(4, 2 + (mktDelta.extraGoldNeeded >= 250 ? 1 : 0))
        : onlyLoomGold
          ? 1
          : Math.min(3, Math.max(1, params.landing.gold))
      : 0;
  const extraDarkCampWood = darkStoneTarget > 0 && darkGoldTarget > 0 ? 1 : 0;
  const baseDarkWood = goal.targetAge >= 3 ? Math.min(7, Math.max(5 + extraDarkCampWood, click - 15 + extraDarkCampWood)) : 4;
  const darkWoodTarget = lowPostTcWood ? Math.max(5, baseDarkWood) : baseDarkWood;
  const darkSplit = fitSplit(click, { wood: darkWoodTarget, gold: darkGoldTarget, stone: darkStoneTarget }, params.phaseSplits.dark ?? {});

  if (lowPostTcWood) {
    if (onlyLoomGold && room() > 0) addQueue(1, 'gold', '提前派 1 名村民采金备足织布机黄金。');
    if (goal.mapFood.berries > 0 && room() > 0) addQueue(Math.min(2, room()), 'berries', `先派村民采浆果等待${campLabelForTask(goal.civ, 'berries')}木材。`);
    if (room() > 0) addQueue(Math.min(1, room()), berryTask, `木材就绪后建${campLabelForTask(goal.civ, 'berries')}并继续采浆果。`, campOnce('berries'));
    if (goal.mapFood.berries > 0 && room() > 0) addQueue(Math.min(2, room()), 'berries', '补充浆果采集村民。');
  } else if (goal.targetAge >= 3) {
    if (isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0))
      addQueue(Math.min(2, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '中国低起始木先补吃肉村民再建磨坊。', lureActsForDark());
    addQueue(Math.min(1, room()), berryTask, `建${campLabelForTask(goal.civ, 'berries')}并开始采浆果。`, campOnce('berries'));
    if (!isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0))
      addQueue(Math.min(2, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '补充吃肉村民并继续引猪推鹿。', lureActsForDark());
    const preBerry = wantStonePre && params.stoneStartVil <= 15 ? 2 : 3;
    if (goal.mapFood.berries > 0 && room() > 0) addQueue(Math.min(preBerry, room()), 'berries', '补充浆果采集村民。');
  } else {
    if (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0)
      addQueue(Math.min(isChinese ? 3 : 4, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '优先集中吃肉并引第二头野猪。', lureActsForDark());
    if (room() > 0) addQueue(Math.min(1, room()), berryTask, `木材就绪后建${campLabelForTask(goal.civ, 'berries')}补足封建前置。`, campOnce('berries'));
    if (goal.mapFood.berries > 0 && click >= 21 && room() > 0) addQueue(Math.min(3, room()), 'berries', '高人口点封前补充浆果采集村民。');
  }

  let darkFarmsBuilt = 0;
  const baseMaxDarkFarms =
    goal.targetAge >= 3
      ? wantStonePre && click <= 23
        ? 1
        : Math.min(2, Math.max(0, params.transitionFarms - 1))
      : click >= 23 && params.transitionFarms >= 3
        ? 1
        : 0;
  const maxDarkFarms =
    lowPostTcWood && goal.opening.stock.food < 50 && goal.targetAge === 2
      ? Math.max(baseMaxDarkFarms, click >= 21 ? 4 : click >= 19 ? 3 : 2)
      : baseMaxDarkFarms;
  const firstDarkFarmVil = isChinese ? 23 : lowPostTcWood && goal.opening.stock.food < 50 ? 19 : 21;
  const secondDarkFarmVil = isChinese ? 25 : lowPostTcWood && goal.opening.stock.food < 50 ? 20 : 23;
  const thirdDarkFarmVil = 21;
  const fourthDarkFarmVil = 22;
  while (state.assigned < click) {
    const nextVil = state.assigned + 1;
    if (darkFarmsBuilt < maxDarkFarms && alloc.wood >= (isChinese ? 5 : 4)) {
      if (
        (darkFarmsBuilt === 0 && state.assigned >= firstDarkFarmVil) ||
        (darkFarmsBuilt === 1 && state.assigned >= secondDarkFarmVil) ||
        (darkFarmsBuilt === 2 && state.assigned >= thirdDarkFarmVil) ||
        (darkFarmsBuilt === 3 && state.assigned >= fourthDarkFarmVil)
      ) {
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
    const woodFillVil = isChinese ? 14 : 16;
    if (goal.targetAge >= 3 && now.wood < Math.min(4, darkSplit.wood) && state.assigned >= woodFillVil) task = 'wood';
    else if (wantStonePre && nextVil >= params.stoneStartVil && now.stone < darkSplit.stone) {
      task = 'stone';
      extra = campOnce('stone');
    } else if (wantGoldPre && nextVil >= params.goldStartVil && now.gold < darkSplit.gold) {
      task = 'gold';
      extra = onlyLoomGold ? [] : campOnce('gold');
    } else if (now.wood < darkSplit.wood && state.assigned >= woodFillVil) task = 'wood';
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
      ? noHouses
        ? Math.min(click - 7, Math.max(10, params.landing.wood + 3))
        : Math.min(click - 6, Math.max(9, params.landing.wood + 3))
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
  const needGoldCampNow = feudalResearchSplit.gold > 0 && writer.plannedCampCount('gold') === 0;
  const needStoneCampNow = feudalResearchSplit.stone > 0 && writer.plannedCampCount('stone') === 0;
  if (!needBarracks) {
    if (needGoldCampNow) researchActs.push(...campOnce('gold'));
    if (needStoneCampNow) researchActs.push(...campOnce('stone'));
  }
  addSame('升封途中调配木石金为封建建筑与过渡田备料。', researchActs);
  if (goal.targetAge >= 3 && alloc.wood >= 8) {
    maybeEmitPlannedCampExpansion({
      task: 'wood',
      workerCount: alloc.wood,
      remainingWindowSec: Math.min(plannedCampRemainingWindowSec(goal, 575, 310), 310),
      physics: campPhysics,
      writer,
      maxTotalCamps: 2,
    });
  }
  if (goal.targetAge === 2 && goal.mapFood.berries > 0 && alloc.berries < 4 && meatSum(alloc) > 2) {
    const toBerries = safeMove('hunt', 'berries', Math.min(4 - alloc.berries, meatSum(alloc) - 2));
    if (toBerries.length) addSame('升封途中补充浆果采集村民。', toBerries);
  }
  if (needBarracks) {
    const reqBarracks = Math.max(1, goal.requiredBuildings.find((x) => x.buildingId === 12)?.count ?? 0);
    const addB = Math.max(0, reqBarracks - (builtCounts.get(12) ?? 0));
    if (addB > 0) addSame('升封途中建造兵营，到达封建即可直接起产地。', [{ type: 'build', building: 12, count: addB }]);
  }
  if (needBarracks) {
    const postBarracksCamps: Action[] = [
      ...(feudalResearchSplit.gold > 0 ? campOnce('gold') : []),
      ...(feudalResearchSplit.stone > 0 ? campOnce('stone') : []),
    ];
    if (postBarracksCamps.length > 0) addSame(`兵营开工后补建${campLabelForTask(goal.civ, 'gold')}。`, postBarracksCamps);
  }
  const remTransition = Math.max(0, params.transitionFarms - state.transitionFarmsPlanned);
  if (goal.targetAge === 2 && remTransition >= 1) {
    const preFeudalCap = params.landing.gold > 0 ? Math.min(remTransition, 2) : Math.min(remTransition, 3);
    if (preFeudalCap > 0)
      addGradualFarms(preFeudalCap, 1, '兵营开工后渐进补建过渡农田衔接自然粮。', Math.max(params.landing.wood + 1, 7), undefined, true, params.landing.gold === 0 && params.landing.food >= 12);
  } else if (goal.targetAge >= 3 && remTransition >= 1) {
    addGradualFarms(Math.min(remTransition, 2), 1, '升封途中补建过渡农田衔接自然粮。', 7, undefined, true);
  }

  // --- 4) 到达封建（独立步骤，feudalAddedVils === 0 亦合法） ---
  const castlePrereqs = castlePrereqIds(goal);
  const feudalStepActs: Action[] = [];
  if (goal.techs.loom === 'feudal') feudalStepActs.push({ type: 'research', tech: 22 });
  const deferredFeudalBuilds: { buildingId: number; count: number }[] = [];
  const feudalHeavy: { buildingId: number; count: number }[] = [];
  const foodHeavyFeudal = goal.targetAge === 2 && params.landing.gold === 0 && params.landing.food >= 12;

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
      if (missing > 0) {
        if (foodHeavyFeudal && b.buildingId === 101) deferredFeudalBuilds.push({ buildingId: b.buildingId, count: missing });
        else feudalStepActs.push({ type: 'build', building: b.buildingId, count: missing });
      }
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
    if (goal.feudalTransition) {
      const ftB = goal.feudalTransition.buildingId;
      const alreadyPlanned = feudalStepActs.filter((a) => a.type === 'build' && a.building === ftB).reduce((s, a) => s + (a.type === 'build' ? (a.count ?? 1) : 0), 0);
      const have = (builtCounts.get(ftB) ?? 0) + alreadyPlanned;
      const need = Math.max(0, goal.feudalTransition.buildingCount - have);
      if (need > 0) feudalStepActs.push({ type: 'build', building: ftB, count: need });
    }
  }
  if (needsMarketBuilding(goal) && (builtCounts.get(84) ?? 0) === 0 && !feudalStepActs.some((a) => a.type === 'build' && a.building === 84)) {
    feudalStepActs.push({ type: 'build', building: 84, count: 1 });
  }
  for (const t of goal.techs.effectiveEcoTechs) {
    if (((eco.ecoTechs[t] as { age?: number } | undefined)?.age ?? 1) === 2 && needResearchTech(t)) feudalStepActs.push({ type: 'research', tech: t });
  }
  addSame('到达封建时代，建造核心建筑并推进封建经济。', feudalStepActs.length ? feudalStepActs : [{ type: 'lure', target: 'deer' }], 'feudal');

  // --- 5) 目标封建 vs 目标城堡/帝王收尾 ---
  if (goal.targetAge === 2) {
    appendFeudalLanding({ goal, params, writer, feudalHeavy, deferredFeudalBuilds, feudalResearchWood, finalVils, builderPlans, campPhysics });
  } else {
    const goldCapPreCastle = extraMktGoldVils > 0 ? 6 + extraMktGoldVils : goal.targetAge === 4 ? 5 : 3;
    const baseGoldTarget =
      wantGoldPre && params.goldStartVil <= castleClick
        ? Math.min(goldCapPreCastle, Math.max(2 + extraMktGoldVils, Math.ceil(params.landing.gold * 0.45)), Math.max(2, castleClick - 16))
        : 0;
    const feudalGoldTarget = ftBudget ? Math.max(baseGoldTarget, ftBudget.feudalGoldTarget) : baseGoldTarget;
    const feudalStoneTarget =
      wantStonePre && params.stoneStartVil <= castleClick ? Math.min(5, Math.max(feudalResearchStone, Math.ceil(stoneMinersTotal * 0.6))) : 0;
    const feudalWoodTarget = Math.min(9, Math.max(6 + (ftBudget?.feudalWoodBonus ?? 0), castleClick - 16 - feudalGoldTarget - feudalStoneTarget));
    const feudalSplit = fitSplit(castleClick, { wood: feudalWoodTarget, gold: feudalGoldTarget, stone: feudalStoneTarget }, params.phaseSplits.feudal ?? {});
    if (goal.feudalTransition) {
      emitFeudalTransitionLoop({
        ft: goal.feudalTransition,
        castleClick,
        feudalSplit,
        wantStonePre,
        wantGoldPre,
        stoneStartVil: params.stoneStartVil,
        goldStartVil: params.goldStartVil,
        transitionFarms: params.transitionFarms,
        landingFood: params.landing.food,
        unitWoodCost: eco.units[goal.feudalTransition.unitId]?.cost.Wood ?? 0,
        alloc,
        state,
        campOnce,
        addQueue,
        addSame,
        addGradualFarms,
      });
    } else {
      while (state.assigned < castleClick) {
        const nextVil = state.assigned + 1;
        const now = resOf(alloc);
        const instantFreeFeudal = goal.civ === 'Bengalis' && nextVil <= click + 2;
        let task: Task;
        let extra: Action[] = [];
        if (wantStonePre && nextVil >= params.stoneStartVil && now.stone < feudalSplit.stone) {
          task = 'stone';
          extra = campOnce('stone');
        } else if (wantGoldPre && nextVil >= params.goldStartVil && now.gold < feudalSplit.gold) {
          task = 'gold';
          extra = campOnce('gold');
        } else if (now.wood < feudalSplit.wood) task = 'wood';
        else if (instantFreeFeudal) task = goal.mapFood.berries > 0 && alloc.berries < 4 ? 'berries' : 'hunt';
        else {
          const feudalFarmLimit = goal.targetAge === 4 ? 13 : 10;
          task = state.farmsPlanned < Math.max(params.transitionFarms, Math.min(params.landing.food, feudalFarmLimit)) ? 'farm' : 'hunt';
          if (task === 'farm' && alloc.farm >= state.farmsPlanned) extra = [{ type: 'build', building: 50, count: 1 }];
        }
        addQueue(1, task, '封建期按城堡配比补充村民。', extra);
      }
    }
    const feudalFarmRatio = goal.targetAge === 4 ? 0.8 : 0.65;
    const feudalFarmGoal = Math.min(params.landing.food, Math.max(params.transitionFarms + (goal.targetAge === 4 && params.feudalAddedVils >= 10 ? 2 : 0), Math.floor(params.landing.food * feudalFarmRatio)));
    const maxPreCastleFarms =
      goal.targetAge === 4
        ? params.feudalAddedVils >= 10
          ? Math.min(6, Math.floor((params.feudalAddedVils - 8) * 0.6))
          : 0
        : params.feudalAddedVils >= 4
          ? 4
          : 0;
    if (state.farmsPlanned < feudalFarmGoal && goal.overrides.feudalAddedVils !== 0 && maxPreCastleFarms > 0) {
      const addFarms = Math.min(maxPreCastleFarms, feudalFarmGoal - state.farmsPlanned);
      addGradualFarms(
        addFarms,
        isChinese ? addFarms : 1,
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
    emitMarketTrades(addSame, goal.market, 'feudal-market');
    addSame('备足资源与前置后点击城堡时代。', [{ type: 'ageUp', age: 3 }], 'castle-click', { split: splitOfAlloc(alloc) });

    // --- 城堡研究 160s 黄金窗口 ---
    const castleHeavy = goal.requiredBuildings.filter((x) => HEAVY_IDS.has(x.buildingId));
    const castleWoodNeed = castleWindowWoodNeed({
      goal,
      eco,
      castleHeavy,
      deferredFeudalBuilds,
      builtCounts,
      impPrereqIds: goal.targetAge === 4 ? imperialPrereqIds(goal, eco) : [],
      needResearchTech,
    });
    const { wood: castleResearchWood, split: rawResearchTarget } = castleResearchSplit(params, {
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
    const researchTarget =
      extraMktGoldVils > 0 || goal.targetAge === 4
        ? fitSplit(castleClick, {
            wood: castleResearchWood,
            stone: rawResearchTarget.stone,
            gold: Math.min(castleClick - castleResearchWood - rawResearchTarget.stone - 4, Math.max(rawResearchTarget.gold, goal.targetAge === 4 ? 6 : 2 + extraMktGoldVils * 2)),
          })
        : rawResearchTarget;
    const researchMoveActs = safeTransfer(researchTarget, state.farmsPlanned > 0 ? 'farm' : 'hunt');
    if (researchTarget.gold > 0) researchMoveActs.push(...campOnce('gold'));
    if (researchTarget.stone > 0) researchMoveActs.push(...campOnce('stone'));
    for (const def of deferredFeudalBuilds) {
      const missing = Math.max(0, def.count - Math.max(0, (builtCounts.get(def.buildingId) ?? 0) - 1));
      if (missing > 0) researchMoveActs.push({ type: 'build', building: def.buildingId, count: missing });
    }
    addSame('升城途中调配木金石并补全封建产地建筑。', researchMoveActs);
    const farmsLeftPreCastle = Math.max(0, params.landing.food - state.farmsPlanned);
    let plannedExtraCampWood = 0;
    if (alloc.wood >= 7 && (goal.horizonSec !== undefined || (castleWoodNeed < 350 && farmsLeftPreCastle <= 5))) {
      const emitted = maybeEmitPlannedCampExpansion({
        task: 'wood',
        workerCount: alloc.wood,
        remainingWindowSec: plannedCampRemainingWindowSec(goal, 820, 220),
        physics: campPhysics,
        writer,
        maxTotalCamps: 2,
      });
      if (emitted) plannedExtraCampWood += campPhysics.byTask.wood.campCost.wood;
    }
    const castleResearchOrders = marketOrdersForTiming(goal.market, 'castle-research');
    const castleResearchSells = castleResearchOrders.filter((o) => o.direction === 'sell');
    const castleResearchBuys = castleResearchOrders.filter((o) => o.direction === 'buy');
    if (castleResearchSells.length) {
      addSame(
        '升城途中经市场卖出换金。',
        castleResearchSells.map((o) => ({ type: 'marketTrade' as const, resource: o.resource, direction: o.direction, lots: o.lots })),
      );
    }

    const reserveFarmsForPostCastle = castleWoodNeed >= 250 ? Math.min(4, Math.max(0, params.landing.food - state.farmsPlanned)) : 0;
    const woodBudgetFarms = Math.max(1, Math.floor(Math.max(0, castleResearchWood * 50 - castleWoodNeed - plannedExtraCampWood - 80) / 60));
    const castleWindowFarms = Math.min(woodBudgetFarms, Math.max(0, params.landing.food - state.farmsPlanned - reserveFarmsForPostCastle));
    if (castleWindowFarms > 0) addGradualFarms(castleWindowFarms, 1, '升城途中渐进铺设城堡稳态农田。', Math.max(7, castleResearchWood));

    if (goal.targetAge === 4) {
      if (castleResearchBuys.length) {
        addSame(
          '升城完成前夕经市场买入补足资源。',
          castleResearchBuys.map((o) => ({ type: 'marketTrade' as const, resource: o.resource, direction: o.direction, lots: o.lots })),
        );
      }
      appendImperialStages({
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
      });
    } else {
      appendCastleLanding({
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
      });
    }
  }

  const targetVils = goal.targetAge === 2 ? click : goal.targetAge === 3 ? castleClick : imperialClick;
  return { order: makeGeneratedBuildOrder(goal, targetVils, steps), builderPlans, transitionFarmsPlanned: state.transitionFarmsPlanned };
}

export function generateCandidateOrder(
  goal: NormalizedCustomBuildGoal,
  steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  buildingAge?: Record<number, number>,
  trees?: Trees,
): BuildOrder {
  return generateCandidatePlan(goal, steady, params, eco, buildingAge, trees).order;
}
