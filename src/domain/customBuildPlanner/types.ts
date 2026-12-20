/**
 * 自定义开局规划器的输入、输出与内部模拟契约。
 * 本文件只放类型，供求解器与 buildSim 自定义运行时共享，避免循环依赖。
 */
import type { Core } from '../../data';
import type { BuildOrder, Task } from '../buildOrder';
import type { BuildTimeline, EcoData, Res, SimParams, Stock, UpgradeData } from '../buildSim';
import type { OpeningLedgerSummary, SimCashflowEvent } from '../buildSimLedgerTypes';
import type { BuildSimPhase2PolicyOptions } from '../buildSimWoodline';
import type { BuildSimLedgerOptions } from '../buildHarassmentTypes';
import type { MineCapsInput } from '../buildMineDepletion';
import type { DistanceTier, MapHerdPresetId, MapPhysicalModel } from '../mapModelTypes';
import type { InitialSetupConfig, NoLegalActionDiagnosis, ResolvedOpeningState } from '../sandboxStartConfig';
import type { Stage1SimHint } from '../buildSimStage1Checkpoint';
import type { Trees } from '../types';
import type {
  CustomMarketGoal,
  FastImperialMilestones,
  FeudalTransitionGoal,
  FeudalTransitionMilestones,
  MarketTimelineSummary,
  NormalizedMarketGoal,
  TransitionBatch,
} from './typesAdvanced';

export type {
  CustomMarketGoal,
  CustomMarketOrder,
  FastImperialMilestones,
  FeudalTransitionGoal,
  FeudalTransitionMilestones,
  MarketStrategy,
  MarketTimelineSummary,
  MarketTradeTiming,
  NormalizedMarketGoal,
  TransitionBatch,
} from './typesAdvanced';

export const CUSTOM_BUILD_SCHEMA_VERSION = 1 as const;

export interface CustomBuildPlannerContext {
  core: Core;
  trees: Trees;
  /** 可选，缺省使用 src/data/eco.ts 的 ECO */
  eco?: EcoData;
  /** 可选，缺省由 core.units 的 up 字段派生 */
  upgrades?: UpgradeData;
  /** 可选测试注入钩子：覆盖按 mapId 查询的物理模型，零篡改全局单例 */
  readonly mapModelOverride?: MapPhysicalModel;
}

export interface MilestoneBuildingGoal {
  buildingId: number;
  count: number;
}

export interface SteadyProductionGoal {
  unitId: number;
  buildingId: number;
  count: number;
}

export type CustomPhase = 'dark' | 'feudal' | 'castle' | 'imperial';
export type CustomPhaseSplits = Partial<Record<CustomPhase, Partial<Record<Res, number>>>>;

export interface CustomBuildOverrides {
  feudalClickVils?: number;
  feudalAddedVils?: number;
  castleAddedVils?: number;
  stoneStartVil?: number;
  goldStartVil?: number;
  phaseSplits?: CustomPhaseSplits;
  heavyBuilders?: number;
}

export interface CustomBuildMapContext {
  readonly mapId: string;
  readonly tier?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly hasWater?: boolean;
  readonly mineCaps?: MineCapsInput;
}

export interface CustomBuildGoal {
  schemaVersion?: number;
  civ: string;
  targetAge: number;
  milestoneBuildings?: MilestoneBuildingGoal[];
  steadyProduction?: SteadyProductionGoal[];
  maintenance?: { includeHouses?: boolean; includeFarmReseed?: boolean };
  techs?: { loom?: 'none' | 'dark' | 'feudal'; ecoTechs?: number[] };
  mapFood?: {
    herd?: MapHerdPresetId;
    sheep?: number;
    sheepUnitFood?: number;
    animalFood?: { sheep?: number };
    boar?: number;
    berries?: number;
    deerCount?: number;
  };
  simParams?: Partial<SimParams>;
  mapContext?: CustomBuildMapContext;
  overrides?: CustomBuildOverrides;
  market?: CustomMarketGoal;
  feudalTransition?: FeudalTransitionGoal | null;
  maxIterations?: number;
  /** 可选两段式纵深观察终点（秒：720–1800，帝王目标可至 2100；缺省走常规 3 批稳态） */
  horizonSec?: number;
  /** 可选开局条件与初态手改覆盖（缺省为标准开局无覆盖） */
  opening?: InitialSetupConfig;
}

