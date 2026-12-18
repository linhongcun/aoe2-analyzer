/**
 * 沙盘一期（issue 2387）营地槽位拥挤衰减标定常数、walkTiles 正交缩放与工位分配纯领域模块。
 * 零 React / CORE / JSON 依赖，供 buildSimPhysics、buildSimWorkers、buildSimCampOwnership、
 * buildSimCampPayback 与 steadyState 共享单一真源。
 */

export type CampResourceTask = 'wood' | 'gold' | 'stone' | 'berries';
export type ExpandableCampTask = 'wood' | 'gold' | 'stone';

export const CAMP_RESOURCE_TASKS = ['wood', 'gold', 'stone', 'berries'] as const satisfies readonly CampResourceTask[];
export const EXPANDABLE_CAMP_TASKS = ['wood', 'gold', 'stone'] as const satisfies readonly ExpandableCampTask[];
export const CAMP_TASK_TIE_ORDER = ['wood', 'gold', 'stone', 'berries'] as const satisfies readonly CampResourceTask[];

export const CAMP_TASK_LABEL_ZH: Readonly<Record<CampResourceTask, string>> = {
  wood: '伐木',
  gold: '采金',
  stone: '采石',
  berries: '采果',
};

export type CampTaskCounts = Readonly<Record<CampResourceTask, number>>;

export const LUMBER_CAMP_IDS = [562, 563, 564, 565] as const;
export const MINING_CAMP_IDS = [584, 585, 586, 587] as const;
export const MILL_IDS = [68, 129, 130, 131] as const;
export const FOLWARK_IDS = [1734, 1711, 1720] as const;
export const MULE_CART_IDS = [1808] as const;
export const SETTLEMENT_IDS = [2556, 2558, 2560] as const;

export const CAMP_ALLOWED_TASKS_BY_BUILDING: Readonly<Record<number, readonly CampResourceTask[]>> = {
  562: ['wood'],
  563: ['wood'],
  564: ['wood'],
  565: ['wood'],
  584: ['gold', 'stone'],
  585: ['gold', 'stone'],
  586: ['gold', 'stone'],
  587: ['gold', 'stone'],
  68: ['berries'],
  129: ['berries'],
  130: ['berries'],
  131: ['berries'],
  1734: ['berries'],
  1711: ['berries'],
  1720: ['berries'],
  1808: ['wood', 'gold', 'stone'],
  2556: ['wood', 'gold', 'stone', 'berries'],
  2558: ['wood', 'gold', 'stone', 'berries'],
  2560: ['wood', 'gold', 'stone', 'berries'],
};

export const MULTI_TASK_CAMP_BUILDING_IDS: ReadonlySet<number> = new Set<number>([
  ...MINING_CAMP_IDS,
  ...MULE_CART_IDS,
  ...SETTLEMENT_IDS,
]);

export const BERRIES_MAX_EFFECTIVE_CAMPS = 1 as const;

export const MAX_EXPANDABLE_CAMPS_BY_TASK: Readonly<Record<ExpandableCampTask, number>> = {
  wood: 4,
  gold: 4,
  stone: 3,
};

export function isCampResourceTask(task: string): task is CampResourceTask {
  return task === 'wood' || task === 'gold' || task === 'stone' || task === 'berries';
}

export function isExpandableCampTask(task: string): task is ExpandableCampTask {
  return task === 'wood' || task === 'gold' || task === 'stone';
}

export function isMultiTaskCampBuilding(buildingId: number): boolean {
  return MULTI_TASK_CAMP_BUILDING_IDS.has(buildingId);
}

export function allowedCampTasksForBuilding(buildingId: number): readonly CampResourceTask[] {
  return CAMP_ALLOWED_TASKS_BY_BUILDING[buildingId] ?? [];
}

export function canBuildingServeCampTask(buildingId: number, task: CampResourceTask): boolean {
  return allowedCampTasksForBuilding(buildingId).includes(task);
}

export const WALK_TILES_SCALE_CONFIG = {
  anchor: 4,
  minWalkTiles: 1,
  maxWalkTiles: 10,
  slopePerTile: 0.15,
  minScale: 0.55,
  maxScale: 1.9,
} as const;

