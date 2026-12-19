/** 排位默认多规模规格常量、类型守卫与确定性中位数推导（零运行时导入）。 */
import type { MapMatchSize, MapPlayerRole, MapRankedSizeSpec, TileRange } from './mapModelTypes';

export const MAP_MATCH_SIZES: readonly MapMatchSize[] = Object.freeze(['1v1', '2v2', '3v3', '4v4'] as const);

const spec = (
  matchSize: MapMatchSize, playerCount: 2 | 4 | 6 | 8, sizePreset: MapRankedSizeSpec['sizePreset'], sizePresetZh: string,
  dim: 120 | 168 | 200 | 220, playersPerTeam: 1 | 2 | 3 | 4, flanksPerTeam: 0 | 2, pocketsPerTeam: 0 | 1 | 2,
  availableRoles: readonly MapPlayerRole[], defaultRole: MapPlayerRole, mapScaleSideFactor: 1.2 | 1.68 | 2 | 2.2,
): MapRankedSizeSpec => Object.freeze({
  matchSize, playerCount, sizePreset, sizePresetZh, widthTiles: dim, heightTiles: dim, teamCount: 2,
  playersPerTeam, flanksPerTeam, pocketsPerTeam, availableRoles: Object.freeze(availableRoles), defaultRole, mapScaleSideFactor,
});

export const MAP_RANKED_SIZE_SPECS: Readonly<Record<MapMatchSize, MapRankedSizeSpec>> = Object.freeze({
  '1v1': spec('1v1', 2, 'tiny', '极小', 120, 1, 0, 0, ['solo'], 'solo', 1.2),
  '2v2': spec('2v2', 4, 'medium', '中', 168, 2, 2, 0, ['flank'], 'flank', 1.68),
  '3v3': spec('3v3', 6, 'normal', '普通', 200, 3, 2, 1, ['flank', 'pocket'], 'flank', 2),
  '4v4': spec('4v4', 8, 'large', '大', 220, 4, 2, 2, ['flank', 'pocket'], 'flank', 2.2),
});

export const isMapMatchSize = (v: unknown): v is MapMatchSize => v === '1v1' || v === '2v2' || v === '3v3' || v === '4v4';
export const isMapPlayerRole = (v: unknown): v is MapPlayerRole => v === 'solo' || v === 'flank' || v === 'pocket';

const MAP_DEFAULT_MATCH_SIZE_BY_ID: Readonly<Record<string, MapMatchSize>> = Object.freeze({ 'black-forest': '4v4' });

export function getDefaultMatchSizeForMap(mapId: string | null | undefined, availableSizes?: readonly MapMatchSize[]): MapMatchSize {
  const preferred: MapMatchSize = mapId && Object.hasOwn(MAP_DEFAULT_MATCH_SIZE_BY_ID, mapId) ? MAP_DEFAULT_MATCH_SIZE_BY_ID[mapId]! : '1v1';
  return availableSizes?.length ? (availableSizes.includes(preferred) ? preferred : availableSizes[0]!) : preferred;
}

/** 确定性百分格整数半入中位数推导：零 IEEE-754 .xx5 舍入漂移。 */
export function computeReplayMetricRange(tilesList: readonly number[]): TileRange {
  if (!tilesList.length) throw new Error('样本距离数组不能为空');
  const sorted = [...tilesList].sort((a, b) => a - b), n = sorted.length, centi = sorted.map((v) => Math.round(v * 100));
  const typicalCenti = n % 2 === 1 ? centi[(n - 1) / 2]! : Math.floor((centi[n / 2 - 1]! + centi[n / 2]! + 1) / 2);
  return { min: sorted[0]!, typical: typicalCenti / 100, max: sorted[n - 1]! };
}
