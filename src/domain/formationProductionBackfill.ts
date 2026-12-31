/** 阵容来源真值核验与持续生产主动回填判定；不静态引入阵容目录，目录索引由调用方动态注入。 */
import { evaluateTrainTotal } from './trainTotal';
import type { FormationProductionOriginV1, FormationProductionQueueRow } from './formationProductionOrigin';
import {
  canonicalSupplyIntStr, checkOriginSupplyCivOwnership, FOOD_TASK_ZH,
} from './formationProductionSupplyDiff';
import {
  BUILDING_LIMIT, calculateProduction, effectiveProductionTechs, freeProductionTechs,
  productionBuildings, productionTechs, type ProductionConfig, type ProductionContext, type ProductionResult,
} from './production';
import { isFrontlineBuildingAvailableAtAge, quoteFrontlineSpend } from './frontlineBuildings';
import { clampSaxonControlled, FRONTLINE_MAX_ROWS, hasDetinetsEligibleRow, isValidFrontlinePeriod, type FrontlineBuildingRow } from './frontlineRoute';
import { formatSaxonsDropOffRate, isCivSupplyTech, parseSaxonsDropOffRate, readCivSupplyData } from './productionCivSupply';
import { validateProductionSupply } from './productionSupply';
import {
  DEFAULT_PRODUCTION_SUPPLY, LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX, SUPPLY_LIVESTOCK_MAX, SUPPLY_RELIC_MAX, SUPPLY_TUNTIAN_MAX,
  type ProductionCivSupplyConfig, type ProductionSupplyConfig,
} from './productionSupplyTypes';
import { applicableTrainingTechs } from './duelTrainingCost';
import { makeSimContext } from './simulator';
import { TRAINING_UNLOCK_TECH_ID_SET } from './trainingUnlocks';
import { applicablePopSpaceTechs } from './unitPopulation';
import type { FormationSteadyTechOverride } from './formationSteadyRoute';
import { SPLIT_NO_FACILITY_MIN } from './formationSplitBounds';
import { resolveImperialSteadyMaxSplit } from './formationImperialSteadyRules';

import {
  appendCarriedFormationSupplyParams,
  buildApplyBackfillHref,
  buildFormationBackfillReceipt,
  buildReturnOriginalHref,
  summarizeCarriedFormationSupply,
} from './formationProductionBackfillHref';

export { appendCarriedFormationSupplyParams, buildApplyBackfillHref, buildFormationBackfillReceipt, buildReturnOriginalHref };

export interface VerifiedFormationProductionOrigin {
  readonly origin: FormationProductionOriginV1;
  readonly title: string;
  readonly requiredPaidUnlockIds: readonly number[];
  readonly eligibleCostTechIds: readonly number[];
  readonly eligiblePopTechIds: readonly number[];
}

export type FormationOriginUiState =
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid'; readonly reason: string }
  | { readonly kind: 'loading'; readonly rawFm: string; readonly origin: FormationProductionOriginV1 }
  | { readonly kind: 'verified'; readonly rawFm: string; readonly verified: VerifiedFormationProductionOrigin };

interface FormationRouteShape {
  readonly id: string;
  readonly title: string;
  readonly age: 2 | 3 | 4;
  readonly style?: 'fun';
  readonly units: { readonly core: readonly number[]; readonly choices?: readonly (readonly number[])[] };
}
interface FormationPickShape {
  readonly ok: boolean;
  readonly groupIndex?: number;
  readonly units?: readonly number[];
}
export interface FormationOriginCatalogIndex {
  readonly findFormationRoute: (civ: string, routeId: string) => FormationRouteShape | undefined;
  readonly resolveFormationPick: (route: FormationRouteShape, rawPick: string | null) => FormationPickShape;
}

const uniqueSorted = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);
const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id, index) => id === b[index]);
const isFiniteDist = (value: number) => Number.isFinite(value) && value >= 0 && value <= 10;

function requiredUnlocksForUnits(ctx: ProductionContext, civ: string, unitIds: readonly number[]): number[] {
  if (!unitIds.length) return [];
  const freeSet = freeProductionTechs(ctx, { civ, age: 4 });
  const probe = evaluateTrainTotal(ctx, { civ, age: 4, ageRaw: null, techs: [], rows: unitIds.map((unit) => ({ unit, qty: '1' })) });
  return uniqueSorted(probe.lines.flatMap((line) => (line.status === 'unavail' && line.needUnlockId !== null && !freeSet.has(line.needUnlockId) ? [line.needUnlockId] : [])));
}

