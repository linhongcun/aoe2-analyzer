/**
 * issue 2046：陆战充能远程爆发（近战先手齐射与远程充能连射/减速弹）运行时引擎子模块。
 * 从 combat.ts / steering.ts 抽离，守住 ESLint 500/600 行线并确保全部充能弹丸显式 isSecondary = false。
 */
import { nextRand } from './rng';
import { compareMirrorTie, edgeDistance } from './targeting';
import { matchesRangedChargeTarget } from './specialMechs/targetClassifier';
import {
  SIM2D_EFFECT_KIND,
  SIM2D_PHYSICS,
  SIM2D_PROJ_KIND,
  type Sim2dPreAttackPatch,
  type Sim2dProjectileKindCode,
  type Sim2dRowRangedChargeConfig,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dSpecialTelemetry,
} from './types';

const EPS = 1e-9;

/** issue 2045 / issue 2046：含外放光环、神庙护卫自叠层与吴剑士低血变身的当 tick 有效攻击间隔（硬保底 >= 0.2s）。 */
export function effectiveUnitRof(u: Sim2dRuntimeUnit): number {
  const scaled = u.fighter.rof * Math.max(0.05, 1 - u.special.auraReloadReduce);
  const adjusted = scaled - u.special.attackSpeedReduce + u.special.lowHpRofDelta;
  return Math.max(0.2, Math.max(u.attackDelay, adjusted));
}

export function isMeleeOpenerReady(u: Sim2dRuntimeUnit, cfg: Sim2dRowRangedChargeConfig | undefined): boolean {
  return !u.isDynamicSpawn && !u.fighter.ranged && cfg?.mode === 'melee-opener' && u.special.rangedCharge >= 1 - 1e-6;
}

export function isMeleeOpenerWindowOk(
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  cfg: Sim2dRowRangedChargeConfig,
  leniency: number,
): boolean {
  if (!target.alive || !matchesRangedChargeTarget(target, cfg.targetMask)) return false;
  const d = edgeDistance(u, target);
  return d >= cfg.minRange - leniency && d <= cfg.range + leniency;
}

