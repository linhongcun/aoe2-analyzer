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
import { buildMilitaryGaps } from '../../src/domain/civEvaluationMilitaryEvidence';
import { AXIS_BONUS_RE } from '../../src/domain/civEvaluationPool';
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
  ALL_LAND_SLICES,
  DEFAULT_LAND_SLICE,
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  LAND_AXES,
  landSliceKey,
  type CivEvaluationData,
  type LandEvalSliceKey,
} from '../../src/domain/civEvaluationTypes';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { CompareEvaluation, CompareEvaluationBoard } from '../../src/features/compare/components/CompareEvaluation';
import {
  buildCivEvaluation,
  civEvaluationDestForSlice,
  DEFAULT_CIV_EVALUATION_DEST,
  formatCivEvaluationJson,
  loadCivEvalContext,
} from '../../scripts/civ_evaluation_lib';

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
    expect(evaluated.civs.Koreans!.axes.siege.unmodeled.join(' ')).toContain('弩炮：直线穿透');
    expect(evaluated.civs.Koreans!.axes.siege.unmodeled.join(' ')).not.toContain('多弹丸 / 副弹丸');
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
    expect(ecoDirect.Khmer!.score).toBe(7.2);
    expect(ecoDirect.Khmer!.factors.join(' ')).toContain('免交付农田结构设施');
    expect(ecoDirect.Khmer!.unmodeled.join(' ')).toContain('房屋可驻扎 5 名村民');
    expect(ecoDirect.Mayans!.unmodeled.join(' ')).toContain('资源持续时间 +15%');
    expect(ecoDirect.Persians!.score).toBe(8.9);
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

