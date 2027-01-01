/**
 * issue 2616：混编科技计数单源口径、预设 6 误勾清理、折展状态机与风险锚标单测。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BattleEnvResultBanner } from '../../src/features/duel/components/BattleEnvResultBanner';
import { buildDuelBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
// @ts-expect-error 纯 JS 样式校验脚本
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import {
  resolveDuelRiskAnchorLabel,
  resolveEffectivePanelOpen,
  syncDuelPanelAcrossBreakpoint,
  toggleDuelPanelState,
} from '../../src/features/duel/logic/duelPanelState';
import { isPresetSelectableMixedTech, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { buildMixedPresetInput, MIXED_HIGHLIGHT_PRESETS } from '../../src/features/duel/logic/mixedPresets';
import { buildMixedSideTechCountView, buildRowTechCountView } from '../../src/features/duel/logic/mixedTechCounts';
import { ctx } from './helpers';

describe('issue 2616: single-source mixed tech counts & preset cleanup', () => {
  it('matches exact expected totals and categories across all 12 highlight presets', () => {
    const expected: Record<string, { aTotal: number; bTotal: number; aNum: number; aSpec?: number; aBal?: number }> = {
      'malians-tigui-tc-push': { aTotal: 26, bTotal: 8, aNum: 23, aSpec: 0, aBal: 1 },
      'koreans-eupseong-fire-lancer-keep': { aTotal: 18, bTotal: 8, aNum: 16, aSpec: 0, aBal: 1 },
      'saxons-retainer-double-keep': { aTotal: 18, bTotal: 17, aNum: 15, aSpec: 1, aBal: 1 },
      'spanish-supremacy-villager-keep': { aTotal: 15, bTotal: 8, aNum: 13, aSpec: 0, aBal: 1 },
      'byzantines-greek-fire-bbt': { aTotal: 15, bTotal: 8, aNum: 11, aSpec: 0, aBal: 1 },
      'high-ground-monaspa': { aTotal: 8, bTotal: 8, aNum: 8 },
      'choke-scorpion': { aTotal: 4, bTotal: 7, aNum: 3, aBal: 1 },
      'split-stagger-arb': { aTotal: 9, bTotal: 10, aNum: 8, aBal: 1 },
      'rear-aura-caocao': { aTotal: 18, bTotal: 7, aNum: 17, aBal: 1 },
      'bleed-reflect': { aTotal: 8, bTotal: 8, aNum: 7, aSpec: 1 },
      'front-crenellations-castle': { aTotal: 16, bTotal: 7, aNum: 15, aBal: 1 },
      'fortified-church-push': { aTotal: 17, bTotal: 7, aNum: 16, aBal: 1 },
    };

    for (const preset of MIXED_HIGHLIGHT_PRESETS) {
      const built = buildMixedPresetInput(ctx, CORE, 'test', preset);
      expect(built.ok, preset.id).toBe(true);
      if (!built.ok) continue;

      const va = resolveMixedSide(ctx, CORE, built.input.a, 'a');
      const vb = resolveMixedSide(ctx, CORE, built.input.b, 'b');
      const ca = buildMixedSideTechCountView({ core: CORE, input: built.input.a, sideView: va, techAnalysis: analyzeMixedTechIssues(CORE, built.input.a, va) });
      const cb = buildMixedSideTechCountView({ core: CORE, input: built.input.b, sideView: vb, techAnalysis: analyzeMixedTechIssues(CORE, built.input.b, vb) });
      const exp = expected[preset.id]!;

      expect(ca.totalSelected, `${preset.id}.a total`).toBe(exp.aTotal);
      expect(cb.totalSelected, `${preset.id}.b total`).toBe(exp.bTotal);
      expect(ca.totalSelected, `${preset.id}.a partition`).toBe(ca.invalidCount + ca.effectiveCount + ca.unmodeledCount + ca.noteOnlyCount);
      expect(cb.totalSelected, `${preset.id}.b partition`).toBe(cb.invalidCount + cb.effectiveCount + cb.unmodeledCount + cb.noteOnlyCount);
      expect(ca.numericCount, `${preset.id}.a numeric`).toBe(exp.aNum);
      expect(ca.specialCount, `${preset.id}.a special`).toBe(exp.aSpec ?? 0);
      expect(ca.ballisticsCount, `${preset.id}.a ballistics`).toBe(exp.aBal ?? 0);
      expect(ca.invalidCount, `${preset.id}.a invalid`).toBe(0);
      expect(cb.invalidCount, `${preset.id}.b invalid`).toBe(0);

      if (preset.id === 'bleed-reflect') {
        expect(ca.specialNames).toContain('札甲');
        expect(ca.editorSummaryText).toBe('已选 8 项：数值 7 · 机制 1');
        const row0 = buildRowTechCountView(ca, 0);
        expect(row0.sideSummaryText).toBe('本方已选 8 项');
        expect(row0.rowBreakdownText).toContain('机制 1（札甲）');
      }
      if (preset.id === 'front-crenellations-castle') {
        expect(built.input.a.techs).not.toContain('489');
        expect(built.input.a.techs).not.toContain('315');
        expect(ca.editorSummaryText).toBe('已选 16 项：数值 15 · 弹道 1');
      }
    }
  });

  it('does not auto-select pure garrison-associated text techs', () => {
    expect(isPresetSelectableMixedTech({
      t: CORE.techById[489]!,
      numeric: false,
      cost: false,
      rows: [],
      garrisonBuildingIndices: [0],
    })).toBe(false);
  });

  it('handles explicit empty techs, 7 stale invalid techs, and duplicate occurrences', () => {
    const emptyInput = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] };
    const emptyView = resolveMixedSide(ctx, CORE, emptyInput, 'a');
    const emptyCount = buildMixedSideTechCountView({ core: CORE, input: emptyInput, sideView: emptyView, techAnalysis: analyzeMixedTechIssues(CORE, emptyInput, emptyView) });
    expect(emptyCount.totalSelected).toBe(0);
    expect(emptyCount.summaryText).toBe('已选 0 项（无科技）');
    expect(emptyCount.editorSummaryText).toBe('已选 0 项（无科技）');

    const invalidInput = { civ: 'Franks', age: '4', techs: ['39', '67', '81', '68', '82', '75', '80'], rows: [{ uid: '422', qty: '5' }] };
    const invalidView = resolveMixedSide(ctx, CORE, invalidInput, 'a');
    const invalidAnalysis = analyzeMixedTechIssues(CORE, invalidInput, invalidView);
    const invalidCount = buildMixedSideTechCountView({ core: CORE, input: invalidInput, sideView: invalidView, techAnalysis: invalidAnalysis });
    expect(invalidCount.totalSelected).toBe(7);
    expect(invalidCount.effectiveCount).toBe(0);
    expect(invalidCount.invalidCount).toBe(7);
    expect(invalidCount.summaryText).toBe('已选 7 项（7 项待清理）');
    expect(invalidCount.editorSummaryText).toBe('已选 7 项 · 0 项生效 · 7 项待清理');

    const dupInput = { civ: 'Franks', age: '4', techs: ['39', '39'], rows: [{ uid: '569', qty: '10' }] };
    const dupView = resolveMixedSide(ctx, CORE, dupInput, 'a');
    const dupCount = buildMixedSideTechCountView({ core: CORE, input: dupInput, sideView: dupView, techAnalysis: analyzeMixedTechIssues(CORE, dupInput, dupView) });
    expect(dupCount.totalSelected).toBe(1);
    expect(dupCount.duplicateCount).toBe(1);
    expect(dupCount.hasInvalid).toBe(true);
    expect(dupCount.totalSelected).toBe(dupCount.invalidCount + dupCount.effectiveCount + dupCount.unmodeledCount + dupCount.noteOnlyCount);
  });

  it('classifies Wu 1080 accurately across field, field+garrison, pure garrison, and opponent states (issue 2762)', () => {
    const castleGar = [{ bid: '82', pos: 'front' as const, garrison: [{ uid: '1970', qty: '1', entry: 'enter' as const }] }];
    const cases = [
      { name: 'field', input: { civ: 'Wu', age: '4', techs: ['1080'], rows: [{ uid: '1970', qty: '20' }] } },
      { name: 'field+gar', input: { civ: 'Wu', age: '4', techs: ['1080'], rows: [{ uid: '1970', qty: '20' }], buildings: castleGar } },
      { name: 'pure-gar', input: { civ: 'Wu', age: '4', techs: ['1080'], rows: [], buildings: castleGar } },
    ];
    const opps = [
      { name: 'pending', extra: {}, expectBucket: 'note-only', expectSummary: '已选 1 项：仅说明 1' },
      { name: 'land', extra: { opponents: [CORE.unitById[569]!], opponentHasBuildings: false }, expectBucket: 'note-only', expectSummary: '已选 1 项：仅说明 1' },
      { name: 'ship', extra: { opponents: [CORE.unitById[442]!], opponentHasBuildings: false }, expectBucket: 'unmodeled', expectSummary: '已选 1 项：未建模 1' },
      { name: 'castle', extra: { opponents: [], opponentHasBuildings: true }, expectBucket: 'unmodeled', expectSummary: '已选 1 项：未建模 1' },
    ] as const;
    for (const c of cases) {
      const sv = resolveMixedSide(ctx, CORE, c.input, 'a');
      const analysis = analyzeMixedTechIssues(CORE, c.input, sv);
      for (const o of opps) {
        const view = buildMixedSideTechCountView({ core: CORE, input: c.input, sideView: sv, techAnalysis: analysis, ...o.extra });
        expect(view.entries[0]?.bucket, `${c.name}/${o.name}`).toBe(o.expectBucket);
        expect(view.editorSummaryText, `${c.name}/${o.name}`).toBe(o.expectSummary);
      }
    }
    const nonTarget = { civ: 'Wu', age: '4', techs: ['199', '211', '212'], rows: [], buildings: castleGar };
    const ntView = resolveMixedSide(ctx, CORE, nonTarget, 'a');
    const ntCount = buildMixedSideTechCountView({ core: CORE, input: nonTarget, sideView: ntView, techAnalysis: analyzeMixedTechIssues(CORE, nonTarget, ntView), opponents: [CORE.unitById[569]!], opponentHasBuildings: false });
    expect(ntCount.entries.find((e) => e.id === 199)?.bucket).toBe('effective');
    expect(ntCount.entries.find((e) => e.id === 212)).toMatchObject({ bucket: 'effective', category: 'numeric' });
  });
});

describe('issue 2616: collapsible panel state machine, risk anchors & CSS guardrails', () => {
  it('links both sides on >= 901px, toggles independently on narrow, and respects forced open', () => {
    expect(toggleDuelPanelState({ a: false, b: false }, 'b', true, { a: false, b: false })).toEqual({ next: { a: true, b: true }, action: 'open' });
    expect(toggleDuelPanelState({ a: true, b: true }, 'a', true, { a: false, b: false })).toEqual({ next: { a: false, b: false }, action: 'close' });
    expect(toggleDuelPanelState({ a: false, b: false }, 'b', false, { a: false, b: false })).toEqual({ next: { a: false, b: true }, action: 'open' });
    expect(toggleDuelPanelState({ a: false, b: true }, 'b', false, { a: false, b: true }).action).toBe('blocked');
    expect(syncDuelPanelAcrossBreakpoint({ a: false, b: true }, true)).toEqual({ a: true, b: true });
    expect(syncDuelPanelAcrossBreakpoint({ a: true, b: false }, false)).toEqual({ a: true, b: false });
    expect(resolveEffectivePanelOpen({ a: false, b: false }, { a: false, b: true }, false)).toEqual({ a: false, b: true });
    expect(resolveEffectivePanelOpen({ a: false, b: false }, { a: true, b: false }, false)).toEqual({ a: true, b: false });
    expect(resolveEffectivePanelOpen({ a: false, b: false }, { a: false, b: true }, true)).toEqual({ a: true, b: true });
    expect(resolveEffectivePanelOpen({ a: false, b: false }, { a: true, b: false }, true)).toEqual({ a: true, b: true });
  });

  it('computes risk anchor labels accurately and returns null with no risks', () => {
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: false, hasFallbackRecoverable: false, ffOff: false, hasAssumeHit: false })).toBeNull();
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: true, hasFallbackRecoverable: false, ffOff: false, hasAssumeHit: false })).toBe('含未建模项');
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: false, hasFallbackRecoverable: true, ffOff: false, hasAssumeHit: false })).toBe('含未计入项');
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: false, hasFallbackRecoverable: false, ffOff: true, hasAssumeHit: false })).toBe('友伤已关闭');
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: false, hasFallbackRecoverable: false, ffOff: false, hasAssumeHit: true })).toBe('按每击命中估算');
    expect(resolveDuelRiskAnchorLabel({ hasUnmodeled: true, hasFallbackRecoverable: false, ffOff: true, hasAssumeHit: false })).toBe('查看计算限制');
  });

  it('passes duelCssOnly and <= 600 lines on all modified duel stylesheets', () => {
    for (const file of [
      'src/features/duel/duel-headings.css',
      'src/features/duel/duel-mech-ledger.css',
      'src/features/duel/duel-result.css',
      'src/features/duel/duel-sticky.css',
      'src/features/duel/mixed-duel.css',
      'src/features/duel/mixed-presets.css',
    ]) {
      const css = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(css.split('\n').length, file).toBeLessThanOrEqual(600);
      expect(duelCssOnly(null, css), file).toBe(true);
    }
  });
});

describe('issue 2780: BattleEnvResultBanner hides default flat state and keeps all non-default states', () => {
  const renderBanner = (props: Parameters<typeof BattleEnvResultBanner>[0]) =>
    renderToStaticMarkup(createElement(BattleEnvResultBanner, props));

  it('returns empty markup for null and default flat states across 1v1, group/mixed and fallback engines', () => {
    expect(renderBanner({ envView: null })).toBe('');
    const oneDefault = buildDuelBattleEnvView({
      env: { elevation: 'flat', terrain: 'open', staggered: 'none' },
      isOneVOne: true,
      sideA: { civ: 'Tatars', age: 4 },
      sideB: { civ: 'Georgians', age: 4 },
    });
    expect(oneDefault.isDefault).toBe(true);
    expect(renderBanner({ envView: oneDefault, engineKind: 'sim2d' })).toBe('');

    const groupDefault = buildDuelBattleEnvView({
      env: { elevation: 'flat', terrain: 'open', staggered: 'none' },
      isOneVOne: false,
      sideA: { civ: 'Tatars', age: 4 },
      sideB: { civ: 'Georgians', age: 4 },
    });
    expect(groupDefault.isDefault).toBe(true);
    for (const engineKind of ['sim2d', 'analytic-fallback', 'static-fallback'] as const) {
      expect(renderBanner({ envView: groupDefault, engineKind, fallbackKind: 'over-unit-cap' }), engineKind).toBe('');
    }
  });

  it('renders both 1v1 high-ground states, all 23 group/mixed non-default states and non-default fallback notices', () => {
    for (const [el, expectText] of [
      ['a', '鞑靼高地被动'],
      ['b', '格鲁吉亚高地被动'],
    ] as const) {
      const envView = buildDuelBattleEnvView({
        env: { elevation: el, terrain: 'open', staggered: 'none' },
        isOneVOne: true,
        sideA: { civ: 'Tatars', age: 4 },
        sideB: { civ: 'Georgians', age: 4 },
      });
      const html = renderBanner({ envView, engineKind: 'sim2d' });
      expect(html, el).toContain('data-t="duel-env-result-banner"');
      expect(html, el).toContain(expectText);
      expect(html, el).toContain('调整战场环境');
    }

    let nonDefaultCount = 0;
    for (const elevation of ['flat', 'a', 'b'] as const) {
      for (const terrain of ['open', 'chokepoint'] as const) {
        for (const staggered of ['none', 'a', 'b', 'ab'] as const) {
          if (elevation === 'flat' && terrain === 'open' && staggered === 'none') continue;
          nonDefaultCount++;
          const envView = buildDuelBattleEnvView({ env: { elevation, terrain, staggered }, isOneVOne: false });
          const html = renderBanner({ envView, engineKind: 'sim2d' });
          expect(html, `${elevation}/${terrain}/${staggered}`).toContain('data-t="duel-env-result-banner"');
          expect(html, `${elevation}/${terrain}/${staggered}`).toContain(envView.shortLabel);
          if (terrain === 'chokepoint') expect(html).toContain('4.0 格');
          if (staggered !== 'none') expect(html).toContain('2.0×');
        }
      }
    }
    expect(nonDefaultCount).toBe(23);

    const choke = buildDuelBattleEnvView({ env: { elevation: 'flat', terrain: 'chokepoint', staggered: 'none' }, isOneVOne: false });
    expect(renderBanner({ envView: choke, engineKind: 'analytic-fallback', fallbackKind: 'over-unit-cap' })).toContain('将每侧调至 120 个实体以内');
    expect(renderBanner({ envView: choke, engineKind: 'analytic-fallback', fallbackKind: 'worker-error' })).toContain('重新尝试 2D 推演');
    expect(renderBanner({ envView: choke, engineKind: 'static-fallback' })).toContain('换用支持 2D 的单位后生效');
  });
});
