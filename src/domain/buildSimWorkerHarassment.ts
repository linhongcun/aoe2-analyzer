/**
 * 外部骚扰个体农民步态状态机纯函数（issue 1954）。
 * 仅依赖 Layer 0 叶子模块 buildSimWorkerTypes / buildHarassmentTypes / buildSimPhysics，零导入 buildSimWorkers（0 循环、0 TDZ）。
 */
import type { Task } from './buildOrder';
import type { Stock } from './buildSim';
import { FARM_PHYSICS, TASK_ZONE, transferDistanceTiles, zoneDistanceTiles, type ResourceZone, type SiteDistances } from './buildSimPhysics';
import { HARASSMENT_TASKS, type HarassmentMultiTcHooks, type HarassmentTask, type RaidShelterEvent } from './buildHarassmentTypes';
import { TASK_INDEX, TASK_RES, WORKER_TASKS, WorkerPhase, type DepositCallback, type FishingShipAgent, type WorkerAgent } from './buildSimWorkerTypes';

const EPS = 1e-9;
const r1 = (x: number) => Math.round(x * 10) / 10;
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

export function setWorkerPhase(w: WorkerAgent, phase: WorkerPhase, walkLeft = 0, walkTotal = walkLeft): void {
  w.phase = phase;
  w.walkLeft = walkLeft;
  w.walkTotal = walkTotal;
}

export function walkOrGather(w: WorkerAgent, distTiles: number, speed: number, onGather?: () => void): void {
  if (distTiles > EPS && speed > EPS) setWorkerPhase(w, WorkerPhase.WalkToSite, distTiles / speed);
  else {
    setWorkerPhase(w, WorkerPhase.Gathering);
    onGather?.();
  }
}

/** D2 躲 TC 确定性选人序：尚未躲避者优先 -> 步态序 -> id 升序。 */
export const RAID_PHASE_PRIORITY: Readonly<Record<WorkerPhase, number>> = {
  [WorkerPhase.Gathering]: 0, [WorkerPhase.WalkBack]: 1, [WorkerPhase.WalkToDrop]: 2, [WorkerPhase.WalkToSite]: 3,
  [WorkerPhase.RelocateGold]: 4, [WorkerPhase.MuleRelocating]: 5, [WorkerPhase.LureBoar]: 6, [WorkerPhase.WalkBackFromShelter]: 7,
  [WorkerPhase.RetreatToTc]: 8, [WorkerPhase.Sheltering]: 9, [WorkerPhase.BuildSecondaryCamp]: 99,
};

/** TRD v2 P1-2(c) 转岗候选排序：普通步态 0-4 严格优先于骚扰/转场/补营/停工步态（无骚扰时与 byCarryAsc 逐位一致）。 */
export const TRANSFER_PHASE_PRIORITY: Readonly<Record<WorkerPhase, number>> = {
  [WorkerPhase.Gathering]: 0, [WorkerPhase.WalkToSite]: 0, [WorkerPhase.WalkToDrop]: 0, [WorkerPhase.WalkBack]: 0,
  [WorkerPhase.LureBoar]: 1, [WorkerPhase.RelocateGold]: 2, [WorkerPhase.MuleRelocating]: 2, [WorkerPhase.WalkBackFromShelter]: 3,
  [WorkerPhase.RetreatToTc]: 4, [WorkerPhase.Sheltering]: 5, [WorkerPhase.BuildSecondaryCamp]: 6,
};

/** 收窄为真实骚扰/转场/次金施工锁定步态 [5..9]，严格排除 MuleRelocating(10) 防多林区级联停工与账本误延迟。 */
export const isHarassmentLockedPhase = (phase: WorkerPhase): boolean =>
  phase >= WorkerPhase.RetreatToTc && phase <= WorkerPhase.BuildSecondaryCamp;
export const isShelteringPhase = (phase: WorkerPhase): boolean =>
  phase === WorkerPhase.RetreatToTc || phase === WorkerPhase.Sheltering || phase === WorkerPhase.WalkBackFromShelter;
