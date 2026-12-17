import { describe, expect, it } from 'vitest';
import type { HarassmentTimelineWindow } from '../../src/domain/buildHarassmentTypes';
import type { TimelineSeriesSample } from '../../src/domain/buildSim';
import { analyzeSeriesFeatures } from '../../src/features/builds/timelineChartModel';
import type { Bottleneck, TimelineView } from '../../src/features/builds/timelineModel';
import { resolveSandboxWaitHint } from '../../src/features/builds/custom/sandboxWaitHint';
import { contextMeasureStateKey, enumerateNonGatherMeasureStates, enumerateTimelineContextMeasureStates } from '../../src/features/builds/timelineReadoutModel';

function sample(atSec: number, patch: Partial<TimelineSeriesSample> = {}): TimelineSeriesSample {
  return {
    atSec,
    reachedAge: 1,
    activeTcCount: 1,
    aliveVillagers: 6,
    villagers: { food: 6, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 },
    stock: { food: 0, wood: 0, gold: 0, stone: 0 },
    cumulativeGathered: { food: 0, wood: 0, gold: 0, stone: 0 },
    popUsed: 7,
    popCap: 15,
    combatArmyCount: 0,
    fishingShips: 0,
    ...patch,
  };
}

const bn: Bottleneck = {
  type: 'pop_block',
  from: 100,
  to: 110,
  sec: 10,
  label: '卡人口 · 约 0:10',
  reasonZh: '卡人口',
  step: 50,
};

function windowOf(id: string, from: number, to: number): HarassmentTimelineWindow {
  return {
    id,
    type: 'raid_shelter',
    rowKey: 'wood',
    task: 'wood',
    from,
    to,
    clamped: false,
    shortLabelZh: `躲TC ${id}`,
    ariaLabelZh: `外部骚扰 ${id}`,
  };
}

function viewWith(bottlenecks: readonly Bottleneck[]): TimelineView {
  return {
    end: 200,
    rows: { food: [], wood: [], gold: [], stone: [], tc: [], military: [] },
    ages: [],
    bottlenecks: [...bottlenecks],
    top: bottlenecks[0] ?? null,
    timeout: false,
    tOut: Number.POSITIVE_INFINITY,
    tcIdleTotal: 0,
  };
}

describe('Issue 2285 读数面板方案级排版样本', () => {
  it('analyzeSeriesFeatures 按整份方案而非当前时刻判定渔船、非采集与多 TC 常驻位', () => {
    const samples = [
      sample(0),
      sample(10, {
        activeTcCount: 2,
        villagers: { food: 5, wood: 0, gold: 0, stone: 0, build: 1, harassed: 0, idle: 0 },
      }),
      sample(20, { activeTcCount: 1, fishingShips: 2 }),
    ];
    expect(analyzeSeriesFeatures(samples)).toMatchObject({
      hasNonGathering: true,
      hasFishingShips: true,
      hasMultipleTcs: true,
    });
    expect(analyzeSeriesFeatures([sample(0)])).toMatchObject({
      hasNonGathering: false,
      hasFishingShips: false,
      hasMultipleTcs: false,
    });
  });

  it('enumerateNonGatherMeasureStates 枚举零态与正值组合，并为同组合保留最宽数字位', () => {
    const states = enumerateNonGatherMeasureStates([
      sample(0),
      sample(10, { villagers: { food: 5, wood: 0, gold: 0, stone: 0, build: 1, harassed: 0, idle: 0 } }),
      sample(20, { villagers: { food: 3, wood: 0, gold: 0, stone: 0, build: 9, harassed: 2, idle: 0 } }),
      sample(30, { villagers: { food: 5, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 3 } }),
    ]);
    expect(states).toContainEqual({ build: 0, harassed: 0, idle: 0 });
    expect(states).toContainEqual({ build: 1, harassed: 0, idle: 0 });
    expect(states).toContainEqual({ build: 9, harassed: 2, idle: 0 });
    expect(states).toContainEqual({ build: 0, harassed: 0, idle: 3 });
    expect(new Set(states.map((s) => `${s.build > 0}/${s.harassed > 0}/${s.idle > 0}`)).size).toBe(states.length);
  });

  it('enumerateTimelineContextMeasureStates 覆盖空态、卡点、骚扰与交集且捕获 0.5 秒边界组合', () => {
    const w1 = windowOf('w1', 105, 115);
    const w2 = windowOf('w2', 108, 120);
    const states = enumerateTimelineContextMeasureStates(viewWith([bn]), [w1, w2]);
    const keys = states.map(contextMeasureStateKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(states.some((s) => s.bottleneck === null && s.harass.length === 0)).toBe(true);
    expect(states.some((s) => s.bottleneck === bn && s.harass.length === 0)).toBe(true);
    expect(states.some((s) => s.bottleneck === null && s.harass.length === 1)).toBe(true);
    expect(states.some((s) => s.bottleneck === bn && s.harass.length === 2)).toBe(true);
    expect(enumerateTimelineContextMeasureStates(viewWith([]), [])).toEqual([]);
  });
});

describe('Issue 2341 沙盘等待提示严格窗口', () => {
  const waitBn: Bottleneck = {
    type: 'resource_short',
    from: 756.2,
    to: 769.5,
    sec: 13.3,
    label: '木材差 35 · 约 0:13',
    reasonZh: '缺资源',
    step: 23,
    resource: 'wood',
    shortfall: 35,
  };
  const emptyStock = { food: 0, wood: 0, gold: 0, stone: 0 };

  it('提示端严格限定 [from,to)，不沿用图表前后 0.5 秒预览容差', () => {
    const v = viewWith([waitBn]);
    const at = (currentSec: number) => resolveSandboxWaitHint({ v, activeStep: null, currentSec, currentStock: emptyStock });
    expect(at(755.7), '12:35.7 不得提前预告第 24 步').toBeNull();
    expect(at(756.1), '起点前最后一刻仍静默').toBeNull();
    expect(at(756.2)).toMatchObject({ resource: 'wood', shortfall: 35, stepIndex: 23, stepNo: 24 });
    expect(at(769.4)).not.toBeNull();
    expect(at(769.5), '终点本身按半开区间撤下').toBeNull();
  });
});
