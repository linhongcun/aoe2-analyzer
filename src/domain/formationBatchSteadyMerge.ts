/**
 * 阵容帝王稳态分配合并与生产来源载荷构造（issue 2636，自 formationBatchActions.ts 拆出）。
 * 仅处理生产/稳态段，绝不涉及 buildBatchDuelAction。
 */
import { billRosterFromQuotedLines, type FormationBatchEvaluation } from './formationBatch';
import {
  computeFormationShareTenths,
  FORMATION_BATCH_MAX_TOTAL,
  type FormationAllocatedPopRow,
  type FormationPopAllocationResult,
} from './formationBatchAlloc';
import type { FormationQueueRowSpec } from './formationBatchRoute';
import type { FormationImperialSteadyResult } from './formationImperialSteady';
import type { FormationProductionOriginV1 } from './formationProductionOrigin';
import { snapshotFromSteadyValues } from './formationProductionSupplyDiff';
import type { FormationSteadyQueryValues } from './formationSteadyRoute';
import { clampSaxonControlled, hasDetinetsEligibleRow } from './frontlineRoute';
import type { ProductionConfig } from './productionCatalog';

/** 将 Pattern B 稳态可补行分配与固定英雄行合并为费用/编制投影；绝不把英雄再次送入分配器。 */
export function mergeImperialSteadyAllocation(
  evaluation: FormationBatchEvaluation,
  steady: Extract<FormationImperialSteadyResult, { ok: true }>,
): FormationBatchEvaluation {
  const refillRows = new Map((steady.allocation?.ok ? steady.allocation.rows : []).map((row) => [row.unitId, row]));
  type MutableAllocatedPopRow = { -readonly [K in keyof FormationAllocatedPopRow]: FormationAllocatedPopRow[K] };
  const mergedRows: MutableAllocatedPopRow[] = [];
  for (const constraint of evaluation.constraints) {
    const popPerUnitMilli = Math.round((constraint.popPerUnit ?? 1) * 1000);
    if (constraint.trainLimit !== undefined) {
      const qty = constraint.trainLimit;
      mergedRows.push({
        unitId: constraint.unitId,
        role: constraint.role ?? 'field',
        qty,
        popPerUnit: popPerUnitMilli / 1000,
        popPerUnitMilli,
        popUsed: (qty * popPerUnitMilli) / 1000,
        popUsedMilli: qty * popPerUnitMilli,
        popShareTenths: 0,
        trainCount: 1,
        billedBatches: qty,
        deliveredQty: qty,
        surplusQty: 0,
        minQty: qty,
        maxQty: qty,
        hitCap: true,
        lockedByTrainLimit: true,
      });
      continue;
    }
    const row = refillRows.get(constraint.unitId);
    if (!row) return evaluation;
    mergedRows.push(row);
  }
  const totalPopUsedMilli = mergedRows.reduce((sum, row) => sum + row.popUsedMilli, 0);
  const popBudgetMilli = steady.heroPopMilli + steady.remainingPopMilli;
  if (totalPopUsedMilli > 0) {
    const shares = computeFormationShareTenths(mergedRows.map((row) => row.popUsedMilli), totalPopUsedMilli);
    mergedRows.forEach((row, index) => {
      row.popShareTenths = shares[index] ?? 0;
    });
  }
  const unspentPopMilli = Math.max(0, popBudgetMilli - totalPopUsedMilli);
  const steadyMaxPop = Math.max(
    steady.allocation?.ok ? steady.allocation.maxPop : FORMATION_BATCH_MAX_TOTAL,
    Math.ceil(steady.popCapMilli / 1000),
  );
  const allocation: FormationPopAllocationResult = {
    ok: true,
    age: 4,
    popBudget: popBudgetMilli / 1000,
    popBudgetMilli,
    minPop: evaluation.minTotal,
    minPopExact: evaluation.allocation.minPopExact,
    maxPop: steadyMaxPop,
    totalPopUsed: totalPopUsedMilli / 1000,
    totalPopUsedMilli,
    unspentPop: unspentPopMilli / 1000,
    unspentPopMilli,
    totalQty: mergedRows.reduce((sum, row) => sum + row.qty, 0),
    totalDeliveredQty: mergedRows.reduce((sum, row) => sum + row.deliveredQty, 0),
    totalSurplusQty: mergedRows.reduce((sum, row) => sum + row.surplusQty, 0),
    siegeCapApplied: steady.allocation?.ok ? steady.allocation.siegeCapApplied : false,
    rows: mergedRows,
  };
  const billed = billRosterFromQuotedLines(evaluation.quotedLines, mergedRows, totalPopUsedMilli);
  return {
    ...evaluation,
    total: popBudgetMilli / 1000,
    maxTotal: steadyMaxPop,
    rows: billed.rows,
    totals: billed.total,
    unweightedSum: billed.unweightedSum,
    goldSharePct: billed.goldSharePct,
    totalQty: allocation.totalQty,
    totalPopUsed: allocation.totalPopUsed,
    totalPopUsedMilli,
    unspentPop: allocation.unspentPop,
    unspentPopMilli,
    totalDeliveredQty: billed.totalDeliveredQty,
    totalSurplusQty: billed.totalSurplusQty,
    allocation,
    inPlaceError: null,
  };
}

