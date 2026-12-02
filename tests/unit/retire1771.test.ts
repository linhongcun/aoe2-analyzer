import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { loadCore } from '../../src/data';
import { search, type SearchItem } from '../../src/domain/search';
import { suggestRoutes } from '../../src/domain/routeSuggestions';
import { useSearchIndex } from '../../src/features/search/hooks';
import { LAZY_COMPONENTS, PAGES } from '../../src/shared/nav/pageRegistry';
import { ALL, HOME_GROUPS } from '../../src/shared/nav/sections';

function SearchProbe() {
  return createElement('script', { dangerouslySetInnerHTML: { __html: JSON.stringify(useSearchIndex()) } });
}

describe('团队加成汇总页退役收口（#1771）', () => {
  it('团队加成与团队搭配只保留回首页重定向，不进入懒加载、导航或首页', () => {
    const fit = PAGES.find((page) => page.key === 'team-fit');
    const bonuses = PAGES.find((page) => page.key === 'team-bonuses');
    const ladder = PAGES.find((page) => page.key === 'ladder');
    const plan = PAGES.find((page) => page.key === 'team-plan');
    for (const page of [fit, bonuses, ladder, plan]) {
      expect(page, page?.key).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
      expect(page?.lane).toBeUndefined();
      expect(page?.component).toBeUndefined();
      expect(page?.metaTitle).toBeUndefined();
      expect(page?.redirectKeepSearch).toBeUndefined();
      expect(page?.entryReason?.trim().length).toBeGreaterThan(0);
    }
    expect(LAZY_COMPONENTS).not.toContain('TeamBonuses');
    const paths = ALL.map((section) => section.path);
    expect(paths).not.toContain('/team-bonuses');
    expect(paths).not.toContain('/team-fit');
    expect(paths).not.toContain('/team-plan');
    expect(paths).not.toContain('/ladder');
    expect(HOME_GROUPS.flatMap((group) => group.sections).some((section) => section.key.startsWith('team-'))).toBe(false);
  });

  it('旧团队词不产生团队汇总页搜索项，404 建议也不复活旧页', async () => {
    await loadCore();
    const html = renderToStaticMarkup(createElement(SearchProbe));
    const items: SearchItem[] = JSON.parse(html.slice('<script>'.length, -'</script>'.length));
    expect(items.some((item) => item.href === '/team-bonuses' || item.href === '/team-fit' || item.href === '/ladder')).toBe(false);
    for (const query of ['团队', '团队加成', '团队加成汇总', '队伍加成', '四人队加成', 'team bonuses']) {
      expect(search(items, query).some((item) => item.href === '/team-bonuses'), query).toBe(false);
    }
    expect(search(items, '文明对比')[0]?.href).toBe('/compare');
    expect(search(items, '文明加成')[0]?.href).toBe('/bonuses');
    for (const bad of ['/team-fitt', '/team-bonuse']) {
      expect(suggestRoutes(bad, ALL).some((item) => item.path === '/team-bonuses'), bad).toBe(false);
    }
    expect(suggestRoutes('/ladderr', ALL).some((item) => item.path === '/ladder')).toBe(false);
    expect(suggestRoutes('/compar', ALL)[0]?.path).toBe('/compare');
  });
});
