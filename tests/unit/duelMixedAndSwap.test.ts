import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { countForBudget, duel, groupFight, type Fighter } from '../../src/domain/duel';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { decodeDuelParams } from '../../src/domain/duelParams';
import { fmtSide, parseSide, type SideSpec } from '../../src/domain/duelState';
import {
  decodeMixedDuel,
  emptyMixedDuel,
  emptyMixedDuelDecode,
  emptyMixedSide,
  encodeMixedDuel,
  encodeMixedDuelPendingB,
  isMixedDuelLink,
  isPureMixedDuelEntry,
  mixedDataVersion,
  mixedRawEnvDirty,
  mixedRawFriendlyFireDirty,
  mixedRawSeedDirty,
  mixedRawTeamDirty,
  serializeMixedSideJson,
  type MixedDuelInput,
  type MixedSideInput,
} from '../../src/domain/mixedDuelParams';
import { DATA_SOURCES } from '../../src/data/sources';
import { mixedDuelHasModeledSplash } from '../../src/features/duel/logic/friendlyFireView';
import { DUEL_DEFAULT_SEED } from '../../src/domain/duelParams';
import { formatMixedTechEffectText } from '../../src/features/duel/components/MixedSideEditor';
import { buildExitSingleDuelParams } from '../../src/features/duel/logic/mixedDuel';
import { MIXED_RULE, mixedFight, type MixedFighter, type MixedFightResult } from '../../src/domain/mixedFight';
import { resolveUnitOrForm } from '../../src/domain/unitForm';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { buildDefaultMixedDuelParams, buildEnterMixedParams } from '../../src/features/duel/logic/duelKiteView';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { GROUP_STOP_LABELS, MIXED_READY_SUMMARY, MIXED_STALE_SUMMARY, summarizeGroup, summarizeMixed, summarizeOneVOne } from '../../src/features/duel/logic/duelSummary';
import { swapMixedDuelInput, swapSingleDuelParams } from '../../src/features/duel/logic/duelSwap';
import { canRecoverSingleDuelSide, formatMixedIdentitySubtitle, resolveActiveMixedPreset, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { ctx } from './helpers';

const fullUnits = CORE.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id));
const fmtLabel = (u: (typeof fullUnits)[number]) => unitOptionLabel({ core: CORE }, u, fullUnits);
const sideIn = (v: Partial<MixedSideInput> = {}): MixedSideInput => ({ ...emptyMixedSide(), civ: 'Japanese', rows: [{ uid: '359', qty: '20' }, { uid: '567', qty: '15' }], ...v });
const getSide = (input = sideIn()) => resolveMixedSide(ctx, CORE, input, 'a');
const sampleMix = (): MixedDuelInput => ({
  ...emptyMixedDuel('fixed-data'),
  a: { civ: 'Japanese', age: '4', techs: ['67', '68'], rows: [{ uid: '359', qty: '20' }, { uid: '567', qty: '15' }] },
  b: { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '283', qty: '2' }] },
});

const contact = { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true };
const mkFighter = (over: Partial<Fighter> = {}): Fighter => ({ name: 'F', hp: 10, attack: { 近战: 5 }, armor: { 近战: 0, 穿刺: 0 }, rof: 1, acc: 1, ranged: false, rng: 0, cost: {}, contact, ...over });
const mRow = (uid: number, count = 1, over: Partial<Fighter> = {}): MixedFighter => ({ uid, count, fighter: mkFighter(over) });
const validMix = (r: MixedFightResult) => {
  if (r.status === 'error') throw new Error(r.reason);
  return r;
};

