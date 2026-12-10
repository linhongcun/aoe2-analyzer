/**
 * issue 2015：Phase 2 起手/前摇/近远释放与 Phase 4 同步伤害提交（含 P1-5 近战多弹丸走 damagePerHit）。
 */
import { activeMeleeTrample, activePassThrough, activeRangedSplash } from '../contactValidate';
import { fighterProjectiles } from '../duelFighter';
import type { Sim2dElevationContext } from './battleEnv';
import {
  computeCachedHitDamage,
  computeRawSingleHitDamage,
  computeSingleHitDamage,
  estimateRangedExpectedDamage,
  inferProjectileKind,
  type BaseDamageCache,
  type OverrideFighterCache,
} from './combatDamage';
import { commitPendingDots } from './combatDot';
import {
  effectiveUnitRof,
  isMeleeOpenerReady,
  isMeleeOpenerWindowOk,
  releaseMeleeOpenerChargeShot,
  solveInterceptForSpeed,
  tryReleaseRangedBurstShot,
  type RangedChargeFireHost,
} from './combatRangedCharge';
import { commitPendingReflections } from './combatReflections';
import { nextRand } from './rng';
import type { SpatialGrid } from './spatialGrid';
import { combatEdgeDistance, edgeDistance, isAboveMinRange } from './targeting';
import type { RowCombatStats } from './summary';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_PHYSICS,
  SIM2D_UNIT_STATE,
  type Sim2dDotDamageRequest,
  type Sim2dEffectEmit,
  type Sim2dHitInfo,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dMeleeInterceptContext,
  type Sim2dPreAttackPatch,
  type Sim2dReflectionDamageRequest,
  type Sim2dRowSpecialConfig,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from './types';

export {
  computeCachedHitDamage,
  computeRawSingleHitDamage,
  computeSingleHitDamage,
  estimateRangedExpectedDamage,
  inferProjectileKind,
  type BaseDamageCache,
  type OverrideFighterCache,
};

const EPS = 1e-9;

export interface PendingDamage {
  attackerId: number;
  attackerSide: Sim2dSide;
  attackerRowIndex: number;
  victimId: number;
  damage: number;
  isStray: boolean;
  isSplash: boolean;
  isPassThrough: boolean;
  isMelee: boolean;
  isSecondary?: boolean;
  rangedChargeRole?: 'primary' | 'secondary' | 'opener';
  appliesSlowOnHit?: { readonly speedMult: number; readonly duration: number };
  konaBonusDamage?: number;
  hamaskBonusDamage?: number;
  mitigatedDamage?: number;
}

export interface CombatContext {
  units: Sim2dRuntimeUnit[];
  projectiles: Sim2dRuntimeProjectile[];
  pending: PendingDamage[];
  pendingReflections?: Sim2dReflectionDamageRequest[];
  pendingDots?: Sim2dDotDamageRequest[];
  rowSpecials?: {
    readonly a: readonly (Sim2dRowSpecialConfig | undefined)[];
    readonly b: readonly (Sim2dRowSpecialConfig | undefined)[];
  };
  specialTelemetry?: Sim2dSpecialTelemetry;
  firstRangedCharge?: { a: boolean; b: boolean };
  grid: SpatialGrid;
  neighbors: number[];
  statsA: RowCombatStats[];
  statsB: RowCombatStats[];
  hooks: readonly Sim2dHook[];
  hookCtx: Sim2dHookContext;
  elevation?: Sim2dElevationContext;
  baseDamageCache?: BaseDamageCache;
  overrideFighterCache?: OverrideFighterCache;
  friendlyFireOnAllies: boolean;
  maxOutlineR: number;
  maxCombatR: number;
  time: number;
  dt: number;
  nextProjId: () => number;
  emitEffect: (e: Sim2dEffectEmit) => void;
  onFirstFire: (side: Sim2dSide, u: Sim2dRuntimeUnit) => void;
  onMeleeContact: (u: Sim2dRuntimeUnit) => void;
  onRowDepleted: (side: Sim2dSide, rowIndex: number, uid: number) => void;
  onDamageOccurred: () => void;
}

export function rowStatsOf(ctx: CombatContext, side: Sim2dSide, rowIndex: number): RowCombatStats | undefined {
  return side === 'a' ? ctx.statsA[rowIndex] : ctx.statsB[rowIndex];
}

