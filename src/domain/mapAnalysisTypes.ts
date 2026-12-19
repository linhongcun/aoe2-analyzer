/** 1v1 地图分析引擎纯类型契约（零运行时代码）。 */
import type { Core } from '../data';
import type { ConstructionConfig, ConstructionResult, ConstructionTask } from './construction';
import type { BuildingFootprint, DistanceMetric, DistanceTier, TileRange } from './mapModelTypes';
import type { RelicAtheism, RelicIncomeConfig, RelicIncomeData, RelicIncomeResult } from './relicIncome';
import type { SiegeConfig, SiegeResult, SiegeTargetAge } from './siege';
import type { SimContext } from './simulator';
import type { Cost, Trees } from './types';
import type { UnitCostResult } from './unitCost';

export interface MapAnalysisContext { core: Core; trees: Trees; simCtx?: SimContext; }

export interface TravelLegInput {
  unitId: number; civ: string; age: 1 | 2 | 3 | 4; distance: DistanceMetric;
  techIds?: readonly number[]; effectiveSpeedOverride?: number;
}
export interface TravelTimeInput { mode: 'one_way' | 'round_trip'; outbound: TravelLegInput; returnLeg?: TravelLegInput; }
export interface TravelLegResult {
  unitId: number; effectiveSpeed: number | null; appliedTechIds: readonly number[]; droppedTechIds: readonly number[];
  distance: DistanceMetric; gameSeconds: TileRange | null; realSeconds: TileRange | null;
}
export interface TravelTimeResult {
  status: 'known' | 'unknown' | 'invalid'; mode: 'one_way' | 'round_trip'; outbound: TravelLegResult;
  returnLeg: TravelLegResult | null; gameSeconds: TileRange | null; realSeconds: TileRange | null; reason: string | null;
}
export interface ScoutWallReachResult { civ: string; age: 1 | 2 | 3 | 4; scoutUnitId: number | null; travel: TravelTimeResult; }

export type RangeCoverageStatus = 'covered' | 'seedDependent' | 'outOfRange' | 'unknown' | 'unavailable';
export interface RangeCoverageInput {
  buildingId: number; civ: string; age: 1 | 2 | 3 | 4; techIds?: readonly number[];
  targetDistanceInsideWall: DistanceMetric; wallThicknessTiles?: number;
  wallExternalSetbackTiles?: number; buildingFootprint?: BuildingFootprint | null;
}
export interface RangeCoverageResult {
  status: RangeCoverageStatus; buildingId: number; civ: string; age: 1 | 2 | 3 | 4;
  effectiveRange: number | null; appliedTechIds: readonly number[]; droppedTechIds: readonly number[];
  wallThicknessTiles: number; wallExternalSetbackTiles: number; buildingFootprint: BuildingFootprint | null;
  targetDistanceInsideWall: DistanceMetric; effectiveShotDistance: TileRange | null; marginTiles: TileRange | null;
  marginByDistanceTier: Readonly<Record<DistanceTier, number>> | null;
  coveredByDistanceTier: Readonly<Record<DistanceTier, boolean>> | null;
  geometryAssumptions: readonly string[]; reason: string | null;
}

export type BreachStatus = 'supported' | 'unsupported' | 'unavailable';
export interface DefenderWallCaveat {
  kind: 'defender_civ_hp_bonus' | 'defender_unique_tech_bonus'; civ: string;
  techId?: number; techZh?: string; genericHp: number; defenderHp: number; message: string;
}
export interface BreachLedgerInput {
  attackerCiv: string; attackerAge: 1 | 2 | 3 | 4; defenderCiv?: string; defenderAge: SiegeTargetAge;
  targetBuildingId: number; unitId: number; count?: number; travelDistance: DistanceMetric;
  attackerTechIds?: readonly number[]; defenderArmorTechIds?: readonly number[];
}
export interface BreachLedgerResult {
  breachStatus: BreachStatus; unitId: number; count: number; attackerCiv: string; attackerAge: 1 | 2 | 3 | 4;
  defenderCiv: string | null; defenderAge: SiegeTargetAge; targetBuildingId: number; siegeToolSupported: boolean;
  effectiveSpeed: number | null; travel: TravelTimeResult | null; unitCost: UnitCostResult | null;
  totalTrainingCost: Cost | null; costScopeNote: string; targetHp: number | null;
  breachSeconds: number | null; breachRealSeconds: number | null; totalSeconds: TileRange | null; totalRealSeconds: TileRange | null;
  appliedSpeedTechIds: readonly number[]; appliedSiegeTechIds: readonly number[]; droppedTechIds: readonly number[];
  siegeConfig: SiegeConfig | null; siegeResult: SiegeResult | null; defenderCaveats: readonly DefenderWallCaveat[]; reason: string | null;
}

