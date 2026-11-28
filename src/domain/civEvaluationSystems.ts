/**
 * Issue 1563 / Issue 1564 / Issue 1565: Thin acyclic barrel re-exporting Monk and Defense evaluators.
 * Preserves existing import paths in civEvaluation.ts and unit tests while keeping each module well below 500 lines.
 */
export {
  DEF_TECH_IDS,
  effectiveBuildingAge,
  evaluateDefenseAxis,
  garrisonArrowsFor,
  simulateUniqueDefBuilding,
  UNIQUE_DEF_BLDG_IDS,
  type UniqueDefSimResult,
} from './civEvaluationDefense';
export { evaluateMonkAxis, MONK_DIFF_TECH_IDS, RELIGIOUS_UNIT_IDS, WARRIOR_PRIEST_ID } from './civEvaluationMonk';
