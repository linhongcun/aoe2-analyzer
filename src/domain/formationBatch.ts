/**
 * 阵容推荐同兵量单次核价、免费/付费解锁区分、三档用金筛选与 URL 语义复核。
 * 位于 civFormations.ts 动态分包子树内，严禁被 UI 层静态导入。
 */
import type { FormationCatalog } from './civFormations';
import { applicableTrainingTechs, type TrainingCostTech } from './duelTrainingCost';
import {
  allocateFormationBatchBaseline,
  FORMATION_BATCH_DEFAULT_SHIFT,
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
  type FormationAllocationResult,
  type FormationBatchRowConstraint,
  type FormationGoldTierId,
} from './formationBatchAlloc';
import type { FormationBatchQuery, FormationBatchQueryValues, FormationRosterPair } from './formationBatchRoute';
import {
  billRosterFromQuotedLines,
  diffTotals,
  findHighAndLowForShift,
  findSuggestedShiftK,
  round3,
  zeroTotals,
  type BatchCostTechOption,
  type BatchFreeUnlockInfo,
  type BatchUnlockOption,
  type FormationBatchInPlaceError,
  type FormationBatchPricingStatus,
  type FormationGoldTierOption,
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
  findSuggestedShiftK,
  type BatchCostTechOption,
  type BatchFreeUnlockInfo,
  type BatchUnlockOption,
  type BilledBatchRow,
  type FormationBatchInPlaceError,
  type FormationBatchPricingStatus,
  type FormationCostTotals,
  type FormationGoldTierOption,
  type QuotedBatchUnitLine,
  type ResourceKey,
} from './formationBatchTiers';

export interface FormationBatchEvaluation {
  readonly civ: string;
  readonly age: 2 | 3 | 4;
  readonly unitIds: readonly number[];
  readonly total: number;
  readonly shift: number;
  readonly minTotal: number;
  readonly maxTotal: number;
  readonly maxShift: number;
  readonly selectedTierId: FormationGoldTierId;
  readonly pricingStatus: FormationBatchPricingStatus;
  readonly linkError: string | null;
  readonly inPlaceError: FormationBatchInPlaceError | null;
  readonly lockableUnitIds: readonly number[];
  readonly activeLocks: readonly FormationRosterPair[];
  readonly freeUnlocks: readonly BatchFreeUnlockInfo[];
  readonly requiredUnlocks: readonly BatchUnlockOption[];
  readonly missingUnlocks: readonly BatchUnlockOption[];
  readonly costTechOptions: readonly BatchCostTechOption[];
  readonly activePaidUnlockIds: readonly number[];
  readonly activeCostTechIds: readonly number[];
  readonly quotedLines: readonly QuotedBatchUnitLine[];
  readonly tiers: readonly FormationGoldTierOption[];
  readonly activeTier: FormationGoldTierOption | null;
  readonly baseTier: FormationGoldTierOption | null;
  readonly singleTierMode: boolean;
  readonly hideShiftControl: boolean;
  readonly comparisonReason: string | null;
  readonly missingHighReason: string | null;
  readonly missingLowReason: string | null;
  readonly suggestedShiftK: number | null;
  readonly estimateProblems: readonly string[];
  readonly unavailableReason: string | null;
  readonly allocation: FormationAllocationResult | null;
  readonly constraints: readonly FormationBatchRowConstraint[];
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
}

const DEFAULT_BATCH_VALUES: FormationBatchQueryValues = {
  total: FORMATION_BATCH_DEFAULT_TOTAL,
  shift: FORMATION_BATCH_DEFAULT_SHIFT,
  tier: 'base',
  hasExplicitTotal: false,
  hasExplicitShift: false,
  hasExplicitTier: false,
};

function fmtGold(value: number): string {
  return Number.isInteger(value) ? String(value) : String(round3(value));
}

