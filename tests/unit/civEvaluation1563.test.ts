/**
 * Issue 1563: Comprehensive unit test suite for the 7-axis land objective evaluation engine,
 * build reproducibility library, anti-collapse invariant, R2 review memos, and async loader/UI.
 * Also imports all domain exports consumed by scripts/civ_evaluation_*.ts to prevent ts-prune false positives.
 */
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { civByEn } from '../../src/data';
import { auditMilitaryUnitPool, buildLandRubric, evaluateCivs, topLandAxes } from '../../src/domain/civEvaluation';
import { evaluateEconomyAxis, GENERIC_GATHER_11, isExtraVillagerEcoRow, isGsEcoRow, isPostTcEcoRow } from '../../src/domain/civEvaluationEco';
import {
  ALL_MIL_BRANCHES,
  computeEffectiveMissing,
  computeUnitPower,
  evaluateMilitaryAxes,
  EXCLUDED_MIL_UNIT_IDS,
  NON_COMBAT_BONUS_CLASSES,
} from '../../src/domain/civEvaluationMilitary';
import {
  DEF_TECH_IDS,
  evaluateDefenseAxis,
  evaluateMonkAxis,
  MONK_DIFF_TECH_IDS,
  RELIGIOUS_UNIT_IDS,
  simulateUniqueDefBuilding,
  UNIQUE_DEF_BLDG_IDS,
  WARRIOR_PRIEST_ID,
} from '../../src/domain/civEvaluationSystems';
import {
  DEFAULT_LAND_SLICE,
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  LAND_AXES,
  type CivEvaluationData,
} from '../../src/domain/civEvaluationTypes';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { CompareEvaluation, CompareEvaluationBoard } from '../../src/features/compare/components/CompareEvaluation';
import { buildCivEvaluation, DEFAULT_CIV_EVALUATION_DEST, formatCivEvaluationJson, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const evaluated = evaluateCivs(ctx, DEFAULT_LAND_SLICE);
const pinnedText = readFileSync(DEFAULT_CIV_EVALUATION_DEST, 'utf8');
const pinned = JSON.parse(pinnedText) as CivEvaluationData;

function nodeText(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : nodeText(child))).join('');
}

