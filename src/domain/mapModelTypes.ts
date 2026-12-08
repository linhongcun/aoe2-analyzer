/**
 * 多规模地图物理建模纯类型契约（Issue 1866 / Issue 1951）。
 * 零运行时代码，供 src/data/mapModels.ts、编译期 JSON 校验器及 mapModel / mapSpatial / mapAnalysis 共享，
 * 确保 src/data/mapModels.ts 与 src/domain/mapSpatial.ts 保持 100% CORE-free 与零 ECO 静态可达。
 */
import type { NaturalFoodConfig } from './customBuildPlanner/types';
import type {
  DistanceQuantileSummary,
  MapChokepointProfile,
  MapElevationProfile,
  MapEnclosureProfile,
  MapGoldExposureStats,
  MapNomadProfile,
  MapOpennessProfile,
  MapReplayManifestSummary,
  MapRoleSiteDistances,
  MapWalkableDistanceCompanion,
} from './mapProfileTypes';
import type { MapGoldPositionReferenceGroup, MapMatchSize, MapSizePreset, MapSpatialRoute, MapTeamLayout } from './mapSpatialTypes';

export type * from './mapProfileTypes';
export type * from './mapSpatialTypes';

export type ProvenanceKind = 'dat_fixed' | 'rms_script_bound' | 'modeled_estimate' | 'seed_measured' | 'unknown';
export type DistanceTier = 'min' | 'typical' | 'max';
export type MapHerdPresetId = 'sheep' | 'cow';
export type MapEnemyGoldPosition = 'unknown' | 'forward' | 'back';
export type DistanceMeasurementBasis = 'rms_script_radius' | 'straight_line_lower_bound' | 'walkable_path_bfs' | 'scenario_estimate';
export type EnclosedKind = 'open' | 'mixed_wall_forest' | 'full_wall' | 'forest_choke' | 'water_separated';
export type BuildSiteResourceKey = 'wood' | 'berries' | 'gold' | 'stone' | 'boar';

export interface Provenance {
  kind: ProvenanceKind;
  version: string;
  sourceRef: string;
  unit: string;
  conditions: string;
  summary: string;
  assumptions?: readonly string[];
}

export interface TileRange {
  min: number;
  typical: number;
  max: number;
}

export interface CountRange {
  min: number;
  typical: number;
  max: number;
}

export interface MapDistanceSampleDirection {
  /** 多局 1v1 样本每行所属官方对局号（可选，单局团战可省略） */
  readonly matchId?: string;
  readonly fromSlot?: string;
  readonly toSlot?: string;
  readonly labelZh: string;
  readonly tiles: number;
}

export interface MapDistanceReplaySampleGroup {
  readonly version: string;
  readonly matchIds: readonly string[];
  readonly manifestMapId?: string;
  readonly sampleMatchCount?: number;
  readonly observedCount?: number;
  readonly isMultiSeedCalibrated?: boolean;
  readonly measurementNoteZh: string;
  readonly directions: readonly MapDistanceSampleDirection[];
  readonly quantiles?: DistanceQuantileSummary;
  readonly manifestSummary?: MapReplayManifestSummary;
}

export interface KnownDistanceMetric {
  status: 'known';
  range: TileRange;
  unit: 'tiles';
  fromZh?: string;
  toZh?: string;
  measurementBasis?: DistanceMeasurementBasis;
  segmentBases?: readonly DistanceMeasurementBasis[];
  samples?: MapDistanceReplaySampleGroup;
  detourRatio?: DistanceQuantileSummary;
  walkableCompanion?: MapWalkableDistanceCompanion;
  provenance: Provenance;
}

export interface UnknownDistanceMetric {
  status: 'unknown';
  range: null;
  unit: 'tiles';
  reason: string;
  provenance: Provenance & { kind: 'unknown' };
}

export type DistanceMetric = KnownDistanceMetric | UnknownDistanceMetric;

export interface UnknownScalarMetric {
  status: 'unknown';
  value: null;
  unit: string;
  reason: string;
  provenance: Provenance & { kind: 'unknown' };
}

export interface MapModelsMeta {
  schemaVersion: 2;
  checkedAt: string;
  patch: string;
  datAnchor: {
    repo: string;
    commit: string;
    path: string;
    sha256: string;
    byteLength: number;
    publicUrl: string;
  };
  copyright: string;
}

export interface MapRmsAnchor {
  scriptFile: string;
  scriptVersion: string;
  sha256: string;
  steamAppId: number;
  steamBuildId: number;
  mapDepotId: number;
  mapManifestId: string;
  dataDepotId: number;
  dataManifestId: string;
  includes: readonly string[];
  publicNotes: string;
}

export interface BuildingFootprint {
  widthTiles: number;
  heightTiles: number;
  rangeMeasuredFrom: 'edge';
  provenance: Provenance;
}

