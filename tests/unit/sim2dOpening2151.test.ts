import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { runSim2d, SIM2D_DEFAULT_SEED, type Sim2dRuntimeUnit, type Sim2dSide } from '../../src/domain/sim2d/index';
import { Sim2dOpeningTracker } from '../../src/domain/sim2d/openingTracker';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveOpeningVolleyAt } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, findSim2dFrameIndex, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';
import { Sim2dOpeningBlock } from '../../src/features/duel/components/Sim2dOpeningBlock';
import { ctx, trees } from './helpers';

interface ItemSpec {
  readonly uid: number;
  readonly civ: string;
  readonly count: number;
  readonly techs?: 'f' | 'c' | number[];
}

function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f'): Resolved {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

function item(uid: number, civ: string, count: number, techs: 'f' | 'c' | number[] = 'f'): ItemSpec {
  return { uid, civ, count, techs };
}

function runUnits(aItems: readonly ItemSpec[], bItems: readonly ItemSpec[], recordReplay = false) {
  const source = (x: ItemSpec) => ({ resolved: getRes(x.uid, x.civ, x.techs), count: x.count });
  const bundle = buildSim2dSpecialBundle(ctx, aItems.map(source), bItems.map(source));
  const out = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bundle.enabledHookIds },
  });
  if (out.status !== 'ok') throw new Error(`expected sim2d ok: ${out.message}`);
  return { out, bundle };
}

function buildingSlot(civ: string, bid: number, placement: 'front' | 'rear' = 'front') {
  const compiled = compileSim2dBuildingSlot({ core: CORE, trees }, { civ, age: 4, buildingId: bid, placement, selectedTechIds: [] });
  if (!compiled.ok) throw new Error(compiled.errors.join(';'));
  return compiled.slot!;
}

function trackerUnit(id: number, side: Sim2dSide, rof = 2): Sim2dRuntimeUnit {
  return { id, side, fighter: { rof } } as unknown as Sim2dRuntimeUnit;
}

