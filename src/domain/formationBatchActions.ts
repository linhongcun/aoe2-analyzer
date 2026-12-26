/** 阵容推荐三处测算工具（训练总价、单位 PK 单侧、持续生产）的独立校验与 URL 构造（civFormations 动态分包子树内）。 */
import { DATA_SOURCES } from '../data/sources';
import type { CivFormationContent, CivFormationRoute, FormationCatalog } from './civFormations';
import { fighterFrom } from './duelFighter';
import { applicableTrainingTechs } from './duelTrainingCost';
import {
  allowedProductionSitesForUnit, billRosterFromQuotedLines, evaluateFormationBatch,
  type EvaluateFormationBatchInput, type FormationBatchEvaluation,
} from './formationBatch';
import { computeFormationShareTenths, FORMATION_BATCH_MAX_TOTAL, FORMATION_DUEL_SIM2D_ENTITY_CAP, FORMATION_PRODUCTION_BUILDING_MAX, FORMATION_PRODUCTION_ROW_LIMIT, type FormationAllocatedPopRow, type FormationPopAllocationResult } from './formationBatchAlloc';
import type { FormationQueueQuery, FormationQueueRowSpec, FormationTrialPopQuery } from './formationBatchRoute';
import { buildFormationManualTrialProjection, type FormationManualTrialProjection } from './formationManualTrial';
import { encodeFormationProductionOrigin, type FormationProductionOriginV1 } from './formationProductionOrigin';
import { buildFormationSteadySupply, snapshotFromSteadyValues } from './formationProductionSupplyDiff';
import { analyzeImperialSteady, type ImperialSteadyAnalysis } from './formationSteadyAnalysis';
import { defaultFormationSteadyValues, type FormationSteadyQuery } from './formationSteadyRoute';
import { solveFormationImperialSteady, type FormationImperialSteadyResult } from './formationImperialSteady';
import type { ProductionCalculateOptions } from './productionSupplyTypes';
import { buildBatchTrainTotalAction } from './formationBatchTrainTotal';
import { scaleFormationDuelRows, type FormationDuelScaledRow } from './formationDuelScale';
import { buildFormalLineupOptions, evaluateImperialGoldTiers, type FormalLineupOption, type ImperialGoldTiersProjection } from './formationGoldTiers';
import { CUMAN_MERCENARY_KIPCHAK_ID, TREBUCHET_UNIT_ID } from './gameIds';
import { encodeMixedDuelPendingB, mixedDataVersion } from './mixedDuelParams';
import { computeEraMixedCombatTechIds } from './mixedCombatTechs';
import { MIXED_RULE, mixedFighterError } from './mixedFight';
import { calculateProduction, encodeProduction, freeProductionTechs, productionTechs, type ProductionConfig } from './production';
import { baseStats, makeSimContext } from './simulator';
import { unitAvailable } from './unitAvailability';
import { applicablePopSpaceTechs } from './unitPopulation';

export interface BatchTrainTotalAction {
  readonly href?: string; readonly techIds: readonly number[]; readonly rows: readonly { readonly unitId: number; readonly qty: number }[];
  readonly blockedReason: string | null; readonly needsUnlock: boolean; readonly isEstimate: boolean;
}
export interface BatchDuelScaleAction {
  readonly href: string; readonly targetCap: 120 | 200; readonly rows: readonly FormationDuelScaledRow[];
  readonly scaledTotal: number; readonly heroEntities: number; readonly originalTotal: number;
}
export interface BatchDuelAction {
  readonly href?: string; readonly label: string;
  readonly aFieldRows: readonly { readonly unitId: number; readonly unitZh: string; readonly qty: number }[];
  readonly aFieldTotal: number; readonly aFieldPopUsed: number; readonly aTechIds: readonly number[]; readonly trebuchetExcluded: boolean;
  readonly trebuchetQty: number; readonly trebuchetNote: string | null; readonly fastFallbackNotice: string | null;
  readonly duelOverCapNotice: string | null; readonly blockedReason: string | null; readonly needsUnlock: boolean;
  readonly ourUnsupportedUnits: readonly string[]; readonly ourTooManyRows: boolean;
  readonly scale120: BatchDuelScaleAction | null; readonly scale200: BatchDuelScaleAction | null;
}
export interface ProductionRowSiteInfo {
  readonly unitId: number; readonly unitZh: string; readonly allowedSites: readonly number[]; readonly defaultBuildingId: number;
}
export interface BatchProductionAction {
  readonly href?: string; readonly canOpenModal: boolean; readonly queueError: string | null; readonly isCustomQueue: boolean;
  readonly activeQueue: readonly FormationQueueRowSpec[]; readonly defaultQueue: readonly FormationQueueRowSpec[];
  readonly techIds: readonly number[]; readonly techNames: readonly string[]; readonly rowSites: readonly ProductionRowSiteInfo[];
  readonly buildingZhById: Readonly<Record<number, string>>; readonly blockedReason: string | null; readonly needsUnlock: boolean;
  readonly steady: FormationImperialSteadyResult | null;
  readonly steadyAnalysis: ImperialSteadyAnalysis | null;
}
export interface FormationBatchProjection {
  readonly displayTitle: string; readonly activePick: string; readonly evaluation: FormationBatchEvaluation;
  readonly mainResultUsable: boolean; readonly wholeArmyRebuildTimeUsable: boolean;
  readonly manualTrial: FormationManualTrialProjection | null;
  readonly goldTiers: ImperialGoldTiersProjection | null; readonly lineupOptions: readonly FormalLineupOption[];
  readonly trainTotal: BatchTrainTotalAction; readonly duel: BatchDuelAction; readonly production: BatchProductionAction;
}

