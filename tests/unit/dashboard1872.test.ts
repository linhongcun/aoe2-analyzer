import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import type { Core } from '../../src/data/core';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { bonusLevel } from '../../src/domain/bonusUsage';
import type { CivEvaluationData } from '../../src/domain/civEvaluationTypes';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import { buildDuelHref, evaluateCombatSide } from '../../src/domain/dashboardCombatBreakpoints';
import {
  computeHybridMapFoodSummary,
  computeNonVillagerPopHighlights,
  computePassiveGoldRanking,
  computePopGatherEfficiency,
  computeSingleRelicBenchmark,
  computeThreeRelicProductionMap,
} from '../../src/domain/dashboardEconomyPassive';
import { formatSignedTenth } from '../../src/domain/dashboardRank';
import { computeLandEcoCliff, computeNoGoldEcoShift } from '../../src/domain/dashboardWindows';
import { damagePerHit, oneVOneFight, oneWay } from '../../src/domain/duel';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { normalizeProductionSupplyForContext } from '../../src/domain/productionSupplyCodec';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { canonicalizeDuelSide, isUnavail, resolve as resolveDuelSide } from '../../src/features/duel/logic/duelSide';
import AgeWindowsSection from '../../src/features/dashboard/views/AgeWindowsSection';
import { CombatBreakpointsSection } from '../../src/features/dashboard/views/CombatBreakpointsSection';
import { CombatMechanismsSection } from '../../src/features/dashboard/views/CombatMechanismsSection';
import NoGoldEcoShiftSection from '../../src/features/dashboard/views/NoGoldEcoShiftSection';
import EconomyPopHybridSection from '../../src/features/dashboard/views/economy/EconomyPopHybridSection';
import EconomyRelicSection from '../../src/features/dashboard/views/economy/EconomyRelicSection';
import { NumText } from '../../src/features/dashboard/views/economy/economyShared';
import { formatSourceLabel } from '../../src/features/duel/components/DamageBreakdown';
import { DASHBOARD_BANNED_TERMS } from './dashboard1807.test';

const FORBIDDEN_TRAP_MINUTES = `${95}.${6}`;

const readSlice = (name: string) => JSON.parse(readFileSync(`data/game/${name}`, 'utf8')) as CivEvaluationData;

let core: Core;
let trees: Trees;
let relicData: RelicIncomeData;
let a2Full: CivEvaluationData;
let a3Full: CivEvaluationData;
let a4Full: CivEvaluationData;
let a2None: CivEvaluationData;
let a3None: CivEvaluationData;
let a4None: CivEvaluationData;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
  relicData = RELIC_INCOME_RAW;
  a2Full = readSlice('civ_evaluation_a2_full.json');
  a3Full = readSlice('civ_evaluation_a3_full.json');
  a4Full = readSlice('civ_evaluation.json');
  a2None = readSlice('civ_evaluation_a2_none.json');
  a3None = readSlice('civ_evaluation_a3_none.json');
  a4None = readSlice('civ_evaluation_a4_none.json');
}, 30000);

function textOf(view: ReactTestRenderer): string {
  const walk = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(walk).join('');
    const children = (node as { children?: unknown }).children;
    return Array.isArray(children) ? children.map(walk).join('') : '';
  };
  return walk(view.toJSON());
}

function assertProductionHrefValid(href: string, opts?: { relicData?: RelicIncomeData }) {
  expect(href).toMatch(/^\/production\?/);
  const query = href.split('?')[1] ?? '';
  const decoded = decodeProduction(query);
  expect(decoded.errors, href).toEqual([]);
  expect(decoded.config.rows.length, href).toBeGreaterThan(0);
  const normalized = normalizeProductionSupplyForContext({ core, trees }, decoded.config);
  expect(normalized.supplyNotices, href).toEqual([]);
  const result = calculateProduction({ core, trees }, normalized.config, opts);
  expect(result.errors, href).toEqual([]);
  return result;
}

