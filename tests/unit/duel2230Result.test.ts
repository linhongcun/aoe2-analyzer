import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../src/domain/sim2d';
import { DuelConfigShare } from '../../src/features/duel/components/DuelConfigShare';
import { Group } from '../../src/features/duel/components/DuelResults';
import { OneTimeline } from '../../src/features/duel/components/DuelTimeline';
import { MixedStaticBuildingFallback } from '../../src/features/duel/components/MixedStaticBuildingFallback';
import { duelOutcomeTitle } from '../../src/features/duel/logic/duelOutcomeCopy';
import { shareDurationLabel } from '../../src/features/duel/logic/duelResultHelpers';
import { summarizeSim2dGroup } from '../../src/features/duel/logic/duelSummary';
import { formatGameSeconds } from '../../src/features/duel/logic/duelTime';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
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
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { ctx } from './helpers';

function mustResolve(uid: number, civ: string) {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid}/${civ}`);
  return r;
}

describe('issue 2230 result copy and time contract', () => {
  it('formats game seconds to hundredths with trailing zeroes removed and keeps machine time separate', () => {
    expect(formatGameSeconds(100.8)).toBe('100.8');
    expect(formatGameSeconds(100.85)).toBe('100.85');
    expect(formatGameSeconds(107.65)).toBe('107.65');
    expect(formatGameSeconds(121.25)).toBe('121.25');
    expect(formatGameSeconds(13)).toBe('13');
  });

  it('uses exact winner, draw and stopped outcome titles', () => {
    expect(duelOutcomeTitle('win', 'a', '游侠')).toBe('A · 游侠 获胜');
    expect(duelOutcomeTitle('win', 'b', '日本', true)).toBe('B 方 · 日本获胜');
    expect(duelOutcomeTitle('draw', 'draw', '')).toBe('平局 · 同时全灭');
    expect(duelOutcomeTitle('timeout', null, '')).toBe('未分 · 对局超时');
    expect(duelOutcomeTitle('disengaged', null, '')).toBe('未分 · 脱离接战');
    expect(shareDurationLabel('win', 'sim2d')).toBe('终局时长');
    expect(shareDurationLabel('timeout', 'sim2d')).toBe('停止时长');
    expect(shareDurationLabel('win', 'analytic-fallback')).toBe('估算时长');
    expect(shareDurationLabel('timeout', 'analytic-fallback')).toBe('估算停止时长');
    expect(shareDurationLabel('win', 'static-fallback')).toBe('理论攻击用时');
  });
});

describe('issue 2230 paladin vs halberdier evidence', () => {
  it('keeps terminal hp and sampled hit counts aligned with the accepted duel example', () => {
    const pal = mustResolve(569, 'Franks');
    const halb = mustResolve(359, 'Japanese');
    const aRows = [buildSim2dRowInput(pal, 1)];
    const bRows = [buildSim2dRowInput(halb, 1)];
    const res = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok' || !res.replay) return;
    expect(res.summary.winner).toBe('a');
    expect(res.summary.a.total.maxHpTotal).toBe(192);
    expect(res.summary.b.total.maxHpTotal).toBe(60);
    expect(res.summary.a.total.hp).toBeCloseTo(81, 4);
    expect(res.summary.b.total.hp).toBe(0);
    expect(res.summary.duration).toBeGreaterThanOrEqual(5.9);
    expect(res.summary.duration).toBeLessThanOrEqual(6.5);
    expect(sampleSim2dOneHitTimes(res.replay, 'a', 60)).toHaveLength(4);
    expect(sampleSim2dOneHitTimes(res.replay, 'b', 60)).toHaveLength(3);
  });
});

describe('issue 2230 castle collapse and garrison loss accounting', () => {
  it('counts only the 650 stone castle at the collapse frame and reaches the three-resource 1000 terminal loss', () => {
    const vA = resolveMixedSide(
      ctx,
      CORE,
      { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '25' }] },
      'a',
    );
    const vB = resolveMixedSide(
      ctx,
      CORE,
      { civ: 'Aztecs', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear', garrison: [{ uid: '4', qty: '5', entry: 'enter' }] }] },
      'b',
    );
    expect(vA.errors).toEqual([]);
    expect(vB.errors).toEqual([]);
    const aRows = [buildSim2dRowInput(vA.rows[0]!.resolved!, 25)];
    const buildings = buildMixedSimBuildings(vA, vB);
    const res = runSim2d({ a: aRows, b: [], buildings, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok' || !res.replay) return;
    const replay = res.replay;
    expect(res.summary.winner).toBe('a');

    const vm = buildSim2dReplayViewModel({ kind: 'mixed', summary: res.summary, replay: res.replay, aRows, bRows: [], aCivZh: '日本', bCivZh: '阿兹特克' });
    const deathTimes = replay.units
      .flatMap((unit, unitIndex) => {
        if (unit.entityKind !== 'garrison') return [];
        for (let frame = 0; frame < replay.frameCount; frame++) {
          if (replay.unitFrames[(frame * replay.unitCount + unitIndex) * SIM2D_UNIT_FRAME_STRIDE + 4] === SIM2D_UNIT_STATE.Dead) return [replay.times[frame]!];
        }
        return [];
      })
      .sort((x, y) => x - y);
    expect(deathTimes).toEqual([105.4, 106.1, 106.2, 106.8, 107.65]);
    const collapse = vm.markers.find((marker) => marker.kind === 'building-collapsed');
    expect(collapse).toBeDefined();
    const destroyed = res.replay.events.find((event) => event.kind === 'building_destroyed');
    expect(destroyed).toBeDefined();
    expect(collapse!.t).toBeCloseTo(destroyed!.t + 0.05, 4);

    const atCollapse = getSim2dFrameLossBreakdown(vm, collapse!.frameIndex, 'b');
    expect(atCollapse.Stone).toBe(650);
    expect(atCollapse.Wood).toBe(0);
    expect(atCollapse.Gold).toBe(0);
    expect(atCollapse.total).toBe(650);

    expect(res.summary.b.buildings?.[0]?.lostCost.Stone).toBe(650);
    expect(res.summary.b.garrison?.[0]?.lostCost.Wood).toBe(125);
    expect(res.summary.b.garrison?.[0]?.lostCost.Gold).toBe(225);
    expect(res.summary.b.total.lostCost).toMatchObject({ Wood: 125, Gold: 225, Stone: 650, total: 1000 });
    expect(costBreakdownParts(res.summary.b.total.lostCost)).toEqual(['125 木', '225 金', '650 石']);
    expect(formatCostBreakdown(res.summary.b.total.lostCost)).toBe('1000（125 木 · 225 金 · 650 石）');
  });
});

describe('issue 2230 review regressions (P1-3, P1-4, P1-5, P2-1)', () => {
  it('P1-3: pure-building overcap static fallback never prints contradictory analytic-fallback copy', () => {
    const input = {
      rule: MIXED_RULE,
      data: '188329',
      a: { civ: 'Japanese', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: [{ uid: '359', qty: '121' }] },
      b: {
        civ: 'Aztecs',
        age: '4',
        techs: [],
        rows: [],
        buildings: [{ bid: '82', pos: 'rear' as const, garrison: [{ uid: '4', qty: '5', entry: 'enter' as const }] }],
      },
    };
    const vA = resolveMixedSide(ctx, CORE, input.a, 'a');
    const vB = resolveMixedSide(ctx, CORE, input.b, 'b');
    const overCapOutcome: DuelResolvedOutcome = {
      engineKind: 'static-fallback',
      configSig: 'overcap-castle-121',
      seed: SIM2D_DEFAULT_SEED,
      isCustomSeed: false,
      stickySummary: null,
      fallbackNotice: formatSim2dFallback(
        { status: 'fallback', reason: 'over-unit-cap', side: 'a', limit: 120, message: 'A 方总数超过 2D 逐单位仿真单侧上限（120 个），已回落快速解析引擎' },
        121,
        6,
      ),
    };
    const html = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/duel' },
        createElement(MixedStaticBuildingFallback, {
          outcome: overCapOutcome,
          input,
          a: vA,
          b: vB,
          hasModeledSplash: true,
          friendlyFireOnAllies: true,
          formatUnitLabel: (u) => u.zh,
          headingRef: createRef<HTMLHeadingElement>(),
          onEdit: () => {},
          onShare: () => {},
        }),
      ),
    );
    expect(html).toContain('本局未生成结果');
    expect(html).toContain('A 方有 121 个实体，超过每侧 120 个的上限');
    expect(html).toContain('B 方只有建筑和驻军，无法使用野战快速解析');
    expect(html).toContain('请将 A 方实体总数调至');
    expect(html).not.toContain('已回落快速解析引擎');
    expect(html).not.toContain('已回落');

    const workerErrorOutcome: DuelResolvedOutcome = {
      engineKind: 'static-fallback',
      configSig: 'worker-err-castle',
      seed: SIM2D_DEFAULT_SEED,
      isCustomSeed: false,
      stickySummary: null,
      fallbackNotice: formatSim2dWorkerErrorFallback('2D 后台推演异常，已自动回落快速解析引擎。', 25, 6, false),
    };
    const errHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/duel' },
        createElement(MixedStaticBuildingFallback, {
          outcome: workerErrorOutcome,
          input,
          a: vA,
          b: vB,
          hasModeledSplash: false,
          friendlyFireOnAllies: true,
          formatUnitLabel: (u) => u.zh,
          headingRef: createRef<HTMLHeadingElement>(),
          onRetrySim2d: () => {},
          onEdit: () => {},
          onShare: () => {},
        }),
      ),
    );
    expect(errHtml).toContain('重新尝试 2D 推演');
    expect(errHtml).not.toContain('已回落快速解析引擎');
    expect(errHtml).not.toContain('已回落');
  });

  it('P1-4: DuelConfigShare disables button and shows invalid-config hint when disabled', () => {
    const disabledHtml = renderToStaticMarkup(createElement(DuelConfigShare, { disabled: true }));
    expect(disabledHtml).toContain('disabled=""');
    expect(disabledHtml).toContain('当前配置无效或预算不足');
    const enabledHtml = renderToStaticMarkup(createElement(DuelConfigShare, { disabled: false }));
    expect(enabledHtml).not.toContain('disabled=""');
    expect(enabledHtml).toContain('链接只带配置，打开后重新计算');
  });

  it('P1-5: Group renders DuelReplayMissing without crashing when sim2d replay/viewModel is absent', () => {
    const pal = mustResolve(569, 'Franks');
    const halb = mustResolve(359, 'Japanese');
    const aRows = [buildSim2dRowInput(pal, 10)];
    const bRows = [buildSim2dRowInput(halb, 10)];
    const res = runSim2d({ a: aRows, b: bRows, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;

    const outcome: DuelResolvedOutcome = {
      engineKind: 'sim2d',
      configSig: 'group-missing-replay',
      seed: SIM2D_DEFAULT_SEED,
      isCustomSeed: false,
      sim2d: {
        summary: res.summary,
        replay: undefined,
        viewModel: undefined,
        kiteSummary: buildSim2dKiteSummary(res.summary, aRows, bRows, undefined),
        opening: deriveSim2dOpeningSummary(res.summary, aRows, bRows),
        replayUnavailable: true,
      },
      stickySummary: summarizeSim2dGroup(pal, halb, res.summary),
    };
    const render = () =>
      renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: '/duel?a=569.Franks.4.f&b=359.Japanese.4.f&m=n&na=10&nb=10' },
          createElement(Group, { ctx, A: pal, B: halb, na: 10, nb: 10, mode: 'n', bud: 0, outcome }),
        ),
      );
    expect(render).not.toThrow();
    const html = render();
    expect(html).toContain('data-t="replay-missing-track"');
    expect(html).toContain('本局回放不可用');
  });

  it('P2-1: OneTimeline keeps one interactive button per side hit and renders opposite-side dots as non-interactive spans', () => {
    const pal = mustResolve(569, 'Franks');
    const halb = mustResolve(359, 'Japanese');
    const html = renderToStaticMarkup(
      createElement(OneTimeline, {
        A: pal,
        B: halb,
        sim2d: {
          duration: 6.2,
          status: 'win',
          winner: 'a',
          hitsA: [0.5, 2.4, 4.3, 6.2],
          hitsB: [0.5, 2.75, 5.0],
          aDamagePerHit: 15,
          bDamagePerHit: 37,
          winnerHp: 81,
          loserMaxHp: 60,
        },
        onSeekTime: () => {},
      }),
    );
    const buttons = html.match(/<button\b/g) ?? [];
    expect(buttons).toHaveLength(7);
    expect(html).toContain('data-t="duel-hit-point-ab-a-0"');
    expect(html).toContain('data-t="duel-hit-point-ba-b-0"');
    expect(html).not.toContain('data-t="duel-hit-point-ab-b-0"');
    expect(html).toContain('<span class="duel-hit-point is-incoming" aria-hidden="true"');
  });
});
