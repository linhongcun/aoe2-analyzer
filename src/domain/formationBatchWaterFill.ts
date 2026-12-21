/**
 * 阵容推荐人口分配器的精确 BigInt 分段线性连续双界水漫与上限缩减原语。
 * 严格零外部依赖，仅由 formationBatchAlloc.ts 内部调用。
 */
import type { FormationBatchRole } from './formationBatchAlloc';

export const POP_SCALE = 1000;

export interface ParsedPopRow {
  readonly idx: number;
  readonly unitId: number;
  readonly role: FormationBatchRole;
  readonly isHero: boolean;
  readonly trainLimit?: number;
  readonly trainCount: number;
  readonly stepQty: number;
  readonly popPerUnitMilli: number;
  readonly stepPopMilli: number;
  readonly minSteps: number;
  readonly maxSteps: number;
  readonly minPopMilli: number;
  readonly maxPopMilli: number;
  readonly inputMinQty: number;
  readonly unitZh?: string;
}

export interface WaterItem {
  readonly r: ParsedPopRow;
  readonly weightBig: bigint;
}

export const ceilDivBig = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;
export const roundDivBig = (a: bigint, b: bigint): bigint => (2n * a + b) / (2n * b);

export function compareFrac(n1: bigint, d1: bigint, n2: bigint, d2: bigint): number {
  const lhs = n1 * d2;
  const rhs = n2 * d1;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

/** 精确分段线性连续双界求解，再按整步向下取整并由全部仍可增行补余。 */
export function waterFillSteps(items: readonly WaterItem[], poolMilli: number, steps: number[]): void {
  if (!items.length) return;
  const poolBig = BigInt(poolMilli);
  let allFiniteMax = true;
  let sumMax = 0n;
  for (const { r } of items) {
    if (Number.isFinite(r.maxPopMilli)) sumMax += BigInt(r.maxPopMilli);
    else allFiniteMax = false;
  }

  if (allFiniteMax && poolBig >= sumMax) {
    for (const { r } of items) steps[r.idx] = r.maxSteps;
    return;
  }
  if (items.length === 1) {
    const { r } = items[0]!;
    const capSteps = Math.floor(poolMilli / r.stepPopMilli);
    steps[r.idx] = Math.max(r.minSteps, Number.isFinite(r.maxSteps) ? Math.min(r.maxSteps, capSteps) : capSteps);
    return;
  }

  const targetPool = allFiniteMax && sumMax < poolBig ? sumMax : poolBig;
  const rawPts: { num: bigint; den: bigint }[] = [];
  let minWeight = items[0]!.weightBig;
  for (const { r, weightBig } of items) {
    if (weightBig < minWeight) minWeight = weightBig;
    rawPts.push({ num: BigInt(r.minPopMilli), den: weightBig });
    if (Number.isFinite(r.maxPopMilli)) rawPts.push({ num: BigInt(r.maxPopMilli), den: weightBig });
  }
  if (!allFiniteMax) rawPts.push({ num: ceilDivBig(targetPool, minWeight) + 1n, den: 1n });
  rawPts.sort((a, b) => compareFrac(a.num, a.den, b.num, b.den));
  const pts = [rawPts[0]!];
  for (let i = 1; i < rawPts.length; i += 1) {
    const prev = pts[pts.length - 1]!;
    if (compareFrac(prev.num, prev.den, rawPts[i]!.num, rawPts[i]!.den) !== 0) pts.push(rawPts[i]!);
  }

  const compareWaterSum = (lamNum: bigint, lamDen: bigint): number => {
    let sumScaled = 0n;
    for (const { r, weightBig } of items) {
      const val = lamNum * weightBig;
      const lo = BigInt(r.minPopMilli) * lamDen;
      if (val <= lo) sumScaled += lo;
      else if (Number.isFinite(r.maxPopMilli)) {
        const hi = BigInt(r.maxPopMilli) * lamDen;
        sumScaled += val >= hi ? hi : val;
      } else sumScaled += val;
    }
    const targetScaled = targetPool * lamDen;
    return sumScaled < targetScaled ? -1 : sumScaled > targetScaled ? 1 : 0;
  };

  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (compareWaterSum(pts[mid]!.num, pts[mid]!.den) <= 0) lo = mid;
    else hi = mid;
  }
  const pLo = pts[lo]!;
  const pHi = pts[lo + 1] ?? pLo;
  const exactAtLo = compareWaterSum(pLo.num, pLo.den) === 0;
  const minBoundary = exactAtLo ? pLo : pHi;

  const freeItems: WaterItem[] = [];
  const fixedMinItems: ParsedPopRow[] = [];
  let fixedPopBig = 0n;
  let freeWeightSum = 0n;
  for (const item of items) {
    const { r, weightBig } = item;
    const hitMin = compareFrac(BigInt(r.minPopMilli), weightBig, minBoundary.num, minBoundary.den) >= 0;
    const hitMax = Number.isFinite(r.maxPopMilli) && compareFrac(BigInt(r.maxPopMilli), weightBig, pLo.num, pLo.den) <= 0;
    if (hitMin) {
      steps[r.idx] = r.minSteps;
      fixedPopBig += BigInt(r.minPopMilli);
      fixedMinItems.push(r);
    } else if (hitMax) {
      steps[r.idx] = r.maxSteps;
      fixedPopBig += BigInt(r.maxPopMilli);
    } else {
      freeItems.push(item);
      freeWeightSum += weightBig;
    }
  }

  const remContinuousBig = targetPool - fixedPopBig;
  const candidates: { readonly r: ParsedPopRow; readonly rNum: bigint; readonly stDen: bigint }[] = [];
  let totalUsedBig = fixedPopBig;
  for (const { r, weightBig } of freeItems) {
    const num = remContinuousBig * weightBig;
    const stDen = freeWeightSum * BigInt(r.stepPopMilli);
    const floored = Number(num / stDen);
    steps[r.idx] = floored;
    totalUsedBig += BigInt(floored * r.stepPopMilli);
    candidates.push({ r, rNum: num % stDen, stDen });
  }
  for (const r of fixedMinItems) candidates.push({ r, rNum: 0n, stDen: 1n });

  let rem = Number(poolBig - totalUsedBig);
  candidates.sort((a, b) => {
    const cmp = compareFrac(b.rNum, b.stDen, a.rNum, a.stDen);
    return cmp !== 0 ? cmp : a.r.idx - b.r.idx;
  });
  let progressed = true;
  while (progressed && rem > 0) {
    progressed = false;
    for (const item of candidates) {
      if (steps[item.r.idx]! < item.r.maxSteps && item.r.stepPopMilli <= rem) {
        steps[item.r.idx] = steps[item.r.idx]! + 1;
        rem -= item.r.stepPopMilli;
        progressed = true;
      }
    }
  }
}

