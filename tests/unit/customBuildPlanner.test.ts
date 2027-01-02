// 自定义开局规划器：目标校验、稳态计算、代表路线、市场/封建过渡/直帝与仿真力学（合并原 4 份 customBuild*1844/1846 测试）。
import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { loadCore, loadTrees, civs } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { loadMapModel, resetMapModelsLoaderForTest } from '../../src/data/mapModelsLoader';
import { checkSemantics, type Action, type BuildOrder, type Task } from '../../src/domain/buildOrder';
import { simulateBuild, type BuildTimeline, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { createStage1PrefixCache, type Stage1PrefixCache } from '../../src/domain/buildSimStage1Checkpoint';
import { lookupMapModelSync } from '../../src/domain/mapSpatial';
import { DEFAULT_INITIAL_SETUP_CONFIG, resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import {
  CUSTOM_BUILD_SCHEMA_VERSION, FORAGE_BUSH_FOOD, computeSteadyState,
  normalizeCivBuilding, planCustomBuild, solveCustomBuildPlan,
  validateCustomBuildGoal, type CustomBuildGoal, type CustomBuildPlannerContext, type CustomSimOptions,
} from '../../src/domain/customBuildPlanner';
import { campLabelForTask, campMeasureForTask, createPlanWriter } from '../../src/domain/customBuildPlanner/planHelpers';
import { generateCandidatePlan } from '../../src/domain/customBuildPlanner/planGenerator';
import { freeEcoTechIds } from '../../src/domain/customBuildPlanner/steadyState';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});

const goal = (patch: Partial<CustomBuildGoal> = {}): CustomBuildGoal => ({
  schemaVersion: 1, civ: 'Franks', targetAge: 2, milestoneBuildings: [],
  steadyProduction: [{ unitId: 448, buildingId: 101, count: 1 }], ...patch,
});
const codes = (g: CustomBuildGoal, c = ctx) => { const r = validateCustomBuildGoal(c, g); return r.ok ? [] : r.errors.map((e) => e.code); };
const gAct = (task: Task, count: number, from?: Task): Action => ({ type: 'gather', task, count, ...(from ? { from } : {}) });
const bAct = (building: number, count = 1): Action => ({ type: 'build', building, count });
const nf = (sheep = 0, boar = 0, berries = 0, deerCount = 0) => ({
  sheep, boar, berries, deerCount, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125,
  decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
});
const makeOrder = (steps: BuildOrder['steps'], targetAge: 2 | 3, targetVils: number, civs: string[] = []): BuildOrder => ({
  id: 'synthetic-mechanics', name: { zh: '机制测试', en: 'mechanics' }, style: 'fast-castle', civs, map: 'Arabia', difficulty: 'beginner',
  target: { age: targetAge, vils: targetVils }, summary: 'm', sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-05' }],
  license: 'MIT', review: { status: 'draft' }, steps,
});
const baseCustom = (patch: Partial<CustomSimOptions> = {}): CustomSimOptions => ({
  targetAge: 2, skipErrorBand: true, maxTimeSec: 1200, useConstructionTcTime: true, constructionTcBuildTime: 150,
  buildingPop: {}, naturalFood: nf(),
  farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: { '14': 75, '13': 125, '12': 175 }, upgradeMultiplier: 1, pendingReason: null },
  steadyProduction: [], trainingSites: {}, builderPlans: [], initialCompletedTechs: [], ...patch,
});

