import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import {
  CIV_AVAILABILITY_COLLAPSE_LIMIT,
  classifyCivAvailability,
  resolveCivAvailability,
  sliceCivAvailabilityList,
  type CivAvailabilityState,
} from '../../src/domain/civAvailability';
import type { Civ } from '../../src/domain/types';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { CivAvailability } from '../../src/shared/ui/CivAvailability';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import TechDetail from '../../src/features/techs/components/TechDetail';

const visible = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const fakeCiv = (en: string): Civ => ({ ...civs[0]!, en, zh: en });
const names = (list: readonly Civ[], count: number) => list.slice(0, count).map((civ) => civ.en);
const byEn = new Map(civs.map((civ) => [civ.en, civ] as const));
const zh = (en: string) => byEn.get(en)!.zh;

type Rendered = ReactTestRenderer | ReactTestInstance;
function treeText(node: Rendered): string {
  const start = 'root' in node ? node.root : node;
  const walk = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(walk).join('');
    if (!value || typeof value !== 'object') return '';
    return walk((value as { children?: unknown }).children);
  };
  return walk(start.children);
}
function buttonsByText(view: ReactTestRenderer, text: string) {
  return view.root.findAllByType('button').filter((button) => treeText(button).includes(text));
}
function chipLinks(view: ReactTestRenderer) {
  return view.root.findAll((node) => node.type === 'a' && typeof node.props.className === 'string' && node.props.className.includes('ca-chip'));
}
async function renderComponent(props: Parameters<typeof CivAvailability>[0]) {
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(h(MemoryRouter, null, h(CivAvailability, props)));
  });
  return view;
}

