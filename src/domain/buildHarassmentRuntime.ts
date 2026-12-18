/**
 * 外部骚扰运行期调度器与双式资源守恒账本（issue 1954 · 供 issue 1955 三层账本复用）。
 * 纯领域模块：零 React / CORE / ECO / mapModels 依赖。
 */
import type { Task } from './buildOrder';
import type { Res, Stock } from './buildSim';
import type { SiteDistances } from './buildSimPhysics';
import { normalizeMiningDropOffBuilding, resolveGoldRelocateDistances, sortHarassmentEventsDeterministic, type IndexedHarassmentEvent } from './buildHarassment';
import { buildHarassmentReport, createSimResourceLedger, type MutableGoldState, type MutableRaidState, type SimResourceLedger } from './buildHarassmentLedger';
import type { BuildHarassmentReport, HarassmentEvent, HarassmentLedgerSnapshot, HarassmentMapGoldDefaults, HarassmentMultiTcHooks } from './buildHarassmentTypes';
import { TASK_INDEX, WORKER_TASKS, WorkerPhase, type DepositCallback, type WorkerAgent } from './buildSimWorkerTypes';
import {
  applyGoldRelocateToWorkers, applyRaidShelterToWorkers, isHarassmentLockedPhase, isHarassmentProtectedWorker,
  setWorkerPhase, siteToTcTilesForTask, type HarassmentWorkerTickContext, type ShelterDistanceContext,
} from './buildSimWorkerHarassment';

export { createSimResourceLedger, type SimResourceLedger };

const TICK = 0.1, EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const zeroStock = (): Stock => ({ food: 0, wood: 0, gold: 0, stone: 0 });
const cloneStock = (s: Readonly<Stock>): Stock => ({ food: s.food, wood: s.wood, gold: s.gold, stone: s.stone });
const ceilTickSec = (sec: number): number => (sec > EPS ? r1(Math.ceil((sec - EPS) / TICK) * TICK) : 0);
const RES_KEYS: readonly Res[] = ['food', 'wood', 'gold', 'stone'];

export interface HarassmentRuntimePoolApi {
  readonly workers: WorkerAgent[];
  invalidateCache(): void;
  markCampSlotsDirty?(task?: Task): void;
  ensureCampSlotsSynced?(task?: Task): void;
  setSecondaryGoldDistance(tiles: number | null): void;
  depositWorkerNow(w: WorkerAgent, onDeposit: DepositCallback, outsideThirdGoldActive: boolean): number;
  walkWorkerFromGoldToNewTask(w: WorkerAgent, speed: number): void;
  clampGoldWalkToDrop(maxDropSec: number): void;
  sumCarriedByRes(): Stock;
}

export interface HarassmentRuntimeEnv {
  readonly events: readonly HarassmentEvent[];
  readonly civ: string;
  readonly siteDistances: Readonly<SiteDistances>;
  readonly nearTiles: number;
  readonly walkTiles: number;
  readonly mapGoldDefaults?: HarassmentMapGoldDefaults;
  readonly multiTcHooks?: HarassmentMultiTcHooks;
  readonly pool: HarassmentRuntimePoolApi;
  readonly ledger: SimResourceLedger;
  readonly initialStock: Readonly<Stock>;
  readonly getVillagerSpeed: () => number;
  readonly getGoldCarryCap: () => number;
  readonly getCampCost: (buildingId: number) => Stock;
  readonly getCampBuildTime: (buildingId: number) => number;
  readonly getBuilderMultiplier: () => number;
  readonly getSettlementPopBonus: () => number;
  readonly afford: (cost: Stock) => boolean;
  readonly pay: (cost: Stock, buildingId?: number, builderCount?: number) => void;
  readonly onCampBuildingBuilt: (buildingId: number, popAdded: number) => void;
  readonly onSecondaryGoldStart?: () => void;
  readonly onDeposit: DepositCallback;
  readonly lockedOriginCount?: (task: Task) => number;
}

