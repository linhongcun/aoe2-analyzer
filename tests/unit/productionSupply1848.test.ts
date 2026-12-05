import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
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
import { projectArmySupply, syncedArmySupplyTechs } from '../../src/domain/armySupply';
import { computeProductionBenchmark } from '../../src/domain/dashboardEconomyProduction';
import { PRODUCTION_BENCHMARKS } from '../../src/domain/dashboardEconomyTypes';
import { applyProductionDraft, sanitizeProductionForDraft } from '../../src/domain/productionDraft';
import { isDefaultProduction } from '../../src/domain/productionTransfer';
import { fishingTechEarliestAge, normalizedFishTechs, productionSupplyGather } from '../../src/domain/productionSupplyGather';
import { solveProductionSupply, topoSortByproductEdges, validateProductionSupply } from '../../src/domain/productionSupply';
import { SUPPLY_URL_NOTICE, normalizeProductionSupplyForContext } from '../../src/domain/productionSupplyCodec';
import { DEFAULT_PRODUCTION_SUPPLY, type ProductionSupplyConfig } from '../../src/domain/productionSupplyTypes';
import { decodeArmySupply, emptyArmySupply, encodeArmySupply } from '../../src/features/production/armySupplyCodec';
import type { ArmyCostConfig } from '../../src/domain/armyCostConfig';

let ctx: ProductionContext;
let relicData: RelicIncomeData;

beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('bad relic fixture');
  relicData = RELIC_INCOME_RAW;
});

const supply = (part: Partial<ProductionSupplyConfig> = {}): ProductionSupplyConfig => ({
  ...DEFAULT_PRODUCTION_SUPPLY,
  ...part,
  enabled: true,
  fishTechs: part.fishTechs ?? [],
});

const plan = (part: Partial<ProductionConfig>): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  rows: [{ unit: 83, building: 109, count: '1' }],
  techs: [],
  ...part,
});

const run = (part: Partial<ProductionConfig>, relic = true) => calculateProduction(ctx, plan(part), relic ? { relicData } : { relicData: null });