function runPreAttackHooks(ctx: CombatContext, attacker: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): Sim2dPreAttackPatch | undefined {
  if (!ctx.hooks.length) return undefined;
  let flat = 0;
  let meleeBonus = 0;
  let konaBonusAtk = 0;
  let hamaskBonusAtk = 0;
  let chargeBlast: Sim2dPreAttackPatch['chargeBlast'];
  let mult = 1;
  let ignoreArmor = false;
  let touched = false;
  for (let i = 0; i < ctx.hooks.length; i++) {
    const p = ctx.hooks[i]!.onPreAttack?.(ctx.hookCtx, attacker, target);
    if (!p) continue;
    touched = true;
    if (p.flatBonusDamage) flat += p.flatBonusDamage;
    if (p.meleeAttackBonus) meleeBonus += p.meleeAttackBonus;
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
        ...(konaBonusAtk ? { konaBonusAtk } : {}),
        ...(hamaskBonusAtk ? { hamaskBonusAtk } : {}),
        ...(chargeBlast ? { chargeBlast } : {}),
        damageMultiplier: mult,
        ignoreArmor,
      }
    : undefined;
}

export function runInterceptHooks(ctx: CombatContext, proj: Sim2dRuntimeProjectile, target: Sim2dRuntimeUnit): { blocked: boolean; mult: number } {
  if (!ctx.hooks.length) return { blocked: false, mult: 1 };
  let mult = 1;
  for (let i = 0; i < ctx.hooks.length; i++) {
    const res = ctx.hooks[i]!.onProjectileIntercept?.(ctx.hookCtx, proj, target);
    if (!res) continue;
    if (res.action === 'block') return { blocked: true, mult: 0 };
    if (res.action === 'mitigate') mult *= Math.max(0, res.multiplier);
  }
  return { blocked: false, mult };
}

function runMeleeInterceptHooks(ctx: CombatContext, attacker: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit, info: Sim2dMeleeInterceptContext): boolean {
  if (!ctx.hooks.length) return false;
  for (let i = 0; i < ctx.hooks.length; i++) {
    const res = ctx.hooks[i]!.onMeleeIntercept?.(ctx.hookCtx, attacker, target, info);
    if (res?.action === 'block') return true;
  }
  return false;
}

function buildRangedChargeHost(ctx: CombatContext): RangedChargeFireHost {
  return {
    projectiles: ctx.projectiles,
    time: ctx.time,
    dt: ctx.dt,
    nextProjId: ctx.nextProjId,
    emitEffect: ctx.emitEffect,
    recordEvent: (ev) => ctx.hookCtx.recordEvent?.(ev),
    requestForceCapture: () => ctx.hookCtx.requestForceCapture?.(),
    onFirstFire: ctx.onFirstFire,
    incShotsFired: (side, rowIndex) => {
      const rs = rowStatsOf(ctx, side, rowIndex);
      if (rs) rs.shotsFired++;
    },
    specialTelemetry: ctx.specialTelemetry,
    firstRangedCharge: ctx.firstRangedCharge ?? { a: false, b: false },
  };
}

