/** 阵容推荐人口预算单次核价、免费/付费解锁区分、费用/人口科技联动与 URL 语义复核（civFormations 动态分包子树内）。 */
import type { FormationBatchRole, FormationCatalog } from './civFormations';
import { applicableTrainingTechs, type TrainingCostTech } from './duelTrainingCost';
import {
  allocateFormationPop, FORMATION_AGE_DEFAULT_POP, FORMATION_BATCH_MAX_TOTAL,
  type FormationPopAllocationResult, type FormationPopRowConstraint,
} from './formationBatchAlloc';
import type { FormationBatchQuery, FormationBatchQueryValues } from './formationBatchRoute';
import {
  billRosterFromQuotedLines, type BatchCostTechOption, type BatchFreeUnlockInfo, type BatchUnlockOption,
  type BilledBatchRow, type FormationBatchInPlaceError, type FormationBatchPricingStatus,
  type FormationCostTotals, type QuotedBatchUnitLine,
} from './formationBatchTiers';
import { freeProductionTechs, productionBuildings } from './productionCatalog';
import { clampSaxonControlled } from './frontlineRoute';
import { makeSimContext } from './simulator';
import { unitTrainCount } from './trainBatch';
import { TRAINING_UNLOCK_GATES, TRAINING_UNLOCK_TECH_ID_SET } from './trainingUnlocks';
import { evaluateTrainTotal, mergeTrainTotalCostTech } from './trainTotal';
import type { Cost } from './types';
import { applicablePopSpaceTechs, resolveEffectiveUnitPopSpace, type PopSpaceTechOption, type UnitPopSpaceContext } from './unitPopulation';

export {
  billRosterFromQuotedLines, type BatchCostTechOption, type BatchFreeUnlockInfo, type BatchUnlockOption,
  type BilledBatchRow, type FormationBatchInPlaceError, type FormationBatchPricingStatus,
  type FormationCostTotals, type QuotedBatchUnitLine, type ResourceKey,
} from './formationBatchTiers';

export interface FreeGoldTechHint {
  readonly techId: number; readonly techZh: string; readonly selected: boolean;
  readonly affectedUnitIds: readonly number[]; readonly affectedUnitNames: readonly string[]; readonly text: string;
}
export interface BatchResearchCostItem {
  readonly techId: number; readonly zh: string; readonly cost: Cost;
  /** 该研究费服务于哪一个已选 ctech；科技自身时为同一 id，升级前置时为前置链中的 id。 */
  readonly forTechId: number;
}
export interface SingleLineupQuote {
  readonly unitIds: readonly number[]; readonly total: number; readonly minTotal: number;
  readonly pricingStatus: FormationBatchPricingStatus; readonly rows: readonly BilledBatchRow[] | null;
  readonly totals: FormationCostTotals | null; readonly unweightedSum: number | null; readonly goldSharePct: number | null;
  readonly totalQty: number; readonly totalPopUsed: number; readonly totalPopUsedMilli: number;
  readonly unspentPop: number; readonly unspentPopMilli: number;
  readonly totalDeliveredQty: number; readonly totalSurplusQty: number;
  readonly freeUnlocks: readonly BatchFreeUnlockInfo[]; readonly requiredUnlocks: readonly BatchUnlockOption[];
  readonly missingUnlocks: readonly BatchUnlockOption[]; readonly costTechOptions: readonly BatchCostTechOption[];
  readonly activePaidUnlockIds: readonly number[]; readonly activeCostTechIds: readonly number[];
  readonly freeGoldTechHints: readonly FreeGoldTechHint[]; readonly quotedLines: readonly QuotedBatchUnitLine[];
  readonly researchCostItems: readonly BatchResearchCostItem[]; readonly researchCostTotals: FormationCostTotals | null;
  readonly estimateProblems: readonly string[]; readonly unavailableReason: string | null;
  readonly allocation: FormationPopAllocationResult; readonly constraints: readonly FormationPopRowConstraint[];
}
export interface QuoteFormationBatchLineupInput {
  readonly civ: string; readonly age: 2 | 3 | 4; readonly unitIds: readonly number[];
  /** 军队人口预算；调用方必须已按时代默认值解析成数字。 */
  readonly total: number;
  readonly catalog: FormationCatalog; readonly activePaidUnlockIds?: readonly number[];
  readonly activeCostTechIds?: readonly number[]; readonly minQtyByUnit?: Readonly<Record<number, number>>;
  readonly batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
  /** 帝王自动稳态余军允许毫人口级小数预算；手动 URL n 仍必须为正整数。 */
  readonly allowFractionalBudget?: boolean;
  /** 仅帝王稳态同预算金差比较透传文明人口上限（如哥特 210）；默认保持 200（issue 2621）。 */
  readonly maxPop?: number;
  /** 撒克逊已控城镇中心与城堡数（0..4，缺省 0，issue 2636）。 */
  readonly saxonTcCastles?: number;
}
export interface FormationBatchEvaluation extends SingleLineupQuote {
  readonly civ: string; readonly age: 2 | 3 | 4; readonly maxTotal: number; readonly hasExplicitTotal: boolean;
  readonly saxonTcCastles?: number;
  readonly linkError: string | null; readonly inPlaceError: FormationBatchInPlaceError | null;
}
export interface EvaluateFormationBatchInput {
  readonly civ: string; readonly age: 2 | 3 | 4; readonly effectiveOurUnits: readonly number[];
  readonly catalog: FormationCatalog; readonly batchQuery?: FormationBatchQuery;
  readonly minQtyByUnit?: Readonly<Record<number, number>>; readonly batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
}

