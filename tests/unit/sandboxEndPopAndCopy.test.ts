import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';
import type { BuildTimeline, TimelineSeriesSample } from '../../src/domain/buildSim';
import type { SandboxMilestoneItem } from '../../src/domain/sandboxReadingModel';
import type { SandboxOrderedStepItem } from '../../src/domain/sandboxTimelineContract';
import { SandboxPlanKpiGrid } from '../../src/features/builds/custom/SandboxPlanKpiGrid';
import { localizeBlockerText } from '../../src/features/builds/custom/sandboxBlockerCopy';
import { resolveEndPopBreakdown } from '../../src/features/builds/custom/sandboxEndPopBreakdown';
import { serializeOpeningPlan, type OpeningTextFacts } from '../../src/features/builds/custom/serializeOpening';
import { formatSandboxWaitSeconds, resolveSandboxWaitHint } from '../../src/features/builds/custom/sandboxWaitHint';
import { findContextBottleneck } from '../../src/features/builds/timelineChartModel';
import type { TimelineView } from '../../src/features/builds/timelineModel';

const emptyStock = { food: 0, wood: 0, gold: 0, stone: 0 };

function mkSample(overrides: Omit<Partial<TimelineSeriesSample>, 'villagers'> & { villagers?: Partial<TimelineSeriesSample['villagers']> } = {}): TimelineSeriesSample {
  const { villagers: vilPatch, ...rest } = overrides;
  const villagers = { food: 20, wood: 12, gold: 0, stone: 0, build: 1, harassed: 0, idle: 3, ...(vilPatch ?? {}) };
  const aliveVillagers = rest.aliveVillagers ?? villagers.food + villagers.wood + villagers.gold + villagers.stone + villagers.build + villagers.harassed + villagers.idle;
  return {
    atSec: 1146.5,
    reachedAge: 3,
    activeTcCount: 1,
    aliveVillagers,
    stock: emptyStock,
    cumulativeGathered: emptyStock,
    popUsed: aliveVillagers + 1,
    popCap: 45,
    combatArmyCount: 0,
    fishingShips: 0,
    ...rest,
    villagers,
  };
}

function mkTimeline(opts: {
  steadyObserverVils?: number;
  observationEndAt?: number;
  landingEndSec?: number;
  endSec?: number;
  hasTimeout?: boolean;
  omitCustomTrace?: boolean;
} = {}): BuildTimeline {
  const endSec = opts.endSec ?? 1146.5;
  const landingEndSec = opts.landingEndSec ?? endSec;
  return {
    civ: 'Generic',
    steps: [],
    ageUps: [],
    buildingsDone: [],
    anomalies: opts.hasTimeout ? [{ type: 'timeout', from: endSec, to: endSec, reasonZh: '超时' }] : [],
    tcIdleTotal: 6.5,
    noHouses: false,
    timelineSeries: { endSec, landingEndSec, samples: [] },
    ...(opts.omitCustomTrace
      ? {}
      : {
          customTrace: {
            buildingEvents: [],
            productionBatches: [],
            slotVerifications: [],
            farms: { totalBuilt: 0, reseeded: 0, fallowVillagerSeconds: 0, avgActiveFarms: 0, capPerFarm: 0 },
            naturalFood: { sheepLeft: 0, boarLeft: 0, deerLeft: 0, berriesLeft: 0, decayLoss: 0 },
            activeTcCount: 1,
            preTargetAgePopBlockSec: 0,
            darkMaxSingleTcIdleSec: 0,
            steadyObserverVils: opts.steadyObserverVils ?? 3,
            observationEndAt: opts.observationEndAt ?? endSec,
            landingVillagers: { food: 20, wood: 12, gold: 0, stone: 0 },
          },
        }),
  } as unknown as BuildTimeline;
}

