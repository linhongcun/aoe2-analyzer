/**
 * issue 2015 / issue 2044：Phase 1 移动意图与绕翼 + Phase 5 位置积分与 3 轮 Jacobi 同步碰撞分离（索敌与距离辅助已抽离至 ./targeting）。
 */
import { RETREAT_CAP } from '../contactKite';
import { clampChokeY, SIM2D_BATTLE_ENV_PHYSICS } from './battleEnv';
import { findMeleeOpenerTarget, isMeleeOpenerReady, isMeleeOpenerWindowOk } from './combatRangedCharge';
import {
  computeChaseFireStopDist,
  computeRetreatDirection,
  computeRetreatThreatDist,
  sortNeighborsMirrorOrder,
  type ChaseEnemyKiteSnapshot,
} from './kitePolicy';
import type { SpatialGrid } from './spatialGrid';
import {
  combatEdgeDistance,
  compareMirrorTie,
  compareRangedFireOrder,
  edgeDistance,
  isAboveMinRange,
  selectMeleeTarget,
  selectRangedTarget,
} from './targeting';
import { SIM2D_PHYSICS, SIM2D_UNIT_STATE, type Sim2dRowSpecialConfig, type Sim2dRuntimeUnit, type Sim2dSide } from './types';

export { combatEdgeDistance, compareMirrorTie, edgeDistance, isAboveMinRange };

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
  combatRadii: Float64Array;
  neighbors: number[];
  aliveA: Sim2dRuntimeUnit[];
  aliveB: Sim2dRuntimeUnit[];
  rangedA: Sim2dRuntimeUnit[];
  rangedB: Sim2dRuntimeUnit[];
}

export function createSteeringScratch(cap: number): SteeringScratch {
  return {
    meleeSlots: new Int32Array(cap),
    incomingDmg: new Float64Array(cap),
    dxAcc: new Float64Array(cap),
    dyAcc: new Float64Array(cap),
    combatRadii: new Float64Array(cap),
    neighbors: [],
    aliveA: [],
    aliveB: [],
    rangedA: [],
    rangedB: [],
  };
}

export function ensureSteeringScratch(s: SteeringScratch, n: number): void {
  if (n <= s.meleeSlots.length) return;
  const cap = Math.max(n, s.meleeSlots.length * 2);
  s.meleeSlots = new Int32Array(cap);
  s.incomingDmg = new Float64Array(cap);
  s.dxAcc = new Float64Array(cap);
  s.dyAcc = new Float64Array(cap);
  s.combatRadii = new Float64Array(cap);
}

/** issue 2045 / issue 2046：含外放移速光环、吴剑士低血增速与白毦/掷石绳命中减速的当 tick 有效移速（格/秒） */
export function effectiveUnitSpeed(u: Sim2dRuntimeUnit): number {
  const base = u.speed + u.special.lowHpSpeedDelta;
  if (!(base > 0)) return 0;
  return Math.max(0.05, base * u.special.auraSpeedMult * u.special.slowSpeedMult);
}

