/**
 * Auto-generated from data/schemas/data-map-models.json by scripts/gen-schema-types.mjs.
 * Do not edit manually; run `npm run schema:types` to regenerate.
 */

export type PublicText = string;
export type MatchSize = '1v1' | '2v2' | '3v3' | '4v4';
export type SizePreset = 'tiny' | 'medium' | 'normal' | 'large';
export type PlayerRole = 'solo' | 'flank' | 'pocket';
export type SpawnLayoutKind = 'ring_team_positions' | 'scattered_nomad';
export type ProvenanceKind = 'dat_fixed' | 'rms_script_bound' | 'modeled_estimate' | 'seed_measured' | 'unknown';
export type DistanceMetric = KnownDistanceMetric | UnknownDistanceMetric;
export type DistanceMeasurementBasis = 'rms_script_radius' | 'straight_line_lower_bound' | 'walkable_path_bfs' | 'scenario_estimate';
export type DistanceReplaySampleGroup = (
  | {
      /**
       * @minItems 1
       */
      directions?: [unknown, ...unknown[]];
    }
  | {
      quantiles: {};
      observedCount: number;
    }
) &
  (
    | {
        /**
         * @minItems 1
         */
        matchIds?: [unknown, ...unknown[]];
      }
    | {
        manifestMapId: string;
        sampleMatchCount: number;
      }
  ) & {
    version: PublicText;
    /**
     * @minItems 0
     */
    matchIds: string[];
    manifestMapId?: string;
    sampleMatchCount?: number;
    observedCount?: number;
    isMultiSeedCalibrated?: boolean;
    /**
     * @minItems 0
     */
    directions: DistanceSampleDirection[];
    quantiles?: DistanceQuantileSummary;
    manifestSummary?: ReplayManifestSummary;
  };
export type HerdPresetId = 'sheep' | 'cow';
export type HerdAmountRef = 'eco.animals.sheep.food' | 'eco.civSupply.gurjaraMill.livestock.cow.food';
export type SpatialRouteId =
  | 'solo_to_enemy_wall'
  | 'solo_to_enemy_gate'
  | 'solo_to_relic_nearest'
  | 'solo_to_relic_farthest'
  | 'flank_to_direct_enemy_wall'
  | 'flank_to_direct_enemy_gate'
  | 'flank_to_ally_flank_wall'
  | 'flank_to_ally_flank_gate'
  | 'flank_to_cross_enemy_wall'
  | 'flank_to_cross_enemy_gate'
  | 'flank_to_ally_pocket_wall'
  | 'flank_to_ally_pocket_gate'
  | 'flank_to_relic_nearest'
  | 'flank_to_relic_farthest'
  | 'pocket_to_ally_same_flank_wall'
  | 'pocket_to_ally_same_flank_gate'
  | 'pocket_to_ally_opposite_flank_wall'
  | 'pocket_to_ally_opposite_flank_gate'
  | 'pocket_to_ally_pocket_wall'
  | 'pocket_to_ally_pocket_gate'
  | 'pocket_to_direct_enemy_pocket_wall'
  | 'pocket_to_direct_enemy_pocket_gate'
  | 'pocket_to_same_enemy_flank_wall'
  | 'pocket_to_same_enemy_flank_gate'
  | 'pocket_to_opposite_enemy_flank_wall'
  | 'pocket_to_opposite_enemy_flank_gate'
  | 'pocket_to_relic_nearest'
  | 'pocket_to_relic_farthest'
  | 'solo_to_enemy_tc'
  | 'flank_to_direct_enemy_tc'
  | 'flank_to_cross_enemy_tc'
  | 'flank_to_ally_flank_tc'
  | 'flank_to_ally_pocket_tc'
  | 'pocket_to_ally_same_flank_tc'
  | 'pocket_to_ally_opposite_flank_tc'
  | 'pocket_to_ally_pocket_tc'
  | 'pocket_to_direct_enemy_pocket_tc'
  | 'pocket_to_same_enemy_flank_tc'
  | 'pocket_to_opposite_enemy_flank_tc'
  | 'solo_to_enemy_choke'
  | 'flank_to_direct_enemy_choke'
  | 'flank_to_cross_enemy_choke'
  | 'flank_to_ally_flank_choke'
  | 'flank_to_ally_pocket_choke'
  | 'pocket_to_ally_same_flank_choke'
  | 'pocket_to_ally_opposite_flank_choke'
  | 'pocket_to_ally_pocket_choke'
  | 'pocket_to_direct_enemy_pocket_choke'
  | 'pocket_to_same_enemy_flank_choke'
  | 'pocket_to_opposite_enemy_flank_choke'
  | 'solo_to_nearest_enemy_tc_drop'
  | 'solo_to_nearest_ally_tc_drop';