export function defaultProductionQueueForUnits(
  catalog: FormationCatalog, civ: string, age: 2 | 3 | 4, unitIds: readonly number[], activePaidUnlockIds: readonly number[],
): { readonly rowSites: readonly ProductionRowSiteInfo[]; readonly defaultQueue: readonly FormationQueueRowSpec[]; readonly buildingZhById: Readonly<Record<number, string>> } {
  const buildingZhById: Record<number, string> = {}, rowSites: ProductionRowSiteInfo[] = [], defaultQueue: FormationQueueRowSpec[] = [];
  for (const unitId of unitIds) {
    const allowedSites = allowedProductionSitesForUnit(catalog, civ, age, unitId, activePaidUnlockIds);
    for (const bid of allowedSites) buildingZhById[bid] ??= catalog.core.buildingById[bid]?.zh ?? `建筑 ${bid}`;
    const defaultBuildingId = allowedSites[0] ?? 0;
    rowSites.push({ unitId, unitZh: catalog.core.unitById[unitId]?.zh ?? `单位 ${unitId}`, allowedSites, defaultBuildingId });
    if (defaultBuildingId > 0) defaultQueue.push({ unit: unitId, building: defaultBuildingId, count: 1 });
  }
  return { rowSites, defaultQueue, buildingZhById };
}

