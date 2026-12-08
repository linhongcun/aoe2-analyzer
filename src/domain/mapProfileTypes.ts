/**
 * 多局实测地图物理统计分布、六类实测 Profile 与按图懒加载溯源清单纯类型契约（Issue 1994）。
 * 零运行时代码，由 src/domain/mapModelTypes.ts 统一转出，供数据校验器、领域模块与下游四图消费。
 */
import type { DistanceMetric, MapMatchSize, MapPlayerRole, Provenance, TileRange } from './mapModelTypes';

export interface DistanceQuantileSummary {
  readonly p10: number;
  readonly p50: number;
  readonly p90: number;
  readonly min: number;
  readonly max: number;
}

export type SignedQuantileSummary = DistanceQuantileSummary;

export interface MapRatioSummary {
  readonly count: number;
  readonly total: number;
  readonly ratio: number;
}

export interface MapReplayManifestSummary {
  readonly build: number;
  readonly leaderboardSources: readonly string[];
  readonly ratingBands?: readonly string[];
  readonly analyzedAt: string;
  readonly revealMapModes?: readonly ('normal' | 'explored')[];
  readonly noteZh?: string;
}

export interface MapWalkableDistanceCompanion {
  readonly range: TileRange;
  readonly quantiles?: DistanceQuantileSummary;
  readonly detourRatio?: DistanceQuantileSummary;
  readonly algorithm: 'weighted_8dir_no_squeeze';
  readonly provenance: Provenance;
}

export type MapBaseSiteDistanceKey =
  | 'siteWoodFromTcTiles'
  | 'secondWoodFromTcTiles'
  | 'siteBerriesFromTcTiles'
  | 'siteBoarFromTcTiles'
  | 'siteDeerFromTcTiles'
  | 'siteChickenFromTcTiles'
  | 'siteGoldFromTcTiles'
  | 'secondaryGoldFromTcTiles'
  | 'mainGoldToSecondaryGoldTiles'
  | 'siteStoneFromTcTiles';

export type MapRoleSiteDistanceSlice = Partial<Record<MapBaseSiteDistanceKey, DistanceMetric>>;
export type MapRoleSiteDistances = Partial<Record<MapPlayerRole, MapRoleSiteDistanceSlice>>;

export interface MapGoldExposureSectorCounts {
  readonly forward: number;
  readonly side: number;
  readonly back: number;
}

export interface MapRoleGoldExposureSlice {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly sectorCounts: MapGoldExposureSectorCounts;
  readonly sectorRatios: MapGoldExposureSectorCounts;
  readonly axialProjectionQuantiles: SignedQuantileSummary;
  readonly awayFromCenterBackRatio?: MapRatioSummary;
}

export interface MapGoldExposureStats {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly forwardCount: number;
  readonly backCount: number;
  readonly totalSpawns: number;
  readonly forwardRatio: number;
  readonly sectorCounts: MapGoldExposureSectorCounts;
  readonly sectorRatios: MapGoldExposureSectorCounts;
  readonly axialProjectionQuantiles: SignedQuantileSummary;
  readonly roleBreakdown?: Partial<Record<MapPlayerRole, MapRoleGoldExposureSlice>>;
  readonly dualForwardGoldRatio?: MapRatioSummary;
  readonly mainStoneExposure?: {
    readonly sectorCounts: MapGoldExposureSectorCounts;
    readonly totalSpawns: number;
    readonly forwardRatio: number;
  };
  readonly axisDefinitionZh: string;
  readonly provenance: Provenance;
}

export interface MapMainGoldElevationContrast {
  readonly higherCount: number;
  readonly flatCount: number;
  readonly lowerCount: number;
  readonly totalSpawns: number;
  readonly higherRatio: number;
  readonly flatRatio: number;
  readonly lowerRatio: number;
}

