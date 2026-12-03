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
import { trainingUnitAge } from '../../src/domain/availabilityAge';
import { auditMilitaryUnitPool, topLandAxes } from '../../src/domain/civEvaluation';
import { isGsEcoRow } from '../../src/domain/civEvaluationEco';
import { buildLandRubric, buildSliceSummary, formatEvalDelta } from '../../src/domain/civEvaluationMeta';
import { ALL_MIL_BRANCHES, computeEffectiveMissing, computeUnitPower } from '../../src/domain/civEvaluationMilitary';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import {
  ALL_LAND_SLICES,
  LAND_AXES,
  landSliceKey,
  type CivEvaluationData,
  type EvalAge,
  type LandEvalSliceKey,
  type MilAxisKey,
} from '../../src/domain/civEvaluationTypes';
import { hasIgnoreArmor } from '../../src/domain/damageCore';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { CompareEvaluationBoard } from '../../src/features/compare/components/CompareEvaluation';
import { CompareEvidence } from '../../src/features/compare/components/CompareEvidence';
import { civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const pinned = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
) as Record<LandEvalSliceKey, CivEvaluationData>;

const evalSimCtx = makeSimContext(CORE.techs, ctx.trees);
const evalRankCache = new Map<string, ReturnType<typeof buildUnitCivRank>>();

function rankFor1802(unitId: number, age: EvalAge) {
  const unit = CORE.unitById[unitId];
  if (!unit) throw new Error(`missing unit ${unitId}`);
  const key = `${age}:${unitId}`;
  let rank = evalRankCache.get(key);
  if (!rank) {
    rank = buildUnitCivRank(evalSimCtx, unit, age);
    evalRankCache.set(key, rank);
  }
  return { unit, rank };
}

function unitPowerProbe1802(civEn: string, unitId: number, age: EvalAge, axis: MilAxisKey, omitTechIds: readonly number[] = []) {
  const { unit, rank } = rankFor1802(unitId, age);
  const row = rank.rows.find((r) => r.civ === civEn);
  if (!row) throw new Error(`missing row ${civEn}/${unitId}/a${age}`);
  const selected = new Set(row.selTechIds);
  for (const techId of omitTechIds) selected.delete(techId);
  const stats = simulate(evalSimCtx, unit, civEn, age, selected, new Set(), undefined, 0);
  return {
    row,
    stats,
    powerWithoutCa: computeUnitPower(axis, row, stats.bonus, stats.acc),
    powerWithCa: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca),
  };
}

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

