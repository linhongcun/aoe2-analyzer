/**
 * issue 2017：首批 7 类（8 钩子）高频特色战斗机制统一注册表与按拓扑序装配入口。
 */
import {
  SIM2D_SPECIAL_MECH_ORDER,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dSideSpecialTelemetry,
  type Sim2dSpecialMechId,
  type Sim2dSpecialTelemetry,
} from '../types';
import { createArmorStripHook } from './armorStrip';
import { createChargeAttackHook } from './chargeAttack';
import { createDismountHook } from './dismount';
import { createDodgeShieldHook } from './dodgeShield';
import { createHussiteCoverHook } from './hussiteCover';
import { createKillScalingHook, NON_MILITARY_UIDS } from './killScaling';
import { createRegenHook } from './regen';
import { createSecondaryProjectileHook } from './secondaryProjectile';

export { NON_MILITARY_UIDS };

type MechFactory = (input: Sim2dInput, telemetry: Sim2dSpecialTelemetry) => Sim2dHook;

const MECH_FACTORIES: Readonly<Record<Sim2dSpecialMechId, MechFactory>> = {
  'charge-attack': createChargeAttackHook,
  dismount: createDismountHook,
  regen: createRegenHook,
  'armor-strip': createArmorStripHook,
  'kill-scaling': createKillScalingHook,
  'secondary-projectile': createSecondaryProjectileHook,
  'dodge-shield': createDodgeShieldHook,
  'hussite-cover': createHussiteCoverHook,
};

function createEmptySideTelemetry(): Sim2dSideSpecialTelemetry {
  return {
    chargeHits: 0,
    dismountCount: 0,
    dismountDamage: 0,
    regenHealed: 0,
    maxArmorStrippedBySelf: 0,
    maxArmorStrippedReceived: 0,
    maxKillStacks: 0,
    totalKillStacksGained: 0,
    secondaryHits: 0,
    secondaryDamage: 0,
    shieldBlocks: 0,
    hussiteMitigated: 0,
  };
}

export function createSpecialMechTelemetry(): Sim2dSpecialTelemetry {
  return {
    a: createEmptySideTelemetry(),
    b: createEmptySideTelemetry(),
  };
}

export interface ResolvedSpecialMechs {
  readonly hooks: Sim2dHook[];
  readonly telemetry?: Sim2dSpecialTelemetry;
  readonly hasSpecial: boolean;
}

/** 依据纯数据 input.options.enabledHookIds 按冻结拓扑序装配特殊机制钩子，100% 兼容 Worker 线协议。 */
export function resolveSpecialMechHooks(input: Sim2dInput): ResolvedSpecialMechs {
  const rawIds = input.options?.enabledHookIds;
  if (!rawIds?.length) return { hooks: [], hasSpecial: false };
  const enabled = new Set<string>(rawIds);
  const telemetry = createSpecialMechTelemetry();
  const hooks: Sim2dHook[] = [];
  for (const id of SIM2D_SPECIAL_MECH_ORDER) {
    if (enabled.has(id)) {
      hooks.push(MECH_FACTORIES[id](input, telemetry));
    }
  }
  if (!hooks.length) return { hooks: [], hasSpecial: false };
  return { hooks, telemetry, hasSpecial: true };
}
