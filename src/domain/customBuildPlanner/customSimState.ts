// buildSim 自定义模式运行时；游戏数值全部由 CustomSimOptions 传入。
import type { Task } from '../buildOrder';
import type { Res, Stock } from '../buildSim';
import { requiredTrainingUnlockTech } from '../trainingUnlocks';
import { createNaturalFoodRuntime, type BuiltMap } from './naturalFoodRuntime';
import type { BuildingWorkEvent, CustomSimOptions, CustomTimelineTrace, ProductionBatch, SlotVerification, TransitionBatch } from './types';

type Alloc = Record<Task, number>;
type LockedMeta = { total: number; origins: Partial<Record<Task, number>>; startedAt: number; villagerSeconds: number; building: number };
interface DesiredSlot {
  unitId: number;
  buildingId: number;
  slot: number;
  trainSeconds: number;
  batches: ProductionBatch[];
  readyDoneCount: number;
}
type PaidBuild = { building: number; at: number };
interface IdleMetric {
  from: number;
  to: number;
  cause: 'pop' | 'food' | 'other';
}
interface AnomalyMetric {
  type: string;
  waitSec?: number;
  from: number;
  to: number;
}

const EPS = 1e-9;
const NATURAL_TASKS = new Set<Task>(['sheep', 'boar', 'deer', 'hunt', 'berries']);
const r1 = (x: number) => Math.round(x * 10) / 10;
const FALLBACK_TASKS: readonly Task[] = ['stone', 'wood', 'gold', 'farm', 'berries', 'hunt', 'sheep', 'boar', 'deer', 'build'];

function takeFrom(alloc: Alloc, task: Task, want: number): number {
  const n = Math.max(0, Math.min(want, alloc[task]));
  alloc[task] -= n;
  return n;
}

