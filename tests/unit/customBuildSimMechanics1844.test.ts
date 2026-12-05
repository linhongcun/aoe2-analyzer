import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import ecoRaw from '../../data/game/eco.json';
import units from '../../data/game/units.json';
import { buildOrders } from '../../src/data/buildOrders';
import type { Action, BuildOrder, Task } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildPlannerContext, type CustomSimOptions } from '../../src/domain/customBuildPlanner';

let ctx: CustomBuildPlannerContext;
const eco = ecoRaw as unknown as EcoData;
const ups = Object.fromEntries((units as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees(), eco };
});

const g = (task: Task, count: number, from?: Task): Action => ({ type: 'gather', task, count, ...(from ? { from } : {}) });
const b = (building: number, count = 1): Action => ({ type: 'build', building, count });
const rTech = (tech: number): Action => ({ type: 'research', tech });
const age = (n: 2 | 3): Action => ({ type: 'ageUp', age: n });
const lureDeer: Action = { type: 'lure', target: 'deer' };

const nf = (sheep = 0, boar = 0, berries = 0, deerCount = 0) => ({
  sheep,
  boar,
  berries,
  deerCount,
  animalFood: { sheep: 100, boar: 340, deer: 140 },
  forageBushFood: 125,
  decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
});

function makeOrder(steps: BuildOrder['steps'], targetAge: 2 | 3, targetVils: number, civs: string[] = []): BuildOrder {
  return {
    id: 'synthetic-mechanics',
    name: { zh: '机制测试', en: 'mechanics test' },
    style: 'fast-castle',
    civs,
    map: 'Arabia',
    difficulty: 'beginner',
    target: { age: targetAge, vils: targetVils },
    summary: 'mechanics',
    sources: [{ title: 't', url: 'https://example.com', author: 'a', accessed: '2026-12-05' }],
    license: 'MIT',
    review: { status: 'draft' },
    steps,
  };
}

function baseCustom(patch: Partial<CustomSimOptions> = {}): CustomSimOptions {
  return {
    targetAge: 2,
    skipErrorBand: true,
    maxTimeSec: 1200,
    useConstructionTcTime: true,
    constructionTcBuildTime: 150,
    buildingPop: { 82: 20, 1251: 20 },
    naturalFood: nf(),
    farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: { '14': 75, '13': 125, '12': 175 }, upgradeMultiplier: 1, pendingReason: null },
    steadyProduction: [],
    trainingSites: {},
    builderPlans: [],
    initialCompletedTechs: [],
    ...patch,
  };
}

