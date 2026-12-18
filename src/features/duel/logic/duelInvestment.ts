/** 单位 PK 卡头投入读数：严格复用训练价、成对批次、加权与混编建筑/驻军成本。 */
import { costSum } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { fmtClock } from '../../../domain/realCost';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedSideInput } from '../../../domain/mixedDuelParams';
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

export interface MixedSummaryBreakdownItem {
  readonly key: 'field' | 'buildings' | 'garrison';
  readonly label: string | null;
  readonly value: string;
}

export interface MixedSummaryViewModel {
  readonly kind: 'pending' | 'empty' | 'invalid' | 'pure-field' | 'field-buildings' | 'pure-building';
  readonly isPureField: boolean;
  readonly kindLabel: string;
  readonly extraRowsLabel: string | null;
  readonly compItems: readonly string[];
  readonly countLabel: '野战兵力' | '配置实体';
  readonly countValue: string;
  readonly countInvalid: boolean;
  readonly investmentValue: string;
  readonly investmentInvalid: boolean;
  readonly techInvalid: boolean;
  readonly breakdownItems: readonly MixedSummaryBreakdownItem[];
  readonly showWarning: boolean;
}

const MIXED_MAX_FIELD_UNITS = 200;
const MIXED_TECH_ERROR_FIELD_RE = /^mix-[ab]-(?:techs|invalid-tech-summary|tech-conditions-summary)$/;

