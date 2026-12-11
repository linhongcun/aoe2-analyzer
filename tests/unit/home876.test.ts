import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { civs } from '../../src/data';
import Home from '../../src/features/home/components/Home';
import { heroStats } from '../../src/features/home/heroStats';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { HOME_CORE_SECTIONS, HOME_GROUPS } from '../../src/shared/nav/sections';
import { unitCountLabel } from '../../src/shared/utils/unitCountLabel';

const home = (search = '') => renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search } }, createElement(Home)));
const coreHtml = (html: string) => html.match(/<section class="home-core"[\s\S]*?<\/section>/)?.[0] ?? '';
const coreCardHtml = (html: string, key: string) => html.match(new RegExp(`<a class="home-core-card"[^>]*data-k="${key}"[\\s\\S]*?<\\/a>`))?.[0] ?? '';
const stripTags = (html: string) => html.replace(/<[^>]+>/g, '');

function textOfInstance(instance: ReactTestInstance): string {
  const walk = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (!node || typeof node !== 'object') return '';
    if (Array.isArray(node)) return node.map(walk).join('');
    const children = (node as { children?: unknown }).children;
    return Array.isArray(children) ? children.map(walk).join('') : '';
  };
  return walk(instance);
}

function hostByClass(view: ReactTestRenderer, type: string, className: string): ReactTestInstance[] {
  return view.root.findAll((node) => node.type === type && typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes(className));
}

const HOME_CORE_DESC = {
  civs: '查文明加成、特色单位和科技',
  units: '查属性、克制和升级路线',
  production: '算持续生产开销和训练总价',
  compare: '对照文明差异、开局与陆海能力',
} as const;

