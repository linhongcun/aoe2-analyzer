/* 单位详情右栏「1 座主建筑不停出兵所需村民」纯领域同源计算（零 React 依赖，零静态导入 data/game/*.json）。 */
import { ECO as eco } from '../data/eco';
import { civByEn, type Core } from '../data';
import { trainingUnitAge } from './availabilityAge';
import { ratePerMinute } from './formatTime';
import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import {
  DEFAULT_PRODUCTION,
  DEFAULT_PRODUCTION_COUNT,
  PRODUCTION_RES,
  calculateProduction,
  encodeProduction,
  freeProductionTechs,
  productionBuildings,
  productionTechs,
  type ProductionConfig,
} from './production';
import { isCivSupplyTech } from './productionCivSupply';
import { AGE_ZH } from './ratings';
import { RES_TASK, gatherModel, type GatherRes } from './realCost';
import { unitTrainCount } from './trainBatch';
import { encodeTrainTotal } from './trainTotal';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import type { Civ, Cost, Trees, Unit } from './types';
import { trainingAtBuilding, trainingSites } from './unitTrainingSites';

export const PRODUCTION_PREVIEW_RES_TASK: Readonly<Record<GatherRes, string>> = { Food: '农田', Wood: '伐木', Gold: '采金', Stone: '采石' };
export interface UnitSustainedPreviewResource {
  readonly key: GatherRes;
  readonly taskLabel: string;
  readonly spend: number;
  readonly income: number;
  readonly villagers: number;
  readonly rounded: number;
}
export interface UnitSustainedSiteOption {
  readonly buildingId: number;
  readonly buildingName: string;
  readonly isPrimary: boolean;
}
export interface UnitSustainedPreviewInput {
  readonly u: Unit;
  readonly core: Core;
  readonly trees: Trees | null;
  readonly treesPending?: boolean;
  readonly treesError?: boolean;
  readonly context?: Pick<Civ, 'en' | 'zh'>;
  readonly canTrain: boolean;
  readonly isAlternateForm: boolean;
  readonly routeAge?: number;
  readonly selectedTechIds?: readonly number[];
  readonly selectedBuildingId?: number | null;
  readonly isTrial?: boolean;
}
export interface UnitSustainedPreviewLoading {
  readonly kind: 'loading';
  readonly mode: 'civ' | 'generic';
  readonly buildingId: number;
  readonly buildingName: string;
  readonly productionHref: '/production';
}
export interface UnitSustainedPreviewError {
  readonly kind: 'error';
  readonly mode: 'civ' | 'generic';
  readonly buildingId: number;
  readonly buildingName: string;
  readonly productionHref: '/production';
}
export interface UnitSustainedPreviewSingleTrain {
  readonly kind: 'single-train';
  readonly trainLimit: number;
  readonly trainTotalHref: string;
}
export interface UnitSustainedPreviewReady {
  readonly kind: 'ready';
  readonly mode: 'civ' | 'generic';
  readonly civEn: string | null;
  readonly civZh: string | null;
  readonly defaultProductionCiv: Pick<Civ, 'en' | 'zh'> | null;
  readonly age: number;
  readonly ageLabel: string;
  readonly buildingId: number;
  readonly buildingName: string;
  readonly seconds: number;
  readonly siteOptions: readonly UnitSustainedSiteOption[];
  readonly unlockTechId: number | null;
  readonly unlockTechName: string | null;
  readonly inheritedTechIds: readonly number[];
  readonly inheritedTechNames: readonly string[];
  readonly hasUnapplicableSelection: boolean;
  readonly resources: readonly UnitSustainedPreviewResource[];
  readonly total: number;
  readonly trainCount: number;
  readonly perMinute: number;
  readonly hasEcoWarnings: boolean;
  readonly productionConfig: ProductionConfig | null;
  readonly productionHref: string;
  readonly trainTotalHref: string;
}
export type UnitSustainedPreviewResult = UnitSustainedPreviewLoading | UnitSustainedPreviewError | UnitSustainedPreviewSingleTrain | UnitSustainedPreviewReady;

const MONASTERY = 104;
const validSiteSeconds = (unitId: number, buildingId: number, isDistinctAdditional = false): number | null => {
  const data = eco.units[unitId];
  const sec = isDistinctAdditional && buildingId === MONASTERY
    ? data?.timeAt?.[buildingId]
    : (data?.timeAt?.[buildingId] ?? data?.trainTime);
  return typeof sec === 'number' && Number.isFinite(sec) && sec > 0 ? sec : null;
};

const regularCostTotal = (cost: Cost | undefined) =>
  PRODUCTION_RES.reduce((sum, k) => {
    const v = cost?.[k];
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? sum + v : sum;
  }, 0);
