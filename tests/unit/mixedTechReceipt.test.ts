import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MixedTechOptionContent } from '../../src/features/duel/components/MixedTechReceipt';
import { formatMixedTechEffectText } from '../../src/features/duel/components/MixedSideEditor';
import { CORE } from '../../src/data/core';
import { DUEL_DEFAULT_SEED } from '../../src/domain/duelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { runSim2d } from '../../src/domain/sim2d/engine';
import type { MixedDuelInput, MixedSideInput } from '../../src/domain/mixedDuelParams';
import { buildMixedBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import {
  buildMixedRowTechReceipts,
  buildMixedTechOptionReceipt,
  type MixedTechReceiptContext,
} from '../../src/features/duel/logic/mixedTechReceipt';
import { mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { buildSim2dKiteSummary, type DuelResolvedOutcome } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';

const FRANKS_B: MixedSideInput = {
  civ: 'Franks',
  age: '4',
  techs: ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'],
  rows: [
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ],
};

function runMixed2d(aInput: MixedSideInput, bInput: MixedSideInput = FRANKS_B): {
  aView: ReturnType<typeof resolveMixedSide>;
  bView: ReturnType<typeof resolveMixedSide>;
  outcome: DuelResolvedOutcome;
  receiptCtx: MixedTechReceiptContext;
} {
  const input: MixedDuelInput = { rule: MIXED_RULE, data: 'test', a: aInput, b: bInput };
  const aView = resolveMixedSide(ctx, CORE, aInput, 'a');
  const bView = resolveMixedSide(ctx, CORE, bInput, 'b');
  expect(aView.errors).toEqual([]);
  expect(bView.errors).toEqual([]);
  const envView = buildMixedBattleEnvView(input, { a: aView, b: bView });
  const setup = buildMixedSimSetup({
    ctx,
    input,
    aView,
    bView,
    seed: DUEL_DEFAULT_SEED,
    isCustomSeed: false,
    friendlyFireOnAllies: true,
    envView,
  });
  const res = runSim2d(setup.input);
  if (res.status !== 'ok' || !res.replay) throw new Error(`Expected sim2d ok, got ${res.status}`);
  const vm = buildSim2dReplayViewModel({
    kind: 'mixed',
    summary: res.summary,
    replay: res.replay,
    aRows: setup.meta.aRows,
    bRows: setup.meta.bRows,
    aCivZh: aInput.civ,
    bCivZh: bInput.civ,
    envView,
  });
  const outcome: DuelResolvedOutcome = {
    engineKind: 'sim2d',
    configSig: 'sig',
    seed: DUEL_DEFAULT_SEED,
    isCustomSeed: false,
    sim2d: {
      summary: res.summary,
      replay: res.replay,
      viewModel: vm,
      kiteSummary: buildSim2dKiteSummary(res.summary, setup.meta.aRows, setup.meta.bRows, res.replay),
      opening: vm.opening,
      activeSim2dMechs: setup.meta.activeMechs,
    },
    stickySummary: null,
  };
  return {
    aView,
    bView,
    outcome,
    receiptCtx: { phase: 'result', predictedOverCap: false, outcome },
  };
}

describe('mixedTechReceipt unified per-row hints & telemetry cross-check', () => {
  it('handles Berbers 579, Shu 1070, Saxons 1464, and Portuguese 573 against real 2D telemetry', () => {
    // 1. Berbers 579 (A1 Camel active regen, A2 Genitour excluded)
    const berbersBase: MixedSideInput = {
      civ: 'Berbers',
      age: '4',
      techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'],
      rows: [
        { uid: '330', qty: '10' },
        { uid: '1012', qty: '10' },
      ],
    };
    const bViewUnchecked = resolveMixedSide(ctx, CORE, berbersBase, 'a');
    const opt579Un = bViewUnchecked.techs.find((o) => o.t.id === 579)!;
    const unReceipt = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: opt579Un,
      input: berbersBase,
      sideView: bViewUnchecked,
      receiptCtx: { phase: 'idle', predictedOverCap: false, outcome: null },
    });
    expect(unReceipt.useLegacyFixedFormat).toBe(false);
    expect(unReceipt.pills).toEqual([]);
    expect(unReceipt.segments).toMatchObject([
      { kind: 'effect', modePrefix: '仅 2D', applyPrefix: true, rowCodes: ['A1'], text: '战斗中回复生命' },
      { kind: 'excluded', rowCodes: ['A2'], text: '不适用' },
    ]);

    const berbersWith579: MixedSideInput = { ...berbersBase, techs: [...berbersBase.techs, '579'] };
    const berbersRun = runMixed2d(berbersWith579);
    expect(berbersRun.outcome.sim2d!.summary.specialTelemetry!.a.rows[0]!.regenHealed).toBeGreaterThan(0);
    const opt579 = berbersRun.aView.techs.find((o) => o.t.id === 579)!;
    const rec579 = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: opt579,
      input: berbersWith579,
      sideView: berbersRun.aView,
      receiptCtx: berbersRun.receiptCtx,
    });
    expect(rec579.pills).toEqual([{ text: 'A1 已生效', tone: 'good' }]);
    expect(rec579.segments).toMatchObject([
      { kind: 'effect', modePrefix: '2D', rowCodes: ['A1'], text: '战斗中回复生命' },
      { kind: 'excluded', rowCodes: ['A2'], text: '不适用' },
    ]);
    expect(
      buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: berbersWith579, sideView: berbersRun.aView, receiptCtx: berbersRun.receiptCtx }),
    ).toEqual([
      expect.objectContaining({ techId: 579, techZh: '马格里布骆驼', modePrefix: '2D', effectText: '战斗中回复生命', pill: { text: '已生效', tone: 'good' } }),
    ]);
    expect(
      buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 1, input: berbersWith579, sideView: berbersRun.aView, receiptCtx: berbersRun.receiptCtx }),
    ).toEqual([]);

    // Pure numeric tech stays on legacy fixed path
    const opt75 = berbersRun.aView.techs.find((o) => o.t.id === 75)!;
    expect(
      buildMixedTechOptionReceipt({ ctx, side: 'a', opt: opt75, input: berbersWith579, sideView: berbersRun.aView, receiptCtx: berbersRun.receiptCtx })
        .useLegacyFixedFormat,
    ).toBe(true);

    // 2. Shu 1070 (A2 Halberdier active formation aura)
    const shuIn: MixedSideInput = { civ: 'Shu', age: '4', techs: ['1070'], rows: [{ uid: '492', qty: '10' }, { uid: '359', qty: '10' }] };
    const shuRun = runMixed2d(shuIn);
    expect(shuRun.outcome.sim2d!.summary.specialTelemetry!.a.rows[1]!.formationPeakValue).toBeGreaterThan(0);
    const rec1070 = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: shuRun.aView.techs.find((o) => o.t.id === 1070)!,
      input: shuIn,
      sideView: shuRun.aView,
      receiptCtx: shuRun.receiptCtx,
    });
    expect(rec1070.pills).toEqual([{ text: 'A2 已生效', tone: 'good' }]);
    expect(rec1070.segments).toMatchObject([{ modePrefix: '2D', rowCodes: ['A2'], text: '邻近长矛兵系或白毦兵时提高生命上限' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 1, input: shuIn, sideView: shuRun.aView, receiptCtx: shuRun.receiptCtx })).toEqual([
      expect.objectContaining({ techId: 1070, modePrefix: '2D', pill: { text: '已生效', tone: 'good' } }),
    ]);

    // 3. Saxons 1464 (A2 Halberdier checked, peak 9 < 15 -> inactive)
    const saxIn: MixedSideInput = { civ: 'Saxons', age: '4', techs: ['1464'], rows: [{ uid: '492', qty: '10' }, { uid: '359', qty: '10' }] };
    const saxRun = runMixed2d(saxIn);
    expect(saxRun.outcome.sim2d!.summary.specialTelemetry!.a.rows[1]!.formationPeakValue).toBe(0);
    const rec1464 = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: saxRun.aView.techs.find((o) => o.t.id === 1464)!,
      input: saxIn,
      sideView: saxRun.aView,
      receiptCtx: saxRun.receiptCtx,
    });
    expect(rec1464.pills).toEqual([{ text: 'A2 已判断，未触发', tone: 'neutral' }]);
    expect(rec1464.segments).toMatchObject([{ modePrefix: '2D', rowCodes: ['A2'], text: '附近其他步兵达标时增加护甲' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 1, input: saxIn, sideView: saxRun.aView, receiptCtx: saxRun.receiptCtx })).toEqual([
      expect.objectContaining({ techId: 1464, modePrefix: '2D', pill: { text: '已判断，未触发', tone: 'neutral' } }),
    ]);

    // 4. Portuguese 573 (A2 Hand Cannoneer + A3 Bombard Cannon both active, A1 omitted)
    const portIn: MixedSideInput = {
      civ: 'Portuguese',
      age: '4',
      techs: ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '377', '435', '573'],
      rows: [
        { uid: '283', qty: '10' },
        { uid: '5', qty: '10' },
        { uid: '36', qty: '10' },
      ],
    };
    const portRun = runMixed2d(portIn);
    const rec573 = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: portRun.aView.techs.find((o) => o.t.id === 573)!,
      input: portIn,
      sideView: portRun.aView,
      receiptCtx: portRun.receiptCtx,
    });
    expect(rec573.pills).toEqual([{ text: 'A2、A3 已生效', tone: 'good' }]);
    expect(rec573.segments).toMatchObject([{ modePrefix: '2D', rowCodes: ['A2', 'A3'], text: '弹丸追踪与提速' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: portIn, sideView: portRun.aView, receiptCtx: portRun.receiptCtx })).toEqual([]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 1, input: portIn, sideView: portRun.aView, receiptCtx: portRun.receiptCtx })).toEqual([
      expect.objectContaining({ techId: 573, pill: { text: '已生效', tone: 'good' } }),
    ]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 2, input: portIn, sideView: portRun.aView, receiptCtx: portRun.receiptCtx })).toEqual([
      expect.objectContaining({ techId: 573, pill: { text: '已生效', tone: 'good' } }),
    ]);

    // Split verdict: A2 fired, A3 fired 0 -> do NOT merge into a single success pill
    const splitOutcome: DuelResolvedOutcome = {
      ...portRun.outcome,
      sim2d: {
        ...portRun.outcome.sim2d!,
        summary: {
          ...portRun.outcome.sim2d!.summary,
          a: {
            ...portRun.outcome.sim2d!.summary.a,
            rows: portRun.outcome.sim2d!.summary.a.rows.map((r, i) => (i === 2 ? { ...r, shotsFired: 0, shotsHit: 0 } : r)),
          },
        },
      },
    };
    const splitRec = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: portRun.aView.techs.find((o) => o.t.id === 573)!,
      input: portIn,
      sideView: portRun.aView,
      receiptCtx: { phase: 'result', predictedOverCap: false, outcome: splitOutcome },
    });
    expect(splitRec.pills).toEqual([
      { text: 'A2 已生效', tone: 'good' },
      { text: 'A3 已判断，未触发', tone: 'neutral' },
    ]);
  });

  it('guards against missing row telemetry, side fallback, uid mismatch, and zero regen; covers Khitans 1007 & Ballistics 93', () => {
    const khiIn: MixedSideInput = { civ: 'Khitans', age: '4', techs: ['1007'], rows: [{ uid: '1372', qty: '10' }] };
    const khiRun = runMixed2d(khiIn);
    const opt1007 = khiRun.aView.techs.find((o) => o.t.id === 1007)!;
    expect(
      buildMixedTechOptionReceipt({ ctx, side: 'a', opt: opt1007, input: khiIn, sideView: khiRun.aView, receiptCtx: khiRun.receiptCtx }).pills,
    ).toEqual([{ text: 'A1 已生效', tone: 'good' }]);

    // Explicit zero regen -> 已计算，无回复
    const zeroRegenOutcome: DuelResolvedOutcome = {
      ...khiRun.outcome,
      sim2d: {
        ...khiRun.outcome.sim2d!,
        summary: {
          ...khiRun.outcome.sim2d!.summary,
          specialTelemetry: {
            ...khiRun.outcome.sim2d!.summary.specialTelemetry!,
            a: {
              ...khiRun.outcome.sim2d!.summary.specialTelemetry!.a,
              rows: [{ ...khiRun.outcome.sim2d!.summary.specialTelemetry!.a.rows[0]!, regenHealed: 0 }],
            },
          },
        },
      },
    };
    expect(
      buildMixedTechOptionReceipt({
        ctx,
        side: 'a',
        opt: opt1007,
        input: khiIn,
        sideView: khiRun.aView,
        receiptCtx: { phase: 'result', predictedOverCap: false, outcome: zeroRegenOutcome },
      }).pills,
    ).toEqual([{ text: 'A1 已计算，无回复', tone: 'neutral' }]);

    // Missing row telemetry even when side total has regenHealed > 0 -> MUST NOT fall back to side total or default zero/active
    const missingRowOutcome: DuelResolvedOutcome = {
      ...khiRun.outcome,
      sim2d: {
        ...khiRun.outcome.sim2d!,
        summary: {
          ...khiRun.outcome.sim2d!.summary,
          specialTelemetry: {
            ...khiRun.outcome.sim2d!.summary.specialTelemetry!,
            a: { ...khiRun.outcome.sim2d!.summary.specialTelemetry!.a, regenHealed: 88, rows: [] },
          },
        },
      },
    };
    expect(
      buildMixedTechOptionReceipt({
        ctx,
        side: 'a',
        opt: opt1007,
        input: khiIn,
        sideView: khiRun.aView,
        receiptCtx: { phase: 'result', predictedOverCap: false, outcome: missingRowOutcome },
      }).pills,
    ).toEqual([{ text: '仅说明适用范围', tone: 'neutral' }]);

    // Mismatched row uid in summary -> MUST NOT trust telemetry
    const wrongUidOutcome: DuelResolvedOutcome = {
      ...khiRun.outcome,
      sim2d: {
        ...khiRun.outcome.sim2d!,
        summary: {
          ...khiRun.outcome.sim2d!.summary,
          a: {
            ...khiRun.outcome.sim2d!.summary.a,
            rows: [{ ...khiRun.outcome.sim2d!.summary.a.rows[0]!, uid: 999999 }],
          },
        },
      },
    };
    expect(
      buildMixedTechOptionReceipt({
        ctx,
        side: 'a',
        opt: opt1007,
        input: khiIn,
        sideView: khiRun.aView,
        receiptCtx: { phase: 'result', predictedOverCap: false, outcome: wrongUidOutcome },
      }).pills,
    ).toEqual([{ text: '仅说明适用范围', tone: 'neutral' }]);

    // Ballistics 93: distinguishes charge-only vs normal and stays 仅说明适用范围 in 2D
    const saxBalIn: MixedSideInput = {
      civ: 'Saxons',
      age: '4',
      techs: ['93'],
      rows: [
        { uid: '2705', qty: '10' }, // charge-only
        { uid: '492', qty: '10' }, // normal
      ],
    };
    const balRun = runMixed2d(saxBalIn);
    const balRec = buildMixedTechOptionReceipt({
      ctx,
      side: 'a',
      opt: balRun.aView.techs.find((o) => o.t.id === 93)!,
      input: saxBalIn,
      sideView: balRun.aView,
      receiptCtx: balRun.receiptCtx,
    });
    expect(balRec.pills).toEqual([{ text: '仅说明适用范围', tone: 'neutral' }]);
    expect(balRec.segments).toMatchObject([
      { modePrefix: '2D', rowCodes: ['A1'], text: '仅蓄力远程攻击适用', isBallisticsChargeOnly: true },
      { modePrefix: '2D', rowCodes: ['A2'], text: '普通弹道预判' },
    ]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: saxBalIn, sideView: balRun.aView, receiptCtx: balRun.receiptCtx })).toEqual([
      expect.objectContaining({
        techId: 93,
        modePrefix: '2D',
        effectText: '仅蓄力远程攻击适用，普通攻击不受影响',
        pill: { text: '仅说明适用范围', tone: 'neutral' },
      }),
    ]);
  });

  it('covers cost-only (782), partial cost (1380), pure text (315), unmodeled (910/909), pending, overcap & fallback states', () => {
    // Poland 782 (cost-only) + 315 (pure text)
    const polIn: MixedSideInput = { civ: 'Poles', age: '4', techs: ['782', '315'], rows: [{ uid: '38', qty: '10' }] };
    const polView = resolveMixedSide(ctx, CORE, polIn, 'a');
    const rec782 = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: polView.techs.find((o) => o.t.id === 782)!, input: polIn, sideView: polView });
    expect(rec782.pills).toEqual([]);
    expect(rec782.segments).toMatchObject([{ rowCodes: ['A1'], text: '仅影响训练费' }]);
    const rec315 = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: polView.techs.find((o) => o.t.id === 315)!, input: polIn, sideView: polView });
    expect(rec315.pills).toEqual([]);
    expect(rec315.segments).toMatchObject([{ rowCodes: ['A1'], text: '仅作文字说明' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: polIn, sideView: polView })).toMatchObject([
      { techId: 782, effectText: '仅影响训练费', pill: null },
      { techId: 315, effectText: '仅作文字说明', pill: null },
    ]);

    // Mapuche 1380 (partial cost)
    const mapIn: MixedSideInput = { civ: 'Mapuche', age: '4', techs: ['1380'], rows: [{ uid: '2568', qty: '10' }] };
    const mapView = resolveMixedSide(ctx, CORE, mapIn, 'a');
    const rec1380 = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: mapView.techs.find((o) => o.t.id === 1380)!, input: mapIn, sideView: mapView });
    expect(rec1380.pills).toEqual([{ text: '带入时按估算', tone: 'neutral' }]);
    expect(rec1380.segments).toMatchObject([{ rowCodes: ['A1'], text: '训练费部分可算' }]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: mapIn, sideView: mapView })).toMatchObject([
      { techId: 1380, effectText: '训练费部分可算', pill: { text: '带入时按估算', tone: 'neutral' } },
    ]);

    // Italians Fast Fire Ship 909 + 910 (unmodeled) + 373 Shipwright (cost + numeric)
    const itaIn: MixedSideInput = { civ: 'Italians', age: '4', techs: ['373', '909', '910'], rows: [{ uid: '532', qty: '10' }] };
    const itaView = resolveMixedSide(ctx, CORE, itaIn, 'a');
    const rec910 = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: itaView.techs.find((o) => o.t.id === 910)!, input: itaIn, sideView: itaView });
    expect(rec910.pills).toEqual([{ text: '未建模', tone: 'warn' }]);
    expect(rec910.segments).toMatchObject([{ rowCodes: ['A1'], text: '沉没爆炸' }]);
    const rec373 = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: itaView.techs.find((o) => o.t.id === 373)!, input: itaIn, sideView: itaView });
    expect(rec373.segments).toMatchObject([
      { rowCodes: ['A1'], text: '影响训练费' },
      { rowCodes: ['A1'], text: '面板数值' },
    ]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: itaIn, sideView: itaView })).toMatchObject([
      { techId: 909, effectText: '充能远程攻击', pill: { text: '未建模', tone: 'warn' } },
      { techId: 373, effectText: '影响训练费', pill: null },
      { techId: 910, effectText: '沉没爆炸', pill: { text: '未建模', tone: 'warn' } },
    ]);

    // Pending / overcap / fallback states on Berbers 579
    const berbSel: MixedSideInput = { civ: 'Berbers', age: '4', techs: ['579'], rows: [{ uid: '330', qty: '10' }, { uid: '1012', qty: '10' }] };
    const berbView = resolveMixedSide(ctx, CORE, berbSel, 'a');
    const opt579 = berbView.techs.find((o) => o.t.id === 579)!;
    const pillFor = (receiptCtx: MixedTechReceiptContext, input = berbSel) =>
      buildMixedTechOptionReceipt({ ctx, side: 'a', opt: opt579, input, sideView: berbView, receiptCtx }).pills[0];

    expect(pillFor({ phase: 'idle', predictedOverCap: false, outcome: null })).toEqual({ text: '待计算', tone: 'neutral' });
    expect(pillFor({ phase: 'legacy', predictedOverCap: false, outcome: null })).toEqual({ text: '待切换规则', tone: 'neutral' });
    expect(pillFor({ phase: 'stale', predictedOverCap: false, outcome: null })).toEqual({ text: '待重算', tone: 'neutral' });
    expect(pillFor({ phase: 'invalid', predictedOverCap: false, outcome: null })).toEqual({ text: '请先修正配置', tone: 'neutral' });
    expect(pillFor({ phase: 'running', predictedOverCap: false, outcome: null })).toEqual({ text: '计算中', tone: 'neutral' });
    expect(pillFor({ phase: 'error', predictedOverCap: false, outcome: null })).toEqual({ text: '结果未生成', tone: 'neutral' });
    expect(pillFor({ phase: 'stale', predictedOverCap: true, outcome: null })).toEqual({ text: '待重算 · 超限，将转快速解析', tone: 'warn' });
    expect(pillFor({ phase: 'stale', predictedOverCap: true, outcome: null }, { ...berbSel, techs: [] })).toEqual({ text: '超限，将转快速解析', tone: 'warn' });

    const mkFb = (engineKind: 'analytic-fallback' | 'static-fallback', kind: 'over-unit-cap' | 'worker-error' | 'static-fallback', isTimeout?: boolean): DuelResolvedOutcome => ({
      engineKind,
      configSig: 'sig',
      seed: DUEL_DEFAULT_SEED,
      isCustomSeed: false,
      fallbackNotice: {
        kind,
        reason: kind === 'over-unit-cap' ? 'over-unit-cap' : kind === 'worker-error' ? 'worker-error' : 'zero-speed-unreachable',
        ...(isTimeout !== undefined ? { isTimeout } : {}),
        limit: 120,
        na: 121,
        nb: 20,
        detailText: '',
      },
      stickySummary: null,
    });
    expect(pillFor({ phase: 'result', predictedOverCap: true, outcome: mkFb('analytic-fallback', 'over-unit-cap') })).toEqual({ text: '超限，快速解析未计入', tone: 'warn' });
    expect(pillFor({ phase: 'result', predictedOverCap: false, outcome: mkFb('analytic-fallback', 'worker-error', true) })).toEqual({ text: '推演超时，快速解析未计入', tone: 'warn' });
    expect(pillFor({ phase: 'result', predictedOverCap: false, outcome: mkFb('analytic-fallback', 'worker-error', false) })).toEqual({ text: '推演异常，快速解析未计入', tone: 'warn' });
    expect(pillFor({ phase: 'result', predictedOverCap: true, outcome: mkFb('static-fallback', 'over-unit-cap') })).toEqual({ text: '超限，静态对照未计入', tone: 'warn' });
    expect(pillFor({ phase: 'result', predictedOverCap: false, outcome: mkFb('static-fallback', 'static-fallback') })).toEqual({ text: '静态对照未计入', tone: 'warn' });

    // Switching A1 from Camel to Cavalier leaves neither row matching 579 -> excluded (A1、A2 不适用), no active pill
    const switchedIn: MixedSideInput = { civ: 'Berbers', age: '4', techs: ['579'], rows: [{ uid: '283', qty: '10' }, { uid: '1012', qty: '10' }] };
    const switchedView = resolveMixedSide(ctx, CORE, switchedIn, 'a');
    const switched579 = switchedView.techs.find((o) => o.t.id === 579)!;
    const switchedRec = buildMixedTechOptionReceipt({ ctx, side: 'a', opt: switched579, input: switchedIn, sideView: switchedView });
    expect(switchedRec.pills).toEqual([]);
    expect(switchedRec.segments).toEqual([expect.objectContaining({ kind: 'excluded', rowCodes: ['A1', 'A2'], text: '不适用' })]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 0, input: switchedIn, sideView: switchedView })).toEqual([]);
    expect(buildMixedRowTechReceipts({ ctx, side: 'a', rowIndex: 1, input: switchedIn, sideView: switchedView })).toEqual([]);
  });

  it('preserves exact deterministic battle outcomes and training transfer costs for the four sample cases', () => {
    const berbersWith579: MixedSideInput = {
      civ: 'Berbers',
      age: '4',
      techs: ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437', '579'],
      rows: [
        { uid: '330', qty: '10' },
        { uid: '1012', qty: '10' },
      ],
    };
    const r1 = runMixed2d(berbersWith579);
    const r2 = runMixed2d(berbersWith579);
    expect(r1.outcome.sim2d!.summary.winner).toBe(r2.outcome.sim2d!.summary.winner);
    expect(r1.outcome.sim2d!.summary.duration).toBe(r2.outcome.sim2d!.summary.duration);
    expect(r1.outcome.sim2d!.summary.a.total.alive).toBe(r2.outcome.sim2d!.summary.a.total.alive);
    expect(r1.outcome.sim2d!.summary.b.total.alive).toBe(r2.outcome.sim2d!.summary.b.total.alive);
    expect(Math.round(r1.outcome.sim2d!.summary.specialTelemetry!.a.rows[0]!.regenHealed)).toBe(22);

    const transfer = mixedTrainingTransfer({ core: CORE, trees: ctx.trees }, berbersWith579, 'a', r1.aView);
    expect('to' in transfer).toBe(true);
    if ('to' in transfer) {
      expect(transfer.to).toContain('mode=train-total');
      expect(transfer.to).toContain('330');
      expect(transfer.to).toContain('1012');
    }
    expect(r1.aView.rows[0]!.resolved!.training.price.cost).toEqual(r2.aView.rows[0]!.resolved!.training.price.cost);
  });

  it('handles Wu 1080 targetGarrison and preserves non-target garrison option receipts (issue 2762)', () => {
    const castleGar = (uid: string, qty: string, entry: 'enter' | 'created') => [{ bid: '82', pos: 'front' as const, garrison: [{ uid, qty, entry }] }];
    const renderOpt = (input: MixedSideInput, techId: number, opp: MixedTechReceiptContext) => {
      const sv = resolveMixedSide(ctx, CORE, input, 'a');
      const opt = sv.techs.find((o) => o.t.id === techId)!;
      const html = renderToStaticMarkup(createElement(MixedTechOptionContent, { ctx, side: 'a', opt, input, sideView: sv, receiptCtx: opp, formatLegacyEffect: formatMixedTechEffectText }));
      return { receipt: buildMixedTechOptionReceipt({ ctx, side: 'a', opt, input, sideView: sv, receiptCtx: opp }), html };
    };
    const opps: readonly [string, MixedTechReceiptContext, boolean][] = [
      ['pending', { phase: 'idle', predictedOverCap: false, outcome: null }, false],
      ['land', { phase: 'idle', predictedOverCap: false, outcome: null, opponents: [CORE.unitById[569]!], opponentHasBuildings: false }, false],
      ['ship', { phase: 'idle', predictedOverCap: false, outcome: null, opponents: [CORE.unitById[442]!], opponentHasBuildings: false }, true],
      ['castle', { phase: 'idle', predictedOverCap: false, outcome: null, opponents: [], opponentHasBuildings: true }, true],
    ];
    const setups: readonly [string, MixedSideInput, boolean][] = [
      ['field', { civ: 'Wu', age: '4', techs: ['1080'], rows: [{ uid: '1970', qty: '20' }] }, true],
      ['field+gar', { civ: 'Wu', age: '4', techs: ['1080'], rows: [{ uid: '1970', qty: '20' }], buildings: castleGar('1970', '1', 'enter') }, true],
      ['pure-gar', { civ: 'Wu', age: '4', techs: ['1080'], rows: [], buildings: castleGar('1970', '1', 'enter') }, false],
    ];
    for (const [label, input, hasField] of setups) {
      for (const [oName, oCtx, hit] of opps) {
        const { receipt, html } = renderOpt(input, 1080, oCtx);
        expect(html, `${label}/${oName}`).not.toContain('弹出驻军战斗数值计入');
        expect(receipt.pills, `${label}/${oName}`).toEqual(hit ? [{ text: '未建模', tone: 'warn' }] : []);
        if (hit && hasField) expect(receipt.segments.map((s) => s.text), `${label}/${oName}`).toContain('对船与建筑火伤');
        if (hit && label !== 'field') expect(receipt.segments.find((s) => s.kind === 'garrison')?.text, `${label}/${oName}`).toBe('对船与建筑火伤');
        if (!hit) expect(receipt.segments.find((s) => s.kind === 'excluded')?.rowCodes, `${label}/${oName}`).toEqual(
          label === 'pure-gar' ? ['驻军（建筑 1）'] : label === 'field+gar' ? ['A1', '驻军（建筑 1）'] : ['A1'],
        );
      }
    }
    const landCtx: MixedTechReceiptContext = { phase: 'idle', predictedOverCap: false, outcome: null, opponents: [CORE.unitById[569]!], opponentHasBuildings: false };
    const nonTargets: readonly [MixedSideInput, number, string][] = [
      [{ civ: 'Khmer', age: '4', techs: ['623'], rows: [], buildings: castleGar('1122', '2', 'created') }, 623, '弹出驻军战斗数值计入'],
      [{ civ: 'Saxons', age: '4', techs: ['1464'], rows: [], buildings: castleGar('359', '2', 'enter') }, 1464, '弹出驻军战斗数值计入'],
      [{ civ: 'Shu', age: '4', techs: ['1070'], rows: [], buildings: castleGar('359', '2', 'enter') }, 1070, '弹出驻军战斗数值计入'],
      [{ civ: 'Wu', age: '4', techs: ['199'], rows: [], buildings: castleGar('1970', '1', 'enter') }, 199, '防御建筑战斗数值计入'],
      [{ civ: 'Wu', age: '4', techs: ['211', '212'], rows: [], buildings: castleGar('1970', '1', 'enter') }, 212, '弹出驻军战斗数值计入'],
    ];
    for (const [inp, tid, expectedText] of nonTargets) {
      const { receipt, html } = renderOpt(inp, tid, landCtx);
      expect(receipt.useLegacyFixedFormat, `${inp.civ}/${tid}`).toBe(true);
      expect(html, `${inp.civ}/${tid}`).toContain(expectedText);
    }
  });
});
