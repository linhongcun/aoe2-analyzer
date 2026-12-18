/**
 * 阵容推荐三处测算工具（训练总价、单位 PK 单侧、持续生产）的独立校验与 URL 构造。
 * 位于 civFormations.ts 动态分包子树内，严禁被 UI 层静态导入。
 */
import { DATA_SOURCES } from '../data/sources';
import type { CivFormationContent, CivFormationRoute, FormationCatalog } from './civFormations';
import { applicableTrainingTechs } from './duelTrainingCost';
import { fighterFrom } from './duelFighter';
import {
  FORMATION_DUEL_SIM2D_ENTITY_CAP,
  FORMATION_PRODUCTION_BUILDING_MAX,
  FORMATION_PRODUCTION_ROW_LIMIT,
} from './formationBatchAlloc';
import {
  allowedProductionSitesForUnit,
  evaluateFormationBatch,
  type EvaluateFormationBatchInput,
  type FormationBatchEvaluation,
} from './formationBatch';
import type { FormationQueueQuery, FormationQueueRowSpec } from './formationBatchRoute';
import { buildBatchTrainTotalAction } from './formationBatchTrainTotal';
import {
  buildFormalLineupOptions,
  evaluateImperialGoldTiers,
  type FormalLineupOption,
  type ImperialGoldTiersProjection,
} from './formationGoldTiers';
import { CUMAN_MERCENARY_KIPCHAK_ID, TREBUCHET_UNIT_ID } from './gameIds';
import { encodeMixedDuelPendingB, mixedDataVersion } from './mixedDuelParams';
import { MIXED_RULE, mixedFighterError } from './mixedFight';
import { calculateProduction, encodeProduction, freeProductionTechs, productionTechs, type ProductionConfig } from './production';
import { baseStats, makeSimContext } from './simulator';
import { unitAvailable } from './unitAvailability';

export interface BatchTrainTotalAction {
  readonly href?: string;
  readonly techIds: readonly number[];
  readonly rows: readonly { readonly unitId: number; readonly qty: number }[];
  readonly blockedReason: string | null;
  readonly needsUnlock: boolean;
  readonly isEstimate: boolean;
}

export interface BatchDuelAction {
  readonly href?: string;
  readonly label: string;
  readonly aFieldRows: readonly { readonly unitId: number; readonly unitZh: string; readonly qty: number }[];
  readonly aFieldTotal: number;
  readonly aTechIds: readonly number[];
  readonly trebuchetExcluded: boolean;
  readonly trebuchetQty: number;
  readonly trebuchetNote: string | null;
  readonly fastFallbackNotice: string | null;
  readonly blockedReason: string | null;
  readonly needsUnlock: boolean;
  readonly ourUnsupportedUnits: readonly string[];
  readonly ourTooManyRows: boolean;
}

export interface ProductionRowSiteInfo {
  readonly unitId: number;
  readonly unitZh: string;
  readonly allowedSites: readonly number[];
  readonly defaultBuildingId: number;
}

export interface BatchProductionAction {
  readonly href?: string;
  readonly canOpenModal: boolean;
  readonly queueError: string | null;
  readonly isCustomQueue: boolean;
  readonly activeQueue: readonly FormationQueueRowSpec[];
  readonly defaultQueue: readonly FormationQueueRowSpec[];
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly rowSites: readonly ProductionRowSiteInfo[];
  readonly buildingZhById: Readonly<Record<number, string>>;
  readonly blockedReason: string | null;
  readonly needsUnlock: boolean;
}

export interface FormationBatchProjection {
  readonly displayTitle: string;
  readonly activePick: string;
  readonly evaluation: FormationBatchEvaluation;
  readonly goldTiers: ImperialGoldTiersProjection | null;
  readonly lineupOptions: readonly FormalLineupOption[];
  readonly trainTotal: BatchTrainTotalAction;
  readonly duel: BatchDuelAction;
  readonly production: BatchProductionAction;
}

