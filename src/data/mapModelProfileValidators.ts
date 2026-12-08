/**
 * 多局实测地图物理指标、分位伴随、角色采集距与六类 Profile 校验器（Issue 1994）。
 * 仅引入纯类型与零依赖常量，保持 100% CORE-free 与零 ECO 静态可达。
 */
import type {
  CountRange,
  DistanceMetric,
  DistanceQuantileSummary,
  MapChokepointProfile,
  MapElevationProfile,
  MapEnclosureProfile,
  MapGoldExposureSectorCounts,
  MapGoldExposureStats,
  MapMainGoldElevationContrast,
  MapNomadProfile,
  MapOpennessProfile,
  MapPhysicalModel,
  MapPlayerRole,
  MapRatioSummary,
  MapRoleSiteDistances,
  Provenance,
  TileRange,
} from '../domain/mapModelTypes';

export const SUM_EPS = 1e-9;
export const MULTI_SEED_MIN_MATCHES = 30;
export const MAP_MODEL_ERR_PREFIX = '数据校验失败（地图物理模型）：';
const RATIO_EPS = 0.005;

export function assertMonotonicRange(range: TileRange | CountRange, path: string, positiveMin = false): void {
  const { min, typical, max } = range;
  if (!Number.isFinite(min) || !Number.isFinite(typical) || !Number.isFinite(max)) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 含非法数值`);
  }
  if ((positiveMin ? min <= 0 : min < 0) || min > typical || typical > max) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 区间须满足 ${positiveMin ? '0 <' : '0 <='} min <= typical <= max`);
  }
}

function assertQuantileSummary(q: DistanceQuantileSummary, path: string, opts?: { readonly allowNegative?: boolean; readonly maxUpper?: number }): void {
  const { min, p10, p50, p90, max } = q;
  if (![min, p10, p50, p90, max].every(Number.isFinite)) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 分位含非法数值`);
  if (!opts?.allowNegative && min < 0) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.min 不可为负`);
  if (min > p10 + SUM_EPS || p10 > p50 + SUM_EPS || p50 > p90 + SUM_EPS || p90 > max + SUM_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 分位须满足 min <= p10 <= p50 <= p90 <= max`);
  }
  if (opts?.maxUpper !== undefined && max > opts.maxUpper + SUM_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.max 超出上限 ${opts.maxUpper}`);
  }
}

function assertQuantileMap<T extends object>(obj: T, keys: readonly (keyof T & string)[], base: string, optional = false): void {
  for (const k of keys) {
    const q = obj[k] as DistanceQuantileSummary | undefined;
    if (q !== undefined) assertQuantileSummary(q, `${base}/${k}`);
    else if (!optional) throw new Error(`${MAP_MODEL_ERR_PREFIX}${base}/${k} 缺失`);
  }
}