/** 不可被 borrow / lockForConstruction 抽调的受保护工人（含躲避/转场/建营及怀揣旧金改岗回 TC 途中）。 */
export const isHarassmentProtectedWorker = (w: WorkerAgent): boolean =>
  w.phase >= WorkerPhase.RetreatToTc || (w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx !== w.taskIdx);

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
  let d =
    task === 'farm'
      ? Math.max(0, ctx.nearTiles) + FARM_PHYSICS.edgeOffsetTiles
      : task === 'gold'
        ? ctx.secondaryGoldActive ? ctx.secondaryGoldToTcTiles : ctx.siteDistances.gold
        : task === 'wood' || task === 'berries' || task === 'stone'
          ? ctx.siteDistances[task]
          : 0;
  if (ctx.multiTcHooks?.resolveShelterDistanceTiles && HARASSMENT_TASK_SET.has(task)) {
    const hooked = ctx.multiTcHooks.resolveShelterDistanceTiles(task as HarassmentTask, d);
    if (typeof hooked === 'number' && Number.isFinite(hooked) && hooked >= 0) d = hooked;
  }
  return d;
}

/** 按触发刻工人当前步态计算撤离到 TC 所需秒数（PRD D2）。 */
export function retreatDurationSec(w: WorkerAgent, task: HarassmentTask, speed: number, ctx: ShelterDistanceContext): number {
  if (!(speed > EPS) || w.phase === WorkerPhase.RetreatToTc || w.phase === WorkerPhase.Sheltering) return 0;
  const fullSec = siteToTcTilesForTask(task, ctx) / speed;
  if (w.phase === WorkerPhase.WalkToSite || w.phase === WorkerPhase.WalkBackFromShelter) {
    const frac = w.walkTotal > EPS ? clamp(1 - w.walkLeft / w.walkTotal, 0, 1) : 1;
    return clamp(frac * fullSec, 0, fullSec);
  }
  if (w.phase === WorkerPhase.RelocateGold) {
    const frac = w.walkTotal > EPS ? clamp(1 - w.walkLeft / w.walkTotal, 0, 1) : 0;
    return Math.max(0, ((1 - frac) * ctx.siteDistances.gold + frac * ctx.secondaryGoldToTcTiles) / speed);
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
    if (w.borrowed) { excludedBorrowedCount++; continue; }
    if (w.phase === WorkerPhase.BuildSecondaryCamp) { excludedBuildersCount++; continue; }
    eligible.push(w);
  }
  if (eligible.length > 1) eligible.sort((a, b) => RAID_PHASE_PRIORITY[a.phase] - RAID_PHASE_PRIORITY[b.phase] || a.id - b.id);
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

/** 触发一次 raid_shelter 事件：选人、启动撤离或合并延长重叠躲避、零距兜底即时交仓。 */
export function applyRaidShelterToWorkers(
  workers: readonly WorkerAgent[], event: RaidShelterEvent, t: number, speed: number, ctx: ShelterDistanceContext, depositImmediate: (w: WorkerAgent) => number,
): ApplyRaidShelterResult {
  const { eligible, excludedBorrowedCount, excludedBuildersCount } = selectEligibleRaidWorkers(workers, event.task);
  const actualCount = Math.min(event.count, eligible.length);
  const affectedWorkerIds: number[] = [];
  let overlapMerged = false, immediateDeposited = 0;

  for (let i = 0; i < actualCount; i++) {
    const w = eligible[i]!;
    affectedWorkerIds.push(w.id);
    if (w.phase === WorkerPhase.RetreatToTc) { w.pendingShelterSec = Math.max(w.pendingShelterSec, event.durationSec); overlapMerged = true; continue; }
    if (w.phase === WorkerPhase.Sheltering) { w.shelterUntil = Math.max(w.shelterUntil, r1(t) + event.durationSec); overlapMerged = true; continue; }
    if (w.phase === WorkerPhase.WalkBackFromShelter) overlapMerged = true;
    if (w.phase === WorkerPhase.MuleRelocating) {
      w.muleRelocateCampId = -1;
      w.muleRelocateUntil = 0;
      w.mulePrevPhase = undefined;
    }
    const retSec = retreatDurationSec(w, event.task, speed, ctx);
    if (retSec <= EPS) {
      if (w.carried > EPS) immediateDeposited += depositImmediate(w);
      setWorkerPhase(w, WorkerPhase.Sheltering);
      w.shelterUntil = Math.max(w.shelterUntil, r1(t) + event.durationSec);
      w.pendingShelterSec = 0;
    } else {
      setWorkerPhase(w, WorkerPhase.RetreatToTc, retSec);
      w.pendingShelterSec = event.durationSec;
    }
  }
  return { eligibleCount: eligible.length, actualCount, excludedBorrowedCount, excludedBuildersCount, overlapMerged, affectedWorkerIds, immediateDeposited };
}

export interface ApplyGoldRelocateResult {
  readonly relocatedMiners: number;
  readonly carriedPreservedGold: number;
  readonly immediateArrivals: WorkerAgent[];
}

/** 触发主金转次金：全部在岗非躲避/非借工/非施工金农携手中持货转入 RelocateGold。 */
export function applyGoldRelocateToWorkers(workers: readonly WorkerAgent[], relocateSec: number): ApplyGoldRelocateResult {
  const goldIdx = TASK_INDEX.gold;
  let relocatedMiners = 0, carriedPreservedGold = 0;
  const immediateArrivals: WorkerAgent[] = [];
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.borrowed || w.taskIdx !== goldIdx || isShelteringPhase(w.phase) || w.phase === WorkerPhase.BuildSecondaryCamp || w.phase === WorkerPhase.RelocateGold) continue;
    relocatedMiners++;
    if (w.carried > EPS) carriedPreservedGold += w.carried;
    w.carryTaskIdx = goldIdx;
    if (relocateSec <= EPS) { setWorkerPhase(w, WorkerPhase.Gathering); immediateArrivals.push(w); }
    else setWorkerPhase(w, WorkerPhase.RelocateGold, relocateSec);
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
  readonly onReturnCompleted: (workerId: number, tickEnd: number, taskIdx?: number) => void;
  readonly onArrivedSecondaryGold: (w: WorkerAgent, fromRelocate: boolean) => void;
  readonly onCampBuilderTick: () => void;
}

