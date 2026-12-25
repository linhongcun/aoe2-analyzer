/**
 * issue 2586：18 国炮塔驻军候选徽标、条顿炮塔/瞭望箭塔增弹阈值、强化教堂圣物与纯数据光环置后提醒单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { getMixedBuildingGarrisonCandidates } from '../../src/features/duel/logic/mixedBuildings';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { detectMixedAuraFrontlineHint } from '../../src/features/duel/logic/mixedFormationView';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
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
