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
import {
  applyProductionDraft,
  applyTrainTotalDraft,
  draftKeyFor,
  isDefaultArmyCost,
  isDefaultTrainTotal,
  isValidArmyCostForDraft,
  sanitizeProductionForDraft,
} from '../../src/domain/productionDraft';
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
import { DEFAULT_PRODUCTION_SUPPLY } from '../../src/domain/productionSupplyTypes';
import { armyContextQuery, decodeArmyCost } from '../../src/features/production/armyCostCodec';
import {
  markLegacyProductionEdit,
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
import {
  COMMON_UNAVAILABLE_REASON,
  defaultUnavailableExpanded,
  deriveRowDiffs,
  deriveTrainCompareBaseline,
  groupTrainCompareRows,
  isBaselineEqual,
  matchesSelectedCiv,
  partitionUnavailableEntries,
} from '../../src/features/production/trainCompareView';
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
    expect(az.applied.some((a) => a.includes('携带量 +3'))).toBe(true);
    expect(az.warnings.some((w) => w.includes('携带'))).toBe(false);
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

  it('groups train-compare rows against unformatted baseline, sorts diffs, derives sublabels & partitions unavailable', () => {
    const knightRes = compareTraining(ctx, { unit: 38, age: 3, n: 10, civs: null });
    const baseline = deriveTrainCompareBaseline(ctx, 38, 10)!;
    expect(baseline).toMatchObject({ seconds: 30, cost: { Food: 60, Gold: 75 }, total: 300 });
    const grouped = groupTrainCompareRows(knightRes, baseline, ctx);
    expect(grouped.diffRows.map((item) => item.row.civ)).toEqual(['Huns', 'Poles', 'Berbers', 'Portuguese']);
    expect(grouped.diffRows.map((item) => item.sublabel)).toEqual(['团队加成', '需贵族特权', '文明加成', '文明加成']);
    expect(grouped.baseRows).toHaveLength(37);
    expect(grouped.baseRows.every((item) => item.sublabel === '常规基准')).toBe(true);

    const hunsDiffs = grouped.diffRows[0]!.diffs;
    expect(hunsDiffs.interval?.text).toBe('−5 秒');
    expect(hunsDiffs.total?.text).toBe('−50 秒');
    expect(hunsDiffs.costs).toEqual([]);
    const berbersDiffs = grouped.diffRows[2]!.diffs;
    expect(berbersDiffs.costs.map((item) => item.text)).toEqual(['−9 食', '−11 金']);

    // Unformatted 6-field equality must not treat same resource sum or rounded values as baseline
    const baseRow = grouped.baseRows[0]!.row;
    const swappedCostRow = { ...baseRow, line: { ...baseRow.line, cost: { Food: 75, Gold: 60 } } };
    expect(isBaselineEqual(swappedCostRow, baseline)).toBe(false);
    const woodDriftRow = { ...baseRow, line: { ...baseRow.line, cost: { Food: 60, Gold: 75, Wood: 0.1 } } };
    expect(isBaselineEqual(woodDriftRow, baseline)).toBe(false);
    expect(deriveRowDiffs(woodDriftRow, baseline).costs.map((item) => item.text)).toEqual(['+0.1 木']);
    const zeroWoodRow = { ...baseRow, line: { ...baseRow.line, cost: { Food: 60, Gold: 75, Wood: 0 } } };
    expect(isBaselineEqual(zeroWoodRow, baseline)).toBe(true);

    // Search matching supports zh, case-insensitive en, and pinyin
    expect(matchesSelectedCiv('Khmer', '高棉')).toBe(true);
    expect(matchesSelectedCiv('Khmer', 'khmer')).toBe(true);
    expect(matchesSelectedCiv('Khmer', 'gaomian')).toBe(true);
    expect(matchesSelectedCiv('Khmer', '玛雅')).toBe(false);

    // Unavailable default collapse threshold (A > 0 && U > 6) and common vs special partitioning
    expect([
      defaultUnavailableExpanded(1, 6),
      defaultUnavailableExpanded(1, 7),
      defaultUnavailableExpanded(0, 41),
      defaultUnavailableExpanded(0, 1),
    ]).toEqual([true, false, true, true]);
    const part = partitionUnavailableEntries([
      { civ: 'Franks', reason: COMMON_UNAVAILABLE_REASON },
      { civ: 'Aztecs', reason: '特殊原因' },
      { civ: 'Mayans', reason: COMMON_UNAVAILABLE_REASON, warnings: ['附加说明'] },
    ]);
    expect(part.common.map((e) => e.civ)).toEqual(['Franks']);
    expect(part.special.map((e) => e.civ)).toEqual(['Aztecs', 'Mayans']);
  });

  it('preserves recent active drafts across train-compare, enforces defaults/resets/isolation & keeps production-only techs (Issue 2051)', () => {
    const compareSearch = '?mode=train-compare&v=1&unit=38&age=3&n=10';
    const cmpTargets = (s = compareSearch, c: ProductionContext | null = ctx) =>
      buildProductionTargets({ ctx: c, current: 'compare', search: s, drafts: readProductionDrafts() });

    // 1. No-draft compare & error fallbacks never leak age=3 and restore true default ages (3 / 4 / 4)
    expect([
      armyContextQuery(compareSearch),
      trainTotalHrefFrom(compareSearch),
      armyContextQuery('?mode=unknown&age=3&civ=Britons'),
      trainTotalHrefFrom('?mode=unknown&age=3&civ=Britons'),
    ]).toEqual(['', '/production?mode=train-total', '', '/production?mode=train-total']);
    for (const t of [
      cmpTargets(),
      cmpTargets('?mode=train-compare&v=1&unit=4&age=2&n=20', null),
    ]) {
      expect([t.legacy, t.total, t.army]).toEqual([
        { to: '/production', state: null, subtitle: '默认生产' },
        { to: '/production?mode=train-total', state: null, subtitle: '新开空表' },
        { to: '/production?mode=army-cost', state: null, subtitle: '新开空账' },
      ]);
    }
    const freshTotalErr = buildProductionTargets({ ctx: null, current: 'total', search: '?mode=train-total&mode=train-total&age=3', drafts: readProductionDrafts() });
    expect([freshTotalErr.legacy, freshTotalErr.army]).toEqual([
      { to: '/production', state: null, subtitle: '默认生产' },
      { to: '/production?mode=army-cost', state: null, subtitle: '新开空账' },
    ]);

    // 2. Production full fields (walk, farm, techs, paused 0 row, 0-row empty table, supply) & recent pointer / resets
    const britProd = plan({
      civ: 'Britons', age: 2, walk: 5, farm: 2, techs: [202],
      rows: [{ unit: 4, building: 87, count: '2' }, { unit: 83, building: 109, count: '0' }],
      supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, relics: '2' },
    });
    saveProductionDraft(britProd);
    expect(readProductionDrafts().lastProductionKey).toBe('Britons:2');
    const fromCompareProd = cmpTargets();
    expect(readProductionTransfer(fromCompareProd.legacy!.state)).toBeNull();
    expect(decodeProduction(fromCompareProd.legacy!.to.split('?')[1]!).config).toEqual(britProd);

    saveProductionDraft({ ...DEFAULT_PRODUCTION, rows: [] });
    expect(decodeProduction(cmpTargets().legacy!.to.split('?')[1]!).config.rows).toEqual([]);

    // Explicit reset, manual return to default, and direct default URL all clear lastProductionKey without resurrecting Britons:2
    saveProductionDraft(britProd);
    resetProductionDraft(britProd);
    expect([readProductionDrafts().lastProductionKey, cmpTargets().legacy]).toEqual([undefined, { to: '/production', state: null, subtitle: '默认生产' }]);

    saveProductionDraft(britProd);
    saveProductionDraft({ ...DEFAULT_PRODUCTION, walk: 5 });
    markLegacyProductionEdit('?' + encodeProduction(DEFAULT_PRODUCTION), { ...DEFAULT_PRODUCTION, walk: 5 }, DEFAULT_PRODUCTION);
    expect([readProductionDrafts().lastProductionKey, readProductionDrafts().production['Franks:3'], cmpTargets().legacy]).toEqual([
      undefined,
      undefined,
      { to: '/production', state: null, subtitle: '默认生产' },
    ]);

    saveProductionDraft(britProd);
    saveProductionDraft(DEFAULT_PRODUCTION);
    expect([readProductionDrafts().lastProductionKey, !!readProductionDrafts().production['Britons:2'], cmpTargets().legacy]).toEqual([
      undefined,
      true,
      { to: '/production', state: null, subtitle: '默认生产' },
    ]);

    // 3. TrainTotal: non-empty rows, 0-row non-default context, #1637 delete-to-empty never resurrects, default clears, invalid ignored
    expect(isDefaultTrainTotal(emptyTrainTotal())).toBe(true);
    const britTotal = { ...emptyTrainTotal('Britons', 2), rows: [{ unit: 4, qty: '15' }] };
    saveTrainTotalDraft(britTotal);
    expect(cmpTargets().total).toEqual({ to: '/production?' + encodeTrainTotal(britTotal), state: null, subtitle: '恢复训练' });

    const britTotalEmpty = emptyTrainTotal('Britons', 2);
    saveTrainTotalDraft(britTotalEmpty);
    expect([readProductionDrafts().trainTotal['Britons:2'], readProductionDrafts().lastTrainTotal?.search]).toEqual([undefined, encodeTrainTotal(britTotalEmpty)]);
    expect(decodeTrainTotal(cmpTargets().total!.to.split('?')[1]!).config).toEqual(britTotalEmpty);
    saveProductionDraft(britProd);
    const prodToTotalAfterDelete = buildProductionTargets({ ctx, current: 'legacy', search: '?' + encodeProduction(britProd), productionConfig: britProd, drafts: readProductionDrafts() }).total!;
    expect(readProductionTransfer(prodToTotalAfterDelete.state)).toMatchObject({ transferKind: 'initial' });

    const civDetailTotal = emptyTrainTotal('Britons', 4);
    saveTrainTotalDraft(civDetailTotal);
    expect(cmpTargets().total).toEqual({ to: '/production?' + encodeTrainTotal(civDetailTotal), state: null, subtitle: '恢复训练' });

    saveTrainTotalDraft(emptyTrainTotal());
    expect([readProductionDrafts().lastTrainTotal, cmpTargets().total]).toEqual([undefined, { to: '/production?mode=train-total', state: null, subtitle: '新开空表' }]);

    saveTrainTotalDraft(britTotal);
    saveTrainTotalDraft({ ...emptyTrainTotal('Unknown', 4), rows: [{ unit: 4, qty: '5' }] });
    saveTrainTotalDraft({ ...emptyTrainTotal('Franks', 4), age: null, ageRaw: '9' });
    expect(readProductionDrafts().lastTrainTotal?.search).toBe(encodeTrainTotal(britTotal));

    // 4. ArmyCost: empty non-default context separated from filled ledger (no fake banner), direct switch still carries source (civ, age)
    expect(isDefaultArmyCost(emptyArmyCost())).toBe(true);
    saveArmyCostDraft(decodeArmyCost('?mode=army-cost&civ=Britons&age=2'));
    expect([readProductionDrafts().armyCost, readProductionDrafts().armyContext?.civ, readProductionDrafts().armyContext?.age]).toEqual([undefined, 'Britons', '2']);
    expect(cmpTargets().army).toEqual({ to: '/production?mode=army-cost&civ=Britons&age=2', state: null, subtitle: '同文明时代新账' });
    expect(cmpTargets('?mode=unknown&age=3', null).army).toEqual({ to: '/production?mode=army-cost&civ=Britons&age=2', state: null, subtitle: '同文明时代新账' });

    const hunsProd = plan({ civ: 'Huns', age: 3, rows: [{ unit: 38, building: 101, count: '2' }] });
    expect(buildProductionTargets({ ctx, current: 'legacy', search: '?' + encodeProduction(hunsProd), productionConfig: hunsProd, drafts: readProductionDrafts() }).army)
      .toEqual({ to: '/production?mode=army-cost&civ=Huns&age=3', state: null, subtitle: '同文明时代新账' });

    saveArmyCostDraft(decodeArmyCost('?mode=army-cost'));
    expect([readProductionDrafts().armyContext, cmpTargets().army]).toEqual([undefined, { to: '/production?mode=army-cost', state: null, subtitle: '新开空账' }]);

    const filledArmy = { ...emptyArmyCost('Britons', '2'), rows: [{ unit: 4, qty: '10' }] };
    saveArmyCostDraft(decodeArmyCost('?' + encodeArmyCost(filledArmy)));
    saveArmyCostDraft(decodeArmyCost('?mode=army-cost&acv=broken'));
    saveArmyCostDraft(decodeArmyCost('?' + encodeArmyCost(emptyArmyCost('Franks', '4'), '100000')));
    expect(readProductionDrafts().armyContext).toBeUndefined();
    expect(readProductionTransfer(cmpTargets().army!.state)).toMatchObject({ source: 'army-cost', civ: 'Britons', age: 2, rowCount: 1 });
    saveArmyCostDraft(decodeArmyCost('?mode=army-cost&civ=Britons&age=2'));
    expect([readProductionDrafts().armyCost, readProductionDrafts().armyContext?.civ]).toEqual([undefined, 'Britons']);

    // 5. Entering Compare from unsupported unit/age stays fixed or restores custom compare; invalid compare never clobbers
    const archerProd = plan({ civ: 'Britons', age: 2, rows: [{ unit: 4, building: 87, count: '2' }] });
    expect(buildProductionTargets({ ctx, current: 'legacy', search: '?' + encodeProduction(archerProd), productionConfig: archerProd, drafts: readProductionDrafts() }).compare).toBeUndefined();
    const customCompare = 'mode=train-compare&v=1&unit=283&age=3&n=25&civs=Armenians%2CAztecs';
    saveTrainCompareDraft(customCompare);
    saveTrainCompareDraft('mode=train-compare&v=1&unit=4&age=2&n=20');
    const customTarget = buildProductionTargets({ ctx, current: 'legacy', search: '?' + encodeProduction(archerProd), productionConfig: archerProd, drafts: readProductionDrafts() }).compare!;
    expect([customTarget.to, readProductionTransfer(customTarget.state)]).toEqual(['/production?' + customCompare, expect.objectContaining({ source: 'train-compare', n: 25 })]);

    // 6. Broken ArmyCost restores saved drafts; valid ArmyCost resolves consistent legacy target for breadcrumb; legacy/corrupt JSON recovery
    saveProductionDraft(britProd);
    saveTrainTotalDraft(britTotal);
    const brokenArmyTargets = buildProductionTargets({ ctx, current: 'army', search: '?mode=army-cost&acv=broken', drafts: readProductionDrafts() });
    expect([brokenArmyTargets.legacy?.to, brokenArmyTargets.total?.to]).toEqual(['/production?' + encodeProduction(britProd), '/production?' + encodeTrainTotal(britTotal)]);
    const validArmyTargets = buildProductionTargets({ ctx, current: 'army', search: '?mode=army-cost&civ=Britons&age=2', armyConfig: emptyArmyCost('Britons', '2'), drafts: readProductionDrafts() });
    expect(validArmyTargets.legacy?.to).toBe('/production?' + encodeProduction(britProd));

    stored.set('aoe2-production-drafts-v1', JSON.stringify({ v: 1, production: { 'Britons:2': { search: encodeProduction(britProd), updatedAt: 1 } }, trainTotal: {} }));
    expect([!!readProductionDrafts().production['Britons:2'], readProductionDrafts().lastProductionKey]).toEqual([true, undefined]);
    stored.set('aoe2-production-drafts-v1', '{bad-json');
    expect(readProductionDrafts()).toEqual({ v: 1, production: {}, trainTotal: {} });

    // 7. applyProductionDraft preserves eco (202), train speed (315/457), civ supply (754/1061 before normalize), respects TrainTotal unlock/cost edits & skips free techs
    const britMerged = applyProductionDraft(ctx, trainTotalToProduction(ctx, britTotal).config, britProd).config;
    expect([britMerged.techs, britMerged.walk, britMerged.farm, britMerged.supply?.relics]).toEqual([[202], 5, 2, '2']);

    const gothDraft = plan({ civ: 'Goths', age: 4, techs: [16, 202, 315, 457], rows: [{ unit: 74, building: 12, count: '3' }] });
    expect(applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Goths', 4), techs: [], rows: [{ unit: 74, qty: '20' }] }).config, gothDraft).config.techs).toEqual([202, 315, 457]);

    const persianDraft = plan({ civ: 'Persians', age: 3, techs: [202, 488], rows: [{ unit: 4, building: 87, count: '2' }] });
    expect(applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Persians', 3), techs: [], rows: [{ unit: 4, qty: '10' }] }).config, persianDraft).config.techs).toEqual([202]);
    expect(applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Persians', 3), techs: [488], rows: [{ unit: 4, qty: '10' }] }).config, plan({ civ: 'Persians', age: 3, techs: [202], rows: [{ unit: 4, building: 87, count: '2' }] })).config.techs).toEqual([202, 488]);

    const burgDraft = plan({ civ: 'Burgundians', age: 4, techs: [202, 315, 754], rows: [{ unit: 283, building: 101, count: '2' }], supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { vineyards: true } } });
    const burgMerged = applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Burgundians', 4), rows: [{ unit: 283, qty: '10' }] }).config, burgDraft).config;
    expect([burgMerged.techs, burgMerged.supply?.civSpecific?.vineyards]).toEqual([[202, 315, 754], true]);

    const weiDraft = plan({ civ: 'Wei', age: 3, techs: [202, 1061], rows: [{ unit: 4, building: 87, count: '2' }], supply: { ...DEFAULT_PRODUCTION_SUPPLY, enabled: true, civSpecific: { tuntianSoldiers: '20' } } });
    const weiMerged = applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Wei', 3), rows: [{ unit: 4, qty: '10' }] }).config, weiDraft).config;
    expect([weiMerged.techs, weiMerged.supply?.civSpecific?.tuntianSoldiers]).toEqual([[202, 1061], '20']);

    const vikDraft = plan({ civ: 'Vikings', age: 3, techs: [202, 213, 249], rows: [{ unit: 4, building: 87, count: '2' }] });
    expect(applyProductionDraft(ctx, trainTotalToProduction(ctx, { ...emptyTrainTotal('Vikings', 3), rows: [{ unit: 4, qty: '10' }] }).config, vikDraft).config.techs).toEqual([202]);
  });

  it('全部产线暂停为 0 座时四项资源取整人数与合计均为正零', () => {
    const paused = calculateProduction(ctx, plan({ rows: [{ unit: 83, building: 109, count: '0' }] }));
    expect(paused.errors).toEqual([]);
    expect(Object.is(paused.total, 0)).toBe(true);
    for (const res of paused.resources) {
      expect(Object.is(res.rounded, 0)).toBe(true);
      expect(res.income).toBeGreaterThan(0);
    }
  });
});
