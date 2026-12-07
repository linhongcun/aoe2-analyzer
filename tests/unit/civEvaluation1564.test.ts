/**
 * Issue 1564 (pinned): 6-slice (age 2|3|4 x full|none) land evaluation invariants,
 * 4 free-gold UTs, non-trade gold profiles, age-isolated UnitRankCache, compare URL codec,
 * NumWrappedText wrapping & zero-eviction slice caching.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCivEvaluationSlice, loadCivEvaluation } from '../../src/data/civEvaluation';
import { buildLandRubric, buildSliceSummary, evaluateCivs } from '../../src/domain/civEvaluation';
import { evaluateEconomyAxis } from '../../src/domain/civEvaluationEco';
import { EVAL_AGE_SHORT_ZH, EVAL_AGE_ZH, EVAL_GOLD_SHORT_ZH, EVAL_GOLD_ZH } from '../../src/domain/civEvaluationMeta';
import { evaluateMilitaryAxes } from '../../src/domain/civEvaluationMilitary';
import {
  buildFreeGoldTechPrereqs,
  buildMilitaryBonusesAndUnmodeled,
  buildMilitaryGaps,
  formatUnitLine,
  FREE_GOLD_CONVERSION_TECHS,
  militaryEmptyReason,
} from '../../src/domain/civEvaluationMilitaryEvidence';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import { effectiveBuildingAge, evaluateDefenseAxis, evaluateMonkAxis } from '../../src/domain/civEvaluationSystems';
import {
  ALL_LAND_SLICES,
  LAND_SLICE_KEYS,
  landSliceFilename,
  landSliceKey,
  unitRankCacheKey,
  type CivEvaluationData,
  type LandEvalSliceKey,
  type UnitRankCache,
} from '../../src/domain/civEvaluationTypes';
import { resolveCompareQuery, selectCompareCivilization, selectCompareEvalSlice, swapCompareCivilizations } from '../../src/domain/compare';
import { civStatus, makeSimContext } from '../../src/domain/simulator';
import { NumWrappedText } from '../../src/shared/ui/widgets';
import { buildAllLandEvaluations, civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const pinnedSlices = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;

describe('Issue 1564: 6 切面守恒、4 项免金 UT、时代门控与非贸易金流', () => {
  it('6 切片 56 国零污染、43 标准封建掷矛/38 非炮塔守恒与 4 项免金 UT 校验', () => {
    expect([LAND_SLICE_KEYS.length, landSliceFilename(4, 'full'), landSliceFilename(3, 'none')]).toEqual([6, 'civ_evaluation.json', 'civ_evaluation_a3_none.json']);
    expect([EVAL_AGE_ZH[2], EVAL_AGE_SHORT_ZH[3], EVAL_GOLD_ZH.none, EVAL_GOLD_SHORT_ZH.none]).toEqual(['封建时代', '城堡', '后期缺金（无贸易线）', '后期缺金']);
    expect([typeof buildAllLandEvaluations, typeof evaluateMilitaryAxes, typeof buildMilitaryGaps, typeof buildMilitaryBonusesAndUnmodeled, typeof formatUnitLine]).toEqual([
      'function', 'function', 'function', 'function', 'function',
    ]);

    const skirmBonus = new Set(['Byzantines', 'Dravidians', 'Incas', 'Mapuche', 'Lithuanians']);
    const stdSkirms = Object.keys(pinnedSlices.a2_full.civs).filter((c) => pinnedSlices.a2_full.civs[c]!.axes.ranged.score === 4.4 && !skirmBonus.has(c));
    expect(stdSkirms).toHaveLength(43);
    for (const c of stdSkirms) expect(pinnedSlices.a2_none.civs[c]!.deltas![1]).toBeLessThanOrEqual(0);
    const bbtCivs = new Set(ctx.core.buildingById[236]!.civs);
    const a4Def = Object.entries(pinnedSlices.a4_none.civs);
    expect([a4Def.filter(([c, e]) => !bbtCivs.has(c) && e.deltas![5] === 0).length, a4Def.filter(([c, e]) => bbtCivs.has(c) && e.deltas![5]! >= -0.9 && e.deltas![5]! <= -0.4).length]).toEqual([38, 18]);

    // Zero-gold pool leak guard & exact 4 free-gold UTs
    const forbidden = new Set([1260, 83, 13, 545, 1786, 1787, 1788]);
    const seenUt = new Set<number>();
    for (const age of [4, 3, 2] as const) {
      for (const [civ, entry] of Object.entries(pinnedSlices[landSliceKey(age, 'none')].civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const) {
          for (const line of entry.axes[ax].lines) expect(forbidden.has(line.id), `${age} ${civ} #${line.id}`).toBe(false);
          for (const ft of entry.axes[ax].freeGoldTechs ?? []) seenUt.add(ft.techId);
        }
        for (const ax of ['cavalry', 'ranged', 'infantry'] as const) expect(entry.axes[ax].gaps.join(' ')).not.toMatch(/游侠|劲弩手|冠军剑士|手推炮|重型投石车|重型冲车/);
      }
    }
    expect([...seenUt].sort((a, b) => a - b)).toEqual([488, 514, 625, 785]);
    expect(FREE_GOLD_CONVERSION_TECHS.map((t) => t.techId)).toEqual([488, 514, 625, 785]);
    expect(pinnedSlices.a3_none.civs.Persians!.axes.ranged.freeGoldTechs?.[0]?.researchCost).toBe('400 食物 / 300 黄金');
    expect(pinnedSlices.a4_none.civs.Bohemians!.axes.monk.freeGoldTechs?.[0]?.orderNote).toContain('11 项科技');
    expect(buildFreeGoldTechPrereqs(ctx, 'Bohemians', 4, 'monk', civStatus(ctx.trees, 'Bohemians'))).toHaveLength(1);
  });

  it('时代边界、非贸易金流、age:id 缓存隔离与 evaluateCivs 自动 fullRef 计算', () => {
    expect(pinnedSlices.a3_full.civs.Turks!.axes.siege.gaps).toEqual([]);
    expect(pinnedSlices.a3_full.civs.Bohemians!.axes.ranged.score).toBe(9.4);
    expect([pinnedSlices.a2_full.civs.Cumans!.axes.siege.status, pinnedSlices.a2_full.civs.Turks!.axes.siege.status, pinnedSlices.a2_none.civs.Cumans!.axes.siege.status]).toEqual(['ok', 'locked', 'no-free-unit']);
    expect([
      effectiveBuildingAge(ctx.core.buildingById[1665]!, 'Sicilians', ctx.trees),
      effectiveBuildingAge(ctx.core.buildingById[1251]!, 'Bulgarians', ctx.trees),
      effectiveBuildingAge(ctx.core.buildingById[1806]!, 'Armenians', ctx.trees),
    ]).toEqual([2, 3, 3]);
    expect(militaryEmptyReason('siege', 2, 'locked')).toContain('封建时代未解锁攻城武器厂');

    expect(pinnedSlices.a4_full.civs.Malians!.axes.economy.factors.join(' ')).toContain('村民存放黄金额外 +10%');
    expect(pinnedSlices.a2_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold).not.toContain('葡萄园');
    expect(pinnedSlices.a3_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold).toContain('勃艮第葡萄园');
    expect(buildNonTradeGoldProfile(ctx, 'Saracens', 4, []).marketFee).toContain('5%');
    expect(buildNonTradeGoldProfile(ctx, 'Hindustanis', 3, []).relicIncome).toContain('×1.10');
    expect(buildNonTradeGoldProfile(ctx, 'Tatars', 4, []).combatGold).toContain('怯薛骑兵');

    expect([unitRankCacheKey(2, 448), unitRankCacheKey(4, 448)]).toEqual(['2:448', '4:448']);
    const sharedCache: UnitRankCache = new Map();
    expect(evaluateMonkAxis(ctx, simCtx, 2, sharedCache, 'full').Turks!.status).toBe('locked');
    expect(evaluateMonkAxis(ctx, simCtx, 3, sharedCache, 'full').Turks!.score).toBe(pinnedSlices.a3_full.civs.Turks!.axes.monk.score);
    expect(evaluateMonkAxis(ctx, simCtx, 4, sharedCache, 'full').Turks!.score).toBe(pinnedSlices.a4_full.civs.Turks!.axes.monk.score);
    expect([sharedCache.has('3:125'), sharedCache.has('4:125')]).toEqual([true, true]);
    expect([evaluateDefenseAxis(ctx, simCtx, 2, 'full').Sicilians!.score, evaluateEconomyAxis(ctx, 2, 'none').Vikings!.score]).toEqual([8.7, 6.2]);

    const directA2None = evaluateCivs(ctx, { age: 2, goldState: 'none', theater: 'land' }, { civList: ['Turks', 'Cumans'] });
    expect(directA2None.civs.Turks!.scores).toEqual(pinnedSlices.a2_none.civs.Turks!.scores);
    expect(directA2None.civs.Turks!.deltas).toEqual(pinnedSlices.a2_none.civs.Turks!.deltas);
  });
});

describe('Issue 1564: compare URL 编解码、NumWrappedText 与切片缓存隔离', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');
  });

  it('compare.ts ?age=&gold= 编解码与 NumWrappedText 14 类数字/单位包裹正确', () => {
    expect(resolveCompareQuery('?a=Turks&b=Byzantines&age=4&gold=full')).toMatchObject({ age: 4, gold: 'full', search: '?a=Turks&b=Byzantines', needsReplace: true });
    const slice = resolveCompareQuery('?a=Turks&b=Byzantines&age=3&gold=none&theater=land&extra=1');
    expect(slice.search).toBe('?a=Turks&b=Byzantines&age=3&gold=none&extra=1');
    expect(swapCompareCivilizations(slice.search)).toBe('?a=Byzantines&b=Turks&age=3&gold=none&extra=1');
    expect(selectCompareCivilization(slice.search, 'a', 'Persians')).toBe('?a=Persians&b=Byzantines&age=3&gold=none&extra=1');
    expect(selectCompareEvalSlice(slice.search, { age: 4 })).toBe('?a=Turks&b=Byzantines&gold=none&extra=1');
    expect(resolveCompareQuery('?a=Turks&b=Byzantines&age=99&gold=abc')).toMatchObject({ age: 4, gold: 'full', invalidEval: true });

    for (const s of ['30 金/分', '×1.33', '39.9 金/分', '100 金', '20 人口', '1 枚圣物', '0–10', '1–5 箭', '+20 黄金', '4 项']) {
      expect(renderToStaticMarkup(h(NumWrappedText, { text: `前缀 ${s} 后缀` })), s).toContain(`<span class="num nw">${s}</span>`);
    }
    expect(buildSliceSummary('188329', 4, 'none')).toContain('后期缺金（无贸易线）');
    expect(buildLandRubric('188329', '2026-10-28', { age: 3, goldState: 'full', theater: 'land' }).cards).toHaveLength(4);
  });

  it('独立切片懒加载定向清缓存不影响其他已缓存切片', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(pinnedSlices.a4_full)))
      .mockResolvedValueOnce(new Response(JSON.stringify(pinnedSlices.a4_none)))
      .mockResolvedValueOnce(new Response(JSON.stringify(pinnedSlices.a4_none)));
    vi.stubGlobal('fetch', fetchMock);
    const full = await loadCivEvaluation({ age: 4, goldState: 'full' }, false);
    const none = await loadCivEvaluation({ age: 4, goldState: 'none' }, false);
    expect([full.meta.slice.goldState, none.meta.slice.goldState]).toEqual(['full', 'none']);
    clearCivEvaluationSlice('a4_none');
    expect(await loadCivEvaluation({ age: 4, goldState: 'full' }, false)).toBe(full);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await loadCivEvaluation({ age: 4, goldState: 'none' }, false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
