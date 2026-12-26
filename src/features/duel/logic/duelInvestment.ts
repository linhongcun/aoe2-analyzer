/** 单位 PK 卡头投入读数：严格复用训练价、成对批次、加权与混编建筑/驻军成本。 */
import { costSum } from '../../../domain/duel';
import type { Mode } from '../../../domain/duelState';
import { formatHp } from '../../../domain/hpFormat';
import { MIXED_MAX_BUILDINGS_PER_SIDE, type MixedSideInput } from '../../../domain/mixedDuelParams';
import { fmtClock } from '../../../domain/realCost';
import { batchesForQty, unitTrainCount } from '../../../domain/trainBatch';
import type { Cost } from '../../../domain/types';
import { formatWeighted, weightedCost } from '../../../domain/weightedCost';
import type { Resolved } from './duelSide';
import type { MixedSideView } from './mixedDuel';

export interface CostAcc { Food: number; Wood: number; Gold: number; Stone: number; total: number }
export interface SingleInvestment { batches: number; rawTotal: number; weightedTotal: number; pairBatchSize: number }
export interface MixedInvestment { field: CostAcc; buildings: CostAcc; garrison: CostAcc; total: CostAcc; complete: boolean }
export interface MixedSummaryBreakdownItem { readonly key: 'field' | 'buildings' | 'garrison'; readonly label: string | null; readonly value: string }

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
export const isMixedTechErrorField = (field: string): boolean => MIXED_TECH_ERROR_FIELD_RE.test(field);
const emptyAcc = (): CostAcc => ({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 });

export function addCostAcc(acc: CostAcc, cost: Cost | undefined, mult = 1): void {
  if (!cost || mult <= 0) return;
  const f = (cost.Food ?? 0) * mult, w = (cost.Wood ?? 0) * mult, g = (cost.Gold ?? 0) * mult, s = (cost.Stone ?? 0) * mult;
  acc.Food += f; acc.Wood += w; acc.Gold += g; acc.Stone += s; acc.total += f + w + g + s;
}

export function singleSideInvestment(side: Resolved, mode: Mode, count: number | null, budgetBatches: number | null): SingleInvestment | null {
  if (count === null || count < 0) return null;
  const tc = unitTrainCount(side.owner);
  const batches = mode === '1' ? 1 : mode === 'n' ? batchesForQty(count, tc) : (budgetBatches ?? 0);
  if (!Number.isFinite(batches) || batches < 0) return null;
  return {
    batches,
    rawTotal: Math.round(batches * costSum(side.training.price.cost) * 100) / 100,
    weightedTotal: Math.round(batches * weightedCost(side.training.price.cost) * 100) / 100,
    pairBatchSize: tc,
  };
}

export function mixedSideInvestment(view: MixedSideView, input: MixedSideInput): MixedInvestment {
  const out: MixedInvestment = { field: emptyAcc(), buildings: emptyAcc(), garrison: emptyAcc(), total: emptyAcc(), complete: true };
  const buildings = input.buildings ?? [];
  if ((input.rows.length === 0 && buildings.length === 0) || input.rows.length > 3 || buildings.length > MIXED_MAX_BUILDINGS_PER_SIDE || view.errors.some((e) => !isMixedTechErrorField(e.field))) {
    out.complete = false;
  }
  const seenUids = new Set<string>();
  let fieldQtySum = 0;
  input.rows.forEach((row, index) => {
    const qty = /^[1-9]\d*$/.test(row.qty) && Number.isSafeInteger(Number(row.qty)) ? Number(row.qty) : 0;
    const resolved = view.rows[index]?.resolved;
    if (!qty || qty > MIXED_MAX_FIELD_UNITS || !resolved || seenUids.has(row.uid)) { out.complete = false; return; }
    seenUids.add(row.uid);
    fieldQtySum += qty;
    addCostAcc(out.field, resolved.training.price.cost, batchesForQty(qty, unitTrainCount(resolved.owner)));
    if (row.garrison) {
      const rg = view.rows[index]?.ramGarrison;
      if (!rg?.valid || !rg.resolved || rg.countPerRam < 1) {
        out.complete = false;
      } else {
        const garBatch = unitTrainCount(rg.resolved.owner);
        addCostAcc(out.garrison, rg.resolved.training.price.cost, batchesForQty(qty * rg.countPerRam, garBatch));
      }
    }
  });
  if (input.rows.length > 0 && fieldQtySum > MIXED_MAX_FIELD_UNITS) out.complete = false;

  buildings.forEach((_b, index) => {
    const bldgView = view.buildings?.[index];
    const slot = bldgView?.slot;
    if (!slot || bldgView.errors.length > 0) { out.complete = false; return; }
    addCostAcc(out.buildings, slot.fighter.cost, 1);
    const garrisonRows = bldgView.garrisonRows ?? [];
    for (const group of slot.garrison ?? []) {
      const row = garrisonRows.find((item) => item.valid && item.canonicalId === group.uid);
      if (row?.isRelic) continue;
      const batchSize = unitTrainCount(row?.unit);
      addCostAcc(out.garrison, group.fighter.cost, batchesForQty(group.count, batchSize) * batchSize);
    }
  });
  for (const key of ['Food', 'Wood', 'Gold', 'Stone', 'total'] as const) out.total[key] = out.field[key] + out.buildings[key] + out.garrison[key];
  return out;
}

