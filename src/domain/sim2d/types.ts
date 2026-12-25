/**
 * issue 2015：单位 PK 2D 确定性物理战斗引擎与 Web Worker 冻结契约（零 UI、零 React、零 CORE 依赖）。
 * 所有线协议类型（Sim2dInput / Sim2dBatchInput / Sim2dWorkerRequest / Sim2dWorkerResponse）严格满足 structuredClone。
 */
import type { Cost, Unit } from '../types';
import type { Fighter } from '../duelFighter';
import type { KiteOptions } from '../contactKite';
import type { Sim2dElevation, Sim2dElevationModifiersBySide, Sim2dFormation, Sim2dTerrain } from './battleEnv';
import type {
  Sim2dBatchBuildingSampleFields,
  Sim2dBatchBuildingSummaryFields,
  Sim2dBuildingPlacement,
  Sim2dBuildingsBySide,
  Sim2dBuildingSummary,
  Sim2dEntityKind,
  Sim2dGarrisonSummary,
} from './buildingTypes';
import type { Sim2dRowSpecialConfig, Sim2dSpecialTelemetry } from './specialTypes';
import type { Sim2dOpeningWindow } from './openingTracker';

export const SIM2D_ENGINE_VERSION = 'sim2d-v1' as const;
export const SIM2D_MAX_PER_SIDE = 120;
export const SIM2D_MAX_RAW_BUFFER_BYTES = 6 * 1024 * 1024;
export const SIM2D_MAX_REPLAY_BYTES = 5 * 1024 * 1024;
export const SIM2D_DEFAULT_RUN_TIMEOUT_MS = 10_000;
export const SIM2D_DEFAULT_BATCH_TIMEOUT_MS = 30_000;
export const SIM2D_DEFAULT_SEED = 188329;
export const SIM2D_TICK_DT = 0.05;
export const SIM2D_MAX_TIME = 300;
export const SIM2D_MAX_TIME_LIMIT = 600;
export const SIM2D_SNAPSHOT_FPS = 10;
export const SIM2D_MAX_SNAPSHOT_FRAMES = 1200;
export const SIM2D_DEFAULT_BATCH_RUNS = 5;
export const SIM2D_MAX_BATCH_RUNS = 20;
export const SIM2D_UNIT_FRAME_STRIDE = 5; // [x, y, facing, hpRatio, stateCode]
export const SIM2D_UNIT_SPECIAL_STRIDE = 5; // [chargePct, shieldLeft, armorStrip, flags, statusFlags]
export const SIM2D_SIDE_SPECIAL_STRIDE = 28; // [0..7 既有, 8..14 issue 2045, 15..24 issue 2046, 25..27 reserved]
export const SIM2D_PROJ_STRIDE = 7; // [x, y, vx, vy, sideCode, kindCode, progress]
export const SIM2D_EFFECT_STRIDE = 6; // [x, y, radius, angle, kindCode, ageRatio]（PassThroughRay 时 radius 存射线长度）

export const SIM2D_PHYSICS = {
  FORMATION_ASPECT: 2.0,
  FORMATION_SPACING: 1.15,
  FORMATION_MIN_UNIT_DIAMETER: 0.7,
  COMBAT_RADIUS_OVERHANG_REF: 0.6,
  ROW_GAP: 0.6,
  MELEE_TOUCH_EPS: 0.05,
  WINDUP_LENIENCY: 0.25,
  PROJ_HIT_RADIUS: 0.06,
  LANDING_WINDOW_DIST: 1.0,
  CONGESTION_WEIGHT: 1.6,
  SOFT_OVERKILL_FACTOR: 0.75,
  WINDUP_INCOMING_WEIGHT: 0.75,
  SAME_TICK_RESERVE_WEIGHT: 0.2,
  OVERFLOW_LOAD_WEIGHT: 3.0,
  PASS_THROUGH_EXTRA_DIST: 2.0,
  DEFAULT_PROJ_SPEED: 7.0,
  STUCK_RETARGET_SEC: 2.0,
  NO_PROGRESS_SEC: 30.0,
  DISENGAGE_SEC: 5.0,
  /** issue 2147：单侧全灭尾流在途弹丸最大追算时长（秒），绝不截断 DoT */
  TAIL_PROJ_MAX_SEC: 10.0,
  SPATIAL_CELL_SIZE: 1.5,
  MAX_FRAME_PROJECTILES: 240,
  MAX_FRAME_EFFECTS: 80,
} as const;

