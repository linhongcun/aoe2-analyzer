/**
 * 阵容推荐三处测算工具（训练总价、单位 PK、持续生产）的独立校验与 URL 构造。
 * 位于 civFormations.ts 动态分包子树内，严禁被 UI 层静态导入。
 */
import { DATA_SOURCES } from '../data/sources';
import type { FormationCatalog } from './civFormations';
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
import type { DirectedFormationProjection, EffectiveEnemySide } from './formationCounters';
import { TREBUCHET_UNIT_ID } from './formationEnemyCatalog';
import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import { encodeMixedDuel, mixedDataVersion } from './mixedDuelParams';
import { MIXED_RULE, mixedFighterError } from './mixedFight';
import { calculateProduction, encodeProduction, freeProductionTechs, productionTechs, type ProductionConfig } from './production';
import { baseStats, makeSimContext } from './simulator';
import { encodeTrainTotal, TRAIN_TOTAL_QTY_MAX } from './trainTotal';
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
  readonly bSide: EffectiveEnemySide | null;
  readonly trebuchetExcluded: boolean;
  readonly trebuchetQty: number;
  readonly trebuchetNote: string | null;
  readonly fastFallbackNotice: string | null;
  readonly blockedReason: string | null;
  readonly needsUnlock: boolean;
  readonly enemyGateHint: string | null;
  readonly ourUnsupportedUnits: readonly string[];
  readonly enemyUnsupportedUnits: readonly string[];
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
  readonly evaluation: FormationBatchEvaluation;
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

export function buildBatchTrainTotalAction(
  batch: FormationBatchEvaluation,
  directed: DirectedFormationProjection,
): BatchTrainTotalAction {
  const activeTier = batch.activeTier;
  const rows = activeTier ? activeTier.rows.map((r) => ({ unitId: r.unitId, qty: r.qty })) : [];
  const techIds = [...batch.activePaidUnlockIds, ...batch.activeCostTechIds].sort((a, b) => a - b);

  if (directed.adjustmentError) {
    return { href: undefined, techIds, rows, blockedReason: '请先还原冲突的调整条件后再核对训练总价。', needsUnlock: false, isEstimate: false };
  }
  if (batch.linkError) {
    return { href: undefined, techIds, rows, blockedReason: '请先重设损坏的链接参数后再核对训练总价。', needsUnlock: false, isEstimate: false };
  }
  if (batch.inPlaceError) {
    return { href: undefined, techIds, rows, blockedReason: batch.inPlaceError.message, needsUnlock: false, isEstimate: false };
  }
  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `需先确认训练解锁条件（${names}）后再核对训练总价。`,
      needsUnlock: true,
      isEstimate: false,
    };
  }
  if (batch.pricingStatus === 'estimate') {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: '当前含未完整核实的费用减免或科技效果，暂不提供整队精确核费。',
      needsUnlock: false,
      isEstimate: true,
    };
  }
  if (batch.pricingStatus === 'unavailable' || !activeTier) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: batch.unavailableReason ?? '当前组合暂无法核对训练总价。',
      needsUnlock: false,
      isEstimate: false,
    };
  }
  if (rows.length === 0 || rows.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `训练总价最多支持 ${FORMATION_PRODUCTION_ROW_LIMIT} 行，请先缩减阵容行数。`,
      needsUnlock: false,
      isEstimate: false,
    };
  }
  if (rows.some((r) => r.qty < 1 || r.qty > TRAIN_TOTAL_QTY_MAX)) {
    return {
      href: undefined,
      techIds,
      rows,
      blockedReason: `每行人数须为 1–${TRAIN_TOTAL_QTY_MAX} 的整数。`,
      needsUnlock: false,
      isEstimate: false,
    };
  }

  const encoded = encodeTrainTotal({
    civ: batch.civ,
    age: batch.age,
    ageRaw: null,
    techs: techIds,
    rows: rows.map((r) => ({ unit: r.unitId, qty: String(r.qty) })),
  });
  return {
    href: `/production?${encoded}`,
    techIds,
    rows,
    blockedReason: null,
    needsUnlock: false,
    isEstimate: false,
  };
}