describe('Issue 1563: 陆战 7 维客观评估引擎与数据复现', () => {
  it('197 个可量产陆战单位 0 遗漏、0 重复、0 缺失，且显式排除库曼雇佣兵 1260', () => {
    const audit = auditMilitaryUnitPool(CORE);
    expect(audit.duplicates).toEqual([]);
    expect(audit.unassigned).toEqual([]);
    expect(audit.missingInCore).toEqual([]);
    expect(audit.assignedCount).toBe(197);
    expect(audit.religiousCount).toBe(3);
    expect(RELIGIOUS_UNIT_IDS.has(WARRIOR_PRIEST_ID)).toBe(true);
    expect(EXCLUDED_MIL_UNIT_IDS.has(CUMAN_MERCENARY_KIPCHAK_ID)).toBe(true);
    for (const branches of Object.values(ALL_MIL_BRANCHES)) {
      for (const b of branches) expect(b.unitIds).not.toContain(CUMAN_MERCENARY_KIPCHAK_ID);
    }
  });

  it('数学辅助函数、11 类非战斗加成黑名单、无血统双重扣分与火箭推车分簇均正确生效', () => {
    expect(evalClamp(12, 0, 10)).toBe(10);
    expect(evalRound1(8.56)).toBe(8.6);
    expect(evalRankPercentile(5, [1, 3, 5, 7])).toBeCloseTo(2 / 3);
    expect(evalQuantile([10, 20, 30], 0.5)).toBe(20);
    expect(NON_COMBAT_BONUS_CLASSES.size).toBe(11);
    expect(NON_COMBAT_BONUS_CLASSES.has('所有建筑')).toBe(true);
    expect(NON_COMBAT_BONUS_CLASSES.has('城墙/城门')).toBe(true);

    // 确认建筑加成不泄漏进 unitPower
    const simCtx = makeSimContext(CORE.techs, ctx.trees);
    const paladinRank = buildUnitCivRank(simCtx, CORE.unitById[569]!, 4);
    const franksRow = paladinRank.rows.find((r) => r.civ === 'Franks')!;
    const eff = computeEffectiveMissing(paladinRank, franksRow);
    expect(eff).toEqual({ count: 0, bloodlinesCompensated: true });
    const pPlain = computeUnitPower('cavalry', franksRow, {}, 100);
    const pWithBldg = computeUnitPower('cavalry', franksRow, { 所有建筑: 40, '城墙/城门': 30 }, 100);
    expect(pWithBldg).toBeCloseTo(pPlain, 10);

    // 确认分模块直接可调且与整图结果一致
    const unitRankCache = new Map();
    const mil = evaluateMilitaryAxes(ctx, simCtx, 4, 'full', unitRankCache);
    expect(mil.cavalry.Franks!.score).toBe(evaluated.civs.Franks!.axes.cavalry.score);
    expect(evaluated.civs.Franks!.axes.cavalry.score).toBeGreaterThanOrEqual(8.5);
    expect(evaluated.civs.Koreans!.axes.siege.score).toBeGreaterThanOrEqual(8.5);
    expect(evaluated.civs.Koreans!.axes.siege.lines[0]?.regional).toBe(true);
    expect(evaluated.civs.Koreans!.axes.siege.unmodeled.join(' ')).toContain('多弹丸 / 副弹丸');
  });

  it('单文明特色防御建筑 1665 城楼与 1251 营垒走 simulateBuilding + 驻军科技过滤，西西里自动吸收 Issue 1583 12 攻', () => {
    expect(DEF_TECH_IDS).toHaveLength(16);
    expect(UNIQUE_DEF_BLDG_IDS).toEqual([1251, 1665, 1806]);
    const simCtx = makeSimContext(CORE.techs, ctx.trees);
    const donjon = simulateUniqueDefBuilding(ctx, simCtx, CORE.buildingById[1665]!, 'Sicilians', 4);
    expect(Math.round(donjon.hp)).toBe(3575);
    expect(donjon.atk).toBe(12);
    expect(donjon.rng).toBe(11);
    expect(donjon.baseProj).toBe(3);
    expect(donjon.maxProj).toBe(12);

    const krepost = simulateUniqueDefBuilding(ctx, simCtx, CORE.buildingById[1251]!, 'Bulgarians', 4);
    expect(Math.round(krepost.hp)).toBe(3146);
    expect(krepost.atk).toBe(14);
    expect(krepost.rng).toBe(10);
    expect(krepost.baseProj).toBe(5);
    expect(krepost.maxProj).toBe(21);

    const defDirect = evaluateDefenseAxis(ctx, simCtx, 4);
    expect(defDirect.Sicilians!.score).toBeGreaterThanOrEqual(6.0);
    expect(defDirect.Sicilians!.lines.some((l) => l.id === 1665 && l.summary.includes('12 攻'))).toBe(true);
  });

  it('僧侣轴严守中性边界：列出 10 项差异化科技持有/未拥有，不把缺异教/信念标为弱点', () => {
    expect(MONK_DIFF_TECH_IDS).toHaveLength(10);
    const simCtx = makeSimContext(CORE.techs, ctx.trees);
    const monkDirect = evaluateMonkAxis(ctx, simCtx, 4, new Map());
    for (const [civEn, entry] of Object.entries(monkDirect)) {
      expect(entry.ownedTechs.length + entry.missingTechs.length, civEn).toBe(10);
      expect('gaps' in entry).toBe(false);
    }
    expect(monkDirect.Aztecs!.score).toBeGreaterThanOrEqual(9.0);
  });

  it('经济轴遵守 GS 词边界过滤、res=234 精确归因、Post-TC 4 国基线去重与高棉 X1', () => {
    expect(GENERIC_GATHER_11).toHaveLength(11);
    // GS 词边界：绝不误滤 Bohemians / Malians 的 "buildings" 行
    expect(isGsEcoRow({ name: 'C-Bonus, Cheap buildings' })).toBe(false);
    expect(isGsEcoRow({ name: 'C-Bonus, buildings cost -15% w' })).toBe(false);
    expect(isGsEcoRow({ name: 'GS +2 villagers' })).toBe(true);
    expect(isPostTcEcoRow({ name: 'Post-TC +50f +50w' })).toBe(true);

    // res=234 精确归因：排除亚美尼亚/格鲁吉亚/瞿折罗/匈奴
    for (const excludedCiv of ['Armenians', 'Georgians', 'Gurjaras', 'Huns']) {
      const hits = (ECO.civEco[excludedCiv] ?? []).filter((r) => isExtraVillagerEcoRow(r));
      expect(hits, excludedCiv).toHaveLength(0);
    }
    for (const includedCiv of ['Chinese', 'Mayans', 'Bengalis', 'Wei']) {
      const hits = (ECO.civEco[includedCiv] ?? []).filter((r) => isExtraVillagerEcoRow(r));
      expect(hits.length, includedCiv).toBeGreaterThan(0);
    }

    // Post-TC 实测基线：阿兹特克/波斯/西西里/图皮 4 国同时含 res=91..94 与 Post-TC，全部去重不丢值
    for (const civEn of ['Aztecs', 'Persians', 'Sicilians', 'Tupi']) {
      const rows = (ECO.civEco[civEn] ?? []).filter((r) => r.age <= 1 && !isGsEcoRow(r));
      expect(
        rows.some((r) => isPostTcEcoRow(r)),
        civEn,
      ).toBe(true);
      expect(
        rows.some((r) => !isPostTcEcoRow(r) && r.effects.some((e) => e.kind === 'res' && [91, 92, 93, 94].includes(e.res ?? -1))),
        civEn,
      ).toBe(true);
    }

    const ecoDirect = evaluateEconomyAxis(ctx, 4);
    expect(ecoDirect.Khmer!.score).toBe(6.4);
    expect(ecoDirect.Khmer!.factors.join(' ')).toContain('免交付农田结构设施');
    expect(ecoDirect.Khmer!.unmodeled.join(' ')).toContain('房屋可驻扎 5 名村民');
    expect(ecoDirect.Mayans!.unmodeled.join(' ')).toContain('资源持续时间 +15%');
    expect(ecoDirect.Persians!.score).toBe(7.5);
  });

  it('全 56 文明 × 7 轴反塌缩硬指标均远低于 80%，土耳其长短板与无骑兵文明归零准确', () => {
    expect(Object.keys(evaluated.civs)).toHaveLength(56);
    for (let i = 0; i < LAND_AXES.length; i++) {
      const vals = Object.values(evaluated.civs).map((c) => c.scores[i]!);
      let maxIn2Pt = 0;
      for (let lo = 0; lo <= 80; lo++) {
        const a = lo / 10;
        const b = (lo + 20) / 10;
        const count = vals.filter((v) => v >= a - 1e-9 && v <= b + 1e-9).length;
        if (count > maxIn2Pt) maxIn2Pt = count;
      }
      expect(maxIn2Pt / vals.length, LAND_AXES[i]!.key).toBeLessThan(0.8);
    }
    const turks = evaluated.civs.Turks!;
    expect(turks.axes.ranged.score).toBeGreaterThanOrEqual(8.5);
    expect(turks.axes.ranged.gaps).toEqual(expect.arrayContaining(['缺劲弩手', '缺精锐掷矛手']));
    expect(turks.axes.infantry.gaps).toEqual(expect.arrayContaining(['缺长枪兵、长戟兵', '缺软甲']));
    expect(topLandAxes(turks)[0]?.key).toBe('ranged');
    for (const meso of ['Aztecs', 'Incas', 'Mayans', 'Muisca', 'Tupi']) {
      expect(evaluated.civs[meso]!.axes.cavalry.score, meso).toBe(0);
      expect(evaluated.civs[meso]!.axes.cavalry.status, meso).toBe('none');
    }
    expect(evaluated.civs.Mapuche!.axes.cavalry.score).toBeGreaterThan(0);
  });

  it('构建库复现性与三部曲切片扩展接口（age / goldState / theater）工作正常', () => {
    expect(formatCivEvaluationJson(evaluated)).toBe(pinnedText);
    const subset = buildCivEvaluation(ctx, { civList: ['Turks', 'Franks'] });
    expect(Object.keys(subset.civs)).toEqual(['Franks', 'Turks']);
    expect(subset.civs.Turks!.scores).toEqual(pinned.civs.Turks!.scores);
    const noGold = evaluateCivs(ctx, { age: 4, goldState: 'none', theater: 'land' }, { civList: ['Turks'] });
    expect(noGold.meta.slice).toEqual({ age: 4, goldState: 'none', theater: 'land' });
    expect(() => evaluateCivs(ctx, { age: 4, goldState: 'full', theater: 'naval' })).toThrow(/naval/i);
    expect(buildLandRubric('188329', '2026-10-28').cards).toHaveLength(4);
  }, 30_000);
});