function assertDetourRatio(q: DistanceQuantileSummary, path: string): void {
  assertQuantileSummary(q, path);
  if (q.min < 1 - SUM_EPS) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.min 绕行倍率不可小于 1`);
}

function assertRatioSummary(r: MapRatioSummary, path: string): void {
  if (!Number.isInteger(r.count) || !Number.isInteger(r.total) || r.count < 0 || r.total < 1 || r.count > r.total) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 计数须满足 0 <= count <= total 且 total >= 1`);
  }
  if (!Number.isFinite(r.ratio) || r.ratio < 0 || r.ratio > 1 || Math.abs(r.ratio - r.count / r.total) > RATIO_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.ratio 与 count / total 失配`);
  }
}

function assertRatioMap<T extends object>(obj: T, keys: readonly (keyof T & string)[], base: string): void {
  for (const k of keys) {
    const r = obj[k] as MapRatioSummary | undefined;
    if (r) assertRatioSummary(r, `${base}/${k}`);
  }
}

function assertSectorCountsAndRatios(counts: MapGoldExposureSectorCounts, ratios: MapGoldExposureSectorCounts | null, total: number, path: string): void {
  if (![counts.forward, counts.side, counts.back].every((n) => Number.isInteger(n) && n >= 0) || counts.forward + counts.side + counts.back !== total) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/sectorCounts 须为非负整数且求和等于 ${total}`);
  }
  if (ratios) {
    for (const k of ['forward', 'side', 'back'] as const) {
      if (!Number.isFinite(ratios[k]) || ratios[k] < 0 || ratios[k] > 1 || Math.abs(ratios[k] - counts[k] / total) > RATIO_EPS) {
        throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/sectorRatios.${k} 与计数比例失配`);
      }
    }
  }
}

function assertElevationContrast(c: MapMainGoldElevationContrast, path: string): void {
  if (
    !Number.isInteger(c.totalSpawns) ||
    c.totalSpawns < 1 ||
    ![c.higherCount, c.flatCount, c.lowerCount].every((n) => Number.isInteger(n) && n >= 0) ||
    c.higherCount + c.flatCount + c.lowerCount !== c.totalSpawns
  ) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 高差三分类计数求和须等于 totalSpawns`);
  }
  for (const [ratio, count, label] of [
    [c.higherRatio, c.higherCount, 'higherRatio'],
    [c.flatRatio, c.flatCount, 'flatRatio'],
    [c.lowerRatio, c.lowerCount, 'lowerRatio'],
  ] as const) {
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1 || Math.abs(ratio - count / c.totalSpawns) > RATIO_EPS) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.${label} 与计数比例失配`);
    }
  }
}

function assertRangeAgainstQuantiles(range: TileRange, q: DistanceQuantileSummary, isCalibrated: boolean, path: string): void {
  assertQuantileSummary(q, `${path}.quantiles`);
  if (range.min < q.min - SUM_EPS || range.max > q.max + SUM_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.range 须落在 quantiles.[min, max] 内`);
  }
  if (isCalibrated && (Math.abs(range.min - q.p10) > SUM_EPS || Math.abs(range.typical - q.p50) > SUM_EPS || Math.abs(range.max - q.p90) > SUM_EPS)) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.range 在多种子校准下须精确对齐 quantiles.{p10, p50, p90}`);
  }
}

export function assertDistanceMetric(metric: DistanceMetric, path: string, expectedMapId?: string): void {
  if (metric.status !== 'known') return;
  assertMonotonicRange(metric.range, `${path}.range`);
  if (metric.detourRatio) assertDetourRatio(metric.detourRatio, `${path}.detourRatio`);
  const samples = metric.samples;
  let effectiveMatchCount = 0;
  let isCalibrated = false;
  if (samples) {
    for (let i = 0; i < samples.directions.length; i++) {
      const tiles = samples.directions[i]!.tiles;
      if (!Number.isFinite(tiles) || tiles <= 0) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples.directions[${i}].tiles 须为正有限数`);
    }
    if (samples.directions.length === 0 && (samples.quantiles === undefined || samples.observedCount === undefined)) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples 当 directions 为空时必须提供 quantiles 与 observedCount`);
    }
    if (samples.manifestMapId !== undefined) {
      if (expectedMapId !== undefined && samples.manifestMapId !== expectedMapId) {
        throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples.manifestMapId 须匹配当前地图 ${expectedMapId}`);
      }
      if (samples.matchIds.length === 0 && (samples.sampleMatchCount === undefined || samples.sampleMatchCount < 1)) {
        throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples 使用 manifestMapId 且 matchIds 为空时必须提供 sampleMatchCount >= 1`);
      }
      if (samples.sampleMatchCount !== undefined && samples.sampleMatchCount < samples.matchIds.length) {
        throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples.sampleMatchCount 不可小于 matchIds.length`);
      }
    } else {
      if (samples.matchIds.length === 0) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples 未指定 manifestMapId 时 matchIds 不能为空`);
      if (samples.sampleMatchCount !== undefined && samples.sampleMatchCount !== samples.matchIds.length) {
        throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples.sampleMatchCount 须等于 matchIds.length`);
      }
    }
    effectiveMatchCount = samples.sampleMatchCount ?? samples.matchIds.length;
    isCalibrated = samples.isMultiSeedCalibrated === true;
    if (isCalibrated && effectiveMatchCount < MULTI_SEED_MIN_MATCHES) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples 未满 ${MULTI_SEED_MIN_MATCHES} 局不可标为多种子校准`);
    }
    if (samples.observedCount !== undefined && (!Number.isInteger(samples.observedCount) || samples.observedCount < effectiveMatchCount)) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.samples.observedCount 须为整数且不小于有效局数 ${effectiveMatchCount}`);
    }
    if (samples.quantiles !== undefined) assertRangeAgainstQuantiles(metric.range, samples.quantiles, isCalibrated, `${path}.samples`);
  }
  if (metric.provenance.kind === 'seed_measured' && (!isCalibrated || effectiveMatchCount < MULTI_SEED_MIN_MATCHES)) {
    throw new Error(
      `${MAP_MODEL_ERR_PREFIX}${path}.provenance.kind 为 seed_measured 时须满足 isMultiSeedCalibrated === true 且满 ${MULTI_SEED_MIN_MATCHES} 局`,
    );
  }
  if (metric.walkableCompanion) {
    const wc = metric.walkableCompanion;
    if (wc.algorithm !== 'weighted_8dir_no_squeeze')
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.walkableCompanion.algorithm 必须为 weighted_8dir_no_squeeze`);
    assertMonotonicRange(wc.range, `${path}.walkableCompanion.range`);
    if (wc.quantiles) assertRangeAgainstQuantiles(wc.range, wc.quantiles, isCalibrated, `${path}.walkableCompanion`);
    if (wc.detourRatio) assertDetourRatio(wc.detourRatio, `${path}.walkableCompanion.detourRatio`);
    if (wc.provenance.kind === 'seed_measured' && (!isCalibrated || effectiveMatchCount < MULTI_SEED_MIN_MATCHES)) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.walkableCompanion.provenance.kind 为 seed_measured 时宿主须满 ${MULTI_SEED_MIN_MATCHES} 局多种子校准`);
    }
  }
}

