import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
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
  CATALOG_UNIQUE_COLLAPSE_THRESHOLD,
  catalogGroup,
  catalogQueryMatch,
  patchBuildingSearch,
  productionEntries,
  rowMembership,
  unitRowAvailability,
} from '../../src/domain/buildingDetailView';
import { decodeConstruction } from '../../src/domain/construction';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrisonGeneral';
import { GARRISON_HEALING_DATA, hasGarrisonHealing } from '../../src/domain/garrisonHealingData';
import { buildFamilies } from '../../src/domain/family';
import { trainingAtBuilding } from '../../src/domain/unitTrainingSites';
import { buildingArmourTable } from '../../src/features/buildings/buildingArmours';
import { BuildingArmourDetails } from '../../src/features/buildings/components/BuildingArmourDetails';
import { BuildingCatalog } from '../../src/features/buildings/components/BuildingCatalog';
import { techById, units } from './helpers';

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
    expect(applyCatalogView(rows, 'union')).toMatchObject({
      scope: 'union',
      available: null,
      total: 4,
      shown: [rows[0], rows[1], rows[2]],
      unknown: [],
      otherMatches: 0,
    });
    expect(applyCatalogView(rows, 'all')).toMatchObject({
      scope: 'all',
      available: 2,
      total: 4,
      shown: [rows[0], rows[1], rows[2]],
      unknown: [],
      otherMatches: 0,
    });
    const civView = applyCatalogView(rows, 'civ');
    expect(civView.scope).toBe('civ');
    expect(civView.available).toBe(2);
    expect(civView.total).toBe(4);
    expect(civView.shown.map((row) => row.id)).toEqual(['in']);
    expect(civView.unknown.map((row) => row.id)).toEqual(['unknown']);
    expect(civView.otherMatches).toBe(1);
    const archer = units.find((unit) => unit.en === 'Cavalry Archer')!;
    expect(catalogQueryMatch([archer], '骑射')).toBe(true);
    expect(catalogQueryMatch([archer], 'qishe')).toBe(true);
    expect(catalogQueryMatch([archer], '房屋')).toBe(false);
  });

  it('普通与精锐合并行五态可用性及兜底未知隔离正确', () => {
    expect(unitRowAvailability(['Franks'], { civs: ['Franks'] }, null)).toEqual({ membership: null, noElite: false });
    expect(unitRowAvailability(['Franks'], undefined, 'Franks')).toEqual({ membership: 'in', noElite: false });
    expect(unitRowAvailability(['Franks'], { civs: ['Franks'] }, 'Franks')).toEqual({ membership: 'in', noElite: false });
    expect(unitRowAvailability(['Franks'], { civs: ['Britons'] }, 'Franks')).toEqual({ membership: 'in', noElite: true });
    expect(unitRowAvailability(['Britons'], undefined, 'Franks')).toEqual({ membership: 'out', noElite: false });
    expect(unitRowAvailability(['Britons'], { civs: ['Britons'] }, 'Franks')).toEqual({ membership: 'out', noElite: false });
    expect(unitRowAvailability(['Britons'], { civs: ['Franks'] }, 'Franks')).toEqual({ membership: 'unknown', noElite: false });
    expect(unitRowAvailability(undefined, { civs: ['Franks'] }, 'Franks')).toEqual({ membership: 'unknown', noElite: false });
    expect(unitRowAvailability(['Franks'], { civs: undefined }, 'Franks')).toEqual({ membership: 'unknown', noElite: false });

    const sampleUnit = units.find((unit) => unit.en === 'Archer')!;
    const missingListUnit = { ...sampleUnit, id: 99901, civs: undefined as unknown as string[] };
    const eliteOnlyBase = { ...sampleUnit, id: 99902, civs: ['Britons'] };
    const eliteOnlyUpgrade = { ...sampleUnit, id: 99903, civs: ['Franks'] };
    const html = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/building/82?civ=Franks' },
        createElement(BuildingCatalog, {
          id: 'building-prod',
          title: '生产',
          empty: '这座建筑不生产单位',
          units: [{ u: missingListUnit }, { u: eliteOnlyBase, elite: eliteOnlyUpgrade }],
          civ: 'Franks',
        }),
      ),
    );
    expect(html).toContain('data-t="catalog-unknown"');
    expect(html).toContain('另有 <span class="num nw">2 项</span>名单未知，未计入法兰克可用。');
    expect(html).toContain('data-state="unknown"');
    expect(html).toContain('data-available="0"');
  });

  it('全库 38×56 可选组合默认态零 out 泄露、无精锐恰 17 处、独特收起仅命中城堡两节', () => {
    expect(buildings).toHaveLength(38);
    expect(CATALOG_UNIQUE_COLLAPSE_THRESHOLD).toBe(8);
    let selectablePairs = 0;
    const noEliteHits: { buildingId: number; baseId: number; eliteId: number; civ: string }[] = [];
    const prodCollapsedIds: number[] = [];
    const techCollapsedIds: number[] = [];

    for (const b of buildings) {
      const prodRows = produced(b.id);
      const bTechs = b.techs.map((tid) => techById[tid]).filter((item): item is NonNullable<typeof item> => !!item);
      if (prodRows.filter((entry) => catalogGroup(entry.u.type) === 'unique').length > CATALOG_UNIQUE_COLLAPSE_THRESHOLD) {
        prodCollapsedIds.push(b.id);
      }
      if (bTechs.filter((item) => catalogGroup(item.type) === 'unique').length > CATALOG_UNIQUE_COLLAPSE_THRESHOLD) {
        techCollapsedIds.push(b.id);
      }

      for (const civ of b.civs) {
        selectablePairs++;
        const unitEval = prodRows.map((entry) => {
          const training = trainingAtBuilding(entry.u, b.id);
          if (training) {
            const ownerInScope = training.civs.includes(civ);
            const inScope = training.civs.length > 0 && (ownerInScope || !training.onlyInOwner);
            return {
              entry,
              membership: rowMembership([training.civs], civ),
              noElite: false,
              match: inScope,
            };
          }
          const availability = unitRowAvailability(entry.u.civs, entry.elite, civ);
          return {
            entry,
            membership: availability.membership,
            noElite: availability.noElite,
            match: true,
          };
        });
        const prodView = applyCatalogView(unitEval, 'civ');
        expect(
          prodView.shown.filter((row) => row.membership === 'out'),
          `${b.id}:${civ}:prod-out`,
        ).toHaveLength(0);
        expect(prodView.unknown, `${b.id}:${civ}:prod-unknown`).toHaveLength(0);
        expect(prodView.shown.length, `${b.id}:${civ}:prod-count`).toBe(prodView.available);
        for (const row of prodView.shown) {
          if (row.noElite) {
            noEliteHits.push({ buildingId: b.id, baseId: row.entry.u.id, eliteId: row.entry.elite!.id, civ });
          }
        }

        const techEval = bTechs.map((item) => ({
          id: item.id,
          membership: rowMembership([item.civs], civ),
          match: true,
        }));
        const techView = applyCatalogView(techEval, 'civ');
        expect(
          techView.shown.filter((row) => row.membership === 'out'),
          `${b.id}:${civ}:tech-out`,
        ).toHaveLength(0);
        expect(techView.unknown, `${b.id}:${civ}:tech-unknown`).toHaveLength(0);
        expect(techView.shown.length, `${b.id}:${civ}:tech-count`).toBe(techView.available);
      }
    }

    expect(selectablePairs).toBe(1477);
    expect(noEliteHits).toHaveLength(17);
    expect(noEliteHits.filter((hit) => hit.buildingId === 45 && hit.baseId === 420 && hit.eliteId === 691)).toHaveLength(15);
    expect(noEliteHits.filter((hit) => hit.buildingId === 87 && hit.baseId === 7 && hit.eliteId === 6).map((hit) => hit.civ)).toEqual(['Turks']);
    expect(noEliteHits.filter((hit) => hit.buildingId === 101 && hit.baseId === 1132 && hit.eliteId === 1134).map((hit) => hit.civ)).toEqual(['Dravidians']);
    expect(prodCollapsedIds).toEqual([82]);
    expect(techCollapsedIds).toEqual([82]);
  });

  it('建筑详情走统一建筑有效造价口径，不直接硬编码单位折扣，也不把暂未计算写成结果', () => {
    const detail = readFileSync('src/features/buildings/components/BuildingDetail.tsx', 'utf8');
    const condition = readFileSync('src/domain/buildingConditionState.ts', 'utf8');
    const simulator = readFileSync('src/features/buildings/components/BuildingSimulator.tsx', 'utf8');
    expect(simulator).not.toContain('compactApproxNote');
    expect(detail).toContain('resolveBuildingCondition');
    expect(condition).toContain('buildSimEffectiveCost');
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
    const sidebar = readFileSync('src/features/buildings/components/BuildingCostSidebarCard.tsx', 'utf8');
    const portrait = readFileSync('src/features/buildings/components/BuildingPeakPortrait.tsx', 'utf8');
    const condition = readFileSync('src/domain/buildingConditionState.ts', 'utf8');
    const detailView = readFileSync('src/domain/buildingDetailView.ts', 'utf8');
    const healingData = readFileSync('src/domain/garrisonHealingData.ts', 'utf8');
    for (const src of [detail, sidebar, portrait, condition, detailView, healingData]) {
      const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(code).not.toMatch(/garrisonGeneral|garrison_general\.json/);
      expect(code).not.toMatch(/import\s+(?!type\b)[^;]*garrisonHealing['"]/);
    }
    for (const src of [detailView, healingData]) {
      const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(code).not.toMatch(/useTrees|loadTrees|trees\.json/);
    }
    const detailCode = detail.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    expect(detailCode).not.toMatch(/useTrees|trees\.json/);
    expect(detailCode).toContain('useLazyResource(treesCache, loadTrees, shouldLoadTrees)');
  });
});

