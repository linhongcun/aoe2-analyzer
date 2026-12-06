/**
 * 外部骚扰个体农民步态状态机纯函数（issue 1954）。
 * 仅依赖 Layer 0 叶子模块 buildSimWorkerTypes / buildHarassmentTypes / buildSimPhysics，零导入 buildSimWorkers（0 循环、0 TDZ）。
 */
import type { Task } from './buildOrder';
import type { Stock } from './buildSim';
import { FARM_PHYSICS, TASK_ZONE, transferDistanceTiles, zoneDistanceTiles, type ResourceZone, type SiteDistances } from './buildSimPhysics';
import {
  HARASSMENT_TASKS,
  type HarassmentMultiTcHooks,
  type HarassmentTask,
  type RaidShelterEvent,
} from './buildHarassmentTypes';
import {
  TASK_INDEX,
  TASK_RES,
  WORKER_TASKS,
  WorkerPhase,
  type DepositCallback,
  type FishingShipAgent,
  type WorkerAgent,
} from './buildSimWorkerTypes';

const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** D2 躲 TC 确定性选人序：尚未躲避者优先 -> 步态序 -> id 升序。 */
export const RAID_PHASE_PRIORITY: Readonly<Record<WorkerPhase, number>> = {
  [WorkerPhase.Gathering]: 0,
  [WorkerPhase.WalkBack]: 1,
  [WorkerPhase.WalkToDrop]: 2,
  [WorkerPhase.WalkToSite]: 3,
  [WorkerPhase.RelocateGold]: 4,
  [WorkerPhase.LureBoar]: 5,
  [WorkerPhase.WalkBackFromShelter]: 6,
  [WorkerPhase.RetreatToTc]: 7,
  [WorkerPhase.Sheltering]: 8,
  [WorkerPhase.BuildSecondaryCamp]: 99,
};

/** TRD v2 P1-2(c) 转岗候选排序：普通步态 0-4 严格优先于骚扰/转场/补营步态（无骚扰时与 byCarryAsc 逐位一致）。 */
export const TRANSFER_PHASE_PRIORITY: Readonly<Record<WorkerPhase, number>> = {
  [WorkerPhase.Gathering]: 0,
  [WorkerPhase.WalkToSite]: 0,
  [WorkerPhase.WalkToDrop]: 0,
  [WorkerPhase.WalkBack]: 0,
  [WorkerPhase.LureBoar]: 1,
  [WorkerPhase.RelocateGold]: 2,
  [WorkerPhase.WalkBackFromShelter]: 3,
  [WorkerPhase.RetreatToTc]: 4,
  [WorkerPhase.Sheltering]: 5,
  [WorkerPhase.BuildSecondaryCamp]: 6,
};

export function isHarassmentLockedPhase(phase: WorkerPhase): boolean {
  return phase >= WorkerPhase.RetreatToTc;
}

export function isShelteringPhase(phase: WorkerPhase): boolean {
  return (
    phase === WorkerPhase.RetreatToTc ||
    phase === WorkerPhase.Sheltering ||
    phase === WorkerPhase.WalkBackFromShelter
  );
}

/** 不可被 borrow / lockForConstruction 抽调的受保护工人（含躲避/转场/建营及怀揣旧金改岗回 TC 途中）。 */
export function isHarassmentProtectedWorker(w: WorkerAgent): boolean {
  return w.phase >= WorkerPhase.RetreatToTc || (w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx);
}

export interface ShelterDistanceContext {
  readonly siteDistances: Readonly<SiteDistances>;
  readonly nearTiles: number;
  readonly secondaryGoldActive: boolean;
  readonly secondaryGoldToTcTiles: number;
  readonly multiTcHooks?: HarassmentMultiTcHooks;
}

const HARASSMENT_TASK_SET: ReadonlySet<string> = new Set(HARASSMENT_TASKS);

