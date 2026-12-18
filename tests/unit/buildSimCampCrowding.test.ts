/**
 * Issue #2387 一期领域核心单测：
 * 覆盖营地槽位阶梯、100% 确定性、净回本四要素与文明序（日本 < 亚美尼亚 < 马里 < 穆伊斯卡 < 通用）、
 * 阿拉伯 3TC 25:00 多营地分流 vs 15:00 封建短局克制、容量守恒、骡车禁果、0-TC 格鲁吉亚赠车、
 * 聚落不误解锁浆果、次金隔离、骚扰躲避排槽、walkTiles 正交误差带与 steadyState/C7 同源对齐。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { buildOrders } from '../../src/data/buildOrders';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { createCampOwnershipTracker } from '../../src/domain/buildSimCampOwnership';
import {
  CAMP_PAYBACK_DEFAULTS,
  evaluateCampExpansion,
  resolveCampBuildingForTask,
} from '../../src/domain/buildSimCampPayback';
import {
  assignWorkerCampSlot,
  campDropWalkTiles,
  computeTaskTotalRatePerMin,
  slotBaseTiles,
  walkTilesScale,
} from '../../src/domain/buildSimCampSlots';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { buildCivCampPhysicsSnapshot } from '../../src/domain/customBuildPlanner/planCampExpansion';
import { withActualLanding } from '../../src/domain/customBuildPlanner/steadyState';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner/validateGoal';
import { projectMapToNaturalFoodConfig } from '../../src/domain/mapModel';

const eco = ECO as unknown as EcoData;
const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
let ctx: CustomBuildPlannerContext;

beforeAll(async () => {
  ctx = { core: CORE, trees: await loadTrees(), eco };
});

describe('#2387 营地槽位阶梯、walkTiles 正交与容量守恒', () => {
  it('分工种基础往返格数阶梯、berries K_eff<=1 与 walkTilesScale 夹取精确一致', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((r) => slotBaseTiles('wood', r))).toEqual([
      0.8, 0.8, 1.8, 1.8, 3.2, 3.2, 5.0, 5.0, 5.0,
    ]);
    for (const task of ['gold', 'stone'] as const) {
      expect([0, 3, 4, 5, 6, 9].map((r) => slotBaseTiles(task, r))).toEqual([1.2, 1.2, 2.8, 2.8, 4.8, 4.8]);
    }
    expect([0, 3, 4, 5, 6, 7, 8, 10].map((r) => slotBaseTiles('berries', r))).toEqual([1.5, 1.5, 3.0, 3.75, 4.5, 5.25, 6.0, 6.0]);

    // 2 座磨坊对 berries 不额外加内圈槽（K_berries_eff = min(K, 1)）
    const twoBerryZones = [
      { campId: 1, buildingId: 68, task: 'berries' as const, zoneIndex: 0, extraZoneTiles: 0, isSecondaryGold: false },
      { campId: 2, buildingId: 68, task: 'berries' as const, zoneIndex: 1, extraZoneTiles: 0, isSecondaryGold: false },
    ];
    const fifthBerry = assignWorkerCampSlot({
      task: 'berries',
      ordinalInTask: 4,
      activeZones: twoBerryZones,
      walkTiles: 4,
      fallbackTcTiles: 10,
      speed: 0.8,
    });
    expect(fifthBerry.zoneIndex).toBe(0);
    expect(fifthBerry.rank).toBe(4);
    expect(fifthBerry.dropWalkTiles).toBeCloseTo(3.0, 6);

    expect(campDropWalkTiles('wood', 2, 4)).toBeCloseTo(1.8, 6);
    expect(walkTilesScale(4)).toBeCloseTo(1.0, 6);
    expect(walkTilesScale(1)).toBeCloseTo(0.55, 6);
    expect(walkTilesScale(10)).toBeCloseTo(1.9, 6);
    expect(campDropWalkTiles('wood', 2, 2)).toBeLessThan(campDropWalkTiles('wood', 2, 4));
    expect(campDropWalkTiles('wood', 2, 4)).toBeLessThan(campDropWalkTiles('wood', 2, 7));
  });

  it('CampOwnershipTracker：容量守恒、骡车禁果、聚落归属隔离与次金独立分流', () => {
    const t = createCampOwnershipTracker();
    // 骡车（1808）严禁归属浆果
    t.registerStartingFreeCamp(1808);
    expect(t.unboundActiveCampCount()).toBe(1);
    const mockBindPhys = {
      wood: { workRate: 0.39, carry: 10, speed: 0.8, depositBonusMul: 1 },
      gold: { workRate: 0.38, carry: 10, speed: 0.8, depositBonusMul: 1 },
      stone: { workRate: 0.36, carry: 10, speed: 0.8, depositBonusMul: 1 },
      berries: { workRate: 0.31, carry: 10, speed: 0.8, depositBonusMul: 1 },
    };
    const siteDistances = { wood: 10, gold: 12, stone: 12, berries: 10 };
    t.bindUnboundActiveCamps({
      activeWorkersByTask: { wood: 0, gold: 0, stone: 0, berries: 4 },
      physicsByTask: mockBindPhys,
      walkTiles: 4,
      siteDistances,
    });
    expect(t.effectiveCampCount('berries')).toBe(0);
    expect(t.unboundActiveCampCount()).toBe(1);
    t.bindUnboundActiveCamps({
      activeWorkersByTask: { wood: 3, gold: 0, stone: 0, berries: 4 },
      physicsByTask: mockBindPhys,
      walkTiles: 4,
      siteDistances,
    });
    expect(t.effectiveCampCount('wood')).toBe(1);
    expect(t.unboundActiveCampCount()).toBe(0);

    // 聚落（2556）归属伐木后不能同时服务浆果
    const s = createCampOwnershipTracker();
    const ref1 = {};
    s.registerCampConstruction({
      constructionRef: ref1,
      buildingId: 2556,
      explicitTask: 'wood',
      source: 'step',
      queuedAt: 10,
      paidAt: 10,
      stepIndex: 1,
      cashflowSeqs: [],
    });
    expect(s.effectiveCampCount('wood')).toBe(0);
    expect(s.buildingCampCount('wood')).toBe(1);
    s.completeCampConstruction(ref1, 50);
    expect(s.effectiveCampCount('wood')).toBe(1);
    expect(s.effectiveCampCount('berries')).toBe(0);
    expect(s.verifyCapacityInvariant(new Map([[2556, 1]]))).toBe(true);

    // 次金隔离：主金 1 座隔离后次金初始 K=0，补建次金营地完工后 K=1
    const g = createCampOwnershipTracker();
    const mRef = {};
    g.registerCampConstruction({
      constructionRef: mRef,
      buildingId: 584,
      explicitTask: 'gold',
      source: 'step',
      queuedAt: 100,
      paidAt: 100,
      stepIndex: 2,
      cashflowSeqs: [],
    });
    g.completeCampConstruction(mRef, 135);
    expect(g.effectiveCampCount('gold')).toBe(1);
    g.enterSecondaryGoldIsolation();
    expect(g.effectiveCampCount('gold')).toBe(0);
    g.completeSecondaryGoldCamp({ buildingId: 584, paidAt: 265, doneAt: 300, cashflowSeqs: [] });
    expect(g.effectiveCampCount('gold')).toBe(1);
    expect(g.verifyCapacityInvariant(new Map([[584, 2]]))).toBe(true);
  });
});

describe('#2387 统一净回本模型、文明阈值序与短长局对照', () => {
  it('同文明同人数同窗 K=1->2：3 分钟与 4 民不回本；中长窗严格满足 日本 < 亚美尼亚 < 马里 < 穆伊斯卡 < 通用', () => {
    const evalForCiv = (civ: string, task: 'wood' | 'gold', workers: number, remainSec: number) => {
      const norm = validateCustomBuildGoal(ctx, {
        civ,
        targetAge: 2,
        techs: { ecoTechs: [202] },
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      });
      expect(norm.ok).toBe(true);
      if (!norm.ok) throw new Error(norm.errors.join(';'));
      const phys = buildCivCampPhysicsSnapshot(eco, norm.normalized, [202], 2);
      const p = phys.byTask[task];
      return evaluateCampExpansion({
        task,
        workerCount: workers,
        currentCamps: 1,
        buildingCampsInFlight: 0,
        workRate: p.workRate,
        carry: p.carry,
        speed: p.speed,
        depositBonusMul: p.depositBonusMul,
        walkTiles: 4,
        campCost: p.campCost,
        campBuildTimeSec: p.campBuildTimeSec,
        builderMultiplier: phys.builderMultiplier,
        remainingWindowSec: remainSec,
      });
    };

    // 4 民采金与 3 分钟短窗均不得触发
    expect(evalForCiv('Generic', 'gold', 4, 900).shouldExpand).toBe(false);
    expect(evalForCiv('Generic', 'gold', 4, 900).rejectReason).toBe('no_crowding_gain');
    expect(evalForCiv('Generic', 'wood', 8, 180).shouldExpand).toBe(false);
    expect(evalForCiv('Japanese', 'gold', 8, 180).shouldExpand).toBe(false);

    // 8 民采金中长窗：回本耗时严格满足 日本 < 亚美尼亚 < 马里 < 穆伊斯卡 < 通用
    const civsOrdered = ['Japanese', 'Armenians', 'Malians', 'Muisca', 'Generic'] as const;
    const paybacks = civsOrdered.map((c) => {
      const r = evalForCiv(c, 'gold', 8, 900);
      expect(r.shouldExpand, `${c} 15min 8 民采金应回本`).toBe(true);
      expect(r.deltaGrossRatePerSec).toBeGreaterThan(0);
      expect(Number.isFinite(r.breakevenSec)).toBe(true);
      return r.breakevenSec;
    });
    for (let i = 1; i < paybacks.length; i++) {
      expect(paybacks[i - 1]!, `${civsOrdered[i - 1]} < ${civsOrdered[i]}`).toBeLessThan(paybacks[i]!);
    }

    // 亚美尼亚骡车双资源造价等价和为 15 食 + 60 木 = 75（封建）
    expect(resolveCampBuildingForTask('Armenians', 'wood')).toBe(1808);
    expect(resolveCampBuildingForTask('Muisca', 'wood')).toBe(2556);
    expect(evalForCiv('Armenians', 'wood', 8, 600).campCostEquiv).toBe(75);
    expect(CAMP_PAYBACK_DEFAULTS.safetyMargin).toBe(1.15);
  });

  it('阿拉伯 3TC 25:00 触发多营地分流且 100% 确定性；15:00 封建短局保持克制', () => {
    const arabia = getMapPhysicalModel('arabia')!;
    const foodCfg = projectMapToNaturalFoodConfig(arabia, { deerCount: 0, herd: 'sheep' });
    const arabiaCommon = {
      mapFood: { herd: 'sheep' as const, sheep: foodCfg.sheep, sheepUnitFood: foodCfg.animalFood.sheep, boar: foodCfg.boar, berries: foodCfg.berries, deerCount: 0 },
      mapContext: { mapId: arabia.mapId, tier: 'typical' as const, hasWater: false, mineCaps: mapNominalMineCaps(arabia) ?? { gold: null, stone: null } },
      simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true, siteDistances: extractMapSiteDistances(arabia, 'typical') },
    };

    const boomGoal = {
      civ: 'Japanese',
      targetAge: 3 as const,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark' as const, ecoTechs: [14, 202, 203, 213] },
      horizonSec: 1500,
      ...arabiaCommon,
    };
    const r1 = planCustomBuild(ctx, boomGoal);
    const r2 = planCustomBuild(ctx, boomGoal);
    expect(r1.status).toBe('feasible');
    expect(JSON.stringify(r1.timeline?.macroTrace)).toBe(JSON.stringify(r2.timeline?.macroTrace));
    const totalLumberCamps = (r1.timeline?.observationTrace?.buildings ?? []).filter(
      (b) => b.buildingId === 562 && b.doneAt !== null && b.doneAt <= 1500,
    ).length;
    expect(totalLumberCamps).toBeGreaterThanOrEqual(2);
    expect((r1.timeline?.macroTrace?.autoCampsBuilt ?? 0) + (totalLumberCamps - 1)).toBeGreaterThanOrEqual(2);

    // 15:00 封建短局克制不盲目触发延展自动增营
    const shortFeudal = planCustomBuild(ctx, {
      civ: 'Generic',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 101, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 448, buildingId: 101, count: 1 },
      ],
      horizonSec: 900,
      ...arabiaCommon,
    });
    expect(shortFeudal.status).toBe('feasible');
    expect(shortFeudal.timeline?.macroTrace?.autoCampsBuilt ?? 0).toBe(0);
  });
});

describe('#2387 特殊文明边界、骚扰排槽与 steadyState/C7 同源', () => {
  it('木/矿聚落（2556）不得误解锁浆果池；0-TC 格鲁吉亚延迟赠骡车正常绑定且可解', () => {
    const muiscaProbe: BuildOrder = {
      ...buildOrders[0]!,
      id: 'muisca-berry-guard',
      name: { zh: '穆伊斯卡聚落归属探测', en: 'Muisca settlement guard' },
      target: { age: 2, vils: 10 },
      steps: [
        { vils: 3, actions: [{ type: 'gather', task: 'wood', count: 3 }, { type: 'build', building: 2556, count: 1, campTask: 'wood' }] },
        { vils: 6, actions: [{ type: 'gather', task: 'berries', count: 3 }] },
      ],
    };
    const tl = simulateBuild(muiscaProbe, 'Muisca', eco, ups, { walkTiles: 4 }, { recordCashflow: true });
    const built2556 = (tl.observationTrace?.buildings ?? []).filter((b) => b.buildingId === 2556);
    expect(built2556).toHaveLength(1);
    expect(built2556[0]!.campTask).toBe('wood');

    const nomadGeo = planCustomBuild(ctx, {
      civ: 'Georgians',
      targetAge: 2,
      opening: { version: 1, preset: 'nomad', overrides: {} },
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    });
    expect(nomadGeo.status).toBe('feasible');
    expect(nomadGeo.timeline?.buildingsDone.some((b) => b.building === 109)).toBe(true);
  });

  it('landingEffectiveCamps 捕获于开局落地刻不被延展 auto_camp 污染，且 withActualLanding 四字段恒等自洽', () => {
    const res = planCustomBuild(ctx, {
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [14, 202, 203, 213] },
      horizonSec: 1500,
    });
    expect(res.status).toBe('feasible');
    const steady = res.steadyState!;
    const landingCamps = res.timeline?.customTrace?.landingEffectiveCamps;
    expect(landingCamps).toBeDefined();
    expect(steady.actualCamps).toEqual(landingCamps);
    const updated = withActualLanding(steady, steady.landingVillagers, landingCamps);
    for (const r of ['wood', 'gold', 'stone'] as const) {
      const n = steady.landingVillagers[r];
      if (n > 0) {
        expect(updated.incomePerVilPerMin[r] * n).toBeCloseTo(updated.effectiveIncomePerMin[r], 6);
      }
    }
    const rK1 = computeTaskTotalRatePerMin({
      task: 'wood',
      workerCount: 10,
      effectiveCamps: 1,
      workRate: 0.39,
      carry: 10,
      speed: 0.8,
      walkTiles: 4,
      fallbackTcTiles: 10,
    });
    const rK2 = computeTaskTotalRatePerMin({
      task: 'wood',
      workerCount: 10,
      effectiveCamps: 2,
      workRate: 0.39,
      carry: 10,
      speed: 0.8,
      walkTiles: 4,
      fallbackTcTiles: 10,
    });
    expect(rK2).toBeGreaterThan(rK1);
  });

  it('raid_shelter 躲避工人不占内圈槽位且带骚扰运行四资源严格守恒', () => {
    const res = planCustomBuild(ctx, {
      civ: 'Generic',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 1 },
      ],
      simParams: {
        walkTiles: 4,
        harassmentEvents: [
          { type: 'raid_shelter', atSec: 540, task: 'wood', count: 4, durationSec: 30 },
          { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp', targetSite: 'secondary' },
        ],
      },
    });
    expect(res.status).toBe('feasible');
    const rep = res.timeline?.harassmentReport;
    expect(rep).toBeDefined();
    const end = rep!.ledgerAtEnd;
    for (const r of ['food', 'wood', 'gold', 'stone'] as const) {
      expect(end.harassmentDiscarded[r]).toBe(0);
      expect(Math.abs(end.gatheredTotal[r] - (end.deposited[r] + end.inHand[r]))).toBeLessThan(1e-4);
    }
  });
});
