/**
 * issue 2017：加权性价比配兵纯领域模块（weightedCost.ts）单测。
 */
import { describe, expect, it } from 'vitest';
import {
  fit2dWeightedBudget,
  formatWeighted,
  WEIGHTED_COST_FACTORS,
  weightedBudgetSide,
  weightedCost,
  weightedTradeRatio,
} from '../../src/domain/weightedCost';

describe('issue 2017 weightedCost 加权性价比配兵', () => {
  it('使用固定权重（食 1.0 / 木 0.9 / 金 1.1 / 石 1.0）并在内部保留 2 位小数以兼容 .5 折后价', () => {
    expect(WEIGHTED_COST_FACTORS).toEqual({ Food: 1, Wood: 0.9, Gold: 1.1, Stone: 1 });
    // 法兰克游侠：60 食 75 金 -> 60 + 82.5 = 142.5
    expect(weightedCost({ Food: 60, Gold: 75 })).toBe(142.5);
    // 常规长戟兵：35 食 25 木 -> 35 + 22.5 = 57.5
    expect(weightedCost({ Food: 35, Wood: 25 })).toBe(57.5);
    // 拜占庭长戟兵（75% 折后 26 食 19 木）：26 + 17.1 = 43.1
    expect(weightedCost({ Food: 26, Wood: 19 })).toBe(43.1);
    // .5 折后价 × 0.9 / 1.1 产生 .05 步进绝不截断
    expect(weightedCost({ Food: 20, Wood: 12.5 })).toBe(31.25);
    expect(weightedCost({ Wood: 10.5, Gold: 10.5 })).toBe(21);
    expect(weightedCost({ Gold: 22.5 })).toBe(24.75);
    expect(weightedCost({ Stone: 100 })).toBe(100);
    expect(weightedCost({})).toBe(0);
  });

  it('formatWeighted 去掉多余尾零并最多保留 2 位小数', () => {
    expect(formatWeighted(3000)).toBe('3000');
    expect(formatWeighted(142.5)).toBe('142.5');
    expect(formatWeighted(43.1)).toBe('43.1');
    expect(formatWeighted(31.25)).toBe('31.25');
    expect(formatWeighted(Number.NaN)).toBe('0');
  });

  it('weightedBudgetSide 正确折算常规单位、成对训练单位、预算不足与零造价边界', () => {
    const pal = weightedBudgetSide({ Food: 60, Gold: 75 }, 1, 3000);
    expect(pal).toMatchObject({ unitWeighted: 142.5, unitRaw: 135, batches: 21, count: 21, weightedSpent: 2992.5, rawSpent: 2835, underOne: false, zeroCost: false });

    const byzHalb = weightedBudgetSide({ Food: 26, Wood: 19 }, 1, 3000);
    expect(byzHalb).toMatchObject({ unitWeighted: 43.1, unitRaw: 45, batches: 69, count: 69, underOne: false });

    // 成对训练单位（每对 2 只，70 木 40 金 -> 63 + 44 = 107）
    const pair = weightedBudgetSide({ Wood: 70, Gold: 40 }, 2, 1070);
    expect(pair).toMatchObject({ unitWeighted: 107, trainCount: 2, batches: 10, count: 20, weightedSpent: 1070, rawSpent: 1100, underOne: false });

    // 不足 1 批
    expect(weightedBudgetSide({ Food: 60, Gold: 75 }, 1, 100)).toMatchObject({ batches: 0, count: 0, underOne: true, zeroCost: false });

    // 零造价防除零
    expect(weightedBudgetSide({}, 1, 3000)).toMatchObject({ batches: null, count: null, underOne: true, zeroCost: true });
  });

  it('fit2dWeightedBudget 精确计算一键降至 2D 上限（含拜占庭长戟 2586、常规长戟 3450、成对单位与上下限钳位）', () => {
    // 拜占庭长戟 43.1 vs 游侠 142.5 -> 2586（60 vs 18）
    const fitByz = fit2dWeightedBudget({ Food: 26, Wood: 19 }, 1, { Food: 60, Gold: 75 }, 1, 60);
    expect(fitByz).toBe(2586);
    expect(weightedBudgetSide({ Food: 26, Wood: 19 }, 1, fitByz).count).toBe(60);
    expect(weightedBudgetSide({ Food: 60, Gold: 75 }, 1, fitByz).count).toBe(18);

    // 常规长戟 57.5 vs 游侠 142.5 -> 3450（60 vs 24）
    const fitStd = fit2dWeightedBudget({ Food: 35, Wood: 25 }, 1, { Food: 60, Gold: 75 }, 1, 60);
    expect(fitStd).toBe(3450);
    expect(weightedBudgetSide({ Food: 35, Wood: 25 }, 1, fitStd).count).toBe(60);
    expect(weightedBudgetSide({ Food: 60, Gold: 75 }, 1, fitStd).count).toBe(24);

    // 成对单位（tc=2，最多 30 批 = 60 只）
    const fitPair = fit2dWeightedBudget({ Wood: 70, Gold: 40 }, 2, { Food: 60, Gold: 75 }, 1, 60);
    expect(fitPair).toBe(3210);
    expect(weightedBudgetSide({ Wood: 70, Gold: 40 }, 2, fitPair).count).toBe(60);

    // 零成本回落 100、极贵单位钳位 100000
    expect(fit2dWeightedBudget({}, 1, {}, 1, 60)).toBe(100);
    expect(fit2dWeightedBudget({ Gold: 5000 }, 1, { Gold: 5000 }, 1, 60)).toBe(100000);

    // issue 2044：默认参数跟随 SIM2D_MAX_PER_SIDE = 120
    const fitByz120 = fit2dWeightedBudget({ Food: 26, Wood: 19 }, 1, { Food: 60, Gold: 75 }, 1);
    expect(fitByz120).toBe(5172);
    expect(weightedBudgetSide({ Food: 26, Wood: 19 }, 1, fitByz120).count).toBe(120);
    expect(weightedBudgetSide({ Food: 60, Gold: 75 }, 1, fitByz120).count).toBe(36);

    const fitStd120 = fit2dWeightedBudget({ Food: 35, Wood: 25 }, 1, { Food: 60, Gold: 75 }, 1);
    expect(fitStd120).toBe(6900);
    expect(weightedBudgetSide({ Food: 35, Wood: 25 }, 1, fitStd120).count).toBe(120);
    expect(weightedBudgetSide({ Food: 60, Gold: 75 }, 1, fitStd120).count).toBe(48);

    // 成对单位（tc=2，60 对 = 120 只，无奇偶余数）
    const fitPair120 = fit2dWeightedBudget({ Wood: 70, Gold: 40 }, 2, { Food: 60, Gold: 75 }, 1);
    expect(fitPair120).toBe(6420);
    expect(weightedBudgetSide({ Wood: 70, Gold: 40 }, 2, fitPair120).count).toBe(120);
  });

  it('weightedTradeRatio 输出加权与原始 1:1:1 双口径交换比，并正确处理单侧零阵亡', () => {
    const r = weightedTradeRatio({ Food: 600, Gold: 750 }, { Food: 350, Wood: 250 });
    expect(r.aWeighted).toBe(1425);
    expect(r.bWeighted).toBe(575);
    expect(r.aRaw).toBe(1350);
    expect(r.bRaw).toBe(600);
    expect(r.weightedRatio).toBeCloseTo(575 / 1425, 6);
    expect(r.rawRatio).toBeCloseTo(600 / 1350, 6);

    expect(weightedTradeRatio({}, { Food: 100 })).toMatchObject({ aWeighted: 0, bWeighted: 100, weightedRatio: null, rawRatio: null });
    expect(weightedTradeRatio({}, {})).toMatchObject({ aWeighted: 0, bWeighted: 0, weightedRatio: null, rawRatio: null });
  });
});