interface PopTechAggregate {
  readonly option: PopSpaceTechOption;
  readonly affectedUnitIds: number[];
}
interface BatchTechContext {
  readonly freeSet: ReadonlySet<number>; readonly freeUnlocks: readonly BatchFreeUnlockInfo[];
  readonly reqUnlockMap: ReadonlyMap<number, { zh: string; selectable: boolean; affectedUnitIds: number[] }>;
  readonly costTechMap: ReadonlyMap<number, TrainingCostTech>;
  readonly popTechMap: ReadonlyMap<number, PopTechAggregate>;
}

const uniqueSorted = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);
const RES_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;

function buildBatchTechContext(catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[]): BatchTechContext {
  const freeSet = freeProductionTechs(catalog, { civ, age });
  const freeUnlocks = TRAINING_UNLOCK_GATES
    .filter((g) => freeSet.has(g.techId) && unitIds.some((uid) => g.unitIds.includes(uid)))
    .map((g) => ({ techId: g.techId, zh: catalog.core.techById[g.techId]?.zh ?? `科技 ${g.techId}` }));

  const zeroProbe = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: [], rows: unitIds.map((unit) => ({ unit, qty: '1' })) });
  const reqUnlockMap = new Map<number, { zh: string; selectable: boolean; affectedUnitIds: number[] }>();
  zeroProbe.lines.forEach((line, i) => {
    if (line.status !== 'unavail' || line.needUnlockId === null || freeSet.has(line.needUnlockId)) return;
    const uid = unitIds[i]!, existing = reqUnlockMap.get(line.needUnlockId);
    if (existing) existing.affectedUnitIds.push(uid);
    else reqUnlockMap.set(line.needUnlockId, { zh: line.unlockName || (catalog.core.techById[line.needUnlockId]?.zh ?? `科技 ${line.needUnlockId}`), selectable: line.unlockSelectable, affectedUnitIds: [uid] });
  });

  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const costTechMap = new Map<number, TrainingCostTech>();
  const popTechMap = new Map<number, PopTechAggregate>();
  for (const uid of unitIds) {
    const unit = catalog.core.unitById[uid];
    if (!unit) continue;
    for (const item of applicableTrainingTechs(simCtx, unit, civ, age)) {
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(item.tech.id) && !freeSet.has(item.tech.id)) {
        costTechMap.set(item.tech.id, mergeTrainTotalCostTech(costTechMap.get(item.tech.id), item));
      }
    }
    for (const option of applicablePopSpaceTechs({ techs: catalog.core.techs, trees: catalog.trees }, unit, civ, age)) {
      if (TRAINING_UNLOCK_TECH_ID_SET.has(option.tech.id) || freeSet.has(option.tech.id)) continue;
      const existing = popTechMap.get(option.tech.id);
      if (existing) {
        if (!existing.affectedUnitIds.includes(uid)) existing.affectedUnitIds.push(uid);
      } else popTechMap.set(option.tech.id, { option, affectedUnitIds: [uid] });
    }
  }
  for (const agg of popTechMap.values()) agg.affectedUnitIds.sort((a, b) => a - b);
  return { freeSet, freeUnlocks, reqUnlockMap, costTechMap, popTechMap };
}

