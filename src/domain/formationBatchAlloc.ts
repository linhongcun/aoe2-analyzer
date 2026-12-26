/**
 * 阵容推荐军队人口分配、职责上限、毫人口精确算术与生产队列常量。
 * 严格零重外部依赖，可供 UI 与动态分包层共同安全静态导入，不引入 CORE。
 */
import {
  cappedTargetMilliFrac,
  ceilDivBig,
  POP_SCALE,
  reduceRoundedRows,
  roundDivBig,
  scaledIdealWeight,
  waterFillSteps,
  type ParsedPopRow,
} from './formationBatchWaterFill';

export const FORMATION_AGE_DEFAULT_POP = { 2: 10, 3: 24, 4: 70 } as const;
export const FORMATION_AGE_POP_PRESETS = {
  2: [6, 10, 16] as const,
  3: [16, 24, 40] as const,
  4: [30, 70, 100] as const,
} as const;
export const FORMATION_BATCH_MAX_TOTAL = 200;
export const FORMATION_DUEL_SIM2D_ENTITY_CAP = 120;
export const FORMATION_PRODUCTION_ROW_LIMIT = 12;
export const FORMATION_PRODUCTION_BUILDING_MAX = 100;

export type ImperialGoldTierId = 'high' | 'balanced' | 'low';
export type FormationAge = 2 | 3 | 4;
export type FormationBatchRole =
  'field' | 'field-heavy' | 'siege-field' | 'siege-burst' | 'siege-anchor-ranged' | 'siege-anchor-push' | 'aura-support' | 'siege-shield';

export interface FormationPopRowConstraint {
  readonly unitId: number;
  /** 最低必留只数，正整数，默认 1（向上对齐到 trainCount 整步；若大于角色上限或 trainLimit 将报 invalid-rows）。 */
  readonly minQty?: number;
  /** 单只有效人口空间（来自 resolveEffectiveUnitPopSpace，正有限数，精度至 0.001，默认 1）。 */
  readonly popPerUnit?: number;
  /** 每批训练只数（来自 unitTrainCount，正整数，默认 1；成对单位为 2；带 trainLimit 时须为 1）。 */
  readonly trainCount?: number;
  /** 唯一英雄同场上限（来自 unit.trainLimit，正整数；存在时硬锁 qty === trainLimit 且永不吸收余量）。 */
  readonly trainLimit?: number;
  readonly unitZh?: string;
  readonly role?: FormationBatchRole;
}

export interface FormationMinPopInfo {
  readonly minPop: number;
  readonly minPopExact: number;
  readonly minPopExactMilli: number;
  readonly sumMinPopMilli: number;
  readonly siegeMinPopMilli: number;
  readonly raisedBySiegeCap: boolean;
  readonly siegeRowCount: number;
  readonly hasUncappedField: boolean;
}

export interface FormationAllocatedPopRow {
  readonly unitId: number;
  readonly role: FormationBatchRole;
  readonly qty: number;
  readonly popPerUnit: number;
  readonly popPerUnitMilli: number;
  readonly popUsed: number;
  readonly popUsedMilli: number;
  /** 以 totalPopUsedMilli 为分母的千分比（0–1000 整数，全队之和恒 1000‰）。 */
  readonly popShareTenths: number;
  readonly trainCount: number;
  readonly billedBatches: number;
  readonly deliveredQty: number;
  readonly surplusQty: number;
  readonly minQty: number;
  readonly maxQty: number | null;
  readonly hitCap: boolean;
  readonly lockedByTrainLimit: boolean;
}

export interface FormationPopAllocationSuccess {
  readonly ok: true;
  readonly age: FormationAge;
  readonly popBudget: number;
  readonly popBudgetMilli: number;
  readonly minPop: number;
  readonly minPopExact: number;
  readonly maxPop: number;
  readonly totalPopUsed: number;
  readonly totalPopUsedMilli: number;
  readonly unspentPop: number;
  readonly unspentPopMilli: number;
  readonly totalQty: number;
  readonly totalDeliveredQty: number;
  readonly totalSurplusQty: number;
  readonly siegeCapApplied: boolean;
  readonly rows: readonly FormationAllocatedPopRow[];
}

