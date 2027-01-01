/**
 * issue 2044：自 steering.ts 抽离的纯领域索敌与距离辅助模块（仅依赖 ./types，零循环引用）。
 * 通过数学精确下界剪枝与无闭包平手比较保持 <= 60 逐比特等价及 A<->B 严格镜像对称。
 */
import { SIM2D_BATTLE_ENV_PHYSICS } from './battleEnv';
import type { SpatialGrid } from './spatialGrid';
import { SIM2D_PHYSICS, type Sim2dRuntimeUnit } from './types';

const EPS = 1e-9;

/** 轮廓边到边距离 */
export function edgeDistance(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy) - a.outlineRadius - b.outlineRadius;
}

/** 近战战斗体边到边距离（issue 2023） */
export function combatEdgeDistance(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy) - a.combatRadius - b.combatRadius;
}

/** 远程最小射程守卫：minRange === 0 时永不因贴身负轮廓距停火（issue 2023） */
export function isAboveMinRange(minRange: number, d: number): boolean {
  return minRange <= EPS || d >= minRange - 1e-6;
}

/** 严格镜像对称平手比较器：(|y|, y, formationRowIndex, buildingIndex, slotInRow) */
export function compareMirrorTie(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const ay = Math.abs(a.y);
  const by = Math.abs(b.y);
  if (Math.abs(ay - by) > EPS) return ay - by;
  if (Math.abs(a.y - b.y) > EPS) return a.y - b.y;
  if (a.formationRowIndex !== b.formationRowIndex) return a.formationRowIndex - b.formationRowIndex;
  const ab = a.buildingIndex ?? -1;
  const bb = b.buildingIndex ?? -1;
  if (ab !== bb) return ab - bb;
  return a.slotInRow - b.slotInRow;
}

/** issue 2024：strict A<->B 镜像不变的同侧远程分火全序（就绪优先 -> 前排优先 -> compareMirrorTie）。 */
export function compareRangedFireOrder(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit, time: number): number {
  const aReady = time >= a.nextAttackStartAt - EPS ? 0 : 1;
  const bReady = time >= b.nextAttackStartAt - EPS ? 0 : 1;
  if (aReady !== bReady) return aReady - bReady;
  const aFront = -a.x * a.sideSign;
  const bFront = -b.x * b.sideSign;
  if (Math.abs(aFront - bFront) > EPS) return aFront - bFront;
  return compareMirrorTie(a, b);
}

/** issue 2791：strict A<->B 镜像不变的同侧近战索敌全序（前排优先 -> compareMirrorTie）。 */
export function compareMeleeOrder(a: Sim2dRuntimeUnit, b: Sim2dRuntimeUnit): number {
  const aFront = -a.x * a.sideSign;
  const bFront = -b.x * b.sideSign;
  if (Math.abs(aFront - bFront) > EPS) return aFront - bFront;
  return compareMirrorTie(a, b);
}

function isBetterMirror(cur: Sim2dRuntimeUnit | null, curScore: number, cand: Sim2dRuntimeUnit, score: number): boolean {
  return cur === null || score < curScore - EPS || (Math.abs(score - curScore) <= EPS && compareMirrorTie(cand, cur) < 0);
}

/** 近战目标选择（先评当前目标获极紧上界，再按 score >= d 精确下界剪枝） */
export function selectMeleeTarget(
  u: Sim2dRuntimeUnit,
  aliveEnemies: readonly Sim2dRuntimeUnit[],
  units: readonly Sim2dRuntimeUnit[],
  meleeSlots: Int32Array,
  maxEnemyCombatR: number,
): Sim2dRuntimeUnit | null {
  let best: Sim2dRuntimeUnit | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  const isReachMelee = u.fighter.rng >= 0.5;
  const rU = u.combatRadius;
  const denomR = Math.max(0.1, rU);
  const reachLim = u.fighter.rng + 0.5;
  const ux = u.x;
  const uy = u.y;

  let curTargetId = -1;
  if (u.targetId >= 0 && u.targetId < units.length) {
    const ct = units[u.targetId]!;
    if (ct.alive && ct.side !== u.side) {
      curTargetId = ct.id;
      const d = combatEdgeDistance(u, ct);
      const slots = meleeSlots[ct.id]!;
      let score = d;
      // issue 2791：已触达近战攻击窗且未卡死的当前目标豁免拥挤惩罚，绝不对候选新敌豁免
      const inTouchWindow = d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS && u.stuckTime < SIM2D_PHYSICS.STUCK_RETARGET_SEC;
      if (slots > 0 && !inTouchWindow) {
        const maxSlots = Math.max(3, Math.round((Math.PI * (ct.combatRadius + rU)) / denomR));
        const congFactor = isReachMelee && d <= reachLim ? SIM2D_PHYSICS.CONGESTION_WEIGHT * 0.35 : SIM2D_PHYSICS.CONGESTION_WEIGHT;
        score += (congFactor * slots) / maxSlots;
      }
      score += u.stuckTime >= SIM2D_PHYSICS.STUCK_RETARGET_SEC ? 3.0 : -0.25;
      best = ct;
      bestScore = score;
    }
  }

  for (let i = 0; i < aliveEnemies.length; i++) {
    const e = aliveEnemies[i]!;
    if (e.id === curTargetId) continue;
    const dx = e.x - ux;
    const dy = e.y - uy;
    const rE = e.combatRadius;
    if (best !== null) {
      const maxLim = bestScore + 2 * EPS + rU + maxEnemyCombatR;
      if (maxLim <= 0) continue;
      if (Math.abs(dx) > maxLim || Math.abs(dy) > maxLim) continue;
      const lim = bestScore + 2 * EPS + rU + rE;
      if (lim <= 0) continue;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > lim * lim) continue;
      const d = Math.sqrt(dist2) - rU - rE;
      const slots = meleeSlots[e.id]!;
      let score = d;
      if (slots > 0) {
        const maxSlots = Math.max(3, Math.round((Math.PI * (rE + rU)) / denomR));
        const congFactor = isReachMelee && d <= reachLim ? SIM2D_PHYSICS.CONGESTION_WEIGHT * 0.35 : SIM2D_PHYSICS.CONGESTION_WEIGHT;
        score += (congFactor * slots) / maxSlots;
      }
      if (score < bestScore - EPS || (Math.abs(score - bestScore) <= EPS && compareMirrorTie(e, best) < 0)) {
        best = e;
        bestScore = score;
      }
    } else {
      const d = Math.sqrt(dx * dx + dy * dy) - rU - rE;
      const slots = meleeSlots[e.id]!;
      let score = d;
      if (slots > 0) {
        const maxSlots = Math.max(3, Math.round((Math.PI * (rE + rU)) / denomR));
        const congFactor = isReachMelee && d <= reachLim ? SIM2D_PHYSICS.CONGESTION_WEIGHT * 0.35 : SIM2D_PHYSICS.CONGESTION_WEIGHT;
        score += (congFactor * slots) / maxSlots;
      }
      best = e;
      bestScore = score;
    }
  }
  return best;
}