describe('2D 远程先手真源、五类截止与镜像对称', () => {
  it('AC1：1v1 劲弩还击截断为 3.10 秒 / 2 轮，换边逐字段镜像且可结构化克隆', () => {
    const forward = runUnits([item(492, 'Britons', 1)], [item(492, 'Italians', 1)], true);
    expect(forward.out.summary.duration).toBeCloseTo(16.1, 6);
    expect(forward.out.summary.winner).toBe('b');
    expect(forward.out.summary.keyTimes).toMatchObject({
      firstFireAt: 0.9,
      firstFireSide: 'a',
      firstFireAtA: 0.9,
      firstFireAtB: 4,
      returnFireAt: 4,
      returnFireSide: 'b',
    });
    expect(forward.out.summary.opening).toEqual({
      side: 'a',
      startAt: 0.9,
      endAt: 4,
      duration: 3.1,
      endReason: 'return-fire',
      volleys: 2,
      volleyTimes: [0.9, 2.9],
      releaseCount: 2,
      isMixedRof: false,
    });
    expect(structuredClone(forward.out.summary)).toEqual(forward.out.summary);

    const mirror = runUnits([item(492, 'Italians', 1)], [item(492, 'Britons', 1)]);
    expect(mirror.out.summary.keyTimes).toMatchObject({ firstFireAt: 0.9, firstFireSide: 'b', returnFireAt: 4, returnFireSide: 'a' });
    expect(mirror.out.summary.opening).toEqual({ ...forward.out.summary.opening!, side: 'b' });

    const vm = buildSim2dReplayViewModel({
      kind: 'one',
      summary: forward.out.summary,
      replay: forward.out.replay!,
      aRows: forward.bundle.a,
      bRows: forward.bundle.b,
      aCivZh: '不列颠',
      bCivZh: '意大利',
    });
    expect(vm.markers.find((m) => m.kind === 'return-fire')).toMatchObject({ t: 4, eventT: 4, label: '对方还击 4s', side: 'b' });
    expect(getSim2dFrameMetrics(vm, findSim2dFrameIndex(forward.out.replay!.times, 2.9)).openingVolley).toBe(2);
    expect(getSim2dFrameMetrics(vm, findSim2dFrameIndex(forward.out.replay!.times, 4)).openingVolley).toBe(0);
  });

  it('AC2：20v20 同口径截断，20 秒阶段切出远程对射且不再残留先手徽章', () => {
    const { out, bundle } = runUnits([item(492, 'Britons', 20)], [item(492, 'Italians', 20)], true);
    expect(out.summary.opening).toMatchObject({
      side: 'a',
      startAt: 0.9,
      endAt: 4,
      duration: 3.1,
      endReason: 'return-fire',
      volleys: 2,
      volleyTimes: [0.9, 2.9],
      isMixedRof: false,
    });
    expect(resolveOpeningVolleyAt(out.summary.opening, 2.9)).toBe(2);
    expect(resolveOpeningVolleyAt(out.summary.opening, 4)).toBe(0);
    const vm = buildSim2dReplayViewModel({
      kind: 'group',
      summary: out.summary,
      replay: out.replay!,
      aRows: bundle.a,
      bRows: bundle.b,
      aCivZh: '不列颠',
      bCivZh: '意大利',
    });
    const metrics = getSim2dFrameMetrics(vm, findSim2dFrameIndex(out.replay!.times, 20));
    expect(metrics.openingSide).toBeNull();
    expect(metrics.openingVolley).toBe(0);
    expect(metrics.phase.label).toBe('远程对射 · 换血中');
  });

  it('精锐风琴炮全盲区截止：1.15/4.60 两轮、7.15 停火且有/无回放完全同真源', () => {
    const make = (recordReplay: boolean) => runUnits([item(1003, 'Portuguese', 1)], [item(567, 'Goths', 1)], recordReplay);
    const noReplay = make(false);
    const withReplay = make(true);
    const expected = {
      side: 'a',
      startAt: 1.15,
      endAt: 7.15,
      duration: 6,
      endReason: 'all-blind',
      volleys: 2,
      volleyTimes: [1.15, 4.6],
      releaseCount: 2,
      isMixedRof: false,
    };
    expect(noReplay.out.summary.opening).toEqual(expected);
    expect(withReplay.out.summary.opening).toEqual(expected);
    expect(withReplay.out.summary.keyTimes.meleeContactAt).toBeCloseTo(8.05, 6);
  });

  it('近战接敌截止：精锐诸葛弩副弹不重复计轮，火矛兵远程充能也计入先手', () => {
    const chu = runUnits([item(559, 'Chinese', 5)], [item(569, 'Franks', 8)]);
    expect(chu.out.summary.opening).toMatchObject({
      side: 'a',
      startAt: 0.7,
      endAt: 5.4,
      duration: 4.7,
      endReason: 'melee-contact',
      volleys: 2,
      volleyTimes: [0.7, 3.1],
      releaseCount: 10,
      isMixedRof: false,
    });

    const fireLancer = runUnits([item(1901, 'Chinese', 5)], [item(569, 'Franks', 8)]);
    expect(fireLancer.out.summary.opening).toMatchObject({
      side: 'a',
      startAt: 0.85,
      endAt: 2.2,
      duration: 1.35,
      endReason: 'melee-contact',
      volleys: 1,
      releaseCount: 5,
    });
  });

  it('20 劲弩对 1 民兵：对侧未还击即全灭按活跃交战结束封口', () => {
    const { out } = runUnits([item(492, 'Britons', 20)], [item(74, 'Franks', 1)]);
    expect(out.summary.duration).toBeCloseTo(2.8, 6);
    expect(out.summary.winner).toBe('a');
    expect(out.summary.keyTimes.returnFireAt).toBeNull();
    expect(out.summary.opening).toEqual({
      side: 'a',
      startAt: 0.9,
      endAt: 2.8,
      duration: 1.9,
      endReason: 'enemy-annihilated',
      volleys: 1,
      volleyTimes: [0.9],
      releaseCount: 20,
      isMixedRof: false,
    });
  });

  it('中国轻骑 vs 条顿手推炮：5.30 全盲区停火先于 8.35 近战，回放区分全盲区', () => {
    const { out, bundle } = runUnits([item(546, 'Chinese', 1)], [item(36, 'Teutons', 1)], true);
    expect(out.summary.opening).toEqual({
      side: 'b',
      startAt: 0.7,
      endAt: 5.3,
      duration: 4.6,
      endReason: 'all-blind',
      volleys: 1,
      volleyTimes: [0.7],
      releaseCount: 1,
      isMixedRof: false,
    });
    expect(out.summary.keyTimes.meleeContactAt).toBeCloseTo(8.35, 6);

    const vm = buildSim2dReplayViewModel({
      kind: 'one',
      summary: out.summary,
      replay: out.replay!,
      aRows: bundle.a,
      bRows: bundle.b,
      aCivZh: '中国',
      bCivZh: '条顿',
    });
    const blindFrame = vm.frameAllBlindSide.findIndex((side) => side === 'b');
    expect(blindFrame).toBeGreaterThan(0);
    const metrics = getSim2dFrameMetrics(vm, blindFrame);
    expect(metrics.b.allBlind).toBe(true);
    expect(metrics.blindSide).toBe('b');
    expect(metrics.openingSide).toBeNull();
    expect(metrics.phase.label).toBe('盲区停火');
  });

  it('异攻速混编：手推炮局部盲区不截断窗口，统计主射手轮次与全部出手次数', () => {
    const { out, bundle } = runUnits([item(36, 'Italians', 1), item(492, 'Italians', 1)], [item(567, 'Goths', 6)], true);
    expect(out.summary.opening).toEqual({
      side: 'a',
      startAt: 0.85,
      endAt: 10.45,
      duration: 9.6,
      endReason: 'melee-contact',
      volleys: 4,
      volleyTimes: [0.85, 6.05, 7.75, 9.45],
      releaseCount: 5,
      isMixedRof: true,
    });

    const vm = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: out.summary,
      replay: out.replay!,
      aRows: bundle.a,
      bRows: bundle.b,
      aCivZh: '意大利',
      bCivZh: '哥特',
    });
    const partialFrame = vm.frameBlindSide.findIndex((side) => side === 'a');
    expect(partialFrame).toBeGreaterThan(0);
    expect(vm.frameAllBlindSide[partialFrame]).toBeNull();
    expect(getSim2dFrameMetrics(vm, partialFrame).a.blind).toBe(true);
    expect(getSim2dFrameMetrics(vm, partialFrame).a.allBlind).toBe(false);

    const mirrorRanged = runUnits([item(36, 'Italians', 1), item(492, 'Italians', 1)], [item(492, 'Britons', 10)]);
    expect(mirrorRanged.out.summary.opening).toMatchObject({
      startAt: 0.9,
      endAt: 1.8,
      endReason: 'return-fire',
      volleys: 1,
      releaseCount: 1,
      isMixedRof: false,
    });
  });

  it('AC4 近远协同对射：满科技长枪与无科技长矛两套配置均按还击而非近战截断', () => {
    const full = runUnits(
      [item(358, 'Britons', 5, 'f'), item(492, 'Britons', 10, 'f')],
      [item(358, 'Italians', 5, 'f'), item(492, 'Italians', 10, 'f')],
    );
    expect(full.out.summary.keyTimes.meleeContactAt).toBeCloseTo(5.55, 6);
    expect(full.out.summary.opening).toEqual({
      side: 'a',
      startAt: 1.75,
      endAt: 3.2,
      duration: 1.45,
      endReason: 'return-fire',
      volleys: 1,
      volleyTimes: [1.75],
      releaseCount: 10,
      isMixedRof: false,
    });

    const noTech = runUnits(
      [item(93, 'Britons', 5, []), item(492, 'Britons', 10, [])],
      [item(93, 'Italians', 5, []), item(492, 'Italians', 10, [])],
    );
    expect(noTech.out.summary.keyTimes.meleeContactAt).toBeCloseTo(4.05, 6);
    expect(noTech.out.summary.opening).toEqual({
      side: 'a',
      startAt: 1.8,
      endAt: 2.85,
      duration: 1.05,
      endReason: 'return-fire',
      volleys: 1,
      volleyTimes: [1.8],
      releaseCount: 10,
      isMixedRof: false,
    });
  });

  it('对称同时开火不产生单边先手，普攻近战也无先手窗口', () => {
    const sym = runUnits([item(492, 'Britons', 10)], [item(492, 'Britons', 10)]);
    expect(sym.out.summary.keyTimes.firstFireSide).toBe('both');
    expect(sym.out.summary.opening).toBeNull();

    const melee = runUnits([item(569, 'Franks', 1)], [item(359, 'Japanese', 1)]);
    expect(melee.out.summary.keyTimes.firstFireAt).toBeNull();
    expect(melee.out.summary.opening).toBeNull();
  });
});