export function isMixedTechErrorField(field: string): boolean {
  return MIXED_TECH_ERROR_FIELD_RE.test(field);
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
  const buildings = input.buildings ?? [];
  if (input.rows.length === 0 && buildings.length === 0) out.complete = false;
  if (input.rows.length > 3 || buildings.length > MIXED_MAX_BUILDINGS_PER_SIDE) out.complete = false;
  if (view.errors.some((error) => !isMixedTechErrorField(error.field))) out.complete = false;

  const seenUids = new Set<string>();
  let fieldQtySum = 0;
  input.rows.forEach((row, index) => {
    const qty = /^[1-9]\d*$/.test(row.qty) && Number.isSafeInteger(Number(row.qty)) ? Number(row.qty) : 0;
    const resolved = view.rows[index]?.resolved;
    if (!qty || qty > MIXED_MAX_FIELD_UNITS || !resolved || seenUids.has(row.uid)) {
      out.complete = false;
      return;
    }
    seenUids.add(row.uid);
    fieldQtySum += qty;
    const batches = batchesForQty(qty, unitTrainCount(resolved.owner));
    addCostAcc(out.field, resolved.training.price.cost, batches);
  });
  if (input.rows.length > 0 && fieldQtySum > MIXED_MAX_FIELD_UNITS) out.complete = false;

  buildings.forEach((_building, index) => {
    const bldgView = view.buildings?.[index];
    const slot = bldgView?.slot;
    if (!slot || bldgView.errors.length > 0) {
      out.complete = false;
      return;
    }
    addCostAcc(out.buildings, slot.fighter.cost, 1);
    const garrisonRows = bldgView.garrisonRows ?? [];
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

export function formatCostParts(cost: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (!cost.total) return '0';
  const parts: string[] = [];
  if (cost.Food) parts.push(`${formatHp(cost.Food)}食`);
  if (cost.Wood) parts.push(`${formatHp(cost.Wood)}木`);
  if (cost.Gold) parts.push(`${formatHp(cost.Gold)}金`);
  if (cost.Stone) parts.push(`${formatHp(cost.Stone)}石`);
  return parts.length ? parts.join(' + ') : '0';
}

export function formatCostAcc(cost: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (!cost.total) return '0';
  const parts = formatCostParts(cost);
  const count = [cost.Food, cost.Wood, cost.Gold, cost.Stone].filter(Boolean).length;
  return count > 1 ? `${formatHp(cost.total)}（${parts}）` : parts;
}

export function buildMixedSummaryViewModel(
  input: MixedSideInput,
  view: MixedSideView,
  investment: MixedInvestment,
  pending = false,
): MixedSummaryViewModel {
  if (pending) {
    return {
      kind: 'pending',
      isPureField: false,
      kindLabel: '',
      extraRowsLabel: null,
      compItems: [],
      countLabel: '配置实体',
      countValue: '',
      countInvalid: false,
      investmentValue: '',
      investmentInvalid: false,
      techInvalid: false,
      breakdownItems: [],
      showWarning: false,
    };
  }

  const isEmpty = input.rows.length === 0 && (input.buildings?.length ?? 0) === 0;
  if (isEmpty) {
    return {
      kind: 'empty',
      isPureField: false,
      kindLabel: '待配置',
      extraRowsLabel: null,
      compItems: [],
      countLabel: '配置实体',
      countValue: '待修正',
      countInvalid: true,
      investmentValue: '暂无法核算',
      investmentInvalid: true,
      techInvalid: true,
      breakdownItems: [],
      showWarning: true,
    };
  }

  const isValidSide = Boolean(view.army);
  if (!isValidSide) {
    const isTechOnlyInvalid = view.errors.length > 0 && view.errors.every((error) => isMixedTechErrorField(error.field));
    const keepInvestment = isTechOnlyInvalid && investment.complete;
    return {
      kind: 'invalid',
      isPureField: false,
      kindLabel: '配置待修正',
      extraRowsLabel: null,
      compItems: [],
      countLabel: '配置实体',
      countValue: '待修正',
      countInvalid: true,
      investmentValue: keepInvestment ? formatHp(investment.total.total) : '暂无法核算',
      investmentInvalid: !keepInvestment,
      techInvalid: true,
      breakdownItems: [],
      showWarning: true,
    };
  }

  const fieldTotal = view.entityCounts?.fieldTotal ?? 0;
  const buildingCount = view.entityCounts?.buildingCount ?? 0;
  const combatGarrisonCount = view.entityCounts?.combatGarrisonCount ?? 0;
  const relicCount = view.entityCounts?.relicCount ?? 0;
  const entityTotal = view.entityCounts?.entityTotal ?? fieldTotal + buildingCount + combatGarrisonCount;
  const extraRows = Math.max(0, input.rows.length - 1);
  const extraRowsLabel = extraRows > 0 ? `另 ${extraRows} 行` : null;
  const isPureField = isValidSide && fieldTotal > 0 && buildingCount === 0 && combatGarrisonCount === 0 && relicCount === 0;
  const investmentValue = investment.complete ? formatHp(investment.total.total) : '暂无法核算';
  const investmentInvalid = !investment.complete;

  if (isPureField) {
    return {
      kind: 'pure-field',
      isPureField: true,
      kindLabel: '纯野战',
      extraRowsLabel,
      compItems: [],
      countLabel: '野战兵力',
      countValue: `${fieldTotal} 名`,
      countInvalid: false,
      investmentValue,
      investmentInvalid,
      techInvalid: false,
      breakdownItems: investment.complete ? [{ key: 'field', label: null, value: formatCostParts(investment.field) }] : [],
      showWarning: false,
    };
  }

  if (fieldTotal > 0) {
    const compItems = [`${fieldTotal} 野战`, `${buildingCount} 建筑`];
    if (combatGarrisonCount > 0) compItems.push(`${combatGarrisonCount} 驻军`);
    if (relicCount > 0) compItems.push(`${relicCount} 圣物`);
    const breakdownItems: MixedSummaryBreakdownItem[] = [];
    if (investment.complete) {
      breakdownItems.push({ key: 'field', label: '野战', value: formatCostAcc(investment.field) });
      breakdownItems.push({ key: 'buildings', label: '建筑', value: formatCostAcc(investment.buildings) });
      if (combatGarrisonCount > 0) breakdownItems.push({ key: 'garrison', label: '驻军', value: formatCostAcc(investment.garrison) });
    }
    return {
      kind: 'field-buildings',
      isPureField: false,
      kindLabel: '阵地混编',
      extraRowsLabel,
      compItems,
      countLabel: '配置实体',
      countValue: `${entityTotal} 个`,
      countInvalid: false,
      investmentValue,
      investmentInvalid,
      techInvalid: false,
      breakdownItems,
      showWarning: false,
    };
  }

  const compItems: string[] = [];
  if (combatGarrisonCount > 0) {
    compItems.push(`${buildingCount} 建筑`, `${combatGarrisonCount} 驻军`);
  }
  if (relicCount > 0) compItems.push(`${relicCount} 圣物`);
  const breakdownItems: MixedSummaryBreakdownItem[] = [];
  if (investment.complete) {
    if (combatGarrisonCount > 0) {
      breakdownItems.push({ key: 'buildings', label: '建筑', value: formatCostAcc(investment.buildings) });
      breakdownItems.push({ key: 'garrison', label: '驻军', value: formatCostAcc(investment.garrison) });
    } else {
      breakdownItems.push({ key: 'buildings', label: '建筑', value: formatCostParts(investment.buildings) });
    }
  }
  return {
    kind: 'pure-building',
    isPureField: false,
    kindLabel: '纯建筑',
    extraRowsLabel: null,
    compItems,
    countLabel: '配置实体',
    countValue: `${entityTotal} 个`,
    countInvalid: false,
    investmentValue,
    investmentInvalid,
    techInvalid: false,
    breakdownItems,
    showWarning: false,
  };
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
