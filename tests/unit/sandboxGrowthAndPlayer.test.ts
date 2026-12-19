import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import eco from '../../data/game/eco.json';
import { buildOrders } from '../../src/data/buildOrders';
import type { HarassmentTimelineWindow } from '../../src/domain/buildHarassmentTypes';
import { simulateBuild, type EcoData, type TimelineSeriesSample } from '../../src/domain/buildSim';
import { CIV_MECHANISMS } from '../../src/domain/buildSimMechanisms';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import type { SandboxMilestoneItem } from '../../src/domain/sandboxReadingModel';
import { resolveBaseStateAt } from '../../src/domain/sandboxRollingLedger';
import type { SandboxOrderedStepItem } from '../../src/domain/sandboxTimelineContract';
import { SPECIAL_INCOME } from '../../src/domain/specialIncome';
import {
  compareSandboxGrowthFrames,
  composeSandboxGrowthDiff,
  growthActivationTenth,
  hasSandboxGrowthFeedback,
  mergeSandboxGrowthItems,
  pruneSandboxGrowthItems,
  sandboxGrowthKeys,
  type SandboxGrowthFrame,
} from '../../src/features/builds/custom/sandboxGrowth';
import { SandboxMiniPlayerBar } from '../../src/features/builds/custom/SandboxMiniPlayer';
import {
  resolveSandboxMiniPlayerEligibility,
  resolveSandboxMiniPlayerVisibility,
  sandboxMiniPlayIcon,
  sandboxMiniPlayLabel,
} from '../../src/features/builds/custom/sandboxMiniPlayerModel';
import { SandboxPlanKpiGrid } from '../../src/features/builds/custom/SandboxPlanKpiGrid';
import { SandboxResultActions, sandboxExportBlocked, sandboxResultDuelDisabled } from '../../src/features/builds/custom/SandboxResultActions';
import { resolveSandboxWaitHint } from '../../src/features/builds/custom/sandboxWaitHint';
import { serializeOpeningPlan, type OpeningTextFacts } from '../../src/features/builds/custom/serializeOpening';
import { analyzeSeriesFeatures } from '../../src/features/builds/timelineChartModel';
import type { Bottleneck, TimelineView } from '../../src/features/builds/timelineModel';
import { contextMeasureStateKey, enumerateNonGatherMeasureStates, enumerateTimelineContextMeasureStates } from '../../src/features/builds/timelineReadoutModel';

const emptyStock = { food: 0, wood: 0, gold: 0, stone: 0 };
const zeroVils = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
const growthFrame = (o: Partial<SandboxGrowthFrame>): SandboxGrowthFrame => ({
  resultGeneration: 1, atTenth: 100, villagers: zeroVils, aliveVillagers: 20, buildings: [], units: [], recentEvents: [], ...o,
});
const seriesSample = (atSec: number, o: Partial<TimelineSeriesSample> = {}): TimelineSeriesSample => ({
  atSec, reachedAge: 1, activeTcCount: 1, aliveVillagers: 6, villagers: { ...zeroVils, food: 6 }, stock: emptyStock,
  cumulativeGathered: emptyStock, popUsed: 7, popCap: 15, combatArmyCount: 0, fishingShips: 0, ...o,
});
const viewWith = (bottlenecks: readonly Bottleneck[]): TimelineView => ({
  end: 200, rows: { food: [], wood: [], gold: [], stone: [], tc: [], military: [] }, ages: [],
  bottlenecks: [...bottlenecks], top: bottlenecks[0] ?? null, timeout: false, tOut: Number.POSITIVE_INFINITY, tcIdleTotal: 0,
});