export function buildBatchDuelAction(batch: FormationBatchEvaluation, catalog: FormationCatalog, steadyBlockReason: string | null = null, isManualBatch = false): BatchDuelAction {
  const allRows = batch.rows ?? [];
  const trebRow = allRows.find((r) => r.unitId === TREBUCHET_UNIT_ID);
  const sourceFieldRows = allRows.filter((r) => r.unitId !== TREBUCHET_UNIT_ID);
  const aFieldRows = sourceFieldRows.map((r) => ({ unitId: r.unitId, unitZh: r.unitZh, qty: r.qty }));
  const aFieldTotal = aFieldRows.reduce((sum, r) => sum + r.qty, 0);
  const aFieldPopUsed = Math.round(sourceFieldRows.reduce((sum, r) => sum + r.popUsedMilli, 0)) / 1000;
  const trebuchetExcluded = Boolean(trebRow && aFieldRows.length > 0);
  const trebuchetQty = trebRow?.qty ?? 0;
  const trebuchetNote = trebuchetExcluded
    ? `实编 ${batch.totalQty} 只，巨型投石机 ${trebuchetQty} 架不参加 PK。仅带入 ${aFieldTotal} 只野战单位，不补兵。核费与生产仍保留巨投。`
    : null;

  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const duelEligibleCostIds: number[] = [];
  if (batch.activeCostTechIds.length > 0 && aFieldRows.length > 0) {
    const eligibleSet = new Set<number>();
    for (const row of aFieldRows) {
      const unit = catalog.core.unitById[row.unitId];
      if (unit) {
        for (const item of applicableTrainingTechs(simCtx, unit, batch.civ, batch.age)) eligibleSet.add(item.tech.id);
        for (const item of applicablePopSpaceTechs(simCtx, unit, batch.civ, batch.age)) eligibleSet.add(item.tech.id);
      }
    }
    for (const tid of batch.activeCostTechIds) if (eligibleSet.has(tid)) duelEligibleCostIds.push(tid);
  }
  const aTechIds =
    aFieldRows.length > 0
      ? computeEraMixedCombatTechIds({
          ctx: simCtx,
          units: catalog.core.units,
          unitById: catalog.core.unitById,
          civ: batch.civ,
          age: batch.age,
          unitIds: aFieldRows.map((r) => r.unitId),
          extraTechIds: duelEligibleCostIds,
        })
      : [];

  const batchPrefix = isManualBatch ? '手动本批' : '';
  const countText = trebuchetExcluded ? `带入野战单位 ${aFieldTotal} 名` : `实编 ${aFieldTotal} 名`;
  const hasEligibleBatch = !batch.linkError && !batch.inPlaceError && batch.pricingStatus !== 'unlock-required' && batch.pricingStatus !== 'unavailable' && Boolean(batch.rows);
  const fastFallbackNotice =
    aFieldTotal > FORMATION_DUEL_SIM2D_ENTITY_CAP && aFieldTotal <= 200
      ? `${batchPrefix}实占 ${aFieldPopUsed} 人口 / ${countText}，超 120 实体将用快速解析。`
      : null;
  const overCapText = `${batchPrefix}实占 ${aFieldPopUsed} 人口 / ${countText}，超过 PK 单侧 200 实体上限。请调低军队人口。${batch.pricingStatus === 'exact' && batch.totals ? '仍可核对训练总价。' : ''}`;
  const buildScaleAction = (targetCap: 120 | 200): BatchDuelScaleAction | null => {
    if (aFieldRows.length === 0 || aFieldRows.length > 3 || aFieldTotal <= targetCap) return null;
    const scaled = scaleFormationDuelRows(
      aFieldRows.map((row) => {
        const unit = catalog.core.unitById[row.unitId];
        return { unitId: row.unitId, qty: row.qty, ...(unit?.trainCount !== undefined ? { trainCount: unit.trainCount } : {}), ...(unit?.trainLimit !== undefined ? { trainLimit: unit.trainLimit } : {}) };
      }),
      targetCap,
    );
    if (!scaled.ok) return null;
    const encoded = encodeMixedDuelPendingB({
      rule: MIXED_RULE, data: mixedDataVersion(DATA_SOURCES),
      a: { civ: batch.civ, age: String(batch.age), techs: aTechIds.map(String), rows: scaled.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.scaledQty) })) },
    });
    return { href: `/duel?${encoded.toString()}`, targetCap, rows: scaled.rows, scaledTotal: scaled.scaledTotal, heroEntities: scaled.heroEntities, originalTotal: scaled.originalTotal };
  };
  const scale120 = buildScaleAction(120);
  const scale200 = buildScaleAction(200);
  const base = {
    label: aFieldTotal > FORMATION_DUEL_SIM2D_ENTITY_CAP && aFieldTotal <= 200 ? `按原规模进快速解析（${aFieldTotal} 名）` : trebuchetExcluded ? '仅测野战单位' : '单位 PK', aFieldRows, aFieldTotal, aFieldPopUsed, aTechIds, trebuchetExcluded, trebuchetQty, trebuchetNote,
    fastFallbackNotice, duelOverCapNotice: null as string | null, scale120, scale200,
  };
  const block = (
    blockedReason: string,
    extra: { needsUnlock?: boolean; ourUnsupportedUnits?: readonly string[]; ourTooManyRows?: boolean; duelOverCapNotice?: string | null } = {},
  ): BatchDuelAction => ({
    ...base, href: undefined, duelOverCapNotice: extra.duelOverCapNotice ?? null, blockedReason, needsUnlock: extra.needsUnlock ?? false,
    ourUnsupportedUnits: extra.ourUnsupportedUnits ?? [], ourTooManyRows: extra.ourTooManyRows ?? false,
  });

  if (steadyBlockReason) {
    return {
      ...base, href: undefined, label: '单位 PK', fastFallbackNotice: null, duelOverCapNotice: null,
      scale120: null, scale200: null, blockedReason: steadyBlockReason, needsUnlock: false,
      ourUnsupportedUnits: [], ourTooManyRows: false,
    };
  }
  if (batch.pricingStatus === 'unlock-required') {
    return block(`需先确认${batch.missingUnlocks.map((u) => u.zh).join('、')}，才能核费并带入其他工具。`, { needsUnlock: true });
  }
  if (batch.pricingStatus === 'unavailable') return block(batch.unavailableReason ?? '当前组合存在不可训练的兵种，暂不能带入单位 PK。');
  if (batch.linkError || batch.inPlaceError || !batch.rows) return block(batch.inPlaceError?.message ?? '请先更正冲突或越界参数后再带入单位 PK。');

  const ourUnsupportedUnits: string[] = [];
  if (aFieldRows.length === 0) ourUnsupportedUnits.push('我方没有可测的野战单位。');
  else {
    for (const row of aFieldRows) {
      const unit = catalog.core.unitById[row.unitId];
      if (!unit || row.unitId === CUMAN_MERCENARY_KIPCHAK_ID || !unitAvailable(catalog, batch.civ, row.unitId, batch.age)) {
        ourUnsupportedUnits.push(`${row.unitZh}（当前文明或时代不可用）`);
      } else if (mixedFighterError(fighterFrom(unit, baseStats(unit))) !== null) {
        ourUnsupportedUnits.push(`${row.unitZh}（战斗模型不支持）`);
      }
    }
  }
  if (aFieldRows.length > 3) return block('野战单位超过 3 行，请先调整组合。', { ourUnsupportedUnits, ourTooManyRows: true });
  if (ourUnsupportedUnits.length > 0) {
    const reason = ourUnsupportedUnits.length === 1 && aFieldRows.length === 0 ? ourUnsupportedUnits[0]! : `单位 PK 暂不可测算：${ourUnsupportedUnits.join('、')}。`;
    return block(reason, { ourUnsupportedUnits });
  }
  if (aFieldTotal < 1) return block('我方野战总人数须为 1–200 名。');
  if (aFieldTotal > 200) return block(overCapText, { duelOverCapNotice: hasEligibleBatch ? overCapText : null });

  const encoded = encodeMixedDuelPendingB({
    rule: MIXED_RULE, data: mixedDataVersion(DATA_SOURCES),
    a: { civ: batch.civ, age: String(batch.age), techs: aTechIds.map(String), rows: aFieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })) },
  });
  return { ...base, href: `/duel?${encoded.toString()}`, blockedReason: null, needsUnlock: false, ourUnsupportedUnits: [], ourTooManyRows: false };
}

