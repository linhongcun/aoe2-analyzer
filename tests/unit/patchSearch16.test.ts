import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore } from '../../src/data';
import { PATCH_SEARCH_ITEMS } from '../../src/domain/patchSearch';
import { useSearchIndex } from '../../src/features/search/hooks';
import { search, withSearchPy, type SearchItem } from '../../src/domain/search';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { ALL, HOME_GROUPS } from '../../src/shared/nav/sections';
it('新增页面不能挤掉短拼音保留的文明/单位；精确搜页面仍可直达', () => {
  const text: SearchItem[] = Array.from({ length: 30 }, (_, i) => ({
    kind: 'tech',
    id: 'text' + i,
    zh: '英文命中' + i,
    en: 'Ballistics ' + i,
    href: '/tech/' + i,
    sub: '',
  }));
  const entities: SearchItem[] = ['柏柏尔', '拜占庭', '保加利亚', '豹勇士', '百夫长'].map((zh, i) => ({
    kind: i < 3 ? 'civ' : 'unit',
    id: 'entity' + i,
    zh,
    en: 'entity' + i,
    py: 'ba' + i,
    href: '/unit/' + i,
    sub: '',
  }));
  const page = withSearchPy({
    kind: 'page',
    id: 'patches',
    zh: '版本更新',
    en: 'Update History',
    href: '/patches',
    sub: '',
    aliases: ['更新历史', '版本补丁', '补丁', '版本档案'],
  });
  const ids = (items: SearchItem[]) =>
    search(items, 'ba')
      .filter((x) => x.id.startsWith('entity'))
      .map((x) => x.id);
  expect(ids([...text, ...entities, page])).toEqual(ids([...text, ...entities]));
  expect(ids([...text, ...entities, page])).toHaveLength(5);
  expect(search([...text, ...entities, page], '更新历史')[0]?.id).toBe('patches');
  expect(search([...text, ...entities, page], 'gengxin')[0]?.id).toBe('patches');
  expect(page.altPy).toEqual([
    { py: 'gengxinlishi', pyi: 'gxls' },
    { py: 'banbenbuding', pyi: 'bbbd' },
    { py: 'buding', pyi: 'bd' },
    { py: 'banbendangan', pyi: 'bbda' },
  ]);
  const seeded = withSearchPy({ ...page, altPy: [{ py: 'gengxinlishi', pyi: 'gxls' }] });
  expect(seeded.altPy).toEqual(page.altPy);
});

describe('#1683 搜索子页、子模式与补丁直达', () => {
  let items: SearchItem[];
  function Probe() {
    return createElement('script', { dangerouslySetInnerHTML: { __html: JSON.stringify(useSearchIndex()) } });
  }
  beforeAll(async () => {
    await loadCore();
    const html = renderToStaticMarkup(createElement(Probe));
    items = JSON.parse(html.slice('<script>'.length, -'</script>'.length));
  });

  it('五个独立子页只进搜索，不进首页和导航分组', () => {
    for (const key of ['team-bonuses', 'team-plan', 'mixed-army', 'castle-defense', 'scouting']) {
      const page = PAGES.find((entry) => entry.key === key)!;
      expect(page.searchEntry, key).toBe(true);
      expect(page.label, key).toBeTruthy();
      expect(page.en, key).toBeTruthy();
      expect(page.icon, key).toBeTruthy();
      expect(page.desc, key).toBeTruthy();
      expect(page.match, key).toBeTruthy();
      expect(
        ALL.some((section) => section.key === key),
        key,
      ).toBe(false);
      expect(
        HOME_GROUPS.flatMap((group) => group.sections).some((section) => section.key === key),
        key,
      ).toBe(false);
      expect(
        items.some((item) => item.kind === 'page' && item.id === key && item.href === page.path),
        key,
      ).toBe(true);
    }
  });

  it('六个查询子模式与别名排序满足验收，研究费用恰好两项', () => {
    expect(search(items, '混编')[0]?.href).toBe('/duel?m=mix');
    expect(search(items, '混编对战')[0]?.href).toBe('/duel?m=mix');
    expect(search(items, '混兵情境')[0]?.href).toBe('/matchup/mixed-army');
    expect(search(items, '混兵')[0]?.href).toBe('/matchup/mixed-army');
    expect(search(items, '海战评估')[0]?.href).toBe('/compare?theater=naval#compare-eval');
    const expense = search(items, '研究费用').map((item) => item.href);
    expect(expense).toHaveLength(2);
    expect(expense).toEqual(expect.arrayContaining(['/production?mode=army-cost', '/simulator']));
    for (const [query, href] of [
      ['训练总价', '/production?mode=train-total'],
      ['阵容新增费用', '/production?mode=army-cost'],
      ['跨文明训练对照', '/production?mode=train-compare&v=1&unit=38&age=3&n=10'],
      ['持续生产', '/production'],
      ['城堡前置应对', '/matchup/castle-defense'],
      ['侦察辨析', '/matchup/scouting'],
      ['团队加成', '/team-bonuses'],
      ['团战分工', '/team-plan'],
    ] as const) {
      expect(search(items, query)[0]?.href, query).toBe(href);
    }
  });

  it('五条补丁轻量索引按标题规则直达，父页面在宽泛查询中保持第一', () => {
    expect(PATCH_SEARCH_ITEMS.map((item) => item.href)).toEqual(['/patches/188329', '/patches/185872', '/patches/125283', '/patches/81058', '/patches/66692']);
    expect(PATCH_SEARCH_ITEMS.find((item) => item.href === '/patches/81058')).toMatchObject({
      displayZh: '补丁 81058',
      sub: '软甲引入与步兵、文明平衡调整 · 2023-04-11',
      badge: '补丁',
    });
    expect(PATCH_SEARCH_ITEMS.find((item) => item.href === '/patches/188329')).toMatchObject({ zh: 'DE Update 188329', displayZh: undefined });
    for (const query of ['188329', '补丁188329', '补丁 188329']) expect(search(items, query)[0]?.href, query).toBe('/patches/188329');
    for (const query of ['更新历史', '版本补丁', '补丁', '版本档案', '版本更新', 'gengxin', 'buding', 'banben']) expect(search(items, query)[0]?.href, query).toBe('/patches');
  });

  it('代表性拼音直达子模式与子页', () => {
    for (const [query, href] of [
      ['cxsc', '/production'],
      ['xlzj', '/production?mode=train-total'],
      ['zrxzfy', '/production?mode=army-cost'],
      ['hbdz', '/duel?m=mix'],
      ['tdjc', '/team-bonuses'],
    ] as const) {
      expect(search(items, query)[0]?.href, query).toBe(href);
    }
  });
});
