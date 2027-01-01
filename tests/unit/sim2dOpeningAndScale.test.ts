import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  checkSim2dEligibility,
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_MAX_PER_SIDE,
  SIM2D_MAX_RAW_BUFFER_BYTES,
  SIM2D_MAX_REPLAY_BYTES,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dRowInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
} from '../../src/domain/sim2d';
import { Sim2dOpeningTracker } from '../../src/domain/sim2d/openingTracker';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { Sim2dOpeningBlock } from '../../src/features/duel/components/Sim2dOpeningBlock';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveOpeningVolleyAt } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, findSim2dFrameIndex, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { CORE_CATALOG, SIM_CTX as ctx } from './helpers/coreContext';
import { makeCivFighter, makeSynth, replayByteSize, row } from './sim2dFixtures';

interface ItemSpec {
  readonly uid: number;
  readonly civ: string;
  readonly count: number;
  readonly techs?: 'f' | 'c' | number[];
  readonly age?: number;
}

const item = (uid: number, civ: string, count: number, techs: 'f' | 'c' | number[] = 'f', age = 4): ItemSpec => ({ uid, civ, count, techs, age });

function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4): Resolved {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

function buildSpecial(aSpecs: readonly ItemSpec[], bSpecs: readonly ItemSpec[], opts?: Sim2dInput['options']) {
  const src = (s: ItemSpec) => ({ resolved: getRes(s.uid, s.civ, s.techs ?? 'f', s.age ?? 4), count: s.count });
  const bundle = buildSim2dSpecialBundle(ctx, aSpecs.map(src), bSpecs.map(src));
  const input: Sim2dInput = {
    a: bundle.a,
    b: bundle.b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}), ...opts },
  };
  return { bundle, input };
}

function runUnits(aItems: readonly ItemSpec[], bItems: readonly ItemSpec[], recordReplay = false) {
  const { bundle, input } = buildSpecial(aItems, bItems, { recordReplay });
  const out = runSim2d(input);
  if (out.status !== 'ok') throw new Error(`expected sim2d ok: ${out.message}`);
  return { out, bundle };
}

function buildingSlot(civ: string, bid: number, placement: 'front' | 'rear' = 'front') {
  const compiled = compileSim2dBuildingSlot(CORE_CATALOG, { civ, age: 4, buildingId: bid, placement, selectedTechIds: [] });
  if (!compiled.ok) throw new Error(compiled.errors.join(';'));
  return compiled.slot!;
}

const trackerUnit = (id: number, side: Sim2dSide, rof = 2): Sim2dRuntimeUnit => ({ id, side, fighter: { rof } }) as unknown as Sim2dRuntimeUnit;

function assertReplayInvariants(res: Sim2dOutcome, maxBytes = SIM2D_MAX_REPLAY_BYTES): asserts res is Extract<Sim2dOutcome, { status: 'ok' }> {
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') return;
  const { summary, replay: rep } = res;
  expect(rep).toBeDefined();
  expect([Number.isFinite(summary.duration), Number.isFinite(summary.a.total.hp), Number.isFinite(summary.b.total.hp)]).toEqual([true, true, true]);
  expect(rep!.frameCount).toBeGreaterThanOrEqual(2);
  expect([rep!.times[0], rep!.times[rep!.frameCount - 1]]).toEqual([0, summary.duration]);
  for (let i = 1; i < rep!.frameCount; i++) expect(rep!.times[i]!).toBeGreaterThan(rep!.times[i - 1]!);
  const lastBase = (rep!.frameCount - 1) * (rep!.aRowCount + rep!.bRowCount);
  for (let i = 0; i < rep!.aRowCount; i++) expect([rep!.rowAlive[lastBase + i], rep!.rowHp[lastBase + i]]).toEqual([summary.a.rows[i]!.alive, summary.a.rows[i]!.hp]);
  for (let i = 0; i < rep!.bRowCount; i++) expect([rep!.rowAlive[lastBase + rep!.aRowCount + i], rep!.rowHp[lastBase + rep!.aRowCount + i]]).toEqual([summary.b.rows[i]!.alive, summary.b.rows[i]!.hp]);
  expect(rep!.events.some((e) => e.kind === 'battle_end')).toBe(true);
  expect(replayByteSize(rep!)).toBeLessThanOrEqual(maxBytes);
}

