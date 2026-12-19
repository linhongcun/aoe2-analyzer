import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  adjustedDuelNumericParams,
  canonDuelEnv,
  canonDuelFriendlyFire,
  canonDuelParams,
  canonDuelSeed,
  decodeDuelEnv,
  decodeDuelFriendlyFire,
  decodeDuelParams,
  decodeDuelSeed,
  DUEL_DEFAULT_SEED,
  parseDuelNumericInput,
  type DuelNumericKey,
  type DuelParams,
} from '../../src/domain/duelParams';
import type { Mode } from '../../src/domain/duelState';
import { DEFAULT_MIN, DEFAULT_VILS } from '../../src/domain/realCost';
import { SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d/types';
import { buildEnterMixedParams } from '../../src/features/duel/logic/duelKiteView';
import {
  activeDuelNumericErrors,
  readLinkAdjustedParams,
  resolveDuelMixedHint,
  swapDuelNumericDrafts,
  syncDuelDraftBundle,
} from '../../src/features/duel/logic/duelNumericDraft';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { swapSingleDuelParams } from '../../src/features/duel/logic/duelSwap';
import { SIM_CTX as ctx } from './helpers/coreContext';

const q = (s: string) => new URLSearchParams(s);
const KEYS = ['na', 'nb', 'bud', 'vil', 'min'] as const;
const MODES: (string | null)[] = [null, '', '1', 'n', 'r', 'w', 't', 'x', 'N', 'R', 'W', '11', ' n'];
const NUMS: (string | null)[] = [
  null, '', ' ', '0', '-0', '1', '2', '9', '10', '11', '99', '100', '101', '119', '120', '121', '199', '200', '201',
  '2999', '3000', '3001', '99999', '100000', '100001', '0.5', '1.5', '10.9', '199.9', '200.4', '-1', '-5', '-200',
  'abc', '12abc', '1e3', '1e9', '0x10', 'Infinity', '-Infinity', 'NaN', ' 7 ', '+8', '０',
];

function referenceDecode(sp: URLSearchParams) {
  const mode = (['1', 'n', 'r', 'w', 't'].includes(sp.get('m') ?? '') ? sp.get('m') : '1') as Mode;
  return {
    mode,
    na: Math.max(1, Math.min(200, Math.floor(Number(sp.get('na'))) || 10)),
    nb: Math.max(1, Math.min(200, Math.floor(Number(sp.get('nb'))) || 10)),
    bud: Math.max(100, Math.min(100000, Math.floor(Number(sp.get('bud'))) || 3000)),
    vils: Math.max(1, Math.min(200, Math.floor(Number(sp.get('vil'))) || DEFAULT_VILS)),
    mins: Math.max(1, Math.min(120, Math.floor(Number(sp.get('min'))) || DEFAULT_MIN)),
  };
}

function referenceCanon(canon: URLSearchParams, { mode, na, nb, bud, vils, mins }: DuelParams) {
  if (mode === 'r' || mode === 'w') canon.set('bud', String(bud));
  if (mode === 't' && vils !== DEFAULT_VILS) canon.set('vil', String(vils));
  else canon.delete('vil');
  if (mode === 't' && mins !== DEFAULT_MIN) canon.set('min', String(mins));
  else canon.delete('min');
  if (mode === 'n') {
    canon.set('na', String(na));
    canon.set('nb', String(nb));
  }
  return canon.toString();
}

function* combos(count: number) {
  let seed = 281;
  const next = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let i = 0; i < count; i++) {
    const parts: [string, string][] = [];
    const m = MODES[next(MODES.length)]!;
    if (m !== null) parts.push(['m', m]);
    for (const k of KEYS) {
      const v = NUMS[next(NUMS.length)]!;
      if (v !== null) parts.push([k, v]);
    }
    if (next(2)) parts.unshift(['a', '569.Franks.4.f.']);
    if (next(2)) parts.push(['b', '359.Japanese.3..']);
    if (next(3) === 0) parts.push(['be', '1']);
    for (let j = parts.length - 1; j > 0; j--) {
      const r = next(j + 1);
      [parts[j], parts[r]] = [parts[r]!, parts[j]!];
    }
    yield new URLSearchParams(parts);
  }
}

