import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { civs } from '../../src/data';
import Home from '../../src/features/home/components/Home';
import { heroStats } from '../../src/features/home/heroStats';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { HOME_GROUPS, HOME_QUICK_SECTIONS } from '../../src/shared/nav/sections';
import { DATA_SOURCES } from '../../src/shared/utils/dataInfo';

const home = (search = '') => renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search } }, createElement(Home)));

describe('首页门面 #876 / issue 2084', () => {
  it('目录保留全部 18 个在役入口且零退役入口，免 Tab 全量展示 3 组', () => {
    const html = home();
    const pages = PAGES.filter((page) => page.kind === 'page' && page.lane && page.status !== 'planned' && !page.path.includes(':'));
    expect(pages).toHaveLength(18);
    for (const page of pages) expect(html, page.path).toContain(`href="${page.path}"`);
    for (const retired of ['/compare', '/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review', '/campaigns']) {
      expect(html).not.toContain(`href="${retired}"`);
    }
    expect(html).toContain('data-testid="home-catalog"');
    expect(html).toContain('<h2 id="home-catalog-title">全部工具与资料</h2>');
    expect(html.match(/class="home-group"/g)).toHaveLength(3);
    expect(html.match(/class="home-card"/g)).toHaveLength(18);
    expect(html).not.toContain('home-tabs');
    for (const group of HOME_GROUPS) {
      expect(html).toContain(`data-group="${group.key}"`);
      expect(html).toContain(`aria-labelledby="home-${group.key}"`);
      expect(html).toContain(`<h3 class="home-group-title" id="home-${group.key}">${group.title}</h3>`);
    }
  });

  it('居中 Hero 包含版本胶囊、居中搜索条与 4 枚官方译名热门词且不引用旧横幅图', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = home();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(html).toContain('<h1 id="site-title">帝国时代 II <span class="home-title-accent">分析器</span></h1>');
      expect(html).toContain(`DE ${DATA_SOURCES.patch.build}`);
      expect(html).toContain(DATA_SOURCES.patch.date);
      expect(html).toContain('免费开源 · 离线可用');
      expect(html).toContain('class="home-search-bar"');
      expect(html).toContain('搜索文明、单位、科技、建筑、文明加成…');
      for (const term of ['蒙古', '游侠', '双刃斧', '箭塔']) {
        expect(html).toContain(`class="home-hot-chip">${term}</button>`);
      }
      expect(html).not.toContain('home-hero.webp');
      expect(html).not.toContain('home-mast');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('核心 Bento 阵渲染 3 大色块卡与 3 列白卡且与 HOME_QUICK_SECTIONS 单源一致', () => {
    const html = home();
    expect(html.match(/class="home-bento-card /g)).toHaveLength(3);
    expect(html).toContain('data-k="civs"');
    expect(html).toContain('探索文明百科');
    expect(html).toContain(`${civs.length}</span> 个文明`);
    expect(html).toContain('data-k="sandbox"');
    expect(html).toContain('进入沙盘推演');
    expect(html).toContain('data-k="duel"');
    expect(html).toContain('单位 PK 模拟');

    expect(HOME_QUICK_SECTIONS.map((s) => s.key)).toEqual(['units', 'formations', 'production']);
    expect(html.match(/class="home-quick-card"/g)).toHaveLength(3);
    for (const section of HOME_QUICK_SECTIONS) expect(html).toContain(`data-k="${section.key}"`);
    for (const label of ['单位百科', '阵容推荐', '生产与费用']) expect(html).toContain(label);
    expect(html).not.toContain('雷达评估');
    expect(html).toContain('开源共建，数值可追溯。');
    expect(html).toContain('核对数据来源');
  });

  it('heroStats 纯函数输出随注入数据联动', () => {
    expect(heroStats({ civs: 1, units: 2, techs: 3, buildings: 4 }).map((item) => [item.label, item.value])).toEqual([
      ['文明', 1],
      ['单位', 2],
      ['科技', 3],
      ['建筑', 4],
    ]);
  });

  it('sg/sgv 历史查询参数仍单次 replace 清理', () => {
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search: '?sg=v&sgv=1&x=2' } }, createElement(Home)));
    expect(html).toBe('');
  });
});
