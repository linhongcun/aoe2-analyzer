/**
 * 开局模拟器确定性村民在途状态机与离散搬运交仓池（issue 1869 / issue 1954）。
 * 纯领域模块：基础类型下沉至 buildSimWorkerTypes.ts 彻底消除静态环，热循环无骚扰时零分支。
 */
import type { Task } from './buildOrder';
import type { Stock } from './buildSim';
import { OPENING_SHEEP_SEARCH_TILES, TASK_ZONE, transferDistanceTiles, zoneDistanceTiles, type SiteDistances } from './buildSimPhysics';
import {
  clampGoldWalkToDropWorkers,
  depositWorkerBag,
  isHarassmentProtectedWorker,
  isShelteringPhase,
  stepHarassmentWorkerTick,
  sumPoolCarriedByRes,
  tickRedirectedWalkToDrop,
  TRANSFER_PHASE_PRIORITY,
  transferRelocateGoldWorker,
  walkWorkerFromGoldToNewTask as walkGoldWorkerToNewTask,
  type HarassmentWorkerTickContext,
} from './buildSimWorkerHarassment';
import {
  TASK_INDEX,
  TASK_RES,
  WORKER_TASK_COUNT,
  WORKER_TASKS,
  WorkerPhase,
  type DepositCallback,
  type FishingShipAgent,
  type FishingShipPhysics,
  type NonHarassmentDiscardCallback,
  type TaskPhysicsEntry,
  type WorkerAgent,
  type WorkerFoodDraw,
} from './buildSimWorkerTypes';

export { WORKER_TASKS, WORKER_TASK_COUNT, TASK_INDEX, TASK_RES, WorkerPhase };
export type { WorkerAgent, FishingShipAgent, TaskPhysicsEntry, WorkerFoodDraw, FishingShipPhysics, DepositCallback, NonHarassmentDiscardCallback };

const BUILD_IDX = TASK_INDEX.build;
const SHEEP_IDX = TASK_INDEX.sheep;
const HUNT_IDX = TASK_INDEX.hunt;
const FARM_IDX = TASK_INDEX.farm;
const FISH_IDX = TASK_INDEX.fish;
const GOLD_IDX = TASK_INDEX.gold;

const FORCE_DROP_ORDER = [TASK_INDEX.sheep, TASK_INDEX.hunt, TASK_INDEX.boar, TASK_INDEX.deer, TASK_INDEX.farm] as const;
const LURE_BOAR_ORDER = [TASK_INDEX.boar, TASK_INDEX.hunt, TASK_INDEX.sheep, TASK_INDEX.deer] as const;
const EPS = 1e-9;

export interface WorkerPoolTickHarassmentCtx {
  readonly speed: number;
  readonly outsideThirdGoldActive: boolean;
  readonly secondaryGoldPendingArrival: boolean;
  readonly stepCtx: HarassmentWorkerTickContext;
}

