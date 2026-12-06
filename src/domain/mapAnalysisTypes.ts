/**
 * 1v1 地图分析引擎纯类型契约（Issue 1866）。
 * 零运行时代码，供 mapAnalysisTravel / mapAnalysisCombat / mapAnalysisEco 与 mapAnalysis barrel 共享。
 */
import type { Core } from '../data';
import type { ConstructionConfig, ConstructionResult, ConstructionTask } from './construction';
import type {
  BuildingFootprint,
  DistanceMetric,
  DistanceTier,
  MapMatchSize,
  MapPlayerRole,
  MapSpatialRoute,
  MapSpatialRouteId,
  TileRange,
} from './mapModelTypes';
import type { RelicAtheism, RelicIncomeConfig, RelicIncomeData, RelicIncomeResult } from './relicIncome';
import type { SiegeConfig, SiegeResult, SiegeTargetAge } from './siege';
import type { SimContext } from './simulator';
import type { Cost, Trees } from './types';
import type { UnitCostResult } from './unitCost';

export interface MapAnalysisContext {
  core: Core;
  trees: Trees;
  simCtx?: SimContext;
}

export interface TravelLegInput {
  unitId: number;
  civ: string;
  age: 1 | 2 | 3 | 4;
  distance: DistanceMetric;
  techIds?: readonly number[];
  /** 可选自定义移速覆盖（用于明确复用的同速实体，如 286 沿用 125）；缺省时由 simulator.ts 计算 */
  effectiveSpeedOverride?: number;
}

export interface TravelTimeInput {
  mode: 'one_way' | 'round_trip';
  outbound: TravelLegInput;
  /** round_trip 模式下缺省时沿用 outbound */
  returnLeg?: TravelLegInput;
}

export interface TravelLegResult {
  unitId: number;
  effectiveSpeed: number | null;
  appliedTechIds: readonly number[];
  droppedTechIds: readonly number[];
  distance: DistanceMetric;
  gameSeconds: TileRange | null;
  realSeconds: TileRange | null;
}

export interface TravelTimeResult {
  status: 'known' | 'unknown' | 'invalid';
  mode: 'one_way' | 'round_trip';
  outbound: TravelLegResult;
  returnLeg: TravelLegResult | null;
  gameSeconds: TileRange | null;
  realSeconds: TileRange | null;
  reason: string | null;
}

export interface ScoutWallReachResult {
  civ: string;
  age: 1 | 2 | 3 | 4;
  scoutUnitId: number | null;
  travel: TravelTimeResult;
}

export interface SpatialRouteTravelTimeInput {
  readonly role?: MapPlayerRole;
  readonly routeId: MapSpatialRouteId;
  readonly unitId: number;
  readonly civ: string;
  readonly age: 1 | 2 | 3 | 4;
  readonly mode?: 'one_way' | 'round_trip';
  readonly techIds?: readonly number[];
  readonly effectiveSpeedOverride?: number;
}

export interface SpatialRouteTravelTimeResult {
  readonly status: 'known' | 'unknown' | 'invalid';
  readonly mapId: string;
  readonly matchSize: MapMatchSize;
  readonly role: MapPlayerRole | null;
  readonly routeId: MapSpatialRouteId;
  readonly route: MapSpatialRoute | null;
  readonly travel: TravelTimeResult | null;
  readonly reason: string | null;
}

export type RangeCoverageStatus = 'covered' | 'seedDependent' | 'outOfRange' | 'unknown' | 'unavailable';

export interface RangeCoverageInput {
  buildingId: number;
  civ: string;
  age: 1 | 2 | 3 | 4;
  techIds?: readonly number[];
  targetDistanceInsideWall: DistanceMetric;
  wallThicknessTiles?: number;
  wallExternalSetbackTiles?: number;
  buildingFootprint?: BuildingFootprint | null;
}

