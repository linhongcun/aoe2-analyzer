import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import buildings from '../../data/game/buildings.json';
import dataSources from '../../data/sources/data_sources.json';
import {
  applyCatalogView,
  buildingCiv,
  buildingConstructionEntry,
  buildingHasAttack,
  buildingHealingEntry,
  buildingIdentityMark,
  buildingSurface,
  catalogGroup,
  catalogQueryMatch,
  patchBuildingSearch,
  productionEntries,
  rowMembership,
} from '../../src/domain/buildingDetailView';
import { decodeConstruction } from '../../src/domain/construction';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrisonGeneral';
import { GARRISON_HEALING_DATA, hasGarrisonHealing } from '../../src/domain/garrisonHealingData';
import { buildFamilies } from '../../src/domain/family';
import { buildingArmourTable } from '../../src/features/buildings/buildingArmours';
import { BuildingArmourDetails } from '../../src/features/buildings/components/BuildingArmourDetails';
import { units } from './helpers';

const byId = Object.fromEntries(units.map((unit) => [unit.id, unit]));
const families = buildFamilies(units, byId);
const building = (id: number) => buildings.find((item) => item.id === id)!;
const produced = (id: number) =>
  productionEntries(
    building(id)
      .units.map((unitId) => byId[unitId]!)
      .filter(Boolean),
    families,
  );

