/**
 * 阵容推荐同兵量单次核价、免费/付费解锁区分、费用科技联动与 URL 语义复核。
 * 位于 civFormations.ts 动态分包子树内，严禁被 UI 层静态导入。
 */
import type { FormationBatchRole, FormationCatalog } from './civFormations';
import { applicableTrainingTechs, type TrainingCostTech } from './duelTrainingCost';
import {
  allocateFormationBatchBaseline,
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
  type FormationAllocationResult,
  type FormationBatchRowConstraint,
} from './formationBatchAlloc';
import type { FormationBatchQuery, FormationBatchQueryValues, FormationRosterPair } from './formationBatchRoute';
import {
  billRosterFromQuotedLines,
  type BatchCostTechOption,
  type BatchFreeUnlockInfo,
  type BatchUnlockOption,
  type FormationBatchInPlaceError,
  type FormationBatchPricingStatus,
  type FormationCostTotals,
  type QuotedBatchUnitLine,
} from './formationBatchTiers';
import type { OptionalFieldDropSpec } from './formationCounters';
import { freeProductionTechs, productionBuildings } from './production';
import { makeSimContext } from './simulator';
import { unitTrainCount } from './trainBatch';
import { TRAINING_UNLOCK_GATES, TRAINING_UNLOCK_TECH_ID_SET } from './trainingUnlocks';
import { evaluateTrainTotal, mergeTrainTotalCostTech } from './trainTotal';

export {
  billRosterFromQuotedLines,
  type BatchCostTechOption,
  type BatchFreeUnlockInfo,
  type BatchUnlockOption,
  type BilledBatchRow,
  type FormationBatchInPlaceError,
  type FormationBatchPricingStatus,
  type FormationCostTotals,
  type QuotedBatchUnitLine,
  type ResourceKey,
} from './formationBatchTiers';

export interface FreeGoldTechHint {
  readonly techId: number;
  readonly techZh: string;
  readonly selected: boolean;
  readonly affectedUnitIds: readonly number[];
  readonly affectedUnitNames: readonly string[];
  readonly text: string;
}

export interface SingleLineupQuote {
  readonly unitIds: readonly number[];
  readonly total: number;
  readonly minTotal: number;
  readonly pricingStatus: FormationBatchPricingStatus;
  readonly rows: readonly import('./formationBatchTiers').BilledBatchRow[] | null;
  readonly totals: FormationCostTotals | null;
  readonly unweightedSum: number | null;
  readonly goldSharePct: number | null;
  readonly totalDeliveredQty: number;
  readonly totalSurplusQty: number;
  readonly freeUnlocks: readonly BatchFreeUnlockInfo[];
  readonly requiredUnlocks: readonly BatchUnlockOption[];
  readonly missingUnlocks: readonly BatchUnlockOption[];
  readonly costTechOptions: readonly BatchCostTechOption[];
  readonly activePaidUnlockIds: readonly number[];
  readonly activeCostTechIds: readonly number[];
  readonly freeGoldTechHints: readonly FreeGoldTechHint[];
  readonly quotedLines: readonly QuotedBatchUnitLine[];
  readonly estimateProblems: readonly string[];
  readonly unavailableReason: string | null;
  readonly allocation: FormationAllocationResult;
  readonly constraints: readonly FormationBatchRowConstraint[];
}

export interface QuoteFormationBatchLineupInput {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly unitIds: readonly number[];
  readonly total: number;
  readonly catalog: FormationCatalog;
  readonly activePaidUnlockIds?: readonly number[];
  readonly activeCostTechIds?: readonly number[];
  readonly locks?: readonly FormationRosterPair[];
  readonly allowedDonorIdsByUnit?: Readonly<Record<number, readonly number[]>>;
  readonly minQtyByUnit?: Readonly<Record<number, number>>;
  readonly batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
}

