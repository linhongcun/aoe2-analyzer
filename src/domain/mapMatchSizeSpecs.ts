/**
 * 排位默认多规模规格常量、类型守卫与确定性中位数推导（Issue 1951）。
 * 零运行时导入，打破 src/data/mapModels.ts 与 src/domain/mapSpatial.ts 的潜在循环依赖。
 */
import type { MapMatchSize, MapPlayerRole, MapRankedSizeSpec, TileRange } from './mapModelTypes';

export const MAP_MATCH_SIZES: readonly MapMatchSize[] = Object.freeze(['1v1', '2v2', '3v3', '4v4'] as const);

export const MAP_RANKED_SIZE_SPECS: Readonly<Record<MapMatchSize, MapRankedSizeSpec>> = Object.freeze({
  '1v1': Object.freeze({
    matchSize: '1v1',
    playerCount: 2,
    sizePreset: 'tiny',
    sizePresetZh: '极小',
    widthTiles: 120,
    heightTiles: 120,
    teamCount: 2,
    playersPerTeam: 1,
    flanksPerTeam: 0,
    pocketsPerTeam: 0,
    availableRoles: Object.freeze(['solo'] as const),
    defaultRole: 'solo',
    mapScaleSideFactor: 1.2,
  }),
  '2v2': Object.freeze({
    matchSize: '2v2',
    playerCount: 4,
    sizePreset: 'medium',
    sizePresetZh: '中',
    widthTiles: 168,
    heightTiles: 168,
    teamCount: 2,
    playersPerTeam: 2,
    flanksPerTeam: 2,
    pocketsPerTeam: 0,
    availableRoles: Object.freeze(['flank'] as const),
    defaultRole: 'flank',
    mapScaleSideFactor: 1.68,
  }),
  '3v3': Object.freeze({
    matchSize: '3v3',
    playerCount: 6,
    sizePreset: 'normal',
    sizePresetZh: '普通',
    widthTiles: 200,
    heightTiles: 200,
    teamCount: 2,
    playersPerTeam: 3,
    flanksPerTeam: 2,
    pocketsPerTeam: 1,
    availableRoles: Object.freeze(['flank', 'pocket'] as const),
    defaultRole: 'flank',
    mapScaleSideFactor: 2,
  }),
  '4v4': Object.freeze({
    matchSize: '4v4',
    playerCount: 8,
    sizePreset: 'large',
    sizePresetZh: '大',
    widthTiles: 220,
    heightTiles: 220,
    teamCount: 2,
    playersPerTeam: 4,
    flanksPerTeam: 2,
    pocketsPerTeam: 2,
    availableRoles: Object.freeze(['flank', 'pocket'] as const),
    defaultRole: 'flank',
    mapScaleSideFactor: 2.2,
  }),
});

export function isMapMatchSize(value: unknown): value is MapMatchSize {
  return value === '1v1' || value === '2v2' || value === '3v3' || value === '4v4';
}

export function isMapPlayerRole(value: unknown): value is MapPlayerRole {
  return value === 'solo' || value === 'flank' || value === 'pocket';
}

const MAP_DEFAULT_MATCH_SIZE_BY_ID: Readonly<Record<string, MapMatchSize>> = Object.freeze({
  'black-forest': '4v4',
});

/** 地图级默认对局规模（黑森林默认 4v4 满校准团战标杆档，其余地图默认 1v1）。 */
export function getDefaultMatchSizeForMap(
  mapId: string | null | undefined,
  availableSizes?: readonly MapMatchSize[],
): MapMatchSize {
  const preferred: MapMatchSize =
    mapId && Object.hasOwn(MAP_DEFAULT_MATCH_SIZE_BY_ID, mapId) ? MAP_DEFAULT_MATCH_SIZE_BY_ID[mapId]! : '1v1';
  if (availableSizes && availableSizes.length > 0) {
    return availableSizes.includes(preferred) ? preferred : availableSizes[0]!;
  }
  return preferred;
}

/** 确定性百分格整数半入中位数推导：零 IEEE-754 .xx5 舍入漂移 */
export function computeReplayMetricRange(tilesList: readonly number[]): TileRange {
  if (tilesList.length === 0) throw new Error('样本距离数组不能为空');
  const sorted = [...tilesList].sort((a, b) => a - b);
  const n = sorted.length;
  const centi = sorted.map((v) => Math.round(v * 100));
  const typicalCenti = n % 2 === 1 ? centi[(n - 1) / 2]! : Math.floor((centi[n / 2 - 1]! + centi[n / 2]! + 1) / 2);
  return {
    min: sorted[0]!,
    typical: typicalCenti / 100,
    max: sorted[n - 1]!,
  };
}