describe('issue 1872 economy 05 & 06 pure domain derivations', () => {
  it('05 单件圣物基准、按经济人口 4 项可再生源排序与 3 圣物 5 组产线收支全部闭环', () => {
    const ctx = { core, trees };
    const single = computeSingleRelicBenchmark(relicData);
    expect(single.genericGold).toBeCloseTo(30, 5);
    expect(single.aztecsGold).toBeCloseTo(39.9, 5);
    expect(single.hindustanisGtrGold).toBeCloseTo(33, 5);
    expect(single.burgundiansGold).toBeCloseTo(30, 5);
    expect(single.burgundiansFood).toBeCloseTo(20, 5);
    expect(single.atheismGold).toBeCloseTo(15, 5);
    expect(single.atheismMultiplier).toBeCloseTo(0.5, 5);

    const passive = computePassiveGoldRanking(ctx);
    expect(passive.map((r) => r.item.key)).toEqual(['feitoria', 'varangian-trap', 'paper-money', 'vineyards']);
    expect(passive[0]!.item.goldPerPopPerMin).toBeCloseTo(3.0, 2);
    expect(passive[0]!.item.subMetricText).toBe('整座 60 金/分');
    expect(passive[0]!.item.detailNote).toBe('同时自动产出 96 食/座/分、42 木/座/分与 18 石/座/分，无需采点或往返路程。');
    const feitView = create(h(NumText, { text: passive[0]!.item.detailNote }));
    expect(
      feitView.root
        .findAll((node) => node.type === 'span' && node.props.className === 'num nw')
        .map((node) => node.children.join('')),
    ).toEqual(['96 食/座/分', '42 木/座/分', '18 石/座/分']);
    feitView.unmount();
    expect(passive[1]!.item.goldPerPopPerMin).toBeCloseTo(2.4632, 3);
    expect(passive[1]!.item.conditionalEstimate?.goldPerSupplyPopPerMin).toBeCloseTo(2.2145, 3);
    expect(passive[2]!.item.goldPerPopPerMin).toBeCloseTo(1.1869, 3);
    expect(passive[3]!.item.goldPerPopPerMin).toBeCloseTo(1.1378, 3);
    for (const row of passive) assertProductionHrefValid(row.item.href, { relicData });

    const map = computeThreeRelicProductionMap(ctx, relicData);
    expect(map.baselineGoldPerMin).toBeCloseTo(90, 5);
    expect(map.pureRelicItems).toHaveLength(4);
    expect(map.jointSupplyItems).toHaveLength(1);

    const rom = map.pureRelicItems.find((i) => i.id === 'romans-scorpion')!;
    expect(rom.primaryGoldSpend).toBeCloseTo(75, 2);
    expect(rom.primaryGoldBalance).toBeCloseTo(15, 2);
    expect(rom.comparisonGoldBalance).toBeCloseTo(-60, 2);
    expect(rom.fullPremiseNote).toContain('5.05');
    expect(rom.fullPremiseNote).toContain('6 名伐木工');

    const pol = map.pureRelicItems.find((i) => i.id === 'poles-cavalier')!;
    expect(pol.primaryGoldSpend).toBeCloseTo(79.8, 2);
    expect(pol.primaryGoldBalance).toBeCloseTo(10.2, 2);

    const burg = map.pureRelicItems.find((i) => i.id === 'burgundians-hc')!;
    expect(burg.primaryGoldSpend).toBeCloseTo(88.24, 2);
    expect(burg.primaryGoldBalance).toBeCloseTo(1.76, 2);
    expect(burg.comparisonGoldBalance).toBeCloseTo(-25.63, 2);

    const guard = map.pureRelicItems.find((i) => i.id === 'varangians-guard')!;
    expect(guard.unitCostMeta).toContain('兵营');
    expect(guard.href).toContain('2704%3A12%3A1');
    expect(guard.primaryGoldSpend).toBeCloseTo(90, 2);
    expect(guard.primaryGoldBalance).toBeCloseTo(0, 5);
    expect(guard.comparisonGoldBalance).toBeCloseTo(-29.7, 2);

    const joint = map.jointSupplyItems[0]!;
    expect(joint.primaryGoldSpend).toBeCloseTo(190.83, 2);
    expect(joint.primaryGoldInflow).toBeCloseTo(190.99, 2);
    expect(joint.primaryGoldBalance).toBeCloseTo(0.16, 2);
    expect(joint.fullPremiseNote).toContain('41 艘');
    expect(joint.fullPremiseNote).toContain('4.6 名');

    for (const item of [...map.pureRelicItems, ...map.jointSupplyItems]) {
      assertProductionHrefValid(item.href, { relicData });
      if (item.comparisonHref) assertProductionHrefValid(item.comparisonHref, { relicData });
    }
  }, 30000);

  it('06 56 国 200 人口四资源排行、非村民分栏、混合图木耗（P2-1/P2-2）与深海鱼航距全部准确', () => {
    const ctx = { core, trees };
    const pop = computePopGatherEfficiency(ctx);

    expect(pop.Wood.ranked).toHaveLength(56);
    expect(pop.Wood.ranked[0]!.item.civ).toBe('Bengalis');
    expect(pop.Wood.ranked[0]!.item.perPopRatePerMin).toBeCloseTo(34.29, 2);
    expect(pop.Wood.collapsed.baselineGroup?.count).toBe(34);

    expect(pop.Gold.ranked[0]!.item.civ).toBe('Turks');
    expect(pop.Gold.ranked[0]!.item.perPopRatePerMin).toBeCloseTo(31.29, 2);
    expect(pop.Gold.ranked[1]!.item.civ).toBe('Bengalis');
    expect(pop.Gold.ranked[1]!.item.perPopRatePerMin).toBeCloseTo(28.79, 2);
    expect(pop.Gold.ranked[4]!.item.civ).toBe('Hindustanis');
    expect(pop.Gold.ranked[4]!.item.perPopRatePerMin).toBeCloseTo(28.11, 2);
    expect(pop.Gold.collapsed.baselineGroup?.count).toBe(35);

    expect(pop.Food.ranked[0]!.item.civ).toBe('Slavs');
    expect(pop.Food.ranked[0]!.item.perPopRatePerMin).toBeCloseTo(34.41, 2);
    expect(pop.Food.ranked[1]!.item.civ).toBe('Bengalis');
    expect(pop.Food.ranked[1]!.item.perPopRatePerMin).toBeCloseTo(33.5, 2);
    const khmerFood = pop.Food.ranked.find((r) => r.item.civ === 'Khmer')!;
    expect(khmerFood.rank).toBe(7);
    expect(khmerFood.item.perPopRatePerMin).toBeCloseTo(30.21, 2);
    expect(pop.Food.collapsed.baselineGroup?.count).toBe(47);

    expect(pop.Stone.ranked[0]!.item.civ).toBe('Koreans');
    expect(pop.Stone.ranked[0]!.item.perPopRatePerMin).toBeCloseTo(28.9, 2);
    expect(pop.Stone.collapsed.baselineGroup?.count).toBe(33);

    for (const res of ['Wood', 'Gold', 'Food', 'Stone'] as const) {
      for (const row of pop[res].ranked) assertProductionHrefValid(row.item.href);
    }

    const hl = computeNonVillagerPopHighlights(ctx);
    expect(hl.georgians.baseWoodPerMin).toBeCloseTo(28.49, 2);
    expect(hl.georgians.churchAuraWoodPerMin).toBeCloseTo(30.86, 2);
    expect(hl.georgians.churchMultiplier).toBeCloseTo(1.1, 5);
    expect(hl.georgians.aznauriCavalryPop).toBeCloseTo(0.8, 5);
    expect(hl.weiTuntian.foodPerSoldierPerMin).toBeCloseTo(1.8, 5);
    expect(hl.weiTuntian.foodPer100SoldiersPerMin).toBeCloseTo(180, 5);
    expect(hl.bengalisShowcase.villagers).toBe(83);
    expect(hl.bengalisShowcase.effectivePop).toBeCloseTo(74.7, 2);
    expect(hl.bengalisShowcase.savedPop).toBeCloseTo(8.3, 2);
    assertProductionHrefValid(hl.georgians.href);
    assertProductionHrefValid(hl.bengalisShowcase.href);

    const hybrid = computeHybridMapFoodSummary(ctx);
    const hp = hybrid.woodCostRows.find((r) => r.key === 'heavy-plow')!;
    const cr = hybrid.woodCostRows.find((r) => r.key === 'crop-rotation')!;
    const gt = hybrid.woodCostRows.find((r) => r.key === 'generic-trap')!;
    const mt = hybrid.woodCostRows.find((r) => r.key === 'malay-trap')!;
    expect(hp.woodPer1kFood).toBeCloseTo(160.0, 2);
    expect(cr.woodPer1kFood).toBeCloseTo(109.09, 2);
    expect(gt.woodPer1kFood).toBeCloseTo(142.86, 2);
    expect(gt.altWoodPer1kFood).toBeCloseTo(140.85, 2);
    expect(mt.woodPer1kFood).toBeCloseTo(31.3, 2);
    expect(mt.ratioVsHeavyPlow).toBeCloseTo(5.11, 2);
    expect(mt.ratioVsCropRot).toBeCloseTo(3.49, 2);
    expect(mt.depleteMinWalk1).toBeCloseTo(86.56, 1);
    expect(mt.depleteMinWalk3).toBeCloseTo(91.07, 1);
    assertProductionHrefValid(hybrid.productionHref);

    const jp = hybrid.deepFishRows.find((r) => r.civ === 'Japanese')!;
    const dk = hybrid.deepFishRows.find((r) => r.civ === 'Danes')!;
    const dr = hybrid.deepFishRows.find((r) => r.civ === 'Dravidians')!;
    const gen = hybrid.deepFishRows.find((r) => r.isGenericBaseline)!;
    expect(jp.rates.map((x) => Number(x.foodPerMin.toFixed(2)))).toEqual([35.22, 32.78, 30.65, 28.78]);
    expect(dk.rates.map((x) => Number(x.foodPerMin.toFixed(2)))).toEqual([31.02, 29.19, 27.57, 26.12]);
    expect(dr.rates.map((x) => Number(x.foodPerMin.toFixed(2)))).toEqual([29.89, 28.75, 27.7, 26.72]);
    expect(gen.rates.map((x) => Number(x.foodPerMin.toFixed(2)))).toEqual([29.54, 27.8, 26.26, 24.87]);
    expect(dr.rates[2]!.foodPerMin).toBeGreaterThan(dk.rates[2]!.foodPerMin);
    expect(dr.rates[3]!.foodPerMin).toBeGreaterThan(dk.rates[3]!.foodPerMin);
  }, 30000);
});

