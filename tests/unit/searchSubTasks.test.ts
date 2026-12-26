/**
 * 全局搜索 22 条直达子任务索引、别名去重、冷加载隔离与地图排序守卫（issue 2622）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { search, searchGrouped } from '../../src/domain/search';
import { SEARCH_SUB_TASKS } from '../../src/domain/searchSubTasks';
import { PAGES, PLACEMENT_ALLOWLIST, SEARCH_QUICK_KEYS } from '../../src/shared/nav/pageRegistry';
import { buildFullSearchIndex } from './searchTestIndex';

const fullIndex = buildFullSearchIndex();

describe('searchSubTasks static index & ranking guarantees (issue 2622)', () => {
  it('registers all 22 direct entries with zero heavy runtime imports and clean badges', () => {
    expect(SEARCH_SUB_TASKS).toHaveLength(22);
    const src = readFileSync('src/domain/searchSubTasks.ts', 'utf8');
    expect(src).not.toMatch(/from\s+['"][^'"]*(?:core|mapModels|sandboxMapCapability|features\/)/);

    const byId = new Map(SEARCH_SUB_TASKS.map((it) => [it.id, it]));
    expect(SEARCH_SUB_TASKS.filter((it) => it.badge === '看板')).toHaveLength(16);
    expect(byId.get('about-data')).toMatchObject({ zh: '关于数据', href: '/about-data', badge: '资料' });
    expect(byId.get('production-army-supply')).toMatchObject({ zh: '阵容补给', href: '/production?mode=army-supply', badge: '子模式' });
    expect(byId.get('sandbox-arena')).toMatchObject({ zh: '沙盘 · 竞技场', href: '/sandbox?map=arena', badge: '沙盘' });
    expect(byId.get('sandbox-black-forest')).toMatchObject({ zh: '沙盘 · 黑森林', href: '/sandbox?map=black-forest&size=1v1', badge: '沙盘' });
    expect(byId.get('sandbox-arabia')).toMatchObject({ zh: '沙盘 · 阿拉伯半岛', href: '/sandbox?map=arabia', badge: '沙盘' });
    expect(byId.get('sandbox-nomad')).toMatchObject({ zh: '沙盘 · 标准游牧', href: '/sandbox?map=nomad&size=1v1', badge: '沙盘' });
    expect(byId.get('dash-econ-farm')?.href).toBe('/dashboard?tab=economy&sub=physical#dash-econ-farm');
    expect(byId.get('dash-econ-woodline')?.href).toBe('/dashboard?tab=economy&sub=physical#dash-econ-woodline');
    for (const item of SEARCH_SUB_TASKS) {
      expect(item.en, item.id).toBe('');
      expect(item.py?.length ?? 0, item.id).toBeGreaterThan(0);
      expect(item.pyi?.length ?? 0, item.id).toBeGreaterThan(0);
      expect(item.href, item.id).not.toMatch(/v=1/);
    }
  });

  it('keeps pageRegistry free of map terms, keeps 8 dashboard aliases, 6 quick keys & about-data allowlist', () => {
    const regSrc = readFileSync('src/shared/nav/pageRegistry.ts', 'utf8');
    expect(regSrc).not.toMatch(/black-forest|黑森林|golden-swamp|salt-marsh/);
    const dash = PAGES.find((p) => p.key === 'dashboard')!;
    expect(dash.group).toBe('reference');
    expect(dash.desc).toBe('对照 2 项模型评分，查阅 4 项客观实算与资料专题。');
    expect(dash.searchAliases).toEqual(['数据看板', '策略看板', '策略数据看板', '看板', '数据洞察', 'dashboard', 'insights', 'highlights']);
    expect(SEARCH_QUICK_KEYS).toEqual(['sandbox', 'duel', 'formations', 'production', 'simulator', 'civs']);
    expect(PLACEMENT_ALLOWLIST).toEqual(['about-data']);
    expect(PAGES.find((p) => p.key === 'about-data')?.lane).toBeUndefined();
  });

  it('routes specific topic queries cleanly without falling back to default dashboard overview', () => {
    const noGoldHits = search(fullIndex, '后期缺金');
    expect(noGoldHits[0]).toMatchObject({ id: 'dash-nogold', href: '/dashboard?tab=nogold' });
    expect(noGoldHits.some((it) => it.id === 'dashboard')).toBe(false);

    for (const [q, href] of [
      ['各时代强势', '/dashboard'],
      ['满科之最', '/dashboard?tab=ceilings'],
      ['提前解锁', '/dashboard?tab=early'],
      ['经济与爆兵', '/dashboard?tab=economy'],
      ['实战冷知识', '/dashboard?tab=combat'],
      ['林线', '/dashboard?tab=economy&sub=physical#dash-econ-woodline'],
      ['关于数据', '/about-data'],
      ['阵容补给', '/production?mode=army-supply'],
      ['标准游牧', '/sandbox?map=nomad&size=1v1'],
      ['黑森林开局', '/sandbox?map=black-forest&size=1v1'],
    ] as const) {
      expect(search(fullIndex, q)[0]?.href, q).toBe(href);
    }
  });

  it('preserves encyclopedia-first ordering for maps and farm, keeping sandbox & leaderboard entries right behind', () => {
    const farm = searchGrouped(fullIndex, '农田');
    expect(farm.groups[0]?.key).toBe('entities');
    expect(farm.groups[0]?.items[0]).toMatchObject({ kind: 'building', zh: '农田' });
    expect(farm.groups.find((g) => g.key === 'pages')?.items.some((it) => it.id === 'dash-econ-farm')).toBe(true);
    expect(farm.groups.some((g) => g.key === 'bonuses')).toBe(true);

    const nomad = searchGrouped(fullIndex, '游牧');
    expect(search(fullIndex, '游牧').slice(0, 2).map((it) => `${it.kind}:${it.zh}`)).toEqual(['tech:游牧', 'map:游牧']);
    expect(nomad.groups.find((g) => g.key === 'pages')?.items[0]).toMatchObject({ id: 'sandbox-nomad', href: '/sandbox?map=nomad&size=1v1' });

    const bf = searchGrouped(fullIndex, '黑森林');
    expect(bf.groups[0]?.items[0]).toMatchObject({ kind: 'map', id: 'black-forest' });
    expect(bf.groups.find((g) => g.key === 'pages')?.items[0]).toMatchObject({ id: 'sandbox-black-forest', href: '/sandbox?map=black-forest&size=1v1' });

    const payoff = search(fullIndex, '科技回本');
    expect(payoff.some((it) => it.id === 'eco-payoff')).toBe(true);
    expect(payoff.some((it) => it.id === 'dash-econ-payoff')).toBe(true);
  });
});
