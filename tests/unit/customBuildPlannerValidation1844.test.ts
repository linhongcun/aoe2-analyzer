import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import {
  CUSTOM_BUILD_SCHEMA_VERSION,
  FORAGE_BUSH_FOOD,
  computeSteadyState,
  farmCapacityModel,
  generateCandidateOrder,
  makeCustomSimOptions,
  naturalFoodBudget,
  normalizeCivBuilding,
  solveCustomBuildPlan,
  validateCustomBuildGoal,
  type BuilderPlan,
  type CustomBuildOverrides,
  type CustomFarmConfig,
  type CustomPhase,
  type CustomPhaseSplits,
  type CustomBuildPlanResult,
  type CustomBuildPlannerContext,
  type CustomBuildGoal,
  type CustomCivSupport,
  type CustomMilestones,
  type CustomSimOptions,
  type CustomTimelineTrace,
  type CustomSteadyProductionSlot,
  type FarmCapacityModel,
  type FoodBudgetReport,
  type GoalValidationError,
  type IterationTraceRow,
  type MilestoneBuildingGoal,
  type NaturalFoodConfig,
  type NormalizedCustomBuildGoal,
  type PlanAttemptSummary,
  type PlanBlocker,
  type PlanParams,
  type PlannerRunOptions,
  type PopSnapshot,
  type SlotVerification,
  type SteadyProductionGoal,
  type SteadyProductionLineSummary,
  type SteadyStateSummary,
  type ValidationResult,
} from '../../src/domain/customBuildPlanner';
import type { EcoData } from '../../src/domain/buildSim';
import { readFileSync } from 'node:fs';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;

type FacadeTypes = {
  builderPlan?: BuilderPlan;
  overrides?: CustomBuildOverrides;
  result?: CustomBuildPlanResult;
  support?: CustomCivSupport;
  milestones?: CustomMilestones;
  simOptions?: CustomSimOptions;
  trace?: CustomTimelineTrace;
  foodBudget?: FoodBudgetReport;
  validationError?: GoalValidationError;
  iteration?: IterationTraceRow;
  milestone?: MilestoneBuildingGoal;
  naturalFood?: NaturalFoodConfig;
  normalized?: NormalizedCustomBuildGoal;
  attempt?: PlanAttemptSummary;
  blocker?: PlanBlocker;
  params?: PlanParams;
  runOptions?: PlannerRunOptions;
  pop?: PopSnapshot;
  slot?: SlotVerification;
  production?: SteadyProductionGoal;
  steady?: SteadyStateSummary;
  validation?: ValidationResult;
  farmConfig?: CustomFarmConfig;
  phase?: CustomPhase;
  phaseSplits?: CustomPhaseSplits;
  steadySlot?: CustomSteadyProductionSlot;
  farmCapacity?: FarmCapacityModel;
  steadyLine?: SteadyProductionLineSummary;
};

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});
const base = (patch: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1,
  civ: 'Franks',
  targetAge: 2,
  milestoneBuildings: [],
  steadyProduction: [{ unitId: 448, buildingId: 101, count: 1 }],
  ...patch,
});
const codes = (goal: CustomBuildGoal) => {
  const out = validateCustomBuildGoal(ctx, goal);
  return out.ok ? [] : out.errors.map((x) => x.code);
};