export function cappedTargetMilliFrac(
  role: FormationBatchRole,
  budgetMilli: number,
  r: ParsedPopRow,
): { readonly num: bigint; readonly den: bigint } {
  const budgetBig = BigInt(budgetMilli);
  const minPop = BigInt(r.minPopMilli);
  const maxPop = BigInt(r.maxPopMilli);
  let num: bigint;
  let den: bigint;
  if (role === 'siege-anchor-ranged') {
    const clamped = Math.max(1, Math.min(5, Number(roundDivBig(budgetBig, 15n * BigInt(POP_SCALE)))));
    num = BigInt(clamped) * BigInt(r.popPerUnitMilli);
    den = 1n;
  } else if (role === 'siege-anchor-push') {
    const clamped = Math.max(2, Math.min(6, Number(roundDivBig(budgetBig, 10n * BigInt(POP_SCALE)))));
    num = BigInt(clamped) * BigInt(r.popPerUnitMilli);
    den = 1n;
  } else if (role === 'siege-burst') {
    num = budgetBig * 10n;
    den = 100n;
  } else if (role === 'siege-field') {
    num = budgetBig * 20n;
    den = 100n;
  } else if (role === 'siege-shield') {
    num = budgetBig * 15n;
    den = 100n;
  } else if (role === 'aura-support') {
    num = budgetBig * 12n;
    den = 100n;
  } else {
    num = minPop;
    den = 1n;
  }
  if (num < minPop * den) {
    num = minPop;
    den = 1n;
  }
  if (num > maxPop * den) {
    num = maxPop;
    den = 1n;
  }
  return { num, den };
}

export function scaledIdealWeight(frac: { readonly num: bigint; readonly den: bigint }): bigint {
  const scaled = (frac.num * 100n) / frac.den;
  return scaled > 0n ? scaled : 1n;
}

export function reduceRoundedRows(
  rows: readonly ParsedPopRow[],
  steps: number[],
  hardCapMilli: number,
  idealByIdx: ReadonlyMap<number, { readonly num: bigint; readonly den: bigint }>,
): void {
  let current = rows.reduce((sum, r) => sum + steps[r.idx]! * r.stepPopMilli, 0);
  while (current > hardCapMilli) {
    let pick: { readonly r: ParsedPopRow; readonly overNum: bigint; readonly overDen: bigint } | null = null;
    for (const r of rows) {
      if (steps[r.idx]! <= r.minSteps) continue;
      const ideal = idealByIdx.get(r.idx)!;
      const overNum = BigInt(steps[r.idx]! * r.stepPopMilli) * ideal.den - ideal.num;
      const overDen = ideal.den;
      if (!pick) pick = { r, overNum, overDen };
      else {
        const cmp = compareFrac(overNum, overDen, pick.overNum, pick.overDen);
        if (cmp > 0 || (cmp === 0 && r.idx > pick.r.idx)) pick = { r, overNum, overDen };
      }
    }
    if (!pick) break;
    steps[pick.r.idx] = steps[pick.r.idx]! - 1;
    current -= pick.r.stepPopMilli;
  }
}