function detectFreeGoldTechHints(
  catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[],
  unitNameById: Readonly<Record<number, string>>, costTechOptions: readonly BatchCostTechOption[], activeCostTechIds: readonly number[],
  saxonTcCastles = 0,
): FreeGoldTechHint[] {
  const hints: FreeGoldTechHint[] = [], unlockProbeIds = TRAINING_UNLOCK_GATES.map((g) => g.techId);
  const stcOpt = civ === 'Saxons' && saxonTcCastles > 0 ? { saxonTcCastles } : {};
  for (const opt of costTechOptions) {
    if (opt.effectKind === 'pop-space' || !opt.supported || opt.partial) continue;
    const affectedUnitIds: number[] = [];
    for (const uid of unitIds) {
      const baseTechs = uniqueSorted([...unlockProbeIds, ...activeCostTechIds.filter((id) => id !== opt.techId)]);
      const before = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: baseTechs, rows: [{ unit: uid, qty: '1' }], ...stcOpt }).lines[0];
      const after = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: uniqueSorted([...baseTechs, opt.techId]), rows: [{ unit: uid, qty: '1' }], ...stcOpt }).lines[0];
      if ((before?.cost?.Gold ?? 0) > 0 && (after?.cost?.Gold ?? null) === 0) affectedUnitIds.push(uid);
    }
    if (!affectedUnitIds.length) continue;
    const affectedUnitNames = affectedUnitIds.map((uid) => unitNameById[uid] ?? `单位 ${uid}`);
    hints.push({
      techId: opt.techId, techZh: opt.zh, selected: opt.selected, affectedUnitIds, affectedUnitNames,
      text: `${opt.selected ? '已研究' : '研究'}${opt.zh}${opt.selected ? '，' : '后，'}${affectedUnitNames.join('、')}训练 0 金，升级费另计。`,
    });
  }
  return hints;
}

function nonZeroCost(cost: Cost | null | undefined): cost is Cost {
  return Boolean(cost && RES_KEYS.some((key) => (cost[key] ?? 0) > 0));
}

/** 已选 ctech 的可选研究费；沿 pre 升级前置闭包展开，并按 techId 全局去重，绝不并入训练费。 */
function collectResearchCostItems(costTechOptions: readonly BatchCostTechOption[], catalog: FormationCatalog): readonly BatchResearchCostItem[] {
  const items: BatchResearchCostItem[] = [];
  const emitted = new Set<number>();
  for (const opt of costTechOptions.filter((o) => o.selected).sort((a, b) => a.techId - b.techId)) {
    const chain: number[] = [];
    const seenInChain = new Set<number>();
    let cur = catalog.core.techById[opt.techId];
    while (cur && !seenInChain.has(cur.id)) {
      seenInChain.add(cur.id);
      chain.unshift(cur.id);
      cur = cur.pre != null ? catalog.core.techById[cur.pre] : undefined;
    }
    for (const techId of chain) {
      if (emitted.has(techId)) continue;
      emitted.add(techId);
      const tech = catalog.core.techById[techId];
      if (tech && nonZeroCost(tech.cost)) items.push({ techId, zh: tech.zh, cost: tech.cost, forTechId: opt.techId });
    }
  }
  return items;
}