describe('建筑提供人口锚点（自 housing743 迁移）', () => {
  it('房屋类建筑人口数据与 #pop 锚点保留，指南互链已移除', () => {
    const locked = [
      [70, 5],
      [109, 5],
      [1734, 5],
      [2556, 5],
      [82, 20],
      [1251, 20],
    ] as const;
    for (const [id, pop] of locked) expect(building(id).pop, `building ${id}`).toBe(pop);
    const detailSource = readFileSync('src/features/buildings/components/BuildingDetail.tsx', 'utf8');
    const controllerSource = readFileSync('src/features/buildings/useBuildingDetailController.ts', 'utf8');
    const portraitSource = readFileSync('src/features/buildings/components/BuildingPeakPortrait.tsx', 'utf8');
    expect(portraitSource).toContain("const POP_ANCHOR = 'pop'");
    expect(portraitSource).toContain('id={POP_ANCHOR}');
    expect(controllerSource).toContain('scrollIntoView');
    expect(detailSource + controllerSource + portraitSource).not.toContain('HousingGuideLink');
    expect(detailSource + controllerSource + portraitSource).not.toContain('game-guide');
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
    expect(html).toContain('<summary><span>基础护甲类别</span>');
    expect(html).not.toMatch(/<summary[^>]*aria-label=/);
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
