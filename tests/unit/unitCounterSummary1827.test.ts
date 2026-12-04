import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs } from '../../src/data';
import { buildReverseCounterCatalogMeta, reverseCounters, type ReverseCounterResult } from '../../src/domain/reverseCounters';
import type { Unit } from '../../src/domain/types';
import { projectSubformUnit, resolveUnitOrForm } from '../../src/domain/unitForm';
import {
  NON_UNIT_BONUS_CLASSES,
  POSITIVE_BONUS_CLASS_ICONS,
  summarizePositiveBonuses,
  summarizeReverseThreats,
  upgradeLineRootId,
} from '../../src/domain/unitCounterSummary';
import { ReverseCounters } from '../../src/features/units/components/ReverseCounters';
import {
  decodeReverseCounterSession,
  reverseCounterSessionKey,
  sessionWarrantsDetailsOpen,
  type ReverseCounterSession,
} from '../../src/features/units/reverseCounterSession';

const civNames = civs.map((civ) => civ.en);
const catalogMeta = buildReverseCounterCatalogMeta(CORE.units, CORE.unitById);

function catalogUnitOrForm(id: number): Unit {
  const resolved = resolveUnitOrForm(CORE.units, CORE.unitById, id);
  if (!resolved) throw new Error(`missing unit or form ${id}`);
  return resolved.unit;
}

function reverseSummary(id: number) {
  const target = catalogUnitOrForm(id);
  const base = reverseCounters(target, CORE.units, CORE, civNames, null, { civ: '', age: null });
  return summarizeReverseThreats(target, base, CORE, catalogMeta);
}

function threatExpectation(id: number) {
  return reverseSummary(id).items.map((item) => ({
    label: item.label,
    uniqueCivEn: item.uniqueCivEn,
    category: item.category,
    damage: item.damage,
  }));
}