describe('Duel URL 数值参数、草稿与环境/种子/友伤编解码', () => {
  it('单参数全笛卡尔积与 5000 组伪随机组合对照、写回不修改入参', () => {
    for (const m of MODES) {
      for (const k of KEYS) {
        for (const v of NUMS) {
          const sp = new URLSearchParams();
          if (m !== null) sp.set('m', m);
          if (v !== null) sp.set(k, v);
          const p = decodeDuelParams(sp);
          expect(p, sp.toString()).toEqual(referenceDecode(sp));
          expect(canonDuelParams(new URLSearchParams(sp), p).toString(), sp.toString()).toBe(referenceCanon(new URLSearchParams(sp), p));
        }
      }
    }
    for (const sp of combos(5000)) {
      const p = decodeDuelParams(sp);
      expect(p, sp.toString()).toEqual(referenceDecode(sp));
      expect(canonDuelParams(new URLSearchParams(sp), p).toString(), sp.toString()).toBe(referenceCanon(new URLSearchParams(sp), p));
    }
    const base = q('m=t&vil=10&min=30&na=3');
    const before = base.toString();
    canonDuelParams(base, decodeDuelParams(base));
    expect(base.toString()).toBe(before);
  });

  it('decodeDuelParams / canonDuelParams 边界、parseDuelNumericInput 与 adjustedDuelNumericParams', () => {
    const D = { mode: '1', na: 10, nb: 10, bud: 3000, vils: DEFAULT_VILS, mins: DEFAULT_MIN };
    expect([decodeDuelParams(q('')), DEFAULT_VILS, DEFAULT_MIN]).toEqual([D, 10, 10]);
    for (const m of ['1', 'n', 'r', 'w', 't']) expect(decodeDuelParams(q(`m=${m}`)).mode).toBe(m);
    for (const m of ['', 'x', 'N', 'R', 'W', '11', '%20n', '0']) expect(decodeDuelParams(q(`m=${m}`)).mode).toBe('1');
    expect(decodeDuelParams(q('na=1.5&nb=0.5&bud=2500.5&vil=12.9&min=0.5'))).toMatchObject({ na: 1, nb: 10, bud: 2500, vils: 12, mins: DEFAULT_MIN });
    expect(decodeDuelParams(q('na=%207%20&nb=%2B8&bud=0x1000'))).toMatchObject({ na: 7, nb: 8, bud: 4096 });

    const validInputs: readonly [DuelNumericKey, string, number][] = [
      ['na', '1', 1], ['na', '200', 200], ['nb', '1', 1], ['nb', '200', 200],
      ['bud', '100', 100], ['bud', '100000', 100000], ['vil', '1', 1], ['vil', '200', 200], ['min', '1', 1], ['min', '120', 120],
    ];
    for (const [k, raw, want] of validInputs) expect(parseDuelNumericInput(k, raw)).toBe(want);
    const badRaw = ['', ' ', '0', '-0', '01', '-1', '1.5', '1e3', '0x10', ' 10 ', '+10', '１０', 'abc', 'NaN', 'Infinity'];
    for (const k of KEYS) for (const r of badRaw) expect(parseDuelNumericInput(k, r)).toBeNull();
    expect([parseDuelNumericInput('na', '201'), parseDuelNumericInput('bud', '99'), parseDuelNumericInput('bud', '100001'), parseDuelNumericInput('vil', '201'), parseDuelNumericInput('min', '121')]).toEqual([
      null, null, null, null, null,
    ]);

    const detect = (s: string) => adjustedDuelNumericParams(q(s), decodeDuelParams(q(s)));
    expect(detect('m=n&na=0&nb=201')).toEqual([{ key: 'na', value: 10 }, { key: 'nb', value: 200 }]);
    expect(detect('m=r&bud=100.5')).toEqual([{ key: 'bud', value: 100 }]);
    expect(detect('m=t&vil=12.9&min=0x10')).toEqual([{ key: 'vil', value: 12 }, { key: 'min', value: 16 }]);
    for (const clean of ['m=1&na=0&nb=201&vil=0', 'm=n&na=10&nb=200', 'm=r&bud=3000', 'm=t&vil=10&min=10', 'm=t&bud=50&vil=25']) {
      expect(detect(clean), clean).toEqual([]);
    }
    const canon = (s: string) => canonDuelParams(q(s), decodeDuelParams(q(s))).toString();
    expect([canon('a=1&m=1&vil=20&min=30'), canon('m=n&nb=999&na=x'), canon('bud=5&m=r'), canon('m=t&vil=10&min=10'), canon('m=t&vil=12.7&min=500')]).toEqual([
      'a=1&m=1', 'm=n&nb=200&na=10', 'bud=100&m=r', 'm=t', 'm=t&vil=12&min=120',
    ]);
  });

  it('duelNumericDraft 草稿同步、m=w 互换与切入混编、seed / ff / el / tf 编解码', () => {
    const bundle = { mode: 'n' as const, search: '?m=n&a=1', fromSearch: '?m=n&a=0', values: { na: '1.5' } };
    expect(syncDuelDraftBundle(bundle, false, 'REPLACE', '?m=n&a=0', '?m=n&a=1', 'n')).toBe(bundle);
    const hop1 = syncDuelDraftBundle(bundle, true, 'REPLACE', '?m=n&a=1', '?m=n&a=2', 'n');
    expect(hop1).toEqual({ mode: 'n', search: '?m=n&a=2', fromSearch: '?m=n&a=1', values: { na: '1.5' } });
    expect([
      syncDuelDraftBundle(bundle, true, 'PUSH', '?m=n&a=1', '?m=n&a=1', 'n'),
      syncDuelDraftBundle(bundle, true, 'POP', '?m=n&a=1', '?m=n&a=1', 'n'),
      syncDuelDraftBundle(bundle, true, 'REPLACE', '?m=r&bud=3000', '?m=r&bud=3000', 'r'),
    ]).toEqual([null, null, null]);
    expect([swapDuelNumericDrafts('n', { na: '0', nb: '201' }), swapDuelNumericDrafts('r', { bud: '50' })]).toEqual([{ na: '201', nb: '0' }, { bud: '50' }]);
    expect([
      activeDuelNumericErrors('n', { nb: '201', na: '0' }).map((e) => e.errorId),
      activeDuelNumericErrors('t', { min: '2.5', vil: '' }).map((e) => e.errorId),
      resolveDuelMixedHint(true, false), resolveDuelMixedHint(false, true), resolveDuelMixedHint(true, true),
      readLinkAdjustedParams([{ key: 'na', value: 10 }, { key: 'bad', value: 1 }, { key: 'nb', value: 1.5 }]),
    ]).toEqual([
      ['duel-na-error', 'duel-nb-error'], ['duel-vil-error', 'duel-min-error'],
      '请先修正不可用单位，再进入混编。', '请先修正无效数值，再进入混编。', '请先修正不可用单位和无效数值，再进入混编。', [{ key: 'na', value: 10 }],
    ]);

    // m=w 加权性价比、互换与切入混编
    expect([decodeDuelParams(q('m=w&bud=2586')).mode, canonDuelParams(q('m=w&bud=50'), decodeDuelParams(q('m=w&bud=50'))).toString()]).toEqual(['w', 'm=w&bud=100']);
    const a = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, 569);
    const b = resolve(ctx, CORE.unitById, { uid: 359, civ: 'Byzantines', age: 4, techs: 'f' }, 359);
    if (isUnavail(a) || isUnavail(b)) throw new Error('unexpected unavailable');
    const sp = q('a=569.Franks.4.f&b=359.Byzantines.4.f&m=w&bud=2586');
    const sw = swapSingleDuelParams(sp, a, b, decodeDuelParams(sp));
    expect([sw.get('m'), sw.get('bud'), sw.get('a'), sw.get('b')]).toEqual(['w', '2586', '359.Byzantines.4.f', '569.Franks.4.f']);
    const mixed = buildEnterMixedParams(a, b, 'w', { na: 10, nb: 10, cntA: 18, cntB: 60 }, { a: false, b: false });
    expect([JSON.parse(mixed.get('ma')!).rows, JSON.parse(mixed.get('mb')!).rows]).toEqual([[{ uid: '569', qty: '18' }], [{ uid: '359', qty: '60' }]]);

    // seed, ff, el, tf
    expect([DUEL_DEFAULT_SEED, decodeDuelSeed(q('')), decodeDuelSeed(q('seed=12345')), decodeDuelSeed(q('seed=1001&seed=1002'))]).toEqual([
      SIM2D_DEFAULT_SEED, SIM2D_DEFAULT_SEED, 12345, SIM2D_DEFAULT_SEED,
    ]);
    for (const bad of ['', '0', '-5', '1.5', 'abc', '999999999999']) expect(decodeDuelSeed(q(`seed=${bad}`))).toBe(DUEL_DEFAULT_SEED);
    expect([canonDuelSeed(q('m=n&seed=188329'), DUEL_DEFAULT_SEED).toString(), canonDuelSeed(q('m=n'), 54321).toString()]).toEqual(['m=n', 'm=n&seed=54321']);

    expect([decodeDuelFriendlyFire(q('')), decodeDuelFriendlyFire(q('ff=0')), decodeDuelFriendlyFire(q('ff=0&ff=0'))]).toEqual([true, false, true]);
    for (const bad of ['1', 'true', 'false', 'abc', '']) expect(decodeDuelFriendlyFire(q(`ff=${bad}`))).toBe(true);
    expect([canonDuelFriendlyFire(q('m=n&ff=0'), false, true).toString(), canonDuelFriendlyFire(q('m=n&ff=0'), false, false).toString()]).toEqual(['m=n&ff=0', 'm=n']);

    expect([decodeDuelEnv(q('')), decodeDuelEnv(q('el=a&tf=s')), decodeDuelEnv(q('el=b&tf=c')), decodeDuelEnv(q('el=a&el=b'))]).toEqual([
      { elevation: 'flat', terrainFormation: 'open' },
      { elevation: 'a', terrainFormation: 'staggered' },
      { elevation: 'b', terrainFormation: 'chokepoint' },
      { elevation: 'flat', terrainFormation: 'open' },
    ]);
    expect([
      canonDuelEnv(q('m=n'), { elevation: 'a', terrainFormation: 'staggered' }, true).toString(),
      canonDuelEnv(q('m=1&el=a&tf=c'), { elevation: 'a', terrainFormation: 'chokepoint' }, false).toString(),
    ]).toEqual(['m=n&el=a&tf=s', 'm=1&el=a']);
  });
});