describe('resolveEndPopBreakdown 末步村民互斥分解', () => {
  it('默认实算 36 人拆分为 32 采集 + 1 施工 + 3 验证期新出未分配，零重复累加', () => {
    const out = resolveEndPopBreakdown({
      endSample: mkSample(),
      timeline: mkTimeline({ steadyObserverVils: 3, observationEndAt: 1146.5 }),
      effectiveEndSec: 1146.5,
    });
    expect(out).toEqual({
      total: 36,
      gathering: 32,
      food: 20,
      wood: 12,
      gold: 0,
      stone: 0,
      build: 1,
      harassed: 0,
      observerVils: 3,
      otherIdleVils: 0,
      rawIdle: 3,
      splitVerified: true,
    });
    expect(out!.gathering + out!.build + out!.harassed + out!.observerVils! + out!.otherIdleVils!).toBe(36);
  });

  it('观察者为 0 且存在其余闲置、施工、受扰非零时正确互斥分列', () => {
    const out = resolveEndPopBreakdown({
      endSample: mkSample({ villagers: { food: 18, wood: 10, gold: 2, stone: 1, build: 2, harassed: 1, idle: 4 } }),
      timeline: mkTimeline({ steadyObserverVils: 0 }),
      effectiveEndSec: 1146.5,
    });
    expect(out?.splitVerified).toBe(true);
    expect(out?.observerVils).toBe(0);
    expect(out?.otherIdleVils).toBe(4);
    expect(out?.build).toBe(2);
    expect(out?.harassed).toBe(1);
    expect(out?.gathering).toBe(31);
    expect(out?.total).toBe(38);
  });

  it('存在验证期观察者与其余闲置混合时拆分相加等于 idle 桶', () => {
    const out = resolveEndPopBreakdown({
      endSample: mkSample({ villagers: { idle: 5 } }),
      timeline: mkTimeline({ steadyObserverVils: 3 }),
      effectiveEndSec: 1146.5,
    });
    expect(out?.splitVerified).toBe(true);
    expect(out?.observerVils).toBe(3);
    expect(out?.otherIdleVils).toBe(2);
    expect(out?.rawIdle).toBe(5);
  });

  it('缺字段、观察者超过闲置、截断、延展或口径不符时回退原 idle 桶不伪造归因', () => {
    const missing = resolveEndPopBreakdown({
      endSample: mkSample(),
      timeline: mkTimeline({ omitCustomTrace: true }),
      effectiveEndSec: 1146.5,
    });
    expect(missing?.splitVerified).toBe(false);
    expect(missing?.observerVils).toBeNull();
    expect(missing?.rawIdle).toBe(3);

    const overflow = resolveEndPopBreakdown({
      endSample: mkSample({ villagers: { idle: 2 } }),
      timeline: mkTimeline({ steadyObserverVils: 4 }),
      effectiveEndSec: 1146.5,
    });
    expect(overflow?.splitVerified).toBe(false);
    expect(overflow?.observerVils).toBeNull();
    expect(overflow?.rawIdle).toBe(2);

    const truncated = resolveEndPopBreakdown({
      endSample: mkSample(),
      timeline: mkTimeline({ steadyObserverVils: 3, hasTimeout: true }),
      effectiveEndSec: 1146.5,
    });
    expect(truncated?.splitVerified).toBe(false);

    const extended = resolveEndPopBreakdown({
      endSample: mkSample(),
      timeline: mkTimeline({ steadyObserverVils: 3, landingEndSec: 1146.5, endSec: 1500, observationEndAt: 1146.5 }),
      effectiveEndSec: 1500,
    });
    expect(extended?.splitVerified).toBe(false);
  });

  it('缺末采样时返回 null，不拼零', () => {
    expect(resolveEndPopBreakdown({ endSample: null, timeline: mkTimeline(), effectiveEndSec: 0 })).toBeNull();
  });
});

describe('localizeBlockerText 排查诊断中文化', () => {
  it('译出英文资源键与秒缩写并保留精度、原因和建议', () => {
    expect(localizeBlockerText('1070.3s 处缺 wood 58（等待 20.0s）。提前调配村民采集该短缺资源。')).toBe(
      '1070.3 秒时木材差 58（等 20.0 秒）。提前调配村民采集该短缺资源。',
    );
    expect(localizeBlockerText('实际落地分民收入不足，缺口在 food（100.0/120.0 每分钟），gold/stone 正常。')).toBe(
      '实际落地分民收入不足，缺口在 食物（100.0/120.0 每分钟），黄金/石料 正常。',
    );
  });
});

