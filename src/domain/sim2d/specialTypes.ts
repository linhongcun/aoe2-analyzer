/**
 * issue 2045：2D 引擎特色机制冻结配置与按行分计遥测契约（100% structuredClone 零函数）。
 * 由 src/domain/sim2d/types.ts 与 index.ts 原样 re-export，避免单文件超 600 行限制。
 */
import type { Fighter } from '../duelFighter';
import type { Unit } from '../types';

export type Sim2dSpecialMechId =
  | 'unit-aura'
  | 'formation-aura'
  | 'charge-attack'
  | 'regen'
  | 'dodge-shield'
  | 'melee-shield'
  | 'hussite-cover'
  | 'secondary-projectile'
  | 'armor-strip'
  | 'melee-reflection'
  | 'kill-scaling'
  | 'dismount'
  | 'on-hit-dot'
  | 'on-hit-slow'
  | 'on-hit-attack-speed'
  | 'damaged-bonus'
  | 'low-hp-transform'
  | 'death-heal'
  | 'ranged-charge'
  | 'projectile-guidance'
  | 'melee-pass-through';

export const SIM2D_SPECIAL_MECH_ORDER: readonly Sim2dSpecialMechId[] = [
  'unit-aura',
  'formation-aura',
  'low-hp-transform',
  'ranged-charge',
  'charge-attack',
  'damaged-bonus',
  'regen',
  'death-heal',
  'dodge-shield',
  'melee-shield',
  'hussite-cover',
  'secondary-projectile',
  'armor-strip',
  'on-hit-dot',
  'on-hit-slow',
  'on-hit-attack-speed',
  'melee-reflection',
  'kill-scaling',
  'dismount',
  'projectile-guidance',
  'melee-pass-through',
] as const;

export type Sim2dUnitAuraKind = 'centurion' | 'elite-centurion' | 'caocao' | 'liubei' | 'sunjian';

export interface Sim2dRowUnitAuraConfig {
  readonly kind: Sim2dUnitAuraKind;
  readonly range: number;
  readonly targetUnits?: readonly number[];
  readonly targetClasses?: readonly number[];
  readonly speedMult?: number;
  readonly reloadReduce?: number;
  readonly regenPerSec?: number;
}

export type Sim2dRowFormationAuraConfig =
  | {
      readonly kind: 'monaspa';
      readonly range: number;
      readonly maxBonus: number;
      readonly capCount: number;
      readonly sourceUnits: readonly number[];
    }
  | {
      readonly kind: 'coiled-serpent';
      readonly range: number;
      readonly maxPct: number;
      readonly capCount: number;
      readonly sourceUnits: readonly number[];
    }
  | {
      readonly kind: 'shield-wall';
      readonly range: number;
      readonly maxArmor: number;
      readonly capCount: number;
      readonly sourceClasses: readonly number[];
    };

export interface Sim2dRowMeleeShieldConfig {
  readonly maxCharges: number;
  readonly rechargeRate: number;
}

export interface Sim2dRowMeleeReflectionConfig {
  readonly ratio: number;
}

export interface Sim2dRowChargeConfig {
  readonly type: 1 | 3;
  readonly maxCharge: number;
  readonly rechargeRate: number;
  readonly targetMask?: number;
  readonly blastRadius?: number;
  readonly blastDamage?: number;
}

export interface Sim2dRowDismountConfig {
  readonly uid: number;
  readonly fighter: Fighter;
  readonly pic?: Unit['pic'];
  readonly datClass?: number;
  readonly collisionRadius?: number;
  readonly outlineRadius?: number;
}

export interface Sim2dRowRegenConfig {
  readonly flatRatePerSec: number;
  readonly combatPctPerSec?: number;
}

export interface Sim2dRowKillScalingConfig {
  readonly attackPerKill: number;
  readonly hpPerKill: number;
  readonly maxStacks: number;
}

export interface Sim2dRowSecondaryProjConfig {
  readonly mode: 'secondary-entity' | 'scatter-self';
  readonly count: number;
  readonly speed?: number;
  readonly attacks?: Readonly<Record<string, number>>;
  readonly dispersion?: number;
  /** issue 2628：副弹直线穿透（如高棉双箭弩 623）与独立命中率（如蜀弩箭匣 1069 副弹 1930 的 0.33） */
  readonly passThrough?: boolean;
  readonly passThroughRatio?: number;
  readonly accuracy?: number;
  /** issue 2726：逐发连射副箭间隔（秒）；缺省保持同帧齐射。 */
  readonly burstStepSeconds?: number;
}

