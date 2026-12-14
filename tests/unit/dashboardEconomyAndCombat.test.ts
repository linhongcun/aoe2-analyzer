import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { calculateConstruction, decodeConstruction } from '../../src/domain/construction';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import { evaluateCombatSide, formatCombatNumber } from '../../src/domain/dashboardCombatBreakpoints';
import { filterTeamBonusHighlights } from '../../src/domain/dashboardCombatTeamBonuses';
import { buildBuildingSimHref, computeBuildingDurability, computeBuildingStoneDiscounts } from '../../src/domain/dashboardEconomyBuildings';
import { computeConstructionBenchmark, computeSicilianDonjon } from '../../src/domain/dashboardEconomyConstruction';
import {
  computeHybridMapFoodSummary,
  computeNonVillagerPopHighlights,
  computePassiveGoldRanking,
  computePopGatherEfficiency,
  computeSingleRelicBenchmark,
  computeThreeRelicProductionMap,
} from '../../src/domain/dashboardEconomyPassive';
import { computeEcoPayoffTarget, grandTrunkRoadHref } from '../../src/domain/dashboardEconomyPayoff';
import { computeProductionBenchmark, computeRelicLeverage } from '../../src/domain/dashboardEconomyProduction';
import { CONSTRUCTION_BENCHMARKS, PRODUCTION_BENCHMARKS, UNSUPPORTED_PAYOFF_TARGETS, collapseRankingForSummary } from '../../src/domain/dashboardEconomyTypes';
import { computeFoodFreeUnits, computeGoldFreeConversions, computeUnitCostDiscounts } from '../../src/domain/dashboardEconomyUnits';
import { damageByClass } from '../../src/domain/duel';
import { parseSide } from '../../src/domain/duelState';
import { calculateEcoPayoff, decodeEcoPayoff, PAYOFF_TARGETS } from '../../src/domain/ecoPayoff';
import { calculateProduction, decodeProduction } from '../../src/domain/production';
import { normalizeProductionSupplyForContext } from '../../src/domain/productionSupplyCodec';
import { fmtClock } from '../../src/domain/realCost';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';

let core: Core;
let trees: Trees;
let relicData: RelicIncomeData;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
  relicData = RELIC_INCOME_RAW;
}, 30000);

