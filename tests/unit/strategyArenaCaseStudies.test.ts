/**
 * 战略页竞技场直帝 2 组双方案与反直帝 5 组固定战例逐组查看单测（issue 2695）。
 * 覆盖扩展判别联合编译期负例、9 条原 href 逐字节守恒与科技清单、主视图去 A/B、逐组逐字口径、SSR 禁用/缺链整组失效与 tokenization。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { ANTI_FI_DUEL_CASES } from '../../src/domain/strategyArenaAntiFastImperialMatrix';
import { FAST_IMPERIAL_SELF_CHECK_SCENARIOS } from '../../src/domain/strategyArenaFastImperialEco';
import { StrategyAntiFastImperialDuelCases } from '../../src/features/strategy/components/StrategyAntiFastImperialDuelCases';
import { StrategyCaseStudyViewer } from '../../src/features/strategy/components/StrategyCaseStudyViewer';
import { renderArenaTokens } from '../../src/features/strategy/components/StrategyCaseStudyExtraOutcomes';
import { StrategyFastImperialSelfChecks } from '../../src/features/strategy/components/StrategyFastImperialSelfChecks';
import { ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES } from '../../src/features/strategy/components/strategyArenaAntiFastImperialCaseStudies';
import { ARENA_FAST_IMPERIAL_CASE_STUDIES } from '../../src/features/strategy/components/strategyArenaFastImperialCaseStudies';
import {
  ARENA_FIXED_SAMPLES_INTRO,
  ARENA_SAMPLE_NOTE_DETERMINISTIC,
  ARENA_SAMPLE_NOTE_MONTE_CARLO,
  requireSourceCase,
  type StrategyArenaMonteCarloCaseStudy,
  type StrategyDeterministicSiegeCaseStudy,
  type StrategyDualSchemeCaseStudy,
} from '../../src/features/strategy/components/strategyCaseStudyTypes';

const EXPECTED_FI_DOM_BYTES = [661, 542, 558, 501] as const;
const EXPECTED_AFI_DOM_BYTES = [570, 569, 464, 494, 530] as const;
const FORBIDDEN_AB_RE = /(?:[AB]\s*胜|[AB]\s*方|[AB]\s*\d+\/\d+|\d+A[–-]\d+B)/u;
const FORBIDDEN_ARABIA_LEAK_RE = /(?:封建编组|中性标靶|这\s*5\s*组)/u;

// 编译期判别联合负例校验：确保确定性拆城禁止携带随机字段，双方案禁止顶层第三条链，第 3 组形态互斥。
function verifyArenaUnionCompileGuards() {
  const validSiege = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[0] as StrategyDeterministicSiegeCaseStudy;
  const validDual = ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!;
  const validMc = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[2] as StrategyArenaMonteCarloCaseStudy;

  const badSiegeId: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    // @ts-expect-error deterministic-siege 禁止使用第 3 组 id
    id: '3',
  };
  const badSiegeOutcomeKind: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    // @ts-expect-error deterministic-siege 禁止挂载 monte-carlo 结局
    outcome: validMc.outcome,
  };
  const badSiegeSeed: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    outcome: {
      ...validSiege.outcome,
      // @ts-expect-error deterministic-siege 结局禁止携带 seed
      seed: 188329,
    },
  };
  const badSiegeRolls: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    outcome: {
      ...validSiege.outcome,
      // @ts-expect-error deterministic-siege 结局禁止携带 rolls
      rolls: 38,
    },
  };
  const badSiegeRuns: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    outcome: {
      ...validSiege.outcome,
      // @ts-expect-error deterministic-siege 结局禁止携带 runs
      runs: 10,
    },
  };
  const badSiegeDetailBatch: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    details: {
      ...validSiege.details,
      // @ts-expect-error deterministic-siege 明细禁止携带 batch10Result
      batch10Result: 'x 10/10',
    },
  };
  const badSiegeDetailSeed: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    details: {
      ...validSiege.details,
      // @ts-expect-error deterministic-siege 明细禁止携带 defaultSingleSeed
      defaultSingleSeed: 188329,
    },
  };
  const badSiegeDetailRange: StrategyDeterministicSiegeCaseStudy = {
    ...validSiege,
    details: {
      ...validSiege.details,
      // @ts-expect-error deterministic-siege 明细禁止携带 range
      range: '27.10–31.40',
    },
  };
  const badDualReplay: StrategyDualSchemeCaseStudy = {
    ...validDual,
    // @ts-expect-error dual-scheme-monte-carlo 禁止顶层第三条 replay 链
    replay: validSiege.replay,
  };
  const badDualId: StrategyDualSchemeCaseStudy = {
    ...validDual,
    // @ts-expect-error dual-scheme-monte-carlo 仅允许 1 / 2
    id: '3',
  };
  const badMcId: StrategyArenaMonteCarloCaseStudy = {
    ...validMc,
    // @ts-expect-error monte-carlo-arena 仅允许 3
    id: '1',
  };
  const badMcOutcome: StrategyArenaMonteCarloCaseStudy = {
    ...validMc,
    // @ts-expect-error monte-carlo-arena 禁止使用 deterministic-siege 结局
    outcome: validSiege.outcome,
  };
  return [
    badSiegeId,
    badSiegeOutcomeKind,
    badSiegeSeed,
    badSiegeRolls,
    badSiegeRuns,
    badSiegeDetailBatch,
    badSiegeDetailSeed,
    badSiegeDetailRange,
    badDualReplay,
    badDualId,
    badMcId,
    badMcOutcome,
  ];
}

function byteLen(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

function parseDuelSide(href: string): { ma: { techs: string[] }; mb: { techs: string[] }; keys: string[] } {
  const sp = new URLSearchParams(href.slice(href.indexOf('?') + 1));
  return {
    keys: [...sp.keys()],
    ma: JSON.parse(sp.get('ma')!) as { techs: string[] },
    mb: JSON.parse(sp.get('mb')!) as { techs: string[] },
  };
}

function renderMarkup(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/strategy' }, el));
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, '');
}

describe('arena case study viewer contract & verbatim specs (issue 2695)', () => {
  it('enforces compile guards and exact unique source key mapping', () => {
    expect(verifyArenaUnionCompileGuards().length).toBe(12);
    expect(ARENA_FAST_IMPERIAL_CASE_STUDIES.map((it) => it.sourceKey)).toEqual(['screen', 'tech']);
    expect(ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES.map((it) => it.sourceKey)).toEqual([
      'tarkan-tc',
      'knight-tc',
      'tarkan-gunpowder',
      'korea-tower-blind',
      'bengali-elephant-tc',
    ]);
    expect(ARENA_FAST_IMPERIAL_CASE_STUDIES.map((it) => it.id)).toEqual(['1', '2']);
    expect(ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES.map((it) => it.id)).toEqual(['1', '2', '3', '4', '5']);
    expect(() => requireSourceCase(FAST_IMPERIAL_SELF_CHECK_SCENARIOS, 'missing')).toThrow('固定战例映射缺失源记录：missing');
    expect(() => requireSourceCase(ANTI_FI_DUEL_CASES, 'missing')).toThrow('固定战例映射缺失源记录：missing');
  });

  it('preserves all 9 arena duel hrefs byte-for-byte with exact tech lists and param order', () => {
    const fiHrefs: string[] = [];
    const fiTechExpect = [
      { a: ['67', '68', '81', '82', '211', '212', '435', '39'], b: ['67', '68', '81', '82', '435', '39'] },
      { a: ['211', '212'], b: ['67', '68', '81', '82', '435', '39'] },
      { a: ['67', '68', '81', '82', '211', '212', '435', '39'], b: ['67', '68', '81', '82', '435', '39'] },
      { a: ['81', '82', '211'], b: ['67', '68', '81', '82', '435', '39'] },
    ];
    for (const item of ARENA_FAST_IMPERIAL_CASE_STUDIES) {
      const src = requireSourceCase(FAST_IMPERIAL_SELF_CHECK_SCENARIOS, item.sourceKey);
      expect('replay' in item).toBe(false);
      const h0 = item.outcome.schemes[0].href();
      const h1 = item.outcome.schemes[1].href();
      expect(h0).toBe(src.primaryHref());
      expect(h1).toBe(src.altHref());
      fiHrefs.push(h0!, h1!);
    }
    expect(fiHrefs.map((h) => byteLen(`#${h}`))).toEqual([...EXPECTED_FI_DOM_BYTES]);
    fiHrefs.forEach((h, i) => {
      const parsed = parseDuelSide(h);
      expect(parsed.keys).toEqual(['m', 'rule', 'data', 'ma', 'mb']);
      expect(parsed.ma.techs).toEqual(fiTechExpect[i]!.a);
      expect(parsed.mb.techs).toEqual(fiTechExpect[i]!.b);
    });

    const afiTechExpect = [
      { a: ['39', '67', '68', '81', '82', '435'], b: ['199', '200'] },
      { a: ['39', '67', '68', '81', '82', '435'], b: ['199', '200'] },
      { a: ['39', '67', '68', '81', '82', '435'], b: [] },
      { a: [], b: ['22'] },
      { a: ['81', '82'], b: ['199', '200'] },
    ];
    const afiHrefs = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES.map((item, i) => {
      const src = requireSourceCase(ANTI_FI_DUEL_CASES, item.sourceKey);
      const h = item.replay.href();
      expect(h).toBe(src.href());
      const parsed = parseDuelSide(h!);
      expect(parsed.keys).toEqual(['m', 'rule', 'data', 'ma', 'mb']);
      expect(parsed.ma.techs).toEqual(afiTechExpect[i]!.a);
      expect(parsed.mb.techs).toEqual(afiTechExpect[i]!.b);
      return h!;
    });
    expect(afiHrefs.map((h) => byteLen(`#${h}`))).toEqual([...EXPECTED_AFI_DOM_BYTES]);
  });

  it('keeps zero A/B codes, zero Arabia leaks, zero raw tech IDs, and preserves deterministic isolation', () => {
    const all = [...ARENA_FAST_IMPERIAL_CASE_STUDIES, ...ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES];
    const allText: string[] = [];
    for (const item of all) {
      allText.push(item.question, ...item.premise, item.outcome.sampleNote);
      for (const row of item.details.rows) allText.push(row.label, ...row.lines);
      if (item.outcome.kind === 'dual-scheme-monte-carlo') {
        expect(item.outcome.sampleNote).toBe(ARENA_SAMPLE_NOTE_MONTE_CARLO);
        for (const s of item.outcome.schemes) {
          allText.push(s.name, s.costText ?? '', ...s.conditionLines, ...s.avgSurvivors, s.defaultSingleText, s.replayLabel, s.replaySchemeText);
        }
      } else if (item.outcome.kind === 'deterministic-siege') {
        expect(item.outcome.sampleNote).toBe(ARENA_SAMPLE_NOTE_DETERMINISTIC);
        expect('seed' in item.outcome).toBe(false);
        expect('rolls' in item.outcome).toBe(false);
        expect('runs' in item.outcome).toBe(false);
        expect('defaultSingleSeed' in item.details).toBe(false);
        expect('batch10Result' in item.details).toBe(false);
        allText.push(item.outcome.buildingHeadline, ...item.outcome.buildingLines, item.outcome.endHeadline, ...item.outcome.endLines, item.outcome.warningLine ?? '');
      } else {
        expect(item.outcome.sampleNote).toBe(ARENA_SAMPLE_NOTE_MONTE_CARLO);
        allText.push(item.outcome.metricsLine);
      }
    }
    const joined = allText.join('\n');
    expect(joined).not.toMatch(FORBIDDEN_AB_RE);
    expect(joined).not.toMatch(FORBIDDEN_ARABIA_LEAK_RE);
    // 科技 ID 不上屏（排除 188329 种子与业务数字）
    expect(joined).not.toMatch(/(?:67\/68|211\/212|199\/200|mb\.techs|techId)/u);

    // 关键口径断言
    const screen = ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!;
    expect(screen.premise.join('')).toContain('兵种、科技和造价都不同，差异不能全归因于前排。');
    expect(screen.outcome.schemes[0].defaultSingleText).toBe('双方全灭 37.30 秒');
    expect(screen.outcome.schemes[0].sides[0]).toMatchObject({ winner: '土耳其', wins: 8, runs: 10 });
    expect(screen.outcome.schemes[1].sides[1]).toMatchObject({ winner: '西班牙', wins: 10, runs: 10 });

    const afi2 = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[1]!;
    expect(afi2.outcome.kind === 'deterministic-siege' ? afi2.outcome.warningLine : '').toBe('同升级比答刺罕多花 120 资，仍未拆城。');
    const afi3 = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[2]!;
    expect(afi3.outcome.kind).toBe('monte-carlo');
    expect(afi3.premise[0]).toBe('随机交战 · 无建筑目标');
    expect(afi3.details.rows.find((r) => r.label.includes('188329'))?.lines[0]).toContain('38 次掷骰');
    expect(afi3.details.rows.find((r) => r.label === '双方科技')?.lines[1]).toContain('已移除无效化学科技');
    const afi4 = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[3]!;
    expect(afi4.outcome.kind === 'deterministic-siege' ? afi4.outcome.warningLine : '').toBe('无近射孔有 1 格盲区，单塔必须贴脚木墙或双塔互保。');
    expect(afi4.details.rows.find((r) => r.label === '建筑与终局')?.lines[0]).toContain('74.5 伤');
    const afi5 = ARENA_ANTI_FAST_IMPERIAL_CASE_STUDIES[4]!;
    expect(afi5.outcome.kind === 'deterministic-siege' ? afi5.outcome.buildingLines[0] : '').toBe('39.00 秒');
    expect(afi5.outcome.kind === 'deterministic-siege' ? afi5.outcome.buildingLines[1] : '').toContain('181 箭伤');
    expect(afi5.outcome.kind === 'deterministic-siege' ? afi5.outcome.endLines[0] : '').toBe('66.55 秒');
    expect(afi5.outcome.kind === 'deterministic-siege' ? afi5.outcome.warningLine : '').toBe('战象被出驻村民反砍全灭，拆城必须配近战护航。');
  });

  it('renders SSR states accurately including missing-single-href full withdrawal', () => {
    const fiReady = renderMarkup(createElement(StrategyFastImperialSelfChecks, { disabled: false }));
    expect(fiReady).toContain('id="fi-selfcheck-heading"');
    expect(stripTags(fiReady)).toContain(ARENA_FIXED_SAMPLES_INTRO);
    expect(stripTags(fiReady)).not.toMatch(FORBIDDEN_ARABIA_LEAK_RE);
    expect(stripTags(fiReady)).not.toMatch(FORBIDDEN_AB_RE);
    expect((fiReady.match(/class="st-cs-q-btn/g) ?? []).length).toBe(2);
    expect((fiReady.match(/<a /g) ?? []).length).toBe(2);
    expect(fiReady).toContain('id="fi-cs-replay-1-primary"');
    expect(fiReady).toContain('id="fi-cs-replay-1-alt"');

    const fiDisabled = renderMarkup(createElement(StrategyFastImperialSelfChecks, { disabled: true, disabledReason: '修正条件后可用。' }));
    expect((fiDisabled.match(/<a /g) ?? []).length).toBe(0);
    expect(fiDisabled).toContain('修正条件后可用。');

    const fiLoading = renderMarkup(createElement(StrategyFastImperialSelfChecks, { disabled: true, disabledReason: '正在读取地图资料…' }));
    expect((fiLoading.match(/<a /g) ?? []).length).toBe(0);
    expect(fiLoading).toContain('正在读取地图资料…');

    const brokenDualItem: StrategyDualSchemeCaseStudy = {
      ...ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!,
      outcome: {
        ...ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!.outcome,
        schemes: [
          ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!.outcome.schemes[0],
          { ...ARENA_FAST_IMPERIAL_CASE_STUDIES[0]!.outcome.schemes[1], href: () => null },
        ],
      },
    };
    const fiPartialMissing = renderMarkup(createElement(StrategyCaseStudyViewer, {
      sectionPrefix: 'fi',
      headingId: 'fi-selfcheck-heading',
      heading: '直帝自身 2D 自检',
      items: [brokenDualItem],
      disabled: false,
      fallbackDisabledReason: '修正条件后可用。',
      missingHrefReason: '本组复跑链接暂不可用。',
      introLines: [ARENA_FIXED_SAMPLES_INTRO],
      useArenaTokens: true,
      variant: 'arena',
    }));
    expect((fiPartialMissing.match(/<a /g) ?? []).length).toBe(0);
    expect((fiPartialMissing.match(/role="status"/g) ?? []).length).toBe(1);
    expect(fiPartialMissing).toContain('本组复跑链接暂不可用。');

    const afiReady = renderMarkup(createElement(StrategyAntiFastImperialDuelCases, { disabled: false }));
    expect(afiReady).toContain('id="afi-duel-cases-heading"');
    expect(stripTags(afiReady)).toContain(ARENA_FIXED_SAMPLES_INTRO);
    expect((afiReady.match(/class="st-cs-q-btn/g) ?? []).length).toBe(5);
    expect((afiReady.match(/<a /g) ?? []).length).toBe(1);
    expect(afiReady).toContain('aria-label="带入单位 PK（第 1 组）"');

    const afiError = renderMarkup(createElement(StrategyAntiFastImperialDuelCases, { disabled: true, disabledReason: '地图资料加载失败，请在上方重试。' }));
    expect((afiError.match(/<a /g) ?? []).length).toBe(0);
    expect(afiError).toContain('地图资料加载失败，请在上方重试。');
  });

  it('wraps arena numeric-unit tokens in num nw without wrapping 2D', () => {
    const html = renderToStaticMarkup(createElement('p', null, renderArenaTokens('直帝自身 2D 自检 · 余 1,149/2,400 HP · 27.10–31.40 秒 · 38 次掷骰 · 181 箭伤 · 1 格盲区')));
    expect(html).toContain('2D');
    expect(html).not.toContain('<span class="num nw">2</span>D');
    expect(html).toContain('<span class="num nw">1,149/2,400 HP</span>');
    expect(html).toContain('<span class="num nw">27.10–31.40 秒</span>');
    expect(html).toContain('<span class="num nw">38 次掷骰</span>');
    expect(html).toContain('<span class="num nw">181 箭伤</span>');
    expect(html).toContain('<span class="num nw">1 格</span>');
  });
});
