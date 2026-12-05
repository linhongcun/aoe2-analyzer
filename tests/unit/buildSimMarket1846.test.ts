import { describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import { buildOrders } from '../../src/data/buildOrders';
import { checkShape, type BuildOrder, type Step } from '../../src/domain/buildOrder';
import { IRRELEVANT_RES, simSupport, simulateBuild, type EcoData, type Stock } from '../../src/domain/buildSim';
import { createSimMarketState, resolveSimMarketFee } from '../../src/domain/buildSimMarket';
import { calculateMarket, defaultMarketPlan } from '../../src/domain/market';
import { bottleneckLabel, prereqDetail } from '../../src/features/builds/timelineModel';

const eco = ecoRaw as unknown as EcoData;
const SOURCE = { title: 'test', url: 'https://example.com', author: 'test', accessed: '2026-12-05' };

function makeBo(steps: Step[], targetAge: 2 | 3 | 4 = 2, targetVils = 3): BuildOrder {
  return {
    id: 'market-probe',
    name: { zh: '市场探针', en: 'market probe' },
    style: 'other',
    civs: [],
    map: '阿拉伯半岛',
    difficulty: 'beginner',
    target: { age: targetAge, vils: targetVils },
    summary: 'test',
    sources: [SOURCE],
    license: 'MIT',
    review: { status: 'draft' },
    steps,
  };
}

describe('issue 1846 开局内市场买卖同源结算与前置门控', () => {
  it('6 组市场逐笔报价与 partial-stop 与 src/domain/market.ts 逐整数完全一致', () => {
    const runSeq = (civ: string, doneTechs: number[], stock: Stock, orders: { resource: 'Food' | 'Wood' | 'Stone'; direction: 'buy' | 'sell'; lots: number }[]) => {
      const state = createSimMarketState();
      const s: Stock = { ...stock };
      const done = new Set(doneTechs);
      for (const o of orders) {
        const res = state.execute({ step: 0, at: 100, resource: o.resource, direction: o.direction, lots: o.lots, civ, doneTechs: done, stock: s });
        if (res.failure) break;
      }
      return { state, stock: s, fee: resolveSimMarketFee(civ, done) };
    };

    // 1. 萨拉森 300 金买 2 手石（5%）：-137, -139 -> 24 金 200 石
    const sarBuy = runSeq('Saracens', [], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    expect(sarBuy.fee).toBe(0.05);
    expect(sarBuy.state.failures).toEqual([]);
    expect(sarBuy.state.trades.map((t) => t.goldDelta)).toEqual([-137, -139]);
    expect(sarBuy.stock).toEqual({ food: 0, wood: 0, gold: 24, stone: 200 });
    expect(sarBuy.state.base.Stone).toBe(134);
    expect(sarBuy.state.trades[1]!.nextQuote.buy).toBe(141);

    // 2. 不列颠 300 金买 2 手石（30%）：第 1 手 -169，第 2 手需 172 差 41 金当手即停
    const britBuy = runSeq('Britons', [], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    expect(britBuy.fee).toBe(0.3);
    expect(britBuy.state.trades.map((t) => t.goldDelta)).toEqual([-169]);
    expect(britBuy.stock).toEqual({ food: 0, wood: 0, gold: 131, stone: 100 });
    expect(britBuy.state.base.Stone).toBe(132);
    expect(britBuy.state.failures[0]).toMatchObject({
      reason: 'insufficient_stock',
      executedLots: 1,
      failedLot: 2,
      shortfallResource: 'gold',
      needed: 172,
      available: 131,
      shortfall: 41,
      basePriceUnchanged: 132,
    });

    // 与独立 #/market 同源比对
    const refBrit = calculateMarket({
      ...defaultMarketPlan(),
      civ: 'Britons',
      stock: { Food: '0', Wood: '0', Gold: '300', Stone: '0' },
      orders: [{ resource: 'Stone', direction: 'buy', lots: '2' }],
    });
    expect(britBuy.stock.gold).toBe(refBrit.stock.Gold);
    expect(britBuy.stock.stone).toBe(refBrit.stock.Stone);
    expect(britBuy.state.failures[0]?.needed).toBe(refBrit.failure?.needed);

    // 3. 不列颠 200 石卖 2 手石 + 买 1 手食 -> 100 食 31 金 0 石
    const britSell = runSeq('Britons', [], { food: 0, wood: 0, gold: 0, stone: 200 }, [
      { resource: 'Stone', direction: 'sell', lots: 2 },
      { resource: 'Food', direction: 'buy', lots: 1 },
    ]);
    expect(britSell.state.trades.map((t) => t.goldDelta)).toEqual([91, 90, -150]);
    expect(britSell.stock).toEqual({ food: 100, wood: 0, gold: 31, stone: 0 });

    // 4. 萨拉森 200 石卖 2 手石 + 买 1 手食 -> 100 食 125 金 0 石
    const sarSell = runSeq('Saracens', [], { food: 0, wood: 0, gold: 0, stone: 200 }, [
      { resource: 'Stone', direction: 'sell', lots: 2 },
      { resource: 'Food', direction: 'buy', lots: 1 },
    ]);
    expect(sarSell.state.trades.map((t) => t.goldDelta)).toEqual([124, 122, -121]);
    expect(sarSell.stock).toEqual({ food: 100, wood: 0, gold: 125, stone: 0 });

    // 5. 行会 15（15%）300 金买 2 手石：第 1 手 -150，第 2 手差 2 金停手 -> 150 金 100 石
    const guildsBuy = runSeq('Britons', [15], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    expect(guildsBuy.fee).toBe(0.15);
    expect(guildsBuy.state.trades.map((t) => t.goldDelta)).toEqual([-150]);
    expect(guildsBuy.stock).toEqual({ food: 0, wood: 0, gold: 150, stone: 100 });
    expect(guildsBuy.state.failures[0]?.shortfall).toBe(2);

    // 6. 印度斯坦大干道 506（10%，不与行会叠乘）300 金买 2 手石：-143, -145 -> 12 金 200 石
    const hindBuy = runSeq('Hindustanis', [506, 15], { food: 0, wood: 0, gold: 300, stone: 0 }, [{ resource: 'Stone', direction: 'buy', lots: 2 }]);
    expect(hindBuy.fee).toBe(0.1);
    expect(hindBuy.state.trades.map((t) => t.goldDelta)).toEqual([-143, -145]);
    expect(hindBuy.stock).toEqual({ food: 0, wood: 0, gold: 12, stone: 200 });
  });

  it('无市场快速失败、市场在建等待前置并准确渲染 prereqDetail、完工立即成交', () => {
    const noMarketBo = makeBo([
      { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
      { vils: 6, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 68 }, { type: 'build', building: 562 }], note: '黑暗双建筑' },
      { vils: 6, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: 6, phase: 'feudal', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 1 }], note: '无市场卖石' },
    ], 2, 6);
    const tlNo = simulateBuild(noMarketBo, 'Britons', eco, {}, { walkTiles: 4, autoHouses: true });
    expect(tlNo.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    expect(tlNo.marketTrades).toBeUndefined();
    expect(tlNo.marketFailures?.[0]?.reason).toBe('missing_market');
    const missingAnom = tlNo.steps[3]!.anomalies.find((a) => a.type === 'prereq_wait')!;
    expect(prereqDetail(missingAnom)).toBe('未成交：流程中尚未建造市场');
    expect(bottleneckLabel(missingAnom)).toBe('未成交：流程中尚未建造市场');

    // 市场在建等待完工后再卖石
    const waitMarketBo = makeBo([
      { vils: 3, actions: [{ type: 'gather', task: 'wood', count: 2 }, { type: 'gather', task: 'hunt', count: 1 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
      { vils: 6, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'build', building: 68 }, { type: 'build', building: 562 }], note: '磨坊伐木场' },
      { vils: 6, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: 6, phase: 'feudal', actions: [{ type: 'build', building: 84 }, { type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 2 }], note: '建市场并卖石' },
    ]);
    const tlWait = simulateBuild(waitMarketBo, 'Saracens', eco, {}, { walkTiles: 4, autoHouses: true });
    const marketDone = tlWait.buildingsDone.find((b) => b.building === 84)!.at;
    expect(tlWait.marketTrades?.length).toBe(2);
    expect(tlWait.marketTrades![0]!.at).toBeGreaterThanOrEqual(marketDone - 0.1);
    expect(tlWait.marketTrades![0]!.fee).toBe(0.05);
    const waitAnom = tlWait.steps[3]!.anomalies.find((a) => a.type === 'prereq_wait')!;
    expect(prereqDetail(waitAnom)).toContain('等市场建成');
    expect(prereqDetail(waitAnom)).not.toContain('升城堡需先建完');
  });

  it('研究建筑完工门控（47 大学 / 506 城堡 / 15 市场）与穆伊斯卡到帝免费行会 15', () => {
    // 缺大学直接研化学 47 -> 快速失败且不入 doneTechs，后续训练 5 火枪手同样快速失败
    const badChem = makeBo(
      [
        { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
        { vils: 10, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'gather', task: 'wood', count: 2 }, { type: 'gather', task: 'gold', count: 2 }, { type: 'build', building: 68 }, { type: 'build', building: 562 }, { type: 'build', building: 584 }], note: '三营地' },
        { vils: 10, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
        { vils: 10, phase: 'feudal', actions: [{ type: 'build', building: 12 }, { type: 'build', building: 87 }, { type: 'build', building: 103 }], note: '封建建筑' },
        { vils: 10, phase: 'castle-click', actions: [{ type: 'ageUp', age: 3 }], note: '点城' },
        { vils: 10, phase: 'castle', actions: [{ type: 'build', building: 104 }, { type: 'build', building: 49 }], note: '升帝前置不含大学' },
        { vils: 10, phase: 'imperial-click', actions: [{ type: 'ageUp', age: 4 }], note: '点帝' },
        { vils: 10, phase: 'imperial', actions: [{ type: 'research', tech: 47 }, { type: 'train', unit: 5, count: 1 }], note: '无大学研化学并训火枪' },
      ],
      4,
      10,
    );
    const tlBad = simulateBuild(badChem, 'Franks', eco, {}, { walkTiles: 4, autoHouses: true });
    expect(tlBad.anomalies.some((a) => a.type === 'timeout')).toBe(false);
    expect(tlBad.steps[7]!.anomalies.some((a) => a.reasonZh.includes('尚未建造大学'))).toBe(true);
    expect(tlBad.steps[7]!.anomalies.some((a) => a.reasonZh.includes('未完成解锁科技：化学'))).toBe(true);

    // 穆伊斯卡到帝自动免费行会 15 -> 市场交易费率自动切 15%
    const muiscaBo = makeBo(
      [
        { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 2 }, { type: 'gather', task: 'wood', count: 1 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
        { vils: 10, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'gather', task: 'wood', count: 2 }, { type: 'gather', task: 'gold', count: 2 }, { type: 'build', building: 68 }, { type: 'build', building: 562 }, { type: 'build', building: 584 }], note: '黑暗' },
        { vils: 10, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
        { vils: 10, phase: 'feudal', actions: [{ type: 'build', building: 84 }, { type: 'build', building: 103 }], note: '市场铁匠' },
        { vils: 10, phase: 'castle-click', actions: [{ type: 'ageUp', age: 3 }], note: '点城' },
        { vils: 10, phase: 'castle', actions: [{ type: 'build', building: 209 }, { type: 'build', building: 104 }], note: '大学修道院' },
        { vils: 10, phase: 'imperial-click', actions: [{ type: 'ageUp', age: 4 }], note: '点帝' },
        { vils: 10, phase: 'imperial', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 1 }], note: '到帝免费行会卖石' },
      ],
      4,
      10,
    );
    const tlMuisca = simulateBuild(muiscaBo, 'Muisca', eco, {}, { walkTiles: 4, autoHouses: true });
    expect(tlMuisca.marketTrades?.length).toBe(1);
    expect(tlMuisca.marketTrades![0]!.fee).toBe(0.15);
  });

  it('coverage res 78 已处理、瞿折罗允许 marketTrade、checkShape 拦截非法 lots、5 参零回归与 includeAgeClickPop', () => {
    expect(IRRELEVANT_RES[78]).toBeUndefined();
    expect(IRRELEVANT_RES[32]).toContain('直帝开局人口远低于 200');
    expect(IRRELEVANT_RES[266]).toContain('纸币');

    const boWithMarket = makeBo([
      { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: 3, phase: 'feudal', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 1 }], note: '卖石' },
    ]);
    expect(simSupport(eco, 'Gurjaras', [boWithMarket]).supported).toBe(true);
    expect(simSupport(eco, 'Saracens', [boWithMarket]).supported).toBe(true);

    const badLotsBo = makeBo([
      { vils: 3, actions: [{ type: 'gather', task: 'hunt', count: 3 }, { type: 'build', building: 70 }], note: '盖房', houseText: ['盖房'] },
      { vils: 3, phase: 'feudal-click', actions: [{ type: 'ageUp', age: 2 }], note: '点封' },
      { vils: 3, phase: 'feudal', actions: [{ type: 'marketTrade', resource: 'Stone', direction: 'sell', lots: 11 }], note: '超限' },
    ]);
    expect(checkShape(badLotsBo).some((e) => e.includes('marketTrade'))).toBe(true);

    // 8 套模板 5 参不写入 clickVils/clickPop，传入 { includeAgeClickPop: true } 正确返回且不崩溃
    const sample = buildOrders[0]!;
    const legacyTl = simulateBuild(sample, 'Britons', eco, {}, { walkTiles: 4 });
    expect(legacyTl.ageUps[0]?.clickVils).toBeUndefined();
    expect(legacyTl.marketTrades).toBeUndefined();
    const withPop = simulateBuild(sample, 'Britons', eco, {}, { walkTiles: 4 }, { includeAgeClickPop: true });
    expect(withPop.ageUps[0]?.clickVils).toBe(sample.target.vils);
    expect(withPop.ageUps[0]?.clickPop).toBeGreaterThanOrEqual(sample.target.vils + 1);
  });
});
