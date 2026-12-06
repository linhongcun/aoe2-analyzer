import { expect } from 'vitest';
import { ECO } from '../../src/data/eco';
import type { extractMapGoldRelocateDefaults } from '../../src/domain/buildHarassment';
import { createHarassmentRuntime, createSimResourceLedger } from '../../src/domain/buildHarassmentRuntime';
import type { HarassmentEvent, HarassmentLedgerSnapshot } from '../../src/domain/buildHarassmentTypes';
import type { Task } from '../../src/domain/buildOrder';
import { resolveCivBuildingQuote, type Res, type Stock } from '../../src/domain/buildSim';
import type { resolveSiteDistances } from '../../src/domain/buildSimPhysics';
import { createWorkerPool, WorkerPhase } from '../../src/domain/buildSimWorkers';

export const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];

export function assertLedgerConservation(snap: HarassmentLedgerSnapshot, tag: string) {
  for (const r of RES4) {
    expect(snap.harassmentDiscarded[r], `${tag} harassmentDiscarded.${r}`).toBe(0);
    expect(snap.stock[r], `${tag} stock.${r} >= 0`).toBeGreaterThanOrEqual(-1e-6);
    expect(snap.deposited[r] + snap.inHand[r], `${tag} gathered.${r}`).toBeCloseTo(snap.gatheredTotal[r], 5);
    const balance = snap.start[r] + snap.deposited[r] + snap.grants[r] + snap.techReward[r] + snap.marketNet[r] - snap.spentTotal[r];
    expect(snap.stock[r], `${tag} balance.${r}`).toBeCloseTo(balance, 5);
  }
}

