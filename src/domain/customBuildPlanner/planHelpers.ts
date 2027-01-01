/** 候选开局生成器的辅助纯函数：资源分配、步骤写入器、重型建筑返工计划与仿真选项构建。 */
import type { Action, Step, Task } from '../buildOrder';
import { resolveCivBuildingQuote, type EcoData, type Res } from '../buildSim';
import {
  allowedCampTasksForBuilding,
  canBuildingServeCampTask,
  isCampResourceTask,
  type CampResourceTask,
} from '../buildSimCampSlots';
import type { ResolvedOpeningState } from '../sandboxStartConfig';
import type { BuilderPlan, CustomSimOptions, NormalizedCustomBuildGoal, PlanParams, SteadyStateSummary } from './types';
import { FORAGE_BUSH_FOOD } from './steadyState';
import { normalizeCivBuilding } from './validateGoal';

const FOOD_TASKS: readonly Task[] = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm', 'fish'];
const MEAT_TASKS: readonly Task[] = ['hunt', 'sheep', 'boar', 'deer'];
export const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
export const HEAVY_IDS = new Set([82, 109, 1251]);

type Alloc = Record<Task, number>;
const emptyAlloc = (): Alloc => ({ sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 });
const foodSum = (a: Alloc) => FOOD_TASKS.reduce((s, t) => s + a[t], 0);
export const meatSum = (a: Alloc) => MEAT_TASKS.reduce((s, t) => s + a[t], 0);
export const resOf = (a: Alloc): Record<Res, number> => ({ food: foodSum(a), wood: a.wood, gold: a.gold, stone: a.stone });
export const splitOfAlloc = (a: Alloc) => ({ food: foodSum(a), wood: a.wood, gold: a.gold, stone: a.stone, ...(a.build ? { build: a.build } : {}) });
export const startVillagersFor = (civ: string, opening?: ResolvedOpeningState) =>
  opening ? opening.villagers : civ === 'Chinese' ? 6 : civ === 'Mayans' ? 4 : 3;

function applyGather(alloc: Alloc, a: Action) {
  if (a.type !== 'gather') return;
  if (a.from) {
    const pool: readonly Task[] = a.from === 'hunt' ? MEAT_TASKS : [a.from];
    let left = a.count;
    for (const k of pool) {
      const n = Math.min(left, alloc[k]);
      alloc[k] -= n;
      left -= n;
    }
  }
  alloc[a.task] += a.count;
}

export function fitSplit(total: number, base: Partial<Record<Res, number>>, lock: Partial<Record<Res, number>> = {}): Record<Res, number> {
  const out: Record<Res, number> = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (const r of RES4) out[r] = Math.max(0, Math.floor(lock[r] ?? base[r] ?? 0));
  let sum = RES4.reduce((s, r) => s + out[r], 0);
  if (sum > total) {
    for (const r of ['food', 'wood', 'gold', 'stone'] as Res[]) {
      if (lock[r] !== undefined) continue;
      const cut = Math.min(out[r], sum - total);
      out[r] -= cut;
      sum -= cut;
      if (sum === total) break;
    }
  }
  if (sum < total) {
    const target = lock.food === undefined ? 'food' : (RES4.find((r) => lock[r] === undefined) ?? 'food');
    out[target] += total - sum;
  }
  return out;
}

function campIdForTask(civ: string, task: CampResourceTask): number {
  const baseId = task === 'berries' ? 68 : task === 'wood' ? 562 : 584;
  return normalizeCivBuilding(civ, baseId).building;
}

export function campLabelForTask(civ: string, task: CampResourceTask): string {
  switch (campIdForTask(civ, task)) {
    case 2556: return '聚落';
    case 1808: return '骡车';
    case 1734: return '大庄园';
    case 68: return '磨坊';
    case 562: return '伐木场';
    default: return '采矿营地';
  }
}

export const campMeasureForTask = (civ: string, task: CampResourceTask): '辆' | '座' =>
  campIdForTask(civ, task) === 1808 ? '辆' : '座';

function normalizeCampTaskArg(kind: CampResourceTask | 'mill' | 'lumber' | 'mining'): CampResourceTask {
  if (kind === 'mill') return 'berries';
  if (kind === 'lumber') return 'wood';
  if (kind === 'mining') return 'gold';
  return kind;
}

