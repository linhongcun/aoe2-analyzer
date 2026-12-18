/**
 * Issue 2388 R1 复核返修回归单测（3 P1 + 2 P2）：
 * - P1-1：已知终点余窗约束落地前 auto_wood_refresh 与 mule_relocate（日本 20m 无余 32 秒扣 50 木、长窗对照与前移短窗）
 * - P1-2：木区骡车前移期间多区槽位隔离（转岗/借工不引发级联停工、亚美尼亚 498s 避袭不污染 497–502s 前移民秒）
 * - P1-3：solver.ts 城堡回退严守 phaseSplits 硬锁（单锁/全锁/直接传偏移/原本可行/无锁回退，24 轮与 12 轮双覆盖）
 * - P2-1：显式 campRefresh: true 限制单座（checkShape 拦截 count>1 + buildSim 运行时单座防御）
 * - P2-2：resolveMuleRelocateMarker 同类错指（时刻/区域/营地/零变动）交叉校验
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import treesJson from '../../data/game/trees.json';
import { checkShape, type BuildOrder } from '../../src/domain/buildOrder';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { SITE_DISTANCE_PRESETS } from '../../src/domain/buildSimPhysics';
import { createWorkerPool } from '../../src/domain/buildSimWorkers';
import { TASK_INDEX, WorkerPhase } from '../../src/domain/buildSimWorkerTypes';
import { resolveOpeningState } from '../../src/domain/sandboxStartConfig';
import { computeRollingResourceLedger } from '../../src/domain/sandboxRollingLedger';
import { planCustomBuild, solveCustomBuildPlan, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import type { Trees } from '../../src/domain/types';
import { resolveMuleRelocateMarker } from '../../src/features/builds/custom/sandboxCashflowLabel';

const eco = ECO as unknown as EcoData;
const trees = treesJson as unknown as Trees;
const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const plannerCtx = { core: CORE, trees, eco: ECO };

function makeHorizonCustom(opts: {
  opening: ReturnType<typeof resolveOpeningState>;
  horizonSec: number;
  targetAge?: 2 | 3 | 4;
}) {
  return {
    targetAge: opts.targetAge ?? (2 as const),
    buildingPop: {},
    naturalFood: {
      sheep: 0,
      boar: 0,
      deer: 0,
      berries: 0,
      animalFood: { sheep: 100, boar: 340, deer: 140 },
      forageBushFood: 125,
      decay: { sheep: 0.25, boar: 0.4, deer: 0.25 },
      herd: 'sheep' as const,
    },
    farm: { baseCapacity: 175, reseedWood: 60 },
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
  };
}

function makeTwoMuleWoodOrder(workers: number): BuildOrder {
  return {
    id: 'r1-two-mule-wood',
    name: { zh: '双骡车木区基准', en: 'Two Mule Wood' },
    style: 'boom',
    civs: ['Armenians'],
    map: 'Arabia',
    difficulty: 'intermediate',
    target: { age: 2, vils: workers, time: '20:00' },
    summary: '双伐木骡车基准',
    sources: [],
    steps: [
      {
        vils: workers,
        phase: 'dark',
        note: '建两辆伐木骡车并全员伐木',
        actions: [
          { type: 'build', building: 1808, count: 2, campTask: 'wood' },
          { type: 'gather', task: 'wood', count: workers },
        ],
      },
    ],
  } as unknown as BuildOrder;
}

describe('Issue 2388 R1 复核返修回归（3 P1 + 2 P2）', () => {
  it('P1-1：已知终点余窗约束落地前刷新与前移（日本 20m 无余 32 秒扣 50 木、长窗对照与前移短窗）', () => {
    const jpBase: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Japanese',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [14, 202, 13, 203] },
    };
    const jpStage1 = planCustomBuild(plannerCtx, jpBase);
    const jp20 = planCustomBuild(plannerCtx, { ...jpBase, horizonSec: 1200 });
    const jp25 = planCustomBuild(plannerCtx, { ...jpBase, horizonSec: 1500 });
    expect(jpStage1.status).toBe('feasible');
    expect(jp20.status).toBe('feasible');
    expect(jp25.status).toBe('feasible');

    // 日本 20m（1200s）：绝不出现剩余时间短于 35s 工期却仍扣 50 木的未完工刷新
    const jp20RefreshEvs = (jp20.timeline!.observationTrace?.cashflowEvents ?? []).filter((e) => e.kind === 'auto_wood_refresh');
    for (const ev of jp20RefreshEvs) {
      expect(1200 - ev.atSec).toBeGreaterThanOrEqual(35);
    }
    const jp20Macro = jp20.timeline!.macroTrace!;
    expect(jp20Macro.woodlineRefreshes).toBe(jp20RefreshEvs.length);
    expect(jp20Macro.woodlineRefreshWoodSpent).toBe(jp20RefreshEvs.length * 50);

    // 对照长窗 25m：正常执行二次及以上刷新，且 25m 与 Stage 1 落地一致
    expect(jp25.timeline!.macroTrace!.woodlineRefreshes).toBeGreaterThanOrEqual(2);
    expect(jp25.milestones?.castleReach?.at).toBe(jpStage1.milestones?.castleReach?.at);
    expect(jp25.timeline!.customTrace?.landingEffectiveCamps).toEqual(jpStage1.timeline!.customTrace?.landingEffectiveCamps);
    expect(jp25.timeline!.customTrace?.landingFarmAnchors).toBe(jpStage1.timeline!.customTrace?.landingFarmAnchors);

    // 短于前移停工的窗口：已知终点距当前不足停工时长时不触发无收益前移
    const openingArm = resolveOpeningState({
      config: {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 1, villagers: 10, scouts: 0, food: 800, wood: 500, gold: 200, stone: 200 },
      },
      civ: 'Armenians',
      effectiveMapId: null,
      eco,
    });
    const twoMuleOrder = makeTwoMuleWoodOrder(10);
    const armLong = simulateBuild(
      twoMuleOrder,
      'Armenians',
      eco,
      ups,
      { walkTiles: 4, autoHouses: false },
      makeHorizonCustom({ opening: openingArm, horizonSec: 1200, targetAge: 2 }),
    );
    const firstReloc = (armLong.observationTrace?.muleRelocations ?? [])[0]!;
    expect(firstReloc).toBeDefined();
    // 把终点卡在首轮前移起移后仅余 3 秒（< 5s 停工），验证该前移被短窗拒绝、零无收益停工
    const tightHorizon = Math.ceil(firstReloc.startedAt + 3);
    const armTight = simulateBuild(
      twoMuleOrder,
      'Armenians',
      eco,
      ups,
      { walkTiles: 4, autoHouses: false },
      makeHorizonCustom({ opening: openingArm, horizonSec: tightHorizon, targetAge: 2 }),
    );
    const tightRelocs = armTight.observationTrace?.muleRelocations ?? [];
    for (const r of tightRelocs) {
      expect(tightHorizon - r.startedAt).toBeGreaterThanOrEqual(r.downtimeSec);
    }
  });

  it('P1-2：木区骡车前移期间多区隔离（转岗/借工不扩散停工、亚美尼亚 498s 避袭不污染前移民秒）', () => {
    const alloc = { sheep: 0, boar: 0, deer: 0, hunt: 0, berries: 0, farm: 0, fish: 0, wood: 0, gold: 0, stone: 0, build: 0 };
    const relocatingUntil = new Map<number, number>();
    const activeZones = [
      { campId: 1, buildingId: 1808, task: 'wood' as const, zoneIndex: 0, extraZoneTiles: 0, isSecondaryGold: false },
      { campId: 2, buildingId: 1808, task: 'wood' as const, zoneIndex: 1, extraZoneTiles: 1, isSecondaryGold: false },
    ];
    const pool = createWorkerPool(alloc, SITE_DISTANCE_PRESETS.mid, 0.8, undefined, {
      getWalkTiles: () => 4,
      getSpeed: () => 0.8,
      getActiveZones: (task) => (task === 'wood' ? activeZones : []),
      getFallbackTcTiles: () => 12,
      getMuleRelocateUntil: (campId) => relocatingUntil.get(campId) ?? null,
    });
    const physics = () => ({ fillRate: 0.4, carryCap: 10, dropSec: 5, directDeposit: false, canDeposit: true });
    pool.ensureCache(physics);
    for (let i = 0; i < 10; i++) {
      pool.spawn('wood', 0, 0.8);
    }
    pool.ensureCampSlotsSynced('wood');
    // 先跑 10 秒让各木工积累部分携带量与不同步态
    pool.tickWorkers(10, () => {});
    const beforePausedCarried = new Map<number, number>();
    const beforePausedPhase = new Map<number, WorkerPhase>();
    for (const w of pool.workers) {
      if (w.campId === 2) {
        beforePausedCarried.set(w.id, w.carried);
        beforePausedPhase.set(w.id, w.phase);
      }
    }
    expect(beforePausedCarried.size).toBe(5);

    // 2 号车前移 5 秒：精确暂停 5 人
    relocatingUntil.set(2, 15);
    expect(pool.pauseWoodZoneForMuleRelocate(2, 15)).toBe(5);
    expect(pool.countPausedMuleWorkers(2)).toBe(5);

    // 将 1 名木工转金再同步木槽：剩余 9 名木工中严格保持 5 人停工于 2 号车，4 名在岗木工全部留守 1 号车
    pool.transfer(['wood'], 'gold', 1, 10, 0.8);
    pool.ensureCampSlotsSynced('wood');
    const woodAfterTransfer = pool.peekWorkers().filter((w) => !w.borrowed && w.taskIdx === TASK_INDEX.wood);
    const pausedAfter = woodAfterTransfer.filter((w) => w.phase === WorkerPhase.MuleRelocating);
    const activeAfter = woodAfterTransfer.filter((w) => w.phase !== WorkerPhase.MuleRelocating);
    expect(pausedAfter.length).toBe(5);
    expect(activeAfter.length).toBe(4);
    for (const w of pausedAfter) {
      expect(w.campId).toBe(2);
      expect(w.muleRelocateCampId).toBe(2);
    }
    for (const w of activeAfter) {
      expect(w.campId).toBe(1);
      expect(w.muleRelocateCampId).toBe(-1);
    }

    // 前移期间借走 1 名在岗木工同样绝不扩散停工
    const borrowed = pool.borrow('wood');
    expect(borrowed).not.toBeNull();
    pool.ensureCampSlotsSynced('wood');
    expect(pool.countPausedMuleWorkers(2)).toBe(5);
    pool.releaseBorrowed(borrowed!, 12, 0.8);

    // 复工后 5 名停工者恢复原携带量与步态，并重新均匀分槽
    relocatingUntil.delete(2);
    expect(pool.resumeWoodZoneFromMuleRelocate(2)).toBe(5);
    for (const w of pool.peekWorkers()) {
      if (beforePausedCarried.has(w.id)) {
        expect(w.phase).toBe(beforePausedPhase.get(w.id));
        expect(w.carried).toBeCloseTo(beforePausedCarried.get(w.id)!, 6);
        expect(w.muleRelocateCampId).toBe(-1);
      }
    }

    // 亚美尼亚完整模拟对照：498s 单人木区避袭 20 秒不污染 497–502s 前移民秒
    const opening10 = resolveOpeningState({
      config: {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 1, villagers: 10, scouts: 0, food: 800, wood: 500, gold: 200, stone: 200 },
      },
      civ: 'Armenians',
      effectiveMapId: null,
      eco,
    });
    const order = makeTwoMuleWoodOrder(10);
    const baseTl = simulateBuild(order, 'Armenians', eco, ups, { walkTiles: 4, autoHouses: false }, makeHorizonCustom({ opening: opening10, horizonSec: 1200 }));
    const raidTl = simulateBuild(
      order,
      'Armenians',
      eco,
      ups,
      {
        walkTiles: 4,
        autoHouses: false,
        harassmentEvents: [{ type: 'raid_shelter', task: 'wood', atSec: 498, durationSec: 20, count: 1 }],
      },
      makeHorizonCustom({ opening: opening10, horizonSec: 1200 }),
    );
    const baseFirst = (baseTl.observationTrace?.muleRelocations ?? [])[0]!;
    const raidFirst = (raidTl.observationTrace?.muleRelocations ?? []).find((r) => Math.abs(r.startedAt - baseFirst.startedAt) <= 1)!;
    expect(raidFirst).toBeDefined();
    expect(raidFirst.resumedAt).not.toBeNull();
    expect(raidFirst.downtimeVilSec).toBeLessThanOrEqual(baseFirst.downtimeVilSec + 1e-6);
    const woodLedger = computeRollingResourceLedger(raidTl.observationTrace!, raidTl.timelineSeries!, 1200, 'wood');
    expect(woodLedger.complete).toBe(true);
    expect(woodLedger.residualError).toBeLessThan(1e-4);
  });

  it('P1-3：solver.ts 城堡回退严守阶段分民硬锁（单锁/全锁/直接偏移/原本可行/无锁回退，24 与 12 轮）', () => {
    const baseGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 109, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 3 }],
      techs: { loom: 'dark', ecoTechs: [13, 14, 202, 203, 213] },
    };

    // 1) 单锁 castle.wood=5：24 轮与 12 轮均严禁改写为 8 并误判 feasible
    for (const maxIterations of [24, 12]) {
      const lockedGoal: CustomBuildGoal = { ...baseGoal, overrides: { phaseSplits: { castle: { wood: 5 } } }, maxIterations };
      const res = solveCustomBuildPlan(plannerCtx, lockedGoal);
      expect(res.status).toBe('infeasible');
      expect(res.bestAttempt?.params.landing.wood).toBe(5);

      // 即使调用方直接传 initialSeedOffset，也不得破坏 castle.wood=5 硬锁
      const directOffset = solveCustomBuildPlan(plannerCtx, lockedGoal, { initialSeedOffset: { feudalClickVilsDelta: 3 } });
      if (directOffset.status === 'feasible') {
        expect(directOffset.trace?.landingVillagers?.wood).toBe(5);
      } else {
        expect(directOffset.bestAttempt?.params.landing.wood).toBe(5);
      }
    }

    // 2) 全锁 castle 四资源：直接传 initialSeedOffset 也不得越权改写落地分配
    const fullLockedGoal: CustomBuildGoal = {
      ...baseGoal,
      overrides: { phaseSplits: { castle: { food: 16, wood: 5, gold: 4, stone: 2 } } },
      maxIterations: 12,
    };
    const fullLockedRes = solveCustomBuildPlan(plannerCtx, fullLockedGoal, { initialSeedOffset: { feudalClickVilsDelta: 3 } });
    if (fullLockedRes.status === 'feasible') {
      expect(fullLockedRes.trace?.landingVillagers).toEqual({ food: 16, wood: 5, gold: 4, stone: 2 });
    } else if (fullLockedRes.bestAttempt) {
      expect(fullLockedRes.bestAttempt.params.landing.wood).toBe(5);
    }

    // 3) 原本可行方案不进入回退，与关闭回退结果逐位一致
    const feasibleGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Franks',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [14, 202] },
    };
    const defFeas = solveCustomBuildPlan(plannerCtx, feasibleGoal);
    const noRetryFeas = solveCustomBuildPlan(plannerCtx, feasibleGoal, { initialSeedOffset: {} });
    expect(defFeas.status).toBe('feasible');
    expect(defFeas.milestones?.castleReach?.at).toBe(noRetryFeas.milestones?.castleReach?.at);
    expect(defFeas.trace?.landingVillagers).toEqual(noRetryFeas.trace?.landingVillagers);

    // 4) R2 P1-3 反例：castle.food=22、castle.wood=15(+3)、castle.wood=8 与带 horizonSec 延展落地硬锁校验
    for (const maxIterations of [12, 24]) {
      for (const opts of [undefined, { initialSeedOffset: {} }] as const) {
        const food22 = solveCustomBuildPlan(plannerCtx, { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { food: 22 } } } }, opts);
        expect(food22.status).toBe('feasible');
        expect(food22.blockers).toEqual([]);
        expect(food22.trace?.landingVillagers?.food).toBe(22);
        expect(food22.steadyState?.landingVillagers.food).toBe(22);
        expect(food22.milestones?.landingVillagers.food).toBe(22);
      }

      const wood15 = solveCustomBuildPlan(
        plannerCtx,
        { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { wood: 15 } } } },
        { initialSeedOffset: { feudalClickVilsDelta: 3 } },
      );
      if (wood15.status === 'feasible') {
        expect(wood15.trace?.landingVillagers?.wood).toBe(15);
        expect(wood15.steadyState?.landingVillagers.wood).toBe(15);
        expect(wood15.milestones?.landingVillagers.wood).toBe(15);
      } else {
        expect(wood15.blockers.some((b) => b.code === 'override_conflict' && b.resource === 'wood')).toBe(true);
        expect(wood15.timeline).not.toBeNull();
      }

      const wood8 = solveCustomBuildPlan(plannerCtx, { ...baseGoal, maxIterations, overrides: { phaseSplits: { castle: { wood: 8 } } } });
      if (wood8.status === 'feasible') {
        expect(wood8.steadyState?.landingVillagers.wood).toBe(8);
      } else {
        expect(wood8.blockers.length).toBeGreaterThan(0);
      }
    }

    // 5) 带 horizonSec 延展时硬锁仅校验落地分民，不把延展新增村民算进硬锁
    const food22Hz25 = solveCustomBuildPlan(plannerCtx, {
      ...baseGoal,
      maxIterations: 12,
      overrides: { phaseSplits: { castle: { food: 22 } } },
      horizonSec: 1500,
    });
    expect(food22Hz25.status).toBe('feasible');
    expect(food22Hz25.blockers).toEqual([]);
    expect(food22Hz25.steadyState?.landingVillagers.food).toBe(22);
    expect(food22Hz25.milestones?.landingVillagers.food).toBe(22);
    expect(food22Hz25.trace?.landingVillagers?.food).toBeGreaterThan(22);

    // 6) 合规双马厩全锁与无锁城堡 3-TC：正常可行且完全满足锁定
    const full2s = solveCustomBuildPlan(plannerCtx, {
      ...feasibleGoal,
      overrides: { phaseSplits: { castle: { food: 18, wood: 4, gold: 18, stone: 0 } } },
    });
    expect(full2s.status).toBe('feasible');
    expect(full2s.steadyState?.landingVillagers).toEqual({ food: 18, wood: 4, gold: 18, stone: 0 });
    const unlockedRes = solveCustomBuildPlan(plannerCtx, { ...baseGoal, maxIterations: 24 });
    expect(unlockedRes.status).toBe('feasible');
    expect(unlockedRes.trace?.landingVillagers?.wood).toBeGreaterThanOrEqual(5);
  });

  it('P2-1 & P2-2：显式 campRefresh 限制单座与 resolveMuleRelocateMarker 同类错指交叉校验', () => {
    const mkRefreshBo = (count?: number): BuildOrder =>
      ({
        id: 'p2-refresh-shape',
        name: { zh: '显式刷新校验', en: 'Refresh Check' },
        style: 'fast-castle',
        civs: ['Generic'],
        map: 'Arabia',
        difficulty: 'intermediate',
        target: { age: 2, vils: 8, time: '15:00' },
        summary: '单座刷新校验',
        license: 'MIT',
        sources: [{ title: 'Internal Test', url: 'https://example.com/test', author: 'Test', accessed: '2026-12-19' }],
        review: { status: 'reviewed' },
        steps: [
          {
            vils: 8,
            note: '建伐木场并伐木',
            actions: [
              { type: 'build', building: 562, count: 1, campTask: 'wood' },
              { type: 'gather', task: 'wood', count: 8 },
            ],
          },
          {
            vils: 8,
            note: '升封建前置建筑',
            actions: [
              { type: 'build', building: 68, count: 1, campTask: 'berries' },
              { type: 'ageUp', age: 2 },
            ],
          },
          {
            vils: 8,
            phase: 'feudal',
            note: '显式刷新木区',
            actions: [{ type: 'build', building: 562, ...(count !== undefined ? { count } : {}), campTask: 'wood', campRefresh: true }],
          },
        ],
      }) as unknown as BuildOrder;

    // P2-1a：checkShape 拒绝 count: 2，允许省略或 count: 1
    expect(checkShape(mkRefreshBo(2)).some((err) => err.includes('build 字段无效'))).toBe(true);
    expect(checkShape(mkRefreshBo(1))).toEqual([]);
    expect(checkShape(mkRefreshBo(undefined))).toEqual([]);

    // P2-1b：直接调用 simulateBuild 也防御为单座（仅扣 100 木、不扩增 K）
    const openingGen = resolveOpeningState({
      config: {
        version: 1,
        preset: 'standard',
        overrides: { townCenterCount: 1, villagers: 8, scouts: 0, food: 600, wood: 500, gold: 200, stone: 200 },
      },
      civ: 'Generic',
      effectiveMapId: null,
      eco,
    });
    const tl = simulateBuild(
      mkRefreshBo(2),
      'Generic',
      eco,
      ups,
      { walkTiles: 4, autoHouses: false },
      { ...makeHorizonCustom({ opening: openingGen, horizonSec: 300, targetAge: 2 }), phase2Policy: { disableAutoWoodRefresh: true, disableAutoFarmAnchor: true } },
    );
    const refreshEvs = (tl.observationTrace?.cashflowEvents ?? []).filter((e) => e.kind === 'auto_wood_refresh');
    expect(refreshEvs.length).toBe(1);
    expect(refreshEvs[0]!.delta.wood).toBe(-100);
    expect(tl.customTrace?.landingEffectiveCamps?.wood).toBe(1);

    // P2-2：resolveMuleRelocateMarker 同类错指（时间/区域/营地/非零变动）均返回 missingRecord=true
    const zeroDelta = { food: 0, wood: 0, gold: 0, stone: 0 };
    const cfMap = new Map([
      [10, { kind: 'mule_relocate' as const, atSec: 588, campId: 1, zoneIndex: 0, delta: zeroDelta, relocateDowntimeSec: 5 }],
      [20, { kind: 'mule_relocate' as const, atSec: 700, campId: 2, zoneIndex: 1, delta: zeroDelta, relocateDowntimeSec: 4.5 }],
      [30, { kind: 'mule_relocate' as const, atSec: 588, campId: 1, zoneIndex: 0, delta: { food: 0, wood: -50, gold: 0, stone: 0 }, relocateDowntimeSec: 5 }],
    ]);
    // 完全匹配
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 0 }, cfMap, true)).toEqual({
      missingRecord: false,
      downtimeSec: 5,
    });
    // 同类错指（588s 0 区记录指向 700s 1 区事件）
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 20, campId: 1, zoneIndex: 0 }, cfMap, true).missingRecord).toBe(true);
    // 仅时刻不一致
    expect(resolveMuleRelocateMarker({ startedAt: 589, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 0 }, cfMap, true).missingRecord).toBe(true);
    // 仅区域不一致
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 1, zoneIndex: 1 }, cfMap, true).missingRecord).toBe(true);
    // 仅营地 ID 不一致
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 10, campId: 2, zoneIndex: 0 }, cfMap, true).missingRecord).toBe(true);
    // 非零费用变动
    expect(resolveMuleRelocateMarker({ startedAt: 588, downtimeSec: 5, cashflowSeq: 30, campId: 1, zoneIndex: 0 }, cfMap, true).missingRecord).toBe(true);
  });
});
