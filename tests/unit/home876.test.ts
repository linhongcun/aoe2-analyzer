import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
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
    for (const page of pages) expect(html, page.path).toContain(`href="${page.path}"`);
    for (const retired of ['/compare', '/matchup', '/team-bonuses', '/trade-income', '/team-fit', '/team-plan', '/ladder', '/match-review', '/campaigns']) {
      expect(html).not.toContain(`href="${retired}"`);
    }
    expect(html).toContain('data-testid="home-catalog"');
    expect(html).toContain('<h2 id="home-catalog-title">全部工具与资料</h2>');
    expect(html.match(/class="home-group"/g)).toHaveLength(3);
    expect(HOME_GROUPS.flatMap((group) => group.sections)).toHaveLength(pages.length);
    expect(html.match(/class="home-card"/g)).toHaveLength(pages.length);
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
      expect(html).toContain(' · 数据来源');
      expect(html).toContain('class="home-search-bar"');
      expect(html).toContain('搜索文明、单位、科技、建筑、加成或工具');
      for (const term of ['蒙古', '游侠', '双刃斧', '箭塔']) {
        expect(html).toContain(`data-search-hot="${term}"`);
      }
      expect(html).not.toContain('home-hero.webp');
      expect(html).not.toContain('home-mast');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('核心入口渲染百科六格、沙盘/PK 卡与两项快捷入口且单源一致', () => {
    const html = home();
    expect(html.match(/class="home-bento-card /g)).toHaveLength(3);
    expect(html).toContain('探索百科');
    expect(html).toContain('按类别查资料，也可直接搜索名称。');
    for (const key of ['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']) {
      expect(html).toContain(`class="home-wiki-tile" data-k="${key}"`);
    }
    expect(html).toContain('data-k="sandbox"');
    expect(html).toContain('<h2>沙盘</h2>');
    expect(html).toContain('选择文明和地图，推演开局步骤与经济曲线。');
    expect(html).toContain('data-k="duel"');
    expect(html).toContain('<h2>单位 PK</h2>');
    expect(html).toContain('配置对战双方，比较伤害并查看战斗回放。');

    expect(HOME_QUICK_SECTIONS.map((s) => s.key)).toEqual(['formations', 'production']);
    expect(html.match(/class="home-quick-card"/g)).toHaveLength(2);
    for (const section of HOME_QUICK_SECTIONS) expect(html).toContain(`data-k="${section.key}"`);
    for (const label of ['阵容推荐', '生产与费用']) expect(html).toContain(label);
    expect(html).not.toContain('雷达评估');
    expect(html).toContain('开源共建，数值可追溯。');
    expect(html).toContain('这是非官方玩家工具。你可以核对游戏数据版本、来源与补丁变化。');
    expect(html).toContain('核对数据来源');
  });

  it('homeWikiStats 纯函数输出随注入数据联动', () => {
    expect(heroStats({ civs: 1, units: 2, buildings: 3, techs: 4, maps: 5, bonuses: 6 }).map((item) => [item.key, item.value, item.unit])).toEqual([
      ['civs', 1, '个文明'],
      ['units', 2, '个系列'],
      ['buildings', 3, '种建筑'],
      ['techs', 4, '项科技'],
      ['maps', 5, '张标准随机地图'],
      ['bonuses', 6, '条（含团队）'],
    ]);
  });

  it('sg/sgv 历史查询参数仍单次 replace 清理', () => {
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search: '?sg=v&sgv=1&x=2' } }, createElement(Home)));
    expect(html).toBe('');
  });
});