describe('serializeOpeningPlan 文案与状态边界', () => {
  const baseFacts: OpeningTextFacts = {
    civZh: '通用文明',
    targetZh: '城堡',
    openingTitle: '标准开局',
    mapLabel: '通用地图',
    clickAgeAtSec: 911.5,
    reachAgeAtSec: 1071.5,
    firstUnitAtSec: null,
    firstUnitZh: null,
    hasMilitaryLine: false,
    effectiveEndSec: 1146.5,
    endAllocation: [20, 12, 0, 0],
    endVillagers: 36,
    endNonGatherers: 4,
    combatArmyDone: 0,
    lastUnitAtSec: null,
    bottleneck: null,
    isHunsNoHouse: false,
    hasHorizonExtension: false,
    patchBuild: '188329',
    steps: [
      {
        resultGeneration: 1,
        stepIndex: 0,
        displayStepNo: 1,
        startAtSec: 0,
        startAtTenth: 0,
        timePrecision: 'exact_0_1s',
        startAge: 1,
        sameTickGroupKey: '0',
        sameTickPos: 1,
        sameTickTotal: 1,
        isKeyNode: true,
        noteZh: '开局',
        stepVillagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
        deltaFromPrevStep: null,
        preStock: emptyStock,
        actions: [],
        subEvents: [],
        cashflowEvents: [],
      } as SandboxOrderedStepItem,
    ],
  };

  it('可行无等待、不可行空卡点、卡人口起点与超时起点文案严格分离', () => {
    expect(serializeOpeningPlan({ ...baseFacts, resultStatus: 'feasible', bottleneck: null })).toContain('全程无等待卡点');
    const infEmpty = serializeOpeningPlan({ ...baseFacts, resultStatus: 'infeasible', bottleneck: null });
    expect(infEmpty).toContain('未通过门槛，仅供排查');
    expect(infEmpty).not.toContain('全程无等待卡点');
    expect(
      serializeOpeningPlan({
        ...baseFacts,
        resultStatus: 'feasible',
        bottleneck: { label: '等木材用时最多', type: 'resource_short', fromSec: 911.6, totalSec: 122.6, stepNo: 36 },
      }),
    ).toContain('主卡点 · 等木材用时最多 · 全程累计约 2:02 · 首次 · 第 36 步');
    expect(
      serializeOpeningPlan({
        ...baseFacts,
        resultStatus: 'feasible',
        bottleneck: { label: '卡人口', type: 'pop_block', fromSec: 0, totalSec: 37.5, stepNo: 1 },
      }),
    ).toContain('主卡点 · 卡人口 · 等待起点约 0:00 起 · 首次 · 第 1 步');
    expect(
      serializeOpeningPlan({
        ...baseFacts,
        resultStatus: 'feasible',
        bottleneck: { label: '60 分钟内到不了城堡', type: 'timeout', fromSec: 3600, totalSec: 0, stepNo: 20 },
      }),
    ).toContain('主卡点 · 60 分钟内到不了城堡 · 超时起点约 60:00 起 · 首次 · 第 20 步');
  });
});

