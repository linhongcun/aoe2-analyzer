/** Issue 1583：通用组合隐藏科技（610/611）建筑激活标记前置（reqMarkers）的 5 组边界、防泄漏与防双算单测。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { DAT } from '../../src/domain/datEffects';
import { GENERIC_FX, ageAutoGenericFx, conditionalGenericFx, matchingGenericFx, type GenericFx } from '../../src/domain/effects';
import { formatHp } from '../../src/domain/hpFormat';
import { allNumeric, presetUpTo } from '../../src/domain/simulator';
import { ctx } from './helpers';

const B = (en: string) => CORE.buildings.find((b) => b.en === en)!;
const full = (en: string, civ: string, omitIds: readonly number[] = []) => {
  const b = B(en);
  const sel = allNumeric(buildingSimTechs(ctx, b, civ));
  for (const id of omitIds) sel.delete(id);
  return simulateBuilding(ctx, b, civ, 4, sel);
};

describe('Issue 1583 通用建筑激活标记前置（reqMarkers）', () => {
  it('数据守卫：DAT.generic 维持 24 条且 tech 唯一，仅 610/611 携带 Tech 775 标记，其余 6 条 Civ>0 建筑启用科技零渗入', () => {
    expect(DAT.generic).toHaveLength(24);
    expect(new Set(DAT.generic.map((g) => g.tech)).size).toBe(24);
    const withMarkers = DAT.generic.filter((g) => g.reqMarkers?.length);
    expect(withMarkers.map((g) => g.tech)).toEqual([610, 611]);
    for (const g of withMarkers) {
      expect(g.any).toBe(false);
      expect(g.reqMarkers).toEqual([{ tech: 775, civs: ['Sicilians'], buildings: [1665], age: 1 }]);
    }
    expect(withMarkers[0]!.req).toEqual(['Arrowslits', 'Guard Tower']);
    expect(withMarkers[1]!.req).toEqual(['Arrowslits', 'Keep']);
    // 其余 6 条 Civ>0 纯 Type=2,B=1 建筑启用标记（354/518/552/570/695/1008）零渗入
    const markerTechIds = new Set(DAT.generic.flatMap((g) => (g.reqMarkers ?? []).map((m) => m.tech)));
    for (const unusedMarker of [354, 518, 552, 570, 695, 1008]) {
      expect(markerTechIds.has(unusedMarker)).toBe(false);
    }
  });

  it('边界 1：西西里城楼（1665）黑暗/封建/城堡及帝王未勾选 608 时，610/611 零触发且无提前加攻', () => {
    const donjon = B('Donjon');
    const avail = buildingSimTechs(ctx, donjon, 'Sicilians');
    for (const age of [1, 2, 3, 4] as const) {
      expect(ageAutoGenericFx(donjon, true, age, 'Sicilians').some((e) => e.s === 'atk' && e.v === 1)).toBe(false);
      const matched = matchingGenericFx(donjon, true, age, () => false, 'Sicilians');
      expect(matched.some((g) => g.tech === 610 || g.tech === 611)).toBe(false);
      expect(conditionalGenericFx(donjon, true, age, () => false, 'Sicilians')).toEqual([]);
    }
    expect(simulateBuilding(ctx, donjon, 'Sicilians', 1, new Set()).atk).toBe(0);
    expect(simulateBuilding(ctx, donjon, 'Sicilians', 2, presetUpTo(avail, 2, 'Sicilians')).atk).toBe(6);
    expect(simulateBuilding(ctx, donjon, 'Sicilians', 3, presetUpTo(avail, 3, 'Sicilians')).atk).toBe(7);
    expect(full('Donjon', 'Sicilians', [608]).atk).toBe(9);
  });

  it('边界 2：西西里城楼（1665）帝王勾选 608 时，608+610+611 恰好合计 +3（总攻 12、其余属性不变、零双算）', () => {
    const donjon = B('Donjon');
    const matched = matchingGenericFx(donjon, true, 4, (t) => t === 'Arrowslits', 'Sicilians');
    expect(matched.filter((g) => g.tech === 610 || g.tech === 611).map((g) => g.tech)).toEqual([610, 611]);
    expect(conditionalGenericFx(donjon, true, 4, (t) => t === 'Arrowslits', 'Sicilians')).toEqual([
      { s: 'atk', op: 'add', v: 1 },
      { s: 'atk', op: 'add', v: 1 },
    ]);

    const withoutArrowslits = full('Donjon', 'Sicilians', [608]);
    const fullDonjon = full('Donjon', 'Sicilians');
    expect(fullDonjon.atk - withoutArrowslits.atk).toBe(3);
    expect(fullDonjon.atk).toBe(12);
    expect(formatHp(fullDonjon.hp)).toBe('3575');
    expect([fullDonjon.ma, fullDonjon.pa, fullDonjon.barm, fullDonjon.rng, fullDonjon.minr, fullDonjon.los, fullDonjon.bt]).toEqual([
      4, 10, 3, 11, 0, 21, 83.3,
    ]);
    expect([fullDonjon.bonus['船只'], fullDonjon.bonus['长矛兵'], fullDonjon.bonus['骆驼']]).toEqual([13.5, 2, 1]);
  });

  it('边界 3–5：不列颠瞭望箭塔（79 +1）、警戒箭塔（234 +2 满攻 15）、大型箭塔（235 +3 满攻 17）零回归与零泄漏', () => {
    const wt = B('Watch Tower');
    const gt = B('Guard Tower');
    const keep = B('Keep');

    expect(matchingGenericFx(wt, true, 4, (t) => t === 'Arrowslits', 'Britons').filter((g) => g.tech === 610 || g.tech === 611)).toEqual([]);
    expect(
      matchingGenericFx(gt, true, 4, (t) => t === 'Arrowslits', 'Britons')
        .map((g) => g.tech)
        .filter((id) => id === 610 || id === 611),
    ).toEqual([610]);
    expect(
      matchingGenericFx(keep, true, 4, (t) => t === 'Arrowslits', 'Britons')
        .map((g) => g.tech)
        .filter((id) => id === 610 || id === 611),
    ).toEqual([610, 611]);

    const wtNo = full('Watch Tower', 'Britons', [608]);
    const wtFull = full('Watch Tower', 'Britons');
    expect(wtFull.atk - wtNo.atk).toBe(1);
    expect(wtFull.atk).toBe(12);

    const gtNo = full('Guard Tower', 'Britons', [608]);
    const gtFull = full('Guard Tower', 'Britons');
    expect(gtFull.atk - gtNo.atk).toBe(2);
    expect(gtFull.atk).toBe(15);

    const keepNo = full('Keep', 'Britons', [608]);
    const keepFull = full('Keep', 'Britons');
    expect(keepFull.atk - keepNo.atk).toBe(3);
    expect(keepFull.atk).toBe(17);
  });

  it('Fail-closed、跨目标隔离、标记时代门控、m.tech 防重计与合成防双算边界', () => {
    const donjon = B('Donjon');
    const wt = B('Watch Tower');
    const keep = B('Keep');

    // 未传入 civ 时 fail-closed 不触发 610/611
    expect(matchingGenericFx(donjon, true, 4, (t) => t === 'Arrowslits').some((g) => g.tech === 610 || g.tech === 611)).toBe(false);
    expect(conditionalGenericFx(donjon, true, 4, (t) => t === 'Arrowslits')).toEqual([]);
    // 西西里假设目标为非城楼（瞭望箭塔 79）不触发 610/611
    expect(matchingGenericFx(wt, true, 4, (t) => t === 'Arrowslits', 'Sicilians').some((g) => g.tech === 610 || g.tech === 611)).toBe(false);
    // 非建筑实体（isBld = false）不触发
    expect(matchingGenericFx(donjon, false, 4, (t) => t === 'Arrowslits', 'Sicilians')).toEqual([]);

    // 合成规则检验：1) 重复 m.tech 不得重复抵扣 2 项前置；2) 标记 age 未达不抵扣；3) 零常规 req 命中不得凭双标记提前触发；4) 同条目同时命中 req 与 reqMarkers 仅触发一次
    const syntheticDupTech: GenericFx = {
      tech: -15831,
      name: 'Synthetic Dup Marker Tech',
      age: 1,
      req: ['Arrowslits', 'Guard Tower', 'Keep'],
      reqMarkers: [
        { tech: 775, civs: ['Sicilians'], buildings: [1665], age: 1 },
        { tech: 775, civs: ['Sicilians'], buildings: [1665], age: 1 },
      ],
      pred: (x) => x.id === 1665,
      fx: [{ s: 'atk', v: 7 }],
      b: true,
    };
    const syntheticAgeAndZeroReq: GenericFx = {
      tech: -15832,
      name: 'Synthetic Castle Age & Dual Marker Guard',
      age: 1,
      req: ['Arrowslits', 'Guard Tower'],
      reqMarkers: [
        { tech: 775, civs: ['Sicilians'], buildings: [1665], age: 3 },
        { tech: 776, civs: ['Sicilians'], buildings: [1665], age: 3 },
      ],
      pred: (x) => x.id === 1665,
      fx: [{ s: 'atk', v: 5 }],
      b: true,
    };
    const syntheticNoDoubleCount: GenericFx = {
      tech: -15833,
      name: 'Synthetic Both Req And Marker Match',
      age: 1,
      req: ['Arrowslits', 'Keep'],
      reqMarkers: [{ tech: 775, civs: ['Britons'], buildings: [235], age: 1 }],
      pred: (x) => x.id === 235,
      fx: [{ s: 'atk', v: 9 }],
      b: true,
    };

    GENERIC_FX.push(syntheticDupTech, syntheticAgeAndZeroReq, syntheticNoDoubleCount);
    try {
      // need=3：Arrowslits(1) + 重复 tech:775 仅计 1 = 2 < 3，绝不误触发
      expect(matchingGenericFx(donjon, true, 4, (t) => t === 'Arrowslits', 'Sicilians').some((g) => g.tech === -15831)).toBe(false);
      // 标记要求 age>=3：封建时代(age=2)有 Arrowslits 也不触发；城堡时代(age=3)无任何常规 req 时即便双标记也不触发；城堡时代有 Arrowslits 精确触发 1 次
      expect(matchingGenericFx(donjon, true, 2, (t) => t === 'Arrowslits', 'Sicilians').some((g) => g.tech === -15832)).toBe(false);
      expect(matchingGenericFx(donjon, true, 3, () => false, 'Sicilians').some((g) => g.tech === -15832)).toBe(false);
      expect(matchingGenericFx(donjon, true, 3, (t) => t === 'Arrowslits', 'Sicilians').filter((g) => g.tech === -15832)).toHaveLength(1);
      // 同时满足常规 req（Keep + Arrowslits）与 reqMarkers（Britons + 235），仅返回 1 次、零双算
      expect(matchingGenericFx(keep, true, 4, (t) => t === 'Arrowslits', 'Britons').filter((g) => g.tech === -15833)).toHaveLength(1);
      expect(conditionalGenericFx(keep, true, 4, (t) => t === 'Arrowslits', 'Britons').filter((e) => e.s === 'atk' && e.v === 9)).toHaveLength(1);
    } finally {
      GENERIC_FX.splice(GENERIC_FX.length - 3, 3);
    }
  });
});
