/**
 * issue 2015：Phase 1 索敌与移动意图 + Phase 5 位置积分与 3 轮 Jacobi 同步碰撞分离（含重合点镜像对称兜底法向）。
 */
import { RETREAT_CAP } from '../contactKite';
import { computeChaseFireStopDist, computeRetreatThreatDist, type ChaseEnemyKiteSnapshot } from './kitePolicy';
import type { SpatialGrid } from './spatialGrid';
import { SIM2D_PHYSICS, SIM2D_UNIT_STATE, type Sim2dRuntimeUnit, type Sim2dSide } from './types';

const EPS = 1e-9;

export interface KiteSideState {
  enabled: boolean;
  triggered: boolean;
  retreated: number;
  capHit: boolean;
  capHitAt: number | null;
  activeRetreatThisTick: boolean;
}

export interface SteeringScratch {
  meleeSlots: Int32Array;
  incomingDmg: Float64Array;
  dxAcc: Float64Array;
  dyAcc: Float64Array;
  neighbors: number[];
}

export function createSteeringScratch(cap: number): SteeringScratch {
  return {
    meleeSlots: new Int32Array(cap),
    incomingDmg: new Float64Array(cap),
    dxAcc: new Float64Array(cap),
    dyAcc: new Float64Array(cap),
    neighbors: [],
  };
}

export function ensureSteeringScratch(s: SteeringScratch, n: number): void {
  if (n <= s.meleeSlots.length) return;
  const cap = Math.max(n, s.meleeSlots.length * 2);
  s.meleeSlots = new Int32Array(cap);
  s.incomingDmg = new Float64Array(cap);
  s.dxAcc = new Float64Array(cap);
  s.dyAcc = new Float64Array(cap);
}

/** 轮廓边到边距离 */
export function edgeDistance(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy) - a.outlineRadius - b.outlineRadius;
}

/** 严格镜像对称平手比较器：(|y|, y, rowIndex, slotInRow) */
export function compareMirrorTie(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const ay = Math.abs(a.y);
  const by = Math.abs(b.y);
  if (Math.abs(ay - by) > EPS) return ay - by;
  if (Math.abs(a.y - b.y) > EPS) return a.y - b.y;
  if (a.rowIndex !== b.rowIndex) return a.rowIndex - b.rowIndex;
  return a.slotInRow - b.slotInRow;
}

function selectMeleeTarget(u: Sim2dRuntimeUnit, enemies: readonly Sim2dRuntimeUnit[], meleeSlots: Int32Array): Sim2dRuntimeUnit | null {
  let best: Sim2dRuntimeUnit | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const isReachMelee = u.fighter.rng >= 0.5;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (!e.alive) continue;
    const d = edgeDistance(u, e);
    const maxSlots = Math.max(3, Math.round((Math.PI * (e.collisionRadius + u.collisionRadius)) / Math.max(0.1, u.collisionRadius)));
    const congFactor = isReachMelee && d <= u.fighter.rng + 0.5 ? SIM2D_PHYSICS.CONGESTION_WEIGHT * 0.35 : SIM2D_PHYSICS.CONGESTION_WEIGHT;
    let score = d + (congFactor * meleeSlots[e.id]!) / maxSlots;
    if (e.id === u.targetId) {
      score += u.stuckTime >= SIM2D_PHYSICS.STUCK_RETARGET_SEC ? 3.0 : -0.25;
    }
    if (best === null || score < bestScore - EPS || (Math.abs(score - bestScore) <= EPS && compareMirrorTie(e, best) < 0)) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}