function sumResearchCosts(items: readonly BatchResearchCostItem[]): FormationCostTotals | null {
  if (!items.length) return null;
  const total: FormationCostTotals = { Food: 0, Wood: 0, Gold: 0, Stone: 0 };
  for (const item of items) {
    for (const key of RES_KEYS) total[key] += item.cost[key] ?? 0;
  }
  for (const key of RES_KEYS) total[key] = Math.round(total[key] * 1000) / 1000;
  return total;
}

function popSpaceContext(catalog: FormationCatalog, age: 2 | 3 | 4): UnitPopSpaceContext {
  return { ...catalog.core, trees: catalog.trees, age };
}

/** 单一阵容唯一纯报价原语；allocation 失败时 rows/totals 严格为 null，绝不退化为伪 0 金。 */
export function quoteFormationBatchLineup({
  civ, age, unitIds, total, catalog, activePaidUnlockIds = [], activeCostTechIds = [], minQtyByUnit, batchRoleOverrides, allowFractionalBudget = false, maxPop, saxonTcCastles = 0,
}: QuoteFormationBatchLineupInput): SingleLineupQuote {
  const stc = civ === 'Saxons' ? clampSaxonControlled(saxonTcCastles) : 0;
  const unitNameById: Record<number, string> = {};
  for (const uid of unitIds) unitNameById[uid] = catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
  const context = buildBatchTechContext(catalog, civ, age, unitIds);
  const paidUnlockIds = uniqueSorted(activePaidUnlockIds), costTechIds = uniqueSorted(activeCostTechIds);

  const requiredUnlocks: BatchUnlockOption[] = [...context.reqUnlockMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([techId, info]) => ({
      techId, zh: info.zh, selectable: info.selectable, selected: paidUnlockIds.includes(techId),
      affectedUnitIds: info.affectedUnitIds, affectedUnitNames: info.affectedUnitIds.map((uid) => unitNameById[uid] ?? `单位 ${uid}`),
    }));
  const allEffectTechIds = uniqueSorted([...context.costTechMap.keys(), ...context.popTechMap.keys()]);
  const costTechOptions: BatchCostTechOption[] = allEffectTechIds.map((techId) => {
    const costItem = context.costTechMap.get(techId);
    const popItem = context.popTechMap.get(techId);
    const tech = costItem?.tech ?? popItem?.option.tech ?? catalog.core.techById[techId];
    return {
      techId,
      zh: tech?.zh ?? `科技 ${techId}`,
      supported: costItem?.supported ?? true,
      partial: Boolean(costItem?.partial),
      selected: costTechIds.includes(techId),
      effectKind: costItem && popItem ? 'both' : popItem ? 'pop-space' : 'cost',
      ...(popItem ? { affectedUnitIds: popItem.affectedUnitIds, effectivePopSpace: popItem.option.effectivePopSpace } : {}),
      ...(tech && nonZeroCost(tech.cost) ? { researchCost: tech.cost } : {}),
    };
  });

  const trainEval = evaluateTrainTotal(catalog, {
    civ, age, ageRaw: null, techs: [...paidUnlockIds, ...costTechIds], rows: unitIds.map((unit) => ({ unit, qty: '1' })),
    ...(stc > 0 ? { saxonTcCastles: stc } : {}),
  });
  const quotedLines: QuotedBatchUnitLine[] = unitIds.map((uid, i) => {
    const line = trainEval.lines[i], unit = catalog.core.unitById[uid];
    return {
      unitId: uid, unitZh: unit?.zh ?? `单位 ${uid}`, trainCount: unitTrainCount(unit), cost: line?.cost ?? null,
      notes: line?.notes ?? [], pricingProblems: line?.pricingProblems ?? [], status: line?.status ?? 'unavail',
      reason: line?.reason ?? '当前条件下不可训练。', needUnlockId: line?.needUnlockId ?? null,
      unlockName: line?.unlockName ?? '', unlockSelectable: line?.unlockSelectable ?? false,
    };
  });

  let pricingStatus: FormationBatchPricingStatus = 'exact', unavailableReason: string | null = null;
  const missingUnlocks = requiredUnlocks.filter((u) => !u.selected), estimateProblems: string[] = [];
  const unavailLines = quotedLines.filter((l) => l.status === 'unavail');
  if (unavailLines.length > 0) {
    if (missingUnlocks.length > 0 && unavailLines.every((l) => l.needUnlockId !== null)) pricingStatus = 'unlock-required';
    else { pricingStatus = 'unavailable'; unavailableReason = unavailLines[0]?.reason ?? '当前组合存在不可训练的兵种。'; }
  } else if (trainEval.incomplete || quotedLines.some((l) => l.cost === null)) {
    pricingStatus = 'estimate';
    for (const line of quotedLines) {
      if (line.cost === null) estimateProblems.push(`${line.unitZh}单价未核实`);
      for (const prob of line.pricingProblems) if (!estimateProblems.includes(prob)) estimateProblems.push(prob);
    }
    if (!estimateProblems.length) {
      for (const opt of costTechOptions) if (opt.selected && opt.effectKind !== 'pop-space' && (!opt.supported || opt.partial)) estimateProblems.push(`${opt.zh}含未解码费用效果，整队结果仅为估算。`);
    }
  }

  const popCtx = popSpaceContext(catalog, age);
  const constraints: FormationPopRowConstraint[] = unitIds.map((uid) => {
    const unit = catalog.core.unitById[uid];
    const role = batchRoleOverrides?.[String(uid)];
    return {
      unitId: uid,
      minQty: minQtyByUnit?.[uid] ?? 1,
      popPerUnit: resolveEffectiveUnitPopSpace(uid, civ, costTechIds, popCtx),
      trainCount: unitTrainCount(unit),
      ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}),
      unitZh: unitNameById[uid],
      ...(role !== undefined ? { role } : {}),
    };
  });
  const allocation = allocateFormationPop(age, total, constraints, {
    unitNameById, roleOverrides: batchRoleOverrides, requireIntegerBudget: !allowFractionalBudget,
    ...(maxPop !== undefined ? { maxPop } : {}),
  });
  const billed = allocation.ok ? billRosterFromQuotedLines(quotedLines, allocation.rows, allocation.totalPopUsedMilli) : null;
  const researchCostItems = collectResearchCostItems(costTechOptions, catalog);
  return {
    unitIds, total, minTotal: allocation.minPop, pricingStatus, rows: billed?.rows ?? null, totals: billed?.total ?? null,
    unweightedSum: billed?.unweightedSum ?? null, goldSharePct: billed?.goldSharePct ?? null,
    totalQty: allocation.ok ? allocation.rows.reduce((sum, row) => sum + row.qty, 0) : 0,
    totalPopUsed: billed?.totalPopUsed ?? 0, totalPopUsedMilli: billed?.totalPopUsedMilli ?? 0,
    unspentPop: allocation.ok ? allocation.unspentPop : 0, unspentPopMilli: allocation.ok ? allocation.unspentPopMilli : 0,
    totalDeliveredQty: billed?.totalDeliveredQty ?? 0, totalSurplusQty: billed?.totalSurplusQty ?? 0,
    freeUnlocks: context.freeUnlocks, requiredUnlocks, missingUnlocks, costTechOptions,
    activePaidUnlockIds: paidUnlockIds, activeCostTechIds: costTechIds,
    freeGoldTechHints: detectFreeGoldTechHints(catalog, civ, age, unitIds, unitNameById, costTechOptions, costTechIds, stc),
    quotedLines, researchCostItems, researchCostTotals: sumResearchCosts(researchCostItems),
    estimateProblems, unavailableReason, allocation, constraints,
  };
}

