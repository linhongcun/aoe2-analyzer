import { describe, expect, it } from 'vitest';
import { calculateMarket, defaultMarketConfig, defaultMarketPlan, marketErrors, type MarketPlan } from '../../src/domain/market';
import {
  areMarketPlansEqual,
  isDefaultMarketConfig,
  marketCompletionPreview,
  marketErrorTargetId,
  marketFailureView,
  marketProgressStatus,
  marketTotalOverflowIndex,
  marketUiError,
  createMarketUndoSnapshot,
  marketUndoTransition,
  shouldMergeMarketComparison,
  type MarketUndoSnapshot,
} from '../../src/features/market/marketView';

type PlanPatch = Omit<Partial<MarketPlan>, 'stock' | 'base'> & { stock?: Partial<MarketPlan['stock']>; base?: Partial<MarketPlan['base']> };

const plan = (extra: PlanPatch = {}): MarketPlan => ({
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

describe('市场两案一致判断与单步撤销状态机', () => {
  it('逐字段比较文明、布尔值、库存与基价原串及订单顺序，不依赖对象键序', () => {
    const base = plan({ stock: { Gold: '0077' }, base: { Food: '0115' } });
    const rearranged = JSON.parse(
      '{"orders":[{"lots":"2","direction":"sell","resource":"Stone"},{"lots":"1","direction":"buy","resource":"Food"}],"base":{"Stone":"130","Wood":"100","Food":"0115"},"stock":{"Stone":"200","Gold":"0077","Wood":"0","Food":"0"},"unique":false,"guilds":false,"civ":"Britons"}',
    ) as MarketPlan;
    const variant = (extra: PlanPatch): MarketPlan => ({
      ...base,
      ...extra,
      stock: { ...base.stock, ...extra.stock },
      base: { ...base.base, ...extra.base },
    });
    expect(areMarketPlansEqual(base, rearranged)).toBe(true);
    expect(areMarketPlansEqual(base, variant({ guilds: true }))).toBe(false);
    expect(areMarketPlansEqual(base, variant({ unique: true }))).toBe(false);
    expect(areMarketPlansEqual(base, variant({ civ: 'Franks' }))).toBe(false);
    expect(areMarketPlansEqual(base, variant({ stock: { Gold: '77' } }))).toBe(false);
    expect(areMarketPlansEqual(base, variant({ base: { Food: '115' } }))).toBe(false);
    expect(areMarketPlansEqual(plan({ orders: [] }), plan({ orders: [] }))).toBe(true);
    expect(areMarketPlansEqual(plan({ orders: [] }), plan({ orders: [{ resource: 'Food', direction: 'buy', lots: '1' }] }))).toBe(false);
    expect(
      areMarketPlansEqual(
        plan({
          orders: [
            { resource: 'Stone', direction: 'sell', lots: '2' },
            { resource: 'Food', direction: 'buy', lots: '1' },
          ],
        }),
        plan({
          orders: [
            { resource: 'Food', direction: 'buy', lots: '1' },
            { resource: 'Stone', direction: 'sell', lots: '2' },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('识别两案分别处于默认配置，输入对象不被修改', () => {
    const pristine = defaultMarketConfig();
    const pristineBefore = JSON.stringify(pristine);
    expect(isDefaultMarketConfig(pristine)).toBe(true);
    expect(JSON.stringify(pristine)).toBe(pristineBefore);

    const config = defaultMarketConfig();
    config.plans[1]!.stock.Gold = '1';
    expect(isDefaultMarketConfig(config)).toBe(false);
    config.plans[1]!.stock.Gold = '0';
    expect(isDefaultMarketConfig(config)).toBe(true);
    config.plans[0]!.stock.Gold = '';
    expect(isDefaultMarketConfig(config)).toBe(false);
  });

  const snapshotFor = (config = defaultMarketConfig()): MarketUndoSnapshot =>
    createMarketUndoSnapshot({
      action: { type: 'overwrite', source: 0, target: 1 },
      config,
      active: 1,
      baseOpen: { 0: true, 1: false },
      lastFields: { 0: 'market-civ-a', 1: 'market-order-b-2-lots' },
      expectedSearch: '?v=1&state=next',
      startKey: 'start-key',
    });

  it('快照深拷贝两案、折叠态、原编辑案与原字段且可替换后只撤一步', () => {
    const config = defaultMarketConfig();
    const snapshot = snapshotFor(config);
    config.plans[1]!.stock.Gold = '777';
    config.plans[1]!.orders[0]!.lots = '9';
    expect(snapshot.config.plans[1]!.stock.Gold).toBe('0');
    expect(snapshot.config.plans[1]!.orders[0]!.lots).toBe('2');
    expect(snapshot.active).toBe(1);
    expect(snapshot.baseOpen).toEqual({ 0: true, 1: false });
    expect(snapshot.lastFields[1]).toBe('market-order-b-2-lots');

    const actionState = marketUndoTransition(null, { type: 'snapshot', snapshot });
    expect(actionState).toMatchObject({ status: 'action', action: { type: 'overwrite', source: 0, target: 1 } });
    const replacement = snapshotFor(defaultMarketConfig());
    const replaced = marketUndoTransition(actionState, { type: 'snapshot', snapshot: replacement });
    expect(replaced?.status).toBe('action');
    expect(replaced?.status === 'action' && replaced.snapshot).toBe(replacement);
    const restored = marketUndoTransition(replaced, { type: 'undo', expectedSearch: '?v=1&state=restored' });
    expect(restored).toMatchObject({ status: 'restored', expectedSearch: '?v=1&state=restored' });
    expect(restored).not.toHaveProperty('snapshot');
    expect(marketUndoTransition(restored, { type: 'undo', expectedSearch: '?v=1&state=again' })).toBe(restored);
  });

  it('编辑、关闭与外部链接变化使快照彻底失效', () => {
    const actionState = marketUndoTransition(null, { type: 'snapshot', snapshot: snapshotFor() });
    expect(marketUndoTransition(actionState, { type: 'edit' })).toBeNull();
    expect(marketUndoTransition(actionState, { type: 'close' })).toBeNull();
    expect(marketUndoTransition(actionState, { type: 'external' })).toBeNull();
    expect(marketUndoTransition(null, { type: 'undo', expectedSearch: '?v=1&state=restored' })).toBeNull();
    const restored = marketUndoTransition(actionState, { type: 'undo', expectedSearch: '?v=1&state=restored' });
    expect(marketUndoTransition(restored, { type: 'edit' })).toBeNull();
  });
});

describe('市场同条件合并展示判定', () => {
  const canMerge = (a: MarketPlan, b: MarketPlan) => shouldMergeMarketComparison([a, b], [calculateMarket(a), calculateMarket(b)]);

  it('四类有效相同态与特殊费率均合并，单案错、双方同错与异常长度均不合并', () => {
    const validStates: MarketPlan[] = [
      plan(),
      plan({
        orders: [
          { resource: 'Stone', direction: 'sell', lots: '2' },
          { resource: 'Food', direction: 'buy', lots: '2' },
        ],
      }),
      plan({ stock: { Stone: '0' } }),
      plan({ orders: [] }),
      plan({ civ: 'Hindustanis', unique: true }),
      plan({ civ: 'Saracens' }),
    ];
    for (const state of validStates) {
      expect(canMerge(state, structuredClone(state))).toBe(true);
    }

    const badOrder = plan({
      orders: [
        { resource: 'Stone', direction: 'sell', lots: '0' },
        { resource: 'Food', direction: 'buy', lots: '1' },
      ],
    });
    const badStock = plan({ stock: { Gold: '' } });
    expect(canMerge(badOrder, plan())).toBe(false);
    expect(canMerge(plan(), badStock)).toBe(false);
    expect(areMarketPlansEqual(badOrder, structuredClone(badOrder))).toBe(true);
    expect(canMerge(badOrder, structuredClone(badOrder))).toBe(false);
    expect(shouldMergeMarketComparison([plan()], [calculateMarket(plan())])).toBe(false);
  });

  it('四组余额或汇总碰巧相等的条件差异反例及基价、原始写法、科技差异均保持双卡', () => {
    const base = plan();
    const diffCivSameFee = plan({ civ: 'Franks' });
    expect(calculateMarket(base).delta).toEqual(calculateMarket(diffCivSameFee).delta);
    expect(canMerge(base, diffCivSameFee)).toBe(false);

    const diffStepsSameFinalStock = plan({
      stock: { Food: '0', Wood: '0', Gold: '181', Stone: '0' },
      orders: [{ resource: 'Food', direction: 'buy', lots: '1' }],
    });
    expect(calculateMarket(base).stock).toEqual(calculateMarket(diffStepsSameFinalStock).stock);
    expect(canMerge(base, diffStepsSameFinalStock)).toBe(false);

    const foodThenWood = plan({
      stock: { Food: '0', Wood: '0', Gold: '300', Stone: '0' },
      orders: [
        { resource: 'Food', direction: 'buy', lots: '1' },
        { resource: 'Wood', direction: 'buy', lots: '1' },
      ],
    });
    const woodThenFood = plan({
      stock: { Food: '0', Wood: '0', Gold: '300', Stone: '0' },
      orders: [
        { resource: 'Wood', direction: 'buy', lots: '1' },
        { resource: 'Food', direction: 'buy', lots: '1' },
      ],
    });
    expect(calculateMarket(foodThenWood).delta).toEqual(calculateMarket(woodThenFood).delta);
    expect(canMerge(foodThenWood, woodThenFood)).toBe(false);

    const diffFeeSameEnd = plan({
      civ: 'Saracens',
      stock: { Food: '0', Wood: '0', Gold: '152', Stone: '0' },
      orders: [{ resource: 'Food', direction: 'buy', lots: '1' }],
    });
    expect(calculateMarket(base).stock).toEqual(calculateMarket(diffFeeSameEnd).stock);
    expect(canMerge(base, diffFeeSameEnd)).toBe(false);

    expect(canMerge(base, plan({ base: { Stone: '131' } }))).toBe(false);
    expect(canMerge(base, plan({ stock: { Gold: '00' } }))).toBe(false);
    expect(canMerge(base, plan({ guilds: true }))).toBe(false);
    expect(canMerge(plan({ civ: 'Hindustanis', unique: false }), plan({ civ: 'Hindustanis', unique: true }))).toBe(false);
  });
});
