/** Step B：由求解参数生成仅在自然操作节点调整分配的标准 BuildOrder。 */
import type { Action, BuildOrder, Step, Task } from '../buildOrder';
import { civNoHouses, type EcoData } from '../buildSim';
import type { CustomSimOptions, NormalizedCustomBuildGoal, PlanParams, SteadyStateSummary } from './types';
import { FORAGE_BUSH_FOOD } from './steadyState';

const source = {
  title: 'AoE2 Analyzer custom planner model',
  url: 'https://github.com/linhongcun/aoe2-analyzer',
  author: 'aoe2-analyzer',
  accessed: '2026-12-05',
};
const foodTasks: Task[] = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm'];

type Alloc = Record<Task, number>;
const emptyAlloc = (): Alloc => ({ sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 });
const foodTotal = (a: Alloc) => foodTasks.reduce((s, t) => s + a[t], 0);

function pushAssign(steps: Step[], clickVils: number, taskFor: (n: number) => Task, note: string, extra: Action[] = [], phase?: Step['phase']) {
  const last = steps.at(-1)!.vils;
  const count = clickVils - last;
  if (count <= 0) {
    const st = steps.at(-1)!;
    if (phase) st.phase = phase;
    st.actions.push(...extra);
    return;
  }
  const groups: number[] = [];
  let left = count;
  while (left > 0) {
    const n = Math.min(4, left);
    groups.push(n);
    left -= n;
  }
  groups.forEach((n, i) => {
    const actions: Action[] = [{ type: 'gather', task: taskFor(n), count: n }];
    if (i === groups.length - 1) actions.push(...extra);
    steps.push({
      vils: last + groups.slice(0, i + 1).reduce((s, x) => s + x, 0),
      ...(i === groups.length - 1 && phase ? { phase } : {}),
      actions,
      note: i === groups.length - 1 ? note : '新村民按规划加入采集。',
    });
  });
}

function replayAlloc(steps: Step[]): Alloc {
  const alloc = emptyAlloc();
  for (const step of steps)
    for (const a of step.actions) {
      if (a.type !== 'gather') continue;
      if (a.from) alloc[a.from] = Math.max(0, alloc[a.from] - a.count);
      alloc[a.task] += a.count;
    }
  return alloc;
}

function transferActions(alloc: Alloc, want: Record<'food' | 'wood' | 'gold' | 'stone', number>): Action[] {
  const out: Action[] = [];
  const current = () => ({ food: foodTotal(alloc), wood: alloc.wood, gold: alloc.gold, stone: alloc.stone });
  const addMove = (from: Task, task: Task, count: number) => {
    if (count <= 0) return;
    out.push({ type: 'gather', task, count, from });
    alloc[from] -= count;
    alloc[task] += count;
  };
  for (const target of ['food', 'wood', 'gold', 'stone'] as const) {
    for (const source of ['food', 'wood', 'gold', 'stone'] as const) {
      if (source === target) continue;
      const need = want[target] - current()[target];
      const spare = current()[source] - want[source];
      const n = Math.min(need, spare);
      if (n <= 0) continue;
      let left = n;
      const targetTask: Task = target === 'food' ? 'farm' : target;
      const sourceTasks: Task[] = source === 'food' ? ['farm', 'hunt', 'sheep', 'boar', 'deer', 'berries'] : [source];
      for (const from of sourceTasks) {
        const take = Math.min(left, alloc[from]);
        addMove(from, targetTask, take);
        left -= take;
        if (!left) break;
      }
    }
  }
  return out;
}

function initialDarkAlloc(click: number, goal: NormalizedCustomBuildGoal): Record<'food' | 'wood' | 'gold' | 'stone', number> {
  const ov = goal.overrides.phaseSplits?.dark;
  const needStone = goal.requiredBuildings.some((x) => [82, 109].includes(x.buildingId));
  return {
    food: Math.max(8, Math.ceil(click * (ov?.food ?? 0.52))),
    wood: Math.max(4, Math.ceil(click * (ov?.wood ?? 0.3))),
    gold: goal.targetAge === 3 ? Math.max(2, Math.ceil(click * 0.1)) : Math.ceil(click * (ov?.gold ?? 0.03)),
    stone: needStone ? Math.max(4, Math.ceil(click * 0.15)) : Math.ceil(click * (ov?.stone ?? 0)),
  };
}