const clampAge = (minAge: number, routeAge?: number) =>
  Math.min(4, Math.max(1, minAge, typeof routeAge === 'number' && Number.isFinite(routeAge) ? Math.trunc(routeAge) : 0));
const resolveBuildingName = (core: Core, buildingId: number, fallbackBz: string) =>
  (core.buildingById[buildingId]?.zh || fallbackBz).replace(/\s+/g, '').trim();
const resolveRequiredUnlockTech = (u: Unit, buildingId: number) => trainingAtBuilding(u, buildingId)?.tech ?? requiredTrainingUnlockTech(u.id, buildingId);

function preferredTrainingBuilding(u: Unit, civ?: string): number {
  const sites = trainingSites(u, civ);
  if (sites?.kind === 'available') {
    const primary = sites.primary.building,
      atPrimary = trainingAtBuilding(u, primary);
    if (!atPrimary || !civ || atPrimary.civs.includes(civ)) return primary;
    const cond = sites.conditional?.building;
    if (cond !== undefined && trainingAtBuilding(u, cond)?.civs.includes(civ)) return cond;
  }
  return u.b;
}

function additionalBuildingsOf(u: Unit, civ: string, preferred: number): number[] {
  const sites = trainingSites(u, civ);
  if (sites?.kind !== 'available' || !sites.additional?.length) return [];
  const out: number[] = [];
  for (const add of sites.additional) {
    if (add.civ === civ && add.building !== preferred && !out.includes(add.building)) out.push(add.building);
  }
  return out;
}

function buildProductionAndTrainTotal(
  u: Unit,
  core: Core,
  trees: Trees | null,
  civ: string,
  age: number,
  preferred: number,
  selectedTechIds: readonly number[] = [],
  selectedBuildingId: number | null = null,
  allowAdditional = false,
): {
  buildingId: number;
  siteOptions: UnitSustainedSiteOption[];
  unlockTechId: number | null;
  inheritedIds: number[];
  hasUnapplicableSelection: boolean;
  config: ProductionConfig;
  productionHref: string;
  trainTotalHref: string;
} | null {
  const additionalList = additionalBuildingsOf(u, civ, preferred);
  const additionalSet = new Set(additionalList);
  let buildingId: number | null = preferred;
  let siteOptions: UnitSustainedSiteOption[] = [];
  if (trees) {
    const candTech = resolveRequiredUnlockTech(u, preferred) ?? (u.b !== preferred ? resolveRequiredUnlockTech(u, u.b) : undefined);
    const probe: ProductionConfig = {
      civ,
      age,
      techs: candTech !== undefined ? [candTech] : [],
      walk: DEFAULT_PRODUCTION.walk,
      farm: DEFAULT_PRODUCTION.farm,
      rows: [],
    };
    const validBuildings = productionBuildings({ core, trees }, probe, u);
    const ordered = [preferred, ...(allowAdditional ? additionalList : [])];
    const candidates = ordered.filter((bid) => validBuildings.includes(bid) && validSiteSeconds(u.id, bid, additionalSet.has(bid)) !== null);
    if (candidates.length >= 2) {
      siteOptions = candidates
        .map((bid) => ({ buildingId: bid, buildingName: resolveBuildingName(core, bid, u.bz), isPrimary: bid === preferred }))
        .filter((opt) => Boolean(opt.buildingName));
    }
    buildingId = candidates.length > 0
      ? (selectedBuildingId !== null && candidates.includes(selectedBuildingId) ? selectedBuildingId : candidates[0]!)
      : (validBuildings.find((bid) => validSiteSeconds(u.id, bid, additionalSet.has(bid)) !== null) ?? null);
  }
  if (buildingId === null) return null;
  const unlockTechId = resolveRequiredUnlockTech(u, buildingId) ?? null;
  const unlockOnlyTechs = unlockTechId !== null ? [unlockTechId] : [];
  const inheritedIds: number[] = [];
  let hasUnapplicableSelection = false;
  if (trees && selectedTechIds.length > 0) {
    const allowedSet = new Set(
      productionTechs({ core, trees }, { civ, age })
        .filter((t) => !isCivSupplyTech(t.id, civ))
        .map((t) => t.id),
    );
    const freeSet = freeProductionTechs({ core, trees }, { civ, age });
    const seen = new Set<number>();
    let anyNonUnlockSelected = false;
    for (const id of selectedTechIds) {
      if (id === unlockTechId || seen.has(id)) continue;
      seen.add(id);
      anyNonUnlockSelected = true;
      if (allowedSet.has(id) && !freeSet.has(id)) inheritedIds.push(id);
    }
    inheritedIds.sort((a, b) => a - b);
    if (anyNonUnlockSelected && inheritedIds.length === 0) hasUnapplicableSelection = true;
  }
  // 1) 持续生产（预览 + productionHref）：合并有效过滤后的手选生产科技与必需解锁，稳定升序去重
  const productionTechList = [...new Set([...unlockOnlyTechs, ...inheritedIds])].sort((a, b) => a - b);
  const config: ProductionConfig = {
    civ,
    age,
    techs: productionTechList,
    walk: DEFAULT_PRODUCTION.walk,
    farm: DEFAULT_PRODUCTION.farm,
    rows: [{ unit: u.id, building: buildingId, count: DEFAULT_PRODUCTION_COUNT }],
  };
  // 2) 训练总价（trainTotalHref）：严格沿用原 unlockOnlyTechs，绝不带入 213/249 或非训练总价科技
  return {
    buildingId,
    siteOptions,
    unlockTechId,
    inheritedIds,
    hasUnapplicableSelection,
    config,
    productionHref: `/production?${encodeProduction(config)}`,
    trainTotalHref: `/production?${encodeTrainTotal({ civ, age, ageRaw: null, techs: unlockOnlyTechs, rows: [{ unit: u.id, qty: '' }] })}`,
  };
}

