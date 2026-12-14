import { describe, expect, it } from 'vitest';
import { calculateMarket, defaultMarketPlan, marketErrors, type MarketPlan } from '../../src/domain/market';
import {
  marketCompletionPreview,
  marketErrorTargetId,
  marketFailureView,
  marketProgressStatus,
  marketTotalOverflowIndex,
  marketUiError,
} from '../../src/features/market/marketView';

const plan = (extra: Partial<MarketPlan> = {}): MarketPlan => ({
  ...defaultMarketPlan(),
  ...extra,
  stock: { ...defaultMarketPlan().stock, ...extra.stock },
  base: { ...defaultMarketPlan().base, ...extra.base },
});

describe('#2249 市场双案摘要、停点与边界视图规则', () => {
  it('默认 200 石先卖后买全部成交，末组预告不把下一组计入总账', () => {
    const p = plan();
    const result = calculateMarket(p);
    expect(result.trades.map((trade) => trade.gold)).toEqual([91, 90, -150]);
    expect(result.received).toBe(181);
    expect(result.spent).toBe(150);
    expect(result.delta).toEqual({ Food: 100, Wood: 0, Gold: 31, Stone: -200 });
    expect(marketProgressStatus(p, result)).toBe('全部成交');
    expect(marketCompletionPreview(p, result)).toMatchObject({ direction: 'buy', resource: 'Food', available: 31, feasible: false, feasibility: '黄金不足' });
    expect(marketCompletionPreview(p, result)?.quote.buy).toBe(152);
  });
  it('不列颠 100 石先买零成交；恢复先卖后在第 1 单第 2 组库存不足', () => {
    const buyFirst = plan({
      stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' },
      orders: [
        { resource: 'Food', direction: 'buy', lots: '1' },
        { resource: 'Stone', direction: 'sell', lots: '2' },
      ],
    });
    const zero = calculateMarket(buyFirst);
    expect(marketProgressStatus(buyFirst, zero)).toBe('零成交');
    expect(marketFailureView(buyFirst, zero)).toMatchObject({
      order: 1,
      lot: 1,
      direction: 'buy',
      resource: 'Food',
      needed: 150,
      available: 0,
      difference: 150,
      reason: '黄金不足',
    });

    const sellFirst = plan({ stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' } });
    const partial = calculateMarket(sellFirst);
    expect(marketProgressStatus(sellFirst, partial)).toBe('部分成交');
    expect(marketFailureView(sellFirst, partial)).toMatchObject({
      order: 1,
      lot: 2,
      direction: 'sell',
      resource: 'Stone',
      needed: 100,
      available: 0,
      difference: 100,
      reason: '库存不足',
    });
    expect(marketFailureView(sellFirst, partial)?.quote.sell).toBe(90);
  });
  it('100 石只卖 1 组时，买入食物首组差 59 金', () => {
    const p = plan({
      stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' },
      orders: [
        { resource: 'Stone', direction: 'sell', lots: '1' },
        { resource: 'Food', direction: 'buy', lots: '1' },
      ],
    });
    const failure = marketFailureView(p, calculateMarket(p));
    expect(failure).toMatchObject({ order: 2, lot: 1, needed: 150, available: 91, difference: 59 });
  });
  it('149/150 金买入一组食物临界精确', () => {
    for (const [gold, done] of [
      ['149', 0],
      ['150', 1],
    ] as const) {
      const p = plan({ stock: { Food: '0', Wood: '0', Gold: gold, Stone: '0' }, orders: [{ resource: 'Food', direction: 'buy', lots: '1' }] });
      const result = calculateMarket(p);
      expect(result.trades).toHaveLength(done);
      if (done === 0) expect(marketFailureView(p, result)?.difference).toBe(1);
    }
  });
  it('印度斯坦大干道 10% 默认顺序净得 105 金', () => {
    const p = plan({ civ: 'Hindustanis', unique: true });
    const result = calculateMarket(p);
    expect(result.trades.map((trade) => trade.gold)).toEqual([117, 115, -127]);
    expect(result.delta.Gold).toBe(105);
    expect(result.fee).toBe(0.1);
  });
  it('仅卖 500 木五组报价与下一组报价正确；2,600 木 27 组在第 27 组停', () => {
    const five = plan({ stock: { Food: '0', Wood: '500', Gold: '0', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '5' }] });
    const fiveResult = calculateMarket(five);
    expect(fiveResult.trades.map((trade) => trade.gold)).toEqual([70, 69, 67, 66, 64]);
    expect(fiveResult.received).toBe(336);
    expect(fiveResult.quotes.Wood.sell).toBe(63);

    const bulk = plan({ stock: { Food: '0', Wood: '2600', Gold: '0', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '27' }] });
    const bulkResult = calculateMarket(bulk);
    expect(bulkResult.trades).toHaveLength(26);
    expect(bulkResult.stock.Gold).toBe(1365);
    expect(marketFailureView(bulk, bulkResult)).toMatchObject({ order: 1, lot: 27, resource: 'Wood', needed: 100, available: 0 });
    expect(bulkResult.quotes.Wood.sell).toBe(34);
  });
  it('逐字错误、超总量首条越界组数与状态判定', () => {
    const p = plan({
      orders: [
        { resource: 'Food', direction: 'buy', lots: '6000' },
        { resource: 'Food', direction: 'buy', lots: '5000' },
      ],
    });
    const errors = marketErrors(p);
    expect(errors.map(marketUiError)).toContain('合计超过 10,000 组，请减少组数。');
    expect(marketTotalOverflowIndex(p)).toBe(1);
    expect(
      marketErrorTargetId(
        errors.find((message) => message.startsWith('每个方案合计最多'))!,
        0,
        p,
      ),
    ).toBe('market-order-a-2-lots');
    expect(marketUiError('食物初始库存须为 0–1000000000 的整数。')).toBe('填 0–10 亿的整数。');
    expect(marketUiError('木材手续费前基价须为 20–9999 的整数。')).toBe('填 20–9,999 的整数。');
    expect(marketUiError('第 2 项数量须为 1–10000 笔的整数。')).toBe('第 2 单组数须为 1–10,000 的整数。');
    expect(marketProgressStatus(plan({ orders: [] }), calculateMarket(plan({ orders: [] })))).toBe('未添加交易');
  });
});