function computeFlankDirection(
  u: Sim2dRuntimeUnit,
  dirX: number,
  dirY: number,
  units: readonly Sim2dRuntimeUnit[],
  grid: SpatialGrid,
  neighbors: number[],
  maxCombatR: number,
  chokeHalfWidth?: number,
): [number, number] {
  const queryR = Math.max(u.combatRadius * 3.0 + 0.3, (u.combatRadius + maxCombatR) * 1.45 + 0.05);
  grid.queryRadius(u.x, u.y, queryR, neighbors);
  let blocked = false;
  let blockerY = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const f = units[neighbors[i]!]!;
    if (f.id === u.id || !f.alive || f.side !== u.side) continue;
    const dx = f.x - u.x;
    const dy = f.y - u.y;
    const thresh = (u.combatRadius + f.combatRadius) * 1.45;
    const dist2 = dx * dx + dy * dy;
    if (dist2 > EPS * EPS && dist2 < thresh * thresh) {
      const dist = Math.sqrt(dist2);
      const dot = (dx * dirX + dy * dirY) / dist;
      if (dot > 0.55) {
        blocked = true;
        blockerY = f.y;
        break;
      }
    }
  }
  if (!blocked) return [dirX, dirY];
  // 镜像对称切向选择：开阔优先外侧绕翼；窄口贴壁带内折向中轴并加重轴向推进防假死锁
  const t1x = -dirY;
  const t1y = dirX;
  const t2x = dirY;
  const t2y = -dirX;
  let wantYSign = Math.abs(u.y) > 1e-6 ? (u.y > 0 ? 1 : -1) : u.y >= blockerY ? 1 : -1;
  let axialW = 0.35;
  let tangentW = 0.65;
  if (chokeHalfWidth !== undefined) {
    const maxY = Math.max(0, chokeHalfWidth - u.collisionRadius);
    const wallBand = Math.max(SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_WALL_BAND_MIN, u.combatRadius * SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_WALL_BAND_RADIUS_MULT);
    if (Math.abs(u.y) >= maxY - wallBand && Math.abs(u.y) > 1e-6) wantYSign = u.y > 0 ? -1 : 1;
    axialW = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_FLANK_AXIAL_WEIGHT;
    tangentW = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_FLANK_TANGENT_WEIGHT;
  }
  const useT1 = Math.abs(t1y) > EPS ? t1y * wantYSign >= 0 : t1x * u.sideSign >= 0;
  const tx = useT1 ? t1x : t2x;
  const ty = useT1 ? t1y : t2y;
  const bx = axialW * dirX + tangentW * tx;
  const by = axialW * dirY + tangentW * ty;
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
  maxCombatR: number;
  chokeHalfWidth?: number;
  rowSpecials?: {
    readonly a: readonly (Sim2dRowSpecialConfig | undefined)[];
    readonly b: readonly (Sim2dRowSpecialConfig | undefined)[];
  };
  time: number;
  dt: number;
  estimateRangedDamage: (u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit) => number;
  onKiteStart: (side: Sim2dSide) => void;
}