export type SpatialTargetRole = 'solo' | 'flank' | 'pocket' | 'relic';
export type SpatialRelationKind = 'direct_enemy' | 'cross_enemy' | 'ally_same_side' | 'ally_opposite_side' | 'ally_adjacent' | 'relic';
export type SpatialEndpointKind = 'wall_or_gate' | 'gate_only' | 'tc_edge' | 'choke_corridor' | 'tc_drop' | 'relic';
export type GoldPositionReferenceGroup = ClosedGoldPositionReferenceGroup | OpenGoldPositionReferenceGroup;

export interface AoE2RankedMultiSizeMapPhysicalModels {
  meta: {
    schemaVersion: 2;
    checkedAt: string;
    patch: PublicText;
    datAnchor: {
      repo: string;
      commit: string;
      path: string;
      sha256: string;
      byteLength: number;
      publicUrl: string;
    };
    copyright: PublicText;
  };
  /**
   * @minItems 1
   */
  maps: [MapPhysicalModel, ...MapPhysicalModel[]];
}
export interface MapPhysicalModel {
  mapId: string;
  matchSize: MatchSize;
  name: string;
  en: string;
  playerCount: 2 | 4 | 6 | 8;
  sizePreset: SizePreset;
  checkedAt: string;
  teamLayout: TeamLayout;
  rmsAnchor: {
    scriptFile: string;
    scriptVersion: string;
    sha256: string;
    /**
     * @minItems 1
     */
    includes: [string, ...string[]];
  };
  topology: {
    widthTiles: number;
    heightTiles: number;
    hasWater: boolean;
    enclosedKind: 'open' | 'mixed_wall_forest' | 'full_wall' | 'forest_choke' | 'water_separated';
    wallThicknessTiles: number;
    scriptWallRadiusTiles: {
      value: number;
      provenance: Provenance;
    };
    backForestCuttable: boolean;
    backForestCutDepthTiles: DistanceMetric;
  };
  startingAssets: {
    townCenterBuildingId: number;
    townCenterCount: number;
    villagerUnitId: number;
    baseVillagerCount: number;
    scoutCount: number;
    initialPresetWall: boolean;
    presetWallBuildingId: number | null;
    initialPresetGate: boolean;
    presetGateBuildingId: number | null;
    freeEarlyEnclosure: boolean;
    provenance: Provenance;
  };
  buildingFootprints: {
    [k: string]: BuildingFootprint;
  };
  zones: {
    inside: {
      naturalFood: {
        sheep: NaturalFoodEntry;
        boar: NaturalFoodEntry;
        berries: NaturalFoodEntry;
        deer: NaturalFoodEntry;
        defaultHerd?: HerdPresetId;
        /**
         * @minItems 1
         */
        herdPresets?: [HerdPreset, ...HerdPreset[]];
      };
      gold: ZoneMineralSpec;
      stone: ZoneMineralSpec;
      wood: {
        hasStragglerTrees: boolean;
        hasBackForest: boolean;
      };
    };
    outsideNear: {
      gold: ZoneMineralSpec;
      stone: ZoneMineralSpec;
      hasOuterForest: boolean;
    };
    center: {
      relicCount: number;
      relicMinDistanceFromPlayerTiles: number;
      relicTempMinSpacingTiles?: number;
      relicMinEdgeDistanceTiles?: number;
      relicPlacementNote: PublicText;
      neutralMinesClustersPerResource?: number;
      neutralMinesTilesPerCluster?: number;
      neutralMinesMinDistanceFromPlayerTiles?: number;
      neutralMinesNote: PublicText;
    };
  };
  distances: {
    mainGoldToWallTiles: DistanceMetric;
    mainStoneToWallTiles: DistanceMetric;
    tcToFrontWallTiles: DistanceMetric;
    tcToOwnGateTiles: DistanceMetric;
    ownGateToEnemyGateTiles: DistanceMetric;
    ownGateToEnemyGateOnlyTiles: DistanceMetric;
    ownTcToEnemyWallTiles: DistanceMetric;
    forwardWorkshopToEnemyWallTiles: DistanceMetric;
    ownGateToRelicNearestTiles: DistanceMetric;
    ownGateToRelicMedianTiles: DistanceMetric;
    ownGateToRelicFarthestTiles: DistanceMetric;
    siteGoldFromTcTiles: DistanceMetric;
    siteStoneFromTcTiles: DistanceMetric;
    siteWoodFromTcTiles: DistanceMetric;
    siteBerriesFromTcTiles: DistanceMetric;
    siteBoarFromTcTiles: DistanceMetric;
    ownTcToEnemyTcTiles?: DistanceMetric;
    secondaryGoldFromTcTiles?: DistanceMetric;
    mainGoldToSecondaryGoldTiles?: DistanceMetric;
    siteDeerFromTcTiles?: DistanceMetric;
    siteChickenFromTcTiles?: DistanceMetric;
    secondWoodFromTcTiles?: DistanceMetric;
  };
  roleSiteDistances?: RoleSiteDistances;
  /**
   * @minItems 1
   */
  spatialRoutes?: [SpatialRoute, ...SpatialRoute[]];
  goldPositionSamples?: GoldPositionReferenceGroup;
  backGoldReference?: BackGoldReference;
  goldExposureStats?: GoldExposureStats;
  elevationProfile?: ElevationProfile;
  enclosureProfile?: EnclosureProfile;
  opennessProfile?: OpennessProfile;
  chokepointProfile?: ChokepointProfile;
  nomadProfile?: NomadProfile;
}
export interface TeamLayout {
  teamCount: 2;
  playersPerTeam: 1 | 2 | 3 | 4;
  flanksPerTeam: 0 | 2;
  pocketsPerTeam: 0 | 1 | 2;
  /**
   * @minItems 1
   */
  availableRoles: [PlayerRole, ...PlayerRole[]];
  defaultRole: PlayerRole;
  spawnLayoutKind?: SpawnLayoutKind;
  mapScaleSideFactor: number;
  nominalSpawnRingRadiusTiles?: number;
  spawnRingCircleRadiusPct?: number;
  provenance: Provenance;
}
export interface Provenance {
  kind: ProvenanceKind;
  version: string;
  sourceRef: string;
  unit: string;
  conditions: PublicText;
  summary: PublicText;
  /**
   * @minItems 1
   */
  assumptions?: [PublicText, ...PublicText[]];
}
export interface KnownDistanceMetric {
  status: 'known';
  range: TileRange;
  unit: 'tiles';
  fromZh?: PublicText;
  toZh?: PublicText;
  measurementBasis?: DistanceMeasurementBasis;
  /**
   * @minItems 1
   */
  segmentBases?: [DistanceMeasurementBasis, ...DistanceMeasurementBasis[]];
  samples?: DistanceReplaySampleGroup;
  detourRatio?: DistanceQuantileSummary;
  walkableCompanion?: WalkableDistanceCompanion;
  provenance: Provenance & {
    kind?: 'dat_fixed' | 'rms_script_bound' | 'modeled_estimate' | 'seed_measured';
  };
}
export interface TileRange {
  min: number;
  typical: number;
  max: number;
}
export interface DistanceSampleDirection {
  matchId?: string;
  fromSlot?: string;
  toSlot?: string;
  labelZh: PublicText;
  tiles: number;
}
export interface DistanceQuantileSummary {
  p10: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
}
export interface ReplayManifestSummary {
  build: number;
  /**
   * @minItems 1
   */
  leaderboardSources: [string, ...string[]];
  /**
   * @minItems 1
   */
  ratingBands?: [string, ...string[]];
  noteZh?: PublicText;
}
export interface WalkableDistanceCompanion {
  range: TileRange;
  quantiles?: DistanceQuantileSummary;
  detourRatio?: DistanceQuantileSummary;
  algorithm: 'weighted_8dir_no_squeeze';
  provenance: Provenance;
}
export interface UnknownDistanceMetric {
  status: 'unknown';
  range: null;
  unit: 'tiles';
  reason: PublicText;
  provenance: Provenance & {
    kind?: 'unknown';
  };
}
export interface BuildingFootprint {
  widthTiles: number;
  heightTiles: number;
  provenance: Provenance;
}
export interface NaturalFoodEntry {
  entityId: number;
  count: CountRange;
  amountRef: 'eco.animals.sheep.food' | 'eco.civSupply.gurjaraMill.livestock.cow.food' | 'eco.animals.boar.food' | 'eco.animals.deer.food' | 'FORAGE_BUSH_FOOD';
  themeSubstitutable: boolean;
  provenance: Provenance;
}
export interface CountRange {
  min: number;
  typical: number;
  max: number;
}
export interface HerdPreset {
  id: HerdPresetId;
  labelZh: PublicText;
  shortLabelZh: PublicText;
  unitZh: PublicText;
  gaiaUnitId: number;
  count: CountRange;
  amountRef: HerdAmountRef;
  provenance: Provenance;
}
export interface ZoneMineralSpec {
  gaiaEntityId: number;
  perTileAmount: number;
  perTileProvenance: Provenance;
  /**
   * @minItems 0
   */
  clusters: MineCluster[];
  boundaryNote: PublicText;
  spilloverRatio?: UnknownScalarMetric;
}
export interface MineCluster {
  id: string;
  label: string;
  tiles: number;
  requestedRadiusFromPlayer: TileRange;
  provenance: Provenance;
}
export interface UnknownScalarMetric {
  status: 'unknown';
  value: null;
  unit: string;
  reason: PublicText;
  provenance: Provenance & {
    kind?: 'unknown';
  };
}
export interface RoleSiteDistances {
  solo?: RoleSiteDistanceSlice;
  flank?: RoleSiteDistanceSlice;
  pocket?: RoleSiteDistanceSlice;
}
export interface RoleSiteDistanceSlice {
  siteWoodFromTcTiles?: DistanceMetric;
  secondWoodFromTcTiles?: DistanceMetric;
  siteBerriesFromTcTiles?: DistanceMetric;
  siteBoarFromTcTiles?: DistanceMetric;
  siteDeerFromTcTiles?: DistanceMetric;
  siteChickenFromTcTiles?: DistanceMetric;
  siteGoldFromTcTiles?: DistanceMetric;
  secondaryGoldFromTcTiles?: DistanceMetric;
  mainGoldToSecondaryGoldTiles?: DistanceMetric;
  siteStoneFromTcTiles?: DistanceMetric;
}
export interface SpatialRoute {
  routeId: SpatialRouteId;
  fromRole: PlayerRole;
  toRole: SpatialTargetRole;
  relationKind: SpatialRelationKind;
  endpointKind: SpatialEndpointKind;
  labelZh: PublicText;
  metric: DistanceMetric;
}
export interface ClosedGoldPositionReferenceGroup {
  status: 'unknown';
  unit: 'tiles';
  wallThicknessTiles: number;
  version: PublicText;
  matchId: string;
  sampleMatchCount: number;
  isMultiSeedCalibrated: boolean;
  reason: PublicText;
  axisNoteZh: PublicText;
  /**
   * @minItems 1
   */
  samples: [GoldPositionSample, ...GoldPositionSample[]];
  provenance: Provenance & {
    kind?: 'unknown';
  };
}
export interface GoldPositionSample {
  slot: string;
  role: PlayerRole;
  referenceOpponentSlot: string;
  centroid: {
    x: number;
    y: number;
  };
  axialProjectionTiles: number;
  classification: 'forward' | 'back';
  nearestOwnWallOrGateTiles: number;
  enemyFacingGateWallTiles: number;
  nearestOwnWallOrGateAcrossTiles: number;
  enemyFacingGateWallAcrossTiles: number;
}
export interface OpenGoldPositionReferenceGroup {
  status: 'unknown';
  unit: 'tiles';
  wallThicknessTiles: 0;
  version: PublicText;
  /**
   * @minItems 1
   */
  matchIds: [string, ...string[]];
  sampleMatchCount: number;
  isMultiSeedCalibrated: boolean;
  reason: PublicText;
  axisNoteZh: PublicText;
  /**
   * @minItems 1
   */
  samples: [OpenGoldPositionSample, ...OpenGoldPositionSample[]];
  provenance: Provenance & {
    kind?: 'unknown';
  };
}
export interface OpenGoldPositionSample {
  matchId: string;
  slot: string;
  role: PlayerRole;
  referenceOpponentSlot: string;
  centroid?: {
    x: number;
    y: number;
  };
  axialProjectionTiles: number;
  classification: 'forward' | 'back';
}
export interface BackGoldReference {
  status: 'unknown';
  range: null;
  unit: 'tiles';
  reason: PublicText;
  wallThicknessTiles: number;
  sample: {
    version: PublicText;
    matchId: string;
    playerLabelZh: PublicText;
    nearestSideWallTiles: number;
    enemyFacingGateWallTiles: number;
    nearestSideWallAcrossTiles: number;
    enemyFacingGateWallAcrossTiles: number;
    noteZh: PublicText;
  };
  provenance: Provenance & {
    kind?: 'unknown';
  };
}
export interface GoldExposureStats {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  forwardCount: number;
  backCount: number;
  totalSpawns: number;
  forwardRatio: number;
  sectorCounts: GoldExposureSectorCounts;
  sectorRatios: GoldExposureSectorRatios;
  axialProjectionQuantiles: SignedQuantileSummary;
  roleBreakdown?: {
    solo?: RoleGoldExposureSlice;
    flank?: RoleGoldExposureSlice;
    pocket?: RoleGoldExposureSlice;
  };
  dualForwardGoldRatio?: RatioSummary;
  mainStoneExposure?: {
    sectorCounts: GoldExposureSectorCounts;
    totalSpawns: number;
    forwardRatio: number;
  };
  provenance: Provenance;
}
export interface GoldExposureSectorCounts {
  forward: number;
  side: number;
  back: number;
}
export interface GoldExposureSectorRatios {
  forward: number;
  side: number;
  back: number;
}
export interface SignedQuantileSummary {
  p10: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
}
export interface RoleGoldExposureSlice {
  sampleMatchCount: number;
  observedCount: number;
  sectorCounts: GoldExposureSectorCounts;
  sectorRatios: GoldExposureSectorRatios;
  axialProjectionQuantiles: SignedQuantileSummary;
  awayFromCenterBackRatio?: RatioSummary;
}
export interface RatioSummary {
  count: number;
  total: number;
  ratio: number;
}
export interface ElevationProfile {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  base15TileSlopeRatio: DistanceQuantileSummary;
  mainGoldElevationContrast: MainGoldElevationContrast;
  tcLocalMaxDeficitTiles: DistanceQuantileSummary;
  midfieldMaxElevationRange: DistanceQuantileSummary;
  roleBreakdown?: {
    solo?: RoleElevationSlice;
    flank?: RoleElevationSlice;
    pocket?: RoleElevationSlice;
  };
  provenance: Provenance;
}
export interface MainGoldElevationContrast {
  higherCount: number;
  flatCount: number;
  lowerCount: number;
  totalSpawns: number;
  higherRatio: number;
  flatRatio: number;
  lowerRatio: number;
}
export interface RoleElevationSlice {
  sampleMatchCount: number;
  observedCount: number;
  base15TileSlopeRatio: DistanceQuantileSummary;
  mainGoldElevationContrast: MainGoldElevationContrast;
  tcLocalMaxDeficitTiles: DistanceQuantileSummary;
}
export interface EnclosureProfile {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  frontMainGoldNearestWallExt: DistanceQuantileSummary;
  nonFrontMainGoldNearestWallExt: DistanceQuantileSummary;
  frontMainGoldEnemyGateWallExt: DistanceQuantileSummary;
  nonFrontMainGoldEnemyGateWallExt?: DistanceQuantileSummary;
  mainStoneNearestWallExt: DistanceQuantileSummary;
  frontGoldWithin8Ratio: RatioSummary;
  frontGoldWithin10Ratio: RatioSummary;
  mainGoldSpilloverRatio: RatioSummary;
  secondaryGoldSpilloverRatio: RatioSummary;
  mainStoneSpilloverRatio: RatioSummary;
  outsideThirdGoldToWallExt?: DistanceQuantileSummary;
  outsideThirdGoldToOwnGate?: DistanceQuantileSummary;
  outsideSecondaryStoneToWallExt?: DistanceQuantileSummary;
  outsideSecondaryStoneToOwnGate?: DistanceQuantileSummary;
  insideWoodlineCount: DistanceQuantileSummary;
  insideTreeTiles: DistanceQuantileSummary;
  relicSplit1v1?: {
    split32Ratio: RatioSummary;
    split41Ratio: RatioSummary;
    split50Ratio: RatioSummary;
  };
  roleBreakdown?: {
    solo?: RoleEnclosureSlice;
    flank?: RoleEnclosureSlice;
    pocket?: RoleEnclosureSlice;
  };
  provenance: Provenance;
}
export interface RoleEnclosureSlice {
  sampleMatchCount: number;
  observedCount: number;
  frontMainGoldNearestWallExt: DistanceQuantileSummary;
  nonFrontMainGoldNearestWallExt: DistanceQuantileSummary;
  frontMainGoldEnemyGateWallExt: DistanceQuantileSummary;
  nonFrontMainGoldEnemyGateWallExt?: DistanceQuantileSummary;
  mainStoneNearestWallExt: DistanceQuantileSummary;
  frontGoldWithin8Ratio: RatioSummary;
  frontGoldWithin10Ratio: RatioSummary;
  mainGoldSpilloverRatio: RatioSummary;
  secondaryGoldSpilloverRatio: RatioSummary;
  mainStoneSpilloverRatio: RatioSummary;
  insideWoodlineCount: DistanceQuantileSummary;
  insideTreeTiles: DistanceQuantileSummary;
}
export interface OpennessProfile {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  ringInnerTiles: number;
  ringOuterTiles: number;
  sectorCount: number;
  blockedSectorRatio: DistanceQuantileSummary;
  maxContiguousOpenArcDeg: DistanceQuantileSummary;
  firstWoodlineTiles: DistanceQuantileSummary;
  secondWoodlineTiles: DistanceQuantileSummary;
  backWoodlinePresenceRatio: RatioSummary;
  baseCliffPresenceRatio: RatioSummary;
  huntBranchSplit: {
    deerRatio: RatioSummary;
    chickenRatio: RatioSummary;
    deerDistanceTiles?: DistanceQuantileSummary;
    chickenDistanceTiles?: DistanceQuantileSummary;
  };
  roleBreakdown?: {
    solo?: RoleOpennessSlice;
    flank?: RoleOpennessSlice;
    pocket?: RoleOpennessSlice;
  };
  provenance: Provenance;
}
export interface RoleOpennessSlice {
  sampleMatchCount: number;
  observedCount: number;
  blockedSectorRatio: DistanceQuantileSummary;
  maxContiguousOpenArcDeg: DistanceQuantileSummary;
  firstWoodlineTiles: DistanceQuantileSummary;
  secondWoodlineTiles: DistanceQuantileSummary;
  backWoodlinePresenceRatio: RatioSummary;
  baseCliffPresenceRatio: RatioSummary;
}
export interface ChokepointProfile {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  noiseTreeIslandMinKeepTiles: number;
  channelCount: DistanceQuantileSummary;
  extraChannelOccurrenceRatio: RatioSummary;
  mainChokeWidthTiles: DistanceQuantileSummary;
  sideChokeWidthTiles?: DistanceQuantileSummary;
  widthBucketRatios: {
    narrowLe6: RatioSummary;
    medium7To12: RatioSummary;
    wideGt12: RatioSummary;
  };
  chokePositionBias: DistanceQuantileSummary;
  detourRatio: DistanceQuantileSummary;
  thinForestWallTiles: DistanceQuantileSummary;
  homePondPresenceRatio: RatioSummary;
  shoreFishPerPond?: DistanceQuantileSummary;
  regularBoarCount: DistanceQuantileSummary;
  extraBoarCount: DistanceQuantileSummary;
  corridorWolfCount: DistanceQuantileSummary;
  allyFlankPocketConnectedRatio?: RatioSummary;
  revealMapBreakdown?: {
    normalMatchCount: number;
    exploredMatchCount: number;
  };
  provenance: Provenance;
}
export interface NomadProfile {
  sampleMatchCount: number;
  observedCount: number;
  isMultiSeedCalibrated: boolean;
  actualGridDimensionTiles: number;
  actionWindowSec: number;
  earlyDropoutCutoffSec: number;
  excludedEarlyDropoutSpawns: number;
  excludedNonThreeVilSpawns: number;
  villagerSpreadTiles: {
    minEdge: DistanceQuantileSummary;
    midEdge: DistanceQuantileSummary;
    maxEdge: DistanceQuantileSummary;
    centroidDistance: DistanceQuantileSummary;
    walkToTcMean: DistanceQuantileSummary;
    walkToTcMax: DistanceQuantileSummary;
  };
  mainIslandLandRatio: DistanceQuantileSummary;
  offIslandVillagerSpawnRatio: RatioSummary;
  tcDropFoundationSec: DistanceQuantileSummary;
  tcFirstVillagerQueueSec: DistanceQuantileSummary;
  tcAbandonRebuildRatio: RatioSummary;
  tcToCoastlineTiles: DistanceQuantileSummary;
  coastlineBandRatios: {
    coastalLe8: RatioSummary;
    nearCoast8To15: RatioSummary;
    inlandGt15: RatioSummary;
  };
  firstDockBuildSec: DistanceQuantileSummary;
  firstDockBuildRatio?: RatioSummary;
  dockToDeepFishWaterTiles: {
    nearest1: DistanceQuantileSummary;
    nearest2?: DistanceQuantileSummary;
    nearest3?: DistanceQuantileSummary;
  };
  nearestEnemyTcTiles: DistanceQuantileSummary;
  nearestEnemyTcWalkableTiles: DistanceQuantileSummary;
  nearestAllyTcTiles?: DistanceQuantileSummary;
  nearestAllyTcWalkableTiles?: DistanceQuantileSummary;
  closeDropRates: {
    under18PlayerRatio: RatioSummary;
    under18MatchRatio: RatioSummary;
    under25PlayerRatio: RatioSummary;
    under25MatchRatio: RatioSummary;
  };
  seaAreaRatio: DistanceQuantileSummary;
  coastlineTileCount: DistanceQuantileSummary;
  fisheryPerPlayer: {
    deepFishPerPlayer: DistanceQuantileSummary;
    shoreFishPerPlayer: DistanceQuantileSummary;
    usableLandTilesPerPlayer: DistanceQuantileSummary;
    coastlineToDeepFishTiles: DistanceQuantileSummary;
  };
  islandResourcesPerPlayer: {
    goldTilesPerPlayer: DistanceQuantileSummary;
    stoneTilesPerPlayer: DistanceQuantileSummary;
    relicCount: DistanceQuantileSummary;
    livestockPerPlayer: DistanceQuantileSummary;
    boarPerPlayer: DistanceQuantileSummary;
    deerPerPlayer: DistanceQuantileSummary;
    berriesPerPlayer: DistanceQuantileSummary;
    chickenPerPlayer?: DistanceQuantileSummary;
  };
  tc15TileReachable: {
    goldPresenceRatio: RatioSummary;
    stonePresenceRatio: RatioSummary;
    woodlinePresenceRatio: RatioSummary;
    shoreFishPresenceRatio: RatioSummary;
    nearestGoldTiles?: DistanceQuantileSummary;
    nearestStoneTiles?: DistanceQuantileSummary;
    nearestWoodlineTiles?: DistanceQuantileSummary;
    nearestShoreFishTiles?: DistanceQuantileSummary;
  };
  civBonusCaveatZh: PublicText;
  provenance: Provenance;
}
