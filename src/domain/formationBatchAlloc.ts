/**
 * 阵容推荐同兵量整数分配、职责固定配比、受限让位池、千分比占比与生产队列草稿校验。
 * 严格零外部依赖，可供 UI 与动态分包层共同安全静态导入，不引入 CORE。
 */

export const FORMATION_BATCH_DEFAULT_TOTAL = 30;
export const FORMATION_BATCH_MAX_TOTAL = 200;
export const FORMATION_DUEL_SIM2D_ENTITY_CAP = 120;
export const FORMATION_PRODUCTION_ROW_LIMIT = 12;
export const FORMATION_PRODUCTION_BUILDING_MAX = 100;

export type ImperialGoldTierId = 'high' | 'balanced' | 'low';
export type FormationBatchRole = 'field' | 'field-heavy' | 'siege-field' | 'siege-burst' | 'siege-anchor-ranged' | 'siege-anchor-push';

export interface FormationBatchRowConstraint {
  readonly unitId: number;
  /** 最低必留人数，正整数，默认 1（若上游规则更严则取其值）。 */
  readonly minQty: number;
  /** 仅当该行具备上游独立小队依据且被玩家锁定时有值，须满足 lockedQty >= minQty。 */
  readonly lockedQty?: number;
  /** 上游限定可让位行（缺省表示所有其余未锁定可调行均可让位；设置时必须为非空可调行子集）。 */
  readonly allowedDonorIds?: readonly number[];
  readonly unitZh?: string;
  /** 可选单行职责覆盖；缺省按 route.batchRoleOverrides，再按全局兵种职责表。 */
  readonly role?: FormationBatchRole;
}

export interface FormationAllocationSuccess {
  readonly ok: true;
  readonly total: number;
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly qtys: readonly number[];
  readonly adjustableIndices: readonly number[];
  readonly lockedIndices: readonly number[];
}

export interface FormationAllocationFailure {
  readonly ok: false;
  readonly code:
    | 'invalid-rows'
    | 'invalid-lock'
    | 'invalid-donor-pool'
    | 'invalid-total-format'
    | 'below-min'
    | 'above-max'
    | 'all-locked-with-remainder'
    | 'locked-exceeds-cap'
    | 'donor-cap-exceeded';
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly message: string;
  readonly suggestedTotal?: number;
  readonly donorUnitIds?: readonly number[];
  readonly donorMaxGive?: number;
}

export type FormationAllocationResult = FormationAllocationSuccess | FormationAllocationFailure;

const MELEE_ELEPHANT_IDS = new Set([1132, 1134, 239, 558]);
const SIEGE_FIELD_IDS = new Set([279, 542]);
const SIEGE_BURST_IDS = new Set([280, 588, 1904, 1907]);
const SIEGE_ANCHOR_RANGED_IDS = new Set([331, 36, 1709, 1942]);
const SIEGE_ANCHOR_PUSH_IDS = new Set([548, 1923]);

export const DEFAULT_BATCH_ROLE_BY_UNIT_ID: Readonly<Record<number, FormationBatchRole>> = Object.freeze({
  ...Object.fromEntries([...MELEE_ELEPHANT_IDS].map((unitId) => [unitId, 'field-heavy' as const])),
  ...Object.fromEntries([...SIEGE_FIELD_IDS].map((unitId) => [unitId, 'siege-field' as const])),
  ...Object.fromEntries([...SIEGE_BURST_IDS].map((unitId) => [unitId, 'siege-burst' as const])),
  ...Object.fromEntries([...SIEGE_ANCHOR_RANGED_IDS].map((unitId) => [unitId, 'siege-anchor-ranged' as const])),
  ...Object.fromEntries([...SIEGE_ANCHOR_PUSH_IDS].map((unitId) => [unitId, 'siege-anchor-push' as const])),
});

export function defaultFormationBatchRole(unitId: number): FormationBatchRole {
  return DEFAULT_BATCH_ROLE_BY_UNIT_ID[unitId] ?? 'field';
}

