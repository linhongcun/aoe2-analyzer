/**
 * 沙盘同刻阅读模型、步骤原序/同刻分组、前后步导航与下游只读契约单测。
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import type { BuildOrder } from '../../src/domain/buildOrder';
type BuildStep = BuildOrder['steps'][number];
import type { EcoData } from '../../src/domain/buildSim';
import { planCustomBuild, type CustomBuildPlannerContext } from '../../src/domain/customBuildPlanner';
import {
  buildOrderedStepItems,
  describeDeltaNarrative,
  isPlaceholderArrivalStep,
  isStepConfirmable,
  resolveActiveStepAt,
  resolveMilestones,
  stepNavigationTarget,
} from '../../src/domain/sandboxReadingModel';
import { effectiveTimelineEndSec } from '../../src/domain/sandboxSnapshot';
import type { SandboxReadingSnapshot, SandboxReadingTab } from '../../src/domain/sandboxTimelineContract';
import { createSandboxReadingBridge } from '../../src/features/builds/custom/sandboxReadingBridge';

const eco = ECO as unknown as EcoData;
let plannerCtx: CustomBuildPlannerContext;

beforeAll(async () => {
  plannerCtx = { core: CORE, trees: await loadTrees(), eco };
});

describe('沙盘同刻阅读模型与下游只读契约', () => {
  it('法兰克 25 分钟：startAt 稳定排序、7 组 15 步同刻、前后步导航与原序分民差', () => {
    const res = planCustomBuild(plannerCtx, {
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
      horizonSec: 1500,
    });
    expect(res.status).toBe('feasible');
    const order = res.order!;
    const tl = res.timeline!;
    const endSec = effectiveTimelineEndSec(tl);
    const items = buildOrderedStepItems(order, tl, 1, endSec);

    expect(items.length).toBe(46);
    expect(items.every((it) => it.isConfirmable)).toBe(true);
    expect(items.every((it) => it.resultGeneration === 1)).toBe(true);

    // 第 20 步 (index 19, 601.1s) 严格排在第 21 步 (index 20, 601.2s) 之前
    const pos20 = items.findIndex((it) => it.stepIndex === 19);
    const pos21 = items.findIndex((it) => it.stepIndex === 20);
    expect(pos20).toBeLessThan(pos21);
    expect(items[pos20]!.startAtSec).toBe(601.1);
    expect(items[pos21]!.startAtSec).toBe(601.2);

    // 7 组 15 步同刻
    const multiTickItems = items.filter((it) => it.sameTickTotal > 1);
    const multiGroups = new Set(multiTickItems.map((it) => it.sameTickGroupKey));
    expect(multiGroups.size).toBe(7);
    expect(multiTickItems.length).toBe(15);

    // 同刻组 44-46 (indices 43, 44, 45) @ 1173.4s 逐行推进与回退不改 t
    const step44 = items.find((it) => it.stepIndex === 43)!;
    const step45 = items.find((it) => it.stepIndex === 44)!;
    const step46 = items.find((it) => it.stepIndex === 45)!;
    expect(step44.sameTickTotal).toBe(3);
    expect(step44.sameTickPos).toBe(1);
    expect(step45.sameTickPos).toBe(2);
    expect(step46.sameTickPos).toBe(3);

    expect(stepNavigationTarget(items, step44.startAtTenth, step44.stepIndex, 'next')?.stepIndex).toBe(44);
    expect(stepNavigationTarget(items, step45.startAtTenth, step45.stepIndex, 'next')?.stepIndex).toBe(45);
    expect(stepNavigationTarget(items, step46.startAtTenth, step46.stepIndex, 'prev')?.stepIndex).toBe(44);

    // 自由拖到 1173.4s 默认取同刻末行（第 46 步）
    expect(resolveActiveStepAt(items, 1173.4)?.stepIndex).toBe(45);

    // 第 42/43 步（index 41/42）preStock 原精度木 285 / 225 与第 41 步（index 40）回溯零缺口待付
    const step41 = items.find((it) => it.stepIndex === 40)!;
    const step42 = items.find((it) => it.stepIndex === 41)!;
    const step43 = items.find((it) => it.stepIndex === 42)!;
    expect(Math.round(step42.preStock.wood)).toBe(285);
    expect(Math.round(step43.preStock.wood)).toBe(225);
    expect(step41.actions.length).toBeGreaterThan(0);
    expect(step41.startAtSec).toBe(1148.3);
    expect(step41.actions[0]!.paidAt).toBe(1148.4);

    // 原序相邻步骤分民差恒按 step[i] - step[i-1]，第 0 步为 null
    expect(items.find((it) => it.stepIndex === 0)!.deltaFromPrevStep).toBeNull();
    const s1 = items.find((it) => it.stepIndex === 1)!;
    const s0 = items.find((it) => it.stepIndex === 0)!;
    expect(s1.deltaFromPrevStep!.food).toBe(s1.stepVillagers.food - s0.stepVillagers.food);

    // 五定位里程碑与叙述
    const ms = resolveMilestones({
      timeline: tl,
      targetAge: 3,
      effectiveEndSec: endSec,
      firstCombatUnitAt: 1178.4,
      lastCombatUnitAt: 1478.4,
      hasMilitaryLine: true,
    });
    expect(ms.map((m) => m.id)).toEqual(['click_age', 'reach_age', 'first_unit', 'last_unit', 'end']);
    expect(ms[2]!.atSec).toBe(1178.4);
    expect(ms[3]!.atSec).toBe(1478.4);

    const endNarr = describeDeltaNarrative({
      orderedSteps: items,
      activeStep: step46,
      timeline: tl,
      currentSec: 1500,
      effectiveEndSec: 1500,
      firstCombatUnitAt: 1178.4,
      lastCombatUnitAt: 1478.4,
    });
    expect(endNarr.atEnd).toBe(true);
    expect(endNarr.nextEvent).toBeNull();
  });

  it('isConfirmable 覆盖全部 4 处时代到达占位行且保留黑暗时代真实推鹿与封建纯经济', () => {
    const placeholders: BuildStep[] = [
      { vils: 20, phase: 'feudal', note: '到达封建时代', actions: [{ type: 'lure', target: 'deer' }] },
      { vils: 28, phase: 'castle', note: '到达城堡时代', actions: [{ type: 'lure', target: 'deer' }] },
      { vils: 36, phase: 'imperial', note: '到达帝王时代', actions: [{ type: 'lure', target: 'deer' }] },
    ];
    for (const st of placeholders) {
      expect(isPlaceholderArrivalStep(st)).toBe(true);
      expect(isStepConfirmable(st)).toBe(false);
    }

    // 黑暗时代真实推鹿（count > 0，无 phase）仍为可确认步骤
    const realDeer: BuildStep = { vils: 10, note: '斥候推 3 鹿', actions: [{ type: 'lure', target: 'deer', count: 3 }] };
    expect(isPlaceholderArrivalStep(realDeer)).toBe(false);
    expect(isStepConfirmable(realDeer)).toBe(true);

    // 封建纯经济（age=2, bld=101:1, tech=14,202, hz=25）全部步骤均应为可确认
    const feudalEco = planCustomBuild(plannerCtx, {
      civ: 'Franks',
      targetAge: 2,
      milestoneBuildings: [{ buildingId: 101, count: 1 }],
      techs: { ecoTechs: [14, 202] },
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      horizonSec: 1500,
    });
    expect(feudalEco.status).toBe('feasible');
    const items = buildOrderedStepItems(feudalEco.order!, feudalEco.timeline!, 2);
    expect(items.length).toBe(21);
    expect(items.every((it) => it.isConfirmable)).toBe(true);
  });

  it('只读协作桥接：setActiveTab 暂停预览不改 t/step，subscribe 与 onInteractionEvent 准确转发', () => {
    let tab: SandboxReadingTab = 'animation';
    let pausedCount = 0;
    let currentSnap: SandboxReadingSnapshot = {
      plan: {
        resultGeneration: 3,
        configKey: 'franks-test',
        hasOverrides: false,
        isFeasible: true,
        isStale: false,
        effectiveEndSec: 1500,
        effectiveEndTenth: 15000,
      },
      currentTenth: 11483,
      currentSec: 1148.3,
      hoverTenth: null,
      playback: 'playing',
      rate: 4,
      activeTab: 'animation',
      selectedStepIndex: 41,
      filter: 'all',
      autoFollow: true,
    };

    const managed = createSandboxReadingBridge({
      getSnapshot: () => currentSnap,
      getOrderedSteps: () => [],
      pausePreview: () => {
        pausedCount += 1;
        currentSnap = { ...currentSnap, playback: 'paused' };
      },
      setActiveTab: (nextTab) => {
        pausedCount += 1;
        tab = nextTab;
        currentSnap = { ...currentSnap, playback: 'paused', activeTab: nextTab };
      },
      revealStepRowWithoutSelecting: () => {},
    });

    const seenSnaps: SandboxReadingSnapshot[] = [];
    const seenEvents: string[] = [];
    const unsubSnap = managed.bridge.subscribe((s) => seenSnaps.push(s));
    const unsubEv = managed.bridge.onInteractionEvent((e) => seenEvents.push(e.type));

    managed.bridge.setActiveTab('steps');
    expect(tab).toBe('steps');
    expect(pausedCount).toBe(1);
    expect(managed.bridge.getSnapshot().currentTenth).toBe(11483);
    expect(managed.bridge.getSnapshot().selectedStepIndex).toBe(41);
    expect(managed.bridge.getSnapshot().activeTab).toBe('steps');

    managed.notifySnapshot(currentSnap);
    managed.emitInteraction({ type: 'preview_play' });
    managed.emitInteraction({ type: 'plan_invalidated' });
    expect(seenSnaps).toHaveLength(1);
    expect(seenEvents).toEqual(['preview_play', 'plan_invalidated']);

    unsubSnap();
    unsubEv();
    managed.emitInteraction({ type: 'enter_edit' });
    expect(seenEvents).toHaveLength(2);
  });
});