function releaseMeleeAttack(ctx: CombatContext, u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): void {
  // P1-5：近战路径（含 2626/2627/2628 趸船系 projectiles = 3）统一按 damagePerHit（single * fighterProjectiles）结算
  const projs = fighterProjectiles(u.fighter);
  const eleMult = ctx.elevation ? ctx.elevation.mult(u.side, target.side) : 1;
  const previewMainDmg = computeCachedHitDamage(u.fighter, target, u, undefined, eleMult, ctx.baseDamageCache) * projs;
  const rs = rowStatsOf(ctx, u.side, u.rowIndex);
  ctx.onMeleeContact(u);

  // issue 2045：先判目标近战格挡盾（铁浮屠），再执行 runPreAttackHooks，严禁在被格挡时消耗攻击方蓄力槽
  const blockedMain = runMeleeInterceptHooks(ctx, u, target, { isSplash: false, estimatedDamage: previewMainDmg });
  if (blockedMain) {
    if (rs) rs.shotsFired += projs;
  } else {
    const patch = runPreAttackHooks(ctx, u, target);
    const mainDmg = computeCachedHitDamage(u.fighter, target, u, patch, eleMult, ctx.baseDamageCache);
    const primaryDmg = mainDmg * projs;
    let konaBonusDamage = 0;
    let hamaskBonusDamage = 0;
    if (patch?.konaBonusAtk) {
      const noKonaPatch: Sim2dPreAttackPatch = { ...patch, meleeAttackBonus: (patch.meleeAttackBonus ?? 0) - patch.konaBonusAtk };
      const baseWithout = computeSingleHitDamage(u.fighter, target, u, noKonaPatch, eleMult) * projs;
      konaBonusDamage = Math.max(0, primaryDmg - baseWithout);
    }
    if (patch?.hamaskBonusAtk) {
      const noHamPatch: Sim2dPreAttackPatch = { ...patch, meleeAttackBonus: (patch.meleeAttackBonus ?? 0) - patch.hamaskBonusAtk };
      const baseWithout = computeSingleHitDamage(u.fighter, target, u, noHamPatch, eleMult) * projs;
      hamaskBonusDamage = Math.max(0, primaryDmg - baseWithout);
    }
    if (rs) {
      rs.shotsFired += projs;
      rs.shotsHit += projs;
    }
    ctx.pending.push({
      attackerId: u.id,
      attackerSide: u.side,
      attackerRowIndex: u.rowIndex,
      victimId: target.id,
      damage: primaryDmg,
      isStray: false,
      isSplash: false,
      isPassThrough: false,
      isMelee: true,
      ...(konaBonusDamage > 0 ? { konaBonusDamage } : {}),
      ...(hamaskBonusDamage > 0 ? { hamaskBonusDamage } : {}),
    });

    // issue 2017 / issue 2045：chargeType=3（乌鲁米剑士）蓄力近战溅射，副目标同步过近战格挡拦截
    if (patch?.chargeBlast && patch.chargeBlast.radius > 0 && patch.chargeBlast.damage > 0) {
      const cb = patch.chargeBlast;
      ctx.grid.queryRadius(target.x, target.y, cb.radius + ctx.maxCombatR + 0.1, ctx.neighbors);
      for (let i = 0; i < ctx.neighbors.length; i++) {
        const k = ctx.units[ctx.neighbors[i]!]!;
        if (!k.alive || k.side === u.side || k.id === target.id) continue;
        if (Math.hypot(k.x - target.x, k.y - target.y) - k.combatRadius > cb.radius + 1e-6) continue;
        const blastDmg = Math.max(1, Math.floor(mainDmg * cb.damage));
        if (runMeleeInterceptHooks(ctx, u, k, { isSplash: true, estimatedDamage: blastDmg })) continue;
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
        });
      }
    }
  }

  // 2D 原生近战圆形践踏：唯一冻结圆心为主目标当前世界坐标 (target.x, target.y)，无论 friendlyFireOnAllies 开闭均严格免友伤
  const trample = activeMeleeTrample(u.fighter);
  if (trample) {
    ctx.grid.queryRadius(target.x, target.y, trample.radius + ctx.maxCombatR + 0.1, ctx.neighbors);
    for (let i = 0; i < ctx.neighbors.length; i++) {
      const k = ctx.units[ctx.neighbors[i]!]!;
      if (!k.alive || k.side === u.side || k.id === target.id) continue;
      if (Math.hypot(k.x - target.x, k.y - target.y) - k.combatRadius > trample.radius + 1e-6) continue;
      const secEle = ctx.elevation ? ctx.elevation.mult(u.side, k.side) : 1;
      const secDmg = trample.damage < 0 ? Math.abs(trample.damage) : computeCachedHitDamage(u.fighter, k, u, undefined, secEle, ctx.baseDamageCache) * trample.damage;
      if (secDmg > 0 && !runMeleeInterceptHooks(ctx, u, k, { isSplash: true, estimatedDamage: secDmg })) {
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
}

function releaseRangedAttack(ctx: CombatContext, u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): void {
  const patch = runPreAttackHooks(ctx, u, target);
  const rcCfg = (u.side === 'a' ? ctx.rowSpecials?.a : ctx.rowSpecials?.b)?.[u.rowIndex]?.rangedCharge;
  if (tryReleaseRangedBurstShot(buildRangedChargeHost(ctx), u, target, rcCfg, patch)) return;
  const tier: Sim2dRuntimeProjectile['tier'] = activeRangedSplash(u.fighter) ? 'ranged-splash' : activePassThrough(u.fighter) ? 'pass-through' : 'single';
  const [aimX, aimY] = solveInterceptForSpeed(u, target, u.projectileSpeed, u.hasGuidance);
  const count = fighterProjectiles(u.fighter);
  const kind = inferProjectileKind(u.fighter);
  const rs = rowStatsOf(ctx, u.side, u.rowIndex);
  ctx.onFirstFire(u.side, u);

  for (let k = 0; k < count; k++) {
    if (rs) rs.shotsFired++;
    const [s0, roll] = nextRand(u.rngState);
    u.rngState = s0;
    const isAccurate = u.fighter.accuracyMode === 'assume-hit' || roll < u.fighter.acc;
    let landX = aimX;
    let landY = aimY;
    if (!isAccurate) {
      const [s1, u1] = nextRand(u.rngState);
      const [s2, u2] = nextRand(s1);
      u.rngState = s2;
      const distAim = Math.hypot(aimX - u.x, aimY - u.y);
      // issue 2024：脱靶弥散下限自目标轮廓边缘外算 0.35 格，避免近距脱靶落点全落于大轮廓主目标体内
      const minRDisp = target.outlineRadius + 0.35;
      const rDisp =
        u.accuracyDispersion > 0 ? Math.max(minRDisp, u.accuracyDispersion * distAim * 0.5) : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, u.fighter.rng));
      const r = rDisp * Math.sqrt(u1);
      const theta = u2 * Math.PI * 2;
      landX = aimX + r * Math.cos(theta) * u.sideSign;
      landY = aimY + r * Math.sin(theta);
    }
    if (count > 1) {
      const spread = (k - (count - 1) / 2) * 0.02 * u.sideSign;
      const rx = landX - u.x;
      const ry = landY - u.y;
      const cs = Math.cos(spread);
      const sn = Math.sin(spread);
      landX = u.x + rx * cs - ry * sn;
      landY = u.y + rx * sn + ry * cs;
    }
    const dx = landX - u.x;
    const dy = landY - u.y;
    const flightDist = Math.max(1e-6, Math.hypot(dx, dy));
    const maxTravelDist =
      tier === 'pass-through'
        ? Math.min(u.fighter.rng + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST, flightDist + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST)
        : flightDist;
    const proj: Sim2dRuntimeProjectile = {
      id: ctx.nextProjId(),
      attackerId: u.id,
      attackerSide: u.side,
      attackerRowIndex: u.rowIndex,
      attackerFighter: u.fighter,
      attackerBlastLevel: u.blastAttackLevel,
      primaryTargetId: target.id,
      startX: u.x,
      startY: u.y,
      landX,
      landY,
      dirX: dx / flightDist,
      dirY: dy / flightDist,
      flightDist,
      maxTravelDist,
      speed: u.projectileSpeed,
      kind,
      tier,
      isAccurate,
      isSecondary: false,
      ...(patch?.flatBonusDamage ? { flatBonusDamage: patch.flatBonusDamage } : {}),
      damageMultiplier: patch?.damageMultiplier ?? 1,
      x: u.x,
      y: u.y,
      traveled: 0,
      active: true,
      hitCount: 0,
      hitUnitIds: new Set<number>(),
    };
    ctx.projectiles.push(proj);
    for (let h = 0; h < ctx.hooks.length; h++) ctx.hooks[h]!.onProjectileSpawn?.(ctx.hookCtx, u, proj);
  }
}

