/** 自定义开局规划器公共入口（纯领域门面）。 */
export { solveCustomBuildPlan, solveCustomBuildPlan as planCustomBuild } from './customBuildPlanner/solver';
export { validateCustomBuildGoal, normalizeCivBuilding } from './customBuildPlanner/validateGoal';
export { computeSteadyState, naturalFoodBudget, farmCapacityModel, FORAGE_BUSH_FOOD } from './customBuildPlanner/steadyState';
export { generateCandidateOrder } from './customBuildPlanner/planGenerator';
export { makeCustomSimOptions } from './customBuildPlanner/planHelpers';
export { CUSTOM_BUILD_SCHEMA_VERSION } from './customBuildPlanner/types';
export type {
  BuilderPlan,
  CustomBuildGoal,
  CustomBuildOverrides,
  CustomFarmConfig,
  CustomPhase,
  CustomPhaseSplits,
  CustomBuildPlanResult,
  CustomBuildPlannerContext,
  CustomCivSupport,
  CustomMilestones,
  CustomSimOptions,
  CustomTimelineTrace,
  CustomSteadyProductionSlot,
  FarmCapacityModel,
  FoodBudgetReport,
  GoalValidationError,
  IterationTraceRow,
  MilestoneBuildingGoal,
  NaturalFoodConfig,
  NormalizedCustomBuildGoal,
  PlanAttemptSummary,
  PlanBlocker,
  PlanParams,
  PlannerRunOptions,
  PopSnapshot,
  SlotVerification,
  SteadyProductionGoal,
  SteadyProductionLineSummary,
  SteadyStateSummary,
  ValidationResult,
} from './customBuildPlanner/types';