describe('自定义规划器目标校验与稳态计算', () => {
  it('Facade 导出、默认规范化、ctx.eco 回退与 checkSemantics 特殊开局选项', () => {
    expect([FORAGE_BUSH_FOOD, planCustomBuild === solveCustomBuildPlan]).toEqual([125, true]);
    const ctxNoEco: CustomBuildPlannerContext = { core: ctx.core, trees: ctx.trees };
    const out = validateCustomBuildGoal(ctxNoEco, goal());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect([out.normalized.schemaVersion, out.normalized.techs.loom]).toEqual([CUSTOM_BUILD_SCHEMA_VERSION, 'dark']);
      expect(out.normalized.mapFood).toEqual({ herd: 'sheep', sheep: 8, sheepUnitFood: 100, boar: 2, berries: 6, deerCount: 0 });
      expect(out.normalized.requiredBuildings).toEqual([{ buildingId: 101, count: 1 }]);
    }

    const ref = {
      units: Object.fromEntries(ctx.core.units.map((u) => [u.id, { age: u.age, up: u.up }])),
      buildings: Object.fromEntries(ctx.core.buildings.map((b) => [b.id, { age: b.age }])),
      techs: Object.fromEntries(ctx.core.techs.map((t) => [t.id, { age: t.age }])),
      civs: new Set<string>([...Object.keys(ctx.trees.t), 'Generic']),
    };
    const mk = (v: number, h: boolean) => makeOrder([
      { vils: v, actions: [gAct('hunt', v), ...(h ? [bAct(70)] : [])], note: '开局' },
      { vils: v, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: v, phase: 'feudal', actions: [{ type: 'lure', target: 'deer' }], note: '到封' },
    ], 2, v);
    expect(checkSemantics(mk(3, false), ref).errors.length).toBeGreaterThan(0);
    expect(checkSemantics(mk(3, false), ref, { allowNoHouses: true }).errors).toEqual([]);
    expect(checkSemantics(mk(6, true), ref, { startVils: 6 }).errors).toEqual([]);
    expect(checkSemantics(mk(4, true), ref, { startVils: 4 }).errors).toEqual([]);
  });

  it.each([
    ['unknown civ', goal({ civ: 'Atlantis' }), 'unknown_civ'],
    ['dark age', goal({ targetAge: 1 as unknown as 2 }), 'unsupported_target_age'],
    ['age 5', goal({ targetAge: 5 as unknown as 2 }), 'unsupported_target_age'],
    ['schema v2', goal({ schemaVersion: 2 }), 'invalid_schema_version'],
    ['sheep 17', goal({ mapFood: { sheep: 17 } }), 'invalid_map_food'],
    ['deer 4', goal({ mapFood: { deerCount: 4 as unknown as 0 } }), 'invalid_map_food'],
    ['maxIter 41', goal({ maxIterations: 41 }), 'invalid_max_iterations'],
    ['heavyBuilders 13', goal({ overrides: { heavyBuilders: 13 } }), 'invalid_overrides'],
    ['feudalClickVils 10', goal({ overrides: { feudalClickVils: 10 } }), 'invalid_overrides'],
    ['Huns house', goal({ civ: 'Huns', milestoneBuildings: [{ buildingId: 70, count: 1 }] }), 'unavailable_building'],
    ['Franks feudal TC', goal({ civ: 'Franks', targetAge: 2, milestoneBuildings: [{ buildingId: 109, count: 1 }] }), 'unavailable_building'],
    ['Bengalis knight', goal({ civ: 'Bengalis', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }] }), 'unavailable_unit'],
    ['Khmer wrong site', goal({ civ: 'Khmer', targetAge: 3, steadyProduction: [{ unitId: 1120, buildingId: 101, count: 1 }] }), 'unavailable_unit'],
    ['bad ecoTech', goal({ techs: { ecoTechs: [9999] } }), 'invalid_tech'],
    ['feudal bow saw', goal({ civ: 'Franks', targetAge: 2, techs: { ecoTechs: [203] } }), 'unavailable_tech'],
    ['sell stone + castle', goal({ civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2 } }), 'invalid_market'],
    ['over 10 market lots', goal({ civ: 'Saracens', targetAge: 3, market: { strategy: 'custom', orders: [{ timing: 'feudal-market', resource: 'Stone', direction: 'sell', lots: 5 }, { timing: 'castle-research', resource: 'Food', direction: 'buy', lots: 4 }, { timing: 'castle-arrival', resource: 'Wood', direction: 'buy', lots: 2 }] } }), 'invalid_market'],
  ])('非法输入拦截：%s -> %s', (_label, g, code) => {
    expect(codes(g)).toContain(code);
  });

  it('科技前置、稳态农田维护折扣、亚美尼亚建筑归并、库曼封建 2 TC 上限与火药/大干道校验', () => {
    const brit = validateCustomBuildGoal(ctx, goal({ civ: 'Britons', targetAge: 3, techs: { ecoTechs: [13] } }));
    expect(brit.ok && brit.normalized.techs.effectiveEcoTechs).toEqual([14, 13]);
    const ssOf = (civ: string, tech?: number[]) => {
      const v = validateCustomBuildGoal(ctx, goal({ civ, targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }], ...(tech ? { techs: { ecoTechs: tech } } : {}) }));
      if (!v.ok) throw new Error(civ);
      return computeSteadyState(ctx, v.normalized, eco);
    };
    expect(ssOf('Franks').farmReseedMaintenancePerMin.wood).toBeLessThan(ssOf('Britons').farmReseedMaintenancePerMin.wood);
    expect(ssOf('Teutons').farmReseedMaintenancePerMin.wood).toBeLessThan(ssOf('Generic').farmReseedMaintenancePerMin.wood);
    expect(ssOf('Generic', [202]).incomePerVilPerMin.wood).toBeGreaterThan(ssOf('Generic', []).incomePerVilPerMin.wood);

    expect([normalizeCivBuilding('Armenians', 104).building, normalizeCivBuilding('Armenians', 562).building]).toEqual([1806, 1808]);
    expect(codes(goal({ civ: 'Armenians', targetAge: 3, milestoneBuildings: [{ buildingId: 104, count: 1 }, { buildingId: 1806, count: 1 }] }))).toContain('invalid_building');
    expect(validateCustomBuildGoal(ctx, goal({ civ: 'Cumans', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] })).ok).toBe(true);
    expect(codes(goal({ civ: 'Cumans', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }] }))).toContain('invalid_production');
    expect(validateCustomBuildGoal(ctx, { civ: 'Aztecs', targetAge: 3, feudalTransition: { unitId: 448, buildingId: 101, buildingCount: 1, count: 4 } }).ok).toBe(false);
    expect(validateCustomBuildGoal(ctx, { civ: 'Aztecs', targetAge: 3, feudalTransition: { unitId: 751, buildingId: 12, buildingCount: 1, count: 3 } }).ok).toBe(true);
    expect(validateCustomBuildGoal(ctx, { civ: 'Bohemians', targetAge: 3, steadyProduction: [{ unitId: 5, buildingId: 87, count: 1 }] }).ok).toBe(true);
    expect(validateCustomBuildGoal(ctx, { civ: 'Bohemians', targetAge: 3, steadyProduction: [{ unitId: 36, buildingId: 49, count: 1 }] }).ok).toBe(false);
    expect(validateCustomBuildGoal(ctx, { civ: 'Hindustanis', targetAge: 3, techs: { ecoTechs: [506] } }).ok).toBe(false);
    expect(validateCustomBuildGoal(ctx, { civ: 'Hindustanis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], techs: { ecoTechs: [506] } }).ok).toBe(true);
  });
});

