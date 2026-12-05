import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { ProductionWarningText } from '../../src/shared/ui/ProductionWarningText';
import { ECO } from '../../src/data/eco';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import {
  DEFAULT_PRODUCTION,
  calculateProduction,
  decodeProduction,
  encodeProduction,
  productionTechs,
  type ProductionConfig,
  type ProductionContext,
} from '../../src/domain/production';
import {
  gurjaraMillFoodRate,
  isCivSupplyTech,
  paperMoneyTierState,
  readCivSupplyData,
  tuntianFoodPerSoldierPerMin,
} from '../../src/domain/productionCivSupply';
import { formatCivSupplyUrlNotice, pruneCivSupplyForContext } from '../../src/domain/productionCivSupplyCodec';
import { normalizeProductionSupplyForContext } from '../../src/domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionCivSupplyConfig, type ProductionSupplyConfig } from '../../src/domain/productionSupplyTypes';
import { sanitizeProductionForDraft } from '../../src/domain/productionDraft';
import { armySupplyResearch, projectArmySupply, syncedArmySupplyTechs } from '../../src/domain/armySupply';
import type { ArmyCostConfig } from '../../src/domain/armyCostConfig';
import { decodeArmySupply, emptyArmySupply, encodeArmySupply } from '../../src/features/production/armySupplyCodec';
import { compareTraining } from '../../src/features/production/trainCompareModel';
import { mergeSyncedSupply } from '../../src/features/production/useArmySupplyCivSync';

let ctx: ProductionContext;
let relicData: RelicIncomeData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('bad relic fixture');
  relicData = RELIC_INCOME_RAW;
});

const supply = (part: Partial<ProductionSupplyConfig> = {}, civSpecific?: ProductionCivSupplyConfig): ProductionSupplyConfig => ({
  ...DEFAULT_PRODUCTION_SUPPLY,
  ...part,
  enabled: true,
  fishTechs: part.fishTechs ?? [],
  ...(civSpecific ? { civSpecific } : {}),
});

const plan = (part: Partial<ProductionConfig>): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  rows: [{ unit: 83, building: 109, count: '1' }],
  techs: [],
  ...part,
});

const run = (part: Partial<ProductionConfig>) => calculateProduction(ctx, plan(part), { relicData });

