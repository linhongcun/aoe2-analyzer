/**
 * issue 2017 / issue 2045：全量 12 项高频特色战斗机制统一注册表、按行分计遥测初始化与拓扑序装配入口。
 */
import {
  SIM2D_SPECIAL_MECH_ORDER,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dRowSpecialTelemetry,
  type Sim2dSideSpecialTelemetry,
  type Sim2dSpecialMechId,
  type Sim2dSpecialTelemetry,
} from '../types';
import { createArmorStripHook } from './armorStrip';
import { createChargeAttackHook } from './chargeAttack';
import { createDismountHook } from './dismount';
import { createDodgeShieldHook } from './dodgeShield';
import { createDamagedBonusHook, createDeathHealHook, createLowHpTransformHook } from './dynamicStates';
import { createFormationAuraHook } from './formationAura';
import { createHussiteCoverHook } from './hussiteCover';
import { createKillScalingHook, NON_MILITARY_UIDS } from './killScaling';
import { createMeleeReflectionHook } from './meleeReflection';
import { createMeleeShieldHook } from './meleeShield';
import { createOnHitAttackSpeedHook, createOnHitDotHook, createOnHitSlowHook } from './onHitEffects';
import { createRangedChargeHook } from './rangedCharge';
import { createRegenHook } from './regen';
import { createSecondaryProjectileHook } from './secondaryProjectile';
import { createSpecialLookup, type Sim2dSpecialLookup } from './unitSpecial';
import { createUnitAuraHook } from './unitAura';

export { NON_MILITARY_UIDS };
export { createSpecialLookup, unitSpecialConfig, type Sim2dSpecialLookup } from './unitSpecial';

type MechFactory = (input: Sim2dInput, telemetry: Sim2dSpecialTelemetry, lookup: Sim2dSpecialLookup) => Sim2dHook;

const MECH_FACTORIES: Readonly<Record<Sim2dSpecialMechId, MechFactory>> = {
  'unit-aura': createUnitAuraHook,
  'formation-aura': createFormationAuraHook,
  'low-hp-transform': createLowHpTransformHook,
  'ranged-charge': createRangedChargeHook,
  'charge-attack': createChargeAttackHook,
  'damaged-bonus': createDamagedBonusHook,
  dismount: createDismountHook,
  regen: createRegenHook,
  'death-heal': createDeathHealHook,
  'armor-strip': createArmorStripHook,
  'kill-scaling': createKillScalingHook,
  'secondary-projectile': createSecondaryProjectileHook,
  'dodge-shield': createDodgeShieldHook,
  'melee-shield': createMeleeShieldHook,
  'melee-reflection': createMeleeReflectionHook,
  'hussite-cover': createHussiteCoverHook,
  'on-hit-dot': createOnHitDotHook,
  'on-hit-slow': createOnHitSlowHook,
  'on-hit-attack-speed': createOnHitAttackSpeedHook,
  'projectile-guidance': () => ({ id: 'projectile-guidance' }),
  'melee-pass-through': () => ({ id: 'melee-pass-through' }),
};

function createEmptyRowTelemetry(): Sim2dRowSpecialTelemetry {
  return {
    chargeHits: 0,
    chargeBonusDamage: 0,
    chargeBlastHits: 0,
    chargeBlastDamage: 0,
    meleePassThroughHits: 0,
    meleePassThroughDamage: 0,
    dismountCount: 0,
    dismountDamage: 0,
    regenHealed: 0,
    maxArmorStrippedBySelf: 0,
    maxArmorStrippedReceived: 0,
    maxKillStacks: 0,
    totalKillStacksGained: 0,
    secondaryFired: 0,
    secondaryHits: 0,
    secondaryDamage: 0,
    secondaryPassThroughHits: 0,
    secondaryPassThroughDamage: 0,
    shieldBlocks: 0,
    shieldBlockedDamage: 0,
    hussiteMitigated: 0,
    auraPeakCovered: 0,
    auraHealed: 0,
    auraLostAt: null,
    formationPeakValue: 0,
    formationPeakHpBonus: 0,
    formationPeakAllies: 0,
    meleeShieldBlocks: 0,
    meleeShieldBlockedDamage: 0,
    meleeReflectionHits: 0,
    meleeReflectionDamage: 0,
    bleedTriggers: 0,
    bleedDamage: 0,
    poisonTriggers: 0,
    poisonDamage: 0,
    slowTriggers: 0,
    slowUniqueTargets: 0,
    atkSpeedTriggers: 0,
    atkSpeedPeakStacks: 0,
    atkSpeedMinRof: 0,
    damagedBonusMaxAtk: 0,
    damagedBonusDamage: 0,
    hamaskBonusMaxAtk: 0,
    hamaskBonusDamage: 0,
    deathHealZones: 0,
    deathHealHealed: 0,
    lowHpTransformUnits: 0,
    lowHpRevertCount: 0,
    rangedChargeShots: 0,
    rangedChargeDamage: 0,
    rangedChargeSlows: 0,
  };
}