export const CAMP_SLOT_BASE_TILES = {
  wood: {
    rank01: 0.8,
    rank23: 1.8,
    rank45: 3.2,
    rank6Plus: 5.0,
  },
  mineral: {
    rank03: 1.2,
    rank45: 2.8,
    rank6Plus: 4.8,
  },
  berries: {
    rank03: 1.5,
    rank4Base: 3.0,
    rankStep: 0.75,
    maxExtraSteps: 4,
    maxTiles: 6.0,
  },
} as const;

export function walkTilesScale(walkTiles: number): number {
  const { anchor, minWalkTiles, maxWalkTiles, slopePerTile, minScale, maxScale } = WALK_TILES_SCALE_CONFIG;
  if (!Number.isFinite(walkTiles)) return 1.0;
  const clamped = Math.min(maxWalkTiles, Math.max(minWalkTiles, walkTiles));
  if (clamped === anchor) return 1.0;
  return Math.min(maxScale, Math.max(minScale, 1 + slopePerTile * (clamped - anchor)));
}

export function slotBaseTiles(task: CampResourceTask, rank: number): number {
  const r = Number.isFinite(rank) ? Math.max(0, Math.floor(rank)) : 0;
  if (task === 'wood') {
    if (r <= 1) return CAMP_SLOT_BASE_TILES.wood.rank01;
    if (r <= 3) return CAMP_SLOT_BASE_TILES.wood.rank23;
    if (r <= 5) return CAMP_SLOT_BASE_TILES.wood.rank45;
    return CAMP_SLOT_BASE_TILES.wood.rank6Plus;
  }
  if (task === 'gold' || task === 'stone') {
    if (r <= 3) return CAMP_SLOT_BASE_TILES.mineral.rank03;
    if (r <= 5) return CAMP_SLOT_BASE_TILES.mineral.rank45;
    return CAMP_SLOT_BASE_TILES.mineral.rank6Plus;
  }
  if (r <= 3) return CAMP_SLOT_BASE_TILES.berries.rank03;
  const steps = Math.min(r - 4, CAMP_SLOT_BASE_TILES.berries.maxExtraSteps);
  return Math.min(
    CAMP_SLOT_BASE_TILES.berries.maxTiles,
    CAMP_SLOT_BASE_TILES.berries.rank4Base + CAMP_SLOT_BASE_TILES.berries.rankStep * steps,
  );
}

export function campDropWalkTiles(task: CampResourceTask, rank: number, walkTiles: number, extraZoneTiles = 0): number {
  const extra = Number.isFinite(extraZoneTiles) ? Math.max(0, extraZoneTiles) : 0;
  return slotBaseTiles(task, rank) * walkTilesScale(walkTiles) + extra;
}

export interface ActiveCampZone {
  readonly campId: number;
  readonly buildingId: number;
  readonly task: CampResourceTask;
  readonly zoneIndex: number;
  readonly extraZoneTiles: number;
  readonly isSecondaryGold: boolean;
}

export interface WorkerCampSlotAssignment {
  readonly zoneIndex: number;
  readonly campId: number | null;
  readonly rank: number;
  readonly dropWalkTiles: number;
  readonly dropSec: number;
}

export function assignWorkerCampSlot(input: {
  readonly task: CampResourceTask;
  readonly ordinalInTask: number;
  readonly activeZones: readonly ActiveCampZone[];
  readonly walkTiles: number;
  readonly fallbackTcTiles: number;
  readonly speed: number;
}): WorkerCampSlotAssignment {
  const { task, ordinalInTask, activeZones, walkTiles, fallbackTcTiles, speed } = input;
  const effK = task === 'berries' ? Math.min(activeZones.length, BERRIES_MAX_EFFECTIVE_CAMPS) : activeZones.length;
  if (effK <= 0) {
    const dTiles = Math.max(0, fallbackTcTiles);
    return {
      zoneIndex: -1,
      campId: null,
      rank: -1,
      dropWalkTiles: dTiles,
      dropSec: speed > 1e-9 ? dTiles / speed : 0,
    };
  }
  const idx = Math.max(0, Math.floor(ordinalInTask));
  const zone = activeZones[idx % effK]!;
  const rank = Math.floor(idx / effK);
  const dTiles = campDropWalkTiles(task, rank, walkTiles, zone.extraZoneTiles);
  return {
    zoneIndex: zone.zoneIndex,
    campId: zone.campId,
    rank,
    dropWalkTiles: dTiles,
    dropSec: speed > 1e-9 ? dTiles / speed : 0,
  };
}