describe('代表路线、市场/封建过渡/直帝与仿真力学', () => {
  it('代表路线：孟加拉拍堡战车、法兰克双厩、高棉免前置、匈奴 19P、推鹿 0/2/3 与特殊文明基建', () => {
    const beng = planCustomBuild(ctx, goal({ civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }, { buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1759, buildingId: 82, count: 1 }] }));
    expect([beng.status, beng.trace?.buildingEvents.find((e) => e.building === 82)?.builders, beng.steadyState?.coversSteadySpend]).toEqual(['feasible', 4, true]);
    expect(beng.trace?.slotVerifications.every((s) => s.continuous && s.batches >= 3 && s.maxGapSec <= 2)).toBe(true);

    const franks = planCustomBuild(ctx, goal({ civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }] }));
    expect([franks.status, franks.timeline?.buildingsDone.some((b) => b.building === 12), franks.trace?.slotVerifications.filter((s) => s.buildingId === 101).length]).toEqual(['feasible', true, 2]);

    const khmer = planCustomBuild(ctx, goal({ civ: 'Khmer', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1132, buildingId: 101, count: 1 }] }));
    expect([khmer.status, khmer.order?.steps.some((s) => s.actions.some((a) => a.type === 'build' && [12, 84, 103].includes(a.building)))]).toEqual(['feasible', false]);
    expect(planCustomBuild(ctx, goal({ civ: 'Khmer', targetAge: 3, milestoneBuildings: [{ buildingId: 103, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1132, buildingId: 101, count: 1 }] })).timeline?.buildingsDone.some((b) => b.building === 103)).toBe(true);

    const huns = planCustomBuild(ctx, goal({ civ: 'Huns', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 448, buildingId: 101, count: 1 }], overrides: { feudalClickVils: 18 } }));
    expect([huns.status, huns.timeline?.noHouses, huns.milestones?.feudalClick?.pop.totalPop]).toEqual(['feasible', true, 19]);

    const deerRows = ([0, 2, 3] as const).map((deerCount) => planCustomBuild(ctx, goal({ civ: 'Britons', targetAge: 2, mapFood: { deerCount }, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }] })));
    expect(deerRows.map((x) => Number(x.foodBudget!.totalNetFood.toFixed(1)))).toEqual([2068.4, 2314.8, 2438.0]);
    expect(deerRows[0]!.foodBudget!.transitionFarmsBuilt).toBeGreaterThan(deerRows[2]!.foodBudget!.transitionFarmsBuilt);

    const armDeg = planCustomBuild(ctx, goal({ civ: 'Armenians', targetAge: 3, milestoneBuildings: [{ buildingId: 1806, count: 1 }], steadyProduction: [{ unitId: 125, buildingId: 1806, count: 1 }, { unitId: 83, buildingId: 109, count: 1 }] }));
    expect([armDeg.status, armDeg.civSupport?.degradedToGenericEco, armDeg.civSupport?.simulatedEcoCiv]).toEqual(['feasible', true, 'Generic']);
    const poles = planCustomBuild(ctx, goal({ civ: 'Poles', targetAge: 3, steadyProduction: [{ unitId: 38, buildingId: 101, count: 1 }, { unitId: 83, buildingId: 109, count: 1 }] }));
    expect([poles.status, poles.timeline?.buildingsDone.some((b) => b.building === 1734)]).toEqual(['feasible', true]);
  }, 20_000);

  it('市场买卖闭环、封建过渡（含同兵种零污染）与第 4 时代直帝（土耳其/西班牙/拜占庭/格鲁吉亚/孟加拉）', () => {
    const bengBuy = planCustomBuild(ctx, { civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1759, buildingId: 82, count: 1 }], techs: { loom: 'dark', ecoTechs: [202] }, market: { strategy: 'buy-stone-castle', buyStoneLots: 2 } });
    expect([bengBuy.status, bengBuy.milestones?.marketSummary?.executedLots, bengBuy.milestones?.marketSummary?.netDelta.stone]).toEqual(['feasible', 2, 200]);

    const sarSell = planCustomBuild(ctx, { civ: 'Saracens', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 2 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }], techs: { loom: 'dark', ecoTechs: [202] }, market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 } });
    expect([sarSell.status, sarSell.milestones?.marketSummary?.netDelta.stone, sarSell.milestones?.marketSummary?.netDelta.gold]).toEqual(['feasible', -200, 125]);

    const ft = planCustomBuild(ctx, { civ: 'Britons', targetAge: 3, milestoneBuildings: [{ buildingId: 87, count: 2 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 2 }], techs: { loom: 'dark', ecoTechs: [202] }, feudalTransition: { unitId: 4, buildingId: 87, buildingCount: 1, count: 6 } });
    expect([ft.status, ft.milestones?.feudalTransition?.completedCount, ft.milestones?.castleReach?.pop.military]).toEqual(['feasible', 6, 7]);
    expect(ft.milestones?.firstUnitDoneAt).toBeGreaterThanOrEqual(ft.milestones!.castleReach!.at);

    const turks = planCustomBuild(ctx, { civ: 'Turks', targetAge: 4, milestoneBuildings: [{ buildingId: 87, count: 1 }, { buildingId: 49, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 5, buildingId: 87, count: 1 }, { unitId: 36, buildingId: 49, count: 1 }], techs: { loom: 'dark', ecoTechs: [202, 203] } });
    expect([turks.status, turks.milestones?.fastImperial?.chemistryFree, turks.milestones?.fastImperial?.chemistryReadyAt === turks.milestones?.imperialReach?.at]).toEqual(['feasible', true, true]);

    const spa = planCustomBuild(ctx, { civ: 'Spanish', targetAge: 4, milestoneBuildings: [{ buildingId: 87, count: 1 }, { buildingId: 49, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 5, buildingId: 87, count: 1 }, { unitId: 36, buildingId: 49, count: 1 }], techs: { loom: 'dark', ecoTechs: [202, 203] } });
    expect([spa.status, spa.milestones?.fastImperial?.chemistryRequired, spa.milestones?.fastImperial?.chemistryFree, spa.milestones?.steadyWindowVerified]).toEqual(['feasible', true, false, true]);

    const byz = planCustomBuild(ctx, { civ: 'Byzantines', targetAge: 4, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }], techs: { loom: 'dark', ecoTechs: [202, 221, 15, 12] } });
    expect([byz.status, byz.timeline?.buildingsDone.some((b) => b.building === 84)]).toEqual(['feasible', true]);
    expect(planCustomBuild(ctx, { civ: 'Georgians', targetAge: 4, milestoneBuildings: [{ buildingId: 87, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 5, buildingId: 87, count: 1 }], techs: { loom: 'dark', ecoTechs: [202] } }).civSupport?.degradedToGenericEco).toBe(true);
    expect((planCustomBuild(ctx, { civ: 'Bengalis', targetAge: 4, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }], techs: { loom: 'dark', ecoTechs: [202] } }).timeline?.bonusVillagerEvents ?? []).reduce((s, e) => s + e.count, 0)).toBeGreaterThanOrEqual(4);
  }, 20_000);

  it('农田续种/休耕、采果门控、锁定施工/回滚、延迟采石闭环纠偏与锁定 phaseSplits 守卫', () => {
    const z = simulateBuild(makeOrder([{ vils: 3, actions: [gAct('farm', 3), bAct(70, 2)] }, { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] }], 2, 3), 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 200 }));
    expect([z.customTrace?.farms.built, z.steps[0]?.stock.food]).toEqual([0, 200]);

    const reseed = simulateBuild(makeOrder([{ vils: 3, actions: [gAct('farm', 1), gAct('wood', 2), bAct(50)] }, { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] }], 2, 3), 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 750 }));
    expect([reseed.customTrace?.farms.built, reseed.customTrace?.farms.reseedCount]).toEqual([1, 1]);

    const fallow = simulateBuild(makeOrder([{ vils: 3, actions: [gAct('farm', 3), bAct(50), bAct(70, 5)] }, { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] }], 2, 3), 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 900 }));
    expect(fallow.customTrace?.farms.fallowVillagerSeconds ?? 0).toBeGreaterThan(0);

    const noMill = simulateBuild(makeOrder([{ vils: 3, actions: [gAct('berries', 3)] }, { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] }], 2, 3, ['Portuguese']), 'Portuguese', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 120, naturalFood: nf(0, 0, 1) }));
    expect([noMill.customTrace?.naturalFood.berries.gathered, noMill.steps[0]?.stock.wood]).toEqual([0, 200]);

    const cumans = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Cumans', targetAge: 2, milestoneBuildings: [{ buildingId: 109, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }] });
    const tcEv = cumans.trace?.buildingEvents.find((e) => e.building === 109);
    expect([cumans.status, tcEv?.builders, tcEv !== undefined && tcEv.doneAt - tcEv.startedAt >= 134 && tcEv.doneAt - tcEv.startedAt <= 136]).toEqual(['feasible', 4, true]);

    const rb = simulateBuild(makeOrder([{ vils: 3, actions: [gAct('hunt', 3), bAct(70, 2)] }, { vils: 6, actions: [gAct('stone', 3), gAct('stone', 2, 'hunt'), bAct(584)] }, { vils: 6, actions: [bAct(82, 2)] }, { vils: 6, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] }], 2, 6), 'Khmer', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 1800, naturalFood: nf(8, 2), builderPlans: [{ buildingId: 82, builders: 4, fromPriority: ['stone', 'hunt'] }] }));
    expect([rb.anomalies.some((a) => a.type === 'timeout'), rb.buildingsDone.filter((x) => x.building === 82).length]).toEqual([false, 2]);

    const delayed = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 1759, buildingId: 82, count: 1 }, { unitId: 83, buildingId: 109, count: 1 }] }, { initialSeedOffset: { stoneStartVilDelay: 10 } });
    expect([delayed.status, delayed.iterations > 1, (delayed.iterationTrace?.at(-1)?.stoneStartVil ?? 99) < (delayed.iterationTrace?.[0]?.stoneStartVil ?? 0)]).toEqual(['feasible', true, true]);

    const locked = planCustomBuild(ctx, { schemaVersion: 1, civ: 'Franks', targetAge: 3, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 1 }], overrides: { phaseSplits: { castle: { food: 8, wood: 6, gold: 6, stone: 0 } } } });
    expect([locked.status, locked.blockers.some((x) => x.code === 'override_conflict'), locked.bestAttempt?.params.landing]).toEqual(['infeasible', true, { food: 8, wood: 6, gold: 6, stone: 0 }]);
  }, 20_000);

  it('求解器迭代记录开关、显式金石种子与 Arabia 派生矿量分支', async () => {
    const seedGoal = { schemaVersion: 1, civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }], steadyProduction: [{ unitId: 1759, buildingId: 82, count: 1 }, { unitId: 83, buildingId: 109, count: 1 }], maxIterations: 1 };
    const plain = planCustomBuild(ctx, seedGoal);
    const seeded = planCustomBuild(ctx, seedGoal, { initialSeedOffset: { stoneStartVilDelay: 10, goldStartVilDelay: 2 } });
    const plainFirst = plain.iterationTrace?.[0];
    const seededFirst = seeded.iterationTrace?.[0];
    expect([
      (seededFirst?.stoneStartVil ?? 0) - (plainFirst?.stoneStartVil ?? 0),
      (seededFirst?.goldStartVil ?? 0) - (plainFirst?.goldStartVil ?? 0),
    ]).toEqual([10, 2]);

    const noTrace = planCustomBuild(ctx, seedGoal, { recordIterationTrace: false });
    expect([Object.hasOwn(plain, 'iterationTrace'), Object.hasOwn(noTrace, 'iterationTrace'), noTrace.status === plain.status, noTrace.iterations]).toEqual([true, false, true, plain.iterations]);

    expect(lookupMapModelSync('arabia', '1v1')).toBeUndefined();
    try {
      await loadMapModel('arabia', '1v1');
      const arabia = planCustomBuild(ctx, { ...seedGoal, mapContext: { mapId: 'arabia' } });
      expect([arabia.goal.mapContext?.mineCaps, arabia.simOptions?.mineCaps]).toEqual([{ gold: 5600, stone: 1750 }, { gold: 5600, stone: 1750 }]);
    } finally {
      resetMapModelsLoaderForTest();
    }
    expect(lookupMapModelSync('arabia', '1v1')).toBeUndefined();
  }, 10_000);

  it('求解热路径等价回归：格鲁吉亚三靶场、单 TC 稳态与纵深锚点、前缀缓存开关与无 custom 开局', () => {
    const nonEnumProps = ['combatTrace', 'timelineSeries', 'cashflowEvents', 'openingLedger', 'observationTrace'] as const;
    const assertExactTimeline = (actual: BuildTimeline, expected: BuildTimeline, label: string) => {
      expect(JSON.stringify(actual), label).toBe(JSON.stringify(expected));
      for (const prop of nonEnumProps) {
        expect(Object.getOwnPropertyDescriptor(actual, prop), `${label}.${prop}`).toEqual(Object.getOwnPropertyDescriptor(expected, prop));
      }
    };
    const tsSamplesLen = (tl: BuildTimeline) =>
      (Object.getOwnPropertyDescriptor(tl, 'timelineSeries')?.value as { samples?: unknown[] } | undefined)?.samples?.length ?? -1;

    // P1-1: 格鲁吉亚封建三靶场 — 保留第 2 轮惩罚分与无缓存直跑完全一致
    const georgiansGoal: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Georgians', targetAge: 2, milestoneBuildings: [],
      steadyProduction: [{ unitId: 4, buildingId: 87, count: 3 }],
      horizonSec: 900, techs: { loom: 'dark' }, simParams: { autoHouses: true }, opening: DEFAULT_INITIAL_SETUP_CONFIG,
    };
    const g1 = solveCustomBuildPlan(ctx, georgiansGoal);
    const g2 = solveCustomBuildPlan(ctx, georgiansGoal);
    expect([g1.iterationTrace?.[1]?.penaltyScore, 'stage1Cache' in (g1.simOptions ?? {})]).toEqual([1221, false]);
    expect(JSON.stringify(g2)).toBe(JSON.stringify(g1));
    assertExactTimeline(g2.timeline!, g1.timeline!, 'georgians-repeat');

    // P1-2: 单 TC Generic 稳态开训（walkTiles = 2, 4, 7）补房与宏/时间线采样帧
    const genFeudalGoal: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Generic', targetAge: 2, milestoneBuildings: [],
      steadyProduction: [{ unitId: 4, buildingId: 87, count: 1 }],
      horizonSec: 900, techs: { ecoTechs: [202], loom: 'dark' }, simParams: { autoHouses: true }, opening: DEFAULT_INITIAL_SETUP_CONFIG,
    };
    const genFeudal = solveCustomBuildPlan(ctx, genFeudalGoal);
    const singleTcOrder: BuildOrder = {
      ...genFeudal.order!,
      steps: [
        { vils: 2, actions: [{ type: 'gather', task: 'wood', count: 2 }, { type: 'build', building: 562 }, { type: 'build', building: 584 }, { type: 'build', building: 12 }] },
        { vils: 2, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }] },
        { vils: 2, phase: 'feudal', actions: [{ type: 'build', building: 87 }, { type: 'gather', from: 'wood', task: 'gold', count: 1 }] },
      ],
    };
    const singleTcOpening = resolveOpeningState({
      config: { version: 1, preset: 'standard', overrides: { townCenterCount: 1, villagers: 2, scouts: 0, food: 600, wood: 900, gold: 0, stone: 0 } },
      civ: 'Generic', effectiveMapId: null, eco,
    });
    const singleTcRows = ([2, 4, 7] as const).map((walkTiles) => {
      const tl = simulateBuild(singleTcOrder, 'Generic', eco, ups, { walkTiles, autoHouses: true }, { ...genFeudal.simOptions!, opening: singleTcOpening, skipErrorBand: true, horizonSec: 500 });
      return [tl.housePaidAt, tl.macroTrace?.samples.length ?? -1, tsSamplesLen(tl)];
    });
    expect(singleTcRows).toEqual([
      [[324.9], 530, 69],
      [[334], 528, 69],
      [[348.6], 529, 63],
    ]);

    // P1-3: 真实求解订单删除 recordMacroTrace 后纵深期不写额外跳步锚点
    const franksStd = solveCustomBuildPlan(ctx, {
      schemaVersion: 1, civ: 'Franks', targetAge: 3, milestoneBuildings: [],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      horizonSec: 1500, techs: { ecoTechs: [202], loom: 'dark' }, simParams: { autoHouses: true }, opening: DEFAULT_INITIAL_SETUP_CONFIG,
    });
    const p13Rows = ([
      ['Georgians', g1],
      ['Franks', franksStd],
      ['Generic', genFeudal],
    ] as const).map(([civ, res]) => {
      const opts = { ...res.simOptions! };
      delete opts.recordMacroTrace;
      return tsSamplesLen(simulateBuild(res.order!, civ, eco, ups, { autoHouses: true }, opts));
    });
    expect(p13Rows).toEqual([666, 1774, 720]);

    // stage1PrefixCache 开启/关闭与无缓存直跑严格一致，且命中前缀不污染跨调用结果
    const baseOpts: CustomSimOptions = { ...g1.simOptions!, skipErrorBand: true, skipTimelineSeries: true };
    delete baseOpts.horizonSec;
    delete baseOpts.dynamicPool;
    delete baseOpts.recordMacroTrace;
    delete baseOpts.recordCashflow;
    const bpKey = JSON.stringify(baseOpts.builderPlans);
    const orderA = g1.order!;
    const orderB: BuildOrder = {
      ...orderA,
      id: `${orderA.id}-prefix-b`,
      steps: orderA.steps.map((st, idx) => (idx === orderA.steps.length - 1 ? { ...st, vils: st.vils + 1 } : st)),
    };
    const stepKeysOf = (bo: BuildOrder) => bo.steps.map((s) => JSON.stringify([s.vils, s.phase, s.waitForBuilt, s.actions]));
    const directB = simulateBuild(orderB, 'Georgians', eco, ups, { autoHouses: true }, baseOpts);
    const runWithCache = (cache: Stage1PrefixCache) => {
      simulateBuild(orderA, 'Georgians', eco, ups, { autoHouses: true }, { ...baseOpts, stage1Cache: { cache, bpKey, stepKeys: stepKeysOf(orderA), captureAllowed: true } });
      return simulateBuild(orderB, 'Georgians', eco, ups, { autoHouses: true }, { ...baseOpts, stage1Cache: { cache, bpKey, stepKeys: stepKeysOf(orderB), captureAllowed: true } });
    };
    const cacheOn = createStage1PrefixCache();
    const cacheOff: Stage1PrefixCache = { ...createStage1PrefixCache(), disablePrefixBuckets: true };
    const cachedB = runWithCache(cacheOn);
    const noBucketB = runWithCache(cacheOff);
    assertExactTimeline(cachedB, directB, 'prefix-cache-on');
    assertExactTimeline(noBucketB, directB, 'prefix-cache-off');
    expect(cacheOff.lastHitKind).toBe('miss');
    expect(['mid', 'terminal']).toContain(cacheOn.lastHitKind);

    // 普通无 custom 开局（buildOrders[0]）稳定零误差
    const plainOrder = buildOrders[0]!;
    const plain1 = simulateBuild(plainOrder, 'Generic', eco, ups, {});
    const plain2 = simulateBuild(plainOrder, 'Generic', eco, ups, { autoHouses: true });
    expect([plainOrder.id, plain1.anomalies.some((a) => a.type === 'timeout'), plain2.anomalies.some((a) => a.type === 'timeout')]).toEqual([plainOrder.id, false, false]);
    assertExactTimeline(simulateBuild(plainOrder, 'Generic', eco, ups, {}), plain1, 'plain-repeat');
  }, 20_000);

  it('7 国替换营地文案/量词、B2/B3、P1-1 格鲁吉亚免费赠车与 P1-2 图皮已有聚落', () => {
    const stdCases: readonly (readonly [string, string, string, string, '辆' | '座'])[] = [
      ['Georgians', '骡车', '磨坊', '骡车', '辆'],
      ['Armenians', '骡车', '磨坊', '骡车', '辆'],
      ['Poles', '伐木场', '大庄园', '采矿营地', '座'],
      ['Incas', '聚落', '聚落', '聚落', '座'],
      ['Mapuche', '聚落', '聚落', '聚落', '座'],
      ['Muisca', '聚落', '聚落', '聚落', '座'],
      ['Tupi', '聚落', '聚落', '聚落', '座'],
    ];
    for (const [civ, wLab, bLab, gLab, wMeas] of stdCases) {
      expect([campLabelForTask(civ, 'wood'), campLabelForTask(civ, 'berries'), campLabelForTask(civ, 'gold'), campMeasureForTask(civ, 'wood')], civ).toEqual([wLab, bLab, gLab, wMeas]);
      const std = planCustomBuild(ctx, goal({ civ, targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }], opening: DEFAULT_INITIAL_SETUP_CONFIG }));
      const notes = (std.order?.steps ?? []).map((s) => s.note ?? '');
      if (civ === 'Georgians') expect(notes).toContain('新村民用开局免费骡车伐木。');
      else expect(notes).toContain(`新村民去伐木并建${wLab}。`);
      expect(notes.some((n) => n.includes(`建${bLab}`))).toBe(true);
      const gold21 = planCustomBuild(ctx, goal({ civ, targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }], overrides: { feudalClickVils: 21, goldStartVil: 22 } }));
      expect((gold21.order?.steps ?? []).map((s) => s.note ?? '')).toContain(`兵营开工后补建${gLab}。`);
      if (civ === 'Georgians' || civ === 'Armenians') expect(notes.some((n) => /伐木场|采矿营地/.test(n)), civ).toBe(false);
      else if (civ !== 'Poles') expect(notes.some((n) => /伐木场|磨坊|采矿营地/.test(n)), civ).toBe(false);
    }

    // B2: 亚美尼亚低起始木首辆骡车
    const armLow = planCustomBuild(ctx, goal({ civ: 'Armenians', targetAge: 2, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }], opening: { version: 1, preset: 'standard', overrides: { wood: 50 } } }));
    expect((armLow.order?.steps ?? []).map((s) => s.note ?? '')).toContain('先补充伐木村民积攒首辆骡车木材。');
    expect((armLow.order?.steps ?? []).map((s) => s.note ?? '')).toContain('木材就绪后建骡车并继续伐木。');

    // 中国专属分支保持不动
    const chiCastle = planCustomBuild(ctx, goal({ civ: 'Chinese', targetAge: 3, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }));
    expect((chiCastle.order?.steps ?? []).map((s) => s.note ?? '')).toContain('中国低起始木先补吃肉村民再建磨坊。');

    // bindFreeCamp 不放宽普通营地去重；付费木车 + 1 辆未绑定免费车时，两次绑定依次返回 true/false
    const fw = createPlanWriter('Franks', 1, []);
    fw.emit(1, [gAct('wood', 1), { type: 'build', building: 562, campTask: 'wood' }], 'w');
    expect(fw.campOnce('wood')).toEqual([]);
    fw.emit(1, [gAct('gold', 1), { type: 'build', building: 584, campTask: 'gold' }], 'g');
    expect(fw.campOnce('gold')).toEqual([]);

    const gw = createPlanWriter('Georgians', 0, [1808]);
    gw.emit(1, [gAct('wood', 1), { type: 'build', building: 1808, campTask: 'wood' }], 'paid-wood');
    expect([gw.bindFreeCamp('wood'), gw.bindFreeCamp('wood'), gw.plannedCampCount('wood')]).toEqual([true, false, 2]);
    expect(gw.campOnce('gold')).toEqual([{ type: 'build', building: 1808, campTask: 'gold' }]);

    // P1-1: 格鲁吉亚 0-TC 200W/100S 与 300W/100S 对照
    const geo0 = (wood: number) => planCustomBuild(ctx, goal({
      civ: 'Georgians', targetAge: 2, milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }],
      opening: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, villagers: 3, scouts: 0, food: 200, wood, gold: 100, stone: 100 } },
    }));
    const geo200 = geo0(200);
    const geo200Step0Pay = (geo200.timeline?.cashflowEvents ?? []).find((e) => e.stepIndex === 0 && e.kind === 'build_foundation' && e.entityId === 1808);
    expect([geo200.status, geo200Step0Pay?.delta.food, geo200Step0Pay?.delta.wood]).toEqual(['feasible', -20, -80]);
    expect(geo200.order?.steps.some((s) => s.actions.some((a) => a.type === 'build' && a.building === 1808 && a.campTask === 'gold'))).toBe(true);
    expect(geo200.timeline?.customTrace?.landingEffectiveCamps).toEqual({ wood: 2, gold: 1, stone: 0 });
    const geo300 = geo0(300);
    expect([geo300.status, geo300.timeline?.customTrace?.landingEffectiveCamps]).toEqual(['feasible', { wood: 1, gold: 1, stone: 0 }]);

    // P1-2: 图皮 0-TC 500W/0S（首步扣 125W、第 5 步 0 建造且输出「新村民用已有聚落伐木。」、全单 0「免费」）
    const tupi500 = planCustomBuild(ctx, goal({
      civ: 'Tupi', targetAge: 2, milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 4, buildingId: 87, count: 1 }],
      opening: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, villagers: 3, scouts: 0, food: 200, wood: 500, gold: 100, stone: 0 } },
    }));
    const tupiPay = (tupi500.timeline?.cashflowEvents ?? []).find((e) => e.stepIndex === 0 && e.kind === 'build_foundation' && e.entityId === 2556);
    expect([tupi500.status, tupiPay?.delta.wood]).toEqual(['feasible', -125]);
    const tupiStep5 = tupi500.order?.steps[4];
    expect([tupiStep5?.actions.some((a) => a.type === 'build'), tupiStep5?.note]).toEqual([false, '新村民用已有聚落伐木。']);
    expect((tupi500.order?.steps ?? []).some((s) => (s.note ?? '').includes('免费'))).toBe(false);
  }, 20_000);
});