describe('建筑详情视图（#899）', () => {
  it('有效文明才算选中，仅有文明参数仍停在概览', () => {
    const owners = building(1251).civs;
    expect(owners).toEqual(['Bulgarians']);
    expect(buildingCiv(null, owners)).toBeNull();
    expect(buildingCiv('Franks', owners)).toBeNull();
    expect(buildingCiv('Bulgarians', owners)).toBe('Bulgarians');
    expect(buildingSurface(null, true)).toEqual({ surface: 'overview', anchor: null });
    expect(buildingSurface('ov', true)).toEqual({ surface: 'overview', anchor: null });
    expect(buildingSurface('sim', false)).toEqual({ surface: 'sim', anchor: null });
    expect(buildingSurface('garrison', true)).toEqual({ surface: 'garrison', anchor: null });
    expect(buildingSurface('garrison', false)).toEqual({ surface: 'overview', anchor: null });
    for (const tab of ['prod', 'tech', 'civs', 'history'] as const) expect(buildingSurface(tab, true)).toEqual({ surface: 'overview', anchor: tab });
  });

  it('切换工作区或文明时保留时代、科技和对照', () => {
    expect(patchBuildingSearch('?age=2&techs=437&cmp=Franks&tab=ov', { tab: 'sim', civ: 'Britons' })).toBe('?age=2&techs=437&cmp=Franks&tab=sim&civ=Britons');
    expect(patchBuildingSearch('?civ=Franks&age=4&techs=1&cmp=Britons&tab=sim', { tab: 'ov' })).toBe('?civ=Franks&age=4&techs=1&cmp=Britons&tab=ov');
    expect(patchBuildingSearch('?civ=Nope&age=3&techs=1&cmp=Britons', { civ: null })).toBe('?age=3&techs=1&cmp=Britons');
  });

  it('攻击组看能力，不因单独一格为 0 整组消失', () => {
    const barracks = building(12);
    const center = building(109);
    const donjon = building(1665);
    expect(buildingHasAttack(barracks)).toBe(false);
    expect(center.minr).toBe(0);
    expect(buildingHasAttack(center)).toBe(true);
    expect(donjon.atk).toBe(0);
    expect(buildingHasAttack(donjon)).toBe(true);
    expect(barracks.ma).toBe(0);
    expect(barracks.hp).toBeGreaterThan(0);
  });

  it('独特和区域只认官方建筑名单', () => {
    expect(buildingIdentityMark(82)).toBeNull();
    expect(buildingIdentityMark(84)).toBeNull();
    expect(buildingIdentityMark(87)).toBeNull();
    expect(buildingIdentityMark(1251)).toBe('独特建筑');
    expect(buildingIdentityMark(1754)).toBe('区域建筑');
    expect(building(1251).civs.length).toBeLessThanOrEqual(4);
    expect(building(82).civs.length).toBeGreaterThan(4);
  });

  it('未选文明不生成带默认文明的完整施工链接', () => {
    expect(buildingConstructionEntry(82, 3, null)).toBeNull();
    const href = buildingConstructionEntry(82, 3, 'Franks');
    const decoded = decodeConstruction('?' + href!.slice(href!.indexOf('?') + 1));
    expect(decoded.errors).toEqual([]);
    expect(decoded.config).toMatchObject({
      buildingId: 82,
      civ: 'Franks',
      age: 3,
      techs: [],
      builders: '4',
      baseline: '1',
      hasTownCenter: true,
      task: '',
      walk: '3',
      farm: '0',
    });
    expect(href).not.toContain('civ=Armenians');
  });

  it('生产先合并精锐再按英文名去重，研究不走这套合并', () => {
    const castle = building(82);
    const rows = produced(82);
    expect(castle.units).toHaveLength(118);
    expect(rows.length).toBeLessThan(118);
    expect(rows.filter((row) => row.u.en === 'Kipchak' || row.elite?.en === 'Elite Kipchak')).toHaveLength(1);
    expect(rows.some((row) => row.elite)).toBe(true);
    const range = building(87);
    expect(produced(87).length).toBeLessThan(range.units.length);
    expect(range.techs).toHaveLength(3);
    expect(catalogGroup('RegionalTech')).toBe('regional');
    expect(catalogGroup('UniqueTech')).toBe('unique');
    expect(catalogGroup('Research')).toBe('common');
  });

  it('目录三态和当前显示分开，未知不混进含有结果', () => {
    expect(rowMembership([['Franks']], null)).toBeNull();
    expect(rowMembership([['Franks', 'Britons']], 'Franks')).toBe('in');
    expect(rowMembership([['Britons']], 'Franks')).toBe('out');
    expect(rowMembership([undefined], 'Franks')).toBe('unknown');
    expect(rowMembership([['Franks'], ['Britons']], 'Franks')).toBe('unknown');
    const rows = [
      { id: 'in', membership: 'in' as const, match: true },
      { id: 'out', membership: 'out' as const, match: true },
      { id: 'unknown', membership: 'unknown' as const, match: true },
      { id: 'hidden', membership: 'in' as const, match: false },
    ];
    expect(applyCatalogView(rows, false)).toMatchObject({
      union: 4,
      shown: [rows[0], rows[1], rows[2]],
      unknown: [],
    });
    const contained = applyCatalogView(rows, true);
    expect(contained.union).toBe(4);
    expect(contained.shown.map((row) => row.id)).toEqual(['in']);
    expect(contained.unknown.map((row) => row.id)).toEqual(['unknown']);
    const archer = units.find((unit) => unit.en === 'Cavalry Archer')!;
    expect(catalogQueryMatch([archer], '骑射')).toBe(true);
    expect(catalogQueryMatch([archer], 'qishe')).toBe(true);
    expect(catalogQueryMatch([archer], '房屋')).toBe(false);
  });

  it('建筑详情走统一建筑折后口径，不直接硬编码单位折扣，也不把暂未计算写成结果', () => {
    const detail = readFileSync('src/features/buildings/components/BuildingDetail.tsx', 'utf8');
    const simulator = readFileSync('src/features/buildings/components/BuildingSimulator.tsx', 'utf8');
    expect(simulator).not.toContain('compactApproxNote');
    expect(detail).toContain('buildingDiscountView');
    expect(detail).not.toMatch(/discountedCost|costDiscount/);
    expect(detail).not.toContain('features/duel');
    expect(detail).not.toMatch(/civs\.length\s*<=\s*4/);
    expect(detail + simulator).not.toContain('暂未计算');
    expect(simulator).not.toContain('b.civs[0]');
  });

  it('全量 38 座建筑治疗资格按 .dat 规则动态判定（13 正 / 7 零 / 18 非宿主），BuildingDetail 冷载零引入 trees/garrisonGeneral', () => {
    const eligibleIds: number[] = [];
    const zeroRateHostIds: number[] = [];
    for (const b of buildings) {
      const eraForms = GENERAL_GARRISON_DATA.buildings[String(b.id)]?.eraForms ?? [];
      const formIds = eraForms.length ? eraForms : [b.id];
      const anyPositiveEraHeal = formIds.some((formId) => (GARRISON_HEALING_DATA.units[String(formId)]?.healRate ?? 0) > 0);
      const isHost = GARRISON_HEALING_DATA.hostIds.includes(b.id);
      expect(hasGarrisonHealing(b.id), `building ${b.id} ${b.zh}`).toBe(isHost && anyPositiveEraHeal);
      if (hasGarrisonHealing(b.id)) eligibleIds.push(b.id);
      else if (isHost) zeroRateHostIds.push(b.id);
    }
    expect(eligibleIds.sort((a, b) => a - b)).toEqual([12, 79, 82, 87, 101, 104, 109, 234, 235, 236, 1251, 1665, 1806]);
    expect(zeroRateHostIds.sort((a, b) => a - b)).toEqual([45, 49, 68, 70, 84, 1189, 2556]);

    // 未选文明或零速率/非宿主建筑不生成驻军回血入口
    expect(buildingHealingEntry(82, null)).toBeNull();
    expect(buildingHealingEntry(84, 'Britons')).toBeNull();
    expect(buildingHealingEntry(45, 'Britons')).toBeNull();
    expect(buildingHealingEntry(49, 'Britons')).toBeNull();
    expect(buildingHealingEntry(1808, 'Armenians')).toBeNull();
    expect(buildingHealingEntry(82, 'Britons')).toBe('/garrison-healing?from=building&b=82&civ=Britons');

    const detail = readFileSync('src/features/buildings/components/BuildingDetail.tsx', 'utf8');
    const detailView = readFileSync('src/domain/buildingDetailView.ts', 'utf8');
    const healingData = readFileSync('src/domain/garrisonHealingData.ts', 'utf8');
    for (const src of [detail, detailView, healingData]) {
      const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(code).not.toMatch(/useTrees|loadTrees|trees\.json|garrisonGeneral|garrison_general\.json/);
    }
  });
});

