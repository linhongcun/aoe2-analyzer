/**
 * 1v1 地图纯领域分析引擎对外冻结公开入口（Issue 1866）。
 * 统一转出全部类型、常量与分析函数，内部拆分为 Types / Travel / Combat / Eco 四个子模块。
 */
export type {
  BreachLedgerInput,
  BreachLedgerResult,
  BreachStatus,
  DefenderWallCaveat,
  ForwardDropInput,
  ForwardDropLedgerResult,
  ForwardDropStatus,
  MapAnalysisContext,
  RangeCoverageInput,
  RangeCoverageResult,
  RangeCoverageStatus,
  RelicControlInput,
  RelicControlLedgerResult,
  RelicControlStatus,
  RelicInvestment,
  RelicPaybackSummary,
  ScoutWallReachResult,
  SpatialRouteTravelTimeInput,
  SpatialRouteTravelTimeResult,
  TravelLegInput,
  TravelLegResult,
  TravelTimeInput,
  TravelTimeResult,
} from './mapAnalysisTypes';

export {
  calculateScoutWallReachTime,
  calculateSpatialRouteTravelTime,
  calculateTravelTime,
  createMapAnalysisContext,
  MAP_GAME_SPEED_STANDARD,
} from './mapAnalysisTravel';

export {
  ARENA_BREACH_CANDIDATE_UNIT_IDS,
  calculateBreachLedger,
  detectDefenderWallCaveats,
  evaluateBreachOptions,
  evaluateRangeCoverage,
} from './mapAnalysisCombat';

export { calculateForwardDropLedger, calculateRelicControlLedger } from './mapAnalysisEco';

export {
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  dedupeDefenderCaveats,
  selectDisplayBreachRows,
  type BreachDisplayRow,
  type BreachRowKind,
  type DedupedDefenderCaveat,
} from './mapAnalysisDisplay';