export function buildBatchProductionAction(
  batch: FormationBatchEvaluation,
  catalog: FormationCatalog,
  options: {
    readonly queueQuery?: FormationQueueQuery;
    readonly steadyQuery?: FormationSteadyQuery;
    readonly manualTotal?: number;
    readonly routeId?: string;
    readonly activePick?: string;
    readonly batchRoleOverrides?: EvaluateFormationBatchInput['batchRoleOverrides'];
    readonly steadyResult?: FormationImperialSteadyResult | null;
    readonly steadyAnalysis?: ImperialSteadyAnalysis | null;
    readonly productionOptions?: ProductionCalculateOptions;
    readonly relicBlocked?: boolean;
  } = {},
): BatchProductionAction {
  const queueQuery = options.queueQuery ?? { kind: 'default' as const };
  const imperial = batch.age === 4;
  const heroUnitIds = imperial ? batch.unitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit !== undefined) : [];
  const refillUnitIds = imperial ? batch.unitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit === undefined) : batch.unitIds;
  const { rowSites, defaultQueue, buildingZhById } = defaultProductionQueueForUnits(catalog, batch.civ, batch.age, refillUnitIds, batch.activePaidUnlockIds);

  let techIds = [...new Set([...batch.activePaidUnlockIds, ...batch.activeCostTechIds.filter((tid) => {
    const freeSet = freeProductionTechs(catalog, { civ: batch.civ, age: batch.age });
    const availProdTechIds = new Set(productionTechs(catalog, { civ: batch.civ, age: batch.age }).map((t) => t.id));
    return availProdTechIds.has(tid) && !freeSet.has(tid);
  })])].sort((a, b) => a - b);
  let techNames = techIds.map((tid) => catalog.core.techById[tid]?.zh ?? `科技 ${tid}`);

  let queueError: string | null = queueQuery.kind === 'invalid' ? queueQuery.reason : null;
  let isCustomQueue = false;
  let activeQueue: readonly FormationQueueRowSpec[] = defaultQueue;
  let steady: FormationImperialSteadyResult | null = null;

  const steadyAnalysis = options.steadyAnalysis ?? null;
  const finishBlocked = (
    blockedReason: string,
    needsUnlock = false,
    overrides: Partial<Pick<BatchProductionAction, 'activeQueue' | 'isCustomQueue' | 'steady'>> = {},
  ): BatchProductionAction => ({
    href: undefined, canOpenModal: false, queueError, isCustomQueue: overrides.isCustomQueue ?? false,
    activeQueue: overrides.activeQueue ?? defaultQueue, defaultQueue,
    techIds, techNames, rowSites, buildingZhById, blockedReason, needsUnlock, steady: overrides.steady ?? steady, steadyAnalysis,
  });

  if (batch.linkError) return finishBlocked('请先重设损坏的链接参数后再测算持续生产。');
  if (batch.pricingStatus === 'unlock-required') {
    const unlockIds = [...new Set([...batch.activePaidUnlockIds, ...batch.missingUnlocks.map((u) => u.techId)])];
    const probeSites = defaultProductionQueueForUnits(catalog, batch.civ, batch.age, refillUnitIds, unlockIds);
    let pendingQueue: readonly FormationQueueRowSpec[] = activeQueue;
    let pendingCustom = false;
    if (!queueError && queueQuery.kind === 'explicit') {
      const rows = queueQuery.rows;
      const validWithUnlocks =
        rows.length === probeSites.rowSites.length &&
        rows.every((row, i) =>
          row.unit === probeSites.rowSites[i]!.unitId &&
          probeSites.rowSites[i]!.allowedSites.includes(row.building) &&
          Number.isInteger(row.count) &&
          row.count >= 0 &&
          row.count <= FORMATION_PRODUCTION_BUILDING_MAX,
        ) &&
        rows.some((r) => r.count > 0);
      if (validWithUnlocks) {
        pendingQueue = rows;
        pendingCustom = true;
      } else {
        queueError = '链接里的生产建筑队列与当前组合不符。请重新确认生产建筑。';
      }
    }
    return {
      href: undefined,
      canOpenModal: false,
      queueError,
      isCustomQueue: pendingCustom,
      activeQueue: pendingQueue,
      defaultQueue: probeSites.defaultQueue,
      techIds,
      techNames,
      rowSites: probeSites.rowSites,
      buildingZhById: { ...buildingZhById, ...probeSites.buildingZhById },
      blockedReason: `需先确认${batch.missingUnlocks.map((u) => u.zh).join('、')}，才能核费并带入其他工具。`,
      needsUnlock: true,
      steady: null,
      steadyAnalysis: null,
    };
  }
  if (batch.pricingStatus === 'unavailable') return finishBlocked(batch.unavailableReason ?? '当前组合存在不可训练的兵种，暂不能测算持续生产。');
  if (refillUnitIds.length > FORMATION_PRODUCTION_ROW_LIMIT) return finishBlocked(`持续生产最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`);
  if (refillUnitIds.length > 0 && rowSites.some((site) => site.allowedSites.length === 0)) return finishBlocked('当前组合缺少可训练建筑，暂不能测算持续生产。');

  if (!queueError && queueQuery.kind === 'explicit') {
    const rows = queueQuery.rows;
    const validOrder = rows.length === rowSites.length && rows.every((row, i) =>
      row.unit === rowSites[i]!.unitId && rowSites[i]!.allowedSites.includes(row.building) &&
      Number.isInteger(row.count) && row.count >= 0 && row.count <= FORMATION_PRODUCTION_BUILDING_MAX,
    );
    if (!validOrder || !rows.some((r) => r.count > 0)) queueError = '链接里的生产建筑队列与当前组合不符。请重新确认生产建筑。';
    else {
      activeQueue = rows;
      isCustomQueue = rows.some((r, i) => r.building !== defaultQueue[i]?.building || r.count !== defaultQueue[i]?.count);
    }
  }

  if (batch.inPlaceError) {
    return {
      href: undefined, canOpenModal: false, queueError, isCustomQueue, activeQueue, defaultQueue,
      techIds, techNames, rowSites, buildingZhById, blockedReason: batch.inPlaceError.message, needsUnlock: false, steady: null, steadyAnalysis: null,
    };
  }

  let config: ProductionConfig;
  if (imperial) {
    if (options.steadyQuery?.kind === 'invalid') return finishBlocked('请先重设损坏的稳态链接参数后再测算持续生产。');
    const steadyValues = options.steadyQuery?.kind === 'valid'
      ? options.steadyQuery.values
      : defaultFormationSteadyValues(queueQuery.kind !== 'default');
    const blockedByRelic = Boolean(options.relicBlocked || (steadyValues.relics > 0 && !options.productionOptions?.relicData));
    if (blockedByRelic) return finishBlocked('正在等待圣物收益数据。', false, { steady: null });
    const manualRows = steadyValues.mode === 'bldg' && queueQuery.kind === 'explicit' && !queueError ? queueQuery.rows : undefined;
    steady = options.steadyResult ?? solveFormationImperialSteady({
      ctx: catalog,
      civ: batch.civ,
      refillUnitIds,
      heroUnitIds,
      activePaidUnlockIds: batch.activePaidUnlockIds,
      activeCostTechIds: batch.activeCostTechIds,
      roleOverrides: options.batchRoleOverrides,
      steady: steadyValues,
      closeFarmReseed: steadyValues.closeFarmReseed,
      supply: buildFormationSteadySupply(batch.civ, steadyValues),
      ...(options.productionOptions ? { productionOptions: options.productionOptions } : {}),
      ...(manualRows ? { manualQueueRows: manualRows } : {}),
    });
    if (!steady.ok) return finishBlocked(steady.reason, false, { steady });
    activeQueue = steady.queueRows;
    if (steadyValues.mode === 'pace' || steadyValues.mode === 'split') isCustomQueue = false;
    config = steady.productionConfig;
    techIds = [...config.techs].sort((a, b) => a - b);
    techNames = techIds.map((tid) => catalog.core.techById[tid]?.zh ?? `科技 ${tid}`);
  } else {
    config = {
      civ: batch.civ, age: batch.age, walk: 3, farm: 1, techs: techIds,
      rows: activeQueue.map((r) => ({ unit: r.unit, building: r.building, count: String(r.count) })),
    };
    const calc = calculateProduction(catalog, config);
    if (calc.errors.length > 0) return finishBlocked(calc.errors[0]!, false, { activeQueue, isCustomQueue });
  }

  const buildHref = (): string | undefined => {
    if (queueError || activeQueue.length === 0) return undefined;
    const encoded = encodeProduction(config);
    if (!imperial || !steady?.ok || !options.routeId) return `/production?${encoded}`;
    const values = options.steadyQuery?.kind === 'valid' ? options.steadyQuery.values : defaultFormationSteadyValues(queueQuery.kind !== 'default');
    const supplySnap = snapshotFromSteadyValues(batch.civ, values);
    const origin: FormationProductionOriginV1 = {
      v: 1, civ: batch.civ, route: options.routeId, ...(options.activePick ? { pick: options.activePick } : {}),
      age: 4, unitIds: refillUnitIds, ...(heroUnitIds.length ? { heroIds: heroUnitIds } : {}),
      prevMode: values.mode,
      ...(values.mode === 'pace' ? { prevPace: values.paceMinutes === 4.5 ? '4.5' as const : values.paceMinutes === 2 ? '2' as const : '3' as const } : {}),
      ...(values.mode === 'split' ? { prevSplit: values.splitVillagerPop } : {}),
      ...(values.mode === 'bldg' ? { prevQueue: activeQueue } : {}),
      ...(values.mode !== 'bldg' && values.sites.length ? { prevSites: values.sites } : {}),
      prevWalk: values.walk, prevFarm: values.farm,
      prevStech: values.stech === undefined ? 'default' : values.stech === 'none' ? [] : values.stech,
      ...(batch.civ === 'Bengalis' ? { prevMaha: values.mahayana ?? true } : {}),
      ...(options.manualTotal !== undefined ? { prevManualN: options.manualTotal } : {}),
      prevReseed: Boolean(values.closeFarmReseed),
      ...(supplySnap ? { prevSupply: supplySnap, sentSupply: supplySnap } : {}),
      ...(batch.activePaidUnlockIds.length ? { unlockIds: batch.activePaidUnlockIds } : {}),
      ...(batch.activeCostTechIds.length ? { ctechIds: batch.activeCostTechIds } : {}),
      sentRows: activeQueue, sentTechs: techIds, sentWalk: values.walk, sentFarm: values.farm,
      sentMaha: batch.civ === 'Bengalis' && Boolean(config.supply?.mahayana),
    };
    return `/production?${encoded}&fm=${encodeFormationProductionOrigin(origin)}`;
  };

  return {
    href: buildHref(), canOpenModal: !imperial, queueError,
    isCustomQueue, activeQueue, defaultQueue, techIds, techNames, rowSites, buildingZhById, blockedReason: null, needsUnlock: false, steady, steadyAnalysis,
  };
}

