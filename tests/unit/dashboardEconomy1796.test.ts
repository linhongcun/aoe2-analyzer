import { readFileSync } from 'node:fs';
import { describe, expect, it, beforeAll } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import type { Core } from '../../src/data/core';
import type { Trees } from '../../src/domain/types';
import { computeFoodFreeUnits, computeGoldFreeConversions, computeUnitCostDiscounts } from '../../src/domain/dashboardEconomyUnits';
import { computeEcoPayoffTarget, grandTrunkRoadHref } from '../../src/domain/dashboardEconomyPayoff';
import { computeProductionBenchmark, computeRelicLeverage } from '../../src/domain/dashboardEconomyProduction';
import { buildBuildingSimHref, computeBuildingDurability, computeBuildingStoneDiscounts } from '../../src/domain/dashboardEconomyBuildings';
import { computeConstructionBenchmark, computeSicilianDonjon } from '../../src/domain/dashboardEconomyConstruction';
import { CONSTRUCTION_BENCHMARKS, PRODUCTION_BENCHMARKS, UNSUPPORTED_PAYOFF_TARGETS, collapseRankingForSummary } from '../../src/domain/dashboardEconomyTypes';
import { PAYOFF_TARGETS, calculateEcoPayoff, decodeEcoPayoff } from '../../src/domain/ecoPayoff';
import { decodeProduction } from '../../src/domain/production';
import { decodeConstruction } from '../../src/domain/construction';
import { decodeRelicIncome, validRelicIncomeData } from '../../src/domain/relicIncome';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { calculateConstruction } from '../../src/domain/construction';
import { fmtClock } from '../../src/domain/realCost';

let ctx: { core: Core; trees: Trees };
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
}, 30000);

