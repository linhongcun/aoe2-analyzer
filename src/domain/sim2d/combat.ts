/**
 * issue 2015：Phase 2 起手/前摇/近远释放与 Phase 4 同步伤害提交（含 P1-5 近战多弹丸走 damagePerHit）。
 */
import { totalDamage } from '../damageCore';
import { activeMeleeTrample, activePassThrough, activeRangedSplash } from '../contactValidate';
import { damageByClass, fighterProjectiles, type Fighter } from '../duelFighter';
import type { Sim2dElevationContext } from './battleEnv';
import { commitPendingReflections } from './combatReflections';
import { nextRand } from './rng';
import type { SpatialGrid } from './spatialGrid';
import { combatEdgeDistance, edgeDistance, isAboveMinRange } from './targeting';
import type { RowCombatStats } from './summary';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_PHYSICS,
  SIM2D_PROJ_KIND,
  SIM2D_UNIT_STATE,
  type Sim2dEffectEmit,
  type Sim2dHitInfo,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dMeleeInterceptContext,
  type Sim2dPreAttackPatch,
  type Sim2dProjectileKindCode,
  type Sim2dReflectionDamageRequest,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
} from './types';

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
  mitigatedDamage?: number;
}

export type BaseDamageCache = Map<Fighter, Map<Fighter, number>>;
export type OverrideFighterCache = Map<Fighter, Map<Readonly<Record<string, number>>, Fighter>>;

