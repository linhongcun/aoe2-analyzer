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
  const farmPlots: FarmPlot[] = [];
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

  const boarUnlocked = (born: number) => (born >= 8 ? Math.min(pools.boar.count, 1 + Math.floor((born - 8) / 3)) : 0);
  const deerUnlocked = (born: number) => (born >= 10 ? Math.min(pools.deer.count, 1 + Math.floor((born - 10) / 2)) : 0);
  const berriesUnlocked = (built: BuiltMap) => MILL_IDS.some((id) => (built.get(id) ?? 0) > 0);

  function drawPool(kind: FoodKind, wantGross: number, yieldMul: number, unlockedCount: number, at: number): number {
    const pool = pools[kind];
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
    if (task === 'berries') return berriesUnlocked(built) ? drawPool('berries', wantGross, yieldMul, pools.berries.count, at) : 0;
    if (task !== 'sheep' && task !== 'boar' && task !== 'deer' && task !== 'hunt') return gained;
    let left = wantGross;
    let actual = 0;
    for (const kind of MEAT_ORDER[task]) {
      if (left <= EPS) break;
      const mul = kind === 'sheep' ? sheepYieldMul : huntYieldMul;
      const unlocked = kind === 'sheep' ? pools.sheep.count : kind === 'boar' ? boarUnlocked(born) : deerUnlocked(born);
      const got = drawPool(kind, left, mul, unlocked, at);
      if (got > EPS) {
        actual += got;
        left = Math.max(0, left - got / Math.max(mul, EPS));
      }
    }
    return actual;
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
    if (want <= EPS) return { gained: 0, depleted: false };
    if (task === 'berries') {
      if (!berriesUnlocked(built)) return { gained: 0, depleted: false };
      const gained = drawPool('berries', want / Math.max(yieldMul, EPS), yieldMul, pools.berries.count, at);
      return { gained, depleted: pools.berries.remaining <= EPS };
    }
    const gained = collectNatural(task, want, yieldMul, sheepYieldMul, huntYieldMul, born, built, at);
    return { gained, depleted: gained + EPS < want };
  }

  function tickFarms(allocFarm: number, woodCost: number, stock: Stock, tick: number, completedTechs: ReadonlySet<number>) {
    let activeCount = 0;
    let reseedingCount = 0;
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
        }
      }
      if (plot.active) activeCount++;
      else if (plot.reseedLeft > 0) reseedingCount++;
    }
    let need = allocFarm - activeCount - reseedingCount;
    if (need <= 0) return;
    let fallow = 0;
    for (let i = 0; i < farmPlots.length && need > 0; i++) {
      const plot = farmPlots[i]!;
      if (plot.active || plot.reseedLeft > 0) continue;
      if (stock.wood + EPS >= woodCost) {
        stock.wood -= woodCost;
        plot.reseedLeft = farm.buildTime;
      } else fallow++;
      need--;
    }
    if (fallow > 0) fallowVillagerSeconds += fallow * tick;
  }

  function drawFarmSingle(workerId: number, want: number): { gained: number; depleted: boolean } {
    if (want <= EPS || farmPlots.length === 0) return { gained: 0, depleted: false };
    let owned: FarmPlot | undefined;
    let free: FarmPlot | undefined;
    for (let i = 0; i < farmPlots.length; i++) {
      const plot = farmPlots[i]!;
      if (!plot.active || plot.remainingFood <= EPS) continue;
      if (plot.ownerWorkerId === workerId) {
        owned = plot;
        break;
      }
      if (!free && plot.ownerWorkerId === null) free = plot;
    }
    const target = owned ?? free;
    if (!target) return { gained: 0, depleted: false };
    target.ownerWorkerId = workerId;
    const drawn = Math.min(target.remainingFood, want);
    target.remainingFood -= drawn;
    if (target.remainingFood <= EPS) {
      target.remainingFood = 0;
      target.active = false;
      target.ownerWorkerId = null;
      return { gained: drawn, depleted: true };
    }
    return { gained: drawn, depleted: false };
  }

  function releaseFarmPlot(workerId: number) {
    for (let i = 0; i < farmPlots.length; i++) {
      const plot = farmPlots[i]!;
      if (plot.ownerWorkerId === workerId) plot.ownerWorkerId = null;
    }
  }

  function collectFarm(count: number, ratePerSec: number, tick: number): number {
    if (count <= 0 || farmPlots.length === 0) return 0;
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
      }
    }
    return actual;
  }

  const poolTrace = (pool: FoodPool) => ({
    remaining: Math.max(0, r3(pool.remaining)),
    depletedAt: pool.depletedAt,
    gathered: r3(pool.gathered),
  });

  return {
    noteFarmPaid(at: number) {
      firstFarmPaidAt ??= r1(at);
    },
    addFarmPlot(completedTechs: ReadonlySet<number>, at: number) {
      const capacity = farmCapacity(completedTechs);
      farmPlots.push({ remainingFood: capacity, capacity, active: true, reseedLeft: 0, ownerWorkerId: null });
      firstFarmCompletedAt ??= r1(at);
    },
    collectNatural,
    drawNaturalSingle,
    tickFarms,
    collectFarm,
    drawFarmSingle,
    releaseFarmPlot,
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