function selectRangedTarget(
  u: Sim2dRuntimeUnit,
  enemies: readonly Sim2dRuntimeUnit[],
  incomingDmg: Float64Array,
): { target: Sim2dRuntimeUnit | null; inAnnulus: boolean; nearestEnemy: Sim2dRuntimeUnit | null; nearestDist: number } {
  let bestNonOverkill: Sim2dRuntimeUnit | null = null;
  let bestNonOverkillScore = Number.POSITIVE_INFINITY;
  let bestAnnulus: Sim2dRuntimeUnit | null = null;
  let bestAnnulusScore = Number.POSITIVE_INFINITY;
  let bestOutside: Sim2dRuntimeUnit | null = null;
  let bestOutsideDist = Number.POSITIVE_INFINITY;
  let nearestEnemy: Sim2dRuntimeUnit | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;

  const isBetter = (cur: Sim2dRuntimeUnit | null, curScore: number, cand: Sim2dRuntimeUnit, score: number) =>
    cur === null || score < curScore - EPS || (Math.abs(score - curScore) <= EPS && compareMirrorTie(cand, cur) < 0);

  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]!;
    if (!e.alive) continue;
    const d = edgeDistance(u, e);
    if (isBetter(nearestEnemy, nearestDist, e, d)) {
      nearestEnemy = e;
      nearestDist = d;
    }
    if (d >= u.minRange - 1e-6 && d <= u.fighter.rng + 1e-6) {
      const hpRatio = e.maxHp > EPS ? e.hp / e.maxHp : 1;
      const score = d + (e.id === u.targetId ? -0.35 : 0) + 2.2 * hpRatio;
      if (e.hp - incomingDmg[e.id]! * SIM2D_PHYSICS.SOFT_OVERKILL_FACTOR > EPS && isBetter(bestNonOverkill, bestNonOverkillScore, e, score)) {
        bestNonOverkill = e;
        bestNonOverkillScore = score;
      }
      if (isBetter(bestAnnulus, bestAnnulusScore, e, score)) {
        bestAnnulus = e;
        bestAnnulusScore = score;
      }
    } else if (d > u.fighter.rng + 1e-6 && isBetter(bestOutside, bestOutsideDist, e, d)) {
      bestOutside = e;
      bestOutsideDist = d;
    }
  }
  const annulusPick = bestNonOverkill ?? bestAnnulus;
  if (annulusPick) return { target: annulusPick, inAnnulus: true, nearestEnemy, nearestDist };
  return { target: bestOutside ?? nearestEnemy, inAnnulus: false, nearestEnemy, nearestDist };
}

function computeFlankDirection(
  u: Sim2dRuntimeUnit,
  dirX: number,
  dirY: number,
  units: readonly Sim2dRuntimeUnit[],
  grid: SpatialGrid,
  neighbors: number[],
): [number, number] {
  grid.queryRadius(u.x, u.y, u.collisionRadius * 3.0 + 0.3, neighbors);
  let blocked = false;
  let blockerY = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const f = units[neighbors[i]!]!;
    if (f.id === u.id || !f.alive || f.side !== u.side) continue;
    const dx = f.x - u.x;
    const dy = f.y - u.y;
    const dist = Math.hypot(dx, dy);
    const thresh = (u.collisionRadius + f.collisionRadius) * 1.45;
    if (dist > EPS && dist < thresh) {
      const dot = (dx * dirX + dy * dirY) / dist;
      if (dot > 0.55) {
        blocked = true;
        blockerY = f.y;
        break;
      }
    }
  }
  if (!blocked) return [dirX, dirY];
  // 镜像对称切向选择：优先沿阵型外侧绕翼（t_B = (-t_A.x, +t_A.y)）
  const t1x = -dirY;
  const t1y = dirX;
  const t2x = dirY;
  const t2y = -dirX;
  const wantYSign = Math.abs(u.y) > 1e-6 ? (u.y > 0 ? 1 : -1) : u.y >= blockerY ? 1 : -1;
  const useT1 = Math.abs(t1y) > EPS ? t1y * wantYSign >= 0 : t1x * u.sideSign >= 0;
  const tx = useT1 ? t1x : t2x;
  const ty = useT1 ? t1y : t2y;
  const bx = 0.35 * dirX + 0.65 * tx;
  const by = 0.35 * dirY + 0.65 * ty;
  const norm = Math.hypot(bx, by);
  return norm > EPS ? [bx / norm, by / norm] : [dirX, dirY];
}

