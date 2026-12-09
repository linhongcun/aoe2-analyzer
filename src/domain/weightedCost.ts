/**
 * issue 2017：单位 PK 加权资源性价比配兵纯领域模块（零 React/UI/CORE 依赖）。
 * 权重：食物 ×1.0、木材 ×0.9、黄金 ×1.1、石料 ×1.0；内部保留 2 位小数消除浮点误差并兼容 .5 折后价。
 */
import { costSum } from './duel';
import { SIM2D_MAX_PER_SIDE } from './sim2d/types';
import type { Cost } from './types';

export const WEIGHTED_COST_FACTORS = {
  Food: 1.0,
  Wood: 0.9,
  Gold: 1.1,
  Stone: 1.0,
} as const;

export const WEIGHTED_BUDGET_MIN = 100;
export const WEIGHTED_BUDGET_MAX = 100000;
export const WEIGHTED_BUDGET_PRESETS = [1500, 3000] as const;

const EPS = 1e-9;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** 计算单次训练或战损资源的加权成本（食 ×1.0 + 木 ×0.9 + 金 ×1.1 + 石 ×1.0），内部 round2 精确到 0.01。 */
export function weightedCost(cost: Cost): number {
  const f = typeof cost.Food === 'number' && Number.isFinite(cost.Food) ? cost.Food : 0;
  const w = typeof cost.Wood === 'number' && Number.isFinite(cost.Wood) ? cost.Wood : 0;
  const g = typeof cost.Gold === 'number' && Number.isFinite(cost.Gold) ? cost.Gold : 0;
  const s = typeof cost.Stone === 'number' && Number.isFinite(cost.Stone) ? cost.Stone : 0;
  return round2(
    f * WEIGHTED_COST_FACTORS.Food +
      w * WEIGHTED_COST_FACTORS.Wood +
      g * WEIGHTED_COST_FACTORS.Gold +
      s * WEIGHTED_COST_FACTORS.Stone,
  );
}

/** 展示层格式化加权数值：去掉多余尾零，最多保留 2 位有效小数。 */
export function formatWeighted(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const r = round2(v);
  if (Math.abs(r - Math.round(r)) <= EPS) return String(Math.round(r));
  const s = r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

export interface WeightedBudgetSideResult {
  readonly unitWeighted: number;
  readonly unitRaw: number;
  readonly trainCount: number;
  readonly batches: number | null;
  readonly count: number | null;
  readonly weightedSpent: number;
  readonly rawSpent: number;
  readonly underOne: boolean;
  readonly zeroCost: boolean;
}

/** 按加权预算计算单侧派出数量与投入（兼容成对训练单位与零造价边界）。 */
export function weightedBudgetSide(cost: Cost, trainCount: number, budget: number): WeightedBudgetSideResult {
  const tc = Number.isInteger(trainCount) && trainCount > 1 ? trainCount : 1;
  const unitWeighted = weightedCost(cost);
  const unitRaw = costSum(cost);
  if (!Number.isFinite(unitWeighted) || unitWeighted <= 0 || !Number.isFinite(unitRaw) || unitRaw <= 0) {
    return {
      unitWeighted: 0,
      unitRaw: 0,
      trainCount: tc,
      batches: null,
      count: null,
      weightedSpent: 0,
      rawSpent: 0,
      underOne: true,
      zeroCost: true,
    };
  }
  const safeBudget = Number.isFinite(budget) && budget > 0 ? budget : 0;
  const batches = Math.floor((safeBudget + EPS) / unitWeighted);
  const count = batches * tc;
  return {
    unitWeighted,
    unitRaw,
    trainCount: tc,
    batches,
    count,
    weightedSpent: round2(batches * unitWeighted),
    rawSpent: round2(batches * unitRaw),
    underOne: count < 1,
    zeroCost: false,
  };
}

/**
 * 计算令双方派出人数同时 <= maxPerSide 的最大整数加权预算（一键降至 2D 上限 / 2D 满编上限）。
 * 钳位于 [100, 100000]。
 */
export function fit2dWeightedBudget(
  costA: Cost,
  tcA: number,
  costB: Cost,
  tcB: number,
  maxPerSide = SIM2D_MAX_PER_SIDE,
): number {
  const cap = Math.max(1, Math.floor(maxPerSide));
  const sides = [
    { tc: Number.isInteger(tcA) && tcA > 1 ? tcA : 1, w: weightedCost(costA) },
    { tc: Number.isInteger(tcB) && tcB > 1 ? tcB : 1, w: weightedCost(costB) },
  ].map((s) => ({
    ...s,
    bMax: Math.floor(cap / s.tc),
  }));

  const fullBudgets: number[] = [];
  for (const s of sides) {
    if (s.w > 0 && s.bMax >= 1) {
      // s.w 已 round2，先放大 100 倍取整再除以 100 消除二进制浮点噪声
      const exactProduct = Math.round(s.bMax * s.w * 100) / 100;
      fullBudgets.push(Math.ceil(exactProduct));
    }
  }
  if (!fullBudgets.length) return WEIGHTED_BUDGET_MIN;

  let bStar = Math.min(...fullBudgets);
  // 二次校验：若向上取整导致任一合法侧批数超过 bMax，则减 1 收紧
  while (
    bStar > WEIGHTED_BUDGET_MIN &&
    sides.some((s) => s.w > 0 && s.bMax >= 1 && Math.floor((bStar + EPS) / s.w) > s.bMax)
  ) {
    bStar -= 1;
  }
  return Math.max(WEIGHTED_BUDGET_MIN, Math.min(WEIGHTED_BUDGET_MAX, bStar));
}

export interface WeightedTradeRatioResult {
  readonly aWeighted: number;
  readonly bWeighted: number;
  readonly aRaw: number;
  readonly bRaw: number;
  /** B 损 / A 损（仅双方加权损均 > 0 时存在） */
  readonly weightedRatio: number | null;
  /** B 原损 / A 原损（仅双方原始损均 > 0 时存在） */
  readonly rawRatio: number | null;
}

/** 计算加权与原始 1:1:1 双口径战损交换比。 */
export function weightedTradeRatio(lostCostA: Cost, lostCostB: Cost): WeightedTradeRatioResult {
  const aWeighted = weightedCost(lostCostA);
  const bWeighted = weightedCost(lostCostB);
  const aRaw = round2(costSum(lostCostA));
  const bRaw = round2(costSum(lostCostB));
  return {
    aWeighted,
    bWeighted,
    aRaw,
    bRaw,
    weightedRatio: aWeighted > 0 && bWeighted > 0 ? bWeighted / aWeighted : null,
    rawRatio: aRaw > 0 && bRaw > 0 ? bRaw / aRaw : null,
  };
}