export function createCustomSimRuntime(custom: CustomSimOptions) {
  const food = createNaturalFoodRuntime(custom.naturalFood, custom.farm);
  const completedTechs = new Set<number>(custom.initialCompletedTechs ?? []);
  const techDoneAt = new Map<number, number>((custom.initialCompletedTechs ?? []).map((id) => [id, 0]));
  const ftConfig = custom.feudalTransition ?? null;
  const transitionBatches: TransitionBatch[] = [];
  const locked = new WeakMap<object, LockedMeta>();
  const lockedList = new Set<object>();
  const paidBuilds = new WeakMap<object, PaidBuild>();
  const buildingEvents: BuildingWorkEvent[] = [];
  const tcResearchIntervals: { from: number; to: number }[] = [];
  const completionTimes = new Map<number, number[]>([[109, [0]]]);
  const nextSlotByBuilding = new Map<number, number>();
  const desired: DesiredSlot[] = custom.steadyProduction.flatMap((line) => {
    const startSlot = nextSlotByBuilding.get(line.buildingId) ?? 0;
    nextSlotByBuilding.set(line.buildingId, startSlot + line.count);
    return Array.from({ length: line.count }, (_, idx) => ({
      unitId: line.unitId,
      buildingId: line.buildingId,
      slot: startSlot + idx,
      trainSeconds: line.trainSeconds,
      batches: [],
      readyDoneCount: 0,
    }));
  });
  const hasTcVilSlot = desired.some((slot) => slot.unitId === 83 && slot.buildingId === 109);
  const buildingPop = custom.buildingPop;
  const maxCycleSec = desired.reduce((mx, slot) => Math.max(mx, slot.trainSeconds), 1);
  const steadyPopPerMin = custom.steadyProduction.reduce((s, line) => s + line.popPerMinute, 0);
  let steadyStartAt: number | null = null;
  let preTargetAgePopBlockSec = 0;
  let darkMaxSingleTcIdleSec = 0;
  let feudalReachAt: number | null = null;
  let targetAgeReachedAt: number | null = null;

  const builderPlanFor = (building: number) => custom.builderPlans.find((x) => x.buildingId === building);
  const completionAt = (building: number, slot: number) => completionTimes.get(building)?.[slot];
  const slotUnlockTech = (slot: DesiredSlot) => requiredTrainingUnlockTech(slot.unitId, slot.buildingId);
  const slotUnlocked = (slot: DesiredSlot) => {
    const unlock = slotUnlockTech(slot);
    return unlock === undefined || techDoneAt.has(unlock);
  };
  const baseSlotReadyAt = (slot: DesiredSlot) => Math.max(steadyStartAt ?? 0, completionAt(slot.buildingId, slot.slot) ?? steadyStartAt ?? 0);
  const slotReadyAt = (slot: DesiredSlot) => {
    const unlock = slotUnlockTech(slot);
    const unlockAt = unlock !== undefined ? (techDoneAt.get(unlock) ?? Number.POSITIVE_INFINITY) : 0;
    return Math.max(baseSlotReadyAt(slot), unlockAt);
  };
  const openBatch = (slot: DesiredSlot) => {
    const last = slot.batches[slot.batches.length - 1];
    return last && last.doneAt === null ? last : undefined;
  };

  function verification(slot: DesiredSlot): SlotVerification {
    const unlocked = slotUnlocked(slot);
    if (!unlocked) {
      return {
        unitId: slot.unitId,
        buildingId: slot.buildingId,
        slot: slot.slot,
        slotReadyAt: r1(baseSlotReadyAt(slot)),
        batches: 0,
        maxGapSec: 0,
        continuous: false,
      };
    }
    const readyAt = slotReadyAt(slot);
    const done = slot.batches
      .filter((b): b is ProductionBatch & { doneAt: number } => b.doneAt !== null && b.startedAt + EPS >= readyAt)
      .sort((a, b) => a.doneAt - b.doneAt);
    const subtractTcResearch = (from: number, to: number): number => {
      if (slot.buildingId !== 109 || slot.slot !== 0 || to <= from) return Math.max(0, to - from);
      let covered = 0;
      for (let i = 0; i < tcResearchIntervals.length; i++) {
        const iv = tcResearchIntervals[i]!;
        const lo = Math.max(from, iv.from);
        const hi = Math.min(to, iv.to);
        if (hi > lo) covered += hi - lo;
      }
      return Math.max(0, to - from - covered);
    };
    let maxGap = 0;
    if (done.length) {
      maxGap = subtractTcResearch(readyAt, done[0]!.startedAt);
      for (let i = 1; i < done.length; i++) {
        const gap = subtractTcResearch(done[i - 1]!.doneAt, done[i]!.startedAt);
        if (gap > maxGap) maxGap = gap;
      }
    }
    return {
      unitId: slot.unitId,
      buildingId: slot.buildingId,
      slot: slot.slot,
      slotReadyAt: r1(readyAt),
      batches: done.length,
      maxGapSec: r1(maxGap),
      continuous: done.length >= 3 && maxGap <= 2 + EPS,
    };
  }

  function noteBuildingDone(building: number, at: number) {
    const list = completionTimes.get(building) ?? [];
    list.push(r1(at));
    completionTimes.set(building, list);
    if (building === 50) food.addFarmPlot(completedTechs, at);
  }

  function releaseLocked(meta: LockedMeta, alloc: Alloc): Partial<Record<Task, number>> {
    const out: Partial<Record<Task, number>> = {};
    let left = meta.total;
    const plan = builderPlanFor(meta.building)?.returnPlan;
    if (plan) {
      for (const [task, raw] of Object.entries(plan) as [Task, number][]) {
        const n = Math.max(0, Math.min(left, Math.floor(raw)));
        if (!n) continue;
        alloc[task] += n;
        out[task] = (out[task] ?? 0) + n;
        left -= n;
      }
    }
    for (const [task, raw] of Object.entries(meta.origins) as [Task, number][]) {
      if (left <= 0) break;
      const n = Math.min(left, raw);
      alloc[task] += n;
      out[task] = (out[task] ?? 0) + n;
      left -= n;
    }
    return out;
  }

  return {
    completedTechs,
    trainingSitesFor(unit: number): number[] | undefined {
      return custom.trainingSites[unit];
    },
    onResearchComplete(id: number, at = 0) {
      completedTechs.add(id);
      if (!techDoneAt.has(id)) techDoneAt.set(id, r1(at));
    },
    noteTcResearchInterval(from: number, to: number) {
      if (to > from + EPS) tcResearchIntervals.push({ from: r1(from), to: r1(to) });
    },
    noteTransitionQueued(unitId: number, buildingId: number, at: number): number | undefined {
      if (!ftConfig || unitId !== ftConfig.unitId || transitionBatches.length >= ftConfig.count) return undefined;
      const index = transitionBatches.length;
      transitionBatches.push({ unitId, buildingId, queuedAt: r1(at), startedAt: null, doneAt: null });
      return index;
    },
    noteTransitionStarted(index: number, at: number) {
      const batch = transitionBatches[index];
      if (batch && batch.startedAt === null) batch.startedAt = r1(at);
    },
    noteTransitionFinished(index: number, at: number) {
      const batch = transitionBatches[index];
      if (batch && batch.doneAt === null) batch.doneAt = r1(at);
    },
    lockedBuilderCount() {
      let n = 0;
      for (const item of lockedList) n += locked.get(item)?.total ?? 0;
      return n;
    },
    lockedOriginCount(task: Task) {
      let n = 0;
      for (const item of lockedList) n += locked.get(item)?.origins[task] ?? 0;
      return n;
    },
    noteBuildPaid(building: number, at: number, pending?: object) {
      if (pending) paidBuilds.set(pending, { building, at });
      if (building === 50) food.noteFarmPaid(at);
    },
    startBuild(input: {
      pending: object;
      building: number;
      count: number;
      bt: number;
      alloc: Alloc;
      at: number;
      availableForLock?: (task: Task) => number;
    }): Record<string, unknown>[] | null {
      const plan = builderPlanFor(input.building);
      if (!plan) return null;
      const out: Record<string, unknown>[] = [];
      const taken: [Task, number][] = [];
      const takenByTask: Partial<Record<Task, number>> = {};
      const take = (task: Task, want: number) => {
        const cap = input.availableForLock ? Math.max(0, input.availableForLock(task) - (takenByTask[task] ?? 0)) : input.alloc[task];
        const n = takeFrom(input.alloc, task, Math.min(want, cap));
        if (n) {
          taken.push([task, n]);
          takenByTask[task] = (takenByTask[task] ?? 0) + n;
        }
        return n;
      };
      const rollback = () => {
        for (const [task, n] of taken) input.alloc[task] += n;
        for (const construction of out) {
          locked.delete(construction);
          lockedList.delete(construction);
        }
        return null;
      };
      const wantBuilders = Math.max(1, plan.builders);
      for (let i = 0; i < input.count; i++) {
        const origins: Partial<Record<Task, number>> = {};
        let need = wantBuilders;
        for (const task of plan.fromPriority) {
          if (need <= 0) break;
          const n = take(task, need);
          if (n) origins[task] = (origins[task] ?? 0) + n;
          need -= n;
        }
        for (const task of FALLBACK_TASKS) {
          if (need <= 0) break;
          if (plan.fromPriority.includes(task)) continue;
          const n = take(task, need);
          if (n) origins[task] = (origins[task] ?? 0) + n;
          need -= n;
        }
        const total = Object.values(origins).reduce((sum, n) => sum + n, 0);
        if (total < wantBuilders) return rollback();
        const step = (input.pending as { step?: number }).step ?? 0;
        const construction = { building: input.building, progress: 0, bt: input.bt, step, p: input.pending };
        locked.set(construction, { total, origins, startedAt: input.at, villagerSeconds: 0, building: input.building });
        lockedList.add(construction);
        out.push(construction);
      }
      return out;
    },
    isLockedConstruction(construction: object) {
      return locked.has(construction);
    },
    lockedOriginsOf(construction: object): Partial<Record<Task, number>> | undefined {
      return locked.get(construction)?.origins;
    },
    progressLocked(construction: object, tick: number, builderMultiplier: number) {
      const meta = locked.get(construction);
      const c = construction as { progress: number; bt: number };
      if (!meta) return;
      c.progress += c.bt > 0 ? (tick * (meta.total + 2) * builderMultiplier) / (3 * c.bt) : 1;
      meta.villagerSeconds += meta.total * tick;
    },
    completeConstruction(construction: object, at: number, alloc: Alloc): Partial<Record<Task, number>> | null {
      const c = construction as { building: number; p?: object };
      if (c.building > 0) noteBuildingDone(c.building, at);
      const meta = locked.get(construction);
      const paid = c.p ? paidBuilds.get(c.p) : undefined;
      if (meta) {
        const returned = releaseLocked(meta, alloc);
        buildingEvents.push({
          building: c.building,
          startedAt: r1(meta.startedAt),
          doneAt: r1(at),
          builders: meta.total,
          villagerSeconds: r1(meta.villagerSeconds),
          returned,
        });
        locked.delete(construction);
        lockedList.delete(construction);
        return returned;
      } else if (c.building > 0 && paid) {
        buildingEvents.push({ building: c.building, startedAt: r1(paid.at), doneAt: r1(at), builders: 1, villagerSeconds: 0, returned: {} });
      }
      return null;
    },
    extraPopulation(building: number) {
      return buildingPop[building] ?? 0;
    },
    tickFarms(allocFarm: number, woodCost: number, stock: Stock, tick: number, onReseedWood?: (woodSpent: number) => void): boolean {
      return food.tickFarms(allocFarm, woodCost, stock, tick, completedTechs, onReseedWood);
    },
    farmPlotCount() {
      return food.farmState().plots.length;
    },
    steadyPopPerMin() {
      return steadyPopPerMin;
    },
    drawWorkerNaturalFood(input: {
      task: Task;
      want: number;
      yieldMul: number;
      sheepYieldMul: number;
      huntYieldMul: number;
      born: number;
      built: BuiltMap;
      at: number;
    }): { gained: number; depleted: boolean } {
      if (!NATURAL_TASKS.has(input.task)) return { gained: input.want, depleted: false };
      return food.drawNaturalSingle(input.task, input.want, input.yieldMul, input.sheepYieldMul, input.huntYieldMul, input.born, input.built, input.at);
    },
    drawWorkerNaturalFoodByIdx(
      ti: number,
      want: number,
      yieldMul: number,
      sheepYieldMul: number,
      huntYieldMul: number,
      born: number,
      built: BuiltMap,
      at: number,
    ): { gained: number; depleted: boolean } {
      return food.drawNaturalByIdx(ti, want, yieldMul, sheepYieldMul, huntYieldMul, born, built, at);
    },
    naturalReachable(ti: number, yieldMul: number, sheepYieldMul: number, huntYieldMul: number, born: number, built: BuiltMap): number {
      return food.naturalReachable(ti, yieldMul, sheepYieldMul, huntYieldMul, born, built);
    },
    drawWorkerFarmFood(workerId: number, want: number): { gained: number; depleted: boolean } {
      return food.drawFarmSingle(workerId, want);
    },
    releaseFarmPlot(workerId: number) {
      food.releaseFarmPlot(workerId);
    },
    farmRemaining(workerId: number): number {
      return food.farmRemaining(workerId);
    },
    maxIdleSkipSec(allocFarm: number, at: number, built: BuiltMap): number {
      if (food.hasPendingFarmWork(allocFarm)) return 0;
      const reseedCap = food.minReseedLeftSec();
      if (steadyStartAt === null) return reseedCap;
      let anyLocked = false;
      let latestReady = steadyStartAt;
      let latestBaseReady = steadyStartAt;
      let capAt = Number.POSITIVE_INFINITY;
      for (let i = 0; i < desired.length; i++) {
        const slot = desired[i]!;
        const baseReady = baseSlotReadyAt(slot);
        if (baseReady > latestBaseReady) latestBaseReady = baseReady;
        if (!slotUnlocked(slot)) {
          anyLocked = true;
          continue;
        }
        const ready = slotReadyAt(slot);
        if (ready > latestReady) latestReady = ready;
        if (slot.unitId === 83 && slot.buildingId === 109 && slot.slot === 0) continue;
        if ((built.get(slot.buildingId) ?? 0) <= slot.slot) continue;
        if (!openBatch(slot)) {
          if (at + EPS >= ready) return 0;
          if (ready < capAt) capAt = ready;
        }
      }
      const winEnd = anyLocked
        ? Math.max(steadyStartAt, latestBaseReady) + Math.max(240, 4 * maxCycleSec + 120)
        : latestReady + Math.max(180, 4 * maxCycleSec + 60);
      if (winEnd < capAt) capAt = winEnd;
      return Math.min(reseedCap, Math.max(0, capAt - at));
    },
    advanceReseedingFarms(dt: number) {
      food.advanceReseeding(dt);
    },
    collectPrimary(input: {
      task: Task;
      count: number;
      ratePerSec: number;
      tick: number;
      yieldMul: number;
      sheepYieldMul?: number;
      huntYieldMul?: number;
      born: number;
      built: BuiltMap;
      stock: Stock;
      farmWoodCost: number;
      at: number;
    }): number {
      const gained = input.count * input.ratePerSec * input.tick;
      if (input.task === 'farm') return food.collectFarm(input.count, input.ratePerSec, input.tick);
      if (!NATURAL_TASKS.has(input.task)) return gained;
      return food.collectNatural(
        input.task,
        gained,
        input.yieldMul,
        input.sheepYieldMul ?? input.yieldMul,
        input.huntYieldMul ?? input.yieldMul,
        input.born,
        input.built,
        input.at,
      );
    },
    noteAgeReached(age: number, at: number) {
      if (age === 2) feudalReachAt = r1(at);
      if (age === custom.targetAge) {
        targetAgeReachedAt = r1(at);
        steadyStartAt ??= r1(at);
      }
    },
    shouldKeepTcVillagers() {
      return steadyStartAt !== null && hasTcVilSlot;
    },
    isSteadyObserving() {
      return steadyStartAt !== null;
    },
    autoHouseMargin(houseBuildTime: number) {
      if (steadyStartAt === null) return 2;
      return Math.max(2, Math.ceil(steadyPopPerMin * (houseBuildTime / 60)) + 1);
    },
    slotStarted(building: number, slotIndex: number, unit: number, at: number, source: 'explicit' | 'steady') {
      const slot = desired.find((x) => x.buildingId === building && x.slot === slotIndex && x.unitId === unit);
      if (!slot || openBatch(slot)) return;
      slot.batches.push({ unitId: unit, buildingId: building, slot: slotIndex, startedAt: r1(at), doneAt: null, source });
    },
    slotFinished(building: number, slotIndex: number, unit: number, at: number) {
      const slot = desired.find((x) => x.buildingId === building && x.slot === slotIndex && x.unitId === unit);
      const batch = slot ? openBatch(slot) : undefined;
      if (!slot || !batch) return;
      batch.doneAt = r1(at);
      if (steadyStartAt !== null && batch.startedAt + EPS >= slotReadyAt(slot)) slot.readyDoneCount++;
    },
    fillSteadySlots(
      input: {
        at: number;
        built: BuiltMap;
        busy: (building: number, slot: number) => boolean;
        queued: (building: number, unit: number) => boolean;
        paying: (unit: number) => boolean;
        start: (unit: number, building: number, slot: number) => number | null;
      },
      filter: 'all' | 'tc_only' | 'non_tc' = 'all',
    ) {
      if (steadyStartAt === null) return;
      for (let i = 0; i < desired.length; i++) {
        const slot = desired[i]!;
        const isExtraTc = slot.unitId === 83 && slot.buildingId === 109;
        if (isExtraTc && slot.slot === 0) continue;
        if (filter === 'tc_only' && !isExtraTc) continue;
        if (filter === 'non_tc' && isExtraTc) continue;
        if (!slotUnlocked(slot)) continue;
        if ((input.built.get(slot.buildingId) ?? 0) <= slot.slot) continue;
        if (input.at + EPS < slotReadyAt(slot) || openBatch(slot) || input.busy(slot.buildingId, slot.slot)) continue;
        if (input.queued(slot.buildingId, slot.unitId) || input.paying(slot.unitId)) continue;
        const seconds = input.start(slot.unitId, slot.buildingId, slot.slot);
        if (seconds !== null)
          slot.batches.push({ unitId: slot.unitId, buildingId: slot.buildingId, slot: slot.slot, startedAt: r1(input.at), doneAt: null, source: 'steady' });
      }
    },
    steadyWindowFinished(at: number) {
      if (custom.horizonSec !== undefined) return at >= custom.horizonSec - EPS;
      if (!desired.length) return true;
      if (steadyStartAt === null) return false;
      let allDone = true;
      let anyLocked = false;
      let latestReady = steadyStartAt;
      let latestBaseReady = steadyStartAt;
      for (let i = 0; i < desired.length; i++) {
        const slot = desired[i]!;
        const baseReady = baseSlotReadyAt(slot);
        if (baseReady > latestBaseReady) latestBaseReady = baseReady;
        if (!slotUnlocked(slot)) {
          allDone = false;
          anyLocked = true;
          continue;
        }
        if (slot.readyDoneCount < 3) allDone = false;
        const ready = slotReadyAt(slot);
        if (ready > latestReady) latestReady = ready;
      }
      if (allDone) return true;
      if (anyLocked) return at >= Math.max(steadyStartAt, latestBaseReady) + Math.max(240, 4 * maxCycleSec + 120);
      return at >= latestReady + Math.max(180, 4 * maxCycleSec + 60);
    },
    noteMetrics(idle: IdleMetric[], anomalies: AnomalyMetric[]) {
      const targetAt = targetAgeReachedAt ?? Number.POSITIVE_INFINITY;
      preTargetAgePopBlockSec = anomalies
        .filter((a) => a.type === 'pop_block' && a.from < targetAt)
        .reduce((s, a) => s + Math.max(0, a.waitSec ?? a.to - a.from), 0);
      const darkEnd = feudalReachAt ?? targetAt;
      darkMaxSingleTcIdleSec = idle.filter((x) => x.from < darkEnd).reduce((s, x) => Math.max(s, x.to - x.from), 0);
    },
    naturalFoodState: food.naturalFoodState,
    farmState: food.farmState,
    finish(at: number, steadyObserverVils: number, landingVillagers: Record<Res, number>): CustomTimelineTrace {
      return {
        buildingEvents,
        productionBatches: desired.flatMap((slot) => slot.batches),
        slotVerifications: desired.map(verification),
        farms: food.farmTrace(),
        naturalFood: food.naturalFoodTrace(),
        activeTcCount: Math.max(1, completionTimes.get(109)?.length ?? 1),
        preTargetAgePopBlockSec: r1(preTargetAgePopBlockSec),
        darkMaxSingleTcIdleSec: r1(darkMaxSingleTcIdleSec),
        steadyObserverVils,
        observationEndAt: r1(at),
        landingVillagers,
        ...(ftConfig || transitionBatches.length ? { transitionBatches } : {}),
        ...(techDoneAt.size ? { techDoneAt: Object.fromEntries(techDoneAt) } : {}),
      };
    },
  };
}