/** 计算任意工种的站点到 TC 单程格数（支持 farm 物理距、次金独立距与下游多 TC 钩子）。 */
export function siteToTcTilesForTask(task: Task, ctx: ShelterDistanceContext): number {
  let d = 0;
  if (task === 'farm') d = Math.max(0, ctx.nearTiles) + FARM_PHYSICS.edgeOffsetTiles;
  else if (task === 'gold') d = ctx.secondaryGoldActive ? ctx.secondaryGoldToTcTiles : ctx.siteDistances.gold;
  else if (task === 'wood') d = ctx.siteDistances.wood;
  else if (task === 'berries') d = ctx.siteDistances.berries;
  else if (task === 'stone') d = ctx.siteDistances.stone;
  if (ctx.multiTcHooks?.resolveShelterDistanceTiles && HARASSMENT_TASK_SET.has(task)) {
    const hooked = ctx.multiTcHooks.resolveShelterDistanceTiles(task as HarassmentTask, d);
    if (typeof hooked === 'number' && Number.isFinite(hooked) && hooked >= 0) d = hooked;
  }
  return d;
}

/** 按触发刻工人当前步态计算撤离到 TC 所需秒数（PRD D2）。 */
export function retreatDurationSec(w: WorkerAgent, task: HarassmentTask, speed: number, ctx: ShelterDistanceContext): number {
  if (!(speed > EPS)) return 0;
  const dSite = siteToTcTilesForTask(task, ctx);
  const fullSec = dSite / speed;
  if (w.phase === WorkerPhase.RetreatToTc || w.phase === WorkerPhase.Sheltering) return 0;
  if (w.phase === WorkerPhase.WalkToSite || w.phase === WorkerPhase.WalkBackFromShelter) {
    const frac = w.walkTotal > EPS ? clamp(1 - w.walkLeft / w.walkTotal, 0, 1) : 1;
    return clamp(frac * fullSec, 0, fullSec);
  }
  if (w.phase === WorkerPhase.RelocateGold) {
    const frac = w.walkTotal > EPS ? clamp(1 - w.walkLeft / w.walkTotal, 0, 1) : 0;
    const interpTiles = (1 - frac) * ctx.siteDistances.gold + frac * ctx.secondaryGoldToTcTiles;
    return Math.max(0, interpTiles / speed);
  }
  return fullSec;
}

export interface EligibleRaidPool {
  readonly eligible: WorkerAgent[];
  readonly excludedBorrowedCount: number;
  readonly excludedBuildersCount: number;
}

/** 筛选并按确定性顺序排列某工种合资格受扰农民（不含 borrowed 与 BuildSecondaryCamp）。 */
export function selectEligibleRaidWorkers(workers: readonly WorkerAgent[], task: HarassmentTask): EligibleRaidPool {
  const ti = TASK_INDEX[task];
  const eligible: WorkerAgent[] = [];
  let excludedBorrowedCount = 0;
  let excludedBuildersCount = 0;

  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.taskIdx !== ti) continue;
    if (w.borrowed) {
      excludedBorrowedCount++;
      continue;
    }
    if (w.phase === WorkerPhase.BuildSecondaryCamp) {
      excludedBuildersCount++;
      continue;
    }
    eligible.push(w);
  }

  if (eligible.length > 1) {
    eligible.sort((a, b) => RAID_PHASE_PRIORITY[a.phase] - RAID_PHASE_PRIORITY[b.phase] || a.id - b.id);
  }
  return { eligible, excludedBorrowedCount, excludedBuildersCount };
}

export interface ApplyRaidShelterResult {
  readonly eligibleCount: number;
  readonly actualCount: number;
  readonly excludedBorrowedCount: number;
  readonly excludedBuildersCount: number;
  readonly overlapMerged: boolean;
  readonly affectedWorkerIds: readonly number[];
  readonly immediateDeposited: number;
}

/**
 * 触发一次 raid_shelter 事件：选人、启动撤离或合并延长重叠躲避、零距兜底即时交仓。
 */
