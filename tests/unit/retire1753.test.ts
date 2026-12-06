import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOrders } from '../../src/data/buildOrders';
import BuildTimelineView from '../../src/features/builds/BuildTimelineView';
import Home from '../../src/features/home/components/Home';
import { hasEntryPlacement, LAZY_COMPONENTS, PAGES, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';

afterEach(() => vi.unstubAllGlobals());

function LocationProbe() {
  const location = useLocation();
  return h('p', { 'data-t': 'loc' }, `${location.pathname}${location.search}`);
}

async function renderHomeAt(entry: string) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      h(
        MemoryRouter,
        { initialEntries: [entry] },
        h(Routes, null, h(Route, { path: '/', element: h(Home) }), h(Route, { path: '*', element: h('p', null, 'other') })),
        h(LocationProbe),
      ),
    );
  });
  return renderer;
}

describe('#1753 下线手填复盘、团战分工、开一局与开局跟练', () => {
  it('三条旧路由登记为 redirect 回首页且满足必填 entryReason，文案与正则逐字对齐', () => {
    for (const key of ['match-review', 'team-plan', 'start'] as const) {
      const page = PAGES.find((entry) => entry.key === key);
      expect(page, key).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
      expect(hasEntryPlacement(page!), key).toBe(true);
      expect(page?.entryReason?.trim().length, key).toBeGreaterThan(0);
      expect(page?.metaTitle, key).toBeUndefined();
      expect(page?.metaDescription, key).toBeUndefined();
      expect(page?.searchAliases, key).toBeUndefined();
      expect(page?.redirectKeepSearch, key).toBeUndefined();
    }
    expect([...LAZY_COMPONENTS]).not.toContain('MatchReview');
    expect([...LAZY_COMPONENTS]).not.toContain('TeamPlan');
    expect([...LAZY_COMPONENTS]).not.toContain('StartPage');

    const economyGroup = SECTION_GROUPS.find((group) => group.key === 'economy');
    const referenceGroup = SECTION_GROUPS.find((group) => group.key === 'reference');
    expect(economyGroup?.order).toContain('sandbox');
    expect(referenceGroup?.order).toEqual(['compare', 'dashboard', 'civs', 'units', 'buildings', 'techs', 'maps', 'bonuses']);

    const teamFit = PAGES.find((entry) => entry.key === 'team-fit');
    expect(teamFit).toMatchObject({ kind: 'redirect', redirectTo: '/', entry: 'none' });
    expect(teamFit?.lane).toBeUndefined();
    expect(teamFit?.metaTitle).toBeUndefined();
  });

  it('首页收到旧 sgv/sg 查询时单次 replace 就地清除并保留无关参数，不经 /start 形成循环', async () => {
    const bad = await renderHomeAt('/?sgv=1&sg=bad');
    expect(bad.root.findByProps({ 'data-t': 'loc' }).children.join('')).toBe('/');

    const repeated = await renderHomeAt('/?sgv=1&sg=a&sg=b');
    expect(repeated.root.findByProps({ 'data-t': 'loc' }).children.join('')).toBe('/');

    const keep = await renderHomeAt('/?sgv=1&sg=bad&keep=ok');
    expect(keep.root.findByProps({ 'data-t': 'loc' }).children.join('')).toBe('/?keep=ok');
  });

  it('全部 8 套开局时间线统一呈现顶部独立返回按钮与底部来源、署名及不换行假设', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => null });
    vi.stubGlobal('location', { host: 'example.test', pathname: '/' });
    expect(buildOrders).toHaveLength(8);
    for (const order of buildOrders) {
      const html = renderToStaticMarkup(h(MemoryRouter, { initialEntries: [`/builds?bo=${order.id}`] }, h(BuildTimelineView, { orders: buildOrders })));
      expect(html, order.id).toContain('class="tl-back-nav"');
      expect(html, order.id).toContain('class="tl-back-btn"');
      expect(html, order.id).toContain('返回沙盘列表');
      expect(html, order.id).not.toContain('专注跟练');
      expect(html, order.id).not.toContain('打印步骤单');
      expect(html, order.id).toContain('aria-label="开局来源与估算限制"');
      expect(html, order.id).toContain('来源与估算限制');
      expect(html, order.id).toContain('Microsoft');
      expect(html, order.id).toContain('class="tl-source-url"');
      expect(html, order.id).toContain('class="note tl-assumptions"');
      expect(html, order.id).toContain('<span class="nw">');
      if (order.id !== 'hybrid-fish-18') {
        expect(html, order.id).toContain('MIT License');
        expect(html, order.id).toContain('Mehmet Kaan Demir');
      }
      expect(html, order.id).not.toMatch(/f09ed56|src\/content\/build-orders\//);
    }
  });
});