function assertSwapSymmetry(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[], opts?: Sim2dInput['options']): void {
  const r1 = runSim2d({ a, b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...opts } });
  const r2 = runSim2d({ a: b, b: a, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...opts } });
  expect([r1.status, r2.status]).toEqual(['ok', 'ok']);
  if (r1.status !== 'ok' || r2.status !== 'ok') return;
  const expWin = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
  expect([r2.summary.winner, r2.summary.a.total.alive, r2.summary.b.total.alive]).toEqual([expWin, r1.summary.b.total.alive, r1.summary.a.total.alive]);
  expect(Math.abs(r1.summary.duration - r2.summary.duration)).toBeLessThan(1e-9);
  expect(Math.abs(r2.summary.a.total.hp - r1.summary.b.total.hp)).toBeLessThan(1e-9);
  expect(Math.abs(r2.summary.b.total.hp - r1.summary.a.total.hp)).toBeLessThan(1e-9);
}

describe('2D 远程先手真源、五类截止、建筑攻速与 OpeningTracker', () => {
  it('1v1/20v20 劲弩还击截断、镜像对称与回放阶段切换', () => {
    const fwd = runUnits([item(492, 'Britons', 1)], [item(492, 'Italians', 1)], true);
    expect([fwd.out.summary.winner, fwd.out.summary.duration]).toEqual(['b', expect.closeTo(16.1, 6)]);
    expect(fwd.out.summary.keyTimes).toMatchObject({ firstFireAt: 0.9, firstFireSide: 'a', firstFireAtA: 0.9, firstFireAtB: 4, returnFireAt: 4, returnFireSide: 'b' });
    const expOpen = { side: 'a' as const, startAt: 0.9, endAt: 4, duration: 3.1, endReason: 'return-fire' as const, volleys: 2, volleyTimes: [0.9, 2.9], releaseCount: 2, isMixedRof: false };
    expect(fwd.out.summary.opening).toEqual(expOpen);
    expect(structuredClone(fwd.out.summary)).toEqual(fwd.out.summary);

    const mir = runUnits([item(492, 'Italians', 1)], [item(492, 'Britons', 1)]);
    expect(mir.out.summary.opening).toEqual({ ...expOpen, side: 'b' });
    const vm1 = buildSim2dReplayViewModel({ kind: 'one', summary: fwd.out.summary, replay: fwd.out.replay!, aRows: fwd.bundle.a, bRows: fwd.bundle.b, aCivZh: '不列颠', bCivZh: '意大利' });
    expect(vm1.markers.find((m) => m.kind === 'return-fire')).toMatchObject({ t: 4, eventT: 4, label: '对方还击 4s', side: 'b' });
    expect([
      getSim2dFrameMetrics(vm1, findSim2dFrameIndex(fwd.out.replay!.times, 2.9)).openingVolley,
      getSim2dFrameMetrics(vm1, findSim2dFrameIndex(fwd.out.replay!.times, 4)).openingVolley,
    ]).toEqual([2, 0]);

    const g20 = runUnits([item(492, 'Britons', 20)], [item(492, 'Italians', 20)], true);
    expect(g20.out.summary.opening).toMatchObject({ side: 'a', startAt: 0.9, endAt: 4, duration: 3.1, endReason: 'return-fire', volleys: 2, volleyTimes: [0.9, 2.9], isMixedRof: false });
    expect([resolveOpeningVolleyAt(g20.out.summary.opening, 2.9), resolveOpeningVolleyAt(g20.out.summary.opening, 4)]).toEqual([2, 0]);
    const vm20 = buildSim2dReplayViewModel({ kind: 'group', summary: g20.out.summary, replay: g20.out.replay!, aRows: g20.bundle.a, bRows: g20.bundle.b, aCivZh: '不列颠', bCivZh: '意大利' });
    expect(getSim2dFrameMetrics(vm20, findSim2dFrameIndex(g20.out.replay!.times, 20))).toMatchObject({ openingSide: null, openingVolley: 0, phase: { label: '远程对射 · 换血中' } });
  });

  it('全盲区、近战接敌、敌方全灭、异攻速混编、近远协同与对称无先手', () => {
    const organExp = { side: 'a', startAt: 1.15, endAt: 7.15, duration: 6, endReason: 'all-blind', volleys: 2, volleyTimes: [1.15, 4.6], releaseCount: 2, isMixedRof: false };
    const organNo = runUnits([item(1003, 'Portuguese', 1)], [item(567, 'Goths', 1)], false);
    const organYes = runUnits([item(1003, 'Portuguese', 1)], [item(567, 'Goths', 1)], true);
    expect([organNo.out.summary.opening, organYes.out.summary.opening]).toEqual([organExp, organExp]);
    expect(organYes.out.summary.keyTimes.meleeContactAt).toBeCloseTo(8.05, 6);

    expect(runUnits([item(559, 'Chinese', 5)], [item(569, 'Franks', 8)]).out.summary.opening).toMatchObject({
      side: 'a', startAt: 0.7, endAt: 5.15, duration: 4.45, endReason: 'melee-contact', volleys: 2, volleyTimes: [0.7, 4], releaseCount: 10, isMixedRof: false,
    });
    expect(runUnits([item(1901, 'Chinese', 5)], [item(569, 'Franks', 8)]).out.summary.opening).toMatchObject({
      side: 'a', startAt: 0.85, endAt: 2.15, duration: 1.3, endReason: 'melee-contact', volleys: 1, releaseCount: 5,
    });
    expect(runUnits([item(492, 'Britons', 20)], [item(74, 'Franks', 1)]).out.summary).toMatchObject({
      winner: 'a',
      keyTimes: { returnFireAt: null },
      opening: { side: 'a', startAt: 0.9, endAt: 2.75, duration: 1.85, endReason: 'enemy-annihilated', volleys: 1, volleyTimes: [0.9], releaseCount: 20, isMixedRof: false },
    });

    const bbc = runUnits([item(546, 'Chinese', 1)], [item(36, 'Teutons', 1)], true);
    expect(bbc.out.summary.opening).toEqual({ side: 'b', startAt: 0.7, endAt: 5.3, duration: 4.6, endReason: 'all-blind', volleys: 1, volleyTimes: [0.7], releaseCount: 1, isMixedRof: false });
    const vmBbc = buildSim2dReplayViewModel({ kind: 'one', summary: bbc.out.summary, replay: bbc.out.replay!, aRows: bbc.bundle.a, bRows: bbc.bundle.b, aCivZh: '中国', bCivZh: '条顿' });
    const bf = vmBbc.frameAllBlindSide.findIndex((s) => s === 'b');
    expect(bf).toBeGreaterThan(0);
    expect(getSim2dFrameMetrics(vmBbc, bf)).toMatchObject({ b: { allBlind: true }, blindSide: 'b', openingSide: null, phase: { label: '盲区停火' } });

    const mixRof = runUnits([item(36, 'Italians', 1), item(492, 'Italians', 1)], [item(567, 'Goths', 6)], true);
    expect(mixRof.out.summary.opening).toEqual({ side: 'a', startAt: 0.85, endAt: 10.45, duration: 9.6, endReason: 'melee-contact', volleys: 4, volleyTimes: [0.85, 6.05, 7.75, 9.45], releaseCount: 5, isMixedRof: true });
    const vmMix = buildSim2dReplayViewModel({ kind: 'mixed', summary: mixRof.out.summary, replay: mixRof.out.replay!, aRows: mixRof.bundle.a, bRows: mixRof.bundle.b, aCivZh: '意大利', bCivZh: '哥特' });
    const pf = vmMix.frameBlindSide.findIndex((s) => s === 'a');
    expect([pf > 0, vmMix.frameAllBlindSide[pf], getSim2dFrameMetrics(vmMix, pf).a.blind, getSim2dFrameMetrics(vmMix, pf).a.allBlind]).toEqual([true, null, true, false]);
    expect(runUnits([item(36, 'Italians', 1), item(492, 'Italians', 1)], [item(492, 'Britons', 10)]).out.summary.opening).toMatchObject({
      startAt: 0.9, endAt: 1.8, endReason: 'return-fire', volleys: 1, releaseCount: 1, isMixedRof: false,
    });

    const fullComb = runUnits([item(358, 'Britons', 5, 'f'), item(492, 'Britons', 10, 'f')], [item(358, 'Italians', 5, 'f'), item(492, 'Italians', 10, 'f')]);
    const noTechComb = runUnits([item(93, 'Britons', 5, []), item(492, 'Britons', 10, [])], [item(93, 'Italians', 5, []), item(492, 'Italians', 10, [])]);
    expect(fullComb.out.summary.opening).toEqual({ side: 'a', startAt: 1.75, endAt: 3.2, duration: 1.45, endReason: 'return-fire', volleys: 1, volleyTimes: [1.75], releaseCount: 10, isMixedRof: false });
    expect(noTechComb.out.summary.opening).toEqual({ side: 'a', startAt: 1.8, endAt: 2.85, duration: 1.05, endReason: 'return-fire', volleys: 1, volleyTimes: [1.8], releaseCount: 10, isMixedRof: false });
    expect(runUnits([item(492, 'Britons', 10)], [item(492, 'Britons', 10)]).out.summary).toMatchObject({ keyTimes: { firstFireSide: 'both' }, opening: null });
    expect(runUnits([item(569, 'Franks', 1)], [item(359, 'Japanese', 1)]).out.summary).toMatchObject({ keyTimes: { firstFireAt: null }, opening: null });
  });

  it('建筑攻速与还击帧钉住、OpeningTracker 合成边界与 Sim2dOpeningBlock 文案', () => {
    const arbBundle = buildSpecial([item(492, 'Britons', 10, [])], []).bundle;
    const castleOut = runSim2d({
      a: arbBundle.a, b: [], buildings: { a: [], b: [buildingSlot('Britons', 82)] },
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: arbBundle.enabledHookIds },
    });
    if (castleOut.status !== 'ok') throw new Error('expected ok');
    expect(castleOut.summary.opening).toEqual({ side: 'b', startAt: 1.05, endAt: 2.45, duration: 1.4, endReason: 'return-fire', volleys: 1, volleyTimes: [1.05], releaseCount: 1, isMixedRof: false });
    const vmC = buildSim2dReplayViewModel({ kind: 'mixed', summary: castleOut.summary, replay: castleOut.replay!, aRows: arbBundle.a, bRows: [], aCivZh: '不列颠', bCivZh: '不列颠' });
    expect(vmC.markers.find((m) => m.kind === 'return-fire')).toMatchObject({ t: 2.5, eventT: 2.45, label: '对方还击 2.5s', side: 'a' });

    const bbt = buildingSlot('Turks', 236);
    expect(bbt.fighter.rof).toBeCloseTo(6, 6);
    const bbtOut = runSim2d({ a: [], b: buildSpecial([], [item(569, 'Franks', 4)]).bundle.b, buildings: { a: [bbt], b: [] }, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(bbtOut.status === 'ok' && bbtOut.summary.opening).toEqual({ side: 'a', startAt: 0.7, endAt: 6.05, duration: 5.35, endReason: 'melee-contact', volleys: 1, volleyTimes: [0.7], releaseCount: 1, isMixedRof: false });
    const mixB = runSim2d({ a: [], b: buildSpecial([], [item(569, 'Franks', 10)]).bundle.b, buildings: { a: [buildingSlot('Turks', 82), bbt], b: [] }, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(mixB.status === 'ok' && mixB.summary.opening).toEqual({ side: 'a', startAt: 0.7, endAt: 6.1, duration: 5.4, endReason: 'melee-contact', volleys: 3, volleyTimes: [0.7, 2.7, 4.7], releaseCount: 4, isMixedRof: true });

    // OpeningTracker 合成边界
    for (const first of ['a', 'b'] as const) {
      const tr = new Sim2dOpeningTracker();
      tr.recordRangedRelease(trackerUnit(0, first), 1);
      tr.recordRangedRelease(trackerUnit(0, first), 2);
      tr.recordRangedRelease(trackerUnit(1, first === 'a' ? 'b' : 'a'), 2);
      expect(tr.finalize(10).opening).toMatchObject({ side: first, endAt: 2, endReason: 'return-fire', volleys: 1, releaseCount: 1, volleyTimes: [1] });
    }
    const both = new Sim2dOpeningTracker();
    both.recordRangedRelease(trackerUnit(0, 'a'), 1);
    both.recordRangedRelease(trackerUnit(1, 'b'), 1);
    expect([both.finalize(10).keyTimes.firstFireSide, both.finalize(10).opening]).toEqual(['both', null]);
    const melee = new Sim2dOpeningTracker();
    melee.recordRangedRelease(trackerUnit(0, 'a'), 1);
    melee.recordRangedRelease(trackerUnit(1, 'b'), 2);
    melee.recordMeleeContact(trackerUnit(2, 'b'), 2);
    expect(melee.finalize(10).opening).toMatchObject({ endAt: 2, endReason: 'melee-contact', volleys: 1 });
    const dis = new Sim2dOpeningTracker();
    dis.recordRangedRelease(trackerUnit(0, 'a'), 1);
    dis.markDisengaged(3);
    expect(dis.finalize(10).opening).toMatchObject({ endAt: 3, duration: 2, endReason: 'disengaged' });
    const ann = new Sim2dOpeningTracker();
    ann.recordRangedRelease(trackerUnit(0, 'a'), 1);
    ann.markCombatEnded(2.4);
    expect(ann.finalize(3.2).opening).toMatchObject({ endAt: 2.4, duration: 1.4, endReason: 'enemy-annihilated', volleys: 1 });

    // Sim2dOpeningBlock 边界文案
    const mkSummary = (opening: Parameters<typeof Sim2dOpeningBlock>[0]['opening'], aliveB = 0, kt?: Partial<Parameters<typeof Sim2dOpeningBlock>[0]['summary']['keyTimes']>) =>
      ({
        keyTimes: { firstFireAt: 0.9, firstFireSide: opening?.side ?? 'a', firstFireAtA: 0.9, firstFireAtB: null, returnFireAt: null, returnFireSide: null, meleeContactAt: null, disengagedAt: null, ...kt },
        opening, a: { total: { alive: 0 } }, b: { total: { alive: aliveB } },
      }) as Parameters<typeof Sim2dOpeningBlock>[0]['summary'];
    const mkOpen = (endReason: NonNullable<Parameters<typeof Sim2dOpeningBlock>[0]['opening']>['endReason']) => ({
      side: 'a' as const, startAt: 0.9, endAt: 4, duration: 3.1, endReason, volleys: 2, volleyTimes: [0.9, 2.9], releaseCount: 2, isMixedRof: false,
    });
    const copyOf = (summary: Parameters<typeof Sim2dOpeningBlock>[0]['summary'], opening: Parameters<typeof Sim2dOpeningBlock>[0]['opening']) =>
      renderToStaticMarkup(React.createElement(Sim2dOpeningBlock, { summary, opening })).replace(/<[^>]+>/gu, '');
    for (const [reason, aliveB, text] of [
      ['return-fire', 0, 'A 方 0.9 秒首发，B 方 4 秒远程还击。'],
      ['melee-contact', 0, 'A 方 0.9 秒首发，4 秒近战接敌。'],
      ['all-blind', 0, 'A 方 0.9 秒首发，4 秒因盲区全部停火。'],
      ['disengaged', 0, 'A 方 0.9 秒首发，4 秒双方脱离接战。'],
      ['enemy-annihilated', 0, 'A 方 0.9 秒首发，B 方 4 秒全灭，未还击。'],
      ['enemy-annihilated', 3, '至 4 秒模拟停止时 B 方仍未还击。'],
    ] as const) {
      const o = mkOpen(reason);
      expect(copyOf(mkSummary(o, aliveB), o)).toContain(text);
    }
    const mixed = { ...mkOpen('melee-contact'), volleys: 4, releaseCount: 5, isMixedRof: true };
    expect(copyOf(mkSummary(mixed), mixed)).toContain('5 次出手');
    expect(copyOf(mkSummary(null, 0, { firstFireSide: 'both' }), null)).toContain('双方于 0.9 秒 同时开火，无单边先手。');
    expect(copyOf(mkSummary(null, 0, { firstFireAt: null, firstFireSide: null }), null)).toContain('本场无远程开火，无单边先手。');
    expect(copyOf(mkSummary(null), null)).toContain('近战接敌不晚于首次开火，无单边先手。');
  });
});

describe('SIM2D_MAX_PER_SIDE = 120 大规模仿真准入、性能/内存/对称与缓存隔离门禁', () => {
  it('准入上限 120 与两层内存常数边界', () => {
    expect([SIM2D_MAX_PER_SIDE, SIM2D_MAX_RAW_BUFFER_BYTES, SIM2D_MAX_REPLAY_BYTES]).toEqual([120, 6 * 1024 * 1024, 5 * 1024 * 1024]);
    const gothHalb = makeCivFighter(359, 'Goths', 4);
    const pal = makeCivFighter(569, 'Franks', 4);
    const hussar = makeCivFighter(441, 'Georgians', 4);
    const hca = makeCivFighter(474, 'Georgians', 4);
    expect(checkSim2dEligibility({ a: [row(569, 120, pal)], b: [row(359, 120, gothHalb)] })).toBeNull();
    expect(checkSim2dEligibility({ a: [row(441, 56, hussar), row(474, 56, hca)], b: [row(441, 45, hussar), row(474, 45, hca)] })).toBeNull();
    for (const [na, nb] of [[121, 1], [123, 90], [130, 130]] as const) {
      expect(checkSim2dEligibility({ a: [row(359, na, gothHalb)], b: [row(569, nb, pal)] })).toMatchObject({ status: 'fallback', reason: 'over-unit-cap', limit: 120 });
    }
  });

  it('场景 1（120v120 近战镜像与非对称）满足性能、内存、确定性与对称门禁', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    const gothHalb = makeCivFighter(359, 'Goths', 4);

    const mirIn: Sim2dInput = { a: [row(569, 120, pal)], b: [row(569, 120, pal)], options: { seed: SIM2D_DEFAULT_SEED } };
    const [m1, m2] = [runSim2d(mirIn), runSim2d(mirIn)];
    assertReplayInvariants(m1);
    assertReplayInvariants(m2);
    expect([m1.summary.winner, m1.summary.duration]).toEqual(['draw', m2.summary.duration]);
    expect(Math.min(m1.summary.computeMs, m2.summary.computeMs)).toBeLessThanOrEqual(1500);
    const bMir = runSim2dBatch({ a: mirIn.a, b: mirIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bMir.status === 'ok' && [bMir.batch.runs, bMir.batch.requestedRuns, bMir.batch.deterministic, bMir.batch.computeMs <= 12_000]).toEqual([1, 10, true, true]);

    const asymIn: Sim2dInput = { a: [row(359, 120, gothHalb)], b: [row(569, 120, pal)], options: { seed: SIM2D_DEFAULT_SEED } };
    const [a1, a2] = [runSim2d(asymIn), runSim2d(asymIn)];
    assertReplayInvariants(a1);
    assertReplayInvariants(a2);
    expect(a1.summary.duration).toBe(a2.summary.duration);
    expect(Math.min(a1.summary.computeMs, a2.summary.computeMs)).toBeLessThanOrEqual(800);
    assertSwapSymmetry(asymIn.a, asymIn.b);
    const bAsym = runSim2dBatch({ a: asymIn.a, b: asymIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bAsym.status === 'ok' && [bAsym.batch.runs, bAsym.batch.requestedRuns, bAsym.batch.deterministic, bAsym.batch.computeMs <= 7000]).toEqual([1, 10, true, true]);
  }, 45_000);

  it('场景 2（120v120 高弹丸远程）满足性能、内存、确定性与对称门禁', () => {
    const rangedIn = buildSpecial([item(492, 'Britons', 120)], [item(559, 'Chinese', 120)], { recordReplay: true }).input;
    const [r1, r2] = [runSim2d(rangedIn), runSim2d(rangedIn)];
    assertReplayInvariants(r1);
    assertReplayInvariants(r2);
    expect([r1.summary.duration, r1.summary.a.total.hp, r1.summary.b.total.hp]).toEqual([r2.summary.duration, r2.summary.a.total.hp, r2.summary.b.total.hp]);
    expect(Math.min(r1.summary.computeMs, r2.summary.computeMs)).toBeLessThanOrEqual(800);
    assertSwapSymmetry(rangedIn.a, rangedIn.b, { enabledHookIds: rangedIn.options?.enabledHookIds });
    const bR = runSim2dBatch({ a: rangedIn.a, b: rangedIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: rangedIn.options?.enabledHookIds } });
    expect(bR.status === 'ok' && [bR.batch.runs, bR.batch.requestedRuns, bR.batch.deterministic, bR.batch.computeMs <= 6500]).toEqual([10, 10, false, true]);
  }, 45_000);

  it('场景 3（120v120 三行混编胡斯掩护与重弹丸压测）满足性能、内存与对称门禁', () => {
    const mixIn = buildSpecial(
      [item(359, 'Bohemians', 40), item(1706, 'Bohemians', 40), item(1709, 'Bohemians', 40)],
      [item(359, 'Britons', 40), item(492, 'Britons', 40), item(530, 'Britons', 40)],
      { recordReplay: true },
    ).input;
    const [x1, x2] = [runSim2d(mixIn), runSim2d(mixIn)];
    assertReplayInvariants(x1);
    assertReplayInvariants(x2);
    expect([x1.summary.duration, x1.summary.a.total.hp]).toEqual([x2.summary.duration, x2.summary.a.total.hp]);
    expect(Math.min(x1.summary.computeMs, x2.summary.computeMs)).toBeLessThanOrEqual(1000);
    assertSwapSymmetry(mixIn.a, mixIn.b, { enabledHookIds: mixIn.options?.enabledHookIds });
    const bMix = runSim2dBatch({ a: mixIn.a, b: mixIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: mixIn.options?.enabledHookIds } });
    expect(bMix.status === 'ok' && [bMix.batch.runs, bMix.batch.requestedRuns, bMix.batch.deterministic, bMix.batch.computeMs <= 8500]).toEqual([10, 10, false, true]);
    assertReplayInvariants(
      runSim2d(buildSpecial([item(359, 'Bohemians', 40), item(1706, 'Bohemians', 40), item(492, 'Bohemians', 40)], [item(559, 'Chinese', 120)], { recordReplay: true }).input),
    );
  }, 45_000);

  it('场景 4（480 槽 120v120 动态下马镜像）满足性能、内存与对称门禁', () => {
    const konIn = buildSpecial([item(1227, 'Bulgarians', 120)], [item(1227, 'Bulgarians', 120)], { recordReplay: true }).input;
    const [k1, k2] = [runSim2d(konIn), runSim2d(konIn)];
    assertReplayInvariants(k1);
    assertReplayInvariants(k2);
    expect([k1.summary.winner, k1.summary.duration, k1.replay!.unitCount]).toEqual(['draw', k2.summary.duration, 480]);
    expect(Math.min(k1.summary.computeMs, k2.summary.computeMs)).toBeLessThanOrEqual(1500);
    const bKon = runSim2dBatch({ a: konIn.a, b: konIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: konIn.options?.enabledHookIds } });
    expect(bKon.status === 'ok' && [bKon.batch.runs, bKon.batch.requestedRuns, bKon.batch.deterministic, bKon.batch.computeMs <= 12_000]).toEqual([1, 10, true, true]);
  }, 45_000);

  it('300 秒长战两层回放压实与单局伤害缓存隔离', () => {
    const tank = makeSynth({ name: 'StressTank', hp: 5000, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, rof: 1 });
    const rLong = runSim2d({ a: [row(1, 120, tank)], b: [row(2, 120, tank)], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 300, recordReplay: true } });
    assertReplayInvariants(rLong);
    expect(rLong.summary.duration).toBe(300);

    const mutAtk = { 近战: 5 };
    const aF = makeSynth({ name: 'MutA', hp: 100, attack: mutAtk, armor: { 近战: 0, 穿刺: 0 }, rof: 1 });
    const bF = makeSynth({ name: 'MutB', hp: 100, attack: { 近战: 5 }, armor: { 近战: 0, 穿刺: 0 }, rof: 1 });
    const r1 = runSim2d({ a: [row(1, 5, aF)], b: [row(2, 5, bF)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(r1.status === 'ok' && r1.summary.winner).toBe('draw');
    mutAtk['近战'] = 50;
    const r2 = runSim2d({ a: [row(1, 5, aF)], b: [row(2, 5, bF)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(r2.status === 'ok' && r2.summary.winner).toBe('a');
  }, 30_000);
});