export interface FormationPopAllocationFailure {
  readonly ok: false;
  readonly code: 'invalid-rows' | 'invalid-budget-format' | 'below-min' | 'above-max';
  readonly minPop: number;
  readonly minPopExact: number;
  readonly maxPop: number;
  readonly raisedBySiegeCap: boolean;
  readonly siegeRowCount: number;
  readonly message: string;
  readonly suggestedPop?: number;
}

export type FormationPopAllocationResult = FormationPopAllocationSuccess | FormationPopAllocationFailure;

const MELEE_ELEPHANT_IDS = new Set([1132, 1134, 239, 558]);
const SIEGE_FIELD_IDS = new Set([279, 542]);
const SIEGE_BURST_IDS = new Set([280, 550, 588, 1904, 1907]);
const SIEGE_ANCHOR_RANGED_IDS = new Set([331, 36, 1709, 1942]);
const SIEGE_ANCHOR_PUSH_IDS = new Set([1258, 422, 548, 1923, 1744, 1746]);
const AURA_SUPPORT_IDS = new Set([1790, 1792]);
const SIEGE_SHIELD_IDS = new Set([1704, 1706]);
const SIEGE_ROLES = new Set<FormationBatchRole>(['siege-anchor-ranged', 'siege-anchor-push', 'siege-burst', 'siege-field', 'siege-shield']);
const CAPPED_ROLES = new Set<FormationBatchRole>([...SIEGE_ROLES, 'aura-support']);
const MAIN_FIELD_ROLES = new Set<FormationBatchRole>(['field', 'field-heavy']);

export const DEFAULT_BATCH_ROLE_BY_UNIT_ID: Readonly<Record<number, FormationBatchRole>> = Object.freeze({
  ...Object.fromEntries([...MELEE_ELEPHANT_IDS].map((unitId) => [unitId, 'field-heavy' as const])),
  ...Object.fromEntries([...SIEGE_FIELD_IDS].map((unitId) => [unitId, 'siege-field' as const])),
  ...Object.fromEntries([...SIEGE_BURST_IDS].map((unitId) => [unitId, 'siege-burst' as const])),
  ...Object.fromEntries([...SIEGE_ANCHOR_RANGED_IDS].map((unitId) => [unitId, 'siege-anchor-ranged' as const])),
  ...Object.fromEntries([...SIEGE_ANCHOR_PUSH_IDS].map((unitId) => [unitId, 'siege-anchor-push' as const])),
  ...Object.fromEntries([...AURA_SUPPORT_IDS].map((unitId) => [unitId, 'aura-support' as const])),
  ...Object.fromEntries([...SIEGE_SHIELD_IDS].map((unitId) => [unitId, 'siege-shield' as const])),
});

export function defaultFormationBatchRole(unitId: number): FormationBatchRole {
  return DEFAULT_BATCH_ROLE_BY_UNIT_ID[unitId] ?? 'field';
}

export function resolveFormationBatchRole(unitId: number, overrides?: Readonly<Record<string, FormationBatchRole>>): FormationBatchRole {
  return overrides?.[String(unitId)] ?? defaultFormationBatchRole(unitId);
}

function batchRole(row: FormationPopRowConstraint, overrides?: Readonly<Record<string, FormationBatchRole>>): FormationBatchRole {
  return row.role ?? resolveFormationBatchRole(row.unitId, overrides);
}

const fromMilli = (milli: number): number => milli / POP_SCALE;

function roleMaxQty(role: FormationBatchRole, age: FormationAge): number {
  const imperial = age === 4;
  switch (role) {
    case 'siege-anchor-ranged':
      return 5;
    case 'siege-anchor-push':
      return 6;
    case 'siege-burst':
      return imperial ? 8 : 4;
    case 'siege-field':
      return imperial ? 16 : 6;
    case 'siege-shield':
      return imperial ? 12 : 6;
    case 'aura-support':
      return imperial ? 8 : 4;
    default:
      return Infinity;
  }
}

function normalizeMilli(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const scaled = value * POP_SCALE;
  const rounded = Math.round(scaled);
  return rounded > 0 && Math.abs(scaled - rounded) <= 1e-6 ? rounded : null;
}