/** 创建外部骚扰确定性运行期状态机（仅在存在活跃骚扰事件时由 buildSim.ts 实例化）。 */
export function createHarassmentRuntime(env: HarassmentRuntimeEnv) {
  const sorted: IndexedHarassmentEvent[] = sortHarassmentEventsDeterministic(env.events);
  const raidByIndex = new Map<number, MutableRaidState>();
  let goldState: MutableGoldState | null = null, nextEventCursor = 0;

  for (const item of sorted) {
    if (item.event.type === 'raid_shelter') {
      raidByIndex.set(item.inputIndex, {
        event: item.event, inputIndex: item.inputIndex, triggered: false, eligibleCount: 0, actualCount: 0, clamped: false, clampReasonZh: null,
        excludedBuildersCount: 0, excludedBorrowedCount: 0, retreatSecPerWorker: 0, shelterSecPerWorker: 0, returnSecPerWorker: 0,
        windowStartSec: item.event.atSec, windowEndSec: item.event.atSec, depositedOnArrival: 0, overlapMerged: false, status: 'after_sim_end',
      });
    } else if (!goldState) {
      const campNorm = normalizeMiningDropOffBuilding(env.civ);
      goldState = {
        event: item.event, inputIndex: item.inputIndex, distances: resolveGoldRelocateDistances(item.event, env.siteDistances, env.mapGoldDefaults),
        campBuildingId: campNorm.buildingId, campBuildingNameZh: campNorm.nameZh, campDefaultPop: campNorm.popBonus,
        triggered: false, relocatedMiners: 0, delayedToFirstArrival: false, relocateSecPerWorker: 0, carriedPreservedGold: 0,
        campCost: zeroStock(), campPaid: false, campPaidAt: null, campCompletedAt: null, campBuildersCount: 0, campBuildTime: 35,
        campBuildProgress: 0, campBuildElapsedSec: 0, campWaitResourceSec: 0, campPopAdded: 0, internalStatus: 'idle',
        outsideThirdGoldMinedGross: 0, outsideThirdGoldMinedNet: 0,
      };
    }
  }

  let secondaryGoldActive = false, secondaryGoldCampCompleted = false, outsideThirdGoldActive = false, hadActivitySinceCapture = false, tickCampBuilders = 0;
  let ledgerAtLastWindowEnd: HarassmentLedgerSnapshot | null = null;
  const workerSec = { retreat: 0, shelter: 0, returnWalk: 0, relocate: 0, buildCamp: 0 };
  const minStockObserved: Stock = cloneStock(env.initialStock);
  const workerLatestRaid = new Map<number, MutableRaidState>();
  const workerActiveRaids = new Map<number, Set<MutableRaidState>>();
  const arrivedSecondaryGold: WorkerAgent[] = [];

  const getShelterCtx = (): ShelterDistanceContext => ({
    siteDistances: env.siteDistances, nearTiles: env.nearTiles, secondaryGoldActive,
    secondaryGoldToTcTiles: goldState ? goldState.distances.secondaryGoldToTcTiles : env.siteDistances.gold,
    multiTcHooks: env.multiTcHooks,
  });

  const assignGatherOrDrop = (w: WorkerAgent, goldCap: number, dropSec: number) =>
    w.carried >= goldCap - EPS && goldCap > EPS && dropSec > EPS
      ? setWorkerPhase(w, WorkerPhase.WalkToDrop, dropSec, 0)
      : setWorkerPhase(w, WorkerPhase.Gathering);

  const startBuildingWithWorkers = (gs: MutableGoldState, candidates: readonly WorkerAgent[], atSec: number) => {
    const cost = env.getCampCost(gs.campBuildingId);
    const sortedCands = [...candidates].sort((a, b) => a.id - b.id);
    const builderCount = (gs.campBuildersCount = Math.min(sortedCands.length, 4));
    env.pay(cost, gs.campBuildingId, builderCount);
    env.multiTcHooks?.onSecondaryCampSpend?.(cloneStock(cost), gs.campBuildingId, atSec);
    Object.assign(gs, { campCost: cloneStock(cost), campBuildTime: env.getCampBuildTime(gs.campBuildingId), campPaid: true, campPaidAt: atSec, internalStatus: 'building' });
    const goldCap = env.getGoldCarryCap(), speed = env.getVillagerSpeed();
    const secDropSec = speed > EPS ? gs.distances.secondaryGoldToTcTiles / speed : 0;
    for (let i = 0; i < sortedCands.length; i++) {
      const w = sortedCands[i]!;
      if (i < builderCount) { setWorkerPhase(w, WorkerPhase.BuildSecondaryCamp); w.carryTaskIdx = TASK_INDEX.gold; }
      else assignGatherOrDrop(w, goldCap, secDropSec);
    }
    env.pool.markCampSlotsDirty?.('gold');
    hadActivitySinceCapture = true;
  };

  const releaseArrivedToGather = (gs: MutableGoldState, arrived: readonly WorkerAgent[]) => {
    const goldCap = env.getGoldCarryCap(), speed = env.getVillagerSpeed();
    const fallbackDropSec = speed > EPS ? (secondaryGoldCampCompleted ? env.walkTiles : gs.distances.secondaryGoldToTcTiles) / speed : 0;
    for (let i = 0; i < arrived.length; i++) setWorkerPhase(arrived[i]!, WorkerPhase.Gathering);
    env.pool.markCampSlotsDirty?.('gold');
    env.pool.ensureCampSlotsSynced?.('gold');
    for (let i = 0; i < arrived.length; i++) {
      const w = arrived[i]!;
      const dSec = secondaryGoldCampCompleted && (w.dropSecOverride ?? -1) >= 0 ? w.dropSecOverride! : fallbackDropSec;
      assignGatherOrDrop(w, goldCap, dSec);
    }
  };

  const triggerRaidEvent = (rs: MutableRaidState, t: number) => {
    rs.triggered = true;
    const ev = rs.event;
    if (ev.count === 0 || ev.durationSec === 0) { rs.status = 'skipped_zero'; rs.windowStartSec = rs.windowEndSec = ev.atSec; return; }
    const speed = env.getVillagerSpeed(), shelterCtx = getShelterCtx();
    const res = applyRaidShelterToWorkers(env.pool.workers, ev, t, speed, shelterCtx, (w) => env.pool.depositWorkerNow(w, env.onDeposit, outsideThirdGoldActive));
    rs.eligibleCount = res.eligibleCount; rs.actualCount = res.actualCount; rs.excludedBorrowedCount = res.excludedBorrowedCount;
    rs.excludedBuildersCount = res.excludedBuildersCount + (env.lockedOriginCount?.(ev.task) ?? 0);
    rs.overlapMerged = res.overlapMerged; rs.depositedOnArrival += res.immediateDeposited;

    if (res.actualCount === 0) {
      rs.status = 'zero_eligible'; rs.clamped = false; rs.windowStartSec = rs.windowEndSec = ev.atSec;
      rs.clampReasonZh = rs.excludedBuildersCount > 0 || rs.excludedBorrowedCount > 0
        ? `当刻该工种无合资格在岗农民（排除施工锁定 ${rs.excludedBuildersCount} 人、借工 ${rs.excludedBorrowedCount} 人）` : '当刻该工种无在岗农民';
      return;
    }
    const oneWay = speed > EPS ? ceilTickSec(siteToTcTilesForTask(ev.task, shelterCtx) / speed) : 0;
    rs.retreatSecPerWorker = rs.returnSecPerWorker = oneWay; rs.shelterSecPerWorker = ev.durationSec;
    rs.windowStartSec = ev.atSec; rs.windowEndSec = r1(ev.atSec + oneWay + ev.durationSec + oneWay);
    rs.clamped = res.actualCount < ev.count; rs.status = rs.clamped ? 'clamped' : 'executed';
    if (rs.clamped) {
      const excl = [rs.excludedBuildersCount > 0 && `排除施工锁定 ${rs.excludedBuildersCount} 人`, rs.excludedBorrowedCount > 0 && `排除借工 ${rs.excludedBorrowedCount} 人`].filter(Boolean);
      rs.clampReasonZh = `请求 ${ev.count} 人，当刻合资格仅 ${res.eligibleCount} 人，已夹紧为 ${res.actualCount} 人${excl.length ? `（${excl.join('，')}）` : ''}`;
    }
    for (const wid of res.affectedWorkerIds) {
      workerLatestRaid.set(wid, rs);
      let set = workerActiveRaids.get(wid);
      if (!set) workerActiveRaids.set(wid, (set = new Set()));
      set.add(rs);
    }
    env.pool.markCampSlotsDirty?.(ev.task);
    hadActivitySinceCapture = true;
  };

  const triggerGoldRelocateEvent = (gs: MutableGoldState) => {
    gs.triggered = true; secondaryGoldActive = true; secondaryGoldCampCompleted = false;
    outsideThirdGoldActive = gs.distances.isOutsideWallThirdGold || Boolean(gs.distances.excludesInsideGoldCap);
    env.onSecondaryGoldStart?.();
    env.pool.setSecondaryGoldDistance(gs.distances.secondaryGoldToTcTiles);
    env.pool.invalidateCache();
    const speed = env.getVillagerSpeed(), relocateSec = speed > EPS ? gs.distances.relocateWalkTiles / speed : 0;
    gs.relocateSecPerWorker = ceilTickSec(relocateSec);
    gs.campCost = cloneStock(env.getCampCost(gs.campBuildingId));
    gs.campBuildTime = env.getCampBuildTime(gs.campBuildingId);
    const res = applyGoldRelocateToWorkers(env.pool.workers, relocateSec);
    env.pool.markCampSlotsDirty?.('gold');
    gs.relocatedMiners = res.relocatedMiners; gs.carriedPreservedGold = res.carriedPreservedGold;
    gs.delayedToFirstArrival = res.relocatedMiners === 0;
    gs.internalStatus = gs.event.campStrategy === 'walk_tc' ? 'walk_tc' : 'pending_arrival';
    arrivedSecondaryGold.push(...res.immediateArrivals);
    if (res.relocatedMiners > 0) hadActivitySinceCapture = true;
  };

  const tickBeforeActions = (t: number) => {
    while (nextEventCursor < sorted.length && sorted[nextEventCursor]!.event.atSec <= t + EPS) {
      const item = sorted[nextEventCursor++]!;
      if (item.event.type === 'raid_shelter') { const rs = raidByIndex.get(item.inputIndex); if (rs && !rs.triggered) triggerRaidEvent(rs, t); }
      else if (goldState && !goldState.triggered) triggerGoldRelocateEvent(goldState);
    }
    if (goldState && goldState.internalStatus === 'waiting_resources') {
      const cost = env.getCampCost(goldState.campBuildingId);
      const onSite = env.pool.workers.filter((w) => !w.borrowed && w.taskIdx === TASK_INDEX.gold && !isHarassmentProtectedWorker(w));
      if (env.afford(cost) && onSite.length > 0) startBuildingWithWorkers(goldState, onSite, r1(t));
      else goldState.campWaitResourceSec += TICK;
    }
  };

  const makeWorkerTickCtx = (tickEnd: number): HarassmentWorkerTickContext => ({
    tick: TICK, tickEnd, speed: env.getVillagerSpeed(), shelterCtx: getShelterCtx(),
    secondaryGoldPendingArrival: goldState !== null && goldState.internalStatus === 'pending_arrival',
    onRetreatDeposit: (w) => env.pool.depositWorkerNow(w, env.onDeposit, outsideThirdGoldActive),
    onRecordWorkerSec: (bucket, amount) => { workerSec[bucket] += amount; hadActivitySinceCapture = true; },
    onRetreatArrived: (workerId, deposited) => { const rs = workerLatestRaid.get(workerId); if (rs && deposited > EPS) rs.depositedOnArrival += deposited; },
    onReturnCompleted: (workerId, atEnd, taskIdx) => {
      const set = workerActiveRaids.get(workerId);
      if (set) { for (const rs of set) if (atEnd > rs.windowEndSec) rs.windowEndSec = atEnd; workerActiveRaids.delete(workerId); }
      workerLatestRaid.delete(workerId);
      env.pool.markCampSlotsDirty?.(taskIdx !== undefined ? WORKER_TASKS[taskIdx] : undefined);
    },
    onArrivedSecondaryGold: (w) => { if (!arrivedSecondaryGold.includes(w)) arrivedSecondaryGold.push(w); },
    onCampBuilderTick: () => { tickCampBuilders++; },
  });

  const postWorkersTick = (tickEnd: number, stock: Readonly<Stock>) => {
    if (goldState && goldState.internalStatus === 'building' && tickCampBuilders > 0) {
      goldState.campBuildProgress += goldState.campBuildTime > EPS ? (TICK * (tickCampBuilders + 2) * env.getBuilderMultiplier()) / (3 * goldState.campBuildTime) : 1;
      goldState.campBuildElapsedSec += TICK;
      if (goldState.campBuildProgress >= 1 - EPS) {
        secondaryGoldCampCompleted = true; goldState.campCompletedAt = tickEnd;
        goldState.internalStatus = goldState.campWaitResourceSec > EPS ? 'completed_after_wait' : 'completed';
        const popAdded = (goldState.campPopAdded = goldState.campBuildingId === 2556 ? env.getSettlementPopBonus() || goldState.campDefaultPop || 5 : 0);
        env.onCampBuildingBuilt(goldState.campBuildingId, popAdded);
        env.pool.invalidateCache();
        const speed = env.getVillagerSpeed();
        for (const w of env.pool.workers) {
          if (w.phase !== WorkerPhase.BuildSecondaryCamp) continue;
          if (w.carried > EPS) env.pool.depositWorkerNow(w, env.onDeposit, outsideThirdGoldActive);
          w.carryTaskIdx = w.taskIdx;
          if (w.taskIdx === TASK_INDEX.gold) setWorkerPhase(w, WorkerPhase.Gathering);
          else env.pool.walkWorkerFromGoldToNewTask(w, speed);
        }
        env.pool.markCampSlotsDirty?.('gold');
        if (speed > EPS) env.pool.clampGoldWalkToDrop(env.walkTiles / speed);
      }
    }
    if (goldState && goldState.internalStatus === 'pending_arrival' && arrivedSecondaryGold.length === 0) {
      for (const w of env.pool.workers) if (!w.borrowed && w.taskIdx === TASK_INDEX.gold && w.phase === WorkerPhase.Gathering) arrivedSecondaryGold.push(w);
    }
    if (goldState && arrivedSecondaryGold.length > 0) {
      if (goldState.internalStatus === 'pending_arrival' && !goldState.campPaid) {
        const cost = env.getCampCost(goldState.campBuildingId);
        goldState.campCost = cloneStock(cost);
        if (env.afford(cost)) startBuildingWithWorkers(goldState, arrivedSecondaryGold, tickEnd);
        else { goldState.internalStatus = 'waiting_resources'; releaseArrivedToGather(goldState, arrivedSecondaryGold); }
      } else releaseArrivedToGather(goldState, arrivedSecondaryGold);
    }
    tickCampBuilders = 0; arrivedSecondaryGold.length = 0;
    for (const r of RES_KEYS) if (stock[r] < minStockObserved[r]) minStockObserved[r] = stock[r];
    if (hadActivitySinceCapture && !env.pool.workers.some((w) => !w.borrowed && isHarassmentLockedPhase(w.phase))) {
      ledgerAtLastWindowEnd = env.ledger.snapshot(tickEnd, stock, env.pool.sumCarriedByRes());
      hadActivitySinceCapture = false;
    }
  };

  return {
    tickBeforeActions, makeWorkerTickCtx, postWorkersTick,
    recordOutsideThirdGold: (gross: number, net: number) => {
      if (!goldState?.distances.isOutsideWallThirdGold) return;
      if (gross > EPS) goldState.outsideThirdGoldMinedGross += gross;
      if (net > EPS) goldState.outsideThirdGoldMinedNet += net;
    },
    finish: (endSec: number, stock: Readonly<Stock>): BuildHarassmentReport =>
      buildHarassmentReport({
        events: env.events, raidByIndex, goldState, secondaryGoldActive, workerSec, minStockObserved,
        ledgerAtLastWindowEnd, ledgerAtEnd: env.ledger.snapshot(endSec, stock, env.pool.sumCarriedByRes()), endSec, stock,
      }),
    isSecondaryGoldActive: () => secondaryGoldActive,
    isSecondaryGoldCampCompleted: () => secondaryGoldCampCompleted,
    isOutsideThirdGoldActive: () => outsideThirdGoldActive,
    secondaryGoldToTcTiles: () => goldState?.distances.secondaryGoldToTcTiles ?? env.siteDistances.gold,
  };
}
