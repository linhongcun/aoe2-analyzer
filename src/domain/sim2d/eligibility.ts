/**
 * issue 2015：2D 仿真准入校验与自动降级单一事实源（对齐 contactValidate.ts + P2-4 补全）。
 */
import type { Fighter } from '../duelFighter';
import { SIM2D_MAX_PER_SIDE, SIM2D_PHYSICS, type Sim2dFallback, type Sim2dInput, type Sim2dRowInput, type Sim2dSide } from './types';

const EPS = 1e-9;

export function effectiveCollisionRadius(f: Pick<Fighter, 'contact'>): number {
  const rx = f.contact?.radiusX ?? 0.2;
  const ry = f.contact?.radiusY ?? rx;
  return Math.sqrt(Math.max(EPS, rx) * Math.max(EPS, ry));
}

export function effectiveOutlineRadius(f: Pick<Fighter, 'contact'>): number {
  const ox = f.contact?.outlineRadiusX;
  const oy = f.contact?.outlineRadiusY;
  if (typeof ox === 'number' && typeof oy === 'number' && Number.isFinite(ox) && Number.isFinite(oy) && ox > 0 && oy > 0) {
    return Math.sqrt(ox * oy);
  }
  return effectiveCollisionRadius(f);
}

/** 凸悬挑统一近战战斗体半径（issue 2023）：rColl <= combatR <= max(rColl, rOut) */
export function computeCombatRadius(collisionRadius: number, outlineRadius: number): number {
  const overhang = Math.max(0, outlineRadius - collisionRadius);
  const w = Math.min(1, overhang / SIM2D_PHYSICS.COMBAT_RADIUS_OVERHANG_REF);
  return collisionRadius + w * overhang;
}

export function effectiveCombatRadius(f: Pick<Fighter, 'contact'>): number {
  return computeCombatRadius(effectiveCollisionRadius(f), effectiveOutlineRadius(f));
}

function rowEffectiveOpenRange(row: Sim2dRowInput): number {
  const opener = row.special?.rangedCharge?.mode === 'melee-opener' ? row.special.rangedCharge.range : 0;
  return Math.max(row.fighter.rng, opener);
}

/** 开局前后阵型前沿间距（对齐现网 1 + maxRng，issue 2046 纳入近战先手远程充能射程） */
export function computeInitialGap(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[]): number {
  let maxRng = 0;
  for (const row of a) maxRng = Math.max(maxRng, rowEffectiveOpenRange(row));
  for (const row of b) maxRng = Math.max(maxRng, rowEffectiveOpenRange(row));
  return 1 + maxRng;
}

function sideLabel(side: Sim2dSide): string {
  return side === 'a' ? 'A ' : 'B ';
}

