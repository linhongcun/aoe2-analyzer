/**
 * Phase 2 R1 复核返修回归单测（3 P1 + 2 P2）：
 * 已知终点余窗约束、木区骡车前移多区隔离、solver 城堡回退硬锁、显式 campRefresh 单座限制与 resolveMuleRelocateMarker 交叉校验。
 */
import { describe, expect, it } from 'vitest';
import { checkShape, type BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild } from '../../src/domain/buildSim';
import { SITE_DISTANCE_PRESETS } from '../../src/domain/buildSimPhysics';
import { createWorkerPool } from '../../src/domain/buildSimWorkers';
import { TASK_INDEX, WorkerPhase } from '../../src/domain/buildSimWorkerTypes';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import { computeRollingResourceLedger } from '../../src/domain/sandboxRollingLedger';
import { planCustomBuild, solveCustomBuildPlan, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { resolveMuleRelocateMarker } from '../../src/features/builds/custom/sandboxCashflowLabel';
import { ECO_DATA, PLANNER_CTX, UPS, ZERO_STOCK } from './helpers/sandboxFixtures';

const makeHorizonCustom = (opening: ReturnType<typeof resolveOpeningState>, horizonSec: number, targetAge: 2 | 3 | 4 = 2) => ({
  targetAge, buildingPop: {},
  naturalFood: { sheep: 0, boar: 0, deer: 0, berries: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.25, boar: 0.4, deer: 0.25 }, herd: 'sheep' as const },
  farm: { baseCapacity: 175, reseedWood: 60 }, steadyProduction: [], trainingSites: {}, builderPlans: [],
  opening, horizonSec, dynamicPool: true, maxTimeSec: horizonSec + 60,
  recordMacroTrace: true, recordCashflow: true, recordTimelineSeries: true, skipErrorBand: true,
});

const mkOpening = (civ: string, villagers: number, food: number) => resolveOpeningState({
  config: { version: 1, preset: 'standard', overrides: { townCenterCount: 1, villagers, scouts: 0, food, wood: 500, gold: 200, stone: 200 } },
  civ, effectiveMapId: null, eco: ECO_DATA,
});

const makeTwoMuleWoodOrder = (workers: number) => ({
  id: 'r1-two-mule-wood', name: { zh: '双骡车木区基准', en: 'Two Mule Wood' }, style: 'boom', civs: ['Armenians'],
  map: 'Arabia', difficulty: 'intermediate', target: { age: 2, vils: workers, time: '20:00' }, summary: '双伐木骡车基准', sources: [],
  steps: [{ vils: workers, phase: 'dark', note: '建两辆伐木骡车并全员伐木', actions: [{ type: 'build', building: 1808, count: 2, campTask: 'wood' }, { type: 'gather', task: 'wood', count: workers }] }],
}) as unknown as BuildOrder;