function parsePopRows(
  age: FormationAge,
  rawRows: readonly FormationPopRowConstraint[],
  roleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): { readonly ok: true; readonly rows: ParsedPopRow[] } | { readonly ok: false; readonly message: string } {
  if (!rawRows.length) return { ok: false, message: '当前没有可分配的兵种。' };
  const seen = new Set<number>();
  const rows: ParsedPopRow[] = [];
  for (let idx = 0; idx < rawRows.length; idx += 1) {
    const row = rawRows[idx]!;
    const label = row.unitZh ?? `单位 ${row.unitId}`;
    if (!Number.isSafeInteger(row.unitId) || row.unitId <= 0) return { ok: false, message: '兵种配置无效，请重新选组。' };
    if (seen.has(row.unitId)) return { ok: false, message: `${label}重复了，请重新选组。` };
    seen.add(row.unitId);

    const popPerUnitMilli = normalizeMilli(row.popPerUnit ?? 1);
    if (popPerUnitMilli === null) return { ok: false, message: `${label}的人口空间配置无效。` };
    const trainCount = row.trainCount ?? 1;
    if (!Number.isSafeInteger(trainCount) || trainCount < 1) return { ok: false, message: `${label}的整批训练数配置无效。` };
    const inputMinQty = row.minQty ?? 1;
    if (!Number.isSafeInteger(inputMinQty) || inputMinQty < 1) return { ok: false, message: `${label}的最低只数配置无效。` };

    const isHero = row.trainLimit !== undefined;
    if (isHero && (!Number.isSafeInteger(row.trainLimit) || row.trainLimit! < 1 || trainCount !== 1 || inputMinQty > row.trainLimit!)) {
      return { ok: false, message: `${label}的唯一英雄上限配置无效。` };
    }
    const stepQty = isHero ? 1 : trainCount;
    const stepPopMilli = stepQty * popPerUnitMilli;
    const minSteps = isHero ? row.trainLimit! : Math.max(1, Math.ceil(inputMinQty / stepQty));
    const role = batchRole(row, roleOverrides);
    const roleCap = isHero ? row.trainLimit! : roleMaxQty(role, age);
    const maxSteps = Number.isFinite(roleCap) ? Math.floor(roleCap / stepQty) : Infinity;
    if (minSteps > maxSteps) return { ok: false, message: `${label}的最低只数超过该职责上限。` };
    rows.push({
      idx,
      unitId: row.unitId,
      role,
      isHero,
      ...(row.trainLimit !== undefined ? { trainLimit: row.trainLimit } : {}),
      trainCount,
      stepQty,
      popPerUnitMilli,
      stepPopMilli,
      minSteps,
      maxSteps,
      minPopMilli: minSteps * stepPopMilli,
      maxPopMilli: Number.isFinite(maxSteps) ? maxSteps * stepPopMilli : Infinity,
      inputMinQty,
      ...(row.unitZh !== undefined ? { unitZh: row.unitZh } : {}),
    });
  }
  return { ok: true, rows };
}

interface MinPopComputation {
  readonly sumMinMilli: bigint;
  readonly siegeMinMilli: bigint;
  readonly minExactMilli: bigint;
  readonly minPopInt: number;
  readonly raisedBySiegeCap: boolean;
  readonly siegeRowCount: number;
  readonly hasUncappedField: boolean;
}

function computeMinPopFromParsed(rows: readonly ParsedPopRow[]): MinPopComputation {
  let sumMinMilli = 0n;
  let siegeMinMilli = 0n;
  let hasUncappedField = false;
  let siegeRowCount = 0;
  for (const row of rows) {
    const minPop = BigInt(row.minPopMilli);
    sumMinMilli += minPop;
    if (!row.isHero && MAIN_FIELD_ROLES.has(row.role)) hasUncappedField = true;
    if (!row.isHero && SIEGE_ROLES.has(row.role)) {
      siegeMinMilli += minPop;
      siegeRowCount += 1;
    }
  }
  const siegeReqMilli = hasUncappedField && siegeMinMilli > 0n ? ceilDivBig(siegeMinMilli * 20n, 7n) : 0n;
  const minExactMilli = sumMinMilli > siegeReqMilli ? sumMinMilli : siegeReqMilli;
  const minPopIntFromSum = Number(ceilDivBig(sumMinMilli, BigInt(POP_SCALE)));
  const minPopIntFromSiege = hasUncappedField && siegeMinMilli > 0n ? Number(ceilDivBig(siegeMinMilli * 20n, 7n * BigInt(POP_SCALE))) : 0;
  return {
    sumMinMilli,
    siegeMinMilli,
    minExactMilli,
    minPopInt: Math.max(1, minPopIntFromSum, minPopIntFromSiege),
    raisedBySiegeCap: minPopIntFromSiege > minPopIntFromSum,
    siegeRowCount,
    hasUncappedField,
  };
}