export function resolveFormationBatchRole(unitId: number, overrides?: Readonly<Record<string, FormationBatchRole>>): FormationBatchRole {
  return overrides?.[String(unitId)] ?? defaultFormationBatchRole(unitId);
}

function batchRole(row: FormationBatchRowConstraint, overrides?: Readonly<Record<string, FormationBatchRole>>): FormationBatchRole {
  return row.role ?? overrides?.[String(row.unitId)] ?? defaultFormationBatchRole(row.unitId);
}

function compareFrac(n1: bigint, d1: bigint, n2: bigint, d2: bigint): number {
  const lhs = n1 * d2;
  const rhs = n2 * d1;
  return lhs < rhs ? -1 : lhs > rhs ? 1 : 0;
}

function compareWaterSumToBudget(
  lamNum: bigint,
  lamDen: bigint,
  budgetBig: bigint,
  weightsBig: readonly bigint[],
  minsBig: readonly bigint[],
  maxsBig: readonly bigint[],
): number {
  let sumScaled = 0n;
  for (let i = 0; i < weightsBig.length; i += 1) {
    const val = lamNum * weightsBig[i]!;
    const lo = minsBig[i]! * lamDen;
    const hi = maxsBig[i]! * lamDen;
    if (val <= lo) sumScaled += lo;
    else if (val >= hi) sumScaled += hi;
    else sumScaled += val;
  }
  const target = budgetBig * lamDen;
  return sumScaled < target ? -1 : sumScaled > target ? 1 : 0;
}

/** 精确有理数分段线性水漫 + 双界 Hamilton 最大余数法；输入权重须为严格正整数。 */
export function hamiltonBoundedExact(budget: number, weights: readonly number[], mins: readonly number[], maxs: readonly number[]): number[] {
  const m = weights.length;
  const minSum = mins.reduce((sum, value) => sum + value, 0);
  const maxSum = maxs.reduce((sum, value) => sum + value, 0);
  if (budget <= minSum) return [...mins];
  if (budget >= maxSum) return [...maxs];

  const budgetBig = BigInt(budget);
  const weightsBig = weights.map((value) => BigInt(value));
  const minsBig = mins.map((value) => BigInt(value));
  const maxsBig = maxs.map((value) => BigInt(value));

  const rawPts: { num: bigint; den: bigint }[] = [];
  for (let i = 0; i < m; i += 1) {
    rawPts.push({ num: minsBig[i]!, den: weightsBig[i]! });
    rawPts.push({ num: maxsBig[i]!, den: weightsBig[i]! });
  }
  rawPts.sort((a, b) => compareFrac(a.num, a.den, b.num, b.den));
  const pts = [rawPts[0]!];
  for (let i = 1; i < rawPts.length; i += 1) {
    const prev = pts[pts.length - 1]!;
    if (compareFrac(prev.num, prev.den, rawPts[i]!.num, rawPts[i]!.den) !== 0) pts.push(rawPts[i]!);
  }

  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    const cmp = compareWaterSumToBudget(pts[mid]!.num, pts[mid]!.den, budgetBig, weightsBig, minsBig, maxsBig);
    if (cmp <= 0) lo = mid;
    else hi = mid;
  }

  const pLo = pts[lo]!;
  const pHi = pts[lo + 1]!;
  const exactAtLo = compareWaterSumToBudget(pLo.num, pLo.den, budgetBig, weightsBig, minsBig, maxsBig) === 0;
  const out = new Array<number>(m).fill(0);
  const free: number[] = [];
  let rem = budget;
  let freeWSum = 0;

  for (let i = 0; i < m; i += 1) {
    const boundary = exactAtLo ? pLo : pHi;
    const hitMin = compareFrac(minsBig[i]!, weightsBig[i]!, boundary.num, boundary.den) >= 0;
    const hitMax = compareFrac(maxsBig[i]!, weightsBig[i]!, pLo.num, pLo.den) <= 0;
    if (hitMin) {
      out[i] = mins[i]!;
      rem -= mins[i]!;
    } else if (hitMax) {
      out[i] = maxs[i]!;
      rem -= maxs[i]!;
    } else {
      free.push(i);
      freeWSum += weights[i]!;
    }
  }

  if (free.length > 0) {
    const rems: { idx: number; numRem: bigint }[] = [];
    let sumFree = 0;
    const remBig = BigInt(rem);
    const wSumBig = BigInt(freeWSum);
    for (const idx of free) {
      const prod = remBig * weightsBig[idx]!;
      const fl = Number(prod / wSumBig);
      const numRem = prod % wSumBig;
      out[idx] = fl;
      sumFree += fl;
      rems.push({ idx, numRem });
    }
    const deficit = rem - sumFree;
    rems.sort((a, b) => (b.numRem !== a.numRem ? (b.numRem > a.numRem ? 1 : -1) : a.idx - b.idx));
    for (let k = 0; k < deficit; k += 1) out[rems[k]!.idx] = out[rems[k]!.idx]! + 1;
  }

  return out;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rawBaseWeight(idx: number, roleByIndex: readonly FormationBatchRole[], hasNonElephantField: boolean): number {
  const role = roleByIndex[idx]!;
  if (role === 'siege-field') return 1;
  if (role === 'field-heavy') return hasNonElephantField ? 1 : 2;
  return 2;
}

