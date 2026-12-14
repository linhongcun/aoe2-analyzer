/**
 * 阵容推荐整批 O(n) 计费、三档用金候选枚举与替代试换步长扫描。
 * 位于 civFormations.ts 动态分包子树内，严禁被 UI 层静态导入。
 */
import {
  computeFormationShareTenths,
  type FormationBatchRowConstraint,
  type FormationGoldTierId,
} from './formationBatchAlloc';
import { batchesForQty, deliveredQty } from './trainBatch';
import type { TrainTotalLine } from './trainTotal';
import type { Cost } from './types';

const RESOURCES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
export type ResourceKey = (typeof RESOURCES)[number];

export interface BatchFreeUnlockInfo {
  readonly techId: number;
  readonly zh: string;
}

export interface BatchUnlockOption {
  readonly techId: number;
  readonly zh: string;
  readonly selectable: boolean;
  readonly selected: boolean;
  readonly affectedUnitIds: readonly number[];
  readonly affectedUnitNames: readonly string[];
}

export interface BatchCostTechOption {
  readonly techId: number;
  readonly zh: string;
  readonly supported: boolean;
  readonly partial: boolean;
  readonly selected: boolean;
}

export interface QuotedBatchUnitLine {
  readonly unitId: number;
  readonly unitZh: string;
  readonly trainCount: number;
  readonly cost: Cost | null;
  readonly notes: readonly string[];
  readonly pricingProblems: readonly string[];
  readonly status: TrainTotalLine['status'];
  readonly reason: string;
  readonly needUnlockId: number | null;
  readonly unlockName: string;
  readonly unlockSelectable: boolean;
}

export interface BilledBatchRow {
  readonly unitId: number;
  readonly unitZh: string;
  readonly qty: number;
  readonly shareTenths: number;
  readonly trainCount: number;
  readonly unitBatchCost: Cost | null;
  readonly billedBatches: number;
  readonly deliveredQty: number;
  readonly surplusQty: number;
  readonly subtotal: Cost | null;
  readonly locked: boolean;
  readonly minQty: number;
  readonly notes: readonly string[];
  readonly pricingProblems: readonly string[];
}

export interface FormationCostTotals {
  readonly Food: number;
  readonly Wood: number;
  readonly Gold: number;
  readonly Stone: number;
}

export interface FormationGoldTierOption {
  readonly id: FormationGoldTierId;
  readonly label: string;
  readonly shortLabel: string;
  readonly qtys: readonly number[];
  readonly rows: readonly BilledBatchRow[];
  readonly total: FormationCostTotals;
  readonly deltaFromBase: FormationCostTotals;
  readonly unweightedSum: number;
  readonly goldSharePct: number | null;
  readonly totalDeliveredQty: number;
  readonly totalSurplusQty: number;
  readonly donorUnitId?: number;
  readonly donorUnitZh?: string;
  readonly receiverUnitId?: number;
  readonly receiverUnitZh?: string;
  readonly shiftQty: number;
  readonly changeSummary: string;
}

export type FormationBatchPricingStatus = 'exact' | 'unlock-required' | 'estimate' | 'unavailable';

