import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-layers.mjs is a native Node ESM module without declaration.
import { parseImports, ROOT } from '../../scripts/check-layers.mjs';
// @ts-expect-error scripts/ci-scope.mjs is a native Node ESM module without declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { CORE } from '../../src/data/core';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrisonGeneral';
import {
  decodeMixedDuel,
  emptyMixedDuel,
  encodeMixedDuel,
  MIXED_MAX_BUILDINGS_PER_SIDE,
  mixedRawBuildingsDirty,
  type MixedDuelInput,
  type MixedSideInput,
} from '../../src/domain/mixedDuelParams';
import { SIM2D_DEFENSE_BUILDING_IDS, SIM2D_MAX_BUILDINGS_PER_SIDE } from '../../src/domain/sim2d/index';
import { swapMixedDuelInput } from '../../src/features/duel/logic/duelSwap';
import {
  availableDefenseBuildings,
  collectBuildingCombatTechs,
  computeMixedSideEntityTotal,
  defaultDefenseBuildingId,
  getMixedBuildingGarrisonCandidates,
  RELIC_GARRISON_ID,
} from '../../src/features/duel/logic/mixedBuildings';
import { canonicalizeSideBuildingGarrisons, sanitizeMixedDuelBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import {
  buildExitSingleDuelParams,
  isPresetSelectableMixedTech,
  resolveActiveMixedPreset,
  resolveMixedSide,
} from '../../src/features/duel/logic/mixedDuel';
import { mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { civs } from '../../src/data';
import { collectFieldMixedTechOptions, selectEraMixedCombatTechIds, type MixedTechOption } from '../../src/domain/mixedCombatTechs';
import { mergeBuildingTechCandidates } from '../../src/domain/mixedBuildingTechs';
import { civStatus } from '../../src/domain/simulator';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { mixedSideInvestment } from '../../src/features/duel/logic/duelInvestment';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { buildMixedSideTechCountView } from '../../src/features/duel/logic/mixedTechCounts';
import { ctx, trees } from './helpers';

const gctx = { core: CORE, trees };

const baseSide = (over: Partial<MixedSideInput> = {}): MixedSideInput => ({
  civ: 'Sicilians',
  age: '4',
  techs: [],
  rows: [{ uid: '569', qty: '10' }],
  ...over,
});

describe('issue 2075: mixedDuelParams buildings codec, isolation & swap symmetry', () => {
  it('enforces zero runtime import of sim2d/core in mixedDuelParams and exact constant parity', () => {
    expect(MIXED_MAX_BUILDINGS_PER_SIDE).toBe(SIM2D_MAX_BUILDINGS_PER_SIDE);
    const edges = parseImports(resolvePath(ROOT, 'src/domain/mixedDuelParams.ts')) as { to: string | null; typeOnly: boolean; dynamic: boolean }[];
    const forbidden = edges.filter(
      (e) => !e.typeOnly && !e.dynamic && e.to && (e.to.startsWith('src/domain/sim2d/') || e.to === 'src/data/core.ts'),
    );
    expect(forbidden).toEqual([]);
  });

  it('roundtrips buildings, strictly omits empty buildings, cleans dirty inputs & preserves swap symmetry', () => {
    const cleanZero: MixedDuelInput = {
      ...emptyMixedDuel('fixed'),
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] },
      b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '15' }] },
    };
    const encodedZero = encodeMixedDuel(cleanZero);
    const decodedZero = decodeMixedDuel(encodedZero);
    expect(decodedZero.errors).toEqual([]);
    expect(Object.hasOwn(decodedZero.input.a, 'buildings')).toBe(false);
    expect(Object.hasOwn(decodedZero.input.b, 'buildings')).toBe(false);
    expect(mixedRawBuildingsDirty(encodedZero)).toBe(false);

    const withBldg: MixedDuelInput = {
      ...cleanZero,
      elevation: 'a',
      a: {
        civ: 'Sicilians',
        age: '4',
        techs: ['322'],
        rows: [],
        buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1659', qty: '10', entry: 'enter' }] }],
      },
      b: {
        civ: 'Georgians',
        age: '4',
        techs: [],
        rows: [{ uid: '569', qty: '20' }],
        buildings: [{ bid: '1806', pos: 'rear', garrison: [{ uid: '285', qty: '4', entry: 'deposit' }] }],
      },
    };
    const q = encodeMixedDuel(withBldg);
    expect(mixedRawBuildingsDirty(q)).toBe(false);
    expect(decodeMixedDuel(q)).toEqual({
      input: withBldg,
      errors: [],
      sharedErrors: [],
      sideErrors: { a: [], b: [] },
      legacy: false,
      bPending: false,
    });

    const swapped = swapMixedDuelInput(withBldg);
    expect(swapped.elevation).toBe('b');
    expect(swapped.a).toEqual(withBldg.b);
    expect(swapped.b).toEqual(withBldg.a);
    expect(swapMixedDuelInput(swapped)).toEqual(withBldg);

    // Protocol-level dirty params: non-array, >3 buildings, unknown bid, bad pos, >4 garrison, bad qty, dup uid, bad entry
    const dirtyQ = encodeMixedDuel(cleanZero);
    dirtyQ.set(
      'ma',
      JSON.stringify({
        ...cleanZero.a,
        buildings: [
          { bid: '999', pos: 'front' },
          {
            bid: '82',
            pos: 'badpos',
            extraKey: 1,
            garrison: [
              { uid: '492', qty: '0' },
              { uid: '492', qty: '-2' },
              { uid: '492', qty: '1.5' },
              { uid: '492', qty: 'NaN' },
              { uid: '492', qty: '5', entry: 'bogus' },
              { uid: '492', qty: '3', entry: 'enter' },
              { uid: '4', qty: '2', entry: 'enter' },
              { uid: '24', qty: '2', entry: 'enter' },
              { uid: '74', qty: '2', entry: 'enter' },
              { uid: '75', qty: '2', entry: 'enter' },
            ],
          },
          { bid: '79', pos: 'middle' },
          { bid: '234', pos: 'rear' },
          { bid: '235', pos: 'front' },
        ],
      }),
    );
    expect(mixedRawBuildingsDirty(dirtyQ)).toBe(true);
    const decDirty = decodeMixedDuel(dirtyQ);
    expect(decDirty.errors).toEqual([]);
    expect(decDirty.input.a.buildings).toHaveLength(3);
    expect(decDirty.input.a.buildings![0]).toEqual({
      bid: '82',
      pos: 'front',
      garrison: [
        { uid: '492', qty: '5' },
        { uid: '4', qty: '2', entry: 'enter' },
        { uid: '24', qty: '2', entry: 'enter' },
        { uid: '74', qty: '2', entry: 'enter' },
      ],
    });
  });
});