export interface Phase1Context {
  units: readonly Sim2dRuntimeUnit[];
  enemiesA: readonly Sim2dRuntimeUnit[];
  enemiesB: readonly Sim2dRuntimeUnit[];
  grid: SpatialGrid;
  scratch: SteeringScratch;
  kiteA: KiteSideState;
  kiteB: KiteSideState;
  hasMeleeA: boolean;
  hasMeleeB: boolean;
  time: number;
  dt: number;
  onKiteStart: (side: Sim2dSide) => void;
}

/** Phase 1：纯读上一 Tick 状态，计算全员索敌与速度意图（零顺序偏置） */
export function runPhase1Steering(ctx: Phase1Context): void {
  const { units, enemiesA, enemiesB, grid, scratch, kiteA, kiteB, hasMeleeA, hasMeleeB, time, dt } = ctx;
  ensureSteeringScratch(scratch, units.length);
  scratch.meleeSlots.fill(0, 0, units.length);
  kiteA.activeRetreatThisTick = false;
  kiteB.activeRetreatThisTick = false;
  const prevTriggeredA = kiteA.triggered;
  const prevTriggeredB = kiteB.triggered;
  const enemySnapForA: ChaseEnemyKiteSnapshot = {
    enabled: kiteB.enabled,
    prevTriggered: prevTriggeredB,
    capHit: kiteB.capHit,
    hasMeleeFront: hasMeleeB,
  };
  const enemySnapForB: ChaseEnemyKiteSnapshot = {
    enabled: kiteA.enabled,
    prevTriggered: prevTriggeredA,
    capHit: kiteA.capHit,
    hasMeleeFront: hasMeleeA,
  };

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive || u.targetId < 0 || u.targetId >= units.length) continue;
    const t = units[u.targetId]!;
    if (!t.alive) continue;
    if (!u.fighter.ranged) scratch.meleeSlots[t.id]!++;
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) {
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Dead;
      continue;
    }
    const enemies = u.side === 'a' ? enemiesB : enemiesA;
    const kite = u.side === 'a' ? kiteA : kiteB;
    const hasMeleeFront = u.side === 'a' ? hasMeleeA : hasMeleeB;

    // 活跃前摇期间原地完成挥击/拉弓（目标仍合法时绝不打断）
    if (u.windupEndAt !== null && u.windupTargetId >= 0 && u.windupTargetId < units.length) {
      const wt = units[u.windupTargetId]!;
      if (wt.alive) {
        const wd = edgeDistance(u, wt);
        const reachOk = u.fighter.ranged
          ? wd >= u.minRange - 1e-6 && wd <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY
          : wd <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY;
        if (reachOk) {
          u.targetId = wt.id;
          u.vx = 0;
          u.vy = 0;
          u.facing = Math.atan2(wt.y - u.y, wt.x - u.x);
          u.state = SIM2D_UNIT_STATE.Windup;
          continue;
        }
      }
      u.windupEndAt = null;
      u.windupTargetId = -1;
    }

    if (!u.fighter.ranged) {
      const target = selectMeleeTarget(u, enemies, scratch.meleeSlots);
      if (!target) {
        u.targetId = -1;
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
        continue;
      }
      u.targetId = target.id;
      const d = edgeDistance(u, target);
      const dx = target.x - u.x;
      const dy = target.y - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist > EPS) u.facing = Math.atan2(dy, dx);
      if (d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS) {
        u.vx = 0;
        u.vy = 0;
        u.stuckTime = 0;
        u.lastProgressDist = d;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
      } else if (u.speed > EPS && dist > EPS) {
        if (d < u.lastProgressDist - 0.02) {
          u.stuckTime = 0;
          u.lastProgressDist = d;
        } else {
          u.stuckTime += dt;
        }
        const [mx, my] = computeFlankDirection(u, dx / dist, dy / dist, units, grid, scratch.neighbors);
        u.vx = mx * u.speed;
        u.vy = my * u.speed;
        u.state = SIM2D_UNIT_STATE.Moving;
      } else {
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
      }
      continue;
    }

    // 远程单位索敌与 2D 拉扯
    const sel = selectRangedTarget(u, enemies, scratch.incomingDmg);
    const target = sel.target;
    if (!target) {
      u.targetId = -1;
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Idle;
      continue;
    }
    u.targetId = target.id;
    const d = edgeDistance(u, target);
    const dx = target.x - u.x;
    const dy = target.y - u.y;
    const dist = Math.hypot(dx, dy);
    if (dist > EPS) u.facing = Math.atan2(dy, dx);

    const canKite = kite.enabled && !hasMeleeFront && !kite.capHit && u.speed > EPS;
    const bothKiting = kiteA.enabled && kiteB.enabled && prevTriggeredA && prevTriggeredB && !kiteA.capHit && !kiteB.capHit && !hasMeleeA && !hasMeleeB;
    const nearest = sel.nearestEnemy;
    const inBlindZone = nearest !== null && sel.nearestDist < u.minRange - 1e-6;
    const inCooldownMoveWindow = u.hasAttackedBefore && time < u.nextAttackStartAt - dt * 0.5;
    const threatDist = nearest !== null ? computeRetreatThreatDist(u, nearest) : 0;
    const shouldRetreat =
      canKite && nearest !== null && (bothKiting || (inBlindZone && !sel.inAnnulus) || (inCooldownMoveWindow && sel.nearestDist <= threatDist + 1e-6));

    if (shouldRetreat && nearest) {
      if (!kite.triggered) {
        kite.triggered = true;
        ctx.onKiteStart(u.side);
      }
      kite.activeRetreatThisTick = true;
      const rx = u.x - nearest.x;
      const ry = u.y - nearest.y;
      const rDist = Math.hypot(rx, ry);
      const ux = rDist > EPS ? rx / rDist : -u.sideSign;
      const uy = rDist > EPS ? ry / rDist : 0;
      // 略偏主后撤轴，保持队列紧凑并平滑追踪累计后撤
      const bx = 0.7 * -u.sideSign + 0.3 * ux;
      const by = 0.3 * uy;
      const bn = Math.hypot(bx, by);
      const mx = bn > EPS ? bx / bn : -u.sideSign;
      const my = bn > EPS ? by / bn : 0;
      u.vx = mx * u.speed;
      u.vy = my * u.speed;
      u.facing = Math.atan2(my, mx);
      u.state = SIM2D_UNIT_STATE.Kiting;
      continue;
    }

    const fireStopDist = !canKite ? computeChaseFireStopDist(u, target, u.side === 'a' ? enemySnapForA : enemySnapForB, dt) : u.fighter.rng;
    if (sel.inAnnulus && d <= fireStopDist + 1e-6) {
      u.vx = 0;
      u.vy = 0;
      u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
    } else if (d > fireStopDist + 1e-6 && u.speed > EPS && dist > EPS) {
      u.vx = (dx / dist) * u.speed;
      u.vy = (dy / dist) * u.speed;
      u.state = SIM2D_UNIT_STATE.Moving;
    } else {
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Idle;
    }
  }
}