describe('Issue 1627: 全 7 维陆战加成正则清洗与军事短板官方译名去重（56 国 × 6 切片）', () => {
  const allLandPinned = Object.fromEntries(
    ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData]),
  ) as Record<LandEvalSliceKey, CivEvaluationData>;

  it('防御轴精准命中 14 条真实防御加成（含拜占庭/法兰克/撒克逊保底），0 时代词污染、0 非防御串轴；僧侣轴精准命中 8 条', () => {
    const expectedDefenseBonuses = [
      'Britons: 从城堡时代开始，城镇中心的木材费用 -50%',
      'Bulgarians: 在城堡时代可建造营垒',
      'Bulgarians: 城镇中心石料费用 -50%',
      'Byzantines: 建筑在黑暗/封建/城堡/帝王时代的生命值 +10/20/30/40%',
      'Chinese: 城镇中心的视野 +7，提供的人口空间 +15',
      'Cumans: 在封建时代可额外建造一座城镇中心',
      'Franks: 城堡在城堡/帝王时代的费用 -15/25%',
      'Jurchens: 攻城和防御工事升级木材费用 -75%，研究速度 +100%',
      'Koreans: 弓兵护甲和塔升级免费 (升级炮塔需要化学)',
      'Persians: 城镇中心和码头的生命值 +100%，在黑暗/封建/城堡/帝王时代的工作速度 +5/10/15/20%',
      'Saxons: 塔和城堡从城堡时代开始，发射的基础箭矢 +100%',
      'Sicilians: 在黑暗时代可建造城楼，替换瞭望塔系',
      'Sicilians: 防御工事建造速度 +50%，城镇中心建造速度 +100%',
      'Teutons: 城镇中心驻扎容量 +10；塔驻扎容量 +5',
    ];
    const expectedMonkCivBonuses = [
      'Armenians: 建造首座强化教堂可免费获得一件圣物',
      'Aztecs: 研究一项修道院科技后僧侣的生命值 +5',
      'Bengalis: 僧侣近战护甲 +3/远程护甲 +3',
      'Burmese: 修道院科技费用 -50%',
      'Lithuanians: 每驻守一件圣物，骑士系和烈堤司的攻击力 +1 (最高 +4)',
      'Muisca: 僧侣信仰的恢复速度 +50%',
      'Slavs: 僧侣移动速度 +20%',
      'Teutons: 僧侣治疗范围 +100%',
    ];
    const civBonSetByEn = new Map(ctx.civs.map((c) => [c.en, new Set(c.bon)]));

    for (const [sliceKey, slice] of Object.entries(allLandPinned)) {
      const defHits: string[] = [];
      const monkHits: string[] = [];
      for (const [civEn, entry] of Object.entries(slice.civs)) {
        for (const b of entry.axes.defense.bonuses.slice(1)) defHits.push(`${civEn}: ${b}`);
        const bonSet = civBonSetByEn.get(civEn)!;
        for (const b of entry.axes.monk.bonuses) {
          if (bonSet.has(b)) monkHits.push(`${civEn}: ${b}`);
        }
        // 明确排除孟加拉象兵抗招降与穆伊斯卡聚落治疗
        expect(entry.axes.monk.bonuses.join(' '), `${sliceKey} ${civEn}`).not.toMatch(/抵抗招降|聚落成本/);
      }
      expect(defHits.sort(), `${sliceKey} defense`).toEqual(expectedDefenseBonuses);
      if (slice.meta.slice.age >= 3 && slice.meta.slice.goldState === 'full') {
        expect(monkHits.sort(), `${sliceKey} monk`).toEqual(expectedMonkCivBonuses);
      }
    }
    // 典型时代词污染与非防御串轴文明不再出现误匹配
    for (const cleanCiv of [
      'Japanese',
      'Vikings',
      'Hindustanis',
      'Bohemians',
      'Georgians',
      'Gurjaras',
      'Bengalis',
      'Huns',
      'Khmer',
      'Lithuanians',
      'Tatars',
      'Vietnamese',
      'Mapuche',
      'Armenians',
    ]) {
      expect(allLandPinned.a4_full.civs[cleanCiv]!.axes.defense.bonuses, cleanCiv).toHaveLength(1);
    }
  });

  it('陆战军事 4 轴 AXIS_BONUS_RE 清除全部 9 处跨轴误匹配，罗马蝎式弩归位攻城轴且骑兵轴保持零污染', () => {
    const hitsByAxis = { cavalry: 0, ranged: 0, infantry: 0, siege: 0 };
    for (const c of ctx.civs) {
      for (const line of c.bon) {
        if (AXIS_BONUS_RE.cavalry.test(line)) hitsByAxis.cavalry++;
        if (AXIS_BONUS_RE.ranged.test(line)) hitsByAxis.ranged++;
        if (AXIS_BONUS_RE.infantry.test(line)) hitsByAxis.infantry++;
        if (AXIS_BONUS_RE.siege.test(line)) hitsByAxis.siege++;
      }
    }
    expect(hitsByAxis).toEqual({ cavalry: 23, ranged: 27, infantry: 25, siege: 12 });

    // 校验 9 处跨轴剔除与罗马蝎式弩归位（全 6 切片一致）
    for (const [sliceKey, slice] of Object.entries(allLandPinned)) {
      expect(slice.civs.Armenians!.axes.ranged.bonuses.join(' '), sliceKey).not.toContain('德罗蒙战舰');
      expect(slice.civs.Saxons!.axes.ranged.bonuses.join(' '), sliceKey).not.toContain('塔和城堡');
      expect(slice.civs.Teutons!.axes.ranged.bonuses.join(' '), sliceKey).not.toContain('近射孔');
      expect(slice.civs.Romans!.axes.ranged.bonuses.join(' '), sliceKey).not.toContain('蝎式弩');
      expect(slice.civs.Bengalis!.axes.ranged.bonuses.join(' '), sliceKey).not.toContain('骑兵对掷矛手');
      expect(slice.civs.Incas!.axes.infantry.bonuses.join(' '), sliceKey).not.toContain('村民产生影响');
      expect(slice.civs.Mapuche!.axes.siege.bonuses.join(' '), sliceKey).not.toContain('投石手');
      expect(slice.civs.Saxons!.axes.siege.bonuses.join(' '), sliceKey).not.toContain('大型投石战舰');
      expect(slice.civs.Varangians!.axes.siege.bonuses.join(' '), sliceKey).not.toContain('大型投石战舰');
    }
    expect(allLandPinned.a4_full.civs.Romans!.axes.siege.bonuses).toContain('蝎式弩黄金费用 -50%');
    expect(allLandPinned.a3_full.civs.Romans!.axes.siege.bonuses).toContain('蝎式弩黄金费用 -50%');
  });

  it('军事短板经 core.techById/unitById 动态生成：0 旧铁匠铺译名、0 缺轻骑兵、0 重复短板且单科技 100% 匹配 techs.json', () => {
    const deprecatedAliases = new Set(['缺骑兵板甲', '缺步兵板甲', '缺弓兵环甲', '缺弓兵皮甲', '缺轻骑兵', '缺轻骑兵/翼骑兵']);
    const officialTechZh = new Set(CORE.techs.map((t) => t.zh));
    const officialUnitZh = new Set(CORE.units.map((u) => u.zh));
    const allowedCompositeOrReason = new Set([
      '缺轻型骑兵/翼骑兵',
      '缺重装骑士线',
      '缺重骑线',
      '缺长枪兵、长戟兵',
      '缺冲车/攻城象线',
      '缺投石车/火箭推车线',
      '本文明无可用骑兵支线',
      '本文明无可用本维支线',
      '轻型骑兵缺血统（未达常规满科技血统线）',
    ]);

    for (const [sliceKey, slice] of Object.entries(allLandPinned)) {
      for (const [civEn, entry] of Object.entries(slice.civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'defense', 'economy'] as const) {
          const gaps = entry.axes[ax].gaps;
          expect(new Set(gaps).size, `${sliceKey} ${civEn}.${ax} dup`).toBe(gaps.length);
          for (const g of gaps) {
            expect(deprecatedAliases.has(g), `${sliceKey} ${civEn}.${ax} deprecated ${g}`).toBe(false);
          }
        }
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege'] as const) {
          for (const g of entry.axes[ax].gaps) {
            if (allowedCompositeOrReason.has(g)) continue;
            expect(g.startsWith('缺'), `${sliceKey} ${civEn}.${ax} ${g}`).toBe(true);
            const stem = g.slice(1);
            expect(officialTechZh.has(stem) || officialUnitZh.has(stem), `${sliceKey} ${civEn}.${ax} official ${g}`).toBe(true);
          }
        }
      }
    }

    // 代表文明精确防回归：原 39 处冲突去重与 u546 官方名轻型骑兵对齐
    expect(allLandPinned.a4_none.civs.Goths!.axes.infantry.gaps).toEqual(['缺步兵钢甲']);
    expect(allLandPinned.a4_none.civs.Romans!.axes.infantry.gaps.join(' ')).not.toContain('缺纵火');
    expect(allLandPinned.a4_none.civs.Muisca!.axes.infantry.gaps.join(' ')).not.toContain('缺纵火');
    expect(allLandPinned.a4_none.civs.Poles!.axes.cavalry.gaps).toEqual(['缺骑兵钢甲']);
    expect(allLandPinned.a4_none.civs.Burmese!.axes.ranged.gaps).toEqual(['缺射手锁甲', '缺射手皮甲', '缺扳指']);
    expect(allLandPinned.a4_none.civs.Muisca!.axes.ranged.gaps).toEqual(['缺射手锁甲']);
    expect(allLandPinned.a3_none.civs.Burmese!.axes.ranged.gaps).toEqual(['缺射手皮甲', '缺扳指']);
    expect(allLandPinned.a4_full.civs.Teutons!.axes.cavalry.gaps).toContain('缺轻型骑兵/翼骑兵');
    expect(allLandPinned.a3_full.civs.Teutons!.axes.cavalry.gaps).toContain('缺轻型骑兵');
    expect(allLandPinned.a4_full.civs.Mapuche!.axes.cavalry.gaps).toContain('缺轻型骑兵/翼骑兵');
    expect(allLandPinned.a3_full.civs.Mapuche!.axes.cavalry.gaps).toContain('缺轻型骑兵');

    // 直接调用 buildMilitaryGaps 验证动态读取 core.techById / core.unitById（零硬编码）
    const directCav = buildMilitaryGaps('cavalry', 4, 'none', new Map(), {}, [], false, CORE);
    expect(directCav).toEqual([
      `缺${CORE.unitById[546]!.zh}/${CORE.unitById[441]!.zh}`,
      `缺${CORE.techById[435]!.zh}`,
      `缺${CORE.techById[80]!.zh}`,
      `缺${CORE.techById[75]!.zh}`,
    ]);
    const directRng = buildMilitaryGaps('ranged', 3, 'none', new Map(), {}, [], false, CORE);
    expect(directRng).toEqual([`缺${CORE.unitById[6]!.zh}`, `缺${CORE.techById[200]!.zh}`, `缺${CORE.techById[212]!.zh}`]);
  });
});