/** 独立微环境物理引擎测试夹具（精确复现运营算例 2 与算例 3）。 */
export function runIsolatedPoolScenario(opts: {
  workers: { task: Task; carried?: number; insideGold?: number }[];
  startStock: Stock;
  sd: ReturnType<typeof resolveSiteDistances>;
  walkTiles: number;
  hasWoodCamp?: boolean;
  hasMainGoldCamp?: boolean;
  hasStoneCamp?: boolean;
  events: readonly HarassmentEvent[];
  civ?: string;
  mapGoldDefaults?: ReturnType<typeof extractMapGoldRelocateDefaults>;
  endSec: number;
  castleGoalGold?: number;
  spawnEvents?: { atSec: number; task: Task }[];
  transferEvents?: { atSec: number; from: Task; to: Task; count: number }[];
}) {
  const TICK = 0.1;
  const speed = 0.8;
  const civ = opts.civ ?? 'Generic';
  const alloc: Record<Task, number> = {
    sheep: 0,
    boar: 0,
    deer: 0,
    hunt: 0,
    berries: 0,
    farm: 0,
    fish: 0,
    wood: 0,
    gold: 0,
    stone: 0,
    build: 0,
  };
  const stock: Stock = { ...opts.startStock };
  const ledger = createSimResourceLedger(stock);
  const pool = createWorkerPool(alloc, opts.sd, speed, (r, amt) => ledger.onNonHarassmentDiscard(r, amt));
  let insideGoldMined = 0;
  let stoneMined = 0;
  const depositTimesGold: number[] = [];
  let goldDepositsSinceStart = 0;
  let tickNow = 0;

  let rt: ReturnType<typeof createHarassmentRuntime> | null = null;
  const onDeposit = (task: Task, res: Res, amount: number, insideGoldPart?: number) => {
    stock[res] += amount;
    ledger.onDeposit(res, amount);
    if (res === 'gold' && task === 'gold') {
      goldDepositsSinceStart += amount;
      depositTimesGold.push(Math.round(tickNow * 10) / 10);
      if (insideGoldPart !== undefined) {
        insideGoldMined += insideGoldPart;
        rt?.recordOutsideThirdGold(Math.max(0, amount - insideGoldPart), Math.max(0, amount - insideGoldPart));
      } else {
        insideGoldMined += amount;
      }
    }
    if (res === 'stone' && task === 'stone') stoneMined += amount;
  };

  for (const wSpec of opts.workers) {
    pool.spawn(wSpec.task, 0, 0);
    const w = pool.workers.at(-1)!;
    w.phase = WorkerPhase.Gathering;
    w.walkLeft = 0;
    w.walkTotal = 0;
    if (wSpec.carried) {
      w.carried = wSpec.carried;
      w.insideGoldCarried = wSpec.insideGold ?? (wSpec.task === 'gold' ? wSpec.carried : 0);
    }
  }

  const refreshCache = () => {
    pool.ensureCache((task) => {
      if (task === 'wood') {
        const d = opts.hasWoodCamp ? opts.walkTiles / speed : opts.sd.wood / speed;
        return { fillRate: 0.39, carryCap: 10, dropSec: d, directDeposit: false };
      }
      if (task === 'gold') {
        const dTiles = rt?.isSecondaryGoldActive()
          ? rt.isSecondaryGoldCampCompleted()
            ? opts.walkTiles
            : rt.secondaryGoldToTcTiles()
          : opts.hasMainGoldCamp
            ? opts.walkTiles
            : opts.sd.gold;
        return { fillRate: 0.38, carryCap: 10, dropSec: dTiles / speed, directDeposit: false };
      }
      if (task === 'stone') {
        const d = opts.hasStoneCamp ? opts.walkTiles / speed : opts.sd.stone / speed;
        return { fillRate: 0.36, carryCap: 10, dropSec: d, directDeposit: false };
      }
      return { fillRate: 0.33, carryCap: 10, dropSec: 0, directDeposit: false };
    });
  };

  if (opts.events.length > 0) {
    rt = createHarassmentRuntime({
      events: opts.events,
      civ,
      siteDistances: opts.sd,
      nearTiles: 2,
      walkTiles: opts.walkTiles,
      mapGoldDefaults: opts.mapGoldDefaults,
      pool,
      ledger,
      initialStock: stock,
      getVillagerSpeed: () => speed,
      getGoldCarryCap: () => 10,
      getCampCost: (id) => resolveCivBuildingQuote(civ, ECO, id, 1).cost,
      getCampBuildTime: (id) => resolveCivBuildingQuote(civ, ECO, id, 1).buildTime,
      getBuilderMultiplier: () => resolveCivBuildingQuote(civ, ECO, 584, 1).builderMultiplier,
      getSettlementPopBonus: () => 5,
      afford: (c) => RES4.every((r) => stock[r] + 1e-9 >= c[r]),
      pay: (c) => {
        for (const r of RES4) stock[r] -= c[r];
        ledger.onSpend(c, true);
      },
      onCampBuildingBuilt: () => undefined,
      onDeposit,
    });
  }

  let castleClickAt: number | null = null;
  const totalTicks = Math.round(opts.endSec / TICK);
  const spawnQueue = [...(opts.spawnEvents ?? [])];
  const transferQueue = [...(opts.transferEvents ?? [])];

  for (let step = 0; step < totalTicks; step++) {
    const t = Math.round(step * TICK * 10) / 10;
    const tEnd = Math.round((t + TICK) * 10) / 10;
    tickNow = tEnd;
    refreshCache();
    rt?.tickBeforeActions(t);
    while (spawnQueue.length > 0 && spawnQueue[0]!.atSec <= t + 1e-9) {
      const sp = spawnQueue.shift()!;
      pool.spawn(sp.task, t, speed);
    }
    while (transferQueue.length > 0 && transferQueue[0]!.atSec <= t + 1e-9) {
      const tr = transferQueue.shift()!;
      pool.transfer([tr.from], tr.to, tr.count, t, speed);
    }
    refreshCache();
    pool.tickWorkers(
      TICK,
      onDeposit,
      undefined,
      rt
        ? {
            speed,
            outsideThirdGoldActive: rt.isOutsideThirdGoldActive(),
            secondaryGoldPendingArrival: rt.isSecondaryGoldActive() && !rt.isSecondaryGoldCampCompleted(),
            stepCtx: rt.makeWorkerTickCtx(tEnd),
          }
        : undefined,
    );
    rt?.postWorkersTick(tEnd, stock);
    expect(pool.verifyAllocInvariant(), `alloc invariant at t=${tEnd}`).toBe(true);
    if (opts.castleGoalGold !== undefined && castleClickAt === null && stock.gold + 1e-9 >= opts.castleGoalGold) {
      castleClickAt = tEnd;
    }
  }

  const endSnap = ledger.snapshot(opts.endSec, stock, pool.sumCarriedByRes());
  assertLedgerConservation(endSnap, 'isolated');
  return {
    stock,
    endSnap,
    report: rt?.finish(opts.endSec, stock) ?? null,
    castleClickAt,
    castleReachAt: castleClickAt !== null ? Math.round((castleClickAt + 160) * 10) / 10 : null,
    insideGoldMined,
    stoneMined,
    goldDepositsSinceStart,
    depositTimesGold,
    pool,
  };
}