/** 第二层目录真值核验；catalogIndex 必须来自调用方动态 import 的 civFormations 模块。 */
export function verifyFormationProductionOrigin(
  ctx: ProductionContext,
  origin: FormationProductionOriginV1,
  catalogIndex: FormationOriginCatalogIndex,
): { readonly ok: true; readonly verified: VerifiedFormationProductionOrigin } | { readonly ok: false; readonly reason: string } {
  const route = catalogIndex.findFormationRoute(origin.civ, origin.route);
  if (!route || route.age !== 4 || route.style === 'fun') return { ok: false, reason: 'route-not-found-or-not-imperial' };
  const pickRes = catalogIndex.resolveFormationPick(route, origin.pick ?? null);
  if (!pickRes.ok || !pickRes.units || pickRes.groupIndex === undefined) return { ok: false, reason: 'pick-invalid' };
  if ((origin.pick === undefined) !== (pickRes.groupIndex === 0)) return { ok: false, reason: 'pick-canonical-mismatch' };

  const expectedHeroIds = pickRes.units.filter((uid) => ctx.core.unitById[uid]?.trainLimit !== undefined);
  const expectedRefillIds = pickRes.units.filter((uid) => ctx.core.unitById[uid]?.trainLimit === undefined);
  const originHeroIds = origin.heroIds ?? [];
  if (!sameIds(origin.unitIds, expectedRefillIds) || !sameIds(originHeroIds, expectedHeroIds)) return { ok: false, reason: 'unit-list-mismatch-catalog' };

  const availableProduction = productionTechs(ctx, { civ: origin.civ, age: 4 });
  const availableProdIds = new Set(availableProduction.map((tech) => tech.id));
  const freeSet = freeProductionTechs(ctx, { civ: origin.civ, age: 4 });
  const requiredPaidUnlockIds = requiredUnlocksForUnits(ctx, origin.civ, expectedRefillIds);
  if (!sameIds(uniqueSorted(origin.unlockIds ?? []), requiredPaidUnlockIds)) return { ok: false, reason: 'unlock-mismatch-catalog' };

  const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
  const eligibleCost = new Set<number>();
  const eligiblePop = new Set<number>();
  for (const uid of pickRes.units) {
    const unit = ctx.core.unitById[uid];
    if (!unit) return { ok: false, reason: 'unknown-unit' };
    for (const item of applicableTrainingTechs(simCtx, unit, origin.civ, 4)) {
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(item.tech.id) && !freeSet.has(item.tech.id)) eligibleCost.add(item.tech.id);
    }
    for (const option of applicablePopSpaceTechs({ techs: ctx.core.techs, trees: ctx.trees }, unit, origin.civ, 4)) {
      if (!TRAINING_UNLOCK_TECH_ID_SET.has(option.tech.id) && !freeSet.has(option.tech.id)) eligiblePop.add(option.tech.id);
    }
  }
  for (const techId of origin.ctechIds ?? []) if (!eligibleCost.has(techId) && !eligiblePop.has(techId)) return { ok: false, reason: `invalid-ctech:${techId}` };
  for (const techId of origin.sentTechs) if (!availableProdIds.has(techId)) return { ok: false, reason: `invalid-sentTech:${techId}` };
  if (Array.isArray(origin.prevStech) && origin.prevStech.some((techId) => !availableProdIds.has(techId))) return { ok: false, reason: 'invalid-prevStech' };
  if (origin.civ !== 'Bengalis' && (origin.sentMaha || origin.prevMaha !== undefined)) return { ok: false, reason: 'maha-non-bengalis' };
  if (origin.civ !== 'Saxons' && (origin.prevStc !== undefined || origin.sentStc !== undefined)) return { ok: false, reason: 'stc-non-saxons' };
  if ((origin.prevStc !== undefined) !== (origin.sentStc !== undefined)) return { ok: false, reason: 'stc-unpaired' };
  if ((origin.prevFb !== undefined) !== (origin.sentFb !== undefined)) return { ok: false, reason: 'fb-unpaired' };
  if ((origin.prevFb455 !== undefined) !== (origin.sentFb455 !== undefined)) return { ok: false, reason: 'fb455-unpaired' };
  if (origin.civ !== 'Slavs' && (origin.prevFb455 !== undefined || origin.sentFb455 !== undefined)) return { ok: false, reason: 'fb455-non-slavs' };
  for (const [label, rows] of [['prevFb', origin.prevFb], ['sentFb', origin.sentFb]] as const) {
    if (!rows) continue;
    if (rows.length === 0 || rows.length > FRONTLINE_MAX_ROWS) return { ok: false, reason: `${label}-length` };
    for (const row of rows) {
      if (!isFrontlineBuildingAvailableAtAge(ctx, origin.civ, 4, row.buildingId)) return { ok: false, reason: `${label}-illegal-bldg:${row.buildingId}` };
      if (!isValidFrontlinePeriod(row.periodMin)) return { ok: false, reason: `${label}-invalid-period` };
    }
  }
  if (origin.prevFb455 === true && (!hasDetinetsEligibleRow(origin.prevFb) || !hasDetinetsEligibleRow(origin.sentFb))) {
    return { ok: false, reason: 'fb455-inapplicable' };
  }
  if (
    origin.prevMode === 'split' &&
    (origin.prevSplit === undefined ||
      origin.prevSplit > resolveImperialSteadyMaxSplit(origin.civ) ||
      (origin.prevSplit < SPLIT_NO_FACILITY_MIN && !(origin.civ === 'Portuguese' && origin.prevSupply?.feit !== undefined)))
  ) {
    return { ok: false, reason: 'prevSplit-exceeds-civ-cap' };
  }
  const supplyErr = checkOriginSupplyCivOwnership(origin.civ, origin.prevSupply, 'prevSupply') ?? checkOriginSupplyCivOwnership(origin.civ, origin.sentSupply, 'sentSupply');
  if (supplyErr) return { ok: false, reason: supplyErr };

  const departUnlockCfg: ProductionConfig = { civ: origin.civ, age: 4, walk: 3, farm: 1, techs: [...requiredPaidUnlockIds], rows: [] };
  const allowedByUnit = new Map<number, readonly number[]>();
  for (const uid of expectedRefillIds) {
    const unit = ctx.core.unitById[uid];
    if (!unit) return { ok: false, reason: 'unknown-unit' };
    allowedByUnit.set(uid, productionBuildings(ctx, departUnlockCfg, unit));
  }

  if (origin.sentRows.length !== expectedRefillIds.length) return { ok: false, reason: 'sentRows-length' };
  for (let i = 0; i < expectedRefillIds.length; i += 1) {
    const row = origin.sentRows[i]!;
    if (row.unit !== expectedRefillIds[i]) return { ok: false, reason: 'sentRows-order' };
    if (!allowedByUnit.get(row.unit)!.includes(row.building)) return { ok: false, reason: `sentRows-illegal-bldg:${row.unit}@${row.building}` };
  }

  if (origin.prevQueue) {
    if (origin.prevQueue.length !== expectedRefillIds.length) return { ok: false, reason: 'prevQueue-length' };
    for (let i = 0; i < expectedRefillIds.length; i += 1) {
      const row = origin.prevQueue[i]!;
      if (row.unit !== expectedRefillIds[i]) return { ok: false, reason: `prevQueue-unit-mismatch:${row.unit}` };
      if (!allowedByUnit.get(row.unit)!.includes(row.building)) return { ok: false, reason: `prevQueue-illegal-bldg:${row.unit}@${row.building}` };
    }
  }

  if (origin.prevSites) {
    const refillSet = new Set(expectedRefillIds);
    const overrides = new Map<number, number>();
    for (const site of origin.prevSites) {
      if (!refillSet.has(site.unit)) return { ok: false, reason: `prevSites-foreign-unit:${site.unit}` };
      overrides.set(site.unit, site.building);
    }
    for (const uid of expectedRefillIds) {
      const allowed = allowedByUnit.get(uid)!;
      const resolved = overrides.get(uid) ?? allowed[0];
      if (resolved === undefined || !allowed.includes(resolved)) return { ok: false, reason: `prevSites-illegal-bldg:${uid}@${resolved}` };
    }
  }

  const title = route.units.choices?.length ? pickRes.units.map((id) => ctx.core.unitById[id]?.zh ?? String(id)).join('＋') : route.title;
  return {
    ok: true,
    verified: {
      origin,
      title,
      requiredPaidUnlockIds,
      eligibleCostTechIds: [...eligibleCost].sort((a, b) => a - b),
      eligiblePopTechIds: [...eligiblePop].sort((a, b) => a - b),
    },
  };
}

