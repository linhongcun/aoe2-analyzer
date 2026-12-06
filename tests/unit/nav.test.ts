import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALL,
  FUTURE,
  HOME_GROUPS,
  PRIMARY_NAV_KEYS,
  PRIMARY_NAV_SECTIONS,
  QUICK_TOOL_KEYS,
  QUICK_TOOL_SECTIONS,
  SEARCH_QUICK_SECTIONS,
  TOOL_GROUPS,
  WIKI,
  WIKI_NAV_KEYS,
  navPlacement,
  sectionOf,
  splitGroupSubgroups,
} from '../../src/shared/nav/sections';
import { ToolsMenu } from '../../src/app/nav/ToolsMenu';
import { NavItem } from '../../src/app/nav/NavItem';
import Home from '../../src/features/home/components/Home';

const visibleWiki = WIKI.filter((s) => !s.hideNav);
const home = () => renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(Home)));

describe('导航与首页入口 #272 / Issue 1282', () => {
  it('顶部保留紧凑的百科与沙盘一级快捷入口', () => {
    expect(visibleWiki.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
    expect(PRIMARY_NAV_SECTIONS.map((s) => s.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'sandbox']);
  });

  it('文明登记路径与主导航 Link 均直达列表', () => {
    const civSection = WIKI.find((s) => s.key === 'civs')!;
    expect(civSection.path).toBe('/civs');
    expect(civSection).not.toHaveProperty('navTo');
    expect(civSection).not.toHaveProperty('navState');

    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(NavItem, { s: civSection, path: '/' })));
    expect(html).toContain('href="/civs"');
    expect(html).not.toContain('href="/civs?view=');
    expect(home()).toContain('href="/civs"');
    expect(home()).not.toContain('href="/civs?view=');
    expect(SEARCH_QUICK_SECTIONS.find((s) => s.key === 'civs')?.path).toBe('/civs');
    expect(TOOL_GROUPS.flatMap((group) => group.sections).find((s) => s.key === 'civs')?.path).toBe('/civs');
  });

  it('每个已上线页面在首页渲染至少一个入口；桌面工具菜单去重顶栏 6 个一级入口并保留其余 12 项', () => {
    const html = home();
    const menu = TOOL_GROUPS.flatMap((group) => group.sections);
    const menuHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(ToolsMenu, { path: '/' })));
    const active = ALL.filter((s) => s.status !== 'planned');
    for (const s of active) {
      expect(html, s.key).toContain(`href="${s.path}"`);
      if (PRIMARY_NAV_KEYS.has(s.key)) {
        expect(menuHtml, `${s.key} 不应在桌面工具菜单重复`).not.toContain(`href="${s.path}"`);
      } else {
        expect(menuHtml, s.key).toContain(`href="${s.path}"`);
      }
      expect(
        menu.some((entry) => entry.path === s.path),
        s.key,
      ).toBe(true);
      expect(sectionOf(s.path)?.key, s.path).toBe(s.key);
    }
    expect(active.filter((s) => !PRIMARY_NAV_KEYS.has(s.key))).toHaveLength(12);
    expect(menuHtml).not.toContain('tools-footer');
  });

  it('三组按登记的显式顺序渲染，有标题与任务说明且去重后组内图标互不重复', () => {
    const html = home();
    for (const groups of [HOME_GROUPS, TOOL_GROUPS]) {
      expect(groups.map((group) => group.title)).toEqual(['战斗模拟', '经济与建造', '资料与对比']);
      expect(groups.map((group) => group.sections.map((section) => section.key))).toEqual([
        ['duel', 'simulator', 'siege', 'garrison-healing'],
        ['sandbox', 'production', 'eco-payoff', 'construction', 'relic-income', 'market'],
        ['compare', 'dashboard', 'civs', 'units', 'buildings', 'techs', 'maps', 'bonuses'],
      ]);
      for (const group of groups) {
        expect(group.desc.length).toBeGreaterThan(0);
        expect(group.sections.length).toBeGreaterThan(0);
        expect(html).toContain(group.title);
        for (const s of group.sections) expect(s.group, s.key).toBe(group.key);
        const deduped = group.sections.filter((s) => !PRIMARY_NAV_KEYS.has(s.key));
        const icons = deduped.map((s) => s.icon);
        expect(new Set(icons).size, `${group.key} 组内图标不应重复: ${icons.join(', ')}`).toBe(icons.length);
      }
      const keys = groups.flatMap((group) => group.sections.map((s) => s.key));
      expect(new Set(keys).size).toBe(keys.length);
    }

    const economy = HOME_GROUPS.find((g) => g.key === 'economy')!;
    expect(economy.subgroups?.map((sg) => [sg.key, sg.title, sg.sections.map((s) => s.key)])).toEqual([
      ['capacity', '沙盘与产能', ['sandbox', 'production', 'eco-payoff']],
      ['build-gold', '建造与金流', ['construction', 'relic-income', 'market']],
    ]);
    const drawerEconomy = economy.sections.filter((s) => !PRIMARY_NAV_KEYS.has(s.key) && !QUICK_TOOL_KEYS.includes(s.key));
    expect(splitGroupSubgroups(economy, drawerEconomy)?.map((sg) => [sg.key, sg.sections.map((s) => s.key)])).toEqual([
      ['capacity', ['eco-payoff']],
      ['build-gold', ['construction', 'relic-income', 'market']],
    ]);
    expect(splitGroupSubgroups(HOME_GROUPS[0]!, HOME_GROUPS[0]!.sections)).toBeNull();
  });

  it('全局搜索空态 6 项直达列表从登记表单源派生且全部已上线', () => {
    expect(SEARCH_QUICK_SECTIONS.map((s) => s.key)).toEqual(['sandbox', 'duel', 'production', 'simulator', 'compare', 'civs']);
    for (const s of SEARCH_QUICK_SECTIONS) {
      expect(s.status).toBeUndefined();
      expect(s.lane).toMatch(/^(wiki|tool|secondary)$/);
    }
  });

  it('WIKI_NAV_KEYS / PRIMARY_NAV_KEYS 与常用工具 4 项单源派生且不含一级入口项', () => {
    expect([...WIKI_NAV_KEYS]).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
    expect([...PRIMARY_NAV_KEYS]).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'sandbox']);
    expect(QUICK_TOOL_KEYS).toEqual(['duel', 'production', 'simulator', 'compare']);
    expect(QUICK_TOOL_SECTIONS.map((s) => s.key)).toEqual(QUICK_TOOL_KEYS);
    for (const s of QUICK_TOOL_SECTIONS) {
      expect(s.status).toBeUndefined();
      expect(PRIMARY_NAV_KEYS.has(s.key)).toBe(false);
    }
  });

  it('ToolsMenu 抽屉态直展三组无二级按钮，首页与百科页及非工具页零展开，桌面平铺无折叠', () => {
    const renderDrawer = (path: string) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: path }, createElement(ToolsMenu, { path, drawerOpen: true })));
    const openDetailsCount = (html: string) => (html.match(/<details\b[^>]*\bopen(?:=""|(?=\s|>))/g) ?? []).length;

    for (const path of ['/', '/civs', '/civ/Franks', '/about-data']) {
      const html = renderDrawer(path);
      expect(html, path).not.toContain('<button');
      expect(html.match(/<details\b/g) ?? [], path).toHaveLength(3);
      expect(openDetailsCount(html), `${path} 不应展开任何工具组`).toBe(0);
    }

    const duelHtml = renderDrawer('/duel');
    expect(openDetailsCount(duelHtml)).toBe(0);

    const siegeHtml = renderDrawer('/siege');
    expect(openDetailsCount(siegeHtml)).toBe(1);
    expect(siegeHtml).toMatch(/<details\b[^>]*\bopen(?:=""|(?=\s|>))[^>]*><summary[^>]*id="tools-combat"/);

    const bonusesHtml = renderDrawer('/bonuses');
    expect(openDetailsCount(bonusesHtml)).toBe(1);
    expect(bonusesHtml).toMatch(/<details\b[^>]*\bopen(?:=""|(?=\s|>))[^>]*><summary[^>]*id="tools-reference"/);

    const desktopHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(ToolsMenu, { path: '/', drawerOpen: false })));
    expect(desktopHtml).toContain('<button');
    expect(desktopHtml).not.toContain('<details');
    expect(desktopHtml.match(/<section\b/g) ?? []).toHaveLength(3);
    expect(desktopHtml).not.toContain('tools-footer');
  });

  it('市场买卖与经济科技收益归入经济计算', () => {
    const economy = HOME_GROUPS.find((group) => group.key === 'economy')!;
    expect(economy.sections.map((s) => s.path)).toEqual(expect.arrayContaining(['/market', '/eco-payoff']));
  });

  it('退役团队页不进入主导航与首页', () => {
    expect(sectionOf('/team-bonuses')).toBeUndefined();
    expect(sectionOf('/team-fit')).toBeUndefined();
    expect(sectionOf('/team-plan')).toBeUndefined();
    expect(ALL.some((s) => s.key === 'team-bonuses' || s.key === 'team-fit' || s.key === 'team-plan')).toBe(false);
    expect(HOME_GROUPS.flatMap((group) => group.sections).some((s) => s.key === 'team-bonuses' || s.key === 'team-fit' || s.key === 'team-plan')).toBe(false);
  });

  it('规划中模块不进入首页与工具菜单', () => {
    const html = home();
    const entries = [...HOME_GROUPS, ...TOOL_GROUPS].flatMap((group) => group.sections);
    for (const s of FUTURE) {
      expect(s.status, s.key).toBe('planned');
      expect(
        entries.some((entry) => entry.key === s.key),
        s.key,
      ).toBe(false);
      expect(html, s.key).not.toContain(`href="${s.path}"`);
    }
  });

  it('navPlacement 把快捷页状态归入常用工具，沙盘归入 primary，隐藏百科与普通工具归入折叠组', () => {
    for (const path of ['/duel', '/production', '/simulator', '/compare']) {
      expect(navPlacement(path).type, path).toBe('quick');
    }
    for (const [path, type, group] of [
      ['/', 'home', null],
      ['/civs', 'wiki', null],
      ['/civ/Franks', 'wiki', null],
      ['/sandbox', 'primary', null],
      ['/about-data', 'none', null],
      ['/matchup', 'none', null],
      ['/matchup/ops1754-unknown', 'none', null],
      ['/bonuses', 'detail', 'reference'],
      ['/market', 'detail', 'economy'],
    ] as const) {
      const placement = navPlacement(path);
      expect(placement.type, path).toBe(type);
      if (group) expect(placement.type === 'detail' ? placement.group : null, path).toBe(group);
    }
  });

  it('移动抽屉分组剔除 6 个一级入口与 4 个常用工具后恰为 8 项且 href 不重复', () => {
    const html = renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(ToolsMenu, { path: '/', drawerOpen: true })));
    const hrefs = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((match) => match[1]);
    expect(hrefs).toHaveLength(8);
    expect(new Set(hrefs).size).toBe(8);
    for (const section of QUICK_TOOL_SECTIONS) expect(hrefs).not.toContain(section.path);
    expect(hrefs).not.toContain('/sandbox');
  });
});