export function formatCostParts(cost: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (!cost.total) return '0';
  const parts = ([[cost.Food, '食'], [cost.Wood, '木'], [cost.Gold, '金'], [cost.Stone, '石']] as const)
    .filter(([v]) => Boolean(v))
    .map(([v, u]) => `${formatHp(v)}${u}`);
  return parts.length ? parts.join(' + ') : '0';
}

export function formatCostAcc(cost: Pick<CostAcc, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'total'>): string {
  if (!cost.total) return '0';
  const parts = formatCostParts(cost);
  return [cost.Food, cost.Wood, cost.Gold, cost.Stone].filter(Boolean).length > 1 ? `${formatHp(cost.total)}（${parts}）` : parts;
}

const makeSummaryVm = (overrides: Partial<MixedSummaryViewModel> & Pick<MixedSummaryViewModel, 'kind'>): MixedSummaryViewModel => ({
  isPureField: false, kindLabel: '', extraRowsLabel: null, compItems: [], countLabel: '配置实体', countValue: '',
  countInvalid: false, investmentValue: '', investmentInvalid: false, techInvalid: false, breakdownItems: [], showWarning: false,
  ...overrides,
});

export function buildMixedSummaryViewModel(input: MixedSideInput, view: MixedSideView, investment: MixedInvestment, pending = false): MixedSummaryViewModel {
  if (pending) return makeSummaryVm({ kind: 'pending' });
  if (input.rows.length === 0 && (input.buildings?.length ?? 0) === 0) {
    return makeSummaryVm({ kind: 'empty', kindLabel: '待配置', countValue: '待修正', countInvalid: true, investmentValue: '暂无法核算', investmentInvalid: true, techInvalid: true, showWarning: true });
  }
  if (!view.army) {
    const keepInv = view.errors.length > 0 && view.errors.every((e) => isMixedTechErrorField(e.field)) && investment.complete;
    return makeSummaryVm({ kind: 'invalid', kindLabel: '配置待修正', countValue: '待修正', countInvalid: true, investmentValue: keepInv ? formatHp(investment.total.total) : '暂无法核算', investmentInvalid: !keepInv, techInvalid: true, showWarning: true });
  }
  const { fieldTotal = 0, buildingCount = 0, combatGarrisonCount = 0, relicCount = 0, ramGarrisonTotal = 0 } = view.entityCounts ?? {};
  const entityTotal = view.entityCounts?.entityTotal ?? fieldTotal + buildingCount + combatGarrisonCount + ramGarrisonTotal;
  const extraRows = Math.max(0, input.rows.length - 1);
  const extraRowsLabel = extraRows > 0 ? `另 ${extraRows} 行` : null;
  const investmentValue = investment.complete ? formatHp(investment.total.total) : '暂无法核算';
  const investmentInvalid = !investment.complete;

  if (fieldTotal > 0 && buildingCount === 0 && combatGarrisonCount === 0 && relicCount === 0 && ramGarrisonTotal === 0) {
    return makeSummaryVm({
      kind: 'pure-field', isPureField: true, kindLabel: '纯野战', extraRowsLabel, countLabel: '野战兵力', countValue: `${fieldTotal} 名`,
      investmentValue, investmentInvalid, breakdownItems: investment.complete ? [{ key: 'field', label: null, value: formatCostParts(investment.field) }] : [],
    });
  }
  if (fieldTotal > 0) {
    const kindLabel = buildingCount > 0 ? '阵地混编' : '驻车混编';
    const hasAnyGar = combatGarrisonCount > 0 || ramGarrisonTotal > 0;
    const garLabel = combatGarrisonCount > 0 ? '驻军' : '驻车';
    const compItems = [
      `${fieldTotal} 野战`,
      ...(buildingCount > 0 ? [`${buildingCount} 建筑`] : []),
      ...(combatGarrisonCount > 0 ? [`${combatGarrisonCount} 驻军`] : []),
      ...(ramGarrisonTotal > 0 ? [`驻车 ${ramGarrisonTotal} 名`] : []),
      ...(relicCount > 0 ? [`${relicCount} 圣物`] : []),
    ];
    const breakdownItems: MixedSummaryBreakdownItem[] = investment.complete
      ? [
          { key: 'field', label: '野战', value: formatCostAcc(investment.field) },
          ...(buildingCount > 0 ? [{ key: 'buildings' as const, label: '建筑', value: formatCostAcc(investment.buildings) }] : []),
          ...(hasAnyGar ? [{ key: 'garrison' as const, label: garLabel, value: formatCostAcc(investment.garrison) }] : []),
        ]
      : [];
    return makeSummaryVm({ kind: 'field-buildings', kindLabel, extraRowsLabel, compItems, countValue: `${entityTotal} 个`, investmentValue, investmentInvalid, breakdownItems });
  }
  const compItems = [...(combatGarrisonCount > 0 ? [`${buildingCount} 建筑`, `${combatGarrisonCount} 驻军`] : []), ...(relicCount > 0 ? [`${relicCount} 圣物`] : [])];
  const breakdownItems: MixedSummaryBreakdownItem[] = investment.complete
    ? combatGarrisonCount > 0
      ? [{ key: 'buildings', label: '建筑', value: formatCostAcc(investment.buildings) }, { key: 'garrison', label: '驻军', value: formatCostAcc(investment.garrison) }]
      : [{ key: 'buildings', label: '建筑', value: formatCostParts(investment.buildings) }]
    : [];
  return makeSummaryVm({ kind: 'pure-building', kindLabel: '纯建筑', compItems, countValue: `${entityTotal} 个`, investmentValue, investmentInvalid, breakdownItems });
}

