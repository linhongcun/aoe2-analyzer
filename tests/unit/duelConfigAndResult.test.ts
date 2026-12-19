import { readFileSync } from 'node:fs';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS CI 策略脚本
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { CORE } from '../../src/data/core';
import { decodeDuelParams } from '../../src/domain/duelParams';
import type { MixedSideInput } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../src/domain/sim2d';
import { DuelConfigShare } from '../../src/features/duel/components/DuelConfigShare';
import { Group } from '../../src/features/duel/components/DuelResults';
import { OneTimeline } from '../../src/features/duel/components/DuelTimeline';
import { MixedStaticBuildingFallback } from '../../src/features/duel/components/MixedStaticBuildingFallback';
import {
  buildMixedSummaryViewModel,
  formatCostParts,
  isMixedTechErrorField,
  mixedSideInvestment,
  singleInvestmentDetailText,
  singleSideInvestment,
} from '../../src/features/duel/logic/duelInvestment';
import {
  createDuelModeMemory,
  markDuelInternalNavigation,
  memoryDecodedDuelParams,
  reconcileDuelModeMemory,
  recordDuelNumericEdit,
  recordMixedFirstRowsAsGroup,
  seedDuelModeMemory,
  setMixedEntryQuantities,
  setMixedRowQtySource,
  swapDuelGroupMemory,
} from '../../src/features/duel/logic/duelModeMemory';
import { duelOutcomeTitle } from '../../src/features/duel/logic/duelOutcomeCopy';
import { shareDurationLabel } from '../../src/features/duel/logic/duelResultHelpers';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { summarizeSim2dGroup } from '../../src/features/duel/logic/duelSummary';
import { formatGameSeconds } from '../../src/features/duel/logic/duelTime';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveExitDroppedTechs, resolveExitRetainedTechs, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { aggregateMixedTechFieldErrors, analyzeMixedTechIssues, mixedObjectChangeHint, removeMixedInapplicableTechs } from '../../src/features/duel/logic/mixedInvalidTechs';
import {
  buildSim2dKiteSummary,
  buildSim2dRowInput,
  deriveSim2dOpeningSummary,
  formatSim2dFallback,
  formatSim2dWorkerErrorFallback,
  sampleSim2dOneHitTimes,
  type DuelResolvedOutcome,
} from '../../src/features/duel/logic/sim2dAdapter';
import { costBreakdownParts, formatCostBreakdown, getSim2dFrameLossBreakdown } from '../../src/features/duel/logic/sim2dFrameCost';
import { buildSim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { SIM_CTX as ctx } from './helpers/coreContext';

const mustResolve = (uid: number, civ: string): Resolved => {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid}/${civ}`);
  return r;
};

const franks531Input = (): MixedSideInput => ({
  civ: 'Franks',
  age: '4',
  techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'],
  rows: [{ uid: '569', qty: '10' }, { uid: '531', qty: '10' }],
});

describe('单位 PK 四模式记忆、导航/互换与混编投入读数', () => {
  it('四模式独立记忆、混编回写、URL 优先级、导航幂等与互换', () => {
    const mem = createDuelModeMemory();
    recordDuelNumericEdit(mem, 'na', 7);
    recordDuelNumericEdit(mem, 'nb', 10);
    recordDuelNumericEdit(mem, 'bud', 1500);
    recordDuelNumericEdit(mem, 'vil', 9);
    recordDuelNumericEdit(mem, 'min', 8);
    expect(memoryDecodedDuelParams(mem, { mode: 'n', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ na: 7, nb: 10 });
    expect(memoryDecodedDuelParams(mem, { mode: 'r', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ bud: 1500 });
    expect(memoryDecodedDuelParams(mem, { mode: 't', na: 10, nb: 10, bud: 3000, vils: 10, mins: 10 })).toMatchObject({ vils: 9, mins: 8 });

    const dec = (q: string) => decodeDuelParams(new URLSearchParams(q));
    expect(memoryDecodedDuelParams(mem, dec('m=n'), new URLSearchParams('m=n'))).toMatchObject({ na: 7, nb: 10 });
    expect(memoryDecodedDuelParams(mem, dec('m=n&na=18&nb=12'), new URLSearchParams('m=n&na=18&nb=12'))).toMatchObject({ na: 18, nb: 12 });
    expect(memoryDecodedDuelParams(mem, dec('m=n&na=0&nb=201'), new URLSearchParams('m=n&na=0&nb=201'))).toMatchObject({ na: 10, nb: 200 });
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
    expect(recordMixedFirstRowsAsGroup(m2, mixedCfg)).toBe(true);
    expect(m2.group).toEqual({ na: 12, nb: 25, source: 'mixed' });

    // StrictMode 幂等 + 中间渲染不消费 internalTarget + keyless hash POP 重建
    const target = new URLSearchParams('m=1&a=569.Franks.4.&b=569.Franks.4.');
    const before = new URLSearchParams('m=mix&a=569.Franks.4.f&b=569.Franks.4.f');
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
    seedDuelModeMemory(m3, new URLSearchParams('m=t&vil=9&min=8'));
    expect(m3.time).toEqual({ vils: 9, mins: 8, source: 'link' });
    seedDuelModeMemory(m3, new URLSearchParams('m=r&bud=1500'));
    expect([m3.budget, m3.time]).toEqual([{ value: 1500, source: 'link' }, { vils: 10, mins: 10, source: 'default' }]);

    const m4 = createDuelModeMemory();
    const fr = new URLSearchParams('m=1&a=569.Franks.4.f&b=359.Japanese.4.f');
    const br = new URLSearchParams('m=n&a=531.Britons.4.f&b=359.Japanese.4.f&na=7&nb=10');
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
    const one = singleSideInvestment(bw, '1', 1, null)!;
    const eleven = singleSideInvestment(bw, 'n', 11, null)!;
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

    expect([
      isMixedTechErrorField('mix-a-techs'), isMixedTechErrorField('mix-a-invalid-tech-summary'),
      isMixedTechErrorField('mix-b-tech-conditions-summary'), isMixedTechErrorField('mix-a-qty-0'),
    ]).toEqual([true, true, true, false]);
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
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] })).toMatchObject({ kind: 'pure-field', countValue: '10 名', investmentValue: '1350' });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }, { uid: '6', qty: '10' }] })).toMatchObject({ extraRowsLabel: '另 1 行', countValue: '20 名', investmentValue: '1950' });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] })).toMatchObject({
      kind: 'field-buildings', compItems: ['10 野战', '1 建筑', '5 驻军'], countValue: '16 个', investmentValue: '2350',
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '109', pos: 'front' }] })).toMatchObject({ kind: 'pure-building', investmentValue: '375' });
    expect(summarize({ civ: 'Armenians', age: '4', techs: [], rows: [], buildings: [{ bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '1', entry: 'deposit' }] }] })).toMatchObject({
      kind: 'pure-building', compItems: ['1 圣物'], investmentValue: '200',
    });
    expect(summarize({ civ: 'Franks', age: '4', techs: [], rows: [] })).toMatchObject({ kind: 'empty', showWarning: true });
    expect(summarize({ civ: 'Franks', age: '4', techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'], rows: [{ uid: '569', qty: '10' }] })).toMatchObject({
      kind: 'invalid', investmentValue: '1350', investmentInvalid: false, showWarning: true,
    });
    expect(summarize({ civ: '', age: '4', techs: [], rows: [] }, true)).toMatchObject({ kind: 'pending', isPureField: false });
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
    const p1 = frankPair('569', '6');
    const p2 = frankPair('6', '569');
    expect([resolveExitRetainedTechs(CORE, p1, resolveMixedSide(ctx, CORE, p1, 'a')), resolveExitDroppedTechs(CORE, p1, resolveMixedSide(ctx, CORE, p1, 'a'))]).toEqual([
      [39, 67, 68, 75, 80, 81, 82], [47, 199, 200, 211, 212],
    ]);
    expect([resolveExitRetainedTechs(CORE, p2, resolveMixedSide(ctx, CORE, p2, 'a')), resolveExitDroppedTechs(CORE, p2, resolveMixedSide(ctx, CORE, p2, 'a'))]).toEqual([
      [47, 199, 200, 211, 212], [39, 67, 68, 75, 80, 81, 82],
    ]);
    const cleanExit: MixedSideInput = { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '12' }, { uid: '531', qty: '8' }] };
    expect(resolveExitDroppedTechs(CORE, cleanExit, resolveMixedSide(ctx, CORE, cleanExit, 'a'))).toEqual([]);

    for (const file of ['src/features/duel/duel-headings.css', 'src/features/duel/duel-result.css', 'src/features/duel/duel-extras.css', 'src/features/duel/duel-sticky.css']) {
      expect(duelCssOnly(null, readFileSync(file, 'utf8')), file).toBe(true);
    }
  });
});

describe('单位 PK 结果口径、城堡坍塌战损核算与回归渲染', () => {
  it('时间格式、胜负标题、游侠对戟兵证据与城堡坍塌+驻军三资源战损', () => {
    expect([100.8, 100.85, 107.65, 121.25, 13].map(formatGameSeconds)).toEqual(['100.8', '100.85', '107.65', '121.25', '13']);
    expect([
      duelOutcomeTitle('win', 'a', '游侠'), duelOutcomeTitle('win', 'b', '日本', true), duelOutcomeTitle('draw', 'draw', ''),
      duelOutcomeTitle('timeout', null, ''), duelOutcomeTitle('disengaged', null, ''),
      shareDurationLabel('win', 'sim2d'), shareDurationLabel('timeout', 'sim2d'),
      shareDurationLabel('win', 'analytic-fallback'), shareDurationLabel('timeout', 'analytic-fallback'), shareDurationLabel('win', 'static-fallback'),
    ]).toEqual(['A · 游侠 获胜', 'B 方 · 日本获胜', '平局 · 同时全灭', '未分 · 对局超时', '未分 · 脱离接战', '终局时长', '停止时长', '估算时长', '估算停止时长', '理论攻击用时']);

    const pal = mustResolve(569, 'Franks');
    const halb = mustResolve(359, 'Japanese');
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
      ['125 木', '225 金', '650 石'],
      '1000（125 木 · 225 金 · 650 石）',
    ]);
  });

  it('静态建筑超限/异常回退、DuelConfigShare 禁用、Group 缺失回放与 OneTimeline 交互点', () => {
    const input = {
      rule: MIXED_RULE, data: '188329',
      a: { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '121' }] },
      b: { civ: 'Aztecs', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear' as const, garrison: [{ uid: '4', qty: '5', entry: 'enter' as const }] }] },
    };
    const [vA, vB] = [resolveMixedSide(ctx, CORE, input.a, 'a'), resolveMixedSide(ctx, CORE, input.b, 'b')];
    const renderFallback = (outcome: DuelResolvedOutcome, retry = false) =>
      renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: '/duel' },
          createElement(MixedStaticBuildingFallback, {
            outcome, input, a: vA, b: vB, hasModeledSplash: !retry, friendlyFireOnAllies: true, formatUnitLabel: (u) => u.zh,
            headingRef: createRef<HTMLHeadingElement>(), ...(retry ? { onRetrySim2d: () => {} } : {}), onEdit: () => {}, onShare: () => {},
          }),
        ),
      );
    const overHtml = renderFallback({
      engineKind: 'static-fallback', configSig: 'overcap-121', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      fallbackNotice: formatSim2dFallback({ status: 'fallback', reason: 'over-unit-cap', side: 'a', limit: 120, message: 'A 方超限' }, 121, 6),
    });
    expect(overHtml).toContain('A 方有 121 个实体，超过每侧 120 个的上限');
    expect(overHtml).not.toContain('已回落');
    const errHtml = renderFallback(
      {
        engineKind: 'static-fallback', configSig: 'err', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
        fallbackNotice: formatSim2dWorkerErrorFallback('2D 异常', 25, 6, false),
      },
      true,
    );
    expect(errHtml).toContain('重新尝试 2D 推演');
    expect(errHtml).not.toContain('已回落');

    expect(renderToStaticMarkup(createElement(DuelConfigShare, { disabled: true }))).toContain('当前配置无效或预算不足');
    expect(renderToStaticMarkup(createElement(DuelConfigShare, { disabled: false }))).toContain('链接只带配置，打开后重新计算');

    const pal = mustResolve(569, 'Franks');
    const halb = mustResolve(359, 'Japanese');
    const [aRows, bRows] = [[buildSim2dRowInput(pal, 10)], [buildSim2dRowInput(halb, 10)]];
    const gRes = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    if (gRes.status !== 'ok') throw new Error('expected ok');
    const gHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10' },
        createElement(Group, {
          ctx, A: pal, B: halb, na: 10, nb: 10, mode: 'n', bud: 0,
          outcome: {
            engineKind: 'sim2d', configSig: 'missing-rep', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false,
            sim2d: { summary: gRes.summary, replay: undefined, viewModel: undefined, kiteSummary: buildSim2dKiteSummary(gRes.summary, aRows, bRows, undefined), opening: deriveSim2dOpeningSummary(gRes.summary), replayUnavailable: true },
            stickySummary: summarizeSim2dGroup(pal, halb, gRes.summary),
          },
        }),
      ),
    );
    expect(gHtml).toContain('data-t="replay-missing-track"');

    const tlHtml = renderToStaticMarkup(
      createElement(OneTimeline, {
        A: pal, B: halb, onSeekTime: () => {},
        sim2d: { duration: 6.2, status: 'win', winner: 'a', hitsA: [0.5, 2.4, 4.3, 6.2], hitsB: [0.5, 2.75, 5], aDamagePerHit: 15, bDamagePerHit: 37, winnerHp: 81, loserMaxHp: 60 },
      }),
    );
    expect((tlHtml.match(/<button\b/g) ?? []).length).toBe(7);
    expect([tlHtml.includes('data-t="duel-hit-point-ab-a-0"'), tlHtml.includes('data-t="duel-hit-point-ba-b-0"'), tlHtml.includes('data-t="duel-hit-point-ab-b-0"')]).toEqual([true, true, false]);
  });
});