describe('issue 2075: 9 defense buildings, 3-source techs, garrison candidates & entityTotal', () => {
  it('filters 9 defense buildings across all 56 civs x 4 ages with deterministic default selection', () => {
    expect(SIM2D_DEFENSE_BUILDING_IDS).toHaveLength(9);
    for (const c of civs) {
      for (const age of [1, 2, 3, 4]) {
        const list = availableDefenseBuildings(gctx, c.en, age);
        expect(list.length, `${c.en} age ${age}`).toBeGreaterThanOrEqual(1);
        const defId = defaultDefenseBuildingId(gctx, c.en, age);
        expect(defId).not.toBeNull();
        expect(list.some((b) => b.id === defId)).toBe(true);
      }
    }
    expect(availableDefenseBuildings(gctx, 'Sicilians', 2).some((b) => b.id === 1665)).toBe(true);
    expect(availableDefenseBuildings(gctx, 'Franks', 4).some((b) => b.id === 1665)).toBe(false);
    expect(availableDefenseBuildings(gctx, 'Bulgarians', 3).some((b) => b.id === 1251)).toBe(true);
    expect(availableDefenseBuildings(gctx, 'Georgians', 3).some((b) => b.id === 1806)).toBe(true);
    expect(availableDefenseBuildings(gctx, 'Armenians', 3).some((b) => b.id === 1806)).toBe(true);
  });

  it('unifies 3 building tech sources (484/576/464/379) while excluding 8/280/54/64/380', () => {
    const idsOf = (bid: number, civ: string) =>
      new Set(collectBuildingCombatTechs(ctx, gctx, CORE.buildingById[bid]!, civ).map((x) => x.t.id));

    const jpKeep = idsOf(235, 'Japanese');
    expect(jpKeep.has(484)).toBe(true); // 射箭孔 (Yasama)
    for (const ex of [8, 280, 54, 64, 380]) expect(jpKeep.has(ex)).toBe(false);

    const mlTc = idsOf(109, 'Malians');
    expect(mlTc.has(576)).toBe(true); // 蛮王 (Tigui)
    for (const ex of [8, 280, 54, 64, 380]) expect(mlTc.has(ex)).toBe(false);

    const byzBbt = idsOf(236, 'Byzantines');
    expect(byzBbt.has(464)).toBe(true); // 希腊之火 (Greek Fire)
    for (const ex of [8, 280, 54, 64, 380]) expect(byzBbt.has(ex)).toBe(false);

    const frCastle = idsOf(82, 'Franks');
    expect(frCastle.has(379)).toBe(true); // 围墙 (Hoardings)
    expect(frCastle.has(322)).toBe(true); // 近射孔 (Murder Holes)
    for (const ex of [8, 280, 54, 64, 380]) expect(frCastle.has(ex)).toBe(false);
  });

  it('preserves Sicilians Age 2 Serjeant 1660, canonicalizes Age 3/4 to 1658/1659, filters non-combat & enables Relic 285', () => {
    const donjon = CORE.buildingById[1665]!;
    const age2Cands = getMixedBuildingGarrisonCandidates(gctx, donjon, 'Sicilians', 2);
    expect(age2Cands.some((c) => c.id === 1660)).toBe(true);
    expect(age2Cands.some((c) => c.id === 1658)).toBe(false);
    // Excluded non-combat & herdables
    for (const ex of [125, 286, 293, 434, 1808, ...GENERAL_GARRISON_DATA.herdableIds.slice(0, 5)]) {
      expect(age2Cands.some((c) => c.id === ex)).toBe(false);
    }
    // Age 2 Donjon + 1660 resolves cleanly
    const age2View = resolveMixedSide(
      ctx,
      CORE,
      { civ: 'Sicilians', age: '2', techs: [], rows: [], buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1660', qty: '5' }] }] },
      'a',
    );
    expect(age2View.errors).toEqual([]);
    expect(age2View.army).toEqual([]);
    expect(age2View.buildings?.[0]?.slot?.garrison?.[0]?.uid).toBe(1660);

    // Age 3/4 suppresses 1660/1661 and canonicalizes 1660 -> 1658
    const age4Cands = getMixedBuildingGarrisonCandidates(gctx, donjon, 'Sicilians', 4);
    expect(age4Cands.some((c) => c.id === 1658)).toBe(true);
    expect(age4Cands.some((c) => c.id === 1660)).toBe(false);
    const canon = canonicalizeSideBuildingGarrisons(gctx, {
      civ: 'Sicilians',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1660', qty: '5' }] }],
    });
    expect(canon.buildings?.[0]?.garrison?.[0]?.uid).toBe('1658');

    // Fortified Church Relic 285
    const church = CORE.buildingById[1806]!;
    const churchCands = getMixedBuildingGarrisonCandidates(gctx, church, 'Georgians', 4);
    const relic = churchCands.find((c) => c.id === RELIC_GARRISON_ID);
    expect(relic).toMatchObject({
      id: 285,
      zh: '圣物',
      siteBadge: '存放加箭',
      fallbackIcon: 'church',
      defaultEntry: 'deposit',
    });

    // Entity total formula: field + buildings + combatGarrison (relics excluded)
    const counts = computeMixedSideEntityTotal(15, [
      { bid: '1806', pos: 'rear', garrison: [{ uid: '285', qty: '4', entry: 'deposit' }] },
      { bid: '82', pos: 'front', garrison: [{ uid: '492', qty: '10', entry: 'enter' }] },
    ]);
    expect(counts).toEqual({
      fieldTotal: 15,
      buildingCount: 2,
      combatGarrisonCount: 10,
      ramGarrisonTotal: 0,
      relicCount: 4,
      entityTotal: 27,
    });
  });
});

describe('issue 2075: pure-building wave, presets, training transfer, URL sanitization & duelCssOnly', () => {
  it('supports pure-building wave, blocks completely empty side, aligns presets & strips pure building techs on exit', () => {
    const emptyRes = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '4', techs: [], rows: [] }, 'a');
    expect(emptyRes.army).toBeNull();
    expect(emptyRes.errors.some((e) => e.field === 'mix-a-rows')).toBe(true);

    const pureBldgInput: MixedSideInput = {
      civ: 'Sicilians',
      age: '4',
      techs: [],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front', garrison: [{ uid: '1659', qty: '10', entry: 'enter' }] }],
    };
    const pureNone = resolveMixedSide(ctx, CORE, pureBldgInput, 'a');
    expect(pureNone.errors).toEqual([]);
    expect(pureNone.army).toEqual([]);
    expect(resolveActiveMixedPreset(pureBldgInput, pureNone)).toBe('none');

    const fullTechIds = pureNone.techs
      .filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge('Sicilians', t.t.id, t.t.age) <= 4)
      .map((t) => String(t.t.id));
    expect(fullTechIds).toContain('322'); // Murder Holes
    const pureFullInput: MixedSideInput = { ...pureBldgInput, techs: fullTechIds };
    const pureFull = resolveMixedSide(ctx, CORE, pureFullInput, 'a');
    expect(pureFull.errors).toEqual([]);
    expect(resolveActiveMixedPreset(pureFullInput, pureFull)).toBe('full');

    // buildExitSingleDuelParams filters out pure-building techs like Murder Holes (322) and Masonry (50)
    const mixWithBldg: MixedDuelInput = {
      ...emptyMixedDuel('fixed'),
      a: {
        civ: 'Franks',
        age: '4',
        techs: ['199', '322', '50'],
        rows: [{ uid: '24', qty: '10' }],
        buildings: [{ bid: '82', pos: 'front' }],
      },
      b: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '10' }] },
    };
    const vA = resolveMixedSide(ctx, CORE, mixWithBldg.a, 'a');
    const vB = resolveMixedSide(ctx, CORE, mixWithBldg.b, 'b');
    const exitParams = buildExitSingleDuelParams(CORE, mixWithBldg, { a: vA, b: vB }, 'n');
    const aSideStr = exitParams.get('a') ?? '';
    expect(aSideStr).toContain('199');
    expect(aSideStr).not.toContain('322');
    expect(aSideStr).not.toContain('50');
  });

  it('handles mixedTrainingTransfer neutral for pure building & omits building-only techs for mixed+building', () => {
    const pureIn: MixedSideInput = {
      civ: 'Sicilians',
      age: '4',
      techs: ['322'],
      rows: [],
      buildings: [{ bid: '1665', pos: 'front' }],
    };
    const pureView = resolveMixedSide(ctx, CORE, pureIn, 'a');
    expect(mixedTrainingTransfer(gctx, pureIn, 'a', pureView)).toEqual({ neutral: '纯建筑守波不适用野战训练总价' });

    const mixIn: MixedSideInput = {
      civ: 'Teutons',
      age: '4',
      techs: ['322', '50', '11'],
      rows: [{ uid: '569', qty: '10' }],
      buildings: [{ bid: '82', pos: 'front' }],
    };
    const mixView = resolveMixedSide(ctx, CORE, mixIn, 'a');
    const tr = mixedTrainingTransfer(gctx, mixIn, 'a', mixView);
    expect('to' in tr).toBe(true);
    if ('to' in tr) {
      expect(tr.notice.omitted.some((s) => s.includes('仅适用于防御建筑或驻军'))).toBe(true);
    }
  });

  it('sanitizes cold-open domain-illegal buildings and excess garrison & verifies duelCssOnly', () => {
    const badDomain: MixedDuelInput = {
      ...emptyMixedDuel('fixed'),
      a: baseSide({
        civ: 'Franks',
        age: '2',
        buildings: [
          { bid: '1665', pos: 'front' }, // Franks cannot build Donjon
          { bid: '79', pos: 'middle', garrison: [{ uid: '4', qty: '15', entry: 'enter' }] }, // Watch Tower cap is 5
        ],
      }),
      b: baseSide({ civ: 'Britons', age: '4' }),
    };
    const cleaned = sanitizeMixedDuelBuildings(gctx, badDomain);
    expect(cleaned.changed).toBe(true);
    expect(cleaned.input.a.buildings).toHaveLength(1);
    expect(cleaned.input.a.buildings![0]).toEqual({
      bid: '79',
      pos: 'middle',
      garrison: [{ uid: '4', qty: '5' }],
    });

    const css = readFileSync(resolvePath(ROOT, 'src/features/duel/mixed-buildings.css'), 'utf8');
    expect(duelCssOnly(null, css)).toBe(true);
  });
});