export interface MapRoleElevationSlice {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly base15TileSlopeRatio: DistanceQuantileSummary;
  readonly mainGoldElevationContrast: MapMainGoldElevationContrast;
  readonly tcLocalMaxDeficitTiles: DistanceQuantileSummary;
}

export interface MapElevationProfile {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly base15TileSlopeRatio: DistanceQuantileSummary;
  readonly mainGoldElevationContrast: MapMainGoldElevationContrast;
  readonly tcLocalMaxDeficitTiles: DistanceQuantileSummary;
  readonly midfieldMaxElevationRange: DistanceQuantileSummary;
  readonly roleBreakdown?: Partial<Record<MapPlayerRole, MapRoleElevationSlice>>;
  readonly provenance: Provenance;
}

export interface MapRoleEnclosureSlice {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly frontMainGoldNearestWallExt: DistanceQuantileSummary;
  readonly nonFrontMainGoldNearestWallExt: DistanceQuantileSummary;
  readonly frontMainGoldEnemyGateWallExt: DistanceQuantileSummary;
  readonly nonFrontMainGoldEnemyGateWallExt?: DistanceQuantileSummary;
  readonly mainStoneNearestWallExt: DistanceQuantileSummary;
  readonly frontGoldWithin8Ratio: MapRatioSummary;
  readonly frontGoldWithin10Ratio: MapRatioSummary;
  readonly mainGoldSpilloverRatio: MapRatioSummary;
  readonly secondaryGoldSpilloverRatio: MapRatioSummary;
  readonly mainStoneSpilloverRatio: MapRatioSummary;
  readonly insideWoodlineCount: DistanceQuantileSummary;
  readonly insideTreeTiles: DistanceQuantileSummary;
}

export interface MapEnclosureProfile {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly frontMainGoldNearestWallExt: DistanceQuantileSummary;
  readonly nonFrontMainGoldNearestWallExt: DistanceQuantileSummary;
  readonly frontMainGoldEnemyGateWallExt: DistanceQuantileSummary;
  readonly nonFrontMainGoldEnemyGateWallExt?: DistanceQuantileSummary;
  readonly mainStoneNearestWallExt: DistanceQuantileSummary;
  readonly frontGoldWithin8Ratio: MapRatioSummary;
  readonly frontGoldWithin10Ratio: MapRatioSummary;
  readonly mainGoldSpilloverRatio: MapRatioSummary;
  readonly secondaryGoldSpilloverRatio: MapRatioSummary;
  readonly mainStoneSpilloverRatio: MapRatioSummary;
  readonly outsideThirdGoldToWallExt?: DistanceQuantileSummary;
  readonly outsideThirdGoldToOwnGate?: DistanceQuantileSummary;
  readonly outsideSecondaryStoneToWallExt?: DistanceQuantileSummary;
  readonly outsideSecondaryStoneToOwnGate?: DistanceQuantileSummary;
  readonly insideWoodlineCount: DistanceQuantileSummary;
  readonly insideTreeTiles: DistanceQuantileSummary;
  readonly relicSplit1v1?: {
    readonly split32Ratio: MapRatioSummary;
    readonly split41Ratio: MapRatioSummary;
    readonly split50Ratio: MapRatioSummary;
  };
  readonly roleBreakdown?: Partial<Record<MapPlayerRole, MapRoleEnclosureSlice>>;
  readonly provenance: Provenance;
}

export interface MapRoleOpennessSlice {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly blockedSectorRatio: DistanceQuantileSummary;
  readonly maxContiguousOpenArcDeg: DistanceQuantileSummary;
  readonly firstWoodlineTiles: DistanceQuantileSummary;
  readonly secondWoodlineTiles: DistanceQuantileSummary;
  readonly backWoodlinePresenceRatio: MapRatioSummary;
  readonly baseCliffPresenceRatio: MapRatioSummary;
}

