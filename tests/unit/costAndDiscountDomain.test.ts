/**
 * Consolidated unit/building/research cost, discount, armyCost, Tupi pair training,
 * techDetailCost, realCost tech-tree filtering & drift prevention tests
 * (#858 / #864 / #865 / #1297 / #1384 / #1409 / #1448 / #1463 / #1486).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import buildingsRaw from '../../data/game/buildings.json';
import ecoRaw from '../../data/game/eco.json';
import unitsRaw from '../../data/game/units.json';
import { baseDrifts, discountDrifts, type EcoSlice } from '../../scripts/check-cost-drift';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { ECO } from '../../src/data/eco';
import { armyResearchChoices, evaluateArmyCost, hasDecimalCost, researchPrice, researchResolver } from '../../src/domain/armyCost';
import { ARMY_COST_DATA, emptyArmyCost } from '../../src/domain/armyCostConfig';
import { evalConditionNode } from '../../src/domain/armyResearchRules';
import { buildingDiscountView, parseBuildingDiscountAge } from '../../src/domain/buildingDetailView';
import { buildingSimTechs } from '../../src/domain/buildingSim';
import { discountedCost } from '../../src/domain/costDiscount';
import {
  alignAggregatedFactor,
  civDiscountFactors,
  matchCostGroup,
  priceFromRawFactor,
  REVIEWED_SPLIT_COST_GROUPS,
  unitCostSentence,
} from '../../src/domain/costPolicy';
import { DAT } from '../../src/domain/datEffects';
import { buildDuelBudgetErrorParts, formatDuelBudgetErrorText, resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { AGE_TECH_IDS } from '../../src/domain/gameIds';
import { calculateProduction, DEFAULT_PRODUCTION, productionTechs, type ProductionContext } from '../../src/domain/production';
import { productionMode } from '../../src/domain/productionMode';
import { canStepQuantity, stepQuantity } from '../../src/domain/qtyStepper';
import {
  countForTime,
  DEFAULT_MIN,
  DEFAULT_VILS,
  defaultGatherEcoTechIds,
  fmtClock,
  gatherModel,
  gatherUnsupportedSources,
  hasGatherAttrEffect,
  realCost,
  realCostOf,
} from '../../src/domain/realCost';
import { roundHalfPrice } from '../../src/domain/roundHalfPrice';
import { applicableSimCostTechs, buildSimEffectiveCost, costTechBadgeMap, mergeSimCostTechs, presetCostTechIds } from '../../src/domain/simEffectiveCost';
import { makeSimContext, simTechs } from '../../src/domain/simulator';
import { buildTechCostChangeView, classifyTechDataConsumption, TECH_COST_PREVIEW_COUNT } from '../../src/domain/techDetailCost';
import { techEffectEntries } from '../../src/domain/techDetailView';
import { batchesForQty, ceilToBatch, deliveredQty, isPairTrained, perUnitCost, perUnitTime, unitTrainCount } from '../../src/domain/trainBatch';
import { defaultTrainQty, evaluateTrainTotal, mergeTrainTotalCostTech } from '../../src/domain/trainTotal';
import type { Trees } from '../../src/domain/types';
import { applyAggregatedResource, finalizeUnitPrice, unitCost, type UnitCostTech } from '../../src/domain/unitCost';
import { pairBatchQtyPatch } from '../../src/features/duel/components/DuelTradeAndBudget';
import { armyContextQuery, decodeArmyCost, encodeArmyCost } from '../../src/features/production/armyCostCodec';

let core: Core;
let trees: Trees;
let ctx: ProductionContext;
beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = { core, trees };
});

describe('ArmyCost Chinese res:85, Mapuche 1380 & codec (#1409 / #1463)', () => {
  it('applies Chinese res:85 age SET overrides, excludes age techs across 56 civs, handles 1380 & fails closed on bad ops', () => {
    expect(researchResolver(ARMY_RESEARCH, 'Chinese', 4).resolve(22).state).toBe('ready');
    expect([
      researchPrice(ARMY_RESEARCH, 'Chinese', 1, 22, new Set())?.cost?.Gold,
      researchPrice(ARMY_RESEARCH, 'Chinese', 2, 22, new Set())?.cost?.Gold,
      researchPrice(ARMY_RESEARCH, 'Chinese', 3, 22, new Set())?.cost?.Gold,
      researchPrice(ARMY_RESEARCH, 'Chinese', 4, 22, new Set())?.cost?.Gold,
    ]).toEqual([50, 47.5, 45, 42.5]);
    expect(hasDecimalCost({ Gold: 42.5 })).toBe(true);
    expect([
      evalConditionNode(ARMY_RESEARCH, ARMY_RESEARCH.civs.Chinese!, 4, 22, new Set([101]), new Set(), 101),
      evalConditionNode(ARMY_RESEARCH, ARMY_RESEARCH.civs.Chinese!, 4, 22, new Set(), new Set(), 22),
    ]).toEqual([true, false]);

    const ageSet = new Set<number>(AGE_TECH_IDS);
    for (const c of civs) {
      const choices = armyResearchChoices(ctx, { ...emptyArmyCost(c.en, '4'), rows: [{ unit: 38, qty: '1' }] });
      expect(choices.some((id) => ageSet.has(id)), c.en).toBe(false);
    }

    // Mapuche t:1380 estimated pricing vs partial coexistence
    const mapuCfg = { ...emptyArmyCost('Mapuche', '4'), rows: [{ unit: 2568, qty: '10' }, { unit: 2571, qty: '10' }], targets: ['t:1380'] };
    const mapuEval = evaluateArmyCost(ctx, mapuCfg);
    expect([mapuEval.blocked.length, mapuEval.partial, mapuEval.training.lines[0]!.cost, mapuEval.training.lines[1]!.cost]).toEqual([
      0, false, { Food: 55, Gold: 34 }, { Wood: 42.5, Gold: 47 },
    ]);

    // ArmyCost URL codec roundtrip & malformed rejection
    const cfg = { ...emptyArmyCost('Franks', '3'), rows: [{ unit: 38, qty: '10' }], done: ['t:67'], targets: ['t:68'] };
    const qs = encodeArmyCost(cfg);
    expect([productionMode('?' + qs).kind, armyContextQuery('?' + qs).includes('civ=Franks')]).toEqual(['army', true]);
    expect(decodeArmyCost(qs).config).toEqual(cfg);
    expect(decodeArmyCost(encodeArmyCost(cfg, 'old')).dataChanged).toBe(true);
    expect(ARMY_COST_DATA.length).toBeGreaterThan(0);
    expect(decodeArmyCost('?mode=army-cost&acv=broken').errors.length).toBeGreaterThan(0);
  });
});

describe('Cost drift, costPolicy, unitCost stacking & simEffectiveCost (#858 / #864 / #865 / #1297)', () => {
  it('enforces zero base/discount drift against committed data and detects injected drift', () => {
    const eco = ecoRaw as unknown as EcoSlice;
    expect(baseDrifts(unitsRaw as never, eco.units, buildingsRaw as never, eco.buildings)).toEqual([]);
    expect(discountDrifts(unitsRaw as never, eco)).toEqual([]);

    const badUnits = structuredClone(unitsRaw) as unknown as { id: number; cost: Record<string, number> }[];
    badUnits.find((u) => u.id === 4)!.cost.Wood = 999;
    expect(baseDrifts(badUnits as never, eco.units, buildingsRaw as never, eco.buildings).length).toBeGreaterThan(0);

    // costPolicy & unitCost stacking / zero-clamp / half-price rounding
    expect(REVIEWED_SPLIT_COST_GROUPS.length).toBeGreaterThan(0);
    expect(unitCostSentence('Foot archers cost -20% Wood', 1)).toMatchObject({ pct: 20, res: ['Wood'] });
    expect(unitCostSentence('Elephant Units receive -25% bonus damage and are more resistant to conversion', 1)).toBeNull();
    expect(priceFromRawFactor(50, 0.85)).toBe(42.5);
    expect([roundHalfPrice(39.84), roundHalfPrice(18.25), finalizeUnitPrice(18.5)]).toEqual([40, 18, 18.5]);
    expect(alignAggregatedFactor(0.8, { factor: 0.8, accumulated: 0.8 })).toBe(0.8);
    expect(civDiscountFactors(4, 'Koreans', 4).Wood?.factor).toBeCloseTo(0.5, 6);
    const korEntry = DAT.costDiscounts.Koreans![0]!;
    expect(matchCostGroup('Koreans', korEntry, korEntry.groups[0]!, 4, 0.5)).toMatchObject({ pct: 50, raw: 0.5, via: 'own' });
    expect(matchCostGroup('Koreans', korEntry, korEntry.groups[1]!, 4, 0.8)).toMatchObject({ pct: 20, raw: 0.8, via: 'other' });
    expect(matchCostGroup('Koreans', korEntry, korEntry.groups[0]!, 4, 0.99)).toBeNull();
    expect(applyAggregatedResource(100, { add: -10, factor: 0.8 })).toBe(72);

    // unitCost single-effect filtering & zero-key guard (#1297)
    const fx = (op: string, v: number, a = 104, t = [13]) => ({ a, op, v, t });
    const mkT = (effects: UnitCostTech['effects']): UnitCostTech => ({ id: 9001, en: 'fx', zh: '试验', effects });
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkT([fx('set', 10), fx('mul', 0.5), fx('add', -6), fx('add', 2)])]).cost.Wood).toBe(2);
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkT([fx('set', 6), fx('bad', 1)])]).appliedTechs).toEqual([]);
    expect(unitCost({ id: 2569, cost: { Wood: 50, Gold: 55 } }, 'Mapuche', 4, [{ id: 1380, en: 'Butalmapu', zh: '布图马普', effects: DAT.techs.Butalmapu!.eco }]).cost).toEqual({ Wood: 42.5, Gold: 47 });
    expect(discountedCost(core.unitById[74]!, 'Goths', 1).cost).toEqual({ Food: 42.5, Gold: 17 });
    expect(discountedCost(core.unitById[74]!, 'Goths', 2).cost).toEqual({ Food: 40, Gold: 16 });

    // simEffectiveCost & buildingDiscountView
    const simCtx = makeSimContext(core.techs, trees);
    const fish = core.unitById[13]!;
    const availFish = simTechs(simCtx, fish, 'Italians');
    const costTechs = applicableSimCostTechs(simCtx, fish, 'Italians');
    expect(costTechs.some((t) => t.tech.id === 373)).toBe(true);
    const merged = mergeSimCostTechs(availFish, costTechs);
    expect(costTechBadgeMap(costTechs).has(373)).toBe(true);
    expect(presetCostTechIds(costTechs, 4)).toContain(373);
    const effView = buildSimEffectiveCost(fish, 'unit', 'Italians', 4, new Set([373]), costTechs);
    expect([merged.length > 0, effView.cost]).toEqual([true, { Wood: 51 }]);
    expect(applicableSimCostTechs(simCtx, core.unitById[4]!, 'Gurjaras')).toEqual([]);

    const bCastle = core.buildingById[82]!;
    expect(buildingSimTechs(simCtx, bCastle, 'Slavs').length).toBeGreaterThan(0);
    expect(parseBuildingDiscountAge(bCastle.age, '3')).toBe(3);
    expect(buildingDiscountView(bCastle, 'Franks', '4').kind).toBe('price');
    const t1380 = core.techById[1380]!;
    expect(mergeTrainTotalCostTech({ tech: t1380, supported: false, partial: true }, { tech: t1380, supported: true })).toEqual({
      tech: t1380,
      supported: true,
      partial: true,
    });
  });
});

describe('Tupi Blackwood pair training, techDetailCost 199-tech scan & realCost tech-tree (#1384 / #1448 / #1486)', () => {
  it('enforces Tupi 2579/2581 pair training batch math across production, trainTotal, armyCost & duel budget', () => {
    const pairedIds = core.units.filter((u) => unitTrainCount(u) === 2).map((u) => u.id).sort((a, b) => a - b);
    expect(pairedIds).toEqual([2579, 2581]);
    const eliteBw = core.unitById[2581]!;
    expect([isPairTrained(eliteBw), batchesForQty(11, 2), ceilToBatch(11, 2), deliveredQty(11, 2), defaultTrainQty(eliteBw)]).toEqual([true, 6, 12, 12, '2']);
    const pairBounds = { min: 2, max: 100, step: 2 };
    expect([perUnitCost({ Wood: 40, Gold: 45 }, 2), perUnitTime(14, 2), canStepQuantity('2', -1, pairBounds), stepQuantity('2', 1, pairBounds)]).toEqual([
      { Wood: 20, Gold: 22.5 }, 7, false, '4',
    ]);
    expect([pairBatchQtyPatch('n', 'a', core.unitById[569]!, eliteBw, 11), resolveSideBudgetCount('r', { Wood: 40, Gold: 45 }, 14, { bud: 850, vils: 10, mins: 1 }, 2).count]).toEqual([{ na: '12' }, 20]);
    const r80 = resolveSideBudgetCount('r', { Wood: 40, Gold: 45 }, 0, { bud: 80, vils: 10, mins: 10 }, 2);
    const r80Parts = buildDuelBudgetErrorParts(
      { side: 'A', unitName: '精锐黑檀木步弓手', resolved: r80 },
      { side: 'B', unitName: '劲弩手', resolved: resolveSideBudgetCount('r', core.unitById[492]!.cost, 0, { bud: 80, vils: 10, mins: 10 }, 1) },
      { bud: 80, vils: 10, mins: 10 },
    )!;
    expect(formatDuelBudgetErrorText(r80Parts).length).toBeGreaterThan(0);

    const tt11 = evaluateTrainTotal(ctx, { civ: 'Tupi', age: 4, ageRaw: null, techs: [], rows: [{ unit: 2581, qty: '11' }] });
    expect([tt11.total.Wood, tt11.total.Gold]).toEqual([240, 270]);
    const prod = calculateProduction(ctx, { ...DEFAULT_PRODUCTION, civ: 'Tupi', age: 4, techs: [], rows: [{ unit: 2581, building: 82, count: '1' }] });
    expect([prod.total, prod.lines[0]!.perMinute]).toEqual([21, expect.closeTo(60 / 7, 2)]);
  });

  it('classifies all 199 techs in techDetailCost (10 cost techs) & matches 56-civ realCost default gather trees', () => {
    expect(TECH_COST_PREVIEW_COUNT).toBeGreaterThan(0);
    const costTechIds: number[] = [];
    for (const t of core.techs) {
      const hasSim = techEffectEntries(t, core.units, core.buildings).length > 0;
      const cls = classifyTechDataConsumption(t, hasSim);
      expect(['simulated', 'cost', 'consumed', 'unencoded']).toContain(cls.kind);
      const view = buildTechCostChangeView(t, hasSim, core, trees);
      if (view) costTechIds.push(t.id);
    }
    expect(costTechIds).toHaveLength(10);
    expect(costTechIds).toEqual(expect.arrayContaining([455, 499, 785, 835, 1380]));

    // #1486 realCost default gather eco techs match trees.json & productionTechs across all 56 civs x 4 ages
    expect([DEFAULT_MIN > 0, DEFAULT_VILS > 0, fmtClock(90), countForTime(60, 10, 1), hasGatherAttrEffect(ECO.ecoTechs[202]!.effects)]).toEqual([true, true, '1:30', 10, true]);
    expect(gatherUnsupportedSources(4, 'Poles').map((x) => x.key)).toEqual(['res:237', 'res:238', 'res:239', 'res:241']);
    expect(gatherModel(4, 'Poles').unsupported).toHaveLength(2);
    expect(defaultGatherEcoTechIds(1, 'Burgundians')).toContain(202);
    expect(realCostOf(discountedCost(core.unitById[4]!, 'Franks', 3), 3, 'Franks').rc.total).toBeGreaterThan(0);
    expect(realCost(core.unitById[4]!.cost, gatherModel(2, 'Burgundians')).total).toBeLessThan(realCost(core.unitById[4]!.cost, gatherModel(2, 'Franks')).total);
    for (const c of civs) {
      for (const age of [1, 2, 3, 4] as const) {
        const expected = productionTechs(ctx, { civ: c.en, age }).filter((t) => ECO.ecoTechs[t.id] && hasGatherAttrEffect(ECO.ecoTechs[t.id]!.effects)).map((t) => t.id).sort((a, b) => a - b);
        const actual = [...defaultGatherEcoTechIds(age, c.en)].filter((id) => ECO.ecoTechs[id]).sort((a, b) => a - b);
        expect(actual, `${c.en}/a${age}`).toEqual(expected);
      }
    }
    expect(gatherModel(4, 'Armenians').rate.wood).toBeGreaterThan(0);
  });
});
