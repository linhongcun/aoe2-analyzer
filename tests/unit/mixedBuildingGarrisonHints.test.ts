/**
 * issue 2586：18 国炮塔驻军候选徽标、条顿炮塔/瞭望箭塔增弹阈值、强化教堂圣物与纯数据光环置后提醒单测。
 */
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { mixedFight, MIXED_RULE } from '../../src/domain/mixedFight';
import { runSim2d, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { MixedResult } from '../../src/features/duel/components/MixedResult';
import { getMixedBuildingGarrisonCandidates } from '../../src/features/duel/logic/mixedBuildings';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { detectMixedAuraFrontlineHint } from '../../src/features/duel/logic/mixedFormationView';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import {
  buildSim2dKiteSummary,
  buildSim2dRowInput,
  deriveSim2dOpeningSummary,
  formatSim2dFallback,
  type DuelResolvedOutcome,
} from '../../src/features/duel/logic/sim2dAdapter';
import { ctx } from './helpers';

const gctx = { core: CORE, trees: ctx.trees };

describe('issue 2586: 18 bombard tower civs, Teutons thresholds & Fortified Church relics', () => {
  it('marks 17 non-Teutons bombard towers as 伏兵（不增弹） and Teutons as 加炮弹', () => {
    const bt = CORE.buildingById[236]!;
    expect(bt.civs.length).toBeGreaterThanOrEqual(18);
    let lockedCount = 0;
    let teutonsFound = false;
    for (const civ of bt.civs) {
      const cands = getMixedBuildingGarrisonCandidates(gctx, bt, civ, 4, []).filter((c) => !c.isRelic);
      expect(cands.length, civ).toBeGreaterThan(0);
      if (civ === 'Teutons') {
        teutonsFound = true;
        const hc = cands.find((c) => c.id === 5);
        expect(hc?.addsProjectile).toBe(true);
        expect(hc?.siteBadge).toBe('加炮弹');
      } else {
        lockedCount++;
        for (const c of cands) {
          expect(c.addsProjectile, `${civ}:${c.id}`).toBe(false);
          expect(c.siteBadge, `${civ}:${c.id}`).toBe('伏兵（不增弹）');
        }
      }
    }
    expect(teutonsFound).toBe(true);
    expect(lockedCount).toBe(bt.civs.length - 1);
    expect(lockedCount).toBeGreaterThanOrEqual(17);
  });

  it('exposes exact maxProjectiles/nextAt/maxAtCapacity for Teutons Bombard Tower 5/9/10 HC & Watch Tower 10 HC', () => {
    const hc = resolve(ctx, CORE.unitById, { uid: 5, civ: 'Teutons', age: 4, ageSet: true, techs: 'f' }, 5);
    if (isUnavail(hc)) throw new Error('expected valid');
    const compileBt = (count: number) =>
      compileSim2dBuildingSlot(gctx, {
        civ: 'Teutons', age: 4, buildingId: 236, placement: 'front', selectedTechIds: [],
        garrison: [{ unitId: 5, count, entry: 'enter', fighter: hc.F }],
      });

    const p5 = compileBt(5).preview!;
    expect([p5.maxProjectiles, p5.extraProjectiles, p5.nextAt]).toEqual([4, 0, 9]);
    const p9 = compileBt(9).preview!;
    expect([p9.maxProjectiles, p9.extraProjectiles, p9.totalProjectiles, p9.nextAt]).toEqual([4, 1, 2, null]);
    const p10 = compileBt(10).preview!;
    expect([p10.maxProjectiles, p10.extraProjectiles, p10.totalProjectiles]).toEqual([4, 1, 2]);

    const wt10 = compileSim2dBuildingSlot(gctx, {
      civ: 'Teutons', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [],
      garrison: [{ unitId: 5, count: 10, entry: 'enter', fighter: hc.F }],
    }).preview!;
    expect(wt10.totalProjectiles).toBe(wt10.maxProjectiles);
  });

  it('handles Fortified Church 1806 with 1..5 deposited relics separately from combat garrison', () => {
    const fc = CORE.buildingById[1806]!;
    const cands = getMixedBuildingGarrisonCandidates(gctx, fc, 'Georgians', 4, []);
    const relic = cands.find((c) => c.id === 285);
    expect(relic?.siteBadge).toBe('存放加箭');
    for (const n of [1, 3, 5]) {
      const res = compileSim2dBuildingSlot(gctx, {
        civ: 'Georgians', age: 4, buildingId: 1806, placement: 'front', selectedTechIds: [],
        garrison: [{ unitId: 285, count: n, entry: 'deposit' }],
      });
      expect(res.ok).toBe(true);
      expect(res.preview?.relicCount).toBe(n);
      expect(res.preview?.totalProjectiles).toBe(n);
      expect(res.preview?.combatGarrisonCount).toBe(0);
    }
  });
});

describe('issue 2586: pure data-driven aura frontline hint', () => {
  it('triggers for all aura units with eligible melee ally behind and skips negative cases', () => {
    // 5 aura units: 1790, 1792, 1954, 1966, 1978
    const cases: readonly [string, string, string][] = [
      ['Romans', '1790', '1793'],
      ['Romans', '1792', '1793'],
      ['Wei', '1954', '1951'],
      ['Shu', '1966', '359'],
      ['Wu', '1978', '359'],
    ];
    for (const [civ, auraUid, allyUid] of cases) {
      const v = resolveMixedSide(ctx, CORE, {
        civ, age: '4', techs: [],
        rows: [{ uid: auraUid, qty: '1' }, { uid: allyUid, qty: '10' }],
      }, 'a');
      const hint = detectMixedAuraFrontlineHint(v, 'a', 0, false);
      expect(hint, `${civ} ${auraUid}`).not.toBeNull();
      expect(hint?.targetRowIndex).toBe(1);
    }

    // 负例：曹操配纯冲车（无受惠友军）不误报
    const negRam = resolveMixedSide(ctx, CORE, {
      civ: 'Wei', age: '4', techs: [],
      rows: [{ uid: '1954', qty: '1' }, { uid: '422', qty: '5' }],
    }, 'a');
    expect(detectMixedAuraFrontlineHint(negRam, 'a', 0, false)).toBeNull();

    // 负例：百夫长已在近战末行
    const negLast = resolveMixedSide(ctx, CORE, {
      civ: 'Romans', age: '4', techs: [],
      rows: [{ uid: '1793', qty: '20' }, { uid: '1792', qty: '2' }],
    }, 'a');
    expect(detectMixedAuraFrontlineHint(negLast, 'a', 1, false)).toBeNull();

    // 负例：回落快速解析态不提示
    const fallbackV = resolveMixedSide(ctx, CORE, {
      civ: 'Wei', age: '4', techs: [],
      rows: [{ uid: '1954', qty: '1' }, { uid: '1951', qty: '40' }],
    }, 'a');
    expect(detectMixedAuraFrontlineHint(fallbackV, 'a', 0, true)).toBeNull();
  });
});

describe('MixedResult opponentHasBuildings forwarding (2D and analytic-fallback)', () => {
  const renderMixed = (
    mixInput: Parameters<typeof MixedResult>[0]['input'],
    outcome: DuelResolvedOutcome,
  ) => {
    const [mA, mB] = [resolveMixedSide(ctx, CORE, mixInput.a, 'a'), resolveMixedSide(ctx, CORE, mixInput.b, 'b')];
    return renderToStaticMarkup(createElement(StaticRouter, { location: '/duel?m=mix' }, createElement(MixedResult, {
      outcome, input: mixInput, a: mA, b: mB, friendlyFireOnAllies: true,
      formatUnitLabel: (u) => u.zh, headingRef: createRef<HTMLHeadingElement>(), onEdit: () => {}, onShare: () => {},
    })));
  };

  it('forwards opponentHasBuildings across 2D pure building, 2D pure land, and over-cap analytic fallback', () => {
    const pureBldgInput = {
      rule: MIXED_RULE, data: '188329',
      a: { civ: 'Danes', age: '4', techs: [], rows: [{ uid: '2712', qty: '2' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'rear' as const }] },
    };
    const [pbA, pbB] = [resolveMixedSide(ctx, CORE, pureBldgInput.a, 'a'), resolveMixedSide(ctx, CORE, pureBldgInput.b, 'b')];
    const pbSim = runSim2d({
      a: [buildSim2dRowInput(pbA.rows[0]!.resolved!, 2)],
      b: [],
      buildings: buildMixedSimBuildings(pbA, pbB),
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false },
    });
    if (pbSim.status !== 'ok') throw new Error(`expected ok pure bldg sim2d: ${pbSim.status}`);
    const pbHtml = renderMixed(pureBldgInput, {
      engineKind: 'sim2d', configSig: 'joms-bldg-sim2d', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      sim2d: { summary: pbSim.summary, replay: undefined, viewModel: undefined, kiteSummary: buildSim2dKiteSummary(pbSim.summary, [], [], undefined), opening: deriveSim2dOpeningSummary(pbSim.summary), replayUnavailable: true },
    });
    expect(pbHtml).toContain('充能远程攻击');
    expect(pbHtml).toContain('火炬弹丸');

    const pureLandInput = {
      rule: MIXED_RULE, data: '188329',
      a: { civ: 'Danes', age: '4', techs: [], rows: [{ uid: '2712', qty: '2' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '2' }] },
    };
    const [plA, plB] = [resolveMixedSide(ctx, CORE, pureLandInput.a, 'a'), resolveMixedSide(ctx, CORE, pureLandInput.b, 'b')];
    const plSim = runSim2d({
      a: [buildSim2dRowInput(plA.rows[0]!.resolved!, 2)],
      b: [buildSim2dRowInput(plB.rows[0]!.resolved!, 2)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false },
    });
    if (plSim.status !== 'ok') throw new Error(`expected ok pure land sim2d: ${plSim.status}`);
    const plHtml = renderMixed(pureLandInput, {
      engineKind: 'sim2d', configSig: 'joms-land-sim2d', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      sim2d: { summary: plSim.summary, replay: undefined, viewModel: undefined, kiteSummary: buildSim2dKiteSummary(plSim.summary, [], [], undefined), opening: deriveSim2dOpeningSummary(plSim.summary), replayUnavailable: true },
    });
    expect(plHtml).not.toContain('充能远程攻击');
    expect(plHtml).not.toContain('火炬弹丸');

    const fbInput = {
      rule: MIXED_RULE, data: '188329',
      a: { civ: 'Danes', age: '4', techs: [], rows: [{ uid: '2712', qty: '1' }] },
      b: { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '121' }], buildings: [{ bid: '82', pos: 'rear' as const }] },
    };
    const [fbA, fbB] = [resolveMixedSide(ctx, CORE, fbInput.a, 'a'), resolveMixedSide(ctx, CORE, fbInput.b, 'b')];
    const fbRes = mixedFight(
      [{ uid: 2712, count: 1, fighter: fbA.rows[0]!.resolved!.F }],
      [{ uid: 569, count: 121, fighter: fbB.rows[0]!.resolved!.F }],
    );
    const fbHtml = renderMixed(fbInput, {
      engineKind: 'analytic-fallback', configSig: 'joms-bldg-fb', seed: SIM2D_DEFAULT_SEED, isCustomSeed: false, stickySummary: null,
      mixedFallback: fbRes,
      fallbackNotice: formatSim2dFallback({ status: 'fallback', reason: 'over-unit-cap', side: 'b', limit: 120, message: 'B 方超限' }, 1, 122),
    });
    expect(fbHtml).toContain('充能远程攻击');
    expect(fbHtml).toContain('火炬弹丸');
  });
});
