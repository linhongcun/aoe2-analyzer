/**
 * issue 2015：2D 引擎运行时实体、弹道与面向 issue 2017（3/3）的进程内扩展钩子强类型契约。
 * 注意：Sim2dHook 与 Sim2dRuntimeOptions 仅限进程内调用，绝不经 postMessage 序列化。
 */
import type { Unit } from '../types';
import type { Fighter } from '../duelFighter';
import type {
  Sim2dBatchInput,
  Sim2dBatchOutcome,
  Sim2dEffectKindCode,
  Sim2dEntityKind,
  Sim2dEvent,
  Sim2dGarrisonSourceType,
  Sim2dInput,
  Sim2dOutcome,
  Sim2dProjectileKindCode,
  Sim2dRowSecondaryProjConfig,
  Sim2dSide,
  Sim2dUnitStateCode,
} from './types';

export interface Sim2dDotInstance {
  readonly attackerId: number;
  readonly attackerSide: Sim2dSide;
  readonly attackerRowIndex: number;
  readonly kind: 'bleed' | 'poison';
  readonly dps: number;
  readonly expiresAt: number;
}

export interface Sim2dDotDamageRequest {
  readonly attackerId: number;
  readonly attackerSide: Sim2dSide;
  readonly attackerRowIndex: number;
  readonly victimId: number;
  readonly damage: number;
  readonly kind: 'bleed' | 'poison';
}

export interface UnitSpecialState {
  charge: number;
  maxCharge: number;
  shieldCharges: number;
  kills: number;
  /** issue 2017：独立受控击杀成长叠层，仅由 killScaling.onDeath 校验前置条件后写入并封顶 maxStacks */
  killStacks: number;
  bonusAttack: number;
  bonusMaxHp: number;
  armorStripMelee: number;
  armorStripPierce: number;
  /** issue 2045：外放光环、编队增益与铁浮屠近战格挡盾运行时状态 */
  auraSpeedMult: number;
  auraReloadReduce: number;
  auraRegenPerSec: number;
  formationAttackBonus: number;
  formationArmorBonus: number;
  formationHpBonus: number;
  formationHpPct: number;
  meleeShieldMax: number;
  meleeShieldCharge: number;
  meleeShieldCharges: number;
  /** issue 2046：命中特效（DoT / 减速 / 越战越快）、低血变身与陆战充能远程运行时状态 */
  dotInstances: Sim2dDotInstance[];
  slowSpeedMult: number;
  slowUntil: number;
  atkSpeedExpiries: number[];
  attackSpeedReduce: number;
  lowHpTransformed: boolean;
  lowHpAttackDelta: number;
  lowHpMeleeArmorDelta: number;
  lowHpPierceArmorDelta: number;
  lowHpSpeedDelta: number;
  lowHpRofDelta: number;
  rangedCharge: number;
  rangedChargeMax: number;
  custom?: Record<string, number | boolean>;
}

/** issue 2726：逐发连射副箭运行中队列（连续浮点时间轴，绝不按 tick 量化）。 */
export interface Sim2dActiveBurst {
  remaining: number;
  nextShotIndex: number;
  readonly totalInVolley: number;
  nextShotAt: number;
  readonly stepSeconds: number;
  targetId: number;
  dirX: number;
  dirY: number;
  readonly config: Sim2dRowSecondaryProjConfig;
}

export interface Sim2dRuntimeUnit {
  readonly id: number;
  readonly side: Sim2dSide;
  readonly sideSign: 1 | -1;
  readonly rowIndex: number;
  readonly formationRowIndex: number;
  readonly slotInRow: number;
  readonly uid: number;
  readonly fighter: Fighter;
  readonly pic?: Unit['pic'];
  readonly datClass?: number;
  readonly collisionRadius: number;
  readonly outlineRadius: number;
  readonly combatRadius: number;
  readonly speed: number;
  readonly minRange: number;
  readonly attackDelay: number;
  readonly projectileSpeed: number;
  readonly accuracyDispersion: number;
  readonly blastAttackLevel: number;
  readonly friendlyFireDamage: number;
  readonly hasGuidance: boolean;
  readonly entityKind: Sim2dEntityKind;
  readonly buildingIndex?: number;
  readonly garrisonGroupIndex?: number;
  readonly sourceGarrisonType?: Sim2dGarrisonSourceType;
  readonly sourceRowIndex?: number;
  readonly sourceCarrierUnitId?: number;
  readonly canFire?: boolean;
  readonly chokepointDeferred?: boolean;
  readonly isDynamicSpawn: boolean;
  readonly spawnKind?: 'dismount' | 'extra' | 'garrison';
  maxHp: number;
  hp: number;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  state: Sim2dUnitStateCode;
  targetId: number;
  nextAttackStartAt: number;
  lastWindupStartAt: number;
  windupStartAt: number | null;
  windupEndAt: number | null;
  /** issue 2726：最近一次主弹前摇释放的连续浮点时刻。 */
  lastWindupEndAt?: number;
  /** issue 2726：活跃逐发连射队列；null/缺省表示无连射。 */
  activeBurst?: Sim2dActiveBurst | null;
  windupTargetId: number;
  windupIsRangedCharge: boolean;
  attackFlashUntil: number;
  hasAttackedBefore: boolean;
  lastAttackAt: number;
  stuckTime: number;
  lastProgressDist: number;
  rngState: number;
  special: UnitSpecialState;
}

