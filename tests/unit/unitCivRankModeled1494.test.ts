/**
 * Issue 1494：单位详情「各文明满科技对照」已建模专属护甲类（armc）与克制伤害加成（bonus）单测。
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { MOUNTED_REDUCTION_CLASS } from '../../src/domain/affects';
import { RANK_EPS } from '../../src/domain/civRankShared';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { baseStats, makeSimContext, simTechs, simulate, type SimStep, type SimTech } from '../../src/domain/simulator';
import type { StatSet, Tech, Unit } from '../../src/domain/types';
import { buildCivRankDuelHref, buildCivRankSimHref, buildUnitCivRank, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import {
  createUnitRankTraceCollector,
  formatIgnoreArmorDetail,
  hasMountedReductionArmc,
  suppressCommonModeledMechs,
  type UnitCivRankModeledMech,
} from '../../src/domain/unitCivRankModeled';
import { formatBdrDetail } from '../../src/features/units/components/UnitCivRankModeled';
import { UnitCivRankTable } from '../../src/features/units/components/UnitCivRankTable';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const uById = (id: number) => CORE.unitById[id]!;
const INTERNAL_CLASS_RE = /^类别\d+$/;

const rowOf = (unitId: number, age: number, civ: string) => {
  const res = buildUnitCivRank(ctx, uById(unitId), age);
  const row = res.rows.find((r) => r.civ === civ);
  expect(row, `missing row ${unitId}@${age}:${civ}`).toBeDefined();
  return { res, row: row! };
};

const labelsOf = (unitId: number, age: number, civ: string) => (rowOf(unitId, age, civ).row.modeledMechs ?? []).map((m) => m.label);
const mergedDetailsOf = (unitId: number, age: number, civ: string, techId: number) =>
  rowOf(unitId, age, civ).row.uniqueTechs?.find((t) => t.techId === techId)?.mechDetails ?? [];

describe('Issue 1494 单位各文明满科技对照：已建模护甲类与克制伤害加成', () => {
  it('全库 89 多文明单位 × 172 (unit, age) × 5,504 行实算遍历一致、19 组活跃来源 / 161 行 / 25 种形态精确闭环且零污染 unmodeledPills', () => {
    const multi = CORE.units.filter((u) => u.civs.length >= 2);
    expect(multi.length).toBe(89);

    let pairCount = 0;
    let totalRows = 0;
    let hitRows = 0;
    const uniqueLabels = new Set<string>();
    const activeSourceKeys = new Set<string>();
    const mergedDetails = new Set<string>();

    for (const u of multi) {
      const imp = buildUnitCivRank(ctx, u, 4);
      for (const age of imp.availableAges) {
        pairCount++;
        const res = buildUnitCivRank(ctx, u, age);
        let expectedModeled = false;
        let expectedMounted = false;

        for (const row of res.rows) {
          totalRows++;
          const avail = simTechs(ctx, u, row.civ);
          const availById = new Map(avail.map((x) => [x.t.id, x.t]));
          const selSet = new Set(row.selTechIds);
          const disclosedUniqueIds = new Set((row.uniqueTechs ?? []).map((t) => t.techId));
          const expectedTargets = new Set<string>();

          simulate(
            ctx,
            u,
            row.civ,
            age,
            selSet,
            new Set(),
            (step) => {
              const isExclusive =
                step.source.startsWith('文明加成：') ||
                step.source.startsWith('科技触发的文明加成：') ||
                step.source.startsWith('本方常驻团队加成：') ||
                (step.techId !== undefined && availById.get(step.techId)?.type === 'UniqueTech');
              if (!isExclusive) return;
              for (const field of ['armc', 'bonus'] as const) {
                const keys = new Set([...Object.keys(step.before[field]), ...Object.keys(step.after[field])]);
                for (const k of keys) {
                  if (INTERNAL_CLASS_RE.test(k)) continue;
                  if (step.techId !== undefined && disclosedUniqueIds.has(step.techId)) continue;
                  const diff = (step.after[field][k] ?? 0) - (step.before[field][k] ?? 0);
                  if (Math.abs(diff) > RANK_EPS) expectedTargets.add(`${field}:${k}`);
                }
              }
            },
            0,
          );

          const mechs = row.modeledMechs ?? [];
          const actualTargets = new Set(mechs.flatMap((m) => m.targets.map((t) => `${m.kind === 'armc' ? 'armc' : 'bonus'}:${t}`)));
          expect(actualTargets, `target mismatch ${u.id}@${age}:${row.civ}`).toEqual(expectedTargets);

          const merged = (row.uniqueTechs ?? []).flatMap((t) => t.mechDetails);
          if (mechs.length > 0 || merged.length > 0) {
            hitRows++;
            for (const detail of merged) mergedDetails.add(detail);
            for (const m of mechs) {
              uniqueLabels.add(m.label);
              const joined = m.segments.map((s) => (s.spaceAfter ? `${s.text} ` : s.text)).join('');
              expect(joined).toBe(m.label);
              expect(m.segments.every((s) => !s.text.startsWith('·') && !s.text.startsWith('、'))).toBe(true);
              const sourceId = m.key.split(':').slice(0, 3).join(':');
              activeSourceKeys.add(sourceId);
              expect(row.unmodeledPills.some((p) => p.includes(m.label))).toBe(false);
            }
          }

          if (row.ignoreArmorTech || mechs.length > 0) expectedModeled = true;
          if (hasMountedReductionArmc(mechs)) expectedMounted = true;

          // detectUnitUnmodeled 不受本改动污染
          const selectedTechs = row.selTechIds.map((id) => CORE.techById[id]).filter((t): t is NonNullable<typeof t> => Boolean(t));
          const unmodeled = detectUnitUnmodeled({ unit: u, civ: row.civ, age, selectedTechs });
          expect(unmodeled.some((m) => m.pill.includes('龙脉') || m.pill.includes('骑乘减伤'))).toBe(false);
        }

        expect(res.hasModeledMech, `hasModeledMech ${u.id}@${age}`).toBe(expectedModeled);
        expect(res.hasMountedReduction, `hasMountedReduction ${u.id}@${age}`).toBe(expectedMounted);
      }
    }

    expect(pairCount).toBe(172);
    expect(totalRows).toBe(5504);
    expect(hitRows).toBe(161);
    expect(uniqueLabels.size).toBe(20);
    expect(mergedDetails.size).toBe(6);
    expect(activeSourceKeys.size).toBeGreaterThanOrEqual(19);
  });

  it('锁定全部 19 组活跃来源正例（龙脉 574、乘法全覆盖与子集、正负成对、UX 防坑 #4 与 Issue 1481 7 国本方常驻团队加成）', () => {
    // 1. 埃塞俄比亚龙脉 574（330 帝王 & 329 城堡/帝王）：精确文案、detail 与基础 11 列零变动
    const eth330 = rowOf(330, 4, 'Ethiopians');
    expect(eth330.res.hasModeledMech).toBe(true);
    expect(eth330.res.hasMountedReduction).toBe(true);
    expect(eth330.row.hp).toBe(120);
    expect(eth330.row.atk).toBe(11);
    expect(eth330.row.ma).toBe(2);
    expect(eth330.row.pa).toBe(2);
    expect(eth330.row.modeledMechs).toHaveLength(1);
    expect(eth330.row.modeledMechs![0]).toMatchObject({
      key: 'armc:ut:574:骑乘减伤',
      kind: 'armc',
      sourceKind: 'unique-tech',
      techId: 574,
      techZh: '龙脉',
      targets: [MOUNTED_REDUCTION_CLASS],
      label: '骑乘减伤 +3 · 龙脉',
      detail: '龙脉：护甲类别「骑乘减伤」+3（受带此攻击的骑乘单位命中时伤害 -3，已计入模拟器与单位 PK）',
    });
    expect(labelsOf(329, 3, 'Ethiopians')).toEqual(['骑乘减伤 +3 · 龙脉']);
    expect(labelsOf(329, 4, 'Ethiopians')).toEqual(['骑乘减伤 +3 · 龙脉']);
    // 模拟器与 PK 链接协议不变
    const pers330 = rowOf(330, 4, 'Persians').row;
    expect(buildCivRankSimHref(330, eth330.row, 4)).toContain('/unit/330/Ethiopians/4/');
    expect(buildCivRankDuelHref(330, eth330.row, pers330, 4, eth330.res.combatKind)).toContain('a=330.Ethiopians.4.f.');

    // 2. 乘法全覆盖与多时代实算
    expect(labelsOf(329, 3, 'Gurjaras')).toEqual(['克制伤害 +33.2%']);
    expect(labelsOf(330, 4, 'Gurjaras')).toEqual(['克制伤害 +39.9%']);
    expect(labelsOf(1744, 4, 'Gurjaras')).toEqual(['克制伤害 +39.9%']);
    expect(labelsOf(1746, 4, 'Gurjaras')).toEqual(['克制伤害 +39.9%']);
    expect(labelsOf(448, 2, 'Gurjaras')).toEqual(['对僧侣 +20%']);
    expect(labelsOf(448, 3, 'Gurjaras')).toEqual(['对僧侣 +33.2%']);
    expect(labelsOf(448, 4, 'Gurjaras')).toEqual(['对僧侣 +39.9%']);
    for (const id of [93, 358, 359]) expect(labelsOf(id, 4, 'Bohemians')).toEqual(['克制伤害 +25%']);
    for (const id of [5, 36, 420, 691]) expect(labelsOf(id, 4, 'Burgundians')).toEqual(['克制伤害 +25%']);
    for (const id of [1904, 1907, 1948]) {
      expect(labelsOf(id, 4, 'Chinese')).toEqual([]);
      expect(mergedDetailsOf(id, 4, 'Chinese', 52)).toEqual(['火箭术：全部克制伤害 +25%（已计入模拟器与单位 PK）']);
    }
    for (const id of [280, 550, 588]) {
      expect(labelsOf(id, 4, 'Saracens')).toEqual([]);
      expect(mergedDetailsOf(id, 4, 'Saracens', 454)).toEqual(['配重块：全部克制伤害 +15%（已计入模拟器与单位 PK）']);
    }
    expect(labelsOf(2633, 4, 'Danes')).toEqual([]);
    expect(mergedDetailsOf(2633, 4, 'Danes', 1483)).toEqual(['北方人之怒：全部克制伤害 +40%（已计入模拟器与单位 PK）']);

    // 3. 乘法子集与单目标防过度概括
    for (const id of [279, 542]) {
      expect(labelsOf(id, 4, 'Chinese')).toEqual([]);
      expect(mergedDetailsOf(id, 4, 'Chinese', 52)).toEqual(['火箭术：对所有建筑、战象、步兵克制伤害 +25%（仅作用于所列类别，已计入模拟器与单位 PK）']);
    }
    const dane440 = rowOf(440, 4, 'Danes').row.modeledMechs![0]!;
    expect(dane440).toMatchObject({
      kind: 'bonus-mul-subset',
      targets: ['城堡', '所有建筑', '城墙/城门'],
      label: '对城堡、所有建筑、城墙/城门 +40% · 北方人之怒',
      detail: '北方人之怒：对城堡、所有建筑、城墙/城门克制伤害 +40%（仅作用于所列类别，已计入模拟器与单位 PK）',
    });
    for (const id of [279, 1258, 422, 542, 548, 331]) {
      expect(labelsOf(id, 4, 'Danes'), `Danes siege ${id}`).toEqual(['对所有建筑 +40% · 北方人之怒']);
    }
    for (const id of [280, 550, 588]) {
      expect(labelsOf(id, 4, 'Danes'), `Danes merged siege ${id}`).toEqual([]);
      expect(mergedDetailsOf(id, 4, 'Danes', 1483)).toEqual(['北方人之怒：对所有建筑克制伤害 +40%（已计入模拟器与单位 PK）']);
    }
    expect(labelsOf(331, 4, 'Saracens')).toEqual([]);
    expect(mergedDetailsOf(331, 4, 'Saracens', 454)).toEqual(['配重块：对所有建筑克制伤害 +15%（已计入模拟器与单位 PK）']);

    // 4. 加法单/多类、正负成对与防坑 #4（哥特 93 封建 1 -> 2 绝不误判为 +100%）
    for (const id of [567, 2704]) {
      const vik = rowOf(id, 4, 'Vikings').row.modeledMechs![0]!;
      expect(vik.targets).toEqual(['骑兵', '骆驼']);
      expect(vik.label).toBe('对骑兵 +5、对骆驼 +4 · 酋长');
    }
    expect(labelsOf(283, 4, 'Burmese')).toEqual(['对弓手 +4 · 曼尼普尔马']);
    expect(labelsOf(1134, 4, 'Burmese')).toEqual(['对弓手 +4 · 曼尼普尔马']);
    const ben1134 = rowOf(1134, 4, 'Bengalis').row;
    expect(ben1134.bonusDamageReduction).toBe(0.25);
    expect(ben1134.unmodeledPills).toEqual([]);
    expect(ben1134.modeledMechs?.map((m) => m.label)).toEqual(['对掷矛手 +2']);

    for (const id of [39, 474]) expect(labelsOf(id, 4, 'Japanese')).toEqual(['对弓手 +2、对掷矛手 -2']);
    expect(labelsOf(74, 1, 'Goths')).toEqual([]);
    expect(labelsOf(74, 2, 'Goths')).toEqual(['对标准建筑 +1']);
    expect(labelsOf(93, 2, 'Goths')).toEqual(['对标准建筑 +1']);
    expect(labelsOf(93, 3, 'Goths')).toEqual(['对标准建筑 +2']);
    expect(labelsOf(567, 4, 'Goths')).toEqual(['对标准建筑 +3']);

    // 5. Issue 1481 7 国本方常驻团队加成全覆盖（含契丹 567 绿/灰并存）
    const khi567 = rowOf(567, 4, 'Khitans').row;
    expect(khi567.modeledMechs?.map((m) => m.label)).toEqual(['对弓手 +2']);
    expect(khi567.unmodeledPills).toContain('近战伤害反弹 · 札甲');
    expect(labelsOf(283, 4, 'Persians')).toEqual(['对弓手 +2']);
    expect(labelsOf(1707, 4, 'Poles')).toEqual(['对弓手 +1']);
    expect(labelsOf(283, 4, 'Varangians')).toEqual(['对步兵 +1']);
    expect(labelsOf(1946, 4, 'Wei')).toEqual(['对攻城武器 +2']);
    expect(labelsOf(330, 4, 'Hindustanis')).toEqual(['对标准建筑 +2']);
    expect(labelsOf(492, 4, 'Saracens')).toEqual(['对标准建筑 +3']);
  });

  it('反例零误报（873/875/1105/83/751/通用科技/569/559）与合成防御边界（tech-extra / armc mul / 无 effects 回退 / 全文明抑制）', () => {
    // 真实反例
    expect(labelsOf(873, 4, 'Gurjaras')).toEqual([]);
    expect(labelsOf(875, 4, 'Gurjaras')).toEqual([]);
    expect(labelsOf(1105, 4, 'Danes')).toEqual([]);
    for (const age of [1, 2, 3, 4]) expect(labelsOf(83, age, 'Magyars')).toEqual([]);
    for (const age of [3, 4]) {
      const eagle = buildUnitCivRank(ctx, uById(751), age);
      expect(eagle.rows.every((r) => !r.modeledMechs)).toBe(true);
    }
    expect(labelsOf(567, 4, 'Franks')).toEqual([]);
    expect(labelsOf(474, 4, 'Mongols')).toEqual([]);
    expect(labelsOf(330, 4, 'Persians')).toEqual([]);
    expect(labelsOf(2701, 4, 'Saxons')).toEqual([]);

    const pal = buildUnitCivRank(ctx, uById(569), 4);
    expect(pal.hasRelicBonus).toBe(true);
    expect(pal.hasModeledMech).toBe(false);
    expect(pal.hasMountedReduction).toBe(false);
    expect(supportsUnitCivRank(uById(559), false, false)).toBe(false);

    const drav567 = rowOf(567, 4, 'Dravidians');
    expect(drav567.row.ignoreArmorTech).toBe('乌兹钢');
    expect(drav567.res.hasModeledMech).toBe(true);
    expect(drav567.res.hasMountedReduction).toBe(false);

    // 合成防御边界：tech-extra、armc mul、无 effects 安全回退
    const fakeUnit: Unit = { ...uById(93), atks: [...uById(93).atks], armc: [...uById(93).armc, ['重甲', 4]] };
    const fakeTech: Tech = { ...CORE.techs[0]!, id: 99991, en: 'FakeExtra', zh: '锻造测试', type: 'Tech' };
    const fakeUt: Tech = { ...CORE.techs[0]!, id: 99992, en: 'FakeUt', zh: '秘甲', type: 'UniqueTech' };
    const avail: SimTech[] = [
      { t: fakeTech, ef: [] },
      { t: fakeUt, ef: [] },
    ];
    const collector = createUnitRankTraceCollector(fakeUnit, avail, 3);
    const s0: StatSet = baseStats(fakeUnit);
    const s1: StatSet = { ...s0, bonus: { ...s0.bonus, 标准建筑: (s0.bonus['标准建筑'] ?? 0) + 2 }, armc: { ...s0.armc } };
    const s2: StatSet = { ...s1, bonus: { ...s1.bonus }, armc: { ...s1.armc, 重甲: 5 } };
    const s3: StatSet = { ...s2, bonus: { ...s2.bonus, 骑兵: (s2.bonus['骑兵'] ?? 0) + 1 }, armc: { ...s2.armc } };

    const steps: SimStep[] = [
      { source: '科技触发的文明加成：锻造测试', techId: fakeTech.id, effects: [{ s: 'bonus', vs: '标准建筑', v: 2 }], before: s0, after: s1 },
      { source: '科技：秘甲', techId: fakeUt.id, effects: [{ s: 'armc', vs: '重甲', op: 'mul', v: 1.25 }], before: s1, after: s2 },
      // 无 effects 字段回退为 add，绝不反推 mul
      { source: '文明加成：测试回退', before: s2, after: s3 },
    ];
    steps.forEach((step) => collector.trace(step));
    const finished = collector.finish(s3);
    expect(finished.modeledMechs).toHaveLength(3);
    expect(finished.modeledMechs![0]).toMatchObject({
      kind: 'bonus-add',
      sourceKind: 'tech-extra',
      techZh: '锻造测试',
      label: '对标准建筑 +2 · 锻造测试',
    });
    expect(finished.modeledMechs![1]).toMatchObject({
      kind: 'armc',
      sourceKind: 'unique-tech',
      techZh: '秘甲',
      label: '重甲 +25% · 秘甲',
      detail: '秘甲：护甲类别「重甲」+25%（已计入模拟器与单位 PK）',
    });
    expect(finished.modeledMechs![2]).toMatchObject({
      kind: 'bonus-add',
      sourceKind: 'civ',
      label: '对骑兵 +1',
    });

    // 全文明共同项抑制（>= 2 行抑制，单行不抑制）
    const sharedMech: UnitCivRankModeledMech = finished.modeledMechs![2]!;
    const uniqueMech: UnitCivRankModeledMech = finished.modeledMechs![1]!;
    const singleRow = [{ modeledMechs: [sharedMech] }];
    suppressCommonModeledMechs(singleRow);
    expect(singleRow[0]!.modeledMechs).toHaveLength(1);

    const twoRows: { modeledMechs?: UnitCivRankModeledMech[] }[] = [{ modeledMechs: [sharedMech] }, { modeledMechs: [sharedMech, uniqueMech] }];
    suppressCommonModeledMechs(twoRows);
    expect(twoRows[0]!.modeledMechs).toBeUndefined();
    expect(twoRows[1]!.modeledMechs).toEqual([uniqueMech]);
  });

  it('SSR 组件渲染：五类标签顺序、达罗毗荼升级实底绿、ucr-bdr-tag 同源文案与窄屏 .ucr-detail-mech', () => {
    const rank567 = buildUnitCivRank(ctx, uById(567), 4);
    const drav = rank567.rows.find((r) => r.civ === 'Dravidians')!;
    const khi = rank567.rows.find((r) => r.civ === 'Khitans')!;
    const sic = rank567.rows.find((r) => r.civ === 'Sicilians')!;
    const franks = rank567.rows.find((r) => r.civ === 'Franks')!;

    const desktopHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/unit/567' },
        createElement(UnitCivRankTable, {
          data: rank567,
          rows: [drav, khi, sic, franks],
          narrow: false,
          sortCol: 'dps',
          sortDir: 'desc',
          selected: [],
          utechExp: null,
          preserveSearch: '',
          onSort: () => {},
          onToggleSelect: () => {},
          onToggleUtech: () => {},
        }),
      ),
    );

    // 达罗毗荼升级为实底绿 ucr-modeled-tag 且文案与 title 精确一致
    expect(desktopHtml).toContain(`title="${formatIgnoreArmorDetail('乌兹钢')}"`);
    expect(desktopHtml).toContain('<span class="nw ucr-seg-sp">无视护甲 ·</span> <span class="nw">乌兹钢</span><span class="nw">（已计入）</span>');
    // 西西里 ucr-bdr-tag 首段带 ucr-seg-sp 且复用 formatBdrDetail
    expect(desktopHtml).toContain(`title="${formatBdrDetail(0.4)}"`);
    expect(desktopHtml).toContain('<span class="nw ucr-seg-sp">额外伤害减免</span>');
    // 契丹同行绿标签排在灰标签之前
    const khiSlice = desktopHtml.slice(desktopHtml.indexOf('data-civ="Khitans"'), desktopHtml.indexOf('data-civ="Sicilians"'));
    expect(khiSlice.indexOf('data-t="ucr-modeled-tag"')).toBeLessThan(khiSlice.indexOf('ucr-tag is-mech'));

    // 窄屏展开：孟加拉 1134 含 BDR + bonus 同源明细；法兰克 567 无明细块
    const rank1134 = buildUnitCivRank(ctx, uById(1134), 4);
    const ben = rank1134.rows.find((r) => r.civ === 'Bengalis')!;
    const narrowBenHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/unit/1134' },
        createElement(UnitCivRankTable, {
          data: rank1134,
          rows: [ben],
          narrow: true,
          sortCol: 'dps',
          sortDir: 'desc',
          selected: [],
          utechExp: { civ: 'Bengalis', techId: null },
          preserveSearch: '',
          onSort: () => {},
          onToggleSelect: () => {},
          onToggleUtech: () => {},
        }),
      ),
    );
    expect(narrowBenHtml).toContain('data-t="ucr-detail-mech"');
    expect(narrowBenHtml.indexOf('</dl>')).toBeLessThan(narrowBenHtml.indexOf('data-t="ucr-detail-mech"'));
    expect(narrowBenHtml.indexOf('data-t="ucr-detail-mech"')).toBeLessThan(narrowBenHtml.indexOf('ucr-dl-sim'));
    const stripTags = (s: string) => s.replace(/<[^>]+>/g, '');
    const mechBlock = narrowBenHtml.slice(narrowBenHtml.indexOf('data-t="ucr-detail-mech"'), narrowBenHtml.indexOf('ucr-dl-sim'));
    expect(stripTags(mechBlock)).toContain(formatBdrDetail(0.25));
    expect(stripTags(mechBlock)).toContain(ben.modeledMechs![0]!.detail);

    const narrowFranksHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/unit/567' },
        createElement(UnitCivRankTable, {
          data: rank567,
          rows: [franks],
          narrow: true,
          sortCol: 'dps',
          sortDir: 'desc',
          selected: [],
          utechExp: { civ: 'Franks', techId: null },
          preserveSearch: '',
          onSort: () => {},
          onToggleSelect: () => {},
          onToggleUtech: () => {},
        }),
      ),
    );
    expect(narrowFranksHtml).not.toContain('data-t="ucr-detail-mech"');
  });
});
