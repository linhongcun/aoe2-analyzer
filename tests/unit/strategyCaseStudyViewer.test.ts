/**
 * 战略页边路步弓 F1–F5 与中路骑兵 P1–P5 固定战例逐组查看单测（issue 2689）。
 * 覆盖三态判别联合（含编译期类型负例）、主视图去 A/B、逐组信息守恒、10 条原 href 逐字节长度校验与 SSR 渲染断言。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { ARABIA_FLANK_DUEL_CASES } from '../../src/domain/strategyArabiaFlankMatrix';
import { ARABIA_POCKET_DUEL_CASES } from '../../src/domain/strategyArabiaPocketMatrix';
import { StrategyArabiaFlankDuelCases } from '../../src/features/strategy/components/StrategyArabiaFlankDuelCases';
import { StrategyArabiaPocketDuelCases } from '../../src/features/strategy/components/StrategyArabiaPocketDuelCases';
import {
  FIXED_SAMPLES_INTRO,
  NEUTRAL_TARGET_LINE,
  SAMPLE_NOTE_COMPARISON,
  SAMPLE_NOTE_DETERMINISTIC,
  SAMPLE_NOTE_MONTE_CARLO,
  requireSourceCase,
  type StrategyCaseStudyItem,
  type StrategyComparisonCaseStudy,
  type StrategyDeterministicCaseStudy,
  type StrategyMonteCarloCaseStudy,
} from '../../src/features/strategy/components/strategyCaseStudyTypes';
import { FLANK_CASE_STUDIES } from '../../src/features/strategy/components/strategyFlankCaseStudies';
import { POCKET_CASE_STUDIES } from '../../src/features/strategy/components/strategyPocketCaseStudies';

const EXPECTED_FLANK_DOM_BYTES = [415, 384, 395, 399, 395] as const;
const EXPECTED_POCKET_DOM_BYTES = [365, 556, 576, 357, 366] as const;
const FORBIDDEN_MAIN_AB_RE = /(?:[AB]\s*胜|[AB]\s*方|[AB]\s*\d+\/\d+|（[AB]\s*\d+\/\d+）)/u;

// 编译期三态判别联合负例校验：确保确定性单局禁止携带批次统计、种子与对照字段，且编号与形态严格绑定。
function verifyDiscriminatedUnionCompileGuards() {
  const validDet: StrategyDeterministicCaseStudy = {
    id: 'P4',
    sourceKey: 'franks-vs-chinese-scouts',
    question: 'q',
    premise: ['p'],
    outcome: {
      kind: 'deterministic',
      winner: '法兰克斥候胜',
      metricsLine: '存 12/12',
      sampleNote: SAMPLE_NOTE_DETERMINISTIC,
    },
    details: {
      kind: 'deterministic',
      matchupLines: ['m'],
      techLines: ['t'],
      costLine: 'c',
      deterministicResult: 'r',
      noteLine: 'n',
      neutralTargetLine: NEUTRAL_TARGET_LINE,
    },
    replay: { label: '单位 PK 复跑', ariaLabel: '单位 PK 复跑（P4）', href: () => null },
  };
  const badDetId: StrategyDeterministicCaseStudy = {
    ...validDet,
    // @ts-expect-error 确定性单局仅允许 P4 / P5
    id: 'F1',
  };
  const badMcOutcome = {
    kind: 'monte-carlo' as const,
    sides: [{ winner: 'x', wins: 10, runs: 10 }] as const,
    metricsLine: 'm',
    sampleNote: SAMPLE_NOTE_MONTE_CARLO,
  };
  const badDetOutcomeKind: StrategyDeterministicCaseStudy = {
    ...validDet,
    // @ts-expect-error P4/P5 禁止使用 monte-carlo 结局
    outcome: badMcOutcome,
  };
  const badDetOutcomeFields: StrategyDeterministicCaseStudy = {
    ...validDet,
    outcome: {
      ...validDet.outcome,
      // @ts-expect-error 确定性单局结果禁止携带 runs
      runs: 10,
    },
  };
  const badDetOutcomeSeed: StrategyDeterministicCaseStudy = {
    ...validDet,
    outcome: {
      ...validDet.outcome,
      // @ts-expect-error 确定性单局结果禁止携带 seed
      seed: 188329,
    },
  };
  const badDetDetailsBatch: StrategyDeterministicCaseStudy = {
    ...validDet,
    details: {
      ...validDet.details,
      // @ts-expect-error 确定性单局明细禁止携带 batch10Result
      batch10Result: 'x 10/10',
    },
  };
  const badDetDetailsSeed: StrategyDeterministicCaseStudy = {
    ...validDet,
    details: {
      ...validDet.details,
      // @ts-expect-error 确定性单局明细禁止携带 defaultSingleSeed
      defaultSingleSeed: 188329,
    },
  };
  const badCmpId: StrategyComparisonCaseStudy = {
    ...(FLANK_CASE_STUDIES[1] as StrategyComparisonCaseStudy),
    // @ts-expect-error comparison 双打法对照仅允许 F2
    id: 'F1',
  };
  const badMcStandGround: StrategyMonteCarloCaseStudy = {
    ...(FLANK_CASE_STUDIES[0] as StrategyMonteCarloCaseStudy),
    details: {
      ...(FLANK_CASE_STUDIES[0] as StrategyMonteCarloCaseStudy).details,
      // @ts-expect-error 普通单打法 10 局禁止携带 standGroundResult
      standGroundResult: '站桩反胜',
    },
  };
  return [
    validDet,
    badDetId,
    badDetOutcomeKind,
    badDetOutcomeFields,
    badDetOutcomeSeed,
    badDetDetailsBatch,
    badDetDetailsSeed,
    badCmpId,
    badMcStandGround,
  ];
}

function byteLen(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

function renderMarkup(el: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/strategy' }, el));
}

describe('strategy case study viewer contract & verbatim specs (issue 2689)', () => {
  it('enforces discriminated union compile guards and throws on missing source key', () => {
    expect(verifyDiscriminatedUnionCompileGuards().length).toBe(9);
    expect(() => requireSourceCase(ARABIA_FLANK_DUEL_CASES, 'missing-key')).toThrow('固定战例映射缺失源记录：missing-key');
  });

  it('preserves all 10 duel hrefs byte-for-byte with exact lengths and kite flags', () => {
    const checkGroup = (
      items: readonly StrategyCaseStudyItem[],
      sources: readonly { readonly key: string; readonly href: () => string | null }[],
      expectedBytes: readonly number[],
      expectedKiteIds: ReadonlySet<string>,
    ) => {
      expect(items.length).toBe(5);
      items.forEach((item, idx) => {
        const src = requireSourceCase(sources, item.sourceKey);
        const rawHref = src.href();
        const mappedHref = item.replay.href();
        expect(rawHref, item.id).not.toBeNull();
        expect(mappedHref, item.id).toBe(rawHref);
        // React Router HashRouter 在 DOM 渲染 <a href="#/duel?...">，故完整属性字节数为 '#' + mappedHref。
        expect(byteLen(`#${mappedHref!}`), `${item.id} dom href bytes`).toBe(expectedBytes[idx]);
        expect(mappedHref!, item.id).toContain('m=mix');
        expect(mappedHref!, item.id).toContain('rule=frontline-v3');
        expect(mappedHref!, item.id).toContain('data=DE-188329-33a36f83');
        const sp = new URLSearchParams(mappedHref!.slice(mappedHref!.indexOf('?') + 1));
        expect([...sp.keys()], `${item.id} param order`).toEqual(['m', 'rule', 'data', 'ma', 'mb']);
        const ma = JSON.parse(sp.get('ma')!) as Record<string, unknown>;
        const mb = JSON.parse(sp.get('mb')!) as Record<string, unknown>;
        expect(ma.kite === true, `${item.id} ma.kite`).toBe(expectedKiteIds.has(item.id));
        expect('kite' in mb, `${item.id} mb.kite`).toBe(false);
      });
    };

    checkGroup(FLANK_CASE_STUDIES, ARABIA_FLANK_DUEL_CASES, EXPECTED_FLANK_DOM_BYTES, new Set(['F1', 'F2']));
    checkGroup(POCKET_CASE_STUDIES, ARABIA_POCKET_DUEL_CASES, EXPECTED_POCKET_DOM_BYTES, new Set(['P3']));
  });

  it('keeps main views free of A/B codes and retains every question opponent and special note', () => {
    const all = [...FLANK_CASE_STUDIES, ...POCKET_CASE_STUDIES];
    expect(all.map((i) => i.id)).toEqual(['F1', 'F2', 'F3', 'F4', 'F5', 'P1', 'P2', 'P3', 'P4', 'P5']);

    // F1 问句必须包含武士
    expect(FLANK_CASE_STUDIES[0]!.question).toContain('步弓');
    expect(FLANK_CASE_STUDIES[0]!.question).toContain('武士');

    for (const item of all) {
      expect(item.question, item.id).not.toMatch(FORBIDDEN_MAIN_AB_RE);
      for (const line of item.premise) {
        expect(line, `${item.id} premise`).not.toMatch(FORBIDDEN_MAIN_AB_RE);
      }
      expect(item.outcome.sampleNote, `${item.id} sample`).not.toMatch(FORBIDDEN_MAIN_AB_RE);
      const summaryText = item.outcome.kind === 'comparison' ? item.outcome.extraSummary : item.outcome.metricsLine;
      expect(summaryText, `${item.id} metrics`).not.toMatch(FORBIDDEN_MAIN_AB_RE);
      expect(item.details.neutralTargetLine, `${item.id} neutral`).toBe(NEUTRAL_TARGET_LINE);
    }

    // F2 双打法对照与一次性费用
    const f2 = FLANK_CASE_STUDIES[1]!;
    expect(f2.id).toBe('F2');
    expect(f2.outcome.kind).toBe('comparison');
    if (f2.outcome.kind === 'comparison' && f2.details.kind === 'comparison') {
      expect(f2.outcome.sampleNote).toBe(SAMPLE_NOTE_COMPARISON);
      expect(f2.outcome.sides[0]).toMatchObject({ label: '拉扯', winner: '步弓', wins: 10, runs: 10, isReplayTarget: true });
      expect(f2.outcome.sides[1]).toMatchObject({ label: '站桩', winner: '武士', wins: 10, runs: 10, isReplayTarget: false });
      expect(f2.replay.label).toBe('复跑拉扯局');
      expect(f2.details.costLine).toContain('700 对 700 资');
      expect(f2.details.costLine).toContain('箭羽 150 资对升武士 140 资');
      expect(f2.details.costLine).toContain('850 对 840 资');
      expect(f2.details.standGroundResult).toContain('22.70 秒');
      expect(f2.details.standGroundResult).toContain('6/10');
      expect(f2.details.standGroundResult).toContain('23.16 秒');
    }

    // F5 九折整兵差 21 资（禁止等总价/等兵价）
    const f5 = FLANK_CASE_STUDIES[4]!;
    expect(f5.premise.join(' ')).toContain('1,071 对 1,050 资');
    expect(f5.premise.join(' ')).toContain('差 21 资');
    expect(f5.details.costLine).toContain('九折整兵差');
    expect(f5.details.costLine).not.toMatch(/等总价|等兵价/);

    // P2/P3 混编说明 + P3 8:2 与 20 资差
    const p2 = POCKET_CASE_STUDIES[1]!;
    const p3 = POCKET_CASE_STUDIES[2]!;
    expect(p2.details.kind === 'monte-carlo' ? p2.details.noteLine : undefined).toBe('页底「回查科技体检」只针对单兵入口，不影响混编实算。');
    expect(p3.details.kind === 'monte-carlo' ? p3.details.noteLine : undefined).toBe('页底「回查科技体检」只针对单兵入口，不影响混编实算。');
    expect(p3.outcome.kind).toBe('monte-carlo');
    if (p3.outcome.kind === 'monte-carlo') {
      expect(p3.outcome.sides).toEqual([
        { winner: '弓骑混编', wins: 8, runs: 10 },
        { winner: '长矛掷矛', wins: 2, runs: 10 },
      ]);
      expect(p3.outcome.metricsLine).toContain('4.3 / 0.7');
    }
    expect(p3.premise.join(' ')).toContain('斥候清空后步弓拉扯');
    expect(p3.premise.join(' ')).toContain('1,480 对 1,500 资');
    expect(p3.details.costLine).toContain('差 20 资');

    // P4/P5 确定性单局且运行时无 10 局/种子字段，P5 保留 952 对 960 资
    for (const det of [POCKET_CASE_STUDIES[3]!, POCKET_CASE_STUDIES[4]!]) {
      expect(det.outcome.kind).toBe('deterministic');
      expect(det.details.kind).toBe('deterministic');
      expect('defaultSingleSeed' in det.details).toBe(false);
      expect('batch10Result' in det.details).toBe(false);
      expect('sides' in det.outcome).toBe(false);
      expect(det.outcome.sampleNote).toBe(SAMPLE_NOTE_DETERMINISTIC);
    }
    expect(POCKET_CASE_STUDIES[4]!.premise.join(' ')).toContain('952 对 960 资');
    expect(POCKET_CASE_STUDIES[4]!.premise.join(' ')).toContain('少花 8 资多 2 骑');
  });

  it('renders default focused first item with 1 replay link and removes links when disabled', () => {
    const stripTags = (html: string) => html.replace(/<[^>]+>/g, '');
    const flankReady = renderMarkup(createElement(StrategyArabiaFlankDuelCases, { disabled: false }));
    expect(flankReady).toContain('固定编组复跑（F1–F5）');
    expect(stripTags(flankReady)).toContain(FIXED_SAMPLES_INTRO);
    expect(flankReady).not.toContain('收起 F1–F5 编组');
    expect((flankReady.match(/class="st-cs-q-btn/g) ?? []).length).toBe(5);
    expect((flankReady.match(/<a /g) ?? []).length).toBe(1);
    expect(flankReady).toContain('满科步弓拉扯打武士，能剩几人？');
    expect(stripTags(flankReady)).not.toMatch(/A\s*胜|B\s*胜/);

    const flankDisabled = renderMarkup(
      createElement(StrategyArabiaFlankDuelCases, { disabled: true, disabledReason: '请先修正或重置无效条件。' }),
    );
    expect((flankDisabled.match(/<a /g) ?? []).length).toBe(0);
    expect(flankDisabled).toContain('请先修正或重置无效条件。');

    const pocketReady = renderMarkup(createElement(StrategyArabiaPocketDuelCases, { disabled: false }));
    expect(pocketReady).toContain('固定编组复跑（P1–P5）');
    expect(pocketReady).not.toContain('收起 P1–P5 编组');
    expect((pocketReady.match(/<a /g) ?? []).length).toBe(1);
    expect(pocketReady).toContain('零科技斥候冲箭羽掷矛，损失多少？');

    const pocketDisabled = renderMarkup(
      createElement(StrategyArabiaPocketDuelCases, { disabled: true, disabledReason: '地图资料加载失败，请重试后使用。' }),
    );
    expect((pocketDisabled.match(/<a /g) ?? []).length).toBe(0);
    expect(pocketDisabled).toContain('地图资料加载失败，请重试后使用。');
  });
});