describe('issue 1849 seven civilization-specific steady-state supply benchmarks', () => {
  it('1. Portuguese Feitoria (0/1/2): four-resource offset, stone surplus, and separate 20*N pop', () => {
    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 5, building: 87, count: '2' },
      { unit: 1001, building: 82, count: '1' },
    ];
    const base = run({ civ: 'Portuguese', age: 4, techs: [47], rows });
    expect(base.errors).toEqual([]);
    expect(base.total).toBe(35);

    const zero = run({ civ: 'Portuguese', age: 4, techs: [47], rows, supply: supply({}, { feitoria: '0' }) });
    expect(zero.total).toBe(35);
    expect(zero.supply?.population.facilities).toEqual([]);

    const one = run({ civ: 'Portuguese', age: 4, techs: [47], rows, supply: supply({}, { feitoria: '1' }) });
    const two = run({ civ: 'Portuguese', age: 4, techs: [47], rows, supply: supply({}, { feitoria: '2' }) });
    expect(one.errors).toEqual([]);
    expect(two.errors).toEqual([]);

    const ext1 = Object.fromEntries(one.supply!.externalItems.map((i) => [i.resource, i.amount]));
    const ext2 = Object.fromEntries(two.supply!.externalItems.map((i) => [i.resource, i.amount]));
    expect(ext1).toEqual({ Food: 96, Wood: 42, Gold: 60, Stone: 18 });
    expect(ext2).toEqual({ Food: 192, Wood: 84, Gold: 120, Stone: 36 });

    expect(two.total).toBe(17);
    expect(two.supply?.entities.villagers).toBe(17);
    expect(two.supply?.entities.facilities).toEqual([{ kind: 'feitoria', label: '座大商站', count: 2, population: 40 }]);
    expect(two.supply?.population.total).toBe(57);
    expect(two.supply?.population.facilities).toEqual([{ kind: 'feitoria', label: '大商站', count: 2, unitPop: 20, population: 40 }]);
    expect(two.supply?.savedVillagers).toBe(18);
    expect(two.supply?.savedPopulation).toBe(-22);
    expect(two.supply?.resources.map((r) => [r.key, r.rounded])).toEqual([
      ['Food', 4],
      ['Wood', 5],
      ['Gold', 8],
      ['Stone', 0],
    ]);
    const stone = two.supply!.resources.find((r) => r.key === 'Stone')!;
    expect(stone.surplus).toBeCloseTo(36, 6);
  });

  it('2. Burgundian Vineyards (754): Food(farm)->Gold DAG after relics, zero on non-farm or 0 net food', () => {
    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 38, building: 101, count: '2' },
    ];
    expect(productionTechs(ctx, { civ: 'Burgundians', age: 2 }).some((t) => t.id === 754)).toBe(false);
    expect(productionTechs(ctx, { civ: 'Burgundians', age: 3 }).some((t) => t.id === 754)).toBe(true);

    const onlyRelics = run({ civ: 'Burgundians', age: 3, rows, supply: supply({ relics: '4' }) });
    expect(onlyRelics.total).toBe(21);

    const withVineyards = run({ civ: 'Burgundians', age: 3, techs: [754], rows, supply: supply({ relics: '4' }) });
    expect(withVineyards.errors).toEqual([]);
    expect(withVineyards.total).toBe(20);
    expect(withVineyards.supply?.savedVillagers).toBe(10);
    expect(withVineyards.supply?.savedPopulation).toBe(10);
    const edge = withVineyards.supply!.byproductItems.find((b) => b.kind === 'vineyards')!;
    expect(edge.amount).toBeCloseTo(10.566, 3);
    expect(edge.perWorkerPerMin).toBeCloseTo(1.0596, 3);
    expect(withVineyards.supply!.resources.find((r) => r.key === 'Food')?.rounded).toBe(10);
    expect(withVineyards.supply!.resources.find((r) => r.key === 'Gold')?.rounded).toBe(10);

    // Switching foodTask away from farm or covering all food via fishing ships zeroes vineyards contribution
    const berries = run({ civ: 'Burgundians', age: 3, techs: [754], rows, supply: supply({ relics: '4', foodTask: 'berries' }) });
    expect(berries.supply?.byproductItems.filter((b) => b.kind === 'vineyards')).toHaveLength(0);
    const coveredByShips = run({ civ: 'Burgundians', age: 3, techs: [754], rows, supply: supply({ relics: '4', ships: '15', fishTechs: [65, 906] }) });
    expect(coveredByShips.supply!.byproductItems.find((b) => b.kind === 'vineyards')?.amount).toBe(0);
  });

  it('3. Vietnamese Paper Money (629): 4 lumber tiers with exact multiplier cancellation', () => {
    expect(productionTechs(ctx, { civ: 'Vietnamese', age: 3 }).some((t) => t.id === 629)).toBe(false);
    expect(productionTechs(ctx, { civ: 'Vietnamese', age: 4 }).some((t) => t.id === 629)).toBe(true);

    const tierSets = [[], [202], [202, 203], [202, 203, 221]] as const;
    const expectedRes266 = [1.5, 1.8, 2.16, 2.376];
    const ratios: number[] = [];
    tierSets.forEach((techs, i) => {
      const state = paperMoneyTierState(new Set(techs))!;
      expect(state.res266).toBeCloseTo(expectedRes266[i]!, 6);
      const res = run({
        civ: 'Vietnamese',
        age: 4,
        techs: [...techs, 629],
        rows: [{ unit: 492, building: 87, count: '2' }],
        supply: supply(),
      });
      ratios.push(res.supply!.byproductItems.find((b) => b.kind === 'paper-money')!.ratio);
    });
    // Algebraic cancellation: ratio = (res266/100) / workRate_wood is invariant across all 4 lumber tiers
    for (const ratio of ratios) expect(ratio).toBeCloseTo(ratios[0]!, 6);

    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 492, building: 87, count: '3' },
      { unit: 442, building: 45, count: '2' },
    ];
    const base = run({ civ: 'Vietnamese', age: 4, techs: [202, 203, 221], rows });
    expect(base.total).toBe(61);
    const ext = run({ civ: 'Vietnamese', age: 4, techs: [202, 203, 221, 629], rows, supply: supply() });
    expect(ext.errors).toEqual([]);
    expect(ext.total).toBe(59);
    expect(ext.supply?.savedVillagers).toBe(2);
    expect(ext.supply?.savedPopulation).toBe(2);
    const pm = ext.supply!.byproductItems.find((b) => b.kind === 'paper-money')!;
    expect(pm.amount).toBeCloseTo(23.9103, 2);
    expect(pm.perWorkerPerMin).toBeCloseTo(0.97, 1);
    expect(ext.supply!.resources.map((r) => [r.key, r.rounded])).toEqual([
      ['Food', 5],
      ['Wood', 25],
      ['Gold', 29],
      ['Stone', 0],
    ]);

    // Zero net wood gap -> zero paper money gold
    const zeroWood = run({ civ: 'Vietnamese', age: 4, techs: [629], rows: [{ unit: 83, building: 109, count: '1' }], supply: supply() });
    expect(zeroWood.supply!.byproductItems.find((b) => b.kind === 'paper-money')?.amount).toBe(0);
  });

  it('4. Georgian Fortified Church aura: baseRatePerMin Step-4 baseline (30->28, army 34->28) & Armenian exclusion', () => {
    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 38, building: 101, count: '2' },
    ];
    const zeroAura = run({ civ: 'Georgians', age: 3, rows, supply: supply({}, { churchAura: [] }) });
    expect(zeroAura.total).toBe(30);
    expect(zeroAura.supply?.savedVillagers).toBe(0);
    for (const r of zeroAura.supply!.resources) expect(r.baseIncome).toBeCloseTo(r.income, 6);

    const normal = run({ civ: 'Georgians', age: 3, rows, supply: supply({}, { churchAura: ['Food', 'Gold'] }) });
    expect(normal.errors).toEqual([]);
    expect(normal.total).toBe(28);
    expect(normal.supply?.sameRateBaselineVillagers).toBe(30);
    expect(normal.supply?.savedVillagers).toBe(2);
    expect(normal.supply?.savedPopulation).toBe(2);
    const f = normal.supply!.resources.find((r) => r.key === 'Food')!;
    const g = normal.supply!.resources.find((r) => r.key === 'Gold')!;
    const w = normal.supply!.resources.find((r) => r.key === 'Wood')!;
    expect(f.baseIncome).toBeCloseTo(28.0795, 3);
    expect(f.income).toBeCloseTo(30.5302, 3);
    expect(g.baseIncome).toBeCloseTo(17.7432, 3);
    expect(g.income).toBeCloseTo(19.094, 3);
    expect(w.baseIncome).toBeCloseTo(w.income, 6);

    // Army supply mode: 2 Stable Knights + 1 Range Archer + 2 Relics (unaffected by aura) + Food/Gold aura -> 34 -> 28
    const source: ArmyCostConfig = {
      civ: 'Georgians',
      age: '3',
      rows: [
        { unit: 38, qty: '10' },
        { unit: 4, qty: '12' },
      ],
      done: [],
      targets: [],
    };
    const settings = {
      ...emptyArmySupply(source),
      stance: 'current' as const,
      rows: [
        { building: 101, count: '2', confirmed: true },
        { building: 87, count: '1', confirmed: true },
      ],
      supply: supply({ relics: '2' }, { churchAura: ['Food', 'Gold'] }),
    };
    const armyCfg = projectArmySupply(ctx, source, settings).config!;
    const armyRes = calculateProduction(ctx, armyCfg, { relicData });
    expect(armyRes.errors).toEqual([]);
    expect(armyRes.total).toBe(28);
    expect(armyRes.supply?.sameRateBaselineVillagers).toBe(34);
    expect(armyRes.supply?.savedVillagers).toBe(6);
    expect(armyRes.supply?.savedPopulation).toBe(6);
    expect(armyRes.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(60, 6);
    expect(armyRes.supply?.resources.find((r) => r.key === 'Wood')?.income).toBeCloseTo(18.103, 2);

    // Armenians must fail closed in domain API
    expect(run({ civ: 'Armenians', age: 3, supply: supply({}, { churchAura: ['Food'] }) }).errors).toContain('强化教堂光环仅适用于格鲁吉亚城堡时代及以后。');
  });

  it('5. Gurjara Mill livestock: logarithmic benchmarks, minMills, and 0 supply pop', () => {
    expect(gurjaraMillFoodRate(0, 0).foodPerMin).toBe(0);
    expect(gurjaraMillFoodRate(1, 0).foodPerMin).toBeCloseTo(6.082, 3);
    expect(gurjaraMillFoodRate(8, 0).foodPerMin).toBeCloseTo(24.1416, 3);
    expect(gurjaraMillFoodRate(10, 0).foodPerMin).toBeCloseTo(26.8764, 3);
    expect(gurjaraMillFoodRate(11, 0).minMills).toBe(2);
    expect(gurjaraMillFoodRate(0, 6).foodPerMin).toBeCloseTo(25.5712, 3);
    const combo = gurjaraMillFoodRate(8, 4);
    expect(combo.foodPerMin).toBeCloseTo(31.1916, 3);
    expect(combo.minMills).toBe(2);

    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 1751, building: 101, count: '2' },
    ];
    expect(run({ civ: 'Gurjaras', age: 3, rows }).total).toBe(31);
    const ext = run({ civ: 'Gurjaras', age: 3, rows, supply: supply({}, { millSheep: '8', millCows: '4' }) });
    expect(ext.errors).toEqual([]);
    expect(ext.total).toBe(30);
    expect(ext.supply?.savedVillagers).toBe(1);
    expect(ext.supply?.savedPopulation).toBe(1);
    expect(ext.supply?.population.total).toBe(30);
    expect(ext.supply?.entities.facilities).toEqual([{ kind: 'gurjara-mill', label: '只驻扎牲畜', count: 12, population: 0, minMills: 2 }]);
  });

  it('6. Wei Tuntian (1061): 1.8 food/min/soldier, decoupled from training rows, 0 extra supply pop', () => {
    expect(tuntianFoodPerSoldierPerMin()).toBeCloseTo(1.8, 6);
    expect(productionTechs(ctx, { civ: 'Wei', age: 2 }).some((t) => t.id === 1061)).toBe(false);
    expect(productionTechs(ctx, { civ: 'Wei', age: 3 }).some((t) => t.id === 1061)).toBe(true);

    const rows = [
      { unit: 83, building: 109, count: '1' },
      { unit: 1944, building: 101, count: '2' },
    ];
    expect(run({ civ: 'Wei', age: 3, rows }).total).toBe(31);

    // Without 1061 researched, non-zero tuntianSoldiers fails closed
    expect(run({ civ: 'Wei', age: 3, rows, supply: supply({}, { tuntianSoldiers: '30' }) }).errors).toContain(
      '屯田陆军存量仅在魏城堡时代及以上且已研究屯田时生效。',
    );

    // With 1061 but 0 soldiers -> strictly 0 contribution despite active training rows
    const zeroSoldiers = run({ civ: 'Wei', age: 3, techs: [1061], rows, supply: supply({}, { tuntianSoldiers: '0' }) });
    expect(zeroSoldiers.errors).toEqual([]);
    expect(zeroSoldiers.total).toBe(31);
    expect(zeroSoldiers.supply?.externalItems).toEqual([]);

    // With 30 soldiers -> -54.0 F/min, 31 -> 29, total pop stays 29
    const active = run({ civ: 'Wei', age: 3, techs: [1061], rows, supply: supply({}, { tuntianSoldiers: '30' }) });
    expect(active.errors).toEqual([]);
    expect(active.total).toBe(29);
    expect(active.supply?.savedVillagers).toBe(2);
    expect(active.supply?.savedPopulation).toBe(2);
    expect(active.supply?.population.total).toBe(29);
    expect(active.supply?.externalItems.find((i) => i.sourceKind === 'facility')?.amount).toBeCloseTo(54, 6);
  });

  it('7. Khitan Pasture: zero farm drift, steadyRateClosed=false metadata, retains pasture warning', () => {
    const cs = readCivSupplyData()!;
    expect(cs.khitanPasture.steadyRateClosed).toBe(false);
    const base = run({ civ: 'Khitans', age: 3 });
    const ext = run({ civ: 'Khitans', age: 3, supply: supply() });
    expect(ext.errors).toEqual([]);
    expect(base.total).toBe(5);
    expect(ext.total).toBe(5);
    expect(ext.supply?.savedVillagers).toBe(0);
    expect(ext.supply?.savedPopulation).toBe(0);
    expect(Object.is(ext.supply?.savedPopulation, 0)).toBe(true);
    expect(ext.supply?.civMeta?.khitanPasture).toBe(true);
    expect(ext.resources.find((r) => r.key === 'Food')?.income).toBeCloseTo(28.0795, 3);
    expect(ext.warnings.some((w) => w.includes('牧场'))).toBe(true);
  });
});