describe('issue 1872 windows eco cliff & nogold eco shift', () => {
  it('满金跨时代经济断崖锁定 3->4（含并列第 5）与 2->4 榜单', () => {
    const cliff34 = computeLandEcoCliff(a3Full, a4Full, '34', civs);
    expect(cliff34.topWithTies.map((r) => [r.rank, r.tied, r.item.en, r.item.from10, r.item.to10, r.item.delta10])).toEqual([
      [1, false, 'Armenians', 66, 41, -25],
      [2, false, 'Celts', 42, 22, -20],
      [3, false, 'Danes', 46, 32, -14],
      [4, false, 'Romans', 57, 44, -13],
      [5, true, 'Aztecs', 75, 65, -10],
      [5, true, 'Mongols', 34, 24, -10],
    ]);
    expect(formatSignedTenth(cliff34.topWithTies[0]!.item.delta10)).toBe('−2.5');
    expect(cliff34.maxAbsDelta10).toBe(35);
    expect([
      cliff34.ranked.filter((r) => r.item.delta10 < 0).length,
      cliff34.ranked.filter((r) => r.item.delta10 === 0).length,
      cliff34.ranked.filter((r) => r.item.delta10 > 0).length,
    ]).toEqual([18, 8, 30]);
    expect(cliff34.ranked.find((r) => r.item.en === 'Byzantines')?.item.delta10).toBe(35);

    const cliff24 = computeLandEcoCliff(a2Full, a4Full, '24', civs);
    expect(cliff24.topWithTies.map((r) => [r.rank, r.tied, r.item.en, r.item.delta10])).toEqual([
      [1, false, 'Celts', -25],
      [2, true, 'Poles', -21],
      [2, true, 'Saracens', -21],
      [4, false, 'Tupi', -20],
      [5, false, 'Mongols', -19],
    ]);
    expect(cliff24.maxAbsDelta10).toBe(45);
    expect([
      cliff24.ranked.filter((r) => r.item.delta10 < 0).length,
      cliff24.ranked.filter((r) => r.item.delta10 === 0).length,
      cliff24.ranked.filter((r) => r.item.delta10 > 0).length,
    ]).toEqual([23, 4, 29]);
    expect(cliff24.ranked.find((r) => r.item.en === 'Byzantines')?.item.delta10).toBe(45);
  });

  it('同代缺金经济轴变化严格按 Δ>0 / Δ<0 分栏，含城堡 2 国、封建 3 国与全负 0 国空态', () => {
    const imp = computeNoGoldEcoShift(a4Full, a4None, civs);
    expect(imp.gains).toHaveLength(6);
    expect(imp.topGains.map((r) => [r.item.en, r.item.delta10])).toEqual([
      ['Vietnamese', 27],
      ['Portuguese', 9],
      ['Saracens', 6],
      ['Bengalis', 5],
      ['Saxons', 2],
    ]);
    expect(imp.topDrops.map((r) => [r.rank, r.tied, r.item.en, r.item.delta10])).toEqual([
      [1, false, 'Bohemians', -48],
      [2, true, 'Koreans', -30],
      [2, true, 'Spanish', -30],
      [4, true, 'Malians', -29],
      [4, true, 'Romans', -29],
    ]);

    const castle = computeNoGoldEcoShift(a3Full, a3None, civs);
    expect(castle.gains.every((r) => r.item.delta10 > 0)).toBe(true);
    expect(castle.gains.map((r) => [r.item.en, r.item.delta10])).toEqual([
      ['Saracens', 10],
      ['Burgundians', 2],
    ]);
    expect(castle.topDrops[0]!.item.en).toBe('Bohemians');
    expect(castle.topDrops[0]!.item.delta10).toBe(-41);

    const feudal = computeNoGoldEcoShift(a2Full, a2None, civs);
    expect(feudal.gains.map((r) => [r.item.en, r.item.delta10])).toEqual([
      ['Saracens', 8],
      ['Burgundians', 5],
      ['Danes', 3],
    ]);

    const allNegNone: CivEvaluationData = {
      ...a4None,
      civs: Object.fromEntries(
        Object.entries(a4Full.civs).map(([en, entry]) => [
          en,
          {
            ...entry,
            scores: [
              entry.scores[0],
              entry.scores[1],
              entry.scores[2],
              entry.scores[3],
              entry.scores[4],
              entry.scores[5],
              Math.max(0, entry.scores[6] - 1),
            ] as [number, number, number, number, number, number, number],
          },
        ]),
      ),
    };
    const zeroGains = computeNoGoldEcoShift(a4Full, allNegNone, civs);
    expect(zeroGains.gains).toHaveLength(0);
    expect(zeroGains.topGains).toHaveLength(0);
  });
});