export function applyRaidShelterToWorkers(
  workers: readonly WorkerAgent[],
  event: RaidShelterEvent,
  t: number,
  speed: number,
  ctx: ShelterDistanceContext,
  depositImmediate: (w: WorkerAgent) => number,
): ApplyRaidShelterResult {
  const { eligible, excludedBorrowedCount, excludedBuildersCount } = selectEligibleRaidWorkers(workers, event.task);
  const actualCount = Math.min(event.count, eligible.length);
  const affectedWorkerIds: number[] = [];
  let overlapMerged = false;
  let immediateDeposited = 0;

  for (let i = 0; i < actualCount; i++) {
    const w = eligible[i]!;
    affectedWorkerIds.push(w.id);

    if (w.phase === WorkerPhase.RetreatToTc) {
      w.pendingShelterSec = Math.max(w.pendingShelterSec, event.durationSec);
      overlapMerged = true;
      continue;
    }
    if (w.phase === WorkerPhase.Sheltering) {
      w.shelterUntil = Math.max(w.shelterUntil, r1(t) + event.durationSec);
      overlapMerged = true;
      continue;
    }

    if (w.phase === WorkerPhase.WalkBackFromShelter) {
      overlapMerged = true;
    }
    const retSec = retreatDurationSec(w, event.task, speed, ctx);
    if (retSec <= EPS) {
      if (w.carried > EPS) immediateDeposited += depositImmediate(w);
      w.phase = WorkerPhase.Sheltering;
      w.walkLeft = 0;
      w.walkTotal = 0;
      w.shelterUntil = Math.max(w.shelterUntil, r1(t) + event.durationSec);
      w.pendingShelterSec = 0;
    } else {
      w.phase = WorkerPhase.RetreatToTc;
      w.walkLeft = retSec;
      w.walkTotal = retSec;
      w.pendingShelterSec = event.durationSec;
    }
  }

  return {
    eligibleCount: eligible.length,
    actualCount,
    excludedBorrowedCount,
    excludedBuildersCount,
    overlapMerged,
    affectedWorkerIds,
    immediateDeposited,
  };
}

export interface ApplyGoldRelocateResult {
  readonly relocatedMiners: number;
  readonly carriedPreservedGold: number;
  readonly immediateArrivals: WorkerAgent[];
}

/**
 * 触发主金转次金：全部在岗非躲避/非借工/非施工金农携手中持货转入 RelocateGold。
 * 已在躲避态（5/6/7）的金农保持其躲避态，警戒解除后将自动经 activeDistances.gold 赴次金。
 */
export function applyGoldRelocateToWorkers(workers: readonly WorkerAgent[], relocateSec: number): ApplyGoldRelocateResult {
  const goldIdx = TASK_INDEX.gold;
  let relocatedMiners = 0;
  let carriedPreservedGold = 0;
  const immediateArrivals: WorkerAgent[] = [];

  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.borrowed || w.taskIdx !== goldIdx) continue;
    if (isShelteringPhase(w.phase) || w.phase === WorkerPhase.BuildSecondaryCamp || w.phase === WorkerPhase.RelocateGold) continue;
    relocatedMiners++;
    if (w.carried > EPS) carriedPreservedGold += w.carried;
    w.carryTaskIdx = goldIdx;
    if (relocateSec <= EPS) {
      w.phase = WorkerPhase.Gathering;
      w.walkLeft = 0;
      w.walkTotal = 0;
      immediateArrivals.push(w);
    } else {
      w.phase = WorkerPhase.RelocateGold;
      w.walkLeft = relocateSec;
      w.walkTotal = relocateSec;
    }
  }

  return { relocatedMiners, carriedPreservedGold, immediateArrivals };
}

export interface HarassmentWorkerTickContext {
  readonly tick: number;
  readonly tickEnd: number;
  readonly speed: number;
  readonly shelterCtx: ShelterDistanceContext;
  readonly secondaryGoldPendingArrival: boolean;
  readonly onRetreatDeposit: (w: WorkerAgent) => number;
  readonly onRecordWorkerSec: (bucket: 'retreat' | 'shelter' | 'returnWalk' | 'relocate' | 'buildCamp', amount: number) => void;
  readonly onRetreatArrived: (workerId: number, deposited: number) => void;
  readonly onReturnCompleted: (workerId: number, tickEnd: number) => void;
  readonly onArrivedSecondaryGold: (w: WorkerAgent, fromRelocate: boolean) => void;
  readonly onCampBuilderTick: () => void;
}

/**
 * 单 tick 单量子推进步态 5–9（RetreatToTc / Sheltering / WalkBackFromShelter / RelocateGold / BuildSecondaryCamp）。
 * 任何步态转换均仅在当前 tick 消耗完本 tick 量子后置完成，新步态于下一 tick 生效。
 */
