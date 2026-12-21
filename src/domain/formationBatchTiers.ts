/** 阵容核价账单行、科技选项类型与成批训练折算（civFormations 动态分包子树内）。 */
import type { Cost } from './types';
import type { FormationAllocatedPopRow } from './formationBatchAlloc';

export type ResourceKey = 'Food' | 'Wood' | 'Gold' | 'Stone';
export type FormationCostTotals = Record<ResourceKey, number>;
export type FormationBatchPricingStatus = 'exact' | 'estimate' | 'unlock-required' | 'unavailable';
export interface FormationBatchInPlaceError {
  readonly kind: 'total-out-of-range'; readonly message: string; readonly minTotal: number; readonly suggestedTotal: number;
}

export interface BatchUnlockOption {
  readonly techId: number; readonly zh: string; readonly selectable: boolean; readonly selected: boolean;
  readonly affectedUnitIds: readonly number[]; readonly affectedUnitNames: readonly string[];
}
export interface BatchFreeUnlockInfo { readonly techId: number; readonly zh: string }
export interface BatchCostTechOption {
  readonly techId: number;
  readonly zh: string;
  readonly supported: boolean;
  readonly partial: boolean;
  readonly selected: boolean;
  /** 费用、人口空间或二者兼有；URL 统一仍走 ctech。 */
  readonly effectKind: 'cost' | 'pop-space' | 'both';
  readonly affectedUnitIds?: readonly number[];
  readonly effectivePopSpace?: number;
  readonly researchCost?: Cost;
}

export interface QuotedBatchUnitLine {
  readonly unitId: number; readonly unitZh: string; readonly trainCount: number; readonly cost: Cost | null;
  readonly notes: readonly string[]; readonly pricingProblems: readonly string[];
  readonly status: 'ok' | 'pending' | 'badqty' | 'unavail'; readonly reason: string;
  readonly needUnlockId: number | null; readonly unlockName: string; readonly unlockSelectable: boolean;
}

export interface BilledBatchRow {
  readonly unitId: number; readonly unitZh: string; readonly qty: number;
  /** 人口占比千分位（各行合计恰为 1000）；shareTenths 为兼容别名，同义同值。 */
  readonly popShareTenths: number; readonly shareTenths: number;
  readonly popPerUnit: number; readonly popUsed: number; readonly popUsedMilli: number;
  readonly minQty: number; readonly trainCount: number; readonly billedBatches: number;
  readonly deliveredQty: number; readonly surplusQty: number; readonly lockedByTrainLimit: boolean;
  readonly unitBatchCost: Cost | null; readonly subtotal: Cost | null;
}
export interface BilledBatchRoster {
  readonly rows: readonly BilledBatchRow[]; readonly total: FormationCostTotals;
  readonly unweightedSum: number; readonly goldSharePct: number | null;
  readonly totalDeliveredQty: number; readonly totalSurplusQty: number;
  readonly totalPopUsedMilli: number; readonly totalPopUsed: number;
}

const RES: readonly ResourceKey[] = ['Food', 'Wood', 'Gold', 'Stone'];
export const round3 = (v: number) => Math.round(v * 1000) / 1000;

function scaleCost(cost: Cost, n: number): Cost {
  const out: Cost = {};
  for (const key of RES) {
    const value = cost[key];
    if (value !== undefined && value !== 0) out[key] = value * n;
  }
  return out;
}
function addInto(total: FormationCostTotals, part: Cost): void {
  for (const key of RES) total[key] = round3((total[key] ?? 0) + (part[key] ?? 0));
}

/**
 * 由人口分配结果与单价核费。成批单位在分配器中按整批步进，
 * 因此 billedBatches 直接采用分配步数，不再按目标只数二次向上取整。
 */
export function billRosterFromQuotedLines(
  lines: readonly QuotedBatchUnitLine[],
  allocationRows: readonly FormationAllocatedPopRow[],
  totalPopUsedMilli = allocationRows.reduce((sum, row) => sum + row.popUsedMilli, 0),
): BilledBatchRoster {
  const rows: BilledBatchRow[] = allocationRows.map((alloc) => {
    const line = lines.find((l) => l.unitId === alloc.unitId);
    if (!line || alloc.trainCount !== line.trainCount) {
      throw new Error(`billRosterFromQuotedLines: mismatched allocation row ${alloc.unitId}`);
    }
    const unitBatchCost = line.cost;
    const subtotal = unitBatchCost ? scaleCost(unitBatchCost, alloc.billedBatches) : null;
    return {
      unitId: alloc.unitId, unitZh: line.unitZh, qty: alloc.qty,
      popShareTenths: alloc.popShareTenths, shareTenths: alloc.popShareTenths,
      popPerUnit: alloc.popPerUnit, popUsed: alloc.popUsed, popUsedMilli: alloc.popUsedMilli,
      minQty: alloc.minQty, trainCount: alloc.trainCount, billedBatches: alloc.billedBatches,
      deliveredQty: alloc.deliveredQty, surplusQty: alloc.surplusQty, lockedByTrainLimit: alloc.lockedByTrainLimit,
      unitBatchCost, subtotal,
    };
  });
  const total: FormationCostTotals = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  for (const row of rows) if (row.subtotal) addInto(total, row.subtotal);
  const unweightedSum = round3(total.Food + total.Wood + total.Gold + total.Stone);
  const goldSharePct = unweightedSum > 0 ? round3((total.Gold / unweightedSum) * 100) : null;
  return {
    rows, total, unweightedSum, goldSharePct,
    totalDeliveredQty: rows.reduce((sum, row) => sum + row.deliveredQty, 0),
    totalSurplusQty: rows.reduce((sum, row) => sum + row.surplusQty, 0),
    totalPopUsedMilli,
    totalPopUsed: totalPopUsedMilli / 1000,
  };
}