export const formatSingleInvestment = (investment: SingleInvestment | null, mode: Mode): string =>
  !investment ? '—' : mode === 'w' ? `${formatWeighted(investment.weightedTotal)} 加权（原资源 ${formatHp(investment.rawTotal)}）` : formatHp(investment.rawTotal);

export function singleInvestmentText(investment: SingleInvestment | null, mode: Mode, unitSec = 0, vils = 1): string {
  if (!investment) return '—';
  if (mode === 'w') return `${formatWeighted(investment.weightedTotal)} 加权（原资源 ${formatHp(investment.rawTotal)}）`;
  return mode === 't' && unitSec > 0 && vils > 0 ? `${formatHp(investment.rawTotal)}（折算用时 ${fmtClock((investment.batches * unitSec) / vils)}）` : formatHp(investment.rawTotal);
}

export const singleInvestmentPrimaryText = (investment: SingleInvestment | null, mode: Mode): string =>
  !investment ? '—' : mode === 'w' ? `${formatWeighted(investment.weightedTotal)} 加权` : formatHp(investment.rawTotal);

export function singleInvestmentDetailText(investment: SingleInvestment | null, mode: Mode, unitSec = 0, vils = 1): string | null {
  if (!investment) return null;
  const pair = investment.pairBatchSize > 1 ? `${formatHp(investment.batches)} 批计费` : null;
  if (mode === 'w') return [pair, `原资源 ${formatHp(investment.rawTotal)}`].filter(Boolean).join(' · ');
  if (mode === 't' && unitSec > 0 && vils > 0) return [pair, `折算用时 ${fmtClock((investment.batches * unitSec) / vils)}`, `原资源 ${formatHp(investment.rawTotal)}`].filter(Boolean).join(' · ');
  return pair;
}