/** Phase 2：起手到起手周期（杜绝 rof + delay 串联）与前摇释放 */
export function runPhase2WindupAndFire(ctx: CombatContext, allowNewStarts: boolean): void {
  const { units, time, dt } = ctx;
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) continue;

    if (allowNewStarts && u.windupEndAt === null && time >= u.nextAttackStartAt - EPS && u.targetId >= 0 && u.targetId < units.length) {
      const target = units[u.targetId]!;
      if (target.alive && u.state !== SIM2D_UNIT_STATE.Kiting && u.state !== SIM2D_UNIT_STATE.Moving) {
        const rcCfg = (u.side === 'a' ? ctx.rowSpecials?.a : ctx.rowSpecials?.b)?.[u.rowIndex]?.rangedCharge;
        const canOpener = isMeleeOpenerReady(u, rcCfg) && isMeleeOpenerWindowOk(u, target, rcCfg!, 1e-6);
        const d = u.fighter.ranged ? edgeDistance(u, target) : combatEdgeDistance(u, target);
        const canStart = canOpener || (u.fighter.ranged ? isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + 1e-6 : d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS);
        if (canStart) {
          const tStart = u.hasAttackedBefore && time - u.nextAttackStartAt <= dt + EPS ? u.nextAttackStartAt : time;
          const delay = canOpener ? Math.max(0, Math.min(u.fighter.contact?.attackDelaySeconds ?? 0, u.fighter.rof)) : u.attackDelay;
          u.windupStartAt = tStart;
          u.windupEndAt = tStart + delay;
          u.windupTargetId = target.id;
          u.windupIsRangedCharge = canOpener;
          u.facing = Math.atan2(target.y - u.y, target.x - u.x);
          u.state = SIM2D_UNIT_STATE.Windup;
        }
      }
    }

    if (u.windupEndAt !== null && time >= u.windupEndAt - EPS) {
      const target = u.windupTargetId >= 0 && u.windupTargetId < units.length ? units[u.windupTargetId]! : undefined;
      const windupStart = u.windupStartAt ?? time;
      const wasRangedCharge = u.windupIsRangedCharge;
      u.windupStartAt = null;
      u.windupEndAt = null;
      u.windupTargetId = -1;
      u.windupIsRangedCharge = false;
      if (!target || !target.alive) {
        u.nextAttackStartAt = Number.NEGATIVE_INFINITY;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
        continue;
      }
      if (wasRangedCharge) {
        const rcCfg = (u.side === 'a' ? ctx.rowSpecials?.a : ctx.rowSpecials?.b)?.[u.rowIndex]?.rangedCharge;
        if (rcCfg && u.special.rangedCharge >= 1 - 1e-6 && isMeleeOpenerWindowOk(u, target, rcCfg, SIM2D_PHYSICS.WINDUP_LENIENCY)) {
          u.lastWindupStartAt = windupStart;
          u.nextAttackStartAt = windupStart + effectiveUnitRof(u);
          u.hasAttackedBefore = true;
          u.attackFlashUntil = time + 0.15;
          u.lastAttackAt = time;
          u.state = SIM2D_UNIT_STATE.Attacking;
          releaseMeleeOpenerChargeShot(buildRangedChargeHost(ctx), u, target, rcCfg);
          continue;
        }
      }
      const d = u.fighter.ranged ? edgeDistance(u, target) : combatEdgeDistance(u, target);
      const reachOk = u.fighter.ranged
        ? isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY
        : d <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY;
      if (!reachOk) {
        u.nextAttackStartAt = Number.NEGATIVE_INFINITY;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
        continue;
      }
      u.lastWindupStartAt = windupStart;
      u.nextAttackStartAt = windupStart + effectiveUnitRof(u);
      u.hasAttackedBefore = true;
      u.attackFlashUntil = time + 0.15;
      u.lastAttackAt = time;
      u.state = SIM2D_UNIT_STATE.Attacking;
      if (u.fighter.ranged) releaseRangedAttack(ctx, u, target);
      else releaseMeleeAttack(ctx, u, target);
    }
  }
}

