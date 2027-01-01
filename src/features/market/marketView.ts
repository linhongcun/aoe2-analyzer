import {
  MARKET_DATA,
  MARKET_LOT_LIMIT,
  MARKET_RESOURCES,
  STOCK_RESOURCES,
  defaultMarketConfig,
  marketCivFee,
  marketHasGuilds,
  marketQuote,
  marketUniqueFee,
  type MarketOrder,
  type MarketConfig,
  type MarketPlan,
  type MarketQuote,
  type MarketResult,
  type StockResource,
} from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';

export const marketNum = (value: number) => value.toLocaleString('zh-CN');
export const marketSigned = (value: number) => (value > 0 ? '+' : '') + marketNum(value);
export const directionName = (direction: MarketOrder['direction']) => (direction === 'buy' ? '买入' : '卖出');
export const planLetter = (index: number) => (index === 0 ? 'A' : 'B');
export const planKey = (index: number) => (index === 0 ? 'a' : 'b');

export function areMarketPlansEqual(a: MarketPlan, b: MarketPlan): boolean {
  if (a.civ !== b.civ || a.guilds !== b.guilds || a.unique !== b.unique) return false;
  for (const resource of STOCK_RESOURCES) if (a.stock[resource] !== b.stock[resource]) return false;
  for (const resource of MARKET_RESOURCES) if (a.base[resource] !== b.base[resource]) return false;
  if (a.orders.length !== b.orders.length) return false;
  return a.orders.every((order, index) => {
    const other = b.orders[index];
    if (!other) return false;
    return order.direction === other.direction && order.resource === other.resource && order.lots === other.lots;
  });
}

export function isDefaultMarketConfig(config: MarketConfig): boolean {
  const defaults = defaultMarketConfig();
  return areMarketPlansEqual(config.plans[0], defaults.plans[0]) && areMarketPlansEqual(config.plans[1], defaults.plans[1]);
}

function summarizeOrdersBrief(orders: readonly MarketOrder[]): string {
  return orders
    .map((o) => `${o.direction === 'buy' ? '买' : '卖'} ${marketNum(Number(o.lots) * MARKET_DATA.engine.lot)} ${(RES_ZH[o.resource] ?? o.resource).slice(0, 1)}`)
    .join('、');
}

/** 仅当两案均有效且全部成交、除 guilds 外完全一致且余金有差时返回净省摘要（issue 2626）。 */
export function marketGuildsSavingSummary(plans: readonly MarketPlan[], results: readonly MarketResult[]): string | null {
  const [a, b] = plans;
  const [ra, rb] = results;
  if (!a || !b || !ra || !rb) return null;
  if (ra.errors.length || rb.errors.length || ra.failure || rb.failure) return null;
  if (a.guilds === b.guilds) return null;
  if (!areMarketPlansEqual({ ...a, guilds: false }, { ...b, guilds: false })) return null;
  const diff = rb.stock.Gold - ra.stock.Gold;
  if (diff === 0) return null;
  const winner = diff > 0 ? 'B' : 'A';
  const orderText = a.orders.length > 0 ? `同${summarizeOrdersBrief(a.orders)}，` : '';
  return `方案 ${winner} 净省 ${marketNum(Math.abs(diff))} 金 · ${orderText}不计研究开销。`;
}

export function shouldMergeMarketComparison(plans: readonly MarketPlan[], results: readonly MarketResult[]): boolean {
  const [planA, planB] = plans;
  const [resultA, resultB] = results;
  if (plans.length !== 2 || results.length !== 2 || !planA || !planB || !resultA || !resultB) return false;
  return areMarketPlansEqual(planA, planB) && resultA.errors.length === 0 && resultB.errors.length === 0;
}

export type MarketUndoAction =
  | { type: 'overwrite'; source: 0 | 1; target: 0 | 1 }
  | { type: 'reset' }
  | { type: 'merge-edit'; edited: 0 | 1 };

export interface MarketUndoSnapshot {
  action: MarketUndoAction;
  config: MarketConfig;
  active: 0 | 1;
  baseOpen: Record<0 | 1, boolean>;
  lastFields: Record<0 | 1, string>;
  expectedSearch: string;
  startKey: string;
}

export type MarketUndoFeedback =
  | {
      status: 'action';
      action: MarketUndoAction;
      snapshot: MarketUndoSnapshot;
      expectedSearch: string;
      startKey: string;
    }
  | {
      status: 'restored';
      action: MarketUndoAction;
      expectedSearch: string;
      startKey: string;
    };