function finishReturnToGather(w: WorkerAgent, ctx: HarassmentWorkerTickContext): void {
  setWorkerPhase(w, WorkerPhase.Gathering);
  w.carryTaskIdx = w.taskIdx;
  ctx.onReturnCompleted(w.id, ctx.tickEnd, w.taskIdx);
  if (w.taskIdx === TASK_INDEX.gold && ctx.secondaryGoldPendingArrival) ctx.onArrivedSecondaryGold(w, false);
}

/** 单 tick 单量子推进步态 5–9（RetreatToTc / Sheltering / WalkBackFromShelter / RelocateGold / BuildSecondaryCamp）。 */
export function stepHarassmentWorkerTick(w: WorkerAgent, ctx: HarassmentWorkerTickContext): boolean {
  switch (w.phase) {
    case WorkerPhase.RetreatToTc:
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('retreat', ctx.tick);
      if (w.walkLeft <= EPS) {
        const deposited = w.carried > EPS ? ctx.onRetreatDeposit(w) : 0;
        w.carryTaskIdx = w.taskIdx;
        setWorkerPhase(w, WorkerPhase.Sheltering);
        w.shelterUntil = Math.max(w.shelterUntil, r1(ctx.tickEnd + w.pendingShelterSec));
        w.pendingShelterSec = 0;
        ctx.onRetreatArrived(w.id, deposited);
      }
      return true;
    case WorkerPhase.Sheltering:
      ctx.onRecordWorkerSec('shelter', ctx.tick);
      if (ctx.tickEnd >= w.shelterUntil - EPS) {
        w.shelterUntil = 0;
        const retSec = ctx.speed > EPS ? siteToTcTilesForTask(WORKER_TASKS[w.taskIdx]!, ctx.shelterCtx) / ctx.speed : 0;
        if (retSec <= EPS) finishReturnToGather(w, ctx);
        else setWorkerPhase(w, WorkerPhase.WalkBackFromShelter, retSec);
      }
      return true;
    case WorkerPhase.WalkBackFromShelter:
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('returnWalk', ctx.tick);
      if (w.walkLeft <= EPS) finishReturnToGather(w, ctx);
      return true;
    case WorkerPhase.RelocateGold:
      w.walkLeft -= ctx.tick;
      ctx.onRecordWorkerSec('relocate', ctx.tick);
      if (w.walkLeft <= EPS) {
        w.walkLeft = 0;
        w.walkTotal = 0;
        ctx.onArrivedSecondaryGold(w, true);
      }
      return true;
    case WorkerPhase.BuildSecondaryCamp:
      ctx.onRecordWorkerSec('buildCamp', ctx.tick);
      ctx.onCampBuilderTick();
      return true;
    default:
      return false;
  }
}