/** 野战池正整数权重合成；只读索引与原始行序，绝不重排输入 rows。 */
export function computeFieldPoolIntegerWeights(
  fieldIndices: readonly number[],
  rows: readonly FormationBatchRowConstraint[],
  roleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): number[] {
  const roleByIndex = rows.map((row) => batchRole(row, roleOverrides));
  const hasNonElephantField = fieldIndices.some((idx) => roleByIndex[idx] !== 'field-heavy' && rows[idx]!.unitId !== 875);
  const base = new Map(fieldIndices.map((idx) => [idx, rawBaseWeight(idx, roleByIndex, hasNonElephantField)]));
  const burstLocal = fieldIndices.filter((idx) => roleByIndex[idx] === 'siege-burst');
  const nonBurstLocal = fieldIndices.filter((idx) => roleByIndex[idx] !== 'siege-burst');
  if (!burstLocal.length) return fieldIndices.map((idx) => base.get(idx)!);
  if (!nonBurstLocal.length) return fieldIndices.map(() => 1);
  const b = burstLocal.length;
  const pct = Math.min(80, 20 * b);
  const rest = 100 - pct;
  const W = nonBurstLocal.reduce((sum, idx) => sum + base.get(idx)!, 0);
  return fieldIndices.map((idx) => (roleByIndex[idx] === 'siege-burst' ? pct * W : rest * b * base.get(idx)!));
}