export interface Sim2dRowMeleePassThroughConfig {
  readonly length: number;
  readonly ratio: number;
  readonly halfWidth: number;
}

export interface Sim2dRowDodgeShieldConfig {
  readonly maxCharges: number;
  readonly rechargeRate: number;
}

export interface Sim2dRowOnHitDotConfig {
  readonly kind: 'bleed' | 'poison';
  readonly dps: number;
  readonly duration: number;
  readonly totalPerHit: number;
}

export interface Sim2dRowOnHitSlowConfig {
  readonly speedMult: number;
  readonly duration: number;
}

export interface Sim2dRowOnHitAttackSpeedConfig {
  readonly rofDelta: number;
  readonly duration: number;
  readonly maxSelfStacks: number;
}

export interface Sim2dRowDamagedBonusConfig {
  readonly mode: 'target-missing' | 'self-missing';
  readonly attackStep: number;
  readonly missingHpStep: number;
  readonly maxBonus: number;
}

export interface Sim2dRowLowHpTransformConfig {
  readonly threshold: number;
  readonly meleeAttackDelta: number;
  readonly pierceArmorDelta: number;
  readonly meleeArmorDelta: number;
  readonly speedDelta: number;
  readonly rofDelta: number;
}

export interface Sim2dRowDeathHealConfig {
  readonly range: number;
  readonly duration: number;
  readonly healPerSec: number;
  readonly nonStacking: boolean;
  readonly targetUnits: readonly number[];
}

export type Sim2dRangedChargeVariant = 'xianbei' | 'fire-lancer' | 'fire-archer' | 'bolas' | 'hearth-troop' | 'gothikon';

export interface Sim2dRowRangedChargeConfig {
  readonly mode: 'melee-opener' | 'ranged-burst';
  readonly variant: Sim2dRangedChargeVariant;
  readonly maxCharge: number;
  readonly rechargeRate: number;
  readonly range: number;
  readonly minRange: number;
  readonly targetMask: number;
  readonly count: number;
  readonly speed: number;
  readonly dispersion: number;
  readonly hasGuidance: boolean;
  readonly attacks?: Readonly<Record<string, number>>;
  readonly inheritsUnitAttack?: boolean;
  readonly ignoreOrganicArmor?: boolean;
  readonly passThroughRatio?: number;
  readonly onHitSlow?: { readonly speedMult: number; readonly duration: number };
  readonly secondary?: {
    readonly count: number;
    readonly speed: number;
    readonly dispersion: number;
    readonly attacks: Readonly<Record<string, number>>;
  };
}

export interface Sim2dRowProjectileGuidanceConfig {
  readonly baseSpeed: number;
  readonly boostedSpeed: number;
  readonly delta: number;
  readonly isScatter: boolean;
}

export interface Sim2dRowSpecialConfig {
  readonly unitAura?: Sim2dRowUnitAuraConfig;
  readonly formationAura?: Sim2dRowFormationAuraConfig;
  readonly charge?: Sim2dRowChargeConfig;
  readonly dismount?: Sim2dRowDismountConfig;
  readonly regen?: Sim2dRowRegenConfig;
  readonly armorStrip?: boolean;
  readonly killScaling?: Sim2dRowKillScalingConfig;
  readonly secondaryProjectile?: Sim2dRowSecondaryProjConfig;
  readonly dodgeShield?: Sim2dRowDodgeShieldConfig;
  readonly meleeShield?: Sim2dRowMeleeShieldConfig;
  readonly meleeReflection?: Sim2dRowMeleeReflectionConfig;
  readonly hussiteCover?: boolean;
  readonly onHitDot?: Sim2dRowOnHitDotConfig;
  readonly onHitSlow?: Sim2dRowOnHitSlowConfig;
  readonly onHitAttackSpeed?: Sim2dRowOnHitAttackSpeedConfig;
  readonly damagedBonus?: Sim2dRowDamagedBonusConfig;
  readonly lowHpTransform?: Sim2dRowLowHpTransformConfig;
  readonly deathHeal?: Sim2dRowDeathHealConfig;
  readonly rangedCharge?: Sim2dRowRangedChargeConfig;
  readonly projectileGuidance?: Sim2dRowProjectileGuidanceConfig;
  readonly meleePassThrough?: Sim2dRowMeleePassThroughConfig;
}