describe('issue 2749: garrison combat/cost flags parity (2,770) & Slavs 455 cost bucket', () => {
  it('matches field preset & era sets bidirectionally across all 2,770 garrison tuples with zero row leaks', () => {
    const stripBldgFlags = (o: MixedTechOption): MixedTechOption => ({
      ...o,
      buildingNumeric: false,
      buildingBallistics: false,
      buildingGarrison: false,
      buildingSpecial: false,
    });
    const hostByTuple = new Map<string, { age: number; civ: string; bid: number; uid: number; entry: 'enter' | 'created' }>();
    for (const c of civs) {
      for (let age = 1; age <= 4; age++) {
        for (const b of availableDefenseBuildings(gctx, c.en, age)) {
          for (const g of getMixedBuildingGarrisonCandidates(gctx, b, c.en, age)) {
            if (g.isRelic || g.defaultEntry === 'deposit') continue;
            const key = `${age}:${c.en}:${g.id}`;
            if (!hostByTuple.has(key)) hostByTuple.set(key, { age, civ: c.en, bid: b.id, uid: g.id, entry: g.defaultEntry });
          }
        }
      }
    }
    expect(hostByTuple.size).toBe(2770);

    for (const { age, civ, bid, uid, entry } of hostByTuple.values()) {
      const status = civStatus(trees, civ);
      const uForm = resolveUnitOrForm(CORE.units, CORE.unitById, uid);
      if (!uForm) continue;
      const fieldCands = collectFieldMixedTechOptions({
        ctx, civ, age, rows: [{ unit: uForm.unit, owner: uForm.owner }], status,
      });
      const garCands = new Map<number, MixedTechOption>();
      mergeBuildingTechCandidates({
        simCtx: ctx,
        gctx,
        input: { civ, buildings: [{ bid: String(bid), pos: 'front', garrison: [{ uid: String(uid), qty: '1', entry }] }] },
        civValid: true,
        age,
        status,
        candidates: garCands,
      });

      const garUnitOpts: MixedTechOption[] = [];
      for (const opt of garCands.values()) {
        if (!opt.garrisonBuildingIndices?.length) continue;
        // 严禁向野战行索引字段写入任何索引
        for (const field of ['rows', 'ramGarrisonRows', 'splashRows', 'passThroughRows', 'unmodeledRows', 'chargeOnlyRows', 'popSpaceRows'] as const) {
          expect(opt[field] ?? [], `${civ}@${age} u${uid} t${opt.t.id} ${field}`).toEqual([]);
        }
        garUnitOpts.push(stripBldgFlags(opt));
      }
      const fieldPreset = [...fieldCands.values()].filter(isPresetSelectableMixedTech).map((o) => o.t.id).sort((a, b) => a - b);
      const garPreset = garUnitOpts.filter(isPresetSelectableMixedTech).map((o) => o.t.id).sort((a, b) => a - b);
      expect(garPreset, `preset ${civ}@${age} b${bid} u${uid}`).toEqual(fieldPreset);

      const fieldEra = selectEraMixedCombatTechIds(fieldCands.values(), civ, age);
      const garEra = selectEraMixedCombatTechIds(garUnitOpts, civ, age);
      expect(garEra, `era ${civ}@${age} b${bid} u${uid}`).toEqual(fieldEra);
    }
  }, 30_000);

  it('includes key unique garrison techs (1464/61/623/1379) & resolves all 7 training cost techs incl. 1380 partial', () => {
    const checkPreset = (civ: string, age: string, bid: string, uid: string, entry: 'enter' | 'created', tid: number, flag?: 'trample' | 'passThrough' | 'unmodeled') => {
      const v = resolveMixedSide(ctx, CORE, { civ, age, techs: [], rows: [], buildings: [{ bid, pos: 'front', garrison: [{ uid, qty: '1', entry }] }] }, 'a');
      expect(v.errors, `${civ} ${bid} u${uid}`).toEqual([]);
      const opt = v.techs.find((o) => o.t.id === tid);
      expect(opt && isPresetSelectableMixedTech(opt), `${civ} t${tid} selectable`).toBe(true);
      if (flag) expect(opt?.[flag], `${civ} t${tid} ${flag}`).toBe(true);
      return opt!;
    };
    checkPreset('Saxons', '4', '235', '2706', 'enter', 1464, 'unmodeled');
    checkPreset('Byzantines', '4', '82', '40', 'enter', 61, 'trample');
    checkPreset('Khmer', '4', '82', '1122', 'created', 623, 'unmodeled');
    checkPreset('Mapuche', '3', '82', '2569', 'enter', 1379, 'passThrough');

    const costCases: [string, string, string, string, number, Record<string, number>, boolean][] = [
      ['Persians', '3', '82', '4', 488, { Wood: 50 }, false],
      ['Magyars', '3', '82', '869', 514, { Food: 80 }, false],
      ['Malay', '4', '82', '74', 625, { Food: 70 }, false],
      ['Poles', '3', '82', '38', 782, { Food: 60, Gold: 30 }, false],
      ['Gurjaras', '3', '82', '1741', 835, { Food: 49, Gold: 30 }, false],
      ['Mapuche', '4', '82', '2566', 1380, { Food: 55, Gold: 34 }, true],
      ['Franks', '3', '82', '2700', 1496, { Wood: 40, Gold: 39 }, false],
    ];
    for (const [civ, age, bid, uid, tid, expectedCost, isPartial] of costCases) {
      const opt = checkPreset(civ, age, bid, uid, 'enter', tid);
      if (isPartial) expect(opt.partial, `${civ} t${tid} partial`).toBe(true);
      else expect(opt.cost, `${civ} t${tid} cost`).toBe(true);
      const withCost = resolveMixedSide(ctx, CORE, { civ, age, techs: [String(tid)], rows: [], buildings: [{ bid, pos: 'front', garrison: [{ uid, qty: '1', entry: 'enter' }] }] }, 'a');
      expect(withCost.errors, `${civ} t${tid} resolve`).toEqual([]);
      const actual = withCost.buildings![0]!.slot!.garrison![0]!.fighter.cost;
      for (const [k, val] of Object.entries(expectedCost)) {
        expect(actual[k as keyof typeof actual], `${civ} t${tid} ${k}`).toBe(val);
      }
      for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
        if (!(k in expectedCost)) expect(actual[k] ?? 0, `${civ} t${tid} zero ${k}`).toBe(0);
      }
    }
  });

  it('buckets Slavs 455 strictly as cost-only with buildingIndices and rejects Age 2 / 109 / empty age', () => {
    const check455 = (input: MixedSideInput, expectFieldRow: boolean) => {
      const view = resolveMixedSide(ctx, CORE, input, 'a');
      expect(view.errors).toEqual([]);
      const opt = view.techs.find((o) => o.t.id === 455);
      expect(opt).toBeDefined();
      expect(opt!.cost).toBe(true);
      expect(opt!.buildingIndices).toEqual([0]);
      expect(opt!.garrisonBuildingIndices).toBeUndefined();
      expect(opt!.buildingSpecial).toBeUndefined();
      expect(opt!.buildingNumeric).toBeUndefined();
      expect(opt!.buildingBallistics).toBeUndefined();
      expect(opt!.buildingGarrison).toBeUndefined();
      if (expectFieldRow) expect(opt!.rows).toEqual([0]);
      else expect(opt!.rows).toEqual([]);
      const countView = buildMixedSideTechCountView({ core: CORE, input, sideView: view, techAnalysis: analyzeMixedTechIssues(CORE, input, view) });
      expect(countView.costCount).toBe(1);
      expect(countView.entries[0]).toMatchObject({ id: 455, bucket: 'effective', category: 'cost' });
      expect(mixedSideInvestment(view, input).buildings).toEqual({ Food: 0, Wood: 260, Gold: 0, Stone: 390, total: 650 });
    };
    check455({ civ: 'Slavs', age: '4', techs: ['455'], rows: [], buildings: [{ bid: '82', pos: 'front' }] }, false);
    check455({ civ: 'Slavs', age: '4', techs: ['455'], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '24', qty: '10', entry: 'enter' }] }] }, false);
    check455({ civ: 'Slavs', age: '4', techs: ['455'], rows: [{ uid: '876', qty: '5' }], buildings: [{ bid: '82', pos: 'front' }] }, true);

    const negatives: MixedSideInput[] = [
      { civ: 'Slavs', age: '2', techs: ['455'], rows: [], buildings: [{ bid: '79', pos: 'front' }] },
      { civ: 'Slavs', age: '4', techs: ['455'], rows: [], buildings: [{ bid: '109', pos: 'front' }] },
      { civ: 'Slavs', age: '', techs: ['455'], rows: [], buildings: [{ bid: '82', pos: 'front' }] },
    ];
    for (const neg of negatives) {
      const v = resolveMixedSide(ctx, CORE, neg, 'a');
      expect(v.techs.some((o) => o.t.id === 455), `neg ${neg.age}/${neg.buildings?.[0]?.bid}`).toBe(false);
      const analysis = analyzeMixedTechIssues(CORE, neg, v);
      const countView = buildMixedSideTechCountView({ core: CORE, input: neg, sideView: v, techAnalysis: analysis });
      expect(countView.invalidCount, `invalid ${neg.age}/${neg.buildings?.[0]?.bid}`).toBe(1);
    }
  });
});