function allocateSubsetByRole(
  subsetIndices: readonly number[],
  budget: number,
  totalForAnchor: number,
  rows: readonly FormationBatchRowConstraint[],
  maxs?: Readonly<Record<number, number>>,
  roleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): Map<number, number> {
  const out = new Map<number, number>();
  if (!subsetIndices.length) return out;
  if (subsetIndices.length === 1) {
    out.set(subsetIndices[0]!, budget);
    return out;
  }

  const roleByIndex = rows.map((row) => batchRole(row, roleOverrides));
  const upper = (idx: number) => maxs?.[idx] ?? budget;
  const anchorIndices = subsetIndices.filter((idx) => roleByIndex[idx] === 'siege-anchor-ranged' || roleByIndex[idx] === 'siege-anchor-push');
  const fieldIndices = subsetIndices.filter((idx) => !anchorIndices.includes(idx));

  if (!fieldIndices.length) {
    const qtys = hamiltonBoundedExact(
      budget,
      subsetIndices.map(() => 1),
      subsetIndices.map((idx) => rows[idx]!.minQty),
      subsetIndices.map((idx) => upper(idx)),
    );
    subsetIndices.forEach((idx, pos) => out.set(idx, qtys[pos]!));
    return out;
  }

  const anchorQty = new Map<number, number>();
  let slack = budget - subsetIndices.reduce((sum, idx) => sum + rows[idx]!.minQty, 0);
  for (const idx of anchorIndices) {
    const role = roleByIndex[idx]!;
    const ideal = role === 'siege-anchor-ranged' ? clampInt(Math.round(totalForAnchor / 15), 1, 5) : clampInt(Math.round(totalForAnchor / 10), 2, 6);
    const target = Math.min(ideal, upper(idx));
    const need = Math.max(0, target - rows[idx]!.minQty);
    const give = Math.min(need, slack, upper(idx) - rows[idx]!.minQty);
    anchorQty.set(idx, rows[idx]!.minQty + Math.max(0, give));
    slack -= Math.max(0, give);
  }

  let fieldBudget = budget - [...anchorQty.values()].reduce((sum, qty) => sum + qty, 0);
  const fieldMaxSum = fieldIndices.reduce((sum, idx) => sum + upper(idx), 0);
  if (fieldBudget > fieldMaxSum) {
    let overflow = fieldBudget - fieldMaxSum;
    fieldBudget = fieldMaxSum;
    for (const idx of anchorIndices) {
      if (overflow <= 0) break;
      const room = upper(idx) - anchorQty.get(idx)!;
      const give = Math.min(room, overflow);
      anchorQty.set(idx, anchorQty.get(idx)! + give);
      overflow -= give;
    }
  }

  const fieldQtys = hamiltonBoundedExact(
    fieldBudget,
    computeFieldPoolIntegerWeights(fieldIndices, rows, roleOverrides),
    fieldIndices.map((idx) => rows[idx]!.minQty),
    fieldIndices.map((idx) => upper(idx)),
  );
  fieldIndices.forEach((idx, pos) => out.set(idx, fieldQtys[pos]!));
  for (const [idx, qty] of anchorQty) out.set(idx, qty);
  return out;
}

function resolveName(row: FormationBatchRowConstraint, nameMap?: Readonly<Record<number, string>>): string {
  return row.unitZh ?? nameMap?.[row.unitId] ?? `单位 ${row.unitId}`;
}

