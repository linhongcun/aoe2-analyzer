import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAZY_COMPONENTS, PAGES, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';
import { navPlacement } from '../../src/shared/nav/sections';

const RETIRED = [
  ['trade-income', '/trade-income'],
  ['trade-redirect', '/trade'],
] as const;

describe('issue 1772 下线团战商路供给', () => {
  it('两条旧路由登记为单次重定向回首页且无任何入口或死元信息', () => {
    for (const [key, path] of RETIRED) {
      const page = PAGES.find((entry) => entry.key === key);
      expect(page, key).toMatchObject({ path, kind: 'redirect', redirectTo: '/', entry: 'none' });
      expect(page?.entryReason?.trim().length, key).toBeGreaterThan(0);
      for (const field of [
        'lane',
        'group',
        'label',
        'en',
        'icon',
        'desc',
        'match',
        'aliases',
        'searchAliases',
        'searchPy',
        'component',
        'metaTitle',
        'metaDescription',
        'redirectKeepSearch',
      ] as const) {
        expect(page?.[field], `${key}.${field}`).toBeUndefined();
      }
      expect(navPlacement(path), path).toEqual({ type: 'none' });
    }
  });

  it('经济分组、懒加载组件与图标登记精确收口', () => {
    const economy = SECTION_GROUPS.find((group) => group.key === 'economy');
    expect(economy?.desc).toBe('沙盘推演、产能配比、科技回本、施工、圣物与市场。');
    expect(economy?.order).toEqual(['sandbox', 'production', 'eco-payoff', 'construction', 'relic-income', 'market']);
    expect(economy?.subgroups?.find((subgroup) => subgroup.key === 'capacity')?.keys).toEqual(['sandbox', 'production', 'eco-payoff']);
    expect(economy?.subgroups?.find((subgroup) => subgroup.key === 'build-gold')?.keys).toEqual(['construction', 'relic-income', 'market']);
    expect(LAZY_COMPONENTS as readonly string[]).not.toContain('TradeIncome');
    expect(PAGES.some((page) => (page as { icon?: string }).icon === 'truck')).toBe(false);
  });

  it('派生 page-metadata 与 search-py 净删退役页，合法贸易词条不受损', () => {
    const pageMetadata = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, unknown>;
    expect(Object.keys(pageMetadata)).toHaveLength(855);
    expect(pageMetadata['/trade-income']).toBeUndefined();
    expect(pageMetadata['/market']).toBeDefined();
    expect(pageMetadata['/relic-income']).toBeDefined();

    const searchPy = JSON.parse(readFileSync('data/game/search-py.json', 'utf8')) as Record<string, unknown>;
    expect(Object.keys(searchPy)).toHaveLength(297);
    expect(searchPy['开局流程']).toBeUndefined();
    expect(searchPy['商路供给']).toBeUndefined();
    expect(searchPy['贸易单位产生的黄金 +25%']).toBeDefined();
    expect(searchPy['贸易单位不仅能产生黄金，还能额外产生 10% 的食物']).toBeDefined();
  });

  it('生产页源码摘除商路外链与非法态占位，保留三条 1v1 相关工具', () => {
    const source = readFileSync('src/features/production/Production.tsx', 'utf8');
    expect(source).not.toContain('tradeIncomeProductionHref');
    expect(source).not.toContain('按当前生产金耗规划商路供给');
    expect(source).not.toContain('修正当前生产配置后可带入商路供给');
    for (const required of [
      "{ to: '/market', label: '市场买卖预算' }",
      "civAgeRelatedItems('/eco-payoff'",
      "{ to: '/relic-income', label: '另查固定圣物收益' }",
    ]) {
      expect(source).toContain(required);
    }
  });
});