/** 统一 4 条交仓出口：墙外三金激活时精确拆出墙内旧主金并清零 insideGoldCarried（TRD v2 P1-3）。 */
export function depositWorkerBag(w: WorkerAgent, amount: number, onDeposit: DepositCallback, outsideThirdGoldActive: boolean): number {
  if (!(amount > EPS)) return 0;
  const carryIdx = w.carryTaskIdx;
  const carryRes = TASK_RES[carryIdx];
  if (!carryRes) return 0;
  if (carryRes === 'gold') {
    const insidePart = outsideThirdGoldActive ? Math.min(amount, Math.max(0, w.insideGoldCarried)) : undefined;
    w.insideGoldCarried = Math.max(0, w.insideGoldCarried - (insidePart ?? amount));
    onDeposit(WORKER_TASKS[carryIdx]!, 'gold', amount, insidePart);
    return amount;
  }
  if (carryRes === 'wood') {
    const woodCampId = (w.woodDepositCampId ?? 0) > 0 ? w.woodDepositCampId! : null;
    w.woodDepositCampId = 0;
    onDeposit(WORKER_TASKS[carryIdx]!, 'wood', amount, undefined, woodCampId);
    return amount;
  }
  onDeposit(WORKER_TASKS[carryIdx]!, carryRes, amount);
  return amount;
}

/** RelocateGold (8) 遭遇 transfer 时的守恒转移：空包转赴新工位，带旧金先经 WalkToDrop 回 TC 交金（TRD v2 P1-2c）。 */
export function transferRelocateGoldWorker(
  w: WorkerAgent, toIdx: number, toZone: ResourceZone, siteDistances: Readonly<SiteDistances>, activeDistances: Readonly<SiteDistances>,
  speed: number, t: number, applyOpeningSheepGuard: (w: WorkerAgent, ti: number, t: number) => void,
): void {
  const frac = w.walkTotal > EPS ? clamp(1 - w.walkLeft / w.walkTotal, 0, 1) : 0;
  const dCur = (1 - frac) * siteDistances.gold + frac * activeDistances.gold;
  if (w.carried <= EPS) {
    w.carryTaskIdx = toIdx;
    w.insideGoldCarried = 0;
    const dToNew = toZone === 'tc' ? dCur : Math.hypot(dCur, zoneDistanceTiles(toZone, activeDistances));
    walkOrGather(w, dToNew, speed, () => applyOpeningSheepGuard(w, toIdx, t));
  } else {
    setWorkerPhase(w, WorkerPhase.WalkToDrop, speed > EPS ? dCur / speed : 0);
  }
}

/** 怀揣旧工种资源回 TC 交仓后再赴新工种（用于 RelocateGold 转岗带金回 TC）。 */
export function tickRedirectedWalkToDrop(
  w: WorkerAgent, tick: number, speed: number, activeDistances: Readonly<SiteDistances>, onDeposit: DepositCallback, outsideThirdGoldActive: boolean,
): void {
  if ((w.walkLeft -= tick) > EPS) return;
  const amount = w.carried;
  w.carried = 0;
  if (amount > EPS) depositWorkerBag(w, amount, onDeposit, outsideThirdGoldActive);
  w.carryTaskIdx = w.taskIdx;
  const newZone = TASK_ZONE[WORKER_TASKS[w.taskIdx]!];
  walkOrGather(w, newZone === 'tc' ? 0 : zoneDistanceTiles(newZone, activeDistances), speed);
}

export function walkWorkerFromGoldToNewTask(w: WorkerAgent, speed: number, activeDistances: Readonly<SiteDistances>): void {
  walkOrGather(w, transferDistanceTiles('gold', TASK_ZONE[WORKER_TASKS[w.taskIdx]!], activeDistances), speed);
}

export function clampGoldWalkToDropWorkers(workers: readonly WorkerAgent[], maxDropSec: number): void {
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (!w.borrowed && w.taskIdx === TASK_INDEX.gold && w.phase === WorkerPhase.WalkToDrop && w.carryTaskIdx === TASK_INDEX.gold) {
      const limit = (w.dropSecOverride ?? -1) >= 0 ? w.dropSecOverride! : maxDropSec;
      if (w.walkLeft > limit) w.walkLeft = limit;
    }
  }
}

export function sumPoolCarriedByRes(workers: readonly WorkerAgent[], ships: readonly FishingShipAgent[]): Stock {
  const out: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    const res = w.carried > EPS ? TASK_RES[w.carryTaskIdx] : null;
    if (res) out[res] += w.carried;
  }
  for (let i = 0; i < ships.length; i++) if (ships[i]!.carried > EPS) out.food += ships[i]!.carried;
  return out;
}
