/** 黑暗时代排程与 0-TC / 0 浆果边界守卫（自 planGenerator.ts 拆分）。 */
import type { Action, Task } from '../buildOrder';
import type { EcoData, Res } from '../buildSim';
import type { Trees } from '../types';
import type { FeudalTransitionBudget } from './planAdvanced';
import { marketStonePlan } from './planAdvanced';
import { campLabelForTask, campMeasureForTask, fitSplit, resOf, type createPlanWriter } from './planHelpers';
import { emitOpeningSteps } from './planOpening';
import type { BuilderPlan, NormalizedCustomBuildGoal, PlanParams, SteadyStateSummary } from './types';
import { normalizeCivBuilding } from './validateGoal';

interface DarkAgeStageInput {
  readonly goal: NormalizedCustomBuildGoal;
  readonly steady: SteadyStateSummary;
  readonly params: PlanParams;
  readonly eco: EcoData;
  readonly trees?: Trees;
  readonly writer: ReturnType<typeof createPlanWriter>;
  readonly noHouses: boolean;
  readonly click: number;
  readonly castleClick: number;
  readonly builderPlans: BuilderPlan[];
  readonly ftBudget: FeudalTransitionBudget | null;
  readonly extraMktGoldNeeded: number;
}

interface DarkAgeStageResult {
  readonly isChinese: boolean;
  readonly loomAtOpening: boolean;
  readonly needBarracks: boolean;
  readonly netStoneNeed: number;
  readonly wantStonePre: boolean;
  readonly wantGoldPre: boolean;
  readonly stoneMinersTotal: number;
  readonly darkStoneTarget: number;
  readonly darkSplit: Record<Res, number>;
}

/** 排放黑暗开局、早期采食伐木、浆果营地守卫及点封前村民队列。 */
export function emitDarkAgeStage(input: DarkAgeStageInput): DarkAgeStageResult {
  const { goal, steady, params, eco, trees, writer, noHouses, click, castleClick, builderPlans, ftBudget, extraMktGoldNeeded } = input;
  const { alloc, builtCounts, state, emit, addQueue, addSame, safeMove, addGradualFarms, bindFreeCamp, campOnce } = writer;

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
    if (preWood > 0) {
      addQueue(
        preWood,
        'wood',
        hasWoodCamp ? '补充伐木村民备料。' : `先补充伐木村民积攒首${campMeasureForTask(goal.civ, 'wood')}${campLabelForTask(goal.civ, 'wood')}木材。`,
      );
    }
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

  const hasBerries = goal.mapFood.berries > 0;
  const berryTask: Task = hasBerries ? 'berries' : 'hunt';
  const berryCamp = campLabelForTask(goal.civ, 'berries');
  // 南美聚落 2556 支持 4 工种，不计入 plannedCampCount('berries')，须按已建聚落计数守卫。
  const isSettlementBerryCiv = normalizeCivBuilding(goal.civ, 68).building === 2556;
  const hasBuiltSettlement = isSettlementBerryCiv && (builtCounts.get(2556) ?? 0) > 0;
  const needBerryCamp = hasBerries ? writer.plannedCampCount('berries') === 0 : writer.plannedCampCount('berries') === 0 && !hasBuiltSettlement;

  const needBarracks =
    goal.requiredBuildings.some((x) => x.buildingId === 12) ||
    (goal.civ !== 'Khmer' && goal.requiredBuildings.some((x) => x.buildingId === 101 || x.buildingId === 87)) ||
    !!ftBudget?.needsBarracks;
  const { netStoneNeed } = marketStonePlan(goal, eco);
  const wantStonePre = netStoneNeed > 0 || params.landing.stone > 0;
  const needLoomGold = isNonStandardOpening && goal.techs.loom === 'dark' && goal.opening.stock.gold < 50;
  const onlyLoomGold = needLoomGold && goal.targetAge === 2 && steady.landingVillagers.gold === 0 && (ftBudget?.gold ?? 0) === 0 && extraMktGoldNeeded === 0;
  const wantGoldPre = goal.targetAge >= 3 || params.landing.gold > 0 || extraMktGoldNeeded > 0 || (ftBudget?.gold ?? 0) > 0 || needLoomGold;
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
        ? Math.min(4, 2 + (extraMktGoldNeeded >= 250 ? 1 : 0))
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
    if (needBerryCamp) {
      if (hasBerries && room() > 0) addQueue(Math.min(2, room()), 'berries', `先派村民采浆果等待${berryCamp}木材。`);
      if (room() > 0) {
        addQueue(
          Math.min(1, room()),
          berryTask,
          hasBerries ? `木材就绪后建${berryCamp}并继续采浆果。` : `木材就绪后建${berryCamp}补足封建前置。`,
          campOnce('berries'),
        );
      }
    } else if (hasBerries && room() > 0) {
      addQueue(Math.min(2, room()), 'berries', `新村民用已有${berryCamp}采浆果。`);
    }
    if (hasBerries && room() > 0) addQueue(Math.min(2, room()), 'berries', '补充浆果采集村民。');
  } else if (goal.targetAge >= 3) {
    if (isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0)) {
      addQueue(Math.min(2, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '中国低起始木先补吃肉村民再建磨坊。', lureActsForDark());
    }
    if (needBerryCamp) {
      if (room() > 0) {
        addQueue(
          Math.min(1, room()),
          berryTask,
          hasBerries ? `建${berryCamp}并开始采浆果。` : `建${berryCamp}补足封建前置。`,
          campOnce('berries'),
        );
      }
    } else if (hasBerries && room() > 0) {
      addQueue(Math.min(1, room()), 'berries', `新村民用已有${berryCamp}采浆果。`);
    }
    if (!isChinese && (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0)) {
      addQueue(Math.min(2, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '补充吃肉村民并继续引猪推鹿。', lureActsForDark());
    }
    const preBerry = wantStonePre && params.stoneStartVil <= 15 ? 2 : 3;
    if (hasBerries && room() > 0) addQueue(Math.min(preBerry, room()), 'berries', '补充浆果采集村民。');
  } else {
    if (goal.mapFood.boar > 1 || goal.mapFood.deerCount > 0) {
      addQueue(Math.min(isChinese ? 3 : 4, room()), goal.mapFood.boar > 0 ? 'boar' : 'hunt', '优先集中吃肉并引第二头野猪。', lureActsForDark());
    }
    if (needBerryCamp) {
      if (room() > 0) addQueue(Math.min(1, room()), berryTask, `木材就绪后建${berryCamp}补足封建前置。`, campOnce('berries'));
    } else if (hasBerries && room() > 0) {
      addQueue(Math.min(1, room()), 'berries', `新村民用已有${berryCamp}采浆果。`);
    }
    if (hasBerries && click >= 21 && room() > 0) addQueue(Math.min(3, room()), 'berries', '高人口点封前补充浆果采集村民。');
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

  return {
    isChinese,
    loomAtOpening,
    needBarracks,
    netStoneNeed,
    wantStonePre,
    wantGoldPre,
    stoneMinersTotal,
    darkStoneTarget,
    darkSplit,
  };
}