/** 兼容 tsconfig isolatedModules: true 与 Vite esbuild，不使用 const enum */
export const SIM2D_UNIT_STATE = { Idle: 0, Moving: 1, Windup: 2, Attacking: 3, Kiting: 4, Dead: 5, Unborn: 6 } as const;
export type Sim2dUnitStateCode = (typeof SIM2D_UNIT_STATE)[keyof typeof SIM2D_UNIT_STATE];

export const SIM2D_PROJ_KIND = { Arrow: 0, Bolt: 1, Stone: 2, Bullet: 3, Thrown: 4, Secondary: 5 } as const;
export type Sim2dProjectileKindCode = (typeof SIM2D_PROJ_KIND)[keyof typeof SIM2D_PROJ_KIND];

export const SIM2D_EFFECT_KIND = {
  Trample: 0,
  Splash: 1,
  PassThroughRay: 2,
  Death: 3,
  ShieldBlock: 4,
  Dismount: 5,
  ChargeBurst: 6,
  ArmorStrip: 7,
  HussiteMitigate: 8,
  MeleeShieldBlock: 9,
  MeleeReflect: 10,
  AuraLost: 11,
  LowHpTransform: 12,
  DeathHealZone: 13,
  RangedChargeBurst: 14,
  BuildingCollapse: 15,
  GarrisonEject: 16,
} as const;
export type Sim2dEffectKindCode = (typeof SIM2D_EFFECT_KIND)[keyof typeof SIM2D_EFFECT_KIND];

export {
  SIM2D_SPECIAL_MECH_ORDER,
  type Sim2dRangedChargeVariant, type Sim2dRowChargeConfig, type Sim2dRowDamagedBonusConfig,
  type Sim2dRowDeathHealConfig, type Sim2dRowDismountConfig, type Sim2dRowDodgeShieldConfig,
  type Sim2dRowFormationAuraConfig, type Sim2dRowKillScalingConfig, type Sim2dRowLowHpTransformConfig,
  type Sim2dRowMeleeReflectionConfig, type Sim2dRowMeleeShieldConfig, type Sim2dRowOnHitAttackSpeedConfig,
  type Sim2dRowOnHitDotConfig, type Sim2dRowOnHitSlowConfig, type Sim2dRowProjectileGuidanceConfig,
  type Sim2dRowRangedChargeConfig, type Sim2dRowRegenConfig, type Sim2dRowSecondaryProjConfig,
  type Sim2dRowSpecialConfig, type Sim2dRowSpecialTelemetry, type Sim2dRowUnitAuraConfig,
  type Sim2dSideSpecialTelemetry, type Sim2dSpecialMechId, type Sim2dSpecialTelemetry, type Sim2dUnitAuraKind,
} from './specialTypes';
export type { Sim2dOpeningEndReason, Sim2dOpeningWindow } from './openingTracker';

export type Sim2dSide = 'a' | 'b';
export type Sim2dStatus = 'win' | 'draw' | 'timeout' | 'disengaged';

export interface Sim2dRowInput {
  readonly uid: number;
  readonly count: number;
  readonly fighter: Fighter;
  /** 与 src/domain/types.ts Unit['pic'] (number | string) 严格对齐 */
  readonly pic?: Unit['pic'];
  /** issue 2045：固定 DAT 单位类别（u.class_，用于三国英雄与盾墙目标判定） */
  readonly datClass?: number;
  /** issue 2017：纯数据特色机制配置（100% structuredClone 可克隆） */
  readonly special?: Sim2dRowSpecialConfig;
}

