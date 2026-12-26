import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALL,
  DRAWER_QUICK_KEY_SET,
  DRAWER_QUICK_SECTIONS,
  FUTURE,
  HOME_GROUPS,
  PRIMARY_NAV_KEYS,
  PRIMARY_NAV_SECTIONS,
  QUICK_TOOL_KEYS,
  QUICK_TOOL_SECTIONS,
  SEARCH_QUICK_SECTIONS,
  TOOL_GROUPS,
  TOPBAR_DIRECT_SECTIONS,
  TOPBAR_TOOLS_EXCLUDED_KEYS,
  WIKI,
  WIKI_MENU_KEYS,
  WIKI_MENU_SECTIONS,
  WIKI_NAV_KEYS,
  navPlacement,
  sectionOf,
  splitGroupSubgroups,
} from '../../src/shared/nav/sections';
import { ToolsMenu } from '../../src/app/nav/ToolsMenu';
import { WikiMenu } from '../../src/app/nav/WikiMenu';
import { NavItem } from '../../src/app/nav/NavItem';
import Home from '../../src/features/home/components/Home';

const visibleWiki = WIKI.filter((s) => !s.hideNav);
const home = () => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(Home)));

describe('导航与首页入口 (issue 2643)', () => {
  it('顶栏单源派生：百科 6 项 + 直达 4 项 + 工具 17 项零重零漏', () => {
    expect(WIKI_MENU_SECTIONS.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']);
    expect(TOPBAR_DIRECT_SECTIONS.map((s) => s.key)).toEqual(['sandbox', 'duel', 'formations', 'strategy']);
    expect(TOPBAR_TOOLS_EXCLUDED_KEYS.size).toBe(10);

    const wikiHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(WikiMenu, { path: '/' })));
    for (const s of WIKI_MENU_SECTIONS) {
      expect(wikiHtml, s.key).toContain(`data-t="${s.key}"`);
      expect(wikiHtml, s.key).toContain(`href="${s.path}"`);
    }
    expect(wikiHtml.match(/class="wiki-item(?:"| )/g)).toHaveLength(6);

    const menuHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(ToolsMenu, { path: '/' })));
    const active = ALL.filter((s) => s.status !== 'planned');
    expect(active).toHaveLength(27);
    const desktopToolItems = active.filter((s) => !TOPBAR_TOOLS_EXCLUDED_KEYS.has(s.key));
    expect(desktopToolItems).toHaveLength(17);
    for (const s of active) {
      if (TOPBAR_TOOLS_EXCLUDED_KEYS.has(s.key)) {
        expect(menuHtml, `${s.key} 不应在桌面工具菜单重复`).not.toContain(`href="${s.path}"`);
      } else {
        expect(menuHtml, s.key).toContain(`href="${s.path}"`);
      }
    }
    expect(menuHtml.match(/<section\b/g) ?? []).toHaveLength(3);
  });

  it('既有导出与文明直达路径保持兼容', () => {
    expect(visibleWiki.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
    expect(PRIMARY_NAV_SECTIONS.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses', 'sandbox', 'duel', 'formations', 'strategy']);
    const civSection = WIKI.find((s) => s.key === 'civs')!;
    expect(civSection.path).toBe('/civs');

    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(NavItem, { s: civSection, path: '/' })));
    expect(html).toContain('href="/civs"');
    expect(home()).toContain('href="/civs"');
    expect(SEARCH_QUICK_SECTIONS.find((s) => s.key === 'civs')?.path).toBe('/civs');
  });

  it('四组按登记的显式顺序渲染，有标题与任务说明且去重后组内图标互不重复', () => {
    const html = home();
    for (const groups of [HOME_GROUPS, TOOL_GROUPS]) {
      expect(groups.map((group) => group.title)).toEqual(['战斗模拟', '经济与建造', '数据看板', '资料百科']);
      expect(groups.map((group) => group.sections.map((section) => section.key))).toEqual([
        ['duel', 'formations', 'strategy', 'simulator', 'siege', 'garrison-healing'],
        ['sandbox', 'production', 'eco-payoff', 'construction', 'relic-income', 'market'],
        [
          'dash-ceilings', 'dash-early-unlocks', 'dash-team-bonuses', 'dash-breakpoints', 'dash-mechanisms',
          'dash-gathering', 'dash-gold-and-cost', 'dash-eco-benchmarks', 'dash-civ-model',
        ],
        ['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'],
      ]);
      for (const group of groups) {
        expect(group.desc.length).toBeGreaterThan(0);
        expect(group.sections.length).toBeGreaterThan(0);
        expect(html).toContain(group.title);
        for (const s of group.sections) expect(s.group, s.key).toBe(group.key);
        const deduped = group.sections.filter((s) => !TOPBAR_TOOLS_EXCLUDED_KEYS.has(s.key));
        const icons = deduped.map((s) => s.icon);
        expect(new Set(icons).size, `${group.key} 组内图标不应重复: ${icons.join(', ')}`).toBe(icons.length);
      }
      const keys = groups.flatMap((group) => group.sections.map((s) => s.key));
      expect(new Set(keys).size).toBe(keys.length);
    }

    const economy = HOME_GROUPS.find((g) => g.key === 'economy')!;
    expect(splitGroupSubgroups(economy, economy.sections)?.map((sg) => [sg.key, sg.sections.map((s) => s.key)])).toEqual([
      ['capacity', ['sandbox', 'production', 'eco-payoff']],
      ['build-gold', ['construction', 'relic-income', 'market']],
    ]);
    expect(splitGroupSubgroups(HOME_GROUPS[0]!, HOME_GROUPS[0]!.sections)).toBeNull();
  });

  it('全局搜索空态 6 项直达列表从登记表单源派生且全部已上线', () => {
    expect(SEARCH_QUICK_SECTIONS.map((s) => s.key)).toEqual(['sandbox', 'duel', 'formations', 'production', 'simulator', 'civs']);
    for (const s of SEARCH_QUICK_SECTIONS) {
      expect(s.status).toBeUndefined();
      expect(s.lane).toMatch(/^(wiki|tool|secondary)$/);
    }
  });

  it('移动抽屉百科 6 项 + 常用工具 6 项 + 更多工具 3 组 15 项（3/3/9）零重零漏', () => {
    expect(DRAWER_QUICK_SECTIONS.map((s) => s.key)).toEqual(['sandbox', 'duel', 'formations', 'production', 'strategy', 'eco-payoff']);
    expect([...WIKI_NAV_KEYS]).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']);
    expect([...PRIMARY_NAV_KEYS]).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses', 'sandbox', 'duel', 'formations', 'strategy']);
    expect(QUICK_TOOL_KEYS).toEqual(['production', 'eco-payoff']);
    expect(QUICK_TOOL_SECTIONS.map((s) => s.key)).toEqual(QUICK_TOOL_KEYS);

    const remaining = ALL.filter((s) => s.status !== 'planned' && !WIKI_MENU_KEYS.has(s.key) && !DRAWER_QUICK_KEY_SET.has(s.key));
    expect(remaining).toHaveLength(15);

    const renderDrawer = (path: string) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: path }, createElement(ToolsMenu, { path, drawerOpen: true })));
    const openDetailsCount = (html: string) => (html.match(/<details\b[^>]*\bopen(?:=""|(?=\s|>))/g) ?? []).length;

    for (const path of ['/', '/civs', '/civ/Franks', '/duel', '/bonuses', '/about-data']) {
      const html = renderDrawer(path);
      expect(html, path).not.toContain('<button');
      expect(html.match(/<details\b/g) ?? [], path).toHaveLength(3);
      expect(openDetailsCount(html), `${path} 不应展开任何工具组`).toBe(0);
    }

    const siegeHtml = renderDrawer('/siege');
    expect(openDetailsCount(siegeHtml)).toBe(1);
    expect(siegeHtml).toMatch(/<details\b[^>]*\bopen(?:=""|(?=\s|>))[^>]*><summary[^>]*id="tools-combat"/);

    const dashHtml = renderDrawer('/dashboards/gathering');
    expect(openDetailsCount(dashHtml)).toBe(1);
    expect(dashHtml).toMatch(/<details\b[^>]*\bopen(?:=""|(?=\s|>))[^>]*><summary[^>]*id="tools-dashboard"/);

    const marketHtml = renderDrawer('/market');
    expect(openDetailsCount(marketHtml)).toBe(1);
    expect(marketHtml).toMatch(/<details\b[^>]*\bopen(?:=""|(?=\s|>))[^>]*><summary[^>]*id="tools-economy"/);
  });

  it('退役团队页与规划中模块不进入主导航与首页', () => {
    expect(sectionOf('/team-bonuses')).toBeUndefined();
    expect(sectionOf('/team-fit')).toBeUndefined();
    expect(sectionOf('/team-plan')).toBeUndefined();
    const html = home();
    const entries = [...HOME_GROUPS, ...TOOL_GROUPS].flatMap((group) => group.sections);
    for (const s of FUTURE) {
      expect(s.status, s.key).toBe('planned');
      expect(entries.some((entry) => entry.key === s.key), s.key).toBe(false);
      expect(html, s.key).not.toContain(`href="${s.path}"`);
    }
  });

  it('navPlacement 消费同一套一级、快捷与折叠集合', () => {
    for (const path of ['/sandbox', '/duel', '/formations', '/strategy']) {
      expect(navPlacement(path).type, path).toBe('primary');
    }
    for (const path of ['/production', '/eco-payoff']) {
      expect(navPlacement(path).type, path).toBe('quick');
    }
    for (const [path, type, group] of [
      ['/', 'home', null],
      ['/civs', 'wiki', null],
      ['/civ/Franks', 'wiki', null],
      ['/unit/569', 'wiki', null],
      ['/about-data', 'none', null],
      ['/bonuses', 'wiki', null],
      ['/simulator', 'detail', 'combat'],
      ['/market', 'detail', 'economy'],
      ['/siege', 'detail', 'combat'],
      ['/dashboards/gathering', 'detail', 'dashboard'],
      ['/dashboards/civ-model', 'detail', 'dashboard'],
    ] as const) {
      const placement = navPlacement(path);
      expect(placement.type, path).toBe(type);
      if (group) expect(placement.type === 'detail' ? placement.group : null, path).toBe(group);
    }
    expect(sectionOf('/compare')).toBeUndefined();
    expect(navPlacement('/compare').type).toBe('none');
  });
});
