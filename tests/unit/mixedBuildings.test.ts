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
