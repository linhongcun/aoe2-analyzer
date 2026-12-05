/** 自定义开局规划器 3 期扩展类型：市场策略、封建过渡、第 4 时代直帝与里程碑（issue 1846）。 */
import type { MarketResource } from '../market';
import type { Stock } from '../buildSim';
import type { PopSnapshot } from './types';

export type MarketStrategy = 'none' | 'buy-stone-castle' | 'sell-stone-fast-castle' | 'custom';
export type MarketTradeTiming = 'feudal-market' | 'castle-research' | 'castle-arrival';

export interface CustomMarketOrder {
  timing: MarketTradeTiming;
  resource: MarketResource;
  direction: 'buy' | 'sell';
  /** 单笔手数 1..5 */
  lots: number;
}

export interface CustomMarketGoal {
  strategy: MarketStrategy;
  /** buy-stone-castle 可选 1..3，缺省按石料缺口自动推导 */
  buyStoneLots?: number;
  /** sell-stone-fast-castle 卖石手数 1..2（默认 2） */
  sellStoneLots?: number;
  /** sell-stone-fast-castle 买食手数 0..1（默认 0） */
  buyFoodLots?: number;
  /** custom 自定义手选批次：1..4 项，全方案合计 <= 10 手 */
  orders?: CustomMarketOrder[];
}

export interface NormalizedMarketGoal {
  strategy: MarketStrategy;
  buyStoneLots: number;
  sellStoneLots: number;
  buyFoodLots: number;
  orders: CustomMarketOrder[];
}

export interface FeudalTransitionGoal {
  unitId: number;
  buildingId: 12 | 87 | 101;
  buildingCount: 1 | 2;
  /** 新训数量 2..10（开局自带斥候单列，不冲抵该数量） */
  count: number;
}

export interface TransitionBatch {
  unitId: number;
  buildingId: number;
  queuedAt: number;
  startedAt: number | null;
  doneAt: number | null;
}

export interface FeudalTransitionMilestones {
  unitId: number;
  buildingId: number;
  plannedCount: number;
  completedCount: number;
  lastUnitQueuedAt: number | null;
  castleClickAt: number | null;
  castleClickPop: PopSnapshot | null;
  lastUnitDoneAt: number | null;
  castleReachAt: number | null;
  /** 末兵仍在训练队列中即点城堡（队列重叠） */
  overlapClick: boolean;
}

export interface FastImperialMilestones {
  imperialClick: { at: number; pop: PopSnapshot } | null;
  imperialReach: { at: number; pop: PopSnapshot } | null;
  chemistryRequired: boolean;
  chemistryFree: boolean;
  chemistryReadyAt: number | null;
  trainingReadyAt: number | null;
  firstUnitDoneAt: number | null;
}

export interface MarketTimelineSummary {
  enabled: boolean;
  strategy: MarketStrategy;
  plannedLots: number;
  executedLots: number;
  failedCount: number;
  fee: number | null;
  netDelta: Stock;
  marketCompletedAt: number | null;
  marketWaitSec: number;
}