describe('civAvailability 纯函数 5 态、动态总数与边界（Issue 1822）', () => {
  it('classify 严格按 empty / all / unique / majority / minority 判定，空目录不误判全文明', () => {
    expect(classifyCivAvailability(0, 0, 56, 56)).toBe('empty');
    expect(classifyCivAvailability(0, 0, 0, 0)).toBe('empty');
    expect(classifyCivAvailability(56, 56, 0, 56)).toBe('all');
    expect(classifyCivAvailability(1, 1, 0, 1)).toBe('all');
    expect(classifyCivAvailability(1, 1, 55, 56)).toBe('unique');
    expect(classifyCivAvailability(29, 29, 27, 56)).toBe('majority');
    expect(classifyCivAvailability(28, 28, 28, 56)).toBe('minority');
    expect(classifyCivAvailability(29, 29, 28, 57)).toBe('majority');
    expect(classifyCivAvailability(28, 28, 29, 57)).toBe('minority');

    expect(resolveCivAvailability([], civs).state).toBe('empty');
    expect(resolveCivAvailability([], []).state).toBe('empty');
    for (const total of [1, 10, 56, 57]) {
      const catalog = total <= civs.length ? civs.slice(0, total) : [...civs, fakeCiv('FutureCiv')];
      const model = resolveCivAvailability(names(catalog, total), catalog);
      expect(model.state).toBe('all');
      expect(model.total).toBe(total);
    }
  });

  it('minority 半数边界、majority 代表值与 slice 12 枚折叠契约精确成立', () => {
    for (const [count, state] of [
      [2, 'minority'],
      [12, 'minority'],
      [13, 'minority'],
      [28, 'minority'],
      [29, 'majority'],
      [43, 'majority'],
      [44, 'majority'],
      [55, 'majority'],
    ] as const) {
      const model = resolveCivAvailability(names(civs, count), civs);
      expect(model.state).toBe(state);
      expect(model.defaultSide).toBe(state === 'majority' ? 'unavailable' : 'available');
    }
    const twelve = resolveCivAvailability(names(civs, 12), civs).available;
    const thirteen = resolveCivAvailability(names(civs, 13), civs).available;
    expect(sliceCivAvailabilityList(twelve, false)).toEqual({ visible: twelve, hiddenCount: 0, collapsible: false });
    expect(sliceCivAvailabilityList(thirteen, false)).toEqual({ visible: thirteen.slice(0, 12), hiddenCount: 1, collapsible: true });
    expect(sliceCivAvailabilityList(thirteen, true)).toEqual({ visible: thirteen, hiddenCount: 0, collapsible: true });
    expect(CIV_AVAILABILITY_COLLAPSE_LIMIT).toBe(12);
  });

  it('去重、输入顺序、未知文明只读回退与 55 已知 + 1 未知不误判 all', () => {
    const duplicated = resolveCivAvailability(['Chinese', 'Chinese'], civs);
    expect(duplicated.state).toBe('unique');
    expect(duplicated.available.map((item) => item.en)).toEqual(['Chinese']);

    const unknown = resolveCivAvailability(['UnknownCiv'], civs);
    expect(unknown.state).toBe('unique');
    expect(unknown.available).toEqual([{ en: 'UnknownCiv', civ: null }]);
    expect(unknown.unknownCount).toBe(1);

    const input = [...names(civs, 55), 'UnknownCiv'];
    const mixed = resolveCivAvailability(input, civs);
    expect(mixed.available).toHaveLength(56);
    expect(mixed.state).toBe('majority');
    expect(mixed.unavailable.map((item) => item.en)).toEqual(['Wu']);
    expect(mixed.knownAvailableCount).toBe(55);
    expect(mixed.unknownCount).toBe(1);
  });

  it('上下文文明双态只在 available.length > 1 时显示，非法与单文明实体静默隐藏', () => {
    const longswordsman = CORE.unitById[77]!;
    const available = resolveCivAvailability(longswordsman.civs, civs, 'Chinese').contextStatus;
    expect(available).toMatchObject({ available: true, civ: { en: 'Chinese', zh: '中国' } });
    const unavailable = resolveCivAvailability(longswordsman.civs, civs, 'Jurchens').contextStatus;
    expect(unavailable).toMatchObject({ available: false, civ: { en: 'Jurchens', zh: '女真' } });
    expect(resolveCivAvailability(longswordsman.civs, civs, 'Unknown').contextStatus).toBeNull();
    expect(resolveCivAvailability(longswordsman.civs, civs, '').contextStatus).toBeNull();
    expect(resolveCivAvailability(CORE.techById[996]!.civs, civs, 'Jurchens').contextStatus).toBeNull();
    expect(resolveCivAvailability([], civs, 'Chinese').contextStatus).toBeNull();
  });
});