export function defaultProductionQueueForUnits(
  catalog: FormationCatalog,
  civ: string,
  age: 2 | 3 | 4,
  unitIds: readonly number[],
  activePaidUnlockIds: readonly number[],
): {
  readonly rowSites: readonly ProductionRowSiteInfo[];
  readonly defaultQueue: readonly FormationQueueRowSpec[];
  readonly buildingZhById: Readonly<Record<number, string>>;
} {
  const buildingZhById: Record<number, string> = {};
  const rowSites: ProductionRowSiteInfo[] = [];
  const defaultQueue: FormationQueueRowSpec[] = [];

  for (const unitId of unitIds) {
    const unit = catalog.core.unitById[unitId];
    const allowedSites = allowedProductionSitesForUnit(catalog, civ, age, unitId, activePaidUnlockIds);
    for (const bid of allowedSites) {
      if (!buildingZhById[bid]) {
        buildingZhById[bid] = catalog.core.buildingById[bid]?.zh ?? `建筑 ${bid}`;
      }
    }
    const defaultBuildingId = allowedSites[0] ?? 0;
    rowSites.push({
      unitId,
      unitZh: unit?.zh ?? `单位 ${unitId}`,
      allowedSites,
      defaultBuildingId,
    });
    if (defaultBuildingId > 0) {
      defaultQueue.push({ unit: unitId, building: defaultBuildingId, count: 1 });
    }
  }

  return { rowSites, defaultQueue, buildingZhById };
}

export function buildBatchDuelAction(batch: FormationBatchEvaluation, catalog: FormationCatalog): BatchDuelAction {
  const allRows = batch.rows ?? [];
  const trebRow = allRows.find((r) => r.unitId === TREBUCHET_UNIT_ID);
  const aFieldRows = allRows
    .filter((r) => r.unitId !== TREBUCHET_UNIT_ID)
    .map((r) => ({ unitId: r.unitId, unitZh: r.unitZh, qty: r.qty }));
  const aFieldTotal = aFieldRows.reduce((sum, r) => sum + r.qty, 0);
  const trebuchetExcluded = Boolean(trebRow && aFieldRows.length > 0);
  const trebuchetQty = trebRow?.qty ?? 0;
  const trebuchetNote = trebuchetExcluded
    ? `原队 ${batch.total} 名，巨型投石机 ${trebuchetQty} 名不支持 PK。只送 ${aFieldTotal} 名野战单位，不补足。核费与生产仍保留巨投。`
    : null;

  // 计算 A 方 PK 有效科技：仅包含对野战行适用的已选费用科技（严禁传入 unlock）
  const simCtx = makeSimContext(catalog.core.techs, catalog.trees);
  const duelEligibleCostIds: number[] = [];
  if (batch.activeCostTechIds.length > 0 && aFieldRows.length > 0) {
    const eligibleSet = new Set<number>();
    for (const row of aFieldRows) {
      const unit = catalog.core.unitById[row.unitId];
      if (!unit) continue;
      for (const item of applicableTrainingTechs(simCtx, unit, batch.civ, batch.age)) {
        eligibleSet.add(item.tech.id);
      }
    }
    for (const tid of batch.activeCostTechIds) {
      if (eligibleSet.has(tid)) duelEligibleCostIds.push(tid);
    }
  }
  const aTechIds = [...new Set(duelEligibleCostIds)].sort((a, b) => a - b);

  const baseResult = {
    label: trebuchetExcluded ? '仅测野战单位' : '单位 PK',
    aFieldRows,
    aFieldTotal,
    aTechIds,
    trebuchetExcluded,
    trebuchetQty,
    trebuchetNote,
    fastFallbackNotice:
      aFieldTotal > FORMATION_DUEL_SIM2D_ENTITY_CAP
        ? '野战单位超过 120 名，单位 PK 将使用快速解析。'
        : null,
  };

  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return {
      ...baseResult,
      href: undefined,
      blockedReason: `需先确认${names}，才能核费并带入其他工具。`,
      needsUnlock: true,
      ourUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }
  if (batch.pricingStatus === 'unavailable') {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: batch.unavailableReason ?? '当前组合存在不可训练的兵种，暂不能带入单位 PK。',
      needsUnlock: false,
      ourUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }

  if (batch.linkError || batch.inPlaceError || !batch.rows) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: batch.inPlaceError?.message ?? '请先更正冲突或越界参数后再带入单位 PK。',
      needsUnlock: false,
      ourUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }

  const ourUnsupportedUnits: string[] = [];
  if (aFieldRows.length === 0) {
    ourUnsupportedUnits.push('我方没有可测的野战单位。');
  } else {
    for (const row of aFieldRows) {
      const unit = catalog.core.unitById[row.unitId];
      if (!unit || row.unitId === CUMAN_MERCENARY_KIPCHAK_ID || !unitAvailable(catalog, batch.civ, row.unitId, batch.age)) {
        ourUnsupportedUnits.push(`${row.unitZh}（当前文明或时代不可用）`);
        continue;
      }
      const err = mixedFighterError(fighterFrom(unit, baseStats(unit)));
      if (err !== null) ourUnsupportedUnits.push(`${row.unitZh}（战斗模型不支持）`);
    }
  }

  const ourTooManyRows = aFieldRows.length > 3;
  if (ourTooManyRows) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: '野战单位超过 3 行，请先调整组合。',
      needsUnlock: false,
      ourUnsupportedUnits,
      ourTooManyRows: true,
    };
  }

  if (ourUnsupportedUnits.length > 0) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason:
        ourUnsupportedUnits.length === 1 && aFieldRows.length === 0
          ? ourUnsupportedUnits[0]!
          : `单位 PK 暂不可测算：${ourUnsupportedUnits.join('、')}。`,
      needsUnlock: false,
      ourUnsupportedUnits,
      ourTooManyRows: false,
    };
  }

  if (aFieldTotal < 1 || aFieldTotal > 200) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: '我方野战总人数须为 1–200 名。',
      needsUnlock: false,
      ourUnsupportedUnits,
      ourTooManyRows: false,
    };
  }

  const encoded = encodeMixedDuelPendingB({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: {
      civ: batch.civ,
      age: String(batch.age),
      techs: aTechIds.map(String),
      rows: aFieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
    },
  });

  return {
    ...baseResult,
    href: `/duel?${encoded.toString()}`,
    blockedReason: null,
    needsUnlock: false,
    ourUnsupportedUnits: [],
    ourTooManyRows: false,
  };
}

