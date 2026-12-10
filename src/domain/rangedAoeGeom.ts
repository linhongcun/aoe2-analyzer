/**
 * 单发主弹远程圆形溅射与直线穿透的一维几何估算与副伤结算纯函数。
 * 零 datEffects / JSON 依赖，供 contactValidate（及 mixedFight / Playwright Node 环境）与 rangedAoe 共享。
 */
import type { FighterPassThrough, FighterRangedSplash } from './duelFighter';

/** 远程圆形溅射单发最大副目标上限（防大半径投石车与扭绞机提前触顶）。 */
export const MAX_RANGED_SPLASH_EXTRA_TARGETS = 40;
/** 直线穿透单发有效纵深射线长度（格）。 */
export const PASS_THROUGH_RAY_DEPTH = 2.0;
/** 直线穿透单发最大副目标上限。 */
export const MAX_PASS_THROUGH_EXTRA_TARGETS = 6;
export const AOE_GEOM_EPS = 1e-6;
const DEFAULT_COLLISION_RADIUS = 0.25;
const EPS = 1e-9;

/** issue 2022：Genie 标准远程溅射 BlastAttackLevel（低 2 位 0/1/2 伤友军，高位标志如 bit 2=4 火焰弓免友伤），零 JSON 供 rangedAoe 与 sim2d/projectiles 共用。 */
export const isStandardRangedBlastLevel = (bal: number | undefined): boolean =>
  typeof bal === 'number' && Number.isInteger(bal) && (bal & 3) <= 2 && (bal & 0xfc) === 0;

export interface AoeVolleyRow {
  alive: number;
  unitHps: number[] | null;
  splashCursor: number;
  radiusX: number;
  radiusY: number;
}

const safeCollisionRadius = (r?: number): number => (typeof r === 'number' && Number.isFinite(r) && r > EPS ? r : DEFAULT_COLLISION_RADIUS);

/** 近似方阵纵深排数（与开阔平地近战阵型同源）。 */
export function formationRankDepth(count: number): number {
  return !Number.isFinite(count) || count <= 0 ? 0 : Math.ceil(Math.sqrt(Math.floor(count)));
}

/** 远程圆形溅射单发最大副目标上限：min(40, max(1, floor((π/8) * R^2 / (rx * ry) + 1e-6)))。 */
export function rangedSplashExtraTargetCap(radius: number, targetRadiusX?: number, targetRadiusY?: number): number {
  if (!Number.isFinite(radius) || radius <= EPS) return 0;
  const rx = safeCollisionRadius(targetRadiusX);
  const ry = safeCollisionRadius(targetRadiusY);
  return Math.min(MAX_RANGED_SPLASH_EXTRA_TARGETS, Math.max(1, Math.floor((Math.PI / 8) * ((radius * radius) / (rx * ry)) + AOE_GEOM_EPS)));
}

/** 单兵群战远程溅射单发估算波及副目标数（敌方 <= 1 严格为 0）。 */
export function estimateRangedSplashExtraTargets(
  radius: number,
  targetRadiusX: number | undefined,
  targetRadiusY: number | undefined,
  enemyCount: number,
): number {
  if (!Number.isFinite(enemyCount) || enemyCount <= 1) return 0;
  return Math.min(Math.floor(enemyCount) - 1, rangedSplashExtraTargetCap(radius, targetRadiusX, targetRadiusY));
}

/** 混编对战远程溅射单发估算波及副目标数峰值（空行数组或敌方总数 <= 1 严格为 0）。 */
export function estimateMixedRangedSplashExtraTargets(
  radius: number,
  enemyRows: readonly { rx?: number; ry?: number; count?: number }[],
  enemyTotal: number,
): number {
  if (!Number.isFinite(enemyTotal) || enemyTotal <= 1 || !enemyRows.length) return 0;
  let best = 0;
  for (const row of enemyRows) {
    const cap = rangedSplashExtraTargetCap(radius, row.rx, row.ry);
    if (cap > best) best = cap;
  }
  return Math.min(Math.floor(enemyTotal) - 1, best);
}

/** 直线穿透单发几何上限（沿 2.0 格纵深射线按排距 2*rx 估算，上限 6）。 */
export function passThroughExtraTargetCap(targetRadiusX?: number): number {
  const rx = safeCollisionRadius(targetRadiusX);
  return Math.min(MAX_PASS_THROUGH_EXTRA_TARGETS, Math.max(1, Math.floor(PASS_THROUGH_RAY_DEPTH / (2 * rx) + AOE_GEOM_EPS)));
}

/** 单兵群战直线穿透单发估算贯穿副目标数（敌方 <= 1 严格为 0）。 */
export function estimatePassThroughExtraTargets(targetRadiusX: number | undefined, enemyCount: number): number {
  if (!Number.isFinite(enemyCount) || enemyCount <= 1) return 0;
  const n = Math.floor(enemyCount);
  return Math.min(n - 1, Math.max(0, formationRankDepth(n) - 1), passThroughExtraTargetCap(targetRadiusX));
}

/** 混编对战直线穿透单发估算贯穿副目标数（统一传入含 count 的行列表保证与结果区/接触面同源）。 */
export function estimateMixedPassThroughExtraTargets(enemyRows: readonly { rx?: number; ry?: number; count?: number }[], enemyTotal: number): number {
  if (!Number.isFinite(enemyTotal) || enemyTotal <= 1 || !enemyRows.length) return 0;
  const total = Math.floor(enemyTotal);
  let maxCap = 0;
  let allHaveCount = true;
  let totalRanks = 0;
  for (const row of enemyRows) {
    const cap = passThroughExtraTargetCap(row.rx);
    if (cap > maxCap) maxCap = cap;
    if (typeof row.count === 'number' && Number.isFinite(row.count)) totalRanks += formationRankDepth(row.count);
    else allHaveCount = false;
  }
  return allHaveCount ? Math.min(total - 1, Math.max(0, totalRanks - 1), maxCap) : Math.min(total - 1, maxCap);
}