export interface CombatContext {
  units: Sim2dRuntimeUnit[];
  projectiles: Sim2dRuntimeProjectile[];
  pending: PendingDamage[];
  pendingReflections?: Sim2dReflectionDamageRequest[];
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

function resolveHitDamageRaw(attackerFighter: Fighter, defender: Sim2dRuntimeUnit, attackerUnit: Sim2dRuntimeUnit | undefined, patch: Sim2dPreAttackPatch | undefined, minBase: number): number {
  const aSp = attackerUnit?.special;
  const dSp = defender.special;
  const hasBonus = Boolean(
    (aSp && (aSp.bonusAttack !== 0 || aSp.formationAttackBonus !== 0)) ||
    (dSp && (dSp.formationArmorBonus !== 0 || dSp.armorStripMelee !== 0 || dSp.armorStripPierce !== 0)) ||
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
  if (patch?.meleeAttackBonus) atk['近战'] = (atk['近战'] ?? 0) + patch.meleeAttackBonus;
  const arm: Record<string, number> = { ...defender.fighter.armor };
  if ((dSp.formationArmorBonus !== 0 || dSp.armorStripMelee !== 0) && '近战' in arm) {
    const boosted = (arm['近战'] ?? 0) + dSp.formationArmorBonus;
    arm['近战'] = dSp.armorStripMelee > 0 && boosted > 0 ? Math.max(0, boosted - dSp.armorStripMelee) : boosted;
  }
  if ((dSp.formationArmorBonus !== 0 || dSp.armorStripPierce !== 0) && '穿刺' in arm) {
    const boosted = (arm['穿刺'] ?? 0) + dSp.formationArmorBonus;
    arm['穿刺'] = dSp.armorStripPierce > 0 && boosted > 0 ? Math.max(0, boosted - dSp.armorStripPierce) : boosted;
  }
  const ca = patch?.ignoreArmor ? (attackerFighter.combatAbility ?? 0) | 1 : attackerFighter.combatAbility;
  const base = totalDamage(damageByClass({ ...attackerFighter, attack: atk, combatAbility: ca }, { ...defender.fighter, armor: arm }), minBase);
  return (base + (patch?.flatBonusDamage ?? 0)) * (patch?.damageMultiplier ?? 1);
}

/** 未保底净伤（供远程高地外层 Math.max(1, ...) 口径复用） */
export function computeRawSingleHitDamage(attackerFighter: Fighter, defender: Sim2dRuntimeUnit, attackerUnit?: Sim2dRuntimeUnit): number {
  return resolveHitDamageRaw(attackerFighter, defender, attackerUnit, undefined, 0);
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

export function computeCachedHitDamage(af: Fighter, def: Sim2dRuntimeUnit, au?: Sim2dRuntimeUnit, patch?: Sim2dPreAttackPatch, eleMult = 1, cache?: BaseDamageCache): number {
  const aSp = au?.special;
  const dSp = def.special;
  if (
    eleMult === 1 &&
    cache &&
    !(aSp && (aSp.bonusAttack !== 0 || aSp.formationAttackBonus !== 0)) &&
    !(dSp && (dSp.armorStripMelee !== 0 || dSp.armorStripPierce !== 0 || dSp.formationArmorBonus !== 0)) &&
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
export function estimateRangedExpectedDamage(u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit, elevationMult = 1, baseDamageCache?: BaseDamageCache): number {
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

function solveInterceptAim(u: Sim2dRuntimeUnit, t: Sim2dRuntimeUnit): [number, number] {
  if (!u.hasGuidance) return [t.x, t.y];
  const dx = t.x - u.x;
  const dy = t.y - u.y;
  const v2 = t.vx * t.vx + t.vy * t.vy;
  if (v2 <= EPS) return [t.x, t.y];
  const s = u.projectileSpeed;
  const a = v2 - s * s;
  const b = 2 * (dx * t.vx + dy * t.vy);
  const c = dx * dx + dy * dy;
  let tau = -1;
  if (Math.abs(a) <= EPS) {
    if (Math.abs(b) > EPS) tau = -c / b;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const r1 = (-b - sq) / (2 * a);
      const r2 = (-b + sq) / (2 * a);
      if (r1 > 0 && r2 > 0) tau = Math.min(r1, r2);
      else if (r1 > 0) tau = r1;
      else if (r2 > 0) tau = r2;
    }
  }
  if (!(tau > 0) || !Number.isFinite(tau)) tau = Math.hypot(dx, dy) / Math.max(0.1, s);
  tau = Math.min(tau, 3.0);
  return [t.x + t.vx * tau, t.y + t.vy * tau];
}

function runPreAttackHooks(ctx: CombatContext, attacker: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit): Sim2dPreAttackPatch | undefined {
  if (!ctx.hooks.length) return undefined;
  let flat = 0;
  let meleeBonus = 0;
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
    if (p.chargeBlast && !chargeBlast) chargeBlast = p.chargeBlast;
    if (p.damageMultiplier !== undefined) mult *= p.damageMultiplier;
    if (p.ignoreArmor) ignoreArmor = true;
  }
  return touched
    ? {
        flatBonusDamage: flat,
        ...(meleeBonus ? { meleeAttackBonus: meleeBonus } : {}),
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

function effectiveRof(u: Sim2dRuntimeUnit): number {
  const reduce = u.special.auraReloadReduce;
  if (!(reduce > 0)) return u.fighter.rof;
  return Math.max(u.attackDelay, u.fighter.rof * Math.max(0.05, 1 - reduce));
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
  const tier: Sim2dRuntimeProjectile['tier'] = activeRangedSplash(u.fighter) ? 'ranged-splash' : activePassThrough(u.fighter) ? 'pass-through' : 'single';
  const [aimX, aimY] = solveInterceptAim(u, target);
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
        const d = u.fighter.ranged ? edgeDistance(u, target) : combatEdgeDistance(u, target);
        const canStart = u.fighter.ranged ? isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + 1e-6 : d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS;
        if (canStart) {
          const tStart = u.hasAttackedBefore && time - u.nextAttackStartAt <= dt + EPS ? u.nextAttackStartAt : time;
          u.windupStartAt = tStart;
          u.windupEndAt = tStart + u.attackDelay;
          u.windupTargetId = target.id;
          u.facing = Math.atan2(target.y - u.y, target.x - u.x);
          u.state = SIM2D_UNIT_STATE.Windup;
        }
      }
    }

    if (u.windupEndAt !== null && time >= u.windupEndAt - EPS) {
      const target = u.windupTargetId >= 0 && u.windupTargetId < units.length ? units[u.windupTargetId]! : undefined;
      const windupStart = u.windupStartAt ?? time;
      u.windupStartAt = null;
      u.windupEndAt = null;
      u.windupTargetId = -1;
      if (!target || !target.alive) {
        u.nextAttackStartAt = Number.NEGATIVE_INFINITY;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
        continue;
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
      u.nextAttackStartAt = windupStart + effectiveRof(u);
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
  const { pending, pendingReflections = [], units, hooks, hookCtx } = ctx;
  if (!pending.length && !pendingReflections.length) return;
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
      const info: Sim2dHitInfo = {
        damage: d.damage,
        appliedDamage: applied,
        isStray: d.isStray,
        isSplash: d.isSplash,
        isPassThrough: d.isPassThrough,
        isMelee: d.isMelee,
        ...(d.isSecondary ? { isSecondary: true } : {}),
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
}