function buildingStoneCost(eco: EcoData, civ: string, id: number, age: 1 | 2 | 3 | 4): number {
  const base = eco.buildings[id]?.cost.Stone ?? 0;
  if (!base) return 0;
  return civ === 'Generic' ? base : resolveCivBuildingQuote(civ, eco, id, age).cost.stone;
}

export function totalBuildingStoneNeed(goal: NormalizedCustomBuildGoal, eco: EcoData): number {
  return goal.requiredBuildings.reduce((s, x) => s + buildingStoneCost(eco, goal.civ, x.buildingId, goal.targetAge) * x.count, 0);
}

export function postTargetBuildVils(goal: NormalizedCustomBuildGoal, heavyBuilders: number, eco: EcoData): number {
  const hasCastle = goal.requiredBuildings.some((x) => x.buildingId === 82);
  const hasKrepost = goal.requiredBuildings.some((x) => x.buildingId === 1251);
  const hasExtraTc = goal.requiredBuildings.some((x) => x.buildingId === 109);
  if (goal.targetAge === 4) {
    const freeImp = goal.civ === 'Bengalis' ? 2 : 0;
    return freeImp + (hasCastle || hasKrepost ? 1 : 0);
  }
  if (goal.targetAge === 3) {
    const freeCastle = goal.civ === 'Bengalis' ? 2 : 0;
    const hasFeudalReadyMilitary = goal.steadyProduction.some((x) => x.unitId !== 83 && [12, 87, 101].includes(x.buildingId));
    if (hasCastle && !hasFeudalReadyMilitary) return freeCastle + Math.floor((3 * 200) / ((heavyBuilders + 2) * 25));
    if (hasKrepost && !hasFeudalReadyMilitary) return freeCastle + Math.floor((3 * 150) / ((heavyBuilders + 2) * 25));
    const castleMil = goal.steadyProduction.find((x) => x.unitId !== 83 && ![12, 87, 101].includes(x.buildingId));
    if (castleMil) {
      const bt = eco.buildings[castleMil.buildingId]?.buildTime ?? 50;
      return freeCastle + Math.floor(bt / 25);
    }
    if (hasExtraTc && !hasFeudalReadyMilitary) return freeCastle + Math.floor((3 * 150) / ((heavyBuilders + 2) * 25));
    return freeCastle;
  }
  const hasFeudalMil = goal.steadyProduction.some((x) => x.unitId !== 83 && [87, 101].includes(x.buildingId));
  if (hasFeudalMil) return 2;
  if (hasExtraTc && goal.civ === 'Cumans') return Math.floor((3 * 270) / ((heavyBuilders + 2) * 25));
  return 0;
}

export const DEFAULT_FEUDAL_BUILDINGS = new Set([12, 87, 101, 84, 103, 79, 45, 72]);

export function castlePrereqIds(goal: NormalizedCustomBuildGoal): number[] {
  const prereqs: number[] = [];
  if (goal.targetAge < 3 || goal.civ === 'Khmer') return prereqs;
  if (goal.feudalTransition && goal.feudalTransition.buildingId !== 12) prereqs.push(goal.feudalTransition.buildingId);
  if ((goal.market.strategy !== 'none' || goal.techs.effectiveEcoTechs.includes(15)) && !prereqs.includes(84) && prereqs.length < 2) prereqs.push(84);
  for (const id of [101, 87, 103, 84])
    if (goal.requiredBuildings.some((x) => x.buildingId === id) && prereqs.length < 2 && !prereqs.includes(id)) prereqs.push(id);
  if (goal.requiredBuildings.some((x) => x.buildingId === 49) && !prereqs.includes(103) && prereqs.length < 2) prereqs.push(103);
  for (const id of [103, 84]) if (prereqs.length < 2 && !prereqs.includes(id)) prereqs.push(id);
  return prereqs;
}