/** 100% 纯数据可序列化选项（严禁包含函数；进程内钩子走 Sim2dRuntimeOptions） */
export interface Sim2dOptions {
  readonly seed?: number; // 随机种子，缺省 SIM2D_DEFAULT_SEED (188329)
  readonly maxTime?: number; // 仿真时长上限（秒），缺省 SIM2D_MAX_TIME (300)，上限 600
  readonly recordReplay?: boolean; // 是否录制逐帧 2D 回放快照，缺省 true（batch 默认 false）
  readonly snapshotFps?: number; // 快照采样帧率（Hz），缺省 SIM2D_SNAPSHOT_FPS (10)
  readonly kite?: KiteOptions; // 远程拉扯选项，与现有 KiteOptions 完全同构
  readonly friendlyFireOnAllies?: boolean; // 远程范围溅射（标准 bal∈{0,1,2}）是否对友军生效，默认 true
  readonly enabledHookIds?: readonly string[]; // 纯数据机制开关 ID 预留（issue 2017 由 worker.ts 映射）
  readonly elevation?: Sim2dElevation; // issue 2047：高地坡度（默认 'flat'）
  readonly elevationModifiers?: Sim2dElevationModifiersBySide; // issue 2047：双方文明高地修饰（缺省全 0）
  readonly formation?: Sim2dFormation; // issue 2047：初始阵型间距模式（默认 'standard' / 'staggered'）
  readonly terrain?: Sim2dTerrain; // issue 2047：战场地形通道约束（默认 'open' / 'chokepoint'）
}

export interface Sim2dInput {
  readonly a: readonly Sim2dRowInput[];
  readonly b: readonly Sim2dRowInput[];
  readonly buildings?: Sim2dBuildingsBySide;
  readonly options?: Sim2dOptions;
}

export type Sim2dFallbackReason = 'over-unit-cap' | 'non-repeatable-attack' | 'missing-collision' | 'invalid-stats' | 'zero-speed-unreachable';

export interface Sim2dFallback {
  readonly status: 'fallback';
  readonly reason: Sim2dFallbackReason;
  readonly message: string;
  readonly side?: Sim2dSide;
  readonly unitName?: string;
  readonly limit?: number;
}

/** Food / Wood / Gold / Stone 按 Cost 同名键累计；total 按 duel.ts costSum(Cost) 同口径聚合 */
export interface Sim2dCostBreakdown {
  readonly Food: number;
  readonly Wood: number;
  readonly Gold: number;
  readonly Stone: number;
  readonly total: number;
}

export interface Sim2dRowSummary {
  readonly uid: number;
  readonly name: string;
  readonly initial: number;
  readonly spawned: number;
  readonly lost: number;
  readonly alive: number;
  readonly hp: number;
  readonly maxHpTotal: number;
  readonly lostCost: Sim2dCostBreakdown;
  readonly damageDealt: number;
  readonly friendlyFireDamage: number;
  readonly friendlyFireKills: number;
  readonly shotsFired: number;
  readonly shotsHit: number;
  readonly strayHits: number;
  readonly hasDismount: boolean;
  readonly dismountedAlive: number;
  readonly dismountedTotal: number;
  readonly mountedLostCost: Sim2dCostBreakdown;
  readonly aliveMaxHpTotal: number;
}

export interface Sim2dSideSummary {
  readonly rows: readonly Sim2dRowSummary[];
  readonly buildings?: readonly Sim2dBuildingSummary[];
  readonly garrison?: readonly Sim2dGarrisonSummary[];
  readonly total: {
    readonly initial: number;
    readonly spawned: number;
    readonly lost: number;
    readonly alive: number;
    readonly hp: number;
    readonly maxHpTotal: number;
    readonly lostCost: Sim2dCostBreakdown;
    readonly damageDealt: number;
    readonly hasDismount: boolean;
    readonly dismountedAlive: number;
    readonly dismountedTotal: number;
    readonly mountedLostCost: Sim2dCostBreakdown;
    readonly aliveMaxHpTotal: number;
    readonly friendlyFireDamage: number;
    readonly friendlyFireKills: number;
  };
  readonly kite: {
    readonly enabled: boolean;
    readonly triggered: boolean;
    readonly retreated: number;
    readonly capHit: boolean;
    readonly capHitAt: number | null;
  };
}

