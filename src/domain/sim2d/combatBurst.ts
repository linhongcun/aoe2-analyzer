/**
 * issue 2726：诸葛弩/钦察/蜀弩箭匣逐发连射副箭状态机。
 * 与 secondaryProjectile 同帧齐射共享单发实体生成，连续浮点时间轴绝不按 tick 量化。
 */
import type { CombatContext } from './combat';
import { solveInterceptForSpeed } from './combatRangedCharge';
import { nextRand } from './rng';
import { compareMirrorTie, edgeDistance, isAboveMinRange } from './targeting';
import {
  SIM2D_PHYSICS,
  SIM2D_PROJ_KIND,
  type Sim2dDynamicProjectileRequest,
  type Sim2dRowSecondaryProjConfig,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSpecialTelemetry,
} from './types';

const EPS = 1e-9;

/** 单发副弹生成宿主：战斗中继 CombatContext 或 Hook 回调内直接 hookCtx 封装。 */
export interface Sim2dSecondaryProjectileHost {
  spawnProjectile(req: Sim2dDynamicProjectileRequest): void;
  recordStochasticRoll?(): void;
  telemetry?: Sim2dSpecialTelemetry;
}

function hostFromCombatContext(ctx: CombatContext): Sim2dSecondaryProjectileHost {
  return {
    spawnProjectile: (req) => ctx.hookCtx.spawnProjectile(req),
    ...(ctx.recordStochasticRoll ? { recordStochasticRoll: ctx.recordStochasticRoll } : {}),
    ...(ctx.specialTelemetry ? { telemetry: ctx.specialTelemetry } : {}),
  };
}

export function spawnSingleSecondaryEntityProjectile(
  ctx: CombatContext,
  attacker: Sim2dRuntimeUnit,
  primaryTarget: Sim2dRuntimeUnit | undefined,
  baseX: number,
  baseY: number,
  dirX: number,
  dirY: number,
  shotIndex: number,
  cfg: Sim2dRowSecondaryProjConfig,
): void;
export function spawnSingleSecondaryEntityProjectile(
  ctx: Sim2dSecondaryProjectileHost,
  attacker: Sim2dRuntimeUnit,
  primaryTarget: Sim2dRuntimeUnit | undefined,
  baseX: number,
  baseY: number,
  dirX: number,
  dirY: number,
  shotIndex: number,
  cfg: Sim2dRowSecondaryProjConfig,
): void;
/** 单发独立副弹实体生成；baseX/baseY 是本发瞄准点，PRNG 消费顺序与同帧齐射完全一致。 */
export function spawnSingleSecondaryEntityProjectile(
  ctx: CombatContext | Sim2dSecondaryProjectileHost,
  attacker: Sim2dRuntimeUnit,
  primaryTarget: Sim2dRuntimeUnit | undefined,
  baseX: number,
  baseY: number,
  dirX: number,
  dirY: number,
  shotIndex: number,
  cfg: Sim2dRowSecondaryProjConfig,
): void {
  const host: Sim2dSecondaryProjectileHost = 'hookCtx' in ctx ? hostFromCombatContext(ctx) : ctx;
  const speed = cfg.speed ?? attacker.projectileSpeed;
  const isPassThrough = cfg.passThrough === true;
  const hasCustomAcc = cfg.accuracy !== undefined;
  const effAcc = hasCustomAcc ? cfg.accuracy! : attacker.fighter.acc;
  const effDisp = cfg.dispersion ?? attacker.accuracyDispersion;
  const distAim = Math.hypot(baseX - attacker.x, baseY - attacker.y);

  const [s0, roll] = nextRand(attacker.rngState);
  attacker.rngState = s0;
  const assumeHit = !hasCustomAcc && attacker.fighter.accuracyMode === 'assume-hit';
  if (!assumeHit && effAcc < 1) host.recordStochasticRoll?.();
  const isAccurate = assumeHit || roll < effAcc;
  let targetX = baseX;
  let targetY = baseY;
  if (!isAccurate) {
    const [s1, u1] = nextRand(attacker.rngState);
    const [s2, u2] = nextRand(s1);
    attacker.rngState = s2;
    const minRDisp = (primaryTarget?.outlineRadius ?? 0) + 0.35;
    const rDisp =
      effDisp > 0
        ? Math.max(minRDisp, effDisp * distAim * 0.5)
        : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, attacker.fighter.rng));
    const r = rDisp * Math.sqrt(u1);
    const theta = u2 * Math.PI * 2;
    targetX = baseX + r * Math.cos(theta) * attacker.sideSign;
    targetY = baseY + r * Math.sin(theta);
  }
  const sx = attacker.x - dirX * 0.18 * shotIndex;
  const sy = attacker.y - dirY * 0.18 * shotIndex;
  const flightDist = Math.max(1e-6, Math.hypot(targetX - sx, targetY - sy));
  const maxTravelDist = isPassThrough
    ? Math.min(attacker.fighter.rng + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST, flightDist + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST)
    : flightDist;
  const telemetry = host.telemetry;
  if (telemetry) {
    const aRow = attacker.rowIndex >= 0 ? telemetry[attacker.side].rows[attacker.rowIndex] : undefined;
    telemetry[attacker.side].secondaryFired += 1;
    if (aRow) aRow.secondaryFired += 1;
  }
  host.spawnProjectile({
    attackerId: attacker.id,
    startX: sx,
    startY: sy,
    targetX,
    targetY,
    primaryTargetId: primaryTarget?.id ?? -1,
    speed,
    ...(isPassThrough ? { tier: 'pass-through' as const, passThroughRatioOverride: cfg.passThroughRatio ?? 0.5, maxTravelDist } : {}),
    ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
    fullStrayDamage: false,
    isAccurate,
    exemptFromElevation: true,
    kind: SIM2D_PROJ_KIND.Secondary,
  });
}

