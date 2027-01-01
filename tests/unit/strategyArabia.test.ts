/** 阿拉伯半岛双专题（高地控坡 + 开放快攻转金）纯单方 DE 188329 实算单测（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import rawMapModels from '../../data/game/mapModels.json';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { makeSimContext } from '../../src/domain/simulator';
import {
  buildArabiaHillMatrix56,
  buildArabiaHillRowEvidence,
  checkChineseNeutralTarget,
  computeArabiaHill,
  createDefaultArabiaHillState,
  parseArabiaHillQuery,
  patchArabiaHillShared,
} from '../../src/domain/strategyArabiaHill';
import { resolveColdTopicDefaultExtra } from '../../src/features/strategy/strategyPageHelpers';
import {
  availableArabiaRaiders,
  buildArabiaFeudalMatrix56,
  buildArabiaFeudalRowEvidence,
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

describe('Arabia hill-control & feudal-pressure pure single-civ engines (issue 2666)', () => {
  it('computes Tatars/Georgians/Ethiopians/Knights vs neutral Chinese target across elevation positions', () => {
    // Tatars Castle Crossbow (24, full tech)
    const tat = computeArabiaHill(createDefaultArabiaHillState(), 'Tatars', 3, CORE, trees);
    expect(tat.ok).toBe(true);
    expect(tat.targetCheck.neutral).toBe(true);
    const [tatHigh, tatFlat, tatLow] = tat.scenarios!;
    expect(tatHigh).toMatchObject({ kAB: 1.5, kBA: 0.75, dmgAB: 7.5, dmgBA: 3.75, htkAB: 5, htkBA: 10, winner: 'a', hpLeftA: 16.25 });
    expect(tatFlat).toMatchObject({ kAB: 1, kBA: 1, simStatus: 'draw' });
    expect(tatLow).toMatchObject({ kAB: 0.75, kBA: 1.25, winner: 'b', hpLeftB: 12.5 });

    // Georgians Castle Crossbow: ONLY high defense reduces damage (0.60x); low defense is still 1.25x
    const geo = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'full' }, 'Georgians', 3, CORE, trees);
    expect(geo.isGeorgians).toBe(true);
    const [geoHigh, geoFlat, geoLow] = geo.scenarios!;
    expect(geoHigh).toMatchObject({ kAB: 1.25, kBA: 0.6, dmgAB: 6.25, dmgBA: 3, htkAB: 6, htkBA: 12, winner: 'a', hpLeftA: 11 });
    expect(geoFlat).toMatchObject({ winner: 'b', hpLeftB: 10 });
    expect(geoLow).toMatchObject({ kAB: 0.75, kBA: 1.25, dmgAB: 3.75, dmgBA: 6.25, htkAB: 10, htkBA: 6, winner: 'b', hpLeftB: 20 });

    const geoNone = computeArabiaHill({ unitId: 24, hillPos: 'high', techTier: 'none' }, 'Georgians', 3, CORE, trees);
    expect(geoNone.scenarios![0].hpLeftA).toBe(17);

    // Ethiopians Castle Crossbow: wins flat via +18% RoF, loses uphill to Chinese
    const eth = computeArabiaHill({ unitId: 24, hillPos: 'low', techTier: 'full' }, 'Ethiopians', 3, CORE, trees);
    expect(eth.scenarios![1]).toMatchObject({ winner: 'a', hpLeftA: 5 });
    expect(eth.scenarios![2]).toMatchObject({ winner: 'b', hpLeftB: 8.75 });

    // Georgians Castle Knight (38, full tech): high wins 12/25 with 62.4 HP left
    const geoKt = computeArabiaHill({ unitId: 38, hillPos: 'high', techTier: 'full' }, 'Georgians', 3, CORE, trees);
    expect(geoKt.scenarios![0]).toMatchObject({ dmgAB: 10, dmgBA: 4.8, htkAB: 12, htkBA: 25, winner: 'a', hpLeftA: 62.4 });
    expect(geoKt.scenarios![2].hpLeftB).toBe(48);

    // Tatars Castle Knight (38, full tech): high wins 10/20 with 60 HP left
    const tatKt = computeArabiaHill({ unitId: 38, hillPos: 'high', techTier: 'full' }, 'Tatars', 3, CORE, trees);
    expect(tatKt.scenarios![0]).toMatchObject({ dmgAB: 12, dmgBA: 6, htkAB: 10, htkBA: 20, winner: 'a', hpLeftA: 60 });
  });

  it('approves all 28 Chinese neutral combos and blocks Fire Lancer, Imp Scorpion, Chu Ko Nu, and retired params', () => {
    const simCtx = makeSimContext(CORE.techs, trees);
    const approved: Record<2 | 3 | 4, readonly number[]> = {
      2: [4, 7, 448, 93, 75, 74],
      3: [4, 24, 7, 6, 39, 448, 546, 38, 93, 358],
      4: [4, 24, 492, 7, 6, 448, 546, 38, 283, 93, 358, 359],
    };
    let total = 0;
    for (const age of [2, 3, 4] as const) {
      for (const uid of approved[age]) {
        const chk = checkChineseNeutralTarget(CORE, trees, simCtx, uid, age, 'full');
        expect(chk.neutral, `age=${age} u=${uid}`).toBe(true);
        total += 1;
      }
    }
    expect(total).toBe(28);

    // Blocked non-neutral combos
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 1901, 3, 'full').neutral).toBe(false); // Fire Lancer passive speed 983
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 279, 4, 'full').neutral).toBe(false); // Scorpion Rocketry tech 52
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 542, 4, 'full').neutral).toBe(false); // Heavy Scorpion Rocketry tech 52
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 73, 3, 'full').neutral).toBe(false); // Chu Ko Nu unique
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 559, 4, 'full').neutral).toBe(false); // Elite Chu Ko Nu unique
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 75, 3, 'full').neutral).toBe(false); // missing Gambesons 875
    expect(checkChineseNeutralTarget(CORE, trees, simCtx, 39, 4, 'full').neutral).toBe(false); // missing Parthian Tactics 436

    // Retired ou & legacy hi=self|opp fail-closed
    const badOu = parseArabiaHillQuery(new URLSearchParams('ou=24'), CORE, trees, 'Tatars', 3);
    expect(badOu.invalidFields.find((f) => f.param === 'ou')?.reason).toBe('高地控坡已停用对手单位参数，请恢复默认条件。');
    for (const oldHi of ['self', 'opp']) {
      const badHi = parseArabiaHillQuery(new URLSearchParams(`hi=${oldHi}`), CORE, trees, 'Tatars', 3);
      expect(badHi.invalidFields.find((f) => f.param === 'hi')?.reason).toBe('站位已更新，请选择己方居高、平地基准或己方坡下。');
    }
    // External direct cold open without u at age 2 MUST stay fail-closed
    const coldFeudal = parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, 'Tatars', 2);
    expect(coldFeudal.invalidFields.some((f) => f.param === 'u')).toBe(true);

    // 56/56 matrix & real derived evidence
    const matrix = buildArabiaHillMatrix56(CORE, trees, 3);
    expect(matrix).toHaveLength(56);
    expect(matrix.every((r) => buildArabiaHillRowEvidence(r).dataBasis.length > 10)).toBe(true);
    expect(matrix.filter((r) => r.highDmgMul > 1.25).map((r) => r.civEn)).toEqual(['Tatars']);
    expect(matrix.filter((r) => r.highDefMul < 0.75).map((r) => r.civEn)).toEqual(['Georgians']);

    // R1 P1-1: unknown / cross-topic keys rejected once; opp left to dedicated single alert
    const badHill = parseArabiaHillQuery(new URLSearchParams('age=2&u=4&miners=999&bogus=1&bogus=2&opp=Britons'), CORE, trees, 'Tatars', 2);
    expect(badHill.invalidFields.filter((f) => f.param === 'miners')).toHaveLength(1);
    expect(badHill.invalidFields.filter((f) => f.param === 'bogus')).toHaveLength(1);
    expect(badHill.invalidFields[0]!.reason).toContain('不适用于本专题');
    expect(badHill.invalidFields.some((f) => f.param === 'opp')).toBe(false);

    // R1 P1-2: unverified target scenarios expose exact position multipliers (flat=1.00, low=0.75/1.25)
    const geoMilitiaLow = computeArabiaHill({ unitId: 74, hillPos: 'low', techTier: 'full' }, 'Georgians', 3, CORE, trees);
    expect(geoMilitiaLow.targetCheck.neutral).toBe(false);
    expect(geoMilitiaLow.activeScenario).toMatchObject({ kAB: 0.75, kBA: 1.25 });
    const chiCknFlat = computeArabiaHill({ unitId: 73, hillPos: 'flat', techTier: 'full' }, 'Chinese', 3, CORE, trees);
    expect(chiCknFlat.targetCheck.neutral).toBe(false);
    expect(chiCknFlat.activeScenario).toMatchObject({ kAB: 1, kBA: 1 });

    // R1 P2-2: non-attackable / static-only units disable 2D duel & random accuracy notice
    for (const uid of [125, 13, 128, 1105, 440, 527]) {
      const civEn = uid === 527 ? 'Britons' : 'Chinese';
      const nonDuel = computeArabiaHill({ unitId: uid, hillPos: 'high', techTier: 'full' }, civEn, 3, CORE, trees);
      expect(nonDuel.canRun2dDuel, `u=${uid}`).toBe(false);
      expect(nonDuel.hasRandomAccuracy, `u=${uid}`).toBe(false);
    }
  });

  it('computes single-civ feudal pressure, free eco techs, Celts/Berbers speed, and retires Militia 74', () => {
    const m1 = arabiaModel('1v1');
    const fr = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Franks', m1, CORE, trees);
    expect(fr.marchSeconds?.typical).toBeCloseTo(47.52, 1);
    expect(fr.relocLossGold).toBeCloseTo(44.64, 1);
    expect(fr.hideLossGold).toBeCloseTo(35.49, 1);
    expect(fr.breakEvenSec).toBeCloseTo(fr.relocSeconds!.typical, 6);

    // Celts Feudal infantry +10%
    const celtMaA = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), raiderId: 75 }, '1v1', 'Celts', m1, CORE, trees);
    expect(celtMaA.marchSeconds?.typical).toBeCloseTo(69.75, 1);
    const celtSp = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), raiderId: 93 }, '1v1', 'Celts', m1, CORE, trees);
    expect(celtSp.marchSeconds?.typical).toBeCloseTo(66.96, 1);

    // Cumans Scout 45.26s
    const cum = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Cumans', m1, CORE, trees);
    expect(cum.marchSeconds?.typical).toBeCloseTo(45.26, 1);

    // Berbers vil speed 0.88 -> 34.31s, 41.42G loss
    const ber = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Berbers', m1, CORE, trees);
    expect(ber.selfVillagerSpeed).toBeCloseTo(0.88, 2);
    expect(ber.relocSeconds?.typical).toBeCloseTo(34.31, 1);
    expect(ber.relocLossGold).toBeCloseTo(41.42, 1);

    // Bohemians free Gold Mining 55: gm=0 and gm=1 yield identical 19.74769G/m
    const boh0 = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), goldMining: false }, '1v1', 'Bohemians', m1, CORE, trees);
    const boh1 = computeArabiaFeudal({ ...createDefaultArabiaFeudalState(), goldMining: true }, '1v1', 'Bohemians', m1, CORE, trees);
    expect(boh0.freeGoldMining).toBe(true);
    expect(boh0.selfGoldRatePerMin).toBeCloseTo(19.74769, 4);
    expect(boh1.selfGoldRatePerMin).toBeCloseTo(boh0.selfGoldRatePerMin, 8);

    // Vikings free Wheelbarrow 213: 18.94G/m, 0.88 speed, 34.31s, 43.31G loss
    const vik = computeArabiaFeudal(createDefaultArabiaFeudalState(), '1v1', 'Vikings', m1, CORE, trees);
    expect(vik.freeWheelbarrow).toBe(true);
    expect(vik.selfGoldRatePerMin).toBeCloseTo(18.93548, 4);
    expect(vik.relocSeconds?.typical).toBeCloseTo(34.31, 1);
    expect(vik.relocLossGold).toBeCloseTo(43.31, 1);

    // Retired Militia 74 rejected
    expect(parseArabiaFeudalQuery(new URLSearchParams('raider=74'), CORE, trees, 'Franks').invalidFields.some((f) => f.param === 'raider')).toBe(true);

    // All 56 civs default to legal raider; 6 American civs use 751 (Aztecs/Mayans) or 2550 (4)
    expect(civs).toHaveLength(56);
    for (const c of civs) {
      const p = parseArabiaFeudalQuery(new URLSearchParams(''), CORE, trees, c.en);
      expect(p.invalidFields, c.en).toEqual([]);
      expect(availableArabiaRaiders(CORE, trees, c.en).map((u) => u.id)).toContain(p.state.raiderId);
      const defId = defaultArabiaRaiderForCiv(CORE, trees, c.en);
      expect(encodeArabiaFeudalQuery(p.state, defId).raider).toBeUndefined();
    }
    expect(defaultArabiaRaiderForCiv(CORE, trees, 'Aztecs')).toBe(751);
    expect(defaultArabiaRaiderForCiv(CORE, trees, 'Mayans')).toBe(751);
    expect(defaultArabiaRaiderForCiv(CORE, trees, 'Incas')).toBe(2550);

    // R1 P1-1: unknown key rejected on feudal-pressure
    const badFeudal = parseArabiaFeudalQuery(new URLSearchParams('bogus=1&u=24'), CORE, trees, 'Franks');
    expect(badFeudal.invalidFields.map((f) => f.param)).toEqual(['bogus', 'u']);

    // 56/56 matrix & real evidence (R1 P1-3 fixed 1v1 baseline for Armenians)
    const matrix = buildArabiaFeudalMatrix56(CORE, trees, m1);
    expect(matrix).toHaveLength(56);
    expect(matrix.every((r) => buildArabiaFeudalRowEvidence(r).dataBasis.length > 10)).toBe(true);
    const arm = matrix.find((r) => r.civEn === 'Armenians')!;
    expect(arm.marchP50Sec).toBeCloseTo(47.52, 2);
    expect(buildArabiaFeudalRowEvidence(arm).dataBasis).toContain('单挑中位接敌 47.52 秒');
  });

  it('56 国城堡/帝王省略 u 零红框回落、age=2 与显式 u=24 fail-closed 及 B1/B4', () => {
    for (const c of civs) {
      for (const age of [3, 4] as const) {
        const parsed = parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, c.en, age);
        expect(parsed.invalidFields, `${c.en}@${age}`).toEqual([]);
        const comp = computeArabiaHill(parsed.state, c.en, age, CORE, trees);
        expect(comp.ok, `${c.en}@${age} comp`).toBe(true);
        if (c.en === 'Spanish' || c.en === 'Bulgarians') {
          expect(parsed.state.unitId, `${c.en}@${age}`).toBe(4);
          expect(comp.targetCheck.neutral, `${c.en}@${age} neutral`).toBe(true);
        }
      }
      // 封建冷开无 u 对全部 56 国保持 fail-closed
      const feudalCold = parseArabiaHillQuery(new URLSearchParams(''), CORE, trees, c.en, 2);
      expect(feudalCold.invalidFields.some((f) => f.param === 'u'), `${c.en}@2`).toBe(true);
    }

    // 显式 ?u=24 对无弩手文明保持 fail-closed
    for (const civEn of ['Spanish', 'Bulgarians'] as const) {
      for (const age of [3, 4] as const) {
        const exp = parseArabiaHillQuery(new URLSearchParams('u=24'), CORE, trees, civEn, age);
        expect(exp.invalidFields.some((f) => f.param === 'u'), `${civEn}@${age} explicit u=24`).toBe(true);
      }
      // B1: 无 u 从城堡切封建自动写 u=4，切回鞑靼保持省略 u 并解析为 24
      const toFeudal = patchArabiaHillShared(new URLSearchParams('civ=' + civEn + '&age=3'), { age: 2 }, civEn, 3, CORE, trees);
      expect(toFeudal.nextSp.get('age')).toBe('2');
      expect(toFeudal.nextSp.get('u')).toBe('4');
      expect(parseArabiaHillQuery(toFeudal.nextSp, CORE, trees, civEn, 2).invalidFields).toEqual([]);

      const toTatars = patchArabiaHillShared(new URLSearchParams('civ=' + civEn + '&age=3'), { civ: 'Tatars' }, civEn, 3, CORE, trees);
      expect(toTatars.nextSp.has('u')).toBe(false);
      expect(parseArabiaHillQuery(toTatars.nextSp, CORE, trees, 'Tatars', 3).state.unitId).toBe(24);

      // B4: 跨专题默认切入落到 u=4（步弓手）
      expect(resolveColdTopicDefaultExtra('arabia', 'hill-control', civEn, 3, CORE, trees).extra.u).toBe('4');
      expect(resolveColdTopicDefaultExtra('arabia', 'hill-control', civEn, 4, CORE, trees).extra.u).toBe('4');
    }
  });
});