describe('dashboard economy & passive gold / hybrid food (#1796 / #1872)', () => {
  it('computes food-free lines (3), gold-free conversions (4), unit cost discounts & 7 eco payoff targets', () => {
    const ctx = { core, trees };
    const foodFree = computeFoodFreeUnits(ctx);
    expect(foodFree.map((r) => [r.unit.id, r.elite?.id ?? null])).toEqual([
      [1759, 1761],
      [2705, 2706],
      [1901, 1903],
    ]);
    expect(foodFree[0]?.weaponFormIds).toEqual([1738, 1740]);

    const goldFree = computeGoldFreeConversions(ctx);
    expect(goldFree.map((r) => r.tech.id)).toEqual([488, 514, 625, 785]);
    expect(goldFree.find((r) => r.tech.id === 488)).toMatchObject({ afterCost: { Wood: 50, Gold: 0 } });
    for (const r of goldFree) expect(decodeProduction(r.productionHref.split('?')[1]!).errors).toEqual([]);

    expect([
      computeUnitCostDiscounts(ctx, 2, 'total').totalGroups,
      computeUnitCostDiscounts(ctx, 3, 'total').totalGroups,
      computeUnitCostDiscounts(ctx, 4, 'total').totalGroups,
    ]).toEqual([11, 17, 19]);
    expect(computeUnitCostDiscounts(ctx, 'all', 'total').rows.find((r) => r.civ === 'Koreans' && r.representativeUnit.id === 827)?.totalPct).toBeCloseTo(
      38.46,
      1,
    );

    expect(PAYOFF_TARGETS).toEqual([202, 203, 221, 55, 182, 278, 279]);
    expect(UNSUPPORTED_PAYOFF_TARGETS.map((x) => x.id)).toEqual([14, 13, 213, 249]);
    const expectedFinite = [42, 42, 28, 42, 34, 42, 24];
    PAYOFF_TARGETS.forEach((t, i) => {
      const res = computeEcoPayoffTarget(ctx, t);
      expect(res.freeRows.length + res.finiteRows.length + res.incompleteRows.length + res.unavailableRows.length).toBe(56);
      expect(res.finiteRows).toHaveLength(expectedFinite[i]!);
    });
    expect(computeEcoPayoffTarget(ctx, 55).slowestRanked[0]!.item).toMatchObject({ civ: 'Turks', clock: '7:20' });
    expect(computeEcoPayoffTarget(ctx, 202).fastestRanked[0]!.item).toMatchObject({ civ: 'Vietnamese', clock: '2:19' });
    const doubleAxe = computeEcoPayoffTarget(ctx, 202);
    expect([doubleAxe.freeRows.length, doubleAxe.finiteRows.length, doubleAxe.incompleteRows.length, doubleAxe.unavailableRows.length]).toEqual([1, 42, 13, 0]);
    expect(doubleAxe.fastestRanked[0]!.item.balance).toBeCloseTo(139.95, 2);
    expect(doubleAxe.slowestCollapsed.baselineGroup).toMatchObject({ count: 33 });
    expect(doubleAxe.slowestCollapsed.baselineGroup?.representative.item.balance).toBeCloseTo(264.39, 2);
    const gtr = calculateEcoPayoff(ctx, decodeEcoPayoff(grandTrunkRoadHref(core.techById[506]!).split('?')[1]!).config);
    expect(gtr.state === 'ready' && fmtClock(gtr.balance!)).toBe('25:30');
    expect(
      collapseRankingForSummary(
        [1, 2, 2, 3, 3, 3, 3, 3, 3, 3].map((v, i) => ({ item: { v, i }, rank: v, tied: v >= 2 })),
        { limit: 6, maxInlineTie: 6 },
      ).baselineGroup?.count,
    ).toBe(7);
  }, 30000);

  it('computes production, construction, building durability/stone & relic leverage benchmarks', () => {
    const ctx = { core, trees };
    const prodRes = PRODUCTION_BENCHMARKS.map((b) => computeProductionBenchmark(ctx, b));
    expect(prodRes.map((r) => r.rows.length)).toEqual([41, 54, 54, 50]);
    expect(prodRes[0]!.speedRanked[0]!.item).toMatchObject({ civ: 'Huns', villagers: 32 });

    const [castle, tower, tc] = CONSTRUCTION_BENCHMARKS.map((b) => computeConstructionBenchmark(ctx, b));
    expect([tower!.rows.length, tc!.rows.length]).toEqual([55, 56]);
    expect(castle!.rows.find((r) => r.civ === 'Sicilians')?.displaySeconds).toBeCloseTo(66.67, 2);
    expect(computeSicilianDonjon(ctx).row?.displaySeconds).toBeCloseTo(41.67, 2);
    expect(
      calculateConstruction(ctx, {
        buildingId: 109,
        civ: 'Cumans',
        age: 3,
        techs: [],
        builders: '4',
        baseline: '1',
        hasTownCenter: true,
        task: 'wood',
        walk: '3',
        farm: '0',
      }).target?.seconds,
    ).toBeGreaterThan(75.0005);
    expect(decodeConstruction(tc!.rows[0]!.href.split('?')[1]!, ctx).errors).toEqual([]);

    const stone = computeBuildingStoneDiscounts(ctx);
    expect(stone.filter((r) => r.civ === 'Bulgarians' && r.buildingId === 109).at(-1)?.effectiveStone).toBe(50);
    expect(stone.some((r) => r.civ === 'Franks' && r.buildingId === 82 && r.effectiveStone === 487.5)).toBe(true);
    const dur = computeBuildingDurability(ctx);
    expect(dur.find((r) => r.civ === 'Persians' && r.buildingId === 109)?.hpDisplay).toBe('4800');
    expect(dur.find((r) => r.civ === 'Byzantines' && r.buildingId === 82)?.hpDisplay).toBe('6239.76');
    expect(buildBuildingSimHref(109, 'Incas', 3, [])).toBe('/building/109?tab=sim&civ=Incas&age=3&techs=');

    const rel = computeRelicLeverage(relicData);
    expect([rel.rows.length, rel.baselineCount]).toEqual([56, 54]);
    expect(rel.rows.find((r) => r.civ === 'Aztecs')?.goldPerMinute).toBeCloseTo(79.8, 4);
    expect(rel.lithuanianTiers.map((r) => r.goldPerMinute)).toEqual([30, 60, 90, 120]);
    expect(decodeRelicIncome(rel.rows[0]!.href.split('?')[1]!).errors).toEqual([]);
  }, 30000);

  it('computes passive gold ranking, 3-relic production map, 200-pop gather efficiency & hybrid food (#1872)', () => {
    const ctx = { core, trees };
    const single = computeSingleRelicBenchmark(relicData);
    expect(single.genericGold).toBeCloseTo(30, 4);
    expect(single.aztecsGold).toBeCloseTo(39.9, 4);
    expect(single.hindustanisGtrGold).toBeCloseTo(33, 4);
    expect(single.atheismGold).toBeCloseTo(15, 4);
    const passive = computePassiveGoldRanking(ctx);
    expect(passive.map((r) => r.item.key)).toEqual(['feitoria', 'varangian-trap', 'paper-money', 'vineyards']);
    expect(passive[0]!.item.goldPerPopPerMin).toBeCloseTo(3.0, 2);
    const checkProdHref = (href: string) => {
      const dec = decodeProduction(href.split('?')[1] ?? '');
      expect(dec.errors, href).toEqual([]);
      const norm = normalizeProductionSupplyForContext(ctx, dec.config);
      expect(calculateProduction(ctx, norm.config, { relicData }).errors, href).toEqual([]);
    };
    passive.forEach((r) => checkProdHref(r.item.href));

    const map = computeThreeRelicProductionMap(ctx, relicData);
    expect([map.pureRelicItems.length, map.jointSupplyItems.length]).toEqual([4, 1]);
    expect(map.pureRelicItems.find((i) => i.id === 'romans-scorpion')?.primaryGoldBalance).toBeCloseTo(15, 2);
    expect(map.jointSupplyItems[0]?.primaryGoldBalance).toBeCloseTo(0.16, 2);
    [...map.pureRelicItems, ...map.jointSupplyItems].forEach((i) => checkProdHref(i.href));

    const pop = computePopGatherEfficiency(ctx);
    expect([pop.Wood.ranked[0]!.item.civ, pop.Gold.ranked[0]!.item.civ, pop.Food.ranked[0]!.item.civ, pop.Stone.ranked[0]!.item.civ]).toEqual([
      'Bengalis',
      'Turks',
      'Slavs',
      'Koreans',
    ]);
    const hl = computeNonVillagerPopHighlights(ctx);
    expect([hl.weiTuntian.foodPer100SoldiersPerMin, hl.bengalisShowcase.villagers]).toEqual([180, 83]);
    const hybrid = computeHybridMapFoodSummary(ctx);
    expect(hybrid.woodCostRows.find((r) => r.key === 'malay-trap')?.woodPer1kFood).toBeCloseTo(31.3, 2);
    expect(hybrid.deepFishRows.find((r) => r.civ === 'Japanese')!.rates.map((x) => Number(x.foodPerMin.toFixed(2)))).toEqual([35.22, 32.78, 30.65, 28.78]);
  }, 30000);
});

