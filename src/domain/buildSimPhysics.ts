/**
 * 开局模拟器物理常量、分资源站距契约、农田校准模型与投放建筑门控（Issue 1869）。
 * 纯领域模块：零 React/UI/CORE/JSON 依赖，供 buildSim 与 customBuildPlanner 共享单一真源。
 */
import type { Task } from './buildOrder';

export type SiteDistanceKey = 'wood' | 'berries' | 'gold' | 'stone' | 'boar';

export interface SiteDistances {
  /** TC 到伐木区的单程可走格数（tiles） */
  wood: number;
  /** TC 到浆果丛的单程可走格数（tiles） */
  berries: number;
  /** TC 到金矿的单程可走格数（tiles） */
  gold: number;
  /** TC 到石矿的单程可走格数（tiles） */
  stone: number;
  /** TC 到野猪点的单程可走格数（tiles） */
  boar: number;
}

export const SITE_DISTANCE_KEYS = ['wood', 'berries', 'gold', 'stone', 'boar'] as const satisfies readonly SiteDistanceKey[];

export const SITE_DISTANCE_BOUNDS = { min: 0, max: 60 } as const;

export const SITE_DISTANCE_PRESETS: Readonly<Record<'near' | 'mid' | 'far', Readonly<SiteDistances>>> = {
  near: { wood: 9, berries: 10, gold: 11, stone: 12, boar: 14 },
  mid: { wood: 11, berries: 12, gold: 15, stone: 16, boar: 16 },
  far: { wood: 14, berries: 15, gold: 21, stone: 22, boar: 19 },
} as const;

const WALK_RANGE = { min: 1, max: 10, default: 4 } as const;
const SITE_KEY_SET = new Set<string>(SITE_DISTANCE_KEYS);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 将 walkTiles（非有限值兜底默认 4，夹紧至 [1, 10]）与可选部分覆写解析为完整 5 键站距（tiles）。 */
export function resolveSiteDistances(walkTiles: number, overrides?: Partial<SiteDistances>): SiteDistances {
  const w = Number.isFinite(walkTiles) ? clamp(walkTiles, WALK_RANGE.min, WALK_RANGE.max) : WALK_RANGE.default;
  const pick = (key: SiteDistanceKey, derived: number): number => {
    const raw = overrides?.[key];
    return typeof raw === 'number' && Number.isFinite(raw) ? clamp(raw, SITE_DISTANCE_BOUNDS.min, SITE_DISTANCE_BOUNDS.max) : derived;
  };
  return {
    wood: pick('wood', 7 + w),
    berries: pick('berries', 8 + w),
    gold: pick('gold', 7 + 2 * w),
    stone: pick('stone', 8 + 2 * w),
    boar: pick('boar', 12 + w),
  };
}

/** 过滤并夹紧显式传入的站距覆写；无有效键时返回 undefined，避免空对象污染 SimParams。 */
export function normalizeSiteDistanceOverrides(raw?: Partial<SiteDistances>): Partial<SiteDistances> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Partial<SiteDistances> = {};
  let hasAny = false;
  for (const key of SITE_DISTANCE_KEYS) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = clamp(value, SITE_DISTANCE_BOUNDS.min, SITE_DISTANCE_BOUNDS.max);
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

/** 校验外部传入的 siteDistances 结构与取值范围（[0, 60] 有限数），供 validateGoal 等边界调用。 */
export function validateSiteDistances(
  raw: unknown,
): { ok: true; value: Partial<SiteDistances> | undefined } | { ok: false; key?: string; reasonZh: string } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reasonZh: '分资源站点距离必须是键值对象。' };
  }
  const obj = raw as Record<string, unknown>;
  const out: Partial<SiteDistances> = {};
  let hasAny = false;
  for (const [key, value] of Object.entries(obj)) {
    if (!SITE_KEY_SET.has(key)) {
      return { ok: false, key, reasonZh: `不支持的资源站点距离键「${key}」。` };
    }
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < SITE_DISTANCE_BOUNDS.min || value > SITE_DISTANCE_BOUNDS.max) {
      return {
        ok: false,
        key,
        reasonZh: `资源站点距离 ${key} 须为 ${SITE_DISTANCE_BOUNDS.min}–${SITE_DISTANCE_BOUNDS.max} 之间的有限数字。`,
      };
    }
    out[key as SiteDistanceKey] = value;
    hasAny = true;
  }
  return { ok: true, value: hasAny ? out : undefined };
}

