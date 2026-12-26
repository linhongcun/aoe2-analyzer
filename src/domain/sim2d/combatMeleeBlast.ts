/**
 * issue 2628：近战蓄力溅射独立计甲、古拉姆前向窄廊穿透（含逐目标近战盾拦截）、圆形溅射与 Phase 4 无条件分账。
 */
import { activeMeleeTrample } from '../contactValidate';
import type { CombatContext, PendingDamage } from './combat';
import { computeCachedHitDamage, computeSingleHitDamage, runMeleeInterceptHooks } from './combatDamage';
import { unitSpecialConfig } from './specialMechs/unitSpecial';
import {
  SIM2D_EFFECT_KIND,
  type Sim2dCombatBreakdown,
  type Sim2dPreAttackPatch,
  type Sim2dRuntimeUnit,
} from './types';

export interface MutableHitBucket {
  hits: number;
  damage: number;
}

export interface MutableCombatBreakdown {
  primaryDirect: MutableHitBucket;
  primaryStray: MutableHitBucket;
  meleeSplash: MutableHitBucket;
  meleePassThrough: MutableHitBucket;
  chargePrimary: MutableHitBucket;
  chargeBlast: MutableHitBucket;
  primaryPassThrough: MutableHitBucket;
  secondaryFired: number;
  secondaryDirect: MutableHitBucket;
  secondaryPassThrough: MutableHitBucket;
  otherEnemyDamage: number;
}

export function createMutableCombatBreakdown(): MutableCombatBreakdown {
  return {
    primaryDirect: { hits: 0, damage: 0 },
    primaryStray: { hits: 0, damage: 0 },
    meleeSplash: { hits: 0, damage: 0 },
    meleePassThrough: { hits: 0, damage: 0 },
    chargePrimary: { hits: 0, damage: 0 },
    chargeBlast: { hits: 0, damage: 0 },
    primaryPassThrough: { hits: 0, damage: 0 },
    secondaryFired: 0,
    secondaryDirect: { hits: 0, damage: 0 },
    secondaryPassThrough: { hits: 0, damage: 0 },
    otherEnemyDamage: 0,
  };
}

export function snapshotCombatBreakdown(bd: MutableCombatBreakdown): Sim2dCombatBreakdown {
  return {
    primaryDirect: { hits: bd.primaryDirect.hits, damage: bd.primaryDirect.damage },
    primaryStray: { hits: bd.primaryStray.hits, damage: bd.primaryStray.damage },
    meleeSplash: { hits: bd.meleeSplash.hits, damage: bd.meleeSplash.damage },
    meleePassThrough: { hits: bd.meleePassThrough.hits, damage: bd.meleePassThrough.damage },
    chargePrimary: { hits: bd.chargePrimary.hits, damage: bd.chargePrimary.damage },
    chargeBlast: { hits: bd.chargeBlast.hits, damage: bd.chargeBlast.damage },
    primaryPassThrough: { hits: bd.primaryPassThrough.hits, damage: bd.primaryPassThrough.damage },
    secondaryFired: bd.secondaryFired,
    secondaryDirect: { hits: bd.secondaryDirect.hits, damage: bd.secondaryDirect.damage },
    secondaryPassThrough: { hits: bd.secondaryPassThrough.hits, damage: bd.secondaryPassThrough.damage },
    otherEnemyDamage: bd.otherEnemyDamage,
  };
}

/** Phase 4 互斥分桶守恒记账（严格对齐 TRD 3.2 代数等式，含同帧过杀截断）。 */
export function recordEnemyBreakdownHit(bd: MutableCombatBreakdown, d: PendingDamage, applied: number): void {
  if (d.isChargeBlast) {
    bd.chargeBlast.hits += 1;
    bd.chargeBlast.damage += applied;
  } else if (d.isMelee && d.isSplash) {
    bd.meleeSplash.hits += 1;
    bd.meleeSplash.damage += applied;
  } else if (d.isMelee && d.isPassThrough) {
    bd.meleePassThrough.hits += 1;
    bd.meleePassThrough.damage += applied;
  } else if (!d.isMelee && !d.isSecondary && d.isPassThrough) {
    bd.primaryPassThrough.hits += 1;
    bd.primaryPassThrough.damage += applied;
  } else if (!d.isMelee && d.isSecondary && !d.rangedChargeRole && d.isPassThrough) {
    bd.secondaryPassThrough.hits += 1;
    bd.secondaryPassThrough.damage += applied;
  } else if (!d.isMelee && d.isSecondary && !d.rangedChargeRole && !d.isPassThrough) {
    bd.secondaryDirect.hits += 1;
    bd.secondaryDirect.damage += applied;
  } else if (
    (d.isMelee && !d.isSplash && !d.isPassThrough) ||
    (!d.isMelee && !d.isSecondary && !d.isStray && !d.isSplash && !d.isPassThrough && !d.rangedChargeRole)
  ) {
    bd.primaryDirect.hits += 1;
    bd.primaryDirect.damage += applied;
    if (d.isChargePrimary) {
      bd.chargePrimary.hits += 1;
      bd.chargePrimary.damage += applied;
    }
  } else if (!d.isMelee && !d.isSecondary && d.isStray && !d.isSplash && !d.isPassThrough && !d.rangedChargeRole) {
    bd.primaryStray.hits += 1;
    bd.primaryStray.damage += applied;
  } else {
    bd.otherEnemyDamage += applied;
  }
}