function applySpreadDamage(
  hps: number[],
  startOffset: number,
  available: number,
  cursor: number,
  take: number,
  windowBasis: number,
  count: number,
  secDmg: number,
): number {
  const windowSize = Math.min(available, Math.max(windowBasis, count * windowBasis));
  const start = cursor % windowSize;
  for (let j = 0; j < take; j++) hps[startOffset + ((start + j) % windowSize)]! -= secDmg;
  return (start + take) % windowSize;
}

/** 远程圆形溅射单发副伤结算：同排优先分散扣减 hps[1..]，余量顺延至 setback 差 <= radius 的存活后排。 */
export function applyRangedSplashSecondary<R extends AoeVolleyRow>(
  splash: FighterRangedSplash,
  primaryRow: R,
  targetRows: readonly R[],
  targetSetback: readonly number[],
  damageRow: readonly number[],
  to: number,
  count: number,
  hit: number,
  touchedBackRows: R[],
): void {
  const hps = primaryRow.unitHps;
  if (!hps) return;
  const primaryCap = rangedSplashExtraTargetCap(splash.radius, primaryRow.radiusX, primaryRow.radiusY);
  let remainingSlots = primaryCap;
  const sameRowOthers = hps.length - 1;
  if (remainingSlots > 0 && sameRowOthers > 0) {
    const take = Math.min(remainingSlots, sameRowOthers);
    const secDmg = splash.damage < 0 ? Math.abs(splash.damage) : hit * splash.damage;
    primaryRow.splashCursor = applySpreadDamage(hps, 1, sameRowOthers, primaryRow.splashCursor, take, primaryCap, count, secDmg);
    remainingSlots -= take;
  }
  if (remainingSlots > 0) {
    const primarySetback = targetSetback[to]!;
    for (let r = to + 1; r < targetRows.length && remainingSlots > 0; r++) {
      const backRow = targetRows[r]!;
      if (!backRow.alive || !backRow.unitHps?.length) continue;
      if (targetSetback[r]! - primarySetback > splash.radius + AOE_GEOM_EPS) break;
      const backHps = backRow.unitHps;
      const backCap = rangedSplashExtraTargetCap(splash.radius, backRow.radiusX, backRow.radiusY);
      const take = Math.min(remainingSlots, backCap, backHps.length);
      if (take <= 0) continue;
      const secDmg = splash.damage < 0 ? Math.abs(splash.damage) : damageRow[r]! * splash.damage;
      backRow.splashCursor = applySpreadDamage(backHps, 0, backHps.length, backRow.splashCursor, take, backCap, count, secDmg);
      remainingSlots -= take;
      if (!touchedBackRows.includes(backRow)) touchedBackRows.push(backRow);
    }
  }
}

/** 直线穿透单发副伤结算：沿 2.0 格纵深射线穿过主目标行并直接贯入紧邻存活后排，各行独立结甲不补足 1 伤。 */
export function applyPassThroughSecondary<R extends AoeVolleyRow>(
  pt: FighterPassThrough,
  primaryRow: R,
  targetRows: readonly R[],
  damageRow: readonly number[],
  to: number,
  count: number,
  hit: number,
  touchedBackRows: R[],
): void {
  const hps = primaryRow.unitHps;
  if (!hps) return;
  let remDepth = PASS_THROUGH_RAY_DEPTH;
  let remSlots = MAX_PASS_THROUGH_EXTRA_TARGETS;
  const sameOthers = hps.length - 1;
  if (sameOthers > 0) {
    const d0 = 2 * primaryRow.radiusX;
    const fit0 = Math.max(1, Math.floor(remDepth / d0 + AOE_GEOM_EPS));
    const take0 = Math.min(remSlots, fit0, Math.max(0, formationRankDepth(hps.length) - 1), sameOthers);
    if (take0 > 0) {
      primaryRow.splashCursor = applySpreadDamage(hps, 1, sameOthers, primaryRow.splashCursor, take0, take0, count, hit * pt.ratio);
      remSlots -= take0;
      remDepth = Math.max(0, remDepth - take0 * d0);
    }
  }
  for (let r = to + 1; r < targetRows.length && remSlots > 0; r++) {
    const backRow = targetRows[r]!;
    if (!backRow.alive || !backRow.unitHps?.length) continue;
    const backHps = backRow.unitHps;
    const dr = 2 * backRow.radiusX;
    const rawFit = Math.floor(remDepth / dr + AOE_GEOM_EPS);
    const fitR = remDepth === PASS_THROUGH_RAY_DEPTH ? Math.max(1, rawFit) : rawFit;
    if (fitR <= 0) break;
    const takeR = Math.min(remSlots, fitR, formationRankDepth(backHps.length), backHps.length);
    if (takeR <= 0) continue;
    backRow.splashCursor = applySpreadDamage(backHps, 0, backHps.length, backRow.splashCursor, takeR, takeR, count, damageRow[r]! * pt.ratio);
    remSlots -= takeR;
    remDepth = Math.max(0, remDepth - takeR * dr);
    if (!touchedBackRows.includes(backRow)) touchedBackRows.push(backRow);
  }
}