export function assertRoleSiteDistances(map: MapPhysicalModel, roleSiteDistances: MapRoleSiteDistances, basePath: string): void {
  const allowedRoles = new Set<string>(map.teamLayout.availableRoles);
  for (const [role, slice] of Object.entries(roleSiteDistances)) {
    if (!slice) continue;
    if (!allowedRoles.has(role)) throw new Error(`${MAP_MODEL_ERR_PREFIX}${basePath}/${role} 不在 ${map.matchSize} 可用角色内`);
    for (const [key, metric] of Object.entries(slice)) {
      if (metric) assertDistanceMetric(metric, `${basePath}/${role}/${key}`, map.mapId);
    }
  }
}

function assertProfileHeader(
  profile: { readonly sampleMatchCount: number; readonly observedCount: number; readonly isMultiSeedCalibrated: boolean; readonly provenance: Provenance },
  path: string,
): void {
  if (!Number.isInteger(profile.sampleMatchCount) || profile.sampleMatchCount < 1)
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.sampleMatchCount 须为正整数`);
  if (!Number.isInteger(profile.observedCount) || profile.observedCount < profile.sampleMatchCount) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.observedCount 须不小于 sampleMatchCount`);
  }
  if (profile.isMultiSeedCalibrated && profile.sampleMatchCount < MULTI_SEED_MIN_MATCHES) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 未满 ${MULTI_SEED_MIN_MATCHES} 局不可标为多种子校准`);
  }
  if (profile.provenance.kind === 'seed_measured' && (!profile.isMultiSeedCalibrated || profile.sampleMatchCount < MULTI_SEED_MIN_MATCHES)) {
    throw new Error(
      `${MAP_MODEL_ERR_PREFIX}${path}.provenance.kind 为 seed_measured 时须满足 isMultiSeedCalibrated === true 且满 ${MULTI_SEED_MIN_MATCHES} 局`,
    );
  }
}

function assertRoleSliceHeader(
  role: string,
  slice: { readonly sampleMatchCount: number; readonly observedCount: number },
  allowedRoles: ReadonlySet<MapPlayerRole>,
  path: string,
): void {
  if (!allowedRoles.has(role as MapPlayerRole)) throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 角色「${role}」不在当前地图可用角色内`);
  if (
    !Number.isInteger(slice.sampleMatchCount) ||
    slice.sampleMatchCount < 1 ||
    !Number.isInteger(slice.observedCount) ||
    slice.observedCount < slice.sampleMatchCount
  ) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 角色切片计数无效`);
  }
}

function assertGoldExposureStats(stats: MapGoldExposureStats, allowedRoles: ReadonlySet<MapPlayerRole>, path: string): void {
  assertProfileHeader(stats, path);
  if (stats.forwardCount + stats.backCount !== stats.totalSpawns || stats.totalSpawns < 1) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} forwardCount + backCount 须等于 totalSpawns`);
  }
  if (Math.abs(stats.forwardRatio - stats.forwardCount / stats.totalSpawns) > RATIO_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.forwardRatio 与计数比例失配`);
  }
  assertSectorCountsAndRatios(stats.sectorCounts, stats.sectorRatios, stats.totalSpawns, path);
  assertQuantileSummary(stats.axialProjectionQuantiles, `${path}/axialProjectionQuantiles`, { allowNegative: true });
  if (stats.dualForwardGoldRatio) assertRatioSummary(stats.dualForwardGoldRatio, `${path}/dualForwardGoldRatio`);
  if (stats.mainStoneExposure) {
    const ms = stats.mainStoneExposure;
    assertSectorCountsAndRatios(ms.sectorCounts, null, ms.totalSpawns, `${path}/mainStoneExposure`);
    if (Math.abs(ms.forwardRatio - ms.sectorCounts.forward / ms.totalSpawns) > RATIO_EPS) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/mainStoneExposure.forwardRatio 与计数比例失配`);
    }
  }
  for (const [role, slice] of Object.entries(stats.roleBreakdown ?? {})) {
    if (!slice) continue;
    const sp = `${path}/roleBreakdown/${role}`;
    assertRoleSliceHeader(role, slice, allowedRoles, sp);
    assertSectorCountsAndRatios(slice.sectorCounts, slice.sectorRatios, slice.observedCount, sp);
    assertQuantileSummary(slice.axialProjectionQuantiles, `${sp}/axialProjectionQuantiles`, { allowNegative: true });
    if (slice.awayFromCenterBackRatio) assertRatioSummary(slice.awayFromCenterBackRatio, `${sp}/awayFromCenterBackRatio`);
  }
}