describe('issue 1827 克制摘要领域算法', () => {
  it('全目录 248 个单位与 7 组子形态的正向加成类别 100% 命中 25 类图标映射，且游戏美术存在于磁盘', () => {
    expect(CORE.units).toHaveLength(248);
    const forms = CORE.units.filter((unit) => unit.form);
    expect(forms).toHaveLength(7);
    expect(Object.keys(POSITIVE_BONUS_CLASS_ICONS)).toHaveLength(25);
    expect(NON_UNIT_BONUS_CLASSES.size).toBe(6);

    const seen = new Set<string>();
    const inspect = (unit: Pick<Unit, 'atks'>) => {
      for (const [category, amount] of unit.atks) {
        if (category !== '近战' && category !== '穿刺' && amount > 0) seen.add(category);
      }
    };
    for (const unit of CORE.units) {
      inspect(unit);
      if (unit.form) inspect(projectSubformUnit(unit, unit.form));
    }
    expect(seen.size).toBe(25);
    for (const category of seen) expect(POSITIVE_BONUS_CLASS_ICONS[category], category).toBeDefined();

    for (const [category, spec] of Object.entries(POSITIVE_BONUS_CLASS_ICONS)) {
      if (spec.kind === 'unit') {
        const iconUnit = CORE.unitById[spec.unitId];
        expect(iconUnit, category).toBeDefined();
        expect(existsSync(join(process.cwd(), 'public/img/units', `${iconUnit!.pic}.webp`)), category).toBe(true);
      } else if (spec.kind === 'building') {
        const iconBuilding = CORE.buildingById[spec.buildingId];
        expect(iconBuilding, category).toBeDefined();
        expect(existsSync(join(process.cwd(), 'public/img/buildings', `${iconBuilding!.pic}.webp`)), category).toBe(true);
      } else {
        expect(['crown', 'tree-deciduous']).toContain(spec.icon);
      }
    }
    expect(POSITIVE_BONUS_CLASS_ICONS['标准建筑']).toEqual({ kind: 'building', buildingId: 70 });
    expect(POSITIVE_BONUS_CLASS_ICONS['所有建筑']).toEqual({ kind: 'building', buildingId: 70 });
  });

  it.each([
    [8, [['长矛兵', 2]], 0, false],
    [530, [['长矛兵', 2]], 0, false],
    [38, [], 0, true],
    [4, [['长矛兵', 3]], 0, false],
    [125, [], 0, false],
    [
      83,
      [
        ['重型攻城武器', 6],
        ['石质防御', 6],
        ['所有建筑', 3],
      ],
      0,
      false,
    ],
    [
      93,
      [
        ['骑兵', 15],
        ['战象', 15],
        ['骆驼', 12],
      ],
      3,
      false,
    ],
    [331, [['所有建筑', 250]], 0, false],
  ] as const)('正向摘要精确命中样例单位 %i', (id, items, remainingCount, hasNegative) => {
    const summary = summarizePositiveBonuses(catalogUnitOrForm(id));
    expect(summary.items.map((item) => [item.category, item.amount])).toEqual(items);
    expect(summary.remainingCount).toBe(remainingCount);
    expect(summary.hasNegative).toBe(hasNegative);
  });

  it('正向排序保持作战单位类优先、加成降序与中文类别字典序，排除普通攻击、零值与负修正', () => {
    const source = {
      atks: [
        ['所有建筑', 99],
        ['树木', 99],
        ['骑兵', 3],
        ['战象', 15],
        ['长矛兵', 15],
        ['近战', 8],
        ['穿刺', 7],
        ['弓手', 0],
        ['骑乘减伤', -3],
      ] as [string, number][],
    };
    const summary = summarizePositiveBonuses(source);
    expect(summary.items.map((item) => item.category)).toEqual(['战象', '长矛兵', '骑兵']);
    expect(summary.remainingCount).toBe(2);
    expect(summary.hasNegative).toBe(true);
    expect(summary.negativeCount).toBe(1);
    expect(summary.items[0]?.reason).toBe('对战象类的基础攻击加成');
    expect(POSITIVE_BONUS_CLASS_ICONS['冲击步兵']).toBeDefined();
  });

  it.each([
    [
      8,
      [
        ['精锐掷矛手', null, '弓手', 4],
        ['日本武士', 'Japanese', '独特单位', 10],
        ['近卫军', 'Goths', '弓手', 6],
      ],
      18,
    ],
    [
      530,
      [
        ['精锐掷矛手', null, '弓手', 4],
        ['精锐日本武士', 'Japanese', '独特单位', 12],
        ['精锐近卫军', 'Goths', '弓手', 10],
      ],
      18,
    ],
    [
      38,
      [
        ['长枪兵', null, '骑兵', 22],
        ['骆驼兵', null, '骑兵', 9],
        ['火矛兵', null, '骑兵', 5],
      ],
      27,
    ],
    [
      4,
      [
        ['掷矛手', null, '弓手', 3],
        ['近卫军', 'Goths', '弓手', 6],
        ['虎豹骑', 'Wei', '弓手', 6],
      ],
      16,
    ],
    [
      125,
      [
        ['轻型骑兵', null, '僧侣', 10],
        ['鹰勇士', null, '僧侣', 8],
        ['投石手', null, '僧侣', 4],
      ],
      8,
    ],
    [83, [], 0],
    [
      93,
      [
        ['火枪手', null, '步兵', 10],
        ['步弓手', null, '长矛兵', 3],
        ['掷矛手', null, '长矛兵', 3],
      ],
      58,
    ],
    [
      331,
      [
        ['重型冲车', null, '攻城武器', 65],
        ['爆破兵', null, '攻城武器', 60],
        ['炮舰', null, '攻城武器', 25],
      ],
      36,
    ],
  ] as const)('反向代表项精确命中样例单位 %i', (id, expected, total) => {
    expect(threatExpectation(id).map((item) => [item.label, item.uniqueCivEn, item.category, item.damage])).toEqual(expected);
    expect(reverseSummary(id).totalContributions).toBe(total);
  });

  it.each([1252, 1253, 1738, 1740, 1980] as const)('子形态 %i 按自身攻防类别独立派生摘要', (id) => {
    const resolved = resolveUnitOrForm(CORE.units, CORE.unitById, id);
    expect(resolved?.isSubform).toBe(true);
    const target = resolved!.unit;
    const ownerForm = resolved!.owner.form!;
    expect(target.atks).toEqual(ownerForm.atks);
    expect(target.armc).toEqual(ownerForm.armc);
    const positive = summarizePositiveBonuses(target);
    expect(positive.items.every((item) => ownerForm.atks.some(([category, amount]) => category === item.category && amount === item.amount))).toBe(true);
    const base = reverseCounters(target, CORE.units, CORE, civNames, null, { civ: '', age: null });
    expect(() => summarizeReverseThreats(target, base, CORE, catalogMeta)).not.toThrow();
  });

  it('升级链根节点追溯带 visited 防环，反向摘要遇到环路也不会挂起', () => {
    const base = CORE.unitById[4]!;
    const a: Unit = { ...base, id: 910001, zh: '环路甲', en: 'Loop A', from_: 910002 };
    const b: Unit = { ...base, id: 910002, zh: '环路乙', en: 'Loop B', from_: 910001 };
    const unitById = { ...CORE.unitById, [a.id]: a, [b.id]: b };
    expect([a.id, b.id]).toContain(upgradeLineRootId(a, unitById));
    const result: ReverseCounterResult = {
      state: 'ready',
      problems: [],
      groups: [{ category: '弓手', armor: 0, rows: [{ unit: a, members: [a], attack: 4, armor: 0, damage: 4 }] }],
    };
    const summary = summarizeReverseThreats({ age: 4 }, result, { unitById, buildingById: CORE.buildingById }, catalogMeta);
    expect(summary.items).toHaveLength(1);
    expect([a.id, b.id]).toContain(summary.items[0]!.rootId);
  });
});