export interface FormationBatchInPlaceError {
  readonly kind: 'total-out-of-range' | 'shift-out-of-range';
  readonly message: string;
  readonly minTotal?: number;
  readonly suggestedTotal?: number;
  readonly maxShift?: number;
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function zeroTotals(): FormationCostTotals {
  return { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
}

export function diffTotals(target: FormationCostTotals, base: FormationCostTotals): FormationCostTotals {
  return {
    Food: round3(target.Food - base.Food),
    Wood: round3(target.Wood - base.Wood),
    Gold: round3(target.Gold - base.Gold),
    Stone: round3(target.Stone - base.Stone),
  };
}

/** O(n) 整批精确计费，与 trainTotal.ts:145 逐比特一致。 */
export function billRosterFromQuotedLines(
  quotedLines: readonly QuotedBatchUnitLine[],
  qtys: readonly number[],
  constraints: readonly FormationBatchRowConstraint[],
  totalQty: number,
): {
  readonly rows: readonly BilledBatchRow[];
  readonly total: FormationCostTotals;
  readonly unweightedSum: number;
  readonly goldSharePct: number | null;
  readonly totalDeliveredQty: number;
  readonly totalSurplusQty: number;
} {
  const shares = computeFormationShareTenths(qtys, totalQty);
  let food = 0;
  let wood = 0;
  let gold = 0;
  let stone = 0;
  let totalDeliveredQty = 0;

  const rows: BilledBatchRow[] = quotedLines.map((line, index) => {
    const qty = qtys[index] ?? 0;
    const tc = line.trainCount;
    const billedBatches = batchesForQty(qty, tc);
    const deliv = deliveredQty(qty, tc);
    const surplus = Math.max(0, deliv - qty);
    totalDeliveredQty += deliv;

    let subtotal: Cost | null = null;
    if (line.cost !== null) {
      const sub: Cost = {};
      for (const res of RESOURCES) {
        const unitVal = line.cost[res] ?? 0;
        if (unitVal > 0) sub[res] = round3(unitVal * billedBatches);
      }
      subtotal = sub;
      food = round3(food + (line.cost.Food ?? 0) * billedBatches);
      wood = round3(wood + (line.cost.Wood ?? 0) * billedBatches);
      gold = round3(gold + (line.cost.Gold ?? 0) * billedBatches);
      stone = round3(stone + (line.cost.Stone ?? 0) * billedBatches);
    }

    const constraint = constraints[index];
    return {
      unitId: line.unitId,
      unitZh: line.unitZh,
      qty,
      shareTenths: shares[index] ?? 0,
      trainCount: tc,
      unitBatchCost: line.cost,
      billedBatches,
      deliveredQty: deliv,
      surplusQty: surplus,
      subtotal,
      locked: constraint?.lockedQty !== undefined,
      minQty: constraint?.minQty ?? 1,
      notes: line.notes,
      pricingProblems: line.pricingProblems,
    };
  });

  const total: FormationCostTotals = { Food: food, Wood: wood, Gold: gold, Stone: stone };
  const unweightedSum = round3(food + wood + gold + stone);
  const goldSharePct = unweightedSum > 0 ? round3((gold / unweightedSum) * 100) : null;

  return {
    rows,
    total,
    unweightedSum,
    goldSharePct,
    totalDeliveredQty,
    totalSurplusQty: Math.max(0, totalDeliveredQty - totalQty),
  };
}

export interface SwapCandidate {
  readonly qtys: readonly number[];
  readonly gold: number;
  readonly donorIdx: number;
  readonly receiverIdx: number;
}

export function findHighAndLowForShift(
  baseQtys: readonly number[],
  baseGold: number,
  shift: number,
  adjustableIndices: readonly number[],
  constraints: readonly FormationBatchRowConstraint[],
  quotedLines: readonly QuotedBatchUnitLine[],
  totalQty: number,
): { readonly high: SwapCandidate | null; readonly low: SwapCandidate | null; readonly anyBlockedByFloor: boolean } {
  const seen = new Set<string>([baseQtys.join(',')]);
  let bestHigh: SwapCandidate | null = null;
  let bestLow: SwapCandidate | null = null;
  let anyBlockedByFloor = false;

  for (const donorIdx of adjustableIndices) {
    const donorMin = constraints[donorIdx]!.minQty;
    if (baseQtys[donorIdx]! - shift < donorMin) {
      anyBlockedByFloor = true;
      continue;
    }
    for (const receiverIdx of adjustableIndices) {
      if (receiverIdx === donorIdx) continue;
      const cand = [...baseQtys];
      cand[donorIdx] = cand[donorIdx]! - shift;
      cand[receiverIdx] = cand[receiverIdx]! + shift;
      const key = cand.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const billed = billRosterFromQuotedLines(quotedLines, cand, constraints, totalQty);
      const gold = billed.total.Gold;
      if (gold > baseGold && (!bestHigh || gold > bestHigh.gold)) {
        bestHigh = { qtys: cand, gold, donorIdx, receiverIdx };
      }
      if (gold < baseGold && (!bestLow || gold < bestLow.gold)) {
        bestLow = { qtys: cand, gold, donorIdx, receiverIdx };
      }
    }
  }

  return { high: bestHigh, low: bestLow, anyBlockedByFloor };
}

/** 扫描 [1..maxShift]（优先 > k，再 < k）寻找能产生更多档位的最小替代试换步长 k'。 */
export function findSuggestedShiftK(
  baseQtys: readonly number[],
  baseGold: number,
  currentShift: number,
  currentTierCount: number,
  maxShift: number,
  adjustableIndices: readonly number[],
  constraints: readonly FormationBatchRowConstraint[],
  quotedLines: readonly QuotedBatchUnitLine[],
  totalQty: number,
): number | null {
  if (maxShift < 1 || currentTierCount >= 3) return null;
  const order: number[] = [];
  for (let k = currentShift + 1; k <= maxShift; k += 1) order.push(k);
  for (let k = 1; k < currentShift && k <= maxShift; k += 1) order.push(k);
  for (const k of order) {
    const found = findHighAndLowForShift(baseQtys, baseGold, k, adjustableIndices, constraints, quotedLines, totalQty);
    const count = 1 + (found.high ? 1 : 0) + (found.low ? 1 : 0);
    if (count > currentTierCount) return k;
  }
  return null;
}
