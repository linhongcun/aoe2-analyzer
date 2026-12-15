/**
 * issue 2025：2D 引擎远程拉扯威胁距与非拉扯追射前摇安全停步距纯函数（零循环依赖、零 React/CORE 依赖）。
 */
import { activePassThrough, activeRangedSplash } from '../contactValidate';
import { SIM2D_PHYSICS, type Sim2dRuntimeUnit, type Sim2dSide } from './types';

const EPS = 1e-9;
const CHASE_WINDUP_PAD = 0.1;
const CHASE_MARGIN_CAP = 1.5;
const CHASE_MIN_RANGE_GUARD = 0.25;
const CHASE_UNGUIDED_MIN_STOP = 0.25;
const CHASE_UNGUIDED_SPEED_RATIO = 1.12;
const KITE_RANGED_THREAT_PAD = 1.0;
const KITE_MELEE_ROF_SLOW = 2.5;
const KITE_MELEE_ROF_FAST = 1.25;
const KITE_MELEE_CUSHION_SLOW = 2.0;
const KITE_MELEE_CUSHION_FAST = 1.5;
const KITE_SPEED_BLEND_SPAN = 0.25;

export interface ChaseEnemyKiteSnapshot {
  readonly enabled: boolean;
  readonly prevTriggered: boolean;
  readonly capHit: boolean;
  readonly hasMeleeFront: boolean;
}

/** 计算拉扯方触发冷却期后撤的物理威胁距离（单侧绝不超出自身射程） */
export function computeRetreatThreatDist(u: Sim2dRuntimeUnit, nearest: Sim2dRuntimeUnit): number {
  const reachBase = Math.max(u.minRange, nearest.fighter.rng);
  if (nearest.fighter.ranged) {
    return Math.min(u.fighter.rng, reachBase + nearest.speed * u.fighter.rof + KITE_RANGED_THREAT_PAD);
  }
  const speedRatio = nearest.speed > EPS ? u.speed / nearest.speed : 2.0;
  const fastBlend = Math.min(1, Math.max(0, (speedRatio - 1.0) / KITE_SPEED_BLEND_SPAN));
  const kRof = KITE_MELEE_ROF_SLOW - (KITE_MELEE_ROF_SLOW - KITE_MELEE_ROF_FAST) * fastBlend;
  const cushion = KITE_MELEE_CUSHION_SLOW - (KITE_MELEE_CUSHION_SLOW - KITE_MELEE_CUSHION_FAST) * fastBlend;
  return Math.min(u.fighter.rng, reachBase + nearest.speed * u.fighter.rof * kRof + cushion);
}

/** 计算非拉扯远程追射拉扯目标时的安全停步起手距离（零循环依赖、严守 minRange 与长射程未触发早退护栏） */
export function computeChaseFireStopDist(u: Sim2dRuntimeUnit, target: Sim2dRuntimeUnit, enemy: ChaseEnemyKiteSnapshot, dt: number): number {
  if (!(u.speed > EPS && target.speed > EPS && target.fighter.ranged && enemy.enabled && !enemy.capHit && !enemy.hasMeleeFront)) {
    return u.fighter.rng;
  }
  if (!enemy.prevTriggered && u.fighter.rng > target.fighter.rng + EPS) {
    return u.fighter.rng;
  }
  let margin = 0;
  if (u.attackDelay > EPS) {
    margin = Math.min(CHASE_MARGIN_CAP, Math.max(0, target.speed * (u.attackDelay + dt) - SIM2D_PHYSICS.WINDUP_LENIENCY + CHASE_WINDUP_PAD));
  }
  if (
    enemy.prevTriggered &&
    !u.hasGuidance &&
    u.minRange <= EPS &&
    u.fighter.rng <= target.fighter.rng + EPS &&
    u.speed > target.speed * CHASE_UNGUIDED_SPEED_RATIO &&
    !activeRangedSplash(u.fighter) &&
    !activePassThrough(u.fighter)
  ) {
    const hitMaxDist = ((target.outlineRadius + SIM2D_PHYSICS.PROJ_HIT_RADIUS) * u.projectileSpeed) / target.speed;
    const desiredStop = Math.max(CHASE_UNGUIDED_MIN_STOP, hitMaxDist - target.speed * u.attackDelay);
    margin = Math.max(margin, u.fighter.rng - desiredStop);
  }
  if (!(margin > EPS)) return u.fighter.rng;
  const minSafe = u.minRange > EPS ? Math.min(u.fighter.rng, u.minRange + Math.min(CHASE_MIN_RANGE_GUARD, Math.max(0, (u.fighter.rng - u.minRange) * 0.5))) : 0;
  return Math.max(minSafe, u.fighter.rng - margin);
}

/** 计算远程拉扯单位略偏主后撤轴的归一化后撤方向向量（保持队列紧凑并严格 A<->B 镜像对称） */
export function computeRetreatDirection(u: Sim2dRuntimeUnit, nearest: Sim2dRuntimeUnit): [number, number] {
  const rx = u.x - nearest.x;
  const ry = u.y - nearest.y;
  const rDist = Math.hypot(rx, ry);
  const ux = rDist > EPS ? rx / rDist : -u.sideSign;
  const uy = rDist > EPS ? ry / rDist : 0;
  const bx = 0.7 * -u.sideSign + 0.3 * ux;
  const by = 0.3 * uy;
  const bn = Math.hypot(bx, by);
  return bn > EPS ? [bx / bn, by / bn] : [-u.sideSign, 0];
}

/** 按镜像不变序内联插入排序邻域索引，消除长战局网格遍历 ULP 偏置 */
export function sortNeighborsMirrorOrder(nb: number[], units: readonly Sim2dRuntimeUnit[], selfSide: Sim2dSide): void {
  for (let p = 1; p < nb.length; p++) {
    const curIdx = nb[p]!;
    const curU = units[curIdx]!;
    const curKey = (curU.side === selfSide ? 0 : 0x1000000) + ((curU.formationRowIndex + 1) << 16) + curU.slotInRow;
    let q = p - 1;
    while (q >= 0) {
      const prevU = units[nb[q]!]!;
      const prevKey = (prevU.side === selfSide ? 0 : 0x1000000) + ((prevU.formationRowIndex + 1) << 16) + prevU.slotInRow;
      if (prevKey <= curKey) break;
      nb[q + 1] = nb[q]!;
      q--;
    }
    nb[q + 1] = curIdx;
  }
}