describe('issue 1849 dual-mode codecs, pruning, cross-tool isolation, and 1v1 boundaries', () => {
  it('round-trips legacy URL params, preserves empty strings, and ignores dirty cross-civ URLs with notice', () => {
    const portCfg = plan({ civ: 'Portuguese', age: 4, supply: supply({}, { feitoria: '2' }) });
    const portQs = encodeProduction(portCfg);
    expect(portQs).toContain('feit=2');
    expect(decodeProduction('?' + portQs).config.supply?.civSpecific).toEqual({ feitoria: '2' });

    const geoCfg = plan({ civ: 'Georgians', age: 3, supply: supply({}, { churchAura: ['Gold', 'Food'] }) });
    const geoQs = encodeProduction(geoCfg);
    expect(geoQs).toContain('fc=food%2Cgold');
    expect(decodeProduction('?' + geoQs).config.supply?.civSpecific?.churchAura).toEqual(['Food', 'Gold']);

    // Empty string fidelity preserved for field errors
    const emptyPort = decodeProduction('?civ=Portuguese&age=4&sup=1&feit=');
    expect(emptyPort.errors).toEqual([]);
    expect(emptyPort.config.supply?.civSpecific?.feitoria).toBe('');
    expect(calculateProduction(ctx, emptyPort.config).errors).toContain('大商站座数须为 0–10 的整数。');

    // Invalid/duplicate fc token reports link format error
    expect(decodeProduction('?civ=Georgians&age=3&sup=1&fc=food,food').errors).toContain('链接中的强化教堂光环格式无效，已使用默认值。');
    expect(decodeProduction('?civ=Georgians&age=3&sup=1&fc=bogus').errors).toContain('链接中的强化教堂光环格式无效，已使用默认值。');

    // Armenian dirty URL ignores both churchAura and feitoria with exact notice
    const dirtyArm = decodeProduction('?civ=Armenians&age=3&sup=1&fc=food,gold&feit=2');
    const normArm = normalizeProductionSupplyForContext(ctx, dirtyArm.config);
    expect(normArm.config.supply?.civSpecific).toBeUndefined();
    expect(normArm.supplyNotices).toEqual([formatCivSupplyUrlNotice(['强化教堂光环', '大商站'])]);
    expect(calculateProduction(ctx, normArm.config).errors).toEqual([]);

    // P2-1: pruneCivSupplyForContext clears tuntianSoldiers when Wei clicks onSelectEco or onClear (removing 1061)
    const weiPruned = pruneCivSupplyForContext('Wei', 3, [], supply({}, { tuntianSoldiers: '30' }));
    expect(weiPruned.supply?.civSpecific).toBeUndefined();
    expect(weiPruned.ignoredLabels).toEqual(['屯田陆军存量']);

    // Draft sanitization clamps out-of-range civSpecific counts back to '0'
    const draft = sanitizeProductionForDraft(
      plan({ civ: 'Gurjaras', age: 3, supply: supply({}, { feitoria: '99', millSheep: '50', millCows: 'bad', tuntianSoldiers: '500' }) }),
    );
    expect(draft.supply?.civSpecific).toEqual({ feitoria: '0', millSheep: '0', millCows: '0', tuntianSoldiers: '0' });
  });

  it('enforces asv=2 8-key civSpecific whitelist, keeps asv=1 untouched, and preserves explicit uncheck on reload', () => {
    const source: ArmyCostConfig = {
      civ: 'Wei',
      age: '3',
      rows: [{ unit: 1944, qty: '10' }],
      done: ['t:1061'],
      targets: [],
    };
    const baseSettings = { ...emptyArmySupply(source), stance: 'current' as const };
    expect(encodeArmySupply(source, baseSettings)).toContain('asv=1');

    // armySupplyResearch excludes 754/629/1061 from asv=1 supported, while syncedArmySupplyTechs detects them
    expect(armySupplyResearch(ctx, source).completed.find((x) => x.entry.id === 1061)?.supported).toBe(false);
    expect(syncedArmySupplyTechs(ctx, source, baseSettings).automatic).toContain(1061);

    // First enable merges 1061; explicit uncheck clears it and round-trips cleanly via asv=2 without re-enabling
    const firstEnabled = mergeSyncedSupply(supply(), syncedArmySupplyTechs(ctx, source, baseSettings).automatic);
    expect(firstEnabled.civSpecific?.tuntian).toBe(true);
    const uncheckedUrl = encodeArmySupply(source, { ...baseSettings, supply: supply() });
    const reloaded = decodeArmySupply(uncheckedUrl);
    expect(reloaded.kind).toBe('valid');
    if (reloaded.kind === 'valid') expect(reloaded.settings.supply?.civSpecific?.tuntian).toBeUndefined();

    // Valid 8-key round-trip
    const validV2 = encodeArmySupply(source, {
      ...baseSettings,
      supply: supply({}, { tuntian: true, tuntianSoldiers: '30' }),
    });
    const decodedV2 = decodeArmySupply(validV2);
    expect(decodedV2.kind).toBe('valid');
    if (decodedV2.kind === 'valid') {
      expect(decodedV2.settings.supply?.civSpecific).toEqual({ tuntian: true, tuntianSoldiers: '30' });
    }

    // Unknown key or bad type in asv=2 civSpecific is rejected
    const p = new URLSearchParams(validV2);
    const obj = JSON.parse(p.get('asPlan')!);
    obj.supply.civSpecific = { unknownKey: '1' };
    p.set('asPlan', JSON.stringify(obj));
    expect(decodeArmySupply(p.toString()).kind).toBe('invalid');

    obj.supply.civSpecific = { churchAura: ['Food', 'Food'] };
    p.set('asPlan', JSON.stringify(obj));
    expect(decodeArmySupply(p.toString()).kind).toBe('invalid');
  });

  it('isolates 754/629/1061 from trainCompareModel, emits zero Latin text across 56 civs, and enforces 1v1 steady-state boundary', () => {
    expect(isCivSupplyTech(754, 'Burgundians')).toBe(true);
    expect(isCivSupplyTech(754, 'Franks')).toBe(false);
    expect(isCivSupplyTech(629, 'Vietnamese')).toBe(true);
    expect(isCivSupplyTech(1061, 'Wei')).toBe(true);

    const cmp = compareTraining(ctx, { unit: 38, age: 3, n: 10, civs: ['Burgundians', 'Wei'] });
    expect(cmp.errors).toEqual([]);
    for (const row of cmp.rows) {
      expect(row.techs).not.toContain(754);
      expect(row.techs).not.toContain(1061);
    }

    // Zero Latin letters in applied & warnings for all 7 target civs when civSpecific active
    const latin = /[A-Za-z]/;
    const targetChecks = [
      run({ civ: 'Portuguese', age: 4, supply: supply({}, { feitoria: '2' }) }),
      run({ civ: 'Burgundians', age: 3, techs: [754], supply: supply({ relics: '2' }) }),
      run({ civ: 'Vietnamese', age: 4, techs: [202, 203, 221, 629], rows: [{ unit: 492, building: 87, count: '2' }], supply: supply() }),
      run({ civ: 'Georgians', age: 3, supply: supply({}, { churchAura: ['Food', 'Gold'] }) }),
      run({ civ: 'Gurjaras', age: 3, supply: supply({}, { millSheep: '8', millCows: '4' }) }),
      run({ civ: 'Wei', age: 3, techs: [1061], supply: supply({}, { tuntianSoldiers: '30' }) }),
      run({ civ: 'Khitans', age: 3, supply: supply() }),
    ];
    for (const res of targetChecks) {
      expect(res.errors).toEqual([]);
      for (const text of [...res.applied, ...res.warnings]) expect(latin.test(text), text).toBe(false);
    }

    // 1v1 & steady-state boundary: no team trade or combat/pillage keys in eco.civSupply
    expect(Object.keys(ECO.civSupply ?? {}).sort()).toEqual([
      'feitoria',
      'fortifiedChurch',
      'gurjaraMill',
      'khitanPasture',
      'paperMoney',
      'tuntian',
      'vineyards',
    ]);
    expect(civs.length).toBe(56);
  });

  it('computes three-state savedPopulation without -0 across net-increase, net-saving, and neutral scenarios', () => {
    const portTechs = [13, 14, 47, 55, 202, 203, 213, 221, 249, 278, 279, 315];
    const portTwoRows = run({
      civ: 'Portuguese',
      age: 4,
      techs: portTechs,
      rows: [
        { unit: 1003, building: 82, count: '1' },
        { unit: 359, building: 12, count: '2' },
      ],
      supply: supply({ relics: '3' }, { feitoria: '2' }),
    });
    expect(portTwoRows.supply?.sameRateBaselineVillagers).toBe(35);
    expect(portTwoRows.supply?.population.total).toBe(58);
    expect(portTwoRows.supply?.savedVillagers).toBe(17);
    expect(portTwoRows.supply?.savedPopulation).toBe(-23);

    const portOneCastle = run({
      civ: 'Portuguese',
      age: 4,
      techs: portTechs,
      rows: [{ unit: 1003, building: 82, count: '1' }],
      supply: supply({ relics: '3' }, { feitoria: '2' }),
    });
    expect(portOneCastle.supply?.sameRateBaselineVillagers).toBe(20);
    expect(portOneCastle.supply?.population.total).toBe(49);
    expect(portOneCastle.supply?.savedVillagers).toBe(11);
    expect(portOneCastle.supply?.savedPopulation).toBe(-29);

    const varangianTrap = run({
      civ: 'Varangians',
      age: 4,
      techs: [13, 14, 55, 202, 203, 213, 221, 249, 278, 279, 315],
      rows: [
        { unit: 2709, building: 82, count: '1' },
        { unit: 441, building: 101, count: '2' },
      ],
      supply: supply({ relics: '3', ships: '41', fishSource: 'trap', fishWalk: 1, fishTechs: [65, 906] }),
    });
    expect(varangianTrap.supply?.sameRateBaselineVillagers).toBe(32);
    expect(varangianTrap.supply?.population.total).toBe(41);
    expect(varangianTrap.supply?.savedVillagers).toBe(32);
    expect(varangianTrap.supply?.savedPopulation).toBe(-9);

    const jpShips = run({ civ: 'Japanese', age: 3, rows: [{ unit: 38, building: 101, count: '2' }], supply: supply({ ships: '8', fishTechs: [65, 906] }) });
    expect(jpShips.supply?.savedVillagers).toBe(9);
    expect(jpShips.supply?.savedPopulation).toBe(1);

    const neutral = run({ civ: 'Franks', age: 3, supply: supply() });
    expect(neutral.supply?.savedPopulation).toBe(0);
    expect(Object.is(neutral.supply?.savedPopulation, 0)).toBe(true);
  });

  it('emits fish-trap rebuild wood warnings across 56 civs, blocks 5 negatives, covers army mode, and wraps .num.nw', () => {
    const GENERIC_WARN = '养鱼场的建造与续建木材消耗未计入（通用单座基础造价 100 木，本模型不计补建伐木工，实际需额外预留木材）。';
    const MALAY_WARN = '养鱼场的建造与续建木材消耗未计入（马来享有约三分之一造价减免与 2130 食物容量加成，实际扣木取整待客户端核实；本模型不计补建伐木工）。';
    const varangian = run({
      civ: 'Varangians',
      age: 4,
      techs: [13, 14, 55, 202, 203, 213, 221, 249, 278, 279, 315],
      rows: [
        { unit: 2709, building: 82, count: '1' },
        { unit: 441, building: 101, count: '2' },
      ],
      supply: supply({ relics: '3', ships: '41', fishSource: 'trap', fishWalk: 1, fishTechs: [65, 906] }),
    });
    expect(varangian.warnings).toContain(GENERIC_WARN);
    const malay = run({ civ: 'Malay', age: 4, supply: supply({ ships: '8', fishSource: 'trap', fishWalk: 1, fishTechs: [65, 906] }) });
    expect(malay.warnings).toContain(MALAY_WARN);
    expect(malay.warnings).not.toContain(GENERIC_WARN);
    for (const w of [...varangian.warnings, ...malay.warnings]) {
      expect(w).not.toContain('710');
      expect(w).not.toContain('66.5');
    }

    const vSource: ArmyCostConfig = {
      civ: 'Varangians',
      age: '4',
      rows: [
        { unit: 2709, qty: '10' },
        { unit: 441, qty: '10' },
      ],
      done: [],
      targets: [],
    };
    const armyTrapCfg = projectArmySupply(ctx, vSource, {
      ...emptyArmySupply(vSource),
      stance: 'current',
      rows: [
        { building: 82, count: '1', confirmed: true },
        { building: 101, count: '2', confirmed: true },
      ],
      supply: supply({ relics: '3', ships: '41', fishSource: 'trap', fishWalk: 1, fishTechs: [65, 906] }),
    }).config!;
    expect(calculateProduction(ctx, armyTrapCfg, { relicData }).warnings).toContain(GENERIC_WARN);

    for (const neg of [
      run({ civ: 'Varangians', age: 4 }),
      run({ civ: 'Varangians', age: 4, supply: supply({ ships: '0', fishSource: 'trap' }) }),
      run({ civ: 'Varangians', age: 4, supply: supply({ ships: '120', fishSource: 'trap' }) }),
      run({ civ: 'Varangians', age: 4, supply: supply({ ships: '', fishSource: 'trap' }) }),
      run({ civ: 'Varangians', age: 4, supply: supply({ ships: '41', fishSource: 'deep' }) }),
      run({ civ: 'Varangians', age: 4, supply: supply({ ships: '41', fishSource: 'shore' }) }),
    ]) {
      expect(neg.warnings.some((w) => w.includes('养鱼场的建造与续建木材消耗未计入'))).toBe(false);
    }

    const latin = /[A-Za-z]/;
    for (const c of civs) {
      const res = run({ civ: c.en, age: 4, supply: supply({ ships: '8', fishSource: 'trap', fishWalk: 1, fishTechs: [65, 906] }) });
      expect(res.errors, c.en).toEqual([]);
      expect(res.warnings, c.en).toContain(c.en === 'Malay' ? MALAY_WARN : GENERIC_WARN);
      for (const text of [...res.applied, ...res.warnings]) expect(latin.test(text), `${c.en}: ${text}`).toBe(false);
    }

    expect(renderToStaticMarkup(createElement(ProductionWarningText, { text: GENERIC_WARN }))).toContain('<span class="num nw">100 木</span>');
    expect(renderToStaticMarkup(createElement(ProductionWarningText, { text: MALAY_WARN }))).toContain('<span class="num nw">2130 食物</span>');
    expect(
      renderToStaticMarkup(
        createElement(ProductionWarningText, { text: '高棉农田免回仓按固定数据工作率连续估算（不受田距与推车影响，固定数据已含 0.95 倍率）。' }),
      ),
    ).toContain('<span class="num nw">0.95 倍率</span>');
    const mayanHtml = renderToStaticMarkup(
      createElement(ProductionWarningText, {
        text: '玛雅启用多元供给后，农田等采集按固定数据工作率与资源产量配对净效率（0.81 × 1.15 = 0.9315）估算，单农略慢于未启用多元供给时的基础基线；储量多持续 15% 与补田未模拟。',
      }),
    );
    expect(mayanHtml).toContain('<span class="num nw">0.81 × 1.15 = 0.9315</span>');
    expect(mayanHtml).toContain('<span class="num nw">15%</span>');
  });

  it('Issue 1894: ProductionWarningText 在普通数值与乘等式两分支均优先完整包裹「人口」并保留「人」与既有单位', () => {
    const plainHtml = renderToStaticMarkup(createElement(ProductionWarningText, { text: '占用 12 人口，单位折算 0.9 人口，另含 12 人与 25 食。' }));
    expect(plainHtml).toBe(
      '占用 <span class="num nw">12 人口</span>，单位折算 <span class="num nw">0.9 人口</span>，另含 <span class="num nw">12 人</span>与 <span class="num nw">25 食</span>。',
    );

    const exprHtml = renderToStaticMarkup(createElement(ProductionWarningText, { text: '每波 3 × 4 = 12 人口，编组 3 × 4 = 12 人。' }));
    expect(exprHtml).toBe('每波 <span class="num nw">3 × 4 = 12 人口</span>，编组 <span class="num nw">3 × 4 = 12 人</span>。');

    const mixedHtml = renderToStaticMarkup(
      createElement(ProductionWarningText, {
        text: '测试（该加成另含农田采集 −5%、伐木 +10%）：需 100 木、2130 食物、25 食、0.95 倍率、15% 与 12 人口。',
      }),
    );
    expect(mixedHtml).toBe(
      '测试（该加成另含<span class="num nw">农田采集 −5%</span>、<span class="num nw">伐木 +10%</span>）：需 <span class="num nw">100 木</span>、<span class="num nw">2130 食物</span>、<span class="num nw">25 食</span>、<span class="num nw">0.95 倍率</span>、<span class="num nw">15%</span> 与 <span class="num nw">12 人口</span>。',
    );
  });
});