const DEFAULT_BATCH_VALUES: FormationBatchQueryValues = { hasExplicitTotal: false };
export const resolveFormationAgePopBudget = (age: 2 | 3 | 4, total: number | undefined): number => total ?? FORMATION_AGE_DEFAULT_POP[age];

/** URL 感知的一层薄封装：先校验链接内科技合法性，再调用唯一单真源报价。 */
export function evaluateFormationBatch({
  civ, age, effectiveOurUnits, catalog, batchQuery, minQtyByUnit, batchRoleOverrides,
}: EvaluateFormationBatchInput): FormationBatchEvaluation {
  let linkError: string | null = batchQuery?.kind === 'invalid' ? batchQuery.reason : null;
  const values: FormationBatchQueryValues = batchQuery?.kind === 'valid' ? batchQuery.values : DEFAULT_BATCH_VALUES;
  const context = buildBatchTechContext(catalog, civ, age, effectiveOurUnits);

  const activePaidUnlockIds: number[] = [], activeCostTechIds: number[] = [];
  if (!linkError && values.unlockTechIds?.length) {
    for (const tid of values.unlockTechIds) {
      const req = context.reqUnlockMap.get(tid);
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(tid) || context.freeSet.has(tid) || !req || !req.selectable) {
        linkError = '链接里的训练解锁条件与当前组合不符。'; break;
      }
      activePaidUnlockIds.push(tid);
    }
  }
  if (!linkError && values.costTechIds?.length) {
    for (const tid of values.costTechIds) {
      if (!context.costTechMap.has(tid) && !context.popTechMap.has(tid)) { linkError = '链接里的训练科技与当前组合不符。'; break; }
      activeCostTechIds.push(tid);
    }
  }

  const stc = civ === 'Saxons' && !linkError ? clampSaxonControlled(values.saxonTcCastles) : 0;
  const quote = quoteFormationBatchLineup({
    civ, age, unitIds: effectiveOurUnits,
    total: resolveFormationAgePopBudget(age, linkError ? undefined : values.total), catalog,
    activePaidUnlockIds: linkError ? [] : activePaidUnlockIds, activeCostTechIds: linkError ? [] : activeCostTechIds,
    minQtyByUnit, batchRoleOverrides,
    ...(stc > 0 ? { saxonTcCastles: stc } : {}),
  });

  let inPlaceError: FormationBatchInPlaceError | null = null;
  if (!linkError && !quote.allocation.ok) {
    if (quote.allocation.code === 'below-min') {
      inPlaceError = { kind: 'total-out-of-range', message: quote.allocation.message, minTotal: quote.allocation.minPop, suggestedTotal: quote.allocation.suggestedPop ?? quote.allocation.minPop };
    } else linkError = quote.allocation.message;
  }
  if (!linkError) {
    const probe = evaluateTrainTotal(catalog, {
      civ, age, ageRaw: null, techs: [...quote.activePaidUnlockIds, ...quote.activeCostTechIds],
      rows: effectiveOurUnits.map((unit) => ({ unit, qty: '1' })),
    });
    if (probe.invalidTechIds.length > 0) linkError = '链接里的训练科技与当前组合不符。';
  }
  return {
    ...quote, civ, age, maxTotal: FORMATION_BATCH_MAX_TOTAL, hasExplicitTotal: !linkError && values.hasExplicitTotal,
    ...(stc > 0 ? { saxonTcCastles: stc } : {}),
    linkError, inPlaceError,
  };
}

/** 按当前解锁状态查单行可用训练建筑。 */
export function allowedProductionSitesForUnit(
  catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitId: number, activePaidUnlockIds: readonly number[],
): number[] {
  const unit = catalog.core.unitById[unitId];
  return unit ? productionBuildings(catalog, { civ, age, walk: 3, farm: 1, techs: [...activePaidUnlockIds], rows: [] }, unit) : [];
}