export interface Sim2dRowSpecialTelemetry {
  chargeHits: number;
  chargeBonusDamage: number;
  chargeBlastHits: number;
  chargeBlastDamage: number;
  meleePassThroughHits: number;
  meleePassThroughDamage: number;
  dismountCount: number;
  dismountDamage: number;
  regenHealed: number;
  maxArmorStrippedBySelf: number;
  maxArmorStrippedReceived: number;
  maxKillStacks: number;
  totalKillStacksGained: number;
  secondaryFired: number;
  secondaryHits: number;
  secondaryDamage: number;
  secondaryPassThroughHits: number;
  secondaryPassThroughDamage: number;
  shieldBlocks: number;
  shieldBlockedDamage: number;
  hussiteMitigated: number;
  auraPeakCovered: number;
  auraHealed: number;
  auraLostAt: number | null;
  /** 莫纳斯帕最高加攻 0..4 / 盘蛇阵最高百分比 0..15（保留小数）/ 盾墙最高双防 0..3 */
  formationPeakValue: number;
  /** 盘蛇阵本行单兵最高额外整数 HP */
  formationPeakHpBonus: number;
  formationPeakAllies: number;
  meleeShieldBlocks: number;
  meleeShieldBlockedDamage: number;
  meleeReflectionHits: number;
  meleeReflectionDamage: number;
  bleedTriggers: number;
  bleedDamage: number;
  poisonTriggers: number;
  poisonDamage: number;
  slowTriggers: number;
  slowUniqueTargets: number;
  atkSpeedTriggers: number;
  atkSpeedPeakStacks: number;
  atkSpeedMinRof: number;
  damagedBonusMaxAtk: number;
  damagedBonusDamage: number;
  hamaskBonusMaxAtk: number;
  hamaskBonusDamage: number;
  deathHealZones: number;
  deathHealHealed: number;
  lowHpTransformUnits: number;
  lowHpRevertCount: number;
  rangedChargeShots: number;
  rangedChargeDamage: number;
  rangedChargeSlows: number;
}

export interface Sim2dSideSpecialTelemetry {
  chargeHits: number;
  chargeBonusDamage: number;
  chargeBlastHits: number;
  chargeBlastDamage: number;
  meleePassThroughHits: number;
  meleePassThroughDamage: number;
  dismountCount: number;
  dismountDamage: number;
  regenHealed: number;
  maxArmorStrippedBySelf: number;
  maxArmorStrippedReceived: number;
  maxKillStacks: number;
  totalKillStacksGained: number;
  secondaryFired: number;
  secondaryHits: number;
  secondaryDamage: number;
  secondaryPassThroughHits: number;
  secondaryPassThroughDamage: number;
  shieldBlocks: number;
  shieldBlockedDamage: number;
  hussiteMitigated: number;
  auraPeakCovered: number;
  auraCoveredNow: number;
  /** 0 无光环源 / 1 光环源存活 / 2 光环源全灭 */
  auraSourceState: 0 | 1 | 2;
  auraHealed: number;
  auraLostAt: number | null;
  formationPeakValue: number;
  formationPeakHpBonus: number;
  formationPeakAllies: number;
  meleeShieldBlocks: number;
  meleeShieldBlockedDamage: number;
  meleeReflectionHits: number;
  meleeReflectionDamage: number;
  bleedTriggers: number;
  bleedDamage: number;
  poisonTriggers: number;
  poisonDamage: number;
  slowTriggers: number;
  slowUniqueTargets: number;
  atkSpeedTriggers: number;
  atkSpeedPeakStacks: number;
  atkSpeedMinRof: number;
  damagedBonusMaxAtk: number;
  damagedBonusDamage: number;
  hamaskBonusMaxAtk: number;
  hamaskBonusDamage: number;
  deathHealZones: number;
  deathHealHealed: number;
  lowHpTransformUnits: number;
  lowHpRevertCount: number;
  rangedChargeShots: number;
  rangedChargeDamage: number;
  rangedChargeSlows: number;
  rows: Sim2dRowSpecialTelemetry[];
}

export interface Sim2dSpecialTelemetry {
  readonly a: Sim2dSideSpecialTelemetry;
  readonly b: Sim2dSideSpecialTelemetry;
}
