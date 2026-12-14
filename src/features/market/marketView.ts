import {
  MARKET_DATA,
  MARKET_LOT_LIMIT,
  MARKET_RESOURCES,
  marketHasGuilds,
  marketQuote,
  type MarketOrder,
  type MarketPlan,
  type MarketQuote,
  type MarketResult,
} from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';

export const marketNum = (value: number) => value.toLocaleString('zh-CN');
export const marketSigned = (value: number) => (value > 0 ? '+' : '') + marketNum(value);
export const directionName = (direction: MarketOrder['direction']) => (direction === 'buy' ? '买入' : '卖出');
export const planLetter = (index: number) => (index === 0 ? 'A' : 'B');
export const planKey = (index: number) => (index === 0 ? 'a' : 'b');

export function marketPlannedLots(plan: MarketPlan): number {
  return plan.orders.reduce((sum, order) => {
    const lots = Number(order.lots);
    return sum + (Number.isSafeInteger(lots) && lots > 0 ? lots : 0);
  }, 0);
}

export type MarketProgressStatus = '待修正' | '未添加交易' | '零成交' | '部分成交' | '全部成交';

export function marketProgressStatus(plan: MarketPlan, result: MarketResult): MarketProgressStatus {
  if (result.errors.length) return '待修正';
  if (!plan.orders.length) return '未添加交易';
  if (!result.trades.length && result.failure) return '零成交';
  if (result.failure) return '部分成交';
  return '全部成交';
}

export function marketFeeSource(plan: MarketPlan): string {
  if (MARKET_DATA.civFees[plan.civ]) return '文明加成';
  if (plan.unique && MARKET_DATA.uniqueFees[plan.civ]) return MARKET_DATA.uniqueFees[plan.civ]!.name;
  if (plan.guilds && marketHasGuilds(plan.civ)) return '行会';
  return '标准手续费';
}

export function marketUiError(message: string): string {
  const orderLots = message.match(/^第 (\d+) 项数量须/);
  if (orderLots) return `第 ${orderLots[1]} 单组数须为 1–10,000 的整数。`;
  const orderInvalid = message.match(/^第 (\d+) 项交易方向或资源无效/);
  if (orderInvalid) return `第 ${orderInvalid[1]} 单方向或资源无效。`;
  if (message.includes('初始库存须')) return '填 0–10 亿的整数。';
  if (message.includes('手续费前基价须')) return '填 20–9,999 的整数。';
  if (message.startsWith('每个方案合计最多')) return '合计超过 10,000 组，请减少组数。';
  if (message.startsWith('最多 20 项操作')) return '每案最多 20 单。';
  return message;
}

export function marketTotalOverflowIndex(plan: MarketPlan): number | null {
  let total = 0;
  for (const [index, order] of plan.orders.entries()) {
    const lots = Number(order.lots);
    if (!Number.isSafeInteger(lots) || lots < 1) continue;
    total += lots;
    if (total > MARKET_LOT_LIMIT) return index;
  }
  return null;
}

export function marketErrorTargetId(message: string, planIndex: number, plan: MarketPlan): string {
  const key = planKey(planIndex);
  const orderLots = message.match(/^第 (\d+) 项数量须/);
  if (orderLots) return `market-order-${key}-${orderLots[1]}-lots`;
  const orderInvalid = message.match(/^第 (\d+) 项交易方向或资源无效/);
  if (orderInvalid) return `market-order-${key}-${orderInvalid[1]}-direction`;
  if (message.includes('初始库存须')) {
    const resource = message.match(/^(食物|木材|黄金|石料)初始库存须/)?.[1];
    const code =
      Object.entries(RES_ZH)
        .find(([, zh]) => zh === resource)?.[0]
        ?.toLowerCase() ?? 'food';
    return `market-stock-${key}-${code}`;
  }
  if (message.includes('手续费前基价须')) {
    const resource = message.match(/^(食物|木材|石料)手续费前基价须/)?.[1];
    const code =
      Object.entries(RES_ZH)
        .find(([, zh]) => zh === resource)?.[0]
        ?.toLowerCase() ?? 'food';
    return `market-base-${key}-${code}`;
  }
  if (message.startsWith('每个方案合计最多')) {
    const overflow = marketTotalOverflowIndex(plan);
    if (overflow !== null) return `market-order-${key}-${overflow + 1}-lots`;
  }
  if (message.includes('行会')) return `market-guilds-${key}`;
  if (message.includes('特色科技')) return `market-unique-${key}`;
  return `market-civ-${key}`;
}

export function marketFirstErrorId(errors: readonly string[], planIndex: number, plan: MarketPlan): string {
  return marketErrorTargetId(errors[0] ?? '', planIndex, plan);
}

function basePricesAtFailure(plan: MarketPlan, result: MarketResult): Record<(typeof MARKET_RESOURCES)[number], number> {
  const base = Object.fromEntries(MARKET_RESOURCES.map((resource) => [resource, Number(plan.base[resource])])) as Record<
    (typeof MARKET_RESOURCES)[number],
    number
  >;
  for (const trade of result.trades) {
    if (trade.order === result.failure?.order && trade.lot >= result.failure.lot) break;
    base[trade.resource] = trade.next.base;
  }
  return base;
}

export interface MarketFailureView {
  order: number;
  lot: number;
  direction: MarketOrder['direction'];
  resource: (typeof MARKET_RESOURCES)[number];
  missingResource: keyof typeof RES_ZH;
  needed: number;
  available: number;
  difference: number;
  quote: MarketQuote;
  reason: '黄金不足' | '库存不足';
}

export function marketFailureView(plan: MarketPlan, result: MarketResult): MarketFailureView | null {
  if (!result.failure) return null;
  const order = plan.orders[result.failure.order - 1];
  if (!order) return null;
  const base = basePricesAtFailure(plan, result);
  return {
    order: result.failure.order,
    lot: result.failure.lot,
    direction: order.direction,
    resource: order.resource,
    missingResource: result.failure.resource,
    needed: result.failure.needed,
    available: result.failure.available,
    difference: result.failure.needed - result.failure.available,
    quote: marketQuote(base[order.resource], result.fee),
    reason: order.direction === 'buy' ? '黄金不足' : '库存不足',
  };
}

export interface MarketCompletionPreview {
  direction: MarketOrder['direction'];
  resource: (typeof MARKET_RESOURCES)[number];
  quote: MarketQuote;
  available: number;
  feasible: boolean;
  feasibility: '可买入' | '可卖出' | '黄金不足' | '库存不足';
}

export function marketCompletionPreview(plan: MarketPlan, result: MarketResult): MarketCompletionPreview | null {
  const last = plan.orders.at(-1);
  if (!last || result.failure || result.errors.length) return null;
  const quote = result.quotes[last.resource];
  const cost = last.direction === 'buy' ? quote.buy : MARKET_DATA.engine.lot;
  const available = last.direction === 'buy' ? result.stock.Gold : result.stock[last.resource];
  const feasible = available >= cost;
  return {
    direction: last.direction,
    resource: last.resource,
    quote,
    available,
    feasible,
    feasibility: feasible ? (last.direction === 'buy' ? '可买入' : '可卖出') : last.direction === 'buy' ? '黄金不足' : '库存不足',
  };
}

export function marketHasSevenDigitStock(plan: MarketPlan): boolean {
  return Object.values(plan.stock).some((value) => /^\d{7,}$/.test(value));
}
