/* issue 1779：单位详情右栏受限单源快速倍乘纯函数（零 React 依赖，仅乘当前页单源造价与单建筑时长）。 */
import { unitTrainCount } from './trainBatch';
import type { Cost, Unit } from './types';

export const UNIT_BATCH_MIN = 1;
export const UNIT_BATCH_MAX = 200;
export const UNIT_BATCH_PRESETS = [1, 5, 10, 20] as const;

const RESOURCE_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;

export interface UnitBatchPreviewGuardInput {
  readonly isAlternateForm: boolean;
  readonly cannotTrainForCiv: boolean;
  readonly effectiveCost: Cost;
}

export interface UnitBatchPreviewResult {
  readonly count: number;
  readonly trainCount: number;
  readonly totalUnits: number;
  readonly isPair: boolean;
  readonly totalCost: Cost;
  readonly totalSeconds: number;
}

export function totalCostAmount(cost: Cost): number {
  let sum = 0;
  for (const key of RESOURCE_KEYS) {
    const val = cost[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) sum += val;
  }
  return sum;
}

export function canPreviewUnitBatch({ isAlternateForm, cannotTrainForCiv, effectiveCost }: UnitBatchPreviewGuardInput): boolean {
  if (isAlternateForm || cannotTrainForCiv) return false;
  return totalCostAmount(effectiveCost) > 0;
}

export function clampUnitBatchCount(raw: number | string): number {
  const parsed = typeof raw === 'number' ? raw : Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(parsed) || parsed < UNIT_BATCH_MIN) return UNIT_BATCH_MIN;
  return Math.min(UNIT_BATCH_MAX, Math.floor(parsed));
}

export function computeUnitBatchPreview(
  unitCost: Cost,
  trainSeconds: number,
  rawCount: number,
  unitOrTrainCount: Pick<Unit, 'trainCount'> | number = 1,
): UnitBatchPreviewResult {
  const count = clampUnitBatchCount(rawCount);
  const trainCount = typeof unitOrTrainCount === 'number' ? Math.max(1, Math.floor(unitOrTrainCount)) : unitTrainCount(unitOrTrainCount);
  const totalCost: Cost = {};
  for (const key of RESOURCE_KEYS) {
    const val = unitCost[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      totalCost[key] = Math.round(val * count * 100) / 100;
    }
  }
  const safeSeconds = Number.isFinite(trainSeconds) && trainSeconds > 0 ? trainSeconds : 0;
  return {
    count,
    trainCount,
    totalUnits: count * trainCount,
    isPair: trainCount > 1,
    totalCost,
    totalSeconds: Math.round(safeSeconds * count * 100) / 100,
  };
}