/** 主箭释放后启动逐发连射队列，并把剩余副箭耗时计入下次起手。 */
export function startSecondaryBurst(attacker: Sim2dRuntimeUnit, primary: Sim2dRuntimeProjectile, cfg: Sim2dRowSecondaryProjConfig): void {
  const step = cfg.burstStepSeconds ?? 0;
  if (!(step > 0) || cfg.count <= 0) return;
  attacker.nextAttackStartAt += cfg.count * step;
  attacker.activeBurst = {
    remaining: cfg.count,
    nextShotIndex: 1,
    totalInVolley: cfg.count,
    nextShotAt: (attacker.lastWindupEndAt ?? 0) + step,
    stepSeconds: step,
    targetId: primary.primaryTargetId,
    dirX: primary.dirX,
    dirY: primary.dirY,
    config: cfg,
  };
}

const isEligibleBurstTarget = (u: Sim2dRuntimeUnit, cand: Sim2dRuntimeUnit | undefined): cand is Sim2dRuntimeUnit => {
  if (!cand || !cand.alive || cand.side === u.side) return false;
  const d = edgeDistance(u, cand);
  return isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY;
};

function resolveBurstTarget(u: Sim2dRuntimeUnit, targetId: number, units: readonly Sim2dRuntimeUnit[]): Sim2dRuntimeUnit | null {
  const original = targetId >= 0 && targetId < units.length ? units[targetId] : undefined;
  if (isEligibleBurstTarget(u, original)) return original;
  let best: Sim2dRuntimeUnit | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < units.length; i++) {
    const cand = units[i]!;
    if (!isEligibleBurstTarget(u, cand)) continue;
    const d = edgeDistance(u, cand);
    if (d < bestDist - EPS || (Math.abs(d - bestDist) <= EPS && best && compareMirrorTie(cand, best) < 0)) {
      best = cand;
      bestDist = d;
    }
  }
  return best;
}

/** Phase 2 末尾推进活跃连射；无射程内合格活敌立即停火并退还未发副箭冷却。 */
export function advanceActiveBursts(ctx: CombatContext): void {
  const { units, time } = ctx;
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) {
      u.activeBurst = null;
      continue;
    }
    while (u.activeBurst && time >= u.activeBurst.nextShotAt - EPS) {
      const burst = u.activeBurst;
      const target = resolveBurstTarget(u, burst.targetId, units);
      if (!target) {
        u.nextAttackStartAt = Math.max(time, u.nextAttackStartAt - burst.remaining * burst.stepSeconds);
        u.activeBurst = null;
        break;
      }
      const [aimX, aimY] = solveInterceptForSpeed(u, target, burst.config.speed ?? u.projectileSpeed, u.hasGuidance);
      spawnSingleSecondaryEntityProjectile(ctx, u, target, aimX, aimY, burst.dirX, burst.dirY, burst.nextShotIndex, burst.config);
      burst.targetId = target.id;
      burst.remaining -= 1;
      if (burst.remaining <= 0) {
        u.activeBurst = null;
        break;
      }
      burst.nextShotIndex += 1;
      burst.nextShotAt += burst.stepSeconds;
    }
  }
}