describe('免费经济科技等价与 0-TC / 0 浆果边界', () => {
  const unpaidCount = (tl: BuildTimeline) =>
    (tl.observationTrace?.stepActions ?? []).filter((a) => a.kind === 'research' && a.paidAt === null).length;
  const assertFreeTechEq = (label: string, base: CustomBuildGoal, extra: readonly number[]) => {
    const callerEco = [...extra];
    const freeSet = new Set(freeEcoTechIds(eco, base.civ, base.targetAge, false));
    const imp = solveCustomBuildPlan(ctx, base);
    const exp = solveCustomBuildPlan(ctx, { ...base, techs: { ...base.techs, ecoTechs: callerEco } });
    expect(callerEco, `${label} caller`).toEqual([...extra]);
    expect([exp.status, exp.milestones, exp.order?.steps, exp.timeline?.cashflowEvents], label).toEqual([imp.status, imp.milestones, imp.order?.steps, imp.timeline?.cashflowEvents]);
    const ghosts = (exp.order?.steps ?? []).flatMap((s) => s.actions).filter((a) => a.type === 'research' && freeSet.has(a.tech));
    expect([ghosts.length, unpaidCount(exp.timeline!)], `${label} ghost/unpaid`).toEqual([0, 0]);
    return exp;
  };

  it('5 国免费经济科技显式与隐式四项全等、法兰克磨坊零回归及 3-TC 无未付', async () => {
    const cases: readonly [string, readonly number[]][] = [
      ['Franks', [14, 13, 12]], ['Vikings', [213, 249]], ['Burmese', [202, 203, 221]], ['Bohemians', [55, 182, 278, 279]], ['Byzantines', [8, 280]],
    ];
    for (const [civ, ids] of cases) {
      const res = assertFreeTechEq(civ, { civ, targetAge: 4, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] }, ids);
      if (civ === 'Franks') expect(res.order!.steps.flatMap((s) => s.actions).filter((a) => a.type === 'build' && a.building === 68)).toHaveLength(1);
    }
    await loadMapModel('arabia', '1v1');
    try {
      for (const civ of ['Vikings', 'Byzantines'] as const) {
        const r3 = solveCustomBuildPlan(ctx, {
          civ, targetAge: 3, mapContext: { mapId: 'arabia' }, milestoneBuildings: [{ buildingId: 109, count: 2 }],
          steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }], techs: { loom: 'none', ecoTechs: freeEcoTechIds(eco, civ, 3, false) }, horizonSec: 1500,
        });
        expect(unpaidCount(r3.timeline!), civ).toBe(0);
      }
    } finally { resetMapModelsLoaderForTest(); }
  }, 20_000);

  it('穆伊斯卡非市场与带市场免费科技全等，拜占庭付费行会对照正常建市场付款', () => {
    const base: CustomBuildGoal = { civ: 'Muisca', targetAge: 4, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] };
    assertFreeTechEq('Muisca-none-15', base, [15]);
    const m87 = assertFreeTechEq('Muisca-87-15', { ...base, milestoneBuildings: [{ buildingId: 87, count: 1 }] }, [15]);
    expect([m87.status, m87.milestones?.imperialReach?.at, m87.goal.techs?.ecoTechs]).toEqual(['feasible', 1469.2, [15]]);
    assertFreeTechEq('Muisca-87-15-48', { ...base, milestoneBuildings: [{ buildingId: 87, count: 1 }] }, [15, 48]);
    assertFreeTechEq('Muisca-87-103-15-48', { ...base, milestoneBuildings: [{ buildingId: 87, count: 1 }, { buildingId: 103, count: 1 }] }, [15, 48]);
    assertFreeTechEq('Muisca-sell-stone', { ...base, market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2 } }, [15, 48]);
    const byzPaid = solveCustomBuildPlan(ctx, {
      civ: 'Byzantines', targetAge: 4, milestoneBuildings: [{ buildingId: 87, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }], techs: { ecoTechs: [15] },
    });
    expect(byzPaid.order?.steps.flatMap((s) => s.actions).some((a) => a.type === 'build' && a.building === 84)).toBe(true);
    const guilds = byzPaid.timeline?.observationTrace?.stepActions.find((a) => a.kind === 'research' && a.entityId === 15);
    expect([guilds?.paidAt !== null, guilds?.doneAt !== null]).toEqual([true, true]);
  }, 20_000);

  it('亚美尼亚与格鲁吉亚 0-TC 在 6 浆果无矛盾磨坊、0 浆果切打猎解死锁', () => {
    for (const civ of ['Armenians', 'Georgians'] as const) {
      const mk = (berries: number) => solveCustomBuildPlan(ctx, {
        civ, targetAge: 2, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }], mapFood: { berries },
        opening: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, villagers: 3, scouts: 0, food: 0, wood: 180, gold: 0, stone: 0 } },
      });
      const b6 = mk(6);
      expect((b6.order?.steps ?? []).map((s) => s.note ?? '').filter((n) => /等待.*木材|建磨坊/.test(n)), `${civ}-b6-notes`).toEqual([]);
      expect((b6.order?.steps ?? []).flatMap((s) => s.actions).some((a) => a.type === 'gather' && a.task === 'berries'), `${civ}-b6-gather`).toBe(true);
      const b0 = mk(0);
      const firstGather = b0.order!.steps[0]!.actions.find((a) => a.type === 'gather');
      expect(firstGather?.type === 'gather' ? firstGather.task : '', `${civ}-b0-s1`).toBe('hunt');
      const timeouts = b0.timeline!.anomalies.filter((a) => a.type === 'timeout').length;
      const badNotes = (b0.order?.steps ?? []).map((s) => s.note ?? '').filter((n) => n.includes('采浆果'));
      expect([timeouts, (b0.milestones?.feudalReach?.at ?? 0) > 0, badNotes.length], `${civ}-b0`).toEqual([0, true, 0]);
    }
  }, 20_000);

  it('南美 4 国 0 浆果不重复建聚落，全 56 国 3 条黑暗分支零残留采浆果文案', () => {
    const countSett = (res: ReturnType<typeof solveCustomBuildPlan>) =>
      (res.order?.steps ?? []).flatMap((s) => s.actions).filter((a) => a.type === 'build' && a.building === 2556).reduce((s, a) => s + (a.type === 'build' ? (a.count ?? 1) : 0), 0);
    for (const civ of ['Incas', 'Mapuche', 'Muisca', 'Tupi'] as const) {
      const base = { civ, mapFood: { berries: 0 }, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] };
      expect(countSett(solveCustomBuildPlan(ctx, { ...base, targetAge: 2 })), `${civ}-a2`).toBe(1);
      expect(countSett(solveCustomBuildPlan(ctx, { ...base, targetAge: 3 })), `${civ}-a3`).toBe(2);
      expect(countSett(solveCustomBuildPlan(ctx, { ...base, targetAge: 2, opening: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, villagers: 3, scouts: 0, food: 200, wood: 200, gold: 100, stone: 100 } } })), `${civ}-0tc`).toBe(1);
    }
    const baseParams: Parameters<typeof generateCandidatePlan>[2] = { feudalClickVils: 18, feudalAddedVils: 2, heavyBuilders: 3, transitionFarms: 2, stoneStartVil: 99, goldStartVil: 99, landing: { food: 10, wood: 6, gold: 4, stone: 0 }, phaseSplits: {} };
    const bad: string[] = [];
    for (const c of civs) {
      for (const [label, patch] of [['a2', { targetAge: 2 as const }], ['a3', { targetAge: 3 as const }], ['low', { targetAge: 2 as const, opening: { version: 1 as const, preset: 'standard' as const, overrides: { wood: 50 } } }]] as const) {
        const v = validateCustomBuildGoal(ctx, { civ: c.en, ...patch, mapFood: { berries: 0 }, steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }] });
        if (!v.ok) throw new Error(`${c.en}:${label}`);
        if (generateCandidatePlan(v.normalized, computeSteadyState(ctx, v.normalized, eco), baseParams, eco, undefined, ctx.trees).order.steps.some((s) => (s.note ?? '').includes('采浆果'))) bad.push(`${c.en}:${label}`);
      }
    }
    expect(bad).toEqual([]);
  }, 20_000);
});
