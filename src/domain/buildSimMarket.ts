/**
 * 开局模拟内确定性市场交易引擎（issue 1846）。
 * 严格同源复用 src/domain/market.ts 的 MARKET_DATA、marketFee 与 marketQuote，零 CORE 传递依赖。
 */
import { MARKET_DATA, marketFee, marketQuote, type MarketQuote, type MarketResource } from './market';
import type { Res, Stock } from './buildSim';

export const MARKET_BUILDING_IDS: ReadonlySet<number> = new Set([84, 116, 137]);
export const MARKET_ASSUMPTION_ZH =
  '市场交易沿用站内市场页同源单笔整数取整与单手 100 阶梯推价（食 115 / 木 100 / 石 130，买 +2 / 卖 -2，基价 20–9999），假设其他玩家未交易；余额不足当手即停。';

const RES_KEY: Record<MarketResource, 'food' | 'wood' | 'stone'> = { Food: 'food', Wood: 'wood', Stone: 'stone' };
const RES_ZH_SHORT: Record<Res, string> = { food: '食', wood: '木', gold: '金', stone: '石' };
const r1 = (x: number) => Math.round(x * 10) / 10;
const floorStock = (s: Stock): Stock => ({
  food: Math.floor(s.food + 1e-9),
  wood: Math.floor(s.wood + 1e-9),
  gold: Math.floor(s.gold + 1e-9),
  stone: Math.floor(s.stone + 1e-9),
});

export interface BuildMarketTradeEvent {
  step: number;
  at: number;
  lot: number;
  plannedLots: number;
  resource: MarketResource;
  direction: 'buy' | 'sell';
  fee: number;
  baseBefore: number;
  goldDelta: number;
  resourceDelta: number;
  stockBefore: Stock;
  stockAfter: Stock;
  nextQuote: MarketQuote;
}

export interface BuildMarketFailureEvent {
  step: number;
  at: number;
  reason: 'missing_market' | 'insufficient_stock';
  resource: MarketResource;
  direction: 'buy' | 'sell';
  plannedLots: number;
  executedLots: number;
  failedLot: number;
  shortfallResource: Res | null;
  needed: number;
  available: number;
  shortfall: number;
  fee: number;
  basePriceUnchanged: number;
  stockAfter: Stock;
  reasonZh: string;
}

export function hasCompletedMarket(built: ReadonlyMap<number, number>): boolean {
  for (const id of MARKET_BUILDING_IDS) if ((built.get(id) ?? 0) > 0) return true;
  return false;
}

/** 按交易刻文明与已完成科技判定手续费（不叠乘，同源复用 marketFee）。 */
export function resolveSimMarketFee(civ: string, doneTechs: ReadonlySet<number>): number {
  if (civ === 'Generic') return doneTechs.has(MARKET_DATA.guilds.tech) ? MARKET_DATA.guilds.fee : MARKET_DATA.baseFee;
  const uniqueTech = MARKET_DATA.uniqueFees[civ]?.tech ?? -1;
  return marketFee({
    civ,
    guilds: doneTechs.has(MARKET_DATA.guilds.tech),
    unique: uniqueTech > 0 && doneTechs.has(uniqueTech),
  });
}

