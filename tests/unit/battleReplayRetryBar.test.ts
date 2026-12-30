/** issue 2700：单位 PK 十局结果面板去重结构、状态分支、原比例条长与 duelCssOnly 单元测试。 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/ci-scope.mjs is a native Node ESM module without declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';
import { SIM2D_ENGINE_VERSION, type Sim2dBatchSample, type Sim2dBatchSummary } from '../../src/domain/sim2d/types';
import { BattleReplayRetryBar, formatCurrentRunOutcome } from '../../src/features/duel/components/BattleReplayRetryBar';
import type { UseSim2dBatchController } from '../../src/features/duel/hooks/useSim2dEngine';
import { buildDuelBattleEnvView } from '../../src/features/duel/logic/duelEnvView';

const RETRY_CSS = 'src/features/duel/battle-replay-retry.css';
const RETRY_TSX = 'src/features/duel/components/BattleReplayRetryBar.tsx';
const REPLAY_TSX = 'src/features/duel/components/BattleReplay.tsx';

function makeSample(overrides: Partial<Sim2dBatchSample> = {}): Sim2dBatchSample {
  return {
    seed: 188329,
    status: 'win',
    winner: 'a',
    duration: 30,
    aAlive: 2,
    bAlive: 0,
    aHp: 100,
    bHp: 0,
    aLostTotal: 500,
    bLostTotal: 1000,
    aDismountedAlive: 0,
    bDismountedAlive: 0,
    aMountedLostTotal: 0,
    bMountedLostTotal: 0,
    ...overrides,
  };
}

function makeBatch(overrides: Partial<Sim2dBatchSummary> = {}): Sim2dBatchSummary {
  return {
    engine: SIM2D_ENGINE_VERSION,
    baseSeed: 188329,
    runs: 10,
    requestedRuns: 10,
    deterministic: false,
    aWins: 8,
    bWins: 2,
    draws: 0,
    incomplete: 0,
    aWinRate: 0.8,
    bWinRate: 0.2,
    duration: { mean: 36.52, median: 36.5, min: 25.7, max: 44.1 },
    aAlive: { mean: 2, min: 0, max: 4 },
    bAlive: { mean: 0.4, min: 0, max: 2 },
    aHpMean: 120,
    bHpMean: 20,
    aLostTotalMean: 1732,
    bLostTotalMean: 2342,
    aDismountedAliveMean: 0,
    bDismountedAliveMean: 0,
    aMountedLostTotalMean: 0,
    bMountedLostTotalMean: 0,
    samples: Array.from({ length: 10 }, (_, i) => makeSample({ seed: 188329 + i, winner: i < 8 ? 'a' : 'b' })),
    computeMs: 42,
    ...overrides,
  };
}

function makeController(state: UseSim2dBatchController['state'], runs = 10): UseSim2dBatchController {
  return { state, runs, start: () => {}, cancel: () => {}, dismiss: () => {} };
}

function renderBar(props: Parameters<typeof BattleReplayRetryBar>[0]): string {
  return renderToStaticMarkup(createElement(BattleReplayRetryBar, props));
}

describe('battle-replay-retry stylesheet & file hygiene (issue 2700)', () => {
  it('passes duelCssOnly, avoids raw colors and <12px fonts, and stays disconnected from br-live-* classes', () => {
    const css = readFileSync(RETRY_CSS, 'utf8');
    const retryTsx = readFileSync(RETRY_TSX, 'utf8');
    const replayTsx = readFileSync(REPLAY_TSX, 'utf8');

    expect(duelCssOnly(null, css)).toBe(true);
    expect(css).not.toMatch(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])|\b(?:rgb|rgba|hsl|hsla)\(/i);
    const smallFonts = [...css.matchAll(/font-size\s*:\s*([0-9.]+)px/gi)].filter((m) => Number(m[1]) < 12);
    expect(smallFonts).toEqual([]);
    expect(css).not.toMatch(/\.br-live-(?:val|sub)\b/);
    expect(retryTsx).not.toMatch(/\bbr-live-(?:val|sub)\b/);
    expect(css).not.toContain('#' + '2700');
    expect(retryTsx).not.toContain('#' + '2700');
    expect(replayTsx).not.toContain('#' + '2700');
    expect(css.split('\n').length).toBeLessThanOrEqual(600);
    expect(retryTsx.split('\n').length).toBeLessThanOrEqual(600);
    expect(replayTsx.split('\n').length).toBeLessThanOrEqual(600);
  });
});

describe('BattleReplayRetryBar current run & summary states (issue 2700)', () => {
  it('maps every Sim2dStatus/winner outcome without recalculating', () => {
    expect(formatCurrentRunOutcome({ status: 'win', winner: 'a', duration: 10 })).toBe('A 胜');
    expect(formatCurrentRunOutcome({ status: 'win', winner: 'b', duration: 10 })).toBe('B 胜');
    expect(formatCurrentRunOutcome({ status: 'draw', winner: 'draw', duration: 37.3 })).toBe('双方同时全灭');
    expect(formatCurrentRunOutcome({ status: 'timeout', winner: null, duration: 300 })).toBe('对局超时');
    expect(formatCurrentRunOutcome({ status: 'disengaged', winner: null, duration: 55.2 })).toBe('脱离接战');
    expect(formatCurrentRunOutcome({ status: 'win', winner: null, duration: 12 })).toBe('未分');
  });

  it('merges duplicate counts into one 4-row distribution + 3 KPIs and anchors default single run', () => {
    const html = renderBar({
      kind: 'mixed',
      seed: 188329,
      isCustomSeed: false,
      currentRun: { status: 'draw', winner: 'draw', duration: 37.3 },
      isDeterministic: false,
      onRetrySeed: () => {},
      batch: makeController({ status: 'done', batch: makeBatch() }),
    });
    expect(html).toContain('另跑样本（不含当前局）');
    expect(html).toContain('有效返回 <span class="num nw">10 / 10 局</span>');
    expect(html).toContain('当前默认单局：双方同时全灭（<span class="num nw">37.30 秒</span>）');
    expect(html).toContain('占比与均值按实际返回的 <span class="num nw">10 局</span>计算（含未分）。初始站位固定，仅对弹道命中与散射抽样。不能推断实战胜率。');
    expect(html).toContain('role="group" aria-label="弹道波动分布"');
    expect(html).toContain('批量运行不改变当前局战果、回放位置、种子与分享链接。');
    expect(html).not.toContain('br-multi-counts');
    expect(html).not.toContain('br-count-group');
    expect(html).not.toContain('replay-multi-counts');
    expect(html).not.toContain('模型胜负分布');
    expect(html).not.toContain('本机计算耗时');
    expect(html).not.toContain('replay-multi-incomplete');
    expect(html).not.toContain('br-live-val');
    expect(html).not.toContain('br-live-sub');
    expect(html.match(/class="br-multi-dist-row"/g)).toHaveLength(4);
    expect(html.match(/class="br-multi-kpi ds-surface"/g)).toHaveLength(3);
    expect(html).toContain('width:80%');
    expect(html).toContain('width:20%');
    expect(html).toContain('width:0%');
    expect(html.indexOf('另跑样本（不含当前局）')).toBeLessThan(html.indexOf('replay-multi-dist'));
    expect(html.indexOf('当前默认单局')).toBeLessThan(html.indexOf('replay-multi-dist'));
    expect(html.indexOf('replay-multi-dist')).toBeLessThan(html.indexOf('平均对局时长'));
  });

  it('uses raw c/n bar widths with rounded text percentages and lists timeout/disengaged breakdown for partial returns', () => {
    const samples: Sim2dBatchSample[] = [
      makeSample({ seed: 1, winner: 'a' }),
      makeSample({ seed: 2, winner: 'a' }),
      makeSample({ seed: 3, winner: 'b' }),
      makeSample({ seed: 4, status: 'draw', winner: 'draw' }),
      makeSample({ seed: 5, status: 'timeout', winner: null }),
      makeSample({ seed: 6, status: 'disengaged', winner: null }),
    ];
    const html = renderBar({
      kind: 'group',
      seed: 677579,
      isCustomSeed: true,
      currentRun: { status: 'win', winner: 'b', duration: 27.7 },
      isDeterministic: false,
      batch: makeController({
        status: 'done',
        batch: makeBatch({
          runs: 6,
          requestedRuns: 10,
          aWins: 2,
          bWins: 1,
          draws: 1,
          incomplete: 2,
          samples,
        }),
      }),
    });
    expect(html).toContain('有效返回 <span class="num nw">6 / 10 局</span>');
    expect(html).toContain('当前单局 <span class="num nw">#677579</span>：B 胜（<span class="num nw">27.70 秒</span>）');
    expect(html).toContain('2 局 · 33%');
    expect(html).toContain('1 局 · 17%');
    expect(html).toContain(`width:${(2 / 6) * 100}%`);
    expect(html).toContain(`width:${(1 / 6) * 100}%`);
    expect(html).toContain('未分含对局超时 <span class="num nw">1 局</span>、脱离接战 <span class="num nw">1 局</span>。');
  });

  it('renders dismount, building, garrison, and non-default env details cleanly', () => {
    const envView = buildDuelBattleEnvView({
      env: { elevation: 'a', terrain: 'chokepoint', staggered: 'ab' },
      isOneVOne: false,
      sideA: { civ: 'Georgians', age: 4, techs: [] },
      sideB: { civ: 'Franks', age: 4, techs: [] },
    });
    const groupHtml = renderBar({
      kind: 'group',
      seed: 188329,
      isCustomSeed: false,
      envView,
      isDeterministic: false,
      buildingTotals: { aBuildings: 2, bBuildings: 0, aGarrison: 10, bGarrison: 0 },
      batch: makeController({
        status: 'done',
        batch: makeBatch({
          aAlive: { mean: 17, min: 17, max: 17 },
          aLostTotalMean: 0,
          aDismountedAliveMean: 2.9,
          aMountedLostTotalMean: 377,
          aBuildingsAliveMean: 2,
          aGarrisonAliveMean: 10,
        }),
      }),
    });
    expect(groupHtml).toContain('data-t="replay-multi-env"');
    expect(groupHtml).toContain('已按此环境实算。');
    expect(groupHtml).toContain('num nw">4.0 格</span>');
    expect(groupHtml).toContain('建筑均存 2 / 2 座');
    expect(groupHtml).toContain('驻军均存 10 / 10 人');
    expect(groupHtml).toContain('均 14.1 骑 + 2.9 下马');
    expect(groupHtml).toContain('范围 17–17 · 彻底均损 0');
    expect(groupHtml).toContain('失马全损均损 377');

    const mixedHtml = renderBar({
      kind: 'mixed',
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({
        status: 'done',
        batch: makeBatch({ aDismountedAliveMean: 2.9, aMountedLostTotalMean: 377 }),
      }),
    });
    expect(mixedHtml).toContain('平均含 2.9 下马');
    expect(mixedHtml).not.toContain('骑 + ');
  });

  it('covers deterministic, running, cancelled, error, and empty states accurately', () => {
    const detHtml = renderBar({ seed: 573671, isCustomSeed: true, isDeterministic: true, onResetSeed: () => {} });
    expect(detHtml).toContain('本局结果完全确定');
    expect(detHtml).toContain('链接中的种子 <span class="num nw">#573671</span> 不影响本局结果。');
    expect(detHtml).toContain('恢复默认种子');
    expect(detHtml).not.toContain('replay-multi-run');

    const shortHtml = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'done', batch: makeBatch({ runs: 1, deterministic: true }) }),
    });
    expect(shortHtml).toContain('只计算了 <span class="num nw">1 局</span>，已停止重复计算。');
    expect(shortHtml).not.toContain('replay-multi-dist');

    const runHtml = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'running', completed: 4, total: 10 }),
    });
    expect(runHtml).toContain('已完成 <span class="num nw">4 / 10 局</span>');
    expect(runHtml).toContain('disabled=""');
    expect(runHtml).toContain('取消计算');

    const errZh = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'error', message: '后台计算超时' }),
    });
    expect(errZh).toContain('多局计算失败。本局与回放位置已保留。（后台计算超时）');
    expect(errZh).toContain('重试多局计算');
    expect(errZh).toContain('关闭提示');

    const errEn = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'error', message: 'Worker timeout' }),
    });
    expect(errEn).toContain('多局计算失败。本局与回放位置已保留。');
    expect(errEn).not.toContain('Worker timeout');

    const cancelHtml = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'cancelled' }),
    });
    expect(cancelHtml).toContain('计算已取消。本局与回放位置已保留。');
    expect(cancelHtml).toContain('关闭提示');

    const emptyHtml = renderBar({
      seed: 188329,
      isCustomSeed: false,
      isDeterministic: false,
      batch: makeController({ status: 'done', batch: makeBatch({ runs: 0, requestedRuns: 10, aWins: 0, bWins: 0, draws: 0, incomplete: 0, samples: [] }) }),
    });
    expect(emptyHtml).toContain('没有有效样本。');
    expect(emptyHtml).toContain('data-t="replay-multi-dismiss-empty"');
    expect(emptyHtml).toContain('关闭提示');
    expect(emptyHtml).not.toContain('replay-multi-dist');
    expect(emptyHtml).not.toContain('br-multi-kpi');
  });
});