function createEmptySideTelemetry(rowCount: number): Sim2dSideSpecialTelemetry {
  return {
    chargeHits: 0,
    chargeBonusDamage: 0,
    chargeBlastHits: 0,
    chargeBlastDamage: 0,
    meleePassThroughHits: 0,
    meleePassThroughDamage: 0,
    dismountCount: 0,
    dismountDamage: 0,
    regenHealed: 0,
    maxArmorStrippedBySelf: 0,
    maxArmorStrippedReceived: 0,
    maxKillStacks: 0,
    totalKillStacksGained: 0,
    secondaryFired: 0,
    secondaryHits: 0,
    secondaryDamage: 0,
    secondaryPassThroughHits: 0,
    secondaryPassThroughDamage: 0,
    shieldBlocks: 0,
    shieldBlockedDamage: 0,
    hussiteMitigated: 0,
    auraPeakCovered: 0,
    auraCoveredNow: 0,
    auraSourceState: 0,
    auraHealed: 0,
    auraLostAt: null,
    formationPeakValue: 0,
    formationPeakHpBonus: 0,
    formationPeakAllies: 0,
    meleeShieldBlocks: 0,
    meleeShieldBlockedDamage: 0,
    meleeReflectionHits: 0,
    meleeReflectionDamage: 0,
    bleedTriggers: 0,
    bleedDamage: 0,
    poisonTriggers: 0,
    poisonDamage: 0,
    slowTriggers: 0,
    slowUniqueTargets: 0,
    atkSpeedTriggers: 0,
    atkSpeedPeakStacks: 0,
    atkSpeedMinRof: 0,
    damagedBonusMaxAtk: 0,
    damagedBonusDamage: 0,
    hamaskBonusMaxAtk: 0,
    hamaskBonusDamage: 0,
    deathHealZones: 0,
    deathHealHealed: 0,
    lowHpTransformUnits: 0,
    lowHpRevertCount: 0,
    rangedChargeShots: 0,
    rangedChargeDamage: 0,
    rangedChargeSlows: 0,
    rows: Array.from({ length: rowCount }, createEmptyRowTelemetry),
  };
}

export function createSpecialMechTelemetry(aRowCount = 0, bRowCount = 0): Sim2dSpecialTelemetry {
  return {
    a: createEmptySideTelemetry(aRowCount),
    b: createEmptySideTelemetry(bRowCount),
  };
}

export interface ResolvedSpecialMechs {
  readonly hooks: Sim2dHook[];
  readonly telemetry?: Sim2dSpecialTelemetry;
  readonly lookup: Sim2dSpecialLookup;
  readonly hasSpecial: boolean;
}

/** 依据纯数据 input.options.enabledHookIds 与建筑 onHitDot 按冻结拓扑序装配特殊机制钩子，100% 兼容 Worker 线协议。 */
export function resolveSpecialMechHooks(input: Sim2dInput): ResolvedSpecialMechs {
  const lookup = createSpecialLookup(input);
  const rawIds = input.options?.enabledHookIds;
  const hasBuildingDot =
    Boolean(input.buildings?.a?.some((b) => Boolean(b.onHitDot))) || Boolean(input.buildings?.b?.some((b) => Boolean(b.onHitDot)));
  if (!rawIds?.length && !hasBuildingDot) return { hooks: [], lookup, hasSpecial: false };
  const enabled = new Set<string>(rawIds ?? []);
  if (hasBuildingDot) enabled.add('on-hit-dot');
  const telemetry = createSpecialMechTelemetry(input.a.length, input.b.length);
  const hooks: Sim2dHook[] = [];
  for (const id of SIM2D_SPECIAL_MECH_ORDER) {
    if (enabled.has(id)) {
      hooks.push(MECH_FACTORIES[id](input, telemetry, lookup));
    }
  }
  if (!hooks.length) return { hooks: [], lookup, hasSpecial: false };
  return { hooks, telemetry, lookup, hasSpecial: true };
}