function buildTierFromCandidate(
  id: 'high' | 'low',
  qtys: readonly number[],
  donorIdx: number,
  receiverIdx: number,
  shift: number,
  unitIds: readonly number[],
  unitNameById: Readonly<Record<number, string>>,
  quotedLines: readonly QuotedBatchUnitLine[],
  constraints: readonly FormationBatchRowConstraint[],
  totalQty: number,
  baseTotal: FormationGoldTierOption['total'],
): FormationGoldTierOption {
  const bill = billRosterFromQuotedLines(quotedLines, qtys, constraints, totalQty);
  const donorId = unitIds[donorIdx]!;
  const receiverId = unitIds[receiverIdx]!;
  const donorZh = unitNameById[donorId]!;
  const receiverZh = unitNameById[receiverId]!;
  return {
    id,
    label: id === 'high' ? '有金 · 多花' : '省金 · 少花',
    shortLabel: id === 'high' ? '有金' : '省金',
    qtys,
    rows: bill.rows,
    total: bill.total,
    deltaFromBase: diffTotals(bill.total, baseTotal),
    unweightedSum: bill.unweightedSum,
    goldSharePct: bill.goldSharePct,
    totalDeliveredQty: bill.totalDeliveredQty,
    totalSurplusQty: bill.totalSurplusQty,
    donorUnitId: donorId,
    donorUnitZh: donorZh,
    receiverUnitId: receiverId,
    receiverUnitZh: receiverZh,
    shiftQty: shift,
    changeSummary: `${donorZh}换成${receiverZh} ${shift} 名`,
  };
}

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
}: EvaluateFormationBatchInput): FormationBatchEvaluation {
  const unitNameById: Record<number, string> = {};
  for (const uid of effectiveOurUnits) {
    unitNameById[uid] = catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
  }

  let linkError: string | null = batchQuery?.kind === 'invalid' ? batchQuery.reason : null;
  const values: FormationBatchQueryValues = batchQuery?.kind === 'valid' ? batchQuery.values : DEFAULT_BATCH_VALUES;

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

  const freeSet = freeProductionTechs(catalog, { civ, age });
  const freeUnlocks: BatchFreeUnlockInfo[] = TRAINING_UNLOCK_GATES.filter(
    (gate) => freeSet.has(gate.techId) && effectiveOurUnits.some((uid) => gate.unitIds.includes(uid)),
  ).map((gate) => ({ techId: gate.techId, zh: catalog.core.techById[gate.techId]?.zh ?? `科技 ${gate.techId}` }));

  const probeRows = effectiveOurUnits.map((unit) => ({ unit, qty: '1' }));
  const zeroProbe = evaluateTrainTotal(catalog, { civ, age, ageRaw: null, techs: [], rows: probeRows });
  const reqUnlockMap = new Map<number, { zh: string; selectable: boolean; affectedUnitIds: number[] }>();
  for (let i = 0; i < zeroProbe.lines.length; i += 1) {
    const line = zeroProbe.lines[i]!;
    const uid = effectiveOurUnits[i]!;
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
  for (const uid of effectiveOurUnits) {
    const unit = catalog.core.unitById[uid];
    if (!unit) continue;
    for (const item of applicableTrainingTechs(simCtx, unit, civ, age)) {
      if (TRAINING_UNLOCK_TECH_ID_SET.has(item.tech.id) || freeSet.has(item.tech.id)) continue;
      costTechMap.set(item.tech.id, mergeTrainTotalCostTech(costTechMap.get(item.tech.id), item));
    }
  }

  const activePaidUnlockIds: number[] = [];
  if (!linkError && values.unlockTechIds?.length) {
    for (const tid of values.unlockTechIds) {
      const req = reqUnlockMap.get(tid);
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(tid) || freeSet.has(tid) || !req || !req.selectable) {
        linkError = '链接里的训练解锁条件与当前组合不符。';
        break;
      }
      activePaidUnlockIds.push(tid);
    }
    activePaidUnlockIds.sort((a, b) => a - b);
  }

  const activeCostTechIds: number[] = [];
  if (!linkError && values.costTechIds?.length) {
    for (const tid of values.costTechIds) {
      if (!costTechMap.has(tid)) {
        linkError = '链接里的费用科技与当前组合不符。';
        break;
      }
      activeCostTechIds.push(tid);
    }
    activeCostTechIds.sort((a, b) => a - b);
  }

  const requiredUnlocks: BatchUnlockOption[] = [...reqUnlockMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([techId, info]) => ({
      techId,
      zh: info.zh,
      selectable: info.selectable,
      selected: activePaidUnlockIds.includes(techId),
      affectedUnitIds: info.affectedUnitIds,
      affectedUnitNames: info.affectedUnitIds.map((uid) => unitNameById[uid] ?? `单位 ${uid}`),
    }));

  const costTechOptions: BatchCostTechOption[] = [...costTechMap.keys()]
    .sort((a, b) => a - b)
    .map((techId) => {
      const item = costTechMap.get(techId)!;
      return { techId, zh: item.tech.zh, supported: item.supported, partial: Boolean(item.partial), selected: activeCostTechIds.includes(techId) };
    });

  const trainEval = evaluateTrainTotal(catalog, {
    civ,
    age,
    ageRaw: null,
    techs: [...activePaidUnlockIds, ...activeCostTechIds],
    rows: probeRows,
  });
  if (!linkError && trainEval.invalidTechIds.length > 0) linkError = '链接里的训练科技与当前组合不符。';

  const quotedLines: QuotedBatchUnitLine[] = effectiveOurUnits.map((uid, index) => {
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
  const missingUnlocks = requiredUnlocks.filter((u) => !u.selected);
  const estimateProblems: string[] = [];
  const unavailLines = quotedLines.filter((line) => line.status === 'unavail');
  if (unavailLines.length > 0) {
    if (missingUnlocks.length > 0 && unavailLines.every((line) => line.needUnlockId !== null)) {
      pricingStatus = 'unlock-required';
    } else {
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

  const lockMap = new Map<number, number>();
  const activeLocks: FormationRosterPair[] = [];
  if (!linkError && values.locks?.length) {
    for (const pair of values.locks) {
      if (!lockableSet.has(pair.uid)) {
        linkError = '链接里的小队锁定参数与当前组合不符。';
        break;
      }
      lockMap.set(pair.uid, pair.qty);
      activeLocks.push(pair);
    }
  }

  const constraints: FormationBatchRowConstraint[] = effectiveOurUnits.map((uid) => {
    const lockedQty = lockMap.get(uid);
    const allowedDonors = lockedQty !== undefined ? allowedDonorIdsByUnit?.[uid] : undefined;
    return {
      unitId: uid,
      minQty: minQtyByUnit?.[uid] ?? 1,
      unitZh: unitNameById[uid],
      ...(lockedQty !== undefined ? { lockedQty } : {}),
      ...(allowedDonors !== undefined ? { allowedDonorIds: allowedDonors } : {}),
    };
  });

  const allocation = allocateFormationBatchBaseline(constraints, values.total, unitNameById);
  let inPlaceError: FormationBatchInPlaceError | null = null;
  if (!linkError && !allocation.ok) {
    if (allocation.code === 'below-min' && !values.roster) {
      inPlaceError = { kind: 'total-out-of-range', message: allocation.message, minTotal: allocation.minTotal, suggestedTotal: allocation.suggestedTotal };
    } else {
      linkError = allocation.message;
    }
  }

  if (!allocation.ok) {
    return {
      civ,
      age,
      unitIds: effectiveOurUnits,
      total: values.total,
      shift: values.shift,
      minTotal: allocation.minTotal,
      maxTotal: FORMATION_BATCH_MAX_TOTAL,
      maxShift: 0,
      selectedTierId: 'base',
      pricingStatus,
      linkError,
      inPlaceError,
      lockableUnitIds,
      activeLocks,
      freeUnlocks,
      requiredUnlocks,
      missingUnlocks,
      costTechOptions,
      activePaidUnlockIds,
      activeCostTechIds,
      quotedLines,
      tiers: [],
      activeTier: null,
      baseTier: null,
      singleTierMode: true,
      hideShiftControl: true,
      comparisonReason: null,
      missingHighReason: null,
      missingLowReason: null,
      suggestedShiftK: null,
      estimateProblems,
      unavailableReason,
      allocation,
      constraints,
    };
  }

  const baseQtys = allocation.qtys;
  const maxShift = allocation.maxShift;
  const baseBill = billRosterFromQuotedLines(quotedLines, baseQtys, constraints, values.total);
  const baseTier: FormationGoldTierOption = {
    id: 'base',
    label: '均衡 · 基准',
    shortLabel: '均衡',
    qtys: baseQtys,
    rows: baseBill.rows,
    total: baseBill.total,
    deltaFromBase: zeroTotals(),
    unweightedSum: baseBill.unweightedSum,
    goldSharePct: baseBill.goldSharePct,
    totalDeliveredQty: baseBill.totalDeliveredQty,
    totalSurplusQty: baseBill.totalSurplusQty,
    shiftQty: 0,
    changeSummary: activeLocks.length > 0 ? '锁定小队并留足各行下限后均分' : '留足各行下限后均分',
  };

  let shiftOutOfRange = false;
  if (!linkError && maxShift > 0 && values.shift > maxShift) {
    if (values.tier === 'base' && !values.roster) {
      shiftOutOfRange = true;
      inPlaceError = { kind: 'shift-out-of-range', message: `可试换 1–${maxShift} 名。已回到均衡档，请重设后再带入。`, maxShift };
    } else {
      linkError = '链接里的试换人数超过当前可换上限。';
    }
  }

  let highTier: FormationGoldTierOption | null = null;
  let lowTier: FormationGoldTierOption | null = null;
  let comparisonReason: string | null = null;
  let missingHighReason: string | null = null;
  let missingLowReason: string | null = null;
  let suggestedShiftK: number | null = null;
  let hideShiftControl = false;

  if (effectiveOurUnits.length === 1) {
    hideShiftControl = true;
    comparisonReason = `只有一种兵，全部名额都给${unitNameById[effectiveOurUnits[0]!] ?? ''}。`;
  } else if (maxShift === 0) {
    hideShiftControl = true;
    comparisonReason = allocation.adjustableIndices.length <= 1 ? '只有一种兵能调整人数，无法互换。' : '人数已到下限，无法再换人。';
  } else if (pricingStatus === 'exact') {
    const adjLines = allocation.adjustableIndices.map((idx) => quotedLines[idx]!);
    const allZeroGold = adjLines.every((line) => (line.cost?.Gold ?? 0) === 0);
    const firstGold = adjLines[0]?.cost?.Gold ?? 0;
    const allSameNonZeroGold =
      adjLines.every((line) => line.trainCount === 1) && firstGold > 0 && adjLines.every((line) => (line.cost?.Gold ?? 0) === firstGold);

    if (allZeroGold) {
      hideShiftControl = true;
      comparisonReason = '这些兵都不花金，换人也不会再省金。';
    } else if (allSameNonZeroGold) {
      hideShiftControl = true;
      comparisonReason = `每名都花 ${fmtGold(firstGold)} 金，换人不改变金耗。`;
    } else if (!shiftOutOfRange) {
      const found = findHighAndLowForShift(
        baseQtys,
        baseBill.total.Gold,
        values.shift,
        allocation.adjustableIndices,
        constraints,
        quotedLines,
        values.total,
      );
      if (found.high) {
        highTier = buildTierFromCandidate('high', found.high.qtys, found.high.donorIdx, found.high.receiverIdx, values.shift, effectiveOurUnits, unitNameById, quotedLines, constraints, values.total, baseBill.total);
      }
      if (found.low) {
        lowTier = buildTierFromCandidate('low', found.low.qtys, found.low.donorIdx, found.low.receiverIdx, values.shift, effectiveOurUnits, unitNameById, quotedLines, constraints, values.total, baseBill.total);
      }
      const tierCount = 1 + (highTier ? 1 : 0) + (lowTier ? 1 : 0);
      if (tierCount < 3) {
        suggestedShiftK = findSuggestedShiftK(baseQtys, baseBill.total.Gold, values.shift, tierCount, maxShift, allocation.adjustableIndices, constraints, quotedLines, values.total);
        if (!highTier && !lowTier) {
          if (suggestedShiftK !== null) comparisonReason = '这次换人实付金相同，请调整试换人数。';
          else {
            hideShiftControl = true;
            comparisonReason = '换人不会改变实付黄金。';
          }
        } else {
          if (!highTier) {
            missingHighReason = found.anyBlockedByFloor && suggestedShiftK === null ? '没有更贵的一档。另一行已到下限，不能再让人。' : '没有更贵的一档。这次换人实付金相同。';
          }
          if (!lowTier) {
            missingLowReason = found.anyBlockedByFloor && suggestedShiftK === null ? '没有更省的一档。另一行已到下限，不能再让人。' : '没有更省的一档。这次换人实付金相同。';
          }
        }
      }
    }
  } else {
    hideShiftControl = true;
  }

  const tiers: FormationGoldTierOption[] = [...(highTier ? [highTier] : []), baseTier, ...(lowTier ? [lowTier] : [])];
  const requestedTier = tiers.find((t) => t.id === values.tier) ?? null;
  if (!linkError && !requestedTier) linkError = '链接里的用金档位与当前组合不符。';
  const activeTier = requestedTier ?? baseTier;

  if (!linkError && values.roster) {
    const matches =
      values.roster.length === effectiveOurUnits.length &&
      values.roster.every((pair, idx) => pair.uid === effectiveOurUnits[idx] && pair.qty === activeTier.qtys[idx]);
    if (!matches) linkError = '链接里的兵种或人数与当前组合不符。';
  }

  return {
    civ,
    age,
    unitIds: effectiveOurUnits,
    total: values.total,
    shift: values.shift,
    minTotal: allocation.minTotal,
    maxTotal: FORMATION_BATCH_MAX_TOTAL,
    maxShift,
    selectedTierId: activeTier.id,
    pricingStatus,
    linkError,
    inPlaceError,
    lockableUnitIds,
    activeLocks,
    freeUnlocks,
    requiredUnlocks,
    missingUnlocks,
    costTechOptions,
    activePaidUnlockIds,
    activeCostTechIds,
    quotedLines,
    tiers,
    activeTier,
    baseTier,
    singleTierMode: tiers.length === 1,
    hideShiftControl,
    comparisonReason,
    missingHighReason,
    missingLowReason,
    suggestedShiftK,
    estimateProblems,
    unavailableReason,
    allocation,
    constraints,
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
