import { describe, expect, it } from 'vitest';
import {
  UNIT_BATCH_MAX,
  UNIT_BATCH_MIN,
  UNIT_BATCH_PRESETS,
  canPreviewUnitBatch,
  clampUnitBatchCount,
  computeUnitBatchPreview,
  totalCostAmount,
} from '../../src/domain/unitBatchPreview';

describe('#1779 单位详情受限单源快速倍乘纯函数', () => {
  it('预设与边界常量符合 UX 定稿（1-200，预设 1/5/10/20）', () => {
    expect(UNIT_BATCH_MIN).toBe(1);
    expect(UNIT_BATCH_MAX).toBe(200);
    expect(UNIT_BATCH_PRESETS).toEqual([1, 5, 10, 20]);
  });

  it('不可训练文明、子形态与零造价单位自动隐藏倍乘预览', () => {
    expect(canPreviewUnitBatch({ isAlternateForm: false, cannotTrainForCiv: false, effectiveCost: { Wood: 35, Gold: 40 } })).toBe(true);
    expect(canPreviewUnitBatch({ isAlternateForm: true, cannotTrainForCiv: false, effectiveCost: { Wood: 35, Gold: 40 } })).toBe(false);
    expect(canPreviewUnitBatch({ isAlternateForm: false, cannotTrainForCiv: true, effectiveCost: { Food: 60, Gold: 75 } })).toBe(false);
    expect(canPreviewUnitBatch({ isAlternateForm: false, cannotTrainForCiv: false, effectiveCost: {} })).toBe(false);
    expect(totalCostAmount({ Food: 0, Wood: 35, Gold: 40 })).toBe(75);
  });

  it('数量钳位处理负数、小数、NaN 与超界', () => {
    expect(clampUnitBatchCount(0)).toBe(1);
    expect(clampUnitBatchCount(-5)).toBe(1);
    expect(clampUnitBatchCount('abc')).toBe(1);
    expect(clampUnitBatchCount(10.9)).toBe(10);
    expect(clampUnitBatchCount(201)).toBe(200);
    expect(clampUnitBatchCount('200')).toBe(200);
  });

  it('常规单位严格按单源造价与单建筑训练时长线性倍乘', () => {
    const res = computeUnitBatchPreview({ Wood: 35, Gold: 40 }, 18, 10);
    expect(res).toEqual({
      count: 10,
      trainCount: 1,
      totalUnits: 10,
      isPair: false,
      totalCost: { Wood: 350, Gold: 400 },
      totalSeconds: 180,
    });
  });

  it('成对训练单位按批次数计算并给出总单位数，不误拆单只', () => {
    const res = computeUnitBatchPreview({ Wood: 40, Gold: 45 }, 18, 5, { trainCount: 2 });
    expect(res).toEqual({
      count: 5,
      trainCount: 2,
      totalUnits: 10,
      isPair: true,
      totalCost: { Wood: 200, Gold: 225 },
      totalSeconds: 90,
    });
  });
});