export function stepHarassmentWorkerTick(w: WorkerAgent, ctx: HarassmentWorkerTickContext): boolean {
  switch (w.phase) {
    case WorkerPhase.RetreatToTc: {
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('retreat', ctx.tick);
      if (w.walkLeft <= EPS) {
        const deposited = w.carried > EPS ? ctx.onRetreatDeposit(w) : 0;
        w.carryTaskIdx = w.taskIdx;
        w.phase = WorkerPhase.Sheltering;
        w.walkLeft = 0;
        w.walkTotal = 0;
        w.shelterUntil = Math.max(w.shelterUntil, r1(ctx.tickEnd + w.pendingShelterSec));
        w.pendingShelterSec = 0;
        ctx.onRetreatArrived(w.id, deposited);
      }
      return true;
    }
    case WorkerPhase.Sheltering: {
      ctx.onRecordWorkerSec('shelter', ctx.tick);
      if (ctx.tickEnd >= w.shelterUntil - EPS) {
        w.shelterUntil = 0;
        const task = WORKER_TASKS[w.taskIdx]!;
        const dTiles = siteToTcTilesForTask(task, ctx.shelterCtx);
        const retSec = ctx.speed > EPS ? dTiles / ctx.speed : 0;
        if (retSec <= EPS) {
          w.phase = WorkerPhase.Gathering;
          w.walkLeft = 0;
          w.walkTotal = 0;
          w.carryTaskIdx = w.taskIdx;
          ctx.onReturnCompleted(w.id, ctx.tickEnd);
          if (w.taskIdx === TASK_INDEX.gold && ctx.secondaryGoldPendingArrival) {
            ctx.onArrivedSecondaryGold(w, false);
          }
        } else {
          w.phase = WorkerPhase.WalkBackFromShelter;
          w.walkLeft = retSec;
          w.walkTotal = retSec;
        }
      }
      return true;
    }
    case WorkerPhase.WalkBackFromShelter: {
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('returnWalk', ctx.tick);
      if (w.walkLeft <= EPS) {
        w.phase = WorkerPhase.Gathering;
        w.walkLeft = 0;
        w.walkTotal = 0;
        w.carryTaskIdx = w.taskIdx;
        ctx.onReturnCompleted(w.id, ctx.tickEnd);
        if (w.taskIdx === TASK_INDEX.gold && ctx.secondaryGoldPendingArrival) {
          ctx.onArrivedSecondaryGold(w, false);
        }
      }
      return true;
    }
    case WorkerPhase.RelocateGold: {
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('relocate', ctx.tick);
      if (w.walkLeft <= EPS) {
        w.walkLeft = 0;
        w.walkTotal = 0;
        ctx.onArrivedSecondaryGold(w, true);
      }
      return true;
    }
    case WorkerPhase.BuildSecondaryCamp: {
      ctx.onRecordWorkerSec('buildCamp', ctx.tick);
      ctx.onCampBuilderTick();
      return true;
    }
    default:
      return false;
  }
}

/** 统一 4 条交仓出口：墙外三金激活时精确拆出墙内旧主金并清零 insideGoldCarried（TRD v2 P1-3）。 */
export function depositWorkerBag(
  w: WorkerAgent,
  amount: number,
  onDeposit: DepositCallback,
  outsideThirdGoldActive: boolean,
): number {
  if (!(amount > EPS)) return 0;
  const carryIdx = w.carryTaskIdx;
  const carryTask = WORKER_TASKS[carryIdx]!;
  const carryRes = TASK_RES[carryIdx];
  if (!carryRes) return 0;
  if (carryRes === 'gold' && outsideThirdGoldActive) {
    const insidePart = Math.min(amount, Math.max(0, w.insideGoldCarried));
    w.insideGoldCarried = Math.max(0, w.insideGoldCarried - insidePart);
    onDeposit(carryTask, 'gold', amount, insidePart);
    return amount;
  }
  if (carryRes === 'gold') {
    w.insideGoldCarried = Math.max(0, w.insideGoldCarried - amount);
  }
  onDeposit(carryTask, carryRes, amount);
  return amount;
}