/** 给定单程回仓格数与基础采集参数，计算单民有效采集速率（资源/秒）。 */
export function effectiveCampWorkerRatePerSec(workRate: number, carry: number, speed: number, dropWalkTiles: number): number {
  if (!(workRate > 0) || !(carry > 0) || !(speed > 0)) return 0;
  const d = Math.max(0, dropWalkTiles);
  const cycleSec = carry / workRate + (2 * d) / speed;
  return cycleSec > 1e-9 ? carry / cycleSec : 0;
}

export interface TaskTotalRateInput {
  readonly task: CampResourceTask;
  readonly workerCount: number;
  readonly effectiveCamps: number;
  readonly workRate: number;
  readonly carry: number;
  readonly speed: number;
  readonly walkTiles: number;
  readonly fallbackTcTiles?: number;
  readonly extraZoneTiles?: number;
}

/**
 * 同源计算给定工种、人数 N（支持非负连续值以兼容稳态迭代）与有效营地数 K 下的总采集速率（资源/秒）。
 * - K <= 0 时按 fallbackTcTiles 回 TC 计；
 * - berries 严格锁定 K_eff = min(K, 1)。
 */
export function computeTaskTotalRatePerSec(input: TaskTotalRateInput): number {
  const { task, workerCount, effectiveCamps, workRate, carry, speed, walkTiles, fallbackTcTiles = 0, extraZoneTiles = 0 } = input;
  if (!(workerCount > 0) || !(workRate > 0) || !(carry > 0) || !(speed > 0)) return 0;
  const rawK = Math.max(0, Math.floor(effectiveCamps));
  const effK = task === 'berries' ? Math.min(rawK, BERRIES_MAX_EFFECTIVE_CAMPS) : rawK;
  if (effK <= 0) {
    return workerCount * effectiveCampWorkerRatePerSec(workRate, carry, speed, fallbackTcTiles);
  }
  const full = Math.floor(workerCount);
  const frac = workerCount - full;
  let total = 0;
  for (let idx = 0; idx < full; idx++) {
    const rank = Math.floor(idx / effK);
    const dTiles = campDropWalkTiles(task, rank, walkTiles, extraZoneTiles);
    total += effectiveCampWorkerRatePerSec(workRate, carry, speed, dTiles);
  }
  if (frac > 1e-12) {
    const rank = Math.floor(full / effK);
    const dTiles = campDropWalkTiles(task, rank, walkTiles, extraZoneTiles);
    total += frac * effectiveCampWorkerRatePerSec(workRate, carry, speed, dTiles);
  }
  return total;
}

export function computeTaskTotalRatePerMin(input: TaskTotalRateInput): number {
  return computeTaskTotalRatePerSec(input) * 60;
}

/** 计算当前最外侧 1 名同工种村民的有效采集速率（资源/秒），与借工停采机会成本同源。 */
export function computeOuterWorkerRatePerSec(input: TaskTotalRateInput): number {
  const n = Math.floor(input.workerCount);
  if (n <= 0) return 0;
  const rawK = Math.max(0, Math.floor(input.effectiveCamps));
  const effK = input.task === 'berries' ? Math.min(rawK, BERRIES_MAX_EFFECTIVE_CAMPS) : rawK;
  if (effK <= 0) {
    return effectiveCampWorkerRatePerSec(input.workRate, input.carry, input.speed, input.fallbackTcTiles ?? 0);
  }
  const rank = Math.floor((n - 1) / effK);
  const dTiles = campDropWalkTiles(input.task, rank, input.walkTiles, input.extraZoneTiles ?? 0);
  return effectiveCampWorkerRatePerSec(input.workRate, input.carry, input.speed, dTiles);
}