export interface FormationBatchEvaluation extends SingleLineupQuote {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly maxTotal: number;
  readonly linkError: string | null;
  readonly inPlaceError: FormationBatchInPlaceError | null;
  readonly lockableUnitIds: readonly number[];
  readonly activeLocks: readonly FormationRosterPair[];
}

export interface EvaluateFormationBatchInput {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly effectiveOurUnits: readonly number[];
  readonly catalog: FormationCatalog;
  readonly batchQuery?: FormationBatchQuery;
  readonly optionalFieldDrop?: OptionalFieldDropSpec;
  readonly adopted?: boolean;
  readonly fieldDropActive?: boolean;
  readonly allowedDonorIdsByUnit?: Readonly<Record<number, readonly number[]>>;
  readonly minQtyByUnit?: Readonly<Record<number, number>>;
  readonly batchRoleOverrides?: Readonly<Record<string, FormationBatchRole>>;
}

interface BatchTechContext {
  readonly freeSet: ReadonlySet<number>;
  readonly freeUnlocks: readonly BatchFreeUnlockInfo[];
  readonly reqUnlockMap: ReadonlyMap<number, { zh: string; selectable: boolean; affectedUnitIds: number[] }>;
  readonly costTechMap: ReadonlyMap<number, TrainingCostTech>;
}

function buildUnitNames(catalog: FormationCatalog, unitIds: readonly number[]): Record<number, string> {
  const unitNameById: Record<number, string> = {};
  for (const uid of unitIds) unitNameById[uid] = catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
  return unitNameById;
}

function buildBatchTechContext(catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[]): BatchTechContext {
  const freeSet = freeProductionTechs(catalog, { civ, age });
  const freeUnlocks = TRAINING_UNLOCK_GATES.filter((gate) => freeSet.has(gate.techId) && unitIds.some((uid) => gate.unitIds.includes(uid))).map(
    (gate) => ({ techId: gate.techId, zh: catalog.core.techById[gate.techId]?.zh ?? `科技 ${gate.techId}` }),
  );

  const probeRows = unitIds.map((unit) => ({ unit, qty: '1' }));
  const zeroProbe = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: [], rows: probeRows });
  const reqUnlockMap = new Map<number, { zh: string; selectable: boolean; affectedUnitIds: number[] }>();
  for (let i = 0; i < zeroProbe.lines.length; i += 1) {
    const line = zeroProbe.lines[i]!;
    const uid = unitIds[i]!;
    if (line.status === 'unavail' && line.needUnlockId !== null && !freeSet.has(line.needUnlockId)) {
      const existing = reqUnlockMap.get(line.needUnlockId);
      if (existing) existing.affectedUnitIds.push(uid);
      else {
        reqUnlockMap.set(line.needUnlockId, {
          zh: line.unlockName || (catalog.core.techById[line.needUnlockId]?.zh ?? `科技 ${line.needUnlockId}`),
          selectable: line.unlockSelectable,
          affectedUnitIds: [uid],
        });
      }
    }
  }

  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const costTechMap = new Map<number, TrainingCostTech>();
  for (const uid of unitIds) {
    const unit = catalog.core.unitById[uid];
    if (!unit) continue;
    for (const item of applicableTrainingTechs(simCtx, unit, civ, age)) {
      if (TRAINING_UNLOCK_TECH_ID_SET.has(item.tech.id) || freeSet.has(item.tech.id)) continue;
      costTechMap.set(item.tech.id, mergeTrainTotalCostTech(costTechMap.get(item.tech.id), item));
    }
  }
  return { freeSet, freeUnlocks, reqUnlockMap, costTechMap };
}