/** Phase 5：移动积分、拉扯累计上限追踪与 3 轮 Jacobi 同步碰撞分离（P2-4 含重合点镜像对称兜底法向） */
export function runPhase5MoveAndSeparate(
  units: readonly Sim2dRuntimeUnit[],
  grid: SpatialGrid,
  scratch: SteeringScratch,
  kiteA: KiteSideState,
  kiteB: KiteSideState,
  maxCollR: number,
  dt: number,
  time: number,
  onRetreatCap: (side: Sim2dSide) => void,
): void {
  ensureSteeringScratch(scratch, units.length);
  let sumStepA = 0;
  let sumStepB = 0;
  let aliveRangedA = 0;
  let aliveRangedB = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) continue;
    if (u.fighter.ranged) {
      if (u.side === 'a') aliveRangedA++;
      else aliveRangedB++;
    }
    const stepX = u.vx * dt;
    const stepY = u.vy * dt;
    if (!Number.isFinite(stepX) || !Number.isFinite(stepY)) continue;
    u.x += stepX;
    u.y += stepY;
    if (u.state === SIM2D_UNIT_STATE.Kiting) {
      const step = Math.hypot(stepX, stepY);
      if (u.side === 'a') sumStepA += step;
      else sumStepB += step;
    }
  }

  const avgStepA = aliveRangedA > 0 ? sumStepA / aliveRangedA : 0;
  const avgStepB = aliveRangedB > 0 ? sumStepB / aliveRangedB : 0;
  for (const [side, ks, step] of [
    ['a', kiteA, avgStepA],
    ['b', kiteB, avgStepB],
  ] as const) {
    if (step > EPS && !ks.capHit) {
      ks.retreated = Math.min(RETREAT_CAP, ks.retreated + step);
      if (ks.retreated >= RETREAT_CAP - EPS) {
        ks.retreated = RETREAT_CAP;
        ks.capHit = true;
        ks.capHitAt = time;
        onRetreatCap(side);
      }
    }
  }

  // 3 轮 Jacobi 同步碰撞分离（开启拉扯时按镜像不变序累加，消除长战局网格遍历 ULP 偏置）
  const mirrorOrderSep = kiteA.enabled || kiteB.enabled;
  for (let iter = 0; iter < 3; iter++) {
    grid.rebuild(units);
    scratch.dxAcc.fill(0, 0, units.length);
    scratch.dyAcc.fill(0, 0, units.length);
    for (let i = 0; i < units.length; i++) {
      const a = units[i]!;
      if (!a.alive) continue;
      grid.queryRadius(a.x, a.y, a.collisionRadius + maxCollR + 0.05, scratch.neighbors);
      if (mirrorOrderSep && scratch.neighbors.length > 1) {
        const nb = scratch.neighbors;
        for (let p = 1; p < nb.length; p++) {
          const curIdx = nb[p]!;
          const curU = units[curIdx]!;
          const curKey = (curU.side === a.side ? 0 : 0x1000000) + (curU.rowIndex << 16) + curU.slotInRow;
          let q = p - 1;
          while (q >= 0) {
            const prevU = units[nb[q]!]!;
            const prevKey = (prevU.side === a.side ? 0 : 0x1000000) + (prevU.rowIndex << 16) + prevU.slotInRow;
            if (prevKey <= curKey) break;
            nb[q + 1] = nb[q]!;
            q--;
          }
          nb[q + 1] = curIdx;
        }
      }
      for (let k = 0; k < scratch.neighbors.length; k++) {
        const j = scratch.neighbors[k]!;
        if (j === i) continue;
        const b = units[j]!;
        if (!b.alive) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minDist = a.collisionRadius + b.collisionRadius;
        const dist2 = dx * dx + dy * dy;
        if (dist2 >= minDist * minDist) continue;
        const dist = Math.sqrt(dist2);
        let nx: number;
        let ny: number;
        if (dist <= EPS) {
          // P2-4：严格镜像对称重合点兜底法向
          if (a.side !== b.side) [nx, ny] = [-a.sideSign, 0];
          else if (a.slotInRow !== b.slotInRow) [nx, ny] = [0, a.slotInRow < b.slotInRow ? -1 : 1];
          else [nx, ny] = [-a.sideSign, a.rowIndex < b.rowIndex ? -1 : 1];
        } else {
          [nx, ny] = [dx / dist, dy / dist];
        }
        const push = 0.5 * (minDist - dist) * 0.85;
        scratch.dxAcc[i]! += nx * push;
        scratch.dyAcc[i]! += ny * push;
      }
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (!u.alive) continue;
      const nx = u.x + scratch.dxAcc[i]!;
      const ny = u.y + scratch.dyAcc[i]!;
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        u.x = nx;
        u.y = ny;
      }
    }
  }
}