export function castleResearchSplit(
  params: PlanParams,
  input: {
    click: number;
    castleClick: number;
    wantStonePre: boolean;
    wantGoldPre: boolean;
    netStoneNeed: number;
    darkStoneTarget: number;
    feudalResearchStone: number;
    feudalStoneTarget: number;
    castleWoodNeed: number;
    farmsPlanned: number;
  },
) {
  const { click, castleClick, wantStonePre, wantGoldPre, netStoneNeed, darkStoneTarget, feudalResearchStone, feudalStoneTarget, castleWoodNeed, farmsPlanned } =
    input;
  const estPreStone =
    wantStonePre && params.stoneStartVil <= castleClick
      ? Math.round(
          Math.max(0, click - params.stoneStartVil) * 25 * 0.24 * darkStoneTarget +
            (params.stoneStartVil <= click ? 130 * 0.27 * Math.max(1, feudalResearchStone) : 0) +
            Math.max(0, castleClick - Math.max(click, params.stoneStartVil)) * 25 * 0.27 * feudalStoneTarget,
        )
      : 0;
  const remStone = Math.max(0, netStoneNeed - estPreStone);
  const wantStone =
    wantStonePre && params.stoneStartVil <= castleClick
      ? Math.min(castleClick - Math.max(3, Math.min(5, params.landing.food)), Math.max(params.heavyBuilders + 1, Math.ceil((remStone + 90) / (160 * 0.27))))
      : 0;
  const farmsLeft = Math.max(0, params.landing.food - farmsPlanned);
  const minFood = Math.min(params.landing.food, Math.max(4, Math.min(7, params.landing.food)));
  const wantWood =
    castleWoodNeed >= 250
      ? Math.max(7, Math.ceil((castleWoodNeed + 80) / 40))
      : Math.max(params.landing.wood + 2, Math.ceil((castleWoodNeed + Math.min(farmsLeft, 4) * 60 + 80) / 45));
  const maxWoodCap = Math.max(6, castleClick - minFood - (wantGoldPre && params.goldStartVil <= castleClick ? 2 : 0));
  const maxWoodAvail = Math.max(6, maxWoodCap - (netStoneNeed > 0 ? Math.min(wantStone, 6) : 0));
  const wood = Math.min(maxWoodCap, Math.max(6, Math.min(wantWood, Math.max(7, maxWoodAvail))));
  const stone = Math.min(wantStone, Math.max(0, castleClick - wood - minFood));
  const gold = wantGoldPre && params.goldStartVil <= castleClick ? Math.min(params.landing.gold, Math.max(2, castleClick - stone - wood - minFood)) : 0;
  return { wood, split: fitSplit(castleClick, { food: minFood, wood, gold, stone }) };
}