function uniqueSorted(ids: readonly number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

function detectFreeGoldTechHints(
  catalog: FormationCatalog,
  civ: string,
  age: 2 | 3 | 4,
  unitIds: readonly number[],
  unitNameById: Readonly<Record<number, string>>,
  costTechOptions: readonly BatchCostTechOption[],
  activeCostTechIds: readonly number[],
): FreeGoldTechHint[] {
  const hints: FreeGoldTechHint[] = [];
  const unlockProbeIds = TRAINING_UNLOCK_GATES.map((gate) => gate.techId);
  for (const opt of costTechOptions) {
    if (!opt.supported || opt.partial) continue;
    const affectedUnitIds: number[] = [];
    for (const uid of unitIds) {
      const baseTechs = uniqueSorted([...unlockProbeIds, ...activeCostTechIds.filter((id) => id !== opt.techId)]);
      const before = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: baseTechs, rows: [{ unit: uid, qty: '1' }] }).lines[0];
      const after = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: uniqueSorted([...baseTechs, opt.techId]), rows: [{ unit: uid, qty: '1' }] }).lines[0];
      if ((before?.cost?.Gold ?? 0) > 0 && (after?.cost?.Gold ?? null) === 0) affectedUnitIds.push(uid);
    }
    if (!affectedUnitIds.length) continue;
    const affectedUnitNames = affectedUnitIds.map((uid) => unitNameById[uid] ?? `单位 ${uid}`);
    hints.push({
      techId: opt.techId,
      techZh: opt.zh,
      selected: opt.selected,
      affectedUnitIds,
      affectedUnitNames,
      text: `${opt.selected ? '已研究' : '研究'}${opt.zh}${opt.selected ? '，' : '后，'}${affectedUnitNames.join('、')}训练 0 金，升级费另计。`,
    });
  }
  return hints;
}

