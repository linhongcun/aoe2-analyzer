// buildSim 自定义模式运行时；游戏数值全部由 CustomSimOptions 传入。
import type { Task } from '../buildOrder';
import type { Res, Stock, VillagerEvent } from '../buildSim';
import type { ExpandableCampTask } from '../buildSimCampSlots';
import { requiredTrainingUnlockTech } from '../trainingUnlocks';
import { createNaturalFoodRuntime, type BuiltMap, type NaturalFoodRuntimeCampOptions } from './naturalFoodRuntime';
import type { BuildingWorkEvent, CustomSimOptions, CustomTimelineTrace, ProductionBatch, SlotVerification, TransitionBatch } from './types';

type Alloc = Record<Task, number>;
type LockedMeta = { total: number; origins: Partial<Record<Task, number>>; startedAt: number; villagerSeconds: number; building: number; wasFirstTc: boolean };
interface DesiredSlot { unitId: number; buildingId: number; slot: number; trainSeconds: number; batches: ProductionBatch[]; readyDoneCount: number }
type PaidBuild = { building: number; at: number };
interface IdleMetric { from: number; to: number; cause: 'pop' | 'food' | 'other' }
interface AnomalyMetric { type: string; waitSec?: number; from: number; to: number }

const EPS = 1e-9;
const NATURAL_TASKS = new Set<Task>(['sheep', 'boar', 'deer', 'hunt', 'berries']);
const r1 = (x: number) => Math.round(x * 10) / 10;
const FALLBACK_TASKS: readonly Task[] = ['stone', 'wood', 'gold', 'farm', 'berries', 'hunt', 'sheep', 'boar', 'deer', 'build'];

function takeFrom(alloc: Alloc, task: Task, want: number): number {
  const n = Math.max(0, Math.min(want, alloc[task]));
  alloc[task] -= n;
  return n;
}