describe('建筑提供人口锚点（#1751 自 housing743 迁移）', () => {
  it('房屋类建筑人口数据与 #pop 锚点保留，指南互链已移除', () => {
    // Issue 1751：housing 指南卡随 game-guide 退役；提供人口数据仍在建筑详情页人口卡展示，#pop 锚点定位保留。
    const locked = [
      [70, 5],
      [109, 5],
      [1734, 5],
      [2556, 5],
      [82, 20],
      [1251, 20],
    ] as const;
    for (const [id, pop] of locked) expect(building(id).pop, `building ${id}`).toBe(pop);
    const source = readFileSync('src/features/buildings/components/BuildingDetail.tsx', 'utf8');
    expect(source).toContain("const POP_ANCHOR = 'pop'");
    expect(source).toContain('id={POP_ANCHOR}');
    expect(source).toContain('scrollIntoView');
    expect(source).not.toContain('HousingGuideLink');
    expect(source).not.toContain('game-guide');
  });
});

describe('建筑基础护甲类别（#1718）', () => {
  const render = (armours: unknown) =>
    renderToStaticMarkup(createElement(BuildingArmourDetails, { armours, buildingId: 82, open: false, onOpenChange: () => {} }));

  it('区分资料不可用、无效/不完整表与有效空表', () => {
    for (const value of [
      undefined,
      null,
      'invalid',
      [{ classId: 3 }],
      [{ classId: 3, amount: 1 }, { classId: 4 }],
      [
        { classId: 3, amount: 1 },
        { classId: 3, amount: 2 },
      ],
      [{ classId: -1, amount: 1 }],
      [{ classId: 1.5, amount: 1 }],
      [{ classId: true, amount: 1 }],
      [{ classId: 3, amount: 1, extra: true }],
      [{ classId: 3, amount: 1, label: ' ' }],
    ]) {
      expect(buildingArmourTable(value)).toEqual({ kind: 'unavailable' });
      const html = render(value);
      expect(html).toContain('基础护甲类别资料暂缺，暂时无法判断有哪些类别。');
      expect(html).not.toContain('<table');
    }
    expect(buildingArmourTable([])).toEqual({ kind: 'empty' });
    const empty = render([]);
    expect(empty).toContain('原表未列出基础护甲类别。');
    expect(empty).not.toContain('<table');
  });

  it('升序渲染语义表格，保留零、负数和未知类别编号', () => {
    const armours = [
      { classId: 26, amount: 0, label: '城堡' },
      { classId: 999, amount: -2 },
      { classId: 0, amount: 0 },
    ];
    expect(buildingArmourTable(armours)).toEqual({
      kind: 'rows',
      rows: [armours[2], armours[0], armours[1]],
    });
    expect(armours.map(({ classId }) => classId)).toEqual([26, 999, 0]);
    const html = render(armours);
    expect(html).toContain('<details');
    expect(html).toContain('<summary aria-label="基础护甲类别">');
    expect(html).toContain('<table class="bd-armour-table" aria-label="基础护甲类别">');
    expect(html).toContain('<th scope="col">编号</th>');
    expect(html).toContain('<th scope="col">类别</th>');
    expect(html).toContain('<th scope="col">基础护甲</th>');
    expect(html).toContain('类别 999');
    expect(html).toContain('<td class="num nw">-2</td>');
    expect(html).toContain('<td class="num nw">0</td>');
    const noteIndex = html.indexOf('数值为 0 表示有该类别；未列出的类别，原表没有记录。');
    const tableIndex = html.indexOf('<table class="bd-armour-table"');
    expect(noteIndex).toBeGreaterThanOrEqual(0);
    expect(noteIndex).toBeLessThan(tableIndex);
    expect(html).toContain(`DE <span class="num nw">${dataSources.patch.build}</span> · 未计文明与科技，不代表实际承伤。`);
    expect(html).not.toMatch(/<details[^>]* open/);
  });
});