/** 单一阵容唯一纯报价原语；allocation 失败时 rows/totals 严格为 null，绝不退化为伪 0 金。 */
export function quoteFormationBatchLineup({
  civ,
  age,
  unitIds,
  total,
  catalog,
  activePaidUnlockIds = [],
  activeCostTechIds = [],
  locks = [],
  allowedDonorIdsByUnit,
  minQtyByUnit,
  batchRoleOverrides,
}: QuoteFormationBatchLineupInput): SingleLineupQuote {
  const unitNameById = buildUnitNames(catalog, unitIds);
  const context = buildBatchTechContext(catalog, civ, age, unitIds);
  const paidUnlockIds = uniqueSorted(activePaidUnlockIds);
  const costTechIds = uniqueSorted(activeCostTechIds);
  const lockMap = new Map(locks.map((pair) => [pair.uid, pair.qty]));

  const requiredUnlocks: BatchUnlockOption[] = [...context.reqUnlockMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([techId, info]) => ({
      techId,
      zh: info.zh,
      selectable: info.selectable,
      selected: paidUnlockIds.includes(techId),
      affectedUnitIds: info.affectedUnitIds,
      affectedUnitNames: info.affectedUnitIds.map((uid) => unitNameById[uid] ?? `单位 ${uid}`),
    }));
  const costTechOptions: BatchCostTechOption[] = [...context.costTechMap.keys()]
    .sort((a, b) => a - b)
    .map((techId) => {
      const item = context.costTechMap.get(techId)!;
      return { techId, zh: item.tech.zh, supported: item.supported, partial: Boolean(item.partial), selected: costTechIds.includes(techId) };
    });

  const probeRows = unitIds.map((unit) => ({ unit, qty: '1' }));
  const trainEval = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: [...paidUnlockIds, ...costTechIds], rows: probeRows });
  const quotedLines: QuotedBatchUnitLine[] = unitIds.map((uid, index) => {
    const line = trainEval.lines[index];
    const unit = catalog.core.unitById[uid];
    return {
      unitId: uid,
      unitZh: unit?.zh ?? `单位 ${uid}`,
      trainCount: unitTrainCount(unit),
      cost: line?.cost ?? null,
      notes: line?.notes ?? [],
      pricingProblems: line?.pricingProblems ?? [],
      status: line?.status ?? 'unavail',
      reason: line?.reason ?? '当前条件下不可训练。',
      needUnlockId: line?.needUnlockId ?? null,
      unlockName: line?.unlockName ?? '',
      unlockSelectable: line?.unlockSelectable ?? false,
    };
  });

  let pricingStatus: FormationBatchPricingStatus = 'exact';
  let unavailableReason: string | null = null;
  const missingUnlocks = requiredUnlocks.filter((unlock) => !unlock.selected);
  const estimateProblems: string[] = [];
  const unavailLines = quotedLines.filter((line) => line.status === 'unavail');
  if (unavailLines.length > 0) {
    if (missingUnlocks.length > 0 && unavailLines.every((line) => line.needUnlockId !== null)) pricingStatus = 'unlock-required';
    else {
      pricingStatus = 'unavailable';
      unavailableReason = unavailLines[0]?.reason ?? '当前组合存在不可训练的兵种。';
    }
  } else if (trainEval.incomplete || quotedLines.some((line) => line.cost === null)) {
    pricingStatus = 'estimate';
    for (const line of quotedLines) {
      if (line.cost === null) estimateProblems.push(`${line.unitZh}单价未核实`);
      for (const prob of line.pricingProblems) if (!estimateProblems.includes(prob)) estimateProblems.push(prob);
    }
    if (!estimateProblems.length) {
      for (const opt of costTechOptions) {
        if (opt.selected && (!opt.supported || opt.partial)) estimateProblems.push(`${opt.zh}含未解码费用效果，整队结果仅为估算。`);
      }
    }
  }

  const constraints: FormationBatchRowConstraint[] = unitIds.map((uid) => {
    const lockedQty = lockMap.get(uid);
    const allowedDonors = lockedQty !== undefined ? allowedDonorIdsByUnit?.[uid] : undefined;
    const role = batchRoleOverrides?.[String(uid)];
    return {
      unitId: uid,
      minQty: minQtyByUnit?.[uid] ?? 1,
      unitZh: unitNameById[uid],
      ...(role !== undefined ? { role } : {}),
      ...(lockedQty !== undefined ? { lockedQty } : {}),
      ...(allowedDonors !== undefined ? { allowedDonorIds: allowedDonors } : {}),
    };
  });
  const allocation = allocateFormationBatchBaseline(constraints, total, unitNameById, batchRoleOverrides);
  const billed = allocation.ok ? billRosterFromQuotedLines(quotedLines, allocation.qtys, constraints, total) : null;
  const freeGoldTechHints = detectFreeGoldTechHints(catalog, civ, age, unitIds, unitNameById, costTechOptions, costTechIds);

  return {
    unitIds,
    total,
    minTotal: allocation.minTotal,
    pricingStatus,
    rows: billed?.rows ?? null,
    totals: billed?.total ?? null,
    unweightedSum: billed?.unweightedSum ?? null,
    goldSharePct: billed?.goldSharePct ?? null,
    totalDeliveredQty: billed?.totalDeliveredQty ?? 0,
    totalSurplusQty: billed?.totalSurplusQty ?? 0,
    freeUnlocks: context.freeUnlocks,
    requiredUnlocks,
    missingUnlocks,
    costTechOptions,
    activePaidUnlockIds: paidUnlockIds,
    activeCostTechIds: costTechIds,
    freeGoldTechHints,
    quotedLines,
    estimateProblems,
    unavailableReason,
    allocation,
    constraints,
  };
}

const DEFAULT_BATCH_VALUES: FormationBatchQueryValues = {
  total: FORMATION_BATCH_DEFAULT_TOTAL,
  hasExplicitTotal: false,
};

