/** Issue 2341 生长 diff 与展示端待建去重：严格向前、分工/存活分离、状态优先级、倒退静默与重叠逐栋消耗。 */
import { describe, expect, it } from 'vitest';
import type { BuildSimObservationTrace } from '../../src/domain/buildSimObservationTypes';
import { resolveBaseStateAt } from '../../src/domain/sandboxRollingLedger';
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

const villagers = { food: 0, wood: 0, gold: 0, stone: 0, build: 0, harassed: 0, idle: 0 };
function frame(overrides: Partial<SandboxGrowthFrame>): SandboxGrowthFrame {
  return {
    resultGeneration: 1,
    atTenth: 100,
    villagers,
    aliveVillagers: 20,
    buildings: [],
    units: [],
    recentEvents: [],
    ...overrides,
  };
}

describe('compareSandboxGrowthFrames #2341', () => {
  it('初载、同刻、倒退与换代均不产生反馈', () => {
    const next = frame({ atTenth: 101, aliveVillagers: 21, villagers: { ...villagers, food: 1 } });
    expect(hasSandboxGrowthFeedback(compareSandboxGrowthFrames(null, next))).toBe(false);
    expect(hasSandboxGrowthFeedback(compareSandboxGrowthFrames(frame({ atTenth: 101 }), next))).toBe(false);
    expect(hasSandboxGrowthFeedback(compareSandboxGrowthFrames(frame({ atTenth: 102 }), next))).toBe(false);
    expect(hasSandboxGrowthFeedback(compareSandboxGrowthFrames(frame({ atTenth: 100, resultGeneration: 2 }), next))).toBe(false);
  });

  it('总村民增量与四资源转岗分开计算', () => {
    const diff = compareSandboxGrowthFrames(
      frame({ atTenth: 100, aliveVillagers: 20, villagers: { ...villagers, food: 10, wood: 8 } }),
      frame({ atTenth: 102, aliveVillagers: 21, villagers: { ...villagers, food: 12, wood: 7 } }),
    );
    expect(diff.forward).toBe(true);
    expect(diff.atTenth).toBe(102);
    expect(diff.aliveVillagersDelta).toBe(1);
    expect(diff.villagers.food).toBe(2);
    expect(diff.villagers.wood).toBe(-1);
    expect(diff.villagers.gold).toBe(0);
  });

  it('建筑状态迁移优先汇报建成/开工/待建，单位优先成军/在训/排队', () => {
    const diff = compareSandboxGrowthFrames(
      frame({
        atTenth: 100,
        buildings: [
          { buildingId: 109, pending: 1, building: 0, done: 0, builders: 0 },
          { buildingId: 101, pending: 0, building: 1, done: 0, builders: 1 },
        ],
        units: [
          { unitId: 83, queued: 1, training: 1, done: 0, fightableDone: 0 },
          { unitId: 38, queued: 0, training: 1, done: 0, fightableDone: 0 },
        ],
      }),
      frame({
        atTenth: 110,
        buildings: [
          { buildingId: 109, pending: 0, building: 1, done: 0, builders: 1 },
          { buildingId: 101, pending: 0, building: 0, done: 1, builders: 0 },
        ],
        units: [
          { unitId: 83, queued: 0, training: 2, done: 0, fightableDone: 0 },
          { unitId: 38, queued: 0, training: 0, done: 1, fightableDone: 1 },
        ],
      }),
    );
    expect(diff.buildings).toEqual([
      { entityKind: 'building', entityId: 101, phase: 'done', delta: 1 },
      { entityKind: 'building', entityId: 109, phase: 'building', delta: 1 },
    ]);
    expect(diff.units).toEqual([
      { entityKind: 'unit', entityId: 38, phase: 'done', delta: 1 },
      { entityKind: 'unit', entityId: 83, phase: 'training', delta: 1 },
    ]);
  });

  it('只有严格向前窗口内新出现的关键结算计入新胶囊，旧窗口事件不重复动效', () => {
    const diff = compareSandboxGrowthFrames(
      frame({ atTenth: 100, recentEvents: [{ seq: 7, atSec: 10 }] }),
      frame({
        atTenth: 110,
        aliveVillagers: 21,
        villagers: { ...villagers, food: 1 },
        recentEvents: [
          { seq: 7, atSec: 10 },
          { seq: 8, atSec: 10.1 },
          { seq: 9, atSec: 11 },
        ],
      }),
    );
    expect(diff.newEventSeqs).toEqual([8, 9]);
    expect(hasSandboxGrowthFeedback(diff)).toBe(true);
  });

  it('大步跨越显净变化，纯减少也保留负向反馈', () => {
    const diff = compareSandboxGrowthFrames(
      frame({ atTenth: 100, units: [{ unitId: 83, queued: 2, training: 1, done: 0, fightableDone: 0 }] }),
      frame({ atTenth: 140, units: [{ unitId: 83, queued: 0, training: 0, done: 3, fightableDone: 3 }] }),
    );
    expect(diff.units).toEqual([{ entityKind: 'unit', entityId: 83, phase: 'done', delta: 3 }]);

    const reduction = compareSandboxGrowthFrames(
      frame({ atTenth: 100, buildings: [{ buildingId: 50, pending: 2, building: 0, done: 0, builders: 0 }] }),
      frame({ atTenth: 110, buildings: [{ buildingId: 50, pending: 1, building: 0, done: 0, builders: 0 }] }),
    );
    expect(reduction.buildings).toEqual([{ entityKind: 'building', entityId: 50, phase: 'pending', delta: -1 }]);
  });

  it('相邻实体反馈按键合并、独立到期且同键替换不重排他项', () => {
    const buildingDiff = compareSandboxGrowthFrames(
      frame({ atTenth: 100, buildings: [{ buildingId: 104, pending: 0, building: 1, done: 0, builders: 1 }] }),
      frame({ atTenth: 110, buildings: [{ buildingId: 104, pending: 0, building: 0, done: 1, builders: 0 }] }),
    );
    const unitDiff = compareSandboxGrowthFrames(
      frame({ atTenth: 110 }),
      frame({ atTenth: 111, units: [{ unitId: 125, queued: 0, training: 1, done: 0, fightableDone: 0 }] }),
    );
    const first = mergeSandboxGrowthItems([], buildingDiff, 1000, 1150);
    const mergedItems = mergeSandboxGrowthItems(first, unitDiff, 1014, 1150);
    const merged = composeSandboxGrowthDiff(mergedItems);

    expect(merged.buildings).toEqual([{ entityKind: 'building', entityId: 104, phase: 'done', delta: 1 }]);
    expect(merged.units).toEqual([{ entityKind: 'unit', entityId: 125, phase: 'training', delta: 1 }]);
    expect(growthActivationTenth(merged, sandboxGrowthKeys.building(104))).toBe(110);
    expect(growthActivationTenth(merged, sandboxGrowthKeys.unit(125))).toBe(111);

    const afterFirstExpiry = composeSandboxGrowthDiff(pruneSandboxGrowthItems(mergedItems, 2150));
    expect(afterFirstExpiry.buildings).toEqual([]);
    expect(afterFirstExpiry.units).toEqual([{ entityKind: 'unit', entityId: 125, phase: 'training', delta: 1 }]);

    const replacementDiff = compareSandboxGrowthFrames(
      frame({ atTenth: 111, units: [{ unitId: 125, queued: 0, training: 1, done: 0, fightableDone: 0 }] }),
      frame({ atTenth: 112, units: [{ unitId: 125, queued: 0, training: 0, done: 1, fightableDone: 1 }] }),
    );
    const replaced = composeSandboxGrowthDiff(mergeSandboxGrowthItems(mergedItems, replacementDiff, 1020, 1150));
    expect(replaced.buildings).toHaveLength(1);
    expect(replaced.units).toEqual([{ entityKind: 'unit', entityId: 125, phase: 'done', delta: 1 }]);
    expect(growthActivationTenth(replaced, sandboxGrowthKeys.building(104))).toBe(110);
    expect(growthActivationTenth(replaced, sandboxGrowthKeys.unit(125))).toBe(112);
  });
});