export interface MapOpennessProfile {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly ringInnerTiles: number;
  readonly ringOuterTiles: number;
  readonly sectorCount: number;
  readonly blockedSectorRatio: DistanceQuantileSummary;
  readonly maxContiguousOpenArcDeg: DistanceQuantileSummary;
  readonly firstWoodlineTiles: DistanceQuantileSummary;
  readonly secondWoodlineTiles: DistanceQuantileSummary;
  readonly backWoodlinePresenceRatio: MapRatioSummary;
  readonly baseCliffPresenceRatio: MapRatioSummary;
  readonly huntBranchSplit: {
    readonly deerRatio: MapRatioSummary;
    readonly chickenRatio: MapRatioSummary;
    readonly deerDistanceTiles?: DistanceQuantileSummary;
    readonly chickenDistanceTiles?: DistanceQuantileSummary;
  };
  readonly roleBreakdown?: Partial<Record<MapPlayerRole, MapRoleOpennessSlice>>;
  readonly provenance: Provenance;
}

export interface MapChokepointProfile {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly noiseTreeIslandMinKeepTiles: number;
  readonly channelCount: DistanceQuantileSummary;
  readonly extraChannelOccurrenceRatio: MapRatioSummary;
  readonly mainChokeWidthTiles: DistanceQuantileSummary;
  readonly sideChokeWidthTiles?: DistanceQuantileSummary;
  readonly widthBucketRatios: {
    readonly narrowLe6: MapRatioSummary;
    readonly medium7To12: MapRatioSummary;
    readonly wideGt12: MapRatioSummary;
  };
  readonly chokePositionBias: DistanceQuantileSummary;
  readonly detourRatio: DistanceQuantileSummary;
  readonly thinForestWallTiles: DistanceQuantileSummary;
  readonly homePondPresenceRatio: MapRatioSummary;
  readonly shoreFishPerPond?: DistanceQuantileSummary;
  readonly regularBoarCount: DistanceQuantileSummary;
  readonly extraBoarCount: DistanceQuantileSummary;
  readonly corridorWolfCount: DistanceQuantileSummary;
  readonly allyFlankPocketConnectedRatio?: MapRatioSummary;
  readonly revealMapBreakdown?: {
    readonly normalMatchCount: number;
    readonly exploredMatchCount: number;
  };
  readonly provenance: Provenance;
}

