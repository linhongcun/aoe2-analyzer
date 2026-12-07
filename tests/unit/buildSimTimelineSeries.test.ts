/**
 * 沙盘单方案多维度实算时间轴轨迹（issue 1991）领域守恒、求解器双层防线、多通道对账与前端纯逻辑单测。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { HarassmentEvent, HarassmentTimelineWindow } from '../../src/domain/buildHarassmentTypes';
import {
  findTimelineSeriesSampleAt,
  simulateBuild,
  type BuildTimeline,
  type EcoData,
  type Res,
  type TimelineSeriesSample,
  type TimelineSeriesTrace,
  type UpgradeData,
} from '../../src/domain/buildSim';
import { classifyWorkerPoolBuckets } from '../../src/domain/buildSimTimelineSeries';
import { TASK_INDEX, WorkerPhase, type WorkerAgent } from '../../src/domain/buildSimWorkerTypes';
import {
  chooseCurveXAxisTicks,
  formatCurveYAxisTick,
  layoutNonOverlappingLabels,
  pickNiceYMax,
} from '../../src/domain/buildTimelineLayout';
import { planCustomBuild, type CustomBuildGoal, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import { DAT } from '../../src/domain/datEffects';
import { extractSandboxSnapshotAt } from '../../src/domain/sandboxSnapshot';
import { findMacroSampleAt } from '../../src/domain/sandboxSnapshotCore';
import { buildSnapshotDataLookup } from '../../src/domain/sandboxSnapshotLookup';
import {
  analyzeSeriesFeatures,
  buildStackedAreaPaths,
  fallbackTimelineSeriesFromSteps,
  findContextBottleneck,
  findContextHarassWindows,
  getAvailableSeries,
  resolveDefaultCursor,
} from '../../src/features/builds/timelineChartModel';
import { buildView } from '../../src/features/builds/timelineModel';

const eco = ECO as unknown as EcoData;
const UPS = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
const UNIT_ZH = Object.fromEntries(CORE.units.map((u) => [String(u.id), u.zh]));
const LOOKUP = buildSnapshotDataLookup(CORE, DAT.civs);
const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const REP_CIVS = ['Generic', 'Franks', 'Bengalis', 'Wei', 'Malians', 'Mayans', 'Varangians', 'Huns'] as const;

let plannerCtx: CustomBuildPlannerContext;

beforeAll(async () => {
  plannerCtx = { core: CORE, trees: await loadTrees(), eco };
});

function assertSeriesInvariants(trace: TimelineSeriesTrace | undefined, label: string) {
  expect(trace, `${label} 应生成 timelineSeries`).toBeDefined();
  const s = trace!.samples;
  expect(s.length, `${label} 至少含 2 帧`).toBeGreaterThanOrEqual(2);
  expect(s[0]!.atSec, `${label} 首帧为 0`).toBe(0);
  expect(s[s.length - 1]!.atSec, `${label} 末帧等于 endSec`).toBeCloseTo(trace!.endSec, 6);
  expect(Number.isFinite(trace!.endSec) && trace!.endSec > 0, `${label} 有限终点`).toBe(true);
  expect(trace!.landingEndSec <= trace!.endSec + 1e-6, `${label} landingEndSec <= endSec`).toBe(true);

  for (let i = 0; i < s.length; i++) {
    const f = s[i]!;
    if (i > 0) expect(f.atSec, `${label} 第 ${i} 帧时间严格递增`).toBeGreaterThan(s[i - 1]!.atSec);
    const v = f.villagers;
    const buckets = [v.food, v.wood, v.gold, v.stone, v.build, v.harassed, v.idle];
    for (const b of buckets) {
      expect(Number.isInteger(b) && b >= 0, `${label} @${f.atSec} 桶为非负整数`).toBe(true);
    }
    const sum = v.food + v.wood + v.gold + v.stone + v.build + v.harassed + v.idle;
    expect(sum, `${label} @${f.atSec} 7 桶守恒`).toBe(f.aliveVillagers);
    expect(Number.isFinite(f.popUsed) && Number.isFinite(f.popCap) && f.popUsed >= f.aliveVillagers, `${label} 人口有限`).toBe(true);
    expect(Number.isInteger(f.combatArmyCount) && f.combatArmyCount >= 0, `${label} 成军数合法`).toBe(true);
    expect(Number.isInteger(f.fishingShips) && f.fishingShips >= 0, `${label} 渔船数合法`).toBe(true);
    for (const r of RES4) {
      expect(Number.isFinite(f.stock[r]), `${label} stock.${r} 有限`).toBe(true);
      expect(Number.isFinite(f.cumulativeGathered[r]) && f.cumulativeGathered[r] >= -1e-9, `${label} gathered.${r} 非负有限`).toBe(true);
    }
  }
}

describe('buildSimTimelineSeries 领域轨迹与守恒（issue 1991）', () => {
  it('AC-1 全矩阵：8 套预置开局 x 8 代表文明全部帧严格满足 7 桶守恒与单调性', () => {
    expect(buildOrders.length).toBe(8);
    let totalFrames = 0;
    for (const bo of buildOrders) {
      for (const civ of REP_CIVS) {
        const tl = simulateBuild(bo, civ, eco, UPS);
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
    const base = simulateBuild(bo, 'Franks', eco, UPS);
    const harassed = simulateBuild(bo, 'Franks', eco, UPS, { harassmentEvents: events });
    assertSeriesInvariants(harassed.timelineSeries, 'fc-knights/Franks/harass');

    const sDuringShelter = findTimelineSeriesSampleAt(harassed.timelineSeries!.samples, 650)!;
    const sBaseAt650 = findTimelineSeriesSampleAt(base.timelineSeries!.samples, 650)!;
    expect(sDuringShelter.villagers.harassed).toBeGreaterThan(0);
    expect(sDuringShelter.villagers.wood).toBeLessThan(sBaseAt650.villagers.wood);
    expect(harassed.timelineSeries!.samples.some((f) => f.atSec >= 720 && f.villagers.build > 0)).toBe(true);
  });

  it('无减法分桶极限边界：Sheltering / BuildSecondaryCamp 工人被 transfer 至 build 时零负数、零双计', () => {
    const mkWorker = (id: number, taskIdx: number, phase: WorkerPhase, borrowed = false): WorkerAgent => ({
      id,
      taskIdx,
      phase,
      walkLeft: 0,
      carried: 0,
      borrowed,
      walkTotal: 0,
      shelterUntil: 0,
      pendingShelterSec: 0,
      carryTaskIdx: taskIdx,
      insideGoldCarried: 0,
    });
    const workers: WorkerAgent[] = [
      mkWorker(1, TASK_INDEX.build, WorkerPhase.Sheltering, false),
      mkWorker(2, TASK_INDEX.build, WorkerPhase.BuildSecondaryCamp, false),
      mkWorker(3, TASK_INDEX.wood, WorkerPhase.RetreatToTc, false),
      mkWorker(4, TASK_INDEX.wood, WorkerPhase.Gathering, true),
      mkWorker(5, TASK_INDEX.sheep, WorkerPhase.LureBoar, false),
      mkWorker(6, TASK_INDEX.gold, WorkerPhase.RelocateGold, false),
      mkWorker(7, TASK_INDEX.stone, WorkerPhase.WalkToDrop, false),
      mkWorker(8, TASK_INDEX.build, WorkerPhase.Gathering, false),
    ];
    const buckets = classifyWorkerPoolBuckets(workers, 2, 1, 1);
    expect(buckets).toEqual({ food: 1, wood: 0, gold: 0, stone: 1, build: 5, harassed: 3, idle: 2 });
    const total = buckets.food + buckets.wood + buckets.gold + buckets.stone + buckets.build + buckets.harassed + buckets.idle;
    expect(total).toBe(workers.length + 2 + 1 + 1);
  });

  it('录制隔离与 reuseMainTimeline 双层防线：skipTimelineSeries、常规自定义可/不可行与误差带零漂移', () => {
    const bo = buildOrders.find((x) => x.id === 'scouts-18')!;
    const skipped = simulateBuild(bo, 'Franks', eco, UPS, {}, { skipTimelineSeries: true });
    const normal = simulateBuild(bo, 'Franks', eco, UPS);
    expect(skipped.timelineSeries).toBeUndefined();
    expect(normal.timelineSeries).toBeDefined();
    expect(skipped.ageUps).toEqual(normal.ageUps);
    expect(skipped.steps).toEqual(normal.steps);

    // 传入无 timelineSeries 的 reuseMainTimeline 应自动退回补录
    const customNoSeries = {
      targetAge: 2 as const,
      skipErrorBand: false,
      reuseMainTimeline: skipped,
      buildingPop: {},
      naturalFood: {
        sheep: 800,
        boar: 680,
        berries: 750,
        deerCount: 0,
        animalFood: { sheep: 100, boar: 340, deer: 140 },
        forageBushFood: 125,
        decay: { sheep: 0.1, boar: 0.12, berries: 0, deer: 0.12 },
      },
      farm: { woodCost: 60, buildTime: 15, baseCapacity: 175, techAdds: {}, upgradeMultiplier: 1, pendingReason: null },
      steadyProduction: [],
      trainingSites: {},
      builderPlans: [],
      initialCompletedTechs: [],
    };
    const rebuilt = simulateBuild(bo, 'Franks', eco, UPS, {}, customNoSeries);
    expect(rebuilt.timelineSeries).toBeDefined();

    // 传入含 timelineSeries 的 reuseMainTimeline 正常复用保留
    const reused = simulateBuild(bo, 'Franks', eco, UPS, {}, { ...customNoSeries, reuseMainTimeline: normal });
    expect(reused.timelineSeries).toBe(normal.timelineSeries);

    // 常规自定义自由推演（无 hz / 无骚扰 / 无矿帽）：可行与不可行 best-attempt 均必出 timelineSeries
    const feasibleGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Bengalis',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1759, buildingId: 82, count: 1 },
      ],
    };
    const feasibleRes = planCustomBuild(plannerCtx, feasibleGoal);
    expect(feasibleRes.status).toBe('feasible');
    assertSeriesInvariants(feasibleRes.timeline?.timelineSeries, 'custom/Bengalis/feasible');
    expect(feasibleRes.timeline!.timelineSeries!.landingEndSec).toBe(feasibleRes.timeline!.timelineSeries!.endSec);

    const infeasibleGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Bengalis',
      targetAge: 3,
      maxIterations: 1,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1759, buildingId: 82, count: 1 },
      ],
      overrides: { feudalClickVils: 18, feudalAddedVils: 0, stoneStartVil: 26 },
    };
    const infeasibleRes = planCustomBuild(plannerCtx, infeasibleGoal);
    expect(infeasibleRes.status).toBe('infeasible');
    expect(infeasibleRes.timeline).not.toBeNull();
    assertSeriesInvariants(infeasibleRes.timeline?.timelineSeries, 'custom/Bengalis/best-attempt');
  });

  it('多通道口径对账：hz=25 纵深对齐 macroTrace 与 extractSandboxSnapshotAt；短 hz=16 不截断', () => {
    const goal25: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Bengalis',
      targetAge: 3,
      horizonSec: 1500,
      milestoneBuildings: [{ buildingId: 82, count: 1 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 1759, buildingId: 82, count: 1 },
      ],
    };
    const res25 = planCustomBuild(plannerCtx, goal25);
    const tl25 = res25.timeline!;
    assertSeriesInvariants(tl25.timelineSeries, 'Bengalis/hz=25');
    expect(tl25.timelineSeries!.endSec).toBe(1500);
    expect(tl25.timelineSeries!.landingEndSec).toBeLessThan(1500 - 10);
    expect(tl25.macroTrace).toBeDefined();

    for (const sec of [600, 900, 1200, 1500]) {
      const s = findTimelineSeriesSampleAt(tl25.timelineSeries!.samples, sec)!;
      const m = findMacroSampleAt(tl25.macroTrace!.samples, sec)!;
      const snap = extractSandboxSnapshotAt(tl25, sec, { lookup: LOOKUP, civ: 'Bengalis' });
      expect(s.aliveVillagers, `@${sec} aliveVillagers`).toBe(m.aliveVillagers);
      expect(s.activeTcCount, `@${sec} activeTcCount`).toBe(m.activeTcCount);
      expect(s.reachedAge, `@${sec} reachedAge`).toBe(snap.reachedAge);
      const snapArmy = snap.army.reduce((acc, r) => acc + r.count, 0);
      expect(s.combatArmyCount, `@${sec} combatArmyCount`).toBe(snapArmy);
      for (const r of RES4) {
        expect(Math.abs(s.stock[r] - m.stock[r]), `@${sec} stock.${r}`).toBeLessThanOrEqual(1e-6);
        expect(Math.abs(s.cumulativeGathered[r] - m.cumulativeGathered[r]), `@${sec} gathered.${r}`).toBeLessThanOrEqual(1e-6);
      }
    }

    // hz=16 短于孟加拉拍堡开局落地 -> 不截断且无误画分界线
    const res16 = planCustomBuild(plannerCtx, { ...goal25, horizonSec: 960 });
    const ts16 = res16.timeline!.timelineSeries!;
    assertSeriesInvariants(ts16, 'Bengalis/hz=16');
    expect(ts16.endSec).toBeGreaterThan(960);
    expect(ts16.landingEndSec).toBe(ts16.endSec);
  });

  it('极端态：超时防压扁（不列颠 house=0）、瓦兰吉渔船兼产金与萨拉森市场交易不入毛采集', () => {
    const scouts = buildOrders.find((x) => x.id === 'scouts-18')!;
    const timedOutTl = simulateBuild(scouts, 'Britons', eco, UPS, { autoHouses: false });
    assertSeriesInvariants(timedOutTl.timelineSeries, 'scouts-18/Britons/timeout');
    expect(timedOutTl.timelineSeries!.endSec).toBeLessThan(3600);
    const tv = buildView(timedOutTl, (id) => UNIT_ZH[id] ?? id);
    expect(Number.isFinite(tv.tOut)).toBe(true);
    const defCursor = resolveDefaultCursor(tv, timedOutTl.timelineSeries!);
    expect(defCursor.sec).toBeGreaterThan(0);
    expect(defCursor.sec).toBeLessThanOrEqual(timedOutTl.timelineSeries!.endSec);
    // 无已达时代（或 reachAt === 0）超时态应回落终点快照且显示超时截断终点
    const noAgeTimeout = resolveDefaultCursor(
      { ...tv, timeout: true, ages: tv.ages.map((a) => ({ ...a, reachAt: 0 })) },
      timedOutTl.timelineSeries!,
    );
    expect(noAgeTimeout.sec).toBe(timedOutTl.timelineSeries!.endSec);
    expect(noAgeTimeout.badgeZh).toBe('默认 · 超时截断终点');

    const hybrid = buildOrders.find((x) => x.id === 'hybrid-fish-18')!;
    const varang = simulateBuild(hybrid, 'Varangians', eco, UPS);
    assertSeriesInvariants(varang.timelineSeries, 'hybrid-fish-18/Varangians');
    const lastV = varang.timelineSeries!.samples.at(-1)!;
    expect(lastV.fishingShips).toBeGreaterThan(0);
    expect(lastV.cumulativeGathered.gold).toBeGreaterThan(0);

    // 萨拉森卖石抢城：零采石，市场卖石换金/买粮净额不计入累计毛采集（对账 deposited 账本）
    const saracenRes = planCustomBuild(plannerCtx, {
      schemaVersion: 1,
      civ: 'Saracens',
      targetAge: 3,
      milestoneBuildings: [{ buildingId: 101, count: 2 }],
      steadyProduction: [
        { unitId: 83, buildingId: 109, count: 1 },
        { unitId: 38, buildingId: 101, count: 2 },
      ],
      techs: { loom: 'dark', ecoTechs: [202] },
      market: { strategy: 'sell-stone-fast-castle', sellStoneLots: 2, buyFoodLots: 1 },
    });
    const saracenTl = saracenRes.timeline!;
    assertSeriesInvariants(saracenTl.timelineSeries, 'Saracens/market');
    expect(saracenTl.marketTrades?.length ?? 0).toBeGreaterThan(0);
    expect(saracenTl.timelineSeries!.samples.at(-1)!.cumulativeGathered.stone).toBe(0);
    expect(saracenRes.milestones?.marketSummary?.netDelta.gold).toBeGreaterThan(0);
  });
});

describe('时间线曲线前端纯逻辑（刻度、防撞、二分、闭合堆叠与 P2-4 上下文）', () => {
  it('findTimelineSeriesSampleAt 阶梯二分边界与越界夹紧', () => {
    const mk = (atSec: number, food: number): TimelineSeriesSample => ({
      atSec,
      reachedAge: 1,
      activeTcCount: 1,
      aliveVillagers: food,
      villagers: { food, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
      stock: { food: 0, wood: 0, gold: 0, stone: 0 },
      cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
      popUsed: food + 1,
      popCap: 10,
      combatArmyCount: 0,
      fishingShips: 0,
    });
    expect(findTimelineSeriesSampleAt([], 10)).toBeNull();
    const arr = [mk(0, 3), mk(25, 4), mk(50, 5), mk(100, 6)];
    expect(findTimelineSeriesSampleAt(arr, -5)!.aliveVillagers).toBe(3);
    expect(findTimelineSeriesSampleAt(arr, 0)!.aliveVillagers).toBe(3);
    expect(findTimelineSeriesSampleAt(arr, 24.9)!.aliveVillagers).toBe(3);
    expect(findTimelineSeriesSampleAt(arr, 25)!.aliveVillagers).toBe(4);
    expect(findTimelineSeriesSampleAt(arr, 49.9)!.aliveVillagers).toBe(4);
    expect(findTimelineSeriesSampleAt(arr, 999)!.aliveVillagers).toBe(6);
    expect(findTimelineSeriesSampleAt(arr, Number.NaN)!.aliveVillagers).toBe(3);
  });

  it('chooseCurveXAxisTicks 74px 末刻度互斥保护与 formatCurveYAxisTick / pickNiceYMax', () => {
    for (const [endSec, plotW, isNarrow] of [
      [1132, 270, true],
      [1132, 960, false],
      [1500, 290, true],
      [1500, 1020, false],
    ] as const) {
      const ticks = chooseCurveXAxisTicks(endSec, plotW, isNarrow);
      expect(ticks[0]).toBe(0);
      expect(ticks[ticks.length - 1]).toBe(endSec);
      if (ticks.length >= 2) {
        const penult = ticks[ticks.length - 2]!;
        if (penult > 0) {
          const distPx = ((endSec - penult) / endSec) * plotW;
          expect(distPx, `endSec=${endSec} plotW=${plotW}`).toBeGreaterThanOrEqual(74 - 1e-6);
        }
      }
    }
    expect(formatCurveYAxisTick(24, false)).toBe('24');
    expect(formatCurveYAxisTick(800, true)).toBe('800');
    expect(formatCurveYAxisTick(2000, true)).toBe('2k');
    expect(formatCurveYAxisTick(2500, true)).toBe('2.5k');
    expect(formatCurveYAxisTick(12400, true)).toBe('12k');
    expect(pickNiceYMax(17, false).ticks).toEqual([0, 5, 10, 15, 20]);
    expect(pickNiceYMax(950, true).yMax).toBeGreaterThanOrEqual(1000);
  });

  it('layoutNonOverlappingLabels 高优先级优先与零重叠保证', () => {
    const placed = layoutNonOverlappingLabels(
      [
        { id: 'low', anchorX: 120, width: 80, priority: 50 },
        { id: 'high', anchorX: 120, width: 80, priority: 120 },
        { id: 'mid', anchorX: 130, width: 80, priority: 90 },
      ],
      { minX: 40, maxX: 300, minGap: 6 },
    );
    expect(placed.some((p) => p.id === 'high')).toBe(true);
    for (let i = 1; i < placed.length; i++) {
      expect(placed[i]!.left).toBeGreaterThanOrEqual(placed[i - 1]!.right + 6 - 1e-6);
    }
  });

  it('堆叠面积顶边 100% 闭合等于 aliveVillagers、降级轨迹与 P2-4 同刻多卡点/多骚扰', () => {
    const bo = buildOrders.find((x) => x.id === 'fast-castle-knights')!;
    const tl = simulateBuild(bo, 'Franks', eco, UPS, {
      harassmentEvents: [{ type: 'raid_shelter', atSec: 630, task: 'wood', count: 4, durationSec: 30 }],
    });
    const series = tl.timelineSeries!;
    const features = analyzeSeriesFeatures(series.samples);
    const areaSeries = getAvailableSeries('villagers', 'area', features);
    expect(areaSeries.some((s) => s.id === 'nonGather')).toBe(true);
    const bands = buildStackedAreaPaths(series.samples, areaSeries, (sec) => sec, (val) => val);
    const topBand = bands[bands.length - 1]!;
    for (let i = 0; i < series.samples.length; i++) {
      expect(topBand.topAt(i)).toBe(series.samples[i]!.aliveVillagers);
    }

    // P2-1：任意稀疏序列（含末帧跳变）下，堆叠面积下边界逆序回扫先 V 后 H，与下层顶边严格对称
    const mkS = (atSec: number, food: number, wood: number): TimelineSeriesSample => ({
      atSec,
      reachedAge: 1,
      activeTcCount: 1,
      aliveVillagers: food + wood,
      villagers: { food, wood, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
      stock: { food: 0, wood: 0, gold: 0, stone: 0 },
      cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
      popUsed: food + wood + 1,
      popCap: 20,
      combatArmyCount: 0,
      fishingShips: 0,
    });
    const sparse = [mkS(0, 2, 2), mkS(10, 3, 4), mkS(20, 5, 5)];
    const symSpecs = getAvailableSeries('villagers', 'area', analyzeSeriesFeatures(sparse)).slice(0, 2);
    const symBands = buildStackedAreaPaths(sparse, symSpecs, (sec) => sec, (val) => val);
    expect(symBands[0]!.topLinePath).toBe('M0.0 2.0H10.0V3.0H20.0V5.0');
    expect(symBands[1]!.areaPath).toBe('M0.0 4.0H10.0V7.0H20.0V10.0L20.0 5.0V3.0H10.0V2.0H0.0Z');

    // 合成无 timelineSeries 的降级轨迹安全守恒
    const withoutSeries: BuildTimeline = { ...tl, timelineSeries: undefined };
    const tv = buildView(withoutSeries, (id) => UNIT_ZH[id] ?? id);
    const fb = fallbackTimelineSeriesFromSteps(withoutSeries, tv);
    assertSeriesInvariants(fb, 'fallbackFromSteps');

    // P2-4：同刻多卡点优先命中 v.top，否则按 pickReason；多骚扰窗最多 4 条
    const b1 = { type: 'resource_short' as const, from: 100, to: 140, sec: 40, label: '木差', reasonZh: '木差', step: 2 };
    const b2 = { type: 'pop_block' as const, from: 110, to: 130, sec: 20, label: '卡人口', reasonZh: '卡人口', step: 3 };
    const mockView = { ...tv, bottlenecks: [b1, b2], top: b1 };
    expect(findContextBottleneck(mockView, 120)).toBe(b1);
    expect(findContextBottleneck({ ...mockView, top: null }, 120)).toBe(b2);

    const wins: HarassmentTimelineWindow[] = Array.from({ length: 5 }, (_, i) => ({
      id: `w${i}`,
      type: 'raid_shelter',
      rowKey: 'wood',
      task: 'wood',
      from: 600,
      to: 700,
      clamped: false,
      shortLabelZh: `躲TC ${i + 1}`,
      ariaLabelZh: `躲TC ${i + 1}`,
    }));
    expect(findContextHarassWindows(wins, 650)).toHaveLength(4);
  });
});