export interface Sim2dKeyTimes {
  readonly firstFireAt: number | null;
  readonly firstFireSide: Sim2dSide | 'both' | null;
  readonly firstFireAtA: number | null;
  readonly firstFireAtB: number | null;
  readonly returnFireAt: number | null;
  readonly returnFireSide: Sim2dSide | null;
  readonly meleeContactAt: number | null;
  readonly disengagedAt: number | null;
}

export interface Sim2dSummary {
  readonly engine: typeof SIM2D_ENGINE_VERSION;
  readonly seed: number;
  readonly dt: number;
  readonly ticks: number;
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly duration: number;
  readonly a: Sim2dSideSummary;
  readonly b: Sim2dSideSummary;
  readonly keyTimes: Sim2dKeyTimes;
  readonly stochasticRolls: number;
  readonly opening: Sim2dOpeningWindow | null;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly computeMs: number;
}

export interface Sim2dWorldBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface Sim2dUnitMeta {
  readonly id: number;
  readonly side: Sim2dSide;
  readonly rowIndex: number;
  readonly uid: number;
  readonly name: string;
  readonly pic?: Unit['pic'];
  readonly maxHp: number;
  readonly collisionRadius: number;
  readonly outlineRadius: number;
  readonly ranged: boolean;
  readonly rng: number;
  readonly cost: Cost;
  readonly costTotal: number;
  readonly isDynamicSpawn?: boolean;
  readonly spawnKind?: 'dismount' | 'extra' | 'garrison';
  readonly entityKind?: Sim2dEntityKind;
  readonly bid?: number;
  readonly minRange?: number;
  readonly canFire?: boolean;
  readonly placement?: Sim2dBuildingPlacement;
  readonly garrisonCapacity?: number;
  readonly initialGarrisonCount?: number;
  readonly initialRelicCount?: number;
  readonly sourceBuildingIndex?: number;
  readonly sourceGarrisonGroupIndex?: number;
  readonly chokepointDeferred?: boolean;
  readonly shieldMax?: number;
  readonly hasCharge?: boolean;
  readonly killScaleMax?: number;
  readonly hasHussiteCover?: boolean;
  readonly auraRange?: number;
  readonly hasMeleeShield?: boolean;
}

export type Sim2dEventKind =
  | 'first_fire'
  | 'return_fire'
  | 'melee_contact'
  | 'row_depleted'
  | 'kite_start'
  | 'retreat_cap'
  | 'disengaged'
  | 'battle_end'
  | 'first_dismount'
  | 'first_shield_break'
  | 'first_charge_hit'
  | 'first_melee_shield_break'
  | 'aura_source_lost'
  | 'first_low_hp_transform'
  | 'first_death_heal'
  | 'first_ranged_charge'
  | 'building_destroyed'
  | 'garrison_ejected';

export interface Sim2dEvent {
  readonly kind: Sim2dEventKind;
  readonly t: number;
  readonly side?: Sim2dSide | 'both';
  readonly rowIndex?: number;
  readonly uid?: number;
  readonly buildingIndex?: number;
  readonly bid?: number;
  readonly ejectedCount?: number;
  readonly x?: number;
  readonly y?: number;
}

