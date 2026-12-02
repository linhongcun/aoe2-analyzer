import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { loadCore } from '../../src/data';
import { search, type SearchItem } from '../../src/domain/search';
import { suggestRoutes } from '../../src/domain/routeSuggestions';
import { useSearchIndex } from '../../src/features/search/hooks';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { ALL, HOME_GROUPS } from '../../src/shared/nav/sections';

function SearchProbe() {
  return createElement('script', { dangerouslySetInnerHTML: { __html: JSON.stringify(useSearchIndex()) } });
}

describe('团队加成单一入口（#890/#1755）', () => {
  it('团队加成归入文明对比与团队分组，团队搭配和天梯只保留无元数据重定向', () => {
    const fit = PAGES.find((page) => page.key === 'team-fit');
    const bonuses = PAGES.find((page) => page.key === 'team-bonuses');
    const ladder = PAGES.find((page) => page.key === 'ladder');
    expect(fit).toMatchObject({ path: '/team-fit', kind: 'redirect', redirectTo: '/team-bonuses', entry: 'none' });
    expect(ladder).toMatchObject({ path: '/ladder', kind: 'redirect', redirectTo: '/', entry: 'none' });
    for (const page of [fit, ladder]) {
      expect(page?.lane).toBeUndefined();
      expect(page?.component).toBeUndefined();
      expect(page?.metaTitle).toBeUndefined();
      expect(page?.redirectKeepSearch).toBeUndefined();
      expect(page?.entryReason?.trim().length).toBeGreaterThan(0);
    }
    expect(bonuses).toMatchObject({
      path: '/team-bonuses',
      kind: 'page',
      lane: 'secondary',
      group: 'compare',
      label: '团队加成',
      icon: 'crown',
      component: 'TeamBonuses',
      desc: '按 1–4 名玩家文明汇总常驻团队加成与团队科技',
    });
    expect(bonuses?.searchAliases).toEqual(['团队', '团队加成汇总', '队伍加成', '四人队加成', 'team bonuses']);
    expect(bonuses?.searchEntry).toBeUndefined();
    const paths = ALL.map((section) => section.path);
    expect(paths.filter((path) => path === '/team-bonuses')).toEqual(['/team-bonuses']);
    expect(paths).not.toContain('/team-fit');
    expect(paths).not.toContain('/team-plan');
    expect(paths).not.toContain('/ladder');
    for (const group of HOME_GROUPS) {
      const groupPaths = group.sections.map((section) => section.path);
      expect(groupPaths.filter((path) => path === '/team-bonuses').length).toBe(group.key === 'compare' ? 1 : 0);
      expect(groupPaths).not.toContain('/team-fit');
      expect(groupPaths).not.toContain('/team-plan');
      expect(groupPaths).not.toContain('/ladder');
    }
    const compare = readFileSync('src/features/compare/components/Compare.tsx', 'utf8');
    expect(compare).toContain('查看这两个文明的团队加成来源');
    expect(compare).toContain('/team-bonuses?');
  });

  it('六个保留搜索词命中团队加成，三个下线词不再命中旧页，404 建议指向团队加成', async () => {
    await loadCore();
    const html = renderToStaticMarkup(createElement(SearchProbe));
    const items: SearchItem[] = JSON.parse(html.slice('<script>'.length, -'</script>'.length));
    expect(items.filter((item) => item.kind === 'page' && item.href === '/team-bonuses')).toHaveLength(1);
    expect(items.some((item) => item.href === '/team-fit' || item.href === '/ladder')).toBe(false);
    for (const query of ['团队', '团队加成', '团队加成汇总', '队伍加成', '四人队加成', 'team bonuses']) {
      expect(search(items, query)[0]?.href, query).toBe('/team-bonuses');
    }
    for (const query of ['文明搭配', 'team fit', '天梯数据']) {
      expect(
        search(items, query).some((item) => item.href === '/team-fit' || item.href === '/ladder'),
        query,
      ).toBe(false);
    }
    const suggestions = suggestRoutes('/team-fitt', ALL);
    expect(suggestions.map((item) => item.label)).toEqual(['团队加成']);
    expect(suggestions.map((item) => item.path)).toEqual(['/team-bonuses']);
    expect(suggestRoutes('/ladderr', ALL).some((item) => item.path === '/ladder')).toBe(false);
  });
});