describe('Phase 2 R1 复核返修回归（3 P1 + 2 P2）', () => {
  it('P1-1：已知终点余窗约束落地前刷新与前移（日本 20m 无余 32 秒扣 50 木、长窗对照与前移短窗）', () => {
    const jpBase: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Japanese', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }], techs: { loom: 'dark', ecoTechs: [14, 202, 13, 203] },
    };
    const [jpStage1, jp20, jp25] = [planCustomBuild(PLANNER_CTX, jpBase), planCustomBuild(PLANNER_CTX, { ...jpBase, horizonSec: 1200 }), planCustomBuild(PLANNER_CTX, { ...jpBase, horizonSec: 1500 })];
    expect([jpStage1.status, jp20.status, jp25.status]).toEqual(['feasible', 'feasible', 'feasible']);

    const jp20RefreshEvs = (jp20.timeline!.observationTrace?.cashflowEvents ?? []).filter((e) => e.kind === 'auto_wood_refresh');
    for (const ev of jp20RefreshEvs) expect(1200 - ev.atSec).toBeGreaterThanOrEqual(35);
    expect([jp20.timeline!.macroTrace!.woodlineRefreshes, jp20.timeline!.macroTrace!.woodlineRefreshWoodSpent]).toEqual([jp20RefreshEvs.length, jp20RefreshEvs.length * 50]);

    expect(jp25.timeline!.macroTrace!.woodlineRefreshes).toBeGreaterThanOrEqual(2);
    expect([jp25.milestones?.castleReach?.at, jp25.timeline!.customTrace?.landingEffectiveCamps, jp25.timeline!.customTrace?.landingFarmAnchors]).toEqual([
      jpStage1.milestones?.castleReach?.at, jpStage1.timeline!.customTrace?.landingEffectiveCamps, jpStage1.timeline!.customTrace?.landingFarmAnchors,
    ]);

    const openingArm = mkOpening('Armenians', 10, 800);
    const twoMuleOrder = makeTwoMuleWoodOrder(10);
    const armLong = simulateBuild(twoMuleOrder, 'Armenians', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false }, makeHorizonCustom(openingArm, 1200, 2));
    const firstReloc = (armLong.observationTrace?.muleRelocations ?? [])[0]!;
    expect(firstReloc).toBeDefined();
    const tightHorizon = Math.ceil(firstReloc.startedAt + 3);
    const armTight = simulateBuild(twoMuleOrder, 'Armenians', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false }, makeHorizonCustom(openingArm, tightHorizon, 2));
    for (const r of armTight.observationTrace?.muleRelocations ?? []) expect(tightHorizon - r.startedAt).toBeGreaterThanOrEqual(r.downtimeSec);
  });

  it('P1-2：木区骡车前移期间多区隔离（转岗/借工不扩散停工、亚美尼亚 498s 避袭不污染前移民秒）', () => {
    const alloc = { sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 };
    const relocatingUntil = new Map<number, number>();
    const activeZones = [
      { campId: 1, buildingId: 1808, task: 'wood' as const, zoneIndex: 0, extraZoneTiles: 0, isSecondaryGold: false },
      { campId: 2, buildingId: 1808, task: 'wood' as const, zoneIndex: 1, extraZoneTiles: 1, isSecondaryGold: false },
    ];
    const pool = createWorkerPool(alloc, SITE_DISTANCE_PRESETS.mid, 0.8, undefined, {
      getWalkTiles: () => 4, getSpeed: () => 0.8, getActiveZones: (task) => (task === 'wood' ? activeZones : []),
      getFallbackTcTiles: () => 12, getMuleRelocateUntil: (campId) => relocatingUntil.get(campId) ?? null,
    });
    pool.ensureCache(() => ({ fillRate: 0.4, carryCap: 10, dropSec: 5, directDeposit: false, canDeposit: true }));
    for (let i = 0; i < 10; i++) pool.spawn('wood', 0, 0.8);
    pool.ensureCampSlotsSynced('wood');
    pool.tickWorkers(10, () => {});
    const beforePaused = new Map(pool.workers.filter((w) => w.campId === 2).map((w) => [w.id, { carried: w.carried, phase: w.phase }]));
    expect(beforePaused.size).toBe(5);

    relocatingUntil.set(2, 15);
    expect([pool.pauseWoodZoneForMuleRelocate(2, 15), pool.countPausedMuleWorkers(2)]).toEqual([5, 5]);
    pool.transfer(['wood'], 'gold', 1, 10, 0.8);
    pool.ensureCampSlotsSynced('wood');
    const woodAfter = pool.peekWorkers().filter((w) => !w.borrowed && w.taskIdx === TASK_INDEX.wood);
    const pausedAfter = woodAfter.filter((w) => w.phase === WorkerPhase.MuleRelocating);
    const activeAfter = woodAfter.filter((w) => w.phase !== WorkerPhase.MuleRelocating);
    expect([pausedAfter.length, activeAfter.length]).toEqual([5, 4]);
    for (const w of pausedAfter) expect([w.campId, w.muleRelocateCampId]).toEqual([2, 2]);
    for (const w of activeAfter) expect([w.campId, w.muleRelocateCampId]).toEqual([1, -1]);

    const borrowed = pool.borrow('wood')!;
    expect(borrowed).not.toBeNull();
    pool.ensureCampSlotsSynced('wood');
    expect(pool.countPausedMuleWorkers(2)).toBe(5);
    pool.releaseBorrowed(borrowed, 12, 0.8);

    relocatingUntil.delete(2);
    expect(pool.resumeWoodZoneFromMuleRelocate(2)).toBe(5);
    for (const w of pool.peekWorkers()) {
      const prev = beforePaused.get(w.id);
      if (prev) {
        expect([w.phase, w.muleRelocateCampId]).toEqual([prev.phase, -1]);
        expect(w.carried).toBeCloseTo(prev.carried, 6);
      }
    }

    const opening10 = mkOpening('Armenians', 10, 800);
    const order = makeTwoMuleWoodOrder(10);
    const baseTl = simulateBuild(order, 'Armenians', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false }, makeHorizonCustom(opening10, 1200));
    const raidTl = simulateBuild(order, 'Armenians', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false, harassmentEvents: [{ type: 'raid_shelter', task: 'wood', atSec: 498, durationSec: 20, count: 1 }] }, makeHorizonCustom(opening10, 1200));
    const baseFirst = (baseTl.observationTrace?.muleRelocations ?? [])[0]!;
    const raidFirst = (raidTl.observationTrace?.muleRelocations ?? []).find((r) => Math.abs(r.startedAt - baseFirst.startedAt) <= 1)!;
    expect(raidFirst?.resumedAt).not.toBeNull();
    expect(raidFirst.downtimeVilSec).toBeLessThanOrEqual(baseFirst.downtimeVilSec + 1e-6);
    const woodLedger = computeRollingResourceLedger(raidTl.observationTrace!, raidTl.timelineSeries!, 1200, 'wood');
    expect(woodLedger.complete).toBe(true);
    expect(woodLedger.residualError).toBeLessThan(1e-4);
  });

  it('P1-3：solver.ts 城堡回退严守阶段分民硬锁（单锁/全锁/直接偏移/原本可行/无锁回退，24 与 12 轮）', () => {
    const baseGoal: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }], techs: { loom: 'dark', ecoTechs: [13, 14, 202, 203, 213] },
    };
    for (const maxIterations of [24, 12]) {
      const lockedGoal: CustomBuildGoal = { ...baseGoal, overrides: { phaseSplits: { castle: { wood: 5 } } }, maxIterations };
      const res = solveCustomBuildPlan(PLANNER_CTX, lockedGoal);
      expect([res.status, res.bestAttempt?.params.landing.wood]).toEqual(['infeasible', 5]);
      const directOffset = solveCustomBuildPlan(PLANNER_CTX, lockedGoal, { initialSeedOffset: { feudalClickVilsDelta: 3 } });
      expect(directOffset.status === 'feasible' ? directOffset.trace?.landingVillagers?.wood : directOffset.bestAttempt?.params.landing.wood).toBe(5);
    }

    const fullLockedRes = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, overrides: { phaseSplits: { castle: { food: 16, wood: 5, gold: 4, stone: 2 } } }, maxIterations: 12 }, { initialSeedOffset: { feudalClickVilsDelta: 3 } });
    if (fullLockedRes.status === 'feasible') expect(fullLockedRes.trace?.landingVillagers).toEqual({ food: 16, wood: 5, gold: 4, stone: 2 });
    else if (fullLockedRes.bestAttempt) expect(fullLockedRes.bestAttempt.params.landing.wood).toBe(5);

    const feasibleGoal: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Franks', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }], techs: { loom: 'dark', ecoTechs: [14, 202] },
    };
    const [defFeas, noRetryFeas] = [solveCustomBuildPlan(PLANNER_CTX, feasibleGoal), solveCustomBuildPlan(PLANNER_CTX, feasibleGoal, { initialSeedOffset: {} })];
    expect([defFeas.status, defFeas.milestones?.castleReach?.at, defFeas.trace?.landingVillagers]).toEqual(['feasible', noRetryFeas.milestones?.castleReach?.at, noRetryFeas.trace?.landingVillagers]);

    for (const maxIterations of [12, 24]) {
      for (const opts of [undefined, { initialSeedOffset: {} }] as const) {
        const food22 = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { food: 22 } } } }, opts);
        expect([food22.status, food22.blockers, food22.trace?.landingVillagers?.food, food22.steadyState?.landingVillagers.food, food22.milestones?.landingVillagers.food]).toEqual(['feasible', [], 22, 22, 22]);
      }
      const wood15 = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { wood: 15 } } } }, { initialSeedOffset: { feudalClickVilsDelta: 3 } });
      if (wood15.status === 'feasible') expect([wood15.trace?.landingVillagers?.wood, wood15.steadyState?.landingVillagers.wood, wood15.milestones?.landingVillagers.wood]).toEqual([15, 15, 15]);
      else {
        expect(wood15.blockers.some((b) => b.code === 'override_conflict' && b.resource === 'wood')).toBe(true);
        expect(wood15.timeline).not.toBeNull();
      }
      const wood8 = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { wood: 8 } } } });
      if (wood8.status === 'feasible') expect(wood8.steadyState?.landingVillagers.wood).toBe(8);
      else expect(wood8.blockers.length).toBeGreaterThan(0);
    }

    const food22Hz25 = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, maxIterations: 12, overrides: { phaseSplits: { castle: { food: 22 } } }, horizonSec: 1500 });
    expect([food22Hz25.status, food22Hz25.blockers, food22Hz25.steadyState?.landingVillagers.food, food22Hz25.milestones?.landingVillagers.food]).toEqual(['feasible', [], 22, 22]);
    expect(food22Hz25.trace?.landingVillagers?.food).toBeGreaterThan(22);

    const full2s = solveCustomBuildPlan(PLANNER_CTX, { ...feasibleGoal, overrides: { phaseSplits: { castle: { food: 18, wood: 4, gold: 18, stone: 0 } } } });
    expect([full2s.status, full2s.steadyState?.landingVillagers]).toEqual(['feasible', { food: 18, wood: 4, gold: 18, stone: 0 }]);
    const unlockedRes = solveCustomBuildPlan(PLANNER_CTX, { ...baseGoal, maxIterations: 24 });
    expect(unlockedRes.status).toBe('feasible');
    expect(unlockedRes.trace?.landingVillagers?.wood).toBeGreaterThanOrEqual(5);
  }, 20_000);

  it('P2-1 & P2-2：显式 campRefresh 限制单座与 resolveMuleRelocateMarker 同类错指交叉校验', () => {
    const mkRefreshBo = (count?: number) => ({
      id: 'p2-refresh-shape', name: { zh: '显式刷新校验', en: 'Refresh Check' }, style: 'fast-castle', civs: ['Generic'],
      map: 'Arabia', difficulty: 'intermediate', target: { age: 2, vils: 8, time: '15:00' }, summary: '单座刷新校验',
      license: 'MIT', sources: [{ title: 'Internal Test', url: 'https://example.com/test', author: 'Test', accessed: '2026-12-19' }], review: { status: 'reviewed' },
      steps: [
        { vils: 8, note: '建伐木场并伐木', actions: [{ type: 'build', building: 562, count: 1, campTask: 'wood' }, { type: 'gather', task: 'wood', count: 8 }] },
        { vils: 8, note: '升封建前置建筑', actions: [{ type: 'build', building: 68, count: 1, campTask: 'berries' }, { type: 'ageUp', age: 2 }] },
        { vils: 8, phase: 'feudal', note: '显式刷新木区', actions: [{ type: 'build', building: 562, ...(count !== undefined ? { count } : {}), campTask: 'wood', campRefresh: true }] },
      ],
    }) as unknown as BuildOrder;

    expect(checkShape(mkRefreshBo(2)).some((err) => err.includes('build 字段无效'))).toBe(true);
    expect([checkShape(mkRefreshBo(1)), checkShape(mkRefreshBo(undefined))]).toEqual([[], []]);

    const tl = simulateBuild(mkRefreshBo(2), 'Generic', ECO_DATA, UPS, { walkTiles: 4, autoHouses: false }, {
      ...makeHorizonCustom(mkOpening('Generic', 8, 600), 300, 2), phase2Policy: { disableAutoWoodRefresh: true, disableAutoFarmAnchor: true },
    });
    const refreshEvs = (tl.observationTrace?.cashflowEvents ?? []).filter((e) => e.kind === 'auto_wood_refresh');
    expect([refreshEvs.length, refreshEvs[0]!.delta.wood, tl.customTrace?.landingEffectiveCamps?.wood]).toEqual([1, -100, 1]);

    const cfMap = new Map([
      [10, { kind: 'mule_relocate' as const, atSec: 588, campId: 1, zoneIndex: 0, delta: ZERO_STOCK, relocateDowntimeSec: 5 }],
      [20, { kind: 'mule_relocate' as const, atSec: 700, campId: 2, zoneIndex: 1, delta: ZERO_STOCK, relocateDowntimeSec: 4.5 }],
      [30, { kind: 'mule_relocate' as const, atSec: 588, campId: 1, zoneIndex: 0, delta: { ...ZERO_STOCK, wood: -50 }, relocateDowntimeSec: 5 }],
    ]);
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 0 }, cfMap, true)).toEqual({ missingRecord: false, downtimeSec: 5 });
    for (const bad of [
      { startedAt: 588, downtimeSec: 5, cashflowSeq: 20, campId: 1, zoneIndex: 0 },
      { startedAt: 589, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 0 },
      { startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 1 },
      { startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 2, zoneIndex: 0 },
      { startedAt: 588, downtimeSec: 5, cashflowSeq: 30, campId: 1, zoneIndex: 0 },
    ]) {
      expect(resolveMuleRelocateMarker(bad, cfMap, true).missingRecord).toBe(true);
    }
  });
});