describe('civAvailability 全量 485 实体与 5 个子形态真实数据不变量（Issue 1822）', () => {
  const emptyCounts = (): Record<CivAvailabilityState, number> => ({ empty: 0, all: 0, unique: 0, majority: 0, minority: 0 });
  const countStates = (entities: readonly { civs: readonly string[] }[]) => {
    const counts = emptyCounts();
    for (const entity of entities) {
      const model = resolveCivAvailability(entity.civs, civs);
      counts[model.state] += 1;
      expect(model.unknownCount).toBe(0);
      expect(model.available.length + model.unavailable.length).toBe(civs.length);
      const availableEns = new Set(model.available.map((item) => item.en));
      expect(model.unavailable.some((item) => availableEns.has(item.en))).toBe(false);
    }
    return counts;
  };

  it('单位 248、建筑 38、科技 199 的分类计数、零未知文明与集合互斥全部吻合', () => {
    expect(CORE.units).toHaveLength(248);
    expect(CORE.buildings).toHaveLength(38);
    expect(CORE.techs).toHaveLength(199);
    expect(countStates(CORE.units)).toEqual({ empty: 0, all: 17, unique: 159, majority: 30, minority: 42 });
    expect(countStates(CORE.buildings)).toEqual({ empty: 0, all: 14, unique: 6, majority: 13, minority: 5 });
    expect(countStates(CORE.techs)).toEqual({ empty: 0, all: 31, unique: 115, majority: 47, minority: 6 });

    const forms = new Map<number, ReturnType<typeof projectSubformUnit>>();
    for (const owner of CORE.units) if (owner.form && !forms.has(owner.form.id)) forms.set(owner.form.id, projectSubformUnit(owner, owner.form));
    expect(forms.size).toBe(5);
    for (const subform of forms.values()) expect(resolveCivAvailability(subform.civs, civs).state).toBe('unique');
  });

  it('13 个代表实体的状态、默认侧、数量与关键缺失名单精确吻合', () => {
    const cases = [
      ['unit', 77, 'majority', 'unavailable', 51, 5, ['Incas', 'Jurchens', 'Mapuche', 'Muisca', 'Tupi']],
      ['unit', 4, 'all', 'available', 56, 0, []],
      ['unit', 73, 'unique', 'available', 1, 55, []],
      ['unit', 753, 'minority', 'available', 2, 54, []],
      ['unit', 36, 'minority', 'available', 25, 31, []],
      ['unit', 492, 'majority', 'unavailable', 30, 26, []],
      ['building', 50, 'majority', 'unavailable', 55, 1, ['Khitans']],
      ['building', 82, 'all', 'available', 56, 0, []],
      ['building', 236, 'minority', 'available', 18, 38, []],
      ['tech', 22, 'all', 'available', 56, 0, []],
      ['tech', 212, 'majority', 'unavailable', 55, 1, ['Burmese']],
      ['tech', 996, 'unique', 'available', 1, 55, []],
      ['tech', 1014, 'unique', 'available', 1, 55, []],
    ] as const;
    for (const [kind, id, state, side, availableCount, unavailableCount, missing] of cases) {
      const entity = kind === 'unit' ? CORE.unitById[id]! : kind === 'building' ? CORE.buildingById[id]! : CORE.techById[id]!;
      const model = resolveCivAvailability(entity.civs, civs);
      expect([kind, id, model.state, model.defaultSide], `${kind}/${id}`).toEqual([kind, id, state, side]);
      expect(model.available).toHaveLength(availableCount);
      expect(model.unavailable).toHaveLength(unavailableCount);
      if (missing.length) expect(model.unavailable.map((item) => item.en)).toEqual([...missing]);
    }
    expect(CORE.unitById[753]!.civs).toEqual(['Aztecs', 'Mayans']);
    expect(CORE.techById[996]!.civs).toEqual(['Jurchens']);
    expect(CORE.techById[1014]!.civs).toEqual(['Khitans']);
  });
});

