/** 1v1 地图纯领域分析引擎对外冻结公开入口。 */
export type * from './mapAnalysisTypes';
export { calculateScoutWallReachTime, calculateTravelTime, createMapAnalysisContext, MAP_GAME_SPEED_STANDARD } from './mapAnalysisTravel';
export {
  ARENA_BREACH_CANDIDATE_UNIT_IDS, GENERIC_BREACH_UNIT_IDS, calculateBreachLedger,
  detectDefenderWallCaveats, evaluateBreachOptions, evaluateRangeCoverage,
} from './mapAnalysisCombat';
export { calculateForwardDropLedger, calculateRelicControlLedger } from './mapAnalysisEco';
export {
  buildSafeConstructionLink, buildSafeRelicLink, buildSafeSiegeLink, dedupeDefenderCaveats,
  selectDisplayBreachRows, type BreachDisplayRow, type BreachRowKind, type DedupedDefenderCaveat,
} from './mapAnalysisDisplay';