export type MarketUndoEvent =
  { type: 'snapshot'; snapshot: MarketUndoSnapshot } | { type: 'undo'; expectedSearch: string } | { type: 'edit' } | { type: 'close' } | { type: 'external' };

export function createMarketUndoSnapshot({
  action,
  config,
  active,
  baseOpen,
  lastFields,
  expectedSearch,
  startKey,
}: Omit<MarketUndoSnapshot, 'config' | 'baseOpen' | 'lastFields'> & {
  config: MarketConfig;
  baseOpen: Record<0 | 1, boolean>;
  lastFields: Record<0 | 1, string>;
}): MarketUndoSnapshot {
  return {
    action,
    config: structuredClone(config),
    active,
    baseOpen: structuredClone(baseOpen),
    lastFields: structuredClone(lastFields),
    expectedSearch,
    startKey,
  };
}

export function marketUndoTransition(state: MarketUndoFeedback | null, event: MarketUndoEvent): MarketUndoFeedback | null {
  switch (event.type) {
    case 'snapshot':
      return {
        status: 'action',
        action: event.snapshot.action,
        snapshot: event.snapshot,
        expectedSearch: event.snapshot.expectedSearch,
        startKey: event.snapshot.startKey,
      };
    case 'undo':
      if (state?.status !== 'action') return state;
      return {
        status: 'restored',
        action: state.action,
        expectedSearch: event.expectedSearch,
        startKey: state.startKey,
      };
    case 'edit':
    case 'close':
    case 'external':
      return null;
  }
}

function focusViewportBounds() {
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const top = Math.max(0, topbarBottom) + 12;
  let bottom = window.innerHeight - 12;
  if (window.innerWidth <= 720) {
    const dock = document.querySelector<HTMLElement>('.tool-head-actions');
    if (dock) bottom = Math.min(bottom, dock.getBoundingClientRect().top - 12);
  }
  return { top, bottom: Math.max(top, bottom) };
}

export function withinFocusViewport(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const { top, bottom } = focusViewportBounds();
  return rect.top >= top && rect.bottom <= bottom;
}

export function copyHint(same: boolean, invalid: readonly [boolean, boolean]): string {
  const bothInvalid = invalid[0] && invalid[1];
  const invalidText = bothInvalid
    ? '两案都需修正，暂不能覆盖。'
    : invalid[0]
      ? 'A 案待修正，暂不能用 A 覆盖 B。'
      : invalid[1]
        ? 'B 案待修正，暂不能用 B 覆盖 A。'
        : '';
  if (same) return invalidText ? `两案当前条件相同。${invalidText}` : '两案当前条件相同';
  return invalidText;
}

export function feedbackCopy(feedback: MarketUndoFeedback, active: 0 | 1): { primary: string; secondary: string } {
  const editing = `正在编辑 ${planLetter(active)}。`;
  if (feedback.status === 'restored') {
    const restored =
      feedback.action.type === 'reset'
        ? '已恢复重置前的两案。'
        : feedback.action.type === 'merge-edit'
          ? `已撤回对方案 ${planLetter(feedback.action.edited)} 的修改。`
          : `已恢复方案 ${planLetter(feedback.action.target)}。`;
    return { primary: restored, secondary: editing };
  }
  if (feedback.action.type === 'reset') {
    return { primary: '两案已恢复默认条件。', secondary: `${editing}修改后将无法撤销。` };
  }
  if (feedback.action.type === 'merge-edit') {
    return { primary: '两案条件已相同，已合并为一份结果。', secondary: `${editing}修改后将无法撤销。` };
  }
  return {
    primary: `${planLetter(feedback.action.source)} 已保留，${planLetter(feedback.action.target)} 已被覆盖。`,
    secondary: `${editing}修改后将无法撤销。`,
  };
}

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
  if (marketCivFee(plan.civ)) return '文明加成';
  const unique = plan.unique ? marketUniqueFee(plan.civ) : undefined;
  if (unique) return unique.name;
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

export interface MarketCompletionTextPart {
  text: string;
  numeric: boolean;
}

export interface MarketCompletionCopy {
  conclusion: string;
  support: string;
  conclusionParts: MarketCompletionTextPart[];
  supportParts: MarketCompletionTextPart[];
}