export const FORMATION_CARRIED_SUPPLY_QUERY_KEYS = [
  'relics', 'ath', 'feit', 'fc', 'msheep', 'mcow', 'tunt', 'vin', 'pm', 'tuntian',
] as const;
export type FormationCarriedSupplyQueryKey = (typeof FORMATION_CARRIED_SUPPLY_QUERY_KEYS)[number];

export interface ExtractedFormationSupply {
  readonly carriedSupply: ProductionSupplyConfig | undefined;
  readonly remainingIgnored: readonly string[];
  /** 面向回执的当前外供摘要标签（不含孟加拉默认 mahayana 冗余项）。 */
  readonly summaryLabels: readonly string[];
}

export interface ProductionBackfillSupplyOptions {
  /** 默认 false（现网零回归）；传 true 后移出已承接供给并输出 carriedSupply、携带供给参数的回填链接与当前外供回执摘要。 */
  readonly carryExtendedSupply?: boolean;
}

/**
 * 提取可带回帝王 200 人口稳态的外部供给配置。
 * 硬前提：若 config.supply?.enabled !== true，立即返回
 * { carriedSupply: undefined, remainingIgnored: [], summaryLabels: [] }，
 * 绝不凭残留 effectiveTechs（754/629/1061）复活生产页已关闭或已恢复基础基线的文明供给。
 */