/** 计算单位详情右栏「1 座主建筑不停出兵所需村民」摘要。 */
export function computeUnitSustainedPreview(input: UnitSustainedPreviewInput): UnitSustainedPreviewResult | null {
  const {
    u, core, trees, treesPending = false, treesError = false, context, canTrain, isAlternateForm,
    routeAge, selectedTechIds = [], selectedBuildingId = null, isTrial = false,
  } = input;
  if (isAlternateForm || (context && !canTrain) || u.id === CUMAN_MERCENARY_KIPCHAK_ID) return null;
  const trainLimit = typeof u.trainLimit === 'number' && Number.isFinite(u.trainLimit) && u.trainLimit > 0 ? Math.trunc(u.trainLimit) : null;
  if (trainLimit !== null) {
    const heroCiv = context && canTrain ? context.en : u.civs.find((c) => civByEn(c) !== undefined);
    if (!heroCiv) return null;
    const heroAge = clampAge(trainingUnitAge(heroCiv, u.id, u.age), routeAge);
    const unlockTid = resolveRequiredUnlockTech(u, preferredTrainingBuilding(u, heroCiv));
    const unlockTechs = unlockTid !== undefined ? [unlockTid] : [];
    const trainTotalHref = `/production?${encodeTrainTotal({
      civ: heroCiv,
      age: heroAge,
      ageRaw: null,
      techs: unlockTechs,
      rows: [{ unit: u.id, qty: String(trainLimit) }],
    })}`;
    return { kind: 'single-train', trainLimit, trainTotalHref };
  }
  const ecoUnit = eco.units[u.id];
  if (!ecoUnit || regularCostTotal(ecoUnit.cost) <= 0) return null;

  const effectiveCiv = context && canTrain ? context.en : !context && u.civs.length === 1 ? u.civs[0] : undefined;
  if (!trees) {
    const mode: 'civ' | 'generic' = effectiveCiv ? 'civ' : 'generic';
    if (!effectiveCiv && (context || u.civs.length <= 1)) return null;
    if (effectiveCiv && !civByEn(effectiveCiv)) return null;
    const preferred = effectiveCiv ? preferredTrainingBuilding(u, effectiveCiv) : preferredTrainingBuilding(u);
    if (validSiteSeconds(u.id, preferred, false) === null) return null;
    if (!treesError && !treesPending) return null;
    const buildingName = resolveBuildingName(core, preferred, u.bz);
    if (!buildingName) return null;
    return treesError
      ? { kind: 'error', mode, buildingId: preferred, buildingName, productionHref: '/production' }
      : { kind: 'loading', mode, buildingId: preferred, buildingName, productionHref: '/production' };
  }

  if (effectiveCiv) {
    const civMeta = civByEn(effectiveCiv);
    if (!civMeta) return null;
    const preferred = preferredTrainingBuilding(u, effectiveCiv);
    if (validSiteSeconds(u.id, preferred, false) === null) return null;
    const age = clampAge(trainingUnitAge(effectiveCiv, u.id, u.age), routeAge);
    const resolved = buildProductionAndTrainTotal(
      u, core, trees, effectiveCiv, age, preferred,
      context && canTrain ? selectedTechIds : [],
      selectedBuildingId,
      !isTrial,
    );
    if (!resolved) return null;
    const result = calculateProduction({ core, trees }, resolved.config);
    const line = !result.errors.length ? result.lines[0] : undefined;
    if (!line || regularCostTotal(line.cost) <= 0 || !Number.isFinite(line.seconds) || line.seconds <= 0) return null;
    const resources = result.resources
      .filter((r) => r.spend > 0 && Number.isFinite(r.villagers) && r.rounded > 0)
      .map((r) => ({
        key: r.key,
        taskLabel: PRODUCTION_PREVIEW_RES_TASK[r.key],
        spend: r.spend,
        income: r.income,
        villagers: r.villagers,
        rounded: r.rounded,
      }));
    const buildingName = resolveBuildingName(core, resolved.buildingId, u.bz);
    if (!resources.length || !(result.total > 0) || !buildingName) return null;
    const inheritedTechNames = resolved.inheritedIds.map((id) => core.techById[id]?.zh).filter((name): name is string => Boolean(name));
    return {
      kind: 'ready',
      mode: 'civ',
      civEn: effectiveCiv,
      civZh: civMeta.zh,
      defaultProductionCiv: null,
      age,
      ageLabel: AGE_ZH[age] ?? String(age),
      buildingId: resolved.buildingId,
      buildingName,
      seconds: line.seconds,
      siteOptions: resolved.siteOptions,
      unlockTechId: resolved.unlockTechId,
      unlockTechName: resolved.unlockTechId !== null ? (core.techById[resolved.unlockTechId]?.zh ?? null) : null,
      inheritedTechIds: resolved.inheritedIds,
      inheritedTechNames,
      hasUnapplicableSelection: resolved.hasUnapplicableSelection,
      resources,
      total: result.total,
      trainCount: line.trainCount,
      perMinute: line.perMinute,
      hasEcoWarnings: result.warnings.length > 0,
      productionConfig: resolved.config,
      productionHref: resolved.productionHref,
      trainTotalHref: resolved.trainTotalHref,
    };
  }

  if (context || u.civs.length <= 1) return null;
  const buildingId = preferredTrainingBuilding(u);
  const seconds = validSiteSeconds(u.id, buildingId, false);
  if (seconds === null) return null;
  const age = clampAge(u.age, routeAge);
  const gather = gatherModel(age, '', { techIds: new Set(), walkTiles: DEFAULT_PRODUCTION.walk, farmTiles: DEFAULT_PRODUCTION.farm });
  const trainCount = unitTrainCount(u),
    batchesPerMinute = ratePerMinute(1, seconds),
    perMinute = batchesPerMinute * trainCount;
  const resources: UnitSustainedPreviewResource[] = [];
  let total = 0;
  for (const key of PRODUCTION_RES) {
    const unitCostVal = ecoUnit.cost[key] ?? 0;
    if (!Number.isFinite(unitCostVal) || unitCostVal <= 0) continue;
    const spend = unitCostVal * batchesPerMinute,
      income = ratePerMinute(gather.rate[RES_TASK[key]], 1);
    const villagers = income > 0 && Number.isFinite(income) ? spend / income : 0;
    const rounded = villagers > 0 ? Math.max(0, Math.ceil(villagers - 1e-9)) : 0;
    if (rounded > 0) {
      resources.push({ key, taskLabel: PRODUCTION_PREVIEW_RES_TASK[key], spend, income, villagers, rounded });
      total += rounded;
    }
  }
  const buildingName = resolveBuildingName(core, buildingId, u.bz);
  if (!resources.length || !(total > 0) || !buildingName) return null;

  const defaultCivEn = u.civs.includes(DEFAULT_PRODUCTION.civ) ? DEFAULT_PRODUCTION.civ : u.civs[0];
  const defaultCivMeta = defaultCivEn ? civByEn(defaultCivEn) : undefined;
  const linkAge = defaultCivEn ? clampAge(trainingUnitAge(defaultCivEn, u.id, u.age), routeAge) : age;
  const link =
    defaultCivEn && defaultCivMeta ? buildProductionAndTrainTotal(u, core, trees, defaultCivEn, linkAge, preferredTrainingBuilding(u, defaultCivEn)) : null;

  return {
    kind: 'ready',
    mode: 'generic',
    civEn: null,
    civZh: null,
    defaultProductionCiv: link && defaultCivMeta ? { en: defaultCivMeta.en, zh: defaultCivMeta.zh } : null,
    age,
    ageLabel: AGE_ZH[age] ?? String(age),
    buildingId,
    buildingName,
    seconds,
    siteOptions: [],
    unlockTechId: null,
    unlockTechName: null,
    inheritedTechIds: [],
    inheritedTechNames: [],
    hasUnapplicableSelection: false,
    resources,
    total,
    trainCount,
    perMinute,
    hasEcoWarnings: false,
    productionConfig: link?.config ?? null,
    productionHref: link?.productionHref ?? '/production',
    trainTotalHref: link?.trainTotalHref ?? '/production?mode=train-total',
  };
}