export interface Sim2dRuntimeProjectile {
  readonly id: number;
  readonly attackerId: number;
  readonly attackerSide: Sim2dSide;
  readonly attackerRowIndex: number;
  readonly attackerFighter: Fighter;
  readonly attackerBlastLevel: number;
  readonly primaryTargetId: number;
  readonly startX: number;
  readonly startY: number;
  readonly landX: number;
  readonly landY: number;
  readonly dirX: number;
  readonly dirY: number;
  readonly flightDist: number;
  readonly maxTravelDist: number;
  readonly speed: number;
  readonly kind: Sim2dProjectileKindCode;
  readonly tier: 'ranged-splash' | 'pass-through' | 'single';
  readonly isAccurate: boolean;
  readonly isSecondary: boolean;
  readonly exemptFromElevation?: boolean;
  readonly attackOverride?: Readonly<Record<string, number>>;
  readonly fullStrayDamage?: boolean;
  readonly flatDamageOverride?: number;
  readonly flatBonusDamage?: number;
  readonly damageMultiplier: number;
  readonly ignoreOrganicArmor?: boolean;
  readonly appliesSlowOnHit?: { readonly speedMult: number; readonly duration: number };
  readonly rangedChargeRole?: 'primary' | 'secondary' | 'opener';
  readonly passThroughRatioOverride?: number;
  x: number;
  y: number;
  traveled: number;
  active: boolean;
  hitCount: number;
  readonly hitUnitIds: Set<number>;
}

export interface Sim2dDynamicSpawnRequest {
  readonly side: Sim2dSide;
  readonly rowIndex: number;
  readonly formationRowIndex?: number;
  readonly slotInRow?: number;
  readonly spawnKind?: 'dismount' | 'extra' | 'garrison';
  readonly entityKind?: Sim2dEntityKind;
  readonly buildingIndex?: number;
  readonly garrisonGroupIndex?: number;
  readonly sourceGarrisonType?: Sim2dGarrisonSourceType;
  readonly sourceRowIndex?: number;
  readonly sourceCarrierUnitId?: number;
  readonly uid: number;
  readonly fighter: Fighter;
  readonly x: number;
  readonly y: number;
  readonly facing?: number;
  readonly pic?: Unit['pic'];
  readonly datClass?: number;
  readonly collisionRadius?: number;
  readonly outlineRadius?: number;
  readonly nextAttackDelay?: number;
}

export interface Sim2dDynamicProjectileRequest {
  readonly attackerId: number;
  readonly startX?: number;
  readonly startY?: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly primaryTargetId?: number;
  readonly speed?: number;
  readonly flatDamage?: number;
  readonly attackOverride?: Readonly<Record<string, number>>;
  readonly fullStrayDamage?: boolean;
  readonly damageMultiplier?: number;
  readonly isAccurate?: boolean;
  readonly isSecondary?: boolean;
  readonly tier?: 'ranged-splash' | 'pass-through' | 'single';
  readonly maxTravelDist?: number;
  readonly exemptFromElevation?: boolean;
  readonly ignoreOrganicArmor?: boolean;
  readonly appliesSlowOnHit?: { readonly speedMult: number; readonly duration: number };
  readonly rangedChargeRole?: 'primary' | 'secondary' | 'opener';
  readonly passThroughRatioOverride?: number;
  readonly kind?: Sim2dProjectileKindCode;
}

export interface Sim2dEffectEmit {
  readonly kind: Sim2dEffectKindCode;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly angle?: number;
  readonly duration?: number;
}

export interface Sim2dPreAttackPatch {
  readonly flatBonusDamage?: number;
  readonly meleeAttackBonus?: number;
  readonly chargeBonusAtk?: number;
  readonly konaBonusAtk?: number;
  readonly hamaskBonusAtk?: number;
  readonly chargeBlast?: { readonly radius: number; readonly damage: number };
  readonly damageMultiplier?: number;
  readonly ignoreArmor?: boolean;
}

export type Sim2dInterceptDecision = { readonly action: 'block' } | { readonly action: 'mitigate'; readonly multiplier: number };

export interface Sim2dMeleeInterceptContext {
  readonly isSplash: boolean;
  readonly estimatedDamage: number;
}

export interface Sim2dProjectileInterceptContext {
  readonly estimatedDamage: number;
}

export interface Sim2dReflectionDamageRequest {
  readonly source: Sim2dRuntimeUnit;
  readonly target: Sim2dRuntimeUnit;
  readonly damage: number;
  readonly onApplied?: (appliedDamage: number) => void;
}

