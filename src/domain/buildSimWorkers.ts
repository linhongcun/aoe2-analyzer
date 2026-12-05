/**
 * 开局模拟器确定性村民在途状态机与离散搬运交仓池（Issue 1869）。
 * 纯领域模块：使用整数工种索引与按事件失效的 TypedArray 缓存确保热循环高速与 100% 确定性。
 */
import type { Task } from './buildOrder';
import type { Res, Stock } from './buildSim';
import { OPENING_SHEEP_SEARCH_TILES, TASK_ZONE, transferDistanceTiles, zoneDistanceTiles, type SiteDistances } from './buildSimPhysics';

export const WORKER_TASKS = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm', 'fish', 'wood', 'gold', 'stone', 'build'] as const satisfies readonly Task[];
export const WORKER_TASK_COUNT = WORKER_TASKS.length;

export const TASK_INDEX: Readonly<Record<Task, number>> = {
  sheep: 0, boar: 1, deer: 2, hunt: 3, berries: 4, farm: 5, fish: 6, wood: 7, gold: 8, stone: 9, build: 10,
};

const BUILD_IDX = TASK_INDEX.build;
const SHEEP_IDX = TASK_INDEX.sheep;
const HUNT_IDX = TASK_INDEX.hunt;
const FARM_IDX = TASK_INDEX.farm;
const FISH_IDX = TASK_INDEX.fish;

const TASK_RES: readonly (Res | null)[] = ['food', 'food', 'food', 'food', 'food', 'food', 'food', 'wood', 'gold', 'stone', null];
const FORCE_DROP_ORDER = [TASK_INDEX.sheep, TASK_INDEX.hunt, TASK_INDEX.boar, TASK_INDEX.deer, TASK_INDEX.farm] as const;
const LURE_BOAR_ORDER = [TASK_INDEX.boar, TASK_INDEX.hunt, TASK_INDEX.sheep, TASK_INDEX.deer] as const;
const EPS = 1e-9;

export const WorkerPhase = { Gathering: 0, WalkToSite: 1, WalkToDrop: 2, WalkBack: 3, LureBoar: 4 } as const;
export type WorkerPhase = (typeof WorkerPhase)[keyof typeof WorkerPhase];

export interface WorkerAgent {
  readonly id: number;
  taskIdx: number;
  phase: WorkerPhase;
  walkLeft: number;
  carried: number;
  borrowed: boolean;
}

export interface FishingShipAgent {
  phase: WorkerPhase;
  walkLeft: number;
  carried: number;
}

export interface TaskPhysicsEntry {
  fillRate: number;
  carryCap: number;
  dropSec: number;
  directDeposit: boolean;
}

export interface WorkerFoodDraw {
  drawNatural: (task: Task, want: number) => { gained: number; depleted: boolean };
  drawFarm: (workerId: number, want: number) => { gained: number; depleted: boolean };
  releaseFarmPlot: (workerId: number) => void;
}

export interface FishingShipPhysics {
  fillRate: number;
  carryCap: number;
  dropSec: number;
}

export type DepositCallback = (task: Task, res: Res, amount: number) => void;