describe('issue 1872 combat 14 breakpoints, 2C mechanisms, counterexamples & duel round-trip', () => {
  it('全部 28 个断点端（14×before/after）在 #/duel 合法可算且击杀次数与 expectedHits 逐位一致', () => {
    const ctx = makeSimContext(core.techs, trees);
    const data = computeDashboardCombatData({
      ctx, civs, units: core.units, unitById: core.unitById, techs: core.techs, trees, resolveBonusLevel: bonusLevel,
    });
    expect(data.breakpoints).toHaveLength(14);
    const fallback: SideSpec = { uid: 83, civ: 'Huns', age: 1, techs: [] };

    for (const card of data.breakpoints) {
      for (const [label, href, expected] of [
        ['before', card.duelBefore1v1Href, card.before],
        ['after', card.duel1v1Href, card.after],
      ] as const) {
        const url = new URL(href, 'https://example.test');
        const specA = canonicalizeDuelSide(core, parseSide(url.searchParams.get('a'), fallback), fallback);
        const specB = canonicalizeDuelSide(core, parseSide(url.searchParams.get('b'), fallback), fallback);
        const ra = Number(url.searchParams.get('ra') ?? '0');
        const rb = Number(url.searchParams.get('rb') ?? '0');
        const resA = resolveDuelSide(ctx, core.unitById, specA, specA.uid, ra);
        const resB = resolveDuelSide(ctx, core.unitById, specB, specB.uid, rb);
        expect(isUnavail(resA), `${card.id} ${label} A`).toBe(false);
        expect(isUnavail(resB), `${card.id} ${label} B`).toBe(false);
        if (isUnavail(resA) || isUnavail(resB)) continue;
        const fight = oneVOneFight(resA.F, resB.F);
        expect(fight.ab.hits, `${card.id} ${label}`).toBe(expected.expectedHits);
      }
    }

    // 对称 ra / rb 编解码验证
    const symHref = buildDuelHref({ uid: 1236, civ: 'Lithuanians', age: 4, ageSet: true, techs: 'f' }, { uid: 330, civ: 'Ethiopians', age: 4, ageSet: true, techs: 'f' }, '1', 2, 3);
    expect(symHref).toContain('ra=2');
    expect(symHref).toContain('rb=3');

    // 3 项回归反例：埃塞 0 圣物、蜀/高丽同名异兵战车、契丹白板长剑打白板弩
    const leitis0 = evaluateCombatSide(ctx, core.unitById, { uid: 1236, civ: 'Lithuanians', age: 4, ageSet: true, techs: 'f' }, 0);
    const camelNoRh = evaluateCombatSide(ctx, core.unitById, { uid: 330, civ: 'Ethiopians', age: 4, ageSet: true, techs: [8, 76, 80, 81, 82, 39, 435] }, 0);
    const camelRh = evaluateCombatSide(ctx, core.unitById, { uid: 330, civ: 'Ethiopians', age: 4, ageSet: true, techs: 'f' }, 0);
    expect(damagePerHit(leitis0.fighter, camelNoRh.fighter)).toBe(18);
    expect(damagePerHit(leitis0.fighter, camelRh.fighter)).toBe(15);
    expect(oneWay(leitis0.fighter, camelNoRh.fighter).hits).toBe(7);
    expect(oneWay(leitis0.fighter, camelRh.fighter).hits).toBe(8);

    const shotelNoRh = evaluateCombatSide(ctx, core.unitById, { uid: 1018, civ: 'Ethiopians', age: 4, ageSet: true, techs: [67, 68, 74, 76, 77, 215, 379] }, 0);
    const shotelRh = evaluateCombatSide(ctx, core.unitById, { uid: 1018, civ: 'Ethiopians', age: 4, ageSet: true, techs: 'f' }, 0);
    const shuChariot = evaluateCombatSide(ctx, core.unitById, { uid: 1962, civ: 'Shu', age: 4, ageSet: true, techs: 'f' }, 0);
    const korWagon = evaluateCombatSide(ctx, core.unitById, { uid: 829, civ: 'Koreans', age: 4, ageSet: true, techs: 'f' }, 0);
    expect(Math.ceil(shotelRh.fighter.hp / damagePerHit(shuChariot.fighter, shotelRh.fighter) - 1e-9)).not.toBe(25);
    expect(Math.ceil(shotelRh.fighter.hp / damagePerHit(korWagon.fighter, shotelRh.fighter) - 1e-9)).not.toBe(25);
    expect(damagePerHit(shuChariot.fighter, shotelNoRh.fighter)).toBeGreaterThan(0);

    const plainLsHuns = evaluateCombatSide(ctx, core.unitById, { uid: 77, civ: 'Huns', age: 3, ageSet: true, techs: [] }, 0);
    const plainLsKhit = evaluateCombatSide(ctx, core.unitById, { uid: 77, civ: 'Khitans', age: 3, ageSet: true, techs: [] }, 0);
    const plainXbow = evaluateCombatSide(ctx, core.unitById, { uid: 24, civ: 'Britons', age: 3, ageSet: true, techs: [] }, 0);
    expect(oneWay(plainLsHuns.fighter, plainXbow.fighter).hits).toBe(4);
    expect(oneWay(plainLsKhit.fighter, plainXbow.fighter).hits).toBe(4);

    // 2C 两张新机制卡精确断言
    const rh = data.specialMechanisms.royalHeirsClass39;
    expect(rh.techId).toBe(574);
    expect(rh.affectedUnitIds).toEqual([207, 282, 329, 330, 556, 1007, 1009, 1016, 1018, 1263, 1755, 1923]);
    expect(rh.duelHref).toBe('/duel?a=1236.Lithuanians.4.f&b=330.Ethiopians.4.f&m=1&ra=2');
    expect(rh.techHref).toBe('/tech/574');

    const tt = data.specialMechanisms.tractionTrebRamArmor;
    expect(tt.tractionUnitId).toBe(1942);
    expect(tt.tractionHp).toBe(115);
    expect(tt.ramArmorValue).toBe(0);
    expect(tt.ordinaryUnitId).toBe(331);
    expect(tt.ordinaryHp).toBe(150);
    expect(tt.sappersVsTractionDamage).toBe(5);
    expect(tt.sappersVsTractionHits).toBe(23);
    expect(tt.sappersVsOrdinaryDamage).toBe(1);
    expect(tt.sappersVsOrdinaryHits).toBe(150);
    expect(tt.efficiencyRatio).toBeCloseTo(150 / 23, 4);
  });
});

