import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import pins from '../../data/sources/data_sources.json';
import { loadCore } from '../../src/data';
import { ECO } from '../../src/data/eco';
import ecoRaw from '../../src/data/raw/eco';
import { DAT, type DatFile } from '../../src/domain/datEffects';
import {
  calculateMarket,
  decodeMarket,
  defaultMarketConfig,
  defaultMarketPlan,
  encodeMarket,
  MARKET_DATA,
  MARKET_LOT_LIMIT,
  marketErrors,
  marketFee,
  marketHasGuilds,
  marketQuote,
  type MarketPlan,
} from '../../src/domain/market';
import {
  BANKING_TECH_ID,
  COINAGE_TECH_ID,
  exportHasMarketBaseline,
  formatMarketPercent,
  GRAND_TRUNK_ROAD_TECH_ID,
  GUILDS_TECH_ID,
  HINDUSTANIS_EN,
  MARKET_BUILDING_ID,
  MARKET_FEE_TECH_IDS,
  marketFeeFacts,
  SARACEN_MARKET_TECH,
  SARACENS_EN,
  UGC_DEFAULT_RATE,
  UGC_MARKET_CHECKED,
  type MarketEco,
} from '../../src/domain/marketFeeFacts';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import { MarketFees } from '../../src/features/buildings/components/MarketFees';
import { MARKET_FEE_ANCHOR } from '../../src/features/buildings/marketFees';
import {
  areMarketPlansEqual,
  createMarketUndoSnapshot,
  isDefaultMarketConfig,
  marketCompletionPreview,
  marketErrorTargetId,
  marketFailureView,
  marketGuildsSavingSummary,
  marketProgressStatus,
  marketTotalOverflowIndex,
  marketUiError,
  marketUndoTransition,
  shouldMergeMarketComparison,
  shouldShowMarketNextComparison,
} from '../../src/features/market/marketView';
import { MarketFeeTechLinks } from '../../src/features/techs/components/MarketFeeTechLinks';
import TechDetail from '../../src/features/techs/components/TechDetail';