describe('custom build simulator mechanics', () => {
  it('legacy static build orders have no custom trace and remain deterministic', () => {
    for (const bo of buildOrders) {
      const a = simulateBuild(bo, 'Britons', eco, ups);
      const copy = simulateBuild(bo, 'Britons', eco, ups);
      expect(a.customTrace).toBeUndefined();
      expect(JSON.stringify(a)).toBe(JSON.stringify(copy));
    }
  }, 15000);

  it('produces zero farm food without built farms and handles Horse Collar, reseed, fallow, and Mayan pending fallback', () => {
    const zeroFarm = makeOrder(
      [
        { vils: 3, actions: [g('farm', 3), b(70, 2)], note: '无田开局' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      3,
    );
    const z = simulateBuild(zeroFarm, 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 200 }));
    expect(z.customTrace?.farms.built).toBe(0);
    expect(z.steps[0]?.stock.food).toBe(200);
    expect(z.anomalies.some((a) => a.type === 'timeout')).toBe(true);

    // 单块 175F 农田 1 次耗尽后触发 15s 单次续种（绝不双计）
    const singleReseed = makeOrder(
      [
        { vils: 3, actions: [g('farm', 1), g('wood', 2), b(50)], note: '建 1 田' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      3,
    );
    const rSingle = simulateBuild(singleReseed, 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 750 }));
    expect(rSingle.customTrace?.farms.built).toBe(1);
    expect(rSingle.customTrace?.farms.reseedCount).toBe(1);

    // 非免费文明手动研究马轭 14：仅研究完工后新建农田容量从 175 -> 250
    const horseCollarOrder = (withTech: boolean) =>
      makeOrder(
        [
          { vils: 3, actions: [g('hunt', 2), g('wood', 1), b(70, 2), b(68), b(562)], note: '开局前置' },
          { vils: 6, actions: [g('hunt', 2), g('wood', 1)], note: '备足点封与马轭粮木' },
          { vils: 6, phase: 'feudal-click', actions: [age(2)], note: '点封' },
          { vils: 6, phase: 'feudal', actions: [withTech ? rTech(14) : lureDeer], note: '到封研究马轭' },
          { vils: 8, actions: [g('farm', 1), g('wood', 1), b(50)], note: '马轭完工后种田' },
          { vils: 8, actions: [b(103), b(84)], note: '前置' },
          { vils: 8, phase: 'castle-click', actions: [age(3)], note: '耗尽 175F 对比 250F' },
        ],
        3,
        8,
      );
    const hcCfg = baseCustom({ targetAge: 3, maxTimeSec: 1100, naturalFood: nf(8, 2) });
    const noHc = simulateBuild(horseCollarOrder(false), 'Britons', eco, ups, { autoHouses: false }, hcCfg);
    const withHc = simulateBuild(horseCollarOrder(true), 'Britons', eco, ups, { autoHouses: false }, hcCfg);
    expect(withHc.steps[3]?.doneAt ?? 9999).toBeLessThanOrEqual(withHc.customTrace?.farms.firstPaidAt ?? 0);
    expect(noHc.customTrace?.farms.reseedCount).toBe(1);
    expect(withHc.customTrace?.farms.reseedCount).toBe(0);

    // 缺木休耕（1 田 60W + 5 房 125W = 185W，剩 15W < 60W 无法续种）
    const fallowOrder = makeOrder(
      [
        { vils: 3, actions: [g('farm', 3), b(50), b(70, 5)], note: '耗光木材后单田休耕' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      3,
    );
    const rFallow = simulateBuild(fallowOrder, 'Britons', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 900 }));
    expect(rFallow.customTrace?.farms.fallowVillagerSeconds ?? 0).toBeGreaterThan(0);

    // 玛雅 pending 回落数值防 NaN
    const mayanPlan = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Mayans',
      targetAge: 2,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 4, buildingId: 87, count: 1 },
      ],
    });
    expect(Number.isFinite(mayanPlan.foodBudget?.farmCapacityModel.baseCapacity ?? Number.NaN)).toBe(true);
    expect(mayanPlan.status).toBe('feasible');
  });

  it('gates berries by mill and scales SPECIAL_INCOME to zero when natural pool depletes', () => {
    const noMillOrder = makeOrder(
      [
        { vils: 3, actions: [g('berries', 3)], note: '无磨坊采果' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      3,
      ['Portuguese'],
    );
    const noMill = simulateBuild(noMillOrder, 'Portuguese', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 120, naturalFood: nf(0, 0, 1) }));
    expect(noMill.customTrace?.naturalFood.berries.gathered).toBe(0);
    expect(noMill.steps[0]?.stock.wood).toBe(200);

    const withMillOrder = makeOrder(
      [
        { vils: 3, actions: [g('berries', 3), b(68)], note: '磨坊采 1 丛果' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      3,
      ['Portuguese'],
    );
    const wShort = simulateBuild(withMillOrder, 'Portuguese', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 300, naturalFood: nf(0, 0, 1) }));
    const wLong = simulateBuild(withMillOrder, 'Portuguese', eco, ups, { autoHouses: false }, baseCustom({ maxTimeSec: 600, naturalFood: nf(0, 0, 1) }));
    expect(wShort.customTrace?.naturalFood.berries.depletedAt).not.toBeNull();
    expect(wShort.customTrace?.naturalFood.berries.gathered).toBeCloseTo(125, 0);
    expect(wLong.steps[0]?.stock.wood).toBe(wShort.steps[0]?.stock.wood);
  });

  it('enforces locked heavy construction durations, anti-early-withdraw, rollback, popCap, multi-TC slots, and observer conservation', () => {
    // 1) 库曼封建额外 TC 270s 基数：4 人 135s/540 村民秒，109:1 多槽完成 >= 3 批，稳态观测村民不并入落地分民
    const cumans = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Cumans',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 109, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 2 }],
    });
    expect(cumans.status).toBe('feasible');
    const tcEv = cumans.trace?.buildingEvents.find((e) => e.building === 109);
    expect(tcEv?.builders).toBe(4);
    expect((tcEv?.doneAt ?? 0) - (tcEv?.startedAt ?? 0)).toBeGreaterThanOrEqual(134);
    expect((tcEv?.doneAt ?? 0) - (tcEv?.startedAt ?? 0)).toBeLessThanOrEqual(136);
    expect(tcEv?.villagerSeconds ?? 0).toBeGreaterThanOrEqual(535);
    expect(tcEv?.villagerSeconds ?? 0).toBeLessThanOrEqual(545);
    const tcSlot1 = cumans.trace?.slotVerifications.find((s) => s.buildingId === 109 && s.slot === 1);
    expect(tcSlot1?.batches).toBeGreaterThanOrEqual(3);
    expect(tcSlot1?.continuous).toBe(true);
    const landingSum = Object.values(cumans.trace?.landingVillagers ?? {}).reduce((a, v) => a + v, 0);
    expect(cumans.trace?.steadyObserverVils ?? 0).toBeGreaterThan(0);
    expect(landingSum).toBeLessThan((cumans.timeline?.villagerEvents?.length ?? 0) + 3);

    // 2) 库曼 popCap 核验：5 初始 + 2 房 (10) + 1 额外 TC (5) = 20（绝非 25）
    const popOrder = makeOrder(
      [
        { vils: 3, actions: [g('hunt', 2), g('wood', 1), b(70, 2), b(68), b(562)], note: '2 房与前置' },
        { vils: 3, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 3, phase: 'feudal', actions: [b(109)], note: '封建 TC' },
        { vils: 12, actions: [g('wood', 9)], note: '额外 TC 完工后核验人口上限' },
      ],
      2,
      3,
      ['Cumans'],
    );
    const popTl = simulateBuild(
      popOrder,
      'Cumans',
      eco,
      ups,
      { autoHouses: false },
      baseCustom({ maxTimeSec: 1800, naturalFood: nf(12, 2), builderPlans: [{ buildingId: 109, builders: 2, fromPriority: ['wood', 'hunt'] }] }),
    );
    expect(popTl.buildingsDone.some((x) => x.building === 109)).toBe(true);
    expect(popTl.steps.at(-1)?.pop.cap).toBe(20);

    // 3) 城堡 200s 4 人 100s/400 村民秒 + 0.1s 后同 vils 步骤不可撤工 + +20 人口
    const castleOrder = makeOrder(
      [
        { vils: 3, actions: [g('hunt', 3), b(70, 2)], note: '开局房与羊' },
        { vils: 6, actions: [g('stone', 3), g('stone', 1, 'hunt'), b(584)], note: '4 人采石' },
        { vils: 6, actions: [b(82)], note: '拍堡' },
        { vils: 6, actions: [g('gold', 4, 'stone')], note: '尝试 0.1s 撤走采石施工民' },
        { vils: 6, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 6, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      6,
    );
    const castleTl = simulateBuild(
      castleOrder,
      'Khmer',
      eco,
      ups,
      { autoHouses: false },
      baseCustom({ maxTimeSec: 1500, naturalFood: nf(8, 2), builderPlans: [{ buildingId: 82, builders: 4, fromPriority: ['stone', 'hunt', 'wood'] }] }),
    );
    const cEv = castleTl.customTrace?.buildingEvents.find((e) => e.building === 82);
    expect(cEv?.builders).toBe(4);
    expect((cEv?.doneAt ?? 0) - (cEv?.startedAt ?? 0)).toBeGreaterThanOrEqual(99.5);
    expect(cEv?.villagerSeconds ?? 0).toBeGreaterThanOrEqual(398);
    expect(castleTl.steps.some((s) => s.pop.cap >= 35)).toBe(true);

    // 4) 6 民建 2 堡（需 8 锁定民 > 6）：startBuild 完整回滚零村民丢失，无 3600s 死锁
    const rollbackOrder = makeOrder(
      [
        { vils: 3, actions: [g('hunt', 3), b(70, 2)], note: '开局' },
        { vils: 6, actions: [g('stone', 3), g('stone', 2, 'hunt'), b(584)], note: '采石' },
        { vils: 6, actions: [b(82, 2)], note: '6 民拍 2 堡' },
        { vils: 6, phase: 'feudal-click', actions: [age(2)], note: '点封' },
        { vils: 6, phase: 'feudal', actions: [lureDeer], note: '到封' },
      ],
      2,
      6,
    );
    const rbTl = simulateBuild(
      rollbackOrder,
      'Khmer',
      eco,
      ups,
      { autoHouses: false },
      baseCustom({ maxTimeSec: 1800, naturalFood: nf(8, 2), builderPlans: [{ buildingId: 82, builders: 4, fromPriority: ['stone', 'hunt'] }] }),
    );
    expect(rbTl.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    expect(rbTl.buildingsDone.filter((x) => x.building === 82).length).toBe(2);
    expect(Object.values(rbTl.customTrace?.landingVillagers ?? {}).reduce((a, v) => a + v, 0)).toBe(6);
  });

  it('proves closed-loop stoneStartVilDelay recovery and strict hard-lock overrides', () => {
    const delayed = planCustomBuild(
      ctx,
      {
        schemaVersion: 1,
        civ: 'Bengalis',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 82, count: 1 }],
        steadyProduction: [
          { unitId: 1759, buildingId: 82, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
      },
      { initialSeedOffset: { stoneStartVilDelay: 10 } },
    );
    expect(delayed.status).toBe('feasible');
    expect(delayed.iterations).toBeGreaterThan(1);
    expect(delayed.iterationTrace?.[0]?.blockers.some((x) => x.resource === 'stone')).toBe(true);
    expect(delayed.iterationTrace?.at(-1)?.stoneStartVil ?? 99).toBeLessThan(delayed.iterationTrace?.[0]?.stoneStartVil ?? 0);

    const impossible = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 2 }],
      steadyProduction: [
        { unitId: 38, buildingId: 101, count: 2 },
        { unitId: 83, buildingId: 109, count: 1 },
      ],
      overrides: { feudalClickVils: 15 },
    });
    expect(impossible.status).toBe('infeasible');
    expect(impossible.bestAttempt?.params.feudalClickVils).toBe(15);
    expect(impossible.blockers.length).toBeGreaterThan(0);

    const singleOverride = planCustomBuild(
      ctx,
      {
        schemaVersion: 1,
        civ: 'Bengalis',
        targetAge: 3,
        milestoneBuildings: [{ buildingId: 82, count: 1 }],
        steadyProduction: [
          { unitId: 1759, buildingId: 82, count: 1 },
          { unitId: 83, buildingId: 109, count: 1 },
        ],
        overrides: { heavyBuilders: 4 },
      },
      { initialSeedOffset: { stoneStartVilDelay: 10 } },
    );
    expect(singleOverride.status).toBe('feasible');
    expect(singleOverride.iterations).toBeGreaterThan(1);
  });

  it('evaluates non-trivial dark/feudal phaseSplits without shape_invalid and never rewrites 4-resource locked splits', () => {
    const darkFull = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 2,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
      overrides: { feudalClickVils: 18, phaseSplits: { dark: { food: 12, wood: 6 } } },
    });
    expect(darkFull.timeline).not.toBeNull();
    expect(darkFull.blockers.some((x) => x.code === 'shape_invalid')).toBe(false);

    const darkPartial = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 2,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
      overrides: { feudalClickVils: 18, phaseSplits: { dark: { wood: 5 } } },
    });
    expect(darkPartial.timeline).not.toBeNull();
    expect(darkPartial.blockers.some((x) => x.code === 'shape_invalid')).toBe(false);

    const feudalSplit = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
      overrides: { phaseSplits: { feudal: { wood: 8, gold: 4 } } },
    });
    expect(feudalSplit.timeline).not.toBeNull();
    expect(feudalSplit.blockers.some((x) => x.code === 'shape_invalid')).toBe(false);

    const lockedCastle = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
      overrides: { phaseSplits: { castle: { food: 8, wood: 6, gold: 6, stone: 0 } } },
    });
    expect(lockedCastle.status).toBe('infeasible');
    expect(lockedCastle.blockers.some((x) => x.code === 'override_conflict')).toBe(true);
    expect(lockedCastle.bestAttempt?.params.landing).toEqual({ food: 8, wood: 6, gold: 6, stone: 0 });

    // 四项全锁且初始之和恰等于落地总人数时进入仿真，纠偏循环仍绝不改写锁定分民
    const lockedExact = planCustomBuild(ctx, {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
      overrides: { feudalClickVils: 25, feudalAddedVils: 2, phaseSplits: { castle: { food: 2, wood: 2, gold: 23, stone: 0 } } },
    });
    expect(lockedExact.status).toBe('infeasible');
    expect(lockedExact.bestAttempt?.params.landing).toEqual({ food: 2, wood: 2, gold: 23, stone: 0 });
  });
});
