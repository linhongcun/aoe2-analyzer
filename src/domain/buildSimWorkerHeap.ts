/**
 * Event-driven worker scheduler (indexed min-heap + deterministic eager list) and fishing ship advancement.
 */
import {
  TASK_RES,
  WORKER_TASKS,
  WORKER_TASK_COUNT,
  WorkerPhase,
  type DepositCallback,
  type WorkerAgent,
  type WorkerFoodDraw,
} from './buildSimWorkerTypes';
export { advanceFishingShips } from './buildSimFishingShips';

const EPS = 1e-9;
const FARM_IDX = 5;
const FISH_IDX = 6;
const WOOD_IDX = 7;
const BUILD_IDX = 10;

export interface ScheduledWorker extends WorkerAgent {
  lastTick: number;
  nextTick: number;
  heapIdx: number;
  inEager: boolean;
  resPool: number;
  reserved: number;
}

export interface WorkerEventSchedulerSnapshot {
  readonly curTick: number;
  readonly baseTick: number;
  readonly scheduleDirty: boolean;
  readonly hasLastFoodDraw: boolean;
  readonly fillStep: Float64Array;
  readonly capMinusEps: Float64Array;
  readonly poolReserved: Float64Array;
  readonly lazyHeap: readonly number[];
  readonly eagerList: readonly number[];
}

const heapLess = (a: ScheduledWorker, b: ScheduledWorker) => a.nextTick < b.nextTick || (a.nextTick === b.nextTick && a.id < b.id);

