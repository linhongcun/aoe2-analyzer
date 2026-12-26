import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import {
  canGarrisonInRam,
  classifyRamOccupant,
  computeRamGarrisonEffect,
  doesRamOccupantBoost,
  isRamElephantNoGarrison,
  isRamUnitId,
  parseRamGarrisonCount,
  RAM_GARRISON_CAPACITY,
  RAM_UNIT_IDS,
} from '../../src/domain/ramGarrison';
import { calculateSiege, decodeSiegeWithTrim, encodeSiege, isSiegeSpeedOnlyTech, SIEGE_DEFAULT_BUDGET, siegeAttackerTechs } from '../../src/domain/siege';
import { computeSiegeBudgetCompare } from '../../src/domain/siegeBudgetCompare';
import { decodeMixedDuel, encodeMixedDuel, MIXED_MAX_BUILDINGS_PER_SIDE } from '../../src/domain/mixedDuelParams';
import { makeSimContext } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const trees = treesRaw as unknown as Trees;

const catalog = { ...CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);

describe('issue 2628: ramGarrison domain, siege URL/techs & mixed tech isolation', () => {
  it('verifies 6/6/6 capacity, 106 eligible top-level occupant classes, and parser guards', () => {
    expect(RAM_GARRISON_CAPACITY).toBe(6);
    expect(RAM_UNIT_IDS).toEqual([1258, 422, 548]);
    for (const id of RAM_UNIT_IDS) {
      expect(isRamUnitId(id)).toBe(true);
      expect(CORE.unitById[id]!.garrisonCapacity).toBe(6);
    }
    expect([isRamElephantNoGarrison(1744), isRamElephantNoGarrison(1746), isRamElephantNoGarrison(548)]).toEqual([true, true, false]);
    expect(CORE.units.filter((u) => canGarrisonInRam(u)).length).toBe(106);
    expect(classifyRamOccupant(CORE.unitById[359]!)).toBe('infantry');
    expect(doesRamOccupantBoost(CORE.unitById[359]!)).toBe(true);
    expect(classifyRamOccupant(CORE.unitById[24]!)).toBe('archer');
    expect(doesRamOccupantBoost(CORE.unitById[24]!)).toBe(false);
    expect(classifyRamOccupant(CORE.unitById[83]!)).toBe('villager');
    expect(canGarrisonInRam(CORE.unitById[38]!)).toBe(false);

    expect([parseRamGarrisonCount('0'), parseRamGarrisonCount('6'), parseRamGarrisonCount('7'), parseRamGarrisonCount('1.5'), parseRamGarrisonCount('-1'), parseRamGarrisonCount('')]).toEqual([0, 6, null, null, null, null]);
    expect(computeRamGarrisonEffect({ ramId: 38, infantryCount: 1, baseAllBuildingAttack: 100, baseSpeed: 1 })).toBeNull();
    expect(computeRamGarrisonEffect({ ramId: 548, infantryCount: 7, baseAllBuildingAttack: 100, baseSpeed: 0.6 })).toBeNull();
  });

  it('matches AC3 siege damage & march speed reference cases without amplifying +10k', () => {
    const castle = CORE.buildingById[82]!;
    const tc = CORE.buildingById[109]!;
    const ram1258 = CORE.unitById[1258]!;
    const ram548 = CORE.unitById[548]!;

    const r0 = calculateSiege(ram1258, castle, 1, '', [], [], catalog, 3, 3, '', 0);
    const r6 = calculateSiege(ram1258, castle, 1, '', [], [], catalog, 3, 3, '', 6);
    expect(r0.verified && [r0.damage, r0.hits, r0.gameSeconds]).toEqual([142, 34, 165]);
    expect(r6.verified && [r6.damage, r6.hits, r6.gameSeconds]).toEqual([202, 24, 115]);
    expect(r0.verified && r0.ramGarrison?.effectiveSpeed).toBeCloseTo(0.6, 5);
    expect(r6.verified && r6.ramGarrison?.effectiveSpeed).toBeCloseTo(0.9, 5);

    const celtCastle = calculateSiege(ram548, castle, 1, 'Celts', [], [377], catalog, 4, 4, '', 6);
    expect(celtCastle.verified && [celtCastle.damage, celtCastle.hits, celtCastle.gameSeconds]).toEqual([292, 17, 64]);
    const celtTc = calculateSiege(ram548, tc, 1, 'Celts', [], [377], catalog, 4, 4, '', 6);
    expect(celtTc.verified && [celtTc.damage, celtTc.hits, celtTc.gameSeconds]).toEqual([301, 8, 28]);

    const mongolDrill = calculateSiege(ram548, castle, 1, 'Mongols', [], [6], catalog, 4, 4, '', 6);
    expect(mongolDrill.verified && mongolDrill.ramGarrison?.effectiveSpeed).toBeCloseTo(1.2, 5);
    const drillTech = CORE.techById[6]!;
    expect(isSiegeSpeedOnlyTech(ram548, drillTech, 'Mongols', 4)).toBe(true);
    expect(siegeAttackerTechs(ram548, 'Mongols', catalog, 4).some((t) => t.id === 6)).toBe(true);

    const persiaBdr = calculateSiege(ram548, castle, 1, '', [7], [], catalog, 4, 4, 'Persians', 6);
    expect(persiaBdr.verified && persiaBdr.bdr?.rate).toBe(0.25);
  });

  it('enforces encodeSiege integer guard, decodeSiegeWithTrim 4 states, and excludes T6 from budget compare', () => {
    expect(encodeSiege({ unit: 1258, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: 3, gar: 1.5 })).not.toContain('gar=');
    expect(encodeSiege({ unit: 1258, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: 3, gar: 0 })).not.toContain('gar=');
    expect(encodeSiege({ unit: 1258, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: 3, gar: 6 })).toContain('gar=6');
    expect(encodeSiege({ unit: 38, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: 3, gar: 6 })).not.toContain('gar=');

    expect(decodeSiegeWithTrim('?unit=1258&gar=9', catalog)).toMatchObject({ config: { gar: 6 }, garIssue: 'clamped', garAdjustedFrom: 9 });
    expect(decodeSiegeWithTrim('?unit=1258&gar=-2', catalog)).toMatchObject({ config: { gar: 0 }, garIssue: 'clamped', garAdjustedFrom: -2 });
    expect(decodeSiegeWithTrim('?unit=1258&gar=abc', catalog)).toMatchObject({ config: { gar: 0 }, garIssue: 'invalid' });
    expect(decodeSiegeWithTrim('?unit=1746&gar=4', catalog)).toMatchObject({ config: { gar: 0 }, garIssue: 'non-ram' });
    expect(decodeSiegeWithTrim('?unit=999999&gar=4', catalog)).toMatchObject({ config: { gar: 0 }, garIssue: 'omitted' });

    const castle = CORE.buildingById[82]!;
    const cmp = computeSiegeBudgetCompare({
      targetBuilding: castle, defenderCiv: '', targetAge: 4, armor: [50, 51], budget: SIEGE_DEFAULT_BUDGET,
      eraView: 'imperial', techPreset: 'full', onlyCurrentCiv: false, currentCiv: '', castleFreeOnly: false, catalog,
    });
    expect(cmp.status === 'ok' && cmp.totalCandidateGroups).toBe(27);
  });

  it('isolates ram occupant techs (T67 Forging applies to Halberdier 359, not Siege Ram 548) and round-trips URL', () => {
    const input = {
      rule: 'frontline-v3',
      data: 'test',
      a: {
        civ: 'Celts',
        age: '4',
        techs: ['67'],
        rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }],
      },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '5' }] },
    };
    const encoded = encodeMixedDuel(input);
    const decoded = decodeMixedDuel(encoded);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.rows[0]!.garrison).toEqual({ uid: '359', qty: '6' });
    expect(MIXED_MAX_BUILDINGS_PER_SIDE).toBe(3);

    const view = resolveMixedSide(simCtx, CORE, input.a, 'a');
    expect(view.errors).toEqual([]);
    expect(view.entityCounts?.ramGarrisonTotal).toBe(24);
    expect(view.entityCounts?.entityTotal).toBe(28);
    expect(view.techs.find((t) => t.t.id === 67)?.ramGarrisonRows).toEqual([0]);
    expect(view.techs.find((t) => t.t.id === 67)?.rows).toEqual([]);
    expect(view.rows[0]!.ramGarrison?.resolved?.sel.has(67)).toBe(true);
    expect(view.rows[0]!.resolved?.sel.has(67)).toBe(false);
    expect(view.rows[0]!.resolved?.F.attack['所有建筑']).toBe(200 + 60);
    expect(view.rows[0]!.resolved?.F.contact?.speed).toBeCloseTo(0.9, 5);
  });
});