export function extractCarriedFormationSupply(
  config: ProductionConfig,
  civ: string,
  effectiveTechs: ReadonlySet<number>,
): ExtractedFormationSupply {
  if (config.supply?.enabled !== true) {
    return { carriedSupply: undefined, remainingIgnored: [], summaryLabels: [] };
  }
  const supply = config.supply;
  const csData = readCivSupplyData();
  const csIn = supply.civSpecific;
  const nextCs: ProductionCivSupplyConfig = {};

  if (csData) {
    const feit = canonicalSupplyIntStr(csIn?.feitoria, SUPPLY_FEITORIA_MAX);
    if (civ === csData.feitoria.civ && feit && feit !== '0') nextCs.feitoria = feit;
    if (civ === csData.fortifiedChurch.civ && csIn?.churchAura?.length) {
      const aura = LEDGER_RESOURCE_ORDER.filter((r) => csIn.churchAura!.includes(r));
      if (aura.length) nextCs.churchAura = aura;
    }
    if (civ === csData.gurjaraMill.civ) {
      const msheep = canonicalSupplyIntStr(csIn?.millSheep, SUPPLY_LIVESTOCK_MAX);
      const mcow = canonicalSupplyIntStr(csIn?.millCows, SUPPLY_LIVESTOCK_MAX);
      if (msheep && msheep !== '0') nextCs.millSheep = msheep;
      if (mcow && mcow !== '0') nextCs.millCows = mcow;
    }
    if (civ === csData.tuntian.civ && (Boolean(csIn?.tuntian) || effectiveTechs.has(csData.tuntian.tech))) {
      nextCs.tuntian = true;
      const tunt = canonicalSupplyIntStr(csIn?.tuntianSoldiers, SUPPLY_TUNTIAN_MAX);
      if (tunt && tunt !== '0') nextCs.tuntianSoldiers = tunt;
    }
    if (civ === csData.vineyards.civ && (Boolean(csIn?.vineyards) || effectiveTechs.has(csData.vineyards.tech))) nextCs.vineyards = true;
    if (civ === csData.paperMoney.civ && (Boolean(csIn?.paperMoney) || effectiveTechs.has(csData.paperMoney.tech))) nextCs.paperMoney = true;
  }

  const remainingIgnored: string[] = [];
  const ships = canonicalSupplyIntStr(supply.ships, 100) ?? supply.ships;
  if (ships !== '0') remainingIgnored.push(`捕鱼船（${ships} 艘）`);
  if (supply.foodTask !== 'farm') remainingIgnored.push(`非农田食物采集（${FOOD_TASK_ZH[supply.foodTask]}）`);
  if (civ === 'Saxons') {
    const dropRate = parseSaxonsDropOffRate(csIn?.saxonsDropOffRate);
    if (dropRate !== null && dropRate > 0) {
      remainingIgnored.push(`资源点木转石 ${formatSaxonsDropOffRate(dropRate)} 座/分`);
    }
  }

  const relics = canonicalSupplyIntStr(supply.relics, SUPPLY_RELIC_MAX) ?? '0';
  const atheism = supply.atheism === true;
  const mahayana = civ === 'Bengalis' && supply.mahayana === true;
  const hasCs = Object.keys(nextCs).length > 0;
  if (relics === '0' && !atheism && !mahayana && !hasCs) {
    return { carriedSupply: undefined, remainingIgnored, summaryLabels: [] };
  }

  const carriedSupply: ProductionSupplyConfig = {
    ...DEFAULT_PRODUCTION_SUPPLY,
    enabled: true,
    relics,
    atheism,
    ships: '0',
    foodTask: 'farm',
    fishTechs: [],
    mahayana,
    ...(hasCs ? { civSpecific: nextCs } : {}),
  };
  return {
    carriedSupply,
    remainingIgnored,
    summaryLabels: summarizeCarriedFormationSupply(carriedSupply),
  };
}

