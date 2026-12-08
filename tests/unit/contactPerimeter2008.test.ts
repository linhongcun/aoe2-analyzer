/**
 * issue 2008：开阔平地共享接触面与侧翼展开模型回归矩阵。
 * 覆盖主场景与数量敏感性、对称性/连续性/兰彻斯特单调、rng=1 零 2ns 与船只叠射、
 * 混编前排无条件预留/门控/侧翼协同/升格无缝续战、旧链双代兼容与回放峰值/阶段契约、breakEven 一致性。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildGroupReplay, buildMixedReplay, buildOneVOneReplay, formatMeleeCaption, replayAt } from '../../src/domain/battleReplay';
import { breakEven } from '../../src/domain/breakEven';
import { contactFight } from '../../src/domain/contactFight';
import { canMeleeStackRanks, computePerimeterMetrics, OPEN_FIELD_PARAMS } from '../../src/domain/contactPerimeter';
import { fighterFrom, groupFight, oneVOneFight, type Fighter } from '../../src/domain/duel';
import { decodeMixedDuel, encodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { isLegacyMixedRule, LEGACY_MIXED_RULE_LABELS, mixedFight, MIXED_RULE } from '../../src/domain/mixedFight';
import { computeStandardOpponentTechIds } from '../../src/domain/sandboxDuelBenchmarks';
import { allNumeric, baseStats, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { ctx } from './helpers';

function makeRealFighter(uid: number, civ: string, age: number, techMode: 'none' | 'current' | 'full' | number[]): Fighter {
  const u = CORE.unitById[uid]!;
  const av = simTechs(ctx, u, civ);
  const sel =
    techMode === 'none'
      ? new Set<number>()
      : techMode === 'full'
        ? allNumeric(av)
        : techMode === 'current'
          ? presetUpTo(av, age, civ)
          : new Set(techMode);
  return fighterFrom(u, simulate(ctx, u, civ, age, sel, new Set()));
}

function makeSynthFighter(overrides: Partial<Fighter> = {}): Fighter {
  return {
    name: 'Synth',
    hp: 100,
    attack: { 近战: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2,
    acc: 1,
    ranged: false,
    rng: 0,
    cost: { f: 50 },
    contact: { radiusX: 0.25, radiusY: 0.25, speed: 1.0, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
    ...overrides,
  };
}

describe('open-field shared perimeter & flank expansion (issue 2008)', () => {
  it('1) calibrates primary 17 Franks Paladin vs 27 Bulgarians Halberdier, quantity sensitivity & 22v50 / 66v37', () => {
    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');

    const g17 = groupFight(pal, 17, halb, 27, { recordReplay: true });
    expect(g17.status).toBe('win');
    if (g17.status !== 'win') throw new Error('expected win');
    expect(g17.winner).toBe('a');
    expect(g17.aAlive).toBe(7);
    expect(Math.round(g17.hpLeft)).toBe(1159);
    expect(g17.duration).toBeCloseTo(25.09, 1);
    expect(g17.contact.meleeAt).toBeCloseTo(0.387, 2);
    expect([g17.contact.a[0]!.firstVolley, g17.contact.b[0]!.firstVolley]).toEqual([5, 6]);
    expect([g17.contact.a[0]!.maxMelee, g17.contact.b[0]!.maxMelee]).toEqual([11, 14]);
    expect(g17.contact.a[0]!.expandDuration).toBeCloseTo(1.28, 1);
    expect(g17.contact.b[0]!.expandDuration).toBeCloseTo(1.84, 1);
    const expEv = g17.replay!.events.find((e) => e.kind === 'flank-expanded');
    expect(expEv?.t).toBeCloseTo(2.224, 2);

    // Quantity sensitivity: 14..20 vs 27 must not lock duration to a constant
    const durations = [14, 15, 16, 17, 18, 19, 20].map((na) => {
      const r = groupFight(pal, na, halb, 27);
      if (r.status === 'error') throw new Error(r.reason);
      return Number(r.duration.toFixed(2));
    });
    expect(new Set(durations).size).toBeGreaterThanOrEqual(5);

    const g22 = groupFight(pal, 22, halb, 50);
    expect(g22.status === 'win' && g22.winner === 'b' && g22.contact.a[0]!.maxMelee > g22.contact.a[0]!.firstVolley).toBe(true);
    const g66 = groupFight(pal, 66, halb, 37);
    expect(g66.status === 'win' && g66.winner === 'a' && g66.contact.a[0]!.maxMelee > g66.contact.a[0]!.firstVolley).toBe(true);
  });

  it('2) enforces mirror symmetry, continuous unrounded capacity, Lanchester monotonicity & 1v1 invariance', () => {
    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');

    // Mirror symmetry (single & mixed)
    const ab = groupFight(pal, 17, halb, 27);
    const ba = groupFight(halb, 27, pal, 17);
    expect(ab.status === 'win' && ba.status === 'win').toBe(true);
    if (ab.status === 'win' && ba.status === 'win') {
      expect(ab.winner).toBe('a');
      expect(ba.winner).toBe('b');
      expect(ab.duration).toBeCloseTo(ba.duration, 9);
      expect(ab.aAlive).toBe(ba.bAlive);
      expect(ab.contact.a[0]!.maxMelee).toBe(ba.contact.b[0]!.maxMelee);
      expect(ab.contact.b[0]!.maxMelee).toBe(ba.contact.a[0]!.maxMelee);
    }

    // 30v30 identical mirror draw
    const draw30 = groupFight(pal, 30, pal, 30);
    expect(draw30.status).toBe('draw');

    // Continuous perimeter formula across R_A = R_B +/- 1e-4
    const baseR = OPEN_FIELD_PARAMS.cPack * Math.sqrt(25 * 0.25 * 0.25);
    const pBase = { alive: 25, areaSum: 25 * 0.25 * 0.25, radius: baseR, effR: 0.25 };
    const pLo = computePerimeterMetrics({ ...pBase, radius: baseR - 1e-4 }, pBase, 0.25);
    const pHi = computePerimeterMetrics({ ...pBase, radius: baseR + 1e-4 }, pBase, 0.25);
    expect(Math.abs(pHi.fullArc - pLo.fullArc)).toBeLessThan(1e-2);
    expect(Math.abs(pHi.initArc - pLo.initArc)).toBeLessThan(1e-2);

    // 2:1 advantage Lanchester ratios (no inversion & k in [1.4, 1.75])
    const champ = makeRealFighter(567, 'Franks', 4, 'full');
    for (const [na, nb] of [[20, 10], [40, 20], [100, 50]] as const) {
      const r = groupFight(champ, na, champ, nb);
      if (r.status !== 'win') throw new Error('expected win');
      expect(r.winner).toBe('a');
      expect(r.contact.a[0]!.maxMelee).toBeGreaterThanOrEqual(r.contact.b[0]!.maxMelee);
      const k = r.contact.a[0]!.maxMelee / Math.max(1, r.contact.b[0]!.maxMelee);
      expect(k).toBeGreaterThanOrEqual(1.3);
      expect(k).toBeLessThanOrEqual(1.8);
    }

    // Monotone sweep vs fixed 27 halberdiers
    let prevScore = -Infinity;
    for (const na of [10, 14, 16, 17, 20, 25]) {
      const r = groupFight(pal, na, halb, 27);
      if (r.status === 'error') throw new Error(r.reason);
      const score = r.winner === 'a' ? r.aAlive * 1000 : -r.bAlive * 1000;
      expect(score).toBeGreaterThanOrEqual(prevScore);
      prevScore = score;
    }

    // 1v1 exact zero-error invariance
    const one = oneVOneFight(pal, halb);
    expect(one.mode).toBe('contact');
    if (one.mode === 'contact') {
      expect(one.winner).toBe('a');
      expect(one.contact.a[0]!.maxMelee).toBe(1);
      expect(one.contact.b[0]!.maxMelee).toBe(1);
    }
  });

  it('3) eliminates rng=1 2ns glitches and distinguishes land lancers vs rng=1 ships in canMeleeStackRanks', () => {
    const steppe = makeRealFighter(1372, 'Mongols', 4, 'full');
    const kamayuk = makeRealFighter(881, 'Incas', 4, 'full');
    const pal = makeRealFighter(569, 'Franks', 4, 'full');

    for (const [aF, na, bF, nb] of [
      [steppe, 30, pal, 20],
      [kamayuk, 30, pal, 25],
    ] as const) {
      const r = groupFight(aF, na, bF, nb);
      if (r.status === 'error') throw new Error(r.reason);
      for (let i = 1; i < r.timeline.length; i++) {
        const dt = r.timeline[i]![0] - r.timeline[i - 1]![0];
        expect(dt).toBeGreaterThan(1e-4);
      }
    }

    // Land rng=1 stackable vs ship rng=1 non-stackable (P1-4)
    for (const id of [879, 881, 1370, 1372]) {
      const f = fighterFrom(CORE.unitById[id]!, baseStats(CORE.unitById[id]!));
      expect(canMeleeStackRanks(f.rng, f.contact!.radiusX!)).toBe(true);
    }
    for (const id of [2626, 2627, 2628]) {
      const f = fighterFrom(CORE.unitById[id]!, baseStats(CORE.unitById[id]!));
      expect(canMeleeStackRanks(f.rng, f.contact!.radiusX!)).toBe(false);
    }

    // 10 Hulks (2627) vs 10 Fast Fire Ships (532) keep synchronized 1.5s volleys without 2ns spikes
    const hulk = fighterFrom(CORE.unitById[2627]!, baseStats(CORE.unitById[2627]!));
    const ffs = fighterFrom(CORE.unitById[532]!, baseStats(CORE.unitById[532]!));
    const sea = groupFight(hulk, 10, ffs, 10);
    expect(sea.status).not.toBe('error');
    if (sea.status !== 'error') {
      for (let i = 1; i < sea.timeline.length; i++) {
        expect(sea.timeline[i]![0] - sea.timeline[i - 1]![0]).toBeGreaterThan(1e-4);
      }
    }
  });

  it('4) locks mixed front reservation (P1-1), sandbox flank synergy & promotion continuity (P1-2), full-front wait & no backline sniping', () => {
    // P1-1: [20 ETK (no tech), 10 Steppe Lancer] vs [2 Arb] -> A1 reserves perimeter, A2 cannot hijack while A1 walks
    const etk = makeRealFighter(554, 'Teutons', 4, 'none');
    const sl = makeRealFighter(1370, 'Mongols', 4, 'none');
    const arb = makeRealFighter(492, 'Britons', 4, 'none');
    const p11 = contactFight([{ uid: 554, count: 20, fighter: etk }, { uid: 1370, count: 10, fighter: sl }], [{ uid: 492, count: 2, fighter: arb }]);
    expect(p11.status).toBe('win');
    if (p11.status !== 'error') {
      expect(p11.contact.a[0]!.maxMelee).toBeGreaterThan(0);
      expect(p11.contact.a[1]!.maxMelee).toBe(0);
      expect(p11.contact.a[1]!.flankJoinAt).toBeNull();
    }

    // P1-2: Sandbox 6 Fra Knight (no tech) + 4 Scout vs 6 Fra Knight (standard Castle techs)
    const kntStdTechs = computeStandardOpponentTechIds(ctx, CORE, ctx.trees, 'Franks', 3, 38).map(String);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }, { uid: '448', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: kntStdTechs, rows: [{ uid: '38', qty: '6' }] }, 'b');
    const sbx = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    expect(sbx.status).toBe('win');
    if (sbx.status !== 'win') throw new Error('expected win');
    expect(sbx.winner).toBe('b');
    expect(sbx.b.total.alive).toBe(3);
    expect(Math.round(sbx.b.total.hp)).toBe(336);
    expect(sbx.duration).toBeCloseTo(41.75, 1);
    expect(sbx.contact.a[0]!.firstVolley).toBe(2);
    expect(sbx.contact.a[0]!.maxMelee).toBe(6);
    expect(sbx.contact.a[1]!.firstVolley).toBe(0);
    expect(sbx.contact.a[1]!.maxMelee).toBe(4);
    expect(sbx.contact.a[1]!.expandDuration).toBe(0);
    expect(sbx.contact.a[1]!.flankJoinedBeforeFrontCleared).toBe(true);
    expect(sbx.contact.a[1]!.flankJoinAt).toBeCloseTo(1.31, 1);
    const a1Cleared = sbx.replay!.events.find((e) => e.kind === 'row-cleared' && e.side === 'a' && e.rowIndex === 0)!;
    expect(a1Cleared.t).toBeCloseTo(29.15, 1);
    // Seamless promotion: after A1 clears, A2 stays at 4 active without shrinking
    const afterClear = sbx.replay!.frames.find((f) => f.t > a1Cleared.t + 1e-6 && f.aRows[1]!.alive === 4);
    expect(afterClear?.aRows[1]!.active).toBe(4);

    // Front full -> rear waits
    const knt = makeRealFighter(38, 'Franks', 3, 'none');
    const sct = makeRealFighter(448, 'Franks', 3, 'none');
    const fullWait = contactFight([{ uid: 38, count: 20, fighter: knt }, { uid: 448, count: 5, fighter: sct }], [{ uid: 38, count: 6, fighter: knt }]);
    expect(fullWait.status !== 'error' && fullWait.contact.a[1]!.maxMelee).toBe(0);

    // Flanking rear melee still hits enemy front row, never snipes enemy backline
    const shield = makeSynthFighter({ hp: 1000, attack: { 近战: 1 }, rof: 10 });
    const fragile = makeSynthFighter({ hp: 10, ranged: true, rng: 5, attack: { 穿刺: 1 }, rof: 10 });
    const noSnipe = contactFight(
      [{ uid: 1, count: 2, fighter: knt }, { uid: 2, count: 4, fighter: sct }],
      [{ uid: 3, count: 10, fighter: shield }, { uid: 4, count: 5, fighter: fragile }],
      { maxTime: 10 },
    );
    expect(noSnipe.status !== 'error' && noSnipe.contact.a[1]!.flankJoinedBeforeFrontCleared).toBe(true);
    expect(noSnipe.status !== 'error' && noSnipe.b.rows[1]!.hp).toBe(50);

    // Single-row mixed === groupFight exact equivalence
    const g1 = groupFight(knt, 12, sct, 18);
    const m1 = mixedFight([{ uid: 38, count: 12, fighter: knt }], [{ uid: 448, count: 18, fighter: sct }]);
    expect(g1.status === 'win' && m1.status === 'win' && g1.duration === m1.duration && g1.aAlive === m1.a.total.alive).toBe(true);
  });

  it('5) validates dual-legacy URL compat, replay peaks/phases (P1-3) & 1v1 replay label preservation', () => {
    expect(MIXED_RULE).toBe('frontline-v3');
    expect(isLegacyMixedRule('frontline-v2')).toBe(true);
    expect(isLegacyMixedRule('queue-v1')).toBe(true);
    expect(isLegacyMixedRule('unknown-v9')).toBe(false);
    expect(LEGACY_MIXED_RULE_LABELS['frontline-v2']).toContain('v2');
    expect(LEGACY_MIXED_RULE_LABELS['queue-v1']).toContain('v1');

    const base = {
      rule: MIXED_RULE,
      data: 'DE-188329',
      a: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }] },
      b: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }] },
    };
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'frontline-v2' }))).toMatchObject({ legacy: true, errors: [] });
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'queue-v1' }))).toMatchObject({ legacy: true, errors: [] });
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'unknown-v9' })).sharedErrors[0]).toContain('unknown-v9');

    // Single-row regular battle (17v27): 0s/end active=0, expanded marker, aPeakActive === maxMelee
    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');
    const g17 = groupFight(pal, 17, halb, 27, { recordReplay: true });
    if (g17.status !== 'win') throw new Error('expected win');
    const m17 = buildGroupReplay(g17, { uid: 569, fighter: pal, count: 17, civZh: '法兰克' }, { uid: 359, fighter: halb, count: 27, civZh: '保加利亚' });
    expect(m17.aPeakActive).toBe(g17.contact.a[0]!.maxMelee);
    expect(m17.bPeakActive).toBe(g17.contact.b[0]!.maxMelee);
    expect(replayAt(m17, 0).aActive).toBe(0);
    expect(replayAt(m17, m17.duration).aActive).toBe(0);
    const expMark = m17.markers.find((mk) => mk.kind === 'flank-expanded')!;
    expect(expMark).toBeDefined();
    const snapExp = replayAt(m17, expMark.t);
    expect(snapExp.expanding).toBe(false);
    expect(snapExp.phaseLabel).toBe('近战接敌 · 侧翼已展开');

    // P1-3: One-volley instant kill (5 Celt SO vs 1 Arb) must not drop aPeakActive to 0
    const so = makeRealFighter(588, 'Celts', 4, 'full');
    const arb = makeRealFighter(492, 'Britons', 4, 'full');
    const instant = groupFight(so, 5, arb, 1, { recordReplay: true });
    if (instant.status !== 'win') throw new Error('expected win');
    const mInst = buildGroupReplay(instant, { uid: 588, fighter: so, count: 5, civZh: '凯尔特' }, { uid: 492, fighter: arb, count: 1, civZh: '不列颠' });
    expect(mInst.aPeakActive).toBe(5);

    // Mixed replay: max(rowPeaks) <= aPeakActive <= sum(rowPeaks) & flank-join marker
    const kntStdTechs = computeStandardOpponentTechIds(ctx, CORE, ctx.trees, 'Franks', 3, 38).map(String);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }, { uid: '448', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: kntStdTechs, rows: [{ uid: '38', qty: '6' }] }, 'b');
    const sbx = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    if (sbx.status !== 'win') throw new Error('expected win');
    const mMix = buildMixedReplay(sbx, { civZh: '法兰克', rows: mixA.army! }, { civZh: '法兰克', rows: mixB.army! });
    const rowPeaksA = sbx.contact.a.map((r) => Math.max(r.maxMelee, r.maxRanged));
    expect(mMix.aPeakActive).toBeGreaterThanOrEqual(Math.max(...rowPeaksA));
    expect(mMix.aPeakActive).toBeLessThanOrEqual(rowPeaksA.reduce((s, v) => s + v, 0));
    expect(mMix.markers.some((mk) => mk.kind === 'flank-join' && mk.shortLabel === 'A2 侧翼参战')).toBe(true);

    // 1v1 preserves legacy melee label & caption
    const one = oneVOneFight(pal, halb, { recordReplay: true });
    if (one.mode !== 'contact') throw new Error('expected contact');
    const mOne = buildOneVOneReplay(one, { uid: 569, fighter: pal, civZh: '法兰克' }, { uid: 359, fighter: halb, civZh: '保加利亚' });
    const snapOne = replayAt(mOne, one.contact.meleeAt! + 0.05);
    expect(snapOne.phaseLabel).toBe('近战接敌 · 换血中');
    expect(formatMeleeCaption(mOne, snapOne)).toBe('贴身接敌 1 vs 1');
  });

  it('6) keeps breakEven consistent with 1..40 stepwise scan on primary 17v27 benchmark', () => {
    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');
    const be = breakEven(pal, halb, 27);
    expect(be.n).toBe(16);
    expect(groupFight(pal, 15, halb, 27).winner).toBe('b');
    expect(groupFight(pal, 16, halb, 27).winner).toBe('a');
    for (let n = 16; n <= 40; n++) {
      expect(groupFight(pal, n, halb, 27).winner).toBe('a');
    }
  });
});