export function createWorkerPool(
  alloc: Record<Task, number>,
  siteDistances: Readonly<SiteDistances>,
  baseOpeningSpeed: number,
  onNonHarassmentDiscard?: NonHarassmentDiscardCallback,
) {
  const workers: WorkerAgent[] = [];
  const ships: FishingShipAgent[] = [];
  const lockedByConstruction = new Map<object, WorkerAgent[]>();
  const openingSheepReadyAt = baseOpeningSpeed > EPS ? OPENING_SHEEP_SEARCH_TILES / baseOpeningSpeed : 0;
  const activeDistances: SiteDistances = { ...siteDistances };
  let secondaryGoldTiles: number | null = null;
  let nextWorkerId = 1;

  const fillRate = new Float64Array(WORKER_TASK_COUNT);
  const carryCap = new Float64Array(WORKER_TASK_COUNT);
  const dropSec = new Float64Array(WORKER_TASK_COUNT);
  const directDep = new Uint8Array(WORKER_TASK_COUNT);
  let cacheDirty = true;

  const setSecondaryGoldDistance = (tiles: number | null) => {
    secondaryGoldTiles = tiles;
    activeDistances.gold = tiles === null ? siteDistances.gold : tiles;
  };

  const discardBag = (w: WorkerAgent) => {
    if (w.carried > EPS) {
      const carryRes = TASK_RES[w.carryTaskIdx];
      if (carryRes) onNonHarassmentDiscard?.(carryRes, w.carried);
    }
    w.carried = 0;
    w.insideGoldCarried = 0;
  };

  const depositWorkerNow = (w: WorkerAgent, onDeposit: DepositCallback, outsideThirdGoldActive: boolean): number => {
    const amount = w.carried;
    if (!(amount > EPS)) return 0;
    w.carried = 0;
    return depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
  };

  const ensureCache = (compute: (task: Task) => TaskPhysicsEntry) => {
    if (!cacheDirty) return;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      if (ti === BUILD_IDX) {
        fillRate[ti] = 0;
        carryCap[ti] = 0;
        dropSec[ti] = 0;
        directDep[ti] = 0;
        continue;
      }
      const entry = compute(WORKER_TASKS[ti]!);
      fillRate[ti] = entry.fillRate;
      carryCap[ti] = entry.carryCap;
      dropSec[ti] = entry.dropSec;
      directDep[ti] = entry.directDeposit ? 1 : 0;
    }
    cacheDirty = false;
  };

  const applyOpeningSheepGuard = (w: WorkerAgent, ti: number, t: number) => {
    if ((ti === SHEEP_IDX || ti === HUNT_IDX) && t < openingSheepReadyAt - EPS) {
      const remain = openingSheepReadyAt - t;
      if (remain > w.walkLeft) {
        w.phase = WorkerPhase.WalkToSite;
        w.walkLeft = remain;
        w.walkTotal = remain;
      }
    }
  };

  const spawn = (task: Task, t: number, speed: number) => {
    const ti = TASK_INDEX[task];
    const zone = TASK_ZONE[task];
    const w: WorkerAgent = {
      id: nextWorkerId++,
      taskIdx: ti,
      phase: WorkerPhase.Gathering,
      walkLeft: 0,
      carried: 0,
      borrowed: false,
      walkTotal: 0,
      shelterUntil: 0,
      pendingShelterSec: 0,
      carryTaskIdx: ti,
      insideGoldCarried: 0,
    };
    if (zone !== 'tc' && speed > EPS) {
      w.phase = WorkerPhase.WalkToSite;
      w.walkLeft = zoneDistanceTiles(zone, activeDistances) / speed;
      w.walkTotal = w.walkLeft;
    } else {
      applyOpeningSheepGuard(w, ti, t);
    }
    workers.push(w);
    alloc[task]++;
  };

  const byTransferOrder = (a: WorkerAgent, b: WorkerAgent) =>
    TRANSFER_PHASE_PRIORITY[a.phase] - TRANSFER_PHASE_PRIORITY[b.phase] || a.carried - b.carried || a.id - b.id;

  const activeByTask = (ti: number): WorkerAgent[] => {
    const out: WorkerAgent[] = [];
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti) out.push(w);
    }
    return out;
  };

  const pickBestUnprotectedNonLure = (ti: number): WorkerAgent | null => {
    let chosen: WorkerAgent | null = null;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti && w.phase !== WorkerPhase.LureBoar && !isHarassmentProtectedWorker(w)) {
        if (!chosen || w.carried < chosen.carried || (w.carried === chosen.carried && w.id < chosen.id)) chosen = w;
      }
    }
    return chosen;
  };

  const pickAnyUnprotected = (ti: number): WorkerAgent | null => {
    let chosen = pickBestUnprotectedNonLure(ti);
    if (chosen) return chosen;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti && !isHarassmentProtectedWorker(w) && (!chosen || w.id < chosen.id)) chosen = w;
    }
    return chosen;
  };

  const countAvailableForLock = (task: Task): number => {
    const ti = TASK_INDEX[task];
    let n = 0;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti && !isHarassmentProtectedWorker(w)) n++;
    }
    return n;
  };

  const largestBorrowableNonBuildTask = (): number => {
    let bestCount = 0;
    let bestIdx = -1;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      if (ti === BUILD_IDX) continue;
      const avail = countAvailableForLock(WORKER_TASKS[ti]!);
      if (avail > bestCount) {
        bestCount = avail;
        bestIdx = ti;
      }
    }
    return bestIdx;
  };

  const transfer = (fromPool: readonly Task[], toTask: Task, count: number, t: number, speed: number, releaseFarmPlot?: (workerId: number) => void) => {
    let left = count;
    const toIdx = TASK_INDEX[toTask];
    const toZone = TASK_ZONE[toTask];
    const toRes = TASK_RES[toIdx];
    const toDirect = directDep[toIdx] === 1;
    const toCap = carryCap[toIdx]!;

    for (let pi = 0; pi < fromPool.length && left > 0; pi++) {
      const fromTask = fromPool[pi]!;
      const fromIdx = TASK_INDEX[fromTask];
      if (fromIdx === toIdx) continue;
      const cands = activeByTask(fromIdx);
      if (cands.length === 0) continue;
      if (cands.length > 1) cands.sort(byTransferOrder);
      const take = Math.min(left, cands.length);
      const dist = transferDistanceTiles(TASK_ZONE[fromTask], toZone, activeDistances);
      const sameRes = TASK_RES[fromIdx] !== null && TASK_RES[fromIdx] === toRes;

      for (let k = 0; k < take; k++) {
        const w = cands[k]!;
        const redirectedDrop = w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx;
        if (fromIdx === FARM_IDX && toIdx !== FARM_IDX) releaseFarmPlot?.(w.id);
        alloc[fromTask]--;
        alloc[toTask]++;
        w.taskIdx = toIdx;

        // 躲避态 5/6/7、建营态 9、以及已在怀揣旧金回 TC 的 WalkToDrop：保留原步态与持货守恒（TRD v2 P1-2c）
        if (isShelteringPhase(w.phase) || w.phase === WorkerPhase.BuildSecondaryCamp || redirectedDrop) {
          continue;
        }
        if (w.phase === WorkerPhase.RelocateGold) {
          transferRelocateGoldWorker(w, toIdx, toZone, siteDistances, activeDistances, speed, t, applyOpeningSheepGuard);
          continue;
        }

        // 普通态 0–4：沿用 issue 1869 规则，同步记账非骚扰清包并更新 activeDistances / walkTotal
        if (!sameRes || toDirect) {
          discardBag(w);
        } else if (toCap > 0 && w.carried > toCap) {
          const excess = w.carried - toCap;
          if (toRes) onNonHarassmentDiscard?.(toRes, excess);
          w.carried = toCap;
          if (toIdx === GOLD_IDX) w.insideGoldCarried = Math.min(w.insideGoldCarried, toCap);
        }
        w.carryTaskIdx = toIdx;
        if (dist > EPS && speed > EPS) {
          w.phase = WorkerPhase.WalkToSite;
          w.walkLeft = dist / speed;
          w.walkTotal = w.walkLeft;
        } else if (w.phase !== WorkerPhase.LureBoar) {
          if (w.carried <= EPS) {
            w.phase = WorkerPhase.Gathering;
            w.walkLeft = 0;
            w.walkTotal = 0;
          }
          applyOpeningSheepGuard(w, toIdx, t);
        }
      }
      left -= take;
    }
  };

  const startLureBoar = (speed: number) => {
    if (!(speed > EPS)) return;
    let chosen: WorkerAgent | null = null;
    for (let pi = 0; pi < LURE_BOAR_ORDER.length && !chosen; pi++) chosen = pickBestUnprotectedNonLure(LURE_BOAR_ORDER[pi]!);
    if (!chosen) {
      const fallbackIdx = largestBorrowableNonBuildTask();
      if (fallbackIdx >= 0) chosen = pickBestUnprotectedNonLure(fallbackIdx);
    }
    if (!chosen) return;
    discardBag(chosen);
    chosen.phase = WorkerPhase.LureBoar;
    chosen.walkLeft = (2 * activeDistances.boar) / speed;
    chosen.walkTotal = 0;
  };

  const borrow = (preferredTask: Task | undefined, releaseFarmPlot?: (workerId: number) => void): WorkerAgent | null => {
    let targetIdx =
      preferredTask !== undefined && preferredTask !== 'build' && countAvailableForLock(preferredTask) > 0
        ? TASK_INDEX[preferredTask]
        : largestBorrowableNonBuildTask();
    if (targetIdx < 0) return null;
    let chosen = pickAnyUnprotected(targetIdx);
    if (!chosen) {
      targetIdx = largestBorrowableNonBuildTask();
      if (targetIdx < 0) return null;
      chosen = pickAnyUnprotected(targetIdx);
    }
    if (!chosen) return null;
    if (chosen.taskIdx === FARM_IDX) releaseFarmPlot?.(chosen.id);
    chosen.borrowed = true;
    discardBag(chosen);
    alloc[WORKER_TASKS[targetIdx]!]--;
    return chosen;
  };

  const releaseBorrowed = (w: WorkerAgent, t: number, speed = 0) => {
    w.borrowed = false;
    w.carryTaskIdx = w.taskIdx;
    w.insideGoldCarried = 0;
    if (secondaryGoldTiles !== null && w.taskIdx === GOLD_IDX && speed > EPS) {
      w.phase = WorkerPhase.WalkToSite;
      w.walkLeft = activeDistances.gold / speed;
      w.walkTotal = w.walkLeft;
    } else {
      w.phase = WorkerPhase.Gathering;
      w.walkLeft = 0;
      w.walkTotal = 0;
      applyOpeningSheepGuard(w, w.taskIdx, t);
    }
    alloc[WORKER_TASKS[w.taskIdx]!]++;
  };

  const lockForConstruction = (construction: object, origins: Partial<Record<Task, number>>, releaseFarmPlot?: (workerId: number) => void) => {
    const locked: WorkerAgent[] = [];
    for (const [taskKey, rawCount] of Object.entries(origins) as [Task, number][]) {
      const want = Math.max(0, Math.floor(rawCount));
      if (want === 0) continue;
      const cands = activeByTask(TASK_INDEX[taskKey]).filter((w) => !isHarassmentProtectedWorker(w));
      if (cands.length > 1) cands.sort(byTransferOrder);
      const take = Math.min(want, cands.length);
      for (let k = 0; k < take; k++) {
        const w = cands[k]!;
        if (w.taskIdx === FARM_IDX) releaseFarmPlot?.(w.id);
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
      const count = Math.max(0, Math.floor(rawCount));
      const ti = TASK_INDEX[taskKey];
      const zone = TASK_ZONE[taskKey];
      for (let k = 0; k < count && cursor < locked.length; k++) {
        const w = locked[cursor++]!;
        w.taskIdx = ti;
        w.carryTaskIdx = ti;
        w.carried = 0;
        w.insideGoldCarried = 0;
        if (zone !== 'tc' && speed > EPS) {
          w.phase = WorkerPhase.WalkToSite;
          w.walkLeft = zoneDistanceTiles(zone, activeDistances) / speed;
          w.walkTotal = w.walkLeft;
        } else {
          w.phase = WorkerPhase.Gathering;
          w.walkLeft = 0;
          w.walkTotal = 0;
          applyOpeningSheepGuard(w, ti, t);
        }
        workers.push(w);
      }
    }
  };

  const tryForceDropFood = (cost: Stock, stock: Stock, foodDepositBonus: number, onDeposit: DepositCallback): boolean => {
    if (stock.wood + EPS < cost.wood || stock.gold + EPS < cost.gold || stock.stone + EPS < cost.stone) return false;
    if (stock.food + EPS >= cost.food) return true;
    const bonusMul = 1 + foodDepositBonus;
    let availFood = 0;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (w.borrowed || w.carried <= EPS) continue;
      const ti = w.taskIdx;
      if (
        w.carryTaskIdx === ti &&
        (ti === SHEEP_IDX || ti === HUNT_IDX || ti === TASK_INDEX.boar || ti === TASK_INDEX.deer || ti === FARM_IDX) &&
        (w.phase === WorkerPhase.Gathering || w.phase === WorkerPhase.WalkToDrop)
      ) {
        availFood += w.carried * bonusMul;
      }
    }
    if (stock.food + availFood + EPS < cost.food) return false;
    for (let pi = 0; pi < FORCE_DROP_ORDER.length && stock.food + EPS < cost.food; pi++) {
      const targetIdx = FORCE_DROP_ORDER[pi]!;
      const cands: WorkerAgent[] = [];
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (
          !w.borrowed &&
          w.taskIdx === targetIdx &&
          w.carryTaskIdx === targetIdx &&
          w.carried > EPS &&
          (w.phase === WorkerPhase.Gathering || w.phase === WorkerPhase.WalkToDrop)
        ) {
          cands.push(w);
        }
      }
      if (cands.length > 1) cands.sort((a, b) => b.carried - a.carried || a.id - b.id);
      const dSec = dropSec[targetIdx]!;
      const task = WORKER_TASKS[targetIdx]!;
      for (let ci = 0; ci < cands.length && stock.food + EPS < cost.food; ci++) {
        const w = cands[ci]!;
        const amount = w.carried;
        w.carried = 0;
        onDeposit(task, 'food', amount);
        if (w.phase === WorkerPhase.WalkToDrop) {
          w.phase = WorkerPhase.WalkBack;
          w.walkLeft = w.walkLeft + dSec;
        } else {
          w.phase = WorkerPhase.WalkBack;
          w.walkLeft = 2 * dSec;
        }
      }
    }
    return stock.food + EPS >= cost.food;
  };

  const tickWorkers = (tick: number, onDeposit: DepositCallback, foodDraw?: WorkerFoodDraw, harassmentCtx?: WorkerPoolTickHarassmentCtx) => {
    const hasHarass = harassmentCtx !== undefined;
    const outsideThirdGoldActive = hasHarass && harassmentCtx.outsideThirdGoldActive;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (w.borrowed) continue;
      if (hasHarass) {
        if (w.phase >= WorkerPhase.RetreatToTc) {
          stepHarassmentWorkerTick(w, harassmentCtx.stepCtx);
          continue;
        }
        if (w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx) {
          tickRedirectedWalkToDrop(w, tick, harassmentCtx.speed, activeDistances, onDeposit, outsideThirdGoldActive);
          continue;
        }
      }

      const ti = w.taskIdx;
      if (ti === BUILD_IDX) continue;
      const res = TASK_RES[ti];
      if (!res) continue;
      if (w.phase === WorkerPhase.Gathering) {
        const task = WORKER_TASKS[ti]!;
        const want = fillRate[ti]! * tick;
        if (directDep[ti] === 1) {
          const gained = foodDraw && ti === FARM_IDX ? foodDraw.drawFarm(w.id, want).gained : want;
          if (gained > EPS) onDeposit(task, res, gained);
        } else {
          let actual = want;
          let depleted = false;
          if (foodDraw && res === 'food' && ti !== FISH_IDX) {
            const drawn = ti === FARM_IDX ? foodDraw.drawFarm(w.id, want) : foodDraw.drawNatural(task, want);
            actual = drawn.gained;
            depleted = drawn.depleted;
          }
          w.carried += actual;
          if (hasHarass && ti === GOLD_IDX && !outsideThirdGoldActive) w.insideGoldCarried += actual;
          const cap = carryCap[ti]!;
          const dSec = dropSec[ti]!;
          if (w.carried >= cap - EPS && cap > EPS) {
            const overflow = Math.max(0, w.carried - cap);
            w.carried = cap;
            if (hasHarass && ti === GOLD_IDX) w.insideGoldCarried = Math.min(w.insideGoldCarried, cap);
            if (dSec <= EPS) {
              if (hasHarass) depositWorkerBag(w, cap, onDeposit, outsideThirdGoldActive);
              else onDeposit(task, res, cap);
              w.carried = overflow;
              if (hasHarass && ti === GOLD_IDX && !outsideThirdGoldActive) w.insideGoldCarried = overflow;
            } else {
              w.phase = WorkerPhase.WalkToDrop;
              w.walkLeft = dSec;
            }
          } else if (depleted && w.carried > EPS) {
            if (dSec <= EPS) {
              const amount = w.carried;
              w.carried = 0;
              if (hasHarass) depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
              else onDeposit(task, res, amount);
            } else {
              w.phase = WorkerPhase.WalkToDrop;
              w.walkLeft = dSec;
            }
          }
        }
      } else {
        w.walkLeft -= tick;
        if (w.walkLeft <= EPS) {
          if (w.phase === WorkerPhase.WalkToDrop) {
            const amount = w.carried;
            w.carried = 0;
            if (amount > EPS) {
              if (hasHarass) depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
              else onDeposit(WORKER_TASKS[ti]!, res, amount);
            }
            const dSec = dropSec[ti]!;
            if (dSec <= EPS) {
              w.phase = WorkerPhase.Gathering;
              w.walkLeft = 0;
            } else {
              w.phase = WorkerPhase.WalkBack;
              w.walkLeft = dSec;
            }
          } else {
            const wasWalkToSite = w.phase === WorkerPhase.WalkToSite;
            w.phase = WorkerPhase.Gathering;
            w.walkLeft = 0;
            w.walkTotal = 0;
            if (hasHarass && wasWalkToSite && ti === GOLD_IDX && harassmentCtx.secondaryGoldPendingArrival) {
              harassmentCtx.stepCtx.onArrivedSecondaryGold(w, false);
            }
          }
        }
      }
    }
  };

  const addFishingShip = () => ships.push({ phase: WorkerPhase.Gathering, walkLeft: 0, carried: 0 });

  const tickFishingShips = (tick: number, shipPhysics: FishingShipPhysics, onDeposit: (amount: number) => void) => {
    if (ships.length === 0 || !(shipPhysics.fillRate > EPS) || !(shipPhysics.carryCap > EPS)) return;
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i]!;
      if (s.phase === WorkerPhase.Gathering) {
        s.carried += shipPhysics.fillRate * tick;
        if (s.carried >= shipPhysics.carryCap - EPS) {
          const overflow = Math.max(0, s.carried - shipPhysics.carryCap);
          s.carried = shipPhysics.carryCap;
          if (shipPhysics.dropSec <= EPS) {
            onDeposit(shipPhysics.carryCap);
            s.carried = overflow;
          } else {
            s.phase = WorkerPhase.WalkToDrop;
            s.walkLeft = shipPhysics.dropSec;
          }
        }
      } else if ((s.walkLeft -= tick) <= EPS) {
        if (s.phase === WorkerPhase.WalkToDrop) {
          const amount = s.carried;
          s.carried = 0;
          if (amount > EPS) onDeposit(amount);
          s.phase = shipPhysics.dropSec <= EPS ? WorkerPhase.Gathering : WorkerPhase.WalkBack;
          s.walkLeft = shipPhysics.dropSec <= EPS ? 0 : shipPhysics.dropSec;
        } else {
          s.phase = WorkerPhase.Gathering;
          s.walkLeft = 0;
        }
      }
    }
  };

  const verifyAllocInvariant = (): boolean => {
    const counts = new Int32Array(WORKER_TASK_COUNT);
    for (let i = 0; i < workers.length; i++) if (!workers[i]!.borrowed) counts[workers[i]!.taskIdx]!++;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) if (counts[ti] !== alloc[WORKER_TASKS[ti]!]) return false;
    return true;
  };

  return {
    workers,
    ships,
    invalidateCache: () => {
      cacheDirty = true;
    },
    setSecondaryGoldDistance,
    depositWorkerNow,
    walkWorkerFromGoldToNewTask: (w: WorkerAgent, speed: number) => walkGoldWorkerToNewTask(w, speed, activeDistances),
    clampGoldWalkToDrop: (maxDropSec: number) => clampGoldWalkToDropWorkers(workers, maxDropSec),
    countAvailableForLock,
    sumCarriedByRes: () => sumPoolCarriedByRes(workers, ships),
    ensureCache,
    spawn,
    transfer,
    startLureBoar,
    borrow,
    releaseBorrowed,
    lockForConstruction,
    releaseLocked,
    tryForceDropFood,
    tickWorkers,
    addFishingShip,
    tickFishingShips,
    verifyAllocInvariant,
  };
}