describe('首页门面 #876 / issue 1777', () => {
  it('目录保留全部 18 个在役入口且零退役入口', () => {
    const html = home();
    const pages = PAGES.filter((page) => page.kind === 'page' && page.lane && page.status !== 'planned' && !page.path.includes(':'));
    expect(pages).toHaveLength(18);
    for (const page of pages) expect(html, page.path).toContain(`href="${page.path}"`);
    for (const retired of ['/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review', '/campaigns']) {
      expect(html).not.toContain(`href="${retired}"`);
    }
    expect(html).toContain('data-testid="home-catalog"');
    expect(html.match(/class="home-group"/g)).toHaveLength(3);
  });

  it('Hero 使用本地氛围图、终稿文案、双 CTA 与动态统计标签', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = home();
      expect(errorSpy).not.toHaveBeenCalled();
      for (const text of [
        '1V1 资料与计算 · AGE OF EMPIRES II: DE',
        '基于决定版固定 .dat 数据的 1v1 资料库与模拟推演台。查文明与兵种，用沙盘自由推演开局与经济，做 2D 战斗仿真与产能核算。',
        '探索文明百科',
        '进入沙盘推演',
        '单位 PK 模拟',
        '决定版文明',
        '作战单位家族',
        '可研科技项',
        '游戏建筑',
        '免费开源 · 静态数据离线可用',
      ]) {
        expect(html).toContain(text);
      }
      expect(html).toContain('<h1 id="site-title">帝国时代 II <span class="home-title-accent">分析器</span></h1>');
      expect(html).toContain('img/atmosphere/home-hero.webp');
      expect(html).toContain('alt=""');
      expect(html).toContain('width="1376"');
      expect(html).toContain('height="768"');
      expect(html).toContain('decoding="async"');
      expect(html).toContain('fetchpriority="high"');
      expect(html).not.toContain('home-search');
      expect(html).not.toContain('A/B 对照');
      expect(html).not.toContain('方案对比');
      expect(html).not.toContain('∞');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('核心 01-04 卡与 HOME_CORE_SECTIONS 单源一致并保留 data-k', () => {
    const html = home();
    const core = coreHtml(html);
    expect(core).not.toBe('');
    expect(HOME_CORE_SECTIONS.map((section) => section.key)).toEqual(['civs', 'units', 'production', 'compare']);
    for (const section of HOME_CORE_SECTIONS) expect(html).toContain(`data-k="${section.key}"`);
    for (const action of ['浏览文明', '查阅单位', '开始核算', '开始对比']) expect(html).toContain(action);
    expect(core).toContain('QUICK TOOLS &amp; ENCYCLOPEDIA');
    expect(core).toContain('<h2 id="home-core-title">常用工具与百科</h2>');
    expect(core).toContain('1v1 常用入口：查文明与单位、算生产费用或对照文明。');
    expect(html).not.toContain('核心资料与常用枢纽');
    expect(html).not.toContain('CORE ESSENTIALS');
    expect(html).not.toContain('组单位');
  });

  it('issue 1830 四卡使用专属短文案且计数只在徽标展示一次', () => {
    const html = home();
    const core = coreHtml(html);
    expect(HOME_CORE_SECTIONS).toHaveLength(4);
    for (const section of HOME_CORE_SECTIONS) {
      const expected = HOME_CORE_DESC[section.key as keyof typeof HOME_CORE_DESC];
      expect(section.homeCoreDesc).toBe(expected);
      expect([...expected].length).toBeLessThanOrEqual(15);
      expect(expected).not.toMatch(/\d/);
      expect(expected).not.toContain('精锐版并入');
      expect(expected).not.toContain('战力');
      expect(expected).not.toContain('胜率');

      const card = coreCardHtml(core, section.key);
      expect(card).not.toBe('');
      const countBadges = card.match(/class="home-core-count num nw"/g) ?? [];
      const desc = stripTags(card.match(/<span class="home-core-desc">([\s\S]*?)<\/span>/)?.[1] ?? '');
      expect(desc).toBe(expected);
      expect(desc).not.toMatch(/\d/);
      if (section.key === 'civs') {
        expect(countBadges).toHaveLength(1);
        expect(card).toContain(`${civs.length} 个文明`);
      } else if (section.key === 'units') {
        expect(countBadges).toHaveLength(1);
        expect(card).toContain(`${__CATALOG_COUNTS__.units} 个单位系列`);
      } else {
        expect(countBadges).toHaveLength(0);
      }
    }
  });

  it('issue 1830 顶部专属短文案不改下方目录与共享搜索说明', () => {
    const html = home();
    const start = html.indexOf('data-testid="home-catalog"');
    const end = html.indexOf('<section class="home-community"');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const catalog = stripTags(html.slice(start, end));
    expect(catalog).toContain(`${unitCountLabel(__CATALOG_COUNTS__.units)}的属性、克制与升级路线`);
    expect(catalog).toContain(`${civs.length} 个文明的定位、加成、特色单位与科技`);
    expect(catalog).toContain('计算持续生产、训练总价、跨文明训练对照与阵容新增费用');
    expect(catalog).toContain('对照文明差异、参考开局与陆战、海战客观能力');
    for (const desc of Object.values(HOME_CORE_DESC)) expect(catalog).not.toContain(desc);
    expect(PAGES.find((page) => page.key === 'production')?.searchSub).toBe('查看生产供给、训练费用和跨文明训练对照。');
  });

  it('默认全部 Tab 渲染三组分组语义与经济子组终稿计数且不渲染整组用途句', () => {
    const html = home();
    expect(html).not.toContain('home-group-desc');
    for (const group of HOME_GROUPS) {
      expect(html).toContain(`data-group="${group.key}"`);
      expect(html).toContain(`aria-labelledby="home-${group.key}"`);
      expect(html).toContain(`<h3 class="home-group-title" id="home-${group.key}">${group.title}</h3>`);
      expect(html).toContain(`<span class="num nw">${group.sections.length} 项</span>`);
      expect(html).not.toContain(group.desc);
    }
    expect(html).toContain('沙盘与产能 · <span class="num nw">3 项</span>');
    expect(html).toContain('建造与金流 · <span class="num nw">3 项</span>');
  });

  it('点击单分类 Tab 后使用视觉隐藏三级标题且切回全部恢复 18 项', async () => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(Home)));
    });

    try {
      for (const group of HOME_GROUPS) expect(group.desc.length).toBeGreaterThan(0);
      for (const item of [
        { key: 'combat', cards: 4 },
        { key: 'economy', cards: 6 },
        { key: 'reference', cards: 8 },
      ] as const) {
        const group = HOME_GROUPS.find((entry) => entry.key === item.key);
        expect(group).toBeDefined();
        const tab = view.root.findByProps({ id: `home-tab-${item.key}` });
        await act(async () => {
          tab.props.onClick();
        });

        expect(hostByClass(view, 'div', 'home-group-head')).toHaveLength(0);
        expect(hostByClass(view, 'p', 'home-group-count')).toHaveLength(0);
        expect(hostByClass(view, 'a', 'home-card')).toHaveLength(item.cards);
        const hiddenTitles = hostByClass(view, 'h3', 'sr-only');
        expect(hiddenTitles).toHaveLength(1);
        expect(hiddenTitles[0]!.props.id).toBe(`home-${item.key}`);
        expect(textOfInstance(hiddenTitles[0]!)).toBe(group!.title);
        const subgroupTitles = hostByClass(view, 'h4', 'home-subgroup-title');
        if (item.key === 'economy') {
          expect(subgroupTitles.map(textOfInstance)).toEqual(['沙盘与产能 · 3 项', '建造与金流 · 3 项']);
        } else {
          expect(subgroupTitles).toHaveLength(0);
        }
      }

      const allTab = view.root.findByProps({ id: 'home-tab-all' });
      await act(async () => {
        allTab.props.onClick();
      });
      expect(hostByClass(view, 'div', 'home-group-head')).toHaveLength(3);
      expect(hostByClass(view, 'h3', 'sr-only')).toHaveLength(0);
      expect(hostByClass(view, 'a', 'home-card')).toHaveLength(18);
      expect(hostByClass(view, 'p', 'home-group-count').map(textOfInstance)).toEqual(['4 项', '6 项', '8 项']);
    } finally {
      act(() => view.unmount());
    }
  });

  it('heroStats 纯函数输出随注入数据联动', () => {
    expect(heroStats({ civs: 1, units: 2, techs: 3, buildings: 4 }).map((item) => [item.label, item.value])).toEqual([
      ['决定版文明', 1],
      ['作战单位家族', 2],
      ['可研科技项', 3],
      ['游戏建筑', 4],
    ]);
  });

  it('sg/sgv 历史查询参数仍单次 replace 清理', () => {
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search: '?sg=v&sgv=1&x=2' } }, createElement(Home)));
    expect(html).toBe('');
  });
});