/** 远程目标选择（无闭包分配 + +EPS 安全裕度精确下界剪枝） */
export function selectRangedTarget(
  u: Sim2dRuntimeUnit,
  aliveEnemies: readonly Sim2dRuntimeUnit[],
  incomingDmg: Float64Array,
  maxEnemyOutR: number,
): { target: Sim2dRuntimeUnit | null; inAnnulus: boolean; nearestEnemy: Sim2dRuntimeUnit | null; nearestDist: number } {
  let bestNonOverkill: Sim2dRuntimeUnit | null = null;
  let bestNonOverkillScore = Number.POSITIVE_INFINITY;
  let bestAnnulus: Sim2dRuntimeUnit | null = null;
  let bestAnnulusScore = Number.POSITIVE_INFINITY;
  let bestOutside: Sim2dRuntimeUnit | null = null;
  let bestOutsideDist = Number.POSITIVE_INFINITY;
  let nearestEnemy: Sim2dRuntimeUnit | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;

  const ux = u.x;
  const uy = u.y;
  const rU = u.outlineRadius;
  const rngLim = u.fighter.rng + 1e-6;
  const minRange = u.minRange;
  const targetId = u.targetId;

  for (let i = 0; i < aliveEnemies.length; i++) {
    const e = aliveEnemies[i]!;
    const dx = e.x - ux;
    const dy = e.y - uy;
    const rE = e.outlineRadius;
    const cutoff =
      bestAnnulus !== null
        ? Math.max(rngLim, nearestDist + EPS)
        : bestOutside !== null
          ? bestOutsideDist + EPS
          : Number.POSITIVE_INFINITY;
    if (Number.isFinite(cutoff)) {
      const maxLim = cutoff + rU + maxEnemyOutR + EPS;
      if (Math.abs(dx) > maxLim || Math.abs(dy) > maxLim) continue;
      const lim = cutoff + rU + rE + EPS;
      if (dx * dx + dy * dy > lim * lim) continue;
    }
    const d = Math.sqrt(dx * dx + dy * dy) - rU - rE;
    if (isBetterMirror(nearestEnemy, nearestDist, e, d)) {
      nearestEnemy = e;
      nearestDist = d;
    }
    if (isAboveMinRange(minRange, d) && d <= rngLim) {
      const inc = incomingDmg[e.id]!;
      const hpRatio = e.maxHp > EPS ? e.hp / e.maxHp : 1;
      const score = d + (e.id === targetId ? -0.35 : 0) + 2.2 * hpRatio;
      if (e.hp - inc * SIM2D_PHYSICS.SOFT_OVERKILL_FACTOR > EPS && isBetterMirror(bestNonOverkill, bestNonOverkillScore, e, score)) {
        bestNonOverkill = e;
        bestNonOverkillScore = score;
      }
      // issue 2024：满饱和回退按当前预占负载比打散溢出火力，单目标时仍必然选中
      const overflowScore = score + SIM2D_PHYSICS.OVERFLOW_LOAD_WEIGHT * (inc / Math.max(1, e.maxHp));
      if (isBetterMirror(bestAnnulus, bestAnnulusScore, e, overflowScore)) {
        bestAnnulus = e;
        bestAnnulusScore = overflowScore;
      }
    } else if (d > rngLim && isBetterMirror(bestOutside, bestOutsideDist, e, d)) {
      bestOutside = e;
      bestOutsideDist = d;
    }
  }
  const annulusPick = bestNonOverkill ?? bestAnnulus;
  if (annulusPick) return { target: annulusPick, inAnnulus: true, nearestEnemy, nearestDist };
  return { target: bestOutside ?? nearestEnemy, inAnnulus: false, nearestEnemy, nearestDist };
}

/** 绕翼避障方向（镜像对称切向选择，窄口贴壁折向中轴防假死锁） */
export function computeFlankDirection(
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
      if ((dx * dirX + dy * dirY) / dist > 0.55) {
        blocked = true;
        blockerY = f.y;
        break;
      }
    }
  }
  if (!blocked) return [dirX, dirY];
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