function assertElevationProfile(prof: MapElevationProfile, allowedRoles: ReadonlySet<MapPlayerRole>, path: string): void {
  assertProfileHeader(prof, path);
  assertQuantileSummary(prof.base15TileSlopeRatio, `${path}/base15TileSlopeRatio`, { maxUpper: 1 });
  assertElevationContrast(prof.mainGoldElevationContrast, `${path}/mainGoldElevationContrast`);
  assertQuantileMap(prof, ['tcLocalMaxDeficitTiles', 'midfieldMaxElevationRange'], path);
  for (const [role, slice] of Object.entries(prof.roleBreakdown ?? {})) {
    if (!slice) continue;
    const sp = `${path}/roleBreakdown/${role}`;
    assertRoleSliceHeader(role, slice, allowedRoles, sp);
    assertQuantileSummary(slice.base15TileSlopeRatio, `${sp}/base15TileSlopeRatio`, { maxUpper: 1 });
    assertElevationContrast(slice.mainGoldElevationContrast, `${sp}/mainGoldElevationContrast`);
    assertQuantileSummary(slice.tcLocalMaxDeficitTiles, `${sp}/tcLocalMaxDeficitTiles`);
  }
}

function assertEnclosureCore(p: Omit<MapEnclosureProfile, 'isMultiSeedCalibrated' | 'provenance' | 'roleBreakdown' | 'relicSplit1v1'>, base: string): void {
  assertQuantileMap(
    p,
    [
      'frontMainGoldNearestWallExt',
      'nonFrontMainGoldNearestWallExt',
      'frontMainGoldEnemyGateWallExt',
      'mainStoneNearestWallExt',
      'insideWoodlineCount',
      'insideTreeTiles',
    ],
    base,
  );
  assertQuantileMap(p, ['nonFrontMainGoldEnemyGateWallExt'], base, true);
  assertRatioMap(
    p,
    ['frontGoldWithin8Ratio', 'frontGoldWithin10Ratio', 'mainGoldSpilloverRatio', 'secondaryGoldSpilloverRatio', 'mainStoneSpilloverRatio'],
    base,
  );
  if (p.frontGoldWithin8Ratio.ratio > p.frontGoldWithin10Ratio.ratio + RATIO_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${base} frontGoldWithin8Ratio 不可大于 frontGoldWithin10Ratio`);
  }
}

function assertEnclosureProfile(prof: MapEnclosureProfile, allowedRoles: ReadonlySet<MapPlayerRole>, path: string): void {
  assertProfileHeader(prof, path);
  assertEnclosureCore(prof, path);
  assertQuantileMap(
    prof,
    ['outsideThirdGoldToWallExt', 'outsideThirdGoldToOwnGate', 'outsideSecondaryStoneToWallExt', 'outsideSecondaryStoneToOwnGate'],
    path,
    true,
  );
  if (prof.relicSplit1v1) {
    const { split32Ratio, split41Ratio, split50Ratio } = prof.relicSplit1v1;
    assertRatioMap(prof.relicSplit1v1, ['split32Ratio', 'split41Ratio', 'split50Ratio'], `${path}/relicSplit1v1`);
    if (
      split32Ratio.total !== split41Ratio.total ||
      split32Ratio.total !== split50Ratio.total ||
      split32Ratio.count + split41Ratio.count + split50Ratio.count !== split32Ratio.total
    ) {
      throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/relicSplit1v1 三档圣物分拆计数之和须等于总对局数`);
    }
  }
  for (const [role, slice] of Object.entries(prof.roleBreakdown ?? {})) {
    if (!slice) continue;
    const sp = `${path}/roleBreakdown/${role}`;
    assertRoleSliceHeader(role, slice, allowedRoles, sp);
    assertEnclosureCore(slice, sp);
  }
}

