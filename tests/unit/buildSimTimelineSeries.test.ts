/**
 * 沙盘单方案多维度实算时间轴轨迹领域守恒、求解器双层防线、多通道对账与前端纯逻辑单测。
 */
import { describe, expect, it } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import type { HarassmentEvent, HarassmentTimelineWindow } from '../../src/domain/buildHarassmentTypes';
import { findTimelineSeriesSampleAt, simulateBuild, type BuildTimeline, type TimelineSeriesSample } from '../../src/domain/buildSim';
import { classifyWorkerPoolBuckets } from '../../src/domain/buildSimTimelineSeries';
import { TASK_INDEX, WorkerPhase, type WorkerAgent } from '../../src/domain/buildSimWorkerTypes';
import { chooseCurveXAxisTicks, formatCurveYAxisTick, layoutNonOverlappingLabels, pickNiceYMax } from '../../src/domain/buildTimelineLayout';
import { planCustomBuild, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { findMacroSampleAt } from '../../src/domain/sandboxSnapshotCore';
import {
  analyzeSeriesFeatures, buildStackedAreaPaths, fallbackTimelineSeriesFromSteps,
  findContextBottleneck, findContextHarassWindows, getAvailableSeries, resolveDefaultCursor, TOTAL_VILS_SERIES,
} from '../../src/features/builds/timelineChartModel';
import { buildView } from '../../src/features/builds/timelineModel';
import {
  assertSeriesInvariants, ECO_DATA, LOOKUP, PLANNER_CTX, RES4, UNIT_ZH, UPS, ZERO_STOCK, ZERO_VILS,
} from './helpers/sandboxFixtures';

const REP_CIVS = ['Generic', 'Franks', 'Bengalis', 'Wei', 'Malians', 'Mayans', 'Varangians', 'Huns'] as const;
const mkSample = (atSec: number, food: number, wood = 0): TimelineSeriesSample => ({
  atSec, reachedAge: 1, activeTcCount: 1, aliveVillagers: food + wood,
  villagers: { ...ZERO_VILS, food, wood }, stock: ZERO_STOCK, cumulativeGathered: ZERO_STOCK,
  popUsed: food + wood + 1, popCap: 20, combatArmyCount: 0, fishingShips: 0,
});

describe('buildSimTimelineSeries 领域轨迹与守恒', () => {
  it('AC-1 全矩阵：8 套预置开局 x 8 代表文明全部帧严格满足 7 桶守恒与单调性', () => {
    expect(buildOrders.length).toBe(8);
    let totalFrames = 0;
    for (const bo of buildOrders) {
      for (const civ of REP_CIVS) {
        const tl = simulateBuild(bo, civ, ECO_DATA, UPS);
        assertSeriesInvariants(tl.timelineSeries, `${bo.id}/${civ}`);
        totalFrames += tl.timelineSeries!.samples.length;
      }
    }
    expect(totalFrames).toBeGreaterThan(5000);
  }, 30_000);

  it('外部骚扰躲 TC + 转次金补营：伐木活跃下降、harassed>0、build>0 且全帧 7 桶守恒', () => {
    const bo = buildOrders.find((x) => x.id === 'fast-castle-knights')!;
    const events: HarassmentEvent[] = [
      { type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 },
      { type: 'gold_relocate', atSec: 720, campStrategy: 'build_camp' },
    ];
    const base = simulateBuild(bo, 'Franks', ECO_DATA, UPS);
    const harassed = simulateBuild(bo, 'Franks', ECO_DATA, UPS, { harassmentEvents: events });
    assertSeriesInvariants(harassed.timelineSeries, 'fc-knights/Franks/harass');
    const [sDuring, sBase] = [findTimelineSeriesSampleAt(harassed.timelineSeries!.samples, 650)!, findTimelineSeriesSampleAt(base.timelineSeries!.samples, 650)!];
    expect(sDuring.villagers.harassed).toBeGreaterThan(0);
    expect(sDuring.villagers.wood).toBeLessThan(sBase.villagers.wood);
    expect(harassed.timelineSeries!.samples.some((f) => f.atSec >= 720 && f.villagers.build > 0)).toBe(true);
  });

  it('无减法分桶极限边界：Sheltering / BuildSecondaryCamp 工人被 transfer 至 build 时零负数、零双计', () => {
    const mkW = (id: number, taskIdx: number, phase: WorkerPhase, borrowed = false): WorkerAgent => ({
      id, taskIdx, phase, walkLeft: 0, carried: 0, borrowed, walkTotal: 0, shelterUntil: 0, pendingShelterSec: 0, carryTaskIdx: taskIdx, insideGoldCarried: 0,
    });
    const workers: WorkerAgent[] = [
      mkW(1, TASK_INDEX.build, WorkerPhase.Sheltering), mkW(2, TASK_INDEX.build, WorkerPhase.BuildSecondaryCamp),
      mkW(3, TASK_INDEX.wood, WorkerPhase.RetreatToTc), mkW(4, TASK_INDEX.wood, WorkerPhase.Gathering, true),
      mkW(5, TASK_INDEX.sheep, WorkerPhase.LureBoar), mkW(6, TASK_INDEX.gold, WorkerPhase.RelocateGold),
      mkW(7, TASK_INDEX.stone, WorkerPhase.WalkToDrop), mkW(8, TASK_INDEX.build, WorkerPhase.Gathering),
    ];
    const buckets = classifyWorkerPoolBuckets(workers, 2, 1, 1);
    expect(buckets).toEqual({ food: 1, wood: 0, gold: 0, stone: 1, build: 5, harassed: 3, idle: 2 });
    expect(Object.values(buckets).reduce((a, b) => a + b, 0)).toBe(workers.length + 4);
  });

  it('录制隔离与 reuseMainTimeline 双层防线：skipTimelineSeries、常规自定义可/不可行与误差带零漂移', () => {
    const bo = buildOrders.find((x) => x.id === 'scouts-18')!;
    const skipped = simulateBuild(bo, 'Franks', ECO_DATA, UPS, {}, { skipTimelineSeries: true });
    const normal = simulateBuild(bo, 'Franks', ECO_DATA, UPS);
    expect([skipped.timelineSeries, normal.timelineSeries !== undefined, skipped.ageUps, skipped.steps]).toEqual([undefined, true, normal.ageUps, normal.steps]);

    const customNoSeries = {
      targetAge: 2 as const, skipErrorBand: false, reuseMainTimeline: skipped, buildingPop: {},
      naturalFood: { sheep: 800, boar: 680, berries: 750, deerCount: 0, animalFood: { sheep: 100, boar: 340, deer: 140 }, forageBushFood: 125, decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 } },
      farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
      steadyProduction: [], trainingSites: {}, builderPlans: [], initialCompletedTechs: [],
    };
    expect(simulateBuild(bo, 'Franks', ECO_DATA, UPS, {}, customNoSeries).timelineSeries).toBeDefined();
    expect(simulateBuild(bo, 'Franks', ECO_DATA, UPS, {}, { ...customNoSeries, reuseMainTimeline: normal }).timelineSeries).toBe(normal.timelineSeries);

    const bengaliBase: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Bengalis', targetAge: 3, milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1759, buildingId: 82, count: 1 }],
    };
    const feasibleRes = planCustomBuild(PLANNER_CTX, bengaliBase);
    expect(feasibleRes.status).toBe('feasible');
    assertSeriesInvariants(feasibleRes.timeline?.timelineSeries, 'custom/Bengalis/feasible');
    expect(feasibleRes.timeline!.timelineSeries!.landingEndSec).toBe(feasibleRes.timeline!.timelineSeries!.endSec);

    const infeasibleRes = planCustomBuild(PLANNER_CTX, { ...bengaliBase, maxIterations: 1, overrides: { feudalClickVils: 18, feudalAddedVils: 0, stoneStartVil: 26 } });
    expect(infeasibleRes.status).toBe('infeasible');
    expect(infeasibleRes.timeline).not.toBeNull();
    assertSeriesInvariants(infeasibleRes.timeline?.timelineSeries, 'custom/Bengalis/best-attempt');
  });

  it('多通道口径对账：hz=25 纵深对齐 macroTrace 与 extractSandboxSnapshotAt；短 hz=16 不截断', () => {
    const goal25: CustomBuildGoal = {
      schemaVersion: 1, civ: 'Bengalis', targetAge: 3, horizonSec: 1500, milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 1759, buildingId: 82, count: 1 }],
    };
    const tl25 = planCustomBuild(PLANNER_CTX, goal25).timeline!;
    assertSeriesInvariants(tl25.timelineSeries, 'Bengalis/hz=25');
    expect(tl25.timelineSeries!.endSec).toBe(1500);
    expect(tl25.timelineSeries!.landingEndSec).toBeLessThan(1490);
    expect(tl25.macroTrace).toBeDefined();

    for (const sec of [600, 900, 1200, 1500]) {
      const [s, m, snap] = [findTimelineSeriesSampleAt(tl25.timelineSeries!.samples, sec)!, findMacroSampleAt(tl25.macroTrace!.samples, sec)!, extractSandboxSnapshotAt(tl25, sec, { lookup: LOOKUP, civ: 'Bengalis' })];
      expect([s.aliveVillagers, s.activeTcCount, s.reachedAge, s.combatArmyCount], `@${sec}`).toEqual([m.aliveVillagers, m.activeTcCount, snap.reachedAge, snap.army.reduce((a, r) => a + r.count, 0)]);
      for (const r of RES4) {
        expect(Math.abs(s.stock[r] - m.stock[r]), `@${sec} stock.${r}`).toBeLessThanOrEqual(1e-6);
        expect(Math.abs(s.cumulativeGathered[r] - m.cumulativeGathered[r]), `@${sec} gathered.${r}`).toBeLessThanOrEqual(1e-6);
      }
    }

    const ts16 = planCustomBuild(PLANNER_CTX, { ...goal25, horizonSec: 960 }).timeline!.timelineSeries!;
    assertSeriesInvariants(ts16, 'Bengalis/hz=16');
    expect([ts16.endSec, ts16.landingEndSec]).toEqual([960, 960]);
  });

  it('极端态：超时防压扁（不列颠 house=0）、瓦兰吉渔船兼产金与萨拉森市场交易不入毛采集', () => {
    const timedOutTl = simulateBuild(buildOrders.find((x) => x.id === 'scouts-18')!, 'Britons', ECO_DATA, UPS, { autoHouses: false });
    assertSeriesInvariants(timedOutTl.timelineSeries, 'scouts-18/Britons/timeout');
    expect(timedOutTl.timelineSeries!.endSec).toBeLessThan(3600);
    const tv = buildView(timedOutTl, (id) => UNIT_ZH[id] ?? id);
    expect(Number.isFinite(tv.tOut)).toBe(true);
    const defCursor = resolveDefaultCursor(tv, timedOutTl.timelineSeries!);
    expect(defCursor.sec > 0 && defCursor.sec <= timedOutTl.timelineSeries!.endSec).toBe(true);
    expect(resolveDefaultCursor({ ...tv, timeout: true, ages: tv.ages.map((a) => ({ ...a, reachAt: 0 })) }, timedOutTl.timelineSeries!)).toMatchObject({
      sec: timedOutTl.timelineSeries!.endSec, badgeZh: '默认 · 超时截断终点',
    });

    const varang = simulateBuild(buildOrders.find((x) => x.id === 'hybrid-fish-18')!, 'Varangians', ECO_DATA, UPS);
    assertSeriesInvariants(varang.timelineSeries, 'hybrid-fish-18/Varangians');
    const lastV = varang.timelineSeries!.samples.at(-1)!;
    expect(lastV.fishingShips).toBeGreaterThan(0);
    expect(lastV.cumulativeGathered.gold).toBeGreaterThan(0);

    const saracenRes = planCustomBuild(PLANNER_CTX, {
      schemaVersion: 1, civ: 'Saracens', targetAge: 3, milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }, { unitId: 38, buildingId: 101, count: 2 }],
      techs: { loom: 'dark', ecoTechs: [202] }, market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 },
    });
    assertSeriesInvariants(saracenRes.timeline!.timelineSeries, 'Saracens/market');
    expect(saracenRes.timeline!.marketTrades?.length ?? 0).toBeGreaterThan(0);
    expect(saracenRes.timeline!.timelineSeries!.samples.at(-1)!.cumulativeGathered.stone).toBe(0);
    expect(saracenRes.milestones?.marketSummary?.netDelta.gold).toBeGreaterThan(0);
  });
});

