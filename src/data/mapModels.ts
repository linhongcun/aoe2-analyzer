/**
 * 多规模地图物理模型的唯一类型化数据入口（Issue 1866 / Issue 1908 / Issue 1951）。
 * 仅引入零依赖规格常量与纯类型，保持 100% CORE-free 与零 ECO 静态可达，供冷载与下游按 (mapId, matchSize) 查询。
 */
import raw from '../../data/game/mapModels.json';
import { computeReplayMetricRange, isMapMatchSize, MAP_MATCH_SIZES, MAP_RANKED_SIZE_SPECS } from '../domain/mapMatchSizeSpecs';
import { registerMapModelSyncLookup } from '../domain/mapSpatial';
import type {
  DistanceMetric,
  MapBackGoldReference,
  MapGoldPositionReferenceGroup,
  MapHerdPreset,
  MapMatchSize,
  MapModelsData,
  MapPhysicalModel,
  MapSpatialRoute,
} from '../domain/mapModelTypes';
import {
  assertDistanceMetric,
  assertMapProfiles,
  assertMonotonicRange,
  assertRoleSiteDistances,
  MAP_MODEL_ERR_PREFIX,
  MULTI_SEED_MIN_MATCHES,
  SUM_EPS,
} from './mapModelProfileValidators';

export { MULTI_SEED_MIN_MATCHES };

const ERR_PREFIX = MAP_MODEL_ERR_PREFIX;
const HERD_AMOUNT_REFS = new Set(['eco.animals.sheep.food', 'eco.civSupply.gurjaraMill.livestock.cow.food']);
const EMPTY_SIZES: readonly MapMatchSize[] = Object.freeze([]);
const EMPTY_MODELS: readonly MapPhysicalModel[] = Object.freeze([]);
const ALLY_POCKET_ROUTES = new Set(['pocket_to_ally_pocket_wall', 'pocket_to_ally_pocket_gate', 'pocket_to_ally_pocket_tc', 'pocket_to_ally_pocket_choke']);