export type NaturalFoodAmountRef =
  'eco.animals.sheep.food' | 'eco.civSupply.gurjaraMill.livestock.cow.food' | 'eco.animals.boar.food' | 'eco.animals.deer.food' | 'FORAGE_BUSH_FOOD';

export interface MapHerdPreset {
  readonly id: MapHerdPresetId;
  readonly labelZh: string;
  readonly shortLabelZh: string;
  readonly unitZh: string;
  readonly gaiaUnitId: number;
  readonly equivalentUnitIds?: readonly number[];
  readonly count: CountRange;
  readonly amountRef: 'eco.animals.sheep.food' | 'eco.civSupply.gurjaraMill.livestock.cow.food';
  readonly provenance: Provenance;
}

export interface MapBackGoldReference {
  readonly status: 'unknown';
  readonly range: null;
  readonly unit: 'tiles';
  readonly reason: string;
  readonly wallThicknessTiles: number;
  readonly sample: {
    readonly version: string;
    readonly matchId: string;
    readonly playerLabelZh: string;
    readonly nearestSideWallTiles: number;
    readonly enemyFacingGateWallTiles: number;
    readonly nearestSideWallAcrossTiles: number;
    readonly enemyFacingGateWallAcrossTiles: number;
    readonly noteZh: string;
  };
  readonly provenance: Provenance & { kind: 'unknown' };
}

export interface MapNaturalFoodEntry {
  entityId: number;
  count: CountRange;
  amountRef: NaturalFoodAmountRef;
  themeSubstitutable: boolean;
  provenance: Provenance;
}

export interface MapMineCluster {
  id: string;
  label: string;
  tiles: number;
  requestedRadiusFromPlayer: TileRange;
  provenance: Provenance;
}

export interface MapZoneMineralSpec {
  gaiaEntityId: number;
  perTileAmount: number;
  perTileProvenance: Provenance;
  clusters: readonly MapMineCluster[];
  boundaryNote: string;
  spilloverRatio?: UnknownScalarMetric;
}

export interface MapDistances {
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
  /** 开放图双方城镇中心占地边缘直线下界（格）；闭图省略 */
  readonly ownTcToEnemyTcTiles?: DistanceMetric;
  /** 己方城镇中心至较近备用金占地边缘直线下界（格）；闭图省略 */
  readonly secondaryGoldFromTcTiles?: DistanceMetric;
  /** 己方主金至较近备用金占地边缘直线下界（格），供 Issue 1954 骚扰转矿消费；闭图省略 */
  readonly mainGoldToSecondaryGoldTiles?: DistanceMetric;
  /** 可推猎物（鹿系）距 TC 距离（格）；按需落库 */
  readonly siteDeerFromTcTiles?: DistanceMetric;
  /** 不可推野鸡距 TC 距离（格）；按需落库 */
  readonly siteChickenFromTcTiles?: DistanceMetric;
  /** 第 2 近有效林缘距 TC 距离（格）；按需落库 */
  readonly secondWoodFromTcTiles?: DistanceMetric;
}

