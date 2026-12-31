/**
 * Consolidated external production supply (relics, fishing ships, villager gather fixes, byproduct DAGs),
 * 7 civ-specific steady-state supply models, army supply handoff, Fortified Church (all 56 civs trees audit)
 * & Mapuche Settlement production (#1195 / #1326 / #1340 / #1539 / #1848 / #1849).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { ECO as eco } from '../../src/data/eco';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { armyResearchChoices, evaluateArmyCost } from '../../src/domain/armyCost';
import { ARMY_COST_DATA, emptyArmyCost, type ArmyCostConfig } from '../../src/domain/armyCostConfig';
import { armySupplyResearch, projectArmySupply, syncedArmySupplyTechs } from '../../src/domain/armySupply';
import { computeProductionBenchmark } from '../../src/domain/dashboardEconomyProduction';
import { PRODUCTION_BENCHMARKS } from '../../src/domain/dashboardEconomyTypes';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import {
  calculateProduction,
  decodeProduction,
  DEFAULT_PRODUCTION,
  encodeProduction,
  mapucheSettlementFooterSummary,
  mapucheSettlementUnitTimes,
  productionBuildings,
  productionUnits,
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
import { productionMode, selectedProductionMode } from '../../src/domain/productionMode';
import { solveProductionSupply, topoSortByproductEdges, validateProductionSupply } from '../../src/domain/productionSupply';
import { normalizeProductionSupplyForContext, SUPPLY_URL_NOTICE } from '../../src/domain/productionSupplyCodec';
import { fishingTechEarliestAge, normalizedFishTechs, productionSupplyGather } from '../../src/domain/productionSupplyGather';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionCivSupplyConfig, type ProductionSupplyConfig } from '../../src/domain/productionSupplyTypes';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { MAPUCHE_CIV, MAPUCHE_SETTLEMENT_UNITS, SETTLEMENT, trainingAtBuilding, trainingSites } from '../../src/domain/unitTrainingSites';
import { encodeArmyCost } from '../../src/features/production/armyCostCodec';
import { armySupplyHref, decodeArmySupply, emptyArmySupply, encodeArmySupply } from '../../src/features/production/armySupplyCodec';
import { resolveArmySupplyReturnTarget } from '../../src/features/production/ProductionModeNav';
import { villagerCivNotes } from '../../src/features/production/productionSupplyCopy';
import { mergeSyncedSupply } from '../../src/features/production/useArmySupplyCivSync';

let ctx: ProductionContext;
let relicData: RelicIncomeData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('bad relic fixture');
  relicData = RELIC_INCOME_RAW;
});

const mkSupply = (part: Partial<ProductionSupplyConfig> = {}, civSpecific?: ProductionCivSupplyConfig): ProductionSupplyConfig => ({
  ...DEFAULT_PRODUCTION_SUPPLY,
  ...part,
  enabled: true,
  fishTechs: part.fishTechs ?? [],
  ...(civSpecific ? { civSpecific } : {}),
});
const mkPlan = (part: Partial<ProductionConfig>): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  rows: [{ unit: 83, building: 109, count: '1' }],
  techs: [],
  ...part,
});
const run = (part: Partial<ProductionConfig>, relic = true) => calculateProduction(ctx, mkPlan(part), relic ? { relicData } : { relicData: null });

describe('External production supply: relics, fishing ships, gather tasks & byproduct DAGs (#1848)', () => {
  it('computes Burgundian/Aztec/Hindustani relic & fishing offsets with entity/pop separation and graceful degradation', () => {
    const rows = [{ unit: 38, building: 101, count: '2' }, { unit: 83, building: 109, count: '1' }];
    expect(run({ civ: 'Burgundians', rows }).total).toBe(30);
    const relics = run({ civ: 'Burgundians', rows, supply: mkSupply({ relics: '4' }) });
    expect([relics.total, relics.supply?.savedVillagers, relics.supply?.population.total]).toEqual([21, 9, 21]);
    expect(run({ civ: 'Burgundians', rows, supply: mkSupply({ relics: '4', atheism: true }) }).total).toBe(26);
    const fishing = run({ civ: 'Burgundians', rows, supply: mkSupply({ relics: '4', ships: '8', fishTechs: [65, 906] }) });
    expect([fishing.total, fishing.supply?.population.total, fishing.supply?.savedVillagers, fishing.supply?.savedPopulation, fishing.supply?.pureShips?.ships]).toEqual([14, 22, 16, 8, 11]);

    // Aztec & Hindustani 506 symmetry + null relicData graceful degradation
    expect(run({ civ: 'Aztecs', supply: mkSupply({ relics: '4' }) }).supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(159.6, 3);
    expect(run({ civ: 'Hindustanis', techs: [506], supply: mkSupply({ relics: '4' }) }).supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(132, 3);
    expect(run({ civ: 'Hindustanis', supply: mkSupply({ relics: '4', grandTrunkRoad: true }) }).supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(132, 3);
    const degraded = run({ civ: 'Japanese', supply: mkSupply({ relics: '4', ships: '8', fishTechs: [65, 906] }) }, false);
    expect([degraded.errors.length, degraded.supply?.externalItems.filter((i) => i.sourceKind === 'relic').length, degraded.supply?.fishing.foodTotalPerMin]).toEqual([0, 0, expect.closeTo(252.4103, 3)]);
  });

  it('locks fishing ship benchmarks, 906/65 ages across 56 civs, villager gather rates & acyclic byproduct DAGs', () => {
    for (const [civ, exp] of [['Japanese', 252.4103], ['Dravidians', 230.0198], ['Danes', 233.5496], ['Berbers', 224.2059], ['Mayans', 222.5084], ['Varangians', 222.407]] as const) {
      expect(run({ civ, supply: mkSupply({ ships: '8', fishTechs: [65, 906] }) }).supply?.fishing.foodTotalPerMin, civ).toBeCloseTo(exp, 3);
    }
    for (const c of civs) {
      expect([fishingTechEarliestAge(ctx, c.en, 906), fishingTechEarliestAge(ctx, c.en, 65)], c.en).toEqual(c.en === 'Burgundians' ? [1, 2] : [2, 3]);
    }
    expect(normalizedFishTechs([65])).toEqual([65, 906]);
    expect(run({ civ: 'Franks', age: 3, supply: mkSupply({ fishTechs: [65] }) }).errors).toContain('刺网需要先研究钓线。');

    // Villager gather task rates & Khmer farm walk invariance & Malians +10% gold
    for (const [civ, foodTask, exp] of [
      ['Khmer', 'farm', 30.21], ['Britons', 'sheep', 22.4363], ['Mapuche', 'berries', 21.5777], ['Mongols', 'hunt', 30.6679], ['Dravidians', 'fish', 22.8521],
    ] as const) {
      expect(run({ civ, supply: mkSupply({ foodTask }) }).resources.find((r) => r.key === 'Food')?.income, `${civ}:${foodTask}`).toBeCloseTo(exp, 4);
    }
    expect(run({ civ: 'Khmer', farm: 10, supply: mkSupply({ foodTask: 'farm' }) }).resources.find((r) => r.key === 'Food')?.income).toBeCloseTo(30.21, 4);
    expect(run({ civ: 'Malians', rows: [{ unit: 38, building: 101, count: '2' }], supply: mkSupply() }).total).toBe(25);

    // Byproduct DAGs (Shu, Portuguese berries, Poles stone->gold, Varangians hunt->gold) & cycle fail-closed
    const solveSynth = (civ: string, foodTask: ProductionSupplyConfig['foodTask'], spend: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>) => {
      const cfg = mkPlan({ civ, supply: mkSupply({ foodTask }) }) as ProductionConfig & { supply: ProductionSupplyConfig };
      return solveProductionSupply(spend, productionSupplyGather(cfg, new Set()), cfg, cfg.supply);
    };
    expect(solveSynth('Shu', 'farm', { Food: 3, Wood: 100, Gold: 0, Stone: 0 }).ledger.resources.find((r) => r.key === 'Food')).toMatchObject({ rounded: 0, byproduct: expect.closeTo(7, 6) });
    expect(run({ civ: 'Shu', rows: [{ unit: 24, building: 87, count: '2' }, { unit: 83, building: 109, count: '1' }], supply: mkSupply() }).total).toBe(23);
    expect(solveSynth('Portuguese', 'berries', { Food: 60, Wood: 50, Gold: 0, Stone: 0 }).ledger.resources.find((r) => r.key === 'Wood')?.byproduct).toBeCloseTo(19.99998, 4);
    expect(solveSynth('Poles', 'farm', { Food: 0, Wood: 0, Gold: 28, Stone: 30 }).ledger.resources.find((r) => r.key === 'Gold')?.byproduct).toBeCloseTo(9.99999, 4);
    expect(solveSynth('Varangians', 'hunt', { Food: 100, Wood: 0, Gold: 20, Stone: 0 }).ledger.resources.find((r) => r.key === 'Gold')?.byproduct).toBeCloseTo(10.01, 4);
    expect(topoSortByproductEdges([{ source: 'Wood', target: 'Food' }, { source: 'Food', target: 'Wood' }])).toBeNull();
    expect(validateProductionSupply(ctx, mkPlan({ civ: 'Franks', age: 3 }), mkSupply({ relics: '99' })).errors.length).toBeGreaterThan(0);
    expect([SUPPLY_URL_NOTICE.length > 0, computeProductionBenchmark(ctx, PRODUCTION_BENCHMARKS[0]!).rows.length]).toEqual([true, 41]);
  });
});

describe('Seven civilization-specific steady-state supply models & codecs (#1849)', () => {
  it('verifies Feitoria, Vineyards, Paper Money, Fortified Church aura, Gurjara Mill, Wei Tuntian & Khitan Pasture', () => {
    // 1. Portuguese Feitoria (2 -> 40 facility pop, total 57, savedVillagers 18, savedPop -22)
    const portRows = [{ unit: 83, building: 109, count: '1' }, { unit: 5, building: 87, count: '2' }, { unit: 1001, building: 82, count: '1' }];
    const f2 = run({ civ: 'Portuguese', age: 4, techs: [47], rows: portRows, supply: mkSupply({}, { feitoria: '2' }) });
    expect([f2.total, f2.supply?.population.total, f2.supply?.savedVillagers, f2.supply?.savedPopulation]).toEqual([17, 57, 18, -22]);

    // 2. Burgundian Vineyards (754)
    const burRows = [{ unit: 83, building: 109, count: '1' }, { unit: 38, building: 101, count: '2' }];
    const vin = run({ civ: 'Burgundians', age: 3, techs: [754], rows: burRows, supply: mkSupply({ relics: '4' }) });
    expect([vin.total, vin.supply?.byproductItems.find((b) => b.kind === 'vineyards')?.amount]).toEqual([20, expect.closeTo(10.566, 3)]);

    // 3. Vietnamese Paper Money (629): algebraic ratio invariance across 4 lumber tiers
    const ratios = [[], [202], [202, 203], [202, 203, 221]].map((t) => {
      expect(paperMoneyTierState(new Set(t))).not.toBeNull();
      return run({ civ: 'Vietnamese', age: 4, techs: [...t, 629], rows: [{ unit: 492, building: 87, count: '2' }], supply: mkSupply() }).supply!.byproductItems.find((b) => b.kind === 'paper-money')!.ratio;
    });
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0]!, 6);

    // 4. Georgian Fortified Church aura (30 -> 28) & Armenian exclusion
    const geo = run({ civ: 'Georgians', age: 3, rows: burRows, supply: mkSupply({}, { churchAura: ['Food', 'Gold'] }) });
    expect([geo.total, geo.supply?.savedVillagers]).toEqual([28, 2]);
    expect(run({ civ: 'Armenians', age: 3, supply: mkSupply({}, { churchAura: ['Food'] }) }).errors.length).toBeGreaterThan(0);

    // 5. Gurjara Mill livestock logarithmic rates & 0 supply pop
    expect([gurjaraMillFoodRate(8, 0).foodPerMin, gurjaraMillFoodRate(8, 4).minMills]).toEqual([expect.closeTo(24.1416, 3), 2]);
    const gurj = run({ civ: 'Gurjaras', age: 3, rows: [{ unit: 83, building: 109, count: '1' }, { unit: 1751, building: 101, count: '2' }], supply: mkSupply({}, { millSheep: '8', millCows: '4' }) });
    expect([gurj.total, gurj.supply?.population.total]).toEqual([30, 30]);

    // 6. Wei Tuntian (1061): 1.8 F/min/soldier, fail-closed without 1061
    expect(tuntianFoodPerSoldierPerMin()).toBeCloseTo(1.8, 6);
    expect(run({ civ: 'Wei', age: 3, rows: [{ unit: 83, building: 109, count: '1' }], supply: mkSupply({}, { tuntianSoldiers: '30' }) }).errors.length).toBeGreaterThan(0);
    const wei = run({ civ: 'Wei', age: 3, techs: [1061], rows: [{ unit: 83, building: 109, count: '1' }, { unit: 1944, building: 101, count: '2' }], supply: mkSupply({}, { tuntianSoldiers: '30' }) });
    expect([wei.total, wei.supply?.externalItems.find((i) => i.sourceKind === 'facility')?.amount]).toEqual([29, expect.closeTo(54, 6)]);

    // 7. Khitan Pasture + URL codec / pruning helpers
    expect(readCivSupplyData()?.khitanPasture.steadyRateClosed).toBe(false);
    expect(run({ civ: 'Khitans', age: 3, supply: mkSupply() }).supply?.civMeta?.khitanPasture).toBe(true);
    expect([isCivSupplyTech(754), isCivSupplyTech(629), isCivSupplyTech(1061)]).toEqual([true, true, true]);
    const pruned = pruneCivSupplyForContext('Franks', 4, [], mkSupply({}, { feitoria: '2' }));
    expect([pruned.ignoredLabels.length > 0, formatCivSupplyUrlNotice(pruned.ignoredLabels).length > 0]).toEqual([true, true]);
    const portCfg = mkPlan({ civ: 'Portuguese', age: 4, supply: mkSupply({}, { feitoria: '2' }) });
    expect(decodeProduction('?' + encodeProduction(portCfg)).config.supply?.civSpecific).toEqual({ feitoria: '2' });
    expect(normalizeProductionSupplyForContext(ctx, portCfg).config.supply?.civSpecific).toEqual({ feitoria: '2' });
    const mergedSup = mergeSyncedSupply(mkSupply(), [834, 506, 754]);
    expect([mergedSup.mahayana, mergedSup.grandTrunkRoad, mergedSup.civSpecific?.vineyards]).toEqual([true, true, true]);
    const benLedger: ArmyCostConfig = { ...emptyArmyCost('Bengalis', '4'), rows: [{ unit: 83, qty: '10' }], done: ['t:834'] };
    const benSettings = { ...emptyArmySupply(benLedger), stance: 'current' as const };
    expect(syncedArmySupplyTechs(ctx, benLedger, benSettings, armySupplyResearch(ctx, benLedger)).automatic).toContain(834);
  });
});

describe('Army supply handoff, Fortified Church 56-civ tree audit & Mapuche Settlement (#1195 / #1326 / #1340 / #1539)', () => {
  it('enforces army supply stance isolation, codec roundtrip, Mapuche 1380 & Bohemian 1709 Chemistry gate', () => {
    const ledger: ArmyCostConfig = { ...emptyArmyCost('Goths', '4'), rows: [761, 359, 36].map((unit) => ({ unit, qty: '1' })) };
    const setups = [{ building: 12, count: '2', confirmed: true }, { building: 12, count: '3', confirmed: true }, { building: 49, count: '1', confirmed: true }];
    const planSettings = { ...emptyArmySupply(ledger), stance: 'plan' as const, planned: [16, 47], rows: setups };
    expect(armySupplyHref(emptyArmyCost())).toBeNull();
    expect(projectArmySupply(ctx, ledger, { ...planSettings, stance: 'current' }).config).toBeNull();
    const planned = projectArmySupply(ctx, ledger, planSettings);
    expect(calculateProduction(ctx, planned.config!).total).toBe(76);
    expect(armySupplyResearch(ctx, ledger).planned.filter((c) => c.supported).map((c) => c.entry.id).filter((id): id is number => id !== null).sort((a, b) => a - b)).toEqual([16, 47]);

    const qs = encodeArmySupply(ledger, planSettings);
    expect([productionMode('?' + qs).kind, selectedProductionMode(productionMode(qs))]).toEqual(['supply', 'legacy']);
    expect(decodeArmySupply(qs)).toEqual({ kind: 'valid', source: ledger, sourceQuery: encodeArmyCost(ledger), settings: planSettings });
    const stale = new URLSearchParams(qs);
    stale.set('asSource', encodeArmyCost(ledger, 'old'));
    expect(ARMY_COST_DATA).not.toBe('old');
    expect(decodeArmySupply(stale.toString()).kind).toBe('invalid');
    expect(decodeArmySupply('?mode=army-supply')).toEqual({ kind: 'empty' });
    expect(decodeArmySupply('mode=army-supply')).toEqual({ kind: 'empty' });
    expect(decodeArmySupply('?mode=army-supply&asv=1').kind).toBe('invalid');
    expect(resolveArmySupplyReturnTarget('?mode=army-supply')).toMatchObject({ hasVerifiedSource: false, to: '/production?mode=army-cost' });
    expect(resolveArmySupplyReturnTarget(stale.toString())).toMatchObject({ hasVerifiedSource: true, subtitle: '回原账' });

    // Bohemians Houfnice (1709) blocked in current stance without t:47 / t:787
    const bohSrc: ArmyCostConfig = { ...emptyArmyCost('Bohemians', '4'), rows: [{ unit: 1709, qty: '2' }] };
    expect([armyResearchChoices(ctx, bohSrc).includes(47), evaluateArmyCost(ctx, bohSrc).total.Gold]).toEqual([true, 1450]);
    const bRows = [{ building: 49, count: '1', confirmed: true }];
    expect(projectArmySupply(ctx, bohSrc, { ...emptyArmySupply(bohSrc), stance: 'current', rows: bRows }).config).toBeNull();
    const bReady = projectArmySupply(ctx, { ...bohSrc, done: ['t:47'] }, { ...emptyArmySupply(bohSrc), stance: 'current', rows: bRows });
    expect(calculateProduction(ctx, bReady.config!).total).toBe(26);
  });

  it('audits all 56 civ trees for trainable (unit, building) parity, Fortified Church & Mapuche Settlement multipliers', () => {
    // Fortified Church (#1326)
    const arm = calculateProduction(ctx, decodeProduction('?civ=Armenians&age=3&rows=125%3A1806%3A1%2C1811%3A1806%3A1').config);
    expect([arm.errors.length, arm.lines[0]!.seconds, arm.lines[1]!.seconds]).toEqual([0, eco.units[125]!.trainTime, eco.units[1811]!.trainTime]);
    expect(productionUnits(ctx, mkPlan({ civ: 'Georgians', age: 3 })).some((u) => u.id === 1811)).toBe(false);
    expect(run({ civ: 'Armenians', age: 3, rows: [{ unit: 125, building: 104, count: '1' }] }).errors.length).toBeGreaterThan(0);

    // Exhaustive 56-civ trees.json trainable (unit, building) zero-omission check
    for (const c of civs) {
      const cfg = mkPlan({ civ: c.en, age: 4, techs: [16, 47, 483] });
      for (const [bId, , , cells] of ctx.trees.t[c.en] ?? []) {
        for (const [, , kind, uid, avail] of cells) {
          if (kind !== 'u' || avail !== 1 || uid === CUMAN_MERCENARY_KIPCHAK_ID) continue;
          const u = ctx.core.unitById[uid];
          if (!u || !eco.units[uid]) continue;
          expect(productionBuildings(ctx, cfg, u), `${c.en} u=${uid} b=${bId}`).toContain(bId);
        }
      }
    }

    // Mapuche Settlement (#1340): 5 units, age multipliers, Conscription excluded at Settlement, footer summary
    expect([SETTLEMENT, MAPUCHE_SETTLEMENT_UNITS.map((x) => x.id)]).toEqual([2556, [7, 6, 93, 358, 359]]);
    const mapuSites = trainingSites(ctx.core.unitById[7]!, MAPUCHE_CIV);
    expect(mapuSites?.kind === 'available' ? mapuSites.additional : undefined).toEqual([{ building: SETTLEMENT, civ: MAPUCHE_CIV }]);
    expect(trainingAtBuilding(ctx.core.unitById[1155]!, SETTLEMENT)).toBeNull();
    const mTimes = mapucheSettlementUnitTimes(ctx.core.unitById[7]!);
    expect(mTimes?.length).toBe(3);
    expect(mapucheSettlementFooterSummary()).toMatchObject({ imperialApproxOne: true });
    const setBase = run({ civ: MAPUCHE_CIV, age: 4, techs: [], rows: [{ unit: 6, building: SETTLEMENT, count: '1' }] });
    const setCon = run({ civ: MAPUCHE_CIV, age: 4, techs: [315], rows: [{ unit: 6, building: SETTLEMENT, count: '1' }] });
    expect(setCon.lines[0]!.seconds).toBeCloseTo(setBase.lines[0]!.seconds, 8);
    expect(run({ civ: 'Franks', age: 4, rows: [{ unit: 6, building: SETTLEMENT, count: '1' }] }).errors.length).toBeGreaterThan(0);
  });

  it('issue 2627: 高棉 8 组农田/羊 × farm=0/1 × sup=0/1 同源矩阵与玛雅供给文案', () => {
    const baseCfg = (civ: string, farm: number, supply?: ProductionSupplyConfig): ProductionConfig => ({
      civ,
      age: 4,
      techs: [],
      walk: 3,
      farm,
      rows: [{ unit: 83, building: 109, count: '1' }],
      ...(supply ? { supply } : {}),
    });
    const mkSup = (foodTask: 'farm' | 'sheep'): ProductionSupplyConfig => ({ ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, foodTask });
    const ctxLocal: ProductionContext = { core: ctx.core, trees: ctx.trees };

    // 高棉 farm=1 农田：sup=0 与 sup=1 均 30.21，无重复 applied，无未计入告警
    const k1f0 = calculateProduction(ctxLocal, baseCfg('Khmer', 1));
    const k1f1 = calculateProduction(ctxLocal, baseCfg('Khmer', 1, mkSup('farm')));
    expect(k1f0.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(30.21, 2);
    expect(k1f1.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(30.21, 2);
    expect(k1f1.applied.filter((s) => s.includes('高棉农田免回仓'))).toHaveLength(1);
    expect(k1f0.warnings.join()).not.toContain('免磨坊');
    expect(k1f1.warnings.join()).not.toContain('免磨坊');

    // 高棉 farm=0 农田：sup=0 与 sup=1 均 31.80，保留边界提示，文案不含 0.95
    const k0f0 = calculateProduction(ctxLocal, baseCfg('Khmer', 0));
    const k0f1 = calculateProduction(ctxLocal, baseCfg('Khmer', 0, mkSup('farm')));
    expect(k0f0.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(31.8, 2);
    expect(k0f1.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(31.8, 2);
    expect(k0f0.warnings.join()).toContain('农民不需要磨坊');
    expect(k0f1.warnings.join()).toContain('农民不需要磨坊');
    expect(villagerCivNotes(baseCfg('Khmer', 0, mkSup('farm')), mkSup('farm')).join()).not.toContain('0.95');
    expect(villagerCivNotes(baseCfg('Khmer', 1, mkSup('farm')), mkSup('farm')).join()).toContain('0.95');

    // 高棉切羊（sup=1）：farm=1 18.291 / farm=0 19.80，不标已计入也不残留高棉农田告警
    const k1s = calculateProduction(ctxLocal, baseCfg('Khmer', 1, mkSup('sheep')));
    const k0s = calculateProduction(ctxLocal, baseCfg('Khmer', 0, mkSup('sheep')));
    expect(k1s.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(18.291, 3);
    expect(k0s.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(19.8, 2);
    expect(k1s.applied.join()).not.toContain('农田免回仓');
    expect(k0s.applied.join()).not.toContain('农田免回仓');
    expect(k0s.warnings.join()).not.toContain('农民不需要磨坊');
    expect(villagerCivNotes(baseCfg('Khmer', 1, mkSup('sheep')), mkSup('sheep')).join()).not.toContain('农田免回仓');

    // 玛雅 farm=1 农田：sup=0 === sup=1 === 26.37，文案同步
    const m0 = calculateProduction(ctxLocal, baseCfg('Mayans', 1));
    const m1 = calculateProduction(ctxLocal, baseCfg('Mayans', 1, mkSup('farm')));
    expect(m0.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(26.37, 2);
    expect(m1.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(26.37, 2);
    expect(villagerCivNotes(baseCfg('Mayans', 1, mkSup('farm')), mkSup('farm')).join()).toContain('选择农田时与基础方案采用相同的采集速率');
  });

  it('issue 2759: 全 56 国同 ID 多训练建筑不变量及神庙护卫修道院/保加利亚营垒双点契约', () => {
    const multiSiteIds = new Set<number>();
    for (const c of civs) {
      const blocks = ctx.trees.t[c.en];
      if (!blocks) continue;
      const byUnit = new Map<number, Set<number>>();
      for (const [bid, , , cells] of blocks) {
        for (const [, , kind, id, avail] of cells) {
          if (kind !== 'u' || avail !== 1 || !ctx.core.unitById[id] || !eco.units[id]) continue;
          const set = byUnit.get(id) ?? new Set<number>();
          set.add(bid);
          byUnit.set(id, set);
        }
      }
      for (const [id, bs] of byUnit) if (bs.size >= 2) multiSiteIds.add(id);
    }
    expect([...multiSiteIds].sort((a, b) => a - b)).toEqual([6, 7, 93, 358, 359, 440, 2586, 2587]);

    const u7 = ctx.core.unitById[7]!;
    const u440 = ctx.core.unitById[440]!;
    const u2586 = ctx.core.unitById[2586]!;
    const u2587 = ctx.core.unitById[2587]!;

    expect(trainingAtBuilding(u7, 2556)).toEqual({ civs: ['Mapuche'] });
    expect(trainingAtBuilding(u7, 87)).toBeNull();
    expect(trainingAtBuilding(u440, 1251)).toEqual({ civs: ['Bulgarians'] });
    expect(trainingAtBuilding(u440, 82)).toBeNull();
    expect(trainingAtBuilding(u2586, 104)).toEqual({ civs: ['Muisca'] });
    expect(trainingAtBuilding(u2586, 12)).toBeNull();
    expect(trainingAtBuilding(u2587, 104)).toEqual({ civs: ['Muisca'] });
    expect(trainingAtBuilding(u2587, 12)).toBeNull();

    expect(trainingSites(u440, 'Bulgarians')).toEqual({
      kind: 'available',
      primary: { building: 82, civ: 'Bulgarians' },
      additional: [{ building: 1251, civ: 'Bulgarians' }],
    });
    expect(trainingSites(u440, 'Franks')).toBeNull();
    expect(trainingSites(u2587, 'Muisca')).toEqual({
      kind: 'available',
      primary: { building: 12, civ: 'Muisca' },
      additional: [{ building: 104, civ: 'Muisca' }],
    });
    expect(trainingSites(u2587, 'Franks')).toEqual({ kind: 'unavailable' });

    const calc = (cfg: Partial<ProductionConfig> & Pick<ProductionConfig, 'civ' | 'age' | 'rows'>) =>
      calculateProduction({ core: ctx.core, trees: ctx.trees }, { ...DEFAULT_PRODUCTION, techs: [], ...cfg });

    expect(calc({ civ: 'Muisca', age: 3, rows: [{ unit: 2586, building: 12, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(28, 4);
    expect(calc({ civ: 'Muisca', age: 3, rows: [{ unit: 2586, building: 104, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(25, 4);
    expect(calc({ civ: 'Muisca', age: 4, techs: [315], rows: [{ unit: 2586, building: 12, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(28 / 1.33, 2);
    expect(calc({ civ: 'Muisca', age: 4, techs: [315], rows: [{ unit: 2586, building: 104, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(25, 4);
    expect(calc({ civ: 'Muisca', age: 4, rows: [{ unit: 2587, building: 12, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(24, 4);
    expect(calc({ civ: 'Muisca', age: 4, rows: [{ unit: 2587, building: 104, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(18, 4);
    expect(calc({ civ: 'Muisca', age: 4, techs: [315], rows: [{ unit: 2587, building: 12, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(24 / 1.33, 2);
    expect(calc({ civ: 'Muisca', age: 4, techs: [315], rows: [{ unit: 2587, building: 104, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(18, 4);
    expect(calc({ civ: 'Bulgarians', age: 4, rows: [{ unit: 440, building: 1251, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(25, 4);
    expect(calc({ civ: 'Bulgarians', age: 4, techs: [315], rows: [{ unit: 440, building: 1251, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(25 / 1.33, 2);
    expect(calc({ civ: 'Bulgarians', age: 4, techs: [315], rows: [{ unit: 440, building: 82, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(25 / 1.33, 2);
    expect(calc({ civ: 'Franks', age: 4, rows: [{ unit: 440, building: 1251, count: '1' }] }).errors.length).toBeGreaterThan(0);
    expect(calc({ civ: 'Franks', age: 4, rows: [{ unit: 2587, building: 104, count: '1' }] }).errors.length).toBeGreaterThan(0);
  });
});