/** URL 感知的一层薄封装：先校验链接内科技/锁定合法性，再调用唯一单真源报价。 */
export function evaluateFormationBatch({
  civ,
  age,
  effectiveOurUnits,
  catalog,
  batchQuery,
  optionalFieldDrop,
  adopted = false,
  fieldDropActive = false,
  allowedDonorIdsByUnit,
  minQtyByUnit,
  batchRoleOverrides,
}: EvaluateFormationBatchInput): FormationBatchEvaluation {
  let linkError: string | null = batchQuery?.kind === 'invalid' ? batchQuery.reason : null;
  const values: FormationBatchQueryValues = batchQuery?.kind === 'valid' ? batchQuery.values : DEFAULT_BATCH_VALUES;
  const context = buildBatchTechContext(catalog, civ, age, effectiveOurUnits);

  const activePaidUnlockIds: number[] = [];
  if (!linkError && values.unlockTechIds?.length) {
    for (const tid of values.unlockTechIds) {
      const req = context.reqUnlockMap.get(tid);
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(tid) || context.freeSet.has(tid) || !req || !req.selectable) {
        linkError = '链接里的训练解锁条件与当前组合不符。';
        break;
      }
      activePaidUnlockIds.push(tid);
    }
  }

  const activeCostTechIds: number[] = [];
  if (!linkError && values.costTechIds?.length) {
    for (const tid of values.costTechIds) {
      if (!context.costTechMap.has(tid)) {
        linkError = '链接里的费用科技与当前组合不符。';
        break;
      }
      activeCostTechIds.push(tid);
    }
  }

  const lockableUnitIds: number[] = [];
  if (
    optionalFieldDrop &&
    !fieldDropActive &&
    (!optionalFieldDrop.requireAdopted || adopted) &&
    effectiveOurUnits.includes(optionalFieldDrop.unitId) &&
    effectiveOurUnits.length > 1
  ) {
    lockableUnitIds.push(optionalFieldDrop.unitId);
  }
  const lockableSet = new Set(lockableUnitIds);
  const activeLocks: FormationRosterPair[] = [];
  if (!linkError && values.locks?.length) {
    for (const pair of values.locks) {
      if (!lockableSet.has(pair.uid)) {
        linkError = '链接里的小队锁定参数与当前组合不符。';
        break;
      }
      activeLocks.push(pair);
    }
  }

  const quote = quoteFormationBatchLineup({
    civ,
    age,
    unitIds: effectiveOurUnits,
    total: values.total,
    catalog,
    activePaidUnlockIds: linkError ? [] : activePaidUnlockIds,
    activeCostTechIds: linkError ? [] : activeCostTechIds,
    locks: linkError ? [] : activeLocks,
    allowedDonorIdsByUnit,
    minQtyByUnit,
    batchRoleOverrides,
  });

  let inPlaceError: FormationBatchInPlaceError | null = null;
  if (!linkError && !quote.allocation.ok) {
    if (quote.allocation.code === 'below-min') {
      inPlaceError = { kind: 'total-out-of-range', message: quote.allocation.message, minTotal: quote.allocation.minTotal, suggestedTotal: quote.allocation.suggestedTotal };
    } else {
      linkError = quote.allocation.message;
    }
  }
  if (!linkError) {
    const probe = evaluateTrainTotal(catalog, {
      civ,
      age,
      ageRaw: null,
      techs: [...quote.activePaidUnlockIds, ...quote.activeCostTechIds],
      rows: effectiveOurUnits.map((unit) => ({ unit, qty: '1' })),
    });
    if (probe.invalidTechIds.length > 0) linkError = '链接里的训练科技与当前组合不符。';
  }

  return {
    ...quote,
    civ,
    age,
    maxTotal: FORMATION_BATCH_MAX_TOTAL,
    linkError,
    inPlaceError,
    lockableUnitIds,
    activeLocks: linkError ? [] : activeLocks,
  };
}

/** 按当前解锁状态查单行可用训练建筑。 */
export function allowedProductionSitesForUnit(
  catalog: FormationCatalog,
  civ: string,
  age: 2 | 3 | 4,
  unitId: number,
  activePaidUnlockIds: readonly number[],
): number[] {
  const unit = catalog.core.unitById[unitId];
  if (!unit) return [];
  return productionBuildings(catalog, { civ, age, walk: 3, farm: 1, techs: [...activePaidUnlockIds], rows: [] }, unit);
}