export function findMeleeOpenerTarget(
  u: Sim2dRuntimeUnit,
  enemies: readonly Sim2dRuntimeUnit[],
  cfg: Sim2dRowRangedChargeConfig,
): Sim2dRuntimeUnit | null {
  let best: Sim2dRuntimeUnit | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < enemies.length; i++) {
    const t = enemies[i]!;
    if (!t.alive || !matchesRangedChargeTarget(t, cfg.targetMask)) continue;
    const d = edgeDistance(u, t);
    if (d < cfg.minRange - 1e-6 || d > cfg.range + 1e-6) continue;
    if (d < bestDist - EPS || (Math.abs(d - bestDist) <= EPS && best !== null && compareMirrorTie(t, best) < 0)) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

export function solveInterceptForSpeed(u: Sim2dRuntimeUnit, t: Sim2dRuntimeUnit, speed: number, hasGuidance: boolean): [number, number] {
  if (!hasGuidance) return [t.x, t.y];
  const dx = t.x - u.x;
  const dy = t.y - u.y;
  const v2 = t.vx * t.vx + t.vy * t.vy;
  if (v2 <= EPS) return [t.x, t.y];
  const s = Math.max(0.1, speed);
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
  if (!(tau > 0) || !Number.isFinite(tau)) tau = Math.hypot(dx, dy) / s;
  tau = Math.min(tau, 3.0);
  return [t.x + t.vx * tau, t.y + t.vy * tau];
}

export interface RangedChargeFireHost {
  readonly projectiles: Sim2dRuntimeProjectile[];
  readonly time: number;
  readonly dt: number;
  readonly nextProjId: () => number;
  readonly emitEffect: (e: { kind: typeof SIM2D_EFFECT_KIND.RangedChargeBurst; x: number; y: number; radius: number; duration: number }) => void;
  readonly recordEvent: (ev: { kind: 'first_ranged_charge'; t: number; side: Sim2dSide; rowIndex: number; uid: number; x: number; y: number }) => void;
  readonly requestForceCapture: () => void;
  readonly onRangedRelease: (side: Sim2dSide, u: Sim2dRuntimeUnit) => void;
  readonly incShotsFired: (side: Sim2dSide, rowIndex: number) => void;
  readonly specialTelemetry?: Sim2dSpecialTelemetry;
  readonly firstRangedCharge: { a: boolean; b: boolean };
  readonly recordStochasticRoll?: () => void;
}

function recordRangedChargeShot(host: RangedChargeFireHost, u: Sim2dRuntimeUnit): void {
  const tel = host.specialTelemetry;
  if (tel) {
    tel[u.side].rangedChargeShots += 1;
    const rowTel = tel[u.side].rows[u.rowIndex];
    if (rowTel) rowTel.rangedChargeShots += 1;
  }
  host.emitEffect({
    kind: SIM2D_EFFECT_KIND.RangedChargeBurst,
    x: u.x,
    y: u.y,
    radius: u.outlineRadius + 0.45,
    duration: 0.25,
  });
  if (!host.firstRangedCharge[u.side]) {
    host.firstRangedCharge[u.side] = true;
    const postT = Number((host.time + host.dt).toFixed(6));
    host.recordEvent({
      kind: 'first_ranged_charge',
      t: postT,
      side: u.side,
      rowIndex: u.rowIndex,
      uid: u.uid,
      x: u.x,
      y: u.y,
    });
    host.requestForceCapture();
  }
}

function spawnChargeProj(
  host: RangedChargeFireHost,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  opts: {
    aimX: number;
    aimY: number;
    speed: number;
    dispersion: number;
    range: number;
    kind: Sim2dProjectileKindCode;
    tier: Sim2dRuntimeProjectile['tier'];
    acc: number;
    fanAngle: number;
    startBackOffset: number;
    rangedChargeRole?: 'primary' | 'secondary' | 'opener';
    attackOverride?: Readonly<Record<string, number>>;
    inheritsAttackerMelee?: boolean;
    ignoreOrganicArmor?: boolean;
    passThroughRatioOverride?: number;
    appliesSlowOnHit?: { readonly speedMult: number; readonly duration: number };
    exemptFromElevation?: boolean;
    flatBonusDamage?: number;
    damageMultiplier?: number;
  },
): void {
  host.incShotsFired(u.side, u.rowIndex);
  const [s0, roll] = nextRand(u.rngState);
  u.rngState = s0;
  if (opts.acc < 1 - EPS) host.recordStochasticRoll?.();
  const isAccurate = opts.acc >= 1 - EPS || roll < opts.acc;
  let landX = opts.aimX;
  let landY = opts.aimY;
  if (!isAccurate) {
    const [s1, u1] = nextRand(u.rngState);
    const [s2, u2] = nextRand(s1);
    u.rngState = s2;
    const distAim = Math.hypot(opts.aimX - u.x, opts.aimY - u.y);
    const minRDisp = target.outlineRadius + 0.35;
    const rDisp =
      opts.dispersion > 0 ? Math.max(minRDisp, opts.dispersion * distAim * 0.5) : Math.max(minRDisp, (0.45 * distAim) / Math.max(1, opts.range));
    const r = rDisp * Math.sqrt(u1);
    const theta = u2 * Math.PI * 2;
    landX = opts.aimX + r * Math.cos(theta) * u.sideSign;
    landY = opts.aimY + r * Math.sin(theta);
  }
  if (Math.abs(opts.fanAngle) > EPS) {
    const rx = landX - u.x;
    const ry = landY - u.y;
    const cs = Math.cos(opts.fanAngle);
    const sn = Math.sin(opts.fanAngle);
    landX = u.x + rx * cs - ry * sn;
    landY = u.y + rx * sn + ry * cs;
  }
  const baseDx = landX - u.x;
  const baseDy = landY - u.y;
  const baseDist = Math.max(1e-6, Math.hypot(baseDx, baseDy));
  const sx = u.x - (baseDx / baseDist) * opts.startBackOffset;
  const sy = u.y - (baseDy / baseDist) * opts.startBackOffset;
  const dx = landX - sx;
  const dy = landY - sy;
  const flightDist = Math.max(1e-6, Math.hypot(dx, dy));
  const maxTravelDist =
    opts.tier === 'pass-through'
      ? Math.min(opts.range + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST, flightDist + SIM2D_PHYSICS.PASS_THROUGH_EXTRA_DIST)
      : flightDist;
  host.projectiles.push({
    id: host.nextProjId(),
    attackerId: u.id,
    attackerSide: u.side,
    attackerRowIndex: u.rowIndex,
    attackerFighter: u.fighter,
    attackerBlastLevel: u.blastAttackLevel,
    primaryTargetId: target.id,
    startX: sx,
    startY: sy,
    landX,
    landY,
    dirX: dx / flightDist,
    dirY: dy / flightDist,
    flightDist,
    maxTravelDist,
    speed: opts.speed,
    kind: opts.kind,
    tier: opts.tier,
    isAccurate,
    isSecondary: false,
    ...(opts.exemptFromElevation ? { exemptFromElevation: true } : {}),
    ...(opts.attackOverride ? { attackOverride: opts.attackOverride } : {}),
    ...(opts.flatBonusDamage ? { flatBonusDamage: opts.flatBonusDamage } : {}),
    damageMultiplier: opts.damageMultiplier ?? 1,
    ...(opts.ignoreOrganicArmor ? { ignoreOrganicArmor: true } : {}),
    ...(opts.appliesSlowOnHit ? { appliesSlowOnHit: opts.appliesSlowOnHit } : {}),
    ...(opts.rangedChargeRole ? { rangedChargeRole: opts.rangedChargeRole } : {}),
    ...(opts.inheritsAttackerMelee ? { inheritsAttackerMelee: true } : {}),
    ...(opts.passThroughRatioOverride !== undefined ? { passThroughRatioOverride: opts.passThroughRatioOverride } : {}),
    x: sx,
    y: sy,
    traveled: 0,
    active: true,
    hitCount: 0,
    hitUnitIds: new Set<number>(),
  });
}

export function releaseMeleeOpenerChargeShot(
  host: RangedChargeFireHost,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  cfg: Sim2dRowRangedChargeConfig,
): void {
  u.special.rangedCharge = Math.max(0, u.special.rangedCharge - 1);
  host.onRangedRelease(u.side, u);
  recordRangedChargeShot(host, u);
  const [aimX, aimY] = solveInterceptForSpeed(u, target, cfg.speed, cfg.hasGuidance);
  const kind = cfg.variant === 'fire-lancer' ? SIM2D_PROJ_KIND.Arrow : SIM2D_PROJ_KIND.Thrown;
  const count = Math.max(1, cfg.count);
  for (let k = 0; k < count; k++) {
    const fan = count > 1 ? (k - (count - 1) / 2) * 0.02 * u.sideSign : 0;
    spawnChargeProj(host, u, target, {
      aimX,
      aimY,
      speed: cfg.speed,
      dispersion: cfg.dispersion,
      range: cfg.range,
      kind,
      tier: 'single',
      acc: u.fighter.acc,
      fanAngle: fan,
      startBackOffset: k * 0.14,
      rangedChargeRole: 'opener',
      ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
      ...(cfg.inheritsUnitAttack ? { inheritsAttackerMelee: true } : {}),
      ...(cfg.ignoreOrganicArmor ? { ignoreOrganicArmor: true } : {}),
    });
  }
}

export function tryReleaseRangedBurstShot(
  host: RangedChargeFireHost,
  u: Sim2dRuntimeUnit,
  target: Sim2dRuntimeUnit,
  cfg: Sim2dRowRangedChargeConfig | undefined,
  patch: Sim2dPreAttackPatch | undefined,
): boolean {
  if (!cfg || cfg.mode !== 'ranged-burst' || u.isDynamicSpawn) return false;
  if (cfg.maxCharge > 0 && u.special.rangedCharge < 1 - 1e-6) return false;
  if (!matchesRangedChargeTarget(target, cfg.targetMask)) return false;

  if (cfg.maxCharge > 0) u.special.rangedCharge = Math.max(0, u.special.rangedCharge - 1);
  host.onRangedRelease(u.side, u);
  recordRangedChargeShot(host, u);

  const effAcc = u.fighter.accuracyMode === 'assume-hit' ? 1 : u.fighter.acc;
  const [aimX, aimY] = solveInterceptForSpeed(u, target, cfg.speed, cfg.hasGuidance || u.hasGuidance);

  if (cfg.variant === 'xianbei') {
    spawnChargeProj(host, u, target, {
      aimX,
      aimY,
      speed: cfg.speed,
      dispersion: cfg.dispersion,
      range: u.fighter.rng,
      kind: SIM2D_PROJ_KIND.Arrow,
      tier: 'single',
      acc: effAcc,
      fanAngle: 0,
      startBackOffset: 0,
      rangedChargeRole: 'primary',
      ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
      flatBonusDamage: patch?.flatBonusDamage,
      damageMultiplier: patch?.damageMultiplier,
    });
    const sec = cfg.secondary;
    if (sec && sec.count > 0) {
      for (let k = 1; k <= sec.count; k++) {
        const fan = (k - (sec.count + 1) / 2) * 0.025 * u.sideSign;
        spawnChargeProj(host, u, target, {
          aimX,
          aimY,
          speed: sec.speed,
          dispersion: sec.dispersion,
          range: u.fighter.rng,
          kind: SIM2D_PROJ_KIND.Secondary,
          tier: 'single',
          acc: effAcc,
          fanAngle: fan,
          startBackOffset: k * 0.14,
          rangedChargeRole: 'secondary',
          attackOverride: sec.attacks,
          exemptFromElevation: true,
        });
      }
    }
    return true;
  }

  if (cfg.variant === 'fire-archer') {
    const total = Math.max(1, cfg.count);
    for (let k = 0; k < total; k++) {
      const fan = total > 1 ? (k - (total - 1) / 2) * 0.02 * u.sideSign : 0;
      spawnChargeProj(host, u, target, {
        aimX,
        aimY,
        speed: cfg.speed,
        dispersion: cfg.dispersion,
        range: u.fighter.rng,
        kind: k === 0 ? SIM2D_PROJ_KIND.Arrow : SIM2D_PROJ_KIND.Secondary,
        tier: 'single',
        acc: effAcc,
        fanAngle: fan,
        startBackOffset: k * 0.14,
        rangedChargeRole: k === 0 ? 'primary' : 'secondary',
        ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
        ...(k === 0 ? { flatBonusDamage: patch?.flatBonusDamage, damageMultiplier: patch?.damageMultiplier } : {}),
      });
    }
    return true;
  }

  if (cfg.variant === 'bolas') {
    const tier: Sim2dRuntimeProjectile['tier'] = cfg.passThroughRatio && cfg.passThroughRatio > 0 ? 'pass-through' : 'single';
    spawnChargeProj(host, u, target, {
      aimX,
      aimY,
      speed: cfg.speed,
      dispersion: cfg.dispersion,
      range: u.fighter.rng,
      kind: SIM2D_PROJ_KIND.Thrown,
      tier,
      acc: effAcc,
      fanAngle: 0,
      startBackOffset: 0,
      rangedChargeRole: 'primary',
      ...(cfg.attacks ? { attackOverride: cfg.attacks } : {}),
      ...(cfg.onHitSlow ? { appliesSlowOnHit: cfg.onHitSlow } : {}),
      ...(cfg.passThroughRatio ? { passThroughRatioOverride: cfg.passThroughRatio } : {}),
      flatBonusDamage: patch?.flatBonusDamage,
      damageMultiplier: patch?.damageMultiplier,
    });
    return true;
  }

  return false;
}