/** 首圈标准 3x3 农田实战有效效率物理常量（Issue 1869 冻结）。 */
export const FARM_PHYSICS = {
  /** 3x3 农田内单单位食物对应的平均田内挪步/翻地换位距离（tiles / food），按 1/speed 缩放，全文明含高棉适用 */
  inPlotWalkTilesPerFood: 0.25,
  /** 3x3 农田采点相对边缘交仓口的几何偏置（tiles），与 nearTiles 共同按 1/(carry*speed) 缩放，高棉免回仓时为 0 */
  edgeOffsetTiles: 1.0,
  /** 固定 DE 188329 .dat 农田建筑（unit 50 / 1187）基础供给上限（food/s） */
  baseSupplyCap: 0.4,
} as const;

export interface CalibratedFarmInput {
  workRate: number;
  carry: number;
  speed: number;
  nearTiles: number;
  farmNoWalk?: boolean;
  /** 显式供给上限；未传时默认使用 FARM_PHYSICS.baseSupplyCap（0.40）。传 Infinity 可获取未封顶物理速率。 */
  supplyCap?: number;
}

export interface CalibratedFarmTrip {
  workSec: number;
  inFarmWalkSec: number;
  dropWalkTiles: number;
  dropSec: number;
  rawRate: number;
  effectiveRate: number;
  cycleSec: number;
  gatherSec: number;
  fillRate: number;
  directDeposit: boolean;
}

const EPS = 1e-9;

/**
 * 计算首圈标准农田单趟周期与离散装包参数（零双计步行）。
 * 当按 gatherSec 装满 carry 并走往返 2*dropSec 时，长期均速严格等于 effectiveRate。
 */
export function calibratedFarmTrip(input: CalibratedFarmInput): CalibratedFarmTrip {
  const farmNoWalk = !!input.farmNoWalk;
  const supplyCap = input.supplyCap ?? FARM_PHYSICS.baseSupplyCap;
  if (!(input.workRate > 0) || !(input.carry > 0) || !(input.speed > 0)) {
    return {
      workSec: 0,
      inFarmWalkSec: 0,
      dropWalkTiles: 0,
      dropSec: 0,
      rawRate: 0,
      effectiveRate: 0,
      cycleSec: 0,
      gatherSec: 0,
      fillRate: 0,
      directDeposit: farmNoWalk,
    };
  }
  const near = Math.max(0, input.nearTiles);
  const workSec = input.carry / input.workRate;
  const inFarmWalkSec = (FARM_PHYSICS.inPlotWalkTilesPerFood * input.carry) / input.speed;
  const dropWalkTiles = farmNoWalk ? 0 : near + FARM_PHYSICS.edgeOffsetTiles;
  const dropSec = dropWalkTiles / input.speed;
  const rawRate = input.carry / (workSec + inFarmWalkSec + 2 * dropSec);
  const effectiveRate = Number.isFinite(supplyCap) ? Math.min(rawRate, supplyCap) : rawRate;
  const cycleSec = effectiveRate > EPS ? input.carry / effectiveRate : 0;
  const gatherSec = Math.max(EPS, cycleSec - 2 * dropSec);
  const fillRate = effectiveRate > EPS ? (farmNoWalk ? effectiveRate : input.carry / gatherSec) : 0;
  return { workSec, inFarmWalkSec, dropWalkTiles, dropSec, rawRate, effectiveRate, cycleSec, gatherSec, fillRate, directDeposit: farmNoWalk };
}

