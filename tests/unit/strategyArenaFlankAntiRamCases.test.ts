/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」8 组战例与 15 条混编链校准锁测（issue 2725）。
 * 覆盖编译期判别联合负例、15/15 无损往返校验、SSR 禁用/缺链原子撤链、以及经 buildMixedSimSetup 实跑的 issue 2726 校准锁数。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { FLANK_ANTI_RAM_DUEL_SPECS, type FlankAntiRamCaseHrefSpec } from '../../src/domain/strategyArenaFlankAntiRamCases';
import { buildMixedBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { mixedSideCanKite } from '../../src/features/duel/logic/duelKiteView';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { StrategyCaseStudyViewer } from '../../src/features/strategy/components/StrategyCaseStudyViewer';
import { StrategyFlankAntiRamDuelCases } from '../../src/features/strategy/components/StrategyFlankAntiRamDuelCases';
import { ARENA_FLANK_ANTI_RAM_CASE_STUDIES } from '../../src/features/strategy/components/strategyArenaFlankAntiRamCaseStudies';
import {
  ARENA_SAMPLE_NOTE_DETERMINISTIC,
  FAR_FIXED_SAMPLES_INTRO,
  type StrategyArenaDeterministicCaseStudy,
  type StrategyFlexibleDualSchemeCaseStudy,
} from '../../src/features/strategy/components/strategyCaseStudyTypes';
import { ctx } from './helpers';

const FORBIDDEN_AB_RE = /(?:[AB]\s*胜|[AB]\s*方|[AB]\s*\d+\/\d+|\d+A[–-]\d+B)/u;

function verifyFlankAntiRamUnionCompileGuards() {
  const r1 = ARENA_FLANK_ANTI_RAM_CASE_STUDIES[0] as StrategyArenaDeterministicCaseStudy;
  const r2 = ARENA_FLANK_ANTI_RAM_CASE_STUDIES[1] as StrategyFlexibleDualSchemeCaseStudy;
  const detScheme = r2.outcome.schemes[0];
  if (detScheme.sampleKind !== 'deterministic') throw new Error('expected deterministic');

  const badR1Seed: StrategyArenaDeterministicCaseStudy = {
    ...r1,
    outcome: {
      ...r1.outcome,
      // @ts-expect-error deterministic-arena 结局禁止携带 seed
      seed: 188329,
    },
  };
  const badR1Rolls: StrategyArenaDeterministicCaseStudy = {
    ...r1,
    outcome: {
      ...r1.outcome,
      // @ts-expect-error deterministic-arena 结局禁止携带 rolls
      rolls: 12,
    },
  };
  const badR2Replay: StrategyFlexibleDualSchemeCaseStudy = {
    ...r2,
    // @ts-expect-error dual-scheme 禁止顶层第三条 replay 链
    replay: r1.replay,
  };
  const badSchemeSeed: StrategyFlexibleDualSchemeCaseStudy = {
    ...r2,
    outcome: {
      kind: 'dual-scheme',
      schemes: [
        // @ts-expect-error deterministic 方案禁止携带 defaultSingleSeed
        {
          ...detScheme,
          defaultSingleSeed: 188329,
        },
        r2.outcome.schemes[1],
      ],
    },
  };
  return [badR1Seed, badR1Rolls, badR2Replay, badSchemeSeed];
}

function renderMarkup(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/strategy' }, el));
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

function runSpecViaMixedSetup(spec: Pick<FlankAntiRamCaseHrefSpec, 'href'>) {
  const href = spec.href();
  expect(href).not.toBeNull();
  const sp = new URLSearchParams(href!.slice(href!.indexOf('?') + 1));
  const dec = decodeMixedDuel(sp);
  expect(dec.errors).toEqual([]);
  const aView = resolveMixedSide(ctx, CORE, dec.input.a, 'a');
  const bView = resolveMixedSide(ctx, CORE, dec.input.b, 'b');
  expect(aView.errors).toEqual([]);
  expect(bView.errors).toEqual([]);
  const techIssuesA = analyzeMixedTechIssues(CORE, dec.input.a, aView);
  const techIssuesB = analyzeMixedTechIssues(CORE, dec.input.b, bView);
  expect(techIssuesA.inapplicable).toEqual([]);
  expect(techIssuesA.conditional).toEqual([]);
  expect(techIssuesB.inapplicable).toEqual([]);
  expect(techIssuesB.conditional).toEqual([]);
  const envView = buildMixedBattleEnvView(dec.input, { a: aView, b: bView });
  const kite =
    (dec.input.a.kite === true && mixedSideCanKite(aView)) || (dec.input.b.kite === true && mixedSideCanKite(bView))
      ? { a: dec.input.a.kite === true && mixedSideCanKite(aView), b: dec.input.b.kite === true && mixedSideCanKite(bView) }
      : undefined;
  const setup = buildMixedSimSetup({
    ctx,
    input: dec.input,
    aView,
    bView,
    ...(kite ? { kite } : {}),
    seed: SIM2D_DEFAULT_SEED,
    isCustomSeed: false,
    friendlyFireOnAllies: true,
    envView,
  });
  const out = runSim2d({ ...setup.input, options: { ...setup.input.options, recordReplay: false } });
  expect(out.status).toBe('ok');
  if (out.status !== 'ok') throw new Error('expected ok');
  return { setup, summary: out.summary, href: href! };
}

describe('strategyArenaFlankAntiRam R1-R8 case studies & 15 calibrated duel links (issue 2725)', () => {
  it('enforces compile guards, zero A/B codes, and SSR disabled/missing-href atomic withdrawal', () => {
    expect(verifyFlankAntiRamUnionCompileGuards()).toHaveLength(4);
    expect(ARENA_FLANK_ANTI_RAM_CASE_STUDIES).toHaveLength(8);
    expect(FLANK_ANTI_RAM_DUEL_SPECS).toHaveLength(15);

    const texts: string[] = [];
    for (const item of ARENA_FLANK_ANTI_RAM_CASE_STUDIES) {
      texts.push(item.question, ...item.premise);
      for (const row of item.details.rows) texts.push(row.label, ...row.lines);
      if (item.outcome.kind === 'deterministic-arena') {
        expect(item.outcome.sampleNote).toBe(ARENA_SAMPLE_NOTE_DETERMINISTIC);
        texts.push(item.outcome.winner, ...item.outcome.metricsLines, item.outcome.sampleNote);
      } else {
        for (const s of item.outcome.schemes) {
          texts.push(s.name, s.costText ?? '', ...s.conditionLines, s.replayLabel, s.replaySchemeText, s.sampleNote);
          if (s.sampleKind === 'deterministic') texts.push(s.winner, ...s.metricsLines);
          else texts.push(...s.avgSurvivors, s.batchMetricsLine, s.defaultSingleText);
        }
      }
    }
    expect(texts.join('\n')).not.toMatch(FORBIDDEN_AB_RE);

    const readyHtml = renderMarkup(createElement(StrategyFlankAntiRamDuelCases, { disabled: false }));
    expect(stripTags(readyHtml)).toContain(FAR_FIXED_SAMPLES_INTRO);
    expect((readyHtml.match(/class="st-cs-q-btn/g) ?? []).length).toBe(8);
    expect((readyHtml.match(/<a /g) ?? []).length).toBe(1);
    expect(readyHtml).toContain('aria-label="复跑弩手对照（第 1 组）"');

    const disabledHtml = renderMarkup(createElement(StrategyFlankAntiRamDuelCases, { disabled: true, disabledReason: '当前条件无法复跑。' }));
    expect((disabledHtml.match(/<a /g) ?? []).length).toBe(0);
    expect(disabledHtml).toContain('当前条件无法复跑。');

    // 双方案缺任一链接时整组原子撤链（0 条 <a>）
    const r2 = ARENA_FLANK_ANTI_RAM_CASE_STUDIES[1] as StrategyFlexibleDualSchemeCaseStudy;
    const brokenR2: StrategyFlexibleDualSchemeCaseStudy = {
      ...r2,
      outcome: {
        kind: 'dual-scheme',
        schemes: [r2.outcome.schemes[0], { ...r2.outcome.schemes[1], href: () => null }],
      },
    };
    const partialHtml = renderMarkup(createElement(StrategyCaseStudyViewer, {
      sectionPrefix: 'far',
      headingId: 'far-duel-cases-heading',
      heading: '8 组防守战例',
      items: [brokenR2],
      disabled: false,
      fallbackDisabledReason: '当前条件无法复跑。',
      missingHrefReason: '当前条件无法复跑。',
      introLines: [FAR_FIXED_SAMPLES_INTRO],
      useArenaTokens: true,
      variant: 'arena',
    }));
    expect((partialHtml.match(/<a /g) ?? []).length).toBe(0);
    expect(partialHtml).toContain('当前条件无法复跑。');
  });

  it('validates all 15 mixed duel chains losslessly and locks calibrated R1-R8 + R2/R4/R5 issue 2726 outcomes', () => {
    const byKey = new Map(FLANK_ANTI_RAM_DUEL_SPECS.map((s) => [s.key, s]));

    // 全 15 条链逐条过 decodeMixedDuel + resolveMixedSide + analyzeMixedTechIssues 零错，并实跑核验
    const lockedExpected: Record<string, { winner: 'a' | 'b'; dur: number; rolls: number; aAlive: number; bAlive: number }> = {
      'r1-xbow-baseline': { winner: 'b', dur: 33.50, rolls: 0, aAlive: 0, bAlive: 17 },
      'r2-ratha-melee': { winner: 'a', dur: 23.00, rolls: 0, aAlive: 11, bAlive: 0 },
      'r2-chukonu': { winner: 'a', dur: 24.45, rolls: 0, aAlive: 12, bAlive: 0 },
      'r3-mangudai-kite': { winner: 'a', dur: 55.85, rolls: 0, aAlive: 3, bAlive: 0 },
      'r3-mangudai-stand': { winner: 'b', dur: 42.35, rolls: 0, aAlive: 0, bAlive: 8 },
      'r4-ratha-gar': { winner: 'a', dur: 24.10, rolls: 0, aAlive: 7, bAlive: 0 },
      'r4-mangudai-gar': { winner: 'a', dur: 43.80, rolls: 0, aAlive: 10, bAlive: 0 },
      'r5-elite-ratha-arb': { winner: 'a', dur: 26.85, rolls: 0, aAlive: 22, bAlive: 0 },
      'r5-elite-mangudai-arb': { winner: 'a', dur: 49.60, rolls: 0, aAlive: 5, bAlive: 0 },
      'r6-elite-ratha-pal': { winner: 'a', dur: 35.85, rolls: 0, aAlive: 20, bAlive: 0 },
      'r6-elite-mangudai-pal': { winner: 'a', dur: 75.00, rolls: 0, aAlive: 13, bAlive: 0 },
      'r7-ratha-ranged-kite': { winner: 'a', dur: 42.60, rolls: 449, aAlive: 16, bAlive: 0 },
      'r7-ratha-melee-halb': { winner: 'b', dur: 10.30, rolls: 0, aAlive: 0, bAlive: 33 },
      'r8-mangudai-arb-kite': { winner: 'a', dur: 33.25, rolls: 0, aAlive: 6, bAlive: 0 },
      'r8-mangudai-arb-stand': { winner: 'b', dur: 29.45, rolls: 0, aAlive: 0, bAlive: 10 },
    };

    for (const [key, exp] of Object.entries(lockedExpected)) {
      const { setup, summary } = runSpecViaMixedSetup(byKey.get(key)!);
      if (key === 'r2-chukonu') {
        expect(setup.input.options?.enabledHookIds).toContain('secondary-projectile');
      }
      expect(summary.winner, key).toBe(exp.winner);
      expect(summary.duration, key).toBeCloseTo(exp.dur, 2);
      expect(summary.stochasticRolls, key).toBe(exp.rolls);
      expect(summary.a.total.alive, key).toBe(exp.aAlive);
      expect(summary.b.total.alive, key).toBe(exp.bAlive);
      if (key === 'r7-ratha-ranged-kite') {
        const { seed: _s, recordReplay: _r, ...batchOpts } = setup.input.options ?? {};
        void _s;
        void _r;
        const batchOut = runSim2dBatch({
          a: setup.input.a,
          b: setup.input.b,
          baseSeed: SIM2D_DEFAULT_SEED,
          runs: 10,
          options: batchOpts,
        });
        expect(batchOut.status).toBe('ok');
        if (batchOut.status === 'ok') {
          expect(batchOut.batch.aWins).toBe(10);
          expect(batchOut.batch.bWins).toBe(0);
          expect(batchOut.batch.duration.mean).toBeCloseTo(39.36, 2);
          expect(batchOut.batch.aAlive.mean).toBeCloseTo(15.0, 1);
        }
      }
    }
  });
});