export interface Sim2dReplay {
  readonly bounds: Sim2dWorldBounds;
  readonly frameCount: number;
  readonly unitCount: number;
  readonly aRowCount: number;
  readonly bRowCount: number;
  readonly units: readonly Sim2dUnitMeta[];
  /** Float64Array（长度 = frameCount）：严格守住 times[0] === 0 与 times[frameCount - 1] === summary.duration */
  readonly times: Float64Array;
  /** Float32Array（长度 = frameCount * unitCount * 5）：[x, y, facing, hpRatio, stateCode] */
  readonly unitFrames: Float32Array;
  /** Uint16Array（长度 = frameCount * (aRowCount + bRowCount)）：按 [A0..Ak, B0..Bm] 顺序存每帧存活数 */
  readonly rowAlive: Uint16Array;
  /** Float64Array（长度 = frameCount * (aRowCount + bRowCount)）：每帧每行剩余总血量，末帧与 summary 严格 === */
  readonly rowHp: Float64Array;
  /** CSR 布局活跃弹道：帧 f 区间 [projFrameOffsets[f], projFrameOffsets[f + 1])，每条 7 float */
  readonly projFrameOffsets: Uint32Array;
  readonly projectiles: Float32Array;
  /**
   * CSR 布局瞬态特效：帧 f 区间 [effectFrameOffsets[f], effectFrameOffsets[f + 1])，每条 6 float：[x, y, radius, angle, kindCode, ageRatio]。
   * 注意：当 kindCode === SIM2D_EFFECT_KIND.PassThroughRay 时，radius 存穿透射线长度（格）。
   */
  readonly effectFrameOffsets: Uint32Array;
  readonly effects: Float32Array;
  /** 离散关键事件 */
  readonly events: readonly Sim2dEvent[];
  /** issue 2017 / issue 2046：可选紧凑单位特色机制通道（长度 = frameCount * unitCount * 5） */
  readonly unitSpecialFrames?: Uint8Array;
  /** issue 2017 / issue 2045 / issue 2046：可选紧凑阵营特色机制实时统计通道（长度 = frameCount * 2 * 28） */
  readonly sideSpecialFrames?: Float32Array;
}

export type Sim2dOutcome = { readonly status: 'ok'; readonly summary: Sim2dSummary; readonly replay?: Sim2dReplay } | Sim2dFallback;

export interface Sim2dBatchInput {
  readonly a: readonly Sim2dRowInput[];
  readonly b: readonly Sim2dRowInput[];
  readonly buildings?: Sim2dBuildingsBySide;
  readonly baseSeed?: number;
  /** 1..20，默认 5 */
  readonly runs?: number;
  readonly options?: Omit<Sim2dOptions, 'seed' | 'recordReplay'>;
}

export interface Sim2dBatchSample extends Sim2dBatchBuildingSampleFields {
  readonly seed: number;
  readonly status: Sim2dStatus;
  readonly winner: Sim2dSide | 'draw' | null;
  readonly duration: number;
  readonly aAlive: number;
  readonly bAlive: number;
  readonly aHp: number;
  readonly bHp: number;
  readonly aLostTotal: number;
  readonly bLostTotal: number;
  readonly aDismountedAlive: number;
  readonly bDismountedAlive: number;
  readonly aMountedLostTotal: number;
  readonly bMountedLostTotal: number;
}

export interface Sim2dBatchSummary extends Sim2dBatchBuildingSummaryFields {
  readonly engine: typeof SIM2D_ENGINE_VERSION;
  readonly baseSeed: number;
  readonly runs: number;
  readonly requestedRuns: number;
  readonly deterministic: boolean;
  readonly aWins: number;
  readonly bWins: number;
  readonly draws: number;
  readonly incomplete: number;
  readonly aWinRate: number;
  readonly bWinRate: number;
  readonly duration: { readonly mean: number; readonly median: number; readonly min: number; readonly max: number };
  readonly aAlive: { readonly mean: number; readonly min: number; readonly max: number };
  readonly bAlive: { readonly mean: number; readonly min: number; readonly max: number };
  readonly aHpMean: number;
  readonly bHpMean: number;
  readonly aLostTotalMean: number;
  readonly bLostTotalMean: number;
  readonly aDismountedAliveMean: number;
  readonly bDismountedAliveMean: number;
  readonly aMountedLostTotalMean: number;
  readonly bMountedLostTotalMean: number;
  readonly samples: readonly Sim2dBatchSample[];
  readonly computeMs: number;
}

