import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { calculateConstruction, decodeConstruction } from '../../src/domain/construction';
import { computeDashboardCombatData } from '../../src/domain/dashboardCombat';
import { buildUnitSimHref, evaluateCombatSide, formatCombatNumber, type BreakpointCard, type BreakpointOutcome } from '../../src/domain/dashboardCombatBreakpoints';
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
import { damageByClass, oneWay } from '../../src/domain/duel';
import { parseSide } from '../../src/domain/duelState';
import { calculateEcoPayoff, decodeEcoPayoff, PAYOFF_TARGETS } from '../../src/domain/ecoPayoff';
import { calculateProduction, decodeProduction, decodeProductionWithDiagnostics } from '../../src/domain/production';
import { normalizeProductionSupplyForContext } from '../../src/domain/productionSupplyCodec';
import { fmtClock } from '../../src/domain/realCost';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { evaluateTechQualification } from '../../src/features/techs/logic/techResearchEngine';
import {
  BREAKPOINT_PK_NOTE,
  buildBreakpointCardViewModel,
  canShareBreakpointMetrics,
  isBreakpointCrossed,
} from '../../src/features/dashboard/views/combatBreakpointsModel';
import { CombatBreakpointsSection } from '../../src/features/dashboard/views/CombatBreakpointsSection';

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
    ]).toEqual([12, 18, 20]);
    const saxonBon1 = civs.find((c) => c.en === 'Saxons')!.bon[1];
    for (const [filter, wantAge, wantPct, wantUnits, wantStc] of [
      [2, 2, 5, 5, 1],
      [3, 3, 20, 11, 4],
      [4, 4, 20, 17, 4],
      ['all', 3, 20, 11, 4],
    ] as const) {
      const row = computeUnitCostDiscounts(ctx, filter, 'total').rows.find((r) => r.civ === 'Saxons')!;
      expect(row, String(filter)).toBeDefined();
      expect([row.age, row.unitCount, row.nominalText], String(filter)).toEqual([wantAge, wantUnits, saxonBon1]);
      expect(row.totalPct, String(filter)).toBeCloseTo(wantPct, 1);
      expect(row.productionHref, String(filter)).toContain(`&stc=${wantStc}`);
      const decoded = decodeProduction(row.productionHref.split('?')[1]!);
      expect(decoded.errors, String(filter)).toEqual([]);
      expect(decoded.config.saxonTcCastles, String(filter)).toBe(wantStc);
    }
    expect(computeUnitCostDiscounts(ctx, 'all', 'total').rows.find((r) => r.civ === 'Koreans' && r.representativeUnit.id === 827)?.totalPct).toBeCloseTo(
      38.46,
      1,
    );

    expect(PAYOFF_TARGETS).toEqual([202, 203, 221, 55, 182, 278, 279, 213, 249, 14, 13, 12]);
    expect(UNSUPPORTED_PAYOFF_TARGETS.map((x) => x.id)).toEqual([14, 13, 213, 249]);
    const campTargets = [202, 203, 221, 55, 182, 278, 279] as const;
    const expectedComplete = [50, 50, 31, 49, 39, 50, 32];
    const expectedEstimated = [4, 4, 4, 5, 2, 3, 2];
    const expectedBlocked = [1, 1, 0, 1, 1, 2, 2];
    campTargets.forEach((t, i) => {
      const res = computeEcoPayoffTarget(ctx, t);
      expect(res.freeRows.length + res.finiteRows.length + res.estimatedRows.length + res.blockedRows.length + res.unavailableRows.length).toBe(56);
      expect([res.finiteRows.length, res.estimatedRows.length, res.blockedRows.length]).toEqual([
        expectedComplete[i]!,
        expectedEstimated[i]!,
        expectedBlocked[i]!,
      ]);
    });
    expect(computeEcoPayoffTarget(ctx, 55).slowestRanked[0]!.item).toMatchObject({ civ: 'Turks', clock: '7:44' });
    expect(computeEcoPayoffTarget(ctx, 55).finiteRows.find((r) => r.civ === 'Malians')).toMatchObject({ clock: '7:19' });
    expect(computeEcoPayoffTarget(ctx, 202).fastestRanked[0]!.item).toMatchObject({ civ: 'Vietnamese', clock: '2:36' });
    const doubleAxe = computeEcoPayoffTarget(ctx, 202);
    expect([doubleAxe.freeRows.length, doubleAxe.finiteRows.length, doubleAxe.estimatedRows.length, doubleAxe.blockedRows.length, doubleAxe.unavailableRows.length]).toEqual([1, 50, 4, 1, 0]);
    expect(doubleAxe.fastestRanked[0]!.item.balance).toBeCloseTo(156.84, 2);
    expect(doubleAxe.slowestCollapsed.baselineGroup).toMatchObject({ count: 36 });
    expect(doubleAxe.slowestCollapsed.baselineGroup?.representative.item.balance).toBeCloseTo(281.27, 2);
    expect(computeEcoPayoffTarget(ctx, 203).finiteRows.find((r) => r.civ === 'Franks')?.clock).toBe('8:00');
    expect(computeEcoPayoffTarget(ctx, 182).finiteRows.find((r) => r.civ === 'Franks')?.clock).toBe('10:42');
    const gtr = calculateEcoPayoff(ctx, decodeEcoPayoff(grandTrunkRoadHref(core.techById[506]!).split('?')[1]!).config);
    expect(gtr.state === 'ready' && fmtClock(gtr.balance!)).toBe('26:52');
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
    expect(buildUnitSimHref({ uid: 569, civ: 'Franks', age: 4, techs: [67] }, [67], 0)).toBe('/simulator?u=569&civ=Franks&age=4&techs=67');

    const rel = computeRelicLeverage(relicData);
    expect([rel.rows.length, rel.baselineCount]).toEqual([56, 54]);
    expect(rel.rows.find((r) => r.civ === 'Aztecs')?.goldPerMinute).toBeCloseTo(79.8, 4);
    expect(rel.lithuanianTiers.map((r) => r.goldPerMinute)).toEqual([30, 60, 90, 120]);
    const exampleHrefs = [
      rel.rows.find((r) => r.civ === 'Aztecs')!.href,
      rel.rows.find((r) => r.civ === 'Burgundians')!.href,
      rel.hindustanisGtrHref,
      ...rel.lithuanianTiers.map((t) => t.href),
    ];
    for (const href of exampleHrefs) {
      expect(href.startsWith('/production?'), href).toBe(true);
      const dec = decodeProductionWithDiagnostics(href.slice(href.indexOf('?')));
      expect(dec.errors, href).toEqual([]);
      expect(dec.rawInvalid, href).toEqual({});
      const norm = normalizeProductionSupplyForContext(ctx, dec.config);
      const res = calculateProduction(ctx, norm.config, { relicData });
      expect(res.errors, href).toEqual([]);
      expect(res.lines.length, href).toBe(1);
    }
    expect(rel.hindustanisGtrHref).toContain('techs=506');
    expect(rel.hindustanisGtrHref).toContain('gtr=1');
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

