/**
 * 开局模拟器确定性村民在途状态机与离散搬运交仓池（issue 1869 / issue 1954）。
 * 纯领域模块：基础类型下沉至 buildSimWorkerTypes.ts 彻底消除静态环，热循环无骚扰时零分支。
 */
import type { Task } from './buildOrder';
import type { Stock } from './buildSim';
import { OPENING_SHEEP_SEARCH_TILES, TASK_ZONE, transferDistanceTiles, zoneDistanceTiles, type SiteDistances } from './buildSimPhysics';
import {
  clampGoldWalkToDropWorkers, depositWorkerBag, isHarassmentLockedPhase, isHarassmentProtectedWorker, isShelteringPhase, setWorkerPhase,
  stepHarassmentWorkerTick, sumPoolCarriedByRes, tickRedirectedWalkToDrop, TRANSFER_PHASE_PRIORITY,
  transferRelocateGoldWorker, walkOrGather, walkWorkerFromGoldToNewTask as walkGoldWorkerToNewTask,
  type HarassmentWorkerTickContext,
} from './buildSimWorkerHarassment';
import { advanceFishingShips, createWorkerEventScheduler, type ScheduledWorker, type WorkerEventSchedulerSnapshot } from './buildSimWorkerHeap';
import {
  clearWorkerMuleRelocate, isCampOrFarmSlotTaskIdx, pauseWoodZoneForMuleRelocateInPool, resetWorkerCampSlot,
  resumeWoodZoneFromMuleRelocateInPool, syncCampTaskSlotsForPool, syncFarmRingSlotsForPool,
  type WorkerPoolCampSlotProvider,
} from './buildSimWorkerSlots';
import {
  TASK_INDEX, TASK_RES, WORKER_TASK_COUNT, WORKER_TASKS, WorkerPhase,
  type DepositCallback, type FishingShipAgent, type FishingShipPhysics, type NonHarassmentDiscardCallback,
  type TaskPhysicsEntry, type WorkerAgent, type WorkerFoodDraw,
} from './buildSimWorkerTypes';

export { WORKER_TASKS, WORKER_TASK_COUNT, TASK_INDEX, TASK_RES, WorkerPhase };
export type { WorkerAgent, FishingShipAgent, TaskPhysicsEntry, WorkerFoodDraw, FishingShipPhysics, DepositCallback, NonHarassmentDiscardCallback, WorkerPoolCampSlotProvider };

const { build: BUILD_IDX, sheep: SHEEP_IDX, hunt: HUNT_IDX, berries: BERRIES_IDX, farm: FARM_IDX, fish: FISH_IDX, wood: WOOD_IDX, gold: GOLD_IDX, stone: STONE_IDX } = TASK_INDEX;
const CAMP_TASK_IDXS = [BERRIES_IDX, WOOD_IDX, GOLD_IDX, STONE_IDX] as const;
const ALL_CAMP_SLOT_MASK = (1 << BERRIES_IDX) | (1 << WOOD_IDX) | (1 << GOLD_IDX) | (1 << STONE_IDX) | (1 << FARM_IDX);
const isExpandableTaskIdx = (ti: number): boolean => ti === WOOD_IDX || ti === GOLD_IDX || ti === STONE_IDX;
const FORCE_DROP_ORDER = [TASK_INDEX.sheep, TASK_INDEX.hunt, TASK_INDEX.boar, TASK_INDEX.deer, TASK_INDEX.farm] as const;
const FORCE_DROP_SET = new Set<number>(FORCE_DROP_ORDER);
const LURE_BOAR_ORDER = [TASK_INDEX.boar, TASK_INDEX.hunt, TASK_INDEX.sheep, TASK_INDEX.deer] as const;
const EPS = 1e-9;

export interface WorkerPoolTickHarassmentCtx {
  readonly speed: number;
  readonly outsideThirdGoldActive: boolean;
  readonly secondaryGoldPendingArrival: boolean;
  readonly stepCtx: HarassmentWorkerTickContext;
}

export interface WorkerPoolSnapshot {
  readonly workers: ScheduledWorker[];
  readonly ships: FishingShipAgent[];
  readonly lockedEntries: readonly (readonly [number, readonly ScheduledWorker[]])[];
  readonly borrowedIdx: readonly (readonly [number, number])[];
  readonly activeDistances: SiteDistances;
  readonly secondaryGoldTiles: number | null;
  readonly nextWorkerId: number;
  readonly cacheDirty: boolean;
  readonly slotDirtyMask: number;
  readonly fillRate: Float64Array;
  readonly carryCap: Float64Array;
  readonly dropSec: Float64Array;
  readonly directDep: Uint8Array;
  readonly canDep: Uint8Array;
  readonly sched: WorkerEventSchedulerSnapshot;
}

