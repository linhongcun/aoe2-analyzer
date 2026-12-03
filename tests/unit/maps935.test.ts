import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import catalog from '../../data/game/mapCatalog.json';
import Maps from '../../src/features/maps/Maps';
import { mapMatchesQuery, selectMap } from '../../src/features/maps/mapSelection';
import {
  MAPS_LIST_HOLD_KEY,
  migrateMapListHold,
  readMapListHold,
  resolveMapSurface,
  tokenForRaw,
  withMapListHold,
  withoutMapListHold,
} from '../../src/features/maps/mapListHold';
import { PAGES } from '../../src/shared/nav/pageRegistry';

const knownIds = catalog.maps.map((map) => map.id);
const filtered = (ids: string[]) => ids;

function view(raw: string | null, ids: string[], implicitId = 'arabia') {
  return selectMap({ raw, filteredIds: filtered(ids), knownIds, implicitId });
}

function page(search = '') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/maps${search}`] }, createElement(Maps)));
}

describe('地图选择 #935', () => {
  it('空地址显示目录第一张，不改地址', () => {
    expect(knownIds[0]).toBe('arabia');
    expect(view(null, knownIds)).toEqual({ kind: 'map', id: 'arabia', replaceParam: false, implicitId: 'arabia' });
  });

  it('有效 map 原样选中', () => {
    expect(view('black-forest', knownIds)).toMatchObject({ kind: 'map', id: 'black-forest', replaceParam: false });
  });

  it('无效 map 保留判断，不回落第一张', () => {
    expect(view('not-a-map', knownIds)).toEqual({ kind: 'missing', implicitId: 'arabia' });
    expect(view('', knownIds)).toEqual({ kind: 'missing', implicitId: 'arabia' });
    expect(view('Arabia', knownIds)).toEqual({ kind: 'missing', implicitId: 'arabia' });
  });

  it('筛选淘汰当前有效图时改选结果第一张，并标记要改写参数', () => {
    expect(view('arabia', ['black-forest', 'arena'])).toEqual({
      kind: 'map',
      id: 'black-forest',
      replaceParam: true,
      implicitId: 'arabia',
    });
  });

  it('空地址被筛选淘汰时只改页内选择，不写 map', () => {
    expect(view(null, ['black-forest', 'arena'], 'arabia')).toEqual({
      kind: 'map',
      id: 'black-forest',
      replaceParam: false,
      implicitId: 'black-forest',
    });
  });

  it('没有结果时不改有效或无效参数', () => {
    expect(view('arabia', [])).toEqual({ kind: 'none', implicitId: 'arabia' });
    expect(view('not-a-map', [])).toEqual({ kind: 'missing', implicitId: 'arabia' });
    expect(view(null, [], 'arena')).toEqual({ kind: 'none', implicitId: 'arena' });
  });

  it('搜索沿用中英名、id、rm_ 前缀和英文首字母', () => {
    const forest = catalog.maps.find((map) => map.id === 'black-forest');
    expect(forest).toBeTruthy();
    for (const query of ['黑森', 'Black Forest', 'blackforest', 'BLACK-FOREST', 'BF', 'rm_black-forest']) {
      expect(mapMatchesQuery(forest!, query)).toBe(true);
    }
    expect(mapMatchesQuery(forest!, 'Holy Hollow')).toBe(false);
  });
});

describe('地图页标记 #935 / #1757', () => {
  it('登记表去掉 hideNav，资料顺序在科技之后，文案已收口为标准随机地图', () => {
    const maps = PAGES.find((item) => item.key === 'maps');
    expect(maps).toMatchObject({
      path: '/maps',
      lane: 'wiki',
      group: 'reference',
      label: '地图',
      desc: '83 张标准随机地图的预览、地形与特点',
      metaTitle: '标准随机地图',
      metaDescription: '按中英文名称、缩写或地形分类查找 83 张标准随机地图，查看预览图、地图特点、地形侦察与开局参考。',
    });
    expect(maps?.hideNav).toBeUndefined();
    const visible = PAGES.filter((item) => item.lane === 'wiki' && !item.hideNav).map((item) => item.key);
    expect(visible).toEqual(['civs', 'units', 'buildings', 'techs', 'maps']);
  });

  it('路由表没有单图路径，计数不写死目录长度', () => {
    const source = readFileSync('src/features/maps/Maps.tsx', 'utf8');
    const routes = readFileSync('src/app/routes.tsx', 'utf8');
    expect(routes).not.toMatch(/path=["']\/map\//);
    expect(source).toContain('catalog.maps.length');
    expect(source).not.toContain('83 张');
    expect(source).not.toContain('PREVIEW_LIMIT');
    expect(readFileSync('src/features/search/hooks.ts', 'utf8')).not.toContain('mapCatalog');
  });

  it('空地址渲染轻量标准随机地图目录与默认首图，彻底移除 SD3 与战术/路位噪声', () => {
    const html = page();
    expect(html).toContain('<h1>标准随机地图</h1>');
    expect(html).toContain(`<strong class="num nw">${catalog.maps.length}</strong><span>张标准随机地图</span>`);
    expect(html).toContain('图像与官方说明来自 <a href="https://app.aoe2companion.com/"');
    expect(html).not.toContain('收录 <span class="num nw">');
    expect(html).toContain('data-map-id="arabia"');
    expect(html).toContain(`${catalog.maps.length} / ${catalog.maps.length}`);
    expect(html).toContain('黑森林、Black Forest、BF');
    expect(html).toContain('<details class="map-detail-provenance">');
    expect(html).not.toMatch(/<details class="map-detail-provenance"[^>]*\sopen/);
    expect(html).not.toContain('链接里的地图不存在');
    expect(html).not.toContain('赛事地图专题（SD3');
    expect(html).not.toContain('map-sd3');
    expect(html).not.toContain('map-tactics');
    expect(html).not.toContain('map-positions');
    expect(html).not.toContain('map-tag-guide');
    expect(html).not.toContain('map-tag-topic');
    expect(html).not.toContain('map-detail-jump');
  });

  it('全部标准地图采用统一 4 层客观详情，旧战术/统计书签静默回退，无效 ID 告警', () => {
    for (const id of ['arabia', 'arena', 'nomad', 'black-forest', 'islands', 'four-lakes']) {
      const html = page(`?map=${id}`);
      const overview = html.slice(html.indexOf('class="map-overview"'), html.indexOf('class="map-detail-provenance"'));
      expect(html, id).toContain(`data-map-id="${id}"`);
      expect(overview, id).toContain('<h4>地图特点</h4>');
      expect(overview, id).toContain('<h4>地形与侦察</h4>');
      expect(overview, id).toContain('<h4>开局参考</h4>');
      expect(html, id).not.toContain('资源特点');
      expect(html, id).not.toContain('码头与渔船经济');
      expect(html, id).not.toContain('入门示例文明');
      expect(html, id).not.toContain('推荐文明');
      expect(html, id).not.toContain('路位推荐暂缺');
      expect(html, id).not.toContain('边路推荐');
      expect(html, id).not.toContain('/builds?bo=');
      expect(html, id).not.toContain('/civ/Franks');
    }

    const legacyArena = page('?map=arena&civ=Muisca&role=self&tier=framework&age=castle');
    expect(legacyArena).toContain('data-map-id="arena"');
    expect(legacyArena).not.toContain('链接里的地图不存在');

    const legacyStats = page('?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d');
    expect(legacyStats).toContain('data-map-id="arabia"');
    expect(legacyStats).not.toContain('链接里的地图不存在');

    const legacyCivOnly = page('?civ=Khmer');
    expect(legacyCivOnly).toContain('data-map-id="arabia"');
    expect(legacyCivOnly).not.toContain('链接里的地图不存在');

    for (const badId of ['not-a-map', 'sd3-thin-ice']) {
      const missing = page(`?map=${badId}`);
      expect(missing, badId).toContain('链接里的地图不存在');
      expect(missing, badId).not.toContain('data-map-id=');
      expect(missing, badId).not.toContain('aria-pressed="true"');
    }
  });
});

describe('地图目录/详情 history-state 状态机 #1681', () => {
  it('token/read/write/without 精确保留无关 history-state 键并拒绝异形状', () => {
    expect(tokenForRaw(null)).toBe('bare');
    expect(tokenForRaw('arabia')).toBe('map:arabia');
    expect(tokenForRaw('')).toBe('map:');
    const state = withMapListHold({ returnTo: '/civs', nested: { x: 1 } }, 'bare');
    expect(readMapListHold(state)).toBe('bare');
    expect(state.returnTo).toBe('/civs');
    expect(readMapListHold({ [MAPS_LIST_HOLD_KEY]: 'map:' })).toBe('map:');
    expect(readMapListHold({ [MAPS_LIST_HOLD_KEY]: 'list' })).toBeUndefined();
    expect(readMapListHold(null)).toBeUndefined();
    expect(withoutMapListHold(state)).toEqual({ returnTo: '/civs', nested: { x: 1 } });
    expect(withoutMapListHold(null)).toBeNull();
  });

  it('surface 只在 H===U 时为目录，缺失/过期/未知图均 fail-open 到详情，空结果强制目录', () => {
    expect(resolveMapSurface({ raw: null, state: null, hasDetailTarget: true })).toBe('detail');
    expect(resolveMapSurface({ raw: null, state: { [MAPS_LIST_HOLD_KEY]: 'bare' }, hasDetailTarget: true })).toBe('list');
    expect(resolveMapSurface({ raw: 'arabia', state: { [MAPS_LIST_HOLD_KEY]: 'map:arabia' }, hasDetailTarget: true })).toBe('list');
    expect(resolveMapSurface({ raw: 'arabia', state: { [MAPS_LIST_HOLD_KEY]: 'bare' }, hasDetailTarget: true })).toBe('detail');
    expect(resolveMapSurface({ raw: 'not-a-map', state: null, hasDetailTarget: true })).toBe('detail');
    expect(resolveMapSurface({ raw: null, state: { [MAPS_LIST_HOLD_KEY]: 'bare' }, hasDetailTarget: false })).toBe('list');
  });

  it('migrateMapListHold 只在 token 匹配时原子迁移；过期删除、无 hold 原样返回且保留其他键', () => {
    const unrelated = { returnTo: '/duel' };
    expect(migrateMapListHold(unrelated, 'map=arabia', 'map=arena')).toBe(unrelated);

    const bare = withMapListHold(unrelated, 'bare');
    const migratedBare = migrateMapListHold(bare, '', 'map=arabia&civ=Khmer') as Record<string, unknown>;
    expect(readMapListHold(migratedBare)).toBe('map:arabia');
    expect(migratedBare.returnTo).toBe('/duel');

    const explicit = withMapListHold(unrelated, 'map:arabia');
    const migrated = migrateMapListHold(explicit, new URLSearchParams('map=arabia'), new URLSearchParams('map=arena')) as Record<string, unknown>;
    expect(readMapListHold(migrated)).toBe('map:arena');

    const expired = migrateMapListHold(explicit, 'map=black-forest', 'map=arena') as Record<string, unknown>;
    expect(readMapListHold(expired)).toBeUndefined();
    expect(expired.returnTo).toBe('/duel');
  });

  it('SSR 按当前历史项 H/U 输出 is-detail/is-list，不做视口分支', () => {
    expect(page()).toContain('map-guide is-detail');
    const bareList = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: [{ pathname: '/maps', state: { [MAPS_LIST_HOLD_KEY]: 'bare', other: 1 } }] }, createElement(Maps)),
    );
    expect(bareList).toContain('map-guide is-list');
    const explicitList = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: [{ pathname: '/maps', search: '?map=arabia', state: { [MAPS_LIST_HOLD_KEY]: 'map:arabia' } }] },
        createElement(Maps),
      ),
    );
    expect(explicitList).toContain('map-guide is-list');
    const stale = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: [{ pathname: '/maps', search: '?map=arabia', state: { [MAPS_LIST_HOLD_KEY]: 'map:arena' } }] },
        createElement(Maps),
      ),
    );
    expect(stale).toContain('map-guide is-detail');
  });
});
