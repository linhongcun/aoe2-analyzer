/** 自定义开局规划器公共入口（纯领域门面）。 */
export { solveCustomBuildPlan, solveCustomBuildPlan as planCustomBuild } from './customBuildPlanner/solver';
export { validateCustomBuildGoal, normalizeCivBuilding } from './customBuildPlanner/validateGoal';
export { computeSteadyState, naturalFoodBudget, farmCapacityModel, FORAGE_BUSH_FOOD } from './customBuildPlanner/steadyState';
export { generateCandidateOrder } from './customBuildPlanner/planGenerator';
export { makeCustomSimOptions } from './customBuildPlanner/planHelpers';
export { CUSTOM_BUILD_SCHEMA_VERSION } from './customBuildPlanner/types';
export { hasFreeChemistry, hasFreeGuilds, imperialPrereqIds } from './customBuildPlanner/planImperial';
export { marketStonePlan } from './customBuildPlanner/planAdvanced';
export type {
  BuilderPlan,
  CustomBuildGoal,
  CustomBuildMapContext,
  CustomBuildOverrides,
  CustomFarmConfig,
  CustomMarketGoal,
  CustomMarketOrder,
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
  FastImperialMilestones,
  FeudalTransitionGoal,
  FeudalTransitionMilestones,
  FoodBudgetReport,
  GoalValidationError,
  IterationTraceRow,
  MarketStrategy,
  MarketTimelineSummary,
  MarketTradeTiming,
  MilestoneBuildingGoal,
  NaturalFoodConfig,
  NormalizedCustomBuildGoal,
  NormalizedMarketGoal,
  PlanAttemptSummary,
  PlanBlocker,
  PlanParams,
  PlannerRunOptions,
  PopSnapshot,
  SlotVerification,
  SteadyProductionGoal,
  SteadyProductionLineSummary,
  SteadyStateSummary,
  TransitionBatch,
  ValidationResult,
} from './customBuildPlanner/types';