export function buildBatchDuelAction(
  batch: FormationBatchEvaluation,
  directed: DirectedFormationProjection,
  catalog: FormationCatalog,
): BatchDuelAction {
  const unitName = (uid: number) => catalog.core.unitById[uid]?.zh ?? `单位 ${uid}`;
  const activeTier = batch.activeTier;
  const allRows = activeTier ? activeTier.rows : [];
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

  // 计算 A 方 PK 有效科技：显式战斗科技 + 对野战行适用的已选费用科技（严禁传入 unlock）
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
  const aTechIds = [...new Set([...(directed.adjustmentError ? [] : directed.activeTechIds), ...duelEligibleCostIds])].sort((a, b) => a - b);
  const bSide = directed.duel.bSide;

  const baseResult = {
    label: trebuchetExcluded ? '仅测野战单位' : bSide?.isExample ? '用示例试算 PK' : '带入单位 PK',
    aFieldRows,
    aFieldTotal,
    aTechIds,
    bSide,
    trebuchetExcluded,
    trebuchetQty,
    trebuchetNote,
    fastFallbackNotice:
      aFieldTotal > FORMATION_DUEL_SIM2D_ENTITY_CAP
        ? `我方 ${aFieldTotal} 名，超过 ${FORMATION_DUEL_SIM2D_ENTITY_CAP} 个实体，改用快速解析。人数不变。`
        : null,
  };

  // 1. 付费训练解锁未确认门控（严格优先，杜绝与上方「暂时不能训练」矛盾）
  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return {
      ...baseResult,
      href: undefined,
      blockedReason: `需要先确认训练解锁条件（${names}）后再带入单位 PK。`,
      needsUnlock: true,
      enemyGateHint: null,
      ourUnsupportedUnits: [],
      enemyUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }
  if (batch.pricingStatus === 'unavailable') {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: batch.unavailableReason ?? '当前组合存在不可训练的兵种，暂不能带入单位 PK。',
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits: [],
      enemyUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }

  // 2. 链接错误、调整冲突、敌情错误或原位越界错误
  if (batch.linkError || batch.inPlaceError || directed.enemyError || directed.adjustmentError || !activeTier) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: batch.inPlaceError?.message ?? '请先更正冲突或越界参数后再带入单位 PK。',
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits: [],
      enemyUnsupportedUnits: [],
      ourTooManyRows: false,
    };
  }

  // 3. 我方野战单位校验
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

  // 4. 敌情门槛
  if (!bSide) {
    let enemyGateHint = '尚未确认对手主力，暂不能定向 PK。在上方「对手主力」中填写敌情。';
    if (directed.enemy.mode === 'kind' && directed.enemy.wing !== undefined) {
      enemyGateHint = '只报两个大类时不配示例，请改填具体敌方兵种后再试算对战。';
    } else if (directed.enemy.mode === 'kind' && !directed.enemy.exampleActive) {
      enemyGateHint = '只知道对手类型。选用具名示例后才能试算。';
    } else if (directed.enemy.mode === 'specific' && directed.enemy.partnerMode === 'unknown' && !directed.enemy.testSeenOnly) {
      enemyGateHint = '还不清楚对手的搭档。只测所见主力会漏算搭档。';
    }
    return {
      ...baseResult,
      href: undefined,
      blockedReason: ourTooManyRows
        ? '野战单位超过 3 行，请先调整组合。'
        : ourUnsupportedUnits.length > 0
          ? ourUnsupportedUnits[0]!
          : null,
      needsUnlock: false,
      enemyGateHint,
      ourUnsupportedUnits,
      enemyUnsupportedUnits: [],
      ourTooManyRows,
    };
  }

  // 5. B 方核验
  const enemyUnsupportedUnits: string[] = [];
  if (bSide.unitIds.length === 0 || bSide.unitIds.length > 3) {
    enemyUnsupportedUnits.push('敌方兵种行数超出单位 PK 限制。');
  } else {
    for (const uid of bSide.unitIds) {
      const unit = catalog.core.unitById[uid];
      if (!unit || uid === CUMAN_MERCENARY_KIPCHAK_ID || !unitAvailable(catalog, bSide.civ, uid, bSide.age)) {
        enemyUnsupportedUnits.push(`${unitName(uid)}（敌方文明或时代不可用）`);
        continue;
      }
      if (uid === TREBUCHET_UNIT_ID) {
        enemyUnsupportedUnits.push('对手有巨型投石机，无法完整带入。请核对敌情。');
        continue;
      }
      const err = mixedFighterError(fighterFrom(unit, baseStats(unit)));
      if (err !== null) enemyUnsupportedUnits.push(`${unitName(uid)}（战斗模型不支持，请核对敌情）`);
    }
  }

  if (ourTooManyRows) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: '野战单位超过 3 行，请先调整组合。',
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits,
      enemyUnsupportedUnits,
      ourTooManyRows: true,
    };
  }

  if (ourUnsupportedUnits.length > 0) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: ourUnsupportedUnits.length === 1 && aFieldRows.length === 0
        ? ourUnsupportedUnits[0]!
        : `单位 PK 暂不可测算：${ourUnsupportedUnits.join('、')}。`,
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits,
      enemyUnsupportedUnits,
      ourTooManyRows: false,
    };
  }

  if (enemyUnsupportedUnits.length > 0) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: enemyUnsupportedUnits.join(' '),
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits,
      enemyUnsupportedUnits,
      ourTooManyRows: false,
    };
  }

  if (aFieldTotal < 1 || aFieldTotal > 200) {
    return {
      ...baseResult,
      href: undefined,
      blockedReason: '我方野战总人数须为 1–200 名。',
      needsUnlock: false,
      enemyGateHint: null,
      ourUnsupportedUnits,
      enemyUnsupportedUnits,
      ourTooManyRows: false,
    };
  }

  const encoded = encodeMixedDuel({
    rule: MIXED_RULE,
    data: mixedDataVersion(DATA_SOURCES),
    a: {
      civ: batch.civ,
      age: String(batch.age),
      techs: aTechIds.map(String),
      rows: aFieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })),
    },
    b: {
      civ: bSide.civ,
      age: String(bSide.age),
      techs: [],
      rows: bSide.unitIds.map((uid) => ({ uid: String(uid), qty: '10' })),
    },
  });

  return {
    ...baseResult,
    href: `/duel?${encoded.toString()}`,
    blockedReason: null,
    needsUnlock: false,
    enemyGateHint: null,
    ourUnsupportedUnits: [],
    enemyUnsupportedUnits: [],
    ourTooManyRows: false,
  };
}

