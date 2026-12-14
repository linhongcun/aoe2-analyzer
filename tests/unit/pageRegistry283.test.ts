import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_META } from '../../src/domain/sharePage';
import { LAZY_COMPONENTS, PAGES, PLACEMENT_ALLOWLIST, hasEntryPlacement } from '../../src/shared/nav/pageRegistry';
import { HOME_GROUPS, HOME_QUICK_SECTIONS, WIKI, WIKI_MENU_SECTIONS, sectionOf } from '../../src/shared/nav/sections';

const allow = new Set<string>(PLACEMENT_ALLOWLIST);
const generated = (path: string) => /^\/(unit|tech|building|civ|tree)\//.test(path);

describe('页面登记表 #283', () => {
  it('每条登记都有路由，路由表只从登记表生成', () => {
    const routes = readFileSync('src/app/routes.tsx', 'utf8');
    const paths = PAGES.map((page) => page.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths.every((path) => !path.includes('?'))).toBe(true);
    expect(PAGES.find((page) => page.key === 'civs')).toMatchObject({ path: '/civs' });
    expect(PAGES.find((page) => page.key === 'civs')).not.toHaveProperty('navTo');
    expect(routes).toContain('PAGE_REGISTRY.map');
    expect(routes).toContain('path="*"');
    expect(routes).not.toMatch(/path="\/[a-z]/);
    for (const page of PAGES) {
      expect(page.component || page.redirectTo || page.redirectCivTree, page.key).toBeTruthy();
    }
  });

  it('退役的 /dlc 与 /content-guide 是无元数据的声明式重定向', () => {
    const dlc = PAGES.find((page) => page.key === 'dlc')!;
    expect(dlc).toMatchObject({ path: '/dlc', kind: 'redirect', redirectTo: '/civs', entry: 'none' });
    const guide = PAGES.find((page) => page.key === 'content-guide')!;
    expect(guide).toMatchObject({ path: '/content-guide', kind: 'redirect', redirectTo: '/', entry: 'none' });
    for (const page of [dlc, guide]) {
      expect(page.component).toBeUndefined();
      expect(page.lane).toBeUndefined();
      expect(page.metaTitle).toBeUndefined();
      expect(page.redirectKeepSearch).toBeUndefined();
      expect(page.aliases).toBeUndefined();
      expect(page.searchAliases).toBeUndefined();
    }
    expect(LAZY_COMPONENTS).not.toContain('DlcView');
    expect(LAZY_COMPONENTS).not.toContain('ContentGuide');
  });

  it('退役的 /compare 是无元数据的声明式首页重定向', () => {
    const compare = PAGES.find((page) => page.key === 'compare')!;
    expect(compare).toMatchObject({ path: '/compare', kind: 'redirect', redirectTo: '/', entry: 'none' });
    expect(compare.component).toBeUndefined();
    expect(compare.lane).toBeUndefined();
    expect(compare.metaTitle).toBeUndefined();
    expect(compare.metaDescription).toBeUndefined();
    expect(compare.redirectKeepSearch).toBeUndefined();
    expect(compare.aliases).toBeUndefined();
    expect(compare.searchAliases).toBeUndefined();
    expect(LAZY_COMPONENTS).not.toContain('Compare');
    expect(PAGE_META['/compare']).toBeUndefined();
  });

  it('懒加载组件和登记表里的 component 一一对应', () => {
    const binding = readFileSync('src/app/pageRegistry.tsx', 'utf8');
    const used = new Set(PAGES.flatMap((page) => (page.component && page.component !== 'Home' ? [page.component] : [])));
    expect([...used].sort()).toEqual([...LAZY_COMPONENTS].sort());
    for (const id of LAZY_COMPONENTS) expect(binding, id).toContain(`${id}: lazy(`);
    expect(binding).toContain("component === 'Home'");
  });

  it('每条要么有首页或导航位置，要么写明 entry: none 的原因；已知缺口在允许清单', () => {
    expect([...PLACEMENT_ALLOWLIST]).toEqual(['about-data']);
    for (const page of PAGES) {
      if (allow.has(page.key)) continue;
      expect(hasEntryPlacement(page), `${page.key} 缺少入口或 entry: 'none' 的原因`).toBe(true);
    }
    const about = PAGES.find((page) => page.key === 'about-data');
    expect(about?.lane).toBeUndefined();
    expect(about?.entry).not.toBe('none');
    expect(sectionOf('/about-data')).toBeUndefined();
  });

  it('静态元数据和登记表一一对应，动态条目仍由数据生成', () => {
    const declared = PAGES.filter((page) => page.metaTitle);
    for (const page of declared) {
      expect(PAGE_META[page.path]?.title, page.path).toBe(page.metaTitle);
      expect(PAGE_META[page.path]?.description, page.path).toBe(page.metaDescription);
    }
    const declaredPaths = new Set(declared.map((page) => page.path));
    for (const path of Object.keys(PAGE_META)) {
      if (generated(path)) continue;
      expect(declaredPaths.has(path), path).toBe(true);
    }
    const script = readFileSync('scripts/page_metadata.mjs', 'utf8');
    expect(script).toContain('pageRegistry.ts');
    expect(script).not.toContain("'/market':");
    const buildsRedirect = PAGES.find((page) => page.key === 'builds-redirect');
    expect(buildsRedirect).toMatchObject({ path: '/builds', kind: 'redirect', redirectTo: '/sandbox', redirectKeepSearch: true, entry: 'none' });
    expect(PAGE_META['/builds']).toBeUndefined();
    expect(Object.keys(PAGE_META).some((path) => path.startsWith('/sandbox/'))).toBe(false);
    const legacyRoutes = PAGES.filter((page) => page.path.startsWith('/patches'));
    expect(legacyRoutes.map((page) => page.path)).toEqual(['/patches', '/patches/:id']);
    expect(legacyRoutes.every((page) => page.entry === 'none' && !page.lane)).toBe(true);
    expect(PAGE_META['/patches']).toBeUndefined();
    expect(Object.keys(PAGE_META).some((path) => path.startsWith('/patches/'))).toBe(false);
    const retiredMatchup = ['/matchup', '/matchup/scouting', '/matchup/mixed-army', '/matchup/castle-defense', '/scouting', '/mixed-army', '/castle-defense'];
    for (const path of retiredMatchup) {
      const def = PAGES.find((page) => page.path === path);
      expect(def, path).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
      expect(def?.entryReason?.trim(), path).toBeTruthy();
      expect(def?.lane, path).toBeUndefined();
      expect(def?.metaTitle, path).toBeUndefined();
      expect(def?.metaDescription, path).toBeUndefined();
      expect(def?.redirectKeepSearch, path).toBeUndefined();
      expect(PAGE_META[path], path).toBeUndefined();
    }
  });

  it('首页从分组派生，不再手写页面 key 数组', () => {
    const home = readFileSync('src/features/home/components/Home.tsx', 'utf8');
    expect(home).toContain('HOME_GROUPS.map');
    expect(home).not.toMatch(/\[(?:\s*'[/a-z0-9-]+'\s*,){2,}\s*'[/a-z0-9-]+'\s*\]/);
    expect(home).toContain('HOME_QUICK_SECTIONS.filter');
    expect(home).toContain('quickSections.map');
    expect(HOME_QUICK_SECTIONS.map((section) => section.key)).toEqual(['formations', 'production']);
    const economy = HOME_GROUPS.find((group) => group.key === 'economy')!;
    expect(economy.sections.map((section) => section.path)).toEqual(expect.arrayContaining(['/market', '/eco-payoff']));
    expect(WIKI.filter((section) => !section.hideNav).map((section) => section.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
    expect(WIKI_MENU_SECTIONS.map((section) => section.key)).toEqual(['civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']);
  });
});
