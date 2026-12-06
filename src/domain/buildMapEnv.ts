/**
 * 1v1 地图环境解析、分资源站距映射、水体依赖数据规则与展示文案（issue 1868）。
 * 纯领域模块：100% CORE-free，供 #/builds 冷加载入口、自定义规划校验与时间线共享。
 */
import { MAP_CATALOG } from '../data/mapCatalog';
import { getMapPhysicalModel, MAP_MODELS } from '../data/mapModels';
import type { BuildOrder } from './buildOrder';
import type { SiteDistanceKey, SiteDistances } from './buildSimPhysics';
import type { DistanceMetric, DistanceTier, MapPhysicalModel, MapZoneMineralSpec } from './mapModelTypes';

export type BuildMapEnvKind = 'generic' | 'modeled' | 'unmodeled_known' | 'unknown';

export interface ResolvedBuildMapEnv {
  readonly kind: BuildMapEnvKind;
  /** 仅 kind === 'modeled' 时非空（如 'arena'）；其余均为 null 表示按通用标准陆图模拟 */
  readonly mapId: string | null;
  /** 仅 kind === 'modeled' 时有效；其余固定 'typical' */
  readonly tier: DistanceTier;
  readonly model: MapPhysicalModel | null;
  readonly rawMapParam: string | null;
  /** kind === 'unmodeled_known' 时携带目录地图元数据，供提示条渲染「查看{name}简介」链接 */
  readonly unmodeledCatalogMap: { readonly id: string; readonly name: string; readonly en: string } | null;
  readonly notice: string | null;
  /** 仅 kind === 'unknown' 或非法/孤立 tier 时为 true，提示外层用 replace 清理坏参数 */
  readonly shouldCleanUrl: boolean;
}

/** 船坞（45）与马来海港（1189）：全链条无水体守卫唯一真源 */
export const WATER_BUILDING_IDS: ReadonlySet<number> = new Set([45, 1189]);
export const FISHING_SHIP_UNIT_ID = 13;

export const BUILD_MAP_TIER_LABELS: Readonly<Record<DistanceTier, string>> = {
  min: '偏近',
  typical: '典型',
  max: '偏远',
};

export const MODELED_BUILD_MAPS: readonly MapPhysicalModel[] = Object.freeze(MAP_MODELS.filter((model) => model.matchSize === '1v1'));

export function parseDistanceTier(raw: string | null | undefined): { tier: DistanceTier; invalid: boolean } {
  if (raw === null || raw === undefined || raw === '') return { tier: 'typical', invalid: false };
  const t = raw.trim();
  if (t === 'min' || t === 'typical' || t === 'max') return { tier: t, invalid: false };
  return { tier: 'typical', invalid: true };
}

export function resolveBuildMapEnv(rawMap: string | null | undefined, rawTier?: string | null): ResolvedBuildMapEnv {
  const trimmed = rawMap?.trim() ?? '';
  const { tier, invalid: invalidTier } = parseDistanceTier(rawTier);
  if (!trimmed) {
    return {
      kind: 'generic',
      mapId: null,
      tier: 'typical',
      model: null,
      rawMapParam: null,
      unmodeledCatalogMap: null,
      notice: null,
      shouldCleanUrl: rawTier !== null && rawTier !== undefined && rawTier !== '',
    };
  }
  const model = getMapPhysicalModel(trimmed);
  if (model) {
    return {
      kind: 'modeled',
      mapId: model.mapId,
      tier,
      model,
      rawMapParam: trimmed,
      unmodeledCatalogMap: null,
      notice: null,
      shouldCleanUrl: invalidTier,
    };
  }
  const catalogMap = MAP_CATALOG.maps.find((m) => m.id === trimmed);
  if (catalogMap) {
    return {
      kind: 'unmodeled_known',
      mapId: null,
      tier: 'typical',
      model: null,
      rawMapParam: trimmed,
      unmodeledCatalogMap: { id: catalogMap.id, name: catalogMap.name, en: catalogMap.en },
      notice: `「${catalogMap.name}」暂未建立 1v1 物理模型，已安全回退为「通用标准陆图」为您模拟。`,
      shouldCleanUrl: false,
    };
  }
  return {
    kind: 'unknown',
    mapId: null,
    tier: 'typical',
    model: null,
    rawMapParam: trimmed,
    unmodeledCatalogMap: null,
    notice: '链接中的地图参数无效，已回退为「通用标准陆图」并清理地址参数。',
    shouldCleanUrl: true,
  };
}