export function computeFormationMinPop(
  rows: readonly FormationPopRowConstraint[],
  roleOverrides?: Readonly<Record<string, FormationBatchRole>>,
): FormationMinPopInfo {
  const parsed = parsePopRows(4, rows, roleOverrides);
  if (!parsed.ok) {
    return {
      minPop: 1,
      minPopExact: 1,
      minPopExactMilli: POP_SCALE,
      sumMinPopMilli: POP_SCALE,
      siegeMinPopMilli: 0,
      raisedBySiegeCap: false,
      siegeRowCount: 0,
      hasUncappedField: false,
    };
  }
  const info = computeMinPopFromParsed(parsed.rows);
  return {
    minPop: info.minPopInt,
    minPopExact: Number(info.minExactMilli) / POP_SCALE,
    minPopExactMilli: Number(info.minExactMilli),
    sumMinPopMilli: Number(info.sumMinMilli),
    siegeMinPopMilli: Number(info.siegeMinMilli),
    raisedBySiegeCap: info.raisedBySiegeCap,
    siegeRowCount: info.siegeRowCount,
    hasUncappedField: info.hasUncappedField,
  };
}

function failure(
  code: FormationPopAllocationFailure['code'],
  minInfo: FormationMinPopInfo,
  message: string,
  suggestedPop?: number,
  maxPop = FORMATION_BATCH_MAX_TOTAL,
): FormationPopAllocationFailure {
  return {
    ok: false,
    code,
    minPop: minInfo.minPop,
    minPopExact: minInfo.minPopExact,
    maxPop,
    raisedBySiegeCap: minInfo.raisedBySiegeCap,
    siegeRowCount: minInfo.siegeRowCount,
    message,
    ...(suggestedPop !== undefined ? { suggestedPop } : {}),
  };
}