/** Phase 4：同步伤害提交、阵亡清前摇（零幽灵攻击、保留在途弹道）与 Hook 派发 */
export function runPhase4CommitDamage(ctx: CombatContext): void {
  const { pending, pendingReflections = [], pendingDots = [], units, hooks, hookCtx } = ctx;
  if (!pending.length && !pendingReflections.length && !pendingDots.length) return;
  const killerByVictim = new Map<number, { attacker: Sim2dRuntimeUnit | null; attackerSide: Sim2dSide; attackerRowIndex: number }>();

  for (let i = 0; i < pending.length; i++) {
    const d = pending[i]!;
    if (d.victimId < 0 || d.victimId >= units.length) continue;
    const victim = units[d.victimId]!;
    if (!victim.alive || !(d.damage > 0)) continue;
    const attacker = d.attackerId >= 0 && d.attackerId < units.length ? units[d.attackerId]! : null;
    const applied = Math.max(0, Math.min(victim.hp, d.damage));
    victim.hp -= d.damage;
    ctx.onDamageOccurred();
    const rs = rowStatsOf(ctx, d.attackerSide, d.attackerRowIndex);
    if (rs) {
      if (victim.side !== d.attackerSide) rs.damageDealt += applied;
      else rs.friendlyFireDamage += applied;
    }
    if (victim.hp <= EPS && !killerByVictim.has(victim.id)) {
      killerByVictim.set(victim.id, { attacker, attackerSide: d.attackerSide, attackerRowIndex: d.attackerRowIndex });
    }

    if (hooks.length) {
      const clampedKona = d.konaBonusDamage ? Math.min(applied, d.konaBonusDamage) : 0;
      const clampedHamask = d.hamaskBonusDamage ? Math.min(applied, d.hamaskBonusDamage) : 0;
      const info: Sim2dHitInfo = {
        damage: d.damage,
        appliedDamage: applied,
        isStray: d.isStray,
        isSplash: d.isSplash,
        isPassThrough: d.isPassThrough,
        isMelee: d.isMelee,
        ...(d.isSecondary ? { isSecondary: true } : {}),
        ...(d.rangedChargeRole ? { rangedChargeRole: d.rangedChargeRole } : {}),
        ...(d.appliesSlowOnHit ? { appliesSlowOnHit: d.appliesSlowOnHit } : {}),
        ...(clampedKona > 0 ? { konaBonusDamage: clampedKona } : {}),
        ...(clampedHamask > 0 ? { hamaskBonusDamage: clampedHamask } : {}),
        ...(d.mitigatedDamage && d.mitigatedDamage > 0 ? { mitigatedDamage: d.mitigatedDamage } : {}),
      };
      for (let h = 0; h < hooks.length; h++) {
        if (attacker) hooks[h]!.onHit?.(hookCtx, attacker, victim, info);
        hooks[h]!.onDamaged?.(hookCtx, victim, attacker, d.damage);
      }
    }
  }
  pending.length = 0;

  commitPendingReflections({
    reflections: pendingReflections,
    rowStatsOf: (side, rowIndex) => rowStatsOf(ctx, side, rowIndex),
    killerByVictim,
    onDamageOccurred: ctx.onDamageOccurred,
    emitEffect: ctx.emitEffect,
  });

  commitPendingDots({
    dots: pendingDots,
    units,
    rowStatsOf: (side, rowIndex) => rowStatsOf(ctx, side, rowIndex),
    telemetry: ctx.specialTelemetry,
    killerByVictim,
    onDamageOccurred: ctx.onDamageOccurred,
  });

  const deadList: Sim2dRuntimeUnit[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.alive && u.hp <= EPS) {
      u.alive = false;
      u.hp = 0;
      u.vx = 0;
      u.vy = 0;
      u.windupStartAt = null;
      u.windupEndAt = null;
      u.windupTargetId = -1;
      u.windupIsRangedCharge = false;
      u.state = SIM2D_UNIT_STATE.Dead;
      deadList.push(u);
    }
  }

  for (let i = 0; i < deadList.length; i++) {
    const victim = deadList[i]!;
    const fatal = killerByVictim.get(victim.id) ?? null;
    const killer = fatal?.attacker ?? null;
    if (killer && killer.side !== victim.side) killer.special.kills++;
    ctx.emitEffect({ kind: SIM2D_EFFECT_KIND.Death, x: victim.x, y: victim.y, radius: victim.outlineRadius, duration: 0.3 });
    const unitsBefore = units.length;
    for (let h = 0; h < hooks.length; h++) hooks[h]!.onDeath?.(hookCtx, victim, killer);
    let dismountedThisDeath = false;
    if (!victim.isDynamicSpawn && units.length > unitsBefore) {
      for (let uIdx = unitsBefore; uIdx < units.length; uIdx++) {
        const spawned = units[uIdx]!;
        if (spawned.spawnKind === 'dismount' && spawned.side === victim.side && spawned.rowIndex === victim.rowIndex) {
          dismountedThisDeath = true;
          break;
        }
      }
    }
    if (fatal && fatal.attackerSide === victim.side && !dismountedThisDeath) {
      const ffRs = rowStatsOf(ctx, fatal.attackerSide, fatal.attackerRowIndex);
      if (ffRs) ffRs.friendlyFireKills++;
    }
    if (!units.some((x) => x.alive && x.side === victim.side && x.rowIndex === victim.rowIndex)) {
      ctx.onRowDepleted(victim.side, victim.rowIndex, victim.uid);
    }
  }
  for (let h = 0; h < hooks.length; h++) hooks[h]!.onAfterDamageCommit?.(hookCtx);
}