export interface MapPhysicalModel {
  mapId: string;
  matchSize: MapMatchSize;
  name: string;
  en: string;
  playerCount: 2 | 4 | 6 | 8;
  sizePreset: MapSizePreset;
  checkedAt: string;
  teamLayout: MapTeamLayout;
  rmsAnchor: MapRmsAnchor;
  topology: {
    widthTiles: number;
    heightTiles: number;
    dimensionsProvenance: Provenance;
    hasWater: boolean;
    waterProvenance: Provenance;
    enclosedKind: EnclosedKind;
    wallThicknessTiles: number;
    wallThicknessProvenance: Provenance;
    scriptWallRadiusTiles: {
      value: number;
      isWalkableDistance: false;
      provenance: Provenance;
    };
    backForestCuttable: boolean;
    backForestCuttableProvenance: Provenance;
    wallForestClosureRatio: UnknownScalarMetric;
    gatePlacement: UnknownScalarMetric;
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
  buildingFootprints: Readonly<Record<string, BuildingFootprint>>;
  zones: {
    inside: {
      naturalFood: {
        sheep: MapNaturalFoodEntry;
        boar: MapNaturalFoodEntry;
        berries: MapNaturalFoodEntry;
        deer: MapNaturalFoodEntry;
        defaultHerd?: MapHerdPresetId;
        herdPresets?: readonly MapHerdPreset[];
      };
      gold: MapZoneMineralSpec;
      stone: MapZoneMineralSpec;
      wood: {
        hasStragglerTrees: boolean;
        hasBackForest: boolean;
        woodTotal: UnknownScalarMetric;
      };
    };
    outsideNear: {
      gold: MapZoneMineralSpec;
      stone: MapZoneMineralSpec;
      hasOuterForest: boolean;
    };
    center: {
      relicCount: number;
      relicMinDistanceFromPlayerTiles: number;
      relicTempMinSpacingTiles?: number;
      relicMinEdgeDistanceTiles?: number;
      relicProvenance: Provenance;
      relicPlacementNote: string;
      hasNeutralExpansionMines: boolean;
      neutralMinesClustersPerResource?: number;
      neutralMinesTilesPerCluster?: number;
      neutralMinesMinDistanceFromPlayerTiles?: number;
      neutralMinesNote: string;
    };
  };
  distances: MapDistances;
  roleSiteDistances?: MapRoleSiteDistances;
  spatialRoutes?: readonly MapSpatialRoute[];
  goldPositionSamples?: MapGoldPositionReferenceGroup;
  backGoldReference?: MapBackGoldReference;
  goldExposureStats?: MapGoldExposureStats;
  elevationProfile?: MapElevationProfile;
  enclosureProfile?: MapEnclosureProfile;
  opennessProfile?: MapOpennessProfile;
  chokepointProfile?: MapChokepointProfile;
  nomadProfile?: MapNomadProfile;
}

export interface MapModelsData {
  meta: MapModelsMeta;
  maps: readonly MapPhysicalModel[];
}

export interface NaturalFoodDecayRates {
  sheep: number;
  boar: number;
  berries: number;
  deer: number;
}

export interface MapBarrierPermissions {
  civ: string;
  initialPresetWall: boolean;
  initialPresetGate: boolean;
  presetWallBuildingId: number | null;
  presetGateBuildingId: number | null;
  canBuildAdditionalWall: boolean;
  canBuildAdditionalGate: boolean;
  /** 供 Issue 1868 圣物卡：能否新建石墙围圣物（等同 canBuildAdditionalWall） */
  canWallRelicsWithStone: boolean;
  presetVsBuildCaveat: string | null;
}

export interface MapStartingAssetSummary {
  civ: string;
  townCenterBuildingId: number;
  townCenterCount: number;
  villagerUnitId: number;
  startingVillagers: number;
  startingScoutUnitId: number | null;
  scoutCount: number;
  startingResourceDeltas: { food: number; wood: number; gold: number; stone: number };
  noHousesRequired: boolean;
  barriers: MapBarrierPermissions;
}

export interface ResolvedRelicEscortUnit {
  unitId: number | null;
  isFallback: boolean;
  note: string | null;
}

export interface ZoneFoodItemSummary {
  kind: 'sheep' | 'boar' | 'berries' | 'deer';
  entityId: number;
  count: CountRange;
  unitFood: number;
  decayRate: number;
  grossFood: TileRange;
  estimatedGatherableFood: TileRange;
  themeSubstitutable: boolean;
  provenance: Provenance;
}

export interface ZoneMineralSummary {
  gaiaEntityId: number;
  perTileAmount: number;
  totalTiles: number;
  nominalAmount: number;
  clusters: readonly (MapMineCluster & { nominalAmount: number })[];
  boundaryNote: string;
  perTileProvenance: Provenance;
  spilloverRatio?: UnknownScalarMetric;
}

export interface MapHerdPresetSummary {
  readonly id: MapHerdPresetId;
  readonly shortLabelZh: string;
  readonly unitZh: string;
  readonly count: number;
  readonly unitFood: number;
  readonly grossFood: number;
  readonly netFoodTypical: number;
}

export interface MapZoneResourceSummary {
  mapId: string;
  civ: string | null;
  herd: MapHerdPresetId;
  herdPreset: MapHerdPresetSummary | null;
  decayRates: NaturalFoodDecayRates;
  decayProvenance: Provenance;
  inside: {
    naturalFoodItems: readonly ZoneFoodItemSummary[];
    grossFood: TileRange;
    estimatedGatherableFood: TileRange;
    civAdjustedNetFood: TileRange | null;
    gold: ZoneMineralSummary;
    stone: ZoneMineralSummary;
    wood: { hasStragglerTrees: boolean; hasBackForest: boolean; woodTotal: UnknownScalarMetric };
  };
  outsideNear: {
    gold: ZoneMineralSummary;
    stone: ZoneMineralSummary;
    hasOuterForest: boolean;
  };
  center: MapPhysicalModel['zones']['center'];
}

export interface MapMineralCapConstraint {
  nominalAmount: number | null;
  tileCount: number | null;
  perTileAmount: number | null;
  provenance: Provenance;
  boundaryNote: string;
}

export interface MapBuildConstraints {
  mapId: string;
  hasWater: boolean;
  enclosedKind: EnclosedKind;
  freeEarlyEnclosure: boolean;
  backForestCuttable: boolean;
  barriers: MapBarrierPermissions;
  naturalFood: NaturalFoodConfig;
  insideGoldCap: MapMineralCapConstraint;
  insideStoneCap: MapMineralCapConstraint;
  /** 键集严格对齐 Issue 1869 SimParams.siteDistances（wood / berries / gold / stone / boar） */
  siteDistanceTiles?: Partial<Record<BuildSiteResourceKey, DistanceMetric>>;
}