export interface RangeCoverageResult {
  status: RangeCoverageStatus;
  buildingId: number;
  civ: string;
  age: 1 | 2 | 3 | 4;
  effectiveRange: number | null;
  appliedTechIds: readonly number[];
  droppedTechIds: readonly number[];
  wallThicknessTiles: number;
  wallExternalSetbackTiles: number;
  buildingFootprint: BuildingFootprint | null;
  targetDistanceInsideWall: DistanceMetric;
  effectiveShotDistance: TileRange | null;
  /** 单调递增盈余/缺口区间：{ min: rng - dMax, typical: rng - dTypical, max: rng - dMin } */
  marginTiles: TileRange | null;
  /** 按布局档位索引的盈余/缺口：{ min: rng - dMin, typical: rng - dTypical, max: rng - dMax } */
  marginByDistanceTier: Readonly<Record<DistanceTier, number>> | null;
  coveredByDistanceTier: Readonly<Record<DistanceTier, boolean>> | null;
  geometryAssumptions: readonly string[];
  reason: string | null;
}

export type BreachStatus = 'supported' | 'unsupported' | 'unavailable';

export interface DefenderWallCaveat {
  kind: 'defender_civ_hp_bonus' | 'defender_unique_tech_bonus';
  civ: string;
  techId?: number;
  techZh?: string;
  genericHp: number;
  defenderHp: number;
  message: string;
}

export interface BreachLedgerInput {
  attackerCiv: string;
  attackerAge: 1 | 2 | 3 | 4;
  defenderCiv?: string;
  defenderAge: SiegeTargetAge;
  targetBuildingId: number;
  unitId: number;
  count?: number;
  travelDistance: DistanceMetric;
  attackerTechIds?: readonly number[];
  defenderArmorTechIds?: readonly number[];
}

export interface BreachLedgerResult {
  breachStatus: BreachStatus;
  unitId: number;
  count: number;
  attackerCiv: string;
  attackerAge: 1 | 2 | 3 | 4;
  defenderCiv: string | null;
  defenderAge: SiegeTargetAge;
  targetBuildingId: number;
  /** false 时下游 Issue 1867 / Issue 1868 严禁生成 #/siege?unit=... 深链 */
  siegeToolSupported: boolean;
  effectiveSpeed: number | null;
  travel: TravelTimeResult | null;
  /** 仅含有效训练造价，不含研究费与建筑费 */
  unitCost: UnitCostResult | null;
  totalTrainingCost: Cost | null;
  costScopeNote: string;
  targetHp: number | null;
  breachSeconds: number | null;
  breachRealSeconds: number | null;
  totalSeconds: TileRange | null;
  totalRealSeconds: TileRange | null;
  appliedSpeedTechIds: readonly number[];
  appliedSiegeTechIds: readonly number[];
  droppedTechIds: readonly number[];
  /** 仅当 siegeToolSupported === true 时非空；可直接传给 encodeSiege 生成 #/siege 深链 */
  siegeConfig: SiegeConfig | null;
  siegeResult: SiegeResult | null;
  defenderCaveats: readonly DefenderWallCaveat[];
  reason: string | null;
}

export type ForwardDropStatus = 'ok' | 'unknown_travel' | 'unavailable' | 'invalid';

export interface ForwardDropInput {
  civ: string;
  age: 1 | 2 | 3 | 4;
  buildingId: number;
  builders: number;
  travelDistance: DistanceMetric;
  /** 默认 true（竞技场开局已完成首座 TC） */
  hasTownCenter?: boolean;
  techIds?: readonly number[];
  /** 默认 ''（不计停采） */
  originalTask?: ConstructionTask;
  /** 原采集任务交仓距离，默认 3（传给 construction.ts 的 walk，与行军距离严格隔离） */
  gatherWalkTiles?: number;
  /** 原农田采集距离，默认 0 */
  gatherFarmTiles?: number;
  /** 基准施工人数，默认 1 */
  baselineBuilders?: number;
}

