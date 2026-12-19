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
  productionBuildings,
  type ProductionConfig,
} from './production';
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
export interface UnitSustainedPreviewInput {
  readonly u: Unit;
  readonly core: Core;
  readonly trees: Trees | null;
  readonly treesPending?: boolean;
  readonly context?: Pick<Civ, 'en' | 'zh'>;
  readonly canTrain: boolean;
  readonly isAlternateForm: boolean;
  readonly routeAge?: number;
}
export interface UnitSustainedPreviewLoading {
  readonly kind: 'loading';
  readonly buildingId: number;
  readonly buildingName: string;
  readonly productionHref: '/production';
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
  readonly unlockTechId: number | null;
  readonly unlockTechName: string | null;
  readonly resources: readonly UnitSustainedPreviewResource[];
  readonly total: number;
  readonly trainCount: number;
  readonly perMinute: number;
  readonly hasEcoWarnings: boolean;
  readonly productionConfig: ProductionConfig | null;
  readonly productionHref: string;
  readonly trainTotalHref: string;
}
export type UnitSustainedPreviewResult = UnitSustainedPreviewLoading | UnitSustainedPreviewReady;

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

function buildProductionAndTrainTotal(
  u: Unit,
  core: Core,
  trees: Trees | null,
  civ: string,
  age: number,
  preferred: number,
): { buildingId: number; unlockTechId: number | null; config: ProductionConfig; productionHref: string; trainTotalHref: string } | null {
  let buildingId: number | null = preferred;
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
    const buildings = productionBuildings({ core, trees }, probe, u);
    buildingId = !buildings.length ? null : buildings.includes(preferred) ? preferred : buildings[0]!;
  }
  if (buildingId === null) return null;
  const unlockTechId = resolveRequiredUnlockTech(u, buildingId) ?? null;
  const techs = unlockTechId !== null ? [unlockTechId] : [];
  const config: ProductionConfig = {
    civ,
    age,
    techs,
    walk: DEFAULT_PRODUCTION.walk,
    farm: DEFAULT_PRODUCTION.farm,
    rows: [{ unit: u.id, building: buildingId, count: DEFAULT_PRODUCTION_COUNT }],
  };
  return {
    buildingId,
    unlockTechId,
    config,
    productionHref: `/production?${encodeProduction(config)}`,
    trainTotalHref: `/production?${encodeTrainTotal({ civ, age, ageRaw: null, techs, rows: [{ unit: u.id, qty: '' }] })}`,
  };
}

/** 计算单位详情右栏「1 座主建筑不停出兵所需村民」摘要。 */
export function computeUnitSustainedPreview(input: UnitSustainedPreviewInput): UnitSustainedPreviewResult | null {
  const { u, core, trees, treesPending = false, context, canTrain, isAlternateForm, routeAge } = input;
  if (isAlternateForm || (context && !canTrain) || u.id === CUMAN_MERCENARY_KIPCHAK_ID) return null;
  const ecoUnit = eco.units[u.id];
  if (!ecoUnit || regularCostTotal(ecoUnit.cost) <= 0) return null;

  const effectiveCiv = context && canTrain ? context.en : !context && u.civs.length === 1 ? u.civs[0] : undefined;
  if (effectiveCiv) {
    const civMeta = civByEn(effectiveCiv);
    if (!civMeta) return null;
    const preferred = preferredTrainingBuilding(u, effectiveCiv);
    const preferredSeconds = ecoUnit.timeAt?.[preferred] ?? ecoUnit.trainTime;
    if (!Number.isFinite(preferredSeconds) || preferredSeconds <= 0) return null;
    if (!trees) {
      if (!treesPending) return null;
      const buildingName = resolveBuildingName(core, preferred, u.bz);
      return buildingName ? { kind: 'loading', buildingId: preferred, buildingName, productionHref: '/production' } : null;
    }
    const age = clampAge(trainingUnitAge(effectiveCiv, u.id, u.age), routeAge);
    const resolved = buildProductionAndTrainTotal(u, core, trees, effectiveCiv, age, preferred);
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
      unlockTechId: resolved.unlockTechId,
      unlockTechName: resolved.unlockTechId !== null ? (core.techById[resolved.unlockTechId]?.zh ?? null) : null,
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
  const buildingId = preferredTrainingBuilding(u),
    seconds = ecoUnit.timeAt?.[buildingId] ?? ecoUnit.trainTime;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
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
    unlockTechId: null,
    unlockTechName: null,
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