export function buildBatchProductionAction(
  batch: FormationBatchEvaluation,
  directed: DirectedFormationProjection,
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

  if (directed.adjustmentError) return baseBlocked('请先还原冲突的调整条件后再测算持续生产。');
  if (batch.linkError) return baseBlocked('请先重设损坏的链接参数后再测算持续生产。');
  if (batch.inPlaceError) return baseBlocked(batch.inPlaceError.message);

  if (batch.pricingStatus === 'unlock-required') {
    const names = batch.missingUnlocks.map((u) => u.zh).join('、');
    return baseBlocked(`需要先确认训练解锁条件（${names}）后再测算持续生产。`, true);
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

/** 统一装配同兵量计费与三处测算工具投影，挂在 projectFormationWithEnemy 的返回值上。 */
export function projectFormationBatch({
  directed,
  catalog,
  batchQuery,
  queueQuery,
}: {
  readonly directed: DirectedFormationProjection;
  readonly catalog: FormationCatalog;
  readonly batchQuery?: EvaluateFormationBatchInput['batchQuery'];
  readonly queueQuery?: FormationQueueQuery;
}): FormationBatchProjection {
  const evaluation = evaluateFormationBatch({
    civ: directed.ourCiv,
    age: directed.ourAge,
    effectiveOurUnits: directed.effectiveOurUnits,
    catalog,
    batchQuery,
    optionalFieldDrop: directed.match?.proposal?.optionalFieldDrop,
    adopted: directed.adopted,
    fieldDropActive: directed.fieldDropActive,
  });
  const trainTotal = buildBatchTrainTotalAction(evaluation, directed);
  const duel = buildBatchDuelAction(evaluation, directed, catalog);
  const production = buildBatchProductionAction(evaluation, directed, catalog, queueQuery);
  return { evaluation, trainTotal, duel, production };
}
