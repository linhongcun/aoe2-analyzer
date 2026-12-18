/**
 * Issue 2388 沙盘二期林线退化、玛雅耐久折算、局部刷新保 K 退役、伐木骡车零费前移停复工、
 * 非延展前移、显式 campRefresh 步骤、骚扰第 5 参透传与 K=2 双木区隔离单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { createCampOwnershipTracker } from '../../src/domain/buildSimCampOwnership';
import { countEligibleFarmAnchorsFromEntities } from '../../src/domain/buildSimFarmRings';
import {
  MULE_RELOCATE_CONFIG,
  WOODLINE_DEGRADATION_CONFIG,
  canBuildingServeCampAssignment,
  computeMuleRelocateDowntimeSec,
  computeWoodlineExtraTiles,
  computeWoodlineGrossDelta,
  evaluateMuleRelocate,
  evaluateWoodlineRefresh,
  woodDropWalkTiles,
} from '../../src/domain/buildSimWoodline';
import { computeRollingResourceLedger } from '../../src/domain/sandboxRollingLedger';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';

const eco = ECO as unknown as EcoData;
const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;

function makeHorizonCustom(opts: {
  opening: ReturnType<typeof resolveOpeningState>;
  horizonSec: number;
  targetAge?: 2 | 3 | 4;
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
    builderPlans: [],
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

function makeWoodBenchmarkOrder(opts: { workers: number; woodCampId: number; explicitRefresh?: boolean }): BuildOrder {
  const steps: BuildOrder['steps'] = [
    {
      vils: opts.workers,
      note: '开局建木营地并全员伐木',
      actions: [
        { type: 'gather', task: 'wood', count: opts.workers },
        { type: 'build', building: opts.woodCampId, count: 1, campTask: 'wood' },
        { type: 'build', building: 68, count: 1 },
      ],
    },
    { vils: opts.workers, note: '升封建', actions: [{ type: 'ageUp', age: 2 }] },
    { vils: opts.workers, note: '研发双刃斧', actions: [{ type: 'research', tech: 202 }] },
  ];
  if (opts.explicitRefresh) {
    steps.push(
      { vils: opts.workers, note: '建兵营推进林线消耗', actions: [{ type: 'build', building: 12, count: 3 }] },
      { vils: opts.workers, note: '显式局部刷新伐木场', actions: [{ type: 'build', building: opts.woodCampId, count: 1, campRefresh: true }] },
    );
  }
  return {
    id: 'bench-wood-phase2',
    name: { zh: '林线对照测试', en: 'Woodline Benchmark' },
    style: 'boom',
    civs: ['Generic'],
    map: 'Arabia',
    difficulty: 'intermediate',
    target: { age: 2, vils: opts.workers, time: '20:00' },
    summary: '林线受控对照',
    sources: [],
    steps,
  } as unknown as BuildOrder;
}

describe('Issue 2388 沙盘二期 · 林线退化、局部刷新与伐木骡车前移', () => {
  it('1) 林线累计毛消耗、+6.0 格封顶、玛雅耐久折算、walkTiles 防双扣与骡车停工时长', () => {
    expect(computeWoodlineExtraTiles(0)).toBe(0);
    expect(computeWoodlineExtraTiles(599.9)).toBe(0);
    expect(computeWoodlineExtraTiles(600)).toBe(1);
    expect(computeWoodlineExtraTiles(1200)).toBe(2);
    expect(computeWoodlineExtraTiles(3600)).toBe(6);
    expect(computeWoodlineExtraTiles(99999)).toBe(WOODLINE_DEGRADATION_CONFIG.maxExtraTiles);

    expect(computeWoodlineGrossDelta(115, 1.15)).toBeCloseTo(100, 6);
    expect(computeWoodlineExtraTiles(computeWoodlineGrossDelta(689, 1.15))).toBe(0);
    expect(computeWoodlineExtraTiles(computeWoodlineGrossDelta(690, 1.15))).toBe(1);

    for (const w of [2, 4, 7]) {
      const d0 = woodDropWalkTiles(0, w, 0);
      expect(woodDropWalkTiles(0, w, 2) - d0).toBeCloseTo(2.0, 9);
      expect(woodDropWalkTiles(0, w, 6) - d0).toBeCloseTo(6.0, 9);
    }

    expect(computeMuleRelocateDowntimeSec(1.0)).toBe(MULE_RELOCATE_CONFIG.baseDowntimeSec);
    expect(computeMuleRelocateDowntimeSec(1.1)).toBeCloseTo(4.5, 6);
    expect(computeMuleRelocateDowntimeSec(1.1 * 1.1)).toBeCloseTo(4.1, 6);
  });

  it('2) CampOwnershipTracker K=2 单林区刷新隔离、退役保 K、聚落 ΔA_farm=0 与权限校验', () => {
    expect(canBuildingServeCampAssignment(68, 'farm')).toBe(true);
    expect(canBuildingServeCampAssignment(1734, 'farm')).toBe(true);
    expect(canBuildingServeCampAssignment(2556, 'farm')).toBe(true);
    expect(canBuildingServeCampAssignment(1808, 'farm')).toBe(false);
    expect(canBuildingServeCampAssignment(1808, 'berries')).toBe(false);
    expect(canBuildingServeCampAssignment(562, 'farm')).toBe(false);

    const tracker = createCampOwnershipTracker();
    const c1 = {};
    const c2 = {};
    const e1 = tracker.registerCampConstructionPhase2({
      constructionRef: c1,
      buildingId: 2556,
      source: 'step',
      explicitTask: 'wood',
      queuedAt: 0,
      paidAt: 0,
      stepIndex: 0,
      cashflowSeqs: [1],
    });
    const e2 = tracker.registerCampConstructionPhase2({
      constructionRef: c2,
      buildingId: 2556,
      source: 'step',
      explicitTask: 'wood',
      queuedAt: 10,
      paidAt: 10,
      stepIndex: 1,
      cashflowSeqs: [2],
    });
    tracker.completeCampConstructionPhase2(c1, 40);
    tracker.completeCampConstructionPhase2(c2, 50);
    expect(tracker.effectiveCampCount('wood')).toBe(2);

    const built = new Map<number, number>([
      [109, 1],
      [2556, 2],
    ]);
    expect(tracker.countEligibleFarmAnchors(built)).toBe(1);
    expect(tracker.recordWoodZoneGrossExtraction(e1.campId, 1300)).toBe(true);
    expect(tracker.recordWoodZoneGrossExtraction(e2.campId, 700)).toBe(true);

    const cRefresh = {};
    tracker.registerCampConstructionPhase2({
      constructionRef: cRefresh,
      buildingId: 2556,
      source: 'auto_wood_refresh',
      explicitTask: 'wood',
      queuedAt: 500,
      paidAt: 500,
      stepIndex: null,
      cashflowSeqs: [10],
      replacesCampId: e1.campId,
    });
    expect(tracker.effectiveCampCount('wood')).toBe(2);
    built.set(2556, 3);
    const done = tracker.completeWoodlineRefresh(cRefresh, 540);
    expect(done).not.toBeNull();
    expect(done!.retiredCampId).toBe(e1.campId);
    expect(done!.newCamp.zoneIndex).toBe(0);
    expect(done!.newCamp.extraZoneTiles).toBe(0);
    expect(tracker.effectiveCampCount('wood')).toBe(2);
    expect(tracker.allCamps().find((x) => x.campId === e1.campId)?.status).toBe('retired');
    expect(tracker.woodlineZoneStates().find((z) => z.campId === e2.campId)?.extraWoodlineTiles).toBe(1);
    expect(tracker.countEligibleFarmAnchors(built)).toBe(1);
    expect(tracker.verifyCapacityInvariant(built)).toBe(true);

    const cFarmSettle = {};
    tracker.registerCampConstructionPhase2({
      constructionRef: cFarmSettle,
      buildingId: 2556,
      source: 'auto_farm_anchor',
      explicitTask: 'farm',
      queuedAt: 600,
      paidAt: 600,
      stepIndex: null,
      cashflowSeqs: [11],
    });
    built.set(2556, 4);
    tracker.completeCampConstructionPhase2(cFarmSettle, 640);
    expect(tracker.countEligibleFarmAnchors(built)).toBe(2);
    expect(tracker.verifyCapacityInvariant(built)).toBe(true);
    expect(
      countEligibleFarmAnchorsFromEntities(
        new Map([
          [109, 1],
          [1808, 3],
        ]),
        [{ buildingId: 1808, status: 'active', task: 'wood' }],
      ),
    ).toBe(1);
  });

  it('3) 三路径净木对照：短窗防亏、中长窗 刷新 > 不刷新 & 日本 > 通用 & 骡车 > 固定不刷新、矿区骡车不触发', () => {
    const baseEval = {
      campId: 1,
      zoneIndex: 0,
      buildingId: 562,
      zoneWorkerCount: 8,
      grossWoodExtracted: 1200,
      extraWoodlineTiles: 2,
      refreshInFlight: false,
      workRate: 0.388 * 1.2 * 1.2,
      carry: 13,
      speed: 0.88,
      depositBonusMul: 1,
      mayanWoodMul: 1,
      walkTiles: 4,
      campBuildTimeSec: 35,
      builderMultiplier: 1,
    };
    expect(evaluateWoodlineRefresh({ ...baseEval, campCost: { food: 0, wood: 100, gold: 0, stone: 0 }, remainingWindowSec: 180 }).shouldRefresh).toBe(false);
    const genLong = evaluateWoodlineRefresh({ ...baseEval, campCost: { food: 0, wood: 100, gold: 0, stone: 0 }, remainingWindowSec: 900 });
    const jpLong = evaluateWoodlineRefresh({ ...baseEval, campCost: { food: 0, wood: 50, gold: 0, stone: 0 }, remainingWindowSec: 900 });
    expect(genLong.shouldRefresh).toBe(true);
    expect(jpLong.shouldRefresh).toBe(true);
    expect(jpLong.expectedNetGain).toBeGreaterThan(genLong.expectedNetGain);

    expect(
      evaluateMuleRelocate({
        campId: 2,
        zoneIndex: 0,
        buildingId: 1808,
        campTask: 'gold',
        campStatus: 'active',
        zoneWorkerCount: 8,
        grossWoodExtracted: 1200,
        extraWoodlineTiles: 2,
        alreadyRelocating: false,
        workRate: 0.388,
        carry: 10,
        speed: 0.8,
        walkTiles: 4,
        unit1808SpeedMul: 1,
        remainingWindowSec: 600,
      }).rejectReason,
    ).toBe('not_wood_mule_cart');

    const openingFor = (civ: string) =>
      resolveOpeningState({
        config: {
          version: 1,
          preset: 'standard',
          overrides: { townCenterCount: 1, villagers: 8, scouts: 0, food: 800, wood: 500, gold: 200, stone: 200 },
        },
        civ,
        effectiveMapId: null,
        eco,
      });
    const woodOrder = makeWoodBenchmarkOrder({ workers: 8, woodCampId: 562 });
    const muleOrder = makeWoodBenchmarkOrder({ workers: 8, woodCampId: 1808 });
    const runWood = (
      order: BuildOrder,
      civ: string,
      policy?: Parameters<typeof simulateBuild>[5] extends infer C ? (C extends { phase2Policy?: infer P } ? P : never) : never,
    ) =>
      simulateBuild(
        order,
        civ,
        eco,
        ups,
        { walkTiles: 4, autoHouses: false },
        makeHorizonCustom({ opening: openingFor(civ), horizonSec: 1200, targetAge: 2, policy: { disableAutoFarmAnchor: true, ...policy } }),
      );

    const noDeg = runWood(woodOrder, 'Generic', { disableWoodlineDegradation: true });
    const noRef = runWood(woodOrder, 'Generic', { disableAutoWoodRefresh: true });
    const withRefGen = runWood(woodOrder, 'Generic');
    const withRefJp = runWood(woodOrder, 'Japanese');
    const withMuleArm = runWood(muleOrder, 'Armenians');

    const endWoodStock = (tl: ReturnType<typeof simulateBuild>) => tl.timelineSeries!.samples.at(-1)!.stock.wood;
    const endWoodCum = (tl: ReturnType<typeof simulateBuild>) => tl.timelineSeries!.samples.at(-1)!.cumulativeGathered.wood;
    expect(endWoodCum(noDeg)).toBeGreaterThan(endWoodCum(noRef) + 150);
    expect(withRefGen.macroTrace?.woodlineRefreshes ?? 0).toBeGreaterThanOrEqual(1);
    expect(endWoodStock(withRefGen)).toBeGreaterThan(endWoodStock(noRef));
    expect(endWoodStock(withRefJp)).toBeGreaterThan(endWoodStock(withRefGen));
    expect(withMuleArm.macroTrace?.muleRelocations ?? 0).toBeGreaterThanOrEqual(1);
    expect(withMuleArm.macroTrace?.muleRelocationDowntimeVilSec ?? 0).toBeGreaterThan(0);
    expect(endWoodStock(withMuleArm)).toBeGreaterThan(endWoodStock(noRef));

    const relocEvs = (withMuleArm.observationTrace?.cashflowEvents ?? []).filter((e) => e.kind === 'mule_relocate');
    expect(relocEvs.length).toBeGreaterThanOrEqual(1);
    for (const ev of relocEvs) {
      expect(ev.delta).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });
      expect(ev.campTask).toBe('wood');
    }
    const midPause = withMuleArm.timelineSeries!.samples.find((s) => s.atSec >= relocEvs[0]!.atSec + 1.0)!;
    expect(midPause.villagers.harassed).toBe(0);
    expect(midPause.villagers.wood).toBe(8);
  });

  it('4) 非延展（!horizonActive）骡车前移可正常触发与复工（验证 idle-skip 守卫），且显式 campRefresh 步不重复进延展清单', () => {
    const opening8 = (civ: string) =>
      resolveOpeningState({
        config: {
          version: 1,
          preset: 'standard',
          overrides: { townCenterCount: 1, villagers: 8, scouts: 0, food: 800, wood: 400, gold: 200, stone: 200 },
        },
        civ,
        effectiveMapId: null,
        eco,
      });
    const nonHzMuleOrder = {
      id: 'non-hz-mule',
      name: { zh: '非延展骡车前移', en: 'Non-horizon mule relocate' },
      style: 'boom',
      civs: ['Armenians'],
      map: 'Arabia',
      difficulty: 'intermediate',
      target: { age: 2, vils: 8, time: '12:00' },
      summary: '非延展骡车前移测试',
      sources: [],
      steps: [
        { vils: 8, note: '建骡车伐木', actions: [{ type: 'gather', task: 'wood', count: 8 }, { type: 'build', building: 1808, count: 1, campTask: 'wood' }] },
        { vils: 8, note: '等待积累木料后建多建筑', actions: [{ type: 'build', building: 12, count: 6 }] },
      ],
    } as unknown as BuildOrder;
    const tl = simulateBuild(nonHzMuleOrder, 'Armenians', eco, ups, { walkTiles: 4, autoHouses: false }, { opening: opening8('Armenians'), recordCashflow: true, skipErrorBand: true });
    const relocs = tl.observationTrace?.muleRelocations ?? [];
    expect(relocs.length).toBeGreaterThanOrEqual(1);
    expect(relocs.every((r) => r.resumedAt !== null && r.resumedAt > r.startedAt)).toBe(true);

    const explicitOrder = makeWoodBenchmarkOrder({ workers: 8, woodCampId: 562, explicitRefresh: true });
    const tlExp = simulateBuild(explicitOrder, 'Generic', eco, ups, { walkTiles: 4, autoHouses: false }, { opening: opening8('Generic'), recordCashflow: true, skipErrorBand: true });
    expect((tlExp.observationTrace?.cashflowEvents ?? []).some((e) => e.kind === 'auto_wood_refresh' && e.stepIndex !== null)).toBe(true);
    expect(tlExp.observationTrace?.buildings.some((b) => b.stepIndex === null && b.source === 'auto_wood_refresh')).toBe(false);
  });

  it('5) 骚扰路径林线交仓第 5 参透传、K=2 双木区骡车隔离不级联停工与 stripErrorBandCustom 策略透传', () => {
    const opening10 = resolveOpeningState({
      config: {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 1, villagers: 10, scouts: 0, food: 800, wood: 600, gold: 200, stone: 200 },
      },
      civ: 'Armenians',
      effectiveMapId: null,
      eco,
    });
    const dualMuleOrder = {
      id: 'dual-mule-harass',
      name: { zh: '双木区骡车与骚扰', en: 'Dual Mule + Harassment' },
      style: 'boom',
      civs: ['Armenians'],
      map: 'Arabia',
      difficulty: 'intermediate',
      target: { age: 2, vils: 10, time: '15:00' },
      summary: '双木区骡车隔离测试',
      sources: [],
      steps: [
        {
          vils: 10,
          note: '建双伐木骡车全员伐木并升封',
          actions: [
            { type: 'gather', task: 'wood', count: 10 },
            { type: 'build', building: 1808, count: 1, campTask: 'wood' },
            { type: 'build', building: 1808, count: 1, campTask: 'wood' },
            { type: 'build', building: 68, count: 1 },
            { type: 'ageUp', age: 2 },
          ],
        },
      ],
    } as unknown as BuildOrder;

    const tl = simulateBuild(
      dualMuleOrder,
      'Armenians',
      eco,
      ups,
      {
        walkTiles: 4,
        autoHouses: false,
        harassmentEvents: [{ type: 'raid_shelter', task: 'wood', atSec: 420, durationSec: 20, count: 2 }],
      },
      { ...makeHorizonCustom({ opening: opening10, horizonSec: 1200, targetAge: 2 }), captureLedger: true },
    );
    const relocs = tl.observationTrace?.muleRelocations ?? [];
    expect(relocs.length).toBeGreaterThanOrEqual(1);
    for (const reloc of relocs) {
      expect(reloc.resumedAt).not.toBeNull();
      const mid = (reloc.startedAt + reloc.resumedAt!) / 2;
      if (mid < 415 || mid > 460) {
        const smp = tl.timelineSeries!.samples.find((s) => s.atSec >= mid)!;
        expect(smp.villagers.harassed).toBe(0);
        expect(smp.villagers.wood).toBeGreaterThanOrEqual(8);
      }
    }
    const woodCheck = computeRollingResourceLedger(tl.observationTrace!, tl.timelineSeries!, 1200, 'wood');
    expect(woodCheck.complete).toBe(true);
    expect(woodCheck.residualError).toBeLessThan(1e-4);

    const simpleWood = makeWoodBenchmarkOrder({ workers: 8, woodCampId: 562 });
    const openingGen = resolveOpeningState({
      config: {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 1, villagers: 8, scouts: 0, food: 800, wood: 500, gold: 200, stone: 200 },
      },
      civ: 'Generic',
      effectiveMapId: null,
      eco,
    });
    const withBand = simulateBuild(simpleWood, 'Generic', eco, ups, { walkTiles: 4, autoHouses: false }, { opening: openingGen, phase2Policy: { disableWoodlineDegradation: true } });
    const noBand = simulateBuild(simpleWood, 'Generic', eco, ups, { walkTiles: 4, autoHouses: false }, { opening: openingGen, skipErrorBand: true, phase2Policy: { disableWoodlineDegradation: true } });
    expect(withBand.steps.at(-1)!.stock.wood).toBe(noBand.steps.at(-1)!.stock.wood);
    expect(withBand.ageUps[0]!.errSec.early).toBeGreaterThanOrEqual(0);
  });
});
