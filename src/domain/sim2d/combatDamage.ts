/**
 * issue 2046：2D 仿真单发伤害计算、缓存旁路与弹丸类型推导（从 combat.ts 抽离以守住 ESLint 行数红线）。
 */
import { totalDamage } from '../damageCore';
import { activePassThrough, activeRangedSplash } from '../contactValidate';
import { damageByClass, fighterProjectiles, type Fighter } from '../duelFighter';
import {
  SIM2D_PROJ_KIND,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dMeleeInterceptContext,
  type Sim2dPreAttackPatch,
  type Sim2dProjectileInterceptContext,
  type Sim2dProjectileKindCode,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
} from './types';

export type BaseDamageCache = Map<Fighter, Map<Fighter, number>>;
export type OverrideFighterCache = Map<Fighter, Map<Readonly<Record<string, number>>, Fighter>>;

function resolveHitDamageRaw(
  attackerFighter: Fighter,
  defender: Sim2dRuntimeUnit,
  attackerUnit: Sim2dRuntimeUnit | undefined,
  patch: Sim2dPreAttackPatch | undefined,
  minBase: number,
): number {
  const aSp = attackerUnit?.special;
  const dSp = defender.special;
  const hasBonus = Boolean(
    (aSp && (aSp.bonusAttack !== 0 || aSp.formationAttackBonus !== 0 || aSp.lowHpAttackDelta !== 0)) ||
    (dSp && (dSp.formationArmorBonus !== 0 || dSp.armorStripMelee !== 0 || dSp.armorStripPierce !== 0 || dSp.lowHpMeleeArmorDelta !== 0 || dSp.lowHpPierceArmorDelta !== 0)) ||
    patch,
  );
  if (!hasBonus) return totalDamage(damageByClass(attackerFighter, defender.fighter), minBase);
  const atk: Record<string, number> = { ...attackerFighter.attack };
  if (aSp && aSp.bonusAttack !== 0) {
    if ('近战' in atk) atk['近战'] = (atk['近战'] ?? 0) + aSp.bonusAttack;
    else if ('穿刺' in atk) atk['穿刺'] = (atk['穿刺'] ?? 0) + aSp.bonusAttack;
  }
  if (aSp && aSp.formationAttackBonus !== 0 && '近战' in atk) {
    atk['近战'] = (atk['近战'] ?? 0) + aSp.formationAttackBonus;
  }
  if (aSp && aSp.lowHpAttackDelta !== 0 && '近战' in atk) {
    atk['近战'] = (atk['近战'] ?? 0) + aSp.lowHpAttackDelta;
  }
  if (patch?.meleeAttackBonus) atk['近战'] = (atk['近战'] ?? 0) + patch.meleeAttackBonus;
  const arm: Record<string, number> = { ...defender.fighter.armor };
  if ((dSp.formationArmorBonus !== 0 || dSp.lowHpMeleeArmorDelta !== 0 || dSp.armorStripMelee !== 0) && '近战' in arm) {
    const boosted = (arm['近战'] ?? 0) + dSp.formationArmorBonus + dSp.lowHpMeleeArmorDelta;
    arm['近战'] = dSp.armorStripMelee > 0 && boosted > 0 ? Math.max(0, boosted - dSp.armorStripMelee) : boosted;
  }
  if ((dSp.formationArmorBonus !== 0 || dSp.lowHpPierceArmorDelta !== 0 || dSp.armorStripPierce !== 0) && '穿刺' in arm) {
    const boosted = (arm['穿刺'] ?? 0) + dSp.formationArmorBonus + dSp.lowHpPierceArmorDelta;
    arm['穿刺'] = dSp.armorStripPierce > 0 && boosted > 0 ? Math.max(0, boosted - dSp.armorStripPierce) : boosted;
  }
  const ca = patch?.ignoreArmor ? (attackerFighter.combatAbility ?? 0) | 1 : attackerFighter.combatAbility;
  const base = totalDamage(damageByClass({ ...attackerFighter, attack: atk, combatAbility: ca }, { ...defender.fighter, armor: arm }), minBase);
  return (base + (patch?.flatBonusDamage ?? 0)) * (patch?.damageMultiplier ?? 1);
}

/** 未保底净伤（供远程高地外层 Math.max(1, ...) 口径复用，支持可选 patch 如火矛无视有机护甲） */
export function computeRawSingleHitDamage(
  attackerFighter: Fighter,
  defender: Sim2dRuntimeUnit,
  attackerUnit?: Sim2dRuntimeUnit,
  patch?: Sim2dPreAttackPatch,
): number {
  return resolveHitDamageRaw(attackerFighter, defender, attackerUnit, patch, 0);
}

/** 单发基础伤害（elevationMult === 1 零漂移；非 1 时按最外层 Math.max(1, rawBase * elevationMult) 结算） */
export function computeSingleHitDamage(
  attackerFighter: Fighter,
  defender: Sim2dRuntimeUnit,
  attackerUnit?: Sim2dRuntimeUnit,
  patch?: Sim2dPreAttackPatch,
  elevationMult = 1,
): number {
  if (elevationMult === 1) return Math.max(1, resolveHitDamageRaw(attackerFighter, defender, attackerUnit, patch, 1));
  return Math.max(1, resolveHitDamageRaw(attackerFighter, defender, attackerUnit, patch, 0) * elevationMult);
}