describe('issue 1796 economy dashboard domain derivations', () => {
  it('A1 无粮兵线精确命中 3 条线 6 个形态并排除非目标兵种', () => {
    const rows = computeFoodFreeUnits(ctx);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => [row.unit.id, row.elite?.id ?? null])).toEqual([
      [1759, 1761],
      [2705, 2706],
      [1901, 1903],
    ]);
    expect(rows.find((row) => row.unit.id === 1759)?.weaponFormIds).toEqual([1738, 1740]);
    expect(rows.flatMap((row) => [row.unit.id, row.elite?.id ?? 0])).not.toContain(17);
    expect(rows.flatMap((row) => [row.unit.id, row.elite?.id ?? 0])).not.toContain(128);
    for (const row of rows) {
      expect(row.cost.Food).toBe(0);
      expect(row.cost.Wood).toBeGreaterThan(0);
      expect(row.cost.Gold).toBeGreaterThan(0);
      expect(row.productionHref).toContain('/production?');
      expect(row.unitHref).not.toContain('team=');
      expect(row.techTreeHref).toMatch(/^\/civ\/[^?]+\?tab=techtree$/);
    }
  });

  it('A2 精确命中 488/514/625/785，研究费与训练价分列且链接 6 键可复现', () => {
    const rows = computeGoldFreeConversions(ctx);
    expect(rows.map((row) => row.tech.id)).toEqual([488, 514, 625, 785]);
    expect(rows.find((row) => row.tech.id === 785)?.supportOnly).toBe(true);
    expect(rows.find((row) => row.tech.id === 625)?.representative.unit.id).toBe(77);
    for (const row of rows) {
      expect(row.afterCost.Gold).toBe(0);
      expect(row.beforeCost.Gold).toBeGreaterThan(0);
      const query = row.productionHref.split('?')[1]!;
      expect([...new URLSearchParams(query).keys()]).toHaveLength(6);
      expect(decodeProduction(query).errors).toEqual([]);
      expect(row.techHref).toContain(`?civ=${encodeURIComponent(row.civ)}`);
    }
    const persians = rows.find((row) => row.tech.id === 488)!;
    expect(persians.afterCost.Wood).toBe(50);
    expect(persians.afterVillagers).toBeCloseTo(13, 5);
    expect(persians.beforeVillagers).toBeCloseTo(19, 5);
  });

  it('A3 折扣组数、代表样例、双口径排序与意大利化学解锁正确', () => {
    const all = computeUnitCostDiscounts(ctx, 'all', 'total');
    const feudal = computeUnitCostDiscounts(ctx, 2, 'total');
    const castle = computeUnitCostDiscounts(ctx, 3, 'total');
    const imperial = computeUnitCostDiscounts(ctx, 4, 'total');
    expect(feudal.totalGroups).toBe(11);
    expect(castle.totalGroups).toBe(17);
    expect(imperial.totalGroups).toBe(19);
    expect(all.totalGroups).toBe(19);
    const koreans = all.rows.find((row) => row.civ === 'Koreans' && row.representativeUnit.id === 827);
    expect(koreans?.totalPct).toBeCloseTo(38.46, 1);
    const malay = all.rows.find((row) => row.civ === 'Malay' && [1132, 1134].includes(row.representativeUnit.id));
    expect(malay).toBeTruthy();
    const italians = all.rows.find((row) => row.civ === 'Italians' && row.representativeUnit.id === 5);
    expect(italians?.techs).toContain(47);
    expect(italians && decodeProduction(italians.productionHref.split('?')[1]!).errors).toEqual([]);
    expect(all.rows.some((row) => row.nominalText.includes('铁匠铺'))).toBe(false);
    const single = computeUnitCostDiscounts(ctx, 'all', 'single');
    expect(single.ranked.length).toBe(all.ranked.length);
    for (const row of all.rows) {
      const keys = [...new URLSearchParams(row.productionHref.split('?')[1]!).keys()];
      expect(keys).toHaveLength(6);
    }
  }, 30000);

  it('B 七项经济科技四态互斥覆盖 56 文明、有限值国数与关键回本数值正确', () => {
    const expectedFinite = [42, 42, 28, 42, 34, 42, 24];
    PAYOFF_TARGETS.forEach((target, index) => {
      const result = computeEcoPayoffTarget(ctx, target);
      expect(result.freeRows.length + result.finiteRows.length + result.incompleteRows.length + result.unavailableRows.length).toBe(56);
      expect(result.finiteRows).toHaveLength(expectedFinite[index]!);
      for (const row of result.finiteRows) {
        const query = row.href.split('?')[1]!;
        expect([...new URLSearchParams(query).keys()]).toHaveLength(10);
        expect(decodeEcoPayoff(query).errors).toEqual([]);
      }
      expect(result.unavailableRows.every((row) => row.treeHref.startsWith('/civ/') && row.treeHref.includes('tab=techtree'))).toBe(true);
    });
    const gold = computeEcoPayoffTarget(ctx, 55);
    expect(gold.slowestRanked[0]!.item.civ).toBe('Turks');
    expect(gold.slowestRanked[0]!.item.clock).toBe('7:20');
    expect(gold.slowestRanked[0]!.item.balance).toBeCloseTo(440.91, 2);
    const wood = computeEcoPayoffTarget(ctx, 202);
    expect(wood.fastestRanked[0]!.item.civ).toBe('Vietnamese');
    expect(wood.fastestRanked[0]!.item.clock).toBe('2:19');
    expect(wood.slowestCollapsed.baselineGroup?.count).toBe(33);
    const gtrTech = ctx.core.techById[506]!;
    const gtrHref = grandTrunkRoadHref(gtrTech);
    const gtrQuery = gtrHref.split('?')[1]!;
    const gtrParams = new URLSearchParams(gtrQuery);
    expect([...gtrParams.keys()]).toHaveLength(10);
    expect(gtrParams.get('civ')).toBe('Hindustanis');
    expect(gtrParams.get('target')).toBe('506');
    expect(gtrParams.get('wood')).toBe('0');
    expect(gtrParams.get('gold')).toBe('10');
    expect(gtrParams.get('distance')).toBe('3');
    const gtrDecoded = decodeEcoPayoff(gtrQuery);
    expect(gtrDecoded.errors).toEqual([]);
    const gtrResult = calculateEcoPayoff(ctx, gtrDecoded.config);
    expect(gtrResult.state).toBe('ready');
    expect(gtrResult.balance).toBeCloseTo(1530.19, 2);
    expect(gtrResult.balance ? fmtClock(gtrResult.balance) : null).toBe('25:30');
  }, 30000);

  it('collapseRankingForSummary 折叠大并列组但保留小并列组', () => {
    const items = [1, 2, 2, 3, 3, 3, 3, 3, 3, 3].map((value, index) => ({ value, index }));
    const ranked = items.map((item) => ({ item, rank: item.value, tied: items.filter((x) => x.value === item.value).length > 1 }));
    const collapsed = collapseRankingForSummary(ranked, { limit: 6, maxInlineTie: 6 });
    expect(collapsed.rows).toHaveLength(3);
    expect(collapsed.baselineGroup?.rank).toBe(3);
    expect(collapsed.baselineGroup?.count).toBe(7);
  });

  it('C1 四标杆国数、关键数值与基线折叠正确', () => {
    const results = PRODUCTION_BENCHMARKS.map((benchmark) => computeProductionBenchmark(ctx, benchmark));
    expect(results.map((result) => result.rows.length)).toEqual([41, 54, 54, 50]);
    const [knight, xbow, pike, scout] = results;
    expect(knight!.speedCollapsed.rows).toHaveLength(1);
    expect(knight!.speedCollapsed.baselineGroup?.count).toBe(40);
    expect(knight!.speedRanked[0]!.item.civ).toBe('Huns');
    expect(knight!.speedRanked[0]!.item.seconds).toBeCloseTo(25, 5);
    expect(knight!.speedRanked[0]!.item.villagers).toBe(32);
    expect(xbow!.speedCollapsed.rows).toHaveLength(2);
    expect(xbow!.speedCollapsed.baselineGroup?.count).toBe(52);
    expect(pike!.speedCollapsed.rows).toHaveLength(3);
    expect(pike!.speedCollapsed.baselineGroup?.count).toBe(51);
    expect(scout!.speedCollapsed.rows).toHaveLength(2);
    expect(scout!.speedCollapsed.baselineGroup?.count).toBe(48);
    expect(scout!.villagerCollapsed.rows).toHaveLength(3);
    expect(scout!.villagerCollapsed.baselineGroup?.count).toBe(45);
    for (const result of results) for (const row of result.rows) {
      const query = row.href.split('?')[1]!;
      expect([...new URLSearchParams(query).keys()]).toHaveLength(6);
      expect(decodeProduction(query).errors).toEqual([]);
    }
  }, 30000);

  it('B 7 项通用科技四态分桶、代表数值、完整 10 键链接与边界卡正确', () => {
    expect(PAYOFF_TARGETS).toEqual([202, 203, 221, 55, 182, 278, 279]);
    expect(UNSUPPORTED_PAYOFF_TARGETS.map((row) => row.id)).toEqual([14, 13, 213, 249]);
    const axes = computeEcoPayoffTarget(ctx, 202);
    expect(axes.freeRows.map((row) => row.civ)).toEqual(['Burmese']);
    expect(axes.finiteRows).toHaveLength(42);
    expect(axes.incompleteRows).toHaveLength(13);
    expect(axes.unavailableRows).toHaveLength(0);
    expect(axes.fastestRanked.slice(0, 6).map((row) => [row.item.civ, row.item.clock])).toEqual([
      ['Vietnamese', '2:19'],
      ['Armenians', '3:18'],
      ['Burgundians', '3:33'],
      ['Vikings', '4:00'],
      ['Slavs', '4:07'],
      ['Chinese', '4:13'],
    ]);
    expect(axes.fastestCollapsed.rows).toHaveLength(6);
    expect(axes.fastestCollapsed.baselineGroup).toBeNull();
    expect(axes.incompleteRows.map((row) => row.civ)).toEqual(expect.arrayContaining(['Wei', 'Spanish', 'Muisca']));
    const gold = computeEcoPayoffTarget(ctx, 55);
    expect(gold.freeRows.map((row) => row.civ)).toEqual(['Bohemians']);
    expect(gold.slowestRanked[0]?.item.civ).toBe('Turks');
    expect(gold.slowestRanked[0]?.item.clock).toBe('7:20');
    for (const result of [axes, gold]) {
      for (const row of result.finiteRows) {
        const query = row.href.split('?')[1]!;
        expect([...new URLSearchParams(query).keys()]).toHaveLength(10);
        expect(decodeEcoPayoff(query).errors).toEqual([]);
      }
    }
  });

  it('通道 1/2/3 物理边界：施工模块零静态导入且建筑辅助不触 construction 数据', () => {
    const consumers = [
      'src/features/dashboard/views/EconomyView.tsx',
      'src/features/dashboard/views/economy/EconomyUnitsSection.tsx',
      'src/features/dashboard/views/economy/EconomyPayoffSection.tsx',
      'src/features/dashboard/views/economy/EconomyProductionSection.tsx',
      'src/features/dashboard/views/economy/EconomyConstructionSection.tsx',
      'src/features/dashboard/views/economy/EconomyRelicSection.tsx',
    ];
    for (const file of consumers) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/^import(?:\s+type)?[^\n]*dashboardEconomyConstruction/m);
    }
    const buildings = readFileSync('src/domain/dashboardEconomyBuildings.ts', 'utf8');
    expect(buildings).not.toContain('construction.json');
    expect(buildings).not.toMatch(/^import[^\n]*['"]\.\/construction['"]/m);
  });

  it('C2 施工工期 0.01 秒归并、西西里城楼与 11 键链接正确', () => {
    const castle = computeConstructionBenchmark(ctx, CONSTRUCTION_BENCHMARKS[0]!);
    const tower = computeConstructionBenchmark(ctx, CONSTRUCTION_BENCHMARKS[1]!);
    const tc = computeConstructionBenchmark(ctx, CONSTRUCTION_BENCHMARKS[2]!);
    expect(tower.rows).toHaveLength(55);
    expect(tc.rows).toHaveLength(56);
    expect(castle.rows.find((row) => row.civ === 'Sicilians')?.displaySeconds).toBeCloseTo(66.67, 2);
    expect(castle.rows.find((row) => row.civ === 'Spanish')?.displaySeconds).toBeCloseTo(76.92, 2);
    expect(castle.rows.find((row) => row.civ === 'Romans')?.displaySeconds).toBeCloseTo(95.24, 2);
    const rawCumans = calculateConstruction(ctx, {
      buildingId: 109, civ: 'Cumans', age: 3, techs: [], builders: '4', baseline: '1', hasTownCenter: true, task: 'wood', walk: '3', farm: '0',
    });
    expect(rawCumans.target?.seconds).toBeGreaterThan(75.0005);
    expect(tc.rows.find((row) => row.civ === 'Cumans')?.displaySeconds).toBe(75);
    expect(tc.collapsed.baselineGroup?.count).toBe(53);
    expect(computeSicilianDonjon(ctx).row?.displaySeconds).toBeCloseTo(41.67, 2);
    for (const result of [castle, tower, tc]) for (const row of result.rows) {
      const query = row.href.split('?')[1]!;
      expect([...new URLSearchParams(query).keys()]).toHaveLength(11);
      expect(decodeConstruction(query, ctx).errors).toEqual([]);
    }
  }, 30000);

  it('C2 石料减免与建筑耐久数值、4 键零 team 链接正确', () => {
    const stone = computeBuildingStoneDiscounts(ctx);
    expect(stone.filter((row) => row.civ === 'Bulgarians' && row.buildingId === 109).at(-1)?.effectiveStone).toBe(50);
    expect(stone.filter((row) => row.civ === 'Incas' && [109, 79].includes(row.buildingId)).map((row) => row.effectiveStone)).toEqual(expect.arrayContaining([85, 106]));
    expect(stone.some((row) => row.civ === 'Franks' && row.buildingId === 82 && row.effectiveStone === 487.5)).toBe(true);
    const durability = computeBuildingDurability(ctx);
    expect(durability.find((row) => row.civ === 'Persians' && row.buildingId === 109)?.hpDisplay).toBe('4800');
    expect(durability.find((row) => row.civ === 'Byzantines' && row.buildingId === 109)?.hpDisplay).toBe('3119.88');
    expect(durability.find((row) => row.civ === 'Byzantines' && row.buildingId === 82)?.hpDisplay).toBe('6239.76');
    for (const row of [...stone, ...durability]) {
      const query = row.simHref.split('?')[1]!;
      expect([...new URLSearchParams(query).keys()]).toEqual(['tab', 'civ', 'age', 'techs']);
      expect(query).not.toContain('team');
    }
    expect(buildBuildingSimHref(109, 'Incas', 3, [])).toBe('/building/109?tab=sim&civ=Incas&age=3&techs=');
  });

  it('C3 圣物净口径、特殊文明、立陶宛档位与严格 7 键链接正确', () => {
    if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
    const result = computeRelicLeverage(RELIC_INCOME_RAW);
    expect(result.rows).toHaveLength(56);
    expect(result.baselineCount).toBe(54);
    expect(result.rows.find((row) => row.civ === 'Aztecs')?.goldPerMinute).toBeCloseTo(79.8, 4);
    expect(result.rows.find((row) => row.civ === 'Aztecs')?.goldTotal).toBeCloseTo(798, 2);
    expect(result.rows.find((row) => row.civ === 'Burgundians')?.foodPerMinute).toBeCloseTo(40, 5);
    expect(result.hindustanisGtrGoldPerMinute).toBeCloseTo(66, 4);
    expect(result.hindustanisGtrGoldTotal).toBeCloseTo(660, 2);
    expect(result.lithuanianTiers.map((row) => row.bonus)).toEqual([1, 2, 3, 4]);
    expect(result.lithuanianTiers.map((row) => row.goldPerMinute)).toEqual([30, 60, 90, 120]);
    for (const row of result.rows) {
      const query = row.href.split('?')[1]!;
      expect([...new URLSearchParams(query).keys()]).toHaveLength(7);
      expect(decodeRelicIncome(query).errors).toEqual([]);
      expect(row.href).not.toContain('trade');
      expect(row.href).not.toContain('atheism=multiple');
    }
  });
});