/** 将 Pattern B 稳态可补行分配与固定英雄行合并为费用/编制投影；绝不把英雄再次送入分配器。 */
function mergeImperialSteadyAllocation(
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
  const allocation: FormationPopAllocationResult = {
    ok: true,
    age: 4,
    popBudget: popBudgetMilli / 1000,
    popBudgetMilli,
    minPop: evaluation.minTotal,
    minPopExact: evaluation.allocation.minPopExact,
    maxPop: FORMATION_BATCH_MAX_TOTAL,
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

/** 统一装配同兵量计费、黄金档位、换搭配与三处测算工具投影（issue 2621 分离主稳态与次级试算）。 */
export function projectFormationBatch({
  civ, route, effectiveUnitIds, activePick, catalog, batchQuery, queueQuery, steadyQuery, trialPopQuery, ageRoutes = [], goldTierGaps, productionOptions, relicBlocked = false,
}: {
  readonly civ: string; readonly route: CivFormationRoute; readonly effectiveUnitIds: readonly number[];
  readonly activePick: string; readonly catalog: FormationCatalog;
  readonly batchQuery?: EvaluateFormationBatchInput['batchQuery']; readonly queueQuery?: FormationQueueQuery;
  readonly steadyQuery?: FormationSteadyQuery;
  readonly trialPopQuery?: FormationTrialPopQuery;
  readonly ageRoutes?: readonly CivFormationRoute[]; readonly goldTierGaps?: CivFormationContent['goldTierGaps'];
  readonly productionOptions?: ProductionCalculateOptions;
  readonly relicBlocked?: boolean;
}): FormationBatchProjection {
  const effectiveBatchQuery = route.age === 4 && steadyQuery?.kind === 'invalid' && batchQuery?.kind !== 'invalid'
    ? { kind: 'invalid' as const, reason: steadyQuery.reason }
    : batchQuery;
  let evaluation = evaluateFormationBatch({ civ, age: route.age, effectiveOurUnits: effectiveUnitIds, catalog, batchQuery: effectiveBatchQuery, batchRoleOverrides: route.batchRoleOverrides });
  const manualTotal = route.age === 4
    ? (trialPopQuery?.kind === 'valid' ? trialPopQuery.total : undefined)
    : (batchQuery?.kind === 'valid' && batchQuery.values.hasExplicitTotal ? batchQuery.values.total : undefined);

  let steadyResult: FormationImperialSteadyResult | null = null;
  let steadyAnalysis: ImperialSteadyAnalysis | null = null;
  const isRelicBlocked = route.age === 4 && steadyQuery?.kind === 'valid' && (relicBlocked || (steadyQuery.values.relics > 0 && !productionOptions?.relicData));
  if (route.age === 4 && steadyQuery?.kind === 'valid' && !evaluation.linkError && !isRelicBlocked) {
    const heroUnitIds = effectiveUnitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit !== undefined);
    const refillUnitIds = effectiveUnitIds.filter((uid) => catalog.core.unitById[uid]?.trainLimit === undefined);
    steadyResult = solveFormationImperialSteady({
      ctx: catalog, civ, refillUnitIds, heroUnitIds,
      activePaidUnlockIds: evaluation.activePaidUnlockIds,
      activeCostTechIds: evaluation.activeCostTechIds,
      roleOverrides: route.batchRoleOverrides,
      steady: steadyQuery.values,
      closeFarmReseed: steadyQuery.values.closeFarmReseed,
      supply: buildFormationSteadySupply(civ, steadyQuery.values),
      ...(productionOptions ? { productionOptions } : {}),
      ...(steadyQuery.values.mode === 'bldg' && queueQuery?.kind === 'explicit' ? { manualQueueRows: queueQuery.rows } : {}),
    });
    if (steadyResult.ok && (steadyResult.status === 'ok' || steadyResult.status === 'hero-only') && steadyResult.heroPopMilli + steadyResult.remainingPopMilli > 0) {
      evaluation = mergeImperialSteadyAllocation(evaluation, steadyResult);
    }
    if (steadyQuery.values.mode === 'pace' && evaluation.pricingStatus !== 'unlock-required' && evaluation.pricingStatus !== 'unavailable') {
      steadyAnalysis = analyzeImperialSteady({
        catalog, civ, routeId: route.id, activePick, refillUnitIds, heroUnitIds,
        activePaidUnlockIds: evaluation.activePaidUnlockIds, activeCostTechIds: evaluation.activeCostTechIds,
        roleOverrides: route.batchRoleOverrides, steadyValues: steadyQuery.values, currentSteadyResult: steadyResult,
        ageRoutes, ...(productionOptions ? { productionOptions } : {}),
      });
    }
  }

  const mainSteadyReady = Boolean(
    steadyResult?.ok &&
      (steadyResult.status === 'ok' || steadyResult.status === 'hero-only') &&
      steadyResult.heroPopMilli + steadyResult.remainingPopMilli > 0,
  );
  const hasSteadyContext = route.age === 4 && steadyQuery !== undefined;
  const mainResultUsable = hasSteadyContext
    ? Boolean(
        !isRelicBlocked &&
          !evaluation.linkError &&
          !evaluation.inPlaceError &&
          evaluation.pricingStatus !== 'unlock-required' &&
          evaluation.pricingStatus !== 'unavailable' &&
          mainSteadyReady,
      )
    : Boolean(
        !evaluation.linkError &&
          !evaluation.inPlaceError &&
          evaluation.pricingStatus !== 'unlock-required' &&
          evaluation.pricingStatus !== 'unavailable' &&
          evaluation.rows,
      );
  const wholeArmyRebuildTimeUsable = Boolean(
    route.age === 4 &&
      mainResultUsable &&
      steadyResult?.ok &&
      steadyResult.status === 'ok' &&
      !steadyResult.hasPausedRows &&
      steadyResult.actualRebuildMinutes !== null &&
      Number.isFinite(steadyResult.actualRebuildMinutes) &&
      steadyResult.actualRebuildMinutes > 0,
  );

  const steadyBlockedReason = isRelicBlocked
    ? '正在等待圣物收益数据。'
    : route.age === 4 && steadyResult?.ok && (steadyResult.status === 'unreachable' || steadyResult.status === 'insufficient-army')
      ? (steadyResult.status === 'unreachable'
          ? (steadyResult.facilityPopMilli >= steadyResult.popCapMilli
              ? `大商站已占满 ${Math.floor(steadyResult.popCapMilli / 1000)} 人口上限，没有剩余人口。请减少座数。`
              : '当前建筑满产所需村民已达人口上限，无法留出军队。')
          : '余军不足以编齐各路，请减少建筑座数。')
      : null;

  // 帝王主区不可用时强制清空编队/费用/金差，绝不泄漏默认 70 人 35+35 报价（issue 2621）。
  if (hasSteadyContext && !mainResultUsable) {
    evaluation = {
      ...evaluation, total: 0, rows: null, totals: null, unweightedSum: null, goldSharePct: null,
      totalQty: 0, totalPopUsed: 0, totalPopUsedMilli: 0, unspentPop: 0, unspentPopMilli: 0, totalDeliveredQty: 0, totalSurplusQty: 0,
    };
  }

  const steadyPopCap = steadyResult?.ok ? steadyResult.popCapMilli / 1000 : undefined;
  const goldTiers = evaluateImperialGoldTiers({
    civ, route, activePick, evaluation, catalog,
    imperialRoutes: route.age === 4 ? ageRoutes : [], goldTierGaps,
    ...(steadyPopCap !== undefined ? { steadyPopCap } : {}),
  });
  const lineupOptions = route.candidate === true ? [] : buildFormalLineupOptions({
    routes: ageRoutes, age: route.age, tierId: route.age === 4 ? (goldTiers?.activeTierId ?? null) : null, activeRouteId: route.id, activePick, catalog,
  });
  const displayTitle = route.units.choices?.length ? effectiveUnitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`).join('＋') : route.title;
  const manualTrial =
    route.age === 4 && trialPopQuery && trialPopQuery.kind !== 'absent'
      ? buildFormationManualTrialProjection({
          civ, effectiveUnitIds, catalog, mainEvaluation: evaluation,
          trialPopQuery, batchRoleOverrides: route.batchRoleOverrides,
          buildDuelAction: buildBatchDuelAction,
        })
      : null;

  return {
    displayTitle, activePick, evaluation, mainResultUsable, wholeArmyRebuildTimeUsable, manualTrial,
    goldTiers, lineupOptions,
    trainTotal: buildBatchTrainTotalAction(evaluation, steadyBlockedReason),
    duel: buildBatchDuelAction(evaluation, catalog, steadyBlockedReason, false),
    production: buildBatchProductionAction(evaluation, catalog, {
      ...(queueQuery ? { queueQuery } : {}), ...(steadyQuery ? { steadyQuery } : {}),
      ...(manualTotal !== undefined ? { manualTotal } : {}), routeId: route.id, activePick,
      batchRoleOverrides: route.batchRoleOverrides, steadyResult, steadyAnalysis,
      ...(productionOptions ? { productionOptions } : {}), relicBlocked: isRelicBlocked,
    }),
  };
}