export interface ForwardDropLedgerResult {
  status: ForwardDropStatus;
  civ: string;
  age: 1 | 2 | 3 | 4;
  buildingId: number;
  builders: number;
  originalTask: ConstructionTask;
  gatherWalkTiles: number;
  villagerSpeed: number | null;
  travel: TravelTimeResult | null;
  travelSeconds: TileRange | null;
  travelVillagerSeconds: TileRange | null;
  travelForgone: TileRange | null;
  buildSeconds: number | null;
  buildVillagerSeconds: number | null;
  buildForgone: number | null;
  totalSeconds: TileRange | null;
  totalRealSeconds: TileRange | null;
  totalVillagerSeconds: TileRange | null;
  totalForgone: TileRange | null;
  gatherRatePerSec: number | null;
  /** 目录基础建筑造价（仅保留正值资源键，剔除如 Wood: 0） */
  baseBuildingCost: Cost | null;
  /** 文明折后完整造价结果：调用 unitCost(building, civ, age, []) */
  buildingCost: UnitCostResult | null;
  /** 文明折后生效造价（仅保留正值资源键） */
  effectiveBuildingCost: Cost | null;
  /** 可直接传给 encodeConstruction 生成完整 11 键 /construction 深链 */
  constructionConfig: ConstructionConfig | null;
  constructionResult: ConstructionResult | null;
  errors: readonly string[];
  warnings: readonly string[];
}

export type RelicControlStatus = 'valid' | 'paused' | 'invalid';

export interface RelicInvestment {
  Food?: number;
  Wood?: number;
  Gold?: number;
  Stone?: number;
}

export interface RelicControlInput {
  relicData: RelicIncomeData;
  civ: string;
  age?: 1 | 2 | 3 | 4;
  opponentCiv?: string;
  relicCount: number;
  holdMinutes: number;
  grandTrunkRoad?: boolean;
  atheism?: RelicAtheism;
  monkTechIds?: readonly number[];
  escortTechIds?: readonly number[];
  distances: {
    outboundToRelic: DistanceMetric;
    returnToMonastery?: DistanceMetric;
    escortToRelic?: DistanceMetric;
  };
  investment?: RelicInvestment;
}

export interface RelicPaybackSummary {
  goldInvestment: number;
  nonGoldInvestment: Partial<Record<'Food' | 'Wood' | 'Stone', number>>;
  postDepositGoldPaybackMinutes: number | null;
  endToEndGoldPaybackMinutes: TileRange | null;
  postDepositFoodPaybackMinutes: number | null;
  endToEndFoodPaybackMinutes: TileRange | null;
  crossResourceNote: string;
}

export interface RelicControlLedgerResult {
  status: RelicControlStatus;
  civ: string;
  age: 1 | 2 | 3 | 4;
  relicCount: number;
  holdMinutes: number;
  collection: {
    monkAvailableAtAge: boolean;
    monkOutboundUnitId: 125;
    monkReturnUnitId: 286;
    carryingRelicRuleNote: string;
    depositStartRuleNote: string;
    monkRoundTrip: TravelTimeResult;
    firstRelicCollectionSec: TileRange | null;
    escortUnit: { unitId: number | null; isFallback: boolean; note: string | null };
    escortTravel: TravelTimeResult | null;
  };
  income: RelicIncomeResult;
  civHighlights: {
    burmeseRelicsVisibleAtStart: boolean;
    armenianFreeRelicNote: string | null;
    opponentHunsAtheismWarning: string | null;
    lithuanianAttackBonus: {
      bonus: number;
      cap: number;
      thresholds: readonly number[];
      applicableUnitIds: readonly number[];
    } | null;
  };
  payback: RelicPaybackSummary | null;
  /** 可直接传给 encodeRelicIncome 生成完整 7 键 /relic-income 深链；target 固定为 '0' */
  relicIncomeConfig: RelicIncomeConfig;
  errors: readonly string[];
  warnings: readonly string[];
}
