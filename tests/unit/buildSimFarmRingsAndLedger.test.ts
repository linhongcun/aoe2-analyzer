/**
 * Issue 2388 沙盘二期多圈农田、高棉受控对照、误报精准过滤与零变动前移账本单测：
 * 与 buildSimWoodlineAndFarmRings.test.ts 职责拆分，保持单文件 < 500 行。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { armenianAssumption } from '../../src/domain/armenianEconomy';
import { extractMapSiteDistances, mapNominalMineCaps } from '../../src/domain/buildMapEnv';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { ASSUMPTIONS, simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import {
  FARM_RING_CONFIG,
  calibratedFarmRingTrip,
  computeMultiRingFarmRates,
  evaluateAutoFarmAnchor,
  farmRingForOrdinal,
  resolveFarmAnchorBuildingForCiv,
} from '../../src/domain/buildSimFarmRings';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { computeSteadyState, withActualLanding } from '../../src/domain/customBuildPlanner/steadyState';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner/validateGoal';
import { georgianAssumption, georgianContext } from '../../src/domain/georgianEconomy';
import { projectMapToNaturalFoodConfig } from '../../src/domain/mapModel';
import { POLISH_FARM_NOTE, POLISH_OPENING_NOTE } from '../../src/domain/polishEconomy';
import { computeRollingResourceLedger, resolveBaseStateAt } from '../../src/domain/sandboxRollingLedger';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import { DEFAULT_CUSTOM_BUILD_DRAFT, cloneCustomBuildDraft } from '../../src/features/builds/custom/customBuildCodec';
import { previewSteadyState } from '../../src/features/builds/custom/plannerAdapter';
import {
  formatCashflowEventLabel,
  resolveAutoCampPayment,
  resolveMuleRelocateMarker,
} from '../../src/features/builds/custom/sandboxCashflowLabel';
import { buildSteadyModelNotes } from '../../src/features/builds/custom/sandboxSteadyNotes';
import { buildSpendSummaryEntries } from '../../src/features/builds/sandboxSpendSummary';

const eco = ECO as unknown as EcoData;
const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
let ctx: CustomBuildPlannerContext;

beforeAll(async () => {
  ctx = { core: CORE, trees: await loadTrees(), eco };
});

function makeHorizonCustom(opts: {
  opening: ReturnType<typeof resolveOpeningState>;
  horizonSec: number;
  targetAge?: 2 | 3 | 4;
  builderPlans?: { buildingId: number; builders: number; fromPriority: ('food' | 'wood' | 'gold' | 'stone' | 'farm')[] }[];
  policy?: Parameters<typeof simulateBuild>[5] extends infer C ? (C extends { phase2Policy?: infer P } ? P : never) : never;
}) {
  return {
    targetAge: opts.targetAge ?? (2 as const),
    buildingPop: {},
    farm: { woodCost: 60, buildTime: 15, baseCapacity: 375, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
    naturalFood: {
      sheep: 0,
      boar: 0,
      berries: 0,
      deerCount: 0,
      animalFood: { sheep: 100, boar: 340, deer: 140 },
      forageBushFood: 125,
      decay: { sheep: 0.25, boar: 0.4, berries: 0, deer: 0.25 },
    },
    steadyProduction: [],
    trainingSites: {},
    builderPlans: (opts.builderPlans ?? []) as never[],
    opening: opts.opening,
    horizonSec: opts.horizonSec,
    dynamicPool: true,
    maxTimeSec: opts.horizonSec + 60,
    recordMacroTrace: true,
    recordCashflow: true,
    recordTimelineSeries: true,
    skipErrorBand: true,
    phase2Policy: opts.policy,
  };
}

function makeFarmBenchmarkOrder(opts: { farmers: number; extraMills?: number }): BuildOrder {
  return {
    id: 'bench-farm-phase2',
    name: { zh: '农田多圈受控对照', en: 'Farm Ring Benchmark' },
    style: 'boom',
    civs: ['Generic'],
    map: 'Arabia',
    difficulty: 'intermediate',
    target: { age: 2, vils: opts.farmers, time: '15:00' },
    summary: '农田多圈受控对照',
    sources: [],
    steps: [
      {
        vils: opts.farmers,
        note: '建造农田交存点并升封建',
        actions: [
          { type: 'gather', task: 'wood', count: opts.farmers },
          { type: 'build', building: 68, count: 1 + (opts.extraMills ?? 0) },
          { type: 'build', building: 12, count: 1 },
          { type: 'ageUp', age: 2 },
        ],
      },
      {
        vils: opts.farmers,
        phase: 'feudal',
        note: '铺田并全员种田',
        actions: [
          { type: 'build', building: 50, count: opts.farmers },
          { type: 'gather', task: 'farm', count: opts.farmers, from: 'wood' },
        ],
      },
    ],
  } as unknown as BuildOrder;
}

describe('Issue 2388 沙盘二期 · 多圈农田、高棉受控对照、误报过滤与零变动账本', () => {
  it('1a) 多圈农田走距阶梯、手推车+重犁外圈不误节流、0-TC 与 food=0 防 NaN、以及高棉公式不变性', () => {
    expect(farmRingForOrdinal(0, 1)).toBe(0);
    expect(farmRingForOrdinal(7, 1)).toBe(0);
    expect(farmRingForOrdinal(8, 1)).toBe(1);
    expect(farmRingForOrdinal(19, 1)).toBe(1);
    expect(farmRingForOrdinal(20, 1)).toBe(2);
    expect(farmRingForOrdinal(0, 0)).toBe(FARM_RING_CONFIG.fallbackRingWhenZeroAnchors);

    // 手推车 + 重犁下首圈触顶 24.0/分，二圈不被首圈 fillRate 误节流
    const baseFarm = eco.villager.tasks.farm!;
    const wr = baseFarm.workRate;
    const carryHcHp = (baseFarm.carry + 1) * 1.25 * 1.5;
    const spdHc = eco.villager.speed * 1.1 * 1.1;
    const r0 = calibratedFarmRingTrip({ workRate: wr, carry: carryHcHp, speed: spdHc, nearTiles: 2, ring: 0 });
    const r1 = calibratedFarmRingTrip({ workRate: wr, carry: carryHcHp, speed: spdHc, nearTiles: 2, ring: 1 });
    const r2 = calibratedFarmRingTrip({ workRate: wr, carry: carryHcHp, speed: spdHc, nearTiles: 2, ring: 2 });
    expect(r0.effectiveRate).toBeCloseTo(0.4, 6);
    expect(r1.effectiveRate).toBeGreaterThan(0.35);
    expect(r1.effectiveRate).toBeLessThan(0.4);
    expect(r2.effectiveRate).toBeLessThan(r1.effectiveRate);
    expect(r1.fillRate).toBeGreaterThan(r0.fillRate);

    expect(resolveFarmAnchorBuildingForCiv('Poles')).toBe(1734);
    expect(resolveFarmAnchorBuildingForCiv('Muisca')).toBe(2556);
    expect(resolveFarmAnchorBuildingForCiv('Generic')).toBe(68);

    const farmAnchorBase = {
      activeFarmers: 24,
      currentFarmAnchors: 2,
      farmAnchorsInFlight: 0,
      workRate: wr,
      carry: 12.5,
      speed: 0.88,
      nearTiles: 2,
      anchorCost: { food: 0, wood: 100, gold: 0, stone: 0 },
      anchorBuildTimeSec: 35,
      remainingWindowSec: 600,
    };
    expect(evaluateAutoFarmAnchor({ ...farmAnchorBase, farmNoWalk: true }).rejectReason).toBe('khmer_no_walk');
    expect(evaluateAutoFarmAnchor({ ...farmAnchorBase, activeFarmers: 16, farmNoWalk: false }).rejectReason).toBe('no_outer_ring_overflow');
    expect(evaluateAutoFarmAnchor({ ...farmAnchorBase, farmNoWalk: false }).shouldBuild).toBe(true);

    // 0-TC steadyState 估算 A_farm_est >= 2，且 actualLanding.food === 0 无 NaN
    const zeroTcVal = validateCustomBuildGoal(ctx, {
      civ: 'Generic',
      targetAge: 2,
      opening: { version: 1, preset: 'standard', overrides: { townCenterCount: 0, wood: 300, stone: 100, villagers: 3 } },
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
    });
    expect(zeroTcVal.ok).toBe(true);
    if (zeroTcVal.ok) {
      const st = computeSteadyState(ctx, zeroTcVal.normalized, eco);
      expect(st.estimatedFarmAnchors).toBeGreaterThanOrEqual(2);
      const zeroFood = withActualLanding(st, { food: 0, wood: 5, gold: 0, stone: 0 }, { wood: 1, gold: 1, stone: 1 }, 1);
      expect(Number.isFinite(zeroFood.effectiveIncomePerMin.food)).toBe(true);
      expect(zeroFood.effectiveIncomePerMin.food).toBe(0);
      expect(Number.isFinite(zeroFood.incomePerVilPerMin.food)).toBe(true);
    }

    const khmSumA2 = computeMultiRingFarmRates({
      farmCount: 32,
      farmAnchors: 2,
      workRate: wr * 0.95,
      carry: 10,
      speed: 0.8,
      nearTiles: 2,
      farmNoWalk: true,
    });
    const khmSumA4 = computeMultiRingFarmRates({
      farmCount: 32,
      farmAnchors: 4,
      workRate: wr * 0.95,
      carry: 10,
      speed: 0.8,
      nearTiles: 2,
      farmNoWalk: true,
    });
    expect(khmSumA2.totalPerMin).toBeCloseTo(khmSumA4.totalPerMin, 9);
    expect(khmSumA2.avgPerVilPerMin).toBeLessThanOrEqual(24.0 + 1e-9);
  });

  // 高棉受控对照（24 & 32 块田 × 同 10 分钟持续工时 × A_farm=2 vs A_farm=4，关闭 auto_farm_anchor）
  it.each([24, 32] as const)('1b) 高棉受控对照 · %i 块田（A_farm=2 vs A_farm=4）', (farmers) => {
    const orderA2 = makeFarmBenchmarkOrder({ farmers, extraMills: 0 });
    const orderA4 = makeFarmBenchmarkOrder({ farmers, extraMills: 2 });
    const openingF = (civ: string) =>
      resolveOpeningState({
        config: {
          version: 1,
          preset: 'standard',
          overrides: { townCenterCount: 1, villagers: farmers, scouts: 0, food: 700, wood: 12000, gold: 200, stone: 200 },
        },
        civ,
        effectiveMapId: null,
        eco,
      });
    const runFarm = (order: BuildOrder, civ: string) => {
      const tl = simulateBuild(
        order,
        civ,
        eco,
        ups,
        { walkTiles: 4, autoHouses: false },
        makeHorizonCustom({
          opening: openingF(civ),
          horizonSec: 1200,
          targetAge: 2,
          builderPlans: [
            { buildingId: 68, builders: 4, fromPriority: ['wood', 'farm'] },
            { buildingId: 12, builders: 2, fromPriority: ['wood', 'farm'] },
            { buildingId: 50, builders: 1, fromPriority: ['wood', 'farm'] },
          ],
          policy: { disableAutoFarmAnchor: true, disableWoodlineDegradation: true },
        }),
      );
      const series = tl.timelineSeries!;
      const startSec = series.landingEndSec;
      const sStart = series.samples.find((s) => s.atSec >= startSec)!;
      const sEnd = series.samples.find((s) => s.atSec >= startSec + 600)!;
      if (civ === 'Khmer' && order === orderA2) {
        const obs = tl.observationTrace!;
        expect(obs.cashflowEvents.length).toBe(farmers === 32 ? 332898 : 249674);
        const led1200 = computeRollingResourceLedger(obs, series, 1200, 'food');
        expect(led1200.complete).toBe(true);
        expect(led1200.residualError).toBeLessThan(1e-5);
        expect(led1200.windowEvents.length).toBe(farmers * 600);
        expect(led1200.latestEvent?.atSec).toBe(1200);
        expect(led1200.prevEvent?.atSec).toBe(1200);
      }
      return sEnd.cumulativeGathered.food - sStart.cumulativeGathered.food;
    };
    const genA2 = runFarm(orderA2, 'Generic');
    const genA4 = runFarm(orderA4, 'Generic');
    const khmA2 = runFarm(orderA2, 'Khmer');
    const khmA4 = runFarm(orderA4, 'Khmer');

    expect(genA4).toBeGreaterThan(genA2 + 250);
    expect(Math.abs(khmA4 - khmA2)).toBeLessThan(1e-3);
    expect(khmA2).toBeLessThanOrEqual(farmers * 0.4 * 600 + 1e-3);
    expect(khmA2 / genA2).toBeGreaterThan(khmA4 / genA4);
  });

  it('2) 延展 auto_farm_anchor 对非高棉外圈溢出自动触发并计次，对高棉严格零触发', () => {
    const farmers = 24;
    const order = makeFarmBenchmarkOrder({ farmers, extraMills: 0 });
    const runAnchor = (civ: string) =>
      simulateBuild(
        order,
        civ,
        eco,
        ups,
        { walkTiles: 4, autoHouses: false },
        makeHorizonCustom({
          opening: resolveOpeningState({
            config: {
              version: 1,
              preset: 'standard',
              overrides: { townCenterCount: 1, villagers: farmers, scouts: 0, food: 700, wood: 12000, gold: 200, stone: 200 },
            },
            civ,
            effectiveMapId: null,
            eco,
          }),
          horizonSec: 1200,
          targetAge: 2,
          builderPlans: [
            { buildingId: 68, builders: 4, fromPriority: ['wood', 'farm'] },
            { buildingId: 12, builders: 2, fromPriority: ['wood', 'farm'] },
            { buildingId: 50, builders: 1, fromPriority: ['wood', 'farm'] },
          ],
          policy: { disableWoodlineDegradation: true },
        }),
      );

    const gen = runAnchor('Generic');
    const khm = runAnchor('Khmer');
    expect(gen.macroTrace?.autoFarmAnchorsBuilt ?? 0).toBeGreaterThanOrEqual(1);
    expect((gen.observationTrace?.cashflowEvents ?? []).some((e) => e.kind === 'auto_farm_anchor')).toBe(true);
    expect(khm.macroTrace?.autoFarmAnchorsBuilt ?? 0).toBe(0);
    expect((khm.observationTrace?.cashflowEvents ?? []).some((e) => e.kind === 'auto_farm_anchor')).toBe(false);
  });

  it('3) 高棉及同根因文明告警精准过滤、SteadyStateCard 仅高棉输出免回仓说明、保留真实训练/波兰边界告警', () => {
    const khmerPlan = planCustomBuild(ctx, {
      civ: 'Khmer',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
    });
    expect(khmerPlan.status).toBe('feasible');
    expect(khmerPlan.steadyState?.farmNoWalk).toBe(true);
    expect(khmerPlan.steadyState?.warnings).toEqual([]);
    expect(khmerPlan.feasibilityNotes).toEqual([]);

    const khmNotes = buildSteadyModelNotes(khmerPlan.steadyState!, 'Khmer');
    expect(khmNotes.some((n) => n.includes('高棉农田直接入库，外圈也不用回仓'))).toBe(true);
    const frkPreview = previewSteadyState(
      { core: CORE, trees: ctx.trees },
      cloneCustomBuildDraft({ ...DEFAULT_CUSTOM_BUILD_DRAFT, civ: 'Franks', targetAge: 3 }),
    );
    expect(frkPreview.ok).toBe(true);
    if (frkPreview.ok && frkPreview.mode === 'plan') {
      expect(frkPreview.steady.farmNoWalk).toBe(false);
      expect(buildSteadyModelNotes(frkPreview.steady, 'Franks').some((n) => n.includes('高棉农田'))).toBe(false);
    }

    for (const civ of ['Malians', 'Aztecs', 'Mayans']) {
      const p = previewSteadyState(
        { core: CORE, trees: ctx.trees },
        cloneCustomBuildDraft({ ...DEFAULT_CUSTOM_BUILD_DRAFT, civ, targetAge: 3 }),
      );
      expect(p.ok).toBe(true);
      if (p.ok && p.mode === 'plan') {
        expect(p.steady.warnings.some((w) => w.includes('未计入') && (w.includes('携') || w.includes('存') || w.includes('耐久')))).toBe(false);
      }
    }

    const polPreview = previewSteadyState(
      { core: CORE, trees: ctx.trees },
      cloneCustomBuildDraft({ ...DEFAULT_CUSTOM_BUILD_DRAFT, civ: 'Poles', targetAge: 3 }),
    );
    expect(polPreview.ok).toBe(true);
    if (polPreview.ok && polPreview.mode === 'plan') {
      expect(polPreview.steady.warnings.some((w) => w.includes('农田即时收获未计入'))).toBe(true);
      expect(polPreview.steady.warnings.some((w) => w.includes('采石'))).toBe(false);
    }
  });

  it('4) 零变动 mule_relocate 账本隔离守恒、损坏前移标记兜底、支出摘要排除前移与逐字文案守卫', () => {
    const arabia = getMapPhysicalModel('arabia')!;
    const arm = planCustomBuild(ctx, {
      civ: 'Armenians',
      targetAge: 3,
      mapFood: projectMapToNaturalFoodConfig(arabia),
      mapContext: { mapId: 'arabia', mineCaps: mapNominalMineCaps(arabia) ?? undefined },
      milestoneBuildings: [
        { buildingId: 109, count: 1 },
        { buildingId: 87, count: 2 },
      ],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 2 },
        { unitId: 24, buildingId: 87, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [14, 202, 203, 213] },
      simParams: { walkTiles: 4, siteDistances: extractMapSiteDistances(arabia) },
      horizonSec: 1500,
    });
    expect(arm.status).toBe('feasible');
    const obs = arm.timeline!.observationTrace!;
    const series = arm.timeline!.timelineSeries!;
    const relocEv = obs.cashflowEvents.find((e) => e.kind === 'mule_relocate');
    expect(relocEv).toBeDefined();

    const woodAtReloc = computeRollingResourceLedger(obs, series, relocEv!.atSec, 'wood');
    expect(woodAtReloc.complete).toBe(true);
    expect(woodAtReloc.windowRelocateCount).toBeGreaterThanOrEqual(1);
    expect(woodAtReloc.residualError).toBeLessThan(1e-6);
    expect(woodAtReloc.windowEvents.some((e) => e.kind === 'mule_relocate')).toBe(true);
    const foodAtReloc = computeRollingResourceLedger(obs, series, relocEv!.atSec, 'food');
    expect(foodAtReloc.windowRelocateCount).toBe(0);
    expect(foodAtReloc.windowEvents.some((e) => e.kind === 'mule_relocate')).toBe(false);

    const summary = buildSpendSummaryEntries(
      { food: foodAtReloc, wood: woodAtReloc, gold: woodAtReloc, stone: woodAtReloc },
      CORE,
    );
    expect(summary.some((i) => i.fullLabel.includes('前移'))).toBe(false);

    const baseAtReloc = resolveBaseStateAt(obs, series, null, relocEv!.atSec);
    expect(baseAtReloc.recentKeyEvents.some((e) => e.kind === 'mule_relocate')).toBe(true);

    expect(
      formatCashflowEventLabel(
        { kind: 'auto_wood_refresh', entityId: 562, campSource: 'auto_wood_refresh', campTask: 'wood', labelZh: '建筑 562' },
        CORE,
        { forCapsule: true },
      ),
    ).toBe('刷新贴林 · 伐木场');
    expect(
      formatCashflowEventLabel(
        { kind: 'mule_relocate', entityId: 1808, campSource: 'mule_relocate', campTask: 'wood', labelZh: '伐木骡车贴林前移' },
        CORE,
        { forCapsule: true },
      ),
    ).toBe('骡车前移 · 0 木 · 停工');
    expect(
      formatCashflowEventLabel(
        { kind: 'auto_farm_anchor', entityId: 68, campSource: 'auto_farm_anchor', campTask: 'farm', labelZh: '建筑 68' },
        CORE,
        { forCapsule: true },
      ),
    ).toBe('补农田交存点 · 磨坊');
    const cfMap = new Map([[100, { kind: 'mule_relocate' as const, atSec: 900 }]]);
    expect(resolveMuleRelocateMarker({ startedAt: 900, downtimeSec: 4.5, cashflowSeq: 100 }, cfMap, true)).toEqual({
      missingRecord: false,
      downtimeSec: 4.5,
    });
    expect(resolveMuleRelocateMarker({ startedAt: 900, downtimeSec: 4.5, cashflowSeq: 999 }, cfMap, true).missingRecord).toBe(true);
    expect(resolveAutoCampPayment({ paidAt: 900, cashflowSeqs: [] }, new Map(), true).missingRecord).toBe(true);

    const joinedAssumptions = ASSUMPTIONS.join('\n');
    expect(joinedAssumptions).not.toContain('免回仓');
    expect(joinedAssumptions).toContain('外圈也不用回仓');
    expect(joinedAssumptions).toContain('每消耗 600 木，单程多走 1 格，最多增加 6 格');
    expect(joinedAssumptions).toContain('首圈 8 块田，二圈 12 块田单程多走 3 格，其余归三圈，多走 6 格');

    const armNote = armenianAssumption(eco);
    expect(armNote).toContain('已模拟伐木骡车贴林前移和本区短暂停工');
    expect(armNote).not.toContain('搬迁未模拟');
    const ecoNoGeo = structuredClone(eco);
    ecoNoGeo.civEco.Georgians = ecoNoGeo.civEco.Georgians!.filter((r) => (r as { tech?: number }).tech !== 925);
    const geoNoStart = georgianAssumption(ecoNoGeo, georgianContext(ecoNoGeo));
    expect(geoNoStart).toContain('未应用起始免费骡车');
    expect(geoNoStart).not.toContain('搬迁未模拟');
    expect(POLISH_FARM_NOTE).toContain('未指定农田与大庄园的邻接');
    expect(POLISH_OPENING_NOTE).toContain('农田即时收获未计入');

    const footerSrc = readFileSync(resolve('src/features/builds/SandboxScienceFooter.tsx'), 'utf8');
    expect(footerSrc).not.toMatch(/from\s+['"][^'"]*(?:buildSim|customBuildPlanner|data\/core)['"]/);
    const footerPlain = footerSrc.replace(/<[^>]+>/gu, '').replace(/\{' '\}/gu, ' ').replace(/\s+/gu, ' ');
    expect(footerPlain).toContain('每消耗 600 木，单程多走 1 格，最多增加 6 格');
    expect(footerPlain).toContain('高棉农田直接入库，外圈也不用回仓');
  });
});
