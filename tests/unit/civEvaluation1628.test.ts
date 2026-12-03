/**
 * Issue 1628: Unit tests covering all 5 calibration topics and 6 acceptance criteria for #/compare
 * Land 7-axis objective evaluation, tri-state formatEvalDelta, split cav_camel / cav_lancer branches,
 * defense non-BBT base + scCastle smoothing, economy anti-compression + no-gold resilience,
 * and non-trade gold wording / precision (Spanish one-time cap via real activeEcoRows & Aztecs 39.9).
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civByEn } from '../../src/data';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { auditMilitaryUnitPool, topLandAxes } from '../../src/domain/civEvaluation';
import { isGsEcoRow } from '../../src/domain/civEvaluationEco';
import { buildLandRubric, buildSliceSummary, formatEvalDelta } from '../../src/domain/civEvaluationMeta';
import { ALL_MIL_BRANCHES, computeEffectiveMissing } from '../../src/domain/civEvaluationMilitary';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import { ALL_LAND_SLICES, LAND_AXES, landSliceKey, type CivEvaluationData, type LandEvalSliceKey } from '../../src/domain/civEvaluationTypes';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { CompareEvaluationBoard } from '../../src/features/compare/components/CompareEvaluation';
import { CompareEvidence } from '../../src/features/compare/components/CompareEvidence';
import { civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const pinned = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;

function max2PtDensity(values: readonly number[]): number {
  let maxCount = 0;
  for (let lo = 0; lo <= 80; lo++) {
    const a = lo / 10;
    const b = (lo + 20) / 10;
    const count = values.filter((v) => v >= a - 1e-9 && v <= b + 1e-9).length;
    if (count > maxCount) maxCount = count;
  }
  return maxCount / values.length;
}

describe('Issue 1628: formatEvalDelta 三态归整与 UI 双胶囊/文案契约', () => {
  it('formatEvalDelta 精确处理正负零与浮点边界（含 -0、-0.04、+0.04、+0.06）并使用 U+2212 减号', () => {
    expect(formatEvalDelta(3.1)).toEqual({ kind: 'pos', text: '+3.1', ariaLabel: '较同年代黄金充足态变化 +3.1' });
    expect(formatEvalDelta(-0.1)).toEqual({ kind: 'neg', text: '−0.1', ariaLabel: '较同年代黄金充足态变化 −0.1' });
    expect(formatEvalDelta(0)).toEqual({ kind: 'zero', text: '0.0', ariaLabel: '较同年代黄金充足态持平 0.0' });
    expect(formatEvalDelta(-0)).toEqual({ kind: 'zero', text: '0.0', ariaLabel: '较同年代黄金充足态持平 0.0' });
    expect(formatEvalDelta(-0.04)).toEqual({ kind: 'zero', text: '0.0', ariaLabel: '较同年代黄金充足态持平 0.0' });
    expect(formatEvalDelta(0.04)).toEqual({ kind: 'zero', text: '0.0', ariaLabel: '较同年代黄金充足态持平 0.0' });
    expect(formatEvalDelta(0.06)).toEqual({ kind: 'pos', text: '+0.1', ariaLabel: '较同年代黄金充足态变化 +0.1' });
  });

  it('缺金切片摘要、Rubric 卡 3/4 与独立双胶囊/绿标金流盒 SSR 渲染完全对齐 UX 规格', () => {
    const summaryNone = buildSliceSummary('188329', 4, 'none');
    expect(summaryNone).toContain('分值与变化反映无金生态下的相对强弱');
    expect(summaryNone).toContain('市场税率与非贸易持续金流按定性档位计入缺金经济分并在经济明细单列');
    expect(buildSliceSummary('188329', 4, 'full')).toContain('0–10 模型指数不是胜率或精确战力');

    const rubric = buildLandRubric('188329', '2026-10-28', { age: 4, goldState: 'none', theater: 'land' });
    expect(rubric.cards.map((c) => c.title)).toEqual([
      '1. 数据来源与非胜率声明',
      '2. 陆海解耦与 3 档时代门控',
      '3. 军事聚合与后期缺金口径',
      '4. 空轴标注与非贸易金流边界',
    ]);
    expect(rubric.cards[2]!.body).toContain('表格与证据卡以 + / − / 0.0 标出较同年代黄金充足态的相对变化');
    expect(rubric.cards[3]!.body).toContain('西班牙研究科技产金为一次性上限，不按无限持续金流加分');

    const boardHtml = renderToStaticMarkup(
      h(
        StaticRouter,
        { location: '/compare' },
        h(CompareEvaluationBoard, {
          a: civByEn('Persians')!,
          b: civByEn('Malay')!,
          data: pinned.a4_none,
          expanded: { ranged: true, economy: true },
        }),
      ),
    );
    expect(boardHtml).toContain('compare-delta num nw is-pos');
    expect(boardHtml).toContain('ev-card-score-group');
    expect(boardHtml).toContain('ev-card-delta num nw is-pos');
    expect(boardHtml).toContain('ev-nontrade-pill');
    expect(boardHtml).toContain('已按定性档位计入缺金经济分');
    expect(boardHtml).toContain('括号内为较同年代黄金充足态变化（+ 抬升 / − 回落 / 0.0 持平）');

    const ecoAxis = LAND_AXES.find((a) => a.key === 'economy')!;
    const evHtml = renderToStaticMarkup(
      h(
        'table',
        null,
        h(
          'tbody',
          null,
          h(CompareEvidence, {
            panelId: 'ev-eco-1628',
            axis: ecoAxis,
            axisIndex: 6,
            goldState: 'none',
            a: civByEn('Portuguese')!,
            b: civByEn('Spanish')!,
            entryA: pinned.a4_none.civs.Portuguese!,
            entryB: pinned.a4_none.civs.Spanish!,
          }),
        ),
      ),
    );
    expect(evHtml).toContain('非贸易持续金流与市场韧性');
    expect(evHtml).toContain('以下 <span class="num nw">4 项</span>已按当前时代可用性折算为缺金经济定性档位，不推算精确每分钟产金量。');
  });
});

describe('Issue 1628: 5 项评估模型校准与 6 条验收标准', () => {
  it('议题 1：缺金军事解封 — 波斯免金弩、马来免金双手剑、南美投石手全部正抬升且 43 标准封建掷矛国无假正值', () => {
    const a4None = pinned.a4_none.civs;
    const persiansRng = a4None.Persians!.axes.ranged.score;
    expect(persiansRng).toBeGreaterThanOrEqual(6.0);
    expect(a4None.Persians!.deltas![1]!).toBeGreaterThan(0);
    for (const stdSkirmCiv of ['Britons', 'Dravidians', 'Koreans', 'Vietnamese']) {
      expect(persiansRng, `Persians > ${stdSkirmCiv}`).toBeGreaterThan(a4None[stdSkirmCiv]!.axes.ranged.score);
    }

    const infRanked = Object.entries(a4None)
      .map(([civ, e]) => ({ civ, score: e.axes.infantry.score }))
      .sort((a, b) => b.score - a.score);
    const malayRank = infRanked.findIndex((x) => x.civ === 'Malay') + 1;
    expect(malayRank).toBeLessThanOrEqual(3);
    expect(a4None.Malay!.deltas![2]!).toBeGreaterThan(0);
    for (const rival of ['Goths', 'Japanese', 'Burmese']) {
      expect(a4None.Malay!.axes.infantry.score, `Malay > ${rival}`).toBeGreaterThan(a4None[rival]!.axes.infantry.score);
    }

    for (const southAm of ['Incas', 'Mapuche', 'Muisca', 'Tupi']) {
      expect(pinned.a3_none.civs[southAm]!.axes.ranged.score, `a3 ${southAm}`).toBeGreaterThan(pinned.a3_full.civs[southAm]!.axes.ranged.score);
      expect(pinned.a4_none.civs[southAm]!.axes.ranged.score, `a4 ${southAm}`).toBeGreaterThan(pinned.a4_full.civs[southAm]!.axes.ranged.score);
    }

    const a2PosRanged = Object.entries(pinned.a2_none.civs)
      .filter(([, e]) => (e.deltas![1] ?? 0) > 0)
      .map(([civ]) => civ)
      .sort();
    expect(a2PosRanged).toEqual(['Byzantines', 'Dravidians', 'Incas', 'Lithuanians', 'Mapuche']);
  });

  it('议题 2：骑兵分支拆分（cav_camel / cav_lancer）、Blast Furnace 面板补偿与非骑士文明排位校准', () => {
    const cavBranchIds = ALL_MIL_BRANCHES.cavalry.map((b) => b.id);
    expect(cavBranchIds).toEqual(['cav_light', 'cav_heavy', 'cav_camel', 'cav_lancer', 'cav_unique']);
    const audit = auditMilitaryUnitPool(CORE);
    expect(audit.assignedCount).toBe(197);
    expect(audit.duplicates).toEqual([]);
    expect(audit.unassigned).toEqual([]);

    // 契丹精锐草原枪兵 Blast Furnace 75 面板补偿（仅缺血统，计 1 项而非 2 项）
    const simCtx = makeSimContext(CORE.techs, ctx.trees);
    const lancerRank = buildUnitCivRank(simCtx, CORE.unitById[1372]!, 4);
    const khitansRow = lancerRank.rows.find((r) => r.civ === 'Khitans')!;
    expect(computeEffectiveMissing(lancerRank, khitansRow)).toEqual({ count: 1, bloodlinesCompensated: false });

    for (const sliceKey of ['a3_full', 'a4_full'] as const) {
      const civs = pinned[sliceKey].civs;
      const weakMax = Math.max(civs.Vikings!.axes.cavalry.score, civs.Koreans!.axes.cavalry.score);
      for (const nonKnight of ['Khitans', 'Hindustanis', 'Gurjaras', 'Mongols']) {
        expect(civs[nonKnight]!.axes.cavalry.score - weakMax, `${sliceKey} ${nonKnight}`).toBeGreaterThanOrEqual(1.0);
      }
      const nonZeroCav = Object.values(civs)
        .map((e) => e.axes.cavalry.score)
        .filter((s) => s > 0);
      expect(max2PtDensity(nonZeroCav), `${sliceKey} cav density`).toBeLessThan(0.8);
    }

    expect(pinned.a3_full.civs.Khitans!.axes.cavalry.lines.some((l) => l.id === 1370)).toBe(true);
    expect(pinned.a4_full.civs.Khitans!.axes.cavalry.lines.some((l) => l.id === 1372)).toBe(true);
    expect(pinned.a4_full.civs.Franks!.axes.cavalry.score).toBeGreaterThanOrEqual(8.5);
    expect(pinned.a4_full.civs.Persians!.axes.cavalry.score).toBeGreaterThanOrEqual(9.0);
  });

  it('议题 3：缺金防御非炮塔满权基座对齐与 scCastle 平滑，保护土耳其头牌轴与城堡/封建锚点', () => {
    const a4Full = pinned.a4_full.civs;
    const a4None = pinned.a4_none.civs;
    expect(a4None.Byzantines!.axes.defense.score).toBeGreaterThanOrEqual(a4None.Georgians!.axes.defense.score);
    expect(a4None.Chinese!.axes.defense.score).toBeGreaterThan(a4None.Gurjaras!.axes.defense.score);
    expect(a4None.Koreans!.axes.defense.score).toBeGreaterThan(a4None.Gurjaras!.axes.defense.score);
    expect(a4Full.Sicilians!.axes.defense.score).toBeGreaterThanOrEqual(6.0);
    expect(topLandAxes(a4Full.Turks!)[0]?.key).toBe('ranged');
    expect(max2PtDensity(Object.values(a4Full).map((e) => e.axes.defense.score))).toBeLessThan(0.8);
    expect(max2PtDensity(Object.values(pinned.a3_full.civs).map((e) => e.axes.defense.score))).toBeLessThan(0.8);
  });

  it('议题 4：经济轴去 506 三重叠加、马来 F5 隔离养鱼场、漏计补齐与缺金经济韧性（排除西班牙一次性产金）', () => {
    const a4Full = pinned.a4_full.civs;
    const a4None = pinned.a4_none.civs;
    const ecoRanked = Object.values(a4Full)
      .map((e) => e.axes.economy.score)
      .sort((a, b) => b - a);
    expect(ecoRanked[0]! - ecoRanked[1]!).toBeLessThanOrEqual(0.8);
    expect(max2PtDensity(ecoRanked)).toBeLessThan(0.8);

    expect(a4Full.Gurjaras!.axes.economy.score).toBeGreaterThan(a4Full.Magyars!.axes.economy.score);
    expect(a4Full.Malay!.axes.economy.factors.join(' ')).not.toContain('养鱼场');
    expect(a4Full.Britons!.axes.economy.factors.join(' ')).toContain('牧羊采集速率 +25%');
    expect(a4Full.Lithuanians!.axes.economy.factors.join(' ')).toContain('每座城镇中心额外提供食物');
    expect(a4Full.Saxons!.axes.economy.factors.join(' ')).toContain('经济建筑建成返还食物/石头');
    expect(a4Full.Wu!.axes.economy.factors.join(' ')).toContain('军事建筑/码头建成返还食物');
    expect(a4Full.Georgians!.axes.economy.factors.join(' ')).toContain('强化教堂周围村民采集效率光环');
    expect(a4Full.Georgians!.axes.economy.unmodeled.join(' ')).toContain('强化教堂范围采集光环');

    // 缺金经济韧性分层：持续金流/低税率显著优于 30% 无行会组，西班牙与常规 15% 行会组完全同档
    const noGuildDelta = a4None.Magyars!.deltas![6]!;
    for (const resilientCiv of ['Portuguese', 'Burgundians', 'Vietnamese', 'Saracens']) {
      expect(a4None[resilientCiv]!.deltas![6]!, resilientCiv).toBeGreaterThan(noGuildDelta + 0.4);
    }
    expect(a4None.Poles!.axes.economy.score).toBe(5.5);
    expect(a4None.Poles!.axes.economy.score).toBeGreaterThan(a4None.Magyars!.axes.economy.score);
    expect(a4None.Poles!.axes.economy.nonTradeGold?.passiveGold).toContain('有限金流（依赖地图残存石矿');
    expect(a4None.Spanish!.deltas![6]).toBe(-3.0);
    expect(a4None.Britons!.deltas![6]).toBe(-1.3);
    expect(a4None.Spanish!.axes.economy.factors.join(' ')).not.toContain('研究科技返还一次性黄金');
    expect(a4None.Spanish!.axes.economy.nonTradeGold?.passiveGold).toContain('一次性上限');
  });

  it('议题 5：非贸易金流西班牙一次性上限（直调需传真实 activeEcoRows）与阿兹特克 39.9 / 印度斯坦 33 精度', () => {
    const spanishRows = (ECO.civEco.Spanish ?? []).filter((r) => !isGsEcoRow(r) && r.source !== 'team' && r.age <= 4);
    const spDirect = buildNonTradeGoldProfile(ctx, 'Spanish', 4, spanishRows);
    expect(spDirect.passiveGold).toContain('一次性上限（受可研科技总数封顶、升时代不计，非无限持续金流）');
    expect(spDirect.passiveGold).toContain('不按无限持续金流计入缺金经济分');

    for (const key of ['a2_none', 'a3_none', 'a4_none'] as const) {
      expect(pinned[key].civs.Spanish!.axes.economy.nonTradeGold?.passiveGold, key).toContain('一次性上限（受可研科技总数封顶、升时代不计，非无限持续金流）');
    }
    expect(pinned.a3_none.civs.Aztecs!.axes.economy.nonTradeGold?.relicIncome).toContain('39.9 金/分');
    expect(pinned.a4_none.civs.Aztecs!.axes.economy.nonTradeGold?.relicIncome).toContain('39.9 金/分');
    expect(pinned.a4_none.civs.Hindustanis!.axes.economy.nonTradeGold?.relicIncome).toContain('33 金/分');
    expect(pinned.a4_none.civs.Hindustanis!.axes.economy.nonTradeGold?.relicIncome).not.toContain('33.0 金/分');
    expect(pinned.a4_none.civs.Portuguese!.axes.economy.nonTradeGold?.passiveGold).toContain('已按定性档位计入缺金经济，不推算精确每分钟产金量');
    expect(pinned.a4_none.civs.Mapuche!.axes.economy.nonTradeGold?.passiveGold).toContain('已按事件型定性档位计入缺金经济，不推算精确每分钟产金量');
  });
});