/** 乌鲁米剑士 / 精锐蓄力满一击溅射：对每个副目标独立按自身护甲结算再乘比例，保底 1。 */
export function applyChargeBlast(
  ctx: CombatContext,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  patch: Sim2dPreAttackPatch,
): void {
  const cb = patch.chargeBlast;
  if (!cb || !(cb.radius > 0) || !(cb.damage > 0)) return;
  const blastPatch: Sim2dPreAttackPatch = { ...patch, chargeBlast: undefined };
  ctx.grid.queryRadius(target.x, target.y, cb.radius + ctx.maxCombatR + 0.1, ctx.neighbors);
  for (let i = 0; i < ctx.neighbors.length; i++) {
    const k = ctx.units[ctx.neighbors[i]!]!;
    if (!k.alive || k.side === u.side || k.id === target.id) continue;
    if (Math.hypot(k.x - target.x, k.y - target.y) - k.combatRadius > cb.radius + 1e-6) continue;
    const secEle = ctx.elevation ? ctx.elevation.mult(u.side, k.side) : 1;
    const baseDmg = computeSingleHitDamage(u.fighter, k, u, blastPatch, secEle);
    const blastDmg = Math.max(1, baseDmg * cb.damage);
    if (runMeleeInterceptHooks(ctx.hooks, ctx.hookCtx, u, k, { isSplash: true, estimatedDamage: blastDmg })) continue;
    ctx.pending.push({
      attackerId: u.id,
      attackerSide: u.side,
      attackerRowIndex: u.rowIndex,
      victimId: k.id,
      damage: blastDmg,
      isStray: false,
      isSplash: true,
      isPassThrough: false,
      isMelee: true,
      isChargeBlast: true,
    });
  }
}

/** 古拉姆 / 精锐前向窄廊直线穿透（bal === 130）：主击通过后逐副目标独立走近战盾拦截，零友伤。 */
export function applyMeleePassThroughCorridor(
  ctx: CombatContext,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  patch: Sim2dPreAttackPatch | undefined,
): void {
  const cfg = ctx.specialLookup ? unitSpecialConfig(ctx.specialLookup, u)?.meleePassThrough : undefined;
  if (!cfg || !(cfg.length > 0) || !(cfg.ratio > 0)) return;
  const dx = target.x - u.x;
  const dy = target.y - u.y;
  const dist = Math.hypot(dx, dy);
  if (!(dist > 1e-6)) return;
  const fx = dx / dist;
  const fy = dy / dist;
  const midX = target.x + fx * (cfg.length * 0.5);
  const midY = target.y + fy * (cfg.length * 0.5);
  ctx.grid.queryRadius(midX, midY, cfg.length * 0.5 + cfg.halfWidth + ctx.maxCombatR + 0.1, ctx.neighbors);
  for (let i = 0; i < ctx.neighbors.length; i++) {
    const k = ctx.units[ctx.neighbors[i]!]!;
    if (!k.alive || k.side === u.side || k.id === target.id) continue;
    const rx = k.x - target.x;
    const ry = k.y - target.y;
    const proj = rx * fx + ry * fy;
    if (!(proj > 1e-6) || proj > cfg.length + k.combatRadius + 1e-6) continue;
    const perp = Math.abs(-rx * fy + ry * fx);
    if (perp > cfg.halfWidth + k.combatRadius + 1e-6) continue;
    const secEle = ctx.elevation ? ctx.elevation.mult(u.side, k.side) : 1;
    const baseDmg = computeCachedHitDamage(u.fighter, k, u, patch, secEle, ctx.baseDamageCache);
    const ptDmg = Math.max(1, baseDmg * cfg.ratio);
    if (runMeleeInterceptHooks(ctx.hooks, ctx.hookCtx, u, k, { isSplash: true, estimatedDamage: ptDmg })) continue;
    ctx.pending.push({
      attackerId: u.id,
      attackerSide: u.side,
      attackerRowIndex: u.rowIndex,
      victimId: k.id,
      damage: ptDmg,
      isStray: false,
      isSplash: false,
      isPassThrough: true,
      isMelee: true,
    });
  }
  ctx.emitEffect({
    kind: SIM2D_EFFECT_KIND.PassThroughRay,
    x: target.x,
    y: target.y,
    radius: cfg.length,
    angle: Math.atan2(fy, fx),
    duration: 0.22,
  });
}

/** 常规近战圆形溅射（含 422/548/1746 与埃塞扭绞机 T575），零友伤、无衰减、独立计甲。 */
export function applyMeleeTrampleSplash(ctx: CombatContext, u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): void {
  const trample = activeMeleeTrample(u.fighter);
  if (!trample) return;
  ctx.grid.queryRadius(target.x, target.y, trample.radius + ctx.maxCombatR + 0.1, ctx.neighbors);
  for (let i = 0; i < ctx.neighbors.length; i++) {
    const k = ctx.units[ctx.neighbors[i]!]!;
    if (!k.alive || k.side === u.side || k.id === target.id) continue;
    if (Math.hypot(k.x - target.x, k.y - target.y) - k.combatRadius > trample.radius + 1e-6) continue;
    const secEle = ctx.elevation ? ctx.elevation.mult(u.side, k.side) : 1;
    const secDmg =
      trample.damage < 0 ? Math.abs(trample.damage) : computeCachedHitDamage(u.fighter, k, u, undefined, secEle, ctx.baseDamageCache) * trample.damage;
    if (secDmg > 0 && !runMeleeInterceptHooks(ctx.hooks, ctx.hookCtx, u, k, { isSplash: true, estimatedDamage: secDmg })) {
      ctx.pending.push({
        attackerId: u.id,
        attackerSide: u.side,
        attackerRowIndex: u.rowIndex,
        victimId: k.id,
        damage: secDmg,
        isStray: false,
        isSplash: true,
        isPassThrough: false,
        isMelee: true,
      });
    }
  }
  ctx.emitEffect({ kind: SIM2D_EFFECT_KIND.Trample, x: target.x, y: target.y, radius: trample.radius, duration: 0.25 });
}