export interface ProductionBackfillAppliedResult {
  readonly canApply: true;
  readonly canReturnOriginal: true;
  readonly queue: readonly FormationProductionQueueRow[];
  readonly removedUnits: readonly number[];
  readonly extraUnits: readonly number[];
  readonly ignoredExternalSupplies: readonly string[];
  readonly missingPaidUnlocks: readonly number[];
  readonly nextUnlocks: readonly number[];
  readonly nextCtechs: readonly number[];
  readonly nextStech: readonly number[] | 'none';
  readonly walk: number;
  readonly farm: number;
  readonly mahayana: boolean | undefined;
  readonly queueChanged: boolean;
  readonly targetMode: 'pace' | 'split' | 'bldg';
  readonly saxonTcCastles?: number;
  readonly frontline?: readonly FrontlineBuildingRow[];
  readonly frontlineDetinets?: boolean;
  /** 仅当 carryExtendedSupply === true、currentConfig.supply?.enabled === true 且存在有效可带回供给时非 undefined；默认 false 或供给关闭时恒为 undefined。 */
  readonly carriedSupply?: ProductionSupplyConfig;
}

export type ProductionBackfillEvaluation =
  | ProductionBackfillAppliedResult
  | { readonly canApply: false; readonly canReturnOriginal: boolean; readonly blockKind: string };

export function collectIgnoredExternalSupplies(
  config: ProductionConfig,
  effectiveTechs: ReadonlySet<number>,
  options?: ProductionBackfillSupplyOptions,
): string[] {
  if (options?.carryExtendedSupply === true) {
    return [...extractCarriedFormationSupply(config, config.civ, effectiveTechs).remainingIgnored];
  }
  const out: string[] = [];
  const supply = config.supply;
  if (supply?.enabled) {
    if (supply.relics !== '0') out.push(`圣物（${supply.relics} 件）`);
    if (supply.atheism) out.push('无神论');
    if (supply.ships !== '0') out.push(`捕鱼船（${supply.ships} 艘）`);
    if (supply.foodTask !== 'farm') out.push(`非农田食物采集（${supply.foodTask}）`);
    const cs = supply.civSpecific;
    if (cs?.feitoria && cs.feitoria !== '0') out.push('大商站');
    if (cs?.churchAura?.length) out.push('强化教堂光环');
    if ((cs?.millSheep && cs.millSheep !== '0') || (cs?.millCows && cs.millCows !== '0')) out.push('磨坊驻扎牲畜');
    if ((cs?.tuntianSoldiers && cs.tuntianSoldiers !== '0') || cs?.tuntian) out.push('屯田');
    if (cs?.vineyards) out.push('勃艮第葡萄园');
    if (cs?.paperMoney) out.push('纸币');
    if (config.civ === 'Saxons') {
      const dropRate = parseSaxonsDropOffRate(cs?.saxonsDropOffRate);
      if (dropRate !== null && dropRate > 0) out.push(`资源点木转石 ${formatSaxonsDropOffRate(dropRate)} 座/分`);
    }
  }
  if (effectiveTechs.has(754) && !out.includes('勃艮第葡萄园')) out.push('勃艮第葡萄园');
  if (effectiveTechs.has(629) && !out.includes('纸币')) out.push('纸币');
  if (effectiveTechs.has(1061) && !out.includes('屯田')) out.push('屯田');
  return out;
}