/** Phase 1：计算全员索敌与速度意图（含 issue 2024 三层远程预占与同侧镜像分火，零阵营顺序偏置） */
export function runPhase1Steering(ctx: Phase1Context): void {
  const { units, enemiesA, enemiesB, grid, scratch, kiteA, kiteB, hasMeleeA, hasMeleeB, maxCombatR, time, dt, estimateRangedDamage } = ctx;
  ensureSteeringScratch(scratch, units.length);
  scratch.meleeSlots.fill(0, 0, units.length);
  kiteA.activeRetreatThisTick = false;
  kiteB.activeRetreatThisTick = false;
  const prevTriggeredA = kiteA.triggered;
  const prevTriggeredB = kiteB.triggered;
  const enemySnapForA: ChaseEnemyKiteSnapshot = { enabled: kiteB.enabled, prevTriggered: prevTriggeredB, capHit: kiteB.capHit, hasMeleeFront: hasMeleeB };
  const enemySnapForB: ChaseEnemyKiteSnapshot = { enabled: kiteA.enabled, prevTriggered: prevTriggeredA, capHit: kiteA.capHit, hasMeleeFront: hasMeleeA };

  const aliveA = scratch.aliveA;
  const aliveB = scratch.aliveB;
  aliveA.length = 0;
  aliveB.length = 0;
  let maxCombatA = 0;
  let maxCombatB = 0;
  let maxOutA = 0;
  let maxOutB = 0;
  for (let i = 0; i < enemiesA.length; i++) {
    const u = enemiesA[i]!;
    if (!u.alive) continue;
    aliveA.push(u);
    if (u.combatRadius > maxCombatA) maxCombatA = u.combatRadius;
    if (u.outlineRadius > maxOutA) maxOutA = u.outlineRadius;
  }
  for (let i = 0; i < enemiesB.length; i++) {
    const u = enemiesB[i]!;
    if (!u.alive) continue;
    aliveB.push(u);
    if (u.combatRadius > maxCombatB) maxCombatB = u.combatRadius;
    if (u.outlineRadius > maxOutB) maxOutB = u.outlineRadius;
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive || u.targetId < 0 || u.targetId >= units.length) continue;
    const t = units[u.targetId]!;
    if (!t.alive) continue;
    if (!u.fighter.ranged) scratch.meleeSlots[t.id]!++;
  }

  const rangedA = scratch.rangedA;
  const rangedB = scratch.rangedB;
  rangedA.length = 0;
  rangedB.length = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) {
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Dead;
      continue;
    }

    // 活跃前摇期间原地完成挥击/拉弓（目标仍合法时绝不打断；issue 2046 放行近战先手远程充能前摇窗口）
    if (u.windupEndAt !== null) {
      const wt = u.windupTargetId >= 0 && u.windupTargetId < units.length ? units[u.windupTargetId] : undefined;
      if (wt && wt.alive) {
        let reachOk: boolean;
        if (u.windupIsRangedCharge) {
          const rcCfg = (u.side === 'a' ? ctx.rowSpecials?.a : ctx.rowSpecials?.b)?.[u.rowIndex]?.rangedCharge;
          reachOk = Boolean(rcCfg && u.special.rangedCharge >= 1 - 1e-6 && isMeleeOpenerWindowOk(u, wt, rcCfg, SIM2D_PHYSICS.WINDUP_LENIENCY));
        } else {
          const wd = u.fighter.ranged ? edgeDistance(u, wt) : combatEdgeDistance(u, wt);
          reachOk = u.fighter.ranged
            ? isAboveMinRange(u.minRange, wd) && wd <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY
            : wd <= u.fighter.rng + SIM2D_PHYSICS.WINDUP_LENIENCY;
        }
        if (reachOk) {
          u.targetId = wt.id;
          u.vx = 0;
          u.vy = 0;
          u.facing = Math.atan2(wt.y - u.y, wt.x - u.x);
          u.state = SIM2D_UNIT_STATE.Windup;
          if (u.fighter.ranged) {
            scratch.incomingDmg[wt.id]! += estimateRangedDamage(u, wt) * SIM2D_PHYSICS.WINDUP_INCOMING_WEIGHT;
          }
          continue;
        }
      }
      u.windupStartAt = null;
      u.windupEndAt = null;
      u.windupTargetId = -1;
      u.windupIsRangedCharge = false;
      u.nextAttackStartAt = Number.NEGATIVE_INFINITY;
    }

    if (!u.fighter.ranged) {
      const rcCfg = (u.side === 'a' ? ctx.rowSpecials?.a : ctx.rowSpecials?.b)?.[u.rowIndex]?.rangedCharge;
      if (isMeleeOpenerReady(u, rcCfg)) {
        const openerTarget = findMeleeOpenerTarget(u, u.side === 'a' ? aliveB : aliveA, rcCfg!);
        if (openerTarget) {
          u.targetId = openerTarget.id;
          u.vx = 0;
          u.vy = 0;
          u.stuckTime = 0;
          u.facing = Math.atan2(openerTarget.y - u.y, openerTarget.x - u.x);
          u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
          continue;
        }
      }
      const target =
        u.side === 'a'
          ? selectMeleeTarget(u, aliveB, units, scratch.meleeSlots, maxCombatB)
          : selectMeleeTarget(u, aliveA, units, scratch.meleeSlots, maxCombatA);
      if (!target) {
        u.targetId = -1;
        u.stuckTime = 0;
        u.lastProgressDist = Number.POSITIVE_INFINITY;
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
        continue;
      }
      // issue 2037：近战切换目标时复位卡死计时与进展基准，防止旧目标贴身残留触发乒乓震荡
      if (u.targetId !== target.id) {
        u.targetId = target.id;
        u.stuckTime = 0;
        u.lastProgressDist = Number.POSITIVE_INFINITY;
      }
      const d = combatEdgeDistance(u, target);
      const dx = target.x - u.x;
      const dy = target.y - u.y;
      const dist = Math.hypot(dx, dy);
      if (dist > EPS) u.facing = Math.atan2(dy, dx);
      const effSpeed = effectiveUnitSpeed(u);
      if (d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS) {
        u.vx = 0;
        u.vy = 0;
        u.stuckTime = 0;
        u.lastProgressDist = d;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
      } else if (effSpeed > EPS && dist > EPS) {
        if (d < u.lastProgressDist - 0.02) {
          u.stuckTime = 0;
          u.lastProgressDist = d;
        } else {
          u.stuckTime += dt;
        }
        const [mx, my] = computeFlankDirection(u, dx / dist, dy / dist, units, grid, scratch.neighbors, maxCombatR, ctx.chokeHalfWidth);
        u.vx = mx * effSpeed;
        u.vy = my * effSpeed;
        u.state = SIM2D_UNIT_STATE.Moving;
      } else {
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
      }
      continue;
    }

    if (u.side === 'a') rangedA.push(u);
    else rangedB.push(u);
  }

  // issue 2024：两侧远程单位各自独立按镜像全序分火，写入目标集合严格不相交
  for (const sideList of [rangedA, rangedB]) {
    if (sideList.length > 1) sideList.sort((a, b) => compareRangedFireOrder(a, b, time));
    for (let i = 0; i < sideList.length; i++) {
      const u = sideList[i]!;
      const enemies = u.side === 'a' ? aliveB : aliveA;
      const maxEnemyOutR = u.side === 'a' ? maxOutB : maxOutA;
      const kite = u.side === 'a' ? kiteA : kiteB;
      const hasMeleeFront = u.side === 'a' ? hasMeleeA : hasMeleeB;

      // 远程单位索敌与 2D 拉扯
      const sel = selectRangedTarget(u, enemies, scratch.incomingDmg, maxEnemyOutR);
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

      const effSpeed = effectiveUnitSpeed(u);
      const canKite = kite.enabled && !hasMeleeFront && !kite.capHit && effSpeed > EPS;
      const bothKiting = kiteA.enabled && kiteB.enabled && prevTriggeredA && prevTriggeredB && !kiteA.capHit && !kiteB.capHit && !hasMeleeA && !hasMeleeB;
      const nearest = sel.nearestEnemy;
      const inBlindZone = nearest !== null && u.minRange > EPS && sel.nearestDist < u.minRange - 1e-6;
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
        const [mx, my] = computeRetreatDirection(u, nearest);
        u.vx = mx * effSpeed;
        u.vy = my * effSpeed;
        u.facing = Math.atan2(my, mx);
        u.state = SIM2D_UNIT_STATE.Kiting;
        continue;
      }

      const fireStopDist = !canKite ? computeChaseFireStopDist(u, target, u.side === 'a' ? enemySnapForA : enemySnapForB, dt) : u.fighter.rng;
      if (sel.inAnnulus && d <= fireStopDist + 1e-6) {
        u.vx = 0;
        u.vy = 0;
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
        if (time >= u.nextAttackStartAt - EPS) {
          scratch.incomingDmg[target.id]! += estimateRangedDamage(u, target) * SIM2D_PHYSICS.SAME_TICK_RESERVE_WEIGHT;
        }
      } else if (d > fireStopDist + 1e-6 && effSpeed > EPS && dist > EPS) {
        u.vx = (dx / dist) * effSpeed;
        u.vy = (dy / dist) * effSpeed;
        u.state = SIM2D_UNIT_STATE.Moving;
      } else {
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
      }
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
  maxCombatR: number,
  dt: number,
  time: number,
  onRetreatCap: (side: Sim2dSide) => void,
  chokeHalfWidth?: number,
): void {
  ensureSteeringScratch(scratch, units.length);
  let sumStepA = 0;
  let sumStepB = 0;
  let aliveRangedA = 0;
  let aliveRangedB = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    scratch.combatRadii[i] = u.combatRadius;
    if (!u.alive) continue;
    if (u.fighter.ranged) {
      if (u.side === 'a') aliveRangedA++;
      else aliveRangedB++;
    }
    const stepX = u.vx * dt;
    const stepY = u.vy * dt;
    if (!Number.isFinite(stepX) || !Number.isFinite(stepY)) continue;
    const prevY = u.y;
    u.x += stepX;
    const nextY = chokeHalfWidth !== undefined ? clampChokeY(prevY + stepY, u.collisionRadius, chokeHalfWidth) : prevY + stepY;
    u.y = nextY;
    if (u.state === SIM2D_UNIT_STATE.Kiting) {
      const step = chokeHalfWidth !== undefined ? Math.hypot(stepX, nextY - prevY) : Math.hypot(stepX, stepY);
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

  // 3 轮 Jacobi 同步碰撞分离（issue 2044：先筛实际重叠再按镜像不变序排序累加，无重叠即早退）
  for (let iter = 0; iter < 3; iter++) {
    grid.rebuild(units);
    scratch.dxAcc.fill(0, 0, units.length);
    scratch.dyAcc.fill(0, 0, units.length);
    let anyOverlap = false;
    for (let i = 0; i < units.length; i++) {
      const a = units[i]!;
      if (!a.alive) continue;
      const nCount = grid.queryOverlaps(i, a.x, a.y, a.combatRadius, maxCombatR, scratch.combatRadii, scratch.neighbors);
      if (nCount === 0) continue;
      anyOverlap = true;
      if (nCount > 1) sortNeighborsMirrorOrder(scratch.neighbors, units, a.side);
      for (let k = 0; k < nCount; k++) {
        const j = scratch.neighbors[k]!;
        const b = units[j]!;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const minDist = a.combatRadius + b.combatRadius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        let nx: number;
        let ny: number;
        if (dist <= EPS) {
          // P2-4：严格镜像对称重合点兜底法向（窄口贴壁改为轴向跨行破平，防纯 Y 推墙死锁）
          if (a.side !== b.side) [nx, ny] = [-a.sideSign, 0];
          else if (chokeHalfWidth !== undefined && Math.abs(a.y) >= Math.max(0, chokeHalfWidth - Math.max(a.collisionRadius, b.collisionRadius)) - 1e-4) {
            const pushBack = a.slotInRow !== b.slotInRow ? a.slotInRow < b.slotInRow : a.rowIndex < b.rowIndex;
            [nx, ny] = [pushBack ? -a.sideSign : a.sideSign, 0];
          } else if (a.slotInRow !== b.slotInRow) [nx, ny] = [0, a.slotInRow < b.slotInRow ? -1 : 1];
          else [nx, ny] = [-a.sideSign, a.rowIndex < b.rowIndex ? -1 : 1];
        } else {
          [nx, ny] = [dx / dist, dy / dist];
        }
        const push = 0.5 * (minDist - dist) * 0.85;
        scratch.dxAcc[i]! += nx * push;
        scratch.dyAcc[i]! += ny * push;
      }
    }
    if (!anyOverlap) break;
    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (!u.alive) continue;
      const nx = u.x + scratch.dxAcc[i]!;
      const ny = u.y + scratch.dyAcc[i]!;
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        u.x = nx;
        u.y = chokeHalfWidth !== undefined ? clampChokeY(ny, u.collisionRadius, chokeHalfWidth) : ny;
      }
    }
  }
}