export interface MapNomadProfile {
  readonly sampleMatchCount: number;
  readonly observedCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly actualGridDimensionTiles: number;
  readonly actionWindowSec: number;
  readonly earlyDropoutCutoffSec: number;
  readonly excludedEarlyDropoutSpawns: number;
  readonly excludedNonThreeVilSpawns: number;
  readonly villagerSpreadTiles: {
    readonly minEdge: DistanceQuantileSummary;
    readonly midEdge: DistanceQuantileSummary;
    readonly maxEdge: DistanceQuantileSummary;
    readonly centroidDistance: DistanceQuantileSummary;
    readonly walkToTcMean: DistanceQuantileSummary;
    readonly walkToTcMax: DistanceQuantileSummary;
  };
  readonly mainIslandLandRatio: DistanceQuantileSummary;
  readonly offIslandVillagerSpawnRatio: MapRatioSummary;
  readonly tcDropFoundationSec: DistanceQuantileSummary;
  readonly tcFirstVillagerQueueSec: DistanceQuantileSummary;
  readonly tcAbandonRebuildRatio: MapRatioSummary;
  readonly tcToCoastlineTiles: DistanceQuantileSummary;
  readonly coastlineBandRatios: {
    readonly coastalLe8: MapRatioSummary;
    readonly nearCoast8To15: MapRatioSummary;
    readonly inlandGt15: MapRatioSummary;
  };
  readonly firstDockBuildSec: DistanceQuantileSummary;
  readonly firstDockBuildRatio?: MapRatioSummary;
  readonly dockToDeepFishWaterTiles: {
    readonly nearest1: DistanceQuantileSummary;
    readonly nearest2?: DistanceQuantileSummary;
    readonly nearest3?: DistanceQuantileSummary;
  };
  readonly nearestEnemyTcTiles: DistanceQuantileSummary;
  readonly nearestEnemyTcWalkableTiles: DistanceQuantileSummary;
  readonly nearestAllyTcTiles?: DistanceQuantileSummary;
  readonly nearestAllyTcWalkableTiles?: DistanceQuantileSummary;
  readonly closeDropRates: {
    readonly under18PlayerRatio: MapRatioSummary;
    readonly under18MatchRatio: MapRatioSummary;
    readonly under25PlayerRatio: MapRatioSummary;
    readonly under25MatchRatio: MapRatioSummary;
  };
  readonly seaAreaRatio: DistanceQuantileSummary;
  readonly coastlineTileCount: DistanceQuantileSummary;
  readonly fisheryPerPlayer: {
    readonly deepFishPerPlayer: DistanceQuantileSummary;
    readonly shoreFishPerPlayer: DistanceQuantileSummary;
    readonly usableLandTilesPerPlayer: DistanceQuantileSummary;
    readonly coastlineToDeepFishTiles: DistanceQuantileSummary;
  };
  readonly islandResourcesPerPlayer: {
    readonly goldTilesPerPlayer: DistanceQuantileSummary;
    readonly stoneTilesPerPlayer: DistanceQuantileSummary;
    readonly relicCount: DistanceQuantileSummary;
    readonly livestockPerPlayer: DistanceQuantileSummary;
    readonly boarPerPlayer: DistanceQuantileSummary;
    readonly deerPerPlayer: DistanceQuantileSummary;
    readonly berriesPerPlayer: DistanceQuantileSummary;
    readonly chickenPerPlayer?: DistanceQuantileSummary;
  };
  readonly tc15TileReachable: {
    readonly goldPresenceRatio: MapRatioSummary;
    readonly stonePresenceRatio: MapRatioSummary;
    readonly woodlinePresenceRatio: MapRatioSummary;
    readonly shoreFishPresenceRatio: MapRatioSummary;
    readonly nearestGoldTiles?: DistanceQuantileSummary;
    readonly nearestStoneTiles?: DistanceQuantileSummary;
    readonly nearestWoodlineTiles?: DistanceQuantileSummary;
    readonly nearestShoreFishTiles?: DistanceQuantileSummary;
  };
  readonly civBonusCaveatZh: string;
  readonly provenance: Provenance;
}

export interface MapReplayManifestEntry {
  readonly matchId: string;
  readonly profileId: string;
  readonly guid?: string;
  readonly leaderboard: 'rm_1v1' | 'rm_team' | 'unranked';
  readonly ratingBand: string;
  readonly revealMap: 'normal' | 'explored';
  readonly playedAt: string;
  readonly build: number;
  readonly replaySha256: string;
  readonly actualGridDim: number;
  readonly summaryMetrics?: {
    readonly primaryRouteWalkableTiles?: number;
    readonly primaryRouteStraightTiles?: number;
    readonly detourRatio?: number;
    readonly chokeCount?: number;
    readonly mainChokeWidthTiles?: number;
    readonly tcDropSecMedian?: number;
    readonly nearestEnemyTcTiles?: number;
  };
}

export interface MapReplayManifestSizeSlice {
  readonly sampleMatchCount: number;
  readonly isMultiSeedCalibrated: boolean;
  readonly leaderboardSources: readonly ('rm_1v1' | 'rm_team' | 'unranked')[];
  readonly ratingBands: readonly string[];
  readonly revealMapBreakdown: {
    readonly normalMatchCount: number;
    readonly exploredMatchCount: number;
  };
  readonly noteZh: string;
  readonly entries: readonly MapReplayManifestEntry[];
}

export interface MapReplayManifest {
  readonly schemaVersion: 1;
  readonly mapId: string;
  readonly generatedAt: string;
  readonly targetBuild: number;
  readonly sizes: Partial<Record<MapMatchSize, MapReplayManifestSizeSlice>>;
}