export function buildBatchProductionAction(
  batch: FormationBatchEvaluation,
  catalog: FormationCatalog,
  queueQuery: FormationQueueQuery = { kind: 'default' },
): BatchProductionAction {
  const { rowSites, defaultQueue, buildingZhById } = defaultProductionQueueForUnits(
    catalog,
    batch.civ,
    batch.age,
    batch.unitIds,
    batch.activePaidUnlockIds,
  );

  // 仅带适用解锁（不含免费 47）和持续生产可用费用科技（不含战斗专属科技）
  const freeSet = freeProductionTechs(catalog, { civ: batch.civ, age: batch.age });
  const availProdTechIds = new Set(productionTechs(catalog, { civ: batch.civ, age: batch.age }).map((t) => t.id));
  const prodEligibleCostIds = batch.activeCostTechIds.filter((tid) => availProdTechIds.has(tid) && !freeSet.has(tid));
  const techIds = [...new Set([...batch.activePaidUnlockIds, ...prodEligibleCostIds])].sort((a, b) => a - b);
  const techNames = techIds.map((tid) => catalog.core.techById[tid]?.zh ?? `科技 ${tid}`);

  let queueError: string | null = queueQuery.kind === 'invalid' ? queueQuery.reason : null;
  let isCustomQueue = false;
  let activeQueue: readonly FormationQueueRowSpec[] = defaultQueue;

  const baseBlocked = (blockedReason: string, needsUnlock = false): BatchProductionAction => ({
    href: undefined,
    canOpenModal: false,
    queueError,
    isCustomQueue: false,
    activeQueue: defaultQueue,
    defaultQueue,
    techIds,
    techNames,
    rowSites,
    buildingZhById,
    blockedReason,
    needsUnlock,
  });

  if (batch.linkError) return baseBlocked('请先重设损坏的链接参数后再测算持续生产。');
  if (batch.inPlaceError) return baseBlocked(batch.inPlaceError.message);

  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return baseBlocked(`需先确认${names}，才能核费并带入其他工具。`, true);
  }
  if (batch.pricingStatus === 'unavailable') {
    return baseBlocked(batch.unavailableReason ?? '当前组合存在不可训练的兵种，暂不能测算持续生产。');
  }
  if (batch.unitIds.length === 0 || batch.unitIds.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return baseBlocked(`持续生产最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`);
  }
  if (rowSites.some((site) => site.allowedSites.length === 0)) {
    return baseBlocked('当前组合缺少可训练建筑，暂不能测算持续生产。');
  }

  if (!queueError && queueQuery.kind === 'explicit') {
    const rows = queueQuery.rows;
    const validOrder =
      rows.length === rowSites.length &&
      rows.every(
        (row, idx) =>
          row.unit === rowSites[idx]!.unitId &&
          rowSites[idx]!.allowedSites.includes(row.building) &&
          Number.isInteger(row.count) &&
          row.count >= 0 &&
          row.count <= FORMATION_PRODUCTION_BUILDING_MAX,
      );
    const nonZero = rows.some((row) => row.count > 0);
    if (!validOrder || !nonZero) {
      queueError = '链接里的生产建筑队列与当前组合不符。请重新确认生产建筑。';
    } else {
      activeQueue = rows;
      isCustomQueue = rows.some((row, idx) => row.building !== defaultQueue[idx]?.building || row.count !== defaultQueue[idx]?.count);
    }
  }

  const config: ProductionConfig = {
    civ: batch.civ,
    age: batch.age,
    walk: 3,
    farm: 1,
    techs: techIds,
    rows: activeQueue.map((row) => ({ unit: row.unit, building: row.building, count: String(row.count) })),
  };
  const calc = calculateProduction(catalog, config);
  if (calc.errors.length > 0) {
    return baseBlocked(calc.errors[0]!);
  }

  return {
    href: queueError ? undefined : `/production?${encodeProduction(config)}`,
    canOpenModal: true,
    queueError,
    isCustomQueue,
    activeQueue,
    defaultQueue,
    techIds,
    techNames,
    rowSites,
    buildingZhById,
    blockedReason: null,
    needsUnlock: false,
  };
}