function assertOpennessCore(
  p: Pick<
    MapOpennessProfile,
    'blockedSectorRatio' | 'maxContiguousOpenArcDeg' | 'firstWoodlineTiles' | 'secondWoodlineTiles' | 'backWoodlinePresenceRatio' | 'baseCliffPresenceRatio'
  >,
  base: string,
): void {
  assertQuantileSummary(p.blockedSectorRatio, `${base}/blockedSectorRatio`, { maxUpper: 1 });
  assertQuantileSummary(p.maxContiguousOpenArcDeg, `${base}/maxContiguousOpenArcDeg`, { maxUpper: 360 });
  assertQuantileMap(p, ['firstWoodlineTiles', 'secondWoodlineTiles'], base);
  assertRatioMap(p, ['backWoodlinePresenceRatio', 'baseCliffPresenceRatio'], base);
}

function assertOpennessProfile(prof: MapOpennessProfile, allowedRoles: ReadonlySet<MapPlayerRole>, path: string): void {
  assertProfileHeader(prof, path);
  if (
    !Number.isFinite(prof.ringInnerTiles) ||
    !Number.isFinite(prof.ringOuterTiles) ||
    prof.ringInnerTiles <= 0 ||
    prof.ringInnerTiles >= prof.ringOuterTiles
  ) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 环带半径须满足 0 < ringInnerTiles < ringOuterTiles`);
  }
  assertOpennessCore(prof, path);
  assertRatioMap(prof.huntBranchSplit, ['deerRatio', 'chickenRatio'], `${path}/huntBranchSplit`);
  assertQuantileMap(prof.huntBranchSplit, ['deerDistanceTiles', 'chickenDistanceTiles'], `${path}/huntBranchSplit`, true);
  for (const [role, slice] of Object.entries(prof.roleBreakdown ?? {})) {
    if (!slice) continue;
    const sp = `${path}/roleBreakdown/${role}`;
    assertRoleSliceHeader(role, slice, allowedRoles, sp);
    assertOpennessCore(slice, sp);
  }
}

function assertChokepointProfile(prof: MapChokepointProfile, path: string): void {
  assertProfileHeader(prof, path);
  assertQuantileMap(prof, ['channelCount', 'mainChokeWidthTiles', 'thinForestWallTiles', 'regularBoarCount', 'extraBoarCount', 'corridorWolfCount'], path);
  assertQuantileMap(prof, ['sideChokeWidthTiles', 'shoreFishPerPond'], path, true);
  assertQuantileSummary(prof.chokePositionBias, `${path}/chokePositionBias`, { maxUpper: 0.5 });
  assertDetourRatio(prof.detourRatio, `${path}/detourRatio`);
  assertRatioMap(prof, ['extraChannelOccurrenceRatio', 'homePondPresenceRatio', 'allyFlankPocketConnectedRatio'], path);
  assertRatioMap(prof.widthBucketRatios, ['narrowLe6', 'medium7To12', 'wideGt12'], `${path}/widthBucketRatios`);
  if (prof.revealMapBreakdown && prof.revealMapBreakdown.normalMatchCount + prof.revealMapBreakdown.exploredMatchCount !== prof.sampleMatchCount) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/revealMapBreakdown 视野局数之和须等于 sampleMatchCount`);
  }
}