describe('沙盘生长 diff、待建去重、读数样本与等待提示窗口', () => {
  it('生长帧严格向前、状态优先级、独立到期合并与 resolveBaseStateAt 待建逐栋去重', () => {
    const next = growthFrame({ atTenth: 101, aliveVillagers: 21, villagers: { ...zeroVils, food: 1 } });
    expect([
      hasSandboxGrowthFeedback(compareSandboxGrowthFrames(null, next)),
      hasSandboxGrowthFeedback(compareSandboxGrowthFrames(growthFrame({ atTenth: 101 }), next)),
      hasSandboxGrowthFeedback(compareSandboxGrowthFrames(growthFrame({ atTenth: 102 }), next)),
      hasSandboxGrowthFeedback(compareSandboxGrowthFrames(growthFrame({ atTenth: 100, resultGeneration: 2 }), next)),
    ]).toEqual([false, false, false, false]);

    const diff = compareSandboxGrowthFrames(
      growthFrame({
        atTenth: 100, aliveVillagers: 20, villagers: { ...zeroVils, food: 10, wood: 8 },
        buildings: [{ buildingId: 109, pending: 1, building: 0, done: 0, builders: 0 }, { buildingId: 101, pending: 0, building: 1, done: 0, builders: 1 }],
        units: [{ unitId: 83, queued: 1, training: 1, done: 0, fightableDone: 0 }, { unitId: 38, queued: 0, training: 1, done: 0, fightableDone: 0 }],
        recentEvents: [{ seq: 7, atSec: 10 }],
      }),
      growthFrame({
        atTenth: 110, aliveVillagers: 21, villagers: { ...zeroVils, food: 12, wood: 7 },
        buildings: [{ buildingId: 109, pending: 0, building: 1, done: 0, builders: 1 }, { buildingId: 101, pending: 0, building: 0, done: 1, builders: 0 }],
        units: [{ unitId: 83, queued: 0, training: 2, done: 0, fightableDone: 0 }, { unitId: 38, queued: 0, training: 0, done: 1, fightableDone: 1 }],
        recentEvents: [{ seq: 7, atSec: 10 }, { seq: 8, atSec: 10.1 }, { seq: 9, atSec: 11 }],
      }),
    );
    expect([diff.forward, diff.aliveVillagersDelta, diff.villagers.food, diff.villagers.wood, diff.newEventSeqs]).toEqual([true, 1, 2, -1, [8, 9]]);
    expect(diff.buildings).toEqual([{ entityKind: 'building', entityId: 101, phase: 'done', delta: 1 }, { entityKind: 'building', entityId: 109, phase: 'building', delta: 1 }]);
    expect(diff.units).toEqual([{ entityKind: 'unit', entityId: 38, phase: 'done', delta: 1 }, { entityKind: 'unit', entityId: 83, phase: 'training', delta: 1 }]);

    const bDiff = compareSandboxGrowthFrames(growthFrame({ atTenth: 100, buildings: [{ buildingId: 104, pending: 0, building: 1, done: 0, builders: 1 }] }), growthFrame({ atTenth: 110, buildings: [{ buildingId: 104, pending: 0, building: 0, done: 1, builders: 0 }] }));
    const uDiff = compareSandboxGrowthFrames(growthFrame({ atTenth: 110 }), growthFrame({ atTenth: 111, units: [{ unitId: 125, queued: 0, training: 1, done: 0, fightableDone: 0 }] }));
    const mergedItems = mergeSandboxGrowthItems(mergeSandboxGrowthItems([], bDiff, 1000, 1150), uDiff, 1014, 1150);
    const merged = composeSandboxGrowthDiff(mergedItems);
    expect([growthActivationTenth(merged, sandboxGrowthKeys.building(104)), growthActivationTenth(merged, sandboxGrowthKeys.unit(125))]).toEqual([110, 111]);
    expect(composeSandboxGrowthDiff(pruneSandboxGrowthItems(mergedItems, 2150))).toMatchObject({ buildings: [], units: [{ entityId: 125, phase: 'training', delta: 1 }] });

    const obsBase = (buildings: BuildSimObservationTrace['buildings'], stepActions: BuildSimObservationTrace['stepActions']): BuildSimObservationTrace => ({
      schemaVersion: 1, preSpendStock: emptyStock, stepPreStock: [], cashflowEvents: [], units: [], ledgerComplete: true, buildings, stepActions,
    });
    expect(
      resolveBaseStateAt(
        obsBase(
          [{ id: 1, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 }, { id: 2, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 }],
          [{ stepIndex: 4, actionIndex: 0, kind: 'build', entityKind: 'building', entityId: 109, count: 3, queuedAt: 100, paidAt: null, startedAt: null, doneAt: null, cost: emptyStock, cashflowSeqs: [] }],
        ),
        null, null, 110,
      ).buildings,
    ).toEqual([{ buildingId: 109, pending: 3, building: 0, done: 0, builders: 0 }]);
    expect(
      resolveBaseStateAt(
        obsBase(
          [{ id: 1, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 }, { id: 2, buildingId: 109, stepIndex: null, source: 'auto_house', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 }],
          [{ stepIndex: 5, actionIndex: 0, kind: 'build', entityKind: 'building', entityId: 109, count: 2, queuedAt: 100, paidAt: null, startedAt: null, doneAt: null, cost: emptyStock, cashflowSeqs: [] }],
        ),
        null, null, 110,
      ).buildings,
    ).toEqual([{ buildingId: 109, pending: 4, building: 0, done: 0, builders: 0 }]);
  });

  it('读数排版样本枚举与等待提示 [from,to) 严格半开窗口', () => {
    const samples = [
      seriesSample(0),
      seriesSample(10, { activeTcCount: 2, villagers: { ...zeroVils, food: 5, build: 1 } }),
      seriesSample(20, { fishingShips: 2, villagers: { ...zeroVils, food: 3, build: 9, harassed: 2 } }),
      seriesSample(30, { villagers: { ...zeroVils, food: 5, idle: 3 } }),
    ];
    expect(analyzeSeriesFeatures(samples)).toMatchObject({ hasNonGathering: true, hasFishingShips: true, hasMultipleTcs: true });
    expect(analyzeSeriesFeatures([seriesSample(0)])).toMatchObject({ hasNonGathering: false, hasFishingShips: false, hasMultipleTcs: false });
    const ng = enumerateNonGatherMeasureStates(samples);
    expect(ng).toEqual(expect.arrayContaining([{ build: 0, harassed: 0, idle: 0 }, { build: 1, harassed: 0, idle: 0 }, { build: 9, harassed: 2, idle: 0 }, { build: 0, harassed: 0, idle: 3 }]));

    const bn: Bottleneck = { type: 'pop_block', from: 100, to: 110, sec: 10, label: '卡人口', reasonZh: '卡人口', step: 50 };
    const win = (id: string, from: number, to: number): HarassmentTimelineWindow => ({ id, type: 'raid_shelter', rowKey: 'wood', task: 'wood', from, to, clamped: false, shortLabelZh: id, ariaLabelZh: id });
    const ctxStates = enumerateTimelineContextMeasureStates(viewWith([bn]), [win('w1', 105, 115), win('w2', 108, 120)]);
    expect(new Set(ctxStates.map(contextMeasureStateKey)).size).toBe(ctxStates.length);
    expect(ctxStates.some((s) => s.bottleneck === bn && s.harass.length === 2)).toBe(true);
    expect(enumerateTimelineContextMeasureStates(viewWith([]), [])).toEqual([]);

    const waitV = viewWith([{ type: 'resource_short', from: 756.2, to: 769.5, sec: 13.3, label: '缺木', reasonZh: '缺资源', step: 23, resource: 'wood', shortfall: 35 }]);
    const at = (currentSec: number) => resolveSandboxWaitHint({ v: waitV, activeStep: null, currentSec, currentStock: emptyStock });
    expect([at(755.7), at(756.1), at(756.2)?.shortfall, at(769.4)?.stepNo, at(769.5)]).toEqual([null, null, 35, 24, null]);
  });
});