export function generateCandidateOrder(goal: NormalizedCustomBuildGoal, _steady: SteadyStateSummary, params: PlanParams, eco: EcoData): BuildOrder {
  const noHouses = civNoHouses(eco, goal.civ);
  const startVils = goal.civ === 'Chinese' ? 6 : goal.civ === 'Mayans' ? 4 : 3;
  const click = params.feudalClickVils;
  const steps: Step[] = [];
  const houseNote = '开局村民先盖两座房子，再集中吃羊；城镇中心持续排村民。';
  steps.push({
    vils: startVils,
    actions: noHouses
      ? [{ type: 'gather', task: 'hunt', count: startVils }]
      : [
          { type: 'gather', task: 'build', count: startVils },
          { type: 'build', building: 70, count: 2 },
        ],
    note: noHouses ? '匈奴开局零造房，全部村民直接吃羊。' : houseNote,
    ...(noHouses ? {} : { houseText: ['先盖两座房子'] }),
  });
  if (!noHouses) {
    const next = Math.min(startVils + 3, click);
    steps.push({
      vils: next,
      actions: [
        { type: 'gather', task: 'hunt', count: startVils, from: 'build' },
        { type: 'gather', task: 'hunt', count: next - startVils },
      ],
      note: '盖房村民归队吃羊，新村民继续吃肉。',
      houseText: ['盖房村民'],
    });
  }
  if (steps.at(-1)!.vils < Math.min(click, startVils + 6))
    pushAssign(steps, Math.min(click, startVils + 6), () => 'hunt', '补足吃肉村民并引猪。', [{ type: 'lure', target: 'boar' }]);
  const dark = initialDarkAlloc(click, goal);
  const alloc = emptyAlloc();
  alloc.hunt = steps.at(-1)!.vils;
  const addTo = (vil: number, task: Task, extra: Action[] = [], phase?: Step['phase']) => {
    pushAssign(steps, vil, () => task, '新村民按黑暗资源配比加入采集。', extra, phase);
    alloc[task] += Math.max(0, vil - (steps.at(-2)?.vils ?? steps.at(-1)!.vils));
  };
  addTo(Math.min(click, startVils + 9), 'wood', [
    { type: 'gather', task: 'wood', count: 2, from: 'hunt' },
    { type: 'build', building: goal.civ === 'Poles' || ['Incas', 'Mapuche', 'Muisca', 'Tupi'].includes(goal.civ) ? 2556 : 562 },
  ]);
  addTo(Math.min(click, startVils + 11), 'berries', [
    { type: 'build', building: goal.civ === 'Poles' ? 1734 : ['Incas', 'Mapuche', 'Muisca', 'Tupi'].includes(goal.civ) ? 2556 : 68 },
    ...(params.transitionFarms > 0
      ? [
          { type: 'build', building: 50, count: Math.min(goal.targetAge === 3 ? 1 : 2, params.transitionFarms) } as Action,
          { type: 'gather', task: 'farm', count: Math.min(goal.targetAge === 3 ? 1 : 2, params.transitionFarms), from: 'hunt' } as Action,
        ]
      : []),
  ]);
  while (steps.at(-1)!.vils < click) {
    const current = steps.at(-1)!.vils;
    const foodNow = foodTotal(alloc);
    const task: Task =
      foodNow < dark.food ? 'hunt' : alloc.wood < dark.wood ? 'wood' : alloc.gold < dark.gold ? 'gold' : alloc.stone < dark.stone ? 'stone' : 'farm';
    const next = Math.min(click, current + 4);
    const extra: Action[] = [];
    if (task === 'hunt' && current < 14) extra.push({ type: 'lure', target: 'boar' });
    if (task === 'farm' && params.transitionFarms > 0) extra.push({ type: 'build', building: 50, count: Math.min(params.transitionFarms, 4) });
    pushAssign(steps, next, () => task, task === 'stone' ? '按预算提前切入采石。' : task === 'gold' ? '按预算切入采金。' : '新村民补足黑暗采集配比。', extra);
    alloc[task] += next - current;
  }
  const clickStep = steps.at(-1)!;
  clickStep.phase = 'feudal-click';
  if (goal.targetAge === 2) {
    const darkFarms = Math.min(2, params.transitionFarms);
    const preFeudalFarms = Math.max(0, params.landing.food - darkFarms);
    if (preFeudalFarms) clickStep.actions.push({ type: 'build', building: 50, count: preFeudalFarms });
  }
  clickStep.actions.push({ type: 'ageUp', age: 2 });
  if (goal.techs.loom === 'dark') clickStep.actions.unshift({ type: 'research', tech: 22 });
  clickStep.note = '达到点封人口，检查分配后点击封建。';

  const feudalActions: Action[] = [];
  if (goal.techs.loom === 'feudal') feudalActions.push({ type: 'research', tech: 22 });
  if (goal.targetAge === 2) {
    feudalActions.push({ type: 'build', building: 12 });
    for (const b of goal.requiredBuildings)
      if (![70, 50, 109, 82].includes(b.buildingId)) feudalActions.push({ type: 'build', building: b.buildingId, count: b.count });
    for (const t of goal.techs.effectiveEcoTechs)
      if ((eco.ecoTechs[t] as { age?: number } | undefined)?.age === 2) feudalActions.push({ type: 'research', tech: t });
  } else {
    if (goal.civ !== 'Khmer') feudalActions.push({ type: 'build', building: 84 }, { type: 'build', building: 103 });
    for (const t of goal.techs.effectiveEcoTechs)
      if ((eco.ecoTechs[t] as { age?: number } | undefined)?.age === 2) feudalActions.push({ type: 'research', tech: t });
  }
  steps.push({
    vils: click,
    phase: 'feudal',
    actions: feudalActions.length ? feudalActions : [{ type: 'lure', target: 'deer' }],
    note: '到达封建，拍下升时代前置与封建经济科技。',
  });

  if (goal.targetAge === 2) {
    const finalActions: Action[] = [];
    for (const row of goal.steadyProduction) if (row.unitId !== 83) finalActions.push({ type: 'train', unit: row.unitId, count: 1 });
    finalActions.push(
      ...transferActions(replayAlloc(steps), { food: params.landing.food, wood: params.landing.wood, gold: params.landing.gold, stone: params.landing.stone }),
    );
    steps.push({ vils: click, actions: finalActions, note: '马厩或目标产地完工后排首轮单位，并把村民调整到落地稳态岗位。' });
  } else {
    const castleClick = click + params.feudalAddedVils;
    while (steps.at(-1)!.vils < castleClick) {
      const cur = steps.at(-1)!.vils;
      const next = Math.min(castleClick, cur + 3);
      const curAlloc = replayAlloc(steps);
      const task: Task =
        curAlloc.farm < Math.max(6, Math.floor(params.landing.food * 0.7))
          ? 'farm'
          : curAlloc.stone < Math.max(4, Math.floor(params.heavyBuilders + 2)) && goal.requiredBuildings.some((x) => x.buildingId === 82)
            ? 'stone'
            : curAlloc.gold < 6
              ? 'gold'
              : 'wood';
      pushAssign(steps, next, () => task, '封建期补采城堡时代所需资源。', task === 'farm' ? [{ type: 'build', building: 50, count: 1 }] : []);
      alloc[task] += next - cur;
    }
    const cstep = steps.at(-1)!;
    cstep.phase = 'castle-click';
    const preTarget = { ...params.landing };
    if (goal.requiredBuildings.some((x) => x.buildingId === 82)) preTarget.stone = Math.max(preTarget.stone, 12);
    else if (goal.requiredBuildings.some((x) => x.buildingId === 109)) preTarget.stone = Math.max(preTarget.stone, 5);
    const finalVils = castleClick;
    const reserveStone = preTarget.stone;
    const baseTotal = Math.max(1, params.landing.food + params.landing.wood + params.landing.gold);
    const rest = Math.max(1, finalVils - reserveStone);
    preTarget.food = Math.max(1, Math.floor((params.landing.food / baseTotal) * rest));
    preTarget.wood = Math.max(1, Math.floor((params.landing.wood / baseTotal) * rest));
    preTarget.gold = Math.max(0, rest - preTarget.food - preTarget.wood);
    const initialDarkFarms = Math.min(1, params.transitionFarms);
    const preCastleFarms = Math.max(0, params.landing.food - initialDarkFarms);
    if (preCastleFarms) cstep.actions.push({ type: 'build', building: 50, count: preCastleFarms });
    cstep.actions.push(...transferActions(replayAlloc(steps), preTarget));
    cstep.actions.push({ type: 'ageUp', age: 3 });
    cstep.note = '封建补充村民完成后点击城堡。';
    const castleActions: Action[] = [];
    for (const b of goal.requiredBuildings)
      if (b.count > 0 && ![70, 50, 12, 84, 103].includes(b.buildingId)) castleActions.push({ type: 'build', building: b.buildingId, count: b.count });
    for (const row of goal.steadyProduction) if (row.unitId !== 83) castleActions.push({ type: 'train', unit: row.unitId, count: 1 });
    for (const t of goal.techs.effectiveEcoTechs)
      if ((eco.ecoTechs[t] as { age?: number } | undefined)?.age === 3) castleActions.push({ type: 'research', tech: t });
    castleActions.push(
      ...transferActions(replayAlloc(steps), { food: params.landing.food, wood: params.landing.wood, gold: params.landing.gold, stone: params.landing.stone }),
    );
    steps.push({ vils: castleClick, phase: 'castle', actions: castleActions, note: '到达城堡，锁定施工落地目标建筑，完工归队后按稳态岗位持续训练。' });
  }
  return {
    id: `custom-${goal.civ.toLowerCase()}-${goal.targetAge}`,
    name: { zh: `${goal.civ} 自定义目标开局`, en: `${goal.civ} custom build` },
    style: goal.steadyProduction.some((x) => x.unitId === 448) ? 'scouts' : 'fast-castle',
    civs: goal.civ === 'Generic' ? [] : [goal.civ],
    map: '自定义陆图',
    difficulty: 'advanced',
    target: { age: goal.targetAge, vils: goal.targetAge === 2 ? click : click + params.feudalAddedVils },
    summary: '由目标导向求解器生成的自定义开局。',
    sources: [source],
    license: 'MIT；模型生成方案，可按同一输入确定性复现。',
    review: { status: 'draft', notes: '自定义求解器输出' },
    steps,
  };
}