/** 仅提取 status === 'known' 的分资源站距；通用或全 unknown 时返回 undefined。 */
export function extractMapSiteDistances(
  model: MapPhysicalModel | null,
  tier: DistanceTier = 'typical',
): Partial<SiteDistances> | undefined {
  if (!model) return undefined;
  const d = model.distances;
  const pairs: readonly (readonly [SiteDistanceKey, DistanceMetric])[] = [
    ['wood', d.siteWoodFromTcTiles],
    ['berries', d.siteBerriesFromTcTiles],
    ['gold', d.siteGoldFromTcTiles],
    ['stone', d.siteStoneFromTcTiles],
    ['boar', d.siteBoarFromTcTiles],
  ];
  const out: Partial<SiteDistances> = {};
  let hasAny = false;
  for (const [key, metric] of pairs) {
    if (metric.status === 'known' && Number.isFinite(metric.range[tier])) {
      out[key] = metric.range[tier];
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function nominalMineralAmount(spec: MapZoneMineralSpec): number | null {
  if (!Number.isFinite(spec.perTileAmount) || spec.perTileAmount <= 0 || spec.clusters.length === 0) return null;
  const tiles = spec.clusters.reduce((sum, c) => sum + c.tiles, 0);
  const amount = tiles * spec.perTileAmount;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** 从已建模地图物理模型直接读取墙内名义毛金 / 毛石上限（CORE-free）。 */
export function mapNominalMineCaps(model: MapPhysicalModel | null): { readonly gold: number | null; readonly stone: number | null } | null {
  if (!model) return null;
  return {
    gold: nominalMineralAmount(model.zones.inside.gold),
    stone: nominalMineralAmount(model.zones.inside.stone),
  };
}

export function mapHasWater(mapId: string | null | undefined): boolean {
  if (!mapId) return true;
  return getMapPhysicalModel(mapId)?.topology.hasWater ?? true;
}

export function isWaterBuilding(buildingId: number): boolean {
  return WATER_BUILDING_IDS.has(buildingId);
}

export function isWaterDependentProduction(unitId: number, buildingId: number): boolean {
  return WATER_BUILDING_IDS.has(buildingId) || unitId === FISHING_SHIP_UNIT_ID;
}

export type WaterDependencyRule = 'dock' | 'fishing_ship' | 'fish_task';

export interface WaterDependencyCheck {
  readonly dependent: boolean;
  readonly rules: readonly WaterDependencyRule[];
  readonly labelsZh: readonly string[];
}

/** 纯数据规则识别水体依赖模板（绝不硬编码模板 ID）。 */
export function detectWaterDependencies(order: Pick<BuildOrder, 'steps'>): WaterDependencyCheck {
  let dock = false;
  let fishingShip = false;
  let fishTask = false;
  for (const st of order.steps) {
    for (const a of st.actions) {
      if (a.type === 'build' && WATER_BUILDING_IDS.has(a.building)) dock = true;
      else if (a.type === 'train' && a.unit === FISHING_SHIP_UNIT_ID) fishingShip = true;
      else if (a.type === 'gather' && a.task === 'fish') fishTask = true;
    }
  }
  const rules: WaterDependencyRule[] = [];
  const labelsZh: string[] = [];
  if (dock) {
    rules.push('dock');
    labelsZh.push('建造船坞');
  }
  if (fishingShip) {
    rules.push('fishing_ship');
    labelsZh.push('训练渔船');
  }
  if (fishTask) {
    rules.push('fish_task');
    labelsZh.push('捕鱼任务');
  }
  return { dependent: rules.length > 0, rules, labelsZh };
}

export function isWaterDependentBuildOrder(order: Pick<BuildOrder, 'steps'>): boolean {
  return detectWaterDependencies(order).dependent;
}

export function formatMapEnvLabel(mapId: string | null, tier: DistanceTier = 'typical'): string {
  if (!mapId) return '通用标准陆图';
  const model = getMapPhysicalModel(mapId);
  if (!model) return '通用标准陆图';
  return `${model.name} 1v1 · ${BUILD_MAP_TIER_LABELS[tier]}`;
}
