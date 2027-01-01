/**
 * 1v1 地图环境解析、分资源站距映射、水体依赖数据规则与展示文案（issue 1868）。
 * 纯领域模块：100% CORE-free，供 #/sandbox 冷加载入口、自定义规划校验与时间线共享。
 */
import { MAP_CATALOG_LITE_BY_ID } from '../data/mapCatalogLite';
import { getIndexedMapAvailableSizes, getMapModelIndex, MODELED_BUILD_MAP_IDS } from '../data/mapModelsIndex';
import type { BuildOrder } from './buildOrder';
import type { SiteDistanceKey, SiteDistances } from './buildSimPhysics';
import type { DistanceMetric, DistanceTier, EnclosedKind, MapHerdPresetId, MapPhysicalModel, MapZoneMineralSpec } from './mapModelTypes';
import { hasMapHerdChoice } from './mapHerdPresets';
import { resolveEffectiveForestTier, resolveMapCalibrationLightSummary, resolveMapCalibrationSummary } from './mapCalibrationSummary';
import { lookupMapModelSync } from './mapSpatial';

export type BuildMapEnvKind = 'generic' | 'modeled' | 'unmodeled_known' | 'unknown';

export interface ResolvedBuildMapEnv {
  readonly kind: BuildMapEnvKind;
  /** 仅 kind === 'modeled' 时非空（如 'arena'）；其余均为 null 表示按通用标准陆图模拟 */
  readonly mapId: string | null;
  /** 仅 kind === 'modeled' 时有效；其余固定 'typical' */
  readonly tier: DistanceTier;
  readonly model: MapPhysicalModel | null;
  readonly rawMapParam: string | null;
  /** kind === 'unmodeled_known' 时携带目录地图元数据，供提示条渲染「查看{name}物理模型 / 简介」链接 */
  readonly unmodeledCatalogMap: { readonly id: string; readonly name: string; readonly en: string; readonly hasPhysicalModel?: boolean } | null;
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

/** 完整开局方案（含地图策略槽、隔墙/转矿策略与单位 PK）白名单：严格仅阿拉伯/竞技场 1v1。 */
export const SANDBOX_FULL_PLAN_MAP_IDS: ReadonlySet<string> = new Set(['arena', 'arabia']);

/** 保留向后兼容别名，等价 SANDBOX_FULL_PLAN_MAP_IDS。 */
export const SANDBOX_SUPPORTED_MAP_IDS: ReadonlySet<string> = SANDBOX_FULL_PLAN_MAP_IDS;

/** 经济规划引擎纳管白名单（有 TC 1v1：阿拉伯/竞技场完整方案 + 黑森林单局试算；严格排除 0-TC 游牧）。 */
export const SANDBOX_ECONOMY_MAP_IDS: ReadonlySet<string> = new Set(['arena', 'arabia', 'black-forest']);

export function isSandboxFullPlanMapModel(model: MapPhysicalModel | null | undefined): model is MapPhysicalModel {
  return (
    !!model &&
    model.matchSize === '1v1' &&
    model.startingAssets.townCenterCount > 0 &&
    (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') !== 'scattered_nomad' &&
    SANDBOX_FULL_PLAN_MAP_IDS.has(model.mapId)
  );
}

export function isSandboxEconomyMapModel(model: MapPhysicalModel | null | undefined): model is MapPhysicalModel {
  return (
    !!model &&
    model.matchSize === '1v1' &&
    model.startingAssets.townCenterCount > 0 &&
    (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') !== 'scattered_nomad' &&
    SANDBOX_ECONOMY_MAP_IDS.has(model.mapId)
  );
}

export function isSandboxSupportedMapModel(model: MapPhysicalModel | null | undefined): model is MapPhysicalModel {
  return isSandboxFullPlanMapModel(model);
}

export function isSandboxSupportedMapId(mapId: string | null | undefined): boolean {
  return getSandboxFullPlanMapModel(mapId) !== null;
}

export function getSandboxFullPlanMapModel(mapId: string | null | undefined): MapPhysicalModel | null {
  const trimmed = mapId?.trim() ?? '';
  if (!trimmed) return null;
  const model = lookupMapModelSync(trimmed, '1v1');
  return isSandboxFullPlanMapModel(model) ? model : null;
}

export function getSandboxEconomyMapModel(mapId: string | null | undefined): MapPhysicalModel | null {
  const trimmed = mapId?.trim() ?? '';
  if (!trimmed) return null;
  const model = lookupMapModelSync(trimmed, '1v1');
  return isSandboxEconomyMapModel(model) ? model : null;
}

/** 沙盘消费层完整方案模型查询入口（仅返回阿拉伯/竞技场 1v1，隔离黑森林与 0-TC 游牧）。 */
export function getSandboxMapPhysicalModel(mapId: string | null | undefined): MapPhysicalModel | null {
  return getSandboxFullPlanMapModel(mapId);
}

/** 完整方案建模地图顺序摘要（零完整模型 JSON，issue 2624）。 */
export const MODELED_BUILD_MAPS: readonly { readonly mapId: string }[] = Object.freeze(
  MODELED_BUILD_MAP_IDS.map((mapId) => Object.freeze({ mapId })),
);
export function getModeledBuildMaps(): readonly MapPhysicalModel[] {
  return MODELED_BUILD_MAP_IDS.map((id) => lookupMapModelSync(id, '1v1')).filter((m): m is MapPhysicalModel => Boolean(m));
}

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
  const model = lookupMapModelSync(trimmed, '1v1');
  if (isSandboxSupportedMapModel(model)) {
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
  const catalogMap = MAP_CATALOG_LITE_BY_ID.get(trimmed);
  if (catalogMap) {
    const existingModel = lookupMapModelSync(trimmed, '1v1');
    const idx = getMapModelIndex(trimmed, '1v1');
    const hasPhysicalModel = Boolean(existingModel) || getIndexedMapAvailableSizes(trimmed).length > 0;
    const isZeroTcNomad = existingModel ? existingModel.startingAssets.townCenterCount === 0 : idx?.townCenterCount === 0;
    const notice = isZeroTcNomad
      ? `「${catalogMap.name}」为 0-TC 散民开局，暂不适用标准 TC 沙盘模型，已安全回退为「通用标准陆图」为您模拟。`
      : hasPhysicalModel
        ? `「${catalogMap.name}」暂未接入标准 TC 沙盘模拟，已安全回退为「通用标准陆图」为您模拟。`
        : `「${catalogMap.name}」暂未建立 1v1 物理模型，已安全回退为「通用标准陆图」为您模拟。`;
    return {
      kind: 'unmodeled_known',
      mapId: null,
      tier: 'typical',
      model: null,
      rawMapParam: trimmed,
      unmodeledCatalogMap: { id: catalogMap.id, name: catalogMap.name, en: catalogMap.en, hasPhysicalModel },
      notice,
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

export interface ResolvedMapSiteDistances {
  readonly distances: Partial<SiteDistances> | undefined;
  readonly basis: 'straight_line_lower_bound' | 'walkable_path_bfs';
  readonly missingWalkableKeys: readonly SiteDistanceKey[];
}

/** 解析分资源站距及口径：forest_choke 强制仅读 walkableCompanion.range[effectiveTier]，绝不回退直线下界或二次乘绕行率。 */
export function resolveMapSiteDistancesWithBasis(
  model: MapPhysicalModel | null,
  tier: DistanceTier = 'typical',
): ResolvedMapSiteDistances {
  if (!model) return { distances: undefined, basis: 'straight_line_lower_bound', missingWalkableKeys: [] };
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const effectiveTier = isForestChoke ? resolveEffectiveForestTier(model, tier) : tier;
  const d = model.distances;
  const pairs: readonly (readonly [SiteDistanceKey, DistanceMetric])[] = [
    ['wood', d.siteWoodFromTcTiles],
    ['berries', d.siteBerriesFromTcTiles],
    ['gold', d.siteGoldFromTcTiles],
    ['stone', d.siteStoneFromTcTiles],
    ['boar', d.siteBoarFromTcTiles],
  ];
  const out: Partial<SiteDistances> = {};
  const missingWalkableKeys: SiteDistanceKey[] = [];
  let hasAny = false;
  for (const [key, metric] of pairs) {
    if (isForestChoke) {
      const walkable = metric.status === 'known' ? metric.walkableCompanion?.range[effectiveTier] : undefined;
      if (typeof walkable === 'number' && Number.isFinite(walkable) && walkable >= 0) {
        out[key] = walkable;
        hasAny = true;
      } else {
        missingWalkableKeys.push(key);
      }
    } else if (metric.status === 'known' && Number.isFinite(metric.range[effectiveTier])) {
      out[key] = metric.range[effectiveTier];
      hasAny = true;
    }
  }
  return {
    distances: hasAny ? out : undefined,
    basis: isForestChoke ? 'walkable_path_bfs' : 'straight_line_lower_bound',
    missingWalkableKeys,
  };
}

/** 仅提取有效分资源站距；通用或全 unknown 时返回 undefined；黑森林强制读 walkableCompanion。 */
export function extractMapSiteDistances(model: MapPhysicalModel | null, tier: DistanceTier = 'typical'): Partial<SiteDistances> | undefined {
  return resolveMapSiteDistancesWithBasis(model, tier).distances;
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

export type MapGoldRelocateSourceBasis = 'straight_line_lower_bound' | 'walkable_path_bfs' | 'rms_script_radius';

export interface MapGoldRelocateDistances {
  readonly mapId: string;
  readonly mapName: string;
  readonly enclosedKind: EnclosedKind;
  readonly tier: DistanceTier;
  /** TC 至较近副金（4 块）单程格数；forest_choke 仅读可走站距且缺失早返 null，其余优先实测下界再回退脚本半径 */
  readonly secondaryGoldFromTcTiles: number | null;
  readonly secondarySourceBasis: MapGoldRelocateSourceBasis | null;
  readonly secondarySourceLabelZh: string | null;
  /** 主金至较近备用金实测转场格数；forest_choke 仅读可走距离，阿拉伯读直线下界，其余 null */
  readonly mainGoldToSecondaryGoldTiles: number | null;
  readonly relocateSourceBasis: 'straight_line_lower_bound' | 'walkable_path_bfs' | null;
  readonly relocateSourceLabelZh: string | null;
  /** TC 至三金（4 块）单程格数（兼容 third_gold 与 tertiary_gold） */
  readonly thirdGoldFromTcTiles: number | null;
  readonly thirdSourceBasis: 'rms_script_radius' | null;
  /** 三金是否位于预置围墙外（仅 initialPresetWall === true 且位于 outsideNear 时为 true） */
  readonly thirdGoldIsOutsideWall: boolean;
  readonly thirdSourceLabelZh: string | null;
}

function findGoldClusterRadius(
  model: MapPhysicalModel,
  clusterIds: readonly string[],
  tier: DistanceTier,
): { readonly tiles: number; readonly zone: 'inside' | 'outsideNear' } | null {
  const candidates: readonly (readonly ['inside' | 'outsideNear', MapZoneMineralSpec])[] = [
    ['inside', model.zones.inside.gold],
    ['outsideNear', model.zones.outsideNear.gold],
  ];
  for (const [zone, spec] of candidates) {
    const cluster = spec.clusters.find((c) => clusterIds.includes(c.id));
    const val = cluster?.requestedRadiusFromPlayer?.[tier];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return { tiles: val, zone };
    }
  }
  return null;
}

/** 提取主金被压转采副金/三金所需的地图几何距离与口径标签（CORE-free / ECO-free）。 */
export function extractMapGoldRelocateDistances(model: MapPhysicalModel | null, tier: DistanceTier = 'typical'): MapGoldRelocateDistances | null {
  if (!model) return null;
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const hasPresetWall = model.startingAssets?.initialPresetWall === true;
  const effectiveTier: DistanceTier = isForestChoke ? resolveEffectiveForestTier(model, tier) : tier;
  const bfCal = isForestChoke ? resolveMapCalibrationSummary(model) : null;
  const bfTierZh = bfCal?.canUseMultiSeedTiers ? BUILD_MAP_TIER_LABELS[effectiveTier] : '样本中位';
  const scriptBase = model.rmsAnchor.scriptFile.split('/').pop() ?? model.rmsAnchor.scriptFile;

  // 1. TC 至副金：forest_choke 仅读 walkableCompanion，缺失严格置 null 不滑入脚本半径
  let secondaryGoldFromTcTiles: number | null = null;
  let secondarySourceBasis: MapGoldRelocateSourceBasis | null = null;
  let secondarySourceLabelZh: string | null = null;
  const secMeasured = model.distances.secondaryGoldFromTcTiles;
  if (isForestChoke) {
    const walkable = secMeasured?.status === 'known' ? secMeasured.walkableCompanion?.range[effectiveTier] : undefined;
    if (typeof walkable === 'number' && Number.isFinite(walkable) && walkable >= 0) {
      secondaryGoldFromTcTiles = walkable;
      secondarySourceBasis = 'walkable_path_bfs';
      secondarySourceLabelZh = `黑森林 1v1 · ${bfTierZh}副金可走距离`;
    }
  } else if (secMeasured?.status === 'known' && Number.isFinite(secMeasured.range[effectiveTier])) {
    secondaryGoldFromTcTiles = secMeasured.range[effectiveTier];
    secondarySourceBasis = 'straight_line_lower_bound';
    secondarySourceLabelZh = `${model.name} ${model.matchSize} 录像实测直线下界`;
  } else {
    const secCluster = findGoldClusterRadius(model, ['secondary_gold'], effectiveTier);
    if (secCluster) {
      secondaryGoldFromTcTiles = secCluster.tiles;
      secondarySourceBasis = 'rms_script_radius';
      secondarySourceLabelZh = `${scriptBase} 副金脚本最小半径`;
    }
  }

  // 2. 主金至备用金实测转场距离
  let mainGoldToSecondaryGoldTiles: number | null = null;
  let relocateSourceBasis: 'straight_line_lower_bound' | 'walkable_path_bfs' | null = null;
  let relocateSourceLabelZh: string | null = null;
  const relocMeasured = model.distances.mainGoldToSecondaryGoldTiles;
  if (isForestChoke) {
    const walkable = relocMeasured?.status === 'known' ? relocMeasured.walkableCompanion?.range[effectiveTier] : undefined;
    if (typeof walkable === 'number' && Number.isFinite(walkable) && walkable >= 0) {
      mainGoldToSecondaryGoldTiles = walkable;
      relocateSourceBasis = 'walkable_path_bfs';
      relocateSourceLabelZh = `黑森林 1v1 · ${bfTierZh}主金至副金可走距离`;
    }
  } else if (relocMeasured?.status === 'known' && Number.isFinite(relocMeasured.range[effectiveTier])) {
    mainGoldToSecondaryGoldTiles = relocMeasured.range[effectiveTier];
    relocateSourceBasis = 'straight_line_lower_bound';
    relocateSourceLabelZh = `${model.name} ${model.matchSize} 主金至备用金实测下界`;
  }

  // 3. TC 至三金（兼容 third_gold 与 tertiary_gold；仅预置石墙图才标「墙外三金」）
  const thirdCluster = findGoldClusterRadius(model, ['third_gold', 'tertiary_gold'], effectiveTier);
  const thirdGoldFromTcTiles = thirdCluster ? thirdCluster.tiles : null;
  const thirdSourceBasis = thirdCluster ? ('rms_script_radius' as const) : null;
  const thirdGoldIsOutsideWall = hasPresetWall && thirdCluster !== null && thirdCluster.zone === 'outsideNear';
  const thirdGoldTitle = thirdGoldIsOutsideWall ? '墙外三金' : isForestChoke ? '外圈三金' : '三金';
  const thirdSourceLabelZh = thirdCluster ? `${scriptBase} ${thirdGoldTitle}脚本最小半径` : null;

  return {
    mapId: model.mapId,
    mapName: model.name,
    enclosedKind: model.topology.enclosedKind,
    tier: effectiveTier,
    secondaryGoldFromTcTiles,
    secondarySourceBasis,
    secondarySourceLabelZh,
    mainGoldToSecondaryGoldTiles,
    relocateSourceBasis,
    relocateSourceLabelZh,
    thirdGoldFromTcTiles,
    thirdSourceBasis,
    thirdGoldIsOutsideWall,
    thirdSourceLabelZh,
  };
}

export function buildPureMapModelHref(mapId: string | null | undefined, tier?: DistanceTier, herd?: MapHerdPresetId): string {
  const id = mapId?.trim();
  if (!id) return '/maps';
  const sp = new URLSearchParams({ map: id });
  if (tier && tier !== 'typical') sp.set('seed', tier);
  if (herd === 'cow' && (getMapModelIndex(id, '1v1')?.hasHerdChoice || hasMapHerdChoice(lookupMapModelSync(id, '1v1')))) sp.set('herd', 'cow');
  return `/maps?${sp.toString()}`;
}

export function clampStrategyAge(age: number): 2 | 3 | 4 {
  if (age <= 2) return 2;
  if (age >= 4) return 4;
  return 3;
}

export function mapHasWater(mapId: string | null | undefined): boolean {
  if (!mapId) return true;
  return getSandboxMapPhysicalModel(mapId)?.topology.hasWater ?? true;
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
  if (mapId === 'black-forest') {
    const model = lookupMapModelSync('black-forest', '1v1');
    const cal = model ? resolveMapCalibrationSummary(model) : resolveMapCalibrationLightSummary('black-forest', '1v1');
    const tierZh = cal?.canUseMultiSeedTiers ? BUILD_MAP_TIER_LABELS[tier] : '样本中位';
    return `黑森林 1v1 · ${tierZh}`;
  }
  if (mapId === 'nomad') {
    const nomadTier = tier === 'min' ? '近档' : tier === 'max' ? '远档' : '中档';
    return `标准游牧 1v1 · ${nomadTier}`;
  }
  const model = getSandboxFullPlanMapModel(mapId);
  if (!model) return '通用标准陆图';
  return `${model.name} 1v1 · ${BUILD_MAP_TIER_LABELS[tier]}`;
}
