/** 阿拉伯半岛双专题（高地控坡 + 开放快攻转金）DE 188329 实算单测（issue 2645）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import rawMapModels from '../../data/game/mapModels.json';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  buildArabiaHillMatrix56,
  computeArabiaHill,
  createDefaultArabiaHillState,
  parseArabiaHillQuery,
} from '../../src/domain/strategyArabiaHill';
import {
  availableArabiaRaiders,
  buildArabiaFeudalMatrix56,
  computeArabiaFeudal,
  createDefaultArabiaFeudalState,
  defaultArabiaRaiderForCiv,
  encodeArabiaFeudalQuery,
  parseArabiaFeudalQuery,
} from '../../src/domain/strategyArabiaFeudal';
import { civs } from '../../src/data';
import { trees } from './helpers';

const arabiaModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'arabia' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Arabia hill-control & feudal-pressure domain engines (issue 2645)', () => {
  it('computes Tatars vs Georgians castle crossbow elevation scenarios and HP remainders', () => {
    const res = computeArabiaHill(createDefaultArabiaHillState(), 'Tatars', 'Georgians', 3, CORE, trees);
    expect(res.ok).toBe(true);
    const [flat, selfHigh, oppHigh] = res.scenarios!;
    expect(flat).toMatchObject({ kAB: 1, kBA: 1, dmgAB: 5, dmgBA: 5, htkAB: 7, htkBA: 7, simStatus: 'draw', hpLeftA: 0, hpLeftB: 0 });
    expect(selfHigh).toMatchObject({ kAB: 1.5, kBA: 0.75, dmgAB: 7.5, dmgBA: 3.75, htkAB: 5, htkBA: 10, simStatus: 'win', winner: 'a', hpLeftA: 16.25, hpLeftB: 0 });
    expect(oppHigh).toMatchObject({ kAB: 0.6, kBA: 1.25, dmgAB: 3, dmgBA: 6.25, htkAB: 12, htkBA: 6, simStatus: 'win', winner: 'b', hpLeftA: 0, hpLeftB: 17 });
  });

  it('handles both-no-attack pre-check without calling runSim2d and rejects unavailable unit IDs', () => {
    const bothMonk = computeArabiaHill({ unitId: 125, oppUnitId: 125, hillSide: 'self' }, 'Spanish', 'Britons', 3, CORE, trees);
    expect(bothMonk.ok).toBe(true);
    expect(bothMonk.activeScenario?.simStatus).toBe('both-no-attack');
    expect(bothMonk.activeScenario?.summaryText).toBe('双方均无法攻击。');

    const bad = parseArabiaHillQuery(new URLSearchParams('u=24&hi=sideways'), CORE, trees, 'Bulgarians', 'Spanish', 3);
    expect(bad.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['u', 'hi']));

    // R1 P2-1: default crossbowman 24 is also flagged invalid at feudal age (no silent rewrite)
    const defaultAtFeudal = parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, 'Tatars', 'Georgians', 2);
    expect(defaultAtFeudal.invalidFields.map((f) => f.param)).toEqual(expect.arrayContaining(['u', 'ou']));

    const matrix = buildArabiaHillMatrix56(CORE, trees, 3);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => r.hasXbow)).toHaveLength(54);
    expect(matrix.filter((r) => r.highDmgMul > 1.25).map((r) => r.civEn)).toEqual(['Tatars']);
    expect(matrix.filter((r) => r.highDefMul < 0.75).map((r) => r.civEn)).toEqual(['Georgians']);
  });

  it('computes Franks scout march across 4 sizes and keeps relocate/hide losses independent', () => {
    const m1 = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Franks', 'Britons', arabiaModel('1v1'), CORE, trees);
    expect(m1.marchSeconds?.typical).toBeCloseTo(47.52, 1);
    expect(m1.relocLossGold).toBeCloseTo(44.64, 1);
    expect(m1.hideLossGold).toBeCloseTo(35.49, 1);

    const hide6 = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), miners: 6, hideSeconds: 30 }, '1v1', 'Franks', 'Britons', arabiaModel('1v1'), CORE, trees);
    expect(hide6.hideLossGold).toBeCloseTo(53.23, 1);

    const m2 = computeArabiaFeudal(createDefaultArabiaFeudalState(), '2v2', 'Franks', 'Britons', arabiaModel('2v2'), CORE, trees);
    const m3 = computeArabiaFeudal(createDefaultArabiaFeudalState(), '3v3', 'Franks', 'Britons', arabiaModel('3v3'), CORE, trees);
    const m4 = computeArabiaFeudal(createDefaultArabiaFeudalState(), '4v4', 'Franks', 'Britons', arabiaModel('4v4'), CORE, trees);
    expect(m2.marchSeconds?.typical).toBeCloseTo(53.15, 1);
    expect(m3.marchSeconds?.typical).toBeCloseTo(46.54, 1);
    expect(m4.marchSeconds?.typical).toBeCloseTo(40.99, 1);

    // Missing walkableCompanion on mainGoldToSecondaryGoldTiles pauses ONLY relocation loss
    const degraded = structuredClone(arabiaModel('1v1'));
    if (degraded.distances.mainGoldToSecondaryGoldTiles?.status === 'known') {
      delete (degraded.distances.mainGoldToSecondaryGoldTiles as { walkableCompanion?: unknown }).walkableCompanion;
    }
    const degRes = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Franks', 'Britons', degraded, CORE, trees);
    expect(degRes.marchSeconds?.typical).toBeCloseTo(47.52, 1);
    expect(degRes.hideLossGold).toBeGreaterThan(0);
    expect(degRes.relocLossGold).toBeNull();
    expect(degRes.relocMissingReason).toContain('样本不足');

    const matrix = buildArabiaFeudalMatrix56(CORE, trees);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => r.hasScout)).toHaveLength(50);
    expect(matrix.filter((r) => r.hasSpearman)).toHaveLength(56);

    // R1 P1-3: reject out-of-candidate raider IDs (13 fishing ship, 83 villager)
    for (const badId of [13, 83] as const) {
      const parsed = parseArabiaFeudalQuery(new URLSearchParams(`raider=${badId}`), CORE, trees, 'Franks');
      expect(parsed.invalidFields.some((f) => f.param === 'raider'), `parse ${badId}`).toBe(true);
      const comp = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), raiderId: badId }, '1v1', 'Franks', 'Britons', arabiaModel('1v1'), CORE, trees);
      expect(comp.raiderUsable, `compute ${badId}`).toBe(false);
      expect(comp.marchSeconds, `march ${badId}`).toBeNull();
    }

    // R1 P1-4: Malians zero-tech gold/min reflects +10% dropoff (19.52 vs generic 17.74)
    expect(matrix.find((r) => r.civEn === 'Malians')?.goldPerMin).toBeCloseTo(19.5175, 3);
    expect(matrix.find((r) => r.civEn === 'Britons')?.goldPerMin).toBeCloseTo(17.7432, 3);
  });

  it('R2 P2-1: all 56 civs default to a legal raider when raider param is omitted, while explicit raider=448 fails for scoutless civs', () => {
    expect(civs).toHaveLength(56);
    const scoutless: string[] = [];
    for (const c of civs) {
      const parsed = parseArabiaFeudalQuery(new URLSearchParams(''), CORE, trees, c.en);
      expect(parsed.invalidFields, `${c.en} omitted raider`).toEqual([]);
      const legalIds = availableArabiaRaiders(CORE, trees, c.en).map((u) => u.id);
      expect(legalIds, `${c.en} default raider legal`).toContain(parsed.state.raiderId);
      const comp = computeArabiaFeudal(parsed.state, '1v1', c.en, 'Britons', arabiaModel('1v1'), CORE, trees);
      expect(comp.raiderUsable, `${c.en} raiderUsable`).toBe(true);
      const defId = defaultArabiaRaiderForCiv(CORE, trees, c.en);
      expect(encodeArabiaFeudalQuery(parsed.state, defId).raider, `${c.en} omits default`).toBeUndefined();
      if (!legalIds.includes(448)) {
        scoutless.push(c.en);
        const explicitScout = parseArabiaFeudalQuery(new URLSearchParams('raider=448'), CORE, trees, c.en);
        expect(explicitScout.invalidFields.some((f) => f.param === 'raider'), `${c.en} explicit 448`).toBe(true);
      }
    }
    expect(scoutless).toContain('Mayans');
    expect(scoutless).toHaveLength(6);
    expect(parseArabiaFeudalQuery(new URLSearchParams(''), CORE, trees, 'Mayans').state.raiderId).toBe(4);
  });
});