describe('sandboxWaitHint 边界', () => {
  it('不足 1 秒与未知时长格式化准确，严格半开区间实付后清退', () => {
    expect(formatSandboxWaitSeconds(0.4)).toBe('不足 1 秒');
    expect(formatSandboxWaitSeconds(18.2)).toBe('18 秒');
    expect(formatSandboxWaitSeconds(null)).toBeNull();

    const v: TimelineView = {
      end: 1200,
      rows: { tc: [], food: [], wood: [], gold: [], stone: [], military: [] },
      ages: [],
      bottlenecks: [
        { type: 'resource_short', from: 911.6, to: 929.9, sec: 18.3, label: '木材差 40 · 约 0:18', reasonZh: '', step: 35, resource: 'wood', shortfall: 40 },
      ],
      top: null,
      timeout: false,
      tOut: Infinity,
      tcIdleTotal: 6.5,
    };

    expect(resolveSandboxWaitHint({ v, activeStep: null, currentSec: 911.6, currentStock: emptyStock })?.waitSec).toBeCloseTo(18.3, 1);
    expect(resolveSandboxWaitHint({ v, activeStep: null, currentSec: 921.6, currentStock: emptyStock })?.waitSec).toBeCloseTo(8.3, 1);
    expect(resolveSandboxWaitHint({ v, activeStep: null, currentSec: 929.9, currentStock: emptyStock })).toBeNull();
  });

  it('findContextBottleneck 严格按 [from, to) 不提前跳步，orderedSteps 计算实时剩余缺口', () => {
    const step34Bn = { type: 'resource_short' as const, from: 900, to: 911.6, sec: 11.6, label: '食物差 20 · 约 0:11', reasonZh: '', step: 33, resource: 'food' as const, shortfall: 20 };
    const step36Bn = { type: 'resource_short' as const, from: 911.6, to: 929.9, sec: 18.3, label: '木材差 40 · 约 0:18', reasonZh: '', step: 35, resource: 'wood' as const, shortfall: 40 };
    const v: TimelineView = {
      end: 1200,
      rows: { tc: [], food: [], wood: [], gold: [], stone: [], military: [] },
      ages: [],
      bottlenecks: [step34Bn, step36Bn],
      top: step36Bn,
      timeout: false,
      tOut: Infinity,
      tcIdleTotal: 6.5,
    };

    expect(findContextBottleneck(v, 911.3)?.step).toBe(33);
    expect(findContextBottleneck(v, 911.6)?.step).toBe(35);
    expect(findContextBottleneck(v, 929.9)).toBeNull();

    const step36: SandboxOrderedStepItem = {
      resultGeneration: 1,
      stepIndex: 35,
      displayStepNo: 36,
      startAtSec: 911.6,
      startAtTenth: 9116,
      timePrecision: 'exact_0_1s',
      startAge: 2,
      sameTickGroupKey: '9116',
      sameTickPos: 1,
      sameTickTotal: 1,
      isKeyNode: true,
      noteZh: '农田',
      stepVillagers: { food: 15, wood: 15, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
      deltaFromPrevStep: null,
      preStock: { food: 0, wood: 20, gold: 0, stone: 0 },
      actions: [{ stepIndex: 35, actionIndex: 0, kind: 'build', count: 1, queuedAt: 911.6, paidAt: 929.9, startedAt: 929.9, doneAt: 944.8, cost: { food: 0, wood: 60, gold: 0, stone: 0 }, cashflowSeqs: [] }],
      subEvents: [],
      cashflowEvents: [],
    };
    const midHint = resolveSandboxWaitHint({
      v,
      activeStep: null,
      orderedSteps: [step36],
      currentSec: 921.6,
      currentStock: { food: 0, wood: 40, gold: 0, stone: 0 },
    });
    expect(midHint?.shortfall).toBe(20);
    expect(midHint?.waitSec).toBeCloseTo(8.3, 1);
    expect(midHint?.stepNo).toBe(36);
  });

  it('缺末采样时末期分配 KPI 只读显未取得，复制文字不补零', () => {
    const milestones: readonly SandboxMilestoneItem[] = [
      { id: 'click_age', labelZh: '点击城堡', atSec: 911.5, emptyTextZh: '未点击' },
      { id: 'reach_age', labelZh: '到达城堡', atSec: 1071.5, emptyTextZh: '未到达' },
      { id: 'end', labelZh: '终点', atSec: 1146.5, emptyTextZh: '无终点' },
    ];
    let tree: ReturnType<typeof create>;
    act(() => {
      tree = create(
        createElement(SandboxPlanKpiGrid, {
          milestones,
          clickSample: null,
          reachSample: null,
          endSample: null,
          effectiveEndSec: 1146.5,
          hasMilitaryLine: false,
          firstUnitZh: null,
          activeSec: 0,
          onJump: () => {},
        }),
      );
    });
    const endNode = tree!.root.findByProps({ 'data-testid': 'sbx-ms-end' });
    expect(endNode.type).toBe('div');
    expect(endNode.findByType('strong').children).toEqual(['未取得']);
    expect(endNode.findAllByType('button')).toHaveLength(0);

    const text = serializeOpeningPlan({
      civZh: '通用文明',
      targetZh: '城堡',
      openingTitle: '标准开局',
      mapLabel: '通用地图',
      resultStatus: 'feasible',
      clickAgeAtSec: 911.5,
      reachAgeAtSec: 1071.5,
      firstUnitAtSec: null,
      firstUnitZh: null,
      hasMilitaryLine: false,
      effectiveEndSec: 1146.5,
      endAllocation: null,
      endVillagers: null,
      combatArmyDone: 0,
      lastUnitAtSec: null,
      bottleneck: null,
      isHunsNoHouse: false,
      hasHorizonExtension: false,
      patchBuild: '188329',
      steps: [],
    });
    expect(text).toContain('方案末村民 未取得');
    expect(text).toContain('末期分配 未取得');
    expect(text).not.toContain('0/0/0/0');
  });
});
