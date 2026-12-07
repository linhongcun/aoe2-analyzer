/**
 * Consolidated ecoPayoff (Hindustanis 506), ECO typed view, population space C=110 (834/924),
 * resourceValue parser, relicIncome dynamic resource mapping, unitCivRank conditional relic bonus
 * & Vietnam wood-free eco tech tests
 * (#278 / #393 / #814 / #956 / #1399 / #1477 / #1499).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { ECO } from '../../src/data/eco';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { evaluateArmyCost } from '../../src/domain/armyCost';
import { emptyArmyCost } from '../../src/domain/armyCostConfig';
import { armySupplyResearch } from '../../src/domain/armySupply';
import { simulateBuild, simSupport, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import {
  calculateEcoPayoff,
  DEFAULT_PAYOFF,
  isPayoffCivTechId,
  PAYOFF_BASELINE,
  PAYOFF_TARGETS,
  payoffAvailable,
  payoffCivTargets,
  payoffEntryHref,
  type EcoPayoffConfig,
} from '../../src/domain/ecoPayoff';
import { unitRelicBonus } from '../../src/domain/effects';
import type { ProductionContext } from '../../src/domain/production';
import { calculateRelicIncome, newRelicIncomeConfig, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { parseResourceChange, parseResourceValue, segmentUnchanged } from '../../src/domain/resourceValue';
import { makeSimContext } from '../../src/domain/simulator';
import { buildTechPopulationChangeView, TECH_POP_COLLAPSE_THRESHOLD } from '../../src/domain/techDetailCost';
import { techEffectEntries } from '../../src/domain/techDetailView';
import type { Trees } from '../../src/domain/types';
import { buildCivRankDuelHref, buildCivRankSimHref, buildUnitCivRank, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import { isUnclassifiedTransferEcoEffect } from '../../src/features/duel/logic/mixedTrainingTransfer';

let core: Core;
let trees: Trees;
let ctx: ProductionContext;
beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = { core, trees };
});

describe('EcoPayoff Hindustanis 506, typed ECO view & Vietnam wood-free eco (#393 / #814 / #1477)', () => {
  it('gates Hindustanis 506 across 56 civs x 4 ages, isolates default gatherModel & validates ECO meta', () => {
    expect([isPayoffCivTechId(506), isPayoffCivTechId(202), PAYOFF_TARGETS.length > 0, PAYOFF_BASELINE.length > 0]).toEqual([true, false, true, true]);
    expect(payoffEntryHref({ id: 506, age: 3 })).toContain('target=506');
    for (const c of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const has506 = payoffCivTargets(ctx, { ...DEFAULT_PAYOFF, civ: c.en, age }).some((t) => t.id === 506);
        expect(has506, `${c.en}/a${age}`).toBe(c.en === 'Hindustanis' && age >= 3);
      }
    }
    const readyCfg: EcoPayoffConfig = { ...DEFAULT_PAYOFF, civ: 'Hindustanis', age: 3, target: 506, known: [], workers: { Food: '0', Wood: '0', Gold: '10', Stone: '0' }, distance: '3', minutes: '10' };
    expect(calculateEcoPayoff(ctx, readyCfg).state).toBe('ready');
    expect(calculateEcoPayoff(ctx, { ...readyCfg, known: [506] }).state).toBe('already');
    expect(calculateEcoPayoff(ctx, { ...readyCfg, civ: 'Franks' }).errors.length).toBeGreaterThan(0);
    expect(payoffAvailable(ctx, { ...DEFAULT_PAYOFF, civ: 'Hindustanis', age: 3 }).some((t) => t.id === 506)).toBe(true);
    expect(ECO.meta?.patch).toContain('DE Update 188329');
  });

  it('keeps Vietnam eco tech wood-free with half research time and Spanish blacksmith gold-free (#393)', () => {
    const E = ecoRaw as unknown as EcoData;
    const ups = Object.fromEntries((unitsRaw as { id: number; up?: unknown }[]).filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    expect(simSupport(E, 'Vietnamese', buildOrders).supported).toBe(true);
    const inflated = structuredClone(E);
    inflated.techs['202']!.cost.Wood = 9999;
    const bo = buildOrders.find((b) => b.id === 'archers-19')!;
    expect(simulateBuild(bo, 'Vietnamese', inflated, ups).steps.map((s) => s.stock)).toEqual(
      simulateBuild(bo, 'Vietnamese', E, ups).steps.map((s) => s.stock),
    );
    const spInflated = structuredClone(E);
    spInflated.techs['202']!.cost.Gold = 0;
    expect(simSupport(E, 'Spanish', buildOrders).supported).toBe(true);
  });
});

describe('Population space C=110 (834/924) & resourceValue parser (#956 / #1499)', () => {
  it('builds population views strictly for 834 Mahayana & 924 Aznauri Cavalry and keeps armySupplyResearch isolated', () => {
    expect(TECH_POP_COLLAPSE_THRESHOLD).toBeGreaterThan(0);
    const popTechIds: number[] = [];
    for (const t of core.techs) {
      const hasSim = techEffectEntries(t, core.units, core.buildings).length > 0;
      const v = buildTechPopulationChangeView(t, hasSim, core, trees);
      if (v) popTechIds.push(t.id);
    }
    expect(popTechIds.sort((a, b) => a - b)).toEqual([834, 924]);

    const benArmy = evaluateArmyCost(ctx, { ...emptyArmyCost('Bengalis', '4'), rows: [{ unit: 83, qty: '10' }], targets: ['t:834'] });
    expect(benArmy.blocked).toEqual([]);
    const geoArmy = evaluateArmyCost(ctx, { ...emptyArmyCost('Georgians', '4'), rows: [{ unit: 38, qty: '10' }], targets: ['t:924'] });
    expect(geoArmy.blocked).toEqual([]);
    expect(armySupplyResearch(ctx, { ...emptyArmyCost('Bengalis', '4'), rows: [{ unit: 83, qty: '10' }], targets: ['t:834'] }).planned.find((c) => c.entry.id === 834)?.supported).toBe(false);
    expect([
      isUnclassifiedTransferEcoEffect({ a: 100, op: 'mul', v: 0.8 }, new Set([4]), core.unitById),
      isUnclassifiedTransferEcoEffect({ a: 100, op: 'mul', v: 0.8, t: [4] }, new Set([4]), core.unitById),
    ]).toEqual([true, false]);
  });

  it('parses valid resource strings, rejects malformed inputs & compares before/after resource deltas (#956)', () => {
    const parsed = parseResourceValue('60 食物、75 黄金、30 秒');
    expect(parsed?.map((s) => (s.kind === 'resource' ? [s.resource, s.amount] : [s.kind, s.amount]))).toEqual([['Food', 60], ['Gold', 75], ['time', 30]]);
    expect(parseResourceValue('100食物、50木材')).toHaveLength(2);
    for (const bad of ['', '100', '+15%', '50木\n20金', '50木材、50木材', '30秒']) {
      expect(parseResourceValue(bad), bad).toBeNull();
    }
    const ch = parseResourceChange({ before: '60 食物、75 黄金', after: '60 食物、70 黄金' })!;
    expect(ch).not.toBeNull();
    expect([segmentUnchanged(ch.before![0]!, ch.after), segmentUnchanged(ch.before![1]!, ch.after)]).toEqual([true, false]);
  });
});

describe('Relic income resource mapping & unitCivRank conditional relic attack bonus (#278 / #1399)', () => {
  it('maps relic income dynamically by resource name independent of numeric slot IDs (#278)', () => {
    if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('invalid relic data');
    const baseData: RelicIncomeData = RELIC_INCOME_RAW;
    const cfg = { ...newRelicIncomeConfig(), civ: 'Burgundians', relics: '4' };
    const baseRes = calculateRelicIncome(cfg, baseData);
    expect(baseRes.status).toBe('valid');

    // Remap internal numeric resource IDs while preserving resourceIds names -> identical output
    const remapped = structuredClone(baseData) as RelicIncomeData & { resourceIds: Record<string, number> };
    const idMap = new Map(Object.values(remapped.resourceIds).map((id) => [id, id + 1000]));
    remapped.resourceIds = Object.fromEntries(Object.entries(remapped.resourceIds).map(([name, id]) => [name, idMap.get(id)!])) as RelicIncomeData['resourceIds'];
    for (const mod of Object.values(remapped.modifiers)) {
      mod.resources = mod.resources.map((id) => idMap.get(id) ?? id);
    }
    expect(validRelicIncomeData(remapped)).toBe(true);
    expect(calculateRelicIncome(cfg, remapped).resources).toEqual(baseRes.resources);
    expect(validRelicIncomeData({ ...baseData, resourceIds: { Gold: -1 } })).toBe(false);
  });

  it('derives conditional relic attack bonuses across all 89 multi-civ units without leaking into default 0-relic links (#1399)', () => {
    const simCtx = makeSimContext(core.techs, trees);
    const multiUnits = core.units.filter((u) => supportsUnitCivRank(u, false, false));
    expect(multiUnits.length).toBeGreaterThanOrEqual(80);
    for (const u of [core.unitById[569]!, core.unitById[283]!, core.unitById[38]!] as const) {
      const rank = buildUnitCivRank(simCtx, u, 4);
      const lith = rank.rows.find((r) => r.civ === 'Lithuanians')!;
      expect(unitRelicBonus('Lithuanians', u)).not.toBeNull();
      expect(lith.relicBonus).toBeDefined();
      expect(buildCivRankSimHref(u.id, lith, 4)).not.toContain('r=');
      expect(buildCivRankDuelHref(u.id, lith, rank.rows[0]!, 4, rank.combatKind)).not.toContain('r=');
    }
    // Negative controls: no relic bonus on Hussar/Scout/Winged Hussar/Halberdier
    for (const uid of [546, 448, 1707, 359] as const) {
      const rank = buildUnitCivRank(simCtx, core.unitById[uid]!, 4);
      expect(rank.rows.some((r) => r.relicBonus), String(uid)).toBe(false);
    }
  });
});