describe('建筑攻速与还击帧钉住', () => {
  it('城堡 1.05 秒首发、劲弩 2.45 秒还击并对齐 2.5 秒画面帧，多副箭只计 1 轮', () => {
    const aItems = [item(492, 'Britons', 10, [])];
    const source = (x: ItemSpec) => ({ resolved: getRes(x.uid, x.civ, x.techs), count: x.count });
    const bundle = buildSim2dSpecialBundle(ctx, aItems.map(source), []);
    const castle = buildingSlot('Britons', 82, 'front');
    const out = runSim2d({
      a: bundle.a,
      b: [],
      buildings: { a: [], b: [castle] },
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: bundle.enabledHookIds },
    });
    if (out.status !== 'ok') throw new Error('expected castle sim ok');
    expect(out.summary.keyTimes).toMatchObject({ firstFireAt: 1.05, firstFireSide: 'b', returnFireAt: 2.45, returnFireSide: 'a' });
    expect(out.summary.opening).toEqual({
      side: 'b',
      startAt: 1.05,
      endAt: 2.45,
      duration: 1.4,
      endReason: 'return-fire',
      volleys: 1,
      volleyTimes: [1.05],
      releaseCount: 1,
      isMixedRof: false,
    });
    expect(out.replay!.events.filter((ev) => ev.kind === 'return_fire')).toHaveLength(1);
    expect(Array.from(out.replay!.times).some((t) => Math.abs(t - 2.45) < 1e-6)).toBe(false);

    const vm = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: out.summary,
      replay: out.replay!,
      aRows: bundle.a,
      bRows: [],
      aCivZh: '不列颠',
      bCivZh: '不列颠',
    });
    expect(vm.markers.find((m) => m.kind === 'return-fire')).toMatchObject({ t: 2.5, eventT: 2.45, label: '对方还击 2.5s', side: 'a' });
  });

  it('土耳其炮塔真实 6 秒攻速只计 1 轮；城堡+炮塔异攻速计 3 轮共 4 次出手', () => {
    const paladins = buildSim2dSpecialBundle(ctx, [], [{ resolved: getRes(569, 'Franks'), count: 4 }]);
    const bbt = buildingSlot('Turks', 236, 'front');
    const single = runSim2d({ a: [], b: paladins.b, buildings: { a: [bbt], b: [] }, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    if (single.status !== 'ok') throw new Error('expected bombard tower sim ok');
    expect(bbt.fighter.rof).toBeCloseTo(6, 6);
    expect(single.summary.opening).toEqual({
      side: 'a',
      startAt: 0.7,
      endAt: 6.05,
      duration: 5.35,
      endReason: 'melee-contact',
      volleys: 1,
      volleyTimes: [0.7],
      releaseCount: 1,
      isMixedRof: false,
    });

    const tenPaladins = buildSim2dSpecialBundle(ctx, [], [{ resolved: getRes(569, 'Franks'), count: 10 }]);
    const castle = buildingSlot('Turks', 82, 'front');
    const mixed = runSim2d({ a: [], b: tenPaladins.b, buildings: { a: [castle, bbt], b: [] }, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    if (mixed.status !== 'ok') throw new Error('expected mixed buildings sim ok');
    expect(mixed.summary.opening).toEqual({
      side: 'a',
      startAt: 0.7,
      endAt: 6.1,
      duration: 5.4,
      endReason: 'melee-contact',
      volleys: 3,
      volleyTimes: [0.7, 2.7, 4.7],
      releaseCount: 4,
      isMixedRof: true,
    });
  });
});

describe('OpeningTracker 合成边界：同刻排除、脱离、全灭与尾流封口', () => {
  it('同 tick 还击严格排除先手方同刻释放，A/B 交换后逐字段镜像', () => {
    const make = (first: Sim2dSide) => {
      const other: Sim2dSide = first === 'a' ? 'b' : 'a';
      const tracker = new Sim2dOpeningTracker();
      tracker.recordRangedRelease(trackerUnit(0, first), 1);
      tracker.recordRangedRelease(trackerUnit(0, first), 2);
      tracker.recordRangedRelease(trackerUnit(1, other), 2);
      return tracker.finalize(10);
    };
    const aFirst = make('a');
    const bFirst = make('b');
    expect(aFirst.opening).toMatchObject({ side: 'a', endAt: 2, endReason: 'return-fire', volleys: 1, releaseCount: 1, volleyTimes: [1] });
    expect(bFirst.opening).toMatchObject({ side: 'b', endAt: 2, endReason: 'return-fire', volleys: 1, releaseCount: 1, volleyTimes: [1] });
    expect(aFirst.keyTimes.returnFireAt).toBe(2);
    expect(bFirst.keyTimes.returnFireAt).toBe(2);
  });

  it('同 tick 双首发为 both；近战同刻优先于还击', () => {
    const both = new Sim2dOpeningTracker();
    both.recordRangedRelease(trackerUnit(0, 'a'), 1);
    both.recordRangedRelease(trackerUnit(1, 'b'), 1);
    expect(both.finalize(10).keyTimes.firstFireSide).toBe('both');
    expect(both.finalize(10).opening).toBeNull();

    const melee = new Sim2dOpeningTracker();
    melee.recordRangedRelease(trackerUnit(0, 'a'), 1);
    melee.recordRangedRelease(trackerUnit(1, 'b'), 2);
    melee.recordMeleeContact(trackerUnit(2, 'b'), 2);
    expect(melee.finalize(10).opening).toMatchObject({ endAt: 2, endReason: 'melee-contact', volleys: 1 });
  });

  it('脱离接战与活跃交战结束分别按 ④⑤ 封口，尾流 finalTime 不拖长窗口', () => {
    const disengaged = new Sim2dOpeningTracker();
    disengaged.recordRangedRelease(trackerUnit(0, 'a'), 1);
    disengaged.markDisengaged(3);
    expect(disengaged.finalize(10).opening).toMatchObject({ endAt: 3, duration: 2, endReason: 'disengaged' });

    const annihilated = new Sim2dOpeningTracker();
    annihilated.recordRangedRelease(trackerUnit(0, 'a'), 1);
    annihilated.markCombatEnded(2.4);
    const result = annihilated.finalize(3.2);
    expect(result.opening).toMatchObject({ endAt: 2.4, duration: 1.4, endReason: 'enemy-annihilated', volleys: 1 });
  });
});


describe('Sim2dOpeningBlock 逐字边界文案', () => {
  function summaryFor(opening: Parameters<typeof Sim2dOpeningBlock>[0]['opening'], aliveB = 0) {
    const total = { alive: 0 };
    return {
      keyTimes: {
        firstFireAt: 0.9,
        firstFireSide: opening?.side ?? 'a',
        firstFireAtA: 0.9,
        firstFireAtB: null,
        returnFireAt: null,
        returnFireSide: null,
        meleeContactAt: null,
        disengagedAt: null,
      },
      opening,
      a: { total },
      b: { total: { ...total, alive: aliveB } },
    } as Parameters<typeof Sim2dOpeningBlock>[0]['summary'];
  }

  function renderCopy(summary: Parameters<typeof Sim2dOpeningBlock>[0]['summary'], opening: Parameters<typeof Sim2dOpeningBlock>[0]['opening']): string {
    return renderToStaticMarkup(React.createElement(Sim2dOpeningBlock, { summary, opening })).replace(/<[^>]+>/gu, '');
  }

  function openingFor(endReason: NonNullable<Parameters<typeof Sim2dOpeningBlock>[0]['opening']>['endReason']) {
    return { side: 'a' as const, startAt: 0.9, endAt: 4, duration: 3.1, endReason, volleys: 2, volleyTimes: [0.9, 2.9], releaseCount: 2, isMixedRof: false };
  }

  it('覆盖五类截断、超时退化、异攻速与三类无先手文案', () => {
    expect(renderCopy(summaryFor(openingFor('return-fire')), openingFor('return-fire'))).toContain('A 方 0.9 秒首发，B 方 4 秒远程还击。');
    expect(renderCopy(summaryFor(openingFor('melee-contact')), openingFor('melee-contact'))).toContain('A 方 0.9 秒首发，4 秒近战接敌。');
    expect(renderCopy(summaryFor(openingFor('all-blind')), openingFor('all-blind'))).toContain('A 方 0.9 秒首发，4 秒因盲区全部停火。');
    expect(renderCopy(summaryFor(openingFor('disengaged')), openingFor('disengaged'))).toContain('A 方 0.9 秒首发，4 秒双方脱离接战。');
    expect(renderCopy(summaryFor(openingFor('enemy-annihilated'), 0), openingFor('enemy-annihilated'))).toContain('A 方 0.9 秒首发，B 方 4 秒全灭，未还击。');
    expect(renderCopy(summaryFor(openingFor('enemy-annihilated'), 3), openingFor('enemy-annihilated'))).toContain('至 4 秒模拟停止时 B 方仍未还击。');

    const mixed = { ...openingFor('melee-contact'), volleys: 4, releaseCount: 5, isMixedRof: true };
    const mixedHtml = renderToStaticMarkup(React.createElement(Sim2dOpeningBlock, { summary: summaryFor(mixed), opening: mixed }));
    expect(mixedHtml).toContain('主射手最高');
    expect(mixedHtml).toContain('5 次出手');

    const bothBase = summaryFor(null);
    const both = { ...bothBase, keyTimes: { ...bothBase.keyTimes, firstFireSide: 'both' as const } };
    expect(renderCopy(both, null)).toContain('双方于 0.9 秒 同时开火，无单边先手。');
    const noFireBase = summaryFor(null);
    const noFire = { ...noFireBase, keyTimes: { ...noFireBase.keyTimes, firstFireAt: null, firstFireSide: null } };
    expect(renderCopy(noFire, null)).toContain('本场无远程开火，无单边先手。');
    expect(renderCopy(summaryFor(null), null)).toContain('近战接敌不晚于首次开火，无单边先手。');
  });
});