export function computeCachedHitDamage(
  af: Fighter,
  def: Sim2dRuntimeUnit,
  au?: Sim2dRuntimeUnit,
  patch?: Sim2dPreAttackPatch,
  eleMult = 1,
  cache?: BaseDamageCache,
): number {
  const aSp = au?.special;
  const dSp = def.special;
  if (
    eleMult === 1 &&
    cache &&
    !(aSp && (aSp.bonusAttack !== 0 || aSp.formationAttackBonus !== 0 || aSp.lowHpAttackDelta !== 0)) &&
    !(dSp && (dSp.armorStripMelee !== 0 || dSp.armorStripPierce !== 0 || dSp.formationArmorBonus !== 0 || dSp.lowHpMeleeArmorDelta !== 0 || dSp.lowHpPierceArmorDelta !== 0)) &&
    !patch
  ) {
    let inner = cache.get(af);
    if (!inner) cache.set(af, (inner = new Map()));
    let dmg = inner.get(def.fighter);
    if (dmg === undefined) inner.set(def.fighter, (dmg = totalDamage(damageByClass(af, def.fighter))));
    return dmg;
  }
  return computeSingleHitDamage(af, def, au, patch, eleMult);
}

/** issue 2024：远程单位单轮齐射对指定目标的期望精准伤害（护甲净伤 × 同型多弹丸数 × 有效精度）。 */
export function estimateRangedExpectedDamage(
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  elevationMult = 1,
  baseDamageCache?: BaseDamageCache,
): number {
  const effAcc = u.fighter.accuracyMode === 'assume-hit' ? 1 : u.fighter.acc;
  if (!(effAcc > 0)) return 0;
  return computeCachedHitDamage(u.fighter, target, u, undefined, elevationMult, baseDamageCache) * fighterProjectiles(u.fighter) * effAcc;
}

export function inferProjectileKind(f: Fighter): Sim2dProjectileKindCode {
  if (activeRangedSplash(f)) return SIM2D_PROJ_KIND.Stone;
  if (activePassThrough(f)) return SIM2D_PROJ_KIND.Bolt;
  if ('近战' in f.attack && (f.attack['近战'] ?? 0) > 0) return SIM2D_PROJ_KIND.Thrown;
  if ((f.contact?.projectileSpeed ?? 0) >= 7.4 && (f.contact?.accuracyDispersion ?? 0) >= 0.45) return SIM2D_PROJ_KIND.Bullet;
  return SIM2D_PROJ_KIND.Arrow;
}

export function runPreAttackHooks(
  hooks: readonly Sim2dHook[],
  hookCtx: Sim2dHookContext,
  attacker: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
): Sim2dPreAttackPatch | undefined {
  if (!hooks.length) return undefined;
  let flat = 0;
  let meleeBonus = 0;
  let chargeBonusAtk = 0;
  let konaBonusAtk = 0;
  let hamaskBonusAtk = 0;
  let chargeBlast: Sim2dPreAttackPatch['chargeBlast'];
  let mult = 1;
  let ignoreArmor = false;
  let touched = false;
  for (let i = 0; i < hooks.length; i++) {
    const p = hooks[i]!.onPreAttack?.(hookCtx, attacker, target);
    if (!p) continue;
    touched = true;
    if (p.flatBonusDamage) flat += p.flatBonusDamage;
    if (p.meleeAttackBonus) meleeBonus += p.meleeAttackBonus;
    if (p.chargeBonusAtk) chargeBonusAtk += p.chargeBonusAtk;
    if (p.konaBonusAtk) konaBonusAtk += p.konaBonusAtk;
    if (p.hamaskBonusAtk) hamaskBonusAtk += p.hamaskBonusAtk;
    if (p.chargeBlast && !chargeBlast) chargeBlast = p.chargeBlast;
    if (p.damageMultiplier !== undefined) mult *= p.damageMultiplier;
    if (p.ignoreArmor) ignoreArmor = true;
  }
  return touched
    ? {
        flatBonusDamage: flat,
        ...(meleeBonus ? { meleeAttackBonus: meleeBonus } : {}),
        ...(chargeBonusAtk ? { chargeBonusAtk } : {}),
        ...(konaBonusAtk ? { konaBonusAtk } : {}),
        ...(hamaskBonusAtk ? { hamaskBonusAtk } : {}),
        ...(chargeBlast ? { chargeBlast } : {}),
        damageMultiplier: mult,
        ignoreArmor,
      }
    : undefined;
}

export function runInterceptHooks(
  hooks: readonly Sim2dHook[],
  hookCtx: Sim2dHookContext,
  proj: Sim2dRuntimeProjectile,
  target: Sim2dRuntimeUnit,
  info?: Sim2dProjectileInterceptContext,
): { blocked: boolean; mult: number } {
  if (!hooks.length) return { blocked: false, mult: 1 };
  let mult = 1;
  for (let i = 0; i < hooks.length; i++) {
    const res = hooks[i]!.onProjectileIntercept?.(hookCtx, proj, target, info);
    if (!res) continue;
    if (res.action === 'block') return { blocked: true, mult: 0 };
    if (res.action === 'mitigate') mult *= Math.max(0, res.multiplier);
  }
  return { blocked: false, mult };
}

export function runMeleeInterceptHooks(
  hooks: readonly Sim2dHook[],
  hookCtx: Sim2dHookContext,
  attacker: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  info: Sim2dMeleeInterceptContext,
): boolean {
  if (!hooks.length) return false;
  for (let i = 0; i < hooks.length; i++) {
    const res = hooks[i]!.onMeleeIntercept?.(hookCtx, attacker, target, info);
    if (res?.action === 'block') return true;
  }
  return false;
}