describe('custom build planner validation', () => {
  it('exposes a consumable deterministic facade surface', () => {
    const facadeTypes: FacadeTypes = {};
    expect(facadeTypes).toEqual({});
    expect(FORAGE_BUSH_FOOD).toBe(125);
    for (const fn of [computeSteadyState, farmCapacityModel, generateCandidateOrder, makeCustomSimOptions, naturalFoodBudget])
      expect(typeof fn).toBe('function');
  });
  it('keeps the domain isolated from raw core JSON loaders', () => {
    for (const file of ['types.ts', 'validateGoal.ts', 'steadyState.ts', 'customSimState.ts', 'planGenerator.ts', 'solver.ts']) {
      const source = readFileSync(`src/domain/customBuildPlanner/${file}`, 'utf8');
      expect(source).not.toContain('../data/core');
      expect(source).not.toContain('trees.json');
    }
  });

  it('accepts a normalized minimal goal and exposes schema contract fields', () => {
    const out = validateCustomBuildGoal(ctx, base());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.normalized.schemaVersion).toBe(CUSTOM_BUILD_SCHEMA_VERSION);
    expect(out.normalized.techs.loom).toBe('dark');
    expect(out.normalized.mapFood).toEqual({ sheep: 8, boar: 2, berries: 6, deerCount: 0 });
    expect(out.normalized.maintenance).toEqual({ includeHouses: true, includeFarmReseed: true });
    expect(out.normalized.requiredBuildings).toEqual([{ buildingId: 101, count: 1 }]);
    const solved = solveCustomBuildPlan(ctx, base({ maxIterations: 1 }), { recordIterationTrace: false });
    expect(solved.schemaVersion).toBe(1);
    expect(['feasible', 'infeasible']).toContain(solved.status);
    if (solved.milestones) {
      expect(solved.milestones.startingMilitary).toBe(1);
      expect(solved.milestones.feudalClick?.pop).toHaveProperty('villagers');
      expect(solved.milestones.feudalClick?.pop).toHaveProperty('military');
      expect(solved.milestones.feudalClick?.pop).toHaveProperty('totalPop');
    }
  });

  it.each([
    ['unknown civ', base({ civ: 'Atlantis' }), 'unknown_civ'],
    ['unsupported age', base({ targetAge: 4 }), 'unsupported_target_age'],
    ['bad schema', base({ schemaVersion: 2 }), 'invalid_schema_version'],
    ['bad sheep count', base({ mapFood: { sheep: 17 } }), 'invalid_map_food'],
    ['bad iteration cap', base({ maxIterations: 41 }), 'invalid_max_iterations'],
    ['bad override', base({ overrides: { heavyBuilders: 13 } }), 'invalid_overrides'],
  ])('rejects %s', (_name, goal, code) => {
    expect(codes(goal)).toContain(code);
  });

  it('rejects unavailable or non-independent production units', () => {
    expect(codes(base({ civ: 'Bengalis', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Bengalis', targetAge: 3, steadyProduction: [{ unitId: 1738, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Khmer', targetAge: 3, steadyProduction: [{ unitId: 1120, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Khmer', targetAge: 3, steadyProduction: [{ unitId: 1132, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
  });

  it('rejects invalid economic techs and auto-adds available prerequisites', () => {
    expect(codes(base({ techs: { ecoTechs: [9999] } }))).toContain('invalid_tech');
    const out = validateCustomBuildGoal(ctx, base({ targetAge: 3, techs: { ecoTechs: [13] } }));
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.normalized.techs.effectiveEcoTechs).toContain(14);
      expect(out.normalized.techs.effectiveEcoTechs).toContain(13);
      expect(out.normalized.techs.addedPrereqs).toContain(14);
    }
  });

  it('normalizes Armenian substitute buildings without relaxing unit availability', () => {
    expect(normalizeCivBuilding('Armenians', 104).building).toBe(1806);
    expect(normalizeCivBuilding('Armenians', 562).building).toBe(1808);
    const out = validateCustomBuildGoal(
      ctx,
      base({
        civ: 'Armenians',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 104, count: 1 }],
        steadyProduction: [{ unitId: 125, buildingId: 104, count: 1 }],
      }),
    );
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.normalized.milestoneBuildings[0]).toEqual({ buildingId: 1806, count: 1 });
      expect(out.normalized.steadyProduction[0]?.buildingId).toBe(1806);
    }
    expect(codes(base({ civ: 'Armenians', targetAge: 3, steadyProduction: [{ unitId: 1120, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
  });

  it('accepts Generic only for broad common-unit production and uses empty civ list downstream', () => {
    const valid = validateCustomBuildGoal(ctx, base({ civ: 'Generic' }));
    expect(valid.ok).toBe(true);
    expect(codes(base({ civ: 'Generic', steadyProduction: [{ unitId: 1759, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
    const solved = solveCustomBuildPlan(ctx, base({ civ: 'Generic', maxIterations: 1 }), { recordIterationTrace: false });
    expect(solved.order?.civs).toEqual([]);
    expect(solved.order?.sources[0]?.url).toMatch(/^https:\/\//);
  });

  it('exposes a consumable deterministic facade surface', () => {
    const facadeTypes: FacadeTypes = {};
    expect(facadeTypes).toEqual({});
    expect(FORAGE_BUSH_FOOD).toBe(125);
    for (const fn of [computeSteadyState, farmCapacityModel, generateCandidateOrder, makeCustomSimOptions, naturalFoodBudget])
      expect(typeof fn).toBe('function');
  });
});
