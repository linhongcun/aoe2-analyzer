import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildGroupReplay, buildMixedReplay, buildOneVOneReplay, formatMeleeCaption, replayAt } from '../../src/domain/battleReplay';
import { breakEven } from '../../src/domain/breakEven';
import { contactFight } from '../../src/domain/contactFight';
import { canMeleeStackRanks, computePerimeterMetrics, OPEN_FIELD_PARAMS } from '../../src/domain/contactPerimeter';
import { fighterFrom, groupFight, oneVOneFight, type Fighter } from '../../src/domain/duel';
import { formatHp } from '../../src/domain/hpFormat';
import { decodeMixedDuel, encodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { isLegacyMixedRule, LEGACY_MIXED_RULE_LABELS, mixedFight, MIXED_RULE } from '../../src/domain/mixedFight';
import { computeStandardOpponentTechIds } from '../../src/domain/sandboxDuelBenchmarks';
import { allNumeric, baseStats, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { SIM_CTX as ctx } from './helpers/coreContext';

function makeRealFighter(uid: number, civ: string, age: number, mode: 'none' | 'current' | 'full' | number[]): Fighter {
  const u = CORE.unitById[uid]!;
  const av = simTechs(ctx, u, civ);
  const sel = mode === 'none' ? new Set<number>() : mode === 'full' ? allNumeric(av) : mode === 'current' ? presetUpTo(av, age, civ) : new Set(mode);
  return fighterFrom(u, simulate(ctx, u, civ, age, sel, new Set()));
}

const makeSynth = (overrides: Partial<Fighter> = {}): Fighter => ({
  name: 'Synth', hp: 100, attack: { 近战: 10 }, armor: { 近战: 0, 穿刺: 0 }, rof: 2, acc: 1, ranged: false, rng: 0, cost: { f: 50 },
  contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
  ...overrides,
});

describe('开阔平地共享接触面、侧翼展开、混编推进与回放契约', () => {
  it('标定 17 游侠 vs 27 长戟、数量敏感性、对称性、连续性、兰彻斯特单调与 breakEven', () => {
    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');

    const g17 = groupFight(pal, 17, halb, 27, { recordReplay: true });
    if (g17.status !== 'win') throw new Error('expected win');
    expect([g17.winner, g17.aAlive, Math.round(g17.hpLeft), g17.contact.a[0]!.firstVolley, g17.contact.b[0]!.firstVolley, g17.contact.a[0]!.maxMelee, g17.contact.b[0]!.maxMelee]).toEqual([
      'a', 7, 1159, 5, 6, 11, 14,
    ]);
    expect(g17.duration).toBeCloseTo(25.09, 1);
    expect(g17.contact.meleeAt).toBeCloseTo(0.387, 2);
    expect(g17.contact.a[0]!.expandDuration).toBeCloseTo(1.28, 1);
    expect(g17.contact.b[0]!.expandDuration).toBeCloseTo(1.84, 1);
    expect(g17.replay!.events.find((e) => e.kind === 'flank-expanded')?.t).toBeCloseTo(2.224, 2);

    const durs = [14, 15, 16, 17, 18, 19, 20].map((na) => {
      const r = groupFight(pal, na, halb, 27);
      if (r.status === 'error') throw new Error(r.reason);
      return Number(r.duration.toFixed(2));
    });
    expect(new Set(durs).size).toBeGreaterThanOrEqual(5);
    expect(groupFight(pal, 22, halb, 50)).toMatchObject({ status: 'win', winner: 'b' });
    expect(groupFight(pal, 66, halb, 37)).toMatchObject({ status: 'win', winner: 'a' });

    // 镜像对称、平局、连续周长、兰彻斯特比、单调与 1v1 不变量
    const ba = groupFight(halb, 27, pal, 17);
    if (ba.status !== 'win') throw new Error('expected win');
    expect([ba.winner, ba.bAlive, ba.contact.b[0]!.maxMelee, ba.contact.a[0]!.maxMelee]).toEqual(['b', g17.aAlive, g17.contact.a[0]!.maxMelee, g17.contact.b[0]!.maxMelee]);
    expect(ba.duration).toBeCloseTo(g17.duration, 9);
    expect(groupFight(pal, 30, pal, 30).status).toBe('draw');

    const baseR = OPEN_FIELD_PARAMS.cPack * Math.sqrt(25 * 0.25 * 0.25);
    const pBase = { alive: 25, areaSum: 25 * 0.25 * 0.25, radius: baseR, effR: 0.25 };
    const pLo = computePerimeterMetrics({ ...pBase, radius: baseR - 1e-4 }, pBase, 0.25);
    const pHi = computePerimeterMetrics({ ...pBase, radius: baseR + 1e-4 }, pBase, 0.25);
    expect([Math.abs(pHi.fullArc - pLo.fullArc) < 1e-2, Math.abs(pHi.initArc - pLo.initArc) < 1e-2]).toEqual([true, true]);

    const champ = makeRealFighter(567, 'Franks', 4, 'full');
    for (const [na, nb] of [[20, 10], [40, 20], [100, 50]] as const) {
      const r = groupFight(champ, na, champ, nb);
      if (r.status !== 'win') throw new Error('expected win');
      const k = r.contact.a[0]!.maxMelee / Math.max(1, r.contact.b[0]!.maxMelee);
      expect([r.winner, k >= 1.3 && k <= 1.8]).toEqual(['a', true]);
    }
    let prev = -Infinity;
    for (const na of [10, 14, 16, 17, 20, 25]) {
      const r = groupFight(pal, na, halb, 27);
      if (r.status === 'error') throw new Error(r.reason);
      const s = r.winner === 'a' ? r.aAlive * 1000 : -r.bAlive * 1000;
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
    const one = oneVOneFight(pal, halb);
    expect(one.mode === 'contact' && [one.winner, one.contact.a[0]!.maxMelee, one.contact.b[0]!.maxMelee]).toEqual(['a', 1, 1]);

    // breakEven 与 1..40 逐步扫描一致
    expect(breakEven(pal, halb, 27).n).toBe(16);
    expect([groupFight(pal, 15, halb, 27).winner, groupFight(pal, 16, halb, 27).winner]).toEqual(['b', 'a']);
    for (let n = 16; n <= 40; n++) expect(groupFight(pal, n, halb, 27).winner).toBe('a');
  });

  it('rng=1 零 2ns 尖峰、陆地长矛叠排 vs 船只不叠排、混编前排预留/侧翼协同与禁止切后排', () => {
    const pal = makeRealFighter(569, 'Franks', 4, 'full');
    for (const [aF, na, bF, nb] of [
      [makeRealFighter(1372, 'Mongols', 4, 'full'), 30, pal, 20],
      [makeRealFighter(881, 'Incas', 4, 'full'), 30, pal, 25],
      [fighterFrom(CORE.unitById[2627]!, baseStats(CORE.unitById[2627]!)), 10, fighterFrom(CORE.unitById[532]!, baseStats(CORE.unitById[532]!)), 10],
    ] as const) {
      const r = groupFight(aF, na, bF, nb);
      if (r.status === 'error') throw new Error(r.reason);
      for (let i = 1; i < r.timeline.length; i++) expect(r.timeline[i]![0] - r.timeline[i - 1]![0]).toBeGreaterThan(1e-4);
    }
    for (const id of [879, 881, 1370, 1372]) {
      const f = fighterFrom(CORE.unitById[id]!, baseStats(CORE.unitById[id]!));
      expect(canMeleeStackRanks(f.rng, f.contact!.radiusX!)).toBe(true);
    }
    for (const id of [2626, 2627, 2628]) {
      const f = fighterFrom(CORE.unitById[id]!, baseStats(CORE.unitById[id]!));
      expect(canMeleeStackRanks(f.rng, f.contact!.radiusX!)).toBe(false);
    }

    const p11 = contactFight(
      [{ uid: 554, count: 20, fighter: makeRealFighter(554, 'Teutons', 4, 'none') }, { uid: 1370, count: 10, fighter: makeRealFighter(1370, 'Mongols', 4, 'none') }],
      [{ uid: 492, count: 2, fighter: makeRealFighter(492, 'Britons', 4, 'none') }],
    );
    expect(p11.status === 'win' && [p11.contact.a[0]!.maxMelee > 0, p11.contact.a[1]!.maxMelee, p11.contact.a[1]!.flankJoinAt]).toEqual([true, 0, null]);

    const kntStd = computeStandardOpponentTechIds(ctx, CORE, ctx.trees, 'Franks', 3, 38).map(String);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }, { uid: '448', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: kntStd, rows: [{ uid: '38', qty: '6' }] }, 'b');
    const sbx = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    if (sbx.status !== 'win') throw new Error('expected win');
    expect([sbx.winner, sbx.b.total.alive, Math.round(sbx.b.total.hp), sbx.contact.a[0]!.firstVolley, sbx.contact.a[0]!.maxMelee, sbx.contact.a[1]!.maxMelee, sbx.contact.a[1]!.flankJoinedBeforeFrontCleared]).toEqual([
      'b', 3, 336, 2, 6, 4, true,
    ]);
    expect([sbx.duration, sbx.contact.a[1]!.flankJoinAt]).toEqual([expect.closeTo(41.75, 1), expect.closeTo(1.31, 1)]);
    const a1Cleared = sbx.replay!.events.find((e) => e.kind === 'row-cleared' && e.side === 'a' && e.rowIndex === 0)!;
    expect(a1Cleared.t).toBeCloseTo(29.15, 1);
    expect(sbx.replay!.frames.find((f) => f.t > a1Cleared.t + 1e-6 && f.aRows[1]!.alive === 4)?.aRows[1]!.active).toBe(4);

    const knt = makeRealFighter(38, 'Franks', 3, 'none');
    const sct = makeRealFighter(448, 'Franks', 3, 'none');
    const fullWait = contactFight([{ uid: 38, count: 20, fighter: knt }, { uid: 448, count: 5, fighter: sct }], [{ uid: 38, count: 6, fighter: knt }]);
    expect(fullWait.status !== 'error' && fullWait.contact.a[1]!.maxMelee).toBe(0);
    const noSnipe = contactFight(
      [{ uid: 1, count: 2, fighter: knt }, { uid: 2, count: 4, fighter: sct }],
      [{ uid: 3, count: 10, fighter: makeSynth({ hp: 1000, attack: { 近战: 1 }, rof: 10 }) }, { uid: 4, count: 5, fighter: makeSynth({ hp: 10, ranged: true, rng: 5, attack: { 穿刺: 1 }, rof: 10 }) }],
      { maxTime: 10 },
    );
    expect(noSnipe.status !== 'error' && [noSnipe.contact.a[1]!.flankJoinedBeforeFrontCleared, noSnipe.b.rows[1]!.hp]).toEqual([true, 50]);

    const g1 = groupFight(knt, 12, sct, 18);
    const m1 = mixedFight([{ uid: 38, count: 12, fighter: knt }], [{ uid: 448, count: 18, fighter: sct }]);
    expect(g1.status === 'win' && m1.status === 'win' && [g1.duration, g1.aAlive]).toEqual([m1.status === 'win' ? m1.duration : -1, m1.status === 'win' ? m1.a.total.alive : -1]);
  });

  it('旧链双代兼容、回放峰值/阶段契约、倒拖一致性与零时长互杀', () => {
    expect([MIXED_RULE, isLegacyMixedRule('frontline-v2'), isLegacyMixedRule('queue-v1'), isLegacyMixedRule('unknown-v9')]).toEqual(['frontline-v3', true, true, false]);
    expect([LEGACY_MIXED_RULE_LABELS['frontline-v2'], LEGACY_MIXED_RULE_LABELS['queue-v1']]).toEqual([expect.stringContaining('v2'), expect.stringContaining('v1')]);
    const base = { rule: MIXED_RULE, data: 'DE-188329', a: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }] }, b: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }] } };
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'frontline-v2' }))).toMatchObject({ legacy: true, errors: [] });
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'queue-v1' }))).toMatchObject({ legacy: true, errors: [] });
    expect(decodeMixedDuel(encodeMixedDuel({ ...base, rule: 'unknown-v9' })).sharedErrors[0]).toContain('unknown-v9');

    const pal = makeRealFighter(569, 'Franks', 4, 'current');
    const halb = makeRealFighter(359, 'Bulgarians', 4, 'current');
    const g17 = groupFight(pal, 17, halb, 27, { recordReplay: true });
    if (g17.status !== 'win') throw new Error('expected win');
    const m17 = buildGroupReplay(g17, { uid: 569, fighter: pal, count: 17, civZh: '法兰克' }, { uid: 359, fighter: halb, count: 27, civZh: '保加利亚' });
    expect([m17.aPeakActive, m17.bPeakActive, replayAt(m17, 0).aActive, replayAt(m17, m17.duration).aActive]).toEqual([g17.contact.a[0]!.maxMelee, g17.contact.b[0]!.maxMelee, 0, 0]);
    const expMark = m17.markers.find((mk) => mk.kind === 'flank-expanded')!;
    expect(replayAt(m17, expMark.t)).toMatchObject({ expanding: false, phaseLabel: '近战接敌 · 侧翼已展开' });

    const inst = groupFight(makeRealFighter(588, 'Celts', 4, 'full'), 5, makeRealFighter(492, 'Britons', 4, 'full'), 1, { recordReplay: true });
    if (inst.status !== 'win') throw new Error('expected win');
    expect(buildGroupReplay(inst, { uid: 588, fighter: makeRealFighter(588, 'Celts', 4, 'full'), count: 5, civZh: '凯尔特' }, { uid: 492, fighter: makeRealFighter(492, 'Britons', 4, 'full'), count: 1, civZh: '不列颠' }).aPeakActive).toBe(5);

    const kntStd = computeStandardOpponentTechIds(ctx, CORE, ctx.trees, 'Franks', 3, 38).map(String);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '6' }, { uid: '448', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: kntStd, rows: [{ uid: '38', qty: '6' }] }, 'b');
    const sbx = mixedFight(mixA.army!, mixB.army!, { recordReplay: true });
    if (sbx.status !== 'win') throw new Error('expected win');
    const mMix = buildMixedReplay(sbx, { civZh: '法兰克', rows: mixA.army! }, { civZh: '法兰克', rows: mixB.army! });
    const rowPeaksA = sbx.contact.a.map((r) => Math.max(r.maxMelee, r.maxRanged));
    expect(mMix.aPeakActive).toBeGreaterThanOrEqual(Math.max(...rowPeaksA));
    expect(mMix.aPeakActive).toBeLessThanOrEqual(rowPeaksA.reduce((s, v) => s + v, 0));
    expect(mMix.markers.some((mk) => mk.kind === 'flank-join' && mk.shortLabel === 'A2 侧翼参战')).toBe(true);

    const one = oneVOneFight(pal, halb, { recordReplay: true });
    if (one.mode !== 'contact') throw new Error('expected contact');
    const mOne = buildOneVOneReplay(one, { uid: 569, fighter: pal, civZh: '法兰克' }, { uid: 359, fighter: halb, civZh: '保加利亚' });
    const snapOne = replayAt(mOne, one.contact.meleeAt! + 0.05);
    expect([snapOne.phaseLabel, formatMeleeCaption(mOne, snapOne)]).toEqual(['近战接敌 · 换血中', '贴身接敌 1 vs 1']);

    // 合成群战、1v1 倒拖与瞬时互杀终点一致
    const f = makeSynth({ hp: 30, attack: { 近战: 6 }, armor: { 近战: 1 }, rof: 1.7 });
    for (const [a, b] of [[1, 1], [7, 10], [200, 199]] as const) {
      const r = groupFight(f, a, { ...f, rof: 1.3 }, b, { recordReplay: true });
      if (r.status === 'error') throw new Error(r.reason);
      const m = buildGroupReplay(r, { uid: 1, fighter: f, count: a, civZh: 'A' }, { uid: 2, fighter: { ...f, rof: 1.3 }, count: b, civZh: 'B' });
      expect([replayAt(m, 0).aAlive, replayAt(m, 0).bAlive, replayAt(m, r.duration).aAlive, replayAt(m, r.duration).bAlive]).toEqual([a, b, r.aAlive, r.bAlive]);
    }
    const fB = { ...f, hp: 20, rof: 1.3 };
    const r1 = oneVOneFight(f, fB);
    if (r1.mode !== 'contact') throw new Error('expected contact');
    const m1 = buildOneVOneReplay(r1, { uid: 1, fighter: f, civZh: 'A' }, { uid: 2, fighter: fB, civZh: 'B' });
    const e1 = replayAt(m1, r1.duration);
    expect([formatHp(e1.aHp), formatHp(e1.bHp), replayAt(m1, 0).aHp]).toEqual([formatHp(r1.aHp), formatHp(r1.bHp), f.hp]);
    const strong = { ...f, attack: { 近战: 100 } };
    const rKill = oneVOneFight(strong, strong);
    if (rKill.mode !== 'contact') throw new Error('expected contact');
    const eKill = replayAt(buildOneVOneReplay(rKill, { uid: 1, fighter: strong, civZh: 'A' }, { uid: 2, fighter: strong, civZh: 'B' }), rKill.duration);
    expect([Number.isFinite(eKill.t), eKill.aAlive, eKill.bAlive]).toEqual([true, 0, 0]);
  });
});
