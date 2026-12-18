/**
 * 工人池营地槽位分流、多圈农田走距/装包速率同步与伐木骡车前移停复工纯辅助（Issue 2388）。
 * 从 buildSimWorkers 拆分出状态同步逻辑，严守前置 sched.flushWorker(w) 与防覆写 mulePrevPhase 不变量。
 */
import { assignWorkerCampSlot, campDropWalkTiles, type ActiveCampZone, type CampResourceTask } from './buildSimCampSlots';
import { farmRingForOrdinal, type FarmRingIndex } from './buildSimFarmRings';
import { isHarassmentLockedPhase } from './buildSimWorkerHarassment';
import type { ScheduledWorker } from './buildSimWorkerHeap';
import { TASK_INDEX, WORKER_TASKS, WorkerPhase, type WorkerAgent } from './buildSimWorkerTypes';

const { berries: BERRIES_IDX, farm: FARM_IDX, wood: WOOD_IDX, gold: GOLD_IDX, stone: STONE_IDX } = TASK_INDEX;
const EPS = 1e-9;

export interface FarmRingTripParams {
  readonly dropSec: number;
  readonly fillRate: number;
  readonly directDeposit: boolean;
}

export interface WorkerPoolCampSlotProvider {
  readonly getWalkTiles: () => number;
  readonly getSpeed: () => number;
  readonly getActiveZones: (task: CampResourceTask) => readonly ActiveCampZone[];
  readonly getFallbackTcTiles: (task: CampResourceTask) => number;
  readonly ensurePhysicsCache?: () => void;
  /** 二期 Issue 2388：获取当前有效农田交存锚点数 A_farm（未提供时回退单圈默认） */
  readonly getFarmAnchors?: () => number;
  /** 二期 Issue 2388：获取指定圈层农田单趟校准参数 (dropSec, fillRate, directDeposit) */
  readonly getFarmRingTrip?: (ring: FarmRingIndex) => FarmRingTripParams | null;
  /** 二期 Issue 2388：是否禁用多圈农田走距（仅领域测试策略选项） */
  readonly isMultiRingFarmDisabled?: () => boolean;
  /** 二期 Issue 2388：查询指定 wood campId 是否正在骡车前移停工，返回复工绝对时刻或 null */
  readonly getMuleRelocateUntil?: (campId: number) => number | null;
}

export interface WorkerSlotSchedulerHooks {
  readonly flushWorker: (w: ScheduledWorker) => void;
  readonly unschedule: (w: ScheduledWorker) => void;
  readonly scheduleIfReady: (w: ScheduledWorker) => void;
}

export function resetWorkerCampSlot(w: WorkerAgent): void {
  w.dropSecOverride = -1;
  w.fillRateOverride = undefined;
  w.campZoneIndex = -1;
  w.campSlotRank = -1;
  w.campId = -1;
  w.farmRing = -1;
}

export function clearWorkerMuleRelocate(w: WorkerAgent): void {
  w.muleRelocateCampId = -1;
  w.muleRelocateUntil = 0;
  w.mulePrevPhase = undefined;
}

export function isCampOrFarmSlotTaskIdx(ti: number): boolean {
  return ti === BERRIES_IDX || ti === WOOD_IDX || ti === GOLD_IDX || ti === STONE_IDX || ti === FARM_IDX;
}

export function isCampTaskIdxOnly(ti: number): boolean {
  return ti === BERRIES_IDX || ti === WOOD_IDX || ti === GOLD_IDX || ti === STONE_IDX;
}