type PlanPatch = Omit<Partial<MarketPlan>, 'stock' | 'base'> & { stock?: Partial<MarketPlan['stock']>; base?: Partial<MarketPlan['base']> };
const plan = (extra: PlanPatch = {}): MarketPlan => ({
  ...defaultMarketPlan(), ...extra,
  stock: { ...defaultMarketPlan().stock, ...extra.stock },
  base: { ...defaultMarketPlan().base, ...extra.base },
});
const funded = (): MarketPlan => plan({ stock: { Food: '1000000', Wood: '1000000', Gold: '1000000000', Stone: '1000000' }, orders: [] });
const liveEco = ecoRaw as unknown as MarketEco;
const visible = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const cell = (html: string, marker: string, step: string) => {
  const root = html.match(new RegExp(`<dl[^>]*data-t="${marker}"[^>]*>([\\s\\S]*?)<\\/dl>`))?.[1] ?? '';
  const row = root.match(new RegExp(`<div[^>]*data-step="${step}"[^>]*>([\\s\\S]*?)<\\/div>`))?.[1] ?? '';
  return visible(row.match(/data-field="rate"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');
};

describe('市场模型：费率、顺序成交、分享编码与双案视图状态机', () => {
  it('费率规则、顺序成交、逐笔取整、停点截断、边界钳制与分享编码', () => {
    expect([MARKET_DATA.meta.datSha256, MARKET_DATA.meta.datCommit, MARKET_DATA.meta.patch, MARKET_DATA.meta.feeResource, MARKET_DATA.meta.engineVerifiedInPinnedBuild]).toEqual([
      pins.sources.dat.sha256, pins.sources.dat.commit, `${pins.patch.name} (${pins.patch.date})`, 78, false,
    ]);
    expect(MARKET_DATA.engine.status).toContain('DE 188329');
    expect(MARKET_DATA.engine.status).not.toContain('185872');
    expect(MARKET_DATA.engine.status).toContain('未在 DE 188329 引擎逐笔实测');
    const f = funded();
    expect([marketFee(f), marketFee({ ...f, guilds: true }), marketFee({ ...f, civ: 'Saracens' }), marketFee({ ...f, civ: 'Hindustanis', unique: true }), marketHasGuilds('Saracens'), marketHasGuilds('Hindustanis')]).toEqual([
      0.3, 0.15, 0.05, 0.1, false, false,
    ]);
    expect([MARKET_DATA.guilds.civs.length, marketHasGuilds('Bulgarians'), marketHasGuilds('Japanese'), marketHasGuilds('Malay')]).toEqual([38, false, false, true]);
    expect(marketErrors({ ...f, civ: 'Saracens', guilds: true })).toContain('该文明没有行会，请取消已研究状态。');

    expect([marketQuote(115, 0.3), marketQuote(100, 0.3), marketQuote(130, 0.3), marketQuote(20, 0.05).buy, marketQuote(20, 0.15).buy]).toEqual([
      { base: 115, buy: 150, sell: 81 }, { base: 100, buy: 130, sell: 70 }, { base: 130, buy: 169, sell: 91 }, 21, 23,
    ]);

    const def = calculateMarket(defaultMarketPlan());
    expect([def.errors, def.failure, def.trades.map((t) => t.gold), def.stock, def.delta, def.spent, def.received, def.quotes.Stone.base, def.quotes.Food.base]).toEqual([
      [], undefined, [91, 90, -150], { Food: 100, Wood: 0, Gold: 31, Stone: 0 }, { Food: 100, Wood: 0, Gold: 31, Stone: -200 }, 150, 181, 126, 117,
    ]);

    const bulk = calculateMarket({ ...f, orders: [{ resource: 'Food', direction: 'buy', lots: '3' }] });
    const singles = calculateMarket({ ...f, orders: Array.from({ length: 3 }, () => ({ resource: 'Food' as const, direction: 'buy' as const, lots: '1' })) });
    expect([bulk.trades.map((t) => t.gold), bulk.spent, singles.stock, singles.quotes]).toEqual([[-150, -152, -155], 457, bulk.stock, bulk.quotes]);

    const ord = [{ resource: 'Wood' as const, direction: 'buy' as const, lots: '1' }, { resource: 'Wood' as const, direction: 'sell' as const, lots: '1' }];
    expect([calculateMarket({ ...f, orders: ord }).trades.map((t) => t.gold), calculateMarket({ ...f, orders: [...ord].reverse() }).trades.map((t) => t.gold)]).toEqual([[-130, 71], [70, -127]]);

    const stop = calculateMarket({ ...f, stock: { ...f.stock, Gold: '302' }, orders: [{ resource: 'Food', direction: 'buy', lots: '3' }, { resource: 'Stone', direction: 'sell', lots: '1' }] });
    expect([stop.failure, stop.trades.length, stop.spent, stop.quotes.Food.base, stop.quotes.Stone.base]).toEqual([
      { order: 1, lot: 3, resource: 'Gold', needed: 155, available: 0 }, 2, 302, 119, 130,
    ]);

    const lo = calculateMarket({ ...f, base: { ...f.base, Wood: '21' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '2' }] });
    const hi = calculateMarket({ ...f, base: { ...f.base, Wood: '9998' }, orders: [{ resource: 'Wood', direction: 'buy', lots: '2' }] });
    const big = calculateMarket({ ...f, orders: [{ resource: 'Wood', direction: 'buy', lots: '5000' }] });
    expect([lo.trades.map((t) => t.next.base), hi.trades.map((t) => t.next.base), big.trades.length, big.quotes.Wood.base, big.spent]).toEqual([
      [20, 20], [9999, 9999], 5000, MARKET_DATA.engine.maxBase, big.trades.reduce((s, t) => s - t.gold, 0),
    ]);

    for (const bad of ['', '-1', '1.5', '1e3', 'Infinity', 'NaN', '1000000001']) expect(calculateMarket({ ...f, stock: { ...f.stock, Gold: bad } }).errors.length).toBeGreaterThan(0);
    for (const lots of ['0', '-1', '1.5', '', String(MARKET_LOT_LIMIT + 1)]) expect(marketErrors({ ...f, orders: [{ resource: 'Food', direction: 'buy', lots }] }).length).toBeGreaterThan(0);
    expect(marketErrors({ ...f, orders: [{ resource: 'Food', direction: 'buy', lots: '6000' }, { resource: 'Food', direction: 'buy', lots: '6000' }] })).toContain('每个方案合计最多 10000 笔交易。');

    const cfg = defaultMarketConfig();
    cfg.plans[1].civ = 'Saracens';
    cfg.plans[1].base.Food = '201';
    cfg.plans[1].orders.reverse();
    cfg.plans[1].stock.Gold = '';
    expect(decodeMarket('?' + encodeMarket(cfg))).toEqual({ config: cfg, errors: [] });
    const enc = encodeMarket(defaultMarketConfig());
    for (const bad of ['?' + enc + '&v=2', '?' + enc + '&state=bad', '?v=2&state={}', '?v=1&state=null', '?v=1&foo=x']) {
      expect(decodeMarket(bad).errors).toHaveLength(1);
    }
  });

  it('双案摘要/停点、一致判断、单步撤销状态机与同条件合并展示', () => {
    const defP = plan();
    const defR = calculateMarket(defP);
    expect([marketProgressStatus(defP, defR), marketCompletionPreview(defP, defR)?.quote.buy]).toEqual(['全部成交', 152]);
    const buyFirst = plan({ stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' }, orders: [{ resource: 'Food', direction: 'buy', lots: '1' }, { resource: 'Stone', direction: 'sell', lots: '2' }] });
    expect([marketProgressStatus(buyFirst, calculateMarket(buyFirst)), marketFailureView(buyFirst, calculateMarket(buyFirst))?.reason]).toEqual(['零成交', '黄金不足']);
    const sell100 = plan({ stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' } });
    expect([marketProgressStatus(sell100, calculateMarket(sell100)), marketFailureView(sell100, calculateMarket(sell100))?.reason]).toEqual(['部分成交', '库存不足']);
    expect(marketFailureView(plan({ stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' }, orders: [{ resource: 'Stone', direction: 'sell', lots: '1' }, { resource: 'Food', direction: 'buy', lots: '1' }] }), calculateMarket(plan({ stock: { Food: '0', Wood: '0', Gold: '0', Stone: '100' }, orders: [{ resource: 'Stone', direction: 'sell', lots: '1' }, { resource: 'Food', direction: 'buy', lots: '1' }] })))?.difference).toBe(59);
    expect([calculateMarket(plan({ civ: 'Hindustanis', unique: true })).delta.Gold, calculateMarket(plan({ stock: { Food: '0', Wood: '500', Gold: '0', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '5' }] })).received]).toEqual([105, 336]);
    const bulk27 = plan({ stock: { Food: '0', Wood: '2600', Gold: '0', Stone: '0' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '27' }] });
    expect([calculateMarket(bulk27).trades.length, calculateMarket(bulk27).stock.Gold, calculateMarket(bulk27).quotes.Wood.sell]).toEqual([26, 1365, 34]);

    const overP = plan({ orders: [{ resource: 'Food', direction: 'buy', lots: '6000' }, { resource: 'Food', direction: 'buy', lots: '5000' }] });
    const overErrs = marketErrors(overP);
    expect([marketTotalOverflowIndex(overP), marketErrorTargetId(overErrs.find((m) => m.startsWith('每个方案合计最多'))!, 0, overP), marketUiError('食物初始库存须为 0–1000000000 的整数。')]).toEqual([
      1, 'market-order-a-2-lots', '填 0–10 亿的整数。',
    ]);

    const defCfg = defaultMarketConfig();
    const resA = calculateMarket(defCfg.plans[0]);
    const resB = calculateMarket(defCfg.plans[1]);
    expect([defCfg.plans[0].guilds, defCfg.plans[1].guilds, resA.stock.Gold, resB.stock.Gold]).toEqual([false, true, 31, 88]);
    expect(marketGuildsSavingSummary(defCfg.plans, [resA, resB])).toBe('方案 B 净省 57 金 · 同卖 200 石、买 100 食，不计研究开销。');
    expect(isDefaultMarketConfig(defCfg)).toBe(true);
    expect(isDefaultMarketConfig({ plans: [defCfg.plans[0], defCfg.plans[0]] })).toBe(false);
    expect(isDefaultMarketConfig({ plans: [defCfg.plans[1], defCfg.plans[0]] })).toBe(false);
    expect(marketGuildsSavingSummary([plan(), plan()], [calculateMarket(plan()), calculateMarket(plan())])).toBeNull();

    const base = plan({ stock: { Gold: '0077' }, base: { Food: '0115' } });
    const rearranged = JSON.parse('{"orders":[{"lots":"2","direction":"sell","resource":"Stone"},{"lots":"1","direction":"buy","resource":"Food"}],"base":{"Stone":"130","Wood":"100","Food":"0115"},"stock":{"Stone":"200","Gold":"0077","Wood":"0","Food":"0"},"unique":false,"guilds":false,"civ":"Britons"}') as MarketPlan;
    expect([areMarketPlansEqual(base, rearranged), areMarketPlansEqual(base, plan({ stock: { Gold: '77' }, base: { Food: '0115' } }))]).toEqual([true, false]);

    const cfg = defaultMarketConfig();
    const snap = createMarketUndoSnapshot({ action: { type: 'overwrite', source: 0, target: 1 }, config: cfg, active: 1, baseOpen: { 0: true, 1: false }, lastFields: { 0: 'a', 1: 'b' }, expectedSearch: '?v=1', startKey: 'k' });
    cfg.plans[1]!.stock.Gold = '777';
    expect(snap.config.plans[1]!.stock.Gold).toBe('0');
    const actState = marketUndoTransition(null, { type: 'snapshot', snapshot: snap });
    const restState = marketUndoTransition(actState, { type: 'undo', expectedSearch: '?v=1&r' });
    expect([actState?.status, restState?.status, marketUndoTransition(actState, { type: 'edit' }), marketUndoTransition(restState, { type: 'edit' })]).toEqual(['action', 'restored', null, null]);

    const mergeSnap = createMarketUndoSnapshot({ action: { type: 'merge-edit', edited: 1 }, config: defaultMarketConfig(), active: 1, baseOpen: { 0: false, 1: false }, lastFields: { 0: 'a', 1: 'b' }, expectedSearch: '?v=1', startKey: 'm' });
    const mergeAct = marketUndoTransition(null, { type: 'snapshot', snapshot: mergeSnap });
    const mergeRest = marketUndoTransition(mergeAct, { type: 'undo', expectedSearch: '?v=1&m' });
    expect([mergeAct?.status, mergeAct?.action.type, mergeRest?.status]).toEqual(['action', 'merge-edit', 'restored']);

    const canMerge = (a: MarketPlan, b: MarketPlan) => shouldMergeMarketComparison([a, b], [calculateMarket(a), calculateMarket(b)]);
    expect([canMerge(plan(), plan()), canMerge(plan({ civ: 'Saracens' }), plan({ civ: 'Saracens' })), canMerge(plan(), plan({ civ: 'Franks' })), canMerge(plan({ stock: { Gold: '' } }), plan())]).toEqual([
      true, true, false, false,
    ]);
  });

  it('下一组差额派生覆盖买入与卖出六态、精确文案和顶部对照显隐', () => {
    const cases: [string, MarketPlan, object][] = [
      [
        '买入刚好够',
        plan({ stock: { Gold: '121' } }),
        {
          state: 'exact', tone: 'good', required: 152, available: 152, margin: 0, shortfall: 0, surplus: 0, checkResource: 'Gold',
          conclusion: '可再买 1 组 · 刚好够', support: '再买 100 食物 · 买价 152 金 · 现有 152 金',
        },
      ],
      [
        '买入有盈余',
        plan({ stock: { Gold: '200' } }),
        {
          state: 'surplus', tone: 'good', required: 152, available: 231, margin: 79, shortfall: 0, surplus: 79, checkResource: 'Gold',
          conclusion: '可再买 1 组 · 余 79 金', support: '再买 100 食物 · 买价 152 金 · 现有 231 金',
        },
      ],
      [
        '买入缺金',
        plan({ stock: { Gold: '120' } }),
        {
          state: 'shortfall', tone: 'warn', required: 152, available: 151, margin: -1, shortfall: 1, surplus: 0, checkResource: 'Gold',
          conclusion: '再买 1 组还缺 1 金', support: '再买 100 食物 · 买价 152 金 · 现有 151 金',
        },
      ],
      [
        '卖出刚好够',
        plan({ stock: { Food: '200' }, orders: [{ resource: 'Food', direction: 'sell', lots: '1' }] }),
        {
          state: 'exact', tone: 'good', required: 100, available: 100, margin: 0, shortfall: 0, surplus: 0, checkResource: 'Food',
          conclusion: '可再卖 1 组 · 刚好够', support: '再卖 100 食物 · 可换 79 金 · 现有 100 食物',
        },
      ],
      [
        '卖出有盈余',
        plan({ stock: { Wood: '250' }, orders: [{ resource: 'Wood', direction: 'sell', lots: '1' }] }),
        {
          state: 'surplus', tone: 'good', required: 100, available: 150, margin: 50, shortfall: 0, surplus: 50, checkResource: 'Wood',
          conclusion: '可再卖 1 组 · 余 50 木材', support: '再卖 100 木材 · 可换 69 金 · 现有 150 木材',
        },
      ],
      [
        '卖出缺资源',
        plan({ stock: { Stone: '200' }, orders: [{ resource: 'Stone', direction: 'sell', lots: '2' }] }),
        {
          state: 'shortfall', tone: 'warn', required: 100, available: 0, margin: -100, shortfall: 100, surplus: 0, checkResource: 'Stone',
          conclusion: '再卖 1 组还缺 100 石料', support: '再卖 100 石料 · 可换 88 金 · 现有 0 石料',
        },
      ],
    ];
    for (const [label, input, expected] of cases) {
      const { conclusion, support, ...scalar } = expected as { conclusion: string; support: string };
      const preview = marketCompletionPreview(input, calculateMarket(input));
      expect(preview, label).toMatchObject(scalar);
      expect(preview?.copy.conclusion, label).toBe(conclusion);
      expect(preview?.copy.support, label).toBe(support);
    }
    const exact = marketCompletionPreview(cases[0]![1] as MarketPlan, calculateMarket(cases[0]![1] as MarketPlan))!;
    expect(exact.copy.conclusionParts.filter((part) => part.numeric).map((part) => part.text)).toEqual(['1 组']);
    expect(exact.copy.supportParts.filter((part) => part.numeric).map((part) => part.text)).toEqual(['100 食物', '152 金', '152 金']);

    const show = (a: MarketPlan, b: MarketPlan) => shouldShowMarketNextComparison([a, b], [calculateMarket(a), calculateMarket(b)]);
    const fullA = plan({ stock: { Gold: '121' } });
    const fullB = plan();
    const partial = plan({ stock: { Stone: '100' } });
    expect([
      show(fullA, fullB),
      show(plan(), plan()),
      show(fullA, partial),
      show(fullA, plan({ orders: [] })),
      show(fullA, plan({ stock: { Gold: '' } })),
    ]).toEqual([true, false, false, false, false]);
  });
});

describe('市场交易费/进贡税真源交叉一致性与建筑/科技页互链', () => {
  beforeAll(async () => {
    await loadCore();
  });

  it('marketFeeFacts 与 MARKET_DATA 交叉一致、畸形回退与三科技/市场页互链 SSR', () => {
    const facts = marketFeeFacts();
    expect([UGC_DEFAULT_RATE, exportHasMarketBaseline(DAT, liveEco), facts.baselineExported, MARKET_DATA.baseFee, MARKET_DATA.guilds.fee, MARKET_DATA.uniqueFees.Hindustanis?.fee, MARKET_DATA.civFees.Saracens?.fee]).toEqual([
      0.3, false, false, facts.tradeDefault?.value, facts.guilds?.value, facts.hindustanisGtr?.value, facts.saracens?.value,
    ]);
    expect([GRAND_TRUNK_ROAD_TECH_ID, HINDUSTANIS_EN, MARKET_FEE_TECH_IDS]).toEqual([506, 'Hindustanis', [15, 23, 17]]);
    expect([facts.guilds, facts.coinage, facts.banking, facts.hindustanisGtr, facts.saracens]).toEqual([
      { res: 78, value: 0.15, percent: formatMarketPercent(0.15) },
      { res: 46, value: 0.2, percent: formatMarketPercent(0.2) },
      { res: 46, value: 0, percent: formatMarketPercent(0) },
      { res: 78, value: 0.1, percent: formatMarketPercent(0.1), tech: 506 },
      { res: 78, value: 0.05, percent: formatMarketPercent(0.05), tech: SARACEN_MARKET_TECH },
    ]);

    const fakeDat = structuredClone(DAT) as DatFile;
    const fakeEco = structuredClone(ECO) as MarketEco;
    fakeDat.techs.Guilds!.eco.find((e) => e.res === 78)!.v = 0.2;
    (fakeEco.ecoTechs?.['15']?.effects as { res?: number; v?: number }[]).find((e) => e.res === 78)!.v = 0.2;
    expect([marketFeeFacts(fakeDat, fakeEco).guilds?.value, MARKET_DATA.guilds.fee]).toEqual([0.2, 0.15]);

    const shiftedDat = structuredClone(DAT);
    shiftedDat.techs.Guilds!.eco.find((e) => e.res === 78)!.v = 0.12;
    const dupGuildsDat = structuredClone(DAT);
    dupGuildsDat.techs.Guilds!.eco.push({ res: 78, op: 'set', v: 0.15, name: '资源78' });
    const missingSarEco = structuredClone(liveEco);
    missingSarEco.civEco = { ...missingSarEco.civEco, [SARACENS_EN]: [] };
    const missingGtrEco = structuredClone(liveEco);
    missingGtrEco.civEcoTechs = { ...missingGtrEco.civEcoTechs, '506': undefined };
    const shiftedGtrEco = structuredClone(liveEco);
    (shiftedGtrEco.civEcoTechs?.['506']?.effects as { res?: number; v?: number }[]).find((e) => e.res === 78)!.v = 0.12;
    const shiftedGtrDat = structuredClone(DAT);
    shiftedGtrDat.techs['Grand Trunk Road']!.eco.find((e) => e.res === 78)!.v = 0.12;
    const dupGtrDat = structuredClone(DAT);
    dupGtrDat.techs['Grand Trunk Road']!.eco.push({ res: 78, op: 'set', v: 0.1, name: '资源78' });
    const nonSetGtrDat = structuredClone(DAT);
    nonSetGtrDat.techs['Grand Trunk Road']!.eco.find((e) => e.res === 78)!.op = 'add';
    const nanGtrDat = structuredClone(DAT);
    nanGtrDat.techs['Grand Trunk Road']!.eco.find((e) => e.res === 78)!.v = Number.NaN;
    expect([
      marketFeeFacts(shiftedDat, structuredClone(liveEco)).guilds,
      marketFeeFacts(dupGuildsDat, liveEco).guilds,
      marketFeeFacts(DAT, missingSarEco).saracens,
      marketFeeFacts(DAT, missingGtrEco).hindustanisGtr,
      marketFeeFacts(DAT, shiftedGtrEco).hindustanisGtr,
      marketFeeFacts(shiftedGtrDat, liveEco).hindustanisGtr,
      marketFeeFacts(dupGtrDat, liveEco).hindustanisGtr,
      marketFeeFacts(nonSetGtrDat, liveEco).hindustanisGtr,
      marketFeeFacts(nanGtrDat, liveEco).hindustanisGtr,
    ]).toEqual([null, null, null, null, null, null, null, null, null]);

    const baseDat = structuredClone(DAT);
    baseDat.techs['Grand Trunk Road']?.eco.push({ res: 46, op: 'set', v: 0.3, name: '资源46' });
    expect(marketFeeFacts(baseDat, liveEco)).toMatchObject({ baselineExported: true, tradeDefault: null, tributeDefault: null });

    const feesHtml = renderToStaticMarkup(createElement(StaticRouter, { location: `/building/${MARKET_BUILDING_ID}` }, createElement(MarketFees, { buildingId: MARKET_BUILDING_ID })));
    const tradeSteps = [...(feesHtml.match(/<dl[^>]*data-t="market-fee-trade"[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? '').matchAll(/data-step="([^"]+)"/g)].map((m) => m[1]);
    expect(tradeSteps).toEqual(['trade-default', 'guilds', 'hindustanis-gtr', 'saracens']);
    expect([
      cell(feesHtml, 'market-fee-trade', 'trade-default'),
      cell(feesHtml, 'market-fee-trade', 'guilds'),
      cell(feesHtml, 'market-fee-trade', 'hindustanis-gtr'),
      cell(feesHtml, 'market-fee-trade', 'saracens'),
      cell(feesHtml, 'market-fee-tribute', 'tribute-default'),
      cell(feesHtml, 'market-fee-tribute', 'coinage'),
      cell(feesHtml, 'market-fee-tribute', 'banking'),
    ]).toEqual(['30%', '15%', '10%', '5%', '30%', '20%', '0%']);
    const gtrRow = feesHtml.match(/<div[^>]*data-step="hindustanis-gtr"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(visible(gtrRow)).toContain('印度斯坦（大干道）');
    expect(visible(feesHtml)).toContain(`UGC #78 / #46（核对 ${UGC_MARKET_CHECKED}）`);
    const exportText = (html: string) => visible(html.match(/<p[^>]*data-t="market-fee-export"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '');
    expect(exportText(feesHtml)).toBe('研究行会可降低交易费。印度斯坦研究城堡时代特色科技「大干道」后，交易费降至 10%。萨拉森自带交易费减免。铸币术降低进贡税，银行业免除进贡税。以上效果来自游戏数据（DE 更新 188329）。');
    const nullGtrHtml = renderToStaticMarkup(createElement(StaticRouter, { location: `/building/${MARKET_BUILDING_ID}` }, createElement(MarketFees, { buildingId: MARKET_BUILDING_ID, facts: { ...facts, hindustanisGtr: null } })));
    expect([cell(nullGtrHtml, 'market-fee-trade', 'hindustanis-gtr'), exportText(nullGtrHtml)]).toEqual([
      '待确认',
      '研究行会可降低交易费。印度斯坦研究「大干道」后的交易费待确认。萨拉森自带交易费减免。铸币术降低进贡税，银行业免除进贡税。以上效果来自游戏数据（DE 更新 188329）。',
    ]);
    const nullPatchHtml = renderToStaticMarkup(createElement(StaticRouter, { location: `/building/${MARKET_BUILDING_ID}` }, createElement(MarketFees, { buildingId: MARKET_BUILDING_ID, facts: { ...facts, patch: null } })));
    expect(exportText(nullPatchHtml)).toBe('研究行会可降低交易费。印度斯坦研究城堡时代特色科技「大干道」后，交易费降至 10%。萨拉森自带交易费减免。铸币术降低进贡税，银行业免除进贡税。以上效果来自游戏数据（版本待确认）。');
    const toolRow = feesHtml.match(/<div[^>]*class="community-tool-row ds-row-wrap"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
    const toolLinks = [...toolRow.matchAll(/<a[^>]*class="([^"]*)"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], m[2], visible(m[3]!)]);
    expect(toolLinks.map(([, href, label]) => [href, label])).toEqual([
      ['/market', '前往市场买卖预算'],
      ['/tech/15', '行会'],
      ['/tech/506', '大干道'],
      ['/tech/23', '铸币术'],
      ['/tech/17', '银行业'],
      ['/civ/Saracens', '萨拉森'],
      ['https://ugc.aoe2.rocks/general/resources/resources/', 'UGC 资源表'],
    ]);
    expect(toolLinks.filter(([cls]) => cls!.includes('market-budget-primary'))).toHaveLength(1);
    expect(feesHtml).toContain(`id="${MARKET_FEE_ANCHOR}"`);
    expect(feesHtml).not.toContain('<table');

    const renderPage = (path: string, routePath: string, Comp: typeof BuildingDetail | typeof TechDetail) =>
      renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Routes, null, createElement(Route, { path: routePath, element: createElement(Comp) }))));
    expect([renderPage(`/building/${MARKET_BUILDING_ID}`, '/building/:id', BuildingDetail).includes('data-t="market-fees"'), renderPage('/building/12', '/building/:id', BuildingDetail).includes('data-t="market-fees"')]).toEqual([true, false]);
    for (const tid of [GUILDS_TECH_ID, COINAGE_TECH_ID, BANKING_TECH_ID]) {
      expect(renderPage(`/tech/${tid}`, '/tech/:id', TechDetail)).toContain('href="/building/84#market-fees"');
    }
    expect(renderPage('/tech/101', '/tech/:id', TechDetail)).not.toContain('data-t="market-fee-tech-links"');
    expect(renderToStaticMarkup(createElement(StaticRouter, { location: '/tech/15' }, createElement(MarketFeeTechLinks, { techId: 15 })))).toContain('href="/building/84#market-fees"');
  });
});