export function createWorkerEventScheduler(
  workers: ScheduledWorker[],
  fillRate: Float64Array,
  carryCap: Float64Array,
  dropSec: Float64Array,
  directDep: Uint8Array,
  canDep: Uint8Array,
) {
  const fillStep = new Float64Array(WORKER_TASK_COUNT);
  const capMinusEps = new Float64Array(WORKER_TASK_COUNT);
  const lazyHeap: ScheduledWorker[] = [];
  const eagerList: ScheduledWorker[] = [];
  const poolReserved = new Float64Array(4);
  let curTick = 0;
  let baseTick = 0;
  let scheduleDirty = true;
  let lastFoodDraw: WorkerFoodDraw | undefined;
  let tickHadDeposit = false;
  let tickOnDeposit: DepositCallback | null = null;
  const emitDeposit: DepositCallback = (task, res, amount, insideGoldPart, woodCampId) => {
    tickHadDeposit = true;
    tickOnDeposit!(task, res, amount, insideGoldPart, woodCampId);
  };

  const siftUp = (idx: number) => {
    const item = lazyHeap[idx]!;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const parent = lazyHeap[parentIdx]!;
      if (!heapLess(item, parent)) break;
      lazyHeap[idx] = parent;
      parent.heapIdx = idx;
      idx = parentIdx;
    }
    lazyHeap[idx] = item;
    item.heapIdx = idx;
  };

  const siftDown = (idx: number) => {
    const len = lazyHeap.length;
    const item = lazyHeap[idx]!;
    while (true) {
      const left = (idx << 1) + 1;
      if (left >= len) break;
      let best = left;
      const right = left + 1;
      if (right < len && heapLess(lazyHeap[right]!, lazyHeap[left]!)) best = right;
      const child = lazyHeap[best]!;
      if (!heapLess(child, item)) break;
      lazyHeap[idx] = child;
      child.heapIdx = idx;
      idx = best;
    }
    lazyHeap[idx] = item;
    item.heapIdx = idx;
  };

  const heapPush = (w: ScheduledWorker) => {
    w.heapIdx = lazyHeap.length;
    lazyHeap.push(w);
    siftUp(w.heapIdx);
  };

  const heapPop = (): ScheduledWorker => {
    const top = lazyHeap[0]!;
    const last = lazyHeap.pop()!;
    top.heapIdx = -1;
    if (lazyHeap.length > 0) {
      lazyHeap[0] = last;
      last.heapIdx = 0;
      siftDown(0);
    }
    return top;
  };

  const heapRemove = (w: ScheduledWorker) => {
    const idx = w.heapIdx;
    if (idx < 0) return;
    w.heapIdx = -1;
    const last = lazyHeap.pop()!;
    if (idx < lazyHeap.length) {
      lazyHeap[idx] = last;
      last.heapIdx = idx;
      if (idx > 0 && heapLess(last, lazyHeap[(idx - 1) >> 1]!)) siftUp(idx);
      else siftDown(idx);
    }
  };

  const releaseRes = (w: ScheduledWorker) => {
    if (w.resPool >= 0) {
      poolReserved[w.resPool]! -= w.reserved;
      w.reserved = 0;
      w.resPool = -1;
    }
  };

  const insertEagerOrdered = (w: ScheduledWorker) => {
    w.inEager = true;
    let i = eagerList.length;
    eagerList.push(w);
    while (i > 0 && eagerList[i - 1]!.id > w.id) {
      eagerList[i] = eagerList[i - 1]!;
      i--;
    }
    eagerList[i] = w;
    if (w.taskIdx < FARM_IDX && poolReserved[0]! + poolReserved[1]! + poolReserved[2]! + poolReserved[3]! > EPS) {
      scheduleDirty = true;
    }
  };

  const unschedule = (w: ScheduledWorker) => {
    releaseRes(w);
    if (w.heapIdx >= 0) heapRemove(w);
    if (w.inEager) {
      w.inEager = false;
      const idx = eagerList.indexOf(w);
      if (idx >= 0) eagerList.splice(idx, 1);
    }
  };

  const workerFillStep = (w: ScheduledWorker, ti: number) => (w.fillRateOverride !== undefined ? w.fillRateOverride * baseTick : fillStep[ti]!);

  const flushWorker = (w: ScheduledWorker) => {
    if (w.heapIdx < 0) return;
    releaseRes(w);
    const elapsed = curTick - w.lastTick;
    w.lastTick = curTick;
    if (elapsed <= 0 || w.borrowed || w.nextTick >= 1e9) return;
    const ti = w.taskIdx;
    if (w.phase === WorkerPhase.Gathering) {
      const want = elapsed * workerFillStep(w, ti);
      if (lastFoodDraw && ti === FARM_IDX) {
        w.carried += lastFoodDraw.drawFarm(w.id, want).gained;
      } else if (lastFoodDraw && ti < FARM_IDX) {
        if (lastFoodDraw.drawNaturalIdx) w.carried += lastFoodDraw.drawNaturalIdx(ti, want).gained;
        else w.carried += lastFoodDraw.drawNatural(WORKER_TASKS[ti]!, want).gained;
      } else {
        w.carried += want;
      }
      if (canDep[ti] === 0 && carryCap[ti]! > EPS && w.carried > carryCap[ti]!) w.carried = carryCap[ti]!;
    } else {
      w.walkLeft -= elapsed * baseTick;
    }
  };

  const flushAll = () => {
    if (baseTick <= 0) return;
    for (let i = 0; i < lazyHeap.length; i++) flushWorker(lazyHeap[i]!);
  };

  const flushFood = () => {
    if (baseTick <= 0) return;
    for (let i = 0; i < lazyHeap.length; i++) {
      const w = lazyHeap[i]!;
      if (w.taskIdx <= FARM_IDX) flushWorker(w);
    }
  };

  const scheduleWorker = (w: ScheduledWorker, foodDraw: WorkerFoodDraw | undefined = lastFoodDraw) => {
    unschedule(w);
    w.lastTick = curTick;
    if (w.borrowed || w.taskIdx === BUILD_IDX || w.phase >= WorkerPhase.RetreatToTc || baseTick <= 0) return;
    const ti = w.taskIdx;
    if (w.phase === WorkerPhase.Gathering) {
      if (canDep[ti] === 0 && w.carried >= capMinusEps[ti]! && carryCap[ti]! > EPS) {
        w.carried = carryCap[ti]!;
        w.nextTick = 1e9;
        heapPush(w);
        return;
      }
      if (directDep[ti] === 1 && canDep[ti] === 1) {
        insertEagerOrdered(w);
        return;
      }
      const step = workerFillStep(w, ti);
      if (foodDraw && ti < FARM_IDX) {
        const rem = foodDraw.naturalReachable ? foodDraw.naturalReachable(ti) : 0;
        if (rem === -2 || (rem === -3 && w.carried <= EPS)) {
          w.nextTick = 1e9;
          heapPush(w);
          return;
        }
        if (rem > EPS && step > EPS) {
          const p = ti === 4 ? 3 : 0;
          let eagerStep = 0;
          for (let i = 0; i < eagerList.length; i++) {
            const ew = eagerList[i]!;
            if (p === 3 ? ew.taskIdx === 4 : ew.taskIdx < 4) eagerStep += workerFillStep(ew, ew.taskIdx);
          }
          const kPool = Math.floor((rem - poolReserved[p]! - EPS) / (step + eagerStep));
          if (kPool >= 2) {
            const kCap = Math.max(1, Math.ceil((capMinusEps[ti]! - w.carried) / step));
            const k = kCap < kPool ? kCap : kPool;
            w.reserved = k * step;
            w.resPool = p;
            poolReserved[p]! += w.reserved;
            w.nextTick = curTick + k;
            heapPush(w);
            return;
          }
        }
        insertEagerOrdered(w);
        return;
      }
      let remCap = capMinusEps[ti]! - w.carried;
      if (foodDraw && ti === FARM_IDX) {
        const rem = foodDraw.farmRemaining ? foodDraw.farmRemaining(w.id) : -1;
        if (rem === -2) {
          w.nextTick = 1e9;
          heapPush(w);
          return;
        }
        if (rem <= EPS) {
          insertEagerOrdered(w);
          return;
        }
        if (rem - EPS < remCap) remCap = rem - EPS;
      }
      w.nextTick = step <= EPS ? 1e9 : curTick + Math.max(1, Math.ceil(remCap / step));
      heapPush(w);
      return;
    }
    w.nextTick = curTick + Math.max(1, Math.ceil((w.walkLeft - EPS) / baseTick));
    heapPush(w);
  };

  const rebuildSchedule = (foodDraw: WorkerFoodDraw | undefined) => {
    for (let i = 0; i < lazyHeap.length; i++) {
      releaseRes(lazyHeap[i]!);
      lazyHeap[i]!.heapIdx = -1;
    }
    lazyHeap.length = 0;
    poolReserved.fill(0);
    for (let i = 0; i < eagerList.length; i++) eagerList[i]!.inEager = false;
    eagerList.length = 0;
    for (let i = 0; i < workers.length; i++) scheduleWorker(workers[i]!, foodDraw);
    scheduleDirty = false;
  };

  const workerDropSec = (w: ScheduledWorker, ti: number) => ((w.dropSecOverride ?? -1) >= 0 ? w.dropSecOverride! : dropSec[ti]!);

  const finishGatherStep = (w: ScheduledWorker, ti: number, c: number, depleted: boolean, onDeposit: DepositCallback): boolean => {
    const cap = carryCap[ti]!;
    const dSec = workerDropSec(w, ti);
    if (c >= capMinusEps[ti]! && cap > EPS) {
      if (canDep[ti] === 0) {
        w.carried = cap;
        return true;
      }
      const overflow = c > cap ? c - cap : 0;
      if (ti === WOOD_IDX) w.woodDepositCampId = w.campId ?? -1;
      if (dSec <= EPS) {
        const woodCampId = ti === WOOD_IDX && (w.woodDepositCampId ?? 0) > 0 ? w.woodDepositCampId! : undefined;
        if (ti === WOOD_IDX) w.woodDepositCampId = 0;
        onDeposit(WORKER_TASKS[ti]!, TASK_RES[ti]!, cap, undefined, woodCampId);
        w.carried = overflow;
        return false;
      }
      w.carried = cap;
      w.phase = WorkerPhase.WalkToDrop;
      w.walkLeft = dSec;
      return true;
    }
    if (depleted && c > EPS) {
      if (canDep[ti] === 0) return true;
      if (ti === WOOD_IDX) w.woodDepositCampId = w.campId ?? -1;
      if (dSec <= EPS) {
        w.carried = 0;
        const woodCampId = ti === WOOD_IDX && (w.woodDepositCampId ?? 0) > 0 ? w.woodDepositCampId! : undefined;
        if (ti === WOOD_IDX) w.woodDepositCampId = 0;
        onDeposit(WORKER_TASKS[ti]!, TASK_RES[ti]!, c, undefined, woodCampId);
        return false;
      }
      w.phase = WorkerPhase.WalkToDrop;
      w.walkLeft = dSec;
      return true;
    }
    return false;
  };

  return {
    get curTick() {
      return curTick;
    },
    get baseTick() {
      return baseTick;
    },
    get dirty() {
      return scheduleDirty;
    },
    fillStep,
    syncCapCache() {
      for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) capMinusEps[ti] = carryCap[ti]! - EPS;
      if (baseTick > 0) flushAll();
      scheduleDirty = true;
    },
    markDirty() {
      scheduleDirty = true;
    },
    flushAll,
    flushFood,
    estimateForceDropUpperFood(workers: ScheduledWorker[]): number {
      let upper = 0;
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (w.borrowed) continue;
        const ti = w.taskIdx;
        if (canDep[ti] === 0) continue;
        if (w.carryTaskIdx === ti && (ti <= 3 || ti === FARM_IDX)) {
          if (w.phase === WorkerPhase.WalkToDrop) {
            if (w.carried > EPS) upper += w.carried;
          } else if (w.phase === WorkerPhase.Gathering) {
            let est = w.carried;
            if (w.heapIdx >= 0 && w.nextTick < 1e9 && curTick > w.lastTick) est += (curTick - w.lastTick) * workerFillStep(w, ti);
            if (est > EPS) upper += est;
          }
        }
      }
      return upper;
    },
    estimateForceDropJumpCap(workers: ScheduledWorker[], needRawFood: number): number {
      if (scheduleDirty || eagerList.length > 0 || baseTick <= 0) return 0;
      let upper = 0;
      let maxRate = 0;
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (w.borrowed) continue;
        const ti = w.taskIdx;
        if (canDep[ti] === 0) continue;
        if (w.carryTaskIdx === ti && (ti <= 3 || ti === FARM_IDX)) {
          if (w.phase === WorkerPhase.WalkToDrop) {
            if (w.carried > EPS) upper += w.carried;
          } else if (w.phase === WorkerPhase.Gathering) {
            const step = workerFillStep(w, ti);
            let est = w.carried;
            if (w.heapIdx >= 0 && w.nextTick < 1e9) {
              if (curTick > w.lastTick) est += (curTick - w.lastTick) * step;
              if (step > EPS) maxRate += step;
            }
            if (est > EPS) upper += est;
          }
        }
      }
      if (upper + EPS >= needRawFood) return 0;
      if (maxRate <= EPS) return 1e9;
      return Math.max(0, Math.floor((needRawFood - upper - EPS) / maxRate) - 1);
    },
    flushWorker,
    unschedule,
    scheduleIfReady(w: ScheduledWorker) {
      if (!scheduleDirty && baseTick > 0) scheduleWorker(w, lastFoodDraw);
    },
    nextEventDelta(): number {
      if (scheduleDirty || eagerList.length > 0 || lazyHeap.length === 0) return 0;
      return lazyHeap[0]!.nextTick - curTick;
    },
    advanceClock(delta: number) {
      curTick += delta;
    },
    snapshot(workerIndexOf: (w: ScheduledWorker) => number): WorkerEventSchedulerSnapshot {
      return {
        curTick,
        baseTick,
        scheduleDirty,
        hasLastFoodDraw: lastFoodDraw !== undefined,
        fillStep: new Float64Array(fillStep),
        capMinusEps: new Float64Array(capMinusEps),
        poolReserved: new Float64Array(poolReserved),
        lazyHeap: lazyHeap.map(workerIndexOf),
        eagerList: eagerList.map(workerIndexOf),
      };
    },
    restore(s: WorkerEventSchedulerSnapshot, workerList: ScheduledWorker[], foodDraw: WorkerFoodDraw | undefined) {
      curTick = s.curTick;
      baseTick = s.baseTick;
      scheduleDirty = s.scheduleDirty;
      lastFoodDraw = s.hasLastFoodDraw ? foodDraw : undefined;
      fillStep.set(s.fillStep);
      capMinusEps.set(s.capMinusEps);
      poolReserved.set(s.poolReserved);
      lazyHeap.length = 0;
      for (let i = 0; i < s.lazyHeap.length; i++) lazyHeap.push(workerList[s.lazyHeap[i]!]!);
      eagerList.length = 0;
      for (let i = 0; i < s.eagerList.length; i++) eagerList.push(workerList[s.eagerList[i]!]!);
    },
    tick(tick: number, onDeposit: DepositCallback, foodDraw?: WorkerFoodDraw): boolean {
      const hasFoodNow = foodDraw !== undefined;
      const hadFoodBefore = lastFoodDraw !== undefined;
      if (tick !== baseTick || hasFoodNow !== hadFoodBefore || scheduleDirty) {
        if (baseTick > 0) flushAll();
        baseTick = tick;
        lastFoodDraw = foodDraw;
        for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) fillStep[ti] = fillRate[ti]! * tick;
        rebuildSchedule(foodDraw);
      } else {
        lastFoodDraw = foodDraw;
      }
      curTick++;

      const eagerLen = eagerList.length;
      tickHadDeposit = eagerLen > 0;
      tickOnDeposit = onDeposit;
      if (eagerLen > 0) {
        const drawNatIdx = foodDraw?.drawNaturalIdx;
        let toReschedule: ScheduledWorker[] | null = null;
        for (let i = 0; i < eagerLen; i++) {
          const w = eagerList[i]!;
          const ti = w.taskIdx;
          const want = workerFillStep(w, ti);
          if (directDep[ti] === 1) {
            const gained = foodDraw && ti === FARM_IDX ? foodDraw.drawFarm(w.id, want).gained : want;
            if (gained > EPS) emitDeposit(WORKER_TASKS[ti]!, TASK_RES[ti]!, gained);
          } else {
            let actual = want;
            let depleted = false;
            if (foodDraw && ti <= FARM_IDX) {
              const drawn = ti === FARM_IDX ? foodDraw.drawFarm(w.id, want) : drawNatIdx ? drawNatIdx(ti, want) : foodDraw.drawNatural(WORKER_TASKS[ti]!, want);
              actual = drawn.gained;
              depleted = drawn.depleted;
            }
            const c = w.carried + actual;
            w.carried = c;
            const resched =
              finishGatherStep(w, ti, c, depleted, emitDeposit) ||
              (foodDraw !== undefined &&
                ((ti === FARM_IDX && foodDraw.farmRemaining !== undefined && foodDraw.farmRemaining(w.id) !== -1) ||
                  (ti < FARM_IDX && depleted && w.carried <= EPS && foodDraw.naturalReachable !== undefined && foodDraw.naturalReachable(ti) <= -2)));
            if (resched) {
              w.inEager = false;
              eagerList[i] = null as unknown as ScheduledWorker;
              if (!toReschedule) toReschedule = [w];
              else toReschedule.push(w);
            }
          }
        }
        if (toReschedule) {
          let dst = 0;
          for (let i = 0; i < eagerLen; i++) {
            const ew = eagerList[i];
            if (ew !== null && ew !== undefined) eagerList[dst++] = ew;
          }
          eagerList.length = dst;
          for (let i = 0; i < toReschedule.length; i++) scheduleWorker(toReschedule[i]!, foodDraw);
        }
      }

      while (lazyHeap.length > 0 && lazyHeap[0]!.nextTick <= curTick) {
        const w = heapPop();
        releaseRes(w);
        const elapsed = curTick - w.lastTick;
        w.lastTick = curTick;
        const ti = w.taskIdx;
        if (w.phase === WorkerPhase.Gathering) {
          const want = elapsed * workerFillStep(w, ti);
          let actual = want;
          let depleted = false;
          if (foodDraw && ti <= FARM_IDX && ti !== FISH_IDX) {
            const drawn =
              ti === FARM_IDX
                ? foodDraw.drawFarm(w.id, want)
                : foodDraw.drawNaturalIdx
                  ? foodDraw.drawNaturalIdx(ti, want)
                  : foodDraw.drawNatural(WORKER_TASKS[ti]!, want);
            actual = drawn.gained;
            depleted = drawn.depleted;
          }
          const c = w.carried + actual;
          w.carried = c;
          finishGatherStep(w, ti, c, depleted, emitDeposit);
        } else {
          w.walkLeft -= elapsed * baseTick;
          if (w.walkLeft <= EPS) {
            if (w.phase === WorkerPhase.WalkToDrop) {
              const amount = w.carried;
              w.carried = 0;
              if (amount > EPS) {
                const woodCampId = ti === WOOD_IDX && (w.woodDepositCampId ?? 0) > 0 ? w.woodDepositCampId! : undefined;
                if (ti === WOOD_IDX) w.woodDepositCampId = 0;
                emitDeposit(WORKER_TASKS[ti]!, TASK_RES[ti]!, amount, undefined, woodCampId);
              }
              const dSec = workerDropSec(w, ti);
              w.phase = dSec <= EPS ? WorkerPhase.Gathering : WorkerPhase.WalkBack;
              w.walkLeft = dSec <= EPS ? 0 : dSec;
            } else {
              w.phase = WorkerPhase.Gathering;
              w.walkLeft = 0;
              w.walkTotal = 0;
            }
          }
        }
        scheduleWorker(w, foodDraw);
      }
      tickOnDeposit = null;
      return tickHadDeposit;
    },
  };
}