describe('Issue 1563: 懒加载数据校验、并发防驱逐与失败重试 UI', () => {
  let view: ReactTestRenderer | undefined;
  afterEach(() => {
    if (view) act(() => view!.unmount());
    view = undefined;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('旧的失败 reload 不会驱逐更新的 pending 请求，坏载荷会被预编译 Ajv 校验器拒绝', async () => {
    let rejectOld!: (error: Error) => void;
    let resolveNew!: (response: Response) => void;
    const oldReq = new Promise<Response>((_, reject) => {
      rejectOld = reject;
    });
    const newReq = new Promise<Response>((resolve) => {
      resolveNew = resolve;
    });
    const fetchMock = vi.fn().mockReturnValueOnce(oldReq).mockReturnValueOnce(newReq);
    vi.stubGlobal('fetch', fetchMock);
    const { loadCivEvaluation } = await import('../../src/data/civEvaluation');
    const a = loadCivEvaluation(true);
    const caught = a.catch(() => undefined);
    const b = loadCivEvaluation(true);
    rejectOld(new Error('old failed'));
    await caught;
    expect(loadCivEvaluation()).toBe(b);
    resolveNew(new Response(pinnedText));
    await expect(b).resolves.toHaveProperty('meta.patch', pinned.meta.patch);

    const bad = structuredClone(pinned) as unknown as Record<string, unknown>;
    bad.schemaVersion = 999;
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(bad)));
    await expect(loadCivEvaluation(true)).rejects.toThrow(/校验/);
  });

  it('CompareEvaluation 失败展示告警卡并支持点击重新加载恢复，CompareEvaluationBoard 支持展开证据明细', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => pinned });
    vi.stubGlobal('fetch', fetchMock);
    const a = civByEn('Turks')!;
    const b = civByEn('Franks')!;

    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluation, { a, b })));
    });
    expect(view!.root.findByProps({ 'data-testid': 'compare-eval-error' })).toBeDefined();
    const retryBtn = view!.root.findAllByType('button').find((n) => nodeText(n).includes('重新加载当前切片'))!;
    await act(async () => {
      retryBtn.props.onClick();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view!.root.findAllByProps({ 'data-testid': 'compare-eval-error' })).toHaveLength(0);

    // 展开远程证据行
    const rangedBtn = view!.root.findAllByType('button').find((n) => nodeText(n).includes('远程'))!;
    await act(async () => {
      rangedBtn.props.onClick();
    });
    const evRow = view!.root.findByProps({ 'data-testid': 'compare-ev-ranged' });
    expect(nodeText(evRow)).toContain('重装骑射手');
    expect(nodeText(evRow)).toContain('缺劲弩手');

    // 直接渲染纯展示子组件 CompareEvaluationBoard
    act(() => view!.unmount());
    await act(async () => {
      view = create(h(MemoryRouter, null, h(CompareEvaluationBoard, { a, b, data: pinned })));
    });
    expect(view!.root.findByProps({ id: 'ctab' })).toBeDefined();
  });
});