describe('dashboard combat: 14 breakpoints, 25 high counters, mechanisms & 54 team bonuses (#1797)', () => {
  it('locks DE 188329 combat dashboard regression baselines & positive counter duel hrefs', () => {
    const simCtx = makeSimContext(core.techs, trees);
    const data = computeDashboardCombatData({
      ctx: simCtx,
      civs,
      units: core.units,
      unitById: core.unitById,
      techs: core.techs,
      trees,
      resolveBonusLevel: bonusLevel,
    });

    expect(data.breakpoints).toHaveLength(14);
    expect(
      data.breakpoints.map((c) => [
        c.id,
        c.before.hitThreshold,
        c.after.hitThreshold,
        Number(formatCombatNumber(c.before.damagePerHit)),
        Number(formatCombatNumber(c.after.damagePerHit)),
      ]),
    ).toEqual([
      ['knight-forge', 13, 12, 8, 9],
      ['knight-crossbow-no-cross', 4, 4, 10, 11],
      ['persian-team-knight-crossbow', 4, 3, 10, 12],
      ['loom-villager-defense', 7, 20, 4, 2],
      ['fletching-loom-villager', 20, 14, 2, 3],
      ['bohemians-chemistry-crossbow', 20, 17, 5, 6],
      ['lithuanians-relic-knight', 13, 10, 8, 10],
      ['sicilians-bdr-pikeman-knight', 5, 8, 24, 15.2],
      ['sicilians-bdr-camel-knight', 10, 13, 13, 9.4],
      ['persians-castle-parthian-ca', 14, 24, 5, 3],
      ['ethiopians-royal-heirs-leitis', 6, 8, 20, 17],
      ['ethiopians-royal-heirs-ratha-shotel', 10, 25, 5, 2],
      ['varangians-team-knight-longsword', 7, 6, 9, 10],
      ['khitans-team-firelancer-hca', 4, 3, 25, 27],
    ]);
    expect(data.breakpoints.find((c) => c.id === 'lithuanians-relic-knight')?.duel1v1Href).toBe('/duel?a=38.Lithuanians.3.&b=38.Persians.3.&m=1&ra=2');
    expect(data.breakpoints.find((c) => c.id === 'knight-forge')?.duelBefore1v1Href).toBe('/duel?a=38.Huns.3.&b=38.Persians.3.&m=1');

    expect([data.highCounters.entryCount, data.highCounters.groupCount]).toEqual([25, 14]);
    for (const g of data.highCounters.groups) {
      for (const e of g.members) {
        const u = new URL(e.duelHref, 'https://example.test');
        const ea = evaluateCombatSide(simCtx, core.unitById, parseSide(u.searchParams.get('a'), { uid: 83, civ: 'Huns', age: 1, techs: [] }));
        const eb = evaluateCombatSide(simCtx, core.unitById, parseSide(u.searchParams.get('b'), { uid: 83, civ: 'Huns', age: 1, techs: [] }));
        expect(damageByClass(ea.fighter, eb.fighter).find((x) => x.category === e.category)?.damage).toBeGreaterThan(0);
      }
    }

    expect([
      data.negativeArmor.meleeCount,
      data.negativeArmor.allCount,
      data.specialMechanisms.resistIgnoreArmorCount,
      data.specialMechanisms.insightUniqueCount,
    ]).toEqual([6, 22, 53, 10]);
    expect(data.specialMechanisms.bonusDamageReductions.map((x) => [x.civEn, x.reduction, x.targetCount])).toEqual([
      ['Sicilians', 0.4, 197],
      ['Bengalis', 0.25, 10],
    ]);
    expect([data.teamBonuses.totalKept, data.teamBonuses.excluded.map((r) => r.civEn).sort()]).toEqual([54, ['Bengalis', 'Spanish']]);
    expect(data.teamBonuses.countsByCategory).toEqual({ speed: 12, unlock: 3, combat: 12, eco: 16, vision: 11 });
    expect([
      filterTeamBonusHighlights(data.teamBonuses.rows, { waterOnly: true }).length,
      filterTeamBonusHighlights(data.teamBonuses.rows, { ageOnly: true }).length,
    ]).toEqual([5, 3]);
  });
});