export type ForwardDropStatus = 'ok' | 'unknown_travel' | 'unavailable' | 'invalid';
export interface ForwardDropInput {
  civ: string; age: 1 | 2 | 3 | 4; buildingId: number; builders: number; travelDistance: DistanceMetric;
  hasTownCenter?: boolean; techIds?: readonly number[]; originalTask?: ConstructionTask;
  gatherWalkTiles?: number; gatherFarmTiles?: number; baselineBuilders?: number;
}
export interface ForwardDropLedgerResult {
  status: ForwardDropStatus; civ: string; age: 1 | 2 | 3 | 4; buildingId: number; builders: number;
  originalTask: ConstructionTask; gatherWalkTiles: number; villagerSpeed: number | null; travel: TravelTimeResult | null;
  travelSeconds: TileRange | null; travelVillagerSeconds: TileRange | null; travelForgone: TileRange | null;
  buildSeconds: number | null; buildVillagerSeconds: number | null; buildForgone: number | null;
  totalSeconds: TileRange | null; totalRealSeconds: TileRange | null; totalVillagerSeconds: TileRange | null;
  totalForgone: TileRange | null; gatherRatePerSec: number | null; baseBuildingCost: Cost | null;
  buildingCost: UnitCostResult | null; effectiveBuildingCost: Cost | null;
  constructionConfig: ConstructionConfig | null; constructionResult: ConstructionResult | null;
  errors: readonly string[]; warnings: readonly string[];
}

export type RelicControlStatus = 'valid' | 'paused' | 'invalid';
export interface RelicInvestment { Food?: number; Wood?: number; Gold?: number; Stone?: number; }
export interface RelicControlInput {
  relicData: RelicIncomeData; civ: string; age?: 1 | 2 | 3 | 4; opponentCiv?: string;
  relicCount: number; holdMinutes: number; grandTrunkRoad?: boolean; atheism?: RelicAtheism;
  monkTechIds?: readonly number[]; escortTechIds?: readonly number[];
  distances: { outboundToRelic: DistanceMetric; returnToMonastery?: DistanceMetric; escortToRelic?: DistanceMetric };
  investment?: RelicInvestment;
}
export interface RelicPaybackSummary {
  goldInvestment: number; nonGoldInvestment: Partial<Record<'Food' | 'Wood' | 'Stone', number>>;
  postDepositGoldPaybackMinutes: number | null; endToEndGoldPaybackMinutes: TileRange | null;
  postDepositFoodPaybackMinutes: number | null; endToEndFoodPaybackMinutes: TileRange | null;
  crossResourceNote: string;
}
export interface RelicControlLedgerResult {
  status: RelicControlStatus; civ: string; age: 1 | 2 | 3 | 4; relicCount: number; holdMinutes: number;
  collection: {
    monkAvailableAtAge: boolean; monkOutboundUnitId: 125; monkReturnUnitId: 286;
    carryingRelicRuleNote: string; depositStartRuleNote: string; monkRoundTrip: TravelTimeResult;
    firstRelicCollectionSec: TileRange | null;
    escortUnit: { unitId: number | null; isFallback: boolean; note: string | null };
    escortTravel: TravelTimeResult | null;
  };
  income: RelicIncomeResult;
  civHighlights: {
    burmeseRelicsVisibleAtStart: boolean; armenianFreeRelicNote: string | null; opponentHunsAtheismWarning: string | null;
    lithuanianAttackBonus: { bonus: number; cap: number; thresholds: readonly number[]; applicableUnitIds: readonly number[] } | null;
  };
  payback: RelicPaybackSummary | null; relicIncomeConfig: RelicIncomeConfig | null;
  errors: readonly string[]; warnings: readonly string[];
}
