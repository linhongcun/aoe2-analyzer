/* issue 1881：单位详情右栏「1 座主建筑不停出兵所需村民」纯领域同源计算（零 React 依赖，零静态导入 data/game/*.json）。 */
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

export const PRODUCTION_PREVIEW_RES_TASK: Readonly<Record<GatherRes, string>> = {
  Food: '农田',
  Wood: '伐木',
  Gold: '采金',
  Stone: '采石',
};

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

function regularCostTotal(cost: Cost | undefined): number {
  if (!cost) return 0;
  let sum = 0;
  for (const key of PRODUCTION_RES) {
    const val = cost[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) sum += val;
  }
  return sum;
}

function clampAge(minAge: number, routeAge?: number): number {
  const safeRouteAge = typeof routeAge === 'number' && Number.isFinite(routeAge) ? Math.trunc(routeAge) : 0;
  return Math.min(4, Math.max(1, minAge, safeRouteAge));
}

function resolveBuildingName(core: Core, buildingId: number, fallbackBz: string): string {
  const fromCore = core.buildingById[buildingId]?.zh?.replace(/\s+/g, '').trim();
  if (fromCore) return fromCore;
  return fallbackBz.replace(/\s+/g, '').trim();
}

function preferredTrainingBuilding(u: Unit, civ?: string): number {
  const sites = trainingSites(u, civ);
  if (sites?.kind === 'available') {
    const primary = sites.primary.building;
    const atPrimary = trainingAtBuilding(u, primary);
    if (!atPrimary || !civ || atPrimary.civs.includes(civ)) return primary;
    if (sites.conditional) {
      const cond = sites.conditional.building;
      const atCond = trainingAtBuilding(u, cond);
      if (atCond && atCond.civs.includes(civ)) return cond;
    }
  }
  return u.b;
}

function resolveRequiredUnlockTech(u: Unit, buildingId: number): number | undefined {
  return trainingAtBuilding(u, buildingId)?.tech ?? requiredTrainingUnlockTech(u.id, buildingId);
}

/**
 * 计算单位详情右栏「1 座主建筑不停出兵所需村民」摘要。
 * - 有确定可用文明（已选可训练文明，或未手选文明的单文明专属单位）：直接复用 calculateProduction 与 encodeProduction，与 #/production 逐位一致。
 * - 未指定文明的多文明通用单位：卡片数字维持通用基准（gatherModel + ratePerMinute），跳转链接按「优先法兰克，否则 u.civs[0]」+ 真实训练时代与必需解锁科技输出确定性合法带参。
 * - 子形态、不可训练文明、库曼雇佣精锐钦察（1260）、零费用/无效数据或树数据异常时静默返回 null。
 */