/** 同步野外 4 工种营地槽位；保留 MuleRelocating 木工原位占位防多林区级联停工，新入停工区者前置 flush 后暂停。 */
export function syncCampTaskSlotsForPool(
  workers: readonly ScheduledWorker[],
  ti: number,
  campSlots: WorkerPoolCampSlotProvider,
  sched: WorkerSlotSchedulerHooks,
): void {
  if (!isCampTaskIdxOnly(ti)) return;
  const task = WORKER_TASKS[ti] as CampResourceTask;
  const eligible: ScheduledWorker[] = [];
  let ordered = true;
  let prevId = -1;
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.taskIdx !== ti) continue;
    // isHarassmentLockedPhase 仅涵盖 [5..9]，MuleRelocating(10) 留槽占位，杜绝分区 1 挤入停工分区 0
    if (w.borrowed || isHarassmentLockedPhase(w.phase)) {
      resetWorkerCampSlot(w);
      continue;
    }
    if (w.id < prevId) ordered = false;
    prevId = w.id;
    eligible.push(w);
  }
  if (!ordered && eligible.length > 1) eligible.sort((a, b) => a.id - b.id);
  if (eligible.length === 0) return;
  const activeZones = campSlots.getActiveZones(task);
  const walkTiles = campSlots.getWalkTiles();
  const fallbackTcTiles = campSlots.getFallbackTcTiles(task);
  const speed = campSlots.getSpeed();

  if (ti === WOOD_IDX && campSlots.getMuleRelocateUntil) {
    const getUntil = campSlots.getMuleRelocateUntil;
    const runningZones: ActiveCampZone[] = [];
    let hasRelocatingZone = false;
    for (let zi = 0; zi < activeZones.length; zi++) {
      const z = activeZones[zi]!;
      if (getUntil(z.campId) !== null) hasRelocatingZone = true;
      else runningZones.push(z);
    }
    let hasPausedWorker = false;
    for (let i = 0; i < eligible.length; i++) {
      if (eligible[i]!.phase === WorkerPhase.MuleRelocating) {
        hasPausedWorker = true;
        break;
      }
    }
    if (hasRelocatingZone || hasPausedWorker) {
      const pausedCountByCampId = new Map<number, number>();
      const activeWorkers: ScheduledWorker[] = [];
      for (let i = 0; i < eligible.length; i++) {
        const w = eligible[i]!;
        if (w.phase === WorkerPhase.MuleRelocating) {
          // 冻结并锁定前移停工者的原营地归属与占位，杜绝跨区改写与级联停工
          const relocCampId = w.muleRelocateCampId ?? -1;
          const lockedCampId = relocCampId > 0 ? relocCampId : (w.campId ?? -1);
          if (lockedCampId > 0) {
            w.campId = lockedCampId;
            pausedCountByCampId.set(lockedCampId, (pausedCountByCampId.get(lockedCampId) ?? 0) + 1);
          }
        } else {
          activeWorkers.push(w);
        }
      }
      if (runningZones.length > 0) {
        for (let idx = 0; idx < activeWorkers.length; idx++) {
          const w = activeWorkers[idx]!;
          const slot = assignWorkerCampSlot({ task, ordinalInTask: idx, activeZones: runningZones, walkTiles, fallbackTcTiles, speed });
          w.dropSecOverride = slot.dropSec;
          w.fillRateOverride = undefined;
          w.campZoneIndex = slot.zoneIndex;
          w.campSlotRank = slot.rank;
          w.campId = slot.campId ?? -1;
          w.farmRing = -1;
        }
        return;
      }
      // 仅当全部木区都在前移（如单伐木骡车）时，新入木工才归属到前移车并在冻结占位后顺延秩次再安全暂停
      const effK = activeZones.length;
      for (let idx = 0; idx < activeWorkers.length; idx++) {
        const w = activeWorkers[idx]!;
        if (effK <= 0) {
          const dTiles = Math.max(0, fallbackTcTiles);
          w.dropSecOverride = speed > EPS ? dTiles / speed : 0;
          w.fillRateOverride = undefined;
          w.campZoneIndex = -1;
          w.campSlotRank = -1;
          w.campId = -1;
          w.farmRing = -1;
          continue;
        }
        const zone = activeZones[idx % effK]!;
        const rank = (pausedCountByCampId.get(zone.campId) ?? 0) + Math.floor(idx / effK);
        const dTiles = campDropWalkTiles(task, rank, walkTiles, zone.extraZoneTiles);
        w.dropSecOverride = speed > EPS ? dTiles / speed : 0;
        w.fillRateOverride = undefined;
        w.campZoneIndex = zone.zoneIndex;
        w.campSlotRank = rank;
        w.campId = zone.campId;
        w.farmRing = -1;
        const until = getUntil(w.campId);
        if (until !== null) {
          sched.flushWorker(w);
          w.mulePrevPhase = w.phase;
          w.phase = WorkerPhase.MuleRelocating;
          w.muleRelocateCampId = w.campId;
          w.muleRelocateUntil = until;
          sched.unschedule(w);
        }
      }
      return;
    }
  }

  for (let idx = 0; idx < eligible.length; idx++) {
    const w = eligible[idx]!;
    const slot = assignWorkerCampSlot({ task, ordinalInTask: idx, activeZones, walkTiles, fallbackTcTiles, speed });
    w.dropSecOverride = slot.dropSec;
    w.fillRateOverride = undefined;
    w.campZoneIndex = slot.zoneIndex;
    w.campSlotRank = slot.rank;
    w.campId = slot.campId ?? -1;
    w.farmRing = -1;
  }
}

