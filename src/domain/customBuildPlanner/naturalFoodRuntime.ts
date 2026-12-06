// 自定义模式有限自然食物池与实建/续种农田运行时；零外部运行时依赖。
import type { Task } from '../buildOrder';
import type { Stock } from '../buildSim';
import { DROP_OFF_BERRIES } from '../buildSimPhysics';
import type { CustomFarmConfig, NaturalFoodConfig } from './types';

export type BuiltMap = ReadonlyMap<number, number>;
type FoodKind = 'sheep' | 'boar' | 'berries' | 'deer';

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

const MEAT_ORDER: Record<'sheep' | 'boar' | 'deer' | 'hunt', readonly ('sheep' | 'boar' | 'deer')[]> = {
  sheep: ['sheep', 'boar', 'deer'],
  hunt: ['sheep', 'boar', 'deer'],
  boar: ['boar', 'sheep', 'deer'],
  deer: ['deer', 'boar', 'sheep'],
};

function makePool(count: number, unitFood: number, decay: number): FoodPool {
  const decayedUnitFood = unitFood * Math.max(0, 1 - decay);
  const total = count * decayedUnitFood;
  return { total, remaining: total, drawnGross: 0, gathered: 0, unitFood, decayedUnitFood, count, depletedAt: null };
}

export function createNaturalFoodRuntime(natural: NaturalFoodConfig, farm: CustomFarmConfig) {
  const pools: Record<FoodKind, FoodPool> = {
    sheep: makePool(natural.sheep, natural.animalFood.sheep, natural.decay.sheep),
    boar: makePool(natural.boar, natural.animalFood.boar, natural.decay.boar),
    berries: makePool(natural.berries, natural.forageBushFood, natural.decay.berries),
    deer: makePool(natural.deerCount, natural.animalFood.deer, natural.decay.deer),
  };
  const sheepPool = pools.sheep;
  const boarPool = pools.boar;
  const berriesPool = pools.berries;
  const deerPool = pools.deer;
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

  const farmCapacity = (completedTechs: ReadonlySet<number>) => {
    let capacity = farm.baseCapacity;
    for (const [id, add] of Object.entries(farm.techAdds)) {
      if (completedTechs.has(Number(id))) capacity += add * farm.upgradeMultiplier;
    }
    return Number.isFinite(capacity) ? capacity : farm.baseCapacity;
  };

  const boarUnlocked = (born: number) => (born >= 8 ? Math.min(boarPool.count, 1 + Math.floor((born - 8) / 3)) : 0);
  const deerUnlocked = (born: number) => (born >= 10 ? Math.min(deerPool.count, 1 + Math.floor((born - 10) / 2)) : 0);
  const berriesUnlocked = (built: BuiltMap) => {
    if (millBuilt) return true;
    for (let i = 0; i < MILL_IDS.length; i++) {
      if ((built.get(MILL_IDS[i]!) ?? 0) > 0) {
        millBuilt = true;
        return true;
      }
    }
    return false;
  };

  function drawPoolObj(pool: FoodPool, wantGross: number, yieldMul: number, unlockedCount: number, at: number): number {
    if (wantGross <= EPS || pool.remaining <= EPS || unlockedCount <= 0) return 0;
    const unlockedCap = unlockedCount * pool.decayedUnitFood;
    const reachable = Math.max(0, Math.min(pool.remaining, unlockedCap - pool.drawnGross));
    const drawn = Math.min(wantGross, reachable);
    if (drawn <= EPS) return 0;
    pool.remaining = Math.max(0, pool.remaining - drawn);
    pool.drawnGross += drawn;
    const actual = drawn * yieldMul;
    pool.gathered += actual;
    if (pool.remaining <= EPS && pool.depletedAt === null) pool.depletedAt = r1(at);
    return actual;
  }

  function collectMeat(
    task: 'sheep' | 'boar' | 'deer' | 'hunt',
    wantGross: number,
    sheepYieldMul: number,
    huntYieldMul: number,
    born: number,
    at: number,
  ): number {
    if (sheepPool.remaining <= EPS && boarPool.remaining <= EPS && deerPool.remaining <= EPS) return 0;
    let left = wantGross;
    let actual = 0;
    const order = MEAT_ORDER[task];
    for (let i = 0; i < 3; i++) {
      if (left <= EPS) break;
      const kind = order[i]!;
      let got: number;
      let mul: number;
      if (kind === 'sheep') {
        mul = sheepYieldMul;
        got = drawPoolObj(sheepPool, left, mul, sheepPool.count, at);
      } else if (kind === 'boar') {
        mul = huntYieldMul;
        got = drawPoolObj(boarPool, left, mul, boarUnlocked(born), at);
      } else {
        mul = huntYieldMul;
        got = drawPoolObj(deerPool, left, mul, deerUnlocked(born), at);
      }
      if (got > EPS) {
        actual += got;
        left = Math.max(0, left - got / Math.max(mul, EPS));
      }
    }
    return actual;
  }

  function collectNatural(
    task: Task,
    gained: number,
    yieldMul: number,
    sheepYieldMul: number,
    huntYieldMul: number,
    born: number,
    built: BuiltMap,
    at: number,
  ): number {
    if (gained <= EPS) return 0;
    const wantGross = gained / Math.max(yieldMul, EPS);
    if (task === 'berries') return berriesUnlocked(built) ? drawPoolObj(berriesPool, wantGross, yieldMul, berriesPool.count, at) : 0;
    if (task !== 'sheep' && task !== 'boar' && task !== 'deer' && task !== 'hunt') return gained;
    return collectMeat(task, wantGross, sheepYieldMul, huntYieldMul, born, at);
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
    if (want <= EPS) {
      drawOut.gained = 0;
      drawOut.depleted = false;
      return drawOut;
    }
    if (task === 'berries') {
      if (!berriesUnlocked(built)) {
        drawOut.gained = 0;
        drawOut.depleted = false;
        return drawOut;
      }
      drawOut.gained = berriesPool.remaining <= EPS ? 0 : drawPoolObj(berriesPool, want / Math.max(yieldMul, EPS), yieldMul, berriesPool.count, at);
      drawOut.depleted = berriesPool.remaining <= EPS;
      return drawOut;
    }
    const gained =
      task === 'sheep' || task === 'boar' || task === 'deer' || task === 'hunt'
        ? collectMeat(task, want / Math.max(yieldMul, EPS), sheepYieldMul, huntYieldMul, born, at)
        : want;
    drawOut.gained = gained;
    drawOut.depleted = gained + EPS < want;
    return drawOut;
  }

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
        if (plot.reseedLeft > 0) {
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

  function drawNaturalByIdx(
    ti: number,
    want: number,
    yieldMul: number,
    sheepYieldMul: number,
    huntYieldMul: number,
    born: number,
    built: BuiltMap,
    at: number,
  ): { gained: number; depleted: boolean } {
    if (want <= EPS) {
      drawOut.gained = 0;
      drawOut.depleted = false;
      return drawOut;
    }
    if (ti === 4) {
      if (!berriesUnlocked(built)) {
        drawOut.gained = 0;
        drawOut.depleted = false;
        return drawOut;
      }
      drawOut.gained = berriesPool.remaining <= EPS ? 0 : drawPoolObj(berriesPool, want / Math.max(yieldMul, EPS), yieldMul, berriesPool.count, at);
      drawOut.depleted = berriesPool.remaining <= EPS;
      return drawOut;
    }
    if (sheepPool.remaining <= EPS && boarPool.remaining <= EPS && deerPool.remaining <= EPS) {
      drawOut.gained = 0;
      drawOut.depleted = true;
      return drawOut;
    }
    const wantGross = want / Math.max(yieldMul, EPS);
    let left = wantGross;
    let actual = 0;
    if (ti === 0 || ti === 3) {
      if (sheepPool.remaining > EPS) {
        const got = drawPoolObj(sheepPool, left, sheepYieldMul, sheepPool.count, at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(sheepYieldMul, EPS));
        }
      }
      if (left > EPS && boarPool.remaining > EPS) {
        const got = drawPoolObj(boarPool, left, huntYieldMul, boarUnlocked(born), at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(huntYieldMul, EPS));
        }
      }
      if (left > EPS && deerPool.remaining > EPS) {
        const got = drawPoolObj(deerPool, left, huntYieldMul, deerUnlocked(born), at);
        if (got > EPS) actual += got;
      }
    } else if (ti === 1) {
      if (boarPool.remaining > EPS) {
        const got = drawPoolObj(boarPool, left, huntYieldMul, boarUnlocked(born), at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(huntYieldMul, EPS));
        }
      }
      if (left > EPS && sheepPool.remaining > EPS) {
        const got = drawPoolObj(sheepPool, left, sheepYieldMul, sheepPool.count, at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(sheepYieldMul, EPS));
        }
      }
      if (left > EPS && deerPool.remaining > EPS) {
        const got = drawPoolObj(deerPool, left, huntYieldMul, deerUnlocked(born), at);
        if (got > EPS) actual += got;
      }
    } else {
      if (deerPool.remaining > EPS) {
        const got = drawPoolObj(deerPool, left, huntYieldMul, deerUnlocked(born), at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(huntYieldMul, EPS));
        }
      }
      if (left > EPS && boarPool.remaining > EPS) {
        const got = drawPoolObj(boarPool, left, huntYieldMul, boarUnlocked(born), at);
        if (got > EPS) {
          actual += got;
          left = Math.max(0, left - got / Math.max(huntYieldMul, EPS));
        }
      }
      if (left > EPS && sheepPool.remaining > EPS) {
        const got = drawPoolObj(sheepPool, left, sheepYieldMul, sheepPool.count, at);
        if (got > EPS) actual += got;
      }
    }
    drawOut.gained = actual;
    drawOut.depleted = actual + EPS < want;
    return drawOut;
  }

  function drawFarmSingle(workerId: number, want: number): { gained: number; depleted: boolean } {
    if (want <= EPS || activeFarmCount === 0) {
      drawOut.gained = 0;
      drawOut.depleted = false;
      return drawOut;
    }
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
      if (!target) {
        drawOut.gained = 0;
        drawOut.depleted = false;
        return drawOut;
      }
      target.ownerWorkerId = workerId;
      plotByWorker[workerId] = target;
    }
    const drawn = Math.min(target.remainingFood, want);
    target.remainingFood -= drawn;
    if (target.remainingFood <= EPS) {
      target.remainingFood = 0;
      target.active = false;
      target.ownerWorkerId = null;
      plotByWorker[workerId] = undefined;
      activeFarmCount--;
      drawOut.gained = drawn;
      drawOut.depleted = true;
      return drawOut;
    }
    drawOut.gained = drawn;
    drawOut.depleted = false;
    return drawOut;
  }

  function releaseFarmPlot(workerId: number) {
    const plot = plotByWorker[workerId];
    if (plot) {
      if (plot.ownerWorkerId === workerId) plot.ownerWorkerId = null;
      plotByWorker[workerId] = undefined;
    }
  }

  function farmRemaining(workerId: number): number {
    const plot = plotByWorker[workerId];
    if (plot && plot.active && plot.remainingFood > EPS && plot.ownerWorkerId === workerId) {
      return plot.remainingFood;
    }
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
      if (plot.remainingFood <= EPS) {
        plot.remainingFood = 0;
        plot.active = false;
        if (plot.ownerWorkerId !== null) {
          plotByWorker[plot.ownerWorkerId] = undefined;
          plot.ownerWorkerId = null;
        }
        activeFarmCount--;
      }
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

  function advanceReseeding(dt: number) {
    if (reseedingFarmCount === 0 || dt <= 0) return;
    for (let i = 0; i < farmPlots.length; i++) {
      const plot = farmPlots[i]!;
      if (plot.reseedLeft > 0) plot.reseedLeft = Math.max(0, plot.reseedLeft - dt);
    }
  }

  const poolTrace = (pool: FoodPool) => ({
    remaining: Math.max(0, r3(pool.remaining)),
    depletedAt: pool.depletedAt,
    gathered: r3(pool.gathered),
  });

  function naturalReachable(ti: number, yieldMul: number, sheepYieldMul: number, huntYieldMul: number, born: number, built: BuiltMap): number {
    if (ti === 4) {
      if (!berriesUnlocked(built)) return -2;
      return berriesPool.remaining > EPS ? berriesPool.remaining * yieldMul : -3;
    }
    const sheepRem = sheepPool.remaining > EPS ? sheepPool.remaining : 0;
    const bu = boarUnlocked(born);
    const boarRem = bu > 0 && boarPool.remaining > EPS ? Math.max(0, Math.min(boarPool.remaining, bu * boarPool.decayedUnitFood - boarPool.drawnGross)) : 0;
    const du = deerUnlocked(born);
    const deerRem = du > 0 && deerPool.remaining > EPS ? Math.max(0, Math.min(deerPool.remaining, du * deerPool.decayedUnitFood - deerPool.drawnGross)) : 0;
    if (sheepRem <= EPS && boarRem <= EPS && deerRem <= EPS) return -3;
    if (ti === 0 || ti === 3) {
      if (sheepRem > EPS) return sheepYieldMul === yieldMul ? sheepRem * yieldMul : 0;
      if (boarRem > EPS) return huntYieldMul === yieldMul ? boarRem * yieldMul : 0;
      return huntYieldMul === yieldMul ? deerRem * yieldMul : 0;
    }
    if (ti === 1) {
      if (boarRem > EPS) return huntYieldMul === yieldMul ? boarRem * yieldMul : 0;
      if (sheepRem > EPS) return sheepYieldMul === yieldMul ? sheepRem * yieldMul : 0;
      return huntYieldMul === yieldMul ? deerRem * yieldMul : 0;
    }
    if (ti === 2) {
      if (deerRem > EPS) return huntYieldMul === yieldMul ? deerRem * yieldMul : 0;
      if (boarRem > EPS) return huntYieldMul === yieldMul ? boarRem * yieldMul : 0;
      return sheepYieldMul === yieldMul ? sheepRem * yieldMul : 0;
    }
    return 0;
  }

  return {
    noteFarmPaid(at: number) {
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
    hasPendingFarmWork: (allocFarm: number) => allocFarm > activeFarmCount + reseedingFarmCount && farmPlots.length > activeFarmCount + reseedingFarmCount,
    minReseedLeftSec,
    advanceReseeding,
    naturalFoodState: () => pools,
    farmState: () => ({ plots: farmPlots, reseedCount, fallowVillagerSeconds, firstFarmPaidAt, firstFarmCompletedAt }),
    farmTrace() {
      let activeAtEnd = 0;
      for (let i = 0; i < farmPlots.length; i++) if (farmPlots[i]!.active) activeAtEnd++;
      return {
        built: farmPlots.length,
        reseedCount,
        fallowVillagerSeconds: r1(fallowVillagerSeconds),
        activeAtEnd,
        firstPaidAt: firstFarmPaidAt,
        firstCompletedAt: firstFarmCompletedAt,
      };
    },
    naturalFoodTrace: () => ({
      sheep: poolTrace(pools.sheep),
      boar: poolTrace(pools.boar),
      berries: poolTrace(pools.berries),
      deer: poolTrace(pools.deer),
    }),
  };
}