function buildBelowMinMessage(
  rows: readonly FormationBatchRowConstraint[],
  lockedIndices: readonly number[],
  adjustableIndices: readonly number[],
  minTotal: number,
  nameMap?: Readonly<Record<number, string>>,
): string {
  if (lockedIndices.length > 0 && adjustableIndices.length > 0) {
    const lockedDesc = lockedIndices.map((idx) => `${resolveName(rows[idx]!, nameMap)} ${rows[idx]!.lockedQty} 名`).join('、');
    const allMinOne = adjustableIndices.every((idx) => rows[idx]!.minQty === 1);
    if (allMinOne) {
      return `已锁定${lockedDesc}，其余 ${adjustableIndices.length} 种兵各需至少 1 名。总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
    }
    return `已锁定${lockedDesc}，其余兵种需留足最低人数。总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
  }
  return `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`;
}

/** 确定性职责固定配比分配；输出数组位置严格跟随输入 rows 原行序。 */
export function allocateFormationBatchBaseline(
  rows: readonly FormationBatchRowConstraint[],
  total: number,
  unitNameById?: Readonly<Record<number, string>>,
  roleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): FormationAllocationResult {
  if (!rows.length) {
    return { ok: false, code: 'invalid-rows', minTotal: 1, maxTotal: FORMATION_BATCH_MAX_TOTAL, message: '当前没有可分配的兵种。' };
  }

  const indexByUnitId = new Map<number, number>();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (!Number.isSafeInteger(row.unitId) || row.unitId <= 0 || !Number.isSafeInteger(row.minQty) || row.minQty < 1) {
      return { ok: false, code: 'invalid-rows', minTotal: rows.length, maxTotal: FORMATION_BATCH_MAX_TOTAL, message: '兵种或最低人数配置无效，请重新选组。' };
    }
    if (indexByUnitId.has(row.unitId)) {
      return {
        ok: false,
        code: 'invalid-rows',
        minTotal: rows.length,
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        message: `${resolveName(row, unitNameById)}重复了，请重新选组。`,
      };
    }
    indexByUnitId.set(row.unitId, i);
  }

  const adjustable: number[] = [];
  const unrestrictedLocked: number[] = [];
  const constrainedLocked: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.lockedQty === undefined) adjustable.push(i);
    else {
      if (!Number.isSafeInteger(row.lockedQty) || row.lockedQty < row.minQty) {
        return {
          ok: false,
          code: 'invalid-lock',
          minTotal: rows.reduce((sum, item) => sum + item.minQty, 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(row, unitNameById)}锁定人数须为不小于 ${row.minQty} 的整数。`,
        };
      }
      if (row.allowedDonorIds === undefined) unrestrictedLocked.push(i);
      else constrainedLocked.push(i);
    }
  }

  const adjustableSet = new Set(adjustable);
  const donorPools = new Map<number, number[]>();
  for (const c of constrainedLocked) {
    const rawDonors = rows[c]!.allowedDonorIds ?? [];
    if (!rawDonors.length) {
      return {
        ok: false,
        code: 'invalid-donor-pool',
        minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
        maxTotal: FORMATION_BATCH_MAX_TOTAL,
        message: `${resolveName(rows[c]!, unitNameById)}缺少可用的让位兵种。`,
      };
    }
    const seen = new Set<number>();
    const indices: number[] = [];
    for (const donorUid of rawDonors) {
      if (seen.has(donorUid) || donorUid === rows[c]!.unitId) {
        return {
          ok: false,
          code: 'invalid-donor-pool',
          minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(rows[c]!, unitNameById)}的让位兵种配置无效。`,
        };
      }
      seen.add(donorUid);
      const donorIdx = indexByUnitId.get(donorUid);
      if (donorIdx === undefined || !adjustableSet.has(donorIdx)) {
        return {
          ok: false,
          code: 'invalid-donor-pool',
          minTotal: rows.reduce((sum, item) => sum + (item.lockedQty ?? item.minQty), 0),
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message: `${resolveName(rows[c]!, unitNameById)}指定的让位兵种当前不可调整。`,
        };
      }
      indices.push(donorIdx);
    }
    indices.sort((a, b) => a - b);
    donorPools.set(c, indices);
  }

  const lockedIndices = [...unrestrictedLocked, ...constrainedLocked].sort((a, b) => a - b);
  const minTotal = lockedIndices.reduce((sum, idx) => sum + rows[idx]!.lockedQty!, 0) + adjustable.reduce((sum, idx) => sum + rows[idx]!.minQty, 0);
  if (minTotal > FORMATION_BATCH_MAX_TOTAL) {
    return {
      ok: false,
      code: 'locked-exceeds-cap',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `锁定人数与其余必留人数合计已超过 ${FORMATION_BATCH_MAX_TOTAL} 名，请先减少锁定人数。`,
    };
  }
  if (!Number.isSafeInteger(total) || total <= 0) {
    return {
      ok: false,
      code: 'invalid-total-format',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
      suggestedTotal: Math.max(minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, FORMATION_BATCH_DEFAULT_TOTAL)),
    };
  }
  if (total < minTotal) {
    return {
      ok: false,
      code: 'below-min',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: buildBelowMinMessage(rows, lockedIndices, adjustable, minTotal, unitNameById),
      suggestedTotal: minTotal,
    };
  }
  if (total > FORMATION_BATCH_MAX_TOTAL) {
    return {
      ok: false,
      code: 'above-max',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: `总兵量须为 ${minTotal}–${FORMATION_BATCH_MAX_TOTAL} 的整数。`,
      suggestedTotal: FORMATION_BATCH_MAX_TOTAL,
    };
  }
  if (!adjustable.length) {
    if (total === minTotal) {
      return { ok: true, total, minTotal, maxTotal: FORMATION_BATCH_MAX_TOTAL, qtys: rows.map((row) => row.lockedQty!), adjustableIndices: [], lockedIndices };
    }
    return {
      ok: false,
      code: 'all-locked-with-remainder',
      minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      message: '所有兵种均已锁定，请调整总兵量或锁定人数。',
      suggestedTotal: minTotal,
    };
  }

  if (rows.length === 1) {
    return { ok: true, total, minTotal, maxTotal: FORMATION_BATCH_MAX_TOTAL, qtys: [total], adjustableIndices: adjustable, lockedIndices };
  }

  const qtys = new Array<number>(rows.length).fill(0);
  const fixedUnrestricted = unrestrictedLocked.reduce((sum, idx) => sum + rows[idx]!.lockedQty!, 0);

  if (!constrainedLocked.length) {
    for (const idx of unrestrictedLocked) qtys[idx] = rows[idx]!.lockedQty!;
    const allocated = allocateSubsetByRole(adjustable, total - fixedUnrestricted, total, rows, undefined, roleOverrides);
    for (const [idx, qty] of allocated) qtys[idx] = qty;
  } else {
    const working = new Array<number>(rows.length).fill(0);
    for (const idx of unrestrictedLocked) working[idx] = rows[idx]!.lockedQty!;
    const baseline = allocateSubsetByRole(adjustable, total - fixedUnrestricted, total, rows, undefined, roleOverrides);
    for (const [idx, qty] of baseline) working[idx] = qty;

    for (const c of constrainedLocked) {
      const pool = donorPools.get(c)!;
      const need = rows[c]!.lockedQty!;
      const totalSlack = pool.reduce((sum, idx) => sum + working[idx]! - rows[idx]!.minQty, 0);
      if (need > totalSlack) {
        const donorNames = pool.map((idx) => resolveName(rows[idx]!, unitNameById));
        return {
          ok: false,
          code: 'donor-cap-exceeded',
          minTotal,
          maxTotal: FORMATION_BATCH_MAX_TOTAL,
          message:
            donorNames.length === 1
              ? `${donorNames[0]}最多能让出 ${totalSlack} 名，请减少小队人数。`
              : `${donorNames.join('、')}合计最多能让出 ${totalSlack} 名，请减少小队人数。`,
          donorUnitIds: pool.map((idx) => rows[idx]!.unitId),
          donorMaxGive: totalSlack,
        };
      }
      const poolSum = pool.reduce((sum, idx) => sum + working[idx]!, 0);
      const poolMaxs = Object.fromEntries(pool.map((idx) => [idx, working[idx]!]));
      const next = allocateSubsetByRole(pool, poolSum - need, total, rows, poolMaxs, roleOverrides);
      for (const idx of pool) working[idx] = next.get(idx)!;
      working[c] = need;
    }
    for (let i = 0; i < rows.length; i += 1) qtys[i] = working[i]!;
  }

  return { ok: true, total, minTotal, maxTotal: FORMATION_BATCH_MAX_TOTAL, qtys, adjustableIndices: adjustable, lockedIndices };
}

/** 精确千分比最大余数法（0–1000 整数，总和恒为 1000‰ 即 100.0%，同余按原行序）。 */
export function computeFormationShareTenths(qtys: readonly number[], total: number): number[] {
  if (!qtys.length || total <= 0) return qtys.map(() => 0);
  const floors = qtys.map((qty) => Math.floor((qty * 1000) / total));
  const remainders = qtys.map((qty, index) => ({ index, rem: (qty * 1000) % total }));
  const deficit = 1000 - floors.reduce((sum, value) => sum + value, 0);
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.index - b.index));
  const out = [...floors];
  for (let i = 0; i < deficit && i < remainders.length; i += 1) out[remainders[i]!.index] = out[remainders[i]!.index]! + 1;
  return out;
}

export function formatShareTenths(tenths: number): string {
  return `${(tenths / 10).toFixed(1)}%`;
}