export function createWorkerPool(alloc: Record<Task, number>, siteDistances: Readonly<SiteDistances>, baseOpeningSpeed: number) {
  const workers: WorkerAgent[] = [];
  const ships: FishingShipAgent[] = [];
  const lockedByConstruction = new Map<object, WorkerAgent[]>();
  const openingSheepReadyAt = baseOpeningSpeed > EPS ? OPENING_SHEEP_SEARCH_TILES / baseOpeningSpeed : 0;
  let nextWorkerId = 1;

  const fillRate = new Float64Array(WORKER_TASK_COUNT);
  const carryCap = new Float64Array(WORKER_TASK_COUNT);
  const dropSec = new Float64Array(WORKER_TASK_COUNT);
  const directDep = new Uint8Array(WORKER_TASK_COUNT);
  let cacheDirty = true;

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
      }
    }
  };

  const spawn = (task: Task, t: number, speed: number) => {
    const ti = TASK_INDEX[task];
    const zone = TASK_ZONE[task];
    const w: WorkerAgent = { id: nextWorkerId++, taskIdx: ti, phase: WorkerPhase.Gathering, walkLeft: 0, carried: 0, borrowed: false };
    if (zone !== 'tc' && speed > EPS) {
      w.phase = WorkerPhase.WalkToSite;
      w.walkLeft = zoneDistanceTiles(zone, siteDistances) / speed;
    } else {
      applyOpeningSheepGuard(w, ti, t);
    }
    workers.push(w);
    alloc[task]++;
  };

  const byCarryAsc = (a: WorkerAgent, b: WorkerAgent) =>
    (a.phase === WorkerPhase.LureBoar ? 1 : 0) - (b.phase === WorkerPhase.LureBoar ? 1 : 0) || a.carried - b.carried || a.id - b.id;

  const activeByTask = (ti: number): WorkerAgent[] => {
    const out: WorkerAgent[] = [];
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti) out.push(w);
    }
    return out;
  };

  const pickBestNonLure = (ti: number): WorkerAgent | null => {
    let chosen: WorkerAgent | null = null;
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed && w.taskIdx === ti && w.phase !== WorkerPhase.LureBoar) {
        if (!chosen || w.carried < chosen.carried || (w.carried === chosen.carried && w.id < chosen.id)) chosen = w;
      }
    }
    return chosen;
  };

  const largestNonBuildTask = (): number => {
    let bestCount = 0;
    let bestIdx = -1;
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      if (ti === BUILD_IDX) continue;
      const cnt = alloc[WORKER_TASKS[ti]!];
      if (cnt > bestCount) {
        bestCount = cnt;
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
      if (cands.length > 1) cands.sort(byCarryAsc);
      const take = Math.min(left, cands.length);
      const dist = transferDistanceTiles(TASK_ZONE[fromTask], toZone, siteDistances);
      const sameRes = TASK_RES[fromIdx] !== null && TASK_RES[fromIdx] === toRes;

      for (let k = 0; k < take; k++) {
        const w = cands[k]!;
        if (fromIdx === FARM_IDX && toIdx !== FARM_IDX) releaseFarmPlot?.(w.id);
        alloc[fromTask]--;
        alloc[toTask]++;
        w.taskIdx = toIdx;
        if (!sameRes || toDirect) w.carried = 0;
        else if (toCap > 0 && w.carried > toCap) w.carried = toCap;
        if (dist > EPS && speed > EPS) {
          w.phase = WorkerPhase.WalkToSite;
          w.walkLeft = dist / speed;
        } else if (w.phase !== WorkerPhase.LureBoar) {
          if (w.carried <= EPS) {
            w.phase = WorkerPhase.Gathering;
            w.walkLeft = 0;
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
    for (let pi = 0; pi < LURE_BOAR_ORDER.length && !chosen; pi++) chosen = pickBestNonLure(LURE_BOAR_ORDER[pi]!);
    if (!chosen) {
      const fallbackIdx = largestNonBuildTask();
      if (fallbackIdx >= 0) chosen = pickBestNonLure(fallbackIdx);
    }
    if (!chosen) return;
    chosen.carried = 0;
    chosen.phase = WorkerPhase.LureBoar;
    chosen.walkLeft = (2 * siteDistances.boar) / speed;
  };

  const borrow = (preferredTask: Task | undefined, releaseFarmPlot?: (workerId: number) => void): WorkerAgent | null => {
    const targetIdx =
      preferredTask !== undefined && preferredTask !== 'build' && alloc[preferredTask] > 0 ? TASK_INDEX[preferredTask] : largestNonBuildTask();
    if (targetIdx < 0) return null;
    let chosen = pickBestNonLure(targetIdx);
    if (!chosen) {
      for (let i = 0; i < workers.length; i++) {
        const w = workers[i]!;
        if (!w.borrowed && w.taskIdx === targetIdx && (!chosen || w.id < chosen.id)) chosen = w;
      }
    }
    if (!chosen) return null;
    if (chosen.taskIdx === FARM_IDX) releaseFarmPlot?.(chosen.id);
    chosen.borrowed = true;
    chosen.carried = 0;
    alloc[WORKER_TASKS[targetIdx]!]--;
    return chosen;
  };

  const releaseBorrowed = (w: WorkerAgent, t: number) => {
    w.borrowed = false;
    w.phase = WorkerPhase.Gathering;
    w.walkLeft = 0;
    applyOpeningSheepGuard(w, w.taskIdx, t);
    alloc[WORKER_TASKS[w.taskIdx]!]++;
  };

  /**
   * 必须在 customRuntime.startBuild 成功返回非 null 构造列表后调用（Issue 1869）。
   * 不修改 alloc（startBuild 已扣减 alloc），仅将等量活跃工人迁入 lockedByConstruction 并释放农田占用。
   */
  const lockForConstruction = (construction: object, origins: Partial<Record<Task, number>>, releaseFarmPlot?: (workerId: number) => void) => {
    const locked: WorkerAgent[] = [];
    for (const [taskKey, rawCount] of Object.entries(origins) as [Task, number][]) {
      const want = Math.max(0, Math.floor(rawCount));
      if (want === 0) continue;
      const cands = activeByTask(TASK_INDEX[taskKey]);
      if (cands.length > 1) cands.sort(byCarryAsc);
      const take = Math.min(want, cands.length);
      for (let k = 0; k < take; k++) {
        const w = cands[k]!;
        if (w.taskIdx === FARM_IDX) releaseFarmPlot?.(w.id);
        w.carried = 0;
        const idx = workers.indexOf(w);
        if (idx >= 0) workers.splice(idx, 1);
        locked.push(w);
      }
    }
    lockedByConstruction.set(construction, locked);
  };

  /**
   * 必须在 customRuntime.completeConstruction 释放 alloc 后调用；不重复修改 alloc。
   */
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
        w.carried = 0;
        if (zone !== 'tc' && speed > EPS) {
          w.phase = WorkerPhase.WalkToSite;
          w.walkLeft = zoneDistanceTiles(zone, siteDistances) / speed;
        } else {
          w.phase = WorkerPhase.Gathering;
          w.walkLeft = 0;
          applyOpeningSheepGuard(w, ti, t);
        }
        workers.push(w);
      }
    }
  };

  /**
   * TC 周边食物强交（仅允许 ageUp 与 TC 造民 83 调用）：
   * - 严禁对远端 wood / gold / stone / berries / fish 强交；
   * - Gathering 强交补足完整往返 2*dropSec，WalkToDrop 补足 walkLeft + dropSec，物理上杜绝刷效率。
   */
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
        if (!w.borrowed && w.taskIdx === targetIdx && w.carried > EPS && (w.phase === WorkerPhase.Gathering || w.phase === WorkerPhase.WalkToDrop)) {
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

  const tickWorkers = (tick: number, onDeposit: DepositCallback, foodDraw?: WorkerFoodDraw) => {
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (w.borrowed) continue;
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
          const cap = carryCap[ti]!;
          const dSec = dropSec[ti]!;
          if (w.carried >= cap - EPS && cap > EPS) {
            const overflow = Math.max(0, w.carried - cap);
            w.carried = cap;
            if (dSec <= EPS) {
              onDeposit(task, res, cap);
              w.carried = overflow;
            } else {
              w.phase = WorkerPhase.WalkToDrop;
              w.walkLeft = dSec;
            }
          } else if (depleted && w.carried > EPS) {
            if (dSec <= EPS) {
              const amount = w.carried;
              w.carried = 0;
              onDeposit(task, res, amount);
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
            if (amount > EPS) onDeposit(WORKER_TASKS[ti]!, res, amount);
            const dSec = dropSec[ti]!;
            if (dSec <= EPS) {
              w.phase = WorkerPhase.Gathering;
              w.walkLeft = 0;
            } else {
              w.phase = WorkerPhase.WalkBack;
              w.walkLeft = dSec;
            }
          } else {
            w.phase = WorkerPhase.Gathering;
            w.walkLeft = 0;
          }
        }
      }
    }
  };

  const addFishingShip = () => {
    ships.push({ phase: WorkerPhase.Gathering, walkLeft: 0, carried: 0 });
  };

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
      } else {
        s.walkLeft -= tick;
        if (s.walkLeft <= EPS) {
          if (s.phase === WorkerPhase.WalkToDrop) {
            const amount = s.carried;
            s.carried = 0;
            if (amount > EPS) onDeposit(amount);
            if (shipPhysics.dropSec <= EPS) {
              s.phase = WorkerPhase.Gathering;
              s.walkLeft = 0;
            } else {
              s.phase = WorkerPhase.WalkBack;
              s.walkLeft = shipPhysics.dropSec;
            }
          } else {
            s.phase = WorkerPhase.Gathering;
            s.walkLeft = 0;
          }
        }
      }
    }
  };

  const verifyAllocInvariant = (): boolean => {
    const counts = new Int32Array(WORKER_TASK_COUNT);
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i]!;
      if (!w.borrowed) counts[w.taskIdx]!++;
    }
    for (let ti = 0; ti < WORKER_TASK_COUNT; ti++) {
      if (counts[ti] !== alloc[WORKER_TASKS[ti]!]) return false;
    }
    return true;
  };

  return {
    workers,
    ships,
    invalidateCache: () => {
      cacheDirty = true;
    },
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