function assertNomadProfile(map: MapPhysicalModel, prof: MapNomadProfile, path: string): void {
  assertProfileHeader(prof, path);
  if ((map.teamLayout.spawnLayoutKind ?? 'ring_team_positions') !== 'scattered_nomad' || map.startingAssets.townCenterCount !== 0) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path} 仅允许出现在 scattered_nomad 且 townCenterCount === 0 的游牧地图`);
  }
  const expectedGrid = Math.floor(map.topology.widthTiles * 1.05);
  if (prof.actualGridDimensionTiles !== expectedGrid) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}.actualGridDimensionTiles 须等于 floor(widthTiles * 1.05) = ${expectedGrid}`);
  }
  assertQuantileMap(
    prof.villagerSpreadTiles,
    ['minEdge', 'midEdge', 'maxEdge', 'centroidDistance', 'walkToTcMean', 'walkToTcMax'],
    `${path}/villagerSpreadTiles`,
  );
  assertQuantileSummary(prof.mainIslandLandRatio, `${path}/mainIslandLandRatio`, { maxUpper: 1 });
  assertQuantileSummary(prof.seaAreaRatio, `${path}/seaAreaRatio`, { maxUpper: 1 });
  assertQuantileMap(
    prof,
    [
      'tcDropFoundationSec',
      'tcFirstVillagerQueueSec',
      'tcToCoastlineTiles',
      'firstDockBuildSec',
      'nearestEnemyTcTiles',
      'nearestEnemyTcWalkableTiles',
      'coastlineTileCount',
    ],
    path,
  );
  assertQuantileMap(prof, ['nearestAllyTcTiles', 'nearestAllyTcWalkableTiles'], path, true);
  assertQuantileMap(prof.dockToDeepFishWaterTiles, ['nearest1'], `${path}/dockToDeepFishWaterTiles`);
  assertQuantileMap(prof.dockToDeepFishWaterTiles, ['nearest2', 'nearest3'], `${path}/dockToDeepFishWaterTiles`, true);
  assertQuantileMap(
    prof.fisheryPerPlayer,
    ['deepFishPerPlayer', 'shoreFishPerPlayer', 'usableLandTilesPerPlayer', 'coastlineToDeepFishTiles'],
    `${path}/fisheryPerPlayer`,
  );
  assertQuantileMap(
    prof.islandResourcesPerPlayer,
    ['goldTilesPerPlayer', 'stoneTilesPerPlayer', 'relicCount', 'livestockPerPlayer', 'boarPerPlayer', 'deerPerPlayer', 'berriesPerPlayer'],
    `${path}/islandResourcesPerPlayer`,
  );
  assertQuantileMap(prof.islandResourcesPerPlayer, ['chickenPerPlayer'], `${path}/islandResourcesPerPlayer`, true);
  assertQuantileMap(
    prof.tc15TileReachable,
    ['nearestGoldTiles', 'nearestStoneTiles', 'nearestWoodlineTiles', 'nearestShoreFishTiles'],
    `${path}/tc15TileReachable`,
    true,
  );
  assertRatioMap(prof, ['offIslandVillagerSpawnRatio', 'tcAbandonRebuildRatio', 'firstDockBuildRatio'], path);
  assertRatioMap(prof.coastlineBandRatios, ['coastalLe8', 'nearCoast8To15', 'inlandGt15'], `${path}/coastlineBandRatios`);
  assertRatioMap(prof.closeDropRates, ['under18PlayerRatio', 'under18MatchRatio', 'under25PlayerRatio', 'under25MatchRatio'], `${path}/closeDropRates`);
  assertRatioMap(
    prof.tc15TileReachable,
    ['goldPresenceRatio', 'stonePresenceRatio', 'woodlinePresenceRatio', 'shoreFishPresenceRatio'],
    `${path}/tc15TileReachable`,
  );
  const cd = prof.closeDropRates;
  if (cd.under18PlayerRatio.ratio > cd.under25PlayerRatio.ratio + RATIO_EPS || cd.under18MatchRatio.ratio > cd.under25MatchRatio.ratio + RATIO_EPS) {
    throw new Error(`${MAP_MODEL_ERR_PREFIX}${path}/closeDropRates <18 格贴脸率不可大于 <25 格贴脸率`);
  }
}

export function assertMapProfiles(map: MapPhysicalModel, mapPath: string): void {
  const allowedRoles = new Set<MapPlayerRole>(map.teamLayout.availableRoles);
  if (map.goldExposureStats) assertGoldExposureStats(map.goldExposureStats, allowedRoles, `${mapPath}/goldExposureStats`);
  if (map.elevationProfile) assertElevationProfile(map.elevationProfile, allowedRoles, `${mapPath}/elevationProfile`);
  if (map.enclosureProfile) assertEnclosureProfile(map.enclosureProfile, allowedRoles, `${mapPath}/enclosureProfile`);
  if (map.opennessProfile) assertOpennessProfile(map.opennessProfile, allowedRoles, `${mapPath}/opennessProfile`);
  if (map.chokepointProfile) assertChokepointProfile(map.chokepointProfile, `${mapPath}/chokepointProfile`);
  if (map.nomadProfile) assertNomadProfile(map, map.nomadProfile, `${mapPath}/nomadProfile`);
}