/** 农田实战有效采集速率（food/s）；供 buildSim 与 steadyState 共同调用的单一真源。 */
export function calibratedFarmRate(input: CalibratedFarmInput): number {
  return calibratedFarmTrip(input).effectiveRate;
}

/** 固定 DE 188329 .dat 伐木可投放建筑：伐木场 562(及升级形态)、骡车 1808、聚落 2556(及升级形态)。 */
export const DROP_OFF_WOOD = [562, 563, 564, 565, 1808, 2556, 2558, 2560] as const;

/** 固定 DE 188329 .dat 采矿可投放建筑：采矿营地 584(及升级形态)、骡车 1808、聚落 2556(及升级形态)。 */
export const DROP_OFF_MINE = [584, 585, 586, 587, 1808, 2556, 2558, 2560] as const;

/** 固定 DE 188329 .dat 浆果可投放建筑：磨坊 68(及升级形态)、波兰大庄园 1734(含 1711/1720)、聚落 2556；严禁包含 1808 骡车。 */
export const DROP_OFF_BERRIES = [68, 129, 130, 131, 1734, 1711, 1720, 2556, 2558, 2560] as const;

/** 无城镇中心时狩猎/牧羊可用交存建筑（含磨坊、大庄园、聚落与骡车 1808）。 */
export const DROP_OFF_FOOD_NO_TC = [...DROP_OFF_BERRIES, 1808] as const;

const DROP_OFF_FISH_NO_TC = [45, 1189, ...DROP_OFF_BERRIES] as const;

export const ALL_DROP_OFF_BUILDING_IDS: ReadonlySet<number> = new Set<number>([...DROP_OFF_WOOD, ...DROP_OFF_MINE, ...DROP_OFF_BERRIES, 109]);

const hasAnyBuilt = (built: ReadonlyMap<number, number>, ids: readonly number[]): boolean => {
  for (let i = 0; i < ids.length; i++) if ((built.get(ids[i]!) ?? 0) > 0) return true;
  return false;
};

/** 判定某工种在当前已完工建筑集合中是否拥有任意合法交存点（含 TC 存在快速路径与 0-TC 严格校验）。 */
export function hasAnyDropOffForTask(built: ReadonlyMap<number, number>, task: Task, farmNoWalk = false): boolean {
  if ((built.get(109) ?? 0) > 0) return true;
  if (task === 'wood') return hasAnyBuilt(built, DROP_OFF_WOOD);
  if (task === 'gold' || task === 'stone') return hasAnyBuilt(built, DROP_OFF_MINE);
  if (task === 'berries') return hasAnyBuilt(built, DROP_OFF_BERRIES);
  if (task === 'farm') return farmNoWalk || hasAnyBuilt(built, DROP_OFF_BERRIES);
  if (task === 'fish') return hasAnyBuilt(built, DROP_OFF_FISH_NO_TC);
  if (task === 'build') return true;
  return hasAnyBuilt(built, DROP_OFF_FOOD_NO_TC);
}

/** 判定某工种在当前已完工建筑集合中是否拥有有效就近投放建筑。 */
export function hasCompletedDropOff(built: ReadonlyMap<number, number>, task: Task): boolean {
  if (task === 'wood') return hasAnyBuilt(built, DROP_OFF_WOOD);
  if (task === 'gold' || task === 'stone') return hasAnyBuilt(built, DROP_OFF_MINE);
  if (task === 'berries') return hasAnyBuilt(built, DROP_OFF_BERRIES);
  return true;
}

