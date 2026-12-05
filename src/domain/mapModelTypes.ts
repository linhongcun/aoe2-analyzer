/**
 * 1v1 地图物理建模纯类型契约（Issue 1866）。
 * 零运行时代码，供 src/data/mapModels.ts、编译期 JSON 校验器及 mapModel / mapAnalysis 共享，
 * 确保 src/data/mapModels.ts 保持 100% CORE-free。
 */
import type { NaturalFoodConfig } from './customBuildPlanner/types';

export type ProvenanceKind = 'dat_fixed' | 'rms_script_bound' | 'modeled_estimate' | 'unknown';
export type DistanceTier = 'min' | 'typical' | 'max';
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

export interface KnownDistanceMetric {
  status: 'known';
  range: TileRange;
  unit: 'tiles';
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
  schemaVersion: 1;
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

export type NaturalFoodAmountRef = 'eco.animals.sheep.food' | 'eco.animals.boar.food' | 'eco.animals.deer.food' | 'FORAGE_BUSH_FOOD';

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
}

export interface MapPhysicalModel {
  mapId: string;
  name: string;
  en: string;
  playerCount: 2;
  sizePreset: 'tiny';
  checkedAt: string;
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
      relicProvenance: Provenance;
      relicPlacementNote: string;
      hasNeutralExpansionMines: boolean;
      neutralMinesNote: string;
    };
  };
  distances: MapDistances;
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

export interface MapZoneResourceSummary {
  mapId: string;
  civ: string | null;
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
  center: {
    relicCount: number;
    relicMinDistanceFromPlayerTiles: number;
    relicProvenance: Provenance;
    relicPlacementNote: string;
    hasNeutralExpansionMines: boolean;
    neutralMinesNote: string;
  };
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