function checkRowFighter(side: Sim2dSide, row: Sim2dRowInput): Sim2dFallback | null {
  const f = row.fighter;
  const label = sideLabel(side);
  if (
    f.canAttack === false ||
    f.contact?.repeatableAttack === false ||
    !Number.isFinite(f.rof) ||
    f.rof <= 0 ||
    !Object.values(f.attack).some((n) => Number.isFinite(n) && n > 0)
  ) {
    return {
      status: 'fallback',
      reason: 'non-repeatable-attack',
      message: `${label}方「${f.name}」无常规可重复普通攻击，已回落解析/静态口径`,
      side,
      unitName: f.name,
    };
  }
  if (!f.contact) {
    return {
      status: 'fallback',
      reason: 'missing-collision',
      message: `${label}方「${f.name}」缺少有效碰撞尺寸，已回落解析引擎`,
      side,
      unitName: f.name,
    };
  }
  const { radiusX, radiusY, speed, minRange, firstHitDelay, attackDelaySeconds, projectileSpeed } = f.contact;
  if (radiusX === undefined || radiusY === undefined || !(radiusX > 0 && radiusY > 0) || !Number.isFinite(8 * radiusX) || !Number.isFinite(30 * radiusY)) {
    return {
      status: 'fallback',
      reason: 'missing-collision',
      message: `${label}方「${f.name}」缺少有效碰撞尺寸，已回落解析引擎`,
      side,
      unitName: f.name,
    };
  }
  const nums = [f.hp, f.rof, f.acc, f.rng, speed, minRange, firstHitDelay, ...Object.values(f.attack), ...Object.values(f.armor)];
  if (
    !nums.every(Number.isFinite) ||
    f.hp <= EPS ||
    f.acc < 0 ||
    f.acc > 1 ||
    f.rng < 0 ||
    minRange < 0 ||
    minRange > f.rng ||
    firstHitDelay < 0 ||
    speed < 0
  ) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」战斗属性无效`,
      side,
      unitName: f.name,
    };
  }
  if (attackDelaySeconds !== undefined && (!Number.isFinite(attackDelaySeconds) || attackDelaySeconds < 0)) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」攻击前摇数值无效`,
      side,
      unitName: f.name,
    };
  }
  if (projectileSpeed !== undefined && (!Number.isFinite(projectileSpeed) || projectileSpeed <= 0)) {
    return {
      status: 'fallback',
      reason: 'invalid-stats',
      message: `${label}方「${f.name}」弹道速度数值无效`,
      side,
      unitName: f.name,
    };
  }
  if (f.trample !== undefined && (!Number.isFinite(f.trample.radius) || f.trample.radius < 0 || !Number.isFinite(f.trample.damage))) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」践踏参数无效`, side, unitName: f.name };
  }
  if (f.rangedSplash !== undefined && (!Number.isFinite(f.rangedSplash.radius) || f.rangedSplash.radius < 0 || !Number.isFinite(f.rangedSplash.damage))) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」溅射参数无效`, side, unitName: f.name };
  }
  if (f.passThrough !== undefined && (!Number.isFinite(f.passThrough.ratio) || f.passThrough.ratio < 0)) {
    return { status: 'fallback', reason: 'invalid-stats', message: `${label}方「${f.name}」穿透参数无效`, side, unitName: f.name };
  }
  return null;
}

/** 唯一 2D 准入与自动降级判定入口；返回 null 表示通过校验 */
export function checkSim2dEligibility(input: Pick<Sim2dInput, 'a' | 'b'>): Sim2dFallback | null {
  for (const [side, rows] of [
    ['a', input.a],
    ['b', input.b],
  ] as const) {
    const label = sideLabel(side);
    if (!rows.length || rows.length > 3) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方须有 1–3 行单位`, side };
    }
    const seen = new Set<number>();
    let totalCount = 0;
    let totalHp = 0;
    for (const row of rows) {
      if (!Number.isSafeInteger(row.uid) || row.uid <= 0 || !Number.isSafeInteger(row.count) || row.count < 1) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方单位 ID 或数量无效`, side };
      }
      if (seen.has(row.uid)) {
        return { status: 'fallback', reason: 'invalid-stats', message: `${label}方存在重复单位行`, side };
      }
      seen.add(row.uid);
      totalCount += row.count;
      totalHp += row.count * row.fighter.hp;
    }
    if (totalCount > SIM2D_MAX_PER_SIDE) {
      return {
        status: 'fallback',
        reason: 'over-unit-cap',
        message: `${label}方总数超过 2D 逐单位仿真单侧上限（${SIM2D_MAX_PER_SIDE} 个），已回落快速解析引擎`,
        side,
        limit: SIM2D_MAX_PER_SIDE,
      };
    }
    for (const row of rows) {
      const err = checkRowFighter(side, row);
      if (err) return err;
    }
    if (!Number.isFinite(totalHp)) {
      return { status: 'fallback', reason: 'invalid-stats', message: `${label}方总生命超出数值范围`, side };
    }
  }
  // P2-4：双方全部行均满足 speed <= 0 且初始前沿间距大于双方所有行 rng
  const allRows = [...input.a, ...input.b];
  const allZeroSpeed = allRows.every((r) => (r.fighter.contact?.speed ?? 0) <= EPS);
  if (allZeroSpeed) {
    const gap = computeInitialGap(input.a, input.b);
    const maxRng = allRows.reduce((m, r) => Math.max(m, r.fighter.rng), 0);
    if (gap > maxRng + EPS) {
      return {
        status: 'fallback',
        reason: 'zero-speed-unreachable',
        message: '双方均无法移动进入射程',
      };
    }
  }
  return null;
}