export type Sim2dBatchOutcome = { readonly status: 'ok'; readonly batch: Sim2dBatchSummary } | Sim2dFallback;

export {
  SIM2D_DEFENSE_BUILDING_IDS,
  SIM2D_MAX_BUILDINGS_PER_SIDE,
  type Sim2dBuildingPlacement,
  type Sim2dBuildingSecondaryConfig,
  type Sim2dBuildingsBySide,
  type Sim2dBuildingSlotInput,
  type Sim2dBuildingSummary,
  type Sim2dEntityKind,
  type Sim2dGarrisonGroupInput,
  type Sim2dGarrisonSummary,
} from './buildingTypes';
export {
  SIM2D_BATTLE_ENV_PHYSICS,
  type Sim2dElevation,
  type Sim2dElevationModifiers,
  type Sim2dElevationModifiersBySide,
  type Sim2dFormation,
  type Sim2dTerrain,
} from './battleEnv';
export type {
  Sim2dDotDamageRequest,
  Sim2dDotInstance,
  Sim2dDynamicProjectileRequest,
  Sim2dDynamicSpawnRequest,
  Sim2dEffectEmit,
  Sim2dHitInfo,
  Sim2dHook,
  Sim2dHookContext,
  Sim2dInterceptDecision,
  Sim2dMeleeInterceptContext,
  Sim2dPreAttackPatch,
  Sim2dReflectionDamageRequest,
  Sim2dRuntimeOptions,
  Sim2dRuntimeProjectile,
  Sim2dRuntimeUnit,
  UnitSpecialState,
} from './runtimeTypes';

/** 100% 满足 structuredClone，严禁携带函数 */
export type Sim2dWorkerRequest =
  | { readonly type: 'run'; readonly runId: number; readonly input: Sim2dInput }
  | { readonly type: 'batch'; readonly runId: number; readonly input: Sim2dBatchInput }
  | { readonly type: 'cancel'; readonly runId: number };

export type Sim2dWorkerResponse =
  | { readonly type: 'progress'; readonly runId: number; readonly completed: number; readonly total: number }
  | { readonly type: 'result'; readonly runId: number; readonly outcome: Sim2dOutcome }
  | { readonly type: 'batch-result'; readonly runId: number; readonly outcome: Sim2dBatchOutcome }
  | { readonly type: 'cancelled'; readonly runId: number }
  | { readonly type: 'error'; readonly runId: number; readonly message: string };

export type Sim2dClientResult<T> =
  | { readonly status: 'ok'; readonly runId: number; readonly data: T }
  | { readonly status: 'cancelled'; readonly runId: number }
  | { readonly status: 'error'; readonly runId: number; readonly message: string; readonly errorKind?: 'timeout' | 'runtime' };

export interface Sim2dWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  addEventListener(type: 'message' | 'error', listener: (ev: { data?: unknown; message?: string }) => void): void;
  removeEventListener(type: 'message' | 'error', listener: (ev: { data?: unknown; message?: string }) => void): void;
}

export interface Sim2dClientOptions {
  readonly workerFactory?: () => Sim2dWorkerLike;
  readonly runTimeoutMs?: number;
  readonly batchTimeoutMs?: number;
  readonly allowSyncFallback?: boolean;
}

export interface Sim2dClientHandle<T> {
  readonly runId: number;
  readonly promise: Promise<Sim2dClientResult<T>>;
  cancel(): void;
}

export interface Sim2dClient {
  run(input: Sim2dInput): Sim2dClientHandle<Sim2dOutcome>;
  runBatch(input: Sim2dBatchInput, onProgress?: (completed: number, total: number) => void): Sim2dClientHandle<Sim2dBatchOutcome>;
  cancelActive(): void;
  dispose(): void;
}