export function createPlanWriter(civ: string, startTcCount = 1, freeStartingCampBuildings: readonly number[] = []) {
  const steps: Step[] = [];
  const alloc = emptyAlloc();
  const builtCounts = new Map<number, number>(startTcCount > 0 ? [[109, startTcCount]] : []);
  const plannedCampsByTask: Record<CampResourceTask, number> = { wood: 0, gold: 0, stone: 0, berries: 0 };
  const freeUnboundCamps: number[] = [];
  for (const bid of freeStartingCampBuildings) {
    const allowed = allowedCampTasksForBuilding(bid);
    if (allowed.length === 0) continue;
    builtCounts.set(bid, (builtCounts.get(bid) ?? 0) + 1);
    if (allowed.length === 1) plannedCampsByTask[allowed[0]!]++;
    else freeUnboundCamps.push(bid);
  }
  const state = { assigned: 0, farmsPlanned: 0, transitionFarmsPlanned: 0 };
  const addBuilt = (id: number, count = 1) => builtCounts.set(id, (builtCounts.get(id) ?? 0) + count);
  const emit = (vils: number, actions: Action[], note: string, phase?: Step['phase'], extra: Partial<Step> = {}) => {
    for (const a of actions) {
      if (a.type === 'gather') {
        if (!a.from) state.assigned += a.count;
        applyGather(alloc, a);
      } else if (a.type === 'build') {
        const cnt = a.count ?? 1;
        addBuilt(a.building, cnt);
        if (a.building === 50) state.farmsPlanned += cnt;
        if (a.campTask && isCampResourceTask(a.campTask) && canBuildingServeCampTask(a.building, a.campTask)) {
          plannedCampsByTask[a.campTask] += cnt;
        } else {
          const allowed = allowedCampTasksForBuilding(a.building);
          if (allowed.length === 1) plannedCampsByTask[allowed[0]!] += cnt;
        }
      }
    }
    steps.push({ vils, actions, note, ...(phase ? { phase } : {}), ...extra });
  };
  const addQueue = (count: number, task: Task, note: string, extra: Action[] = [], phase?: Step['phase']) => {
    if (count <= 0) return;
    emit(state.assigned + count, [{ type: 'gather', task, count }, ...extra], note, phase);
  };
  const addSame = (note: string, actions: Action[], phase?: Step['phase'], extra: Partial<Step> = {}) => {
    if (!actions.length && !phase) return;
    emit(state.assigned, actions, note, phase, extra);
  };
  const safeMove = (from: Task, task: Task, want: number, limitAlloc: Alloc = alloc): Action[] => {
    if (want <= 0 || from === task) return [];
    const avail = from === 'hunt' ? meatSum(limitAlloc) : limitAlloc[from];
    const n = Math.min(want, avail);
    return n > 0 ? [{ type: 'gather', task, count: n, from }] : [];
  };
  const safeTransfer = (want: Record<Res, number>, foodTask: Task = 'hunt', limitAlloc: Alloc = alloc): Action[] => {
    const out: Action[] = [];
    const sim = { ...limitAlloc };
    const work = { ...alloc };
    for (let guard = 0; guard < 40; guard++) {
      const now = resOf(work);
      const target = RES4.find((r) => now[r] < want[r]);
      if (!target) break;
      const sourceRes = [...RES4].sort((a, b) => now[b] - want[b] - (now[a] - want[a])).find((r) => now[r] > want[r]);
      if (!sourceRes) break;
      let left = Math.min(want[target] - now[target], now[sourceRes] - want[sourceRes]);
      const dest: Task = target === 'food' ? foodTask : target;
      const srcs: readonly Task[] = sourceRes === 'food' ? ['hunt', 'berries', 'farm', 'fish'] : [sourceRes];
      let movedAny = false;
      for (const src of srcs) {
        if (left <= 0) break;
        const avail = src === 'hunt' ? meatSum(sim) : sim[src];
        const take = Math.min(left, avail);
        if (take <= 0) continue;
        const act: Action = { type: 'gather', task: dest, count: take, from: src };
        out.push(act);
        applyGather(sim, act);
        applyGather(work, act);
        left -= take;
        movedAny = true;
      }
      if (!movedAny) break;
    }
    return out;
  };
  const addGradualFarms = (count: number, batchSize: number, note: string, minWood = 4, limitAlloc?: Alloc, isTransition = false, preserveBerries = false) => {
    let left = Math.max(0, count);
    const srcs: readonly Task[] = preserveBerries ? ['wood', 'hunt'] : ['hunt', 'wood', 'berries'];
    while (left > 0) {
      const batch = Math.min(batchSize, left);
      const acts: Action[] = [];
      let toMove = batch;
      const cur = limitAlloc ? { ...limitAlloc } : { ...alloc };
      for (const src of srcs) {
        if (toMove <= 0) break;
        const rawAvail = src === 'hunt' ? meatSum(cur) : cur[src];
        const avail = src === 'wood' ? Math.max(0, rawAvail - minWood) : rawAvail;
        const n = Math.min(toMove, avail);
        if (n > 0) {
          const act: Action = { type: 'gather', task: 'farm', count: n, from: src };
          acts.push(act);
          applyGather(cur, act);
          if (limitAlloc) applyGather(limitAlloc, act);
          toMove -= n;
        }
      }
      acts.push({ type: 'build', building: 50, count: batch });
      addSame(note, acts);
      if (isTransition) state.transitionFarmsPlanned += batch;
      left -= batch;
    }
  };
  const bindFreeCamp = (task: CampResourceTask): boolean => {
    const freeIdx = freeUnboundCamps.findIndex((bid) => canBuildingServeCampTask(bid, task));
    if (freeIdx < 0) return false;
    freeUnboundCamps.splice(freeIdx, 1);
    plannedCampsByTask[task] += 1;
    return true;
  };
  const campOnce = (kind: CampResourceTask | 'mill' | 'lumber' | 'mining'): Action[] => {
    const task = normalizeCampTaskArg(kind);
    if (plannedCampsByTask[task] > 0 || bindFreeCamp(task)) return [];
    const id = campIdForTask(civ, task);
    return [{ type: 'build', building: id, campTask: task }];
  };
  const plannedCampCount = (task: CampResourceTask): number => plannedCampsByTask[task];
  return { steps, alloc, builtCounts, state, emit, addQueue, addSame, safeMove, safeTransfer, addGradualFarms, bindFreeCamp, campOnce, plannedCampCount };
}