/** 统一装配同兵量计费、黄金档位、换搭配与三处测算工具投影，挂在 projectFormationBundle 的返回值上。 */
export function projectFormationBatch({
  civ,
  route,
  effectiveUnitIds,
  activePick,
  catalog,
  batchQuery,
  queueQuery,
  ageRoutes = [],
  goldTierGaps,
}: {
  readonly civ: string;
  readonly route: CivFormationRoute;
  readonly effectiveUnitIds: readonly number[];
  readonly activePick: string;
  readonly catalog: FormationCatalog;
  readonly batchQuery?: EvaluateFormationBatchInput['batchQuery'];
  readonly queueQuery?: FormationQueueQuery;
  readonly ageRoutes?: readonly CivFormationRoute[];
  readonly goldTierGaps?: CivFormationContent['goldTierGaps'];
}): FormationBatchProjection {
  const evaluation = evaluateFormationBatch({
    civ,
    age: route.age,
    effectiveOurUnits: effectiveUnitIds,
    catalog,
    batchQuery,
    batchRoleOverrides: route.batchRoleOverrides,
  });
  const goldTiers = evaluateImperialGoldTiers({
    civ,
    route,
    activePick,
    evaluation,
    catalog,
    imperialRoutes: route.age === 4 ? ageRoutes : [],
    goldTierGaps,
  });
  const lineupOptions =
    route.candidate === true
      ? []
      : buildFormalLineupOptions({
          routes: ageRoutes,
          age: route.age,
          tierId: route.age === 4 ? (goldTiers?.activeTierId ?? null) : null,
          activeRouteId: route.id,
          activePick,
          catalog,
        });
  const names = effectiveUnitIds.map((uid) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`);
  const displayTitle = route.units.choices?.length ? names.join('＋') : route.title;
  const trainTotal = buildBatchTrainTotalAction(evaluation);
  const duel = buildBatchDuelAction(evaluation, catalog);
  const production = buildBatchProductionAction(evaluation, catalog, queueQuery);
  return { displayTitle, activePick, evaluation, goldTiers, lineupOptions, trainTotal, duel, production };
}
