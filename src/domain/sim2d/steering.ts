/**
 * issue 2015 / issue 2044：Phase 1 移动意图与绕翼 + Phase 5 位置积分与 3 轮 Jacobi 同步碰撞分离（索敌与距离辅助已抽离至 ./targeting）。
 */
import { RETREAT_CAP } from '../contactKite';
import { clampChokeY } from './battleEnv';
import { findMeleeOpenerTarget, isMeleeOpenerReady, isMeleeOpenerWindowOk } from './combatRangedCharge';
import {
  computeChaseFireStopDist,
  computeRetreatDirection,
  computeRetreatThreatDist,
  sortNeighborsMirrorOrder,
  type ChaseEnemyKiteSnapshot,
} from './kitePolicy';
import { computeRangedBuildingDetour } from './rangedBuildingDetour';
import type { SpatialGrid } from './spatialGrid';
import { unitSpecialConfig, type Sim2dSpecialLookup } from './specialMechs/unitSpecial';
import {
  combatEdgeDistance,
  compareMeleeOrder,
  compareMirrorTie,
  compareRangedFireOrder,
  computeFlankDirection,
  edgeDistance,
  isAboveMinRange,
  selectMeleeTarget,
  selectRangedTarget,
} from './targeting';
import { SIM2D_PHYSICS, SIM2D_UNIT_STATE, type Sim2dRuntimeUnit, type Sim2dSide } from './types';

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
  meleeA: Sim2dRuntimeUnit[];
  meleeB: Sim2dRuntimeUnit[];
  rangedA: Sim2dRuntimeUnit[];
  rangedB: Sim2dRuntimeUnit[];
  aliveBuildings: Sim2dRuntimeUnit[];
  detourDir: [number, number];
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
    meleeA: [],
    meleeB: [],
    rangedA: [],
    rangedB: [],
    aliveBuildings: [],
    detourDir: [0, 0],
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
  specialLookup?: Sim2dSpecialLookup;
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

  const meleeA = scratch.meleeA;
  const meleeB = scratch.meleeB;
  const rangedA = scratch.rangedA;
  const rangedB = scratch.rangedB;
  const aliveBuildings = scratch.aliveBuildings;
  meleeA.length = 0;
  meleeB.length = 0;
  rangedA.length = 0;
  rangedB.length = 0;
  aliveBuildings.length = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (!u.alive) {
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Dead;
      continue;
    }
    if (u.entityKind === 'building') aliveBuildings.push(u);

    // issue 2726：逐发连射期间锁步，保留后续被动碰撞分离但禁止选敌、后撤与新前摇。
    if (u.activeBurst != null) {
      if (!u.fighter.ranged) {
        const btId = u.activeBurst.targetId >= 0 ? u.activeBurst.targetId : u.targetId;
        if (btId >= 0 && btId < units.length) {
          const bt = units[btId]!;
          if (bt.alive && bt.side !== u.side) scratch.meleeSlots[bt.id]!++;
        }
      }
      u.vx = 0;
      u.vy = 0;
      u.state = SIM2D_UNIT_STATE.Attacking;
      continue;
    }

    // 活跃前摇期间原地完成挥击/拉弓（目标仍合法时绝不打断；issue 2046 放行近战先手远程充能前摇窗口）
    if (u.windupEndAt !== null) {
      const wt = u.windupTargetId >= 0 && u.windupTargetId < units.length ? units[u.windupTargetId] : undefined;
      if (wt && wt.alive) {
        let reachOk: boolean;
        if (u.windupIsRangedCharge) {
          const rcCfg = ctx.specialLookup ? unitSpecialConfig(ctx.specialLookup, u)?.rangedCharge : undefined;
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
          } else if (!u.windupIsRangedCharge && wt.side !== u.side) {
            scratch.meleeSlots[wt.id]!++;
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

    if (u.entityKind === 'building') {
      if (!u.canFire) {
        u.targetId = -1;
        u.vx = 0;
        u.vy = 0;
        u.state = SIM2D_UNIT_STATE.Idle;
        continue;
      }
      if (u.side === 'a') rangedA.push(u);
      else rangedB.push(u);
      continue;
    }

    if (!u.fighter.ranged) {
      const rcCfg = ctx.specialLookup ? unitSpecialConfig(ctx.specialLookup, u)?.rangedCharge : undefined;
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
      if (u.side === 'a') meleeA.push(u);
      else meleeB.push(u);
      continue;
    }

    if (u.side === 'a') rangedA.push(u);
    else rangedB.push(u);
  }

  // issue 2791：两侧自由近战单位独立按镜像全序排序，Gauss-Seidel 边选敌边预占敌方槽位
  for (const sideList of [meleeA, meleeB]) {
    if (sideList.length > 1) sideList.sort(compareMeleeOrder);
    for (let i = 0; i < sideList.length; i++) {
      const u = sideList[i]!;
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
      scratch.meleeSlots[target.id]!++;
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
    }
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

      const sel = selectRangedTarget(u, enemies, scratch.incomingDmg, maxEnemyOutR);
      const target = sel.target;
      if (u.entityKind === 'building') {
        u.vx = 0;
        u.vy = 0;
        if (!target || !sel.inAnnulus) {
          u.targetId = -1;
          u.state = SIM2D_UNIT_STATE.Idle;
          continue;
        }
        u.targetId = target.id;
        const bdx = target.x - u.x;
        const bdy = target.y - u.y;
        if (Math.hypot(bdx, bdy) > EPS) u.facing = Math.atan2(bdy, bdx);
        u.state = time <= u.attackFlashUntil ? SIM2D_UNIT_STATE.Attacking : SIM2D_UNIT_STATE.Idle;
        if (time >= u.nextAttackStartAt - EPS) {
          scratch.incomingDmg[target.id]! += estimateRangedDamage(u, target) * SIM2D_PHYSICS.SAME_TICK_RESERVE_WEIGHT;
        }
        continue;
      }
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
        const rawDirX = dx / dist;
        const rawDirY = dy / dist;
        let mx = rawDirX;
        let my = rawDirY;
        if (aliveBuildings.length > 0) {
          const detour = computeRangedBuildingDetour(u, target, rawDirX, rawDirY, d, fireStopDist, aliveBuildings, ctx.chokeHalfWidth, scratch.detourDir);
          mx = detour[0];
          my = detour[1];
        }
        u.vx = mx * effSpeed;
        u.vy = my * effSpeed;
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
    if (!u.alive || u.entityKind === 'building') continue;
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
      if (!a.alive || a.entityKind === 'building') continue;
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
          if (b.entityKind === 'building' || a.side !== b.side) [nx, ny] = [-a.sideSign, 0];
          else if (chokeHalfWidth !== undefined && Math.abs(a.y) >= Math.max(0, chokeHalfWidth - Math.max(a.collisionRadius, b.collisionRadius)) - 1e-4) {
            const pushBack = a.slotInRow !== b.slotInRow ? a.slotInRow < b.slotInRow : a.formationRowIndex < b.formationRowIndex;
            [nx, ny] = [pushBack ? -a.sideSign : a.sideSign, 0];
          } else if (a.slotInRow !== b.slotInRow) [nx, ny] = [0, a.slotInRow < b.slotInRow ? -1 : 1];
          else [nx, ny] = [-a.sideSign, a.formationRowIndex < b.formationRowIndex ? -1 : 1];
        } else {
          [nx, ny] = [dx / dist, dy / dist];
        }
        const push = (b.entityKind === 'building' ? 1.0 : 0.5) * (minDist - dist) * 0.85;
        scratch.dxAcc[i]! += nx * push;
        scratch.dyAcc[i]! += ny * push;
      }
    }
    if (!anyOverlap) break;
    for (let i = 0; i < units.length; i++) {
      const u = units[i]!;
      if (!u.alive || u.entityKind === 'building') continue;
      const nx = u.x + scratch.dxAcc[i]!;
      const ny = u.y + scratch.dyAcc[i]!;
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        u.x = nx;
        u.y = chokeHalfWidth !== undefined ? clampChokeY(ny, u.collisionRadius, chokeHalfWidth) : ny;
      }
    }
  }
}
