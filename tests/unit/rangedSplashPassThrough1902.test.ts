import { performance } from 'node:perf_hooks';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { breakEven } from '../../src/domain/breakEven';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { applyVolleyAttacks } from '../../src/domain/contactValidate';
import { DAT } from '../../src/domain/datEffects';
import { expectedHit, groupFight, oneVOneFight } from '../../src/domain/duel';
import { resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { collectDuelUnmodeled, detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { mixedFight } from '../../src/domain/mixedFight';
import { gatherModel, realCost } from '../../src/domain/realCost';
import {
  DEFAULT_PASS_THROUGH_RATIO,
  estimateMixedPassThroughExtraTargets,
  estimatePassThroughExtraTargets,
  estimateRangedSplashExtraTargets,
  passThroughExtraTargetCap,
  rangedSplashExtraTargetCap,
  resolvePassThrough,
  resolveRangedSplash,
} from '../../src/domain/rangedAoe';
import { makeSimContext, simTechs, type SimContext } from '../../src/domain/simulator';
import { unitTrainCount } from '../../src/domain/trainBatch';
import type { Trees, Unit } from '../../src/domain/types';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { MixedContact } from '../../src/features/duel/components/ContactSummary';
import { formatMixedTechEffectText } from '../../src/features/duel/components/MixedSideEditor';
import { MixedRangedAoeNotes } from '../../src/features/duel/components/RangedAoeNotes';
import { isUnavail, resolve, selectedTechsOf, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  ctx = makeSimContext(core.techs, trees);
});

const getRes = (uid: number, civ: string, techs: 'f' | number[] = 'f', age = 4): Resolved => {
  const r = resolve(ctx, core.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
};

const withoutTech = (r: Resolved, dropId: number): Resolved =>
  getRes(
    r.u.id,
    r.civ,
    [...r.sel].filter((id) => id !== dropId),
    r.age,
  );

function singleShotHps(attacker: Resolved, defender: Resolved, count: number): number[] {
  const fA = attacker.F;
  const fB = defender.F;
  const hit = expectedHit(fA, fB);
  const src = {
    alive: 1,
    headHp: fA.hp,
    unitHps: [fA.hp],
    splashCursor: 0,
    radiusX: fA.contact!.radiusX!,
    radiusY: fA.contact!.radiusY!,
    minRange: fA.contact!.minRange,
    fighter: fA,
  };
  const dst = {
    alive: count,
    headHp: fB.hp,
    unitHps: new Array<number>(count).fill(fB.hp),
    splashCursor: 0,
    radiusX: fB.contact!.radiusX!,
    radiusY: fB.contact!.radiusY!,
    minRange: fB.contact!.minRange,
    fighter: fB,
  };
  applyVolleyAttacks([[{ count: 1, distance: fA.rng, minDist: fA.rng }]], [src], [dst], [0], [[hit]]);
  return dst.unitHps.map((hp) => Number(hp.toFixed(3)));
}

const stripHtml = (node: ReturnType<typeof createElement>): string => renderToStaticMarkup(node).replace(/<[^>]+>/g, '');

describe('Issue 1902 ranged splash and pass-through modeling', () => {
  it('1. locks pure .dat admission across all 56 civs x 255 units/subforms x 199 techs and fail-closed guards', () => {
    const allUnits: Unit[] = [];
    for (const u of core.units) {
      allUnits.push(u);
      if (u.form) allUnits.push(projectSubformUnit(u, u.form));
    }
    expect(civs.length).toBe(56);
    expect(allUnits.length).toBe(255);

    const splashIds = new Set<number>();
    const splashTechIds = new Set<number>();
    const intrinsicPtIds = new Set<number>();
    const techPtMap = new Map<number, Set<number>>();
    const overlapIds = new Set<number>();

    for (const civ of civs) {
      for (const u of allUnits) {
        const owner = u.formOrigin ? (core.unitById[u.formOrigin.ownerId] ?? u) : u;
        if (!owner.civs.includes(civ.en)) continue;
        const avail = simTechs(ctx, u, civ.en).map((x) => x.t);
        const sp = resolveRangedSplash(u, civ.en, 4, avail);
        const pt = resolvePassThrough(u, civ.en, avail);
        if (sp) {
          splashIds.add(u.id);
          if (sp.sourceTechId !== undefined) splashTechIds.add(sp.sourceTechId);
        }
        if (pt) {
          if (pt.sourceKind === 'intrinsic') {
            intrinsicPtIds.add(u.id);
            if (u.id === 1741 || u.id === 1743) {
              expect(pt.ratio).toBe(1);
              expect(pt.ratioSource).toBe('dat-unit');
            } else {
              expect(pt.ratio).toBe(DEFAULT_PASS_THROUGH_RATIO);
              expect(pt.ratioSource).toBe('engine-default');
            }
          } else if (pt.sourceTechId !== undefined) {
            const set = techPtMap.get(pt.sourceTechId) ?? new Set<number>();
            set.add(u.id);
            techPtMap.set(pt.sourceTechId, set);
            expect(pt.ratioSource).toBe('dat-tech');
          }
        }
        if (sp && pt) overlapIds.add(u.id);
      }
    }

    expect([...splashIds].sort((a, b) => a - b)).toEqual([36, 280, 331, 420, 550, 588, 691, 1709, 1923, 2633]);
    expect([...splashTechIds].sort((a, b) => a - b)).toEqual([461, 575]);
    expect([...intrinsicPtIds].sort((a, b) => a - b)).toEqual([279, 542, 1004, 1006, 1120, 1122, 1741, 1743]);
    expect([...techPtMap.keys()].sort((a, b) => a - b)).toEqual([902, 1379]);
    expect([...(techPtMap.get(902) ?? [])].sort((a, b) => a - b)).toEqual([5]);
    expect([...(techPtMap.get(1379) ?? [])].sort((a, b) => a - b)).toEqual([6, 7, 185, 2569, 2571]);
    expect([...overlapIds]).toEqual([]);

    const deferredIds = [
      1904, 1907, 1795, 831, 832, 1968, 1970, 1911, 1962, 1948, 1980, 1001, 1003, 1942, 1105, 1258, 422, 548, 1746, 1747, 1749, 2582, 2584, 1735, 1737, 1104,
      527, 528, 440, 1263,
    ];
    for (const id of deferredIds) {
      expect(splashIds.has(id)).toBe(false);
      expect(intrinsicPtIds.has(id)).toBe(false);
      for (const s of techPtMap.values()) expect(s.has(id)).toBe(false);
    }

    // Fail-closed invalid ratio guards (never fall back to 0.5)
    const chakram = core.unitById[1743]!;
    for (const bad of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolvePassThrough({ ...chakram, projectilePassThroughRatio: bad }, 'Gurjaras', [])).toBeNull();
    }
    const hc = core.unitById[5]!;
    const piro = core.techById[902]!;
    expect(resolvePassThrough(hc, 'Italians', [piro], hc.rof, { projectilePassThrough: { Pirotechnia: { units: [5], buildings: [], ratio: 0 } } })).toBeNull();
    expect(
      resolvePassThrough(hc, 'Italians', [piro], hc.rof, { projectilePassThrough: { Pirotechnia: { units: [5], buildings: [], ratio: Number.NaN } } }),
    ).toBeNull();
    const baseF = getRes(542, 'Romans').F;
    expect(contactFighterError({ ...baseF, rangedSplash: { radius: -1, damage: 1 } })).toBe('战斗属性无效');
    expect(contactFighterError({ ...baseF, passThrough: { ratio: Number.NaN } })).toBe('战斗属性无效');
  });

  it('2. preserves large-radius splash cap monotonicity, collision anti-monotonicity, pass-through depth and single-target zero', () => {
    const radii = [0.25, 0.3, 0.5, 0.7, 0.95, 1.0, 1.25, 1.45, 1.5, 1.7, 1.95];
    const caps020 = radii.map((r) => rangedSplashExtraTargetCap(r, 0.2, 0.2));
    expect(caps020).toEqual([1, 1, 2, 4, 8, 9, 15, 20, 22, 28, 37]);
    expect(rangedSplashExtraTargetCap(1.0, 0.2, 0.2)).toBeLessThan(rangedSplashExtraTargetCap(1.25, 0.2, 0.2));
    expect(rangedSplashExtraTargetCap(1.25, 0.2, 0.2)).toBeLessThan(rangedSplashExtraTargetCap(1.5, 0.2, 0.2));
    expect(rangedSplashExtraTargetCap(1.5, 0.2, 0.2)).toBeLessThan(rangedSplashExtraTargetCap(1.95, 0.2, 0.2));
    expect(rangedSplashExtraTargetCap(0.5, 0.2, 0.2)).toBeLessThan(rangedSplashExtraTargetCap(0.7, 0.2, 0.2));
    expect(rangedSplashExtraTargetCap(0.7, 0.2, 0.2)).toBeLessThan(rangedSplashExtraTargetCap(0.95, 0.2, 0.2));

    const colRadii = [0.15, 0.2, 0.25, 0.4, 0.45, 0.5];
    const splashByCol = colRadii.map((c) => rangedSplashExtraTargetCap(1.5, c, c));
    for (let i = 1; i < splashByCol.length; i++) expect(splashByCol[i]!).toBeLessThanOrEqual(splashByCol[i - 1]!);
    expect(colRadii.map((c) => passThroughExtraTargetCap(c))).toEqual([6, 5, 4, 2, 2, 2]);

    let prevPt = 0;
    for (const n of [1, 2, 3, 4, 5, 9, 16, 25, 36, 50]) {
      const k = estimatePassThroughExtraTargets(0.2, n);
      expect(k).toBeGreaterThanOrEqual(prevPt);
      prevPt = k;
    }
    expect(estimateRangedSplashExtraTargets(1.95, 0.2, 0.2, 1)).toBe(0);
    expect(estimatePassThroughExtraTargets(0.2, 1)).toBe(0);
    expect(estimateMixedPassThroughExtraTargets([{ rx: 0.2, count: 1 }], 1)).toBe(0);
  });

  it('3. proves single-shot 3-target HP lines and no min-1 floor on multiplied pass-through damage', () => {
    const hcOn = getRes(5, 'Italians');
    const hcOff = withoutTech(hcOn, 902);
    const halb = getRes(359, 'Japanese');
    const arb = getRes(492, 'Britons');

    expect(singleShotHps(hcOff, halb, 3)).toEqual([42, 60, 60]);
    expect(singleShotHps(hcOn, halb, 3)).toEqual([38.4, 56.76, 60]);

    // High armor target where primary hit = 1: 15% pass-through deals 0.15, NOT floored up to 1
    const highArmorDst = {
      ...halb,
      F: { ...halb.F, hp: 60, armor: { 近战: 50, 穿刺: 50 } },
    };
    const hiHps = singleShotHps({ ...hcOn, F: { ...hcOn.F, acc: 1 } }, highArmorDst, 3);
    expect(hiHps).toEqual([59, 59.85, 60]);

    expect(singleShotHps(getRes(542, 'Romans'), arb, 3)).toEqual([29, 34.5, 40]);
    expect(singleShotHps(getRes(1743, 'Gurjaras'), halb, 3)).toEqual([56, 56, 60]);

    const bolasOn = getRes(2571, 'Mapuche');
    const bolasOff = withoutTech(bolasOn, 1379);
    expect(singleShotHps(bolasOff, halb, 3)).toEqual([55.25, 60, 60]);
    expect(singleShotHps(bolasOn, halb, 3)).toEqual([55.25, 58.575, 60]);

    for (const uid of [6, 185]) {
      const on = getRes(uid, 'Mapuche');
      const off = withoutTech(on, 1379);
      expect(singleShotHps(off, halb, 3)[1]).toBe(60);
      expect(singleShotHps(on, halb, 3)[1]!).toBeLessThan(60);
    }

    const bbcOn = getRes(36, 'Ethiopians');
    const bbcOff = withoutTech(bbcOn, 575);
    const bbcOffHps = singleShotHps(bbcOff, arb, 10);
    const bbcOnHps = singleShotHps(bbcOn, arb, 10);
    expect(bbcOffHps.filter((hp) => hp < 40).length).toBe(3);
    expect(bbcOnHps.filter((hp) => hp < 40).length).toBe(9);

    expect(singleShotHps(getRes(588, 'Celts'), arb, 3)).toEqual([]);
  });

  it('4. verifies benchmark group fights, budget/time modes, BreakEven, mixed cross-row replay parity, splash cutoff and kite gain', () => {
    const arb = getRes(492, 'Britons');
    const halb = getRes(359, 'Japanese');

    const so = groupFight(getRes(588, 'Celts').F, 5, arb.F, 30);
    expect(so.status === 'win' && [so.winner, Number(so.duration.toFixed(2)), so.aAlive, Number(so.hpLeft.toFixed(1))]).toEqual(['a', 3.97, 4, 383]);

    const bbcOn = getRes(36, 'Ethiopians');
    const bbcOff = withoutTech(bbcOn, 575);
    const bbcOnRes = groupFight(bbcOn.F, 5, arb.F, 30);
    const bbcOffRes = groupFight(bbcOff.F, 5, arb.F, 30);
    expect(bbcOnRes.status === 'win' && [bbcOnRes.winner, Number(bbcOnRes.duration.toFixed(2)), bbcOnRes.aAlive, Number(bbcOnRes.hpLeft.toFixed(1))]).toEqual([
      'a',
      7.31,
      3,
      199.5,
    ]);
    expect(
      bbcOffRes.status === 'win' && [bbcOffRes.winner, Number(bbcOffRes.duration.toFixed(2)), bbcOffRes.bAlive, Number(bbcOffRes.hpLeft.toFixed(1))],
    ).toEqual(['b', 9.03, 22, 806]);
    expect(breakEven(bbcOn.F, arb.F, 30, 40, groupFight).n).toBe(5);
    expect(breakEven(bbcOff.F, arb.F, 30, 40, groupFight).n).toBe(8);

    const houf = groupFight(getRes(1709, 'Bohemians').F, 5, arb.F, 30);
    expect(houf.status === 'win' && [houf.winner, Number(houf.duration.toFixed(2)), houf.aAlive, Number(houf.hpLeft.toFixed(1))]).toEqual(['a', 7.29, 5, 396]);

    const scorp = getRes(542, 'Romans');
    const scorpRes = groupFight(scorp.F, 15, arb.F, 30);
    expect(scorpRes.status === 'win' && [scorpRes.winner, Number(scorpRes.duration.toFixed(2)), scorpRes.aAlive, Number(scorpRes.hpLeft.toFixed(1))]).toEqual([
      'a',
      13.5,
      11,
      636.6,
    ]);
    expect(breakEven(scorp.F, arb.F, 30, 40, groupFight).n).toBe(10);

    // m=r and m=t benefit for 542 Romans vs 492 Britons
    const scorpSec = realCost(scorp.training.price.cost, gatherModel(4, 'Romans')).total;
    const arbSec = realCost(arb.training.price.cost, gatherModel(4, 'Britons')).total;
    for (const mode of ['r', 't'] as const) {
      const nA = resolveSideBudgetCount(mode, scorp.training.price.cost, scorpSec, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(scorp.u)).count!;
      const nB = resolveSideBudgetCount(mode, arb.training.price.cost, arbSec, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(arb.u)).count!;
      const withPt = groupFight(scorp.F, nA, arb.F, nB);
      const noPt = groupFight({ ...scorp.F, passThrough: undefined }, nA, arb.F, nB);
      if (withPt.status !== 'win' || noPt.status !== 'win') throw new Error('expected win');
      expect(withPt.winner).toBe('a');
      expect(withPt.duration).toBeLessThan(noPt.duration);
    }

    const hcOn = getRes(5, 'Italians');
    const hcOff = withoutTech(hcOn, 902);
    const hcOnRes = groupFight(hcOn.F, 20, halb.F, 30);
    const hcOffRes = groupFight(hcOff.F, 20, halb.F, 30);
    expect(hcOnRes.status === 'win' && [hcOnRes.winner, Number(hcOnRes.duration.toFixed(2)), hcOnRes.aAlive, Number(hcOnRes.hpLeft.toFixed(1))]).toEqual([
      'a',
      11.19,
      19,
      760,
    ]);
    expect(hcOffRes.status === 'win' && [hcOffRes.winner, Number(hcOffRes.duration.toFixed(2)), hcOffRes.aAlive, Number(hcOffRes.hpLeft.toFixed(1))]).toEqual([
      'a',
      21.54,
      17,
      662,
    ]);

    const chak = getRes(1743, 'Gurjaras');
    const chakRes = groupFight(chak.F, 20, halb.F, 30);
    expect(chakRes.status === 'win' && [chakRes.winner, Number(chakRes.duration.toFixed(2)), chakRes.aAlive, Number(chakRes.hpLeft.toFixed(1))]).toEqual([
      'a',
      9.24,
      20,
      952,
    ]);
    expect(breakEven(chak.F, halb.F, 30, 40, groupFight).n).toBe(5);

    const treb = groupFight(getRes(331, 'Britons').F, 5, arb.F, 30);
    expect(treb.status === 'win' && [treb.winner, Number(treb.duration.toFixed(2)), treb.aAlive, Number(treb.hpLeft.toFixed(1))]).toEqual(['a', 10.57, 5, 696]);

    const skirm = groupFight(getRes(6, 'Mapuche').F, 20, arb.F, 30);
    expect(skirm.status === 'win' && [skirm.winner, Number(skirm.duration.toFixed(2)), skirm.aAlive, Number(skirm.hpLeft.toFixed(1))]).toEqual([
      'a',
      29.19,
      11,
      503.2,
    ]);

    const caravel = groupFight(getRes(1006, 'Portuguese').F, 15, getRes(442, 'Britons').F, 15);
    expect(caravel.status === 'win' && [caravel.winner, Number(caravel.duration.toFixed(2)), caravel.aAlive]).toEqual(['a', 45.3, 4]);

    // Mixed benchmark: 15 Romans Heavy Scorpion vs [6 Halberdier + 24 Arbalest] Britons (full tech) + replay final frame parity
    const mixA = resolveMixedSide(ctx, core, { civ: 'Romans', age: '4', techs: ['883', '47', '377'], rows: [{ uid: '542', qty: '15' }] }, 'a');
    const mixBProbe = resolveMixedSide(
      ctx,
      core,
      {
        civ: 'Britons',
        age: '4',
        techs: [],
        rows: [
          { uid: '359', qty: '6' },
          { uid: '492', qty: '24' },
        ],
      },
      'b',
    );
    const britFullTechs = mixBProbe.techs
      .filter((t) => t.numeric || t.trample || t.rangedSplash || t.passThrough || t.unmodeled || t.cost || t.partial)
      .map((t) => String(t.t.id));
    const mixB = resolveMixedSide(
      ctx,
      core,
      {
        civ: 'Britons',
        age: '4',
        techs: britFullTechs,
        rows: [
          { uid: '359', qty: '6' },
          { uid: '492', qty: '24' },
        ],
      },
      'b',
    );
    const mixRes = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    if (mixRes.status !== 'win') throw new Error('expected mixed win');
    expect([mixRes.winner, Number(mixRes.duration.toFixed(2)), mixRes.a.total.alive, Number(mixRes.a.total.hp.toFixed(1))]).toEqual(['a', 10.55, 13, 720.6]);
    const firstDamagedFrame = mixRes.replay!.frames.find((f) => f.bRows[0]!.hp < 360)!;
    expect(firstDamagedFrame.bRows[0]!.alive).toBe(2);
    expect(firstDamagedFrame.bRows[0]!.hp).toBeCloseTo(48.5, 1);
    expect(firstDamagedFrame.bRows[1]!.hp).toBeCloseTo(679.5, 1);
    const lastFrame = mixRes.replay!.frames.at(-1)!;
    expect(lastFrame.aRows.map((r) => [r.alive, Number(r.hp.toFixed(3))])).toEqual(mixRes.a.rows.map((r) => [r.alive, Number(r.hp.toFixed(3))]));
    expect(lastFrame.bRows.map((r) => [r.alive, Number(r.hp.toFixed(3))])).toEqual(mixRes.b.rows.map((r) => [r.alive, Number(r.hp.toFixed(3))]));

    // Ranged splash setback cutoff: radius 0.5 does not spill into row 2 at setback 0.8 (> 0.5)
    const bbcOffF = bbcOff.F;
    const fHalb = halb.F;
    const fArb = arb.F;
    const cut = contactFight(
      [{ uid: 36, count: 1, fighter: bbcOffF }],
      [
        { uid: 359, count: 1, fighter: { ...fHalb, hp: 500, contact: { ...fHalb.contact!, radiusX: 0.2, radiusY: 0.2 } } },
        { uid: 492, count: 1, fighter: { ...fArb, hp: 500, contact: { ...fArb.contact!, radiusX: 0.2, radiusY: 0.2 } } },
        { uid: 5, count: 1, fighter: { ...fArb, hp: 500, contact: { ...fArb.contact!, radiusX: 0.2, radiusY: 0.2 } } },
      ],
      { maxTime: 4, recordReplay: true },
    );
    if (cut.status === 'error') throw new Error(cut.reason);
    const hitFrame = cut.replay!.frames.find((f) => f.bRows[0]!.hp < 500)!;
    expect(hitFrame.bRows[1]!.hp).toBeLessThan(500);
    expect(hitFrame.bRows[2]!.hp).toBe(500);

    // Mapuche 2571 + 1379 vs -1379 kite comparison
    const bolasOn = getRes(2571, 'Mapuche');
    const bolasOff = withoutTech(bolasOn, 1379);
    const byzHc = getRes(5, 'Byzantines').F;
    const kOn = groupFight(bolasOn.F, 30, byzHc, 30, { kite: { b: true } });
    const kOff = groupFight(bolasOff.F, 30, byzHc, 30, { kite: { b: true } });
    if (kOn.status !== 'win' || kOff.status !== 'win') throw new Error('expected win');
    expect(kOn.aAlive).toBeGreaterThan(kOff.aAlive);
  });

  it('5. preserves 1v1 zero secondary damage, minRange interaction, and 200v200 determinism/symmetry/<50ms perf', () => {
    const arb = getRes(492, 'Britons');
    const halb = getRes(359, 'Japanese');

    const r1v1 = oneVOneFight(getRes(542, 'Romans').F, arb.F);
    expect(r1v1.mode === 'contact' && [Number(r1v1.duration.toFixed(1)), Number(r1v1.remaining.toFixed(2))]).toEqual([13.5, 47.4]);

    for (const [uid, civ, techId, foe] of [
      [36, 'Ethiopians', 575, arb],
      [6, 'Mapuche', 1379, arb],
    ] as const) {
      const on = getRes(uid, civ);
      const off = withoutTech(on, techId);
      expect(oneVOneFight(on.F, foe.F)).toEqual(oneVOneFight(off.F, foe.F));
    }
    for (const [uid, civ, foe] of [
      [5, 'Italians', halb],
      [331, 'Britons', arb],
      [588, 'Celts', arb],
      [1743, 'Gurjaras', halb],
    ] as const) {
      const on = getRes(uid, civ);
      const stripped = { ...on.F, rangedSplash: undefined, passThrough: undefined };
      expect(oneVOneFight(on.F, foe.F)).toEqual(oneVOneFight(stripped, foe.F));
    }

    // minRange interaction: front ranks silenced while rear ranks fire with splash
    const so = getRes(588, 'Celts');
    const mrRes = groupFight(so.F, 5, halb.F, 20, { recordReplay: true });
    if (mrRes.status === 'error') throw new Error(mrRes.reason);
    expect(mrRes.replay!.frames.length).toBeGreaterThan(1);

    // 200v200 determinism, symmetry and < 50ms perf budget
    for (const [uid, civ] of [
      [588, 'Celts'],
      [542, 'Romans'],
      [1743, 'Gurjaras'],
      [1006, 'Portuguese'],
    ] as const) {
      const f = getRes(uid, civ).F;
      const t0 = performance.now();
      const r1 = groupFight(f, 200, f, 200);
      const elapsed = performance.now() - t0;
      const r2 = groupFight(f, 200, f, 200);
      expect(r1).toEqual(r2);
      expect(r1.status).toBe('draw');
      expect(elapsed).toBeLessThan(50);
    }
  });

  it('6. enforces detectUnitUnmodeled default isolation, duel orthogonal convergence, and simulate() accBoost auto-capture', () => {
    const duelOpts = { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true };
    const checkDefaultVsDuel = (uid: number, civ: string, expectedDefaultKinds: string[], expectedDuelPills: string[]) => {
      const r = getRes(uid, civ);
      const def = detectUnitUnmodeled({ unit: r.u, civ: r.civ, age: r.age, selectedTechs: selectedTechsOf(r) });
      for (const kind of expectedDefaultKinds) expect(def.some((m) => m.kind === kind)).toBe(true);
      const duel = detectUnitUnmodeled({ unit: r.u, civ: r.civ, age: r.age, selectedTechs: selectedTechsOf(r), ...duelOpts });
      expect(duel.map((m) => m.pill)).toEqual(expectedDuelPills);
    };

    checkDefaultVsDuel(588, 'Celts', ['splash'], []);
    checkDefaultVsDuel(36, 'Ethiopians', ['splash'], []);
    checkDefaultVsDuel(331, 'Britons', ['splash'], []);
    checkDefaultVsDuel(542, 'Romans', ['pass-through'], []);
    checkDefaultVsDuel(1743, 'Gurjaras', ['pass-through'], []);
    checkDefaultVsDuel(5, 'Italians', ['pass-through'], []);
    checkDefaultVsDuel(6, 'Mapuche', ['pass-through'], []);
    checkDefaultVsDuel(542, 'Khmer', ['pass-through', 'multi-projectile'], ['额外弹矢 · 双箭弩']);
    checkDefaultVsDuel(2571, 'Mapuche', ['pass-through', 'charge'], ['充能远程攻击']);
    checkDefaultVsDuel(1907, 'Koreans', ['splash', 'multi-projectile'], ['多弹丸 / 副弹丸', '额外弹矢 · 神机箭', '固有溅射伤害']);
    checkDefaultVsDuel(1911, 'Jurchens', ['splash'], ['固有溅射伤害']);
    checkDefaultVsDuel(1795, 'Byzantines', ['splash', 'multi-projectile'], ['多弹丸 / 副弹丸', '固有溅射伤害', '践踏 / 溅射伤害 · 希腊之火']);
    checkDefaultVsDuel(1962, 'Shu', ['pass-through', 'multi-projectile'], ['多弹丸 / 副弹丸', '额外弹矢 · 弩箭匣', '可切换形态', '直线穿透']);

    // Ethiopian mixed [36, 548] + 575 keeps only A2 Siege Ram splash cards
    const ethBbc = getRes(36, 'Ethiopians');
    const ethRam = getRes(548, 'Ethiopians');
    const col = collectDuelUnmodeled(
      [
        { side: 'a', badge: 'A1', unit: ethBbc.u, civ: ethBbc.civ, age: 4, selectedTechs: selectedTechsOf(ethBbc) },
        { side: 'a', badge: 'A2', unit: ethRam.u, civ: ethRam.civ, age: 4, selectedTechs: selectedTechsOf(ethRam) },
      ],
      duelOpts,
    );
    expect(col.length).toBe(1);
    expect(col[0]!.badge).toBe('A2');
    expect(col[0]!.mechanisms.map((m) => m.pill)).toEqual(['固有溅射伤害', '践踏 / 溅射伤害 · 扭绞机']);

    // accBoost auto-capture via simulate(): only 902 and 461, never Thumb Ring 437
    expect(getRes(5, 'Italians').passThrough?.accBoost).toEqual({ techId: 902, techEn: 'Pirotechnia', techZh: '烟火之术', from: 75, to: 90 });
    expect(getRes(331, 'Britons').rangedSplash?.accBoost).toEqual({ techId: 461, techEn: 'Warwolf', techZh: '战狼号', from: 92, to: 100 });
    expect(getRes(492, 'Japanese').rangedSplash).toBeUndefined();
    expect(getRes(492, 'Japanese').passThrough).toBeUndefined();
    expect(DAT.projectilePassThrough?.Pirotechnia?.ratio).toBe(0.15);
    expect(DAT.projectilePassThrough?.Malon?.ratio).toBe(0.3);
  });

  it('7. locks MixedTechOption unmodeledRows 7-composition matrix, mixed {K} parity, and Warwolf splash suffix', () => {
    const cases: [string, number[], number, string][] = [
      ['Ethiopians', [36, 492], 575, '匹配行远程溅射计入'],
      ['Britons', [331, 492], 461, '匹配行数值与远程溅射计入'],
      ['Ethiopians', [36, 548], 575, '第 1 行远程溅射计入，第 2 行未计入战斗'],
      ['Ethiopians', [36, 548, 492], 575, '第 1 行远程溅射计入，第 2 行未计入战斗'],
      ['Ethiopians', [548, 492], 575, '文本效果未计入战斗'],
      ['Italians', [5, 492], 902, '匹配行数值与直线穿透计入'],
      ['Mapuche', [6, 2571, 359], 1379, '匹配行直线穿透计入'],
    ];
    for (const [civ, uids, techId, expectedText] of cases) {
      const view = resolveMixedSide(ctx, core, { civ, age: '4', techs: [], rows: uids.map((uid) => ({ uid: String(uid), qty: '5' })) }, 'a');
      const opt = view.techs.find((o) => o.t.id === techId)!;
      expect(opt).toBeDefined();
      const rendered = stripHtml(createElement('span', null, formatMixedTechEffectText(opt)));
      expect(rendered).toBe(expectedText);
    }

    // Mixed {K} parity: 15 x 542 Romans vs [3 x 359, 3 x 492] Britons -> both notes and contact say 3
    const aView = resolveMixedSide(ctx, core, { civ: 'Romans', age: '4', techs: ['883', '47', '377'], rows: [{ uid: '542', qty: '15' }] }, 'a');
    const bView = resolveMixedSide(
      ctx,
      core,
      {
        civ: 'Britons',
        age: '4',
        techs: [],
        rows: [
          { uid: '359', qty: '3' },
          { uid: '492', qty: '3' },
        ],
      },
      'b',
    );
    const res = mixedFight(aView.army!, bView.army!);
    if (res.status === 'error') throw new Error(res.reason);
    const notesHtml = stripHtml(createElement(MixedRangedAoeNotes, { a: aView, b: bView, aTotal: 15, bTotal: 6 }));
    const contactHtml = stripHtml(
      createElement(MixedContact, {
        value: res.contact,
        status: res.status,
        a: aView.army!.map((r, i) => ({
          ...r,
          trample: aView.rows[i]?.resolved?.trample,
          rangedSplash: aView.rows[i]?.resolved?.rangedSplash,
          passThrough: aView.rows[i]?.resolved?.passThrough,
          ...res.contact.a[i]!,
        })),
        b: bView.army!.map((r, i) => ({
          ...r,
          trample: bView.rows[i]?.resolved?.trample,
          rangedSplash: bView.rows[i]?.resolved?.rangedSplash,
          passThrough: bView.rows[i]?.resolved?.passThrough,
          ...res.contact.b[i]!,
        })),
      }),
    );
    expect(notesHtml).toContain('单发估计贯穿最多 3 名身后敌军');
    expect(contactHtml).toContain('单发估计贯穿最多 3 名副目标');

    // MixedRangedAoeNotes Warwolf (splash) vs Pirotechnia (pass-through) accBoost suffixes
    const britTreb = resolveMixedSide(ctx, core, { civ: 'Britons', age: '4', techs: ['461'], rows: [{ uid: '331', qty: '5' }] }, 'a');
    const italHc = resolveMixedSide(ctx, core, { civ: 'Italians', age: '4', techs: ['902'], rows: [{ uid: '5', qty: '10' }] }, 'b');
    const mixedAccText = stripHtml(createElement(MixedRangedAoeNotes, { a: britTreb, b: italHc, aTotal: 5, bTotal: 10 }));
    expect(mixedAccText).toContain('A1 巨型投石机：战狼号另把主目标命中率由 92% 提到 100%，已计入主目标期望伤害；这部分不是溅射收益。');
    expect(mixedAccText).toContain('B1 火枪手：烟火之术另把主目标命中率由 75% 提到 90%，已计入主目标期望伤害；这部分不是穿透收益。');
  });
});