export function allocateFormationPop(
  age: FormationAge,
  popBudget: number,
  rows: readonly FormationPopRowConstraint[],
  options: {
    readonly unitNameById?: Readonly<Record<number, string>>;
    readonly roleOverrides?: Readonly<Record<string, FormationBatchRole>>;
    readonly requireIntegerBudget?: boolean;
    /** 仅帝王稳态求解传入文明实际人口上限（如哥特 210）；默认保持 200（issue 2621）。 */
    readonly maxPop?: number;
  } = {},
): FormationPopAllocationResult {
  const maxPop =
    options.maxPop !== undefined && Number.isSafeInteger(options.maxPop) && options.maxPop >= FORMATION_BATCH_MAX_TOTAL
      ? options.maxPop
      : FORMATION_BATCH_MAX_TOTAL;
  const namedRows = rows.map((row) => ({ ...row, unitZh: row.unitZh ?? options.unitNameById?.[row.unitId] }));
  const parsed = parsePopRows(age, namedRows, options.roleOverrides);
  if (!parsed.ok) {
    return failure('invalid-rows', computeFormationMinPop([], options.roleOverrides), parsed.message, undefined, maxPop);
  }
  const parsedRows = parsed.rows;
  const minComputation = computeMinPopFromParsed(parsedRows);
  const minInfo: FormationMinPopInfo = {
    minPop: minComputation.minPopInt,
    minPopExact: Number(minComputation.minExactMilli) / POP_SCALE,
    minPopExactMilli: Number(minComputation.minExactMilli),
    sumMinPopMilli: Number(minComputation.sumMinMilli),
    siegeMinPopMilli: Number(minComputation.siegeMinMilli),
    raisedBySiegeCap: minComputation.raisedBySiegeCap,
    siegeRowCount: minComputation.siegeRowCount,
    hasUncappedField: minComputation.hasUncappedField,
  };

  const budgetMilli = normalizeMilli(popBudget);
  if (budgetMilli === null || (options.requireIntegerBudget === true && !Number.isSafeInteger(popBudget))) {
    return failure(
      'invalid-budget-format',
      minInfo,
      `军队人口须为 ${minInfo.minPop}–${maxPop} 的正整数。`,
      Math.max(minInfo.minPop, FORMATION_AGE_DEFAULT_POP[age]),
      maxPop,
    );
  }
  if (budgetMilli > maxPop * POP_SCALE) {
    return failure('above-max', minInfo, `军队人口须为 ${minInfo.minPop}–${maxPop} 的正整数。`, maxPop, maxPop);
  }
  const budgetBig = BigInt(budgetMilli);
  const feasible = budgetBig >= minComputation.sumMinMilli && (!minComputation.hasUncappedField || minComputation.siegeMinMilli * 20n <= budgetBig * 7n);
  if (!feasible) {
    return failure('below-min', minInfo, `当前搭配至少需 ${minInfo.minPopExact} 人口（表单整数下限 ${minInfo.minPop}）。`, minInfo.minPop, maxPop);
  }

  const heroRows = parsedRows.filter((r) => r.isHero);
  const mainRows = parsedRows.filter((r) => !r.isHero && MAIN_FIELD_ROLES.has(r.role));
  const cappedRows = parsedRows.filter((r) => !r.isHero && CAPPED_ROLES.has(r.role));
  const siegeRows = cappedRows.filter((r) => SIEGE_ROLES.has(r.role));
  const auraRows = cappedRows.filter((r) => r.role === 'aura-support');

  const steps = new Array<number>(parsedRows.length).fill(0);
  for (const r of heroRows) steps[r.idx] = r.minSteps;
  const heroUsed = heroRows.reduce((sum, r) => sum + r.minPopMilli, 0);
  let siegeCapApplied = false;

  if (mainRows.length === 0) {
    if (cappedRows.length > 0)
      waterFillSteps(
        cappedRows.map((r) => ({ r, weightBig: 1n })),
        budgetMilli - heroUsed,
        steps,
      );
  } else {
    const minNeededForMain = mainRows.reduce((sum, r) => sum + r.minPopMilli, 0);
    const minNeededForAura = auraRows.reduce((sum, r) => sum + r.minPopMilli, 0);
    const siegeCap35Milli = Number((budgetBig * 7n) / 20n);
    const siegeHardCapMilli = Math.min(siegeCap35Milli, budgetMilli - heroUsed - minNeededForAura - minNeededForMain);
    const idealByIdx = new Map<number, { readonly num: bigint; readonly den: bigint }>();
    for (const r of cappedRows) idealByIdx.set(r.idx, cappedTargetMilliFrac(r.role, budgetMilli, r));

    if (siegeRows.length > 0) {
      let siegeIdealSum100 = 0n;
      for (const r of siegeRows) siegeIdealSum100 += scaledIdealWeight(idealByIdx.get(r.idx)!);
      if (siegeIdealSum100 <= BigInt(siegeHardCapMilli) * 100n) {
        for (const r of siegeRows) {
          const ideal = idealByIdx.get(r.idx)!;
          const idealSteps = Number(roundDivBig(ideal.num, ideal.den * BigInt(r.stepPopMilli)));
          steps[r.idx] = Math.max(r.minSteps, Math.min(r.maxSteps, idealSteps));
        }
        const currentSiege = siegeRows.reduce((sum, r) => sum + steps[r.idx]! * r.stepPopMilli, 0);
        if (currentSiege > siegeCap35Milli) siegeCapApplied = true;
        reduceRoundedRows(siegeRows, steps, siegeHardCapMilli, idealByIdx);
      } else {
        if (siegeIdealSum100 > BigInt(siegeCap35Milli) * 100n) siegeCapApplied = true;
        waterFillSteps(
          siegeRows.map((r) => ({ r, weightBig: scaledIdealWeight(idealByIdx.get(r.idx)!) })),
          siegeHardCapMilli,
          steps,
        );
      }
    }

    const siegeUsed = siegeRows.reduce((sum, r) => sum + steps[r.idx]! * r.stepPopMilli, 0);
    if (auraRows.length > 0) {
      const auraHardCapMilli = budgetMilli - heroUsed - siegeUsed - minNeededForMain;
      let auraIdealSum100 = 0n;
      for (const r of auraRows) auraIdealSum100 += scaledIdealWeight(idealByIdx.get(r.idx)!);
      if (auraIdealSum100 <= BigInt(auraHardCapMilli) * 100n) {
        for (const r of auraRows) {
          const ideal = idealByIdx.get(r.idx)!;
          const idealSteps = Number(roundDivBig(ideal.num, ideal.den * BigInt(r.stepPopMilli)));
          steps[r.idx] = Math.max(r.minSteps, Math.min(r.maxSteps, idealSteps));
        }
        reduceRoundedRows(auraRows, steps, auraHardCapMilli, idealByIdx);
      } else {
        waterFillSteps(
          auraRows.map((r) => ({ r, weightBig: scaledIdealWeight(idealByIdx.get(r.idx)!) })),
          auraHardCapMilli,
          steps,
        );
      }
    }

    const auraUsed = auraRows.reduce((sum, r) => sum + steps[r.idx]! * r.stepPopMilli, 0);
    const mainBudgetMilli = budgetMilli - heroUsed - siegeUsed - auraUsed;
    const hasNonElephantField = mainRows.some((r) => r.role === 'field' && r.unitId !== 873 && r.unitId !== 875);
    waterFillSteps(
      mainRows.map((r) => ({
        r,
        weightBig: BigInt(r.role === 'field-heavy' ? (hasNonElephantField ? 1 : 2) : 2),
      })),
      mainBudgetMilli,
      steps,
    );
  }

  type MutableAllocatedPopRow = { -readonly [K in keyof FormationAllocatedPopRow]: FormationAllocatedPopRow[K] };
  const outRows: MutableAllocatedPopRow[] = parsedRows.map((r) => {
    const qty = steps[r.idx]! * r.stepQty;
    const popUsedMilli = qty * r.popPerUnitMilli;
    return {
      unitId: r.unitId,
      role: r.role,
      qty,
      popPerUnit: fromMilli(r.popPerUnitMilli),
      popPerUnitMilli: r.popPerUnitMilli,
      popUsed: fromMilli(popUsedMilli),
      popUsedMilli,
      popShareTenths: 0,
      trainCount: r.trainCount,
      billedBatches: steps[r.idx]!,
      deliveredQty: qty,
      surplusQty: 0,
      minQty: r.minSteps * r.stepQty,
      maxQty: Number.isFinite(r.maxSteps) ? r.maxSteps * r.stepQty : null,
      hitCap: Number.isFinite(r.maxSteps) && steps[r.idx]! >= r.maxSteps,
      lockedByTrainLimit: r.isHero,
    };
  });

  const totalPopUsedMilli = outRows.reduce((sum, r) => sum + r.popUsedMilli, 0);
  const unspentPopMilli = budgetMilli - totalPopUsedMilli;
  if (totalPopUsedMilli > 0) {
    const shares = computeFormationShareTenths(
      outRows.map((r) => r.popUsedMilli),
      totalPopUsedMilli,
    );
    outRows.forEach((row, index) => {
      row.popShareTenths = shares[index] ?? 0;
    });
  }

  return {
    ok: true,
    age,
    popBudget: fromMilli(budgetMilli),
    popBudgetMilli: budgetMilli,
    minPop: minInfo.minPop,
    minPopExact: minInfo.minPopExact,
    maxPop,
    totalPopUsed: fromMilli(totalPopUsedMilli),
    totalPopUsedMilli,
    unspentPop: fromMilli(unspentPopMilli),
    unspentPopMilli,
    totalQty: outRows.reduce((sum, r) => sum + r.qty, 0),
    totalDeliveredQty: outRows.reduce((sum, r) => sum + r.deliveredQty, 0),
    totalSurplusQty: outRows.reduce((sum, r) => sum + r.surplusQty, 0),
    siegeCapApplied,
    rows: outRows,
  };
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
