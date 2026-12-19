/** 阵容推荐整批 O(n) 计费共享类型与逐行核费工具（civFormations 动态分包子树内）。 */
import { computeFormationShareTenths, type FormationBatchRowConstraint } from './formationBatchAlloc';
import { emptyCost, RESOURCE_KEYS, roundTo, type ResourceKey } from './shared/formatNumbers';
import { batchesForQty, deliveredQty } from './trainBatch';
import type { TrainTotalLine } from './trainTotal';
import type { Cost } from './types';

export type { ResourceKey };

export interface BatchFreeUnlockInfo { readonly techId: number; readonly zh: string; }
export interface BatchUnlockOption {
  readonly techId: number; readonly zh: string; readonly selectable: boolean; readonly selected: boolean;
  readonly affectedUnitIds: readonly number[]; readonly affectedUnitNames: readonly string[];
}
export interface BatchCostTechOption { readonly techId: number; readonly zh: string; readonly supported: boolean; readonly partial: boolean; readonly selected: boolean; }
export interface QuotedBatchUnitLine {
  readonly unitId: number; readonly unitZh: string; readonly trainCount: number; readonly cost: Cost | null;
  readonly notes: readonly string[]; readonly pricingProblems: readonly string[]; readonly status: TrainTotalLine['status'];
  readonly reason: string; readonly needUnlockId: number | null; readonly unlockName: string; readonly unlockSelectable: boolean;
}
export interface BilledBatchRow {
  readonly unitId: number; readonly unitZh: string; readonly qty: number; readonly shareTenths: number; readonly trainCount: number;
  readonly unitBatchCost: Cost | null; readonly billedBatches: number; readonly deliveredQty: number; readonly surplusQty: number;
  readonly subtotal: Cost | null; readonly locked: boolean; readonly minQty: number;
  readonly notes: readonly string[]; readonly pricingProblems: readonly string[];
}
export interface FormationCostTotals { readonly Food: number; readonly Wood: number; readonly Gold: number; readonly Stone: number; }
export type FormationBatchPricingStatus = 'exact' | 'unlock-required' | 'estimate' | 'unavailable';
export interface FormationBatchInPlaceError { readonly kind: 'total-out-of-range'; readonly message: string; readonly minTotal?: number; readonly suggestedTotal?: number; }

export const round3 = (value: number): number => roundTo(value, 3);
export const zeroTotals = (): FormationCostTotals => emptyCost();
export const diffTotals = (target: FormationCostTotals, base: FormationCostTotals): FormationCostTotals => ({
  Food: round3(target.Food - base.Food), Wood: round3(target.Wood - base.Wood),
  Gold: round3(target.Gold - base.Gold), Stone: round3(target.Stone - base.Stone),
});

/** O(n) 整批精确计费，与 trainTotal 逐比特一致。 */
export function billRosterFromQuotedLines(
  quotedLines: readonly QuotedBatchUnitLine[], qtys: readonly number[], constraints: readonly FormationBatchRowConstraint[], totalQty: number,
): {
  readonly rows: readonly BilledBatchRow[]; readonly total: FormationCostTotals; readonly unweightedSum: number;
  readonly goldSharePct: number | null; readonly totalDeliveredQty: number; readonly totalSurplusQty: number;
} {
  const shares = computeFormationShareTenths(qtys, totalQty);
  let food = 0, wood = 0, gold = 0, stone = 0, totalDeliveredQty = 0;

  const rows: BilledBatchRow[] = quotedLines.map((line, i) => {
    const qty = qtys[i] ?? 0, tc = line.trainCount;
    const billedBatches = batchesForQty(qty, tc), deliv = deliveredQty(qty, tc);
    totalDeliveredQty += deliv;
    let subtotal: Cost | null = null;
    if (line.cost !== null) {
      const sub: Cost = {};
      for (const res of RESOURCE_KEYS) {
        const unitVal = line.cost[res] ?? 0;
        if (unitVal > 0) sub[res] = round3(unitVal * billedBatches);
      }
      subtotal = sub;
      food = round3(food + (line.cost.Food ?? 0) * billedBatches);
      wood = round3(wood + (line.cost.Wood ?? 0) * billedBatches);
      gold = round3(gold + (line.cost.Gold ?? 0) * billedBatches);
      stone = round3(stone + (line.cost.Stone ?? 0) * billedBatches);
    }
    const constraint = constraints[i];
    return {
      unitId: line.unitId, unitZh: line.unitZh, qty, shareTenths: shares[i] ?? 0, trainCount: tc, unitBatchCost: line.cost,
      billedBatches, deliveredQty: deliv, surplusQty: Math.max(0, deliv - qty), subtotal,
      locked: constraint?.lockedQty !== undefined, minQty: constraint?.minQty ?? 1, notes: line.notes, pricingProblems: line.pricingProblems,
    };
  });

  const total: FormationCostTotals = { Food: food, Wood: wood, Gold: gold, Stone: stone };
  const unweightedSum = round3(food + wood + gold + stone);
  return {
    rows, total, unweightedSum, goldSharePct: unweightedSum > 0 ? round3((gold / unweightedSum) * 100) : null,
    totalDeliveredQty, totalSurplusQty: Math.max(0, totalDeliveredQty - totalQty),
  };
}