describe('CivAvailability 组件交互、状态复位、键盘漫游与回退（Issue 1822）', () => {
  it('majority 默认少数不可用，切分段复位折叠，entityKey A-B-A 首帧归零且无复活', async () => {
    const unit77 = CORE.unitById[77]!;
    const unit492 = CORE.unitById[492]!;
    const renderProps = (unit: typeof unit77) => ({ entityKey: `unit-${unit.id}`, entityKind: 'unit' as const, civs: unit.civs, contextCiv: 'Chinese' });
    const view = await renderComponent(renderProps(unit77));
    expect(view.root.findByProps({ 'data-state': 'majority' })).toBeDefined();
    expect(treeText(view)).toContain('当前：中国 · 可用');
    expect(chipLinks(view)).toHaveLength(5);
    expect(view.root.findAll((node) => node.type === 'a' && node.props['aria-label'] === '印加（不可训练，点击查看文明详情）')).toHaveLength(1);

    await act(async () => buttonsByText(view, '可用 (51)')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(12);
    expect(treeText(view)).toContain('共 51 个文明可训练，当前显示前 12 个');
    await act(async () => buttonsByText(view, '展开其余 39 个')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(51);
    expect(treeText(view)).toContain('共 51 个文明可训练');
    expect(treeText(view)).not.toContain('当前显示前 12 个');

    await act(async () => {
      view.update(h(MemoryRouter, null, h(CivAvailability, renderProps(unit492))));
    });
    expect(view.root.findByProps({ 'data-state': 'majority' })).toBeDefined();
    expect(treeText(view)).toContain('仅 26 个不可用');
    expect(chipLinks(view)).toHaveLength(12);
    expect(buttonsByText(view, '展开其余 14 个')).toHaveLength(1);

    await act(async () => {
      view.update(h(MemoryRouter, null, h(CivAvailability, renderProps(unit77))));
    });
    expect(chipLinks(view)).toHaveLength(5);
    expect(treeText(view)).toContain('以下 5 个文明不可训练');
    expect(buttonsByText(view, '收起至前 12 个')).toHaveLength(0);

    await act(async () => buttonsByText(view, '可用 (51)')[0]!.props.onClick());
    await act(async () => buttonsByText(view, '展开其余 39 个')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(51);
    await act(async () => buttonsByText(view, '仅 5 个不可用')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(5);
    await act(async () => buttonsByText(view, '可用 (51)')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(12);
    view.unmount();
  });

  it('all 态单行横幅、前 12 枚、44 枚展开与收起列表闭环，aria-controls 按展开态挂载', async () => {
    const unit4 = CORE.unitById[4]!;
    const view = await renderComponent({ entityKey: 'unit-4', entityKind: 'unit', civs: unit4.civs });
    expect(view.root.findByProps({ 'data-state': 'all' })).toBeDefined();
    expect(treeText(view)).toContain('全文明通用 · 所有 56 个文明均可训练');
    expect(view.root.findAllByProps({ className: 'ca-grid' })).toHaveLength(0);
    const closedToggle = buttonsByText(view, '查看文明列表')[0]!;
    expect(closedToggle.props['aria-expanded']).toBe(false);
    expect(closedToggle.props['aria-controls']).toBeUndefined();

    await act(async () => closedToggle.props.onClick());
    expect(chipLinks(view)).toHaveLength(12);
    const openToggle = buttonsByText(view, '收起列表')[0]!;
    expect(openToggle.props['aria-expanded']).toBe(true);
    expect(typeof openToggle.props['aria-controls']).toBe('string');
    await act(async () => buttonsByText(view, '展开其余 44 个')[0]!.props.onClick());
    expect(chipLinks(view)).toHaveLength(56);
    await act(async () => buttonsByText(view, '收起列表')[0]!.props.onClick());
    expect(view.root.findAllByProps({ className: 'ca-grid' })).toHaveLength(0);
    expect(buttonsByText(view, '查看文明列表')).toHaveLength(1);
    view.unmount();
  });

  it('radioKeyboard 两枚直接子按钮漫游 tabIndex，Arrow/Home/End 同步切换 aria-checked', async () => {
    class FakeHTMLButtonElement {}
    vi.stubGlobal('HTMLButtonElement', FakeHTMLButtonElement);
    const unit77 = CORE.unitById[77]!;
    const view = await renderComponent({ entityKey: 'unit-77', entityKind: 'unit', civs: unit77.civs });
    const group = () => view.root.findByProps({ role: 'radiogroup' });
    const directChildren = group().children.filter((child): child is ReactTestInstance => typeof child !== 'string');
    expect(directChildren.map((child) => child.type)).toEqual(['button', 'button']);
    let buttons = group().findAllByType('button');
    expect(buttons.map((button) => button.props.tabIndex)).toEqual([0, -1]);
    expect(buttons.map((button) => button.props['aria-checked'])).toEqual([true, false]);

    const focused: number[] = [];
    const press = (key: string, index: number) => {
      buttons = group().findAllByType('button');
      const radios = buttons.map((button, radioIndex) => {
        const radio = new FakeHTMLButtonElement() as unknown as HTMLButtonElement;
        Object.assign(radio, {
          focus: () => focused.push(radioIndex),
          click: () => button.props.onClick(),
        });
        return radio;
      });
      const event = {
        key,
        target: radios[index]!,
        currentTarget: { querySelectorAll: () => radios },
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        preventDefault: () => {},
      };
      group().props.onKeyDown(event);
    };

    act(() => press('ArrowRight', 0));
    buttons = group().findAllByType('button');
    expect(focused).toEqual([1]);
    expect(buttons.map((button) => button.props['aria-checked'])).toEqual([false, true]);
    expect(buttons.map((button) => button.props.tabIndex)).toEqual([-1, 0]);
    act(() => press('Home', 1));
    expect(
      group()
        .findAllByType('button')
        .map((button) => button.props['aria-checked']),
    ).toEqual([true, false]);
    act(() => press('End', 0));
    expect(
      group()
        .findAllByType('button')
        .map((button) => button.props['aria-checked']),
    ).toEqual([false, true]);
    act(() => press('ArrowLeft', 1));
    expect(
      group()
        .findAllByType('button')
        .map((button) => button.props['aria-checked']),
    ).toEqual([true, false]);
    vi.unstubAllGlobals();
    view.unmount();
  });

  it('unique 单文明直出无分段与上下文徽标，未知文明只读且不造非法链接', async () => {
    const tech996 = CORE.techById[996]!;
    const view = await renderComponent({
      entityKey: 'tech-996',
      entityKind: 'tech',
      title: '所属文明',
      headingLevel: 2,
      civs: tech996.civs,
      contextCiv: 'Jurchens',
    });
    expect(treeText(view)).toContain('所属文明');
    expect(treeText(view)).toContain('女真');
    expect(treeText(view)).not.toContain('当前：');
    expect(view.root.findAllByProps({ role: 'radiogroup' })).toHaveLength(0);
    expect(chipLinks(view)).toHaveLength(1);
    view.unmount();

    const fallback = await renderComponent({ entityKey: 'synthetic', entityKind: 'unit', civs: ['UnknownCiv'] });
    expect(fallback.root.findAllByProps({ className: 'ca-chip ca-chip-unknown' })).toHaveLength(1);
    expect(treeText(fallback)).toContain('UnknownCiv');
    expect(fallback.root.findAll((node) => node.type === 'a' && String(node.props.href ?? '').includes('UnknownCiv'))).toHaveLength(0);
    fallback.unmount();
  });
});

describe('三类详情页集成渲染与防回归（Issue 1822）', () => {
  beforeAll(async () => {
    await Promise.all([loadCore(), loadTrees()]);
  });

  it('BuildingDetail 对不可建造上下文仍显示红色徽标与唯一缺失芯片', () => {
    const html = renderToStaticMarkup(
      h(MemoryRouter, { initialEntries: ['/building/50?civ=Khitans'] }, h(Routes, null, h(Route, { path: '/building/:id', element: h(BuildingDetail) }))),
    );
    const text = visible(html);
    expect(text).toContain('可建造文明');
    expect(text).toContain('55/56');
    expect(text).toContain('当前：契丹 · 不可用');
    expect(text.replace(/\s+/g, '')).toContain('以下1个文明不可建造，其余55个可用');
    expect(html).toContain('aria-label="契丹（不可建造，点击查看文明详情）"');
  });

  it('TechDetail 独特科技保留所属文明，驯化术作为通用单文明科技绝不输出独特科技', () => {
    const renderTech = (path: string) =>
      renderToStaticMarkup(h(MemoryRouter, { initialEntries: [path] }, h(Routes, null, h(Route, { path: '/tech/:id', element: h(TechDetail) }))));
    const unique = visible(renderTech('/tech/996'));
    expect(unique).toContain('所属文明');
    expect(unique).toContain('1/56');
    expect(unique).toContain('女真');

    const pastureHtml = renderTech('/tech/1014');
    const pasture = visible(pastureHtml);
    expect(pasture).toContain('可研究文明');
    expect(pasture).toContain('1/56');
    expect(pasture).toContain(zh('Khitans'));
    expect(pasture).not.toContain('独特科技');
  });
});
