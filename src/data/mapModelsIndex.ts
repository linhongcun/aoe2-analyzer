/**
 * < 2.5 KiB 紧凑静态地图物理索引（零完整 mapModels.json，issue 2624）。
 * 覆盖 16 档可用规模、5 值 EnclosedKind、40 主路线字典、校准状态、局数、角色、水体、牲畜、TC 数与游牧网格边长。
 */
import rawIndex from 'virtual:map-models-index';
import type { EnclosedKind, MapMatchSize, MapPlayerRole, MapReplayManifestEntry, MapSpatialRouteId } from '../domain/mapModelTypes';

export type MapReplayLeaderboard = MapReplayManifestEntry['leaderboard'];

const MATCH_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const ENCLOSED_KINDS: readonly EnclosedKind[] = ['open', 'mixed_wall_forest', 'full_wall', 'forest_choke', 'water_separated'];
const CAL_STATES = ['rms_only', 'small_sample', 'calibrated'] as const;
const ROLES: readonly MapPlayerRole[] = ['solo', 'flank', 'pocket'];
const ROLE_BITS: Readonly<Record<MapPlayerRole, number>> = { solo: 1, flank: 2, pocket: 4 };
const LB_LIST: readonly MapReplayLeaderboard[] = ['rm_1v1', 'rm_team', 'unranked'];
const LB_BITS: Readonly<Record<MapReplayLeaderboard, number>> = { rm_1v1: 1, rm_team: 2, unranked: 4 };

export type MapIndexCalibrationState = (typeof CAL_STATES)[number];

export interface MapIndexSizeSummary {
  readonly mapId: string;
  readonly matchSize: MapMatchSize;
  readonly enclosedKind: EnclosedKind;
  readonly isScatteredNomad: boolean;
  readonly hasWater: boolean;
  readonly hasHerdChoice: boolean;
  readonly townCenterCount: number;
  readonly scriptFile: string;
  readonly dataBuild: number;
  readonly state: MapIndexCalibrationState;
  readonly isMultiSeedCalibrated: boolean;
  readonly sampleMatchCount: number;
  readonly hasWalkableMetrics: boolean;
  readonly availableRoles: readonly MapPlayerRole[];
  readonly defaultRole: MapPlayerRole;
  readonly primaryRoutesByRole: Readonly<Partial<Record<MapPlayerRole, readonly MapSpatialRouteId[]>>>;
  readonly secondaryGoldRange: { readonly min: number; readonly typical: number; readonly max: number } | null;
  readonly homePondPresence: { readonly count: number; readonly total: number } | null;
  readonly actualGridDimensionTiles: number | null;
  readonly leaderboardSources: readonly MapReplayLeaderboard[] | null;
  readonly revealMapBreakdown: { readonly normalMatchCount: number; readonly exploredMatchCount: number } | null;
}

const EMPTY_SIZES: readonly MapMatchSize[] = Object.freeze([]);

const ALL_MAP_IDS: readonly string[] = Object.freeze(Object.keys(rawIndex.m));
const MODELED_BUILD_MAP_IDS_LIST: readonly string[] = Object.freeze(
  ALL_MAP_IDS.filter((id) => {
    const entry = rawIndex.m[id];
    return Boolean(entry && entry[1] === 0 && entry[4] > 0 && (id === 'arena' || id === 'arabia'));
  }),
);

const BY_COMPOSITE = new Map<string, MapIndexSizeSummary>();
const SIZES_BY_MAP = new Map<string, readonly MapMatchSize[]>();