describe('Issue 1802: 陆战三轴无视护甲数据驱动建模、时代门控与 unmodeled 清理', () => {
  it('固有破甲单位精确抬升至 rawDps 口径且反超同文明非破甲对照，四参旧签名保持原值', () => {
    const cases = [
      ['Armenians', 1802, 4, 'ranged', 8, 2, 4, 6.0616, 7.6992],
      ['Armenians', 1800, 3, 'ranged', 6, 2, 3, 4.5761, 6.0382],
      ['Lithuanians', 1234, 3, 'cavalry', 15, 1.9, 15 / 1.9, 15.7069, 16.8337],
      ['Lithuanians', 1236, 4, 'cavalry', 18, 1.9, 18 / 1.9, 19.7946, 20.9519],
    ] as const;
    for (const [civ, unitId, age, axis, atk, rof, dps, before, after] of cases) {
      const x = unitPowerProbe1802(civ, unitId, age, axis);
      expect(x.row.atk, `${civ}/${unitId} atk`).toBeCloseTo(atk, 6);
      expect(x.row.rof, `${civ}/${unitId} rof`).toBeCloseTo(rof, 6);
      expect(x.row.dps, `${civ}/${unitId} dps`).toBeCloseTo(dps, 6);
      expect(x.stats.ca, `${civ}/${unitId} ca`).toBe(1);
      expect(x.powerWithoutCa, `${civ}/${unitId} before`).toBeCloseTo(before, 4);
      expect(x.powerWithCa, `${civ}/${unitId} after`).toBeCloseTo(after, 4);
    }

    const eliteComposite = unitPowerProbe1802('Armenians', 1802, 4, 'ranged');
    const armenianArbalest = unitPowerProbe1802('Armenians', 492, 4, 'ranged');
    expect(armenianArbalest.stats.ca).toBe(16);
    expect(armenianArbalest.powerWithCa).toBeCloseTo(7.3614, 4);
    expect(eliteComposite.powerWithCa).toBeGreaterThan(armenianArbalest.powerWithCa);
  });

  it('乌兹钢生效单位精确抬升，去除科技或城堡时代门控外均精确零漂移', () => {
    const cases = [
      [546, 'cavalry', 11, 2, 5.5, 12.9939, 14.3314],
      [1132, 'cavalry', 16, 2, 8, 14.7849, 15.7709],
      [567, 'infantry', 18, 2, 9, 16.8119, 17.5814],
      [1737, 'infantry', 15, 2, 7.5, 13.5495, 14.3067],
      [359, 'infantry', 10, 3, 10 / 3, 11.4253, 12.4364],
    ] as const;
    for (const [unitId, axis, atk, rof, dps, before, after] of cases) {
      const x = unitPowerProbe1802('Dravidians', unitId, 4, axis);
      expect(x.row.atk, `${unitId} atk`).toBeCloseTo(atk, 6);
      expect(x.row.rof, `${unitId} rof`).toBeCloseTo(rof, 6);
      expect(x.row.dps, `${unitId} dps`).toBeCloseTo(dps, 6);
      expect(x.row.selTechIds, `${unitId} selects 832`).toContain(832);
      expect(x.stats.ca, `${unitId} ca`).toBe(1);
      expect(x.powerWithoutCa, `${unitId} before`).toBeCloseTo(before, 4);
      expect(x.powerWithCa, `${unitId} after`).toBeCloseTo(after, 4);
    }

    for (const [unitId, axis, before] of [
      [546, 'cavalry', 12.9939],
      [567, 'infantry', 16.8119],
      [359, 'infantry', 11.4253],
    ] as const) {
      const withoutUtz = unitPowerProbe1802('Dravidians', unitId, 4, axis, [832]);
      expect(withoutUtz.stats.ca, `${unitId} without 832 ca`).toBe(0);
      expect(withoutUtz.powerWithCa, `${unitId} without 832`).toBeCloseTo(before, 4);
      expect(withoutUtz.powerWithCa).toBe(withoutUtz.powerWithoutCa);
    }
    const castleLightCav = unitPowerProbe1802('Dravidians', 546, 3, 'cavalry');
    expect(castleLightCav.row.selTechIds).not.toContain(832);
    expect(castleLightCav.stats.ca).toBe(0);
    expect(castleLightCav.powerWithCa).toBeCloseTo(11.7345, 4);
    expect(castleLightCav.powerWithCa).toBe(castleLightCav.powerWithoutCa);
  });

  it('非破甲、偶数属性 63、攻城轴与零攻击合成行均不误伤', () => {
    for (const [civ, unitId, age, axis, before] of [
      ['Armenians', 492, 4, 'ranged', 7.3614],
      ['Britons', 492, 4, 'ranged', 8.3614],
      ['Franks', 569, 4, 'cavalry', 21.0369],
      ['Japanese', 567, 4, 'infantry', 18.754],
    ] as const) {
      const x = unitPowerProbe1802(civ, unitId, age, axis);
      expect(hasIgnoreArmor(x.stats.ca), `${civ}/${unitId}`).toBe(false);
      expect(x.powerWithCa).toBeCloseTo(before, 4);
      expect(x.powerWithCa).toBe(x.powerWithoutCa);
    }

    const crossbow = unitPowerProbe1802('Armenians', 492, 4, 'ranged');
    expect(hasIgnoreArmor(18)).toBe(false);
    expect(hasIgnoreArmor(26)).toBe(false);
    expect(computeUnitPower('ranged', crossbow.row, crossbow.stats.bonus, crossbow.stats.acc, 18)).toBe(crossbow.powerWithoutCa);
    expect(computeUnitPower('ranged', crossbow.row, crossbow.stats.bonus, crossbow.stats.acc, 26)).toBe(crossbow.powerWithoutCa);
    const zeroAttackRow = { ...crossbow.row, atk: 0 };
    expect(computeUnitPower('ranged', zeroAttackRow, crossbow.stats.bonus, crossbow.stats.acc, 1)).toBe(
      computeUnitPower('ranged', zeroAttackRow, crossbow.stats.bonus, crossbow.stats.acc),
    );

    for (const [civ, unitId, age, before] of [
      ['Jurchens', 1904, 3, 6.2987],
      ['Koreans', 1907, 4, 8.5757],
    ] as const) {
      const siege = unitPowerProbe1802(civ, unitId, age, 'siege');
      expect(siege.stats.ca).toBe(11);
      expect(hasIgnoreArmor(siege.stats.ca)).toBe(true);
      expect(siege.powerWithCa).toBeCloseTo(before, 4);
      expect(siege.powerWithCa).toBe(siege.powerWithoutCa);
    }
  });

  it('全目录扫描唯一自然命中集合严格等于固有 4 单位与帝王乌兹钢 13 单位，零遗漏、零误伤、零硬编码', () => {
    const hits: { axis: MilAxisKey; civ: string; unitId: number; age: EvalAge; diff: number }[] = [];
    const dravidianCastleDiffs: number[] = [];
    let scannedRows = 0;
    for (const axis of ['cavalry', 'ranged', 'infantry'] as const) {
      const unitIds = [...new Set(ALL_MIL_BRANCHES[axis].flatMap((branch) => branch.unitIds))];
      for (const unitId of unitIds) {
        const unit = CORE.unitById[unitId];
        if (!unit) continue;
        for (const age of [2, 3, 4] as const) {
          if (!unit.civs.some((civ) => trainingUnitAge(civ, unitId, unit.age) <= age)) continue;
          const { rank } = rankFor1802(unitId, age);
          for (const row of rank.rows) {
            if (trainingUnitAge(row.civ, unitId, unit.age) > age) continue;
            scannedRows++;
            const stats = simulate(evalSimCtx, unit, row.civ, age, new Set(row.selTechIds), new Set(), undefined, 0);
            const before = computeUnitPower(axis, row, stats.bonus, stats.acc);
            const after = computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca);
            const diff = after - before;
            if (row.civ === 'Dravidians' && age === 3) dravidianCastleDiffs.push(Math.abs(diff));
            if (hasIgnoreArmor(stats.ca) && (row.atk ?? 0) > 0) hits.push({ axis, civ: row.civ, unitId, age, diff });
          }
        }
      }
    }

    expect(scannedRows).toBe(2342);
    const hitUnitIds = [...new Set(hits.map((hit) => hit.unitId))].sort((a, b) => a - b);
    expect(hitUnitIds).toEqual([74, 75, 77, 93, 358, 359, 448, 473, 546, 567, 1132, 1234, 1236, 1735, 1737, 1800, 1802]);
    const dravidianAge4Ids = [...new Set(hits.filter((hit) => hit.civ === 'Dravidians' && hit.age === 4).map((hit) => hit.unitId))].sort((a, b) => a - b);
    expect(dravidianAge4Ids).toEqual([74, 75, 77, 93, 358, 359, 448, 473, 546, 567, 1132, 1735, 1737]);
    const inherentIds = [...new Set(hits.filter((hit) => hit.civ !== 'Dravidians').map((hit) => hit.unitId))].sort((a, b) => a - b);
    expect(inherentIds).toEqual([1234, 1236, 1800, 1802]);
    expect(hits.every((hit) => hit.civ !== 'Dravidians' || hit.age === 4)).toBe(true);
    expect(hits.every((hit) => hit.diff > 0)).toBe(true);
    expect(dravidianCastleDiffs.length).toBeGreaterThan(0);
    expect(Math.max(...dravidianCastleDiffs)).toBe(0);

    const forbidden = /\b(?:832|1234|1236|1800|1802)\b|Armenians|Lithuanians|Dravidians|乌兹钢/u;
    for (const file of ['src/domain/civEvaluationMilitaryMath.ts', 'src/domain/civEvaluationMilitary.ts', 'src/domain/civEvaluationMilitaryEvidence.ts']) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(forbidden);
    }
  });

  it('切片分值、证据顺序、缺金准入与过期 unmodeled 清理精确回归，共享 ignoreArmorTech 字段保留', () => {
    const armenianA4 = pinned.a4_full.civs.Armenians!.axes.ranged;
    expect(armenianA4.score).toBe(3.9);
    expect(armenianA4.lines[0]!.id).toBe(1802);
    expect(armenianA4.lines.map((line) => line.id)).toEqual([1802, 492, 39, 6]);
    expect(armenianA4.unmodeled).toEqual([]);
    expect(pinned.a4_none.civs.Armenians!.axes.ranged.score).toBe(3.9);
    expect(pinned.a4_none.civs.Armenians!.deltas![1]).toBe(0);
    expect(pinned.a4_none.civs.Armenians!.axes.ranged.lines.some((line) => line.id === 1802)).toBe(false);
    const armenianA3 = pinned.a3_full.civs.Armenians!.axes.ranged;
    expect(armenianA3.score).toBe(6.1);
    expect(armenianA3.lines[0]!.id).toBe(1800);
    expect(pinned.a3_none.civs.Armenians!.axes.ranged.lines.some((line) => line.id === 1800)).toBe(false);

    expect(pinned.a4_full.civs.Lithuanians!.axes.cavalry.score).toBe(9.3);
    expect(pinned.a3_full.civs.Lithuanians!.axes.cavalry.score).toBe(9.6);
    expect(pinned.a4_full.civs.Lithuanians!.axes.cavalry.unmodeled.join(' ')).toContain('圣物加攻');
    expect(pinned.a3_full.civs.Lithuanians!.axes.cavalry.unmodeled.join(' ')).toContain('圣物加攻');
    expect(pinned.a4_none.civs.Lithuanians!.axes.cavalry.lines.some((line) => line.id === 1236)).toBe(false);
    expect(pinned.a3_none.civs.Lithuanians!.axes.cavalry.lines.some((line) => line.id === 1234)).toBe(false);

    const dravFull = pinned.a4_full.civs.Dravidians!;
    expect(dravFull.axes.cavalry.score).toBe(2.2);
    expect(dravFull.axes.infantry.score).toBe(8.0);
    expect(dravFull.axes.cavalry.lines.map((line) => line.id)).toEqual([1132, 546]);
    expect(dravFull.axes.cavalry.bonuses).toContain('独特科技「乌兹钢」');
    expect(dravFull.axes.infantry.bonuses).toContain('独特科技「乌兹钢」');
    expect(dravFull.axes.cavalry.unmodeled).toEqual(['象兵：固有溅射伤害、生命回复 · 医疗部队']);
    expect(dravFull.axes.infantry.unmodeled).toEqual(['精锐乌鲁米剑士：蓄力增伤攻击、固有溅射伤害']);
    expect(dravFull.axes.cavalry.unmodeled.join(' ')).not.toMatch(/无视近甲|乌兹钢/);
    expect(dravFull.axes.infantry.unmodeled.join(' ')).not.toMatch(/无视近甲|乌兹钢/);

    const dravNone = pinned.a4_none.civs.Dravidians!;
    expect(dravNone.axes.cavalry.score).toBe(2.2);
    expect(dravNone.axes.infantry.score).toBe(8.3);
    expect(dravNone.deltas![0]).toBe(0);
    expect(dravNone.deltas![2]).toBe(0.3);
    expect(dravNone.axes.cavalry.lines.map((line) => line.id)).toEqual([546]);
    expect(dravNone.axes.infantry.lines.map((line) => line.id)).toEqual([359]);
    expect(dravNone.axes.cavalry.bonuses).toContain('独特科技「乌兹钢」');
    expect(dravNone.axes.infantry.bonuses).toContain('独特科技「乌兹钢」');
    expect(dravNone.axes.cavalry.unmodeled).toEqual([]);
    expect(dravNone.axes.infantry.unmodeled).toEqual([]);

    const championRank = rankFor1802(567, 4).rank;
    expect(championRank.rows.find((row) => row.civ === 'Dravidians')!.ignoreArmorTech).toBe('乌兹钢');
  });
});