export interface NormalizedCustomBuildGoal {
  schemaVersion: typeof CUSTOM_BUILD_SCHEMA_VERSION;
  civ: string;
  targetAge: 2 | 3 | 4;
  milestoneBuildings: MilestoneBuildingGoal[];
  steadyProduction: SteadyProductionGoal[];
  maintenance: { includeHouses: boolean; includeFarmReseed: boolean };
  techs: { loom: 'none' | 'dark' | 'feudal'; ecoTechs: number[]; effectiveEcoTechs: number[]; addedPrereqs: number[]; requiredUnlockTechs: number[] };
  mapFood: { herd: MapHerdPresetId; sheep: number; sheepUnitFood: number; boar: number; berries: number; deerCount: 0 | 1 | 2 | 3 };
  simParams: SimParams;
  mapContext: CustomBuildMapContext | null;
  overrides: CustomBuildOverrides;
  market: NormalizedMarketGoal;
  feudalTransition: FeudalTransitionGoal | null;
  maxIterations: number;
  requiredBuildings: MilestoneBuildingGoal[];
  notes: string[];
  horizonSec?: number;
  opening: ResolvedOpeningState;
}

export interface GoalValidationError {
  code:
    | 'invalid_schema_version'
    | 'unknown_civ'
    | 'unsupported_target_age'
    | 'invalid_building'
    | 'unavailable_building'
    | 'invalid_production'
    | 'unavailable_unit'
    | 'invalid_tech'
    | 'unavailable_tech'
    | 'invalid_map_food'
    | 'invalid_sim_params'
    | 'invalid_overrides'
    | 'invalid_max_iterations'
    | 'override_conflict'
    | 'invalid_market'
    | 'invalid_feudal_transition'
    | 'invalid_horizon'
    | 'black_forest_unverified_water'
    | 'black_forest_unreachable_resource';
  field: string;
  messageZh: string;
  readonly headlineZh?: string;
  readonly focusAnchor?: {
    readonly section: 'buildings' | 'production' | 'techs' | 'targetAge' | 'market';
    readonly rowIndex?: number;
    readonly entityId?: number;
  };
}

export type ValidationResult = { ok: true; normalized: NormalizedCustomBuildGoal } | { ok: false; errors: GoalValidationError[] };

export interface PlannerRunOptions {
  /** 仅用于验证闭环纠偏的初始种子偏移；用户 overrides 永不静默改写。 */
  initialSeedOffset?: { stoneStartVilDelay?: number; goldStartVilDelay?: number; feudalClickVilsDelta?: number };
  /** 是否记录每轮迭代轻量摘要，默认 true。 */
  recordIterationTrace?: boolean;
}

export interface PopSnapshot {
  villagers: number;
  military: number;
  totalPop: number;
}

export interface CustomMilestones {
  startingMilitary: number;
  feudalClick: { at: number; pop: PopSnapshot } | null;
  feudalReach: { at: number; pop: PopSnapshot } | null;
  castleClick: { at: number; pop: PopSnapshot } | null;
  castleReach: { at: number; pop: PopSnapshot } | null;
  imperialClick?: { at: number; pop: PopSnapshot } | null;
  imperialReach?: { at: number; pop: PopSnapshot } | null;
  targetAgeReachedAt: number | null;
  milestonesStartedAt: number | null;
  milestonesCompletedAt: number | null;
  firstUnitDoneAt: number | null;
  steadyWindowVerified: boolean;
  landingVillagers: Record<Res, number>;
  feudalTransition?: FeudalTransitionMilestones | null;
  fastImperial?: FastImperialMilestones | null;
  marketSummary?: MarketTimelineSummary | null;
}

export interface SteadyProductionLineSummary {
  unitId: number;
  buildingId: number;
  count: number;
  trainSeconds: number;
  cost: Stock;
  batchesPerMinute: number;
  perMinute: number;
  spendPerMin: Stock;
}

export interface SteadyStateSummary {
  trainingSpendPerMin: Stock;
  houseMaintenancePerMin: Stock;
  farmReseedMaintenancePerMin: Stock;
  totalSpendPerMin: Stock;
  incomePerVilPerMin: Record<Res, number>;
  /** 仅用于墙内安全矿 +60 分钟外推：按矿源毛消耗口径（含玛雅 1/mayanProductivity，排除马里存金加成） */
  mineGrossDrainPerVilPerMin?: { gold: number; stone: number };
  /** 生成前按常规分流估算的有效营地数 */
  estimatedCamps?: Readonly<Record<'wood' | 'gold' | 'stone', number>>;
  /** 生成后按开局真实落地刻已完工有效营地数核验 */
  actualCamps?: Readonly<Record<'wood' | 'gold' | 'stone', number>>;
  farmNoWalk?: boolean;
  estimatedFarmAnchors?: number;
  actualFarmAnchors?: number;
  requiredVillagersExact: Record<Res, number>;
  requiredVillagersCeil: Record<Res, number>;
  requiredTotalVillagers: number;
  landingVillagers: Record<Res, number>;
  effectiveIncomePerMin: Stock;
  coversSteadySpend: boolean;
  productionLines: SteadyProductionLineSummary[];
  warnings: string[];
}

