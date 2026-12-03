import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import Home from '../../src/features/home/components/Home';
import { heroStats } from '../../src/features/home/heroStats';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { HOME_CORE_SECTIONS, HOME_GROUPS } from '../../src/shared/nav/sections';

const home = (search = '') => renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search } }, createElement(Home)));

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
        '基于决定版固定 .dat 数据的 1v1 资料库与模拟计算器。查文明、兵种与科技，算战斗对抗、产能费用与文明对比。',
        '探索文明百科',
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
      expect(html).not.toContain('∞');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('核心 01-04 卡与 HOME_CORE_SECTIONS 单源一致并保留 data-k', () => {
    const html = home();
    expect(HOME_CORE_SECTIONS.map((section) => section.key)).toEqual(['civs', 'units', 'production', 'compare']);
    for (const section of HOME_CORE_SECTIONS) expect(html).toContain(`data-k="${section.key}"`);
    for (const action of ['浏览文明', '查阅单位', '开始核算', '开始对比']) expect(html).toContain(action);
    expect(html).toContain('核心资料与常用枢纽');
  });

  it('默认全部 Tab 渲染三组分组语义与经济子组终稿计数', () => {
    const html = home();
    for (const group of HOME_GROUPS) {
      expect(html).toContain(`data-group="${group.key}"`);
      expect(html).toContain(`aria-labelledby="home-${group.key}"`);
      expect(html).toContain(group.desc);
    }
    expect(html).toContain('产能与开局 · <span class="num nw">3 项</span>');
    expect(html).toContain('建造与金流 · <span class="num nw">3 项</span>');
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