for (const mapId of ALL_MAP_IDS) {
  const entry = rawIndex.m[mapId]!;
  const [ekIdx, isNomadNum, hasWaterNum, hasHerdNum, townCenterCount, scriptFile, sizeTuples] = entry;
  const enclosedKind = ENCLOSED_KINDS[ekIdx] ?? 'open';
  const sizes: MapMatchSize[] = [];
  for (let i = 0; i < MATCH_SIZES.length; i++) {
    const tuple = sizeTuples[i];
    if (!tuple) continue;
    const matchSize = MATCH_SIZES[i]!;
    sizes.push(matchSize);
    const [calCode, sampleMatchCount, rolesMask, defRoleIdx, routesRaw, secRaw, extra] = tuple;
    const state = CAL_STATES[calCode] ?? 'rms_only';
    const availableRoles = Object.freeze(ROLES.filter((role) => (rolesMask & ROLE_BITS[role]) !== 0));
    const defaultRole = ROLES[defRoleIdx] ?? availableRoles[0] ?? 'solo';
    const routesByRole: Partial<Record<MapPlayerRole, readonly MapSpatialRouteId[]>> = {};
    for (const [riStr, indices] of Object.entries(routesRaw)) {
      const role = ROLES[Number(riStr)];
      if (role) routesByRole[role] = Object.freeze(indices.map((idx) => rawIndex.r[idx]! as MapSpatialRouteId));
    }
    const secRange = Array.isArray(secRaw) ? Object.freeze({ min: secRaw[0], typical: secRaw[1], max: secRaw[2] }) : null;
    const homePondPresence = extra?.p ? Object.freeze({ count: extra.p[0], total: extra.p[1] }) : null;
    const rawLb = extra?.l;
    const leaderboardSources: readonly MapReplayLeaderboard[] | null =
      rawLb === undefined
        ? Object.freeze([matchSize === '1v1' ? 'rm_1v1' : 'rm_team'])
        : rawLb > 0 && (rawLb & ~7) === 0
          ? Object.freeze(LB_LIST.filter((lb) => (rawLb & LB_BITS[lb]) !== 0))
          : null;
    const revealMapBreakdown =
      extra?.v && Number.isInteger(extra.v[0]) && extra.v[0] >= 0 && Number.isInteger(extra.v[1]) && extra.v[1] >= 0
        ? Object.freeze({ normalMatchCount: extra.v[0], exploredMatchCount: extra.v[1] })
        : null;
    BY_COMPOSITE.set(
      `${mapId}:${matchSize}`,
      Object.freeze({
        mapId,
        matchSize,
        enclosedKind,
        isScatteredNomad: isNomadNum === 1,
        hasWater: hasWaterNum === 1,
        hasHerdChoice: hasHerdNum === 1,
        townCenterCount,
        scriptFile,
        dataBuild: extra?.b ?? rawIndex.b,
        state,
        isMultiSeedCalibrated: state === 'calibrated',
        sampleMatchCount,
        hasWalkableMetrics: Boolean(extra?.w),
        availableRoles,
        defaultRole,
        primaryRoutesByRole: Object.freeze(routesByRole),
        secondaryGoldRange: secRange,
        homePondPresence,
        actualGridDimensionTiles: extra?.g ?? null,
        leaderboardSources,
        revealMapBreakdown,
      }),
    );
  }
  SIZES_BY_MAP.set(mapId, Object.freeze(sizes));
}

export const MAP_MODEL_INDEX_IDS: readonly string[] = ALL_MAP_IDS;
export const MODELED_BUILD_MAP_IDS: readonly string[] = MODELED_BUILD_MAP_IDS_LIST;
export const MAP_MODELS_INDEX_RAW = rawIndex;

export function getMapModelIndex(mapId: string, matchSize: MapMatchSize = '1v1'): MapIndexSizeSummary | undefined {
  return BY_COMPOSITE.get(`${mapId}:${matchSize}`);
}

export function hasMapModel(mapId: string, matchSize: MapMatchSize = '1v1'): boolean {
  return BY_COMPOSITE.has(`${mapId}:${matchSize}`);
}

export function getIndexedMapAvailableSizes(mapId: string): readonly MapMatchSize[] {
  return SIZES_BY_MAP.get(mapId) ?? EMPTY_SIZES;
}

export function hasIndexedMultiSizeMapModels(mapId: string): boolean {
  return getIndexedMapAvailableSizes(mapId).length > 1;
}