describe('mixedDuel adapter, strict URL codec & UI summaries (#1054 / #1635 / #1682)', () => {
  it('validates shared techs, quantities, totals, duplicates, early-age exceptions & caster fail-closed', () => {
    const base = getSide(sideIn({ rows: [{ uid: '359', qty: '20' }, { uid: '542', qty: '8' }], techs: [] }));
    const chem = getSide(sideIn({ rows: [{ uid: '359', qty: '20' }, { uid: '542', qty: '8' }], techs: ['47'] }));
    expect(chem.errors).toEqual([]);
    expect(chem.rows[0]?.resolved?.F.attack).toEqual(base.rows[0]?.resolved?.F.attack);
    expect(chem.rows[1]?.resolved?.S.atk).toBe(base.rows[1]!.resolved!.S.atk + 1);

    for (const badQty of ['', '0', '-1', '1.2', 'NaN', '201']) {
      const r = getSide(sideIn({ rows: [{ uid: '359', qty: badQty }] }));
      expect(r.army).toBeNull();
      expect(r.errors.some((e) => e.field === 'mix-a-qty-0')).toBe(true);
    }
    expect(getSide(sideIn({ rows: [{ uid: '359', qty: '199' }, { uid: '567', qty: '1' }] })).errors).toEqual([]);
    for (const bad of [
      sideIn({ rows: [{ uid: '359', qty: '200' }, { uid: '567', qty: '1' }] }),
      sideIn({ rows: [] }),
      sideIn({ rows: [{ uid: '359', qty: '1' }, { uid: '359', qty: '1' }] }),
      sideIn({ civ: 'NoSuchCiv' }),
      sideIn({ age: '9' }),
      sideIn({ techs: ['68'] }),
      sideIn({ techs: ['67', '67'] }),
      sideIn({ civ: 'Britons', age: '3', techs: ['47'], rows: [{ uid: '4', qty: '1' }] }),
      sideIn({ civ: 'Franks', rows: [{ uid: '125', qty: '1' }] }),
      sideIn({ civ: 'Franks', rows: [{ uid: '440', qty: '1' }] }),
    ]) {
      expect(getSide(bad).army).toBeNull();
    }
    for (const [civ, uid, age] of [['Burgundians', '283', '3'], ['Bohemians', '5', '3'], ['Armenians', '77', '2']] as const) {
      expect(getSide(sideIn({ civ, age, rows: [{ uid, qty: '1' }] })).rows[0]?.resolved?.earlyAgeMarker).toMatchObject({ unitId: +uid, civ, age: +age });
    }
    expect(getSide(sideIn({ civ: 'Bohemians', age: '3', techs: ['47'], rows: [{ uid: '4', qty: '1' }] })).errors).toEqual([]);
  });

  it('roundtrips mixed URL params, cleans legacy team, detects malformed/pure entries & data version pins', () => {
    const inp = sampleMix();
    const q = encodeMixedDuel(inp);
    expect(decodeMixedDuel(new URLSearchParams(q.toString()))).toEqual({
      input: inp,
      errors: [],
      legacy: false,
      sharedErrors: [],
      sideErrors: { a: [], b: [] },
      bPending: false,
    });
    expect(mixedRawTeamDirty(q)).toBe(false);

    const legacyQ = encodeMixedDuel(inp);
    legacyQ.set('ma', JSON.stringify({ ...inp.a, team: ['8'] }));
    expect(mixedRawTeamDirty(legacyQ)).toBe(true);
    expect(decodeMixedDuel(legacyQ).errors).toEqual([]);

    const q1 = encodeMixedDuel({ ...inp, rule: 'queue-v1', data: 'old' });
    expect(decodeMixedDuel(q1)).toMatchObject({ legacy: true, errors: [], bPending: false });
    const q2 = encodeMixedDuel({ ...inp, rule: 'frontline-v2', data: 'old' });
    expect(decodeMixedDuel(q2)).toMatchObject({ legacy: true, errors: [], bPending: false });
    const qBad = encodeMixedDuel({ ...inp, rule: 'unknown-v9', data: 'old' });
    expect(decodeMixedDuel(qBad)).toMatchObject({ legacy: false, bPending: false, sharedErrors: ['规则版本不受支持：unknown-v9'] });

    const brokenA = encodeMixedDuel(inp);
    brokenA.set('ma', '{');
    expect(decodeMixedDuel(brokenA)).toMatchObject({ input: { b: inp.b }, bPending: false, sideErrors: { a: ['A 方链接 JSON 格式损坏'], b: [] } });

    for (const k of ['rule', 'data', 'ma']) {
      const m = encodeMixedDuel(inp);
      m.delete(k);
      expect(decodeMixedDuel(m).errors.length).toBeGreaterThan(0);
    }

    // 13-row single-side bPending truth table
    const pendingAge3 = encodeMixedDuelPendingB({ rule: MIXED_RULE, data: 'fixed-data', a: { ...inp.a, age: '3' } });
    expect(pendingAge3.has('mb')).toBe(false);
    expect(pendingAge3.get('rule')).toBe(MIXED_RULE);
    expect(decodeMixedDuel(pendingAge3)).toEqual({
      input: {
        ...emptyMixedDuel('fixed-data'),
        a: { ...inp.a, age: '3' },
        b: { civ: '', age: '3', techs: [], rows: [] },
      },
      errors: [],
      sharedErrors: [],
      sideErrors: { a: [], b: [] },
      legacy: false,
      bPending: true,
    });

    const pendingBadAge = encodeMixedDuelPendingB({ rule: MIXED_RULE, data: 'fixed-data', a: { ...inp.a, age: 'bad' } });
    expect(decodeMixedDuel(pendingBadAge)).toMatchObject({
      bPending: true,
      legacy: false,
      errors: [],
      input: { b: { civ: '', age: '4', techs: [], rows: [] } },
    });

    // Legacy rule missing mb must NOT enter bPending or legacy
    const legacyMissingB = encodeMixedDuel({ ...inp, rule: 'queue-v1', data: 'old' });
    legacyMissingB.delete('mb');
    expect(decodeMixedDuel(legacyMissingB)).toMatchObject({
      bPending: false,
      legacy: false,
      sharedErrors: [],
      sideErrors: { a: [], b: ['B 方链接 JSON 格式损坏'] },
    });

    // Empty mb=, broken mb={, invalid field mb={"civ":1}, duplicate mb
    const emptyMb = encodeMixedDuel(inp);
    emptyMb.set('mb', '');
    expect(decodeMixedDuel(emptyMb)).toMatchObject({ bPending: false, sideErrors: { a: [], b: ['B 方链接 JSON 格式损坏'] } });

    const brokenMb = encodeMixedDuel(inp);
    brokenMb.set('mb', '{');
    expect(decodeMixedDuel(brokenMb)).toMatchObject({ bPending: false, sideErrors: { a: [], b: ['B 方链接 JSON 格式损坏'] } });

    const badFieldMb = encodeMixedDuel(inp);
    badFieldMb.set('mb', JSON.stringify({ civ: 1 }));
    const badFieldRes = decodeMixedDuel(badFieldMb);
    expect(badFieldRes.bPending).toBe(false);
    expect(badFieldRes.sideErrors.b.length).toBeGreaterThan(0);

    const dupMb = encodeMixedDuel(inp);
    dupMb.append('mb', dupMb.get('mb')!);
    const dupRes = decodeMixedDuel(dupMb);
    expect(dupRes.bPending).toBe(false);
    expect(dupRes.sideErrors.b.length).toBeGreaterThan(0);

    // Missing ma, broken ma + missing mb, bad rule + missing mb, missing data + missing mb
    const missingMa = encodeMixedDuel(inp);
    missingMa.delete('ma');
    expect(decodeMixedDuel(missingMa)).toMatchObject({ bPending: false, sideErrors: { a: ['A 方链接 JSON 格式损坏'], b: [] } });

    const brokenMaNoMb = encodeMixedDuelPendingB({ rule: MIXED_RULE, data: 'fixed-data', a: inp.a });
    brokenMaNoMb.set('ma', '{');
    expect(decodeMixedDuel(brokenMaNoMb)).toMatchObject({
      bPending: false,
      sideErrors: { a: ['A 方链接 JSON 格式损坏'], b: ['B 方链接 JSON 格式损坏'] },
    });

    const badRuleNoMb = encodeMixedDuelPendingB({ rule: MIXED_RULE, data: 'fixed-data', a: inp.a });
    badRuleNoMb.set('rule', 'unknown');
    expect(decodeMixedDuel(badRuleNoMb)).toMatchObject({
      bPending: false,
      sideErrors: { a: [], b: ['B 方链接 JSON 格式损坏'] },
    });
    expect(decodeMixedDuel(badRuleNoMb).sharedErrors.length).toBeGreaterThan(0);

    const noDataNoMb = encodeMixedDuelPendingB({ rule: MIXED_RULE, data: 'fixed-data', a: inp.a });
    noDataNoMb.delete('data');
    expect(decodeMixedDuel(noDataNoMb)).toMatchObject({
      bPending: false,
      sharedErrors: ['缺少链接数据版本标识'],
      sideErrors: { a: [], b: ['B 方链接 JSON 格式损坏'] },
    });

    const omitBOpt = encodeMixedDuel(inp, { omitB: true });
    expect(omitBOpt.has('mb')).toBe(false);
    expect(decodeMixedDuel(omitBOpt).bPending).toBe(true);

    for (const raw of ['m=mix', 'm=mix&', '&m=mix', 'm=%6dix']) expect(isPureMixedDuelEntry(new URLSearchParams(raw))).toBe(true);
    for (const raw of ['', 'm=1', 'm=Mix', 'm=mix&m=n', 'm=mix&x=1', 'm=mix&ma=']) expect(isPureMixedDuelEntry(new URLSearchParams(raw))).toBe(false);
    expect(isMixedDuelLink(new URLSearchParams('m=n&na=20'))).toBe(false);
    expect(mixedDataVersion({ patch: { build: 188329 }, sources: { tree: { commit: 'abc' }, dat: { commit: 'def', sha256: 'hash' } } })).toBe('DE-188329-351aad6a');
    expect(mixedDataVersion({ patch: { build: 188329 }, sources: { dat: { commit: 'def', sha256: 'hash' }, tree: { commit: 'abc' } } })).toBe('DE-188329-351aad6a');
    expect(mixedDataVersion({ patch: { build: 188329 }, sources: {} })).toBe('DE-188329');
    expect(mixedDataVersion({})).toBe('DE-unknown');
    const liveDataVer = mixedDataVersion(DATA_SOURCES);
    expect(liveDataVer).toBe('DE-188329-33a36f83');
    expect(liveDataVer).toHaveLength(18);
    expect(liveDataVer).not.toBe('DE-188329|aoe2techtree:old');
    expect(emptyMixedDuelDecode('fixed-data')).toMatchObject({ errors: [], bPending: false, input: { data: 'fixed-data', a: { rows: [] } } });

    // issue 2615: 单侧 B 仅写 mb 字节级保留原始 ma（键序、kite:false、techs:[]、seed、环境与 ff 统一清理策略）
    const customMa = '{"kite":false,"techs":[],"rows":[{"qty":"15","uid":"6"},{"qty":"15","uid":"569"}],"age":"4","civ":"Franks"}';
    const opened = new URLSearchParams({ m: 'mix', rule: MIXED_RULE, data: liveDataVer, ma: customMa, seed: '777', el: 'b', tf: 'c', sf: 'ab', ff: '0' });
    const nextB = { civ: 'Franks', age: '2', techs: ['67', '81'], rows: [{ uid: '448', qty: '10' }] };
    const decodedA = decodeMixedDuel(opened);
    const vA = resolveMixedSide(ctx, CORE, decodedA.input.a, 'a');
    const vBNoSplash = resolveMixedSide(ctx, CORE, nextB, 'b');
    const committedNoSplash = new URLSearchParams(opened.toString());
    committedNoSplash.set('mb', serializeMixedSideJson(nextB));
    if (committedNoSplash.has('ff') && !mixedDuelHasModeledSplash(vA, vBNoSplash)) committedNoSplash.delete('ff');
    expect(committedNoSplash.get('ma')).toBe(customMa);
    expect([committedNoSplash.get('seed'), committedNoSplash.get('el'), committedNoSplash.get('tf'), committedNoSplash.get('sf'), committedNoSplash.get('ff')]).toEqual(['777', 'b', 'c', 'ab', null]);
    expect(decodeMixedDuel(committedNoSplash).errors).toEqual([]);
    const vBSplash = resolveMixedSide(ctx, CORE, { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '550', qty: '10' }] }, 'b');
    expect(mixedDuelHasModeledSplash(vA, vBSplash)).toBe(true);
  });

  it('produces mixed summaries, active preset state, disambiguated subtitles & default mixed params', () => {
    const defParams = buildDefaultMixedDuelParams(ctx, CORE.unitById)!;
    const decDef = decodeMixedDuel(defParams);
    expect(decDef.errors).toEqual([]);
    expect(resolveActiveMixedPreset(decDef.input.a, resolveMixedSide(ctx, CORE, decDef.input.a, 'a'))).toBe('full');
    expect(resolveActiveMixedPreset({ ...decDef.input.a, techs: [] }, resolveMixedSide(ctx, CORE, { ...decDef.input.a, techs: [] }, 'a'))).toBe('none');
    expect(resolveActiveMixedPreset({ civ: 'Franks', age: '1', techs: [], rows: [{ uid: '74', qty: '10' }] }, resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '1', techs: [], rows: [{ uid: '74', qty: '10' }] }, 'a'))).toBe('none');

    const [vA, vB] = [resolveMixedSide(ctx, CORE, decDef.input.a, 'a'), resolveMixedSide(ctx, CORE, decDef.input.b, 'b')];
    const winRes = mixedFight(vA.army!, vB.army!);
    expect(summarizeMixed(winRes, decDef.input)?.headline).toContain('获胜');
    expect(summarizeMixed(mixedFight(vA.army!, vA.army!), { ...decDef.input, b: decDef.input.a })).toMatchObject({ winner: 'draw', headline: '平局 · 同时全灭' });
    expect(summarizeMixed({ status: 'error', reason: 'x' }, decDef.input)).toBeNull();
    expect([MIXED_STALE_SUMMARY.winner, MIXED_READY_SUMMARY.winner]).toEqual(['warn', 'draw']);

    // Subtitles: zero ID leaks & disambiguates dual-building pairs + subforms
    const sub = (uid: number, civ: string) => formatMixedIdentitySubtitle(resolveUnitOrForm(CORE.units, CORE.unitById, uid)?.unit, String(uid), fmtLabel, 4, civ);
    expect(sub(569, 'Franks')).toBe('Paladin · 帝王时代 · 法兰克');
    expect(sub(41, 'Goths')).toBe('Huskarl · 城堡 · 帝王时代 · 哥特');
    expect(sub(759, 'Goths')).toBe('Huskarl · 兵营 · 帝王时代 · 哥特');
    expect(sub(1738, 'Bengalis')).toBe('Ratha (Melee) · 帝王时代 · 孟加拉');
    for (const u of fullUnits) {
      expect(formatMixedIdentitySubtitle(u, String(u.id), fmtLabel, 4, u.civs[0] ?? 'Franks')).not.toMatch(/\bID\s*\d+/i);
    }
  });
});