export function createWorkerPool(
  alloc: Record<Task, number>,
  siteDistances: Readonly<SiteDistances>,
  baseOpeningSpeed: number,
  onNonHarassmentDiscard?: NonHarassmentDiscardCallback,
  campSlots?: WorkerPoolCampSlotProvider,
) {
  const workers: ScheduledWorker[] = [];
  const ships: FishingShipAgent[] = [];
  const lockedByConstruction = new Map<object, ScheduledWorker[]>();
  const openingSheepReadyAt = baseOpeningSpeed > EPS ? OPENING_SHEEP_SEARCH_TILES / baseOpeningSpeed : 0;
  const activeDistances: SiteDistances = { ...siteDistances };
  let secondaryGoldTiles: number | null = null, nextWorkerId = 1, cacheDirty = true, slotDirtyMask = ALL_CAMP_SLOT_MASK;

  const fillRate = new Float64Array(WORKER_TASK_COUNT);
  const carryCap = new Float64Array(WORKER_TASK_COUNT);
  const dropSec = new Float64Array(WORKER_TASK_COUNT);
  const directDep = new Uint8Array(WORKER_TASK_COUNT);
  const canDep = new Uint8Array(WORKER_TASK_COUNT).fill(1);
  const sched = createWorkerEventScheduler(workers, fillRate, carryCap, dropSec, directDep, canDep);

  const markCampSlotsDirty = (task?: Task) => {
    if (task === undefined) { slotDirtyMask |= ALL_CAMP_SLOT_MASK; return; }
    const ti = TASK_INDEX[task];
    if (isCampOrFarmSlotTaskIdx(ti)) slotDirtyMask |= 1 << ti;
  };
  const syncSlotForTaskIdx = (ti: number) => {
    slotDirtyMask &= ~(1 << ti);
    if (!campSlots) return;
    if (ti === FARM_IDX) syncFarmRingSlotsForPool(workers, campSlots, sched);
    else syncCampTaskSlotsForPool(workers, ti, campSlots, sched);
  };
  const ensureCampSlotsSynced = (task?: Task) => {
    if (!campSlots) return;
    if (cacheDirty && campSlots.ensurePhysicsCache) campSlots.ensurePhysicsCache();
    if (task !== undefined) {
      const ti = TASK_INDEX[task];
      if (isCampOrFarmSlotTaskIdx(ti) && (slotDirtyMask & (1 << ti)) !== 0) syncSlotForTaskIdx(ti);
      return;
    }
    if (slotDirtyMask === 0) return;
    for (let i = 0; i < CAMP_TASK_IDXS.length; i++) {
      const ti = CAMP_TASK_IDXS[i]!;
      if ((slotDirtyMask & (1 << ti)) !== 0) syncSlotForTaskIdx(ti);
    }
    if ((slotDirtyMask & (1 << FARM_IDX)) !== 0) syncSlotForTaskIdx(FARM_IDX);
  };
  const workerDropSec = (w: WorkerAgent, ti: number) => ((w.dropSecOverride ?? -1) >= 0 ? w.dropSecOverride! : dropSec[ti]!);
  const workerFillRate = (w: WorkerAgent, ti: number) => (w.fillRateOverride !== undefined ? w.fillRateOverride : fillRate[ti]!);

  const setSecondaryGoldDistance = (tiles: number | null) => {
    secondaryGoldTiles = tiles;
    activeDistances.gold = tiles === null ? siteDistances.gold : tiles;
    slotDirtyMask |= 1 << GOLD_IDX;
  };
  const discardBag = (w: WorkerAgent) => {
    if (w.carried > EPS) { const r = TASK_RES[w.carryTaskIdx]; if (r) onNonHarassmentDiscard?.(r, w.carried); }
    w.carried = 0;
    w.insideGoldCarried = 0;
  };
  const depositWorkerNow = (w: WorkerAgent, onDeposit: DepositCallback, outsideThirdGoldActive: boolean): number => {
    sched.flushWorker(w as ScheduledWorker);
    const amount = w.carried;
    if (!(amount > EPS)) return 0;
    w.carried = 0;
    const deposited = depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
    sched.scheduleIfReady(w as ScheduledWorker);
    return deposited;
  };
  const ensureCache = (compute: (task: Task) => TaskPhysicsEntry) => {
    if (!cacheDirty) return;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      const e = ti === BUILD_IDX ? { fillRate: 0, carryCap: 0, dropSec: 0, directDeposit: false, canDeposit: true } : compute(WORKER_TASKS[ti]!);
      fillRate[ti] = e.fillRate; carryCap[ti] = e.carryCap; dropSec[ti] = e.dropSec; directDep[ti] = e.directDeposit ? 1 : 0; canDep[ti] = e.canDeposit === false ? 0 : 1;
    }
    cacheDirty = false;
    slotDirtyMask |= ALL_CAMP_SLOT_MASK;
    sched.syncCapCache();
  };
  const applyOpeningSheepGuard = (w: WorkerAgent, ti: number, t: number) => {
    if ((ti === SHEEP_IDX || ti === HUNT_IDX) && t < openingSheepReadyAt - EPS) {
      const remain = openingSheepReadyAt - t;
      if (remain > w.walkLeft) setWorkerPhase(w, WorkerPhase.WalkToSite, remain);
    }
  };
  const assignZoneArrival = (w: WorkerAgent, task: Task, t: number, speed: number) => {
    const zone = TASK_ZONE[task], ti = TASK_INDEX[task];
    walkOrGather(w, zone === 'tc' ? 0 : zoneDistanceTiles(zone, activeDistances), speed, () => applyOpeningSheepGuard(w, ti, t));
  };
  const dropFarmPlot = (id: number, fn?: (workerId: number) => void) => { if (fn) (fn(id), sched.markDirty()); };
  const byTransferOrder = (a: ScheduledWorker, b: ScheduledWorker) =>
    TRANSFER_PHASE_PRIORITY[a.phase] - TRANSFER_PHASE_PRIORITY[b.phase] || a.carried - b.carried || a.id - b.id;
  const activeByTask = (ti: number) => workers.filter((w) => !w.borrowed && w.taskIdx === ti);
  const pickUnprotected = (ti: number, skipLure: boolean, preferOuterRank = false, preferCampId?: number): ScheduledWorker | null => {
    let chosen: ScheduledWorker | null = null;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (w.borrowed || w.taskIdx !== ti || isHarassmentProtectedWorker(w) || (skipLure && w.phase === WorkerPhase.LureBoar)) continue;
      if (preferCampId !== undefined && w.campId !== preferCampId) continue;
      if (!chosen) { chosen = w; continue; }
      if (preferOuterRank && (isExpandableTaskIdx(ti) || ti === FARM_IDX)) {
        const wr = ti === FARM_IDX ? (w.farmRing ?? -1) : (w.campSlotRank ?? -1);
        const cr = ti === FARM_IDX ? (chosen.farmRing ?? -1) : (chosen.campSlotRank ?? -1);
        if (wr > cr || (wr === cr && (w.carried < chosen.carried || (w.carried === chosen.carried && w.id < chosen.id)))) chosen = w;
      } else if (skipLure ? w.carried < chosen.carried || (w.carried === chosen.carried && w.id < chosen.id) : w.id < chosen.id) {
        chosen = w;
      }
    }
    return chosen;
  };
  const countAvailableForLock = (task: Task): number => {
    const ti = TASK_INDEX[task];
    let n = 0;
    for (let i = 0; i < workers.length; i++) if (!workers[i]!.borrowed && workers[i]!.taskIdx === ti && !isHarassmentProtectedWorker(workers[i]!)) n++;
    return n;
  };
  const largestBorrowableNonBuildTask = (): number => {
    let bestCount = 0, bestIdx = -1;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      if (ti === BUILD_IDX) continue;
      const avail = countAvailableForLock(WORKER_TASKS[ti]!);
      if (avail > bestCount) { bestCount = avail; bestIdx = ti; }
    }
    return bestIdx;
  };

  const spawn = (task: Task, t: number, speed: number) => {
    const ti = TASK_INDEX[task];
    const w: ScheduledWorker = {
      id: nextWorkerId++, taskIdx: ti, phase: WorkerPhase.Gathering, walkLeft: 0, carried: 0, borrowed: false, walkTotal: 0,
      shelterUntil: 0, pendingShelterSec: 0, carryTaskIdx: ti, insideGoldCarried: 0,
      dropSecOverride: -1, campZoneIndex: -1, campSlotRank: -1, campId: -1, woodDepositCampId: 0, farmRing: -1,
      muleRelocateCampId: -1, muleRelocateUntil: 0,
      lastTick: sched.curTick, nextTick: 0, heapIdx: -1, inEager: false, resPool: -1, reserved: 0,
    };
    assignZoneArrival(w, task, t, speed);
    workers.push(w);
    alloc[task]++;
    if (isCampOrFarmSlotTaskIdx(ti)) slotDirtyMask |= 1 << ti;
    sched.scheduleIfReady(w);
  };

  const transfer = (fromPool: readonly Task[], toTask: Task, count: number, t: number, speed: number, releaseFarmPlot?: (workerId: number) => void) => {
    if (count <= 0) return;
    sched.flushAll();
    let left = count;
    const toIdx = TASK_INDEX[toTask], toZone = TASK_ZONE[toTask], toRes = TASK_RES[toIdx], toDirect = directDep[toIdx] === 1, toCap = carryCap[toIdx]!;
    for (let pi = 0; pi < fromPool.length && left > 0; pi++) {
      const fromTask = fromPool[pi]!, fromIdx = TASK_INDEX[fromTask];
      if (fromIdx === toIdx) continue;
      const cands = activeByTask(fromIdx);
      if (!cands.length) continue;
      if (cands.length > 1) cands.sort(byTransferOrder);
      const take = Math.min(left, cands.length);
      const dist = transferDistanceTiles(TASK_ZONE[fromTask], toZone, activeDistances);
      const sameRes = TASK_RES[fromIdx] !== null && TASK_RES[fromIdx] === toRes;
      for (let k = 0; k < take; k++) {
        const w = cands[k]!;
        const redirectedDrop = w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx;
        if (fromIdx === FARM_IDX && toIdx !== FARM_IDX) dropFarmPlot(w.id, releaseFarmPlot);
        alloc[fromTask]--;
        alloc[toTask]++;
        w.taskIdx = toIdx;
        resetWorkerCampSlot(w);
        if (w.phase === WorkerPhase.MuleRelocating) {
          clearWorkerMuleRelocate(w);
          setWorkerPhase(w, WorkerPhase.Gathering);
        }
        if (isCampOrFarmSlotTaskIdx(fromIdx)) slotDirtyMask |= 1 << fromIdx;
        if (isCampOrFarmSlotTaskIdx(toIdx)) slotDirtyMask |= 1 << toIdx;
        if (isShelteringPhase(w.phase) || w.phase === WorkerPhase.BuildSecondaryCamp || redirectedDrop) continue;
        if (w.phase === WorkerPhase.RelocateGold) { transferRelocateGoldWorker(w, toIdx, toZone, siteDistances, activeDistances, speed, t, applyOpeningSheepGuard); continue; }
        if (!sameRes || toDirect) discardBag(w);
        else if (toCap > 0 && w.carried > toCap) {
          if (toRes) onNonHarassmentDiscard?.(toRes, w.carried - toCap);
          w.carried = toCap;
          if (toIdx === GOLD_IDX) w.insideGoldCarried = Math.min(w.insideGoldCarried, toCap);
        }
        w.carryTaskIdx = toIdx;
        if (dist > EPS && speed > EPS) setWorkerPhase(w, WorkerPhase.WalkToSite, dist / speed);
        else if (w.phase !== WorkerPhase.LureBoar) {
          if (w.carried <= EPS) setWorkerPhase(w, WorkerPhase.Gathering);
          applyOpeningSheepGuard(w, toIdx, t);
        }
        sched.scheduleIfReady(w);
      }
      left -= take;
    }
  };

  const startLureBoar = (speed: number) => {
    if (!(speed > EPS)) return;
    sched.flushAll();
    let chosen: ScheduledWorker | null = null;
    for (let pi = 0; pi < LURE_BOAR_ORDER.length && !chosen; pi++) chosen = pickUnprotected(LURE_BOAR_ORDER[pi]!, true);
    if (!chosen) { const fb = largestBorrowableNonBuildTask(); if (fb >= 0) chosen = pickUnprotected(fb, true); }
    if (!chosen) return;
    discardBag(chosen);
    setWorkerPhase(chosen, WorkerPhase.LureBoar, (2 * activeDistances.boar) / speed, 0);
    sched.scheduleIfReady(chosen);
  };

  const borrow = (preferredTask: Task | undefined, releaseFarmPlot?: (workerId: number) => void, preferCampId?: number): WorkerAgent | null => {
    sched.flushAll();
    ensureCampSlotsSynced();
    let targetIdx = preferredTask && preferredTask !== 'build' && countAvailableForLock(preferredTask) > 0 ? TASK_INDEX[preferredTask] : largestBorrowableNonBuildTask();
    if (targetIdx < 0) return null;
    let chosen =
      (preferCampId !== undefined && targetIdx === WOOD_IDX
        ? pickUnprotected(targetIdx, true, true, preferCampId) ?? pickUnprotected(targetIdx, false, true, preferCampId)
        : null) ??
      pickUnprotected(targetIdx, true, true) ??
      pickUnprotected(targetIdx, false, true);
    if (!chosen) {
      targetIdx = largestBorrowableNonBuildTask();
      if (targetIdx < 0) return null;
      chosen = pickUnprotected(targetIdx, true, true) ?? pickUnprotected(targetIdx, false, true);
    }
    if (!chosen) return null;
    if (chosen.taskIdx === FARM_IDX) dropFarmPlot(chosen.id, releaseFarmPlot);
    chosen.borrowed = true;
    resetWorkerCampSlot(chosen);
    if (isCampOrFarmSlotTaskIdx(targetIdx)) slotDirtyMask |= 1 << targetIdx;
    sched.unschedule(chosen);
    discardBag(chosen);
    alloc[WORKER_TASKS[targetIdx]!]--;
    return chosen;
  };

  const releaseBorrowed = (w: WorkerAgent, t: number, speed = 0) => {
    w.borrowed = false;
    w.carryTaskIdx = w.taskIdx;
    w.insideGoldCarried = 0;
    walkOrGather(w, secondaryGoldTiles !== null && w.taskIdx === GOLD_IDX ? activeDistances.gold : 0, speed, () => applyOpeningSheepGuard(w, w.taskIdx, t));
    alloc[WORKER_TASKS[w.taskIdx]!]++;
    if (isCampOrFarmSlotTaskIdx(w.taskIdx)) slotDirtyMask |= 1 << w.taskIdx;
    sched.scheduleIfReady(w as ScheduledWorker);
  };

  const lockForConstruction = (construction: object, origins: Partial<Record<Task, number>>, releaseFarmPlot?: (workerId: number) => void) => {
    sched.flushAll();
    const locked: ScheduledWorker[] = [];
    for (const [taskKey, rawCount] of Object.entries(origins) as [Task, number][]) {
      const want = Math.max(0, Math.floor(rawCount));
      if (!want) continue;
      const cands = activeByTask(TASK_INDEX[taskKey]).filter((w) => !isHarassmentProtectedWorker(w));
      if (cands.length > 1) cands.sort(byTransferOrder);
      for (let k = 0; k < Math.min(want, cands.length); k++) {
        const w = cands[k]!;
        if (w.taskIdx === FARM_IDX) dropFarmPlot(w.id, releaseFarmPlot);
        resetWorkerCampSlot(w);
        if (isCampOrFarmSlotTaskIdx(w.taskIdx)) slotDirtyMask |= 1 << w.taskIdx;
        sched.unschedule(w);
        discardBag(w);
        const idx = workers.indexOf(w);
        if (idx >= 0) workers.splice(idx, 1);
        locked.push(w);
      }
    }
    lockedByConstruction.set(construction, locked);
  };

  const releaseLocked = (construction: object, returned: Partial<Record<Task, number>>, t: number, speed: number) => {
    const locked = lockedByConstruction.get(construction);
    if (!locked) return;
    lockedByConstruction.delete(construction);
    let cursor = 0;
    for (const [taskKey, rawCount] of Object.entries(returned) as [Task, number][]) {
      const count = Math.max(0, Math.floor(rawCount)), ti = TASK_INDEX[taskKey];
      for (let k = 0; k < count && cursor < locked.length; k++) {
        const w = locked[cursor++]!;
        w.taskIdx = w.carryTaskIdx = ti;
        w.carried = w.insideGoldCarried = 0;
        resetWorkerCampSlot(w);
        if (isCampOrFarmSlotTaskIdx(ti)) slotDirtyMask |= 1 << ti;
        assignZoneArrival(w, taskKey, t, speed);
        workers.push(w);
        sched.scheduleIfReady(w);
      }
    }
  };

  const isForceDroppable = (w: ScheduledWorker, targetIdx?: number) =>
    !w.borrowed && w.carried > EPS && w.carryTaskIdx === w.taskIdx && canDep[w.taskIdx] === 1 &&
    (targetIdx !== undefined ? w.taskIdx === targetIdx : FORCE_DROP_SET.has(w.taskIdx)) &&
    (w.phase === WorkerPhase.Gathering || w.phase === WorkerPhase.WalkToDrop);

  const tryForceDropFood = (cost: Stock, stock: Stock, foodDepositBonus: number, onDeposit: DepositCallback): boolean => {
    if (stock.wood + EPS < cost.wood || stock.gold + EPS < cost.gold || stock.stone + EPS < cost.stone) return false;
    if (stock.food + EPS >= cost.food) return true;
    const bonusMul = 1 + foodDepositBonus;
    if (stock.food + sched.estimateForceDropUpperFood(workers) * bonusMul + EPS < cost.food) return false;
    sched.flushFood();
    let availFood = 0;
    for (let i = 0; i < workers.length; i++) if (isForceDroppable(workers[i]!)) availFood += workers[i]!.carried * bonusMul;
    if (stock.food + availFood + EPS < cost.food) return false;
    for (let pi = 0; pi < FORCE_DROP_ORDER.length && stock.food + EPS < cost.food; pi++) {
      const targetIdx = FORCE_DROP_ORDER[pi]!;
      const cands = workers.filter((w) => isForceDroppable(w, targetIdx));
      if (cands.length > 1) cands.sort((a, b) => b.carried - a.carried || a.id - b.id);
      const task = WORKER_TASKS[targetIdx]!;
      for (let ci = 0; ci < cands.length && stock.food + EPS < cost.food; ci++) {
        const w = cands[ci]!, amount = w.carried;
        const dSec = workerDropSec(w, targetIdx);
        w.carried = 0;
        onDeposit(task, 'food', amount);
        w.walkLeft = w.phase === WorkerPhase.WalkToDrop ? w.walkLeft + dSec : 2 * dSec;
        w.phase = WorkerPhase.WalkBack;
        sched.scheduleIfReady(w);
      }
    }
    return stock.food + EPS >= cost.food;
  };

  const tickWorkers = (tick: number, onDeposit: DepositCallback, foodDraw?: WorkerFoodDraw, harassmentCtx?: WorkerPoolTickHarassmentCtx): boolean => {
    ensureCampSlotsSynced();
    if (harassmentCtx === undefined) return sched.tick(tick, onDeposit, foodDraw);
    sched.flushAll();
    sched.markDirty();
    const { outsideThirdGoldActive } = harassmentCtx;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (w.borrowed || w.phase === WorkerPhase.MuleRelocating) continue;
      if (w.phase >= WorkerPhase.RetreatToTc) { stepHarassmentWorkerTick(w, harassmentCtx.stepCtx); continue; }
      if (w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx) {
        tickRedirectedWalkToDrop(w, tick, harassmentCtx.speed, activeDistances, onDeposit, outsideThirdGoldActive);
        continue;
      }
      const ti = w.taskIdx, res = ti === BUILD_IDX ? null : TASK_RES[ti];
      if (!res) continue;
      if (w.phase === WorkerPhase.Gathering) {
        const task = WORKER_TASKS[ti]!, want = workerFillRate(w, ti) * tick;
        const cap = carryCap[ti]!, dSec = workerDropSec(w, ti);
        if (canDep[ti] === 0 && cap > EPS && w.carried >= cap - EPS) {
          w.carried = cap;
          if (ti === GOLD_IDX) w.insideGoldCarried = Math.min(w.insideGoldCarried, cap);
          continue;
        }
        if (directDep[ti] === 1 && canDep[ti] === 1) {
          const gained = foodDraw && ti === FARM_IDX ? foodDraw.drawFarm(w.id, want).gained : want;
          if (gained > EPS) onDeposit(task, res, gained);
          continue;
        }
        const drawn = foodDraw && res === 'food' && ti !== FISH_IDX ? (ti === FARM_IDX ? foodDraw.drawFarm(w.id, want) : foodDraw.drawNatural(task, want)) : null;
        const actual = drawn ? drawn.gained : want;
        w.carried += actual;
        if (ti === GOLD_IDX && !outsideThirdGoldActive) w.insideGoldCarried += actual;
        if (w.carried >= cap - EPS && cap > EPS) {
          const overflow = Math.max(0, w.carried - cap);
          w.carried = cap;
          if (ti === GOLD_IDX) w.insideGoldCarried = Math.min(w.insideGoldCarried, cap);
          if (canDep[ti] === 0) continue;
          if (ti === WOOD_IDX) w.woodDepositCampId = w.campId ?? -1;
          if (dSec <= EPS) {
            depositWorkerBag(w, cap, onDeposit, outsideThirdGoldActive);
            w.carried = overflow;
            if (ti === GOLD_IDX && !outsideThirdGoldActive) w.insideGoldCarried = overflow;
          } else { w.phase = WorkerPhase.WalkToDrop; w.walkLeft = dSec; }
        } else if (drawn?.depleted && w.carried > EPS && canDep[ti] === 1) {
          if (ti === WOOD_IDX) w.woodDepositCampId = w.campId ?? -1;
          if (dSec <= EPS) { const amt = w.carried; w.carried = 0; depositWorkerBag(w, amt, onDeposit, outsideThirdGoldActive); }
          else { w.phase = WorkerPhase.WalkToDrop; w.walkLeft = dSec; }
        }
      } else if ((w.walkLeft -= tick) <= EPS) {
        if (w.phase === WorkerPhase.WalkToDrop) {
          const amount = w.carried;
          w.carried = 0;
          if (amount > EPS) depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
          const dSec = workerDropSec(w, ti);
          w.phase = dSec <= EPS ? WorkerPhase.Gathering : WorkerPhase.WalkBack;
          w.walkLeft = dSec <= EPS ? 0 : dSec;
        } else {
          const wasWalkToSite = w.phase === WorkerPhase.WalkToSite;
          setWorkerPhase(w, WorkerPhase.Gathering);
          if (wasWalkToSite && ti === GOLD_IDX && harassmentCtx.secondaryGoldPendingArrival) harassmentCtx.stepCtx.onArrivedSecondaryGold(w, false);
        }
      }
    }
    return true;
  };

  return {
    get workers(): WorkerAgent[] { sched.flushAll(); return workers; },
    /** 只读观测底层工人数组（不触发 sched.flushAll，专供 timelineSeries 分桶统计，严禁调用方写改）。 */
    peekWorkers: (): readonly WorkerAgent[] => workers,
    activeFarmWorkerIds: (): number[] => {
      const out: number[] = [];
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (w.taskIdx === FARM_IDX && !w.borrowed && !isHarassmentLockedPhase(w.phase)) out.push(w.id);
      }
      return out;
    },
    ships,
    invalidateCache: () => { cacheDirty = true; slotDirtyMask |= ALL_CAMP_SLOT_MASK; },
    markCampSlotsDirty,
    ensureCampSlotsSynced,
    pauseWoodZoneForMuleRelocate: (campId: number, resumeAtSec: number): number => {
      ensureCampSlotsSynced('wood');
      return pauseWoodZoneForMuleRelocateInPool(workers, campId, resumeAtSec, sched);
    },
    resumeWoodZoneFromMuleRelocate: (campId: number): number => {
      const n = resumeWoodZoneFromMuleRelocateInPool(workers, campId, sched);
      slotDirtyMask |= 1 << WOOD_IDX;
      ensureCampSlotsSynced('wood');
      return n;
    },
    countZoneWorkers: (campId: number): number => {
      ensureCampSlotsSynced('wood');
      let n = 0;
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (!w.borrowed && w.taskIdx === WOOD_IDX && w.campId === campId && w.phase < WorkerPhase.RetreatToTc) n++;
      }
      return n;
    },
    countPausedMuleWorkers: (campId: number): number => {
      let n = 0;
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (!w.borrowed && w.phase === WorkerPhase.MuleRelocating && w.muleRelocateCampId === campId) n++;
      }
      return n;
    },
    markScheduleDirty: sched.markDirty,
    setSecondaryGoldDistance,
    depositWorkerNow,
    walkWorkerFromGoldToNewTask: (w: WorkerAgent, speed: number) => {
      sched.flushWorker(w as ScheduledWorker);
      walkGoldWorkerToNewTask(w, speed, activeDistances);
      sched.scheduleIfReady(w as ScheduledWorker);
    },
    clampGoldWalkToDrop: (maxDropSec: number) => {
      sched.flushAll();
      ensureCampSlotsSynced('gold');
      clampGoldWalkToDropWorkers(workers, maxDropSec);
      sched.markDirty();
    },
    countAvailableForLock,
    sumCarriedByRes: () => { sched.flushAll(); return sumPoolCarriedByRes(workers, ships); },
    ensureCache, spawn, transfer, startLureBoar, borrow, releaseBorrowed, lockForConstruction, releaseLocked, tryForceDropFood, tickWorkers,
    snapshot(constructions: readonly object[]): WorkerPoolSnapshot {
      const idxMap = new Map<ScheduledWorker, number>();
      const clonedWorkers = workers.map((w, i) => {
        idxMap.set(w, i);
        return { ...w };
      });
      const lockedEntries: [number, ScheduledWorker[]][] = [];
      for (let ci = 0; ci < constructions.length; ci++) {
        const list = lockedByConstruction.get(constructions[ci]!);
        if (list) lockedEntries.push([ci, list.map((w) => ({ ...w }))]);
      }
      const borrowedIdx: [number, number][] = [];
      for (let ci = 0; ci < constructions.length; ci++) {
        const b = (constructions[ci] as { borrowed?: WorkerAgent }).borrowed;
        if (b) {
          const wi = idxMap.get(b as ScheduledWorker);
          if (wi !== undefined) borrowedIdx.push([ci, wi]);
        }
      }
      return {
        workers: clonedWorkers,
        ships: ships.map((sh) => ({ ...sh })),
        lockedEntries,
        borrowedIdx,
        activeDistances: { ...activeDistances },
        secondaryGoldTiles,
        nextWorkerId,
        cacheDirty,
        slotDirtyMask,
        fillRate: new Float64Array(fillRate),
        carryCap: new Float64Array(carryCap),
        dropSec: new Float64Array(dropSec),
        directDep: new Uint8Array(directDep),
        canDep: new Uint8Array(canDep),
        sched: sched.snapshot((w) => idxMap.get(w)!),
      };
    },
    restore(s: WorkerPoolSnapshot, constructions: readonly { borrowed?: WorkerAgent }[], foodDraw: WorkerFoodDraw | undefined) {
      workers.length = 0;
      for (let i = 0; i < s.workers.length; i++) workers.push({ ...s.workers[i]! });
      ships.length = 0;
      for (let i = 0; i < s.ships.length; i++) ships.push({ ...s.ships[i]! });
      lockedByConstruction.clear();
      for (let i = 0; i < s.lockedEntries.length; i++) {
        const [ci, list] = s.lockedEntries[i]!;
        lockedByConstruction.set(constructions[ci]!, list.map((w: ScheduledWorker) => ({ ...w })));
      }
      for (let i = 0; i < s.borrowedIdx.length; i++) {
        const [ci, wi] = s.borrowedIdx[i]!;
        constructions[ci]!.borrowed = workers[wi]!;
      }
      Object.assign(activeDistances, s.activeDistances);
      secondaryGoldTiles = s.secondaryGoldTiles;
      nextWorkerId = s.nextWorkerId;
      cacheDirty = s.cacheDirty;
      slotDirtyMask = s.slotDirtyMask;
      fillRate.set(s.fillRate);
      carryCap.set(s.carryCap);
      dropSec.set(s.dropSec);
      directDep.set(s.directDep);
      canDep.set(s.canDep);
      sched.restore(s.sched, workers, foodDraw);
    },
    nextEventDelta: sched.nextEventDelta,
    advanceClock: sched.advanceClock,
    estimateForceDropJumpCap: (needFood: number, foodDepositBonus: number) => {
      const bonusMul = 1 + foodDepositBonus;
      if (bonusMul <= EPS) return 1e9;
      return sched.estimateForceDropJumpCap(workers, needFood / bonusMul);
    },
    addFishingShip: () => ships.push({ phase: WorkerPhase.Gathering, walkLeft: 0, carried: 0 }),
    tickFishingShips: (tick: number, sp: FishingShipPhysics, onDeposit: (amount: number) => void) => advanceFishingShips(ships, tick, sp.fillRate, sp.carryCap, sp.dropSec, onDeposit),
    verifyAllocInvariant: (): boolean => {
      const counts = new Int32Array(WORKER_TASK_COUNT);
      for (let i = 0; i < workers.length; i++) if (!workers[i]!.borrowed) counts[workers[i]!.taskIdx]!++;
      for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) if (counts[ti] !== alloc[WORKER_TASKS[ti]!]) return false;
      return true;
    },
  };
}