const mounted: ReactTestRenderer[] = [];
afterEach(() => {
  while (mounted.length) {
    const view = mounted.pop()!;
    act(() => view.unmount());
  }
  vi.unstubAllGlobals();
});

function stubBrowser(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  vi.stubGlobal('window', {
    sessionStorage: storage,
    innerHeight: 800,
    scrollY: 0,
    addEventListener: () => {},
    removeEventListener: () => {},
    scrollTo: () => {},
  });
  vi.stubGlobal('document', {
    activeElement: null,
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal('Element', class {});
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => setTimeout(() => callback(0), 0));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
}

async function mountReverse(target: Unit, options: { targetIssues?: string[]; treesPending?: boolean } = {}, values = new Map<string, string>()) {
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  stubBrowser(storage);
  const location = { pathname: `/unit/${target.id}`, search: '', hash: '' };
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(
      createElement(
        MemoryRouter,
        { initialEntries: [`${location.pathname}${location.search}${location.hash}`] },
        createElement(ReverseCounters, {
          target,
          rawTarget: target,
          targetIssues: options.targetIssues ?? [],
          core: CORE,
          corePending: false,
          coreError: false,
          retryCore: () => {},
          trees: null,
          rawTrees: null,
          treesPending: options.treesPending ?? false,
          treesError: false,
          retryTrees: () => {},
          targetCiv: '',
          location,
        }),
      ),
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
  mounted.push(view);
  return { view, values, location };
}

function sessionRecord(values: Map<string, string>, location: { pathname: string; search: string; hash: string }, targetId: number) {
  const key = reverseCounterSessionKey(targetId, '', location)!;
  const raw = values.get(key);
  return raw ? (JSON.parse(raw) as ReverseCounterSession) : null;
}

describe('issue 1827 克制完整依据折叠会话', () => {
  it('detailsExpanded 向后兼容解码；显式 false 优先于旧互动字段，legacy 互动记录仍自动展开', () => {
    const location = { pathname: '/unit/93', search: '', hash: '' };
    const base: ReverseCounterSession = {
      version: 1,
      location,
      filters: { civ: '', age: null },
      collapsed: [],
      expandedRows: [],
      openPk: null,
      anchor: null,
      fallbackAnchor: null,
      offset: 0,
      focus: null,
    };
    expect(decodeReverseCounterSession(JSON.stringify({ ...base, detailsExpanded: true }), location)?.detailsExpanded).toBe(true);
    expect(decodeReverseCounterSession(JSON.stringify({ ...base, detailsExpanded: 'yes' }), location)).toBeNull();
    expect(sessionWarrantsDetailsOpen({ ...base, detailsExpanded: true })).toBe(true);
    expect(sessionWarrantsDetailsOpen({ ...base, detailsExpanded: false, openPk: { category: '骑兵', id: 93 } })).toBe(false);
    expect(sessionWarrantsDetailsOpen({ ...base, openPk: { category: '骑兵', id: 93 } })).toBe(true);
    expect(sessionWarrantsDetailsOpen({ ...base, anchor: 'reverse-counter-group-x' })).toBe(true);
    expect(sessionWarrantsDetailsOpen(base)).toBe(false);
  });

  it('折叠态往返保存会清零筛选、PK 与锚点，不让旧筛选泄漏到冷载', async () => {
    const target = CORE.unitById[93]!;
    const location = { pathname: `/unit/${target.id}`, search: '', hash: '' };
    const key = reverseCounterSessionKey(target.id, '', location)!;
    const seed: ReverseCounterSession = {
      version: 1,
      location,
      filters: { civ: 'Franks', age: 3 },
      collapsed: [],
      expandedRows: [],
      openPk: { category: '步兵', id: 5 },
      anchor: 'reverse-counter-row-old',
      fallbackAnchor: 'reverse-counter-group-old',
      offset: 88,
      focus: 'reverse-counter-pk-old',
      detailsExpanded: false,
    };
    const values = new Map<string, string>([[key, JSON.stringify(seed)]]);
    const { view } = await mountReverse(target, {}, values);
    expect(view.root.findAllByProps({ id: 'unit-counter-details' })).toHaveLength(0);
    const saved = sessionRecord(values, location, target.id);
    expect(saved?.detailsExpanded).toBe(false);
    expect(saved?.filters).toEqual({ civ: '', age: null });
    expect(saved?.openPk).toBeNull();
    expect(saved?.anchor).toBeNull();
    expect(saved?.fallbackAnchor).toBeNull();
    expect(saved?.focus).toBeNull();
  });

  it('无会话时默认收起；目标类别异常自动展开且可按有效状态收起', async () => {
    const target = CORE.unitById[93]!;
    const normal = await mountReverse(target);
    expect(normal.view.root.findAllByProps({ id: 'unit-counter-details' })).toHaveLength(0);
    const normalToggle = normal.view.root.findByProps({ 'data-t': 'counter-details-toggle' });
    expect(normalToggle.props['aria-expanded']).toBe(false);

    const anomaly = await mountReverse(target, { targetIssues: ['atks'] });
    expect(anomaly.view.root.findAllByProps({ id: 'unit-counter-details' })).toHaveLength(1);
    const toggle = anomaly.view.root.findByProps({ 'data-t': 'counter-details-toggle' });
    expect(toggle.props['aria-expanded']).toBe(true);
    await act(async () => toggle.props.onClick());
    expect(anomaly.view.root.findAllByProps({ id: 'unit-counter-details' })).toHaveLength(0);
    expect(anomaly.view.root.findByProps({ 'data-t': 'counter-details-toggle' }).props['aria-expanded']).toBe(false);
  });
});
