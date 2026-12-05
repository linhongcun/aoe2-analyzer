/**
 * 1v1 地图物理模型的唯一类型化数据入口（Issue 1866）。
 * 仅 import type 纯类型模块，保持 100% CORE-free，供下游零成本查询已建模地图。
 */
import raw from '../../data/game/mapModels.json';
import validateMapModels from '../content/schema/compiled/map-models.mjs';
import type { CountRange, DistanceMetric, MapModelsData, MapPhysicalModel, TileRange } from '../domain/mapModelTypes';
import { readValidatedJson } from './validatedJson';

function assertMonotonicRange(range: TileRange | CountRange, path: string): void {
  const { min, typical, max } = range;
  if (!Number.isFinite(min) || !Number.isFinite(typical) || !Number.isFinite(max)) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${path} 含非法数值`);
  }
  if (min < 0 || min > typical || typical > max) {
    throw new Error(`数据校验失败（1v1 地图物理模型）：${path} 区间须满足 0 <= min <= typical <= max`);
  }
}

function assertDistanceMetric(metric: DistanceMetric, path: string): void {
  if (metric.status === 'known') {
    assertMonotonicRange(metric.range, `${path}.range`);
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
    const nf = map.zones.inside.naturalFood;
    assertMonotonicRange(nf.sheep.count, `/maps/${i}/zones/inside/naturalFood/sheep/count`);
    assertMonotonicRange(nf.boar.count, `/maps/${i}/zones/inside/naturalFood/boar/count`);
    assertMonotonicRange(nf.berries.count, `/maps/${i}/zones/inside/naturalFood/berries/count`);
    assertMonotonicRange(nf.deer.count, `/maps/${i}/zones/inside/naturalFood/deer/count`);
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