describe('resolveBaseStateAt 展示端待建去重 #2341', () => {
  const emptyStock = { food: 0, wood: 0, gold: 0, stone: 0 };
  function obs(input: Pick<BuildSimObservationTrace, 'buildings' | 'stepActions'>): BuildSimObservationTrace {
    return {
      schemaVersion: 1,
      preSpendStock: emptyStock,
      stepPreStock: [],
      cashflowEvents: [],
      units: [],
      ledgerComplete: true,
      ...input,
    };
  }

  it('同一笔 step 待建在生命周期与步骤动作重叠时逐栋消耗，不重复计数', () => {
    const state = resolveBaseStateAt(
      obs({
        buildings: [
          { id: 1, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 },
          { id: 2, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 },
        ],
        stepActions: [
          {
            stepIndex: 4,
            actionIndex: 0,
            kind: 'build',
            entityKind: 'building',
            entityId: 109,
            count: 3,
            queuedAt: 100,
            paidAt: null,
            startedAt: null,
            doneAt: null,
            cost: emptyStock,
            cashflowSeqs: [],
          },
        ],
      }),
      null,
      null,
      110,
    );
    expect(state.buildings).toEqual([{ buildingId: 109, pending: 3, building: 0, done: 0, builders: 0 }]);
  });

  it('不同步骤或未排队动作不匹配，自动补房与余数原样保留', () => {
    const state = resolveBaseStateAt(
      obs({
        buildings: [
          { id: 1, buildingId: 109, stepIndex: 4, source: 'step', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 },
          { id: 2, buildingId: 109, stepIndex: null, source: 'auto_house', queuedAt: 100, paidAt: null, doneAt: null, builders: 1 },
        ],
        stepActions: [
          {
            stepIndex: 5,
            actionIndex: 0,
            kind: 'build',
            entityKind: 'building',
            entityId: 109,
            count: 2,
            queuedAt: 100,
            paidAt: null,
            startedAt: null,
            doneAt: null,
            cost: emptyStock,
            cashflowSeqs: [],
          },
        ],
      }),
      null,
      null,
      110,
    );
    expect(state.buildings).toEqual([{ buildingId: 109, pending: 4, building: 0, done: 0, builders: 0 }]);
  });
});