export function makeCustomSimOptions(
  goal: NormalizedCustomBuildGoal,
  steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  constructionTcTime: number,
  buildingPop: Record<number, number>,
  farm: { baseCapacity: number; techAdds: Record<string, number>; upgradeMultiplier: number; pendingReason: string | null },
): CustomSimOptions {
  const heavyReturn: Partial<Record<Task, number>> = {};
  const heavy = params.heavyBuilders;
  heavyReturn.wood = Math.ceil(heavy / 2);
  heavyReturn.gold = heavy - heavyReturn.wood;
  return {
    targetAge: goal.targetAge,
    skipErrorBand: true,
    useConstructionTcTime: true,
    constructionTcBuildTime: constructionTcTime,
    buildingPop,
    naturalFood: {
      sheep: goal.mapFood.sheep,
      boar: goal.mapFood.boar,
      berries: goal.mapFood.berries,
      deerCount: goal.mapFood.deerCount,
      animalFood: { sheep: eco.animals?.sheep?.food ?? 100, boar: eco.animals?.boar?.food ?? 340, deer: eco.animals?.deer?.food ?? 140 },
      forageBushFood: FORAGE_BUSH_FOOD,
      decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
    },
    farm: {
      woodCost: eco.buildings[50]?.cost.Wood ?? 60,
      buildTime: eco.buildings[50]?.buildTime ?? 15,
      baseCapacity: farm.baseCapacity,
      techAdds: farm.techAdds,
      upgradeMultiplier: farm.upgradeMultiplier,
      pendingReason: farm.pendingReason,
    },
    steadyProduction: steady.productionLines.map((line: SteadyStateSummary['productionLines'][number]) => ({
      unitId: line.unitId,
      buildingId: line.buildingId,
      count: line.count,
      trainSeconds: line.trainSeconds,
      popPerMinute: line.perMinute,
    })),
    trainingSites: Object.fromEntries(goal.steadyProduction.map((row) => [row.unitId, [row.buildingId]])),
    builderPlans: [82, 109]
      .filter((id) => goal.requiredBuildings.some((x) => x.buildingId === id))
      .map((buildingId) => ({
        buildingId,
        builders: params.heavyBuilders,
        fromPriority: ['stone', 'wood', 'gold', 'farm', 'berries'] as Task[],
        returnPlan: heavyReturn,
      })),
    initialCompletedTechs: [],
  };
}
