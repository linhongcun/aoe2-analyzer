// 自定义模式有限自然食物池与实建/续种农田运行时；零外部运行时依赖。
import type { Task } from '../buildOrder';
import type { Stock } from '../buildSim';
import { DROP_OFF_BERRIES } from '../buildSimPhysics';
import type { CustomFarmConfig, NaturalFoodConfig } from './types';

export type BuiltMap = ReadonlyMap<number, number>;
type FoodKind = 'sheep' | 'boar' | 'deer' | 'berries';
type MeatKind = 'sheep' | 'boar' | 'deer';
type MeatTask = MeatKind | 'hunt';

interface FoodPool {
  total: number;
  remaining: number;
  drawnGross: number;
  gathered: number;
  unitFood: number;
  decayedUnitFood: number;
  count: number;
  depletedAt: number | null;
}

interface FarmPlot {
  remainingFood: number;
  capacity: number;
  active: boolean;
  reseedLeft: number;
  ownerWorkerId: number | null;
}

const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const MILL_IDS: readonly number[] = DROP_OFF_BERRIES;
const IDX_TASK: readonly (MeatTask | 'berries')[] = ['sheep', 'boar', 'deer', 'hunt', 'berries'];

const MEAT_ORDER: Record<MeatTask, readonly MeatKind[]> = {
  sheep: ['sheep', 'boar', 'deer'],
  hunt: ['sheep', 'boar', 'deer'],
  boar: ['boar', 'sheep', 'deer'],
  deer: ['deer', 'boar', 'sheep'],
};

const isMeatTask = (task: Task): task is MeatTask => task === 'sheep' || task === 'boar' || task === 'deer' || task === 'hunt';

function makePool(count: number, unitFood: number, decay: number): FoodPool {
  const decayedUnitFood = unitFood * Math.max(0, 1 - decay);
  const total = count * decayedUnitFood;
  return { total, remaining: total, drawnGross: 0, gathered: 0, unitFood, decayedUnitFood, count, depletedAt: null };
}

function reachablePool(pool: FoodPool, unlockedCount: number): number {
  if (pool.remaining <= EPS || unlockedCount <= 0) return 0;
  return Math.max(0, Math.min(pool.remaining, unlockedCount * pool.decayedUnitFood - pool.drawnGross));
}

export interface NaturalFoodRuntimeCampOptions {
  readonly hasBerriesDropOff?: () => boolean;
}

