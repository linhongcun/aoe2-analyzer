// 开局必然等待豁免纯函数叶子：非标准开局、标准低食物（如中国）与标准满人口（如玛雅）。
import type { VillagerEvent } from '../buildSim';
import type { ResolvedOpeningState } from '../sandboxStartConfig';

export interface IdleMetric {
  from: number;
  to: number;
  cause: 'pop' | 'food' | 'other';
}

export interface AnomalyMetric {
  type: string;
  waitSec?: number;
  from: number;
  to: number;
}

interface OpeningExemptionInput {
  opening?: ResolvedOpeningState;
  idle: readonly IdleMetric[];
  anomalies: readonly AnomalyMetric[];
  tcResearchIntervals: readonly { from: number; to: number }[];
  villagerEvents?: readonly VillagerEvent[];
  firstPopReadyAt?: number | null;
  darkEnd: number;
  targetAt: number;
}

interface OpeningExemptionOutput {
  effectiveTcIdleTotal?: number;
  effectiveDarkMaxSingleTcIdleSec?: number;
  effectivePreTargetAgePopBlockSec?: number;
}

const EPS = 1e-9;

export function computeOpeningExemption(input: OpeningExemptionInput): OpeningExemptionOutput {
  const { opening: op, idle, anomalies, tcResearchIntervals, villagerEvents, firstPopReadyAt, darkEnd, targetAt } = input;
  if (!op) return {};

  const isNonStandardOpening = op.config.preset !== 'standard' || op.isCustomized;
  const isStandardLowFood = !isNonStandardOpening && op.stock.food < 50;
  const isStandardPopCapped = !isNonStandardOpening && op.popUsed >= op.popCap && !op.noHouses;

  if (isNonStandardOpening || isStandardLowFood) {
    const foodRampIdx = op.stock.food < 50 ? Math.max(0, 8 - op.villagers) : op.villagers < 3 ? Math.max(0, 7 - op.villagers) : -1;
    const rawFoodExemptUntil =
      foodRampIdx >= 0 && villagerEvents && villagerEvents.length > 0 ? villagerEvents[Math.min(villagerEvents.length - 1, foodRampIdx)]!.from : null;

    if (isStandardLowFood) {
      const foodExemptUntil = rawFoodExemptUntil !== null ? Math.min(rawFoodExemptUntil, 95) : null;
      const tcResearchInWindow =
        foodExemptUntil !== null ? tcResearchIntervals.reduce((s, iv) => s + Math.max(0, Math.min(iv.to, foodExemptUntil) - Math.max(0, iv.from)), 0) : 0;
      let remainingBudget = Math.max(0, 45 - tcResearchInWindow);
      let totalResidual = 0;
      let darkMaxResidual = 0;
      for (const seg of idle) {
        const dur = Math.max(0, seg.to - seg.from);
        let residual = dur;
        if (seg.cause === 'food' && foodExemptUntil !== null && remainingBudget > 0 && seg.from < foodExemptUntil) {
          const ov = Math.max(0, Math.min(seg.to, foodExemptUntil) - Math.max(0, seg.from));
          const deduct = Math.min(ov, remainingBudget);
          remainingBudget -= deduct;
          residual = Math.max(0, dur - deduct);
        }
        totalResidual += residual;
        if (seg.from < darkEnd && residual > darkMaxResidual) darkMaxResidual = residual;
      }
      // 标准低食物开局严守原始卡房时长，不返回有效卡房指标
      return { effectiveTcIdleTotal: totalResidual, effectiveDarkMaxSingleTcIdleSec: darkMaxResidual };
    }

    const foodExemptUntil = rawFoodExemptUntil;
    const postTcWood = op.townCenterCount === 0 ? Math.max(0, op.stock.wood - op.firstTcEffectiveCost.wood) : op.stock.wood;
    const popExemptUntil =
      (op.popUsed >= op.popCap || postTcWood < 25) && !op.noHouses && firstPopReadyAt !== null && firstPopReadyAt !== undefined ? firstPopReadyAt : null;
    const residualIdle = (seg: IdleMetric): number => {
      let lo = seg.from;
      if (seg.cause === 'food' && foodExemptUntil !== null && lo < foodExemptUntil) lo = Math.min(seg.to, foodExemptUntil);
      if (seg.cause === 'pop' && popExemptUntil !== null && lo < popExemptUntil) lo = Math.min(seg.to, popExemptUntil);
      return Math.max(0, seg.to - lo);
    };
    const effectiveTcIdleTotal = idle.reduce((s, x) => s + residualIdle(x), 0);
    const effectiveDarkMaxSingleTcIdleSec = idle.filter((x) => x.from < darkEnd).reduce((s, x) => Math.max(s, residualIdle(x)), 0);
    const effectivePreTargetAgePopBlockSec = anomalies
      .filter((a) => a.type === 'pop_block' && a.from < targetAt)
      .reduce((s, a) => {
        if (popExemptUntil !== null && a.from < popExemptUntil) {
          return s + Math.max(0, a.to - Math.min(a.to, popExemptUntil));
        }
        return s + Math.max(0, a.waitSec ?? a.to - a.from);
      }, 0);
    return { effectiveTcIdleTotal, effectiveDarkMaxSingleTcIdleSec, effectivePreTargetAgePopBlockSec };
  }

  if (isStandardPopCapped) {
    if (firstPopReadyAt === null || firstPopReadyAt === undefined) return {};
    const popExemptUntil = Math.min(firstPopReadyAt, 26);
    const tcResearchInPop = tcResearchIntervals.reduce((s, iv) => s + Math.max(0, Math.min(iv.to, popExemptUntil) - Math.max(0, iv.from)), 0);
    if (!(tcResearchInPop < Math.min(popExemptUntil, 25) - EPS)) return {};
    const initialBudget = Math.max(0, 26 - tcResearchInPop);
    let idleBudget = initialBudget;
    let totalResidual = 0;
    let darkMaxResidual = 0;
    for (const seg of idle) {
      const dur = Math.max(0, seg.to - seg.from);
      let residual = dur;
      if (seg.cause === 'pop' && idleBudget > 0 && seg.from < popExemptUntil) {
        const ov = Math.max(0, Math.min(seg.to, popExemptUntil) - Math.max(0, seg.from));
        const deduct = Math.min(ov, idleBudget);
        idleBudget -= deduct;
        residual = Math.max(0, dur - deduct);
      }
      totalResidual += residual;
      if (seg.from < darkEnd && residual > darkMaxResidual) darkMaxResidual = residual;
    }
    let popBudget = initialBudget;
    let popBlockResidual = 0;
    for (const a of anomalies) {
      if (a.type !== 'pop_block' || a.from >= targetAt) continue;
      const dur = Math.max(0, a.waitSec ?? a.to - a.from);
      let residual = dur;
      if (popBudget > 0 && a.from < popExemptUntil) {
        const ov = Math.min(dur, Math.max(0, Math.min(a.to, popExemptUntil) - Math.max(0, a.from)));
        const deduct = Math.min(ov, popBudget);
        popBudget -= deduct;
        residual = Math.max(0, dur - deduct);
      }
      popBlockResidual += residual;
    }
    return {
      effectiveTcIdleTotal: totalResidual,
      effectiveDarkMaxSingleTcIdleSec: darkMaxResidual,
      effectivePreTargetAgePopBlockSec: popBlockResidual,
    };
  }

  return {};
}