export function computeUnitSustainedPreview(input: UnitSustainedPreviewInput): UnitSustainedPreviewResult | null {
  const { u, core, trees, treesPending = false, context, canTrain, isAlternateForm, routeAge } = input;

  if (isAlternateForm) return null;
  if (context && !canTrain) return null;
  if (u.id === CUMAN_MERCENARY_KIPCHAK_ID) return null;

  const ecoUnit = eco.units[u.id];
  if (!ecoUnit) return null;
  if (regularCostTotal(ecoUnit.cost) <= 0) return null;

  const effectiveCiv = context && canTrain ? context.en : !context && u.civs.length === 1 ? u.civs[0] : undefined;

  if (effectiveCiv) {
    const civMeta = civByEn(effectiveCiv);
    if (!civMeta) return null;

    const preferredBuilding = preferredTrainingBuilding(u, effectiveCiv);
    const preferredSeconds = ecoUnit.timeAt?.[preferredBuilding] ?? ecoUnit.trainTime;
    if (!Number.isFinite(preferredSeconds) || preferredSeconds <= 0) return null;

    if (!trees) {
      if (!treesPending) return null;
      const buildingName = resolveBuildingName(core, preferredBuilding, u.bz);
      if (!buildingName) return null;
      return {
        kind: 'loading',
        buildingId: preferredBuilding,
        buildingName,
        productionHref: '/production',
      };
    }

    const age = clampAge(trainingUnitAge(effectiveCiv, u.id, u.age), routeAge);
    const candidateUnlockTech = resolveRequiredUnlockTech(u, preferredBuilding) ?? (u.b !== preferredBuilding ? resolveRequiredUnlockTech(u, u.b) : undefined);

    const probeConfig: ProductionConfig = {
      civ: effectiveCiv,
      age,
      techs: candidateUnlockTech !== undefined ? [candidateUnlockTech] : [],
      walk: DEFAULT_PRODUCTION.walk,
      farm: DEFAULT_PRODUCTION.farm,
      rows: [],
    };
    const buildings = productionBuildings({ core, trees }, probeConfig, u);
    if (buildings.length === 0) return null;

    const buildingId = buildings.includes(preferredBuilding) ? preferredBuilding : buildings[0]!;
    const unlockTechId = resolveRequiredUnlockTech(u, buildingId) ?? null;
    const config: ProductionConfig = {
      civ: effectiveCiv,
      age,
      techs: unlockTechId !== null ? [unlockTechId] : [],
      walk: DEFAULT_PRODUCTION.walk,
      farm: DEFAULT_PRODUCTION.farm,
      rows: [{ unit: u.id, building: buildingId, count: DEFAULT_PRODUCTION_COUNT }],
    };

    const result = calculateProduction({ core, trees }, config);
    if (result.errors.length > 0 || result.lines.length === 0) return null;
    const line = result.lines[0]!;
    if (regularCostTotal(line.cost) <= 0 || !Number.isFinite(line.seconds) || line.seconds <= 0) return null;

    const resources: UnitSustainedPreviewResource[] = [];
    for (const r of result.resources) {
      if (!(r.spend > 0) || !Number.isFinite(r.villagers) || !(r.rounded > 0)) continue;
      resources.push({
        key: r.key,
        taskLabel: PRODUCTION_PREVIEW_RES_TASK[r.key],
        spend: r.spend,
        income: r.income,
        villagers: r.villagers,
        rounded: r.rounded,
      });
    }
    if (resources.length === 0 || !(result.total > 0)) return null;

    const buildingName = resolveBuildingName(core, buildingId, u.bz);
    if (!buildingName) return null;

    return {
      kind: 'ready',
      mode: 'civ',
      civEn: effectiveCiv,
      civZh: civMeta.zh,
      defaultProductionCiv: null,
      age,
      ageLabel: AGE_ZH[age] ?? String(age),
      buildingId,
      buildingName,
      unlockTechId,
      unlockTechName: unlockTechId !== null ? (core.techById[unlockTechId]?.zh ?? null) : null,
      resources,
      total: result.total,
      trainCount: line.trainCount,
      perMinute: line.perMinute,
      hasEcoWarnings: result.warnings.length > 0,
      productionConfig: config,
      productionHref: `/production?${encodeProduction(config)}`,
      trainTotalHref: `/production?${encodeTrainTotal({
        civ: effectiveCiv,
        age,
        ageRaw: null,
        techs: unlockTechId !== null ? [unlockTechId] : [],
        rows: [{ unit: u.id, qty: '' }],
      })}`,
    };
  }

  // 状态 2：未指定文明的多文明通用单位（卡片数字不依赖 trees 首帧即展示通用基准；持续生产入口带合法默认文明参数）
  if (context || u.civs.length <= 1) return null;

  const buildingId = preferredTrainingBuilding(u);
  const seconds = ecoUnit.timeAt?.[buildingId] ?? ecoUnit.trainTime;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;

  const age = clampAge(u.age, routeAge);
  const gather = gatherModel(age, '', {
    techIds: new Set(),
    walkTiles: DEFAULT_PRODUCTION.walk,
    farmTiles: DEFAULT_PRODUCTION.farm,
  });
  const trainCount = unitTrainCount(u);
  const batchesPerMinute = ratePerMinute(1, seconds);
  const perMinute = batchesPerMinute * trainCount;

  const resources: UnitSustainedPreviewResource[] = [];
  let total = 0;
  for (const key of PRODUCTION_RES) {
    const unitCostVal = ecoUnit.cost[key] ?? 0;
    if (!Number.isFinite(unitCostVal) || unitCostVal <= 0) continue;
    const spend = unitCostVal * batchesPerMinute;
    const income = ratePerMinute(gather.rate[RES_TASK[key]], 1);
    const villagers = income > 0 && Number.isFinite(income) ? spend / income : 0;
    const rounded = villagers > 0 ? Math.max(0, Math.ceil(villagers - 1e-9)) : 0;
    if (!(rounded > 0)) continue;
    resources.push({
      key,
      taskLabel: PRODUCTION_PREVIEW_RES_TASK[key],
      spend,
      income,
      villagers,
      rounded,
    });
    total += rounded;
  }

  if (resources.length === 0 || !(total > 0)) return null;
  const buildingName = resolveBuildingName(core, buildingId, u.bz);
  if (!buildingName) return null;

  const defaultCivEn = u.civs.includes(DEFAULT_PRODUCTION.civ) ? DEFAULT_PRODUCTION.civ : u.civs[0];
  const defaultCivMeta = defaultCivEn ? civByEn(defaultCivEn) : undefined;
  let productionConfig: ProductionConfig | null = null;
  let productionHref = '/production';
  let trainTotalHref = '/production?mode=train-total';
  let defaultProductionCiv: Pick<Civ, 'en' | 'zh'> | null = null;

  if (defaultCivEn && defaultCivMeta) {
    const linkAge = clampAge(trainingUnitAge(defaultCivEn, u.id, u.age), routeAge);
    const preferredForDefault = preferredTrainingBuilding(u, defaultCivEn);
    const candidateUnlockTech =
      resolveRequiredUnlockTech(u, preferredForDefault) ?? (u.b !== preferredForDefault ? resolveRequiredUnlockTech(u, u.b) : undefined);

    let linkBuildingId: number | null = preferredForDefault;
    if (trees) {
      const probeConfig: ProductionConfig = {
        civ: defaultCivEn,
        age: linkAge,
        techs: candidateUnlockTech !== undefined ? [candidateUnlockTech] : [],
        walk: DEFAULT_PRODUCTION.walk,
        farm: DEFAULT_PRODUCTION.farm,
        rows: [],
      };
      const validBuildings = productionBuildings({ core, trees }, probeConfig, u);
      linkBuildingId = validBuildings.length === 0 ? null : validBuildings.includes(preferredForDefault) ? preferredForDefault : validBuildings[0]!;
    }

    if (linkBuildingId !== null) {
      const linkUnlockTech = resolveRequiredUnlockTech(u, linkBuildingId);
      productionConfig = {
        civ: defaultCivEn,
        age: linkAge,
        techs: linkUnlockTech !== undefined ? [linkUnlockTech] : [],
        walk: DEFAULT_PRODUCTION.walk,
        farm: DEFAULT_PRODUCTION.farm,
        rows: [{ unit: u.id, building: linkBuildingId, count: DEFAULT_PRODUCTION_COUNT }],
      };
      productionHref = `/production?${encodeProduction(productionConfig)}`;
      trainTotalHref = `/production?${encodeTrainTotal({
        civ: defaultCivEn,
        age: linkAge,
        ageRaw: null,
        techs: linkUnlockTech !== undefined ? [linkUnlockTech] : [],
        rows: [{ unit: u.id, qty: '' }],
      })}`;
      defaultProductionCiv = { en: defaultCivMeta.en, zh: defaultCivMeta.zh };
    }
  }

  return {
    kind: 'ready',
    mode: 'generic',
    civEn: null,
    civZh: null,
    defaultProductionCiv,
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
    productionConfig,
    productionHref,
    trainTotalHref,
  };
}
