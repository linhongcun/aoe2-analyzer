import { readFileSync } from 'node:fs';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS CI 策略脚本
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { CORE } from '../../src/data/core';
import {
  adjustedDuelNumericParams, canonDuelEnv, canonDuelFriendlyFire, canonDuelParams, canonDuelSeed,
  decodeDuelEnv, decodeDuelFriendlyFire, decodeDuelParams, decodeDuelSeed, DUEL_DEFAULT_SEED,
  parseDuelNumericInput, type DuelNumericKey, type DuelParams,
} from '../../src/domain/duelParams';
import type { Mode } from '../../src/domain/duelState';
import type { MixedSideInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { DEFAULT_MIN, DEFAULT_VILS } from '../../src/domain/realCost';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../src/domain/sim2d';
import { DuelConfigShare } from '../../src/features/duel/components/DuelConfigShare';
import { Group } from '../../src/features/duel/components/DuelResults';
import { layoutDuelHitPoints, OneTimeline } from '../../src/features/duel/components/DuelTimeline';
import { MixedStaticBuildingFallback } from '../../src/features/duel/components/MixedStaticBuildingFallback';
import {
  buildMixedSummaryViewModel, formatCostParts, isMixedTechErrorField,
  mixedSideInvestment, singleInvestmentDetailText, singleSideInvestment,
} from '../../src/features/duel/logic/duelInvestment';
import { buildEnterMixedParams } from '../../src/features/duel/logic/duelKiteView';
import {
  createDuelModeMemory, markDuelInternalNavigation, memoryDecodedDuelParams, reconcileDuelModeMemory,
  recordDuelNumericEdit, recordMixedFirstRowsAsGroup, seedDuelModeMemory,
  setMixedEntryQuantities, setMixedRowQtySource, swapDuelGroupMemory,
} from '../../src/features/duel/logic/duelModeMemory';
import {
  activeDuelNumericErrors, readLinkAdjustedParams, resolveDuelMixedHint,
  swapDuelNumericDrafts, syncDuelDraftBundle,
} from '../../src/features/duel/logic/duelNumericDraft';
import { duelOutcomeTitle, finalReading } from '../../src/features/duel/logic/duelOutcomeCopy';
import { chooseReplayReviewFocus, decideReplayReviewScroll, replayReviewScrollBehavior, type ReplayReviewGeometry } from '../../src/features/duel/logic/replayReview';
import { shareDurationLabel } from '../../src/features/duel/logic/duelResultHelpers';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { summarizeSim2dGroup } from '../../src/features/duel/logic/duelSummary';
import { swapSingleDuelParams } from '../../src/features/duel/logic/duelSwap';
import { formatGameSeconds } from '../../src/features/duel/logic/duelTime';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveExitDroppedTechs, resolveExitRetainedTechs, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import {
  aggregateMixedTechFieldErrors, analyzeMixedTechIssues, mixedObjectChangeHint, removeMixedInapplicableTechs,
} from '../../src/features/duel/logic/mixedInvalidTechs';
import {
  buildSim2dKiteSummary, buildSim2dRowInput, deriveSim2dOpeningSummary,
  formatSim2dFallback, formatSim2dWorkerErrorFallback, sampleSim2dOneHitTimes, type DuelResolvedOutcome,
} from '../../src/features/duel/logic/sim2dAdapter';
import { costBreakdownParts, formatCostBreakdown, getSim2dFrameLossBreakdown } from '../../src/features/duel/logic/sim2dFrameCost';
import { buildSim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { SIM_CTX as ctx } from './helpers/coreContext';

const q = (s: string) => new URLSearchParams(s);
const KEYS = ['na', 'nb', 'bud', 'vil', 'min'] as const;
const MODES: (string | null)[] = [null, '', '1', 'n', 'r', 'w', 't', 'x', 'N', 'R', 'W', '11', ' n'];
const NUMS: (string | null)[] = [
  null, '', ' ', '0', '-0', '1', '2', '9', '10', '11', '99', '100', '101', '119', '120', '121', '199', '200', '201',
  '2999', '3000', '3001', '99999', '100000', '100001', '0.5', '1.5', '10.9', '199.9', '200.4', '-1', '-5', '-200',
  'abc', '12abc', '1e3', '1e9', '0x10', 'Infinity', '-Infinity', 'NaN', ' 7 ', '+8', '０',
];

const mustResolve = (uid: number, civ: string): Resolved => {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid}/${civ}`);
  return r;
};

const franks531Input = (): MixedSideInput => ({
  civ: 'Franks', age: '4', techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'],
  rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }],
});

const referenceDecode = (sp: URLSearchParams) => ({
  mode: (['1', 'n', 'r', 'w', 't'].includes(sp.get('m') ?? '') ? sp.get('m') : '1') as Mode,
  na: Math.max(1, Math.min(200, Math.floor(Number(sp.get('na'))) || 10)),
  nb: Math.max(1, Math.min(200, Math.floor(Number(sp.get('nb'))) || 10)),
  bud: Math.max(100, Math.min(100000, Math.floor(Number(sp.get('bud'))) || 3000)),
  vils: Math.max(1, Math.min(200, Math.floor(Number(sp.get('vil'))) || DEFAULT_VILS)),
  mins: Math.max(1, Math.min(120, Math.floor(Number(sp.get('min'))) || DEFAULT_MIN)),
});

function referenceCanon(canon: URLSearchParams, { mode, na, nb, bud, vils, mins }: DuelParams) {
  if (mode === 'r' || mode === 'w') canon.set('bud', String(bud));
  if (mode === 't' && vils !== DEFAULT_VILS) canon.set('vil', String(vils)); else canon.delete('vil');
  if (mode === 't' && mins !== DEFAULT_MIN) canon.set('min', String(mins)); else canon.delete('min');
  if (mode === 'n') { canon.set('na', String(na)); canon.set('nb', String(nb)); }
  return canon.toString();
}

function* combos(count: number) {
  let seed = 281;
  const next = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  for (let i = 0; i < count; i++) {
    const parts: [string, string][] = [];
    const m = MODES[next(MODES.length)]!;
    if (m !== null) parts.push(['m', m]);
    for (const k of KEYS) { const v = NUMS[next(NUMS.length)]!; if (v !== null) parts.push([k, v]); }
    if (next(2)) parts.unshift(['a', '569.Franks.4.f.']);
    if (next(2)) parts.push(['b', '359.Japanese.3..']);
    if (next(3) === 0) parts.push(['be', '1']);
    for (let j = parts.length - 1; j > 0; j--) { const r = next(j + 1); [parts[j], parts[r]] = [parts[r]!, parts[j]!]; }
    yield new URLSearchParams(parts);
  }
}

describe('Duel URL 数值参数、草稿与环境/种子/友伤编解码', () => {
  it('单参数全笛卡尔积与 5000 组伪随机组合对照、写回不修改入参', () => {
    for (const m of MODES) for (const k of KEYS) for (const v of NUMS) {
      const sp = new URLSearchParams();
      if (m !== null) sp.set('m', m);
      if (v !== null) sp.set(k, v);
      const p = decodeDuelParams(sp);
      expect(p, sp.toString()).toEqual(referenceDecode(sp));
      expect(canonDuelParams(new URLSearchParams(sp), p).toString(), sp.toString()).toBe(referenceCanon(new URLSearchParams(sp), p));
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
    expect([decodeDuelParams(q('')), DEFAULT_VILS, DEFAULT_MIN]).toEqual([
      { mode: '1', na: 10, nb: 10, bud: 3000, vils: DEFAULT_VILS, mins: DEFAULT_MIN }, 10, 10,
    ]);
    for (const m of ['1', 'n', 'r', 'w', 't']) expect(decodeDuelParams(q(`m=${m}`)).mode).toBe(m);
    for (const m of ['', 'x', 'N', 'R', 'W', '11', '%20n', '0']) expect(decodeDuelParams(q(`m=${m}`)).mode).toBe('1');
    expect(decodeDuelParams(q('na=1.5&nb=0.5&bud=2500.5&vil=12.9&min=0.5'))).toMatchObject({ na: 1, nb: 10, bud: 2500, vils: 12, mins: DEFAULT_MIN });
    expect(decodeDuelParams(q('na=%207%20&nb=%2B8&bud=0x1000'))).toMatchObject({ na: 7, nb: 8, bud: 4096 });

    const validInputs: readonly [DuelNumericKey, string, number][] = [
      ['na', '1', 1], ['na', '200', 200], ['nb', '1', 1], ['nb', '200', 200],
      ['bud', '100', 100], ['bud', '100000', 100000], ['vil', '1', 1], ['vil', '200', 200], ['min', '1', 1], ['min', '120', 120],
    ];
    for (const [k, raw, want] of validInputs) expect(parseDuelNumericInput(k, raw)).toBe(want);
    for (const k of KEYS) for (const r of ['', ' ', '0', '-0', '01', '-1', '1.5', '1e3', '0x10', ' 10 ', '+10', '１０', 'abc', 'NaN', 'Infinity']) {
      expect(parseDuelNumericInput(k, r)).toBeNull();
    }
    expect([['na', '201'], ['bud', '99'], ['bud', '100001'], ['vil', '201'], ['min', '121']].map(([k, r]) => parseDuelNumericInput(k as DuelNumericKey, r!))).toEqual([
      null, null, null, null, null,
    ]);

    const detect = (s: string) => adjustedDuelNumericParams(q(s), decodeDuelParams(q(s)));
    expect([detect('m=n&na=0&nb=201'), detect('m=r&bud=100.5'), detect('m=t&vil=12.9&min=0x10')]).toEqual([
      [{ key: 'na', value: 10 }, { key: 'nb', value: 200 }], [{ key: 'bud', value: 100 }], [{ key: 'vil', value: 12 }, { key: 'min', value: 16 }],
    ]);
    for (const clean of ['m=1&na=0&nb=201&vil=0', 'm=n&na=10&nb=200', 'm=r&bud=3000', 'm=t&vil=10&min=10', 'm=t&bud=50&vil=25']) {
      expect(detect(clean), clean).toEqual([]);
    }
    const canon = (s: string) => canonDuelParams(q(s), decodeDuelParams(q(s))).toString();
    expect(['a=1&m=1&vil=20&min=30', 'm=n&nb=999&na=x', 'bud=5&m=r', 'm=t&vil=10&min=10', 'm=t&vil=12.7&min=500'].map(canon)).toEqual([
      'a=1&m=1', 'm=n&nb=200&na=10', 'bud=100&m=r', 'm=t', 'm=t&vil=12&min=120',
    ]);
  });

  it('duelNumericDraft 草稿同步、m=w 互换与切入混编、seed / ff / el / tf 编解码', () => {
    const bundle = { mode: 'n' as const, search: '?m=n&a=1', fromSearch: '?m=n&a=0', values: { na: '1.5' } };
    expect(syncDuelDraftBundle(bundle, false, 'REPLACE', '?m=n&a=0', '?m=n&a=1', 'n')).toBe(bundle);
    expect(syncDuelDraftBundle(bundle, true, 'REPLACE', '?m=n&a=1', '?m=n&a=2', 'n')).toEqual({
      mode: 'n', search: '?m=n&a=2', fromSearch: '?m=n&a=1', values: { na: '1.5' },
    });
    expect([
      syncDuelDraftBundle(bundle, true, 'PUSH', '?m=n&a=1', '?m=n&a=1', 'n'),
      syncDuelDraftBundle(bundle, true, 'POP', '?m=n&a=1', '?m=n&a=1', 'n'),
      syncDuelDraftBundle(bundle, true, 'REPLACE', '?m=r&bud=3000', '?m=r&bud=3000', 'r'),
      swapDuelNumericDrafts('n', { na: '0', nb: '201' }), swapDuelNumericDrafts('r', { bud: '50' }),
      activeDuelNumericErrors('n', { nb: '201', na: '0' }).map((e) => e.errorId),
      activeDuelNumericErrors('t', { min: '2.5', vil: '' }).map((e) => e.errorId),
      resolveDuelMixedHint(true, false), resolveDuelMixedHint(false, true), resolveDuelMixedHint(true, true),
      readLinkAdjustedParams([{ key: 'na', value: 10 }, { key: 'bad', value: 1 }, { key: 'nb', value: 1.5 }]),
    ]).toEqual([
      null, null, null, { na: '201', nb: '0' }, { bud: '50' },
      ['duel-na-error', 'duel-nb-error'], ['duel-vil-error', 'duel-min-error'],
      '请先修正不可用单位，再进入混编。', '请先修正无效数值，再进入混编。', '请先修正不可用单位和无效数值，再进入混编。', [{ key: 'na', value: 10 }],
    ]);

    expect([decodeDuelParams(q('m=w&bud=2586')).mode, canonDuelParams(q('m=w&bud=50'), decodeDuelParams(q('m=w&bud=50'))).toString()]).toEqual(['w', 'm=w&bud=100']);
    const a = mustResolve(569, 'Franks');
    const b = mustResolve(359, 'Byzantines');
    const sp = q('a=569.Franks.4.f&b=359.Byzantines.4.f&m=w&bud=2586');
    const sw = swapSingleDuelParams(sp, a, b, decodeDuelParams(sp));
    expect([sw.get('m'), sw.get('bud'), sw.get('a'), sw.get('b')]).toEqual(['w', '2586', '359.Byzantines.4.f', '569.Franks.4.f']);
    const mixed = buildEnterMixedParams(a, b, 'w', { na: 10, nb: 10, cntA: 18, cntB: 60 }, { a: false, b: false });
    expect([JSON.parse(mixed.get('ma')!).rows, JSON.parse(mixed.get('mb')!).rows]).toEqual([[{ uid: '569', qty: '18' }], [{ uid: '359', qty: '60' }]]);

    expect([DUEL_DEFAULT_SEED, decodeDuelSeed(q('')), decodeDuelSeed(q('seed=12345')), decodeDuelSeed(q('seed=1001&seed=1002'))]).toEqual([
      SIM2D_DEFAULT_SEED, SIM2D_DEFAULT_SEED, 12345, SIM2D_DEFAULT_SEED,
    ]);
    for (const bad of ['', '0', '-5', '1.5', 'abc', '999999999999']) expect(decodeDuelSeed(q(`seed=${bad}`))).toBe(DUEL_DEFAULT_SEED);
    expect([canonDuelSeed(q('m=n&seed=188329'), DUEL_DEFAULT_SEED).toString(), canonDuelSeed(q('m=n'), 54321).toString()]).toEqual(['m=n', 'm=n&seed=54321']);

    expect([decodeDuelFriendlyFire(q('')), decodeDuelFriendlyFire(q('ff=0')), decodeDuelFriendlyFire(q('ff=0&ff=0'))]).toEqual([true, false, true]);
    for (const bad of ['1', 'true', 'false', 'abc', '']) expect(decodeDuelFriendlyFire(q(`ff=${bad}`))).toBe(true);
    expect([canonDuelFriendlyFire(q('m=n&ff=0'), false, true).toString(), canonDuelFriendlyFire(q('m=n&ff=0'), false, false).toString()]).toEqual(['m=n&ff=0', 'm=n']);

    expect([decodeDuelEnv(q('')), decodeDuelEnv(q('el=a&tf=s')), decodeDuelEnv(q('el=b&tf=c')), decodeDuelEnv(q('el=a&el=b'))]).toEqual([
      { elevation: 'flat', terrainFormation: 'open' }, { elevation: 'a', terrainFormation: 'staggered' },
      { elevation: 'b', terrainFormation: 'chokepoint' }, { elevation: 'flat', terrainFormation: 'open' },
    ]);
    expect([
      canonDuelEnv(q('m=n'), { elevation: 'a', terrainFormation: 'staggered' }, true).toString(),
      canonDuelEnv(q('m=1&el=a&tf=c'), { elevation: 'a', terrainFormation: 'chokepoint' }, false).toString(),
    ]).toEqual(['m=n&el=a&tf=s', 'm=1&el=a']);
  });
});

describe('单位 PK 四模式记忆、导航/互换与混编投入读数', () => {
  it('四模式独立记忆、混编回写、URL 优先级、导航幂等与互换', () => {
    const mem = createDuelModeMemory();
    for (const [k, v] of [['na', 7], ['nb', 10], ['bud', 1500], ['vil', 9], ['min', 8]] as const) recordDuelNumericEdit(mem, k, v);
    const base = { na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 };
    expect(memoryDecodedDuelParams(mem, { mode: 'n', ...base })).toMatchObject({ na: 7, nb: 10 });
    expect(memoryDecodedDuelParams(mem, { mode: 'r', ...base })).toMatchObject({ bud: 1500 });
    expect(memoryDecodedDuelParams(mem, { mode: 't', ...base })).toMatchObject({ vils: 9, mins: 8 });

    const dec = (s: string) => memoryDecodedDuelParams(mem, decodeDuelParams(q(s)), q(s));
    expect([dec('m=n'), dec('m=n&na=18&nb=12'), dec('m=n&na=0&nb=201')]).toMatchObject([{ na: 7, nb: 10 }, { na: 18, nb: 12 }, { na: 10, nb: 200 }]);
    swapDuelGroupMemory(mem);
    expect(mem.group).toEqual({ na: 10, nb: 7, source: 'manual' });
    swapDuelGroupMemory(mem);
    expect(mem.group).toEqual({ na: 7, nb: 10, source: 'manual' });

    const m2 = createDuelModeMemory();
    setMixedEntryQuantities(m2, 'r', 11, 25);
    expect(m2.mixedQty).toMatchObject({ a: { qty: '11', source: 'budget' }, b: { qty: '25', source: 'budget' } });
    setMixedRowQtySource(m2, 'a', '12');
    const mixedCfg = {
      rule: 'frontline-v3', data: 'test',
      a: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '12' }] },
      b: { civ: 'Japanese', age: '4', techs: [], rows: [{ uid: '359', qty: '25' }] },
    };
    expect([recordMixedFirstRowsAsGroup(m2, mixedCfg), m2.group]).toEqual([true, { na: 12, nb: 25, source: 'mixed' }]);

    const target = q('m=1&a=569.Franks.4.&b=569.Franks.4.');
    const before = q('m=mix&a=569.Franks.4.f&b=569.Franks.4.f');
    reconcileDuelModeMemory(m2, before, 'PUSH', 'entry-0', 2);
    recordMixedFirstRowsAsGroup(m2, mixedCfg);
    recordDuelNumericEdit(m2, 'bud', 1500);
    markDuelInternalNavigation(m2, target);
    reconcileDuelModeMemory(m2, before, 'PUSH', 'entry-0', 2);
    reconcileDuelModeMemory(m2, before, 'REPLACE', 'entry-0', 2);
    expect(m2.internalTarget).toBe(target.toString());
    for (let i = 0; i < 4; i++) reconcileDuelModeMemory(m2, target, 'PUSH', 'entry-1', 3);
    expect([m2.group, m2.budget]).toEqual([{ na: 12, nb: 25, source: 'mixed' }, { value: 1500, source: 'manual' }]);
    reconcileDuelModeMemory(m2, target, 'POP', 'entry-2', 4);
    expect(m2.group).toEqual({ na: 10, nb: 10, source: 'default' });

    const m3 = createDuelModeMemory();
    seedDuelModeMemory(m3, q('m=t&vil=9&min=8'));
    expect(m3.time).toEqual({ vils: 9, mins: 8, source: 'link' });
    seedDuelModeMemory(m3, q('m=r&bud=1500'));
    expect([m3.budget, m3.time]).toEqual([{ value: 1500, source: 'link' }, { vils: 10, mins: 10, source: 'default' }]);

    const m4 = createDuelModeMemory();
    const fr = q('m=1&a=569.Franks.4.f&b=359.Japanese.4.f');
    const br = q('m=n&a=531.Britons.4.f&b=359.Japanese.4.f&na=7&nb=10');
    reconcileDuelModeMemory(m4, fr, 'POP', 'default', 0);
    reconcileDuelModeMemory(m4, br, 'PUSH', 'default', 1);
    recordDuelNumericEdit(m4, 'bud', 1500);
    reconcileDuelModeMemory(m4, fr, 'POP', 'default', 0);
    expect([m4.group, m4.budget, m4.time]).toEqual([
      { na: 10, nb: 10, source: 'default' }, { value: 3000, source: 'default' }, { vils: 10, mins: 10, source: 'default' },
    ]);
  });

  it('单兵/成对批计费、混编野战/建筑/驻军/圣物分列、非法侧拒算与摘要视图', () => {
    const pal = mustResolve(569, 'Franks');
    expect([singleSideInvestment(pal, 'n', 11, null)!.rawTotal, singleSideInvestment(pal, 'r', 11, 11)!.rawTotal]).toEqual([1485, 1485]);
    const bw = mustResolve(2581, 'Tupi');
    const [one, eleven] = [singleSideInvestment(bw, '1', 1, null)!, singleSideInvestment(bw, 'n', 11, null)!];
    expect([one.batches, one.rawTotal, singleInvestmentDetailText(one, '1'), eleven.batches, eleven.rawTotal, singleInvestmentDetailText(eleven, 'n')]).toEqual([
      1, 85, '1 批计费', 6, 510, '6 批计费',
    ]);

    const invOf = (input: MixedSideInput) => mixedSideInvestment(resolveMixedSide(ctx, CORE, input, 'a'), input);
    const fbInv = invOf({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5' }] }] });
    expect([fbInv.complete, fbInv.field.total, fbInv.total.total]).toEqual([true, 1350, fbInv.field.total + fbInv.buildings.total + fbInv.garrison.total]);
    expect(invOf({ civ: 'Tupi', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '2581', qty: '5' }] }] })).toMatchObject({
      complete: true, field: { total: 0 }, garrison: { total: 255 },
    });
    expect(invOf({ civ: 'Armenians', age: '4', techs: [], rows: [], buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }] })).toMatchObject({
      complete: true, buildings: { total: 200 }, garrison: { total: 0 }, total: { total: 200 },
    });

    const badSides: MixedSideInput[] = [
      { civ: 'Franks', age: '4', techs: [], rows: [] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '', qty: '' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '', qty: '1' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '0' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '201' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '120' }, { uid: '6', qty: '90' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '569', qty: '5' }] },
      { civ: 'Franks', age: '2', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' }] },
      { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '21', entry: 'enter' }] }] },
    ];
    for (const bad of badSides) expect(invOf(bad).complete).toBe(false);

    expect(['mix-a-techs', 'mix-a-invalid-tech-summary', 'mix-b-tech-conditions-summary', 'mix-a-qty-0'].map(isMixedTechErrorField)).toEqual([true, true, true, false]);
    expect([
      formatCostParts({ Food: 600, Wood: 0, Gold: 750, Stone: 0, total: 1350 }),
      formatCostParts({ Food: 0, Wood: 275, Gold: 0, Stone: 100, total: 375 }),
      formatCostParts({ Food: 0, Wood: 0, Gold: 0, Stone: 650, total: 650 }),
      formatCostParts({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 }),
    ]).toEqual(['600食 + 750金', '275木 + 100石', '650石', '0']);

    const summarize = (input: MixedSideInput, pending = false) => {
      const raw = resolveMixedSide(ctx, CORE, input, 'a');
      const view = { ...raw, errors: aggregateMixedTechFieldErrors('a', raw.errors, analyzeMixedTechIssues(CORE, input, raw)) };
      return buildMixedSummaryViewModel(input, view, mixedSideInvestment(view, input), pending);
    };
    const summaryCases: readonly [MixedSideInput, boolean, Record<string, unknown>][] = [
      [{ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] }, false, { kind: 'pure-field', countValue: '10 名', investmentValue: '1350' }],
      [{ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }] }, false, { extraRowsLabel: '另 1 行', countValue: '20 名', investmentValue: '1950' }],
      [{ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] }, false, { kind: 'field-buildings', compItems: ['10 野战', '1 建筑', '5 驻军'], countValue: '16 个', investmentValue: '2350' }],
      [{ civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] }, false, { kind: 'pure-building', investmentValue: '375' }],
      [{ civ: 'Armenians', age: '4', techs: [], rows: [], buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }] }, false, { kind: 'pure-building', compItems: ['1 圣物'], investmentValue: '200' }],
      [{ civ: 'Franks', age: '4', techs: [], rows: [] }, false, { kind: 'empty', showWarning: true }],
      [{ civ: 'Franks', age: '4', techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'], rows: [{ uid: '569', qty: '10' }] }, false, { kind: 'invalid', investmentValue: '1350', investmentInvalid: false, showWarning: true }],
      [{ civ: '', age: '4', techs: [], rows: [] }, true, { kind: 'pending', isPureField: false }],
    ];
    for (const [inp, pending, expected] of summaryCases) expect(summarize(inp, pending)).toMatchObject(expected);
  });

  it('混编失效科技去重清理、替换提示、退出丢弃科技与 CSS 作用域守卫', () => {
    const input = franks531Input();
    const a1 = analyzeMixedTechIssues(CORE, input, resolveMixedSide(ctx, CORE, input, 'a'));
    expect(a1.inapplicable.map((x) => x.id)).toEqual([47, 199, 200, 211, 212]);
    expect([a1.inapplicable.find((x) => x.id === 199)?.dependentZh, a1.inapplicable.find((x) => x.id === 211)?.dependentZh]).toEqual([['锥子箭'], ['射手皮甲']]);
    expect(removeMixedInapplicableTechs(input.techs, a1.inapplicable)).toEqual(['39', '67', '68', '75', '80', '81', '82']);

    const dupIn = { ...input, techs: [...input.techs, '47'] };
    const aDup = analyzeMixedTechIssues(CORE, dupIn, resolveMixedSide(ctx, CORE, dupIn, 'a'));
    expect([aDup.inapplicable.filter((x) => x.id === 47).length, aDup.conditional.filter((x) => x.kind === 'duplicate' && x.id === 47).length]).toEqual([1, 1]);

    const condIn: MixedSideInput = { civ: 'Franks', age: '3', techs: ['68', '75', '81', '81', '999', ''], rows: [{ uid: '569', qty: '10' }] };
    const aCond = analyzeMixedTechIssues(CORE, condIn, resolveMixedSide(ctx, CORE, condIn, 'a'));
    expect([aCond.inapplicable, aCond.conditional.map((x) => x.kind), aCond.conditional[0]?.message, aCond.conditional[1]?.message]).toEqual([
      [], ['missing-prereq', 'over-age', 'duplicate', 'unknown', 'unknown'], '铸铁缺少锻造', '鼓风炉需要帝王时代',
    ]);

    const bldIn: MixedSideInput = { civ: 'Franks', age: '4', techs: ['67', '322'], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [] }] };
    const aBld = analyzeMixedTechIssues(CORE, bldIn, resolveMixedSide(ctx, CORE, bldIn, 'a'));
    expect([aBld.inapplicable.map((x) => x.id), removeMixedInapplicableTechs(bldIn.techs, aBld.inapplicable)]).toEqual([[67], ['322']]);

    const bef: MixedSideInput = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }] };
    expect([
      mixedObjectChangeHint(CORE, bef, { ...bef, rows: [bef.rows[0]!, { uid: '531', qty: '10' }] }),
      mixedObjectChangeHint(CORE, bef, { ...bef, rows: [bef.rows[0]!] }),
      mixedObjectChangeHint(CORE, bef, { ...bef, rows: [bef.rows[1]!, bef.rows[0]!] }),
    ]).toEqual(['原第 2 行「精锐掷矛手」已更换。', '原第 2 行「精锐掷矛手」已移除。', null]);

    const frankPair = (u1: string, u2: string): MixedSideInput => ({
      civ: 'Franks', age: '4', techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'], rows: [{ uid: u1, qty: '12' }, { uid: u2, qty: '8' }],
    });
    const [p1, p2] = [frankPair('569', '6'), frankPair('6', '569')];
    const cleanExit: MixedSideInput = { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '12' }, { uid: '531', qty: '8' }] };
    expect([
      resolveExitRetainedTechs(CORE, p1, resolveMixedSide(ctx, CORE, p1, 'a')), resolveExitDroppedTechs(CORE, p1, resolveMixedSide(ctx, CORE, p1, 'a')),
      resolveExitRetainedTechs(CORE, p2, resolveMixedSide(ctx, CORE, p2, 'a')), resolveExitDroppedTechs(CORE, p2, resolveMixedSide(ctx, CORE, p2, 'a')),
      resolveExitDroppedTechs(CORE, cleanExit, resolveMixedSide(ctx, CORE, cleanExit, 'a')),
    ]).toEqual([[39, 67, 68, 75, 80, 81, 82], [47, 199, 200, 211, 212], [47, 199, 200, 211, 212], [39, 67, 68, 75, 80, 81, 82], []]);

    for (const file of ['src/features/duel/duel-headings.css', 'src/features/duel/duel-result.css', 'src/features/duel/duel-extras.css', 'src/features/duel/duel-sticky.css']) {
      expect(duelCssOnly(null, readFileSync(file, 'utf8')), file).toBe(true);
    }
  });
});

describe('单位 PK 结果口径、城堡坍塌战损核算与回归渲染', () => {
  it('终局比例用原值，区分单挑形态、群战、极值与缺值', () => {
    const group = (alive: number, initial: number) => finalReading({ kind: 'group', alive, initial, hp: 1710 });
    expect(group(38, 50)).toMatchObject({ primary: '终局存活 38 / 50 名', percentText: '76%', health: '终局生命 1710' });
    expect(group(1, 1).percentText).toBe('100%');
    expect(group(0, 5).percentText).toBe('0%');
    expect(group(29, 200).percentText).toBe('约 15%');
    expect(group(29, 100).percentText).toBe('29%');
    expect(group(1, 500).percentText).toBe('不足 1%');
    expect(group(499, 500).percentText).toBe('超过 99%');
    expect(group(1, 8)).toMatchObject({ percentText: '约 13%', percent: 12.5 });
    for (const initial of [0, -1, NaN, Infinity, 37, 38.5]) {
      expect(group(38, initial)).toMatchObject({ primary: '终局存活 38 名', percent: undefined, percentText: null, health: '终局生命 1710' });
    }
    for (const alive of [-1, NaN, Infinity, 1.5]) {
      expect(group(alive, 10)).toMatchObject({ primary: '终局余量暂无数据', percent: undefined, health: '终局生命 1710' });
    }
    const down = { kind: 'one', hp: 46, dismountedAlive: 1, maxHpTotal: 140 } as const;
    expect(finalReading(down)).toMatchObject({ primary: '终局剩余生命 46', form: '已下马', percent: undefined });
    expect(finalReading({ ...down, aliveMaxHpTotal: 0 }).percent).toBeUndefined();
    expect(finalReading({ ...down, aliveMaxHpTotal: 50 }).percentText).toBe('92%');
    expect(finalReading({ ...down, hp: NaN }).primary).toBe('终局余量暂无数据');
    expect(finalReading({ kind: 'one', hp: 0.1249, maxHpTotal: 1 })).toMatchObject({ primary: '终局剩余生命 0.12 / 1', percent: 12.49, percentText: '约 12%' });
    expect(duelOutcomeTitle('limit', null, '')).toBe('未分 · 达到解析上限');
  });

  it('时间格式、胜负标题、游侠对戟兵证据与城堡坍塌+驻军三资源战损', () => {
    expect([100.8, 100.85, 107.65, 121.25, 13].map(formatGameSeconds)).toEqual(['100.8', '100.85', '107.65', '121.25', '13']);
    expect([
      duelOutcomeTitle('win', 'a', '游侠'), duelOutcomeTitle('win', 'b', '日本', true), duelOutcomeTitle('draw', 'draw', ''),
      duelOutcomeTitle('timeout', null, ''), duelOutcomeTitle('disengaged', null, ''),
      shareDurationLabel('win', 'sim2d'), shareDurationLabel('timeout', 'sim2d'),
      shareDurationLabel('win', 'analytic-fallback'), shareDurationLabel('timeout', 'analytic-fallback'), shareDurationLabel('win', 'static-fallback'),
    ]).toEqual(['A · 游侠 获胜', 'B 方 · 日本 获胜', '平局 · 同时全灭', '未分 · 超时', '未分 · 双方脱离', '终局时长', '停止时长', '估算时长', '估算停止时长', '理论攻击用时']);

    const [pal, halb] = [mustResolve(569, 'Franks'), mustResolve(359, 'Japanese')];
    const one = runSim2d({ a: [buildSim2dRowInput(pal, 1)], b: [buildSim2dRowInput(halb, 1)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    if (one.status !== 'ok' || !one.replay) throw new Error('expected ok');
    expect([one.summary.winner, one.summary.a.total.maxHpTotal, one.summary.b.total.maxHpTotal, one.summary.b.total.hp]).toEqual(['a', 192, 60, 0]);
    expect(one.summary.a.total.hp).toBeCloseTo(81, 4);
    expect([sampleSim2dOneHitTimes(one.replay, 'a', 60).length, sampleSim2dOneHitTimes(one.replay, 'b', 60).length]).toEqual([4, 3]);

    const vA = resolveMixedSide(ctx, CORE, { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '25' }] }, 'a');
    const vB = resolveMixedSide(ctx, CORE, { civ: 'Aztecs', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] }, 'b');
    const aRows = [buildSim2dRowInput(vA.rows[0]!.resolved!, 25)];
    const res = runSim2d({ a: aRows, b: [], buildings: buildMixedSimBuildings(vA, vB), options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    if (res.status !== 'ok' || !res.replay) throw new Error('expected ok');
    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: res.summary, replay: res.replay, aRows, bRows: [], aCivZh: '日本', bCivZh: '阿兹特克' });
    const deathTimes = res.replay.units
      .flatMap((u, idx) => {
        if (u.entityKind !== 'garrison') return [];
        for (let f = 0; f < res.replay!.frameCount; f++) {
          if (res.replay!.unitFrames[(f * res.replay!.unitCount + idx) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead) return [res.replay!.times[f]!];
        }
        return [];
      })
      .sort((x, y) => x - y);
    expect(deathTimes).toEqual([105.4, 106.1, 106.2, 106.8, 107.65]);
    const collapse = vm.markers.find((m) => m.kind === 'building-collapsed')!;
    expect(collapse.t).toBeCloseTo(res.replay.events.find((e) => e.kind === 'building_destroyed')!.t + 0.05, 4);
    expect(getSim2dFrameLossBreakdown(vm, collapse.frameIndex, 'b')).toMatchObject({ Stone: 650, Wood: 0, Gold: 0, total: 650 });
    expect(res.summary.b.total.lostCost).toMatchObject({ Wood: 125, Gold: 225, Stone: 650, total: 1000 });
    expect([costBreakdownParts(res.summary.b.total.lostCost), formatCostBreakdown(res.summary.b.total.lostCost)]).toEqual([
      ['125 木', '225 金', '650 石'], '1000（125 木 · 225 金 · 650 石）',
    ]);
  });

  it('掉血时间线显式回看安全区边界、动效与焦点来源分流', () => {
    const base: ReplayReviewGeometry = { sectionTop: 72, headTop: 80, canvasBottom: 800, viewportHeight: 850, fallbackNavHeight: 64 };
    const decide = (over: Partial<ReplayReviewGeometry> = {}) => decideReplayReviewScroll({ ...base, ...over });

    expect([decide().safeTop, decide().safeBottom, decide({ topbarBottom: 50 }).safeTop, decide({ bottomBarTop: 830 }).safeBottom]).toEqual([72, 842, 58, 822]);
    expect([decide({ headTop: 72 }).coreVisible, decide({ canvasBottom: 842 }).coreVisible]).toEqual([true, true]);
    const offTop = { sectionTop: -100, headTop: 71.9 }, offBottom = { sectionTop: -100, canvasBottom: 842.1 };
    expect([decide(offTop).coreVisible, decide(offBottom).coreVisible, decide(offTop).shouldScroll, decide(offBottom).shouldScroll]).toEqual([false, false, true, true]);

    const bottomVisible = { sectionTop: -100, headTop: 80, canvasBottom: 840 };
    expect([
      decide(bottomVisible).coreVisible,
      decide({ ...bottomVisible, bottomBarTop: 830 }).coreVisible,
      decide({ ...bottomVisible, bottomBarTop: 830 }).shouldScroll,
    ]).toEqual([true, false, true]);
    expect([70, 74, 69.99, 74.01].map((sectionTop) => decide({ sectionTop, headTop: -10 }).shouldScroll)).toEqual([false, false, true, true]);

    expect([replayReviewScrollBehavior(false), replayReviewScrollBehavior(true)]).toEqual(['smooth', 'auto']);
    expect([
      chooseReplayReviewFocus({ fromKeyboard: true, shouldScroll: false, rangeAvailable: true }),
      chooseReplayReviewFocus({ fromKeyboard: true, shouldScroll: true, rangeAvailable: false }),
      chooseReplayReviewFocus({ fromKeyboard: false, shouldScroll: true, rangeAvailable: true }),
      chooseReplayReviewFocus({ fromKeyboard: false, shouldScroll: false, rangeAvailable: true }),
    ]).toEqual(['range', 'section', 'section', 'none']);
  });

  it('静态建筑超限/异常回退、DuelConfigShare 禁用、Group 缺失回放与 OneTimeline 交互点', () => {
    const input = {
      rule: MIXED_RULE, data: '188329',
      a: { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '121' }] },
      b: { civ: 'Aztecs', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear' as const, garrison: [{ uid: '4', qty: '5', entry: 'enter' as const }] }] },
    };
    const [vA, vB] = [resolveMixedSide(ctx, CORE, input.a, 'a'), resolveMixedSide(ctx, CORE, input.b, 'b')];
    const renderFallback = (outcome: DuelResolvedOutcome, retry = false) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: '/duel' }, createElement(MixedStaticBuildingFallback, {
        outcome, input, a: vA, b: vB, hasModeledSplash: !retry, friendlyFireOnAllies: true, formatUnitLabel: (u) => u.zh,
        headingRef: createRef<HTMLHeadingElement>(), ...(retry ? { onRetrySim2d: () => {} } : {}), onEdit: () => {}, onShare: () => {},
      })));
    const overHtml = renderFallback({
      engineKind: 'static-fallback', configSig: 'overcap-121', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      fallbackNotice: formatSim2dFallback({ status: 'fallback', reason: 'over-unit-cap', side: 'a', limit: 120, message: 'A 方超限' }, 121, 6),
    });
    expect(overHtml).toContain('A 方有 121 个实体，超过每侧 120 个的上限');
    expect(overHtml).not.toContain('已回落');
    const errHtml = renderFallback({
      engineKind: 'static-fallback', configSig: 'err', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      fallbackNotice: formatSim2dWorkerErrorFallback('2D 异常', 25, 6, false),
    }, true);
    expect(errHtml).toContain('重新尝试 2D 推演');
    expect(errHtml).not.toContain('已回落');

    expect(renderToStaticMarkup(createElement(DuelConfigShare, { disabled: true }))).toContain('当前配置无效或预算不足');
    expect(renderToStaticMarkup(createElement(DuelConfigShare, { disabled: false }))).toContain('链接只带配置，打开后重新计算');

    const [pal, halb] = [mustResolve(569, 'Franks'), mustResolve(359, 'Japanese')];
    const [aRows, bRows] = [[buildSim2dRowInput(pal, 10)], [buildSim2dRowInput(halb, 10)]];
    const gRes = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    if (gRes.status !== 'ok') throw new Error('expected ok');
    const gHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10' }, createElement(Group, {
      ctx, A: pal, B: halb, na: 10, nb: 10, mode: 'n', bud: 0,
      outcome: {
        engineKind: 'sim2d', configSig: 'missing-rep', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false,
        sim2d: { summary: gRes.summary, replay: undefined, viewModel: undefined, kiteSummary: buildSim2dKiteSummary(gRes.summary, aRows, bRows, undefined), opening: deriveSim2dOpeningSummary(gRes.summary), replayUnavailable: true },
        stickySummary: summarizeSim2dGroup(pal, halb, gRes.summary),
      },
    })));
    expect(gHtml).toContain('data-t="replay-missing-track"');

    const tlHtml = renderToStaticMarkup(createElement(OneTimeline, {
      A: pal, B: halb, onSeekTime: () => {},
      sim2d: { duration: 6.2, status: 'win', winner: 'a', hitsA: [0.5, 2.4, 4.3, 6.2], hitsB: [0.5, 2.75, 5], aDamagePerHit: 15, bDamagePerHit: 37, winnerHp: 81, loserMaxHp: 60 },
    }));
    expect((tlHtml.match(/<button\b/g) ?? []).length).toBe(7);
    expect(['duel-hit-point-ab-a-0', 'duel-hit-point-ba-b-0', 'duel-hit-point-ab-b-0'].map((t) => tlHtml.includes(`data-t="${t}"`))).toEqual([true, true, false]);
  });
});

describe('1v1 掉血时间线双轨布局与精确列表', () => {
  const [pal, halb] = [mustResolve(569, 'Franks'), mustResolve(359, 'Japanese')];
  it('同一方向按实际圆心距连组，等于 44px 仍独立', () => {
    // 内容宽 298，扣去两端各 24，轴上每秒 25px。
    const layout = (times: number[]) => layoutDuelHitPoints(times, 10, 298);
    expect(layout([1, 2.76])).toMatchObject([{ type: 'point', entry: { x: 49 } }, { type: 'point', entry: { x: 93 } }]);
    expect(layout([1, 2.756])).toMatchObject([{ type: 'group', startX: 49, endX: expect.closeTo(92.9, 6) }]);
    expect(layout([1, 2.5, 4, 6, 8, 9])).toMatchObject([
      { type: 'group', entries: [{ index: 0 }, { index: 1 }, { index: 2 }] },
      { type: 'point', entry: { index: 3 } },
      { type: 'group', entries: [{ index: 4 }, { index: 5 }] },
    ]);
    expect(layout([3, 3])).toMatchObject([{ type: 'group', entries: [{ index: 0 }, { index: 1 }] }]);
    expect(layout([8, 2])).toMatchObject([{ entry: { index: 1 } }, { entry: { index: 0 } }]);
  });

  const renderOne = (sim2d: Parameters<typeof OneTimeline>[0]['sim2d']) =>
    renderToStaticMarkup(createElement(OneTimeline, { A: pal, B: halb, onSeekTime: () => {}, sim2d }));

  it('未测宽时总数 >12 即展示列表；同刻 A 在前、序号各方向独立、aria 同刻互注', () => {
    const hitsA = [1, 2, 3, 4, 5, 6, 7];
    const hitsB = [1, 2.5, 3.5, 4.5, 5.5, 6.5];
    // 共 13 个采样（>12）触发列表；t=1 同刻。
    const html = renderOne({ duration: 8, status: 'win', winner: 'a', hitsA, hitsB });
    expect(html).toContain('data-t="duel-hit-list-details"');
    expect(html).toContain('查看全部采样时间');
    const listOrder = [...html.matchAll(/data-t="duel-hit-list-([ab])-(\d+)"/g)].map((m) => `${m[1]}-${m[2]}`);
    expect(listOrder.slice(0, 4)).toEqual(['a-0', 'b-0', 'a-1', 'b-1']);
    expect(listOrder).toHaveLength(13);
    // 序号独立：A、B 各自从 1 起。
    expect(html).toContain('aria-label="跳到 1 秒，A 打 B 采样 1（同刻 B 也命中）"');
    expect(html).toContain('aria-label="跳到 1 秒，B 打 A 采样 1（同刻 A 也命中）"');
    expect(html).toContain('aria-label="跳到 2.5 秒，B 打 A 采样 2"');
    // 共 12 个采样且无冲突（SSR 零宽不产生组）不展示列表。
    const twelve = renderOne({ duration: 8, status: 'win', winner: 'a', hitsA: hitsA.slice(0, 6), hitsB });
    expect(twelve).not.toContain('data-t="duel-hit-list-details"');
    // 初始无已选；图例与采样说明文案。
    expect(html).not.toContain('data-t="duel-hit-selected"');
    expect(html).toContain('实心点可回看，空心圈只作对时');
    expect(html).toContain('按对方生命下降的画面采样，同帧可能有多次伤害。选取时间可回看。');
  });

  it('不同采样显示秒数相同时保留各自序号、截断说明按原始下降计数', () => {
    const html = renderOne({
      duration: 10, status: 'draw', winner: null,
      hitsA: [2, 2.001, 5], hitsB: [3], hitDropsA: 80, hitDropsB: 66,
    });
    // 同向显示为同一秒数的两条采样都在（不以格式化秒数为唯一键而坍缩）。
    expect((html.match(/data-t="duel-hit-point-ab-a-0"/g) ?? []).length).toBe(1);
    expect((html.match(/data-t="duel-hit-point-ab-a-1"/g) ?? []).length).toBe(1);
    expect(html).toContain('aria-label="跳到 2 秒，A 打 B 采样 1"');
    expect(html).toContain('aria-label="跳到 2 秒，A 打 B 采样 2"');
    expect(html).toContain('data-t="duel-hit-truncated-note"');
    expect(html).toContain('原始下降画面');
    expect(html.replace(/<[^>]+>/g, '')).toContain('原始下降画面 146 次，时间轴按时间均匀抽取 4 个采样点。');
    // 未截断不出现说明。
    const clean = renderOne({ duration: 10, status: 'draw', winner: null, hitsA: [2, 2.001, 5], hitsB: [3] });
    expect(clean).not.toContain('data-t="duel-hit-truncated-note"');
  });

  it('无命中方向仍渲染参照空心圈，无可回看时禁用且提示文案不含回看', () => {
    const html = renderOne({ duration: 10, status: 'win', winner: 'a', hitsA: [2, 5], hitsB: [] });
    expect(html).toContain('B 打 A');
    expect((html.match(/duel-hit-hollow/g) ?? []).length).toBe(2);
    expect(html).not.toContain('data-t="duel-hit-point-ba-b-0"');
    const noSeek = renderToStaticMarkup(createElement(OneTimeline, {
      A: pal, B: halb,
      sim2d: { duration: 10, status: 'win', winner: 'a', hitsA: [2, 5], hitsB: [3] },
    }));
    expect(noSeek).toContain('按对方生命下降的画面采样，同帧可能有多次伤害。');
    expect(noSeek).not.toContain('可回看');
    expect((noSeek.match(/<button[^>]*disabled/g) ?? []).length).toBe(3);
  });
});