describe('mixedFight contact physics & duel swap / recovery (#1054 / #1279)', () => {
  it('verifies melee/ranged contact, reach depth, minRange window, speed=0, time/event limits & invalid guards', () => {
    const archer = { ranged: true, rng: 4 };
    const harmless = { ...archer, acc: 0 };
    expect(validMix(mixedFight([mRow(1, 1, { hp: 5 })], [mRow(2, 1, { hp: 5 })]))).toMatchObject({ status: 'draw', duration: 0.5, contact: { firstFire: 'both' } });

    const rBack = validMix(mixedFight([mRow(1, 8, { hp: 100 }), mRow(2, 7, archer), mRow(3, 6)], [mRow(4, 12, { hp: 100 })], { maxTime: 3 }));
    expect([rBack.contact.a[1]!.maxRanged, rBack.contact.a[2]!.maxMelee]).toEqual([7, 0]);
    expect(rBack.contact.firstStrike).toMatchObject({ side: 'a', volleys: 2 });
    const rBackLong = validMix(mixedFight([mRow(1, 8, { hp: 100 }), mRow(2, 7, archer), mRow(3, 6)], [mRow(4, 12, { hp: 100 })], { maxTime: 10 }));
    expect(rBackLong.contact.a[2]!.maxMelee).toBe(3);

    const def = [mRow(2, 16, { hp: 100, rof: 1000 })];
    expect(validMix(mixedFight([mRow(1, 16, { rof: 0.25 })], def, { maxTime: 1 })).contact.a[0]!.maxMelee).toBe(5);
    expect(validMix(mixedFight([mRow(1, 16, { rng: 1, rof: 0.25 })], def, { maxTime: 1 })).contact.a[0]!.maxMelee).toBe(10);

    const rMin = validMix(mixedFight([mRow(1, 1, { ...archer, rof: 1, contact: { ...contact, minRange: 3 } })], [mRow(2, 1, { hp: 100 })], { maxTime: 4.5 }));
    expect(rMin.contact).toMatchObject({ firstStrike: { side: 'a', duration: 1, volleys: 2 }, meleeAt: 4.5 });
    expect(rMin.b.total.hp).toBe(90);

    const still = { contact: { ...contact, speed: 0 } };
    expect(mixedFight([mRow(1, 1, still)], [mRow(2, 1, still)])).toMatchObject({ status: 'error', reason: expect.stringContaining('无法移动接敌') });
    expect(mixedFight([mRow(1, 2, harmless)], [mRow(2, 1, harmless)], { maxEvents: 1 })).toMatchObject({ status: 'limit', a: { total: { alive: 2 } } });
    for (const bad of [[], [mRow(1), mRow(1)], [mRow(1, 201)], [mRow(1, 1, { rof: 0 })], [mRow(1, 1, { attack: {} })], [mRow(1, 1, { contact: { ...contact, radiusX: 0 } })]]) {
      expect(mixedFight(bad, [mRow(5)]).status).toBe('error');
    }

    // Real data: Mongol Steppe Lancer vs Ram + equal-budget Samurai vs Paladin partial melee contact
    const getR = (uid: number, civ: string, t: 'f' | number[] = 'f') => {
      const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: t }, uid);
      if (isUnavail(r)) throw new Error('unavail');
      return r;
    };
    const [sam, pal] = [getR(560, 'Japanese'), getR(569, 'Spanish')];
    const [na, nb] = [countForBudget(sam.training.price.cost, 5000)!, countForBudget(pal.training.price.cost, 5000)!];
    const g = groupFight(sam.F, na, pal.F, nb);
    expect(g.status !== 'error' && g.contact.a[0]!.maxMelee < na && g.contact.b[0]!.maxMelee < nb).toBe(true);
  });

  it('swaps single & mixed duel params losslessly, formats summaries & validates mixed recovery', () => {
    const DEF_A: SideSpec = { uid: 569, civ: 'Franks', age: 4, techs: 'f' };
    const DEF_B: SideSpec = { uid: 359, civ: 'Japanese', age: 4, techs: 'f' };
    const swapTwice = (raw: string) => {
      const step = (sp: URLSearchParams) => swapSingleDuelParams(sp, resolve(ctx, CORE.unitById, parseSide(sp.get('a'), DEF_A), DEF_A.uid), resolve(ctx, CORE.unitById, parseSide(sp.get('b'), DEF_B), DEF_B.uid), decodeDuelParams(sp));
      const s1 = step(new URLSearchParams(raw));
      return { s1, s2: step(s1) };
    };
    const nm = swapTwice('a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=20&nb=10&ka=1');
    expect([nm.s1.get('na'), nm.s1.get('nb'), nm.s1.get('kb'), nm.s2.get('ka')]).toEqual(['10', '20', '1', '1']);
    const unav = swapTwice('a=569.Aztecs.4.f.&b=359.Japanese.4.f.&m=1&be=1&base=569.Franks.4..');
    expect([unav.s1.get('b'), unav.s1.get('be'), unav.s2.get('a')]).toEqual(['569.Aztecs.4.f', '1', '569.Aztecs.4.f']);
    expect(swapMixedDuelInput(swapMixedDuelInput(sampleMix()))).toEqual(sampleMix());
    expect(fmtSide({ ...parseSide('329.Berbers..f.', DEF_A), age: 3, ageSet: true, techs: 'c' })).toBe('329.Berbers.3.c');

    const [a, b] = [resolve(ctx, CORE.unitById, DEF_A, DEF_A.uid) as Resolved, resolve(ctx, CORE.unitById, DEF_B, DEF_B.uid) as Resolved];
    expect(summarizeOneVOne(a, a, duel(a.F, a.F))).toMatchObject({ winner: 'draw', headline: '平局 · 同时全灭' });
    const g = groupFight(a.F, 10, b.F, 10);
    expect(summarizeGroup(a, b, g)?.headline).toContain('获胜');
    expect(summarizeGroup(a, b, { status: 'error', reason: 'x', winner: null })).toBeNull();
    expect(GROUP_STOP_LABELS.timeout).toBeTruthy();

    // Mixed recovery allows 1v1-valid explosive/dark-spear while blocking invalid tech/age/qty
    expect(canRecoverSingleDuelSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '440', qty: '10' }] }, false)).toBe(true);
    expect(canRecoverSingleDuelSide(ctx, CORE, { civ: 'Franks', age: '3', techs: ['67', '68', '75'], rows: [{ uid: '38', qty: '10' }] }, false)).toBe(false);
    expect(canRecoverSingleDuelSide(ctx, CORE, { civ: 'Franks', age: '3', techs: ['435'], rows: [{ uid: '38', qty: '10' }] }, false)).toBe(false);
    const blockedRecoveryCases: readonly (readonly [string, string, string])[] = [
      ['Jurchens', '529', '910'], ['Jurchens', '1103', '910'],
      ['Bulgarians', '83', '321'], ['Franks', '83', '321'], ['Saracens', '83', '321'], ['Shu', '83', '321'],
      ['Bulgarians', '83', '15'], ['Japanese', '83', '15'],
      ['Malay', '83', '15'], ['Mapuche', '38', '252'], ['Gurjaras', '83', '321'], ['Shu', '83', '441'],
    ];
    for (const [civ, uid, tid] of blockedRecoveryCases) {
      for (const reqQty of [false, true]) {
        expect(canRecoverSingleDuelSide(ctx, CORE, { civ, age: '4', techs: [tid], rows: [{ uid, qty: '10' }] }, reqQty), `${civ}:${uid}:${tid}:${reqQty}`).toBe(false);
      }
    }
    for (const protoCiv of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf']) {
      for (const reqQty of [false, true]) {
        expect(canRecoverSingleDuelSide(ctx, CORE, { civ: protoCiv, age: '4', techs: ['321'], rows: [{ uid: '83', qty: '10' }] }, reqQty), `${protoCiv}:${reqQty}`).toBe(false);
      }
    }
    for (const [civ, age, uid, techs, qty, reqQty, want] of [
      ['Britons', '4', '83', ['15'], '10', true, true], ['Celts', '4', '83', ['321'], '10', true, true],
      ['Franks', '4', '83', ['441'], '10', true, true], ['Armenians', '4', '529', ['910'], '10', true, true],
      ['Britons', '4', '83', ['15'], '', false, true], ['Britons', '4', '83', ['15'], '', true, false],
      ['Britons', '4', '83', ['15'], '201', true, false], ['Britons', '3', '83', ['15'], '10', false, false],
    ] as const) {
      expect(canRecoverSingleDuelSide(ctx, CORE, { civ, age, techs: [...techs], rows: [{ uid, qty }] }, reqQty), `${civ}:${age}:${uid}:${techs.join(',')}:${qty}:${reqQty}`).toBe(want);
    }
    expect(buildEnterMixedParams(a, b, '1', { na: 10, nb: 10, cntA: 1, cntB: 1 }, { a: false, b: false }).get('m')).toBe('mix');

    // issue 2016: mixed seed whitelist, swap preservation, cross-mode preservation & regular Ballistics preset/text
    const seededMix: MixedDuelInput = { ...sampleMix(), seed: 77889 };
    const seededQ = encodeMixedDuel(seededMix);
    expect(seededQ.get('seed')).toBe('77889');
    expect(decodeMixedDuel(seededQ).input.seed).toBe(77889);
    expect(decodeMixedDuel(seededQ).errors).toEqual([]);
    expect(mixedRawSeedDirty(seededQ)).toBe(false);
    expect(encodeMixedDuel({ ...sampleMix(), seed: DUEL_DEFAULT_SEED }).has('seed')).toBe(false);

    const dirtySeedQ = encodeMixedDuel(sampleMix());
    dirtySeedQ.set('seed', 'invalid');
    expect(decodeMixedDuel(dirtySeedQ).errors).toEqual([]);
    expect(mixedRawSeedDirty(dirtySeedQ)).toBe(true);

    expect(swapMixedDuelInput(seededMix).seed).toBe(77889);
    const swapSingleSeed = swapSingleDuelParams(
      new URLSearchParams('a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=20&nb=10&seed=45678'),
      a,
      b,
      decodeDuelParams(new URLSearchParams('m=n&na=20&nb=10')),
    );
    expect(swapSingleSeed.get('seed')).toBe('45678');
    expect(buildEnterMixedParams(a, b, 'n', { na: 10, nb: 10, cntA: 10, cntB: 10 }, { a: false, b: false }, 45678).get('seed')).toBe('45678');
    const exitWithSeed = buildExitSingleDuelParams(CORE, seededMix, null, 'n');
    expect(exitWithSeed.get('seed')).toBe('77889');

    // Regular Ballistics (t:93) included in mixed preset & formatted as 2D ballistics effect (P2-2)
    const arbSideInput: MixedSideInput = { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '10' }] };
    const arbView = resolveMixedSide(ctx, CORE, arbSideInput, 'a');
    const balOpt = arbView.techs.find((o) => o.t.id === 93)!;
    expect(balOpt.ballistics).toBe(true);
    expect(formatMixedTechEffectText(balOpt)).toBe('匹配行 2D 弹道预判计入');
    const fullIds = arbView.techs
      .filter((t) => t.numeric || t.ballistics || t.trample || t.rangedSplash || t.passThrough || t.unmodeled || t.cost || t.partial)
      .map((t) => String(t.t.id));
    expect(fullIds).toContain('93');
    expect(resolveActiveMixedPreset({ ...arbSideInput, techs: fullIds }, arbView)).toBe('full');

    // issue 2022: mixed ff=0 codec, dirty cleanup, swap preservation & cross-mode enter/exit
    const ffMix: MixedDuelInput = {
      ...sampleMix(),
      a: { civ: 'Slavs', age: '4', techs: [], rows: [{ uid: '588', qty: '3' }] },
      friendlyFire: false,
    };
    const ffQ = encodeMixedDuel(ffMix);
    expect(ffQ.get('ff')).toBe('0');
    expect(decodeMixedDuel(ffQ)).toMatchObject({ errors: [], input: { friendlyFire: false } });
    expect(mixedRawFriendlyFireDirty(ffQ)).toBe(false);
    expect(encodeMixedDuel(sampleMix()).has('ff')).toBe(false);

    const dirtyFfQ = encodeMixedDuel(sampleMix());
    dirtyFfQ.set('ff', '1');
    expect(decodeMixedDuel(dirtyFfQ).errors).toEqual([]);
    expect(decodeMixedDuel(dirtyFfQ).input.friendlyFire).toBeUndefined();
    expect(mixedRawFriendlyFireDirty(dirtyFfQ)).toBe(true);
    const dupFfQ = encodeMixedDuel(ffMix);
    dupFfQ.append('ff', '0');
    expect(decodeMixedDuel(dupFfQ).errors).toEqual([]);
    expect(decodeMixedDuel(dupFfQ).input.friendlyFire).toBeUndefined();
    expect(mixedRawFriendlyFireDirty(dupFfQ)).toBe(true);

    expect(swapMixedDuelInput(ffMix).friendlyFire).toBe(false);
    const soSide = resolve(ctx, CORE.unitById, { uid: 588, civ: 'Slavs', age: 4, techs: 'f' }, 588) as Resolved;
    expect(buildEnterMixedParams(soSide, b, 'n', { na: 5, nb: 10, cntA: 5, cntB: 10 }, { a: false, b: false }, undefined, true).get('ff')).toBe('0');
    expect(buildEnterMixedParams(soSide, b, '1', { na: 1, nb: 1, cntA: 1, cntB: 1 }, { a: false, b: false }, undefined, true).has('ff')).toBe(false);
    expect(buildEnterMixedParams(a, b, 'n', { na: 10, nb: 10, cntA: 10, cntB: 10 }, { a: false, b: false }, undefined, true).has('ff')).toBe(false);

    const ffMixView = { a: resolveMixedSide(ctx, CORE, ffMix.a, 'a'), b: resolveMixedSide(ctx, CORE, ffMix.b, 'b') };
    expect(buildExitSingleDuelParams(CORE, ffMix, ffMixView, 'n').get('ff')).toBe('0');
    expect(buildExitSingleDuelParams(CORE, ffMix, ffMixView, '1').has('ff')).toBe(false);
    const nonSplashExitView = { a: resolveMixedSide(ctx, CORE, sampleMix().a, 'a'), b: resolveMixedSide(ctx, CORE, sampleMix().b, 'b') };
    expect(buildExitSingleDuelParams(CORE, { ...sampleMix(), friendlyFire: false }, nonSplashExitView, 'n').has('ff')).toBe(false);

    // issue 2047 / issue 2586: mixed el/tf/sf codec, dirty cleanup, swap flips el=a<->b and sf=a<->b without writing undefined, cross-mode enter/exit
    const envMix: MixedDuelInput = { ...sampleMix(), elevation: 'a', terrain: 'chokepoint' };
    const envQ = encodeMixedDuel(envMix);
    expect([envQ.get('el'), envQ.get('tf'), envQ.get('sf')]).toEqual(['a', 'c', null]);
    expect(decodeMixedDuel(envQ)).toMatchObject({ errors: [], input: { elevation: 'a', terrain: 'chokepoint' } });
    expect(mixedRawEnvDirty(envQ)).toBe(false);
    expect(encodeMixedDuel(sampleMix()).has('el')).toBe(false);
    expect(encodeMixedDuel(sampleMix()).has('tf')).toBe(false);
    expect(encodeMixedDuel(sampleMix()).has('sf')).toBe(false);

    const dirtyEnvQ = encodeMixedDuel(sampleMix());
    dirtyEnvQ.set('el', 'foo');
    dirtyEnvQ.set('tf', 'open');
    expect(decodeMixedDuel(dirtyEnvQ).errors).toEqual([]);
    expect(decodeMixedDuel(dirtyEnvQ).input.elevation).toBeUndefined();
    expect(decodeMixedDuel(dirtyEnvQ).input.terrain).toBeUndefined();
    expect(mixedRawEnvDirty(dirtyEnvQ)).toBe(true);
    const dupEnvQ = encodeMixedDuel(envMix);
    dupEnvQ.append('el', 'b');
    expect(decodeMixedDuel(dupEnvQ).errors).toEqual([]);
    expect(decodeMixedDuel(dupEnvQ).input.elevation).toBeUndefined();
    expect(mixedRawEnvDirty(dupEnvQ)).toBe(true);

    const swappedEnvMix = swapMixedDuelInput({ ...envMix, staggered: 'a' });
    expect(swappedEnvMix.elevation).toBe('b');
    expect(swappedEnvMix.terrain).toBe('chokepoint');
    expect(swappedEnvMix.staggered).toBe('b');
    expect(swapMixedDuelInput(swappedEnvMix)).toEqual({ ...envMix, staggered: 'a' });
    expect('elevation' in swapMixedDuelInput(sampleMix())).toBe(false);

    const swappedSingleEnv = swapSingleDuelParams(
      new URLSearchParams('a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=20&nb=10&el=a&tf=s'),
      a,
      b,
      decodeDuelParams(new URLSearchParams('m=n&na=20&nb=10')),
    );
    expect([swappedSingleEnv.get('el'), swappedSingleEnv.get('tf'), swappedSingleEnv.get('sf')]).toEqual(['b', null, 'ab']);

    const enteredMixEnv = buildEnterMixedParams(a, b, 'n', { na: 10, nb: 10, cntA: 10, cntB: 10 }, { a: false, b: false }, undefined, false, {
      elevation: 'a',
      terrain: 'open',
      staggered: 'ab',
    });
    expect([enteredMixEnv.get('el'), enteredMixEnv.get('tf'), enteredMixEnv.get('sf')]).toEqual(['a', null, 'ab']);
    const enteredMix1v1 = buildEnterMixedParams(a, b, '1', { na: 10, nb: 10, cntA: 1, cntB: 1 }, { a: false, b: false }, undefined, false, {
      elevation: 'b',
      terrain: 'chokepoint',
      staggered: 'a',
    });
    expect([enteredMix1v1.get('el'), enteredMix1v1.get('tf'), enteredMix1v1.get('sf')]).toEqual(['b', null, null]);
    expect([buildExitSingleDuelParams(CORE, envMix, nonSplashExitView, 'n').get('el'), buildExitSingleDuelParams(CORE, envMix, nonSplashExitView, 'n').get('tf')]).toEqual(['a', 'c']);
    expect([buildExitSingleDuelParams(CORE, envMix, nonSplashExitView, '1').get('el'), buildExitSingleDuelParams(CORE, envMix, nonSplashExitView, '1').get('tf')]).toEqual(['a', null]);
  });
});