export interface NaturalFoodSourceReport {
  count: number;
  unitFood: number;
  grossFood: number;
  decayRate: number;
  yieldMultiplier: number;
  netFood: number;
  gatheredFood: number;
  depletedAt: number | null;
}

export interface FarmCapacityModel {
  baseCapacity: number;
  techAdds: Record<string, number>;
  upgradeMultiplier: number;
  pendingReason: string | null;
}

export interface FoodBudgetReport {
  herd: MapHerdPresetId;
  sheepUnitFood: number;
  sheep: NaturalFoodSourceReport;
  boar: NaturalFoodSourceReport;
  berries: NaturalFoodSourceReport;
  deer: NaturalFoodSourceReport;
  totalGrossFood: number;
  totalNetFood: number;
  firstFarmPaidAt: number | null;
  firstFarmCompletedAt: number | null;
  transitionFarmsBuilt: number;
  reseedCount: number;
  fallowVillagerSeconds: number;
  farmCapacityModel: FarmCapacityModel;
  assumptions: string[];
}

export interface CustomCivSupport {
  supported: boolean;
  degradedToGenericEco: boolean;
  simulatedEcoCiv: string;
  reasons: string[];
  stillValidNotes: string[];
}

export interface PlanBlocker {
  code:
    | 'resource_short'
    | 'pop_block'
    | 'tc_idle'
    | 'steady_gap'
    | 'missing_building'
    | 'farm_fallow'
    | 'timeout'
    | 'override_conflict'
    | 'shape_invalid'
    | 'market_shortfall';
  stepIndex: number | null;
  at: number | null;
  resource: Res | null;
  shortfall: number;
  reasonZh: string;
  suggestionZh: string;
}

export interface PlanParams {
  feudalClickVils: number;
  feudalAddedVils: number;
  castleAddedVils?: number;
  stoneStartVil: number;
  goldStartVil: number;
  heavyBuilders: number;
  transitionFarms: number;
  landing: Record<Res, number>;
  phaseSplits: CustomPhaseSplits;
  extraDarkHouses?: number;
}

export interface PlanAttemptSummary {
  params: PlanParams;
  penaltyScore: number;
  blockers: PlanBlocker[];
  iterations: number;
  order: BuildOrder | null;
}

export interface IterationTraceRow {
  iteration: number;
  stoneStartVil: number | null;
  goldStartVil: number | null;
  feudalClickVils: number;
  feudalAddedVils: number;
  penaltyScore: number;
  blockers: PlanBlocker[];
}

export interface CustomBuildPlanResult {
  schemaVersion: typeof CUSTOM_BUILD_SCHEMA_VERSION;
  status: 'feasible' | 'infeasible' | 'invalid_goal' | 'no_legal_action';
  goal: NormalizedCustomBuildGoal | CustomBuildGoal;
  errors: GoalValidationError[];
  order: BuildOrder | null;
  timeline: BuildTimeline | null;
  trace: CustomTimelineTrace | null;
  milestones: CustomMilestones | null;
  steadyState: SteadyStateSummary | null;
  foodBudget: FoodBudgetReport | null;
  civSupport: CustomCivSupport | null;
  blockers: PlanBlocker[];
  feasibilityNotes: string[];
  iterations: number;
  maxIterations: number;
  iterationTrace?: IterationTraceRow[];
  bestAttempt: PlanAttemptSummary | null;
  assumptions: string[];
  /** 阶段 2 锁定无骚扰基线流程叠加骚扰重放时为 true */
  readonly replayedLockedBaseline?: boolean;
  /** 终态完整重放所用的 CustomSimOptions，供同刻账本补采原样复现 */
  readonly simOptions?: CustomSimOptions;
  /** 通用无城无法开始时的缺口与恢复诊断 */
  readonly noLegalAction?: NoLegalActionDiagnosis | null;
  /** 首步开局收支对账摘要 */
  readonly openingLedger?: OpeningLedgerSummary | null;
  /** 完整收支事件账本 */
  readonly cashflowEvents?: readonly SimCashflowEvent[] | null;
}

export interface NaturalFoodConfig {
  sheep: number;
  boar: number;
  berries: number;
  deerCount: number;
  animalFood: { sheep: number; boar: number; deer: number };
  forageBushFood: number;
  decay: { sheep: number; boar: number; berries: number; deer: number };
}

export interface CustomFarmConfig {
  woodCost: number;
  buildTime: number;
  baseCapacity: number;
  techAdds: Record<string, number>;
  upgradeMultiplier: number;
  pendingReason: string | null;
}