describe('issue 1872 layer guards, component rendering, Top 5 labels & banned-term checks', () => {
  it('新增纯域模块保持分层物理隔离且不静态依赖 core/construction', () => {
    for (const file of ['src/domain/dashboardEconomyPassive.ts', 'src/domain/dashboardEconomyPopHybrid.ts']) {
      const src = readFileSync(file, 'utf8');
      expect(src).not.toContain('../data/core');
      expect(src).not.toContain('dashboardEconomyConstruction');
      expect(src).not.toMatch(/^import[^\n]*['"]\.\/construction['"]/m);
      expect(src).not.toContain(FORBIDDEN_TRAP_MINUTES);
    }
  });

  it('全部新增/修改组件零禁用词、零错误耗尽文案、Top 5 收起按钮准确、空态与错误态安全', async () => {
    const ctx = { core, trees };
    const combatData = computeDashboardCombatData({
      ctx: makeSimContext(core.techs, trees),
      civs, units: core.units, unitById: core.unitById, techs: core.techs, trees, resolveBonusLevel: bonusLevel,
    });
    const okState = (data: CivEvaluationData) => ({ data, pending: false, error: false, retry: vi.fn() });
    const errState = () => ({ data: null, pending: false, error: true, retry: vi.fn() });

    const views: ReactTestRenderer[] = [];
    const mount = async (node: ReturnType<typeof h>) => {
      let v!: ReactTestRenderer;
      await act(async () => {
        v = create(h(MemoryRouter, null, node));
      });
      views.push(v);
      return v;
    };

    const relicView = await mount(h(EconomyRelicSection, { ctx, data: relicData, pending: false, error: false, onRetry: vi.fn() }));
    const popView = await mount(h(EconomyPopHybridSection, { ctx }));
    const winView = await mount(h(AgeWindowsSection, { states: { a2Full: okState(a2Full), a3Full: okState(a3Full), a4Full: okState(a4Full) } }));
    const ngView = await mount(h(NoGoldEcoShiftSection, { full: okState(a4Full), none: okState(a4None), age: 4 }));
    const ngErrView = await mount(h(NoGoldEcoShiftSection, { full: errState(), none: okState(a4None), age: 4 }));
    const bpEmptyView = await mount(h(CombatBreakpointsSection, { cards: [] }));
    const bpView = await mount(h(CombatBreakpointsSection, { cards: combatData.breakpoints }));
    const mechView = await mount(
      h(CombatMechanismsSection, {
        highCounters: combatData.highCounters,
        negativeArmor: combatData.negativeArmor,
        specialMechanisms: combatData.specialMechanisms,
      }),
    );

    const combined = [relicView, popView, winView, ngView, bpView, mechView].map(textOf).join('\n');
    for (const term of DASHBOARD_BANNED_TERMS) expect(combined, term).not.toContain(term);
    expect(combined).not.toContain(FORBIDDEN_TRAP_MINUTES);
    expect(textOf(bpEmptyView)).toContain('当前筛选没有对比卡片。');
    expect(ngErrView.toJSON()).toBeNull();

    // P2-3: 展开后收起按钮精确显示「收起至 Top 5」（非 Top 8）
    const ngExpandBtn = ngView.root.findAllByType('button').find((b) => b.props.className?.includes('dash-expand-btn'))!;
    expect(ngExpandBtn.children.join('')).not.toContain('Top 8');
    await act(async () => {
      ngExpandBtn.props.onClick();
    });
    expect(textOf(ngView)).toContain('收起至 Top 5');
    expect(textOf(ngView)).not.toContain('收起至 Top 8');

    const cliffExpandBtn = winView.root.findAllByType('button').at(-1)!;
    await act(async () => {
      cliffExpandBtn.props.onClick();
    });
    expect(textOf(winView)).toContain('收起至 Top 5');

    const assertDivergingBars = (span: '34' | '24', expectedCounts: [number, number, number]) => {
      const cliff = computeLandEcoCliff(span === '24' ? a2Full : a3Full, a4Full, span, civs);
      const deltaByEn = new Map(cliff.ranked.map((r) => [r.item.en, r.item.delta10]));
      const rows = winView.root.findAll((node) => node.type === 'tr' && typeof node.props['data-eco-cliff-civ'] === 'string');
      expect(rows).toHaveLength(56);
      const counts: [number, number, number] = [0, 0, 0];
      for (const tr of rows) {
        const d10 = deltaByEn.get(tr.props['data-eco-cliff-civ'] as string)!;
        const track = tr.find((node) => node.type === 'span' && String(node.props.className ?? '').includes('win-diverging-track'));
        expect(track.findAll((node) => node.type === 'span' && node.props.className === 'win-bar-zero')).toHaveLength(1);
        const fills = track.findAll((node) => node.type === 'span' && String(node.props.className ?? '').includes('dash-bar-fill'));
        if (d10 === 0) {
          counts[1] += 1;
          expect(String(track.props.className)).toContain('is-flat');
          expect(fills).toHaveLength(0);
        } else {
          counts[d10 < 0 ? 0 : 2] += 1;
          expect(String(track.props.className)).not.toContain('is-flat');
          expect(fills).toHaveLength(1);
          expect(String(fills[0]!.props.className)).toContain(d10 > 0 ? 'win-bar-fill-good' : 'win-bar-fill-bad');
        }
      }
      expect(counts).toEqual(expectedCounts);
    };
    assertDivergingBars('34', [18, 8, 30]);
    const span24Btn = winView.root.findAllByType('button').find((b) => b.children.join('') === '封建至帝王')!;
    await act(async () => {
      span24Btn.props.onClick();
    });
    await act(async () => {
      winView.root.findAllByType('button').at(-1)!.props.onClick();
    });
    assertDivergingBars('24', [23, 4, 29]);

    for (const [sample, numText, nwText] of [
      ['圣物（4 件）', '4 件', '4 件）'],
      ['文明加成（+20%），生效', '+20%', '+20%），'],
      ['文明加成 (+3)', '+3', '+3)'],
      ['文明加成 (+5))；说明', '+5', '+5))；'],
    ] as const) {
      const srcView = create(h('p', null, formatSourceLabel(sample)));
      const outer = srcView.root.find((node) => node.type === 'span' && node.props.className === 'nw');
      const inner = outer.find((node) => node.type === 'span' && node.props.className === 'num');
      expect(inner.children.join('')).toBe(numText);
      expect(textOf(srcView)).toBe(sample);
      expect(outer.children.map((c) => (typeof c === 'string' ? c : (c.children as string[]).join(''))).join('')).toBe(nwText);
      srcView.unmount();
    }

    for (const v of views) v.unmount();
  }, 30000);
});