export function createSimMarketState() {
  const base: Record<MarketResource, number> = {
    Food: MARKET_DATA.engine.initial.Food,
    Wood: MARKET_DATA.engine.initial.Wood,
    Stone: MARKET_DATA.engine.initial.Stone,
  };
  const trades: BuildMarketTradeEvent[] = [];
  const failures: BuildMarketFailureEvent[] = [];
  const { lot: LOT, step: STEP, minBase: MIN_BASE, maxBase: MAX_BASE } = MARKET_DATA.engine;

  function execute(input: {
    step: number;
    at: number;
    resource: MarketResource;
    direction: 'buy' | 'sell';
    lots: number;
    civ: string;
    doneTechs: ReadonlySet<number>;
    stock: Stock;
  }): { executedLots: number; failure: BuildMarketFailureEvent | null } {
    const { step, at, resource, direction, lots, civ, doneTechs, stock } = input;
    const fee = resolveSimMarketFee(civ, doneTechs);
    const resKey = RES_KEY[resource];
    const fromKey: Res = direction === 'buy' ? 'gold' : resKey;
    let executed = 0;

    for (let lotIndex = 1; lotIndex <= lots; lotIndex++) {
      const baseBefore = base[resource];
      const quote = marketQuote(baseBefore, fee);
      const needed = direction === 'buy' ? quote.buy : LOT;
      const availInt = Math.floor(stock[fromKey] + 1e-9);
      if (availInt < needed) {
        const shortfall = needed - availInt;
        const unitLabel = RES_ZH_SHORT[fromKey];
        const failure: BuildMarketFailureEvent = {
          step,
          at: r1(at),
          reason: 'insufficient_stock',
          resource,
          direction,
          plannedLots: lots,
          executedLots: executed,
          failedLot: lotIndex,
          shortfallResource: fromKey,
          needed,
          available: availInt,
          shortfall,
          fee,
          basePriceUnchanged: baseBefore,
          stockAfter: floorStock(stock),
          reasonZh: `第 ${lotIndex} 手需 ${needed} ${unitLabel}，当前仅余 ${availInt} ${unitLabel}（差 ${shortfall} ${unitLabel}）`,
        };
        failures.push(failure);
        return { executedLots: executed, failure };
      }

      const stockBefore = floorStock(stock);
      const goldDelta = direction === 'buy' ? -quote.buy : quote.sell;
      const resourceDelta = direction === 'buy' ? LOT : -LOT;
      stock.gold += goldDelta;
      stock[resKey] += resourceDelta;
      base[resource] = Math.min(MAX_BASE, Math.max(MIN_BASE, baseBefore + (direction === 'buy' ? STEP : -STEP)));
      const nextQuote = marketQuote(base[resource], fee);
      trades.push({
        step,
        at: r1(at),
        lot: lotIndex,
        plannedLots: lots,
        resource,
        direction,
        fee,
        baseBefore,
        goldDelta,
        resourceDelta,
        stockBefore,
        stockAfter: floorStock(stock),
        nextQuote,
      });
      executed++;
    }
    return { executedLots: executed, failure: null };
  }

  function recordMissingMarket(input: {
    step: number;
    at: number;
    resource: MarketResource;
    direction: 'buy' | 'sell';
    lots: number;
    civ: string;
    doneTechs: ReadonlySet<number>;
    stock: Stock;
  }): BuildMarketFailureEvent {
    const fee = resolveSimMarketFee(input.civ, input.doneTechs);
    const failure: BuildMarketFailureEvent = {
      step: input.step,
      at: r1(input.at),
      reason: 'missing_market',
      resource: input.resource,
      direction: input.direction,
      plannedLots: input.lots,
      executedLots: 0,
      failedLot: 1,
      shortfallResource: null,
      needed: 0,
      available: 0,
      shortfall: 0,
      fee,
      basePriceUnchanged: base[input.resource],
      stockAfter: floorStock(input.stock),
      reasonZh: '未成交：流程中尚未建造市场',
    };
    failures.push(failure);
    return failure;
  }

  function snapshot() {
    return {
      base: { ...base },
      trades: trades.map((tr) => ({ ...tr, stockBefore: { ...tr.stockBefore }, stockAfter: { ...tr.stockAfter }, nextQuote: { ...tr.nextQuote } })),
      failures: failures.map((fl) => ({ ...fl, stockAfter: { ...fl.stockAfter } })),
    };
  }
  function restore(s: ReturnType<typeof snapshot>) {
    base.Food = s.base.Food;
    base.Wood = s.base.Wood;
    base.Stone = s.base.Stone;
    trades.length = 0;
    for (let i = 0; i < s.trades.length; i++) {
      const tr = s.trades[i]!;
      trades.push({ ...tr, stockBefore: { ...tr.stockBefore }, stockAfter: { ...tr.stockAfter }, nextQuote: { ...tr.nextQuote } });
    }
    failures.length = 0;
    for (let i = 0; i < s.failures.length; i++) {
      const fl = s.failures[i]!;
      failures.push({ ...fl, stockAfter: { ...fl.stockAfter } });
    }
  }
  return { base, trades, failures, execute, recordMissingMarket, snapshot, restore };
}

/** 供规划器预估有序市场操作的净黄金与净资源收支（同源 marketQuote，不另写公式）。 */
export function estimateMarketOrdersDelta(
  civ: string,
  doneTechs: ReadonlySet<number>,
  orders: readonly { resource: MarketResource; direction: 'buy' | 'sell'; lots: number }[],
): { fee: number; delta: Stock } {
  const fee = resolveSimMarketFee(civ, doneTechs);
  const base: Record<MarketResource, number> = {
    Food: MARKET_DATA.engine.initial.Food,
    Wood: MARKET_DATA.engine.initial.Wood,
    Stone: MARKET_DATA.engine.initial.Stone,
  };
  const delta: Stock = { food: 0, wood: 0, gold: 0, stone: 0 };
  const { lot: LOT, step: STEP, minBase: MIN_BASE, maxBase: MAX_BASE } = MARKET_DATA.engine;
  for (const order of orders) {
    const resKey = RES_KEY[order.resource];
    for (let i = 0; i < order.lots; i++) {
      const q = marketQuote(base[order.resource], fee);
      delta.gold += order.direction === 'buy' ? -q.buy : q.sell;
      delta[resKey] += order.direction === 'buy' ? LOT : -LOT;
      base[order.resource] = Math.min(MAX_BASE, Math.max(MIN_BASE, base[order.resource] + (order.direction === 'buy' ? STEP : -STEP)));
    }
  }
  return { fee, delta };
}