export interface MarketCompletionPreview {
  direction: MarketOrder['direction'];
  resource: (typeof MARKET_RESOURCES)[number];
  quote: MarketQuote;
  available: number;
  required: number;
  margin: number;
  shortfall: number;
  surplus: number;
  checkResource: StockResource;
  feasible: boolean;
  feasibility: '可买入' | '可卖出' | '黄金不足' | '库存不足';
  state: 'exact' | 'surplus' | 'shortfall';
  tone: 'good' | 'warn';
  copy: MarketCompletionCopy;
}

const textPart = (text: string, numeric = false): MarketCompletionTextPart => ({ text, numeric });
const flattenTextParts = (parts: readonly MarketCompletionTextPart[]) => parts.map((part) => part.text).join('');

function marketCompletionCopy(
  direction: MarketOrder['direction'],
  resource: (typeof MARKET_RESOURCES)[number],
  quote: MarketQuote,
  available: number,
  state: MarketCompletionPreview['state'],
  difference: number,
): MarketCompletionCopy {
  const resourceName = RES_ZH[resource];
  const balanceUnit = direction === 'buy' ? '金' : resourceName;
  const action = direction === 'buy' ? '可再买' : '可再卖';
  const conclusionParts =
    state === 'exact'
      ? [textPart(`${action} `), textPart('1 组', true), textPart(' · 刚好够')]
      : state === 'surplus'
        ? [textPart(`${action} `), textPart('1 组', true), textPart(' · 余 '), textPart(`${marketNum(difference)} ${balanceUnit}`, true)]
        : [textPart(`再${direction === 'buy' ? '买' : '卖'} 1 组还缺 `), textPart(`${marketNum(difference)} ${balanceUnit}`, true)];
  const supportParts = [
    textPart(`${direction === 'buy' ? '再买' : '再卖'} `),
    textPart(`${marketNum(MARKET_DATA.engine.lot)} ${resourceName}`, true),
    textPart(direction === 'buy' ? ' · 买价 ' : ' · 可换 '),
    textPart(`${marketNum(direction === 'buy' ? quote.buy : quote.sell)} 金`, true),
    textPart(' · 现有 '),
    textPart(`${marketNum(available)} ${balanceUnit}`, true),
  ];
  return {
    conclusion: flattenTextParts(conclusionParts),
    support: flattenTextParts(supportParts),
    conclusionParts,
    supportParts,
  };
}

export function marketCompletionPreview(plan: MarketPlan, result: MarketResult): MarketCompletionPreview | null {
  const last = plan.orders.at(-1);
  if (!last || result.failure || result.errors.length) return null;
  const quote = result.quotes[last.resource];
  const required = last.direction === 'buy' ? quote.buy : MARKET_DATA.engine.lot;
  const available = last.direction === 'buy' ? result.stock.Gold : result.stock[last.resource];
  const margin = available - required;
  const state = margin === 0 ? 'exact' : margin > 0 ? 'surplus' : 'shortfall';
  const difference = Math.abs(margin);
  const feasible = margin >= 0;
  return {
    direction: last.direction,
    resource: last.resource,
    quote,
    available,
    required,
    margin,
    shortfall: margin < 0 ? difference : 0,
    surplus: margin > 0 ? difference : 0,
    checkResource: last.direction === 'buy' ? 'Gold' : last.resource,
    feasible,
    feasibility: feasible ? (last.direction === 'buy' ? '可买入' : '可卖出') : last.direction === 'buy' ? '黄金不足' : '库存不足',
    state,
    tone: feasible ? 'good' : 'warn',
    copy: marketCompletionCopy(last.direction, last.resource, quote, available, state, difference),
  };
}

export function shouldShowMarketNextComparison(plans: readonly MarketPlan[], results: readonly MarketResult[]): boolean {
  const [planA, planB] = plans;
  const [resultA, resultB] = results;
  if (plans.length !== 2 || results.length !== 2 || !planA || !planB || !resultA || !resultB) return false;
  if (shouldMergeMarketComparison(plans, results)) return false;
  return Boolean(marketCompletionPreview(planA, resultA) && marketCompletionPreview(planB, resultB));
}

export function marketHasSevenDigitStock(plan: MarketPlan): boolean {
  return Object.values(plan.stock).some((value) => /^\d{7,}$/.test(value));
}
