/**
 * Consolidated continuous production core, training unlocks (.dat SSOT), trainingCycle,
 * unitTrainingSites, trainTotal, trainCompare, Kipchak 1260 exclusion, teaching compatibility,
 * cross-mode transfers & production drafts
 * (#204 / #459 / #855 / #978 / #1009 / #1194 / #1230 / #1334 / #1410 / #1463 / #1473 / #1504 / #1525 / #1531 / #1548 / #1684).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import armyResearchRaw from '../../data/game/army_research.json';
import ecoRaw from '../../data/game/eco.json';
import garrisonGeneralRaw from '../../data/game/garrison_general.json';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { AUDITED_ECO_UNIT_IDS, TEACHING_COMPATIBILITY_188329 } from '../../src/data/teachingCompatibility188329';
import { emptyArmyCost, encodeArmyCost } from '../../src/domain/armyCostConfig';
import { priceAge } from '../../src/domain/costDiscount';
import { DAT } from '../../src/domain/datEffects';
import { AGE_TECH_IDS, CUMAN_MERCENARY_KIPCHAK_ID, ELITE_KIPCHAK_ID } from '../../src/domain/gameIds';
import { getGarrisonCandidates } from '../../src/domain/garrisonGeneral';
import {
  calculateProduction,
  decodeProduction,
  DEFAULT_PRODUCTION,
  encodeProduction,
  freeProductionTechs,
  isCivEcoTech,
  PRODUCTION_UNLOCK_TECH_IDS,
  productionBuildings,
  productionTechs,
  productionUnits,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
} from '../../src/domain/production';
import { applyProductionDraft, applyTrainTotalDraft, draftKeyFor, isValidArmyCostForDraft, sanitizeProductionForDraft } from '../../src/domain/productionDraft';
import { productionMode, TRAIN_COMPARE_ENTRY } from '../../src/domain/productionMode';
import { duelToTrainTotal, isDefaultProduction, productionToTrainTotal, trainTotalToProduction } from '../../src/domain/productionTransfer';
import { gatherModel } from '../../src/domain/realCost';
import { makeSimContext } from '../../src/domain/simulator';
import { trainingCycle, type TrainingCycleOp } from '../../src/domain/trainingCycle';
import {
  CONDITIONAL_TRAINING_FAMILIES,
  requiredTrainingUnlockTech,
  TRAINING_UNLOCK_GATES,
  TRAINING_UNLOCK_TECH_ID_SET,
  TRAINING_UNLOCK_TECH_IDS,
} from '../../src/domain/trainingUnlocks';
import { emptyTrainTotal, encodeTrainTotal, evaluateTrainTotal, pickNewUnit } from '../../src/domain/trainTotal';
import { unitCost } from '../../src/domain/unitCost';
import { filterUnitFamilies } from '../../src/domain/unitFilters';
import { catalogueTrainingUnit, trainingAtBuilding, trainingSites } from '../../src/domain/unitTrainingSites';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import {
  hasUnsupportedTransferResourceOrCost,
  isPureCombatUnmodeledTransferTech,
  mixedTrainingTransfer,
} from '../../src/features/duel/logic/mixedTrainingTransfer';
import { decodeArmyCost } from '../../src/features/production/armyCostCodec';
import {
  markProductionControlledEdit,
  productionContextChangeFor,
  readProductionDrafts,
  resetProductionDraft,
  saveArmyCostDraft,
  saveProductionDraft,
  saveTrainCompareDraft,
  saveTrainTotalDraft,
  syncProductionControlledArrival,
} from '../../src/features/production/productionDrafts';
import { buildProductionTargets } from '../../src/features/production/productionTargets';
import { decodeTrainCompare, encodeTrainCompare } from '../../src/features/production/trainCompareCodec';
import { availableTrainingCivs, compareTraining } from '../../src/features/production/trainCompareModel';
import { decodeTrainTotal, legacyHrefFromTotal, trainTotalHrefFrom } from '../../src/features/production/trainTotalCodec';
import { TRAIN_TOTAL_NONE, trainTotalSummary } from '../../src/features/production/trainTotalCopy';
import { readProductionTransfer } from '../../src/shared/utils/productionTransferState';
import { sessionSlot } from '../../src/shared/utils/sessionSlot';

const eco = ecoRaw as unknown as {
  units: Record<string, { trainTime: number; timeAt?: Record<string, number>; cost: Record<string, number> }>;
  civEco: Record<string, { tech?: number; effects: { attr?: string; target?: string; v?: number }[] }[]>;
};
let ctx: ProductionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});
const plan = (o: Partial<ProductionConfig> = {}): ProductionConfig => ({
  ...DEFAULT_PRODUCTION,
  rows: [{ unit: 83, building: 109, count: '1' }],
  techs: [],
  ...o,
});
const run = (o: Partial<ProductionConfig> = {}) => calculateProduction(ctx, plan(o));

describe('Production core math, civ bonuses, fail-closed tech filters & localization (#204 / #1410 / #1463 / #1473 / #1504 / #1531)', () => {
  it('computes villager/multi-row scaling, Huns/Persians/Aztecs/Goths/Vikings/Kamandaran & early unlocks', () => {
    const base = run();
    expect(base.errors).toEqual([]);
    expect(base.lines[0]!.perMinute).toBeCloseTo(60 / eco.units['83']!.trainTime, 10);
    const split = run({ rows: [{ unit: 83, building: 109, count: '1' }, { unit: 83, building: 109, count: '1' }] });
    expect(split.resources).toEqual(run({ rows: [{ unit: 83, building: 109, count: '2' }] }).resources);

    // Huns stable team denominator, Persians Castle TC 141, Aztecs numerator, Goths Conscription+Perfusion, Kamandaran Wood-only
    const hunV = eco.civEco.Huns!.flatMap((r) => r.effects).find((e) => e.attr === 'workRate' && e.target === 'unit:101')!.v!;
    expect(run({ civ: 'Huns', rows: [{ unit: 38, building: 101, count: '1' }] }).lines[0]!.seconds).toBeCloseTo(eco.units['38']!.trainTime / hunV, 8);
    const perV = eco.civEco.Persians!.find((r) => r.tech === 409)!.effects.find((e) => e.target === 'unit:141')!.v!;
    expect(run({ civ: 'Persians' }).lines[0]!.seconds).toBeCloseTo(eco.units['83']!.trainTime / perV, 8);
    const az = run({ civ: 'Aztecs', rows: [{ unit: 74, building: 12, count: '1' }] });
    expect(az.warnings.some((w) => w.includes('携带'))).toBe(true);
    const gothBase = run({ civ: 'Goths', age: 4, rows: [{ unit: 74, building: 12, count: '1' }] });
    const gothFast = run({ civ: 'Goths', age: 4, techs: [315, 457], rows: [{ unit: 74, building: 12, count: '1' }] });
    expect(gothFast.lines[0]!.seconds).toBeCloseTo(gothBase.lines[0]!.seconds / 1.33 / 2, 6);
    expect(run({ age: 4, techs: [315], rows: [{ unit: 1258, building: 49, count: '1' }] }).lines[0]!.seconds).toBe(
      run({ age: 4, rows: [{ unit: 1258, building: 49, count: '1' }] }).lines[0]!.seconds,
    );
    expect(run({ civ: 'Persians', techs: [488], rows: [{ unit: 4, building: 87, count: '1' }] }).lines[0]!.cost.Gold).toBe(0);
    expect(run({ civ: 'Goths', techs: [16], rows: [{ unit: 759, building: 12, count: '1' }] }).errors).toEqual([]);
    expect(freeProductionTechs(ctx, plan({ civ: 'Vikings' }))).toEqual(new Set([213, 249]));
    expect(toggleProductionTech(ctx, plan({ civ: 'Vikings' }), 213)).toContain(213);
    expect(productionBuildings(ctx, plan({ civ: 'Armenians', age: 1 }), ctx.core.unitById[93]!)).toEqual([12]);
    expect(productionBuildings(ctx, plan({ civ: 'Bohemians', age: 3, techs: [47] }), ctx.core.unitById[5]!)).toContain(87);
    expect(gatherModel(3, '', { techIds: new Set() }).rate.wood).toBeLessThan(gatherModel(3).rate.wood);

    // #1463 / #1504 / #1473 / #1531: res:203 Circumnavigation, Kasbah, Butonmapu 1380, exclude building-only 455, Armenian mule techs
    expect(Object.entries(DAT.techs).filter(([, d]) => d.eco.some((e) => e.res === 203)).map(([, d]) => d.id)).toEqual([1404]);
    expect(run({ civ: 'Portuguese', age: 4, techs: [1404], rows: [{ unit: 442, building: 45, count: '4' }] }).lines[0]!.seconds).toBeCloseTo(20.25, 8);
    expect(run({ civ: 'Berbers', age: 4, techs: [315, 578], rows: [{ unit: 1009, building: 82, count: '2' }] }).lines[0]!.seconds).toBeCloseTo(25 / (1.33 * 1.25), 8);
    const mapu = run({ civ: 'Mapuche', age: 4, techs: [315, 1380], rows: [{ unit: 2568, building: 82, count: '2' }, { unit: 2571, building: 87, count: '4' }] });
    expect([mapu.lines[0]!.cost, mapu.lines[1]!.cost]).toEqual([{ Food: 55, Gold: 34 }, { Wood: 42.5, Gold: 47 }]);
    expect(productionTechs(ctx, { civ: 'Byzantines', age: 4 }).some((t) => t.id === 455)).toBe(false);
    expect(isCivEcoTech(506)).toBe(true);
    expect(calculateProduction(ctx, decodeProduction('?civ=Armenians&age=4&walk=3&farm=1&techs=202,203,55,182,278,213,249,315&rows=567:12:4,1802:82:2').config).total).toBe(81);
    expect(run({ civ: 'Bohemians', age: 3 }).warnings.join(' ')).not.toContain('移速');

    // Invalid inputs & URL roundtrip fail-closed
    for (const bad of [{ techs: [99999] }, { age: 9 }, { civ: 'invalid' }, { rows: [{ unit: 83, building: 109, count: '-1' }] }]) {
      const r = run(bad);
      expect([r.errors.length > 0, r.total]).toEqual([true, 0]);
    }
    const rt = plan({ civ: 'Huns', age: 4, techs: [315, 483], walk: 5, rows: [{ unit: 886, building: 101, count: '3' }] });
    expect(decodeProduction('?' + encodeProduction(rt))).toEqual({ config: rt, errors: [] });
    expect([AUDITED_ECO_UNIT_IDS.length > 0, Object.keys(TEACHING_COMPATIBILITY_188329).length > 0]).toEqual([true, true]);
  });
});

describe('trainingUnlocks .dat SSOT, trainingCycle, unitTrainingSites & Kipchak 1260 (#855 / #1230 / #1525 / #1548)', () => {
  it('audits TRAINING_UNLOCK_GATES & CONDITIONAL_TRAINING_FAMILIES against .dat with zero drift and catches mutations', () => {
    const arNodes = new Map(Object.entries((armyResearchRaw as unknown as { nodes: Record<string, { requires?: number[]; enables?: number[]; upgrades?: [number, number][] }> }).nodes).map(([k, v]) => [Number(k), v]));
    const ggTechs = (garrisonGeneralRaw as { techs: Record<string, { trainingLocations?: { unit: number; location: number }[] }> }).techs;
    const ageTechs = new Set<number>(AGE_TECH_IDS);
    const relocTechs = Object.entries(ggTechs).filter(([, e]) => (e.trainingLocations?.length ?? 0) > 0).map(([k]) => Number(k)).sort((a, b) => a - b);
    expect(CONDITIONAL_TRAINING_FAMILIES.map((f) => f.tech).sort((a, b) => a - b)).toEqual(relocTechs);
    expect([TRAINING_UNLOCK_TECH_IDS, PRODUCTION_UNLOCK_TECH_IDS, [...TRAINING_UNLOCK_TECH_ID_SET]]).toEqual([[16, 47, 483], [16, 47, 483], [16, 47, 483]]);

    // Expand researchable ancestors for enabled catalog units
    const ancestors = (nid: number, seen = new Set<number>()): Set<number> => {
      if (seen.has(nid)) return new Set();
      seen.add(nid);
      const out = new Set<number>();
      if (CORE.techById[nid] && !ageTechs.has(nid)) out.add(nid);
      for (const req of arNodes.get(nid)?.requires ?? []) for (const a of ancestors(req, seen)) out.add(a);
      return out;
    };
    const datGateTechs = new Set<number>(relocTechs);
    for (const [nid, node] of arNodes) if ((node.enables ?? []).some((uid) => CORE.unitById[uid])) for (const t of ancestors(nid)) datGateTechs.add(t);
    expect(TRAINING_UNLOCK_GATES.map((g) => g.techId).sort((a, b) => a - b)).toEqual([...datGateTechs].sort((a, b) => a - b));
    expect([requiredTrainingUnlockTech(5, 87), requiredTrainingUnlockTech(1709, 49), requiredTrainingUnlockTech(759, 12), requiredTrainingUnlockTech(886, 101), requiredTrainingUnlockTech(1699, 12)]).toEqual([47, 47, 16, 483, undefined]);

    // Spot-check garrison & production alignment across gated units
    const gothBarracksOff = getGarrisonCandidates(ctx, CORE.buildingById[12]!, { civ: 'Goths', age: 4, techs: [], rows: [] });
    const gothBarracksOn = getGarrisonCandidates(ctx, CORE.buildingById[12]!, { civ: 'Goths', age: 4, techs: [16], rows: [] });
    expect([gothBarracksOff.some((c) => c.id === 41), gothBarracksOn.some((c) => c.id === 41)]).toEqual([false, true]);

    // trainingCycle (#855)
    const tr = (op: string, v: number): TrainingCycleOp => ({ kind: 'train', op, v });
    const wk = (op: string, v: number): TrainingCycleOp => ({ kind: 'work', op, v });
    expect(trainingCycle(100, [tr('set', 80), tr('mul', 1.5), tr('add', 5)])).toEqual({ cycle: 125, seconds: 125 });
    expect(trainingCycle(100, [wk('mul', 0), wk('add', 2), tr('mul', 3)]).seconds).toBe(150);
    expect(trainingCycle(100, [tr('mul', 1.1), wk('mul', 1.0909), tr('mul', 1.0833), wk('mul', 0.9)]).seconds).toBe((100 * 1.1 * 1.0833) / (1.0909 * 0.9));

    // unitTrainingSites (#1230) & Kipchak 1260 exclusion (#1548)
    const monk = CORE.unitById[125]!;
    expect(trainingAtBuilding(monk, 1806)?.civs).toEqual(['Armenians', 'Georgians']);
    expect(trainingSites(CORE.unitById[1811]!, 'Georgians')).toEqual({ kind: 'unavailable' });
    expect(filterUnitFamilies(CORE.units, CORE.fam, { query: 'Huskarl', type: '', age: '', dlc: '', civ: 'Goths' }, catalogueTrainingUnit)).toEqual([{ u: CORE.unitById[41], elite: CORE.unitById[555] }]);
    expect(productionUnits(ctx, plan({ civ: 'Cumans', age: 4 })).some((u) => u.id === CUMAN_MERCENARY_KIPCHAK_ID)).toBe(false);
    expect(productionUnits(ctx, plan({ civ: 'Cumans', age: 4 })).some((u) => u.id === ELITE_KIPCHAK_ID)).toBe(true);
    expect(run({ civ: 'Cumans', age: 4, rows: [{ unit: CUMAN_MERCENARY_KIPCHAK_ID, building: 82, count: '1' }] }).errors.length).toBeGreaterThan(0);
  });
});

describe('trainTotal, trainCompare, cross-mode transfers & drafts (#459 / #978 / #1009 / #1194 / #1334 / #1684)', () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => stored.get(k) ?? null,
        setItem: (k: string, v: string) => stored.set(k, v),
        removeItem: (k: string) => stored.delete(k),
      },
    });
    syncProductionControlledArrival('');
  });

  it('dispatches modes, evaluates trainTotal/trainCompare, handles mixed/duel transfers & persists sanitized drafts', () => {
    expect([
      productionMode('?civ=Huns&age=3').kind,
      productionMode('?mode=train-compare&v=1&unit=38&age=3&n=10').kind,
      productionMode('?mode=train-total&civ=Franks').kind,
      productionMode('?mode=bad').kind,
    ]).toEqual(['legacy', 'compare', 'total', 'error']);

    // trainTotal (#978)
    const decTT = decodeTrainTotal('?mode=train-total&civ=Hindustanis&age=4&units=441:3');
    const evalTT = evaluateTrainTotal(ctx, decTT.config);
    const hussarPrice = unitCost({ id: 441, cost: CORE.unitById[441]!.cost }, 'Hindustanis', priceAge(CORE.unitById[441]!.age, 4), []);
    expect(evalTT.total.Food).toBe((hussarPrice.cost.Food ?? 0) * 3);
    expect([pickNewUnit([]), pickNewUnit([83, 441]), TRAIN_TOTAL_NONE.length > 0, trainTotalSummary({ blocked: false, rowCount: 1, validCount: 1, incomplete: false }).showCards]).toEqual([0, 83, true, true]);
    expect(trainTotalHrefFrom('?civ=Britons&age=2&rows=83:109:9')).toBe('/production?mode=train-total&civ=Britons&age=2');
    expect(legacyHrefFromTotal('?mode=train-total&civ=Britons&age=2&units=83:4')).toBe('/production?civ=Britons&age=2');

    // trainCompare (#459)
    const tcCfg = { unit: 38, age: 3 as const, n: 10, civs: ['Franks', 'Berbers'] };
    expect(decodeTrainCompare('?' + encodeTrainCompare(tcCfg)).errors).toEqual([]);
    expect(availableTrainingCivs(ctx, 38)).toContain('Franks');
    const tcRes = compareTraining(ctx, tcCfg);
    expect(tcRes.rows.map((r) => r.civ).sort()).toEqual(['Berbers', 'Franks']);

    // productionTransfer (#1009) & mixedTrainingTransfer (#1194 / #1334)
    expect(isDefaultProduction(DEFAULT_PRODUCTION)).toBe(true);
    const ttFromProd = productionToTrainTotal(ctx, plan({ civ: 'Franks', age: 3, rows: [{ unit: 38, building: 101, count: '2' }] }));
    expect(ttFromProd.config.rows[0]!.unit).toBe(38);
    expect(trainTotalToProduction(ctx, { ...emptyTrainTotal('Franks', 3), rows: [{ unit: 38, qty: '10' }] }).config.rows[0]!.building).toBe(101);
    expect(duelToTrainTotal(ctx, { side: 'a', unit: CORE.unitById[569]!, civ: 'Franks', age: 4, count: 10, techs: 'f' }).config.rows[0]!.unit).toBe(569);

    const simCtx = makeSimContext(CORE.techs, ctx.trees);
    const mixIn = { civ: 'Franks', age: '4', techs: ['315'], rows: [{ uid: '569', qty: '10' }] };
    const mixView = resolveMixedSide(simCtx, CORE, mixIn, 'a');
    expect('to' in mixedTrainingTransfer(ctx, mixIn, 'a', mixView)).toBe(true);
    expect([
      isPureCombatUnmodeledTransferTech('Curare', [{ res: 33, name: '资源33', v: 25, op: 'set' }]),
      isPureCombatUnmodeledTransferTech('Butalmapu', [{ a: 100, op: 'mul', v: 0.85, t: [2569] }]),
      hasUnsupportedTransferResourceOrCost([{ a: 100, op: 'mul', v: 0.8 }]),
      hasUnsupportedTransferResourceOrCost([{ a: 100, op: 'mul', v: 0.8, t: [4] }]),
    ]).toEqual([true, false, true, false]);

    // productionDraft (#1684)
    expect(draftKeyFor('Unknown', 3)).toBeNull();
    const total = { ...emptyTrainTotal('Franks', 3), rows: [{ unit: 38, qty: '10' }] };
    saveTrainTotalDraft(total);
    expect(Object.keys(readProductionDrafts().trainTotal)).toEqual(['Franks:3']);
    const dest = buildProductionTargets({ ctx, current: 'legacy', search: '?age=3', productionConfig: DEFAULT_PRODUCTION, drafts: readProductionDrafts() }).total!;
    expect(readProductionTransfer(dest.state)).toMatchObject({ transferKind: 'restored' });
    expect(applyTrainTotalDraft({ ...total, rows: [{ unit: 38, qty: '' }] }, total).config.rows[0]!.qty).toBe('10');
    expect(applyProductionDraft(ctx, { ...DEFAULT_PRODUCTION, rows: [{ unit: 38, building: 101, count: '1' }] }, { ...DEFAULT_PRODUCTION, walk: 4, rows: [{ unit: 38, building: 82, count: '0' }] }).config.rows[0]).toEqual({ unit: 38, building: 101, count: '0' });
    expect(sanitizeProductionForDraft({ ...DEFAULT_PRODUCTION, rows: [{ unit: 83, building: 109, count: '101' }] }).rows[0]!.count).toBe('');
    saveProductionDraft({ ...DEFAULT_PRODUCTION, age: 4, walk: 4 });
    resetProductionDraft({ ...DEFAULT_PRODUCTION, age: 4 });
    saveTrainCompareDraft(TRAIN_COMPARE_ENTRY.split('?')[1]!);
    markProductionControlledEdit('?a', 'production', DEFAULT_PRODUCTION, { ...DEFAULT_PRODUCTION, civ: 'Britons' });
    expect(productionContextChangeFor(readProductionDrafts().lastContextChange, 'production', 'Britons', 3)?.kind).toBe('civ');

    const badArmy = decodeArmyCost(encodeArmyCost({ ...emptyArmyCost(), civ: 'Unknown' }));
    expect(isValidArmyCostForDraft(badArmy.config!)).toBe(false);
    saveArmyCostDraft(badArmy);
    expect(readProductionDrafts().armyCost).toBeUndefined();
    const slot = sessionSlot('k', () => ({ getItem: () => 'old', setItem: () => { throw Error('quota'); }, removeItem: () => { throw Error('x'); } }) as unknown as Storage);
    slot.write('new');
    expect(slot.read()).toBe('new');
    expect(encodeTrainTotal(total)).toContain('mode=train-total');
    expect(civs).toHaveLength(56);
  });
});