describe('issue 1848 relics and dual-mode benchmarks', () => {
  it('calculates Burgundian relic, atheism, and fishing offsets with entity/pop separation', () => {
    const rows = [
      { unit: 38, building: 101, count: '2' },
      { unit: 83, building: 109, count: '1' },
    ];
    const base = run({ civ: 'Burgundians', rows });
    expect(base.total).toBe(30);
    expect(base.supply).toBeUndefined();

    const relics = run({ civ: 'Burgundians', rows, supply: supply({ relics: '4' }) });
    expect(relics.errors).toEqual([]);
    expect(relics.total).toBe(21);
    expect(relics.supply?.entities).toEqual({ villagers: 21, fishingShips: 0, relics: 4, facilities: [] });
    expect(relics.supply?.population).toEqual({ villagers: 21, villagerUnitPop: 1, fishingShips: 0, relics: 0, facilities: [], total: 21 });
    expect(relics.supply?.savedVillagers).toBe(9);
    expect(relics.supply?.savedPopulation).toBe(9);
    expect(relics.supply?.resources.map((r) => r.key)).toEqual(['Food', 'Wood', 'Gold', 'Stone']);

    const atheism = run({ civ: 'Burgundians', rows, supply: supply({ relics: '4', atheism: true }) });
    expect(atheism.total).toBe(26);
    expect(atheism.supply?.savedVillagers).toBe(4);
    expect(atheism.supply?.savedPopulation).toBe(4);

    const fishing = run({ civ: 'Burgundians', rows, supply: supply({ relics: '4', ships: '8', fishTechs: [65, 906] }) });
    expect(fishing.total).toBe(14);
    expect(fishing.supply?.entities).toEqual({ villagers: 14, fishingShips: 8, relics: 4, facilities: [] });
    expect(fishing.supply?.population).toEqual({ villagers: 14, villagerUnitPop: 1, fishingShips: 8, relics: 0, facilities: [], total: 22 });
    expect(fishing.supply?.savedVillagers).toBe(16);
    expect(fishing.supply?.savedPopulation).toBe(8);
    expect(fishing.supply?.pureShips?.ships).toBe(11);
    expect(fishing.supply?.pureShips?.hasOtherFoodExternal).toBe(true);
  });

  it('matches Burgundian army-supply 4-relic benchmark (34 -> 24)', () => {
    const source: ArmyCostConfig = {
      civ: 'Burgundians',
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
    };
    const baseCfg = projectArmySupply(ctx, source, settings).config!;
    expect(calculateProduction(ctx, baseCfg).total).toBe(34);
    const extCfg = projectArmySupply(ctx, source, { ...settings, supply: supply({ relics: '4' }) }).config!;
    const extRes = calculateProduction(ctx, extCfg, { relicData });
    expect(extRes.total).toBe(24);
    expect(extRes.supply?.savedVillagers).toBe(10);
    expect(extRes.supply?.savedPopulation).toBe(10);
  });

  it('applies Aztec and Hindustani 506 relic modifiers symmetrically and degrades cleanly when relicData is null', () => {
    const aztecs = run({ civ: 'Aztecs', supply: supply({ relics: '4' }) });
    expect(aztecs.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(159.6, 3);
    const aztecsAth = run({ civ: 'Aztecs', supply: supply({ relics: '4', atheism: true }) });
    expect(aztecsAth.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(79.8, 3);

    // Normal mode via config.techs=[506] without supply.grandTrunkRoad
    const hinduTech = run({ civ: 'Hindustanis', techs: [506], supply: supply({ relics: '4' }) });
    expect(hinduTech.errors).toEqual([]);
    expect(hinduTech.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(132, 3);
    expect(hinduTech.resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(19.094, 3);

    // Domain symmetry via supply.grandTrunkRoad=true without config.techs=[506]
    const hinduFlag = run({ civ: 'Hindustanis', techs: [], supply: supply({ relics: '4', grandTrunkRoad: true }) });
    expect(hinduFlag.errors).toEqual([]);
    expect(hinduFlag.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(132, 3);
    expect(hinduFlag.resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(19.094, 3);

    const hinduAth = run({ civ: 'Hindustanis', techs: [506], supply: supply({ relics: '4', atheism: true }) });
    expect(hinduAth.supply?.externalItems.find((i) => i.sourceKind === 'relic')?.amount).toBeCloseTo(66, 3);

    const degraded = run({ civ: 'Japanese', supply: supply({ relics: '4', ships: '8', fishTechs: [65, 906] }) }, false);
    expect(degraded.errors).toEqual([]);
    expect(degraded.supply?.externalItems.filter((i) => i.sourceKind === 'relic')).toHaveLength(0);
    expect(degraded.supply?.fishing.foodTotalPerMin).toBeCloseTo(252.4103, 3);
  });
});

describe('issue 1848 fishing ships, dock techs, and surplus', () => {
  it('matches generic source/tech rates and zero-walk parity', () => {
    expect(run({ civ: 'Franks', supply: supply({ ships: '8' }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(177.8824, 3);
    expect(run({ civ: 'Franks', supply: supply({ ships: '8', fishTechs: [906] }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(199.7838, 3);
    expect(run({ civ: 'Franks', supply: supply({ ships: '8', fishTechs: [65, 906] }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(222.407, 3);
    expect(run({ civ: 'Franks', supply: supply({ ships: '8', fishSource: 'shore', fishTechs: [65, 906] }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(
      132.0858,
      3,
    );
    expect(run({ civ: 'Franks', supply: supply({ ships: '8', fishSource: 'trap', fishTechs: [65, 906] }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(
      187.111,
      3,
    );
    expect(run({ civ: 'Franks', supply: supply({ ships: '8', fishWalk: 0 }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(201.6, 4);
    expect(run({ civ: 'Dravidians', supply: supply({ ships: '8', fishWalk: 0 }) }).supply?.fishing.foodTotalPerMin).toBeCloseTo(201.6, 4);
  });

  it.each([
    ['Japanese', 252.4103],
    ['Dravidians', 230.0198],
    ['Danes', 233.5496],
    ['Berbers', 224.2059],
    ['Mayans', 222.5084],
    ['Varangians', 222.407],
  ])('matches %s 8-ship Castle deep-fish benchmark', (civ, expectedTotal) => {
    const r = run({ civ, supply: supply({ ships: '8', fishTechs: [65, 906] }) });
    expect(r.errors).toEqual([]);
    expect(r.supply?.fishing.foodTotalPerMin).toBeCloseTo(expectedTotal, 3);
  });

  it('records Varangian ship gold exactly once and reports double surplus on 1 TC', () => {
    const r = run({ civ: 'Varangians', supply: supply({ ships: '8', fishTechs: [65, 906] }) });
    expect(r.supply?.externalItems.filter((i) => i.sourceKind === 'fishing-ship' && i.resource === 'Gold')).toHaveLength(1);
    const food = r.supply!.resources.find((item) => item.key === 'Food')!;
    const gold = r.supply!.resources.find((item) => item.key === 'Gold')!;
    expect(food.rounded).toBe(0);
    expect(food.surplus).toBeCloseTo(102.407, 3);
    expect(gold.rounded).toBe(0);
    expect(gold.surplus).toBeCloseTo(22.2629, 3);
  });

  it('computes Japanese surplus and pure-ship conversion vs generic', () => {
    const rows = [{ unit: 38, building: 101, count: '2' }];
    const jp = run({ civ: 'Japanese', rows, supply: supply({ ships: '8', fishTechs: [65, 906] }) });
    const jpFood = jp.supply!.resources.find((item) => item.key === 'Food')!;
    expect(jpFood.rounded).toBe(0);
    expect(jpFood.surplus).toBeCloseTo(12.4103, 3);
    expect(jp.supply?.pureShips?.ships).toBe(8);
    expect(jp.supply?.pureShips?.hasOtherFoodExternal).toBe(false);

    const generic = run({ civ: 'Franks', rows, supply: supply({ ships: '8', fishTechs: [65, 906] }) });
    expect(generic.supply?.pureShips?.ships).toBe(9);
  });

  it('validates 906/65 earliest ages across all 56 civs and ignores stale 906.pre=199', () => {
    for (const c of civs) {
      expect(fishingTechEarliestAge(ctx, c.en, 906)).toBe(c.en === 'Burgundians' ? 1 : 2);
      expect(fishingTechEarliestAge(ctx, c.en, 65)).toBe(c.en === 'Burgundians' ? 2 : 3);
    }
    expect(normalizedFishTechs([65])).toEqual([65, 906]);
    expect(run({ civ: 'Burgundians', age: 1, supply: supply({ fishTechs: [906] }) }).errors).toEqual([]);
    expect(run({ civ: 'Burgundians', age: 2, supply: supply({ fishTechs: [65, 906] }) }).errors).toEqual([]);
    expect(run({ civ: 'Franks', age: 1, supply: supply({ fishTechs: [906] }) }).errors).toContain('当前文明或时代不可用钓线。');
    expect(run({ civ: 'Franks', age: 3, supply: supply({ fishTechs: [65] }) }).errors).toContain('刺网需要先研究钓线。');
  });
});

describe('issue 1848 villager gather fixes, byproduct DAG, Mahayana, and warnings', () => {
  it('matches fixed villager gather rates across tasks and civs without cross-task leakage', () => {
    const foodCases: [string, ProductionSupplyConfig['foodTask'], number][] = [
      ['Danes', 'farm', 29.4863],
      ['Khmer', 'farm', 30.21],
      ['Mapuche', 'farm', 28.0795],
      ['Franks', 'sheep', 18.291],
      ['Britons', 'sheep', 22.4363],
      ['Tatars', 'sheep', 18.2925],
      ['Byzantines', 'berries', 17.2622],
      ['Franks', 'berries', 19.6396],
      ['Mapuche', 'berries', 21.5777],
      ['Franks', 'hunt', 22.6133],
      ['Mongols', 'hunt', 30.6679],
      ['Goths', 'hunt', 23.1747],
      ['Franks', 'fish', 19.5085],
      ['Dravidians', 'fish', 22.8521],
    ];
    for (const [civ, foodTask, expected] of foodCases) {
      const r = run({ civ, supply: supply({ foodTask }) });
      expect(r.errors).toEqual([]);
      expect(r.resources.find((item) => item.key === 'Food')?.income, `${civ}:${foodTask}`).toBeCloseTo(expected, 4);
    }

    // Khmer farm ignores farm walk distance and keeps fixed .dat 0.53 * 0.95 * 60 = 30.21
    expect(run({ civ: 'Khmer', farm: 10, supply: supply({ foodTask: 'farm' }) }).resources.find((r) => r.key === 'Food')?.income).toBeCloseTo(30.21, 4);

    // Aztecs +3 carry helps at walk=3 and equals generic at walk=0
    expect(run({ civ: 'Aztecs', walk: 3, supply: supply() }).resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(18.7003, 4);
    expect(run({ civ: 'Aztecs', walk: 0, supply: supply() }).resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(22.8, 4);

    // Malians +10% gold deposit reduces 2-stable knights 26 -> 25
    const malians = run({ civ: 'Malians', rows: [{ unit: 38, building: 101, count: '2' }], supply: supply() });
    expect(malians.resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(19.5175, 4);
    expect(malians.total).toBe(25);

    // Romans Heavy Plow + Slavs eco techs match base gatherModel cleanly
    for (const civ of ['Romans', 'Slavs'] as const) {
      const techs = productionTechs(ctx, { civ, age: 4 })
        .filter((t) => [12, 13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279].includes(t.id))
        .map((t) => t.id);
      const base = run({ civ, age: 4, techs });
      const ext = run({ civ, age: 4, techs, supply: supply() });
      for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
        expect(ext.resources.find((r) => r.key === k)?.income, `${civ}:${k}`).toBeCloseTo(base.resources.find((r) => r.key === k)!.income, 4);
      }
    }
  });

  it('solves civ-scoped acyclic byproduct DAGs and fails closed on cycles', () => {
    const solveSynthetic = (
      civ: string,
      foodTask: ProductionSupplyConfig['foodTask'],
      spend: Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>,
      ships = '0',
    ) => {
      const cfg = plan({ civ, supply: supply({ foodTask, ships, fishTechs: ships === '0' ? [] : [65, 906] }) }) as ProductionConfig & {
        supply: ProductionSupplyConfig;
      };
      const gather = productionSupplyGather(cfg, new Set());
      return solveProductionSupply(spend, gather, cfg, cfg.supply);
    };

    // Shu W=100, F=3 -> 7 food byproduct, 0 farmers, +4 surplus
    const shuSynth = solveSynthetic('Shu', 'farm', { Food: 3, Wood: 100, Gold: 0, Stone: 0 });
    expect(shuSynth.error).toBeUndefined();
    const shuFood = shuSynth.ledger.resources.find((r) => r.key === 'Food')!;
    expect(shuFood.rounded).toBe(0);
    expect(shuFood.byproduct).toBeCloseTo(7, 6);
    expect(shuFood.surplus).toBeCloseTo(4, 6);

    // Shu UX benchmark: 2 Archery Range Crossbowman + 1 TC -> 24 -> 23, warnings cleared
    const shuRows = [
      { unit: 24, building: 87, count: '2' },
      { unit: 83, building: 109, count: '1' },
    ];
    expect(run({ civ: 'Shu', rows: shuRows }).total).toBe(24);
    const shuExt = run({ civ: 'Shu', rows: shuRows, supply: supply() });
    expect(shuExt.total).toBe(23);
    expect(shuExt.supply?.savedVillagers).toBe(1);
    expect(shuExt.supply?.savedPopulation).toBe(1);
    expect(shuExt.warnings).toEqual([]);

    // Portuguese berries F=60, W=50 -> 20 wood byproduct -> 4 foragers + 2 lumberjacks
    const portBerries = solveSynthetic('Portuguese', 'berries', { Food: 60, Wood: 50, Gold: 0, Stone: 0 });
    expect(portBerries.ledger.resources.find((r) => r.key === 'Food')?.rounded).toBe(4);
    expect(portBerries.ledger.resources.find((r) => r.key === 'Wood')?.rounded).toBe(2);
    expect(portBerries.ledger.resources.find((r) => r.key === 'Wood')?.byproduct).toBeCloseTo(19.99998, 4);
    // Portuguese switched to farm OR covered by ships -> 0 byproduct wood
    expect(solveSynthetic('Portuguese', 'farm', { Food: 60, Wood: 50, Gold: 0, Stone: 0 }).ledger.resources.find((r) => r.key === 'Wood')?.byproduct).toBe(0);
    expect(
      solveSynthetic('Portuguese', 'berries', { Food: 60, Wood: 50, Gold: 0, Stone: 0 }, '4').ledger.resources.find((r) => r.key === 'Wood')?.byproduct,
    ).toBe(0);

    // Poles S=30, G=28 -> continuous 10.00 gold -> 2 stone + 2 gold
    const poles = solveSynthetic('Poles', 'farm', { Food: 0, Wood: 0, Gold: 28, Stone: 30 });
    expect(poles.ledger.resources.find((r) => r.key === 'Stone')?.rounded).toBe(2);
    expect(poles.ledger.resources.find((r) => r.key === 'Gold')?.rounded).toBe(2);
    expect(poles.ledger.resources.find((r) => r.key === 'Gold')?.byproduct).toBeCloseTo(9.99999, 4);

    // Varangians eligible food task vs farm/berries
    expect(
      solveSynthetic('Varangians', 'hunt', { Food: 100, Wood: 0, Gold: 20, Stone: 0 }).ledger.resources.find((r) => r.key === 'Gold')?.byproduct,
    ).toBeCloseTo(10.01, 4);
    expect(solveSynthetic('Varangians', 'farm', { Food: 100, Wood: 0, Gold: 20, Stone: 0 }).ledger.resources.find((r) => r.key === 'Gold')?.byproduct).toBe(0);

    // Cycle detection fail-closed
    expect(
      topoSortByproductEdges([
        { source: 'Wood', target: 'Food' },
        { source: 'Food', target: 'Wood' },
      ]),
    ).toBeNull();
  });

  it('computes Bengali Mahayana 22.4 population while keeping production total as entity villagers', () => {
    const r = run({
      civ: 'Bengalis',
      age: 4,
      rows: [
        { unit: 83, building: 109, count: '1' },
        { unit: 1134, building: 101, count: '1' },
      ],
      supply: supply({ ships: '8', fishTechs: [65, 906], mahayana: true }),
    });
    expect(r.errors).toEqual([]);
    expect(r.total).toBe(16);
    expect(r.supply?.entities).toEqual({ villagers: 16, fishingShips: 8, relics: 0, facilities: [] });
    expect(r.supply?.population).toEqual({ villagers: 14.4, villagerUnitPop: 0.9, fishingShips: 8, relics: 0, facilities: [], total: 22.4 });
    expect(r.supply?.savedVillagers).toBe(8);
    expect(r.supply?.savedPopulation).toBe(1.6);
    expect(r.supply?.pureShips?.ships).toBe(14);
  });

  it('deduplicates handled warnings, retains unhandled warnings, and emits zero Latin letters across 56 civs', () => {
    for (const civ of ['Aztecs', 'Danes', 'Khmer', 'Malians', 'Mayans', 'Portuguese', 'Shu', 'Dravidians', 'Mapuche', 'Goths']) {
      expect(run({ civ, supply: supply() }).warnings, civ).toEqual([]);
    }
    expect(run({ civ: 'Khitans', supply: supply() }).warnings.some((w) => w.includes('牧场'))).toBe(true);
    expect(run({ civ: 'Sicilians', supply: supply() }).warnings.some((w) => w.includes('农田升级'))).toBe(true);
    expect(run({ civ: 'Poles', supply: supply() }).warnings.some((w) => w.includes('庄园'))).toBe(true);
    expect(run({ civ: 'Poles', supply: supply() }).warnings.some((w) => w.includes('石矿工'))).toBe(false);
    expect(run({ civ: 'Chinese', supply: supply() }).warnings.some((w) => w.includes('团队经济机制'))).toBe(true);

    const latin = /[A-Za-z]/;
    for (const c of civs) {
      for (const age of [1, 2, 3, 4]) {
        const res = run({ civ: c.en, age, supply: supply() });
        for (const text of [...res.applied, ...res.warnings]) {
          expect(latin.test(text), `${c.en}@${age}: ${text}`).toBe(false);
        }
      }
    }
  });
});

describe('issue 1848 codecs, P2 guardrails, army sync, and zero-regression sentinel', () => {
  it('keeps disabled URLs 6-key byte-compatible and preserves empty/out-of-range inputs in sup=1', () => {
    const cfg = plan({ civ: 'Franks', age: 3 });
    expect(encodeProduction(cfg)).toBe('civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1');
    const decoded = decodeProduction('?civ=Franks&age=3&walk=3&farm=1&techs=&rows=83%3A109%3A1');
    expect(decoded.errors).toEqual([]);
    expect(decoded.config).toEqual({ civ: 'Franks', age: 3, techs: [], walk: 3, farm: 1, rows: [{ unit: 83, building: 109, count: '1' }] });
    expect('supply' in decoded.config).toBe(false);

    const full = plan({ supply: supply({ relics: '4', ships: '8', fishTechs: [65, 906], fishSource: 'trap', fishWalk: 0, foodTask: 'sheep', atheism: true }) });
    const text = encodeProduction(full);
    expect(text).toContain('sup=1');
    expect(decodeProduction('?' + text).config.supply).toEqual(full.supply);

    // P2-3 empty string fidelity & out-of-range preservation
    const emptyRaw = decodeProduction('?civ=Franks&age=3&sup=1&relics=&ships=');
    expect(emptyRaw.errors).toEqual([]);
    expect(emptyRaw.config.supply?.relics).toBe('');
    expect(emptyRaw.config.supply?.ships).toBe('');
    const validation = validateProductionSupply(ctx, emptyRaw.config, emptyRaw.config.supply!);
    expect(validation.fieldErrors.relics).toBe('圣物数量须为 0–20 的整数。');
    expect(validation.fieldErrors.ships).toBe('捕鱼船数量须为 0–100 的整数。');

    // URL cross-civ normalization produces notice while direct domain fails closed
    const badCross = decodeProduction('?civ=Burgundians&age=3&sup=1&maha=1');
    expect(calculateProduction(ctx, badCross.config).errors).toContain('大乘佛教仅适用于孟加拉帝王时代。');
    const normalized = normalizeProductionSupplyForContext(ctx, badCross.config);
    expect(normalized.config.supply?.mahayana).toBe(false);
    expect(normalized.supplyNotices).toEqual([SUPPLY_URL_NOTICE]);

    // Draft & transfer helpers
    expect(isDefaultProduction(DEFAULT_PRODUCTION)).toBe(true);
    expect(isDefaultProduction({ ...DEFAULT_PRODUCTION, supply: supply() })).toBe(false);
    const sanitized = sanitizeProductionForDraft(plan({ supply: supply({ relics: '99', ships: 'abc' }) }));
    expect(sanitized.supply?.relics).toBe('0');
    expect(sanitized.supply?.ships).toBe('0');
    const appliedDraft = applyProductionDraft(
      ctx,
      plan({ civ: 'Franks', age: 3 }),
      plan({ civ: 'Bengalis', age: 4, supply: supply({ mahayana: true, ships: '5' }) }),
    );
    expect(appliedDraft.config.supply?.ships).toBe('5');
    expect(appliedDraft.config.supply?.mahayana).toBe(false);
  });

  it('keeps asv=1 strict 5-key, round-trips asv=2 with empty civSpecific, and syncs army techs', () => {
    const source: ArmyCostConfig = {
      civ: 'Hindustanis',
      age: '3',
      rows: [{ unit: 83, qty: '10' }],
      done: ['t:506'],
      targets: ['t:906'],
    };
    const settings = { ...emptyArmySupply(source), stance: 'current' as const };
    const v1 = encodeArmySupply(source, settings);
    expect(v1).toContain('asv=1');
    expect(decodeArmySupply(v1).kind).toBe('valid');

    // Injecting supply into asv=1 must be rejected
    const badV1Params = new URLSearchParams(v1);
    const badPlan = JSON.parse(badV1Params.get('asPlan')!);
    badPlan.supply = supply({ relics: '4' });
    badV1Params.set('asPlan', JSON.stringify(badPlan));
    expect(decodeArmySupply(badV1Params.toString()).kind).toBe('invalid');

    // asv=2 round-trip + civSpecific empty allowed, non-empty rejected
    const v2 = encodeArmySupply(source, { ...settings, supply: supply({ relics: '4', grandTrunkRoad: true }) });
    expect(v2).toContain('asv=2');
    const decodedV2 = decodeArmySupply(v2);
    expect(decodedV2.kind).toBe('valid');
    if (decodedV2.kind === 'valid') {
      expect(decodedV2.settings.supply?.relics).toBe('4');
      expect(decodedV2.settings.supply?.grandTrunkRoad).toBe(true);
    }

    const v2WithEmptyCivSpecific = new URLSearchParams(v2);
    const planObj = JSON.parse(v2WithEmptyCivSpecific.get('asPlan')!);
    planObj.supply.civSpecific = {};
    v2WithEmptyCivSpecific.set('asPlan', JSON.stringify(planObj));
    expect(decodeArmySupply(v2WithEmptyCivSpecific.toString()).kind).toBe('valid');

    planObj.supply.civSpecific = { feitoria: 1 };
    v2WithEmptyCivSpecific.set('asPlan', JSON.stringify(planObj));
    expect(decodeArmySupply(v2WithEmptyCivSpecific.toString()).kind).toBe('invalid');

    // syncedArmySupplyTechs picks up valid done & planned techs and ignores invalid target entries
    expect(syncedArmySupplyTechs(ctx, source, settings).automatic).toEqual([506]);
    expect(syncedArmySupplyTechs(ctx, source, { ...settings, stance: 'plan' }).automatic).toEqual([506]);
    const bengaliSource: ArmyCostConfig = {
      civ: 'Bengalis',
      age: '4',
      rows: [{ unit: 83, qty: '10' }],
      done: ['t:906'],
      targets: ['t:834'],
    };
    const bengaliSettings = { ...emptyArmySupply(bengaliSource), stance: 'current' as const };
    expect(syncedArmySupplyTechs(ctx, bengaliSource, bengaliSettings).automatic).toEqual([906]);
    expect(syncedArmySupplyTechs(ctx, bengaliSource, { ...bengaliSettings, stance: 'plan' }).automatic).toEqual([906, 834]);
  });

  it('preserves dashboard economy 4-group 199-row baseline with zero drift', () => {
    const groups = PRODUCTION_BENCHMARKS.map((benchmark) => computeProductionBenchmark(ctx, benchmark));
    expect(groups.map((g) => g.rows.length)).toEqual([41, 54, 54, 50]);
    expect(groups[0]!.villagerRanked[0]!.item.civ).toBe('Berbers');
    expect(groups[0]!.villagerRanked[0]!.item.villagers).toBe(23);
    expect(groups[0]!.rows.find((r) => r.civ === 'Malians')?.villagers).toBe(26);
    expect(groups[0]!.rows.find((r) => r.civ === 'Khmer')?.villagers).toBe(26);
  });
});

describe('steady-state supply Khmer farm & Hindustani gtr=1 codec regressions', () => {
  it('keeps Khmer farm at 30.21 across distances, beats generic at farm>=1, isolates other tasks, and keeps Mayan 28.19', () => {
    const pikemen = [{ unit: 93, building: 12, count: '3' }];
    const impTechs = [13, 14, 213, 249];
    for (const farm of [0, 0.5, 1, 2, 3, 5, 10]) {
      const khmer = run({ civ: 'Khmer', age: 4, walk: 3, farm, techs: impTechs, rows: pikemen, supply: supply({ foodTask: 'farm' }) });
      expect(khmer.errors).toEqual([]);
      expect(khmer.resources.find((r) => r.key === 'Food')?.income, `khmer@${farm}`).toBeCloseTo(30.21, 4);
      expect(khmer.resources.find((r) => r.key === 'Food')?.rounded, `khmer-vils@${farm}`).toBe(10);
    }
    for (const [farm, expectedRate, expectedVils] of [
      [1, 30.15, 10],
      [3, 27.32, 11],
      [5, 24.98, 12],
      [10, 20.56, 14],
    ] as const) {
      const khmer = run({ civ: 'Khmer', age: 4, walk: 3, farm, techs: impTechs, rows: pikemen, supply: supply({ foodTask: 'farm' }) });
      const italians = run({ civ: 'Italians', age: 4, walk: 3, farm, techs: impTechs, rows: pikemen, supply: supply({ foodTask: 'farm' }) });
      expect(italians.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(expectedRate, 2);
      expect(italians.resources.find((r) => r.key === 'Food')?.rounded).toBe(expectedVils);
      expect(khmer.resources.find((r) => r.key === 'Food')!.income).toBeGreaterThan(italians.resources.find((r) => r.key === 'Food')!.income);
    }
    const italiansZero = run({ civ: 'Italians', age: 4, walk: 3, farm: 0, techs: impTechs, rows: pikemen, supply: supply({ foodTask: 'farm' }) });
    expect(italiansZero.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(31.8, 4);
    for (const [farm, genericRate] of [
      [1, 28.08],
      [3, 22.75],
      [5, 19.13],
    ] as const) {
      const khmer = run({ civ: 'Khmer', age: 3, farm, supply: supply({ foodTask: 'farm' }) });
      const italians = run({ civ: 'Italians', age: 3, farm, supply: supply({ foodTask: 'farm' }) });
      expect(italians.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(genericRate, 2);
      expect(khmer.resources.find((r) => r.key === 'Food')!.income).toBeGreaterThan(italians.resources.find((r) => r.key === 'Food')!.income);
    }
    for (const foodTask of ['berries', 'sheep', 'hunt', 'fish'] as const) {
      const khmer = run({ civ: 'Khmer', age: 3, walk: 3, farm: 3, supply: supply({ foodTask }) });
      const italians = run({ civ: 'Italians', age: 3, walk: 3, farm: 3, supply: supply({ foodTask }) });
      expect(khmer.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(italians.resources.find((r) => r.key === 'Food')!.income, 6);
    }
    const mayanBase = run({ civ: 'Mayans', age: 4, walk: 3, farm: 1, techs: impTechs, rows: pikemen });
    const mayanSup = run({ civ: 'Mayans', age: 4, walk: 3, farm: 1, techs: impTechs, rows: pikemen, supply: supply({ foodTask: 'farm' }) });
    expect(mayanBase.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(30.15, 2);
    expect(mayanBase.resources.find((r) => r.key === 'Food')!.rounded).toBe(10);
    expect(mayanSup.resources.find((r) => r.key === 'Food')!.income).toBeCloseTo(28.19, 2);
    expect(mayanSup.resources.find((r) => r.key === 'Food')!.rounded).toBe(11);
  });

  it('round-trips Hindustani gtr=1, preserves techs=506 links cleanly, and enforces invalid/cross-civ guards', () => {
    const camelRows = [{ unit: 207, building: 101, count: '1' }];
    const baseTechs = [13, 14, 47, 55, 182, 213, 249, 315];
    const flagCfg = plan({ civ: 'Hindustanis', age: 4, techs: baseTechs, rows: camelRows, supply: supply({ relics: '3', grandTrunkRoad: true }) });
    const encoded = encodeProduction(flagCfg);
    expect(encoded).toContain('gtr=1');
    expect(encoded).not.toContain('506');
    const decoded = decodeProduction('?' + encoded);
    expect(decoded.errors).toEqual([]);
    expect(decoded.config.supply?.grandTrunkRoad).toBe(true);
    for (const res of [calculateProduction(ctx, flagCfg, { relicData }), calculateProduction(ctx, decoded.config, { relicData })]) {
      expect(res.errors).toEqual([]);
      expect(res.supply?.relicPerItem.Gold).toBeCloseTo(33, 4);
      expect(res.resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(28.11, 2);
      expect(res.resources.find((r) => r.key === 'Gold')?.rounded).toBe(5);
    }
    const legacyQs = encodeProduction(plan({ civ: 'Hindustanis', age: 4, techs: [...baseTechs, 506], rows: camelRows, supply: supply({ relics: '3' }) }));
    expect(legacyQs).not.toContain('gtr=1');
    const legacyRes = calculateProduction(ctx, decodeProduction('?' + legacyQs).config, { relicData });
    expect(legacyRes.supply?.relicPerItem.Gold).toBeCloseTo(33, 4);
    expect(legacyRes.resources.find((r) => r.key === 'Gold')?.income).toBeCloseTo(28.11, 2);
    expect(legacyRes.resources.find((r) => r.key === 'Gold')?.rounded).toBe(5);
    for (const badQs of ['?civ=Hindustanis&age=4&sup=1&gtr=0', '?civ=Hindustanis&age=4&sup=1&gtr=bad', '?civ=Hindustanis&age=4&sup=1&gtr=']) {
      const bad = decodeProduction(badQs);
      expect(bad.errors).toContain('链接中的供给选项格式无效，已使用默认值。');
      expect(bad.config.supply?.grandTrunkRoad).toBeUndefined();
    }
    for (const badQs of ['?civ=Franks&age=4&sup=1&gtr=1', '?civ=Hindustanis&age=2&sup=1&gtr=1']) {
      const bad = decodeProduction(badQs);
      expect(calculateProduction(ctx, bad.config, { relicData }).errors).toContain('大干道仅适用于印度斯坦城堡时代及以后。');
      const normalized = normalizeProductionSupplyForContext(ctx, bad.config);
      expect(normalized.config.supply?.grandTrunkRoad).toBeUndefined();
      expect(normalized.supplyNotices).toEqual([SUPPLY_URL_NOTICE]);
    }
  });
});