export function createCustomSimRuntime(custom: CustomSimOptions, campOptions?: NaturalFoodRuntimeCampOptions) {
  const food = createNaturalFoodRuntime(custom.naturalFood, custom.farm, campOptions);
  const completedTechs = new Set<number>(custom.initialCompletedTechs ?? []);
  const techDoneAt = new Map<number, number>((custom.initialCompletedTechs ?? []).map((id) => [id, 0]));
  const ftConfig = custom.feudalTransition ?? null;
  const transitionBatches: TransitionBatch[] = [];
  const locked = new WeakMap<object, LockedMeta>();
  const lockedList = new Set<object>();
  const paidBuilds = new WeakMap<object, PaidBuild>();
  const buildingEvents: BuildingWorkEvent[] = [];
  const tcResearchIntervals: { from: number; to: number }[] = [];
  const startTcCount = custom.opening?.townCenterCount ?? 1;
  const completionTimes = new Map<number, number[]>(startTcCount > 0 ? [[109, [0]]] : []);
  const nextSlotByBuilding = new Map<number, number>();
  const desired: DesiredSlot[] = custom.steadyProduction.flatMap((line) => {
    const startSlot = nextSlotByBuilding.get(line.buildingId) ?? 0;
    nextSlotByBuilding.set(line.buildingId, startSlot + line.count);
    return Array.from({ length: line.count }, (_, idx) => ({
      unitId: line.unitId, buildingId: line.buildingId, slot: startSlot + idx, trainSeconds: line.trainSeconds, batches: [], readyDoneCount: 0,
    }));
  });
  const hasTcVilSlot = desired.some((s) => s.unitId === 83 && s.buildingId === 109);
  const buildingPop = custom.buildingPop;
  const maxCycleSec = desired.reduce((mx, s) => Math.max(mx, s.trainSeconds), 1);
  const steadyPopPerMin = custom.steadyProduction.reduce((s, line) => s + line.popPerMinute, 0);
  let steadyStartAt: number | null = null, preTargetAgePopBlockSec = 0, darkMaxSingleTcIdleSec = 0;
  let effectiveTcIdleTotal: number | undefined, effectiveDarkMaxSingleTcIdleSec: number | undefined, effectivePreTargetAgePopBlockSec: number | undefined;
  let feudalReachAt: number | null = null, targetAgeReachedAt: number | null = null;

  const hasBuiltFirstTc = () => (completionTimes.get(109)?.length ?? 0) > 0;
  const builderPlanFor = (building: number, forFirstTc?: boolean) => {
    if (building === 109) {
      const wantFirstTc = forFirstTc !== undefined ? forFirstTc : !hasBuiltFirstTc();
      if (wantFirstTc) {
        return custom.builderPlans.find((x) => x.buildingId === 109 && Boolean(x.onlyBeforeFirstTc)) ?? custom.builderPlans.find((x) => x.buildingId === 109 && !x.onlyBeforeFirstTc);
      }
      return custom.builderPlans.find((x) => x.buildingId === 109 && !x.onlyBeforeFirstTc);
    }
    return custom.builderPlans.find((x) => x.buildingId === building);
  };
  const slotUnlockTech = (slot: DesiredSlot) => requiredTrainingUnlockTech(slot.unitId, slot.buildingId);
  const slotUnlocked = (slot: DesiredSlot) => { const u = slotUnlockTech(slot); return u === undefined || techDoneAt.has(u); };
  const baseSlotReadyAt = (slot: DesiredSlot) => Math.max(steadyStartAt ?? 0, completionTimes.get(slot.buildingId)?.[slot.slot] ?? steadyStartAt ?? 0);
  const slotReadyAt = (slot: DesiredSlot) => {
    const u = slotUnlockTech(slot);
    return Math.max(baseSlotReadyAt(slot), u !== undefined ? (techDoneAt.get(u) ?? Number.POSITIVE_INFINITY) : 0);
  };
  const openBatch = (slot: DesiredSlot) => { const last = slot.batches[slot.batches.length - 1]; return last && last.doneAt === null ? last : undefined; };
  const findSlot = (building: number, slotIndex: number, unit: number) =>
    desired.find((x) => x.buildingId === building && x.slot === slotIndex && x.unitId === unit);

  const scanSteadyWindow = (onSlot?: (slot: DesiredSlot, ready: number) => boolean) => {
    let allDone = true, anyLocked = false, latestReady = steadyStartAt!, latestBaseReady = steadyStartAt!;
    for (let i = 0; i < desired.length; i++) {
      const slot = desired[i]!;
      const baseReady = baseSlotReadyAt(slot);
      if (baseReady > latestBaseReady) latestBaseReady = baseReady;
      if (!slotUnlocked(slot)) { allDone = false; anyLocked = true; continue; }
      if (slot.readyDoneCount < 3) allDone = false;
      const ready = slotReadyAt(slot);
      if (ready > latestReady) latestReady = ready;
      if (onSlot?.(slot, ready)) return null;
    }
    const winEnd = anyLocked
      ? Math.max(steadyStartAt!, latestBaseReady) + Math.max(240, 4 * maxCycleSec + 120)
      : latestReady + Math.max(180, 4 * maxCycleSec + 60);
    return { allDone, winEnd };
  };

  function verification(slot: DesiredSlot): SlotVerification {
    if (!slotUnlocked(slot)) {
      return { unitId: slot.unitId, buildingId: slot.buildingId, slot: slot.slot, slotReadyAt: r1(baseSlotReadyAt(slot)), batches: 0, maxGapSec: 0, continuous: false };
    }
    const readyAt = slotReadyAt(slot);
    const done = slot.batches.filter((b): b is ProductionBatch & { doneAt: number } => b.doneAt !== null && b.startedAt + EPS >= readyAt).sort((a, b) => a.doneAt - b.doneAt);
    const subtractTcResearch = (from: number, to: number): number => {
      if (slot.buildingId !== 109 || slot.slot !== 0 || to <= from) return Math.max(0, to - from);
      let covered = 0;
      for (const iv of tcResearchIntervals) { const lo = Math.max(from, iv.from), hi = Math.min(to, iv.to); if (hi > lo) covered += hi - lo; }
      return Math.max(0, to - from - covered);
    };
    let maxGap = done.length ? subtractTcResearch(readyAt, done[0]!.startedAt) : 0;
    for (let i = 1; i < done.length; i++) maxGap = Math.max(maxGap, subtractTcResearch(done[i - 1]!.doneAt, done[i]!.startedAt));
    return { unitId: slot.unitId, buildingId: slot.buildingId, slot: slot.slot, slotReadyAt: r1(readyAt), batches: done.length, maxGapSec: r1(maxGap), continuous: done.length >= 3 && maxGap <= 2 + EPS };
  }

  function releaseLocked(meta: LockedMeta, alloc: Alloc): Partial<Record<Task, number>> {
    const out: Partial<Record<Task, number>> = {};
    let left = meta.total;
    const drain = (entries: Partial<Record<Task, number>> | undefined, floor: boolean) => {
      if (!entries) return;
      for (const [task, raw] of Object.entries(entries) as [Task, number][]) {
        if (left <= 0) break;
        const n = Math.max(0, Math.min(left, floor ? Math.floor(raw) : raw));
        if (!n) continue;
        alloc[task] += n;
        out[task] = (out[task] ?? 0) + n;
        left -= n;
      }
    };
    drain(builderPlanFor(meta.building, meta.wasFirstTc)?.returnPlan, true);
    drain(meta.origins, false);
    return out;
  }

  const snapshot = (constructions: readonly object[], pendings: readonly object[]) => {
    const lockedEntries: [number, LockedMeta][] = [];
    for (let ci = 0; ci < constructions.length; ci++) {
      const meta = locked.get(constructions[ci]!);
      if (meta) lockedEntries.push([ci, { ...meta, origins: { ...meta.origins } }]);
    }
    const paidEntries: [number, PaidBuild][] = [];
    for (let pi = 0; pi < pendings.length; pi++) {
      const pb = paidBuilds.get(pendings[pi]!);
      if (pb) paidEntries.push([pi, { ...pb }]);
    }
    return {
      food: food.snapshot(),
      completedTechs: [...completedTechs],
      techDoneAt: [...techDoneAt.entries()],
      transitionBatches: transitionBatches.map((b) => ({ ...b })),
      lockedEntries,
      paidEntries,
      buildingEvents: buildingEvents.map((e) => ({ ...e, returned: { ...e.returned } })),
      tcResearchIntervals: tcResearchIntervals.map((iv) => ({ ...iv })),
      completionTimes: [...completionTimes.entries()].map(([k, v]) => [k, [...v]] as [number, number[]]),
      desiredState: desired.map((d) => ({ batches: d.batches.map((b) => ({ ...b })), readyDoneCount: d.readyDoneCount })),
      steadyStartAt,
      preTargetAgePopBlockSec,
      darkMaxSingleTcIdleSec,
      effectiveTcIdleTotal,
      effectiveDarkMaxSingleTcIdleSec,
      effectivePreTargetAgePopBlockSec,
      feudalReachAt,
      targetAgeReachedAt,
    };
  };
  const restore = (s: ReturnType<typeof snapshot>, constructions: readonly object[], pendings: readonly object[]) => {
    food.restore(s.food);
    completedTechs.clear();
    for (const id of s.completedTechs) completedTechs.add(id);
    techDoneAt.clear();
    for (const [k, v] of s.techDoneAt) techDoneAt.set(k, v);
    transitionBatches.length = 0;
    for (const b of s.transitionBatches) transitionBatches.push({ ...b });
    lockedList.clear();
    for (const [ci, meta] of s.lockedEntries) {
      const c = constructions[ci]!;
      locked.set(c, { ...meta, origins: { ...meta.origins } });
      lockedList.add(c);
    }
    for (const [pi, pb] of s.paidEntries) {
      paidBuilds.set(pendings[pi]!, { ...pb });
    }
    buildingEvents.length = 0;
    for (const e of s.buildingEvents) buildingEvents.push({ ...e, returned: { ...e.returned } });
    tcResearchIntervals.length = 0;
    for (const iv of s.tcResearchIntervals) tcResearchIntervals.push({ ...iv });
    completionTimes.clear();
    for (const [k, v] of s.completionTimes) completionTimes.set(k, [...v]);
    for (let i = 0; i < desired.length; i++) {
      desired[i]!.batches = s.desiredState[i]!.batches.map((b) => ({ ...b }));
      desired[i]!.readyDoneCount = s.desiredState[i]!.readyDoneCount;
    }
    steadyStartAt = s.steadyStartAt;
    preTargetAgePopBlockSec = s.preTargetAgePopBlockSec;
    darkMaxSingleTcIdleSec = s.darkMaxSingleTcIdleSec;
    effectiveTcIdleTotal = s.effectiveTcIdleTotal;
    effectiveDarkMaxSingleTcIdleSec = s.effectiveDarkMaxSingleTcIdleSec;
    effectivePreTargetAgePopBlockSec = s.effectivePreTargetAgePopBlockSec;
    feudalReachAt = s.feudalReachAt;
    targetAgeReachedAt = s.targetAgeReachedAt;
  };
  return {
    snapshot,
    restore,
    completedTechs,
    trainingSitesFor: (unit: number): number[] | undefined => custom.trainingSites[unit],
    onResearchComplete(id: number, at = 0) { completedTechs.add(id); if (!techDoneAt.has(id)) techDoneAt.set(id, r1(at)); },
    noteTcResearchInterval(from: number, to: number) { if (to > from + EPS) tcResearchIntervals.push({ from: r1(from), to: r1(to) }); },
    noteTransitionQueued(unitId: number, buildingId: number, at: number): number | undefined {
      if (!ftConfig || unitId !== ftConfig.unitId || transitionBatches.length >= ftConfig.count) return undefined;
      transitionBatches.push({ unitId, buildingId, queuedAt: r1(at), startedAt: null, doneAt: null });
      return transitionBatches.length - 1;
    },
    noteTransitionStarted(index: number, at: number) { const b = transitionBatches[index]; if (b && b.startedAt === null) b.startedAt = r1(at); },
    noteTransitionFinished(index: number, at: number) { const b = transitionBatches[index]; if (b && b.doneAt === null) b.doneAt = r1(at); },
    lockedBuilderCount: () => { let n = 0; for (const item of lockedList) n += locked.get(item)?.total ?? 0; return n; },
    lockedOriginCount: (task: Task) => { let n = 0; for (const item of lockedList) n += locked.get(item)?.origins[task] ?? 0; return n; },
    noteBuildPaid(building: number, at: number, pending?: object) { if (pending) paidBuilds.set(pending, { building, at }); if (building === 50) food.noteFarmPaid(at); },
    startBuild(input: { pending: object; building: number; count: number; bt: number; alloc: Alloc; at: number; availableForLock?: (task: Task) => number }): Record<string, unknown>[] | null {
      const wasFirstTc = input.building === 109 && !hasBuiltFirstTc();
      const plan = builderPlanFor(input.building, wasFirstTc);
      if (!plan) return null;
      const out: Record<string, unknown>[] = [], taken: [Task, number][] = [], takenByTask: Partial<Record<Task, number>> = {};
      const taskOrder = [...plan.fromPriority, ...FALLBACK_TASKS.filter((t) => !plan.fromPriority.includes(t))];
      const wantBuilders = Math.max(1, plan.builders);
      for (let i = 0; i < input.count; i++) {
        const origins: Partial<Record<Task, number>> = {};
        let need = wantBuilders;
        for (const task of taskOrder) {
          if (need <= 0) break;
          const cap = input.availableForLock ? Math.max(0, input.availableForLock(task) - (takenByTask[task] ?? 0)) : input.alloc[task];
          const n = takeFrom(input.alloc, task, Math.min(need, cap));
          if (n) { taken.push([task, n]); takenByTask[task] = (takenByTask[task] ?? 0) + n; origins[task] = (origins[task] ?? 0) + n; need -= n; }
        }
        const total = wantBuilders - need;
        if (total < wantBuilders) {
          for (const [task, n] of taken) input.alloc[task] += n;
          for (const c of out) { locked.delete(c); lockedList.delete(c); }
          return null;
        }
        const construction = { building: input.building, progress: 0, bt: input.bt, step: (input.pending as { step?: number }).step ?? 0, p: input.pending };
        locked.set(construction, { total, origins, startedAt: input.at, villagerSeconds: 0, building: input.building, wasFirstTc: wasFirstTc && i === 0 });
        lockedList.add(construction);
        out.push(construction);
      }
      return out;
    },
    isLockedConstruction: (construction: object) => locked.has(construction),
    lockedBuilderCountOf: (construction: object): number => locked.get(construction)?.total ?? 0,
    lockedOriginsOf: (construction: object): Partial<Record<Task, number>> | undefined => locked.get(construction)?.origins,
    progressLocked(construction: object, tick: number, builderMultiplier: number) {
      const meta = locked.get(construction);
      if (!meta) return;
      const c = construction as { progress: number; bt: number };
      c.progress += c.bt > 0 ? (tick * (meta.total + 2) * builderMultiplier) / (3 * c.bt) : 1;
      meta.villagerSeconds += meta.total * tick;
    },
    lockedProgressPerTick(construction: object, tick: number, builderMultiplier: number): number {
      const meta = locked.get(construction);
      if (!meta) return 0;
      const c = construction as { bt: number };
      return c.bt > 0 ? (tick * (meta.total + 2) * builderMultiplier) / (3 * c.bt) : 1;
    },
    completeConstruction(construction: object, at: number, alloc: Alloc): Partial<Record<Task, number>> | null {
      const c = construction as { building: number; p?: object };
      if (c.building > 0) {
        const list = completionTimes.get(c.building) ?? [];
        list.push(r1(at));
        completionTimes.set(c.building, list);
        if (c.building === 50) food.addFarmPlot(completedTechs, at);
      }
      const meta = locked.get(construction);
      if (meta) {
        const returned = releaseLocked(meta, alloc);
        buildingEvents.push({ building: c.building, startedAt: r1(meta.startedAt), doneAt: r1(at), builders: meta.total, villagerSeconds: r1(meta.villagerSeconds), returned });
        locked.delete(construction);
        lockedList.delete(construction);
        return returned;
      }
      const paid = c.p ? paidBuilds.get(c.p) : undefined;
      if (c.building > 0 && paid) buildingEvents.push({ building: c.building, startedAt: r1(paid.at), doneAt: r1(at), builders: 1, villagerSeconds: 0, returned: {} });
      return null;
    },
    extraPopulation: (building: number) => buildingPop[building] ?? 0,
    tickFarms: (allocFarm: number, woodCost: number, stock: Stock, tick: number, onReseedWood?: (woodSpent: number) => void) =>
      food.tickFarms(allocFarm, woodCost, stock, tick, completedTechs, onReseedWood),
    farmPlotCount: () => food.farmState().plots.length,
    steadyPopPerMin: () => steadyPopPerMin,
    drawWorkerNaturalFood: (i: { task: Task; want: number; yieldMul: number; sheepYieldMul: number; huntYieldMul: number; born: number; built: BuiltMap; at: number }) =>
      NATURAL_TASKS.has(i.task) ? food.drawNaturalSingle(i.task, i.want, i.yieldMul, i.sheepYieldMul, i.huntYieldMul, i.born, i.built, i.at) : { gained: i.want, depleted: false },
    drawWorkerNaturalFoodByIdx: food.drawNaturalByIdx,
    naturalReachable: food.naturalReachable,
    drawWorkerFarmFood: food.drawFarmSingle,
    releaseFarmPlot: food.releaseFarmPlot,
    farmRemaining: food.farmRemaining,
    advanceReseedingFarms: food.advanceReseeding,
    maxIdleSkipSec(allocFarm: number, at: number, built: BuiltMap, canAffordFarmWood = true): number {
      if (food.hasPendingFarmWork(allocFarm, canAffordFarmWood)) return 0;
      const reseedCap = food.minReseedLeftSec();
      if (steadyStartAt === null) return reseedCap;
      let capAt = Number.POSITIVE_INFINITY;
      const res = scanSteadyWindow((slot, ready) => {
        if ((slot.unitId === 83 && slot.buildingId === 109 && slot.slot === 0) || (built.get(slot.buildingId) ?? 0) <= slot.slot || openBatch(slot)) return false;
        if (at + EPS >= ready) return true;
        if (ready < capAt) capAt = ready;
        return false;
      });
      if (!res) return 0;
      return Math.min(reseedCap, Math.max(0, Math.min(capAt, res.winEnd) - at));
    },
    collectPrimary(i: { task: Task; count: number; ratePerSec: number; tick: number; yieldMul: number; sheepYieldMul?: number; huntYieldMul?: number; born: number; built: BuiltMap; stock: Stock; farmWoodCost: number; at: number }): number {
      const gained = i.count * i.ratePerSec * i.tick;
      if (i.task === 'farm') return food.collectFarm(i.count, i.ratePerSec, i.tick);
      return NATURAL_TASKS.has(i.task) ? food.collectNatural(i.task, gained, i.yieldMul, i.sheepYieldMul ?? i.yieldMul, i.huntYieldMul ?? i.yieldMul, i.born, i.built, i.at) : gained;
    },
    noteAgeReached(age: number, at: number) {
      if (age === 2) feudalReachAt = r1(at);
      if (age === custom.targetAge) { targetAgeReachedAt = r1(at); steadyStartAt ??= r1(at); }
    },
    shouldKeepTcVillagers: () => steadyStartAt !== null && hasTcVilSlot,
    isSteadyObserving: () => steadyStartAt !== null,
    autoHouseMargin: (houseBuildTime: number) => (steadyStartAt === null ? 2 : Math.max(2, Math.ceil(steadyPopPerMin * (houseBuildTime / 60)) + 1)),
    slotStarted(building: number, slotIndex: number, unit: number, at: number, source: 'explicit' | 'steady') {
      const slot = findSlot(building, slotIndex, unit);
      if (slot && !openBatch(slot)) slot.batches.push({ unitId: unit, buildingId: building, slot: slotIndex, startedAt: r1(at), doneAt: null, source });
    },
    slotFinished(building: number, slotIndex: number, unit: number, at: number) {
      const slot = findSlot(building, slotIndex, unit), batch = slot ? openBatch(slot) : undefined;
      if (!slot || !batch) return;
      batch.doneAt = r1(at);
      if (steadyStartAt !== null && batch.startedAt + EPS >= slotReadyAt(slot)) slot.readyDoneCount++;
    },
    fillSteadySlots(
      input: { at: number; built: BuiltMap; busy: (b: number, s: number) => boolean; queued: (b: number, u: number) => boolean; paying: (u: number) => boolean; start: (u: number, b: number, s: number) => number | null },
      filter: 'all' | 'tc_only' | 'non_tc' = 'all',
    ): boolean {
      if (steadyStartAt === null) return false;
      let started = false;
      for (const slot of desired) {
        const isExtraTc = slot.unitId === 83 && slot.buildingId === 109;
        if ((isExtraTc && slot.slot === 0) || (filter === 'tc_only' && !isExtraTc) || (filter === 'non_tc' && isExtraTc)) continue;
        if (!slotUnlocked(slot) || (input.built.get(slot.buildingId) ?? 0) <= slot.slot || input.at + EPS < slotReadyAt(slot)) continue;
        if (openBatch(slot) || input.busy(slot.buildingId, slot.slot) || input.queued(slot.buildingId, slot.unitId) || input.paying(slot.unitId)) continue;
        if (input.start(slot.unitId, slot.buildingId, slot.slot) !== null) {
          slot.batches.push({ unitId: slot.unitId, buildingId: slot.buildingId, slot: slot.slot, startedAt: r1(input.at), doneAt: null, source: 'steady' });
          started = true;
        }
      }
      return started;
    },
    steadyWindowFinished(at: number) {
      if (custom.horizonSec !== undefined) return at >= custom.horizonSec - EPS;
      if (!desired.length) return true;
      if (steadyStartAt === null) return false;
      const res = scanSteadyWindow()!;
      return res.allDone || at >= res.winEnd;
    },
    noteMetrics(idle: IdleMetric[], anomalies: AnomalyMetric[], villagerEvents?: readonly VillagerEvent[], firstPopReadyAt?: number | null) {
      const targetAt = targetAgeReachedAt ?? Number.POSITIVE_INFINITY;
      preTargetAgePopBlockSec = anomalies.filter((a) => a.type === 'pop_block' && a.from < targetAt).reduce((s, a) => s + Math.max(0, a.waitSec ?? a.to - a.from), 0);
      const darkEnd = feudalReachAt ?? targetAt;
      darkMaxSingleTcIdleSec = idle.filter((x) => x.from < darkEnd).reduce((s, x) => Math.max(s, x.to - x.from), 0);
      const op = custom.opening;
      const isNonStandardOpening = Boolean(op && (op.config.preset !== 'standard' || op.isCustomized));
      const isStandardLowFood = Boolean(op && !isNonStandardOpening && op.stock.food < 50);
      if (op && (isNonStandardOpening || isStandardLowFood)) {
        const foodRampIdx =
          op.stock.food < 50 ? Math.max(0, 8 - op.villagers) : op.villagers < 3 ? Math.max(0, 7 - op.villagers) : -1;
        const rawFoodExemptUntil =
          foodRampIdx >= 0 && villagerEvents && villagerEvents.length > 0
            ? villagerEvents[Math.min(villagerEvents.length - 1, foodRampIdx)]!.from
            : null;
        if (isStandardLowFood) {
          const foodExemptUntil = rawFoodExemptUntil !== null ? Math.min(rawFoodExemptUntil, 95) : null;
          const tcResearchInWindow =
            foodExemptUntil !== null
              ? tcResearchIntervals.reduce((s, iv) => s + Math.max(0, Math.min(iv.to, foodExemptUntil) - Math.max(0, iv.from)), 0)
              : 0;
          let remainingBudget = Math.max(0, 45 - tcResearchInWindow);
          let totalResidual = 0;
          let darkMaxResidual = 0;
          for (const seg of idle) {
            const dur = Math.max(0, seg.to - seg.from);
            let residual = dur;
            if (seg.cause === 'food' && foodExemptUntil !== null && remainingBudget > 0 && seg.from < foodExemptUntil) {
              const ov = Math.max(0, Math.min(seg.to, foodExemptUntil) - Math.max(0, seg.from));
              const deduct = Math.min(ov, remainingBudget);
              remainingBudget -= deduct;
              residual = Math.max(0, dur - deduct);
            }
            totalResidual += residual;
            if (seg.from < darkEnd && residual > darkMaxResidual) darkMaxResidual = residual;
          }
          effectiveTcIdleTotal = totalResidual;
          effectiveDarkMaxSingleTcIdleSec = darkMaxResidual;
          // 标准开局严守原始卡房时长，不豁免 popExemptUntil
        } else {
          const foodExemptUntil = rawFoodExemptUntil;
          const postTcWood =
            op.townCenterCount === 0 ? Math.max(0, op.stock.wood - op.firstTcEffectiveCost.wood) : op.stock.wood;
          const popExemptUntil =
            (op.popUsed >= op.popCap || postTcWood < 25) && !op.noHouses && firstPopReadyAt !== null && firstPopReadyAt !== undefined
              ? firstPopReadyAt
              : null;
          const residualIdle = (seg: IdleMetric): number => {
            let lo = seg.from;
            if (seg.cause === 'food' && foodExemptUntil !== null && lo < foodExemptUntil) lo = Math.min(seg.to, foodExemptUntil);
            if (seg.cause === 'pop' && popExemptUntil !== null && lo < popExemptUntil) lo = Math.min(seg.to, popExemptUntil);
            return Math.max(0, seg.to - lo);
          };
          effectiveTcIdleTotal = idle.reduce((s, x) => s + residualIdle(x), 0);
          effectiveDarkMaxSingleTcIdleSec = idle.filter((x) => x.from < darkEnd).reduce((s, x) => Math.max(s, residualIdle(x)), 0);
          effectivePreTargetAgePopBlockSec = anomalies
            .filter((a) => a.type === 'pop_block' && a.from < targetAt)
            .reduce((s, a) => {
              if (popExemptUntil !== null && a.from < popExemptUntil) {
                return s + Math.max(0, a.to - Math.min(a.to, popExemptUntil));
              }
              return s + Math.max(0, a.waitSec ?? a.to - a.from);
            }, 0);
        }
      }
    },
    naturalFoodState: food.naturalFoodState,
    farmState: food.farmState,
    finish(
      at: number,
      steadyObserverVils: number,
      landingVillagers: Record<Res, number>,
      landingEffectiveCamps?: Readonly<Record<ExpandableCampTask, number>>,
      landingFarmAnchors?: number,
    ): CustomTimelineTrace {
      return {
        buildingEvents, productionBatches: desired.flatMap((s) => s.batches), slotVerifications: desired.map(verification),
        farms: food.farmTrace(), naturalFood: food.naturalFoodTrace(), activeTcCount: completionTimes.get(109)?.length ?? 0,
        preTargetAgePopBlockSec: r1(preTargetAgePopBlockSec), darkMaxSingleTcIdleSec: r1(darkMaxSingleTcIdleSec),
        ...(effectiveTcIdleTotal !== undefined ? { effectiveTcIdleTotal: r1(effectiveTcIdleTotal) } : {}),
        ...(effectiveDarkMaxSingleTcIdleSec !== undefined ? { effectiveDarkMaxSingleTcIdleSec: r1(effectiveDarkMaxSingleTcIdleSec) } : {}),
        ...(effectivePreTargetAgePopBlockSec !== undefined ? { effectivePreTargetAgePopBlockSec: r1(effectivePreTargetAgePopBlockSec) } : {}),
        steadyObserverVils, observationEndAt: r1(at), landingVillagers,
        ...(landingEffectiveCamps !== undefined ? { landingEffectiveCamps } : {}),
        ...(landingFarmAnchors !== undefined ? { landingFarmAnchors } : {}),
        ...(ftConfig || transitionBatches.length ? { transitionBatches } : {}),
        ...(techDoneAt.size ? { techDoneAt: Object.fromEntries(techDoneAt) } : {}),
      };
    },
  };
}