export function evaluateProductionBackfill({
  ctx,
  originState,
  currentConfig,
  currentResult,
  linkErrors,
  hasInvalidDraft,
  carryExtendedSupply,
}: {
  readonly ctx: ProductionContext;
  readonly originState: FormationOriginUiState;
  readonly currentConfig: ProductionConfig;
  readonly currentResult: ProductionResult;
  readonly linkErrors: readonly string[];
  readonly hasInvalidDraft: boolean;
  readonly carryExtendedSupply?: boolean;
}): ProductionBackfillEvaluation {
  if (originState.kind !== 'verified') return { canApply: false, canReturnOriginal: false, blockKind: originState.kind };
  const { verified } = originState;
  const { origin } = verified;

  if (currentConfig.civ !== origin.civ || currentConfig.age !== 4) return { canApply: false, canReturnOriginal: true, blockKind: 'context' };
  if (linkErrors.length > 0 || hasInvalidDraft) return { canApply: false, canReturnOriginal: true, blockKind: 'invalid-input' };
  if (!isFiniteDist(currentConfig.walk) || !isFiniteDist(currentConfig.farm)) return { canApply: false, canReturnOriginal: true, blockKind: 'invalid-input' };
  const availableProdSet = new Set(productionTechs(ctx, currentConfig).map((tech) => tech.id));
  if (currentConfig.techs.some((id) => !availableProdSet.has(id))) return { canApply: false, canReturnOriginal: true, blockKind: 'invalid-input' };
  if (currentConfig.supply?.enabled && validateProductionSupply(ctx, currentConfig, currentConfig.supply).errors.length > 0) {
    return { canApply: false, canReturnOriginal: true, blockKind: 'invalid-input' };
  }

  const originUnitSet = new Set(origin.unitIds);
  const byOriginUnit = new Map<number, { building: number; count: number }>();
  const extraUnits: number[] = [];
  for (const row of currentConfig.rows) {
    if (!/^\d+$/.test(row.count) || Number(row.count) > BUILDING_LIMIT) return { canApply: false, canReturnOriginal: true, blockKind: 'invalid-input' };
    if (!originUnitSet.has(row.unit)) {
      if (!extraUnits.includes(row.unit)) extraUnits.push(row.unit);
      continue;
    }
    const count = Number(row.count);
    const existing = byOriginUnit.get(row.unit);
    if (!existing) byOriginUnit.set(row.unit, { building: row.building, count });
    else if (existing.building !== row.building) return { canApply: false, canReturnOriginal: true, blockKind: 'multi-site' };
    else if (existing.count + count > BUILDING_LIMIT) return { canApply: false, canReturnOriginal: true, blockKind: 'limit' };
    else existing.count += count;
  }

  const queue: FormationProductionQueueRow[] = [];
  const removedUnits: number[] = [];
  for (const uid of origin.unitIds) {
    const hit = byOriginUnit.get(uid);
    if (hit) queue.push({ unit: uid, building: hit.building, count: hit.count });
    else {
      removedUnits.push(uid);
      queue.push({ unit: uid, building: origin.sentRows.find((row) => row.unit === uid)!.building, count: 0 });
    }
  }
  if (queue.every((row) => row.count === 0)) return { canApply: false, canReturnOriginal: true, blockKind: 'all-paused' };

  const currentEffective = effectiveProductionTechs(ctx, currentConfig);
  const missingPaidUnlocks = verified.requiredPaidUnlockIds.filter((techId) => !currentEffective.has(techId));
  if (currentResult.errors.length > 0) {
    if (missingPaidUnlocks.length === 0) return { canApply: false, canReturnOriginal: true, blockKind: 'calc-error' };
    const probeCfg: ProductionConfig = { ...currentConfig, techs: uniqueSorted([...currentConfig.techs, ...missingPaidUnlocks]) };
    const probeFrontline = quoteFrontlineSpend(ctx, probeCfg);
    const probeResult = calculateProduction(ctx, probeCfg, probeFrontline ? { frontline: probeFrontline } : undefined);
    if (probeResult.errors.length > 0) return { canApply: false, canReturnOriginal: true, blockKind: 'calc-error' };
    for (const row of queue) {
      if (removedUnits.includes(row.unit)) continue;
      const unit = ctx.core.unitById[row.unit];
      if (!unit || !productionBuildings(ctx, probeCfg, unit).includes(row.building)) return { canApply: false, canReturnOriginal: true, blockKind: 'calc-error' };
    }
  }

  const normalizedTechSet = new Set(currentEffective);
  if (currentConfig.civ === 'Hindustanis' && currentConfig.supply?.enabled && currentConfig.supply.grandTrunkRoad === true && availableProdSet.has(506)) {
    normalizedTechSet.add(506);
  }
  const freeSet = freeProductionTechs(ctx, currentConfig);
  const nextUnlocks = verified.requiredPaidUnlockIds.filter((techId) => normalizedTechSet.has(techId));
  const nextCostCtechs = verified.eligibleCostTechIds.filter((techId) => normalizedTechSet.has(techId));
  const preservedPopCtechs = (origin.ctechIds ?? []).filter((techId) => verified.eligiblePopTechIds.includes(techId));
  const nextCtechs = uniqueSorted([...nextCostCtechs, ...preservedPopCtechs]);
  const nextStechIds = [...normalizedTechSet]
    .filter((techId) => !freeSet.has(techId) && !TRAINING_UNLOCK_TECH_ID_SET.has(techId) && !verified.eligibleCostTechIds.includes(techId) && !isCivSupplyTech(techId, currentConfig.civ))
    .sort((a, b) => a - b);

  const extractedSupply =
    carryExtendedSupply === true
      ? extractCarriedFormationSupply(currentConfig, currentConfig.civ, normalizedTechSet)
      : null;
  const queueChanged =
    queue.length !== origin.sentRows.length ||
    queue.some((row, i) => {
      const sent = origin.sentRows[i]!;
      return row.unit !== sent.unit || row.building !== sent.building || row.count !== sent.count;
    });
  const targetMode: 'pace' | 'split' | 'bldg' =
    carryExtendedSupply === true && !queueChanged ? origin.prevMode : 'bldg';

  const stc = currentConfig.civ === 'Saxons' ? clampSaxonControlled(currentConfig.saxonTcCastles) : 0;
  const fbRows = currentConfig.frontline?.length ? currentConfig.frontline.map((r) => ({ buildingId: r.buildingId, periodMin: r.periodMin })) : undefined;
  const fb455 = Boolean(currentConfig.civ === 'Slavs' && currentConfig.frontlineDetinets && fbRows && hasDetinetsEligibleRow(fbRows));

  return {
    canApply: true,
    canReturnOriginal: true,
    queue,
    removedUnits,
    extraUnits,
    ignoredExternalSupplies: extractedSupply
      ? [...extractedSupply.remainingIgnored]
      : collectIgnoredExternalSupplies(currentConfig, normalizedTechSet),
    missingPaidUnlocks,
    nextUnlocks,
    nextCtechs,
    nextStech: nextStechIds.length === 0 ? 'none' : nextStechIds,
    walk: currentConfig.walk,
    farm: currentConfig.farm,
    mahayana: currentConfig.civ === 'Bengalis' ? Boolean(currentConfig.supply?.enabled && currentConfig.supply.mahayana) : undefined,
    queueChanged,
    targetMode,
    ...(stc > 0 ? { saxonTcCastles: stc } : {}),
    ...(fbRows ? { frontline: fbRows } : {}),
    ...(fb455 ? { frontlineDetinets: true } : {}),
    ...(extractedSupply?.carriedSupply ? { carriedSupply: extractedSupply.carriedSupply } : {}),
  };
}

export type { FormationSteadyTechOverride };
