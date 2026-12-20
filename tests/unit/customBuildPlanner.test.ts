// 自定义开局规划器：目标校验、稳态计算、代表路线、市场/封建过渡/直帝与仿真力学（合并原 4 份 customBuild*1844/1846 测试）。
import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { loadCore, loadTrees } from '../../src/data';
import { checkSemantics, type Action, type BuildOrder, type Task } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import {
  CUSTOM_BUILD_SCHEMA_VERSION, FORAGE_BUSH_FOOD, computeSteadyState,
  normalizeCivBuilding, planCustomBuild, solveCustomBuildPlan,
  validateCustomBuildGoal, type CustomBuildGoal, type CustomBuildPlannerContext, type CustomSimOptions,
} from '../../src/domain/customBuildPlanner';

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
  buildingPop: { 82: 20, 1251: 20 }, naturalFood: nf(),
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

  it('求解器迭代记录开关、显式金石种子与 Arabia 派生矿量分支', () => {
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

    const arabia = planCustomBuild(ctx, { ...seedGoal, mapContext: { mapId: 'arabia' } });
    expect([arabia.goal.mapContext?.mineCaps, arabia.simOptions?.mineCaps]).toEqual([{ gold: 5600, stone: 1750 }, { gold: 5600, stone: 1750 }]);
  }, 10_000);
});