describe('沙盘迷你回看条、KPI 格、文字序列化与基础仿真机制', () => {
  it('迷你回看条显隐/按钮回调、尾导出操作与四格 KPI 映射', () => {
    const geo = { eligible: true, viewportWidth: 390, innerHeight: 844, playerBottom: 60, topbarBottom: 60, midGridTop: 700, panelBottom: 1000, overlayOpen: false, inputFocused: false };
    expect([
      resolveSandboxMiniPlayerVisibility(geo), resolveSandboxMiniPlayerVisibility({ ...geo, viewportWidth: 961 }),
      resolveSandboxMiniPlayerVisibility({ ...geo, overlayOpen: true }), resolveSandboxMiniPlayerVisibility({ ...geo, inputFocused: true }),
      resolveSandboxMiniPlayerEligibility({ blocked: false, isFeasible: true, effectiveEndTenth: 1000, activeTab: 'animation' }),
      resolveSandboxMiniPlayerEligibility({ blocked: false, isFeasible: true, effectiveEndTenth: 1000, activeTab: 'steps' }),
      sandboxMiniPlayLabel('playing', 100, 200), sandboxMiniPlayLabel('paused', 200, 200), sandboxMiniPlayIcon('重播'),
    ]).toEqual([true, false, false, false, true, false, '暂停', '重播', 'rotate-ccw']);

    const calls: string[] = [];
    let barTree: ReturnType<typeof create>;
    act(() => {
      barTree = create(createElement(SandboxMiniPlayerBar, {
        clock: '18:11.5', playLabel: '播放', canPlay: true, canStepPrev: true, canStepNext: true,
        onStepPrev: () => calls.push('prev'), onStepNext: () => calls.push('next'), onTogglePlay: () => calls.push('play'), onReturnToPlayer: () => calls.push('ret'),
      }));
    });
    for (const id of ['sbx-mini-prev', 'sbx-mini-next', 'sbx-mini-play', 'sbx-mini-return']) act(() => barTree!.root.findByProps({ 'data-testid': id }).props.onClick());
    expect(calls).toEqual(['prev', 'next', 'play', 'ret']);

    const fresh = { isDirty: false, previewInvalid: false, solverError: false, resultStatus: 'feasible' as const, isSolving: false };
    expect([sandboxExportBlocked(fresh), sandboxExportBlocked({ ...fresh, isDirty: true }), sandboxResultDuelDisabled(false, true), sandboxResultDuelDisabled(false, false)]).toEqual([false, true, false, true]);
    const actBase = { blocked: false, hasTimeline: true, shareCopied: false, shareDescribed: undefined, shareStatus: '', shareStatusProps: {}, shareManualLink: '', onEdit: () => undefined, onCopy: () => undefined, onOpenDuelCurrent: () => undefined };
    let bfTree: ReturnType<typeof create>;
    act(() => { bfTree = create(createElement(SandboxResultActions, { ...actBase, isBfTrial: true })); });
    expect(bfTree!.root.findAllByProps({ 'data-testid': 'sbx-tail-duel' })).toHaveLength(0);

    const milestones: readonly SandboxMilestoneItem[] = [
      { id: 'click_age', labelZh: '点击城堡', atSec: 931.5, emptyTextZh: '未点击' },
      { id: 'reach_age', labelZh: '到达城堡', atSec: 1091.5, emptyTextZh: '未到达' },
      { id: 'first_unit', labelZh: '首兵', atSec: 1178.4, emptyTextZh: '未成可战兵' },
      { id: 'last_unit', labelZh: '末兵', atSec: 1478.4, emptyTextZh: '未成可战兵' },
      { id: 'end', labelZh: '终点', atSec: 1500, emptyTextZh: '无终点' },
    ];
    const kpiSample = seriesSample(1500, { reachedAge: 3, aliveVillagers: 50, villagers: { food: 17, wood: 8, gold: 24, stone: 0, build: 1, harassed: 0, idle: 0 } });
    const jumps: number[] = [];
    let kpiTree: ReturnType<typeof create>;
    act(() => {
      kpiTree = create(createElement(SandboxPlanKpiGrid, {
        milestones, clickSample: kpiSample, reachSample: kpiSample, endSample: kpiSample, effectiveEndSec: 1500,
        hasMilitaryLine: true, firstUnitZh: '骑士', lastCombatUnitAt: 1478.4, activeSec: 931.5, onJump: (s) => jumps.push(s),
      }));
    });
    act(() => kpiTree!.root.findByProps({ 'data-testid': 'sbx-ms-first_unit' }).props.onClick());
    expect([jumps, kpiTree!.root.findAllByProps({ 'data-testid': 'sbx-ms-end_vils' }).length]).toEqual([[1178.4], 0]);
    act(() => {
      kpiTree = create(createElement(SandboxPlanKpiGrid, {
        milestones, clickSample: kpiSample, reachSample: kpiSample, endSample: kpiSample, effectiveEndSec: 1500,
        hasMilitaryLine: false, firstUnitZh: null, lastCombatUnitAt: null, activeSec: 0, onJump: (s) => jumps.push(s),
      }));
    });
    expect(JSON.stringify(kpiTree!.toJSON())).toContain('方案末村民');
  });

  it('serializeOpeningPlan 文字序列化与渔船/双马厩并行/CIV_MECHANISMS 扩展点', () => {
    const mkStep = (o: Partial<SandboxOrderedStepItem>): SandboxOrderedStepItem => ({
      resultGeneration: 1, stepIndex: o.stepIndex ?? 0, displayStepNo: (o.stepIndex ?? 0) + 1, startAtSec: 0, startAtTenth: 0,
      timePrecision: 'exact_0_1s', startAge: 1, sameTickGroupKey: '0', sameTickPos: 1, sameTickTotal: 1, isKeyNode: true,
      noteZh: '步骤', stepVillagers: zeroVils, deltaFromPrevStep: null, preStock: emptyStock, actions: [], subEvents: [], cashflowEvents: [], ...o,
    });
    const baseFacts: OpeningTextFacts = {
      civZh: '法兰克', targetZh: '城堡', openingTitle: '标准开局', mapLabel: '阿拉伯半岛 · 中档位',
      clickAgeAtSec: 931.5, reachAgeAtSec: 1091.5, firstUnitAtSec: 1178.4, firstUnitZh: '骑士', hasMilitaryLine: true,
      effectiveEndSec: 1500, endAllocation: [17, 8, 24, 0], endVillagers: 50, endNonGatherers: 1, combatArmyDone: 17, lastUnitAtSec: 1478.4,
      bottleneck: { label: '卡在木材', totalSec: 362, stepNo: 24 }, isHunsNoHouse: false, hasHorizonExtension: true, patchBuild: '188329',
      steps: [
        mkStep({ stepIndex: 0, startAtSec: 0, noteZh: '开始', stepVillagers: { ...zeroVils, food: 3 }, startAge: 1 }),
        mkStep({ stepIndex: 1, startAtSec: 601.1, startAtTenth: 6011, noteZh: '伐木', startAge: 2 }),
        mkStep({ stepIndex: 2, startAtSec: 601.1, startAtTenth: 6011, noteZh: '建房', startAge: 2 }),
      ],
    };
    const txt = serializeOpeningPlan(baseFacts);
    expect([serializeOpeningPlan(baseFacts), txt.includes('\r'), txt.indexOf('2. [10:01.1] 伐木') < txt.indexOf('3. [10:01.1] 建房')]).toEqual([txt, false, true]);
    expect(txt).toContain('点击城堡 15:31.5 · 到达城堡 18:11.5 · 首批出兵 19:38.4 骑士 · 终点 25:00 · 末期分配 17/8/24/0');
    expect(serializeOpeningPlan({ ...baseFacts, isHunsNoHouse: true, hasHorizonExtension: false, steps: [mkStep({ stepIndex: 0, startAtSec: 10.04, timePrecision: 'approx', noteZh: '近似步' }), mkStep({ stepIndex: 1, startAtSec: 1500.1, noteZh: '窗外步' })] })).toContain('匈奴无需造房。');
    expect(serializeOpeningPlan({ ...baseFacts, hasMilitaryLine: false, firstUnitAtSec: null, firstUnitZh: null, bottleneck: null, clickAgeAtSec: null, reachAgeAtSec: null })).toContain('主卡点 · 无卡点');

    // 渔船加速升时代、两马厩并行训练与 CIV_MECHANISMS 扩展点
    const water = buildOrders.find((b) => b.id === 'hybrid-fish-18')!;
    const noFish = structuredClone(eco);
    noFish.fishingShip.workRate = 0;
    const withFish = simulateBuild(water, 'Generic', eco as EcoData, {});
    const withoutFish = simulateBuild(water, 'Generic', noFish as EcoData, {});
    expect([withFish.ageUps[0]!.clickAt < withoutFish.ageUps[0]!.clickAt, withFish.buildingsDone.some((x) => x.building === 45), withFish.steps.at(-1)!.pop.used]).toEqual([true, true, 22]);

    const branch = structuredClone(buildOrders.find((b) => b.id === 'fast-castle-knights')!);
    const funded = structuredClone(eco);
    funded.units['38'].cost = {} as (typeof funded.units)['38']['cost'];
    const two = simulateBuild(branch, 'Generic', funded as EcoData, {});
    branch.steps.at(-1)!.actions = [{ type: 'train', unit: 38 }];
    expect(two.steps.at(-1)!.doneAt).toBe(simulateBuild(branch, 'Generic', funded as EcoData, {}).steps.at(-1)!.doneAt);

    expect([
      typeof CIV_MECHANISMS.Mayans?.startingVillagers, typeof CIV_MECHANISMS.Chinese?.techCostRule,
      typeof CIV_MECHANISMS.Georgians?.startingBuildings, typeof CIV_MECHANISMS.Armenians?.researchRewards,
      SPECIAL_INCOME.some((r) => r.flag === 'foragerFood' && r.income), SPECIAL_INCOME.some((r) => !r.flag && r.income),
    ]).toEqual(['function', 'function', 'function', 'function', true, true]);
  });
});