describe('时间线曲线前端纯逻辑（刻度、防撞、二分、闭合堆叠与 P2-4 上下文）', () => {
  it('findTimelineSeriesSampleAt 阶梯二分边界与越界夹紧', () => {
    expect(findTimelineSeriesSampleAt([], 10)).toBeNull();
    const arr = [mkSample(0, 3), mkSample(25, 4), mkSample(50, 5), mkSample(100, 6)];
    for (const [q, exp] of [[-5, 3], [0, 3], [24.9, 3], [25, 4], [49.9, 4], [999, 6], [Number.NaN, 3]] as const) {
      expect(findTimelineSeriesSampleAt(arr, q)!.aliveVillagers, String(q)).toBe(exp);
    }
  });

  it('chooseCurveXAxisTicks 74px 末刻度互斥保护、formatCurveYAxisTick、pickNiceYMax 与 layoutNonOverlappingLabels', () => {
    for (const [endSec, plotW, isNarrow] of [[1132, 270, true], [1132, 960, false], [1500, 290, true], [1500, 1020, false]] as const) {
      const ticks = chooseCurveXAxisTicks(endSec, plotW, isNarrow);
      expect([ticks[0], ticks.at(-1)]).toEqual([0, endSec]);
      if (ticks.length >= 2 && ticks.at(-2)! > 0) expect(((endSec - ticks.at(-2)!) / endSec) * plotW).toBeGreaterThanOrEqual(74 - 1e-6);
    }
    expect([
      formatCurveYAxisTick(24, false), formatCurveYAxisTick(800, true), formatCurveYAxisTick(2000, true),
      formatCurveYAxisTick(2500, true), formatCurveYAxisTick(12400, true),
    ]).toEqual(['24', '800', '2k', '2.5k', '12k']);
    expect(pickNiceYMax(17, false).ticks).toEqual([0, 5, 10, 15, 20]);
    expect(pickNiceYMax(950, true).yMax).toBeGreaterThanOrEqual(1000);

    const placed = layoutNonOverlappingLabels(
      [{ id: 'low', anchorX: 120, width: 80, priority: 50 }, { id: 'high', anchorX: 120, width: 80, priority: 120 }, { id: 'mid', anchorX: 130, width: 80, priority: 90 }],
      { minX: 40, maxX: 300, minGap: 6 },
    );
    expect(placed.some((p) => p.id === 'high')).toBe(true);
    for (let i = 1; i < placed.length; i++) expect(placed[i]!.left).toBeGreaterThanOrEqual(placed[i - 1]!.right + 6 - 1e-6);
  });

  it('堆叠面积顶边 100% 闭合等于 aliveVillagers、降级轨迹与 P2-4 同刻多卡点/多骚扰', () => {
    const tl = simulateBuild(buildOrders.find((x) => x.id === 'fast-castle-knights')!, 'Franks', ECO_DATA, UPS, {
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }],
    });
    const series = tl.timelineSeries!;
    const features = analyzeSeriesFeatures(series.samples);
    const areaSeries = getAvailableSeries('villagers', 'area', features);
    expect(areaSeries.some((s) => s.id === 'nonGather')).toBe(true);
    for (const dim of ['villagers', 'stock', 'pop', 'gathered'] as const) {
      for (const shape of ['step', 'area'] as const) {
        const ids = getAvailableSeries(dim, shape, features).map((s) => s.id);
        expect(ids).not.toContain(TOTAL_VILS_SERIES.id);
        expect(ids.includes('totalVils')).toBe(dim === 'pop');
        expect(ids.includes('nonGather')).toBe(dim === 'villagers' && shape === 'area');
      }
    }
    const topBand = buildStackedAreaPaths(series.samples, areaSeries, (sec) => sec, (val) => val).at(-1)!;
    for (let i = 0; i < series.samples.length; i++) expect(topBand.topAt(i)).toBe(series.samples[i]!.aliveVillagers);

    const withoutFood = areaSeries.filter((s) => s.id !== 'food');
    const partialTop = buildStackedAreaPaths(series.samples, withoutFood, (sec) => sec, (val) => val).at(-1)!;
    series.samples.forEach((sample, i) => {
      expect(TOTAL_VILS_SERIES.valueOf(sample)).toBe(sample.aliveVillagers);
      expect(partialTop.topAt(i)).toBe(sample.aliveVillagers - sample.villagers.food);
    });

    const sparse = [mkSample(0, 2, 2), mkSample(10, 3, 4), mkSample(20, 5, 5)];
    const symBands = buildStackedAreaPaths(sparse, getAvailableSeries('villagers', 'area', analyzeSeriesFeatures(sparse)).slice(0, 2), (s) => s, (v) => v);
    expect([symBands[0]!.topLinePath, symBands[1]!.areaPath]).toEqual(['M0.0 2.0H10.0V3.0H20.0V5.0', 'M0.0 4.0H10.0V7.0H20.0V10.0L20.0 5.0V3.0H10.0V2.0H0.0Z']);

    const withoutSeries: BuildTimeline = { ...tl, timelineSeries: undefined };
    const tv = buildView(withoutSeries, (id) => UNIT_ZH[id] ?? id);
    assertSeriesInvariants(fallbackTimelineSeriesFromSteps(withoutSeries, tv), 'fallbackFromSteps');

    const b1 = { type: 'resource_short' as const, from: 100, to: 140, sec: 40, label: '木差', reasonZh: '木差', step: 2 };
    const b2 = { type: 'pop_block' as const, from: 110, to: 130, sec: 20, label: '卡人口', reasonZh: '卡人口', step: 3 };
    const mockView = { ...tv, bottlenecks: [b1, b2], top: b1 };
    expect([findContextBottleneck(mockView, 120), findContextBottleneck({ ...mockView, top: null }, 120)]).toEqual([b1, b2]);

    const wins: HarassmentTimelineWindow[] = Array.from({ length: 5 }, (_, i) => ({
      id: `w${i}`, type: 'raid_shelter', rowKey: 'wood', task: 'wood', from: 600, to: 700, clamped: false, shortLabelZh: `躲TC ${i + 1}`, ariaLabelZh: `躲TC ${i + 1}`,
    }));
    expect(findContextHarassWindows(wins, 650)).toHaveLength(4);
  });
});
