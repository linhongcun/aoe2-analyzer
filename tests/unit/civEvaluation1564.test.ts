/**
 * Issue 1564: Fast, targeted unit test suite for 6-slice (age 2|3|4 x goldState full|none)
 * land evaluation, 4 free-gold UTs, non-trade gold profile, age-isolated UnitRankCache,
 * retry zero-eviction lazy loader, URL codec, extended NumWrappedText, and CompareEvidence UI.
 * Keeps every test case lightweight (<1s) by validating pinned 6 slices + targeted live engine calls.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { civByEn } from '../../src/data';
import { clearCivEvaluationSlice } from '../../src/data/civEvaluation';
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
  LAND_AXES,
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
import { CompareEvaluation } from '../../src/features/compare/components/CompareEvaluation';
import { CompareEvidence } from '../../src/features/compare/components/CompareEvidence';
import { NumWrappedText } from '../../src/shared/ui/widgets';
import { buildAllLandEvaluations, civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const pinnedSlices = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;

function nodeText(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : nodeText(child))).join('');
}

describe('Issue 1564: 6 切面守恒、时代门控与零金防污染', () => {
  it('6 份切片全部存在、56 国 0 NaN、1,176 组有金/缺金 deltas 精确对齐且恒在 [-10, 10]', () => {
    expect(LAND_SLICE_KEYS).toHaveLength(6);
    expect(landSliceFilename(4, 'full')).toBe('civ_evaluation.json');
    expect(landSliceFilename(3, 'none')).toBe('civ_evaluation_a3_none.json');
    expect(EVAL_AGE_ZH[2]).toBe('封建时代');
    expect(EVAL_AGE_SHORT_ZH[3]).toBe('城堡');
    expect(EVAL_GOLD_ZH.none).toBe('后期缺金（无贸易线）');
    expect(EVAL_GOLD_SHORT_ZH.none).toBe('后期缺金');
    expect(typeof buildAllLandEvaluations).toBe('function');

    for (const key of LAND_SLICE_KEYS) {
      const s = pinnedSlices[key];
      expect(Object.keys(s.civs), key).toHaveLength(56);
      for (const [civ, entry] of Object.entries(s.civs)) {
        for (let i = 0; i < 7; i++) expect(Number.isFinite(entry.scores[i]), `${key} ${civ} [${i}]`).toBe(true);
      }
    }

    for (const age of [4, 3, 2] as const) {
      const full = pinnedSlices[landSliceKey(age, 'full')];
      const none = pinnedSlices[landSliceKey(age, 'none')];
      for (const civ of Object.keys(full.civs)) {
        const f = full.civs[civ]!;
        const n = none.civs[civ]!;
        expect(n.deltas, `age=${age} ${civ}`).toHaveLength(7);
        for (let i = 0; i < 7; i++) {
          const d = n.deltas![i];
          if (d == null) continue;
          const expected = Math.round((n.scores[i]! - f.scores[i]!) * 10) / 10;
          expect(d >= -10 && d <= 10, `age=${age} ${civ} [${i}]`).toBe(true);
          expect(d, `age=${age} ${civ} [${i}] diff`).toBe(Object.is(expected, -0) ? 0 : expected);
        }
      }
    }

    // Issue 1628 invariants: 43 standard Feudal skirmisher civs <= 0; Imperial defense 38 non-BBT === 0, 18 BBT in [-0.9, -0.4]
    const skirmBonus = new Set(['Byzantines', 'Dravidians', 'Incas', 'Mapuche', 'Lithuanians']);
    const stdSkirms = Object.keys(pinnedSlices.a2_full.civs).filter((c) => pinnedSlices.a2_full.civs[c]!.axes.ranged.score === 4.4 && !skirmBonus.has(c));
    expect(stdSkirms).toHaveLength(43);
    for (const civ of stdSkirms) expect(pinnedSlices.a2_none.civs[civ]!.deltas![1], `a2_none ranged ${civ}`).toBeLessThanOrEqual(0);

    const bbtCivs = new Set(ctx.core.buildingById[236]!.civs);
    const a4DefEntries = Object.entries(pinnedSlices.a4_none.civs);
    expect(a4DefEntries.filter(([civ, e]) => !bbtCivs.has(civ) && e.deltas![5] === 0)).toHaveLength(38);
    expect(a4DefEntries.filter(([civ, e]) => bbtCivs.has(civ) && e.deltas![5]! >= -0.9 && e.deltas![5]! <= -0.4)).toHaveLength(18);
  });

  it('零黄金池 0 泄漏 1260/83/13/545/1786-1788，精确 4 项免金 UT 且缺金 gaps 不报耗金兵种', () => {
    const forbidden = new Set([1260, 83, 13, 545, 1786, 1787, 1788]);
    const seenUt = new Set<number>();
    for (const age of [4, 3, 2] as const) {
      const none = pinnedSlices[landSliceKey(age, 'none')];
      for (const [civ, entry] of Object.entries(none.civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const) {
          for (const line of entry.axes[ax].lines) {
            expect(forbidden.has(line.id), `leak age=${age} ${civ} ${ax} #${line.id}`).toBe(false);
          }
          for (const ft of entry.axes[ax].freeGoldTechs ?? []) seenUt.add(ft.techId);
        }
        for (const ax of ['cavalry', 'ranged', 'infantry'] as const) {
          const gapText = entry.axes[ax].gaps.join(' ');
          expect(gapText, `${civ} ${ax}`).not.toMatch(/游侠|劲弩手|冠军剑士|手推炮|重型投石车|重型冲车/);
        }
      }
    }
    expect([...seenUt].sort((a, b) => a - b)).toEqual([488, 514, 625, 785]);
    expect(FREE_GOLD_CONVERSION_TECHS.map((t) => t.techId)).toEqual([488, 514, 625, 785]);

    // 验证 4 项免金 UT 动态前置与波希米亚 11 项顺序说明
    expect(pinnedSlices.a3_none.civs.Persians!.axes.ranged.freeGoldTechs?.[0]?.researchCost).toBe('400 食物 / 300 黄金');
    expect(pinnedSlices.a3_none.civs.Magyars!.axes.cavalry.freeGoldTechs?.[0]?.researchCost).toBe('200 食物 / 300 黄金');
    expect(pinnedSlices.a4_none.civs.Malay!.axes.infantry.freeGoldTechs?.[0]?.researchCost).toBe('850 食物 / 500 黄金');
    const bohMonk = pinnedSlices.a4_none.civs.Bohemians!.axes.monk;
    expect(bohMonk.status).toBe('ok');
    expect(bohMonk.score).toBe(8.8);
    expect(bohMonk.freeGoldTechs?.[0]?.orderNote).toContain('11 项科技');
    expect(buildFreeGoldTechPrereqs(ctx, 'Bohemians', 4, 'monk', civStatus(ctx.trees, 'Bohemians'))).toHaveLength(1);
  });

  it('时代边界修复：土耳其城堡无 377 误报、波希米亚城堡早化学、西西里封建 1660/1665、库曼封建 1258 与防御无城堡崩溃', () => {
    // 土耳其城堡攻城不报缺攻城技师；城堡防御缺口译名与 techs.json 一致（石工术）
    expect(pinnedSlices.a3_full.civs.Turks!.axes.siege.gaps).toEqual([]);
    expect(pinnedSlices.a3_full.civs.Aztecs!.axes.defense.gaps).toContain('缺石工术');
    expect(pinnedSlices.a3_full.civs.Byzantines!.axes.defense.gaps).toContain('缺石工术');
    expect(pinnedSlices.a3_full.civs.Tupi!.axes.defense.gaps).toContain('缺石工术');
    // 女真城堡提前 377
    expect(pinnedSlices.a3_full.civs.Jurchens!.axes.siege.bonuses.join(' ')).toContain('攻城技师');
    // 波希米亚城堡提前化学 47（远程 9.4 + 防御 8.2，女真强化堡垒入模后城堡防御分位微调）
    expect(pinnedSlices.a3_full.civs.Bohemians!.axes.ranged.score).toBe(9.4);
    expect(pinnedSlices.a3_full.civs.Bohemians!.axes.defense.score).toBe(8.2);
    // 库曼封建攻城 7.1，其余 55 国 locked
    expect(pinnedSlices.a2_full.civs.Cumans!.axes.siege.status).toBe('ok');
    expect(pinnedSlices.a2_full.civs.Cumans!.axes.siege.score).toBe(7.1);
    expect(pinnedSlices.a2_full.civs.Turks!.axes.siege.status).toBe('locked');
    expect(pinnedSlices.a2_none.civs.Cumans!.axes.siege.status).toBe('no-free-unit');
    expect(pinnedSlices.a2_none.civs.Turks!.axes.siege.status).toBe('locked');
    // 西西里封建城楼 1665 + 萨金特 1660，保/亚/格封建不加城堡独建分
    expect(effectiveBuildingAge(ctx.core.buildingById[1665]!, 'Sicilians', ctx.trees)).toBe(2);
    expect(effectiveBuildingAge(ctx.core.buildingById[1251]!, 'Bulgarians', ctx.trees)).toBe(3);
    expect(effectiveBuildingAge(ctx.core.buildingById[1806]!, 'Armenians', ctx.trees)).toBe(3);
    expect(pinnedSlices.a2_full.civs.Sicilians!.axes.infantry.lines.some((l) => l.id === 1660)).toBe(true);
    expect(pinnedSlices.a2_full.civs.Sicilians!.axes.defense.score).toBe(8.7);
    expect(pinnedSlices.a2_full.civs.Armenians!.axes.defense.score).toBe(6.1);
    // 无石墙文明封建防御仍至少 2 行（含城镇中心）
    expect(pinnedSlices.a2_full.civs.Cumans!.axes.defense.lines.some((l) => l.id === 109)).toBe(true);
    // 城堡僧侣动态分母 /6
    expect(pinnedSlices.a3_full.civs.Turks!.axes.monk.lines[0]?.summary).toContain('/6 差异化科技');
    expect(militaryEmptyReason('siege', 2, 'locked')).toContain('封建时代未解锁攻城武器厂');
    expect(typeof buildMilitaryGaps).toBe('function');
    expect(typeof buildMilitaryBonusesAndUnmodeled).toBe('function');
    expect(typeof formatUnitLine).toBe('function');
  });

  it('经济轴修复与 P0-3/P0-2/P2-2：勃艮第 gatherTotal、马里 +10%、非贸易金流数据门控与 P2-4 文案', () => {
    expect(pinnedSlices.a2_full.civs.Burgundians!.axes.economy.gatherTotal).toBe(10);
    expect(pinnedSlices.a3_full.civs.Burgundians!.axes.economy.gatherTotal).toBe(11);
    expect(pinnedSlices.a4_full.civs.Burgundians!.axes.economy.gatherTotal).toBe(11);
    expect(pinnedSlices.a2_full.civs.Khitans!.axes.economy.gatherTotal).toBe(4);
    expect(pinnedSlices.a3_full.civs.Khitans!.axes.economy.gatherTotal).toBe(8);
    expect(pinnedSlices.a4_full.civs.Khitans!.axes.economy.gatherTotal).toBe(9);
    // P0-3 马里真实 +10% 村民存放黄金，无 +15% 记忆错误
    expect(pinnedSlices.a4_full.civs.Malians!.axes.economy.factors.join(' ')).toContain('村民存放黄金额外 +10%');
    expect(pinnedSlices.a4_full.civs.Malians!.axes.economy.unmodeled.join(' ')).not.toContain('+15%');
    // P0-2 勃艮第 754 城堡生效、封建不生效
    expect(pinnedSlices.a2_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold).not.toContain('葡萄园');
    expect(pinnedSlices.a3_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold).toContain('勃艮第葡萄园');
    expect(pinnedSlices.a4_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold).toContain('勃艮第葡萄园');
    // P2-2 马普切封建不显示骑兵产金、城堡生效；丹麦 25% 返还
    expect(pinnedSlices.a2_none.civs.Mapuche!.axes.economy.nonTradeGold?.passiveGold).not.toContain('骑乘单位');
    expect(pinnedSlices.a3_none.civs.Mapuche!.axes.economy.nonTradeGold?.passiveGold).toContain('骑乘单位击杀敌军产出 +3 黄金');
    expect(pinnedSlices.a4_none.civs.Danes!.axes.economy.nonTradeGold?.passiveGold).toContain('摧毁敌方建筑返还其 25% 造价资源');
    // 市场/圣物/战斗产金直调验证
    const sar = buildNonTradeGoldProfile(ctx, 'Saracens', 4, []);
    expect(sar.marketFee).toContain('5%');
    const hinCastle = buildNonTradeGoldProfile(ctx, 'Hindustanis', 3, []);
    expect(hinCastle.marketFee).toContain('10%');
    expect(hinCastle.relicIncome).toContain('×1.10');
    const tatars = buildNonTradeGoldProfile(ctx, 'Tatars', 4, []);
    expect(tatars.combatGold).toContain('怯薛骑兵');
    // P2-4 强化教堂文案 & 血统次支线文案
    expect(pinnedSlices.a4_full.civs.Armenians!.axes.monk.unmodeled.join(' ')).toContain('强化教堂：可驻扎村民/僧侣并射箭防守且不可被招降');
    expect(pinnedSlices.a4_full.civs.Franks!.axes.cavalry.gaps.join(' ')).toContain('轻型骑兵缺血统（未达常规满科技血统线）');
  });

  it('unitRankCache 跨时代按 age:id 隔离，且 evaluateCivs 单切片直调 goldState=none 自动补算满 56 国参考', () => {
    expect(unitRankCacheKey(2, 448)).toBe('2:448');
    expect(unitRankCacheKey(4, 448)).toBe('4:448');
    const sharedCache: UnitRankCache = new Map();
    const m2 = evaluateMonkAxis(ctx, simCtx, 2, sharedCache, 'full');
    const m3 = evaluateMonkAxis(ctx, simCtx, 3, sharedCache, 'full');
    const m4 = evaluateMonkAxis(ctx, simCtx, 4, sharedCache, 'full');
    expect(m2.Turks!.status).toBe('locked');
    expect(m3.Turks!.score).toBe(pinnedSlices.a3_full.civs.Turks!.axes.monk.score);
    expect(m4.Turks!.score).toBe(pinnedSlices.a4_full.civs.Turks!.axes.monk.score);
    expect(sharedCache.has('3:125')).toBe(true);
    expect(sharedCache.has('4:125')).toBe(true);

    // 防御与经济分时代直接可调
    expect(evaluateDefenseAxis(ctx, simCtx, 2, 'full').Sicilians!.score).toBe(8.7);
    expect(evaluateEconomyAxis(ctx, 2, 'none').Vikings!.score).toBe(6.2);

    // evaluateCivs 未传 fullRef 直调 a2_none（封建单切片轻量且验证自动 fullRef 逻辑）
    const directA2None = evaluateCivs(ctx, { age: 2, goldState: 'none', theater: 'land' }, { civList: ['Turks', 'Cumans'] });
    expect(directA2None.civs.Turks!.scores).toEqual(pinnedSlices.a2_none.civs.Turks!.scores);
    expect(directA2None.civs.Turks!.deltas).toEqual(pinnedSlices.a2_none.civs.Turks!.deltas);
    expect(directA2None.civs.Cumans!.axes.siege.status).toBe('no-free-unit');
    expect(typeof evaluateMilitaryAxes).toBe('function');
  });
});

describe('Issue 1564: URL 编解码、NumWrappedText 扩展、懒加载零污染重试与 UI 证据', () => {
  let view: ReactTestRenderer | undefined;
  afterEach(() => {
    if (view) act(() => view!.unmount());
    view = undefined;
    vi.unstubAllGlobals();
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');
  });

  it('compare.ts 完整支持 ?age=&gold= 编解码、默认省略、非法评估参数仅回退切片且预留 theater', () => {
    const def = resolveCompareQuery('?a=Turks&b=Byzantines&age=4&gold=full');
    expect(def).toMatchObject({ a: 'Turks', b: 'Byzantines', age: 4, gold: 'full', invalid: false, invalidEval: false, needsReplace: true });
    expect(def.search).toBe('?a=Turks&b=Byzantines');

    const slice = resolveCompareQuery('?a=Turks&b=Byzantines&age=3&gold=none&theater=land&extra=1');
    expect(slice).toMatchObject({
      a: 'Turks',
      b: 'Byzantines',
      theater: 'land',
      age: 3,
      gold: 'none',
      invalidEval: false,
      invalidTheater: false,
      needsReplace: true,
    });
    expect(slice.search).toBe('?a=Turks&b=Byzantines&age=3&gold=none&extra=1');
    expect(swapCompareCivilizations(slice.search)).toBe('?a=Byzantines&b=Turks&age=3&gold=none&extra=1');
    expect(selectCompareCivilization(slice.search, 'a', 'Persians')).toBe('?a=Persians&b=Byzantines&age=3&gold=none&extra=1');
    expect(selectCompareEvalSlice(slice.search, { age: 4 })).toBe('?a=Turks&b=Byzantines&gold=none&extra=1');
    expect(selectCompareEvalSlice(slice.search, { age: 3, gold: 'none' })).toBeNull();

    const badEval = resolveCompareQuery('?a=Turks&b=Byzantines&age=99&gold=abc');
    expect(badEval).toMatchObject({ a: 'Turks', b: 'Byzantines', age: 4, gold: 'full', invalid: false, invalidEval: true });
    expect(badEval.search).toBe('?a=Turks&b=Byzantines');
  });

  it('NumWrappedText 扩展正则完整包裹 14 类新增数字/单位且 CompareEvidence 动态分母无硬编码', () => {
    const samples = [
      '30 金/分',
      '20 食/分',
      '×1.33',
      '39.9 金/分',
      '×1.10',
      '33 金/分',
      '×0.5',
      '100 金',
      '20 人口',
      '1 枚圣物',
      '0–10',
      '1–5 箭',
      '+20 黄金',
      '4 项',
    ];
    for (const s of samples) {
      const html = renderToStaticMarkup(h(NumWrappedText, { text: `前缀 ${s} 后缀` }));
      expect(html, s).toContain(`<span class="num nw">${s}</span>`);
    }
    expect(buildSliceSummary('188329', 4, 'none')).toContain('后期缺金（无贸易线）');
    expect(buildLandRubric('188329', '2026-10-28', { age: 3, goldState: 'full', theater: 'land' }).cards).toHaveLength(4);

    // CompareEvidence 城堡僧侣动态 /6 与 6 项完整
    const monkAxis = LAND_AXES.find((a) => a.key === 'monk')!;
    const a = civByEn('Aztecs')!;
    const b = civByEn('Turks')!;
    const monkProps = {
      panelId: 'ev-monk',
      axis: monkAxis,
      axisIndex: 4,
      goldState: 'full' as const,
      a,
      b,
      entryA: pinnedSlices.a3_full.civs.Aztecs!,
      entryB: pinnedSlices.a3_full.civs.Turks!,
    };
    const html = renderToStaticMarkup(h('table', null, h('tbody', null, h(CompareEvidence, monkProps))));
    expect(html).toContain('6/6');
    expect(html).toContain('<span class="num nw">6</span> 项差异化修道院科技完整');
  });

  it('useCivEvaluation 定向重试当前失败切片后，切回其他已缓存切片零驱逐、零重复请求', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => pinnedSlices.a4_full })
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => pinnedSlices.a4_none });
    vi.stubGlobal('fetch', fetchMock);
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');

    const a = civByEn('Turks')!;
    const b = civByEn('Byzantines')!;

    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full' })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 切至 a4_none 触发失败
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none', onSliceChange: () => {} })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findByProps({ 'data-testid': 'compare-eval-error' })).toBeDefined();
    expect(nodeText(view!.root.findByProps({ 'data-testid': 'compare-eval-error' }))).toContain('返回默认视图（帝王 · 黄金充足）');

    // 点击重试恢复 a4_none
    const retryBtn = view!.root.findAllByType('button').find((n) => nodeText(n).includes('重新加载当前切片'))!;
    await act(async () => {
      retryBtn.props.onClick();
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);

    // 切回已缓存的 a4_full：零重复 fetch（证明重试未污染其他切片缓存）
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full' })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('场景 A：a4_none 在途切去已缓存 a4_full，后台 200 完成后切回 a4_none 立即展示数据而非卡死骨架', async () => {
    let resolveNone!: (v: unknown) => void;
    const noneDeferred = new Promise((resolve) => {
      resolveNone = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => pinnedSlices.a4_full })
      .mockImplementationOnce(() => noneDeferred);
    vi.stubGlobal('fetch', fetchMock);
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');

    const a = civByEn('Turks')!;
    const b = civByEn('Byzantines')!;

    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full' })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 切至 a4_none 进入在途加载骨架
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none' })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findByProps({ 'data-testid': 'compare-eval-loading' })).toBeDefined();

    // 在途切回已缓存 a4_full
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full' })));
    });
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-loading' })).toHaveLength(0);

    // a4_none 请求在后台 200 resolve 写入 resolved 缓存
    await act(async () => {
      resolveNone({ ok: true, json: async () => pinnedSlices.a4_none });
      await Promise.resolve();
    });

    // 切回 a4_none：直接命中 resolved 展示真实评估表，既不卡死骨架也不重复请求
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none' })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-loading' })).toHaveLength(0);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);
    expect(view!.root.findByProps({ id: 'ctab' })).toBeDefined();
  });

  it('场景 B：a4_none 失败切默认视图后切回重拉展示骨架（不闪旧错），后台 200 完成后切回立即展示数据', async () => {
    let resolveRefetch!: (v: unknown) => void;
    const refetchDeferred = new Promise((resolve) => {
      resolveRefetch = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => pinnedSlices.a4_full })
      .mockResolvedValueOnce({ ok: false })
      .mockImplementationOnce(() => refetchDeferred);
    vi.stubGlobal('fetch', fetchMock);
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');

    const a = civByEn('Turks')!;
    const b = civByEn('Byzantines')!;

    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full' })));
    });

    // a4_none 首次失败进入错误态
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none', onSliceChange: () => {} })));
    });
    expect(view!.root.findByProps({ 'data-testid': 'compare-eval-error' })).toBeDefined();

    // 切回已缓存 a4_full（模拟点击「返回默认视图」）
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full', onSliceChange: () => {} })));
    });
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);

    // 再次切到 a4_none 发起第 2 次请求：拉取中必须显示加载骨架，绝不闪回旧错误卡
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none', onSliceChange: () => {} })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(view!.root.findByProps({ 'data-testid': 'compare-eval-loading' })).toBeDefined();
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);

    // 拉取在途再切走至 a4_full，待后台 200 resolve 后切回 a4_none 立即展示数据
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full', onSliceChange: () => {} })));
    });
    await act(async () => {
      resolveRefetch({ ok: true, json: async () => pinnedSlices.a4_none });
      await Promise.resolve();
    });
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none', onSliceChange: () => {} })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-loading' })).toHaveLength(0);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);
    expect(view!.root.findByProps({ id: 'ctab' })).toBeDefined();
  });

  it('带 initialData（a4_full）时重试 a4_none 再切回 a4_full 仍短路复用 initialData 零额外请求', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => pinnedSlices.a4_none });
    vi.stubGlobal('fetch', fetchMock);
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');

    const a = civByEn('Turks')!;
    const b = civByEn('Byzantines')!;

    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full', initialData: pinnedSlices.a4_full })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(0);

    // 切到 a4_none 失败后点击重试恢复
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'none', initialData: pinnedSlices.a4_full })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const retryBtn = view!.root.findAllByType('button').find((n) => nodeText(n).includes('重新加载当前切片'))!;
    await act(async () => {
      retryBtn.props.onClick();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findByProps({ id: 'ctab' })).toBeDefined();

    // 切回 a4_full：initialData 仍短路命中，不额外触发 fetch
    await act(async () => {
      view!.update(h(MemoryRouter, null, h(CompareEvaluation, { a, b, age: 4, goldState: 'full', initialData: pinnedSlices.a4_full })));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findByProps({ id: 'ctab' })).toBeDefined();
  });
});