/** 同步多圈农田槽位：写入 fillRateOverride 前强制 flushWorker 防溯及历史，写后立即 scheduleIfReady 刷新堆事件。 */
export function syncFarmRingSlotsForPool(
  workers: readonly ScheduledWorker[],
  campSlots: WorkerPoolCampSlotProvider,
  sched: WorkerSlotSchedulerHooks,
): void {
  if (!campSlots.getFarmAnchors || !campSlots.getFarmRingTrip) return;
  const disabled = Boolean(campSlots.isMultiRingFarmDisabled?.());
  const anchors = campSlots.getFarmAnchors();
  const eligible: ScheduledWorker[] = [];
  let ordered = true;
  let prevId = -1;
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.taskIdx !== FARM_IDX) continue;
    if (w.borrowed || isHarassmentLockedPhase(w.phase)) {
      resetWorkerCampSlot(w);
      continue;
    }
    if (w.id < prevId) ordered = false;
    prevId = w.id;
    eligible.push(w);
  }
  if (!ordered && eligible.length > 1) eligible.sort((a, b) => a.id - b.id);
  if (eligible.length === 0) return;

  const trips: readonly (FarmRingTripParams | null)[] = [
    campSlots.getFarmRingTrip(0),
    disabled ? null : campSlots.getFarmRingTrip(1),
    disabled ? null : campSlots.getFarmRingTrip(2),
  ];

  for (let idx = 0; idx < eligible.length; idx++) {
    const w = eligible[idx]!;
    const ring: FarmRingIndex = disabled ? 0 : farmRingForOrdinal(idx, anchors);
    const trip = trips[ring] ?? trips[0];
    const nextDrop = trip ? trip.dropSec : -1;
    const nextFill = trip ? trip.fillRate : undefined;
    const prevFill = w.fillRateOverride;
    const fillChanged = Math.abs((nextFill ?? -1) - (prevFill ?? -1)) > EPS;
    if (fillChanged) {
      sched.flushWorker(w);
      w.fillRateOverride = nextFill;
    }
    w.dropSecOverride = nextDrop;
    w.farmRing = ring;
    w.campZoneIndex = -1;
    w.campSlotRank = -1;
    w.campId = -1;
    if (fillChanged) {
      sched.scheduleIfReady(w);
    }
  }
}

/** 暂停目标木区在岗伐木民（修改 phase 与 unschedule 前强制 flushWorker，保留 carried/walkLeft/walkTotal 零丢包）。 */
export function pauseWoodZoneForMuleRelocateInPool(
  workers: readonly ScheduledWorker[],
  campId: number,
  resumeAtSec: number,
  sched: WorkerSlotSchedulerHooks,
): number {
  let paused = 0;
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (
      w.borrowed ||
      w.taskIdx !== WOOD_IDX ||
      w.campId !== campId ||
      w.phase === WorkerPhase.MuleRelocating ||
      isHarassmentLockedPhase(w.phase)
    ) {
      continue;
    }
    sched.flushWorker(w);
    w.mulePrevPhase = w.phase;
    w.phase = WorkerPhase.MuleRelocating;
    w.muleRelocateCampId = campId;
    w.muleRelocateUntil = resumeAtSec;
    sched.unschedule(w);
    paused += 1;
  }
  return paused;
}

/** 复工目标木区停工伐木民：还原 mulePrevPhase、清空停工字段并重新入堆。 */
export function resumeWoodZoneFromMuleRelocateInPool(
  workers: readonly ScheduledWorker[],
  campId: number,
  sched: WorkerSlotSchedulerHooks,
): number {
  let resumed = 0;
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]!;
    if (w.phase !== WorkerPhase.MuleRelocating || w.muleRelocateCampId !== campId) continue;
    const prev = w.mulePrevPhase;
    w.phase = prev !== undefined && prev !== WorkerPhase.MuleRelocating ? prev : WorkerPhase.Gathering;
    clearWorkerMuleRelocate(w);
    if (!w.borrowed) sched.scheduleIfReady(w);
    resumed += 1;
  }
  return resumed;
}