describe('dashboard combat: 17 breakpoints, 25 high counters, mechanisms & 54 team bonuses (#1797)', () => {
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

    expect(data.breakpoints).toHaveLength(17);
    expect(
      data.breakpoints.map((c) => [
        c.id,
        c.before.hitThreshold,
        c.after.hitThreshold,
        Number(formatCombatNumber(c.before.damagePerHit)),
        Number(formatCombatNumber(c.after.damagePerHit)),
      ]),
    ).toEqual([
      ['halberdier-plate-mail-franks-paladin', 4, 4, 16, 15],
      ['halberdier-blast-furnace-franks-paladin', 6, 6, 35, 37],
      ['hand-cannoneer-ring-armor-champion', 4, 4, 15, 14],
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
    ]).toEqual([6, 22, 53, 8]);
    expect(data.specialMechanisms.insightGroups).toHaveLength(6);
    expect(data.specialMechanisms.insightGroups.map((g) => g.key)).not.toContain('unit:73-559');
    expect(data.specialMechanisms.insightGroups.some((g) => g.title.includes('诸葛弩'))).toBe(false);
    expect(data.specialMechanisms.bonusDamageReductions.map((x) => [x.civEn, x.reduction, x.targetCount])).toEqual([
      ['Sicilians', 0.4, 197],
      ['Bengalis', 0.25, 10],
    ]);
    expect(data.specialMechanisms.chuKoNuBoundary).toMatchObject({
      mainArrowDamage: 1,
      secondaryCount: 4,
      secondarySingleDamage: 1,
      totalRowsDamage: 5,
      defenderMeleeArmor: -1,
      defenderHp: 378,
      duelHref: '/duel?a=559.Chinese.4.f&b=548.Celts.4.f&m=1',
    });
    expect(data.specialMechanisms.chuKoNuBoundary.effectiveCycleRof).toBeCloseTo(3.286668, 6);
    expect(data.specialMechanisms.tractionTrebRamArmor).toMatchObject({
      tractionHp: 115, ramArmorValue: 0, sappersVsTractionDamage: 5, sappersVsTractionHits: 23,
      ordinaryHp: 150, sappersVsOrdinaryDamage: 1, sappersVsOrdinaryHits: 150,
      duelTractionHref: '/duel?a=83.Britons.4.22-321&b=1942.Wei.4.f&m=1',
      duelOrdinaryHref: '/duel?a=83.Britons.4.22-321&b=331.Franks.4.f&m=1',
    });
    expect(data.specialMechanisms.tractionTrebRamArmor.efficiencyRatio).toBeCloseTo(150 / 23, 6);
    expect([evaluateTechQualification(core.techById[321]!, 'Britons', trees, core).status, evaluateTechQualification(core.techById[321]!, 'Franks', trees, core).status]).toEqual(['available', 'conflict']);
    expect([data.teamBonuses.totalCivs, data.teamBonuses.tradeOnlyCivs.map((r) => r.civEn).sort()]).toEqual([56, ['Bengalis', 'Spanish']]);
    expect(data.teamBonuses.countsByCategory).toEqual({ trade: 3, unlock: 3, speed: 11, eco: 16, combat: 12, vision: 11 });
    expect(data.teamBonuses.countsByScope).toEqual({ all: 56, solo: 54, 'team-trade': 3, 'shared-unit': 3 });
    expect(data.teamBonuses.countsByLevel).toEqual({ all: 27, part: 11, none: 18 });
    const soloTeamRows = filterTeamBonusHighlights(data.teamBonuses.rows, { scope: 'solo' });
    expect([
      soloTeamRows.length,
      soloTeamRows.filter((r) => r.bonusLevel === 'all').length,
      soloTeamRows.filter((r) => r.bonusLevel === 'part').length,
      soloTeamRows.filter((r) => r.bonusLevel === 'none').length,
    ]).toEqual([54, 27, 11, 16]);
    expect([
      filterTeamBonusHighlights(data.teamBonuses.rows, { waterOnly: true }).length,
      filterTeamBonusHighlights(data.teamBonuses.rows, { ageOnly: true }).length,
      data.teamBonuses.compoundVisionCount,
    ]).toEqual([5, 3, 2]);
  });

  it('locks breakpoint card grouping (9 shared / 5 split), 7/1/6 conclusions, 28 duel params & synthetic boundaries', () => {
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
    const cards = data.breakpoints;
    const vms = cards.map((card) => ({ card, vm: buildBreakpointCardViewModel(card) }));

    // 12 shared (1,2,3,4,5,6,10,11,12,14,16,17) vs 5 split (7,8,9,13,15)
    expect(vms.flatMap(({ vm }, idx) => (vm.shared ? [idx + 1] : []))).toEqual([1, 2, 3, 4, 5, 6, 10, 11, 12, 14, 16, 17]);
    expect(vms.flatMap(({ vm }, idx) => (!vm.shared ? [idx + 1] : []))).toEqual([7, 8, 9, 13, 15]);

    // 7 fewer hits, 4 unchanged, 6 defense
    expect(vms.filter(({ vm }) => vm.conclusionKey === 'crossed')).toHaveLength(7);
    expect(vms.filter(({ vm }) => vm.conclusionKey === 'unchanged')).toHaveLength(4);
    expect(vms.filter(({ vm }) => vm.conclusionKey === 'raised')).toHaveLength(6);

    // Filter counts: Castle x crossed = 5/17, Castle x unchanged = 4/17, Imperial = 6/17
    expect(cards.filter((c) => c.era === 3 && isBreakpointCrossed(c))).toHaveLength(5);
    expect(cards.filter((c) => c.era === 3 && !isBreakpointCrossed(c))).toHaveLength(4);
    expect(cards.filter((c) => c.era === 4)).toHaveLength(6);

    // 10 single-tech + 2 relic + 5 compare simAuditHref contracts
    expect(cards.filter((c) => Boolean(c.simAuditNotice))).toHaveLength(7);
    expect(cards.find((c) => c.id === 'halberdier-plate-mail-franks-paladin')?.simAuditHref).toBe(
      '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f',
    );
    expect(cards.find((c) => c.id === 'lithuanians-relic-knight')?.simAuditHref).toContain('relics=2&opp=38.Persians.3.');
    expect(cards.find((c) => c.id === 'ethiopians-royal-heirs-leitis')?.simAuditHref).toContain('relics=2&opp=330.Ethiopians.4.f');

    // 5 bonus evidence cards only
    expect(cards.filter((c) => Boolean(c.bonusDetailHref)).map((c) => c.id)).toEqual([
      'persian-team-knight-crossbow',
      'sicilians-bdr-pikeman-knight',
      'sicilians-bdr-camel-knight',
      'varangians-team-knight-longsword',
      'khitans-team-firelancer-hca',
    ]);

    // No stale positional copy in control notes; tech 436 uses catalog zh
    for (const { vm } of vms) {
      expect(vm.controlNoteText).not.toMatch(/下方两列|前后两列/);
    }

    // Three core cards verbatim check
    const persians = vms.find(({ card }) => card.id === 'persian-team-knight-crossbow')!.vm;
    expect(persians).toMatchObject({
      shared: true,
      conclusionKey: 'crossed',
      conclusionText: '攻击少打',
      pairMeta: '城堡 · 攻击 骑士 · 波斯 对 防守 弩手 · 不列颠',
      displayTitle: '骑士换为波斯，获得本方团队加成',
      sharedHitsBefore: '4',
      sharedHitsAfter: '3',
      sharedHitsDeltaText: '骑士少出手 1 次',
      defenderHpText: '35 血',
      defenderArmorText: '0 / 0',
      techSideLabel: '攻击方科技',
      techCount: 0,
    });
    expect(persians.fullHits.srText).toBe('全命中，变化前 4 击，变化后 3 击，少 1 击');
    expect(persians.expectedHits.srText).toBe('计入命中率的期望出手，变化前 4 次，变化后 3 次，少出手 1 次');
    expect(persians.damagePerHit.srText).toBe('每次伤害，变化前 10 点，变化后 12 点');
    expect(persians.expectedDamage.srText).toBe('含命中率平均伤害，变化前 10 点，变化后 12 点');

    const forge = vms.find(({ card }) => card.id === 'knight-crossbow-no-cross')!.vm;
    expect(forge).toMatchObject({
      shared: true,
      conclusionKey: 'unchanged',
      conclusionText: '伤害增加，次数不变',
      displayTitle: '骑士只补锻造',
      sharedHitsBefore: '4',
      sharedHitsAfter: '4',
      sharedHitsDeltaText: null,
      defenderHpText: '35 血',
      techCount: 1,
    });
    expect([forge.damagePerHit.beforeText, forge.damagePerHit.afterText]).toEqual(['10 点', '11 点']);

    const parthian = vms.find(({ card }) => card.id === 'persians-castle-parthian-ca')!.vm;
    expect(parthian).toMatchObject({
      shared: false,
      conclusionKey: 'raised',
      conclusionText: '防守方 · 骑射手更耐打',
      displayTitle: '骑射手只补帕提亚战术',
      defenderHpText: '70 血',
      defenderArmorText: '3 / 4',
      techSideLabel: '防守方科技',
      techCount: 8,
    });
    expect(parthian.accuracy.afterText).toBe('85%');
    expect([parthian.fullHits.beforeText, parthian.fullHits.afterText, parthian.fullHits.deltaText]).toEqual(['14 箭', '24 箭', '弩手全命中多 10 箭']);
    expect([parthian.expectedHits.beforeText, parthian.expectedHits.afterText, parthian.expectedHits.deltaText]).toEqual(['17 次', '28 次', '弩手期望多出手 11 次']);
    expect([parthian.damagePerHit.beforeText, parthian.damagePerHit.afterText]).toEqual(['5 点', '3 点']);
    expect([parthian.expectedDamage.beforeText, parthian.expectedDamage.afterText]).toEqual(['4.25 点', '2.55 点']);
    expect(parthian.controlNoteText).toContain('帕提亚战术');
    expect(parthian.controlNoteText).toContain('2 / 2 变为 3 / 4');

    // All 28 before/after 1v1 duel URLs resolve to exact expectedHits
    for (const card of cards) {
      for (const [href, expected] of [
        [card.duelBefore1v1Href, card.before.expectedHits],
        [card.duel1v1Href, card.after.expectedHits],
      ] as const) {
        const u = new URL(href, 'https://example.test');
        const ra = Number(u.searchParams.get('ra') ?? '0');
        const rb = Number(u.searchParams.get('rb') ?? '0');
        const ea = evaluateCombatSide(simCtx, core.unitById, parseSide(u.searchParams.get('a'), { uid: 83, civ: 'Huns', age: 1, techs: [] }), ra);
        const eb = evaluateCombatSide(simCtx, core.unitById, parseSide(u.searchParams.get('b'), { uid: 83, civ: 'Huns', age: 1, techs: [] }), rb);
        expect(oneWay(ea.fighter, eb.fighter).hits, `${card.id} ${href}`).toBe(expected);
      }
    }

    // Synthetic boundary fixtures (not added to official 14 cards)
    const meleeBase = cards.find((c) => c.id === 'persian-team-knight-crossbow')!;
    const rangedBase = cards.find((c) => c.id === 'persians-castle-parthian-ca')!;
    const patch = (b: BreakpointOutcome, p: Partial<BreakpointOutcome> & { attackerAcc?: number; defenderHp?: number }): BreakpointOutcome => ({
      ...b,
      ...p,
      attacker: p.attackerAcc !== undefined ? { ...b.attacker, accPercent: p.attackerAcc } : b.attacker,
      defender: p.defenderHp !== undefined ? { ...b.defender, hp: p.defenderHp } : b.defender,
    });
    const clone = (b: BreakpointCard, before: BreakpointOutcome, after: BreakpointOutcome, meleeSureHit = after.attackIsMeleeSureHit): BreakpointCard => ({
      ...b,
      id: 'synthetic-boundary',
      before,
      after,
      meleeSureHit,
      crossed: after.hitThreshold < before.hitThreshold,
    });

    // 1) 35 HP, 10 dmg, 99.99% (9.999 displays as 10, hits 4 === 4) & 99% (9.9): MUST stay split
    const o9999 = patch(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 9.999, hitThreshold: 4, expectedHits: 4, attackerAcc: 99.99, defenderHp: 35 });
    const vm9999 = buildBreakpointCardViewModel(clone(rangedBase, o9999, o9999));
    expect([vm9999.shared, vm9999.damagePerHit.afterText, vm9999.expectedDamage.afterText]).toEqual([false, '10 点', '10 点']);
    expect(canShareBreakpointMetrics(clone(meleeBase, { ...o9999, attackIsMeleeSureHit: true }, { ...o9999, attackIsMeleeSureHit: true }, true))).toBe(false);

    const o99 = patch(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 9.9, hitThreshold: 4, expectedHits: 4, attackerAcc: 99, defenderHp: 35 });
    const vm99 = buildBreakpointCardViewModel(clone(rangedBase, o99, o99));
    expect([vm99.shared, vm99.expectedDamage.afterText]).toEqual([false, '9.9 点']);

    // 2) Only before/after melee sure-hit, ranged 100%, only hits equal, only damage equal => all split
    const oSure = patch(meleeBase.before, { attackIsMeleeSureHit: true, damagePerHit: 10, expectedDamage: 10, hitThreshold: 4, expectedHits: 4 });
    const oNotSure = patch(meleeBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 10, hitThreshold: 4, expectedHits: 4 });
    expect(canShareBreakpointMetrics(clone(meleeBase, oSure, oNotSure, false))).toBe(false);
    expect(canShareBreakpointMetrics(clone(meleeBase, oNotSure, oSure, true))).toBe(false);
    const oRanged100 = patch(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 10, hitThreshold: 4, expectedHits: 4, attackerAcc: 100 });
    expect(canShareBreakpointMetrics(clone(rangedBase, oRanged100, oRanged100, false))).toBe(false);
    const oOnlyHitsSame = patch(meleeBase.before, { attackIsMeleeSureHit: true, hitThreshold: 4, expectedHits: 4, damagePerHit: 10, expectedDamage: 9.5 });
    const oOnlyDmgSame = patch(meleeBase.before, { attackIsMeleeSureHit: true, hitThreshold: 4, expectedHits: 5, damagePerHit: 10, expectedDamage: 10 });
    expect(canShareBreakpointMetrics(clone(meleeBase, oOnlyHitsSame, oOnlyHitsSame, true))).toBe(false);
    expect(canShareBreakpointMetrics(clone(meleeBase, oOnlyDmgSame, oOnlyDmgSame, true))).toBe(false);

    // 3) Missing raw value (NaN): split, no subtraction, unverified, known metric preserved
    const oMissing = patch(meleeBase.after, { attackIsMeleeSureHit: true, hitThreshold: Number.NaN, expectedDamage: Number.NaN, expectedHits: 3, damagePerHit: 12 });
    const missingCard = clone(meleeBase, meleeBase.before, oMissing, true);
    const vmMissing = buildBreakpointCardViewModel(missingCard);
    expect([vmMissing.shared, vmMissing.conclusionKey, vmMissing.conclusionText, isBreakpointCrossed(missingCard)]).toEqual([false, 'unverified', '次数待核实', false]);
    expect([vmMissing.fullHits.afterText, vmMissing.fullHits.deltaText, vmMissing.expectedDamage.afterText]).toEqual(['未知', '差值未知', '未知']);
    expect([vmMissing.expectedHits.afterText, vmMissing.expectedHits.deltaText]).toEqual(['3 次', '骑士期望少出手 1 次']);

    // 4) Infinite hits: split, unkillable, delta unknown (no subtraction / no zero fill), unverified
    const oInf = patch(meleeBase.after, { attackIsMeleeSureHit: true, hitThreshold: Number.POSITIVE_INFINITY, expectedHits: Number.POSITIVE_INFINITY, damagePerHit: 0, expectedDamage: 0 });
    const infCard = clone(meleeBase, meleeBase.before, oInf, true);
    const vmInf = buildBreakpointCardViewModel(infCard);
    expect([vmInf.shared, vmInf.conclusionText, isBreakpointCrossed(infCard)]).toEqual([false, '次数待核实', false]);
    expect([vmInf.fullHits.afterText, vmInf.fullHits.deltaText, vmInf.expectedHits.afterText, vmInf.expectedHits.deltaText]).toEqual(['无法击杀', '差值未知', '无法击杀', '差值未知']);

    // 5) Divergent direction: 35 HP, 10 dmg 80% -> 11 dmg 100% (full 4->4, expected 5->4), filter stays unchanged
    const oDivB = patch(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 10, expectedDamage: 8, hitThreshold: 4, expectedHits: 5, attackerAcc: 80, defenderHp: 35 });
    const oDivA = patch(rangedBase.before, { attackIsMeleeSureHit: false, damagePerHit: 11, expectedDamage: 11, hitThreshold: 4, expectedHits: 4, attackerAcc: 100, defenderHp: 35 });
    const divCard = clone(rangedBase, oDivB, oDivA, false);
    const vmDiv = buildBreakpointCardViewModel(divCard);
    expect([vmDiv.shared, vmDiv.conclusionKey, isBreakpointCrossed(divCard)]).toEqual([false, 'divergent', false]);
    expect(vmDiv.conclusionText).not.toMatch(/^(伤害增加，)?次数不变$/);
    expect([vmDiv.fullHits.deltaText, vmDiv.expectedHits.deltaText]).toEqual(['全命中次数不变', '弩手期望少出手 1 次']);
    expect(vmDiv.accuracy).toMatchObject({ changed: true, beforeText: '80%', afterText: '100%' });

    // Empty state renders all filters + recovery status copy
    const emptyHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/dashboard?tab=combat&age=3&effect=unchanged' },
        createElement(CombatBreakpointsSection, { cards: [], era: 3, result: 'unchanged', onEraChange: () => {}, onResultChange: () => {} }),
      ),
    );
    expect(emptyHtml).toContain('当前筛选没有对比卡片。');
    expect(emptyHtml).toContain('0 / 0');
    expect(emptyHtml).toContain('少打至少 1 下');
    expect(emptyHtml).toContain('没少打 / 防守更耐打');
    expect(BREAKPOINT_PK_NOTE).toBe('期望出手对应单位 PK 的「击杀所需次数」。这是模型估算，单局实际出手可能不同。');
  });
});