export interface Sim2dHitInfo {
  readonly damage: number;
  readonly appliedDamage: number;
  readonly isStray: boolean;
  readonly isSplash: boolean;
  readonly isPassThrough: boolean;
  readonly isMelee: boolean;
  readonly isSecondary?: boolean;
  readonly isReflection?: boolean;
  readonly isDot?: boolean;
  readonly rangedChargeRole?: 'primary' | 'secondary' | 'opener';
  readonly appliesSlowOnHit?: { readonly speedMult: number; readonly duration: number };
  readonly konaBonusDamage?: number;
  readonly hamaskBonusDamage?: number;
  readonly chargeBonusDamage?: number;
  readonly mitigatedDamage?: number;
  /** issue 2580：弹道命中曾触发拦截减伤（即使最小伤 1 保底导致 mitigatedDamage === 0），供 FIFO 来源队列精确出队 */
  readonly wasMitigated?: boolean;
}

export interface Sim2dHookContext {
  readonly time: number;
  readonly dt: number;
  readonly units: readonly Sim2dRuntimeUnit[];
  spawnUnit(req: Sim2dDynamicSpawnRequest): Sim2dRuntimeUnit | null;
  spawnProjectile(req: Sim2dDynamicProjectileRequest): void;
  emitEffect(effect: Sim2dEffectEmit): void;
  recordEvent?(ev: Sim2dEvent): void;
  recordStochasticRoll?(): void;
  requestForceCapture?(): void;
  queueReflectionDamage?(req: Sim2dReflectionDamageRequest): void;
  queueDotDamage?(req: Sim2dDotDamageRequest): void;
  notifyUnitHealed?(unit: Sim2dRuntimeUnit): void;
}

export interface Sim2dHook {
  readonly id: string;
  onSpawn?(ctx: Sim2dHookContext, unit: Sim2dRuntimeUnit): void;
  onBeforeTick?(ctx: Sim2dHookContext, dt: number): void;
  onTick?(ctx: Sim2dHookContext, unit: Sim2dRuntimeUnit, dt: number): void;
  onMeleeIntercept?(
    ctx: Sim2dHookContext,
    attacker: Sim2dRuntimeUnit,
    target: Sim2dRuntimeUnit,
    info: Sim2dMeleeInterceptContext,
  ): Sim2dInterceptDecision | void;
  onPreAttack?(ctx: Sim2dHookContext, attacker: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): Sim2dPreAttackPatch | void;
  onProjectileSpawn?(ctx: Sim2dHookContext, attacker: Sim2dRuntimeUnit, primary: Sim2dRuntimeProjectile): void;
  onProjectileIntercept?(
    ctx: Sim2dHookContext,
    proj: Sim2dRuntimeProjectile,
    target: Sim2dRuntimeUnit,
    info?: Sim2dProjectileInterceptContext,
  ): Sim2dInterceptDecision | void;
  onHit?(ctx: Sim2dHookContext, attacker: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit, hit: Sim2dHitInfo): void;
  onDamaged?(ctx: Sim2dHookContext, victim: Sim2dRuntimeUnit, attacker: Sim2dRuntimeUnit | null, damage: number): void;
  onDeath?(ctx: Sim2dHookContext, victim: Sim2dRuntimeUnit, killer: Sim2dRuntimeUnit | null): void;
  onUnitHealed?(ctx: Sim2dHookContext, unit: Sim2dRuntimeUnit): void;
  onAfterDamageCommit?(ctx: Sim2dHookContext): void;
}

/** 仅限进程内执行（单测或 worker.ts 内部解析 enabledHookIds 后传入），绝不经 postMessage 序列化 */
export interface Sim2dRuntimeOptions {
  readonly hooks?: readonly Sim2dHook[];
}

export const SIM2D_DEFAULT_READY_TIMEOUT_MS = 30_000;
export type Sim2dRunPhase = 'preparing' | 'running';

/** 100% 满足 structuredClone，严禁携带函数 */
export type Sim2dWorkerRequest =
  | { readonly type: 'run'; readonly runId: number; readonly input: Sim2dInput }
  | { readonly type: 'batch'; readonly runId: number; readonly input: Sim2dBatchInput }
  | { readonly type: 'cancel'; readonly runId: number };

export type Sim2dWorkerResponse =
  | { readonly type: 'ready' }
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
  readonly readyTimeoutMs?: number;
  readonly waitForReady?: boolean;
  readonly allowSyncFallback?: boolean;
}

export interface Sim2dClientHandle<T> {
  readonly runId: number;
  readonly promise: Promise<Sim2dClientResult<T>>;
  cancel(): void;
}

export interface Sim2dClient {
  run(input: Sim2dInput, onPhase?: (phase: Sim2dRunPhase) => void): Sim2dClientHandle<Sim2dOutcome>;
  runBatch(input: Sim2dBatchInput, onProgress?: (completed: number, total: number) => void): Sim2dClientHandle<Sim2dBatchOutcome>;
  cancelActive(): void;
  dispose(): void;
}