export function buildFormationOriginPayload({
  batch,
  routeId,
  activePick,
  refillUnitIds,
  heroUnitIds,
  values,
  activeQueue,
  techIds,
  config,
  manualTotal,
}: {
  readonly batch: FormationBatchEvaluation;
  readonly routeId: string;
  readonly activePick?: string;
  readonly refillUnitIds: readonly number[];
  readonly heroUnitIds: readonly number[];
  readonly values: FormationSteadyQueryValues;
  readonly activeQueue: readonly FormationQueueRowSpec[];
  readonly techIds: readonly number[];
  readonly config: ProductionConfig;
  readonly manualTotal?: number;
}): FormationProductionOriginV1 {
  const supplySnap = snapshotFromSteadyValues(batch.civ, values);
  const stc = batch.civ === 'Saxons' ? clampSaxonControlled(batch.saxonTcCastles) : 0;
  const stcVal = stc >= 1 && stc <= 4 ? (stc as 1 | 2 | 3 | 4) : undefined;
  const fbRows = values.frontline?.length ? values.frontline.map((r) => ({ buildingId: r.buildingId, periodMin: r.periodMin })) : undefined;
  const fb455 = Boolean(batch.civ === 'Slavs' && values.frontlineDetinets && fbRows && hasDetinetsEligibleRow(fbRows));

  return {
    v: 1,
    civ: batch.civ,
    route: routeId,
    ...(activePick ? { pick: activePick } : {}),
    age: 4,
    unitIds: refillUnitIds,
    ...(heroUnitIds.length ? { heroIds: heroUnitIds } : {}),
    prevMode: values.mode,
    ...(values.mode === 'pace' ? { prevPace: values.paceMinutes === 4.5 ? '4.5' as const : values.paceMinutes === 2 ? '2' as const : '3' as const } : {}),
    ...(values.mode === 'split' ? { prevSplit: values.splitVillagerPop } : {}),
    ...(values.mode === 'bldg' ? { prevQueue: activeQueue } : {}),
    ...(values.mode !== 'bldg' && values.sites.length ? { prevSites: values.sites } : {}),
    prevWalk: values.walk,
    prevFarm: values.farm,
    prevStech: values.stech === undefined ? 'default' : values.stech === 'none' ? [] : values.stech,
    ...(batch.civ === 'Bengalis' ? { prevMaha: values.mahayana ?? true } : {}),
    ...(manualTotal !== undefined ? { prevManualN: manualTotal } : {}),
    prevReseed: Boolean(values.closeFarmReseed),
    ...(supplySnap ? { prevSupply: supplySnap, sentSupply: supplySnap } : {}),
    ...(stcVal ? { prevStc: stcVal, sentStc: stcVal } : {}),
    ...(fbRows ? { prevFb: fbRows, sentFb: fbRows } : {}),
    ...(fb455 ? { prevFb455: true as const, sentFb455: true as const } : {}),
    ...(batch.activePaidUnlockIds.length ? { unlockIds: batch.activePaidUnlockIds } : {}),
    ...(batch.activeCostTechIds.length ? { ctechIds: batch.activeCostTechIds } : {}),
    sentRows: activeQueue,
    sentTechs: techIds,
    sentWalk: values.walk,
    sentFarm: values.farm,
    sentMaha: batch.civ === 'Bengalis' && Boolean(config.supply?.mahayana),
  };
}
