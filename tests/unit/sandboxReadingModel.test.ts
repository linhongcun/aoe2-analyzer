/**
 * 沙盘同刻阅读模型、步骤原序/同刻分组、前后步导航、五定位里程碑与短观察期边界单测。
 */
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { EcoData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import {
  buildOrderedStepItems,
  isWithinEffectiveWindow,
  resolveActiveStepAt,
  resolveMilestones,
  resolveSandboxVillagerPeak,
  stepNavigationTarget,
} from '../../src/domain/sandboxReadingModel';
import { effectiveTimelineEndSec } from '../../src/domain/sandboxSnapshot';
import { targetAgeTiming } from '../../src/features/builds/custom/plannerAdapter';
import { useSandboxReadingState, type UseSandboxReadingStateInput } from '../../src/features/builds/custom/useSandboxReadingState';

const eco = ECO as unknown as EcoData;
let plannerCtx: CustomBuildPlannerContext;

beforeAll(async () => {
  plannerCtx = { core: CORE, trees: await loadTrees(), eco };
});

function franksCastlePlan(horizonSec: number) {
  return planCustomBuild(plannerCtx, {
    civ: 'Franks',
    targetAge: 3,
    milestoneBuildings: [
      { buildingId: 101, count: 1 },
      { buildingId: 104, count: 1 },
    ],
    techs: { ecoTechs: [14, 202] },
    steadyProduction: [
      { unitId: 83, buildingId: 109, count: 1 },
      { unitId: 38, buildingId: 101, count: 1 },
      { unitId: 125, buildingId: 104, count: 1 },
    ],
    horizonSec,
  });
}

describe('沙盘同刻阅读模型与五定位里程碑', () => {
  it('法兰克 25 分钟：startAt 稳定排序、6 组 13 步同刻、前后步导航与原序分民差', () => {
    const res = franksCastlePlan(1500);
    expect(res.status).toBe('feasible');
    const order = res.order!;
    const tl = res.timeline!;
    const endSec = effectiveTimelineEndSec(tl);
    const items = buildOrderedStepItems(order, tl, 1, endSec);

    expect(items.length).toBe(41);
    expect(items.every((it) => it.resultGeneration === 1)).toBe(true);

    const pos20 = items.findIndex((it) => it.stepIndex === 19);
    const pos21 = items.findIndex((it) => it.stepIndex === 20);
    expect(pos20).toBeLessThan(pos21);
    expect(items[pos20]!.startAtSec).toBe(575.2);
    expect(items[pos21]!.startAtSec).toBe(575.2);

    const multiTickItems = items.filter((it) => it.sameTickTotal > 1);
    const multiGroups = new Set(multiTickItems.map((it) => it.sameTickGroupKey));
    expect(multiGroups.size).toBe(6);
    expect(multiTickItems.length).toBe(13);

    const step38 = items.find((it) => it.stepIndex === 37)!;
    const step39 = items.find((it) => it.stepIndex === 38)!;
    const step40 = items.find((it) => it.stepIndex === 39)!;
    expect(step38.sameTickTotal).toBe(3);
    expect(step38.sameTickPos).toBe(1);
    expect(step39.sameTickPos).toBe(2);
    expect(step40.sameTickPos).toBe(3);

    expect(stepNavigationTarget(items, step38.startAtTenth, step38.stepIndex, 'next')?.stepIndex).toBe(38);
    expect(stepNavigationTarget(items, step39.startAtTenth, step39.stepIndex, 'next')?.stepIndex).toBe(39);
    expect(stepNavigationTarget(items, step40.startAtTenth, step40.stepIndex, 'prev')?.stepIndex).toBe(38);
    expect(resolveActiveStepAt(items, 1105.1)?.stepIndex).toBe(39);

    const step37 = items.find((it) => it.stepIndex === 36)!;
    expect(Math.round(step37.preStock.wood)).toBe(425);
    expect(Math.round(step38.preStock.wood)).toBe(315);
    expect(step37.actions.length).toBeGreaterThan(0);
    expect(step37.startAtSec).toBe(1080);
    expect(step37.actions[0]!.paidAt).toBe(1080.1);

    expect(items.find((it) => it.stepIndex === 0)!.deltaFromPrevStep).toBeNull();
    const s1 = items.find((it) => it.stepIndex === 1)!;
    const s0 = items.find((it) => it.stepIndex === 0)!;
    expect(s1.deltaFromPrevStep!.food).toBe(s1.stepVillagers.food - s0.stepVillagers.food);

    const ms = resolveMilestones({
      timeline: tl,
      targetAge: 3,
      effectiveEndSec: endSec,
      firstCombatUnitAt: 1110.1,
      lastCombatUnitAt: 1470.1,
      hasMilitaryLine: true,
    });
    expect(ms.map((m) => m.id)).toEqual(['click_age', 'reach_age', 'first_unit', 'last_unit', 'end']);
    expect(ms[2]!.atSec).toBe(1110.1);
    expect(ms[3]!.atSec).toBe(1470.1);
  });

  it('短观察期只保留窗口内里程碑，目标到达样本不得越过有效终点夹取', () => {
    const res = franksCastlePlan(960);
    expect(res.status).toBe('feasible');
    const tl = res.timeline!;
    const endSec = effectiveTimelineEndSec(tl);
    expect(endSec).toBeLessThanOrEqual(960.1);

    const timing = targetAgeTiming(res);
    expect(timing.at).not.toBeNull();
    expect(timing.at!).toBeGreaterThan(endSec + 1e-6);
    const targetReachedInWindow = timing.at !== null && isWithinEffectiveWindow(timing.at, endSec);
    expect(targetReachedInWindow).toBe(false);

    const ms = resolveMilestones({
      timeline: tl,
      targetAge: 3,
      effectiveEndSec: endSec,
      firstCombatUnitAt: 1178.4,
      lastCombatUnitAt: 1478.4,
      hasMilitaryLine: true,
    });
    expect(ms.find((m) => m.id === 'reach_age')!.atSec).toBeNull();
    expect(ms.find((m) => m.id === 'first_unit')!.atSec).toBeNull();
    expect(ms.find((m) => m.id === 'last_unit')!.atSec).toBeNull();
    expect(ms.find((m) => m.id === 'end')!.atSec).toBeCloseTo(endSec, 5);
    for (const item of ms) {
      if (item.atSec !== null) expect(isWithinEffectiveWindow(item.atSec, endSec)).toBe(true);
    }
  });

  function renderReadingHarness(input: UseSandboxReadingStateInput) {
    let latest!: ReturnType<typeof useSandboxReadingState>;
    function Harness(props: UseSandboxReadingStateInput) {
      latest = useSandboxReadingState(props);
      return null;
    }
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(Harness, input));
    });
    return {
      get reading() {
        return latest;
      },
      update(next: UseSandboxReadingStateInput) {
        act(() => renderer.update(createElement(Harness, next)));
      },
      unmount() {
        act(() => renderer.unmount());
      },
    };
  }

  describe('useSandboxReadingState 倍速与同代恢复', () => {
    it('新方案默认 12×，同代编辑返回恢复快照，跨代重算强制回到 12×', () => {
      const res = franksCastlePlan(1500);
      expect(res.status).toBe('feasible');
      const timeline = res.timeline!;
      const order = res.order!;
      const endSec = effectiveTimelineEndSec(timeline);
      const endTenth = Math.round(endSec * 10);
      const baseInput: UseSandboxReadingStateInput = {
        timeline,
        order,
        resultGeneration: 1,
        configKey: 'franks-castle-test',
        hasOverrides: false,
        isFeasible: true,
        isStale: false,
        defaultAnchorSec: endSec,
        urlStep: null,
        setUrlStep: () => {},
      };

      const originalDocument = globalThis.document;
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          hidden: false,
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      });
      const first = renderReadingHarness(baseInput);
      try {
        expect(first.reading.rate).toBe(12);
        expect(first.reading.playback).toBe('paused');
        expect(first.reading.activeTab).toBe('chart');
        expect(first.reading.selectedStepIndex).toBeNull();
      } finally {
        first.unmount();
      }

      const restored = {
        plan: {
          resultGeneration: 1,
          configKey: 'franks-castle-test',
          hasOverrides: false,
          isFeasible: true,
          isStale: false,
          effectiveEndSec: endSec,
          effectiveEndTenth: endTenth,
        },
        currentTenth: 11734,
        currentSec: 1173.4,
        playback: 'paused' as const,
        rate: 4 as const,
        activeTab: 'steps' as const,
        selectedStepIndex: 43,
        filter: 'key' as const,
      };
      const chartRestored = { ...restored, activeTab: 'chart' as const };
      const chartHarness = renderReadingHarness({ ...baseInput, restoredSnapshot: chartRestored });
      try {
        expect(chartHarness.reading.activeTab).toBe('chart');
        expect(chartHarness.reading.currentTenth).toBe(11734);
      } finally {
        chartHarness.unmount();
      }

      const second = renderReadingHarness({ ...baseInput, restoredSnapshot: restored });
      try {
        expect(second.reading.rate).toBe(4);
        expect(second.reading.currentTenth).toBe(11734);
        expect(second.reading.activeTab).toBe('steps');
        expect(second.reading.selectedStepIndex).toBe(43);
        expect(second.reading.filter).toBe('key');

        act(() => second.reading.setActiveTab('chart'));
        expect(second.reading.activeTab).toBe('chart');
        expect(second.reading.playback).toBe('paused');

        act(() => second.reading.setRate(1));
        expect(second.reading.rate).toBe(1);
        second.update({ ...baseInput, resultGeneration: 2, restoredSnapshot: null });
        expect(second.reading.rate).toBe(12);
        expect(second.reading.playback).toBe('paused');
        expect(second.reading.activeTab).toBe('chart');
        expect(second.reading.selectedStepIndex).toBeNull();
        expect(second.reading.filter).toBe('all');
        act(() => second.reading.setActiveTab('counterfactual'));
        expect(second.reading.activeTab).toBe('counterfactual');
        const outOfRange = renderReadingHarness({ ...baseInput, urlStep: 999 });
        try {
          expect(outOfRange.reading.outOfRangeNotice).toBe('展开步号无效，已忽略。');
        } finally {
          outOfRange.unmount();
        }
      } finally {
        second.unmount();
        Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
      }
    });
  });

  describe('resolveSandboxVillagerPeak #2341', () => {
    it('按整方案样本分别保留七类分工峰值，缺序列时安全归零', () => {
      const zero = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
      expect(resolveSandboxVillagerPeak(null)).toEqual(zero);
      expect(
        resolveSandboxVillagerPeak({
          samples: [
            { villagers: { ...zero, food: 8, build: 2 } },
            { villagers: { ...zero, food: 5, wood: 12, harassed: 1 } },
            { villagers: { ...zero, gold: 3, idle: 1 } },
          ],
        }),
      ).toEqual({ food: 8, wood: 12, gold: 3, stone: 0, build: 2, harassed: 1, idle: 1 });
    });
  });
});