export function planHeavyReturn(
  heavyList: { buildingId: number; count: number }[],
  preAlloc: Alloc,
  assigned: number,
  finalVils: number,
  extraFree: number,
  params: PlanParams,
  builderPlans: BuilderPlan[],
) {
  const sim = { ...preAlloc };
  const postCount = Math.max(0, finalVils - assigned);
  const queuedFuture: Task[] = [];
  const curTotal = resOf(sim);
  for (let i = 0; i < postCount; i++) {
    let bestRes: Res = 'wood';
    let bestDef = -Infinity;
    for (const r of RES4) {
      const def = params.landing[r] - curTotal[r];
      if (def > bestDef) {
        bestDef = def;
        bestRes = r;
      }
    }
    const task: Task = bestRes === 'food' ? 'farm' : bestRes;
    queuedFuture.push(task);
    curTotal[bestRes] += 1;
  }
  for (let i = 0; i < Math.min(extraFree, queuedFuture.length); i++) sim[queuedFuture[i]!] += 1;

  const lockedCountByBuilding: { buildingId: number; count: number; perBuild: number }[] = [];
  for (const h of heavyList) {
    const fromPriority: Task[] =
      h.buildingId === 109 ? ['wood', 'stone', 'gold', 'hunt', 'berries', 'farm'] : ['stone', 'wood', 'gold', 'hunt', 'berries', 'farm'];
    const perBuild = Math.max(1, params.heavyBuilders);
    for (let k = 0; k < h.count; k++) {
      let need = perBuild;
      for (const task of [...fromPriority, 'sheep', 'boar', 'deer', 'build'] as Task[]) {
        if (need <= 0) break;
        const n = Math.min(need, sim[task]);
        sim[task] -= n;
        need -= n;
      }
    }
    lockedCountByBuilding.push({ buildingId: h.buildingId, count: h.count, perBuild });
  }
  const simLockedOnly = { ...sim };
  for (let i = Math.min(extraFree, queuedFuture.length); i < queuedFuture.length; i++) sim[queuedFuture[i]!] += 1;

  const simRes = resOf(sim);
  const nonLockedTransfer: Action[] = [];
  const moveAvail = { ...simLockedOnly };
  for (let guard = 0; guard < 40; guard++) {
    const surplusRes = RES4.find((r) => simRes[r] > params.landing[r]);
    if (!surplusRes) break;
    const deficitRes = [...RES4].sort((a, b) => params.landing[b] - simRes[b] - (params.landing[a] - simRes[a])).find((r) => simRes[r] < params.landing[r]);
    if (!deficitRes) break;
    let want = Math.min(simRes[surplusRes] - params.landing[surplusRes], params.landing[deficitRes] - simRes[deficitRes]);
    const dest: Task = deficitRes === 'food' ? 'farm' : deficitRes;
    const srcs: readonly Task[] = surplusRes === 'food' ? ['hunt', 'berries', 'farm', 'fish'] : [surplusRes];
    let moved = false;
    for (const src of srcs) {
      if (want <= 0) break;
      const avail = src === 'hunt' ? meatSum(moveAvail) : moveAvail[src];
      const take = Math.min(want, avail);
      if (take <= 0) continue;
      const act: Action = { type: 'gather', task: dest, count: take, from: src };
      nonLockedTransfer.push(act);
      applyGather(moveAvail, act);
      applyGather(sim, act);
      simRes[surplusRes] -= take;
      simRes[deficitRes] += take;
      want -= take;
      moved = true;
    }
    if (!moved) break;
  }

  const deficit: Record<Res, number> = {
    food: Math.max(0, params.landing.food - simRes.food),
    wood: Math.max(0, params.landing.wood - simRes.wood),
    gold: Math.max(0, params.landing.gold - simRes.gold),
    stone: Math.max(0, params.landing.stone - simRes.stone),
  };
  for (const h of lockedCountByBuilding) {
    const returnPlan: Partial<Record<Task, number>> = {};
    let left = h.perBuild;
    for (const [res, task] of [
      ['food', 'farm'],
      ['gold', 'gold'],
      ['wood', 'wood'],
      ['stone', 'stone'],
    ] as const) {
      if (left <= 0) break;
      const share = Math.min(left, Math.ceil(deficit[res] / Math.max(1, h.count)));
      if (share > 0) {
        returnPlan[task] = share;
        deficit[res] = Math.max(0, deficit[res] - share * h.count);
        left -= share;
      }
    }
    if (left > 0) returnPlan.wood = (returnPlan.wood ?? 0) + left;
    builderPlans.push({
      buildingId: h.buildingId,
      builders: h.perBuild,
      fromPriority: h.buildingId === 109 ? ['wood', 'stone', 'gold', 'hunt', 'berries', 'farm'] : ['stone', 'wood', 'gold', 'hunt', 'berries', 'farm'],
      returnPlan,
    });
  }
  return { queuedFuture, nonLockedTransfer, simAfterLock: moveAvail };
}

