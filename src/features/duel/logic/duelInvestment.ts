/** 单位 PK 卡头投入读数：严格复用训练价、成对批次、加权与混编建筑/驻军成本。 */
import { costSum } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { fmtClock } from '../../../domain/realCost';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { batchesForQty, unitTrainCount } from '../../../domain/trainBatch';
import type { Cost } from '../../../domain/types';
import { formatWeighted, weightedCost } from '../../../domain/weightedCost';
import type { Mode } from '../../../domain/duelState';
import type { Resolved } from './duelSide';
import type { MixedSideView } from './mixedDuel';

export interface CostAcc {
  Food: number;
  Wood: number;
  Gold: number;
  Stone: number;
  total: number;
}

export interface SingleInvestment {
  batches: number;
  rawTotal: number;
  weightedTotal: number;
  pairBatchSize: number;
}

export interface MixedInvestment {
  field: CostAcc;
  buildings: CostAcc;
  garrison: CostAcc;
  total: CostAcc;
  complete: boolean;
}

const emptyAcc = (): CostAcc => ({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 });

export function addCostAcc(acc: CostAcc, cost: Cost | undefined, mult = 1): void {
  if (!cost || mult <= 0) return;
  const f = (cost.Food ?? 0) * mult;
  const w = (cost.Wood ?? 0) * mult;
  const g = (cost.Gold ?? 0) * mult;
  const s = (cost.Stone ?? 0) * mult;
  acc.Food += f;
  acc.Wood += w;
  acc.Gold += g;
  acc.Stone += s;
  acc.total += f + w + g + s;
}

export function singleSideInvestment(side: Resolved, mode: Mode, count: number | null, budgetBatches: number | null): SingleInvestment | null {
  if (count === null || count < 0) return null;
  const tc = unitTrainCount(side.owner);
  const batches = mode === '1' ? 1 : mode === 'n' ? batchesForQty(count, tc) : (budgetBatches ?? 0);
  if (!Number.isFinite(batches) || batches < 0) return null;
  const rawUnit = costSum(side.training.price.cost);
  const weightedUnit = weightedCost(side.training.price.cost);
  return {
    batches,
    rawTotal: Math.round(batches * rawUnit * 100) / 100,
    weightedTotal: Math.round(batches * weightedUnit * 100) / 100,
    pairBatchSize: tc,
  };
}

export function mixedSideInvestment(view: MixedSideView, input: MixedSideInput): MixedInvestment {
  const out: MixedInvestment = { field: emptyAcc(), buildings: emptyAcc(), garrison: emptyAcc(), total: emptyAcc(), complete: true };
  input.rows.forEach((row, index) => {
    const qty = /^[1-9]\d*$/.test(row.qty) ? Number(row.qty) : 0;
    const resolved = view.rows[index]?.resolved;
    if (!qty || !resolved) {
      if (row.uid || row.qty) out.complete = false;
      return;
    }
    const batches = batchesForQty(qty, unitTrainCount(resolved.owner));
    addCostAcc(out.field, resolved.training.price.cost, batches);
  });
  (input.buildings ?? []).forEach((_building, index) => {
    const slot = view.buildings?.[index]?.slot;
    if (!slot) {
      out.complete = false;
      return;
    }
    addCostAcc(out.buildings, slot.fighter.cost, 1);
    const garrisonRows = view.buildings?.[index]?.garrisonRows ?? [];
    for (const group of slot.garrison ?? []) {
      const row = garrisonRows.find((item) => item.valid && item.canonicalId === group.uid);
      if (row?.isRelic) continue;
      const batchSize = unitTrainCount(row?.unit);
      addCostAcc(out.garrison, group.fighter.cost, batchesForQty(group.count, batchSize) * batchSize);
    }
  });
  for (const key of ['Food', 'Wood', 'Gold', 'Stone', 'total'] as const) {
    out.total[key] = out.field[key] + out.buildings[key] + out.garrison[key];
  }
  return out;
}

export function formatCostAcc(cost: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (!cost.total) return '0';
  const parts: string[] = [];
  if (cost.Food) parts.push(`${formatHp(cost.Food)}食`);
  if (cost.Wood) parts.push(`${formatHp(cost.Wood)}木`);
  if (cost.Gold) parts.push(`${formatHp(cost.Gold)}金`);
  if (cost.Stone) parts.push(`${formatHp(cost.Stone)}石`);
  return parts.length > 1 ? `${formatHp(cost.total)}（${parts.join(' + ')}）` : parts[0]!;
}

export function formatSingleInvestment(investment: SingleInvestment | null, mode: Mode): string {
  if (!investment) return '—';
  if (mode === 'w') return `${formatWeighted(investment.weightedTotal)} 加权（原资源 ${formatHp(investment.rawTotal)}）`;
  return formatHp(investment.rawTotal);
}

export function singleInvestmentText(investment: SingleInvestment | null, mode: Mode, unitSec = 0, vils = 1): string {
  if (!investment) return '—';
  if (mode === 'w') return `${formatWeighted(investment.weightedTotal)} 加权（原资源 ${formatHp(investment.rawTotal)}）`;
  if (mode === 't' && unitSec > 0 && vils > 0) {
    return `${formatHp(investment.rawTotal)}（折算用时 ${fmtClock((investment.batches * unitSec) / vils)}）`;
  }
  return formatHp(investment.rawTotal);
}

export function singleInvestmentPrimaryText(investment: SingleInvestment | null, mode: Mode): string {
  if (!investment) return '—';
  return mode === 'w' ? `${formatWeighted(investment.weightedTotal)} 加权` : formatHp(investment.rawTotal);
}

export function singleInvestmentDetailText(investment: SingleInvestment | null, mode: Mode, unitSec = 0, vils = 1): string | null {
  if (!investment) return null;
  const pair = investment.pairBatchSize > 1 ? `${formatHp(investment.batches)} 批计费` : null;
  if (mode === 'w') return [pair, `原资源 ${formatHp(investment.rawTotal)}`].filter(Boolean).join(' · ');
  if (mode === 't' && unitSec > 0 && vils > 0) {
    return [pair, `折算用时 ${fmtClock((investment.batches * unitSec) / vils)}`, `原资源 ${formatHp(investment.rawTotal)}`].filter(Boolean).join(' · ');
  }
  return pair;
}