export function createNaturalFoodRuntime(natural: NaturalFoodConfig, farm: CustomFarmConfig, options?: NaturalFoodRuntimeCampOptions) {
  const pools: Record<FoodKind, FoodPool> = {
    sheep: makePool(natural.sheep, natural.animalFood.sheep, natural.decay.sheep),
    boar: makePool(natural.boar, natural.animalFood.boar, natural.decay.boar),
    berries: makePool(natural.berries, natural.forageBushFood, natural.decay.berries),
    deer: makePool(natural.deerCount, natural.animalFood.deer, natural.decay.deer),
  };
  const { sheep: sheepPool, boar: boarPool, berries: berriesPool, deer: deerPool } = pools;
  const farmPlots: FarmPlot[] = [];
  const plotByWorker: (FarmPlot | undefined)[] = [];
  const drawOut = { gained: 0, depleted: false };
  let millBuilt = false;
  let activeFarmCount = 0;
  let reseedingFarmCount = 0;
  let firstFarmPaidAt: number | null = null;
  let firstFarmCompletedAt: number | null = null;
  let reseedCount = 0;
  let fallowVillagerSeconds = 0;

  const setDraw = (gained: number, depleted: boolean) => {
    drawOut.gained = gained;
    drawOut.depleted = depleted;
    return drawOut;
  };

  const farmCapacity = (completedTechs: ReadonlySet<number>) => {
    let capacity = farm.baseCapacity;
    for (const [id, add] of Object.entries(farm.techAdds)) {
      if (completedTechs.has(Number(id))) capacity += add * farm.upgradeMultiplier;
    }
    return Number.isFinite(capacity) ? Math.round(capacity * 1e6) / 1e6 : farm.baseCapacity;
  };

  const boarUnlocked = (born: number) => (born >= 8 ? Math.min(boarPool.count, 1 + Math.floor((born - 8) / 3)) : 0);
  const deerUnlocked = (born: number) => (born >= 10 ? Math.min(deerPool.count, 1 + Math.floor((born - 10) / 2)) : 0);
  const unlockedMeat = (kind: MeatKind, born: number) => (kind === 'sheep' ? sheepPool.count : kind === 'boar' ? boarUnlocked(born) : deerUnlocked(born));

  const berriesUnlocked = (built: BuiltMap) => {
    if (options?.hasBerriesDropOff) return options.hasBerriesDropOff();
    if (millBuilt) return true;
    for (let i = 0; i < MILL_IDS.length; i++) {
      if ((built.get(MILL_IDS[i]!) ?? 0) > 0) return (millBuilt = true);
    }
    return false;
  };

  function drawPoolObj(pool: FoodPool, wantGross: number, yieldMul: number, unlockedCount: number, at: number): number {
    if (wantGross <= EPS) return 0;
    const drawn = Math.min(wantGross, reachablePool(pool, unlockedCount));
    if (drawn <= EPS) return 0;
    pool.remaining = Math.max(0, pool.remaining - drawn);
    pool.drawnGross += drawn;
    const actual = drawn * yieldMul;
    pool.gathered += actual;
    if (pool.remaining <= EPS && pool.depletedAt === null) pool.depletedAt = r1(at);
    return actual;
  }

  function collectMeat(task: MeatTask, wantGross: number, sheepYieldMul: number, huntYieldMul: number, born: number, at: number): number {
    if (sheepPool.remaining <= EPS && boarPool.remaining <= EPS && deerPool.remaining <= EPS) return 0;
    let left = wantGross;
    let actual = 0;
    const order = MEAT_ORDER[task];
    for (let i = 0; i < 3 && left > EPS; i++) {
      const kind = order[i]!;
      const mul = kind === 'sheep' ? sheepYieldMul : huntYieldMul;
      const got = drawPoolObj(pools[kind], left, mul, unlockedMeat(kind, born), at);
      if (got > EPS) {
        actual += got;
        left = Math.max(0, left - got / Math.max(mul, EPS));
      }
    }
    return actual;
  }

  function collectNatural(task: Task, gained: number, yieldMul: number, sheepYieldMul: number, huntYieldMul: number, born: number, built: BuiltMap, at: number): number {
    if (gained <= EPS) return 0;
    const wantGross = gained / Math.max(yieldMul, EPS);
    if (task === 'berries') return berriesUnlocked(built) ? drawPoolObj(berriesPool, wantGross, yieldMul, berriesPool.count, at) : 0;
    return isMeatTask(task) ? collectMeat(task, wantGross, sheepYieldMul, huntYieldMul, born, at) : gained;
  }

  function drawNaturalSingle(
    task: Task,
    want: number,
    yieldMul: number,
    sheepYieldMul: number,
    huntYieldMul: number,
    born: number,
    built: BuiltMap,
    at: number,
  ): { gained: number; depleted: boolean } {
    if (want <= EPS) return setDraw(0, false);
    if (task === 'berries') {
      if (!berriesUnlocked(built)) return setDraw(0, false);
      const gained = berriesPool.remaining <= EPS ? 0 : drawPoolObj(berriesPool, want / Math.max(yieldMul, EPS), yieldMul, berriesPool.count, at);
      return setDraw(gained, berriesPool.remaining <= EPS);
    }
    const gained = isMeatTask(task) ? collectMeat(task, want / Math.max(yieldMul, EPS), sheepYieldMul, huntYieldMul, born, at) : want;
    return setDraw(gained, gained + EPS < want);
  }

  const drawNaturalByIdx = (ti: number, want: number, yieldMul: number, sheepYieldMul: number, huntYieldMul: number, born: number, built: BuiltMap, at: number) =>
    drawNaturalSingle(IDX_TASK[ti] ?? 'deer', want, yieldMul, sheepYieldMul, huntYieldMul, born, built, at);

  function tickFarms(
    allocFarm: number,
    woodCost: number,
    stock: Stock,
    tick: number,
    completedTechs: ReadonlySet<number>,
    onReseedWood?: (woodSpent: number) => void,
  ): boolean {
    if (reseedingFarmCount === 0 && (allocFarm <= activeFarmCount || farmPlots.length <= activeFarmCount)) return false;
    let wokeFarm = false;
    if (reseedingFarmCount > 0) {
      for (let i = 0; i < farmPlots.length; i++) {
        const plot = farmPlots[i]!;
        if (plot.reseedLeft <= 0) continue;
        plot.reseedLeft = Math.max(0, plot.reseedLeft - tick);
        if (plot.reseedLeft <= EPS) {
          plot.capacity = farmCapacity(completedTechs);
          plot.remainingFood = plot.capacity;
          plot.active = true;
          plot.reseedLeft = 0;
          plot.ownerWorkerId = null;
          reseedCount++;
          reseedingFarmCount--;
          activeFarmCount++;
          wokeFarm = true;
        }
      }
    }
    let need = allocFarm - activeFarmCount - reseedingFarmCount;
    if (need <= 0) return wokeFarm;
    let fallow = 0;
    for (let i = 0; i < farmPlots.length && need > 0; i++) {
      const plot = farmPlots[i]!;
      if (plot.active || plot.reseedLeft > 0) continue;
      if (stock.wood + EPS >= woodCost) {
        stock.wood -= woodCost;
        onReseedWood?.(woodCost);
        plot.reseedLeft = farm.buildTime;
        reseedingFarmCount++;
      } else fallow++;
      need--;
    }
    if (fallow > 0) fallowVillagerSeconds += fallow * tick;
    return wokeFarm;
  }

  function depletePlot(plot: FarmPlot) {
    plot.remainingFood = 0;
    plot.active = false;
    if (plot.ownerWorkerId !== null) {
      plotByWorker[plot.ownerWorkerId] = undefined;
      plot.ownerWorkerId = null;
    }
    activeFarmCount--;
  }

  function drawFarmSingle(workerId: number, want: number): { gained: number; depleted: boolean } {
    if (want <= EPS || activeFarmCount === 0) return setDraw(0, false);
    let target = plotByWorker[workerId];
    if (target && (!target.active || target.remainingFood <= EPS || target.ownerWorkerId !== workerId)) {
      plotByWorker[workerId] = undefined;
      target = undefined;
    }
    if (!target) {
      for (let i = 0; i < farmPlots.length; i++) {
        const plot = farmPlots[i]!;
        if (plot.active && plot.remainingFood > EPS && plot.ownerWorkerId === null) {
          target = plot;
          break;
        }
      }
      if (!target) return setDraw(0, false);
      target.ownerWorkerId = workerId;
      plotByWorker[workerId] = target;
    }
    const drawn = Math.min(target.remainingFood, want);
    target.remainingFood -= drawn;
    if (target.remainingFood <= EPS) {
      depletePlot(target);
      return setDraw(drawn, true);
    }
    return setDraw(drawn, false);
  }

  function releaseFarmPlot(workerId: number) {
    const plot = plotByWorker[workerId];
    if (!plot) return;
    if (plot.ownerWorkerId === workerId) plot.ownerWorkerId = null;
    plotByWorker[workerId] = undefined;
  }

  function farmRemaining(workerId: number): number {
    const plot = plotByWorker[workerId];
    if (plot && plot.active && plot.remainingFood > EPS && plot.ownerWorkerId === workerId) return plot.remainingFood;
    if (activeFarmCount === 0) return -2;
    for (let i = 0; i < farmPlots.length; i++) {
      const p = farmPlots[i]!;
      if (p.active && p.remainingFood > EPS && p.ownerWorkerId === null) return -1;
    }
    return -2;
  }

  function collectFarm(count: number, ratePerSec: number, tick: number): number {
    if (count <= 0 || activeFarmCount === 0) return 0;
    const share = ratePerSec * tick;
    let workers = 0;
    let actual = 0;
    for (let i = 0; i < farmPlots.length && workers < count; i++) {
      const plot = farmPlots[i]!;
      if (!plot.active || plot.remainingFood <= EPS) continue;
      workers++;
      const drawn = Math.min(plot.remainingFood, share);
      plot.remainingFood -= drawn;
      actual += drawn;
      if (plot.remainingFood <= EPS) depletePlot(plot);
    }
    return actual;
  }

  function minReseedLeftSec(): number {
    if (reseedingFarmCount === 0) return 1e9;
    let best = 1e9;
    for (let i = 0; i < farmPlots.length; i++) {
      const r = farmPlots[i]!.reseedLeft;
      if (r > 0 && r < best) best = r;
    }
    return best;
  }

  function countFallow(allocFarm: number): number {
    const need = allocFarm - activeFarmCount - reseedingFarmCount;
    if (need <= 0) return 0;
    const inactive = farmPlots.length - activeFarmCount - reseedingFarmCount;
    return inactive > 0 ? Math.min(need, inactive) : 0;
  }
  function advanceReseeding(dt: number, allocFarm = 0, canAffordWood = true) {
    if (dt <= 0) return;
    if (reseedingFarmCount > 0) {
      for (let i = 0; i < farmPlots.length; i++) {
        const plot = farmPlots[i]!;
        if (plot.reseedLeft > 0) plot.reseedLeft = Math.max(0, plot.reseedLeft - dt);
      }
    }
    if (!canAffordWood) {
      const fallow = countFallow(allocFarm);
      if (fallow > 0) fallowVillagerSeconds += fallow * dt;
    }
  }

  function naturalReachable(ti: number, yieldMul: number, sheepYieldMul: number, huntYieldMul: number, born: number, built: BuiltMap): number {
    if (ti === 4) {
      if (!berriesUnlocked(built)) return -2;
      return berriesPool.remaining > EPS ? berriesPool.remaining * yieldMul : -3;
    }
    const rem: Record<MeatKind, number> = {
      sheep: sheepPool.remaining > EPS ? sheepPool.remaining : 0,
      boar: reachablePool(boarPool, boarUnlocked(born)),
      deer: reachablePool(deerPool, deerUnlocked(born)),
    };
    if (rem.sheep <= EPS && rem.boar <= EPS && rem.deer <= EPS) return -3;
    const task = IDX_TASK[ti];
    if (!task || task === 'berries') return 0;
    for (const kind of MEAT_ORDER[task]) {
      if (rem[kind] > EPS) return (kind === 'sheep' ? sheepYieldMul : huntYieldMul) === yieldMul ? rem[kind] * yieldMul : 0;
    }
    return 0;
  }

  const poolTrace = (pool: FoodPool) => ({ remaining: Math.max(0, r3(pool.remaining)), depletedAt: pool.depletedAt, gathered: r3(pool.gathered) });

  function snapshot() {
    const plotIdx = new Map<FarmPlot, number>();
    const clonedPlots = farmPlots.map((p, i) => {
      plotIdx.set(p, i);
      return { ...p };
    });
    const pbw: number[] = plotByWorker.map((p) => (p ? (plotIdx.get(p) ?? -1) : -1));
    return {
      sheep: { ...sheepPool },
      boar: { ...boarPool },
      berries: { ...berriesPool },
      deer: { ...deerPool },
      farmPlots: clonedPlots,
      plotByWorker: pbw,
      millBuilt,
      activeFarmCount,
      reseedingFarmCount,
      firstFarmPaidAt,
      firstFarmCompletedAt,
      reseedCount,
      fallowVillagerSeconds,
    };
  }
  function restore(s: ReturnType<typeof snapshot>) {
    Object.assign(sheepPool, s.sheep);
    Object.assign(boarPool, s.boar);
    Object.assign(berriesPool, s.berries);
    Object.assign(deerPool, s.deer);
    farmPlots.length = 0;
    for (let i = 0; i < s.farmPlots.length; i++) farmPlots.push({ ...s.farmPlots[i]! });
    plotByWorker.length = 0;
    for (let i = 0; i < s.plotByWorker.length; i++) {
      const idx = s.plotByWorker[i]!;
      plotByWorker.push(idx >= 0 ? farmPlots[idx] : undefined);
    }
    millBuilt = s.millBuilt;
    activeFarmCount = s.activeFarmCount;
    reseedingFarmCount = s.reseedingFarmCount;
    firstFarmPaidAt = s.firstFarmPaidAt;
    firstFarmCompletedAt = s.firstFarmCompletedAt;
    reseedCount = s.reseedCount;
    fallowVillagerSeconds = s.fallowVillagerSeconds;
  }
  return {
    snapshot,
    restore,
    noteFarmPaid: (at: number) => {
      firstFarmPaidAt ??= r1(at);
    },
    addFarmPlot(completedTechs: ReadonlySet<number>, at: number) {
      const capacity = farmCapacity(completedTechs);
      farmPlots.push({ remainingFood: capacity, capacity, active: true, reseedLeft: 0, ownerWorkerId: null });
      activeFarmCount++;
      firstFarmCompletedAt ??= r1(at);
    },
    collectNatural,
    drawNaturalSingle,
    drawNaturalByIdx,
    naturalReachable,
    tickFarms,
    collectFarm,
    drawFarmSingle,
    releaseFarmPlot,
    farmRemaining,
    hasPendingFarmWork: (allocFarm: number, canAffordWood = true) => canAffordWood && allocFarm > activeFarmCount + reseedingFarmCount && farmPlots.length > activeFarmCount + reseedingFarmCount,
    minReseedLeftSec,
    advanceReseeding,
    naturalFoodState: () => pools,
    farmState: () => ({ plots: farmPlots, reseedCount, fallowVillagerSeconds, firstFarmPaidAt, firstFarmCompletedAt }),
    farmTrace() {
      let activeAtEnd = 0;
      for (let i = 0; i < farmPlots.length; i++) if (farmPlots[i]!.active) activeAtEnd++;
      return { built: farmPlots.length, reseedCount, fallowVillagerSeconds: r1(fallowVillagerSeconds), activeAtEnd, firstPaidAt: firstFarmPaidAt, firstCompletedAt: firstFarmCompletedAt };
    },
    naturalFoodTrace: () => ({ sheep: poolTrace(sheepPool), boar: poolTrace(boarPool), berries: poolTrace(berriesPool), deer: poolTrace(deerPool) }),
  };
}