export function makeCustomSimOptions(
  goal: NormalizedCustomBuildGoal,
  steady: SteadyStateSummary,
  params: PlanParams,
  eco: EcoData,
  constructionTcTime: number,
  buildingPop: Record<number, number>,
  farm: { baseCapacity: number; techAdds: Record<string, number>; upgradeMultiplier: number; pendingReason: string | null },
  builderPlans?: BuilderPlan[],
): CustomSimOptions {
  const defaultPlans: BuilderPlan[] = [82, 109, 1251]
    .filter((id) => goal.requiredBuildings.some((x) => x.buildingId === id))
    .map((buildingId) => ({
      buildingId,
      builders: params.heavyBuilders,
      fromPriority:
        buildingId === 109
          ? (['wood', 'stone', 'gold', 'hunt', 'berries', 'farm'] as Task[])
          : (['stone', 'wood', 'gold', 'hunt', 'berries', 'farm'] as Task[]),
    }));
  const trainingSites: Record<number, number[]> = Object.fromEntries(goal.steadyProduction.map((row) => [row.unitId, [row.buildingId]]));
  if (goal.feudalTransition) {
    const prev = trainingSites[goal.feudalTransition.unitId] ?? [];
    if (!prev.includes(goal.feudalTransition.buildingId)) trainingSites[goal.feudalTransition.unitId] = [...prev, goal.feudalTransition.buildingId];
  }
  const baseMaxTimeSec = goal.targetAge === 2 ? 1200 : goal.targetAge === 3 ? 1800 : 2700;
  const extraOpeningTimeSec =
    goal.opening.townCenterCount === 0
      ? 720
      : goal.opening.stock.food < 50 && goal.opening.stock.wood < 50 && (goal.opening.config.preset !== 'standard' || goal.opening.isCustomized)
        ? 240
        : 0;
  return {
    targetAge: goal.targetAge,
    skipErrorBand: true,
    opening: goal.opening,
    maxTimeSec: baseMaxTimeSec + extraOpeningTimeSec,
    useConstructionTcTime: true,
    constructionTcBuildTime: constructionTcTime,
    buildingPop,
    naturalFood: {
      sheep: goal.mapFood.sheep,
      boar: goal.mapFood.boar,
      berries: goal.mapFood.berries,
      deerCount: goal.mapFood.deerCount,
      animalFood: { sheep: goal.mapFood.sheepUnitFood, boar: eco.animals?.boar?.food ?? 340, deer: eco.animals?.deer?.food ?? 140 },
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
    steadyProduction: steady.productionLines.map((line) => ({
      unitId: line.unitId,
      buildingId: line.buildingId,
      count: line.count,
      trainSeconds: line.trainSeconds,
      popPerMinute: line.perMinute,
    })),
    trainingSites,
    builderPlans: builderPlans ?? defaultPlans,
    initialCompletedTechs: [],
    feudalTransition: goal.feudalTransition
      ? { unitId: goal.feudalTransition.unitId, buildingId: goal.feudalTransition.buildingId, count: goal.feudalTransition.count }
      : null,
    dynamicTargetHint: {
      requiredExact: { ...steady.requiredVillagersExact },
      landing: { ...steady.landingVillagers },
      foodRatePerVilPerMin: steady.incomePerVilPerMin.food,
      militaryFoodSpendPerMin: steady.productionLines.filter((l) => l.unitId !== 83).reduce((s, l) => s + l.spendPerMin.food, 0),
    },
  };
}