export interface CustomSteadyProductionSlot {
  unitId: number;
  buildingId: number;
  count: number;
  trainSeconds: number;
  popPerMinute: number;
}

export interface BuilderPlan {
  buildingId: number;
  builders: number;
  fromPriority: Task[];
  returnPlan?: Partial<Record<Task, number>>;
  /** 仅作用于 0-TC 首座城镇中心施工，避免与城堡时代额外 TC 共用 buildingId 109 时误覆盖返工岗位 */
  onlyBeforeFirstTc?: boolean;
}

export interface CustomSimOptions extends BuildSimLedgerOptions {
  targetAge: 2 | 3 | 4;
  skipErrorBand?: boolean;
  /** 内部复用主模拟结果（仅当与误差带配置一致时跳过重复主跑）。 */
  reuseMainTimeline?: BuildTimeline;
  opening?: ResolvedOpeningState;
  recordCashflow?: boolean;
  maxTimeSec?: number;
  useConstructionTcTime?: boolean;
  constructionTcBuildTime?: number;
  buildingPop: Record<number, number>;
  naturalFood: NaturalFoodConfig;
  farm: CustomFarmConfig;
  steadyProduction: CustomSteadyProductionSlot[];
  trainingSites: Record<number, number[]>;
  builderPlans: BuilderPlan[];
  initialCompletedTechs?: number[];
  feudalTransition?: { unitId: number; buildingId: number; count: number } | null;
  mineCaps?: MineCapsInput;
  /** 两段式纵深观察终点（秒，仅 Stage-2 重放或测试夹具启用，issue 1955） */
  horizonSec?: number;
  /** 纵深延展段将新增村民真实入采集池并动态铺田补房（仅 Stage-2 启用） */
  dynamicPool?: boolean;
  /** 记录三层宏观账本追踪至 BuildTimeline.macroTrace（仅纵深启用） */
  recordMacroTrace?: boolean;
  /** 仅用于确定性控制算例夹具：覆写纵深新增村民的动态配工任务（生产 UI 恒为 undefined） */
  dynamicAssignOverride?: Task;
  /** 二期领域层内部测试策略选项（不暴露至 UI 或 URL） */
  phase2Policy?: BuildSimPhase2PolicyOptions;
  stage1Cache?: Stage1SimHint;
  /** 动态配工稳态配比参考（由 makeCustomSimOptions 从 steady 派生） */
  dynamicTargetHint?: {
    readonly requiredExact: Readonly<Record<Res, number>>;
    readonly landing: Readonly<Record<Res, number>>;
    readonly foodRatePerVilPerMin: number;
    readonly militaryFoodSpendPerMin: number;
  };
}

export interface BuildingWorkEvent {
  building: number;
  startedAt: number;
  doneAt: number;
  builders: number;
  villagerSeconds: number;
  returned: Partial<Record<Task, number>>;
}

export interface ProductionBatch {
  unitId: number;
  buildingId: number;
  slot: number;
  startedAt: number;
  doneAt: number | null;
  source: 'explicit' | 'steady';
}

export interface SlotVerification {
  unitId: number;
  buildingId: number;
  slot: number;
  slotReadyAt: number;
  batches: number;
  maxGapSec: number;
  continuous: boolean;
}

export interface CustomTimelineTrace {
  buildingEvents: BuildingWorkEvent[];
  productionBatches: ProductionBatch[];
  slotVerifications: SlotVerification[];
  farms: {
    built: number;
    reseedCount: number;
    fallowVillagerSeconds: number;
    activeAtEnd: number;
    firstPaidAt: number | null;
    firstCompletedAt: number | null;
  };
  naturalFood: {
    sheep: { remaining: number; depletedAt: number | null; gathered: number };
    boar: { remaining: number; depletedAt: number | null; gathered: number };
    berries: { remaining: number; depletedAt: number | null; gathered: number };
    deer: { remaining: number; depletedAt: number | null; gathered: number };
  };
  activeTcCount: number;
  preTargetAgePopBlockSec: number;
  darkMaxSingleTcIdleSec: number;
  /** 仅非标准开局扣除开场物理必然等待窗口后的有效评估指标（原始字段如实保留） */
  effectiveTcIdleTotal?: number;
  effectiveDarkMaxSingleTcIdleSec?: number;
  effectivePreTargetAgePopBlockSec?: number;
  steadyObserverVils: number;
  observationEndAt: number;
  landingVillagers?: Record<Res, number>;
  landingEffectiveCamps?: Readonly<Record<'wood' | 'gold' | 'stone', number>>;
  landingFarmAnchors?: number;
  transitionBatches?: TransitionBatch[];
  techDoneAt?: Record<number, number>;
}
