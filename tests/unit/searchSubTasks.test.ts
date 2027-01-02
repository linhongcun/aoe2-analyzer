/**
 * 全局搜索 13 条直达子任务、懒层 PAGE_SEARCH_EXTRAS 旧词迁移与看板去重守卫（issue 2643）。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { search, searchGrouped, score, TIER } from '../../src/domain/search';
import { PAGE_SEARCH_EXTRAS, SEARCH_SUB_TASKS } from '../../src/domain/searchSubTasks';
import { PAGES, PLACEMENT_ALLOWLIST, SEARCH_QUICK_KEYS } from '../../src/shared/nav/pageRegistry';
import { buildFullSearchIndex } from './searchTestIndex';

const fullIndex = buildFullSearchIndex();

describe('searchSubTasks static index & atomic dashboard ranking (issue 2643)', () => {
  it('registers all 28 direct entries with zero heavy runtime imports and clean badges', () => {
    expect(SEARCH_SUB_TASKS).toHaveLength(28);
    const src = readFileSync('src/domain/searchSubTasks.ts', 'utf8');
    expect(src).not.toMatch(/from\s+['"][^'"]*(?:core|mapModels|sandboxMapCapability|features\/)/);

    const byId = new Map(SEARCH_SUB_TASKS.map((it) => [it.id, it]));
    expect(SEARCH_SUB_TASKS.filter((it) => it.badge === '看板')).toHaveLength(7);
    expect(SEARCH_SUB_TASKS.filter((it) => it.badge === '战略')).toHaveLength(13);
    expect(byId.get('strategy-arena-relics')?.href).toBe('/strategy?map=arena&topic=relics');
    expect(byId.get('strategy-arena-castle-drop')).toMatchObject({
      zh: '战略 · 竞技场隔墙拍堡与破墙',
      py: 'zhanlvejingjichanggeqiangpaibaoyupoqiang',
      pyi: 'zljjcgqpbypq',
      href: '/strategy?map=arena&topic=castle-drop',
      sub: '算施工、压金与破墙时间',
    });
    expect(byId.get('strategy-arena-castle-drop')?.aliases).toEqual(expect.arrayContaining(['竞技场战略', '隔墙拍堡', '前置拍堡', '破墙']));
    expect(byId.get('strategy-arena-castle-drop')?.aliases).not.toContain('破墙攻防');
    expect(byId.get('strategy-arena-fast-imperial')).toMatchObject({
      zh: '战略 · 竞技场直帝火药推进',
      py: 'zhanlvejingjichangzhidihuoyaotuijin',
      pyi: 'zljjczdhytj',
      href: '/strategy?map=arena&topic=fast-imperial',
      sub: '算首炮何时到墙、能出多少兵、墙内金够用多久',
    });
    expect(byId.get('strategy-arena-fast-imperial')?.aliases).toEqual(
      expect.arrayContaining(['直帝', 'Fast Imperial', '土耳其直帝', '波希米亚直帝', '意大利直帝', '手推炮']),
    );
    expect(byId.get('strategy-arena-anti-fast-imperial')).toMatchObject({
      zh: '战略 · 竞技场反直帝：塔爆与破墙奇袭',
      py: 'zhanlvejingjichangfanzhiditabaoyupoqiangqixi',
      pyi: 'zljjcfzdtbypqqx',
      href: '/strategy?map=arena&topic=anti-fast-imperial',
      sub: '算首塔完工或破墙时机，比较续塔与抗箭能力',
    });
    expect(byId.get('strategy-arena-anti-fast-imperial')?.aliases).toEqual(
      expect.arrayContaining(['竞技场战略', '反直帝', '塔爆', 'Trush', '答刺罕', '火把骑兵', '破墙奇袭', '库曼冲车', '爆破兵']),
    );
    expect(byId.get('strategy-arena-flank-anti-ram')).toMatchObject({
      zh: '战略 · 竞技场边路防冲车',
      py: 'zhanlvejingjichangbianlufangchongche',
      pyi: 'zljjcblfcc',
      href: '/strategy?map=arena&topic=flank-anti-ram',
      sub: '比较边路远程拆车、破墙和骑兵驰援时间',
    });
    expect(byId.get('strategy-arena-flank-anti-ram')?.aliases).toEqual(
      expect.arrayContaining(['竞技场战略', '竞技场边路', '边路防冲车', 'Flank', '冲车', '蒙古突骑', '孟加拉战车', '中国诸葛弩', '胡斯派战车', '钦察', '首领']),
    );
    expect(byId.get('strategy-arabia-hill-control')?.href).toBe('/strategy?map=arabia&topic=hill-control');
    expect(byId.get('strategy-arabia-feudal-pressure')?.href).toBe('/strategy?map=arabia&topic=feudal-pressure');
    expect(byId.get('strategy-arabia-flank-archer')).toMatchObject({
      zh: '战略 · 阿拉伯半岛边路步弓压制',
      py: 'zhanlvealabobandaobianlubugongyazhi',
      pyi: 'zlalbbdblbgyz',
      href: '/strategy?map=arabia&topic=flank-archer',
    });
    expect(byId.get('strategy-arabia-flank-archer')?.aliases).toEqual(expect.arrayContaining(['边路步弓', '阿拉伯边路', 'Flank', '封建步弓']));
    expect(byId.get('strategy-arabia-pocket-cavalry')).toMatchObject({
      zh: '战略 · 阿拉伯半岛中路斥候与骑兵支援',
      py: 'zhanlvealabobandaozhongluchihouyuqibingzhiyuan',
      pyi: 'zlalbbdzlchyqbzy',
      href: '/strategy?map=arabia&topic=pocket-cavalry',
    });
    expect(byId.get('strategy-arabia-pocket-cavalry')?.aliases).toEqual(expect.arrayContaining(['中路斥候', '中路骑兵', '阿拉伯中路', 'Pocket']));
    expect(byId.get('strategy-black-forest-chokepoint')?.href).toBe('/strategy?map=black-forest&topic=chokepoint');
    expect(byId.get('strategy-black-forest-tree-cut')?.href).toBe('/strategy?map=black-forest&topic=tree-cut');
    expect(byId.get('strategy-nomad-dock-boom')?.href).toBe('/strategy?map=nomad&topic=dock-boom');
    expect(byId.get('strategy-nomad-close-neighbor')?.href).toBe('/strategy?map=nomad&topic=close-neighbor');
    expect(byId.get('building-garrison-healing')).toMatchObject({
      zh: '驻军回血（建筑详情）',
      href: '/building/82?tab=garrison&gmode=heal&civ=Britons&age=3',
      badge: '子任务',
    });
    expect(byId.get('building-garrison-firepower')).toMatchObject({
      zh: '驻军火力与容量（建筑详情）',
      en: '',
      py: 'zhujunhuoliyurongliangjianzhuxiangqing',
      pyi: 'zjhlyrljzxq',
      href: '/building/82?tab=garrison&civ=Britons&age=3',
      sub: '城堡 · 测算驻军容量、单兵贡献与额外箭数。',
      badge: '子任务',
    });
    expect(byId.get('building-garrison-firepower')?.aliases).toEqual(['驻军火力', '驻军箭数', '驻军容量', '箭塔箭数', '城堡箭数', '船坞驻军', '驻扎射箭', 'garrison firepower']);
    expect(PAGE_SEARCH_EXTRAS.strategy?.aliases).toContain('战略');
    expect(byId.get('about-data')).toMatchObject({ zh: '关于数据', href: '/about-data', badge: '资料' });
    expect(byId.get('production-army-supply')).toMatchObject({ zh: '阵容补给', href: '/production?mode=army-supply', badge: '子模式' });
    expect(byId.get('dash-econ-farm')?.href).toBe('/dashboards/gathering#dash-econ-farm');
    expect(byId.get('dash-econ-woodline')?.href).toBe('/dashboards/gathering#dash-econ-woodline');
    expect(byId.get('dash-nogold')?.href).toBe('/dashboards/civ-model?sub=nogold');
    for (const item of SEARCH_SUB_TASKS) {
      expect(item.en, item.id).toBe('');
      expect(item.py?.length ?? 0, item.id).toBeGreaterThan(0);
      expect(item.pyi?.length ?? 0, item.id).toBeGreaterThan(0);
      expect(item.href, item.id).not.toMatch(/v=1/);
    }
  });

  it('migrates legacy aliases & searchSub to lazy PAGE_SEARCH_EXTRAS and keeps pageRegistry clean', () => {
    const regSrc = readFileSync('src/shared/nav/pageRegistry.ts', 'utf8');
    expect(regSrc).not.toMatch(/black-forest|黑森林|golden-swamp|salt-marsh/);
    expect(SEARCH_QUICK_KEYS).toEqual(['sandbox', 'duel', 'formations', 'production', 'simulator', 'civs']);
    expect(PLACEMENT_ALLOWLIST).toEqual(['about-data']);
    expect(PAGES.find((p) => p.key === 'about-data')?.lane).toBeUndefined();
    expect(PAGE_SEARCH_EXTRAS['dash-team-bonuses']?.sub).toBe('科技树资料 · 全 56 国团队加成');

    const mech = fullIndex.find((it) => it.id === 'dash-mechanisms')!;
    const gold = fullIndex.find((it) => it.id === 'dash-gold-and-cost')!;
    expect(fullIndex.find((it) => it.id === 'relic-income')).toBeUndefined();
    expect(fullIndex.find((it) => it.id === 'garrison-healing')).toBeUndefined();
    expect(score(mech, '高倍克制与负护甲')).toBe(TIER.alias);
    expect(score(gold, '非金矿产金与圣物杠杆')).toBe(TIER.alias);
    expect(score(gold, '圣物收益')).toBe(TIER.alias);
    expect(score(gold, '圣物收入')).toBe(TIER.alias);
    expect(search(fullIndex, '圣物收益')[0]?.href).toBe('/dashboards/gold-and-cost');
    expect(search(fullIndex, '圣物收入')[0]?.href).toBe('/dashboards/gold-and-cost');
    expect(search(fullIndex, '驻军回血')[0]?.href).toBe('/building/82?tab=garrison&gmode=heal&civ=Britons&age=3');
    const firepowerHref = '/building/82?tab=garrison&civ=Britons&age=3';
    for (const q of ['驻军火力', '驻军箭数', '驻军容量', '箭塔箭数', '城堡箭数', '船坞驻军', '驻扎射箭', 'garrison firepower', 'zhujunhuoli', 'zjhl']) {
      expect(search(fullIndex, q)[0], q).toMatchObject({ id: 'building-garrison-firepower', href: firepowerHref });
    }
    expect(search(fullIndex, '驻军').slice(0, 2).map((it) => it.id)).toEqual(['building-garrison-healing', 'building-garrison-firepower']);
    const herbal = search(fullIndex, '草药');
    expect(herbal.some((it) => it.id === 'building-garrison-healing')).toBe(true);
  });

  it('routes atomic dashboard queries cleanly and deduplicates anchored parent before slicing', () => {
    for (const [q, href] of [
      ['后期缺金', '/dashboards/civ-model?sub=nogold'],
      ['满科之最', '/dashboards/ceilings'],
      ['提前解锁', '/dashboards/early-unlocks'],
      ['团队加成', '/dashboards/team-bonuses'],
      ['林线', '/dashboards/gathering#dash-econ-woodline'],
      ['关于数据', '/about-data'],
      ['阵容补给', '/production?mode=army-supply'],
      ['标准游牧', '/sandbox?map=nomad&size=1v1'],
      ['黑森林开局', '/sandbox?map=black-forest&size=1v1'],
    ] as const) {
      expect(search(fullIndex, q)[0]?.href, q).toBe(href);
    }

    const gather = searchGrouped(fullIndex, '采集与农田');
    expect(gather.groups.find((g) => g.key === 'pages')?.items.some((it) => it.href === '/dashboards/gathering')).toBe(true);

    const farm = searchGrouped(fullIndex, '农田');
    const farmPages = farm.groups.find((g) => g.key === 'pages')?.items ?? [];
    expect(farm.groups[0]?.key).toBe('entities');
    expect(farm.groups[0]?.items[0]).toMatchObject({ kind: 'building', zh: '农田' });
    expect(farmPages.some((it) => it.id === 'dash-econ-farm')).toBe(true);
    expect(farmPages.some((it) => it.href === '/dashboards/gathering')).toBe(false);

    const payoff = search(fullIndex, '科技回本');
    expect(payoff.some((it) => it.id === 'eco-payoff')).toBe(true);
    expect(payoff.some((it) => it.id === 'dash-eco-benchmarks')).toBe(true);
  });

  it('matches calibrated polyphonic pinyin for Berbers and Arbalester while keeping initials', () => {
    expect(search(fullIndex, 'boboer')[0]).toMatchObject({ kind: 'civ', zh: '柏柏尔', href: '/civ/Berbers' });
    expect(search(fullIndex, 'bbe')[0]).toMatchObject({ kind: 'civ', zh: '柏柏尔', href: '/civ/Berbers' });
    expect(search(fullIndex, 'jingnu')[0]).toMatchObject({ kind: 'unit', zh: '劲弩手', href: '/unit/492' });
    expect(search(fullIndex, 'jingnushou')[0]).toMatchObject({ kind: 'unit', zh: '劲弩手', href: '/unit/492' });
    expect(search(fullIndex, 'jns')[0]).toMatchObject({ kind: 'unit', zh: '劲弩手', href: '/unit/492' });
    expect(search(fullIndex, 'baibaier')).toHaveLength(0);
    expect(search(fullIndex, 'jinnu')).toHaveLength(0);
  });
});