/** 计算某工种当前有效的单程回仓格数（未建营地前木/金/石/果按回 TC 远距 siteDistances 计）。 */
export function dropOffWalkTiles(
  task: Task,
  built: ReadonlyMap<number, number>,
  walkTiles: number,
  nearTiles: number,
  siteDistances: Readonly<SiteDistances>,
  farmNoWalk: boolean,
): number {
  if (task === 'farm') return farmNoWalk ? 0 : Math.max(0, nearTiles) + FARM_PHYSICS.edgeOffsetTiles;
  if (task === 'wood') return hasCompletedDropOff(built, 'wood') ? walkTiles : siteDistances.wood;
  if (task === 'gold') return hasCompletedDropOff(built, 'gold') ? walkTiles : siteDistances.gold;
  if (task === 'stone') return hasCompletedDropOff(built, 'stone') ? walkTiles : siteDistances.stone;
  if (task === 'berries') return hasCompletedDropOff(built, 'berries') ? nearTiles : siteDistances.berries;
  return nearTiles;
}

export type ResourceZone = 'tc' | 'wood' | 'berries' | 'gold' | 'stone';

export const TASK_ZONE: Readonly<Record<Task, ResourceZone>> = {
  sheep: 'tc',
  boar: 'tc',
  deer: 'tc',
  hunt: 'tc',
  farm: 'tc',
  fish: 'tc',
  build: 'tc',
  wood: 'wood',
  berries: 'berries',
  gold: 'gold',
  stone: 'stone',
};

export const taskZone = (task: Task): ResourceZone => TASK_ZONE[task];

export function zoneDistanceTiles(zone: ResourceZone, sd: Readonly<SiteDistances>): number {
  if (zone === 'wood') return sd.wood;
  if (zone === 'berries') return sd.berries;
  if (zone === 'gold') return sd.gold;
  if (zone === 'stone') return sd.stone;
  return 0;
}

/** 跨区转岗正交几何路程：同区 0、TC <-> 远端为 d(远端)、两远端之间为 sqrt(d_A^2 + d_B^2)。 */
export function transferDistanceTiles(fromZone: ResourceZone, toZone: ResourceZone, sd: Readonly<SiteDistances>): number {
  if (fromZone === toZone) return 0;
  if (fromZone === 'tc') return zoneDistanceTiles(toZone, sd);
  if (toZone === 'tc') return zoneDistanceTiles(fromZone, sd);
  return Math.hypot(zoneDistanceTiles(fromZone, sd), zoneDistanceTiles(toZone, sd));
}

/** 开局首羊归位延迟距离（tiles）：通用移速 0.8 下为 5.0 游戏秒，仅作用于 t < openingSheepReadyAt 的早期吃羊窗口。 */
export const OPENING_SHEEP_SEARCH_TILES = 4.0;

export {
  BERRIES_MAX_EFFECTIVE_CAMPS,
  CAMP_SLOT_BASE_TILES,
  WALK_TILES_SCALE_CONFIG,
  allowedCampTasksForBuilding,
  assignWorkerCampSlot,
  campDropWalkTiles,
  canBuildingServeCampTask,
  computeOuterWorkerRatePerSec,
  computeTaskTotalRatePerMin,
  computeTaskTotalRatePerSec,
  effectiveCampWorkerRatePerSec,
  isCampResourceTask,
  isExpandableCampTask,
  isMultiTaskCampBuilding,
  slotBaseTiles,
  walkTilesScale,
  type ActiveCampZone,
  type CampResourceTask,
  type CampTaskCounts,
  type ExpandableCampTask,
  type WorkerCampSlotAssignment,
} from './buildSimCampSlots';
export {
  FARM_RING_CONFIG,
  calibratedFarmRingTrip,
  computeMultiRingFarmRates,
  farmRingExtraWalkTiles,
  farmRingForOrdinal,
  type CalibratedFarmRingInput,
  type CalibratedFarmRingTrip,
  type FarmRingIndex,
  type MultiRingFarmRateSummary,
} from './buildSimFarmRings';
export {
  WOODLINE_DEGRADATION_CONFIG,
  computeWoodlineExtraTiles,
  computeWoodlineGrossDelta,
  woodDropWalkTiles,
  type CampAssignmentTask,
} from './buildSimWoodline';
