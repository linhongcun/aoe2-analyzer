/**
 * 1v1 地图物理模型的唯一类型化数据入口（Issue 1866 / Issue 1908）。
 * 仅 import type 纯类型模块，保持 100% CORE-free 与零 ECO 静态可达，供下游零成本查询已建模地图。
 */
import raw from '../../data/game/mapModels.json';
import validateMapModels from '../content/schema/compiled/map-models.mjs';
import type {
  CountRange,
  DistanceMetric,
  MapBackGoldReference,
  MapHerdPreset,
  MapModelsData,
  MapPhysicalModel,
  TileRange,
} from '../domain/mapModelTypes';
import { readValidatedJson } from './validatedJson';

const SUM_EPS = 1e-9;
const HERD_AMOUNT_REFS = new Set(['eco.animals.sheep.food', 'eco.civSupply.gurjaraMill.livestock.cow.food']);

function assertMonotonicRange(range: TileRange | CountRange, path: string, positiveMin = false): void {
  const { min, typical, max } = range;
  if (!Number.isFinite(min) || !Number.isFinite(typical) || !Number.isFinite(max)) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${path} 含非法数值`);
  }
  if ((positiveMin ? min <= 0 : min < 0) || min > typical || typical > max) {
    throw new Error(
      `数据校验失败（1v1 地图物理模型）：${path} 区间须满足 ${positiveMin ? '0 <' : '0 <='} min <= typical <= max`,
    );
  }
}

function assertDistanceMetric(metric: DistanceMetric, path: string): void {
  if (metric.status === 'known') {
    assertMonotonicRange(metric.range, `${path}.range`);
    if (metric.samples) {
      for (let i = 0; i < metric.samples.directions.length; i++) {
        const tiles = metric.samples.directions[i]!.tiles;
        if (!Number.isFinite(tiles) || tiles <= 0) {
          throw new Error(`数据校验失败（1v1 地图物理模型）：${path}.samples.directions[${i}].tiles 须为正有限数`);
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
      throw new Error(`数据校验失败（1v1 地图物理模型）：${basePath}[${i}].id 重复「${preset.id}」`);
    }
    seen.add(preset.id);
    assertMonotonicRange(preset.count, `${basePath}[${i}].count`, true);
    if (!HERD_AMOUNT_REFS.has(preset.amountRef)) {
      throw new Error(`数据校验失败（1v1 地图物理模型）：${basePath}[${i}].amountRef 非法「${preset.amountRef}」`);
    }
  }
  if (!seen.has('sheep')) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${basePath} 必须包含默认预设 sheep`);
  }
  if (defaultHerd !== undefined && !seen.has(defaultHerd)) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${basePath} 缺少 defaultHerd「${defaultHerd}」`);
  }
}

function assertBackGoldReference(ref: MapBackGoldReference, path: string): void {
  if (ref.status !== 'unknown' || ref.range !== null || !Number.isFinite(ref.wallThicknessTiles) || ref.wallThicknessTiles <= 0) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${path} 须保持 unknown 且墙厚为正`);
  }
  const s = ref.sample;
  if (
    Math.abs(s.nearestSideWallAcrossTiles - (s.nearestSideWallTiles + ref.wallThicknessTiles)) > SUM_EPS ||
    Math.abs(s.enemyFacingGateWallAcrossTiles - (s.enemyFacingGateWallTiles + ref.wallThicknessTiles)) > SUM_EPS
  ) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${path}.sample 隔墙距离须严格等于墙内距加墙厚`);
  }
}

export function parseMapModelsData(value: unknown): MapModelsData {
  const data = readValidatedJson(value, validateMapModels, '1v1 地图物理模型');
  const seenIds = new Set<string>();
  for (let i = 0; i < data.maps.length; i++) {
    const map = data.maps[i]!;
    if (seenIds.has(map.mapId)) {
      throw new Error(`数据校验失败（1v1 地图物理模型）：/maps/${i}/mapId 重复「${map.mapId}」`);
    }
    seenIds.add(map.mapId);
    assertDistanceMetric(map.topology.backForestCutDepthTiles, `/maps/${i}/topology/backForestCutDepthTiles`);
    for (const [key, metric] of Object.entries(map.distances)) {
      assertDistanceMetric(metric, `/maps/${i}/distances/${key}`);
    }
    const { tcToOwnGateTiles, ownGateToEnemyGateTiles, ownTcToEnemyWallTiles } = map.distances;
    if (tcToOwnGateTiles.status === 'known' && ownGateToEnemyGateTiles.status === 'known' && ownTcToEnemyWallTiles.status === 'known') {
      for (const tier of ['min', 'typical', 'max'] as const) {
        const expected = tcToOwnGateTiles.range[tier] + ownGateToEnemyGateTiles.range[tier];
        if (Math.abs(ownTcToEnemyWallTiles.range[tier] - expected) > SUM_EPS) {
          throw new Error(
            `数据校验失败（1v1 地图物理模型）：/maps/${i}/distances/ownTcToEnemyWallTiles.${tier} 须等于 tcToOwnGateTiles + ownGateToEnemyGateTiles`,
          );
        }
      }
    }
    if (map.backGoldReference) {
      assertBackGoldReference(map.backGoldReference, `/maps/${i}/backGoldReference`);
    }
    const nf = map.zones.inside.naturalFood;
    assertMonotonicRange(nf.sheep.count, `/maps/${i}/zones/inside/naturalFood/sheep/count`);
    assertMonotonicRange(nf.boar.count, `/maps/${i}/zones/inside/naturalFood/boar/count`);
    assertMonotonicRange(nf.berries.count, `/maps/${i}/zones/inside/naturalFood/berries/count`);
    assertMonotonicRange(nf.deer.count, `/maps/${i}/zones/inside/naturalFood/deer/count`);
    if (nf.herdPresets) {
      assertHerdPresets(nf.herdPresets, nf.defaultHerd, `/maps/${i}/zones/inside/naturalFood/herdPresets`);
    }
    const specs = [
      ['inside/gold', map.zones.inside.gold],
      ['inside/stone', map.zones.inside.stone],
      ['outsideNear/gold', map.zones.outsideNear.gold],
      ['outsideNear/stone', map.zones.outsideNear.stone],
    ] as const;
    for (const [label, spec] of specs) {
      for (let ci = 0; ci < spec.clusters.length; ci++) {
        assertMonotonicRange(spec.clusters[ci]!.requestedRadiusFromPlayer, `/maps/${i}/zones/${label}/clusters/${ci}/requestedRadiusFromPlayer`);
      }
    }
  }
  return data;
}

export const MAP_MODELS_DATA: MapModelsData = parseMapModelsData(raw);
export const MAP_MODELS: readonly MapPhysicalModel[] = MAP_MODELS_DATA.maps;
export const MAP_MODEL_BY_ID: Readonly<Record<string, MapPhysicalModel>> = Object.freeze(Object.fromEntries(MAP_MODELS.map((model) => [model.mapId, model])));

export function getMapPhysicalModel(mapId: string): MapPhysicalModel | undefined {
  return Object.hasOwn(MAP_MODEL_BY_ID, mapId) ? MAP_MODEL_BY_ID[mapId] : undefined;
}
