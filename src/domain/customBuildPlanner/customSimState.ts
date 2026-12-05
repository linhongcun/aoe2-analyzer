// buildSim 自定义模式运行时；游戏数值全部由 CustomSimOptions 传入。
import type { Task } from '../buildOrder';
import type { Stock } from '../buildSim';
import type { BuildingWorkEvent, CustomSimOptions, CustomTimelineTrace, ProductionBatch, SlotVerification } from './types';

type Alloc = Record<Task, number>;
type BuiltMap = ReadonlyMap<number, number>;
type FoodKind = 'sheep' | 'boar' | 'berries' | 'deer';

type Pool = {
  total: number;
  remaining: number;
  drawnGross: number;
  gathered: number;
  unitFood: number;
  decayedUnitFood: number;
  count: number;
  depletedAt: number | null;
};
type FarmPlot = { remainingFood: number; capacity: number; active: boolean; reseedLeft: number };
type LockedMeta = { total: number; origins: Partial<Record<Task, number>>; startedAt: number; villagerSeconds: number; building: number };
interface DesiredSlot {
  unitId: number;
  buildingId: number;
  slot: number;
  trainSeconds: number;
  batches: ProductionBatch[];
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

const eps = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;

function makePool(count: number, unitFood: number, decay: number): Pool {
  const decayedUnitFood = unitFood * Math.max(0, 1 - decay);
  const total = count * decayedUnitFood;
  return { total, remaining: total, drawnGross: 0, gathered: 0, unitFood, decayedUnitFood, count, depletedAt: null };
}

function takeFrom(alloc: Alloc, task: Task, want: number): number {
  const n = Math.max(0, Math.min(want, alloc[task]));
  alloc[task] -= n;
  return n;
}

export function createCustomSimRuntime(custom: CustomSimOptions) {
  const pools: Record<FoodKind, Pool> = {
    sheep: makePool(custom.naturalFood.sheep, custom.naturalFood.animalFood.sheep, custom.naturalFood.decay.sheep),
    boar: makePool(custom.naturalFood.boar, custom.naturalFood.animalFood.boar, custom.naturalFood.decay.boar),
    berries: makePool(custom.naturalFood.berries, custom.naturalFood.forageBushFood, custom.naturalFood.decay.berries),
    deer: makePool(custom.naturalFood.deerCount, custom.naturalFood.animalFood.deer, custom.naturalFood.decay.deer),
  };
  const completedTechs = new Set<number>(custom.initialCompletedTechs ?? []);
  const farmPlots: FarmPlot[] = [];
  const locked = new WeakMap<object, LockedMeta>();
  const lockedList = new Set<object>();
  const paidBuilds = new WeakMap<object, PaidBuild>();
  const buildingEvents: BuildingWorkEvent[] = [];
  const completionTimes = new Map<number, number[]>([[109, [0]]]);
  const desired: DesiredSlot[] = custom.steadyProduction.flatMap((line) =>
    Array.from({ length: line.count }, (_, slot) => ({ unitId: line.unitId, buildingId: line.buildingId, slot, trainSeconds: line.trainSeconds, batches: [] })),
  );
  const buildingPop = custom.buildingPop;
  let steadyStartAt: number | null = null;
  let firstFarmPaidAt: number | null = null;
  let firstFarmCompletedAt: number | null = null;
  let reseedCount = 0;
  let fallowVillagerSeconds = 0;
  let preTargetAgePopBlockSec = 0;
  let darkMaxSingleTcIdleSec = 0;
  let feudalReachAt: number | null = null;
  let targetAgeReachedAt: number | null = null;
  const observerPlan = custom.steadyObserverAllocation;
  const observerTasks = observerPlan
    ? (['food', 'wood', 'gold', 'stone'] as const).flatMap((res) =>
        Array.from({ length: Math.max(0, Math.round(observerPlan[res] ?? 0)) }, () => (res === 'food' ? 'farm' : res) as Task),
      )
    : [];
  let observerCursor = 0;

  const farmCapacity = () => {
    let capacity = custom.farm.baseCapacity;
    for (const [id, add] of Object.entries(custom.farm.techAdds)) if (completedTechs.has(Number(id))) capacity += add * custom.farm.upgradeMultiplier;
    return Number.isFinite(capacity) ? capacity : custom.farm.baseCapacity;
  };

  const boarUnlocked = (born: number) => (born >= 8 ? Math.min(pools.boar.count, 1 + Math.floor((born - 8) / 3)) : 0);
  const deerUnlocked = (born: number) => (born >= 10 ? Math.min(pools.deer.count, 1 + Math.floor((born - 10) / 2)) : 0);
  const berriesUnlocked = (built: BuiltMap) => [68, 1734, 2556].some((id) => (built.get(id) ?? 0) > 0);

  function drawPool(kind: FoodKind, wantGross: number, yieldMul: number, unlockedCount: number, at: number): number {
    const pool = pools[kind];
    if (wantGross <= 0 || pool.remaining <= eps || unlockedCount <= 0) return 0;
    const unlockedCap = unlockedCount * pool.decayedUnitFood;
    const reachable = Math.max(0, Math.min(pool.remaining, unlockedCap - pool.drawnGross));
    const drawn = Math.min(wantGross, reachable);
    if (drawn <= eps) return 0;
    pool.remaining = Math.max(0, pool.remaining - drawn);
    pool.drawnGross += drawn;
    const actual = drawn * yieldMul;
    pool.gathered += actual;
    if (pool.remaining <= eps && pool.depletedAt === null) pool.depletedAt = r1(at);
    return actual;
  }

  function naturalFood(task: Task, gained: number, yieldMul: number, born: number, built: BuiltMap, at: number): number {
    if (gained <= 0) return 0;
    const wantGross = gained / Math.max(yieldMul, eps);
    if (task === 'berries') return berriesUnlocked(built) ? drawPool('berries', wantGross, yieldMul, pools.berries.count, at) : 0;
    if (task === 'sheep') return drawPool('sheep', wantGross, yieldMul, pools.sheep.count, at);
    if (task === 'boar') return drawPool('boar', wantGross, yieldMul, boarUnlocked(born), at);
    if (task === 'deer') return drawPool('deer', wantGross, yieldMul, deerUnlocked(born), at);
    if (task !== 'hunt') return gained;
    let left = wantGross;
    let actual = drawPool('sheep', left, yieldMul, pools.sheep.count, at);
    left = Math.max(0, left - actual / Math.max(yieldMul, eps));
    if (left > eps) {
      const more = drawPool('boar', left, yieldMul, boarUnlocked(born), at);
      actual += more;
      left = Math.max(0, left - more / Math.max(yieldMul, eps));
    }
    if (left > eps) actual += drawPool('deer', left, yieldMul, deerUnlocked(born), at);
    return actual;
  }

  function tickFarms(allocFarm: number, woodCost: number, stock: Stock, tick: number) {
    for (const plot of farmPlots) {
      if (plot.reseedLeft > 0) {
        plot.reseedLeft = Math.max(0, plot.reseedLeft - tick);
        if (plot.reseedLeft <= eps) {
          plot.capacity = farmCapacity();
          plot.remainingFood = plot.capacity;
          plot.active = true;
          reseedCount++;
        }
      }
    }
    const activeCount = farmPlots.filter((p) => p.active).length;
    const waiting = farmPlots.filter((p) => !p.active && p.reseedLeft <= 0);
    if (!waiting.length || allocFarm <= activeCount) return;
    const missing = allocFarm - activeCount;
    if (stock.wood + eps >= woodCost) {
      stock.wood -= woodCost;
      waiting[0]!.reseedLeft = custom.farm.buildTime;
    } else fallowVillagerSeconds += missing * tick;
  }

  function collectFarm(count: number, ratePerSec: number, tick: number): number {
    const ready = farmPlots.filter((p) => p.active && p.remainingFood > eps);
    const workers = Math.min(count, ready.length);
    if (workers <= 0) return 0;
    const potential = workers * ratePerSec * tick;
    const share = potential / workers;
    let actual = 0;
    for (const plot of ready.slice(0, workers)) {
      const drawn = Math.min(plot.remainingFood, share);
      plot.remainingFood -= drawn;
      actual += drawn;
      if (plot.remainingFood <= eps) {
        plot.remainingFood = 0;
        plot.active = false;
      }
    }
    return actual;
  }

  const builderPlanFor = (building: number) => custom.builderPlans.find((x) => x.buildingId === building);
  const completionAt = (building: number, slot: number) => completionTimes.get(building)?.[slot];
  const slotReadyAt = (slot: DesiredSlot) => Math.max(steadyStartAt ?? 0, completionAt(slot.buildingId, slot.slot) ?? steadyStartAt ?? 0);
  const openBatch = (slot: DesiredSlot) => slot.batches.find((b) => b.doneAt === null);
  const doneBatches = (slot: DesiredSlot) => slot.batches.filter((b): b is ProductionBatch & { doneAt: number } => b.doneAt !== null);

  function verification(slot: DesiredSlot): SlotVerification {
    const readyAt = slotReadyAt(slot);
    const done = doneBatches(slot)
      .filter((b) => b.startedAt + eps >= readyAt)
      .sort((a, b) => a.doneAt - b.doneAt);
    let maxGap = 0;
    let steadyGap = 0;
    if (done.length) {
      maxGap = Math.max(0, done[0]!.startedAt - readyAt);
      for (let i = 1; i < done.length; i++) {
        const gap = done[i]!.startedAt - done[i - 1]!.doneAt;
        maxGap = Math.max(maxGap, gap);
        steadyGap = Math.max(steadyGap, gap);
      }
    }
    return {
      unitId: slot.unitId,
      buildingId: slot.buildingId,
      slot: slot.slot,
      slotReadyAt: r1(readyAt),
      batches: done.length,
      maxGapSec: r1(maxGap),
      continuous: done.length >= 3 && steadyGap <= 2 + 1e-9,
    };
  }

  function noteBuildingDone(building: number, at: number) {
    const list = completionTimes.get(building) ?? [];
    list.push(at);
    completionTimes.set(building, list);
    if (building === 50) {
      const capacity = farmCapacity();
      farmPlots.push({ remainingFood: capacity, capacity, active: true, reseedLeft: 0 });
      firstFarmCompletedAt ??= r1(at);
    }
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
    onResearchComplete(id: number) {
      completedTechs.add(id);
    },
    lockedBuilderCount() {
      let n = 0;
      for (const item of lockedList) n += locked.get(item)?.total ?? 0;
      return n;
    },
    noteBuildPaid(building: number, at: number, pending?: object) {
      if (pending) paidBuilds.set(pending, { building, at });
      if (building === 50) firstFarmPaidAt ??= r1(at);
    },
    startBuild(input: { pending: object; building: number; count: number; bt: number; alloc: Alloc; at: number }): Record<string, unknown>[] | null {
      const plan = builderPlanFor(input.building);
      if (!plan) return null;
      const out: Record<string, unknown>[] = [];
      for (let i = 0; i < input.count; i++) {
        const origins: Partial<Record<Task, number>> = {};
        let need = Math.max(1, plan.builders);
        for (const task of plan.fromPriority) {
          if (need <= 0) break;
          const n = takeFrom(input.alloc, task, need);
          if (n) origins[task] = (origins[task] ?? 0) + n;
          need -= n;
        }
        for (const task of ['stone', 'wood', 'gold', 'farm', 'berries', 'hunt', 'sheep', 'boar', 'deer', 'build'] as Task[]) {
          if (need <= 0) break;
          if (plan.fromPriority.includes(task)) continue;
          const n = takeFrom(input.alloc, task, need);
          if (n) origins[task] = (origins[task] ?? 0) + n;
          need -= n;
        }
        const total = Object.values(origins).reduce((s, n) => s + n, 0);
        if (total <= 0) return null;
        const construction = { building: input.building, progress: 0, bt: input.bt, step: 0, p: input.pending };
        locked.set(construction, { total, origins, startedAt: input.at, villagerSeconds: 0, building: input.building });
        lockedList.add(construction);
        out.push(construction);
      }
      return out;
    },
    isLockedConstruction(construction: object) {
      return locked.has(construction);
    },
    progressLocked(construction: object, tick: number, builderMultiplier: number) {
      const meta = locked.get(construction);
      const c = construction as { progress: number; bt: number };
      if (!meta) return;
      c.progress += c.bt > 0 ? (tick * (meta.total + 2) * builderMultiplier) / (3 * c.bt) : 1;
      meta.villagerSeconds += meta.total * tick;
    },
    completeConstruction(construction: object, at: number, alloc: Alloc) {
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
      } else if (c.building > 0 && paid) {
        buildingEvents.push({ building: c.building, startedAt: r1(paid.at), doneAt: r1(at), builders: 1, villagerSeconds: 0, returned: {} });
      }
    },
    extraPopulation(building: number) {
      return buildingPop[building] ?? 0;
    },
    collectPrimary(input: {
      task: Task;
      count: number;
      ratePerSec: number;
      tick: number;
      yieldMul: number;
      born: number;
      built: BuiltMap;
      stock: Stock;
      farmWoodCost: number;
      at: number;
    }): number {
      const gained = input.count * input.ratePerSec * input.tick;
      if (input.task === 'farm') {
        tickFarms(input.count, input.farmWoodCost, input.stock, input.tick);
        return collectFarm(input.count, input.ratePerSec, input.tick);
      }
      if (!['sheep', 'boar', 'deer', 'hunt', 'berries'].includes(input.task)) return gained;
      return naturalFood(input.task, gained, input.yieldMul, input.born, input.built, input.at);
    },
    noteAgeReached(age: number, at: number) {
      if (age === 2) feudalReachAt = r1(at);
      if (age === custom.targetAge) {
        targetAgeReachedAt = r1(at);
        steadyStartAt ??= r1(at);
      }
    },
    observerTask() {
      if (!observerTasks.length) return null;
      return observerTasks[observerCursor++ % observerTasks.length] ?? null;
    },
    shouldKeepTcVillagers() {
      return steadyStartAt !== null && desired.some((slot) => slot.unitId === 83 && slot.buildingId === 109);
    },
    isSteadyObserving() {
      return steadyStartAt !== null;
    },
    autoHouseMargin(houseBuildTime: number) {
      const popPerMinute = custom.steadyProduction.reduce((s, line) => s + line.popPerMinute, 0);
      return Math.max(2, Math.ceil(popPerMinute * (houseBuildTime / 60)) + 1);
    },
    slotStarted(building: number, slotIndex: number, unit: number, at: number, source: 'explicit' | 'steady') {
      const slot = desired.find((x) => x.buildingId === building && x.slot === slotIndex && x.unitId === unit);
      if (!slot || openBatch(slot)) return;
      slot.batches.push({ unitId: unit, buildingId: building, slot: slotIndex, startedAt: r1(at), doneAt: null, source });
    },
    slotFinished(building: number, slotIndex: number, unit: number, at: number) {
      const slot = desired.find((x) => x.buildingId === building && x.slot === slotIndex && x.unitId === unit);
      const batch = slot ? openBatch(slot) : undefined;
      if (batch) batch.doneAt = r1(at);
    },
    fillSteadySlots(input: {
      at: number;
      built: BuiltMap;
      busy: (building: number, slot: number) => boolean;
      queued: (building: number, unit: number) => boolean;
      paying: (unit: number) => boolean;
      start: (unit: number, building: number, slot: number) => number | null;
    }) {
      if (steadyStartAt === null) return;
      for (const slot of desired) {
        if (slot.unitId === 83 && slot.buildingId === 109 && slot.slot === 0) continue;
        if ((input.built.get(slot.buildingId) ?? 0) <= slot.slot) continue;
        if (input.at + eps < slotReadyAt(slot) || openBatch(slot) || input.busy(slot.buildingId, slot.slot)) continue;
        if (input.queued(slot.buildingId, slot.unitId) || input.paying(slot.unitId)) continue;
        const seconds = input.start(slot.unitId, slot.buildingId, slot.slot);
        if (seconds !== null)
          slot.batches.push({ unitId: slot.unitId, buildingId: slot.buildingId, slot: slot.slot, startedAt: r1(input.at), doneAt: null, source: 'steady' });
      }
    },
    slotVerifications(): SlotVerification[] {
      return desired.map(verification);
    },
    steadyWindowFinished(at: number) {
      if (!desired.length) return true;
      const vers = desired.map(verification);
      if (vers.every((v) => v.batches >= 3)) return true;
      const latestReady = Math.max(...desired.map((slot) => slotReadyAt(slot)));
      const maxCycle = Math.max(...desired.map((slot) => slot.trainSeconds), 1);
      return at >= latestReady + Math.max(180, 4 * maxCycle + 60);
    },
    noteMetrics(idle: IdleMetric[], anomalies: AnomalyMetric[]) {
      const targetAt = targetAgeReachedAt ?? Number.POSITIVE_INFINITY;
      preTargetAgePopBlockSec = anomalies
        .filter((a) => a.type === 'pop_block' && a.from < targetAt)
        .reduce((s, a) => s + Math.max(0, a.waitSec ?? a.to - a.from), 0);
      const darkEnd = feudalReachAt ?? targetAt;
      darkMaxSingleTcIdleSec = idle.filter((x) => x.from < darkEnd).reduce((s, x) => Math.max(s, x.to - x.from), 0);
    },
    naturalFoodState() {
      return pools;
    },
    farmState() {
      return { plots: farmPlots, reseedCount, fallowVillagerSeconds, firstFarmPaidAt, firstFarmCompletedAt };
    },
    finish(at: number, steadyObserverVils: number): CustomTimelineTrace {
      const poolTrace = (pool: Pool) => ({
        remaining: Math.max(0, Math.round(pool.remaining * 1000) / 1000),
        depletedAt: pool.depletedAt,
        gathered: Math.round(pool.gathered * 1000) / 1000,
      });
      return {
        buildingEvents,
        productionBatches: desired.flatMap((slot) => slot.batches),
        slotVerifications: desired.map(verification),
        farms: {
          built: farmPlots.length,
          reseedCount,
          fallowVillagerSeconds: r1(fallowVillagerSeconds),
          activeAtEnd: farmPlots.filter((p) => p.active).length,
          firstPaidAt: firstFarmPaidAt,
          firstCompletedAt: firstFarmCompletedAt,
        },
        naturalFood: { sheep: poolTrace(pools.sheep), boar: poolTrace(pools.boar), berries: poolTrace(pools.berries), deer: poolTrace(pools.deer) },
        activeTcCount: Math.max(1, completionTimes.get(109)?.length ?? 1),
        preTargetAgePopBlockSec: r1(preTargetAgePopBlockSec),
        darkMaxSingleTcIdleSec: r1(darkMaxSingleTcIdleSec),
        steadyObserverVils,
        observationEndAt: r1(at),
      };
    },
  };
}