function assertRankedSizeConsistency(map: MapPhysicalModel, path: string): void {
  const spec = MAP_RANKED_SIZE_SPECS[map.matchSize];
  const tl = map.teamLayout;
  const isNomadLayout = (tl.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  if (
    map.playerCount !== spec.playerCount ||
    map.sizePreset !== spec.sizePreset ||
    map.topology.widthTiles !== spec.widthTiles ||
    map.topology.heightTiles !== spec.heightTiles ||
    tl.teamCount !== spec.teamCount ||
    tl.playersPerTeam !== spec.playersPerTeam ||
    Math.abs(tl.mapScaleSideFactor - spec.mapScaleSideFactor) > SUM_EPS
  ) {
    throw new Error(`${ERR_PREFIX}${path} 排位规模 ${map.matchSize} 与人数、尺寸或缩放因子规格失配`);
  }
  if (isNomadLayout) {
    const nomadRolesOk = tl.availableRoles.length === 1 && tl.availableRoles[0] === 'solo';
    if (tl.flanksPerTeam !== 0 || tl.pocketsPerTeam !== 0 || tl.defaultRole !== 'solo' || !nomadRolesOk) {
      throw new Error(`${ERR_PREFIX}${path} scattered_nomad 须使用无固定边内家配置（flanks=0, pockets=0, availableRoles=['solo']）`);
    }
    if (map.startingAssets.townCenterCount !== 0) {
      throw new Error(`${ERR_PREFIX}${path} scattered_nomad 初始 townCenterCount 必须为 0`);
    }
  } else {
    const rolesMatch = tl.availableRoles.length === spec.availableRoles.length && spec.availableRoles.every((role) => tl.availableRoles.includes(role));
    if (tl.flanksPerTeam !== spec.flanksPerTeam || tl.pocketsPerTeam !== spec.pocketsPerTeam || tl.defaultRole !== spec.defaultRole || !rolesMatch) {
      throw new Error(`${ERR_PREFIX}${path} 排位规模 ${map.matchSize} 与队形角色规格失配`);
    }
    if (map.startingAssets.townCenterCount < 1) {
      throw new Error(`${ERR_PREFIX}${path} 非 scattered_nomad 地图初始 townCenterCount 须 >= 1`);
    }
  }
  const minSide = Math.min(map.topology.widthTiles, map.topology.heightTiles);
  if (tl.nominalSpawnRingRadiusTiles !== undefined) {
    const radius = tl.nominalSpawnRingRadiusTiles;
    if (!Number.isFinite(radius) || radius <= 0 || radius > minSide / 2) {
      throw new Error(`${ERR_PREFIX}${path}/teamLayout/nominalSpawnRingRadiusTiles 须落在 (0, ${minSide / 2}] 内`);
    }
    if (tl.spawnRingCircleRadiusPct !== undefined) {
      const expectedRadius = (map.topology.widthTiles * tl.spawnRingCircleRadiusPct) / 100;
      if (Math.abs(radius - expectedRadius) > SUM_EPS) {
        throw new Error(`${ERR_PREFIX}${path}/teamLayout/nominalSpawnRingRadiusTiles 须等于 widthTiles * spawnRingCircleRadiusPct / 100`);
      }
    }
  }
}

function assertSpatialRoutes(map: MapPhysicalModel, routes: readonly MapSpatialRoute[], basePath: string): void {
  const seenRouteIds = new Set<string>();
  const allowedRoles = new Set(map.teamLayout.availableRoles);
  const isNomadLayout = (map.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  for (let ri = 0; ri < routes.length; ri++) {
    const route = routes[ri]!;
    const routePath = `${basePath}/${ri}`;
    assertDistanceMetric(route.metric, `${routePath}/metric`, map.mapId);
    if (seenRouteIds.has(route.routeId)) {
      throw new Error(`${ERR_PREFIX}${routePath}/routeId 重复「${route.routeId}」`);
    }
    seenRouteIds.add(route.routeId);
    if (!allowedRoles.has(route.fromRole)) {
      throw new Error(`${ERR_PREFIX}${routePath}/fromRole「${route.fromRole}」不在 ${map.matchSize} 可用角色内`);
    }
    const isRelicTarget = route.toRole === 'relic';
    if (isRelicTarget !== (route.relationKind === 'relic') || isRelicTarget !== (route.endpointKind === 'relic')) {
      throw new Error(`${ERR_PREFIX}${routePath} 圣物路线的 toRole / relationKind / endpointKind 必须同时为 relic`);
    }
    if (ALLY_POCKET_ROUTES.has(route.routeId)) {
      if (map.matchSize !== '4v4' || route.fromRole !== 'pocket' || route.toRole !== 'pocket' || route.relationKind !== 'ally_adjacent') {
        throw new Error(`${ERR_PREFIX}${routePath} 双内家互援路线「${route.routeId}」仅允许在 4v4 中使用且须为 pocket -> pocket (ally_adjacent)`);
      }
    }
    if (route.routeId === 'solo_to_nearest_enemy_tc_drop' || route.routeId === 'solo_to_nearest_ally_tc_drop') {
      if (!isNomadLayout) {
        throw new Error(`${ERR_PREFIX}${routePath} 游牧落城路线「${route.routeId}」仅允许出现在 scattered_nomad 地图`);
      }
      if (route.routeId === 'solo_to_nearest_ally_tc_drop' && map.matchSize === '1v1') {
        throw new Error(`${ERR_PREFIX}${routePath} 1v1 禁止出现队友落城路线 solo_to_nearest_ally_tc_drop`);
      }
    }
    const metric = route.metric;
    if (
      map.matchSize !== '1v1' &&
      metric.status === 'known' &&
      metric.measurementBasis === 'straight_line_lower_bound' &&
      metric.samples &&
      !metric.samples.isMultiSeedCalibrated &&
      metric.samples.quantiles === undefined &&
      metric.samples.directions.length > 0
    ) {
      if (metric.provenance.kind !== 'modeled_estimate') {
        throw new Error(`${ERR_PREFIX}${routePath}/metric/provenance.kind 团战未多种子校准直线下界须标为 modeled_estimate`);
      }
      if (metric.samples.sampleMatchCount !== metric.samples.matchIds.length) {
        throw new Error(`${ERR_PREFIX}${routePath}/metric/samples/sampleMatchCount 须显式标注并等于 matchIds.length`);
      }
      const expected = computeReplayMetricRange(metric.samples.directions.map((d) => d.tiles));
      for (const tier of ['min', 'typical', 'max'] as const) {
        if (Math.abs(metric.range[tier] - expected[tier]) > SUM_EPS) {
          throw new Error(`${ERR_PREFIX}${routePath}/metric/range.${tier} 与样本确定性推导值 ${expected[tier]} 不一致`);
        }
      }
    }
  }
}

function assertHerdPresets(presets: readonly MapHerdPreset[], defaultHerd: string | undefined, basePath: string): void {
  const seen = new Set<string>();
  for (let i = 0; i < presets.length; i++) {
    const preset = presets[i]!;
    if (seen.has(preset.id)) {
      throw new Error(`${ERR_PREFIX}${basePath}[${i}].id 重复「${preset.id}」`);
    }
    seen.add(preset.id);
    assertMonotonicRange(preset.count, `${basePath}[${i}].count`, true);
    if (!HERD_AMOUNT_REFS.has(preset.amountRef)) {
      throw new Error(`${ERR_PREFIX}${basePath}[${i}].amountRef 非法「${preset.amountRef}」`);
    }
  }
  if (!seen.has('sheep')) {
    throw new Error(`${ERR_PREFIX}${basePath} 必须包含默认预设 sheep`);
  }
  if (defaultHerd !== undefined && !seen.has(defaultHerd)) {
    throw new Error(`${ERR_PREFIX}${basePath} 缺少 defaultHerd「${defaultHerd}」`);
  }
}

function assertBackGoldReference(ref: MapBackGoldReference, path: string): void {
  if (ref.status !== 'unknown' || ref.range !== null || !Number.isFinite(ref.wallThicknessTiles) || ref.wallThicknessTiles <= 0) {
    throw new Error(`${ERR_PREFIX}${path} 须保持 unknown 且墙厚为正`);
  }
  const s = ref.sample;
  if (
    Math.abs(s.nearestSideWallAcrossTiles - (s.nearestSideWallTiles + ref.wallThicknessTiles)) > SUM_EPS ||
    Math.abs(s.enemyFacingGateWallAcrossTiles - (s.enemyFacingGateWallTiles + ref.wallThicknessTiles)) > SUM_EPS
  ) {
    throw new Error(`${ERR_PREFIX}${path}.sample 隔墙距离须严格等于墙内距加墙厚`);
  }
}

const FORBIDDEN_OPEN_GOLD_WALL_KEYS = [
  'nearestOwnWallOrGateTiles',
  'enemyFacingGateWallTiles',
  'nearestOwnWallOrGateAcrossTiles',
  'enemyFacingGateWallAcrossTiles',
] as const;

function assertGoldPositionSamples(map: MapPhysicalModel, group: MapGoldPositionReferenceGroup, path: string): void {
  if (group.status !== 'unknown' || !Number.isFinite(group.wallThicknessTiles)) {
    throw new Error(`${ERR_PREFIX}${path} 须保持 unknown 且墙厚合法`);
  }
  if (group.isMultiSeedCalibrated === true && group.sampleMatchCount < MULTI_SEED_MIN_MATCHES) {
    throw new Error(`${ERR_PREFIX}${path} 未满 ${MULTI_SEED_MIN_MATCHES} 局不可标为多种子校准`);
  }
  const isWallless =
    map.topology.enclosedKind === 'open' ||
    map.topology.enclosedKind === 'forest_choke' ||
    map.topology.enclosedKind === 'water_separated';
  const allowedRoles = new Set(map.teamLayout.availableRoles);
  const { widthTiles, heightTiles } = map.topology;
  if (isWallless) {
    if (group.matchIds === undefined || group.wallThicknessTiles !== 0 || group.matchIds.length === 0 || group.sampleMatchCount !== group.matchIds.length) {
      throw new Error(`${ERR_PREFIX}${path} 无预置围墙图主金样本须保持 wallThicknessTiles === 0、提供 matchIds 且 sampleMatchCount === matchIds.length`);
    }
    const validMatchIds = new Set(group.matchIds);
    const seenKeys = new Set<string>();
    for (let si = 0; si < group.samples.length; si++) {
      const s = group.samples[si]!;
      const sp = `${path}/samples/${si}`;
      if (!s.matchId || !validMatchIds.has(s.matchId)) {
        throw new Error(`${ERR_PREFIX}${sp}/matchId 须属于 group.matchIds`);
      }
      const key = `${s.matchId}:${s.slot}`;
      if (seenKeys.has(key)) {
        throw new Error(`${ERR_PREFIX}${sp} 同对局槽位重复「${key}」`);
      }
      seenKeys.add(key);
      if (s.slot === s.referenceOpponentSlot) {
        throw new Error(`${ERR_PREFIX}${sp} slot 与 referenceOpponentSlot 不能相同`);
      }
      if (!allowedRoles.has(s.role)) {
        throw new Error(`${ERR_PREFIX}${sp}/role「${s.role}」不在 ${map.matchSize} 可用角色内`);
      }
      if ((s.classification === 'forward' && s.axialProjectionTiles <= 0) || (s.classification === 'back' && s.axialProjectionTiles >= 0)) {
        throw new Error(`${ERR_PREFIX}${sp} classification 与 axialProjectionTiles 符号冲突`);
      }
      if (
        s.centroid !== undefined &&
        (!Number.isFinite(s.centroid.x) ||
          !Number.isFinite(s.centroid.y) ||
          s.centroid.x < 0 ||
          s.centroid.x > widthTiles ||
          s.centroid.y < 0 ||
          s.centroid.y > heightTiles)
      ) {
        throw new Error(`${ERR_PREFIX}${sp}/centroid 超出图幅 [0, ${widthTiles}] × [0, ${heightTiles}]`);
      }
      const rawSample = s as unknown as Record<string, unknown>;
      for (const wallKey of FORBIDDEN_OPEN_GOLD_WALL_KEYS) {
        if (rawSample[wallKey] !== undefined) {
          throw new Error(`${ERR_PREFIX}${sp} 无预置围墙图样本严禁携带围墙距离字段 ${wallKey}`);
        }
      }
    }
    return;
  }
  if (group.matchIds !== undefined || group.wallThicknessTiles <= 0 || !group.matchId) {
    throw new Error(`${ERR_PREFIX}${path} 须保持 unknown 且墙厚为正`);
  }
  const seenSlots = new Set<string>();
  for (let si = 0; si < group.samples.length; si++) {
    const s = group.samples[si]!;
    const sp = `${path}/samples/${si}`;
    if (seenSlots.has(s.slot)) {
      throw new Error(`${ERR_PREFIX}${sp}/slot 重复「${s.slot}」`);
    }
    seenSlots.add(s.slot);
    if (s.slot === s.referenceOpponentSlot) {
      throw new Error(`${ERR_PREFIX}${sp} slot 与 referenceOpponentSlot 不能相同`);
    }
    if (!allowedRoles.has(s.role)) {
      throw new Error(`${ERR_PREFIX}${sp}/role「${s.role}」不在 ${map.matchSize} 可用角色内`);
    }
    if ((s.classification === 'forward' && s.axialProjectionTiles <= 0) || (s.classification === 'back' && s.axialProjectionTiles >= 0)) {
      throw new Error(`${ERR_PREFIX}${sp} classification 与 axialProjectionTiles 符号冲突`);
    }
    if (
      !s.centroid ||
      !Number.isFinite(s.centroid.x) ||
      !Number.isFinite(s.centroid.y) ||
      s.centroid.x < 0 ||
      s.centroid.x > widthTiles ||
      s.centroid.y < 0 ||
      s.centroid.y > heightTiles
    ) {
      throw new Error(`${ERR_PREFIX}${sp}/centroid 缺失或超出图幅 [0, ${widthTiles}] × [0, ${heightTiles}]`);
    }
    if (
      Math.abs(s.nearestOwnWallOrGateAcrossTiles - (s.nearestOwnWallOrGateTiles + group.wallThicknessTiles)) > SUM_EPS ||
      Math.abs(s.enemyFacingGateWallAcrossTiles - (s.enemyFacingGateWallTiles + group.wallThicknessTiles)) > SUM_EPS
    ) {
      throw new Error(`${ERR_PREFIX}${sp} 隔墙距离须严格等于墙内距加墙厚`);
    }
  }
}

function assertMapModelsShape(value: unknown): MapModelsData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${ERR_PREFIX}顶层结构无效`);
  }
  const v = value as { meta?: { schemaVersion?: unknown }; maps?: unknown };
  if (!v.meta || typeof v.meta !== 'object' || v.meta.schemaVersion !== 2 || !Array.isArray(v.maps)) {
    throw new Error(`${ERR_PREFIX}顶层结构或 schemaVersion 无效`);
  }
  return value as MapModelsData;
}

export function parseMapModelsData(value: unknown): MapModelsData {
  const data = assertMapModelsShape(value);
  const seenCompositeKeys = new Set<string>();
  for (let i = 0; i < data.maps.length; i++) {
    const map = data.maps[i]!;
    const mapPath = `/maps/${i}`;
    const compositeKey = `${map.mapId}:${map.matchSize}`;
    if (seenCompositeKeys.has(compositeKey)) {
      throw new Error(`${ERR_PREFIX}${mapPath} 复合主键重复「${compositeKey}」`);
    }
    seenCompositeKeys.add(compositeKey);
    assertRankedSizeConsistency(map, mapPath);
    const isNomadLayout = (map.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
    assertDistanceMetric(map.topology.backForestCutDepthTiles, `${mapPath}/topology/backForestCutDepthTiles`, map.mapId);
    for (const [key, metric] of Object.entries(map.distances) as [string, DistanceMetric | undefined][]) {
      if (!metric) continue;
      assertDistanceMetric(metric, `${mapPath}/distances/${key}`, map.mapId);
      if (
        map.topology.enclosedKind === 'open' &&
        metric.status === 'known' &&
        metric.measurementBasis === 'straight_line_lower_bound' &&
        metric.samples &&
        !metric.samples.isMultiSeedCalibrated &&
        metric.samples.quantiles === undefined &&
        metric.samples.directions.length > 0
      ) {
        if (metric.samples.sampleMatchCount !== metric.samples.matchIds.length) {
          throw new Error(`${ERR_PREFIX}${mapPath}/distances/${key}/samples/sampleMatchCount 须显式标注并等于 matchIds.length`);
        }
        const expected = computeReplayMetricRange(metric.samples.directions.map((d) => d.tiles));
        for (const tier of ['min', 'typical', 'max'] as const) {
          if (Math.abs(metric.range[tier] - expected[tier]) > SUM_EPS) {
            throw new Error(`${ERR_PREFIX}${mapPath}/distances/${key}/range.${tier} 与样本确定性推导值 ${expected[tier]} 不一致`);
          }
        }
      }
    }
    const { tcToOwnGateTiles, ownGateToEnemyGateTiles, ownTcToEnemyWallTiles } = map.distances;
    if (
      tcToOwnGateTiles.status === 'known' &&
      ownGateToEnemyGateTiles.status === 'known' &&
      ownTcToEnemyWallTiles.status === 'known' &&
      ownTcToEnemyWallTiles.samples === undefined
    ) {
      for (const tier of ['min', 'typical', 'max'] as const) {
        const expected = tcToOwnGateTiles.range[tier] + ownGateToEnemyGateTiles.range[tier];
        if (Math.abs(ownTcToEnemyWallTiles.range[tier] - expected) > SUM_EPS) {
          throw new Error(`${ERR_PREFIX}${mapPath}/distances/ownTcToEnemyWallTiles.${tier} 须等于 tcToOwnGateTiles + ownGateToEnemyGateTiles`);
        }
      }
    }
    if (map.roleSiteDistances) {
      assertRoleSiteDistances(map, map.roleSiteDistances, `${mapPath}/roleSiteDistances`);
    }
    if (map.spatialRoutes) {
      assertSpatialRoutes(map, map.spatialRoutes, `${mapPath}/spatialRoutes`);
    }
    if (map.backGoldReference) {
      assertBackGoldReference(map.backGoldReference, `${mapPath}/backGoldReference`);
    }
    if (map.goldPositionSamples) {
      assertGoldPositionSamples(map, map.goldPositionSamples, `${mapPath}/goldPositionSamples`);
    }
    assertMapProfiles(map, mapPath);
    const nf = map.zones.inside.naturalFood;
    assertMonotonicRange(nf.sheep.count, `${mapPath}/zones/inside/naturalFood/sheep/count`);
    assertMonotonicRange(nf.boar.count, `${mapPath}/zones/inside/naturalFood/boar/count`);
    assertMonotonicRange(nf.berries.count, `${mapPath}/zones/inside/naturalFood/berries/count`);
    assertMonotonicRange(nf.deer.count, `${mapPath}/zones/inside/naturalFood/deer/count`);
    if (nf.herdPresets) {
      assertHerdPresets(nf.herdPresets, nf.defaultHerd, `${mapPath}/zones/inside/naturalFood/herdPresets`);
    }
    const specs = [
      ['inside/gold', map.zones.inside.gold],
      ['inside/stone', map.zones.inside.stone],
      ['outsideNear/gold', map.zones.outsideNear.gold],
      ['outsideNear/stone', map.zones.outsideNear.stone],
    ] as const;
    for (const [label, spec] of specs) {
      if (!isNomadLayout && spec.clusters.length === 0) {
        throw new Error(`${ERR_PREFIX}${mapPath}/zones/${label}/clusters 非 scattered_nomad 地图不能为空`);
      }
      for (let ci = 0; ci < spec.clusters.length; ci++) {
        assertMonotonicRange(spec.clusters[ci]!.requestedRadiusFromPlayer, `${mapPath}/zones/${label}/clusters/${ci}/requestedRadiusFromPlayer`);
      }
    }
  }
  return data;
}

export const MAP_MODELS_DATA: MapModelsData = parseMapModelsData(raw);
export const MAP_MODELS_ALL: readonly MapPhysicalModel[] = Object.freeze([...MAP_MODELS_DATA.maps]);

/** 仅包含 matchSize === '1v1'，确保全部既有 1v1 消费者与开局流程零回归 */
export const MAP_MODELS: readonly MapPhysicalModel[] = Object.freeze(MAP_MODELS_ALL.filter((model) => model.matchSize === '1v1'));

/** 仅索引 matchSize === '1v1' */
export const MAP_MODEL_BY_ID: Readonly<Record<string, MapPhysicalModel>> = Object.freeze(Object.fromEntries(MAP_MODELS.map((model) => [model.mapId, model])));

const MAP_MODEL_BY_COMPOSITE_KEY: ReadonlyMap<string, MapPhysicalModel> = new Map(MAP_MODELS_ALL.map((model) => [`${model.mapId}:${model.matchSize}`, model]));

const MAP_MODELS_BY_MAP_ID: ReadonlyMap<string, readonly MapPhysicalModel[]> = (() => {
  const grouped = new Map<string, MapPhysicalModel[]>();
  for (const model of MAP_MODELS_ALL) {
    const list = grouped.get(model.mapId);
    if (list) list.push(model);
    else grouped.set(model.mapId, [model]);
  }
  const out = new Map<string, readonly MapPhysicalModel[]>();
  for (const [mapId, list] of grouped) {
    list.sort((a, b) => MAP_MATCH_SIZES.indexOf(a.matchSize) - MAP_MATCH_SIZES.indexOf(b.matchSize));
    out.set(mapId, Object.freeze(list));
  }
  return out;
})();

const MAP_SIZES_BY_MAP_ID: ReadonlyMap<string, readonly MapMatchSize[]> = new Map(
  [...MAP_MODELS_BY_MAP_ID.entries()].map(([mapId, list]) => [mapId, Object.freeze(list.map((m) => m.matchSize))]),
);

export function getMapPhysicalModel(mapId: string, matchSize: MapMatchSize = '1v1'): MapPhysicalModel | undefined {
  if (!isMapMatchSize(matchSize)) return undefined;
  return MAP_MODEL_BY_COMPOSITE_KEY.get(`${mapId}:${matchSize}`);
}

export function getMapAvailableMatchSizes(mapId: string): readonly MapMatchSize[] {
  return MAP_SIZES_BY_MAP_ID.get(mapId) ?? EMPTY_SIZES;
}

export function hasMultiSizeMapModels(mapId: string): boolean {
  return getMapAvailableMatchSizes(mapId).length > 1;
}

export function getMapModelsForMap(mapId: string): readonly MapPhysicalModel[] {
  return MAP_MODELS_BY_MAP_ID.get(mapId) ?? EMPTY_MODELS;
}

// Node/Vitest 同步导入 src/data/mapModels.ts 时自动登记同步回退查询（issue 2624）。
registerMapModelSyncLookup(getMapPhysicalModel);
