import { describe, expect, it } from 'vitest';
import { BONUS_INLINE_LIMIT, searchGrouped, SEARCH_EXPAND_STEP, type SearchItem } from '../../src/domain/search';
import { buildFullSearchIndex } from './searchTestIndex';

describe('Global search batch expansion and zero-shown group recovery', () => {
  const fullIndex = buildFullSearchIndex();

  it('expands encyclopedia entries in fixed steps with stable prefixes and decoupled bonuses', () => {
    expect(SEARCH_EXPAND_STEP).toBe(30);
    const extra = (q: string, key: 'pages' | 'entities', amount: number) => searchGrouped(fullIndex, q, 30, BONUS_INLINE_LIMIT, { [key]: amount });
    const group = (res: ReturnType<typeof searchGrouped>, key: 'pages' | 'entities' | 'bonuses') => res.groups.find((g) => g.key === key)!;
    const ids = (items: SearchItem[]) => items.map((x) => `${x.kind}:${x.id}`);

    const initial = searchGrouped(fullIndex, '骑');
    const initialEntities = group(initial, 'entities');
    expect([initialEntities.shown, initialEntities.total]).toEqual([29, 67]);
    const once = extra('骑', 'entities', SEARCH_EXPAND_STEP);
    const onceEntities = group(once, 'entities');
    expect([onceEntities.shown, onceEntities.total]).toEqual([59, 67]);
    expect(ids(onceEntities.items.slice(0, 29))).toEqual(ids(initialEntities.items));
    expect(onceEntities.items[30]?.zh).toBe('重装黑光铠骑兵');
    expect(onceEntities.items.slice(31, 35).map((x) => x.zh)).toEqual(['西帕希骑兵', '斡鲁朵骑兵', '王家敕令骑兵', '阿兹瑙里骑兵']);
    expect(onceEntities.items.filter((x) => x.zh === '战车').map((x) => x.href)).toEqual(['/unit/1962', '/unit/1759']);
    expect(group(once, 'bonuses')).toEqual(group(initial, 'bonuses'));
    expect(once.bonusMore).toEqual(initial.bonusMore);
    expect(once.groups.map((g) => g.key)).toEqual(initial.groups.map((g) => g.key));

    const twice = extra('骑', 'entities', SEARCH_EXPAND_STEP * 2);
    const twiceEntities = group(twice, 'entities');
    expect([twiceEntities.shown, twiceEntities.total]).toEqual([67, 67]);
    expect(twiceEntities.items[60]?.zh).toBe('攻城战象');
    expect(ids(twiceEntities.items.slice(0, 59))).toEqual(ids(onceEntities.items));
    expect(group(twice, 'bonuses')).toEqual(group(initial, 'bonuses'));
    expect(twice.bonusMore).toEqual(initial.bonusMore);

    for (const [q, total] of [
      ['船', 31],
      ['弓', 37],
      ['精锐', 73],
    ] as const) {
      const opened = extra(q, 'entities', SEARCH_EXPAND_STEP * 2);
      const entities = group(opened, 'entities');
      expect([entities.shown, entities.total], q).toEqual([total, total]);
    }
    const war = extra('战', 'entities', SEARCH_EXPAND_STEP);
    expect([group(war, 'entities').shown, group(war, 'entities').total]).toEqual([45, 169]);
    const a = extra('a', 'entities', SEARCH_EXPAND_STEP);
    expect([group(a, 'entities').shown, group(a, 'entities').total]).toEqual([59, 411]);
    for (const [q, total] of [
      ['战', 169],
      ['a', 411],
    ] as const) {
      let prior = group(searchGrouped(fullIndex, q), 'entities').shown;
      for (let batch = 1; prior < total; batch++) {
        const entities = group(extra(q, 'entities', SEARCH_EXPAND_STEP * batch), 'entities');
        expect(entities.shown - prior, `${q} batch ${batch}`).toBeLessThanOrEqual(SEARCH_EXPAND_STEP);
        prior = entities.shown;
      }
      expect(prior, q).toBe(total);
    }

    const p0 = searchGrouped(fullIndex, 'p');
    expect([group(p0, 'entities').shown, group(p0, 'entities').total]).toEqual([27, 112]);
    expect([group(extra('p', 'entities', SEARCH_EXPAND_STEP * 2), 'entities').shown, group(p0, 'entities').total]).toEqual([87, 112]);
    expect([group(extra('p', 'entities', SEARCH_EXPAND_STEP * 3), 'entities').shown, group(p0, 'entities').total]).toEqual([112, 112]);
  });

  it('restores zero-shown primary groups and expands pages independently without moving other groups', () => {
    const extra = (q: string, key: 'pages' | 'entities', amount: number) => searchGrouped(fullIndex, q, 30, BONUS_INLINE_LIMIT, { [key]: amount });
    const group = (res: ReturnType<typeof searchGrouped>, key: 'pages' | 'entities' | 'bonuses') => res.groups.find((g) => g.key === key)!;

    // Zero-shown group recovery (issue 2622: h and w remain 0-shown after adding dashboard sub-task entries).
    const zero = searchGrouped(fullIndex, 'h');
    expect(zero.groups.map((g) => g.key)).toEqual(['entities', 'pages', 'bonuses']);
    expect(group(zero, 'pages').items).toEqual([]);
    expect([group(zero, 'pages').shown, group(zero, 'pages').total]).toEqual([0, 10]);
    expect([group(zero, 'entities').shown, group(zero, 'entities').total]).toEqual([30, 195]);
    const openedZero = extra('h', 'pages', SEARCH_EXPAND_STEP);
    expect([group(openedZero, 'pages').shown, group(openedZero, 'pages').total]).toEqual([10, 10]);
    expect(group(openedZero, 'entities')).toEqual(group(zero, 'entities'));
    expect(group(openedZero, 'bonuses')).toEqual(group(zero, 'bonuses'));
    expect(openedZero.bonusMore).toEqual(zero.bonusMore);
    expect(openedZero.groups.map((g) => g.key)).toEqual(zero.groups.map((g) => g.key));

    const wZero = searchGrouped(fullIndex, 'w');
    expect([group(wZero, 'pages').shown, group(wZero, 'pages').total]).toEqual([0, 4]);
    const wOpen = extra('w', 'pages', SEARCH_EXPAND_STEP);
    expect([group(wOpen, 'pages').shown, group(wOpen, 'pages').total]).toEqual([4, 4]);
    expect(group(wOpen, 'entities')).toEqual(group(wZero, 'entities'));

    const bing = searchGrouped(fullIndex, '兵');
    expect(bing.groups.map((g) => g.key)).toEqual(['entities', 'pages', 'bonuses']);
    expect([group(bing, 'pages').shown, group(bing, 'pages').total]).toEqual([4, 10]);
    expect([group(bing, 'entities').shown, group(bing, 'entities').total]).toEqual([26, 115]);
    const bingOpen = extra('兵', 'pages', SEARCH_EXPAND_STEP);
    expect(group(bingOpen, 'pages').items.map((x) => x.zh)).toEqual([
      '回本与爆兵',
      '双建筑爆兵对比',
      '无粮兵与免金科技',
      '战略 · 阿拉伯半岛中路斥候与骑兵支援',
      '阵容推荐',
      '训练总价',
      '混编对战',
      '后期缺金榜',
      '时代与缺金模型',
      '战略 · 竞技场反直帝：塔爆与破墙奇袭',
    ]);
    expect([group(bingOpen, 'pages').shown, group(bingOpen, 'pages').total]).toEqual([10, 10]);
    expect(group(bingOpen, 'entities')).toEqual(group(bing, 'entities'));
    expect(group(bingOpen, 'bonuses')).toEqual(group(bing, 'bonuses'));
    expect(bingOpen.bonusMore).toEqual(bing.bonusMore);
    expect(bingOpen.groups.map((g) => g.key)).toEqual(bing.groups.map((g) => g.key));

    const s0 = searchGrouped(fullIndex, 's');
    expect([group(s0, 'pages').shown, group(s0, 'pages').total]).toEqual([4, 31]);
    expect([group(s0, 'entities').shown, group(s0, 'entities').total]).toEqual([26, 302]);
    const sOpen = extra('s', 'pages', SEARCH_EXPAND_STEP);
    expect([group(sOpen, 'pages').shown, group(sOpen, 'pages').total]).toEqual([31, 31]);
    expect(group(sOpen, 'entities')).toEqual(group(s0, 'entities'));
    const sEntitiesOpen = extra('s', 'entities', SEARCH_EXPAND_STEP);
    const sBoth = searchGrouped(fullIndex, 's', 30, BONUS_INLINE_LIMIT, { pages: SEARCH_EXPAND_STEP, entities: SEARCH_EXPAND_STEP });
    expect(group(sBoth, 'pages')).toEqual(group(sOpen, 'pages'));
    expect(group(sBoth, 'entities')).toEqual(group(sEntitiesOpen, 'entities'));
    expect(group(sBoth, 'bonuses')).toEqual(group(s0, 'bonuses'));
    expect(sBoth.bonusMore).toEqual(s0.bonusMore);
    const ar0 = searchGrouped(fullIndex, 'ar');
    expect([group(ar0, 'pages').shown, group(ar0, 'pages').total]).toEqual([1, 10]);
    const arOpen = extra('ar', 'pages', SEARCH_EXPAND_STEP);
    expect([group(arOpen, 'pages').shown, group(arOpen, 'pages').total]).toEqual([10, 10]);

    const synthetic: SearchItem[] = [
      ...Array.from({ length: 30 }, (_, i) => ({ kind: 'page' as const, id: `p${i}`, zh: `x页${i}`, en: `xpage${i}`, href: `/p${i}`, sub: '' })),
      ...Array.from({ length: 5 }, (_, i) => ({ kind: 'unit' as const, id: `u${i}`, zh: `x兵${i}`, en: `xunit${i}`, href: `/u${i}`, sub: '' })),
    ];
    const reverseZero = searchGrouped(synthetic, 'x');
    expect([group(reverseZero, 'entities').shown, group(reverseZero, 'entities').total]).toEqual([0, 5]);
    const reverseOpen = searchGrouped(synthetic, 'x', 30, BONUS_INLINE_LIMIT, { entities: SEARCH_EXPAND_STEP });
    expect([group(reverseOpen, 'entities').shown, group(reverseOpen, 'entities').total]).toEqual([5, 5]);
    expect(group(reverseOpen, 'pages').items.map((x) => x.id)).toEqual(group(reverseZero, 'pages').items.map((x) => x.id));

    const pyPool: SearchItem[] = [
      ...Array.from({ length: 32 }, (_, i) => ({ kind: 'unit' as const, id: `txt${i}`, zh: `单位${i}`, en: `abUnit${i}`, href: `/unit/${i}`, sub: '' })),
      ...Array.from({ length: 8 }, (_, i) => ({
        kind: 'unit' as const,
        id: `py${i}`,
        zh: `拼音单位${i}`,
        en: `other${i}`,
        href: `/unit/100${i}`,
        sub: '',
        py: `abpy${i}`,
      })),
    ];
    const pyInitial = searchGrouped(pyPool, 'ab');
    const pyOpen = searchGrouped(pyPool, 'ab', 30, BONUS_INLINE_LIMIT, { entities: SEARCH_EXPAND_STEP });
    expect(
      group(pyOpen, 'entities')
        .items.slice(0, 30)
        .map((x) => x.id),
    ).toEqual(group(pyInitial, 'entities').items.map((x) => x.id));
    expect(new Set(group(pyOpen, 'entities').items.map((x) => x.id)).size).toBe(group(pyOpen, 'entities').items.length);
  });
});
