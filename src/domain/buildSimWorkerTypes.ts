/**
 * 开局模拟器个体村民状态机零运行期依赖基础类型层（issue 1954 · Rule 4 冻结契约）。
 * 严禁任何非顶层 import type 的导入，彻底消除 buildSimWorkers 与 buildSimWorkerHarassment 的静态环与 TDZ。
 */
import type { Task } from './buildOrder';
import type { Res } from './buildSim';

export const WORKER_TASKS = ['sheep', 'boar', 'deer', 'hunt', 'berries', 'farm', 'fish', 'wood', 'gold', 'stone', 'build'] as const satisfies readonly Task[];
export const WORKER_TASK_COUNT = WORKER_TASKS.length;

export const TASK_INDEX: Readonly<Record<Task, number>> = {
  sheep: 0,
  boar: 1,
  deer: 2,
  hunt: 3,
  berries: 4,
  farm: 5,
  fish: 6,
  wood: 7,
  gold: 8,
  stone: 9,
  build: 10,
};

export const TASK_RES: readonly (Res | null)[] = ['food', 'food', 'food', 'food', 'food', 'food', 'food', 'wood', 'gold', 'stone', null];

/** 保留 0–4 既有步态零改动，顺序追加 5–9 外部骚扰/转场/次金补营步态（issue 1954）。 */
export const WorkerPhase = {
  Gathering: 0,
  WalkToSite: 1,
  WalkToDrop: 2,
  WalkBack: 3,
  LureBoar: 4,
  RetreatToTc: 5,
  Sheltering: 6,
  WalkBackFromShelter: 7,
  RelocateGold: 8,
  BuildSecondaryCamp: 9,
} as const;
export type WorkerPhase = (typeof WorkerPhase)[keyof typeof WorkerPhase];

export interface WorkerAgent {
  readonly id: number;
  taskIdx: number;
  phase: WorkerPhase;
  walkLeft: number;
  carried: number;
  borrowed: boolean;
  /** 进入 WalkToSite / WalkBackFromShelter / RelocateGold 时的总路程秒数，用于中途受扰按比例折返 */
  walkTotal: number;
  /** 驻留 TC 绝对解除时刻（游戏秒，默认 0） */
  shelterUntil: number;
  /** RetreatToTc 尚未抵 TC 时待执行的驻留时长（秒，默认 0） */
  pendingShelterSec: number;
  /** 当前 carried 的来源工种索引（默认等于 taskIdx；在撤离/转场/补营期间遭遇 transfer 时保原工种守恒交仓） */
  carryTaskIdx: number;
  /** 当前 carried 中采自墙内主金/次金的数量（默认 0；用于墙外三金混合背包精确拆账） */
  insideGoldCarried: number;
  /** 一期 issue 2387：当前槽位精确单程回仓耗时（秒）；未设置或 < 0 时回退工种级标量 dropSec[ti] */
  dropSecOverride?: number;
  /** 一期 issue 2387：当前分配的活跃营地分区号（0-based；回 TC 或未绑定为 -1），供二期 issue 2388 林线账本消费 */
  campZoneIndex?: number;
  /** 一期 issue 2387：当前分配的单营地内 0-based 槽位序（回 TC 或未绑定为 -1），供 borrow 外侧工位优先借工消费 */
  campSlotRank?: number;
}

export interface FishingShipAgent {
  phase: WorkerPhase;
  walkLeft: number;
  carried: number;
}

export interface TaskPhysicsEntry {
  fillRate: number;
  carryCap: number;
  dropSec: number;
  directDeposit: boolean;
  /** 是否有任意合法交存点（缺省 true；0-TC 无营地时为 false，满包原地挂起不入账） */
  canDeposit?: boolean;
}

export interface WorkerFoodDraw {
  drawNatural: (task: Task, want: number) => { gained: number; depleted: boolean };
  drawNaturalIdx?: (ti: number, want: number) => { gained: number; depleted: boolean };
  naturalReachable?: (ti: number) => number;
  drawFarm: (workerId: number, want: number) => { gained: number; depleted: boolean };
  farmRemaining?: (workerId: number) => number;
  releaseFarmPlot: (workerId: number) => void;
}

export interface FishingShipPhysics {
  fillRate: number;
  carryCap: number;
  dropSec: number;
}

/**
 * 统一交仓回调（向后兼容既有 3 参调用方）：
 * 当墙外三金激活且交仓资源为 gold 时，由工人池显式传入第 4 参数 insideGoldPart（混合背包中属墙内旧主金部分）。
 */
export type DepositCallback = (task: Task, res: Res, amount: number, insideGoldPart?: number) => void;

/** 非骚扰既有路径（普通跨资源转岗/借工/引猪/重型锁定）清包审计回调。 */
export type NonHarassmentDiscardCallback = (res: Res, amount: number) => void;
