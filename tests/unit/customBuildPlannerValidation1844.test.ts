import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import { checkSemantics, type BuildOrder } from '../../src/domain/buildOrder';
import type { EcoData } from '../../src/domain/buildSim';
import {
  CUSTOM_BUILD_SCHEMA_VERSION,
  FORAGE_BUSH_FOOD,
  computeSteadyState,
  farmCapacityModel,
  generateCandidateOrder,
  makeCustomSimOptions,
  naturalFoodBudget,
  normalizeCivBuilding,
  planCustomBuild,
  solveCustomBuildPlan,
  validateCustomBuildGoal,
  type BuilderPlan,
  type CustomBuildGoal,
  type CustomBuildOverrides,
  type CustomBuildPlanResult,
  type CustomBuildPlannerContext,
  type CustomCivSupport,
  type CustomFarmConfig,
  type CustomMilestones,
  type CustomPhase,
  type CustomPhaseSplits,
  type CustomSimOptions,
  type CustomSteadyProductionSlot,
  type CustomTimelineTrace,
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

const codes = (goal: CustomBuildGoal, customCtx = ctx) => {
  const out = validateCustomBuildGoal(customCtx, goal);
  return out.ok ? [] : out.errors.map((x) => x.code);
};

describe('custom build planner validation', () => {
  it('exposes the frozen planCustomBuild facade and deterministic contract', () => {
    const facadeTypes: FacadeTypes = {};
    expect(facadeTypes).toEqual({});
    expect(FORAGE_BUSH_FOOD).toBe(125);
    expect(planCustomBuild).toBe(solveCustomBuildPlan);
    for (const fn of [planCustomBuild, computeSteadyState, farmCapacityModel, generateCandidateOrder, makeCustomSimOptions, naturalFoodBudget]) {
      expect(typeof fn).toBe('function');
    }
    const g = base({ civ: 'Huns', overrides: { feudalClickVils: 18 } });
    const a = JSON.stringify(planCustomBuild(ctx, g, { recordIterationTrace: false }));
    const b = JSON.stringify(planCustomBuild(ctx, g, { recordIterationTrace: false }));
    expect(a).toBe(b);
  });

  it('keeps planner modules isolated from React, UI, and direct core/trees loaders', () => {
    const files = [
      'src/domain/buildSimMarket.ts',
      'src/domain/customBuildPlanner.ts',
      'src/domain/customBuildPlanner/types.ts',
      'src/domain/customBuildPlanner/typesAdvanced.ts',
      'src/domain/customBuildPlanner/validateGoal.ts',
      'src/domain/customBuildPlanner/validateAdvanced.ts',
      'src/domain/customBuildPlanner/steadyState.ts',
      'src/domain/customBuildPlanner/naturalFoodRuntime.ts',
      'src/domain/customBuildPlanner/customSimState.ts',
      'src/domain/customBuildPlanner/planHelpers.ts',
      'src/domain/customBuildPlanner/planAdvanced.ts',
      'src/domain/customBuildPlanner/planImperial.ts',
      'src/domain/customBuildPlanner/planGenerator.ts',
      'src/domain/customBuildPlanner/evaluatePlan.ts',
      'src/domain/customBuildPlanner/evaluateAdvanced.ts',
      'src/domain/customBuildPlanner/solver.ts',
    ];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toContain('../data/core');
      expect(source).not.toContain('trees.json');
      expect(source).not.toMatch(/from ['"]react['"]/);
      expect(source).not.toContain('src/features/');
    }
  });

  it('accepts omitted ctx.eco by falling back to ECO and normalizes defaults', () => {
    const ctxNoEco: CustomBuildPlannerContext = { core: ctx.core, trees: ctx.trees };
    const out = validateCustomBuildGoal(ctxNoEco, base());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.normalized.schemaVersion).toBe(CUSTOM_BUILD_SCHEMA_VERSION);
    expect(out.normalized.techs.loom).toBe('dark');
    expect(out.normalized.mapFood).toEqual({ herd: 'sheep', sheep: 8, sheepUnitFood: 100, boar: 2, berries: 6, deerCount: 0 });
    expect(out.normalized.maintenance).toEqual({ includeHouses: true, includeFarmReseed: true });
    expect(out.normalized.requiredBuildings).toEqual([{ buildingId: 101, count: 1 }]);
    const solved = planCustomBuild(ctxNoEco, base({ maxIterations: 2 }), { recordIterationTrace: false });
    expect(solved.schemaVersion).toBe(1);
    expect(solved.milestones?.startingMilitary).toBe(1);
    expect(solved.milestones?.feudalClick?.pop).toHaveProperty('totalPop');
  });

  it.each([
    ['unknown civ', base({ civ: 'Atlantis' }), 'unknown_civ'],
    ['dark age target', base({ targetAge: 1 as unknown as 2 }), 'unsupported_target_age'],
    ['out-of-range age target', base({ targetAge: 5 as unknown as 2 }), 'unsupported_target_age'],
    ['bad schema version', base({ schemaVersion: 2 }), 'invalid_schema_version'],
    ['bad sheep count', base({ mapFood: { sheep: 17 } }), 'invalid_map_food'],
    ['bad deer count', base({ mapFood: { deerCount: 4 as unknown as 0 } }), 'invalid_map_food'],
    ['bad iteration cap', base({ maxIterations: 41 }), 'invalid_max_iterations'],
    ['bad heavyBuilders override', base({ overrides: { heavyBuilders: 13 } }), 'invalid_overrides'],
    ['bad feudalClickVils override', base({ overrides: { feudalClickVils: 10 } }), 'invalid_overrides'],
    ['Huns requesting house 70', base({ civ: 'Huns', milestoneBuildings: [{ buildingId: 70, count: 1 }] }), 'unavailable_building'],
    ['Franks Feudal extra TC 109', base({ civ: 'Franks', targetAge: 2, milestoneBuildings: [{ buildingId: 109, count: 1 }] }), 'unavailable_building'],
  ])('rejects %s', (_name, goal, code) => {
    expect(codes(goal)).toContain(code);
  });

  it('rejects unavailable or mismatched production sites', () => {
    expect(codes(base({ civ: 'Bengalis', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Bengalis', targetAge: 3, steadyProduction: [{ unitId: 1738, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Khmer', targetAge: 3, steadyProduction: [{ unitId: 1120, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Khmer', targetAge: 3, steadyProduction: [{ unitId: 1132, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
  });

  it('validates ecoTechs age/prerequisites and applies Franks free mill techs and Teutons farm discount', () => {
    expect(codes(base({ techs: { ecoTechs: [9999] } }))).toContain('invalid_tech');
    expect(codes(base({ civ: 'Franks', targetAge: 2, techs: { ecoTechs: [203] } }))).toContain('unavailable_tech');
    expect(codes(base({ civ: 'Generic', targetAge: 2, techs: { ecoTechs: [203] } }))).toContain('unavailable_tech');

    const britons = validateCustomBuildGoal(ctx, base({ civ: 'Britons', targetAge: 3, techs: { ecoTechs: [13] } }));
    expect(britons.ok).toBe(true);
    if (britons.ok) {
      expect(britons.normalized.techs.effectiveEcoTechs).toEqual([14, 13]);
      expect(britons.normalized.techs.addedPrereqs).toEqual([14]);
    }
    const britonsBase = validateCustomBuildGoal(ctx, base({ civ: 'Britons', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }));
    const franksBase = validateCustomBuildGoal(ctx, base({ civ: 'Franks', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }));
    expect(britonsBase.ok && franksBase.ok).toBe(true);
    if (britonsBase.ok && franksBase.ok) {
      expect(computeSteadyState(ctx, franksBase.normalized, eco).farmReseedMaintenancePerMin.wood).toBeLessThan(
        computeSteadyState(ctx, britonsBase.normalized, eco).farmReseedMaintenancePerMin.wood,
      );
    }
    const teutons = validateCustomBuildGoal(ctx, base({ civ: 'Teutons', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }));
    const generic = validateCustomBuildGoal(ctx, base({ civ: 'Generic', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }));
    expect(teutons.ok && generic.ok).toBe(true);
    if (teutons.ok && generic.ok) {
      expect(computeSteadyState(ctx, teutons.normalized, eco).farmReseedMaintenancePerMin.wood).toBeLessThan(
        computeSteadyState(ctx, generic.normalized, eco).farmReseedMaintenancePerMin.wood,
      );
    }
  });

  it('normalizes Armenian 104->1806 and catches duplicate 104+1806 without relaxing unavailable units', () => {
    expect(normalizeCivBuilding('Armenians', 104).building).toBe(1806);
    expect(normalizeCivBuilding('Armenians', 562).building).toBe(1808);
    const single = validateCustomBuildGoal(
      ctx,
      base({
        civ: 'Armenians',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 104, count: 1 }],
        steadyProduction: [{ unitId: 125, buildingId: 104, count: 1 }],
      }),
    );
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.normalized.milestoneBuildings).toEqual([{ buildingId: 1806, count: 1 }]);
      expect(single.normalized.steadyProduction).toEqual([{ unitId: 125, buildingId: 1806, count: 1 }]);
    }
    expect(
      codes(
        base({
          civ: 'Armenians',
          targetAge: 3,
          milestoneBuildings: [
            { buildingId: 104, count: 1 },
            { buildingId: 1806, count: 1 },
          ],
          steadyProduction: [{ unitId: 125, buildingId: 1806, count: 1 }],
        }),
      ),
    ).toContain('invalid_building');
    expect(
      codes(
        base({
          civ: 'Armenians',
          targetAge: 3,
          steadyProduction: [
            { unitId: 125, buildingId: 104, count: 1 },
            { unitId: 125, buildingId: 1806, count: 1 },
          ],
        }),
      ),
    ).toContain('invalid_production');
    expect(codes(base({ civ: 'Armenians', targetAge: 3, steadyProduction: [{ unitId: 329, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
    expect(codes(base({ civ: 'Armenians', targetAge: 3, steadyProduction: [{ unitId: 1132, buildingId: 101, count: 1 }] }))).toContain('unavailable_unit');
  });

  it('supports Generic ecoTechs in steadyState and reports phaseSplits override_conflict', () => {
    const g1 = validateCustomBuildGoal(ctx, base({ civ: 'Generic', targetAge: 2, techs: { ecoTechs: [] } }));
    const g2 = validateCustomBuildGoal(ctx, base({ civ: 'Generic', targetAge: 2, techs: { ecoTechs: [202] } }));
    expect(g1.ok && g2.ok).toBe(true);
    if (g1.ok && g2.ok) {
      expect(computeSteadyState(ctx, g2.normalized, eco).incomePerVilPerMin.wood).toBeGreaterThan(
        computeSteadyState(ctx, g1.normalized, eco).incomePerVilPerMin.wood,
      );
    }
    expect(codes(base({ civ: 'Generic', steadyProduction: [{ unitId: 1759, buildingId: 82, count: 1 }] }))).toContain('unavailable_unit');
    const conflict = planCustomBuild(
      ctx,
      base({
        civ: 'Franks',
        targetAge: 2,
        overrides: { feudalClickVils: 19, phaseSplits: { dark: { food: 15, wood: 10 } } },
      }),
    );
    expect(conflict.status).toBe('infeasible');
    expect(conflict.blockers.some((b) => b.code === 'override_conflict')).toBe(true);
  });

  it('checkSemantics enforces default opening house while supporting Huns/Chinese/Mayans options', () => {
    const ref = {
      units: Object.fromEntries(ctx.core.units.map((u) => [u.id, { age: u.age, up: u.up }])),
      buildings: Object.fromEntries(ctx.core.buildings.map((b) => [b.id, { age: b.age }])),
      techs: Object.fromEntries(ctx.core.techs.map((t) => [t.id, { age: t.age }])),
      civs: new Set<string>([...Object.keys(ctx.trees.t), 'Generic']),
    };
    const makeMin = (startVils: number, withHouse: boolean): BuildOrder => ({
      id: 't',
      name: { zh: 't', en: 't' },
      style: 'scouts',
      civs: [],
      map: 'm',
      difficulty: 'beginner',
      target: { age: 2, vils: startVils },
      summary: 's',
      sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-05' }],
      license: 'MIT',
      review: { status: 'draft' },
      steps: [
        {
          vils: startVils,
          actions: [{ type: 'gather', task: 'hunt', count: startVils }, ...(withHouse ? [{ type: 'build' as const, building: 70 }] : [])],
          note: '开局',
        },
        { vils: startVils, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
        { vils: startVils, phase: 'feudal', actions: [{ type: 'lure', target: 'deer' }], note: '到封' },
      ],
    });
    expect(checkSemantics(makeMin(3, false), ref).errors.length).toBeGreaterThan(0);
    expect(checkSemantics(makeMin(3, false), ref, { allowNoHouses: true }).errors).toEqual([]);
    expect(checkSemantics(makeMin(6, true), ref, { startVils: 6 }).errors).toEqual([]);
    expect(checkSemantics(makeMin(4, true), ref, { startVils: 4 }).errors).toEqual([]);
  });

  it('blocks feudal extra TC via steadyProduction for non-Cumans and caps Cumans feudal TCs at 2 total', () => {
    expect(codes(base({ civ: 'Franks', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] }))).toContain('unavailable_building');
    expect(codes(base({ civ: 'Generic', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] }))).toContain('unavailable_building');
    const cumansOk = validateCustomBuildGoal(ctx, base({ civ: 'Cumans', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] }));
    expect(cumansOk.ok).toBe(true);
    expect(codes(base({ civ: 'Cumans', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }] }))).toContain('invalid_production');
    expect(codes(base({ civ: 'Cumans', targetAge: 2, milestoneBuildings: [{ buildingId: 109, count: 2 }] }))).toContain('invalid_building');
  });
});
