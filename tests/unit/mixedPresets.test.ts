/**
 * issue 2586：7 组混编高光战术预设合法性与 2D 实算终局核验（含产品定案选项 A：
 * 预设 2 罗马 36 重型弩炮 vs 法兰克 28 游侠窄口反转 + 15v30 不反转负例，
 * 预设 5 省略攻城科技 489，预设 6/7 chokepointDeferred 与 0 超时）及撤销桥接签名核验。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { extractChokepointDeferredNotes, extractRadarSideMetrics } from '../../src/domain/duelRadar';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { buildMixedBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { mixedSideCanKite } from '../../src/features/duel/logic/duelKiteView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedPresetInput, MIXED_HIGHLIGHT_PRESETS } from '../../src/features/duel/logic/mixedPresets';
import { canonicalMixedSidesSig, matchesMixedSteadyOrigin } from '../../src/features/duel/logic/mixedQuickLoadBridge';
import { ctx } from './helpers';

function runPresetSim(input: ReturnType<typeof buildMixedPresetInput> extends infer R ? (R extends { ok: true; input: infer I } ? I : never) : never) {
  const aView = resolveMixedSide(ctx, CORE, input.a, 'a');
  const bView = resolveMixedSide(ctx, CORE, input.b, 'b');
  expect(aView.errors).toEqual([]);
  expect(bView.errors).toEqual([]);
  const envView = buildMixedBattleEnvView(input, { a: aView, b: bView });
  const kite =
    (input.a.kite === true && mixedSideCanKite(aView)) || (input.b.kite === true && mixedSideCanKite(bView))
      ? { a: input.a.kite === true && mixedSideCanKite(aView), b: input.b.kite === true && mixedSideCanKite(bView) }
      : undefined;
  const setup = buildMixedSimSetup({
    ctx,
    input,
    aView,
    bView,
    ...(kite ? { kite } : {}),
    seed: SIM2D_DEFAULT_SEED,
    isCustomSeed: false,
    friendlyFireOnAllies: true,
    envView,
  });
  expect(setup).not.toBeNull();
  const out = runSim2d({ ...setup!.input, options: { ...setup!.input.options, recordReplay: false } });
  expect(out.status).toBe('ok');
  if (out.status !== 'ok') throw new Error('expected ok');
  return { sum: out.summary, setup: setup! };
}

describe('issue 2586 / issue 2635: 12 curated mixed highlight presets & product option A verification', () => {
  it('validates all 12 presets with zero errors, preset 5 omits 489, saxon kite=927 rolls, and castle/church pass gate', () => {
    expect(MIXED_HIGHLIGHT_PRESETS).toHaveLength(12);

    const p2 = MIXED_HIGHLIGHT_PRESETS.find((p) => p.id === 'choke-scorpion')!;
    expect(p2.a.rows[0]?.qty).toBe('36');
    expect(p2.b.rows[0]?.qty).toBe('28');

    const p5 = MIXED_HIGHLIGHT_PRESETS.find((p) => p.id === 'bleed-reflect')!;
    const p5Built = buildMixedPresetInput(ctx, CORE, 'test', p5);
    expect(p5Built.ok).toBe(true);
    if (p5Built.ok) {
      expect(p5Built.input.b.techs).not.toContain('489');
      expect(p5Built.input.a.techs).toContain('1006');
    }

    const funIds = new Set([
      'malians-tigui-tc-push', 'koreans-eupseong-fire-lancer-keep', 'saxons-retainer-double-keep',
      'spanish-supremacy-villager-keep', 'byzantines-greek-fire-bbt',
    ]);
    for (const preset of MIXED_HIGHLIGHT_PRESETS) {
      const built = buildMixedPresetInput(ctx, CORE, 'test', preset);
      expect(built.ok, preset.id).toBe(true);
      if (!built.ok) continue;
      const { sum, setup } = runPresetSim(built.input);
      expect(sum.status, preset.id).toBe('win');
      if (funIds.has(preset.id)) expect(sum.winner, preset.id).toBe('a');
      if (preset.id === 'saxons-retainer-double-keep') {
        expect(built.input.b.kite).toBe(true);
        expect(setup.input.options?.kite).toEqual({ a: false, b: true });
        expect(sum.stochasticRolls).toBe(927);
      }
      if (preset.id === 'choke-scorpion') {
        expect(sum.winner).toBe('a');
        const { sum: flatSum } = runPresetSim({ ...built.input, terrain: undefined });
        expect(flatSum.winner).toBe('b');
        const dA = extractRadarSideMetrics(sum.a).hpPct! - extractRadarSideMetrics(sum.b).hpPct!;
        const dF = extractRadarSideMetrics(flatSum.a).hpPct! - extractRadarSideMetrics(flatSum.b).hpPct!;
        expect(dA - dF).toBeGreaterThan(50);
      }
      if (preset.id === 'front-crenellations-castle' || preset.id === 'fortified-church-push') {
        const { sum: chokeSum } = runPresetSim({ ...built.input, terrain: 'chokepoint' });
        expect(chokeSum.status, `${preset.id} choke`).toBe('win');
        expect(extractChokepointDeferredNotes(chokeSum).length).toBeGreaterThan(0);
      }
    }
  });

  it('retains 15 heavy scorpions vs 30 paladins as non-reversing <15pp negative control', () => {
    const p2 = MIXED_HIGHLIGHT_PRESETS.find((p) => p.id === 'choke-scorpion')!;
    const built = buildMixedPresetInput(ctx, CORE, 'test', {
      ...p2,
      a: { ...p2.a, rows: [{ uid: '542', qty: '15' }] },
      b: { ...p2.b, rows: [{ uid: '569', qty: '30' }] },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const { sum: flatSum } = runPresetSim({ ...built.input, terrain: undefined });
    const { sum: chokeSum } = runPresetSim(built.input);
    expect(flatSum.winner).toBe('b');
    expect(chokeSum.winner).toBe('b');
    const iFlat = extractRadarSideMetrics(flatSum.a).hpPct! - extractRadarSideMetrics(flatSum.b).hpPct!;
    const iChoke = extractRadarSideMetrics(chokeSum.a).hpPct! - extractRadarSideMetrics(chokeSum.b).hpPct!;
    expect(Math.abs(iChoke - iFlat)).toBeLessThan(15);
  });

  it('R2 P2: canonicalMixedSidesSig & matchesMixedSteadyOrigin align strictly to PR 2606 full encodeMixedDuel contract', () => {
    const built = buildMixedPresetInput(ctx, CORE, 'test-ver', MIXED_HIGHLIGHT_PRESETS[0]!);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const sigBase = canonicalMixedSidesSig(built.input, 'test-ver');
    expect(sigBase).toContain('rule=');
    expect(sigBase).toContain('data=test-ver');
    expect(sigBase).toContain('ma=');
    expect(sigBase).toContain('mb=');
    const envChanged = { ...built.input, elevation: undefined, terrain: 'chokepoint' as const, seed: 42 };
    expect(canonicalMixedSidesSig(envChanged, 'test-ver')).toBe(sigBase);
    expect(canonicalMixedSidesSig({ a: built.input.a, b: built.input.b }, 'other-ver')).not.toBe(sigBase);
    const origin: import('../../src/features/duel/logic/mixedQuickLoadBridge').MixedSteadyOriginSession = {
      sessionId: 1,
      mode: 'co-scaled-2d',
      boundSideSig: sigBase,
      paceMinutes: 4.5,
      closeFarmReseed: true,
      aCivZh: '格鲁吉亚',
      bCivZh: '印度斯坦',
      aTitle: '精锐莫纳斯帕',
      bTitle: '帝王骆驼兵',
      aTechCount: 10,
      bTechCount: 10,
      aTrebExcluded: false,
      bTrebExcluded: false,
      scaled: false,
      scaleFactor: 1,
      aOrigTotal: 36,
      bOrigTotal: 33,
      aScaledTotal: 36,
      bScaledTotal: 33,
      origRatio: '36:33',
      scaledRatio: '36:33',
      coScaledSides: { a: built.input.a, b: built.input.b },
      unscaledSides: { a: built.input.a, b: built.input.b },
    };
    expect(matchesMixedSteadyOrigin(origin, envChanged, 'test-ver')).toBe(true);
    expect(matchesMixedSteadyOrigin(origin, { a: { ...built.input.a, rows: [{ uid: '1805', qty: '35' }] }, b: built.input.b }, 'test-ver')).toBe(false);
    expect(matchesMixedSteadyOrigin(origin, built.input, 'other-ver')).toBe(false);
  });
});
