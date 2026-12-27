/**
 * issue 2015：Phase 3 三类弹道分层连续扫掠与落点结算（P1-1 / P1-2）。
 * ① rangedSplash 仅落点结算圆形溅射（发射者标准 bal∈{0,1,2} + 受击友军 friendlyFireDamage + 负值真伤绝对值）；
 * ② passThrough 全程扫掠 + PASS_THROUGH_EXTRA_DIST 延伸；
 * ③ 常规单目标精准弹道中段仅扫掠主目标、末段落地窗口结算 50% 误伤；脱靶弹道于末段落地窗口扫掠 50% 误伤。
 */
import { activePassThrough, activeRangedSplash } from '../contactValidate';
import { isStandardRangedBlastLevel } from '../rangedAoeGeom';
import type { Fighter } from '../duelFighter';
import { isOrganicLandTarget } from './specialMechs/targetClassifier';
import { compareMirrorTie } from './targeting';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_PHYSICS,
  type Sim2dPreAttackPatch,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
} from './types';
import {
  computeCachedHitDamage,
  computeRawSingleHitDamage,
  entityStatsOf,
  runInterceptHooks,
  type BaseDamageCache,
  type CombatContext,
  type OverrideFighterCache,
} from './combat';

const EPS = 1e-9;

export function isValidInFlightProjectile(p: Sim2dRuntimeProjectile): boolean {
  return p.active && Number.isFinite(p.speed) && p.speed > EPS && Number.isFinite(p.flightDist) && Number.isFinite(p.maxTravelDist);
}

/**
 * issue 2147：单侧全灭尾流中仍存在需推进弹丸时返回 true。
 * 败方在途弹丸沿用既有语义；胜方弹丸须与 resolveRangedSplashDetonation 同源地满足可友伤标准远程溅射门禁。
 */
export function hasTailRelevantProjectile(
  projectiles: readonly Sim2dRuntimeProjectile[],
  units: readonly Sim2dRuntimeUnit[],
  survivingSide: Sim2dSide,
  deadSide: Sim2dSide,
  friendlyFireOnAllies: boolean,
): boolean {
  if (!projectiles.length) return false;
  let ffVictimCount = 0;
  let soleFfVictimId = -1;
  if (friendlyFireOnAllies) {
    for (let i = 0; i < units.length; i++) {
      const k = units[i]!;
      if (k.alive && k.side === survivingSide && k.friendlyFireDamage > 0) {
        ffVictimCount++;
        soleFfVictimId = ffVictimCount === 1 ? k.id : -1;
      }
    }
  }

  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i]!;
    if (!isValidInFlightProjectile(p)) continue;
    if (p.attackerSide === deadSide) return true;
    if (!friendlyFireOnAllies || p.attackerSide !== survivingSide) continue;
    if (p.tier !== 'ranged-splash' || !isStandardRangedBlastLevel(p.attackerBlastLevel) || activeRangedSplash(p.attackerFighter) === null) continue;
    if (ffVictimCount > 1 || (ffVictimCount === 1 && p.attackerId !== soleFfVictimId)) return true;
  }
  return false;
}

function pointToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dist: number; t: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 <= EPS) {
    const dx = px - ax;
    const dy = py - ay;
    return { dist: Math.sqrt(dx * dx + dy * dy), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  return { dist: Math.sqrt(dx * dx + dy * dy), t };
}

function resolveRangedSplashDetonation(ctx: CombatContext, p: Sim2dRuntimeProjectile, attacker: Sim2dRuntimeUnit | undefined): void {
  const splash = activeRangedSplash(p.attackerFighter);
  if (!splash) return;
  const rs = entityStatsOf(ctx, p.attackerId, p.attackerSide, p.attackerRowIndex);
  ctx.grid.queryRadius(p.landX, p.landY, splash.radius + ctx.maxOutlineR + 0.1, ctx.neighbors);
  let hitAnyEnemy = false;
  for (let i = 0; i < ctx.neighbors.length; i++) {
    const k = ctx.units[ctx.neighbors[i]!]!;
    if (!k.alive) continue;
    if (Math.hypot(k.x - p.landX, k.y - p.landY) - k.outlineRadius > splash.radius + 1e-6) continue;
    if (k.side !== p.attackerSide) {
      const ic = runInterceptHooks(ctx.hooks, ctx.hookCtx, p, k);
      if (ic.blocked) continue;
      hitAnyEnemy = true;
      const isPrimary = k.id === p.primaryTargetId;
      const eleMult = p.exemptFromElevation || !ctx.elevation ? 1 : ctx.elevation.mult(p.attackerSide, k.side);
      let rawTotal: number;
      if (eleMult === 1) {
        const base = computeCachedHitDamage(p.attackerFighter, k, attacker, undefined, 1, ctx.baseDamageCache);
        const raw = isPrimary ? base : splash.damage < 0 ? Math.abs(splash.damage) : base * splash.damage;
        rawTotal = raw * p.damageMultiplier;
      } else if (isPrimary) {
        rawTotal = Math.max(1, computeRawSingleHitDamage(p.attackerFighter, k, attacker) * p.damageMultiplier * eleMult);
      } else if (splash.damage < 0) {
        rawTotal = Math.abs(splash.damage) * p.damageMultiplier;
      } else {
        rawTotal = computeCachedHitDamage(p.attackerFighter, k, attacker, undefined, eleMult, ctx.baseDamageCache) * splash.damage * p.damageMultiplier;
      }
      const dmg = ic.mult < 1 ? Math.max(1, Math.round(rawTotal * ic.mult)) : rawTotal;
      const mitigatedDamage = ic.mult < 1 ? Math.max(0, rawTotal - dmg) : 0;
      if (dmg > 0) {
        ctx.pending.push({
          attackerId: p.attackerId,
          attackerSide: p.attackerSide,
          attackerRowIndex: p.attackerRowIndex,
          victimId: k.id,
          damage: dmg,
          isStray: false,
          isSplash: !isPrimary,
          isPassThrough: false,
          isMelee: false,
          ...(p.isSecondary ? { isSecondary: true } : {}),
          ...(mitigatedDamage > 0 ? { mitigatedDamage } : {}),
          ...(ic.mult < 1 ? { wasMitigated: true } : {}),
        });
      }
    } else if (ctx.friendlyFireOnAllies && isStandardRangedBlastLevel(p.attackerBlastLevel) && k.id !== p.attackerId) {
      // P1-2：严格读取受击友军 friendlyFireDamage，并补齐负值真伤 Math.abs 分支
      const rawAlly =
        splash.damage < 0 ? Math.abs(splash.damage) : computeCachedHitDamage(p.attackerFighter, k, attacker, undefined, 1, ctx.baseDamageCache) * splash.damage;
      const allyDmg = rawAlly * k.friendlyFireDamage * p.damageMultiplier;
      if (allyDmg > 0) {
        ctx.pending.push({
          attackerId: p.attackerId,
          attackerSide: p.attackerSide,
          attackerRowIndex: p.attackerRowIndex,
          victimId: k.id,
          damage: allyDmg,
          isStray: false,
          isSplash: true,
          isPassThrough: false,
          isMelee: false,
        });
      }
    }
  }
  if (hitAnyEnemy && rs) rs.shotsHit++;
  ctx.emitEffect({ kind: SIM2D_EFFECT_KIND.Splash, x: p.landX, y: p.landY, radius: splash.radius, duration: 0.35 });
}

function sweepEnemiesOnSegment(
  ctx: CombatContext,
  p: Sim2dRuntimeProjectile,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  excludeId: number,
): Array<{ unit: Sim2dRuntimeUnit; t: number }> {
  const pad = ctx.maxOutlineR + SIM2D_PHYSICS.PROJ_HIT_RADIUS + 0.1;
  ctx.grid.queryBox(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, ctx.neighbors);
  const hits: Array<{ unit: Sim2dRuntimeUnit; t: number }> = [];
  for (let i = 0; i < ctx.neighbors.length; i++) {
    const k = ctx.units[ctx.neighbors[i]!]!;
    if (!k.alive || k.side === p.attackerSide || k.id === excludeId) continue;
    const res = pointToSegment(k.x, k.y, ax, ay, bx, by);
    if (res.dist <= k.outlineRadius + SIM2D_PHYSICS.PROJ_HIT_RADIUS) hits.push({ unit: k, t: res.t });
  }
  hits.sort((u1, u2) => (Math.abs(u1.t - u2.t) > EPS ? u1.t - u2.t : compareMirrorTie(u1.unit, u2.unit)));
  return hits;
}

function resolveOverrideFighter(base: Fighter, attackOverride: Readonly<Record<string, number>>, cache?: OverrideFighterCache): Fighter {
  if (!cache) return { ...base, attack: attackOverride };
  let inner = cache.get(base);
  if (!inner) cache.set(base, (inner = new Map()));
  let fighter = inner.get(attackOverride);
  if (!fighter) inner.set(attackOverride, (fighter = { ...base, attack: attackOverride }));
  return fighter;
}

function projectilePatchForTarget(p: Sim2dRuntimeProjectile, target: Sim2dRuntimeUnit): Sim2dPreAttackPatch | undefined {
  if (p.ignoreOrganicArmor && isOrganicLandTarget(target)) return { ignoreArmor: true };
  return undefined;
}

function projectileRawDamage(
  p: Sim2dRuntimeProjectile,
  target: Sim2dRuntimeUnit,
  attacker: Sim2dRuntimeUnit | undefined,
  overrideFighterCache?: OverrideFighterCache,
): number {
  if (p.flatDamageOverride !== undefined) return p.flatDamageOverride;
  const patch = projectilePatchForTarget(p, target);
  if (p.attackOverride) {
    const atkFighter = resolveOverrideFighter(p.attackerFighter, p.attackOverride, overrideFighterCache);
    return computeRawSingleHitDamage(atkFighter, target, undefined, patch) + (p.flatBonusDamage ?? 0);
  }
  return computeRawSingleHitDamage(p.attackerFighter, target, attacker, patch) + (p.flatBonusDamage ?? 0);
}

function resolveProjScaledDamage(
  p: Sim2dRuntimeProjectile,
  target: Sim2dRuntimeUnit,
  attacker: Sim2dRuntimeUnit | undefined,
  factor: number,
  eleMult: number,
  baseDamageCache?: BaseDamageCache,
  overrideFighterCache?: OverrideFighterCache,
): number {
  if (eleMult === 1) return Math.max(1, projectileBaseDamage(p, target, attacker, 1, baseDamageCache, overrideFighterCache) * factor * p.damageMultiplier);
  return Math.max(1, projectileRawDamage(p, target, attacker, overrideFighterCache) * factor * p.damageMultiplier * eleMult);
}

export function projectileBaseDamage(
  p: Sim2dRuntimeProjectile,
  target: Sim2dRuntimeUnit,
  attacker: Sim2dRuntimeUnit | undefined,
  eleMult = 1,
  baseDamageCache?: BaseDamageCache,
  overrideFighterCache?: OverrideFighterCache,
): number {
  if (eleMult !== 1) return Math.max(1, projectileRawDamage(p, target, attacker, overrideFighterCache) * p.damageMultiplier * eleMult);
  if (p.flatDamageOverride !== undefined) return p.flatDamageOverride;
  const patch = projectilePatchForTarget(p, target);
  if (p.attackOverride) {
    const atkFighter = resolveOverrideFighter(p.attackerFighter, p.attackOverride, overrideFighterCache);
    return computeCachedHitDamage(atkFighter, target, undefined, patch, 1, baseDamageCache) + (p.flatBonusDamage ?? 0);
  }
  return computeCachedHitDamage(p.attackerFighter, target, attacker, patch, 1, baseDamageCache) + (p.flatBonusDamage ?? 0);
}

/** Phase 3：P1-1 三类弹道分层连续扫掠与落点结算 */
export function runPhase3Projectiles(ctx: CombatContext): void {
  const { projectiles, units, dt } = ctx;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i]!;
    if (!p.active) continue;
    const prevX = p.x;
    const prevY = p.y;
    const nextTraveled = Math.min(p.maxTravelDist, p.traveled + p.speed * dt);
    const nextX = p.startX + p.dirX * nextTraveled;
    const nextY = p.startY + p.dirY * nextTraveled;
    const attacker = p.attackerId >= 0 && p.attackerId < units.length ? units[p.attackerId] : undefined;
    const rs = entityStatsOf(ctx, p.attackerId, p.attackerSide, p.attackerRowIndex);

    // 类型 A：rangedSplash（仅抵达落点结算圆形溅射，飞行中段跳过单位碰撞，守 5c-1c）
    if (p.tier === 'ranged-splash') {
      p.x = nextX;
      p.y = nextY;
      p.traveled = nextTraveled;
      if (nextTraveled >= p.flightDist - 1e-6) {
        resolveRangedSplashDetonation(ctx, p, attacker);
        ctx.onProjectileEnd?.(p.id, p.landX, p.landY);
        p.active = false;
      }
      continue;
    }

    // 类型 B：passThrough（全程连续线段-圆扫掠并延伸 PASS_THROUGH_EXTRA_DIST = 2.0 格）
    if (p.tier === 'pass-through') {
      // issue 2024：脱靶穿透弹丸排除主目标防贴脸自击，并按 DE 188329 统一非主目标倍率（passThroughRatio，护甲后保底 1 伤）结算
      const isStrayShot = !p.isAccurate && !p.fullStrayDamage;
      const hits = sweepEnemiesOnSegment(ctx, p, prevX, prevY, nextX, nextY, isStrayShot ? p.primaryTargetId : -1);
      const ratio = p.passThroughRatioOverride ?? activePassThrough(p.attackerFighter)?.ratio ?? 0.5;
      for (let h = 0; h < hits.length; h++) {
        const k = hits[h]!.unit;
        if (p.hitUnitIds.has(k.id)) continue;
        const isFirst = p.hitCount === 0;
        const mult = p.isAccurate && isFirst ? 1 : ratio;
        const eleMult = p.exemptFromElevation || !ctx.elevation ? 1 : ctx.elevation.mult(p.attackerSide, k.side);
        const rawDmg = resolveProjScaledDamage(p, k, attacker, mult, eleMult, ctx.baseDamageCache, ctx.overrideFighterCache);
        const ic = runInterceptHooks(ctx.hooks, ctx.hookCtx, p, k, { estimatedDamage: rawDmg });
        if (ic.blocked) {
          const ht = hits[h]!.t;
          ctx.onProjectileEnd?.(p.id, prevX + (nextX - prevX) * ht, prevY + (nextY - prevY) * ht);
          p.active = false;
          break;
        }
        p.hitUnitIds.add(k.id);
        p.hitCount++;
        const dmg = ic.mult < 1 ? Math.max(1, Math.round(rawDmg * ic.mult)) : rawDmg;
        const mitigatedDamage = ic.mult < 1 ? Math.max(0, rawDmg - dmg) : 0;
        if (isFirst && rs) {
          rs.shotsHit++;
          if (isStrayShot) rs.strayHits++;
        }
        if (dmg > 0) {
          ctx.pending.push({
            attackerId: p.attackerId,
            attackerSide: p.attackerSide,
            attackerRowIndex: p.attackerRowIndex,
            victimId: k.id,
            damage: dmg,
            isStray: isStrayShot,
            isSplash: false,
            isPassThrough: !isFirst,
            isMelee: false,
            ...(p.isSecondary ? { isSecondary: true } : {}),
            ...(p.rangedChargeRole ? { rangedChargeRole: p.rangedChargeRole } : {}),
            ...(p.appliesSlowOnHit ? { appliesSlowOnHit: p.appliesSlowOnHit } : {}),
            ...(mitigatedDamage > 0 ? { mitigatedDamage } : {}),
            ...(ic.mult < 1 ? { wasMitigated: true } : {}),
          });
        }
      }
      p.x = nextX;
      p.y = nextY;
      p.traveled = nextTraveled;
      if (p.active && nextTraveled >= p.maxTravelDist - 1e-6) {
        ctx.emitEffect({
          kind: SIM2D_EFFECT_KIND.PassThroughRay,
          x: p.startX,
          y: p.startY,
          radius: p.traveled,
          angle: Math.atan2(p.dirY, p.dirX),
          duration: 0.25,
        });
        ctx.onProjectileEnd?.(p.id, nextX, nextY);
        p.active = false;
      }
      continue;
    }

    // 类型 C：常规单目标抛射弹道
    const reachedLand = nextTraveled >= p.flightDist - 1e-6;
    const distToLand = Math.hypot(p.landX - nextX, p.landY - nextY);
    const inLandingWindow = reachedLand || distToLand <= SIM2D_PHYSICS.LANDING_WINDOW_DIST;

    if (p.isAccurate) {
      const primary = p.primaryTargetId >= 0 && p.primaryTargetId < units.length ? units[p.primaryTargetId] : undefined;
      if (primary && primary.alive) {
        const seg = pointToSegment(primary.x, primary.y, prevX, prevY, nextX, nextY);
        if (seg.dist <= primary.outlineRadius + SIM2D_PHYSICS.PROJ_HIT_RADIUS) {
          const eleMult = p.exemptFromElevation || !ctx.elevation ? 1 : ctx.elevation.mult(p.attackerSide, primary.side);
          const rawDmg = resolveProjScaledDamage(p, primary, attacker, 1, eleMult, ctx.baseDamageCache, ctx.overrideFighterCache);
          const ic = runInterceptHooks(ctx.hooks, ctx.hookCtx, p, primary, { estimatedDamage: rawDmg });
          ctx.onProjectileEnd?.(p.id, prevX + (nextX - prevX) * seg.t, prevY + (nextY - prevY) * seg.t);
          p.active = false;
          if (!ic.blocked) {
            const dmg = ic.mult < 1 ? Math.max(1, Math.round(rawDmg * ic.mult)) : rawDmg;
            const mitigatedDamage = ic.mult < 1 ? Math.max(0, rawDmg - dmg) : 0;
            if (rs) rs.shotsHit++;
            ctx.pending.push({
              attackerId: p.attackerId,
              attackerSide: p.attackerSide,
              attackerRowIndex: p.attackerRowIndex,
              victimId: primary.id,
              damage: dmg,
              isStray: false,
              isSplash: false,
              isPassThrough: false,
              isMelee: false,
              ...(p.isSecondary ? { isSecondary: true } : {}),
              ...(p.rangedChargeRole ? { rangedChargeRole: p.rangedChargeRole } : {}),
              ...(p.appliesSlowOnHit ? { appliesSlowOnHit: p.appliesSlowOnHit } : {}),
              ...(mitigatedDamage > 0 ? { mitigatedDamage } : {}),
              ...(ic.mult < 1 ? { wasMitigated: true } : {}),
            });
          }
          continue;
        }
      }
      if (reachedLand) {
        const winStart = Math.max(0, p.flightDist - SIM2D_PHYSICS.LANDING_WINDOW_DIST);
        const wx = p.startX + p.dirX * Math.min(p.traveled, winStart);
        const wy = p.startY + p.dirY * Math.min(p.traveled, winStart);
        const strayHits = sweepEnemiesOnSegment(ctx, p, wx, wy, p.landX, p.landY, p.primaryTargetId);
        if (strayHits.length > 0) {
          const k = strayHits[0]!.unit;
          const strayFactor = p.fullStrayDamage ? 1 : 0.5;
          const eleMult = p.exemptFromElevation || !ctx.elevation ? 1 : ctx.elevation.mult(p.attackerSide, k.side);
          const rawDmg = resolveProjScaledDamage(p, k, attacker, strayFactor, eleMult, ctx.baseDamageCache, ctx.overrideFighterCache);
          const ic = runInterceptHooks(ctx.hooks, ctx.hookCtx, p, k, { estimatedDamage: rawDmg });
          if (!ic.blocked) {
            const dmg = ic.mult < 1 ? Math.max(1, Math.round(rawDmg * ic.mult)) : rawDmg;
            const mitigatedDamage = ic.mult < 1 ? Math.max(0, rawDmg - dmg) : 0;
            if (rs) {
              rs.shotsHit++;
              rs.strayHits++;
            }
            ctx.pending.push({
              attackerId: p.attackerId,
              attackerSide: p.attackerSide,
              attackerRowIndex: p.attackerRowIndex,
              victimId: k.id,
              damage: dmg,
              isStray: true,
              isSplash: false,
              isPassThrough: false,
              isMelee: false,
              ...(p.isSecondary ? { isSecondary: true } : {}),
              ...(p.rangedChargeRole ? { rangedChargeRole: p.rangedChargeRole } : {}),
              ...(p.appliesSlowOnHit ? { appliesSlowOnHit: p.appliesSlowOnHit } : {}),
              ...(mitigatedDamage > 0 ? { mitigatedDamage } : {}),
              ...(ic.mult < 1 ? { wasMitigated: true } : {}),
            });
          }
        }
        if (strayHits.length > 0) {
          const st = strayHits[0]!.t;
          ctx.onProjectileEnd?.(p.id, wx + (p.landX - wx) * st, wy + (p.landY - wy) * st);
        } else {
          ctx.onProjectileEnd?.(p.id, p.landX, p.landY);
        }
        p.active = false;
        continue;
      }
    } else if (inLandingWindow) {
      // issue 2024：真实脱靶弹道排除主目标防贴脸自击；显式豁免风琴炮 scatter-self（fullStrayDamage: true）
      const excludeId = p.fullStrayDamage ? -1 : p.primaryTargetId;
      const hits = sweepEnemiesOnSegment(ctx, p, prevX, prevY, nextX, nextY, excludeId);
      if (hits.length > 0) {
        const k = hits[0]!.unit;
        const strayFactor = p.fullStrayDamage ? 1 : 0.5;
        const eleMult = p.exemptFromElevation || !ctx.elevation ? 1 : ctx.elevation.mult(p.attackerSide, k.side);
        const rawDmg = resolveProjScaledDamage(p, k, attacker, strayFactor, eleMult, ctx.baseDamageCache, ctx.overrideFighterCache);
        const ic = runInterceptHooks(ctx.hooks, ctx.hookCtx, p, k, { estimatedDamage: rawDmg });
        const ht = hits[0]!.t;
        ctx.onProjectileEnd?.(p.id, prevX + (nextX - prevX) * ht, prevY + (nextY - prevY) * ht);
        p.active = false;
        if (!ic.blocked) {
          const dmg = ic.mult < 1 ? Math.max(1, Math.round(rawDmg * ic.mult)) : rawDmg;
          const mitigatedDamage = ic.mult < 1 ? Math.max(0, rawDmg - dmg) : 0;
          if (rs) {
            rs.shotsHit++;
            rs.strayHits++;
          }
          ctx.pending.push({
            attackerId: p.attackerId,
            attackerSide: p.attackerSide,
            attackerRowIndex: p.attackerRowIndex,
            victimId: k.id,
            damage: dmg,
            isStray: true,
            isSplash: false,
            isPassThrough: false,
            isMelee: false,
            ...(p.isSecondary ? { isSecondary: true } : {}),
            ...(p.rangedChargeRole ? { rangedChargeRole: p.rangedChargeRole } : {}),
            ...(p.appliesSlowOnHit ? { appliesSlowOnHit: p.appliesSlowOnHit } : {}),
            ...(mitigatedDamage > 0 ? { mitigatedDamage } : {}),
            ...(ic.mult < 1 ? { wasMitigated: true } : {}),
          });
        }
        continue;
      }
    }

    p.x = nextX;
    p.y = nextY;
    p.traveled = nextTraveled;
    if (reachedLand) {
      ctx.onProjectileEnd?.(p.id, nextX, nextY);
      p.active = false;
    }
  }

  let write = 0;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i]!;
    if (p.active) {
      if (write !== i) projectiles[write] = p;
      write++;
    }
  }
  projectiles.length = write;
}