/** RelocateGold (8) 遭遇 transfer 时的守恒转移：空包转赴新工位，带旧金先经 WalkToDrop 回 TC 交金（TRD v2 P1-2c）。 */
export function transferRelocateGoldWorker(
  w: WorkerAgent,
  toIdx: number,
  toZone: ResourceZone,
  siteDistances: Readonly<SiteDistances>,
  activeDistances: Readonly<SiteDistances>,
  speed: number,
  t: number,
  applyOpeningSheepGuard: (w: WorkerAgent, ti: number, t: number) => void,
): void {
  const frac = w.walkTotal > EPS ? Math.min(1, Math.max(0, 1 - w.walkLeft / w.walkTotal)) : 0;
  const dCur = (1 - frac) * siteDistances.gold + frac * activeDistances.gold;
  if (w.carried <= EPS) {
    w.carryTaskIdx = toIdx;
    w.insideGoldCarried = 0;
    const dToNew = toZone === 'tc' ? dCur : Math.hypot(dCur, zoneDistanceTiles(toZone, activeDistances));
    if (dToNew > EPS && speed > EPS) {
      w.phase = WorkerPhase.WalkToSite;
      w.walkLeft = dToNew / speed;
      w.walkTotal = w.walkLeft;
    } else {
      w.phase = WorkerPhase.Gathering;
      w.walkLeft = 0;
      w.walkTotal = 0;
      applyOpeningSheepGuard(w, toIdx, t);
    }
  } else {
    w.phase = WorkerPhase.WalkToDrop;
    w.walkLeft = speed > EPS ? dCur / speed : 0;
    w.walkTotal = w.walkLeft;
  }
}

/** 怀揣旧工种资源回 TC 交仓后再赴新工种（用于 RelocateGold 转岗带金回 TC）。 */
export function tickRedirectedWalkToDrop(
  w: WorkerAgent,
  tick: number,
  speed: number,
  activeDistances: Readonly<SiteDistances>,
  onDeposit: DepositCallback,
  outsideThirdGoldActive: boolean,
): void {
  w.walkLeft -= tick;
  if (w.walkLeft <= EPS) {
    const amount = w.carried;
    w.carried = 0;
    if (amount > EPS) depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
    w.carryTaskIdx = w.taskIdx;
    const newTask = WORKER_TASKS[w.taskIdx]!;
    const newZone = TASK_ZONE[newTask];
    const dTiles = zoneDistanceTiles(newZone, activeDistances);
    if (newZone !== 'tc' && dTiles > EPS && speed > EPS) {
      w.phase = WorkerPhase.WalkToSite;
      w.walkLeft = dTiles / speed;
      w.walkTotal = w.walkLeft;
    } else {
      w.phase = WorkerPhase.Gathering;
      w.walkLeft = 0;
      w.walkTotal = 0;
    }
  }
}

export function walkWorkerFromGoldToNewTask(w: WorkerAgent, speed: number, activeDistances: Readonly<SiteDistances>): void {
  const newTask = WORKER_TASKS[w.taskIdx]!;
  const dTiles = transferDistanceTiles('gold', TASK_ZONE[newTask], activeDistances);
  if (dTiles > EPS && speed > EPS) {
    w.phase = WorkerPhase.WalkToSite;
    w.walkLeft = dTiles / speed;
    w.walkTotal = w.walkLeft;
  } else {
    w.phase = WorkerPhase.Gathering;
    w.walkLeft = 0;
    w.walkTotal = 0;
  }
}

export function clampGoldWalkToDropWorkers(workers: readonly WorkerAgent[], maxDropSec: number): void {
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (!w.borrowed && w.taskIdx === TASK_INDEX.gold && w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx === TASK_INDEX.gold) {
      if (w.walkLeft > maxDropSec) w.walkLeft = maxDropSec;
    }
  }
}

export function sumPoolCarriedByRes(workers: readonly WorkerAgent[], ships: readonly FishingShipAgent[]): Stock {
  const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.carried > EPS) {
      const res = TASK_RES[w.carryTaskIdx];
      if (res) out[res] += w.carried;
    }
  }
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i]!;
    if (s.carried > EPS) out.food += s.carried;
  }
  return out;
}
