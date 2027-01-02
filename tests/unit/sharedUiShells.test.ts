import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEntityCatalogController } from '../../src/shared/hooks/useEntityCatalogController';
import { BuildingIcon, CivIcon, TechIcon, UnitIcon } from '../../src/shared/ui/art';
import { CalculatorPageShell } from '../../src/shared/ui/CalculatorPageShell';
import { AnchorJumpNav, ExpandableRankCard, SectionFrame, SliceStateGuard } from '../../src/shared/ui/DashboardSectionShell';
import { EntityCatalogPage } from '../../src/shared/ui/EntityCatalogPage';
import { focusCalculatorControl } from '../../src/shared/ui/ToolShell';
import {
  captureEntityReturnSnapshot,
  consumeEntityReturnSnapshot,
  makeEntityReturnState,
  readLiveEntityBreadcrumbReturn,
} from '../../src/shared/utils/entityCatalogReturn';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

let mounted: ReactTestRenderer | null = null;
afterEach(() => {
  if (mounted) {
    act(() => mounted?.unmount());
    mounted = null;
  }
  vi.unstubAllGlobals();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

const renderInRouter = (node: ReturnType<typeof createElement>, initialEntry = '/eco-payoff') => {
  act(() => {
    mounted = create(createElement(MemoryRouter, { initialEntries: [initialEntry] }, node));
  });
  return mounted!;
};

describe('CalculatorPageShell 与 focusCalculatorControl', () => {
  it('覆盖加载态、错误重试、gridChildren 紧凑重排与 bodyOverride 锁定态', () => {
    const onRetry = vi.fn();
    const tree = renderInRouter(
      createElement(CalculatorPageShell, {
        className: 'eco-payoff',
        loadingTestId: 'eco-payoff-loading',
        header: { kicker: 'ECO', title: '经济科技收益' },
        loadState: { status: 'loading', label: '正在读取…' },
      }),
    );
    expect(tree.root.findByProps({ 'data-testid': 'eco-payoff-loading' })).toBeTruthy();
    expect(tree.root.findByProps({ role: 'status' }).children.join('')).toContain('正在读取…');

    act(() => tree.update(createElement(MemoryRouter, { initialEntries: ['/eco-payoff'] }, createElement(CalculatorPageShell, {
      className: 'eco-payoff', header: { title: '经济科技收益' },
      loadState: { status: 'error', title: '加载异常', retryLabel: '再试一次', onRetry },
    }))));
    act(() => tree.root.findByType('button').props.onClick());
    expect(onRetry).toHaveBeenCalledTimes(1);

    act(() => tree.update(createElement(MemoryRouter, { initialEntries: ['/siege'] }, createElement(CalculatorPageShell, {
      className: 'siege-page', pageTestId: 'siege-page', header: { title: '攻城耗时' }, gridClassName: 'siege-grid',
      gridChildren: createElement('div', { 'data-testid': 'compact-3-slot' }, '三节点重排'),
      form: createElement('div', { 'data-testid': 'ignored-form' }),
      result: createElement('div', { 'data-testid': 'ignored-result' }),
    }))));
    expect(tree.root.findByProps({ 'data-testid': 'compact-3-slot' })).toBeTruthy();
    expect(tree.root.findAllByProps({ 'data-testid': 'ignored-form' })).toHaveLength(0);

    act(() => tree.update(createElement(MemoryRouter, { initialEntries: ['/market'] }, createElement(CalculatorPageShell, {
      className: 'market-page', pageTestId: 'market-page', header: { title: '市场买卖' },
      bodyOverride: createElement('section', { 'data-testid': 'market-locked-body' }, '链接损坏'),
      form: createElement('div', { 'data-testid': 'skipped-form' }),
    }))));
    expect(tree.root.findByProps({ 'data-testid': 'market-locked-body' })).toBeTruthy();
    expect(tree.root.findAllByProps({ className: 'tool-grid' })).toHaveLength(0);
  });

  it('manualShare 自动 focus+select，focusCalculatorControl 支持回退 ID 与高亮属性', () => {
    const focus = vi.fn();
    const select = vi.fn();
    act(() => {
      mounted = create(
        createElement(MemoryRouter, { initialEntries: ['/eco-payoff'] }, createElement(CalculatorPageShell, {
          className: 'eco-payoff', header: { title: '经济科技收益' },
          manualShare: { label: '方案链接', value: 'https://example.test/#/eco-payoff?a=1', textarea: true },
          form: createElement('div', null, '条件'), result: createElement('div', null, '结果'),
        })),
        { createNodeMock: (el) => (el.type === 'div' && el.props.className === 'calc-shell-manual' ? { querySelector: () => ({ focus, select }) } : null) },
      );
    });
    expect(focus).toHaveBeenCalledTimes(1);
    expect(select).toHaveBeenCalledTimes(1);

    const attrs = new Map<string, string>();
    const listeners = new Map<string, () => void>();
    const ctrlFocus = vi.fn();
    const scrollIntoView = vi.fn();
    const mockTarget = {
      matches: () => true, scrollIntoView, focus: ctrlFocus,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      addEventListener: (ev: string, fn: () => void) => listeners.set(ev, fn),
    };
    vi.stubGlobal('document', { getElementById: (id: string) => (id === 'fallback-civ' ? mockTarget : null) });
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });

    expect(focusCalculatorControl('missing-id', { fallbackId: 'fallback-civ', highlightAttr: 'data-relic-focus' })).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
    expect(ctrlFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(attrs.get('data-relic-focus')).toBe('true');
    listeners.get('blur')?.();
    expect(attrs.has('data-relic-focus')).toBe(false);
    expect(focusCalculatorControl('none')).toBe(false);
  });
});

describe('EntityCatalogPage、useEntityCatalogController 与泛化回程快照', () => {
  it('透传页面 ID、状态卡与速览，控制器在筛空原选项时播报 liveNotice 并支持 civs/maps 回程键', () => {
    vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), querySelector: () => null, body: { style: {} } });
    vi.stubGlobal('window', {
      history: { state: null },
      matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), requestAnimationFrame: () => 0, cancelAnimationFrame: vi.fn(),
    });
    const itemsA = [{ id: 'Franks', name: '法兰克' }, { id: 'Britons', name: '不列颠' }];
    const itemsB = [{ id: 'Britons', name: '不列颠' }];
    function Harness({ items, blocked = false }: { items: readonly { id: string; name: string }[]; blocked?: boolean }) {
      const ctrl = useEntityCatalogController({
        catalog: 'civs', viewStorageKey: 'test.civ.view', defaultView: 'grid', items,
        getItemId: (x) => x.id, getItemLabel: (x) => x.name, blockedOrLoading: blocked,
        canonicalShareSearch: '', gridId: 'grid', itemAttr: 'data-civ-en',
        nameLinkSelector: '.civ-card-link', previewButtonSelector: '.civ-preview-btn',
      });
      return createElement(EntityCatalogPage, {
        pageId: 'civs', rootRef: ctrl.rootRef,
        shell: { current: 'civs', title: '文明', en: 'Civilizations', description: '全文明总览' },
        liveNotice: ctrl.liveNotice, hasSidePanel: ctrl.hasSidePanel,
        resultsHeadingId: 'civ-results-heading', resultsHeadingText: '文明结果',
        stateBox: items.length === 0 ? { kind: 'empty', title: '空结果', testId: 'civs-empty' } : null,
        results: createElement('div', { id: 'grid' }, items.map((c) => createElement('a', { key: c.id, className: 'civ-card-link', href: `#/civ/${c.id}` }, c.name))),
        preview: ctrl.activeItem ? createElement('aside', { 'data-testid': 'civ-preview' }, ctrl.activeItem.name) : null,
      });
    }
    const tree = renderInRouter(createElement(Harness, { items: itemsA }), '/civs');
    expect(tree.root.findByProps({ id: 'civs' })).toBeTruthy();
    expect(tree.root.findByProps({ className: 'ec-layout has-side-panel' })).toBeTruthy();
    expect(tree.root.findByProps({ 'data-testid': 'civ-preview' }).children.join('')).toBe('法兰克');

    act(() => tree.update(createElement(MemoryRouter, { initialEntries: ['/civs'] }, createElement(Harness, { items: itemsB }))));
    expect(tree.root.findByProps({ 'data-testid': 'civ-preview' }).children.join('')).toBe('不列颠');
    expect(tree.root.findByProps({ className: 'ec-sr', role: 'status' }).children.join('')).toContain('原选项已不在结果中，已选中不列颠');

    act(() => tree.update(createElement(MemoryRouter, { initialEntries: ['/civs'] }, createElement(Harness, { items: [] }))));
    expect(tree.root.findByProps({ 'data-testid': 'civs-empty' })).toBeTruthy();

    for (const [catalog, path, id] of [['civs', '/civs', 'Franks'], ['maps', '/maps', 'arabia']] as const) {
      const snap = captureEntityReturnSnapshot({
        id: `tok-${catalog}`, sourceKey: `tok-${catalog}`, sourceIdx: 1, catalog, search: 'q=test', entityId: id, listView: 'grid',
      });
      const st = makeEntityReturnState({ originId: snap.id, catalog, entityId: id });
      expect(readLiveEntityBreadcrumbReturn(st, path)?.to).toBe(`${path}?q=test`);
      consumeEntityReturnSnapshot(snap.id);
      expect(readLiveEntityBreadcrumbReturn(st, path)).toBeNull();
    }
  });
});

describe('DashboardSectionShell 四原语', () => {
  it('覆盖 SectionFrame、AnchorJumpNav、ExpandableRankCard 钩子与 SliceStateGuard 三态', () => {
    const onJump = vi.fn();
    const onToggle = vi.fn();
    const onRetry = vi.fn();
    const tree = renderInRouter(
      createElement(
        SectionFrame,
        { id: 'dash-econ-resources', kicker: 'A · RESOURCE COST', title: '无粮兵与折扣', desc: '测试说明' },
        createElement(AnchorJumpNav, { ariaLabel: '板块快跳', items: [{ id: 'dash-econ-resources', index: '01', label: '省钱与免金' }], onJump }),
        createElement(ExpandableRankCard, { boardId: 'econ-a3', expanded: false, total: 12, initialCount: 8, onToggle }, createElement('p', null, '榜单行')),
        createElement(SliceStateGuard, { status: 'error', label: '满科', detail: '网络超时', onRetry }),
      ),
      '/dashboard',
    );
    expect(tree.root.findByProps({ id: 'dash-econ-resources' })).toBeTruthy();
    expect(tree.root.findByProps({ className: 'ds-kicker' })).toBeTruthy();
    const card = tree.root.findByProps({ 'data-dash-board': 'econ-a3' });
    expect(card.props['data-dash-rank-scope']).toBe('');
    expect(card.props['data-rank-expanded']).toBeUndefined();
    act(() => tree.root.findByProps({ className: 'dash-anchor-nav' }).findByType('button').props.onClick());
    expect(onJump).toHaveBeenCalledWith('dash-econ-resources');
    const econCss = readFileSync('src/features/dashboard/views/economy/dashboard-economy.css', 'utf8');
    const dashShellCss = readFileSync('src/features/dashboard/dashboard-shell.css', 'utf8');
    for (const dead of ['.econ-anchor-nav', '.combat-section', '.ceil-section', '.econ-relic-row', '.econ-lithuania-tier']) {
      expect(econCss, dead).not.toContain(dead);
      expect(dashShellCss, dead).not.toContain(dead);
    }
    expect(dashShellCss).toContain('.dash-anchor-nav');
    expect(dashShellCss).toContain('#dashboard .econ-mini-row { align-content: center; }');
    expect((dashShellCss.match(/\.econ-est-item a\b/g) ?? []).length).toBe(3);
    expect(readFileSync('src/features/builds/custom/sandboxPlanHeader.css', 'utf8')).toContain(
      ":root[data-theme='dark'] #builds.pane .sbx-reading-shell .sbx-reading-tab.is-on .sbx-tab-badge { background: color-mix(in srgb, var(--color-bg) 36%, transparent); }",
    );
    const unitDetailCss = readFileSync('src/features/units/components/unit-detail.css', 'utf8');
    expect(unitDetailCss).not.toContain(':is(.ud-tag, .dlcb.big)');
    expect(unitDetailCss).toContain('#unit.ud .dh-hero .ud-tags .ud-tag, #unit.ud .dh-hero .ud-tags .dlcb.big');
    const buildingListCss = readFileSync('src/features/buildings/components/building-list.css', 'utf8');
    expect(buildingListCss).toContain('#buildings .b-age-guides { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; }');
    expect(buildingListCss).toContain('#buildings .b-age-guides a { display: inline-flex; align-items: center; min-height: 44px; }');
    act(() => tree.root.findByProps({ className: 'btn btn-secondary dash-expand-btn' }).props.onClick({ detail: 0 }));
    expect(onToggle).toHaveBeenCalledWith(true);
    act(() => tree.root.findByProps({ role: 'alert' }).findByType('button').props.onClick());
    expect(onRetry).toHaveBeenCalledTimes(1);
    const pickerCss = readFileSync('src/shared/styles/picker-base.css', 'utf8');
    for (const cls of ['.up-sheet-bar', '.agep-sheet-bar', '.up-grip', '.agep-grip', '.up-sheet-close', '.agep-sheet-close']) {
      expect(pickerCss).toContain(cls);
    }
    // issue 2568：共享详情标题令牌、死类与残留英文眉题清理及 lang="en" 守卫
    const tokensCss = readFileSync('src/shared/styles/tokens.css', 'utf8');
    for (const tok of ['--fs-detail-h2: 20px', '--fs-detail-h2-sm: 18px', '--fs-detail-sentence: 28px', '--fs-detail-sentence-sm: 22px', '--fs-detail-sub: 16px', '--fs-detail-micro: 14px']) {
      expect(tokensCss).toContain(tok);
    }
    const detailShellCss = readFileSync('src/shared/ui/detail-shell.css', 'utf8');
    expect(detailShellCss).not.toContain('.dh-kicker');
    expect(detailShellCss).toContain('--detail-h1-fs: var(--fs-page-h1-sm)');
    expect(readFileSync('src/shared/styles/primitives.css', 'utf8')).toContain('.ds-kicker');
    expect(readFileSync('src/features/units/components/UnitPeersSection.tsx', 'utf8')).not.toMatch(/upeers-kicker|PEER COMPARISON/);
    expect(readFileSync('src/features/units/components/unit-peer-radar.css', 'utf8')).not.toContain('.upeers-kicker');
    expect(readFileSync('src/features/civs/components/CivDetail.tsx', 'utf8')).toContain('<span lang="en">{c.en}</span>');
    expect(readFileSync('src/features/units/components/UnitHeroSummary.tsx', 'utf8')).toContain('className="ud-en" lang="en"');
    expect(readFileSync('src/features/buildings/components/BuildingHeroSummary.tsx', 'utf8')).toContain('className="bd-en" lang="en"');
  });
});

describe('art.tsx 四类图标默认 lazy 与受控 eager 加载策略（issue 2618）', () => {
  it('默认保持 lazy 与固有正方形宽高，传入 eager 与 fetchPriority 时输出 eager/sync/fetchpriority', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const civ = { en: 'Franks' };
    const unit = { pic: 'knight' } as Parameters<typeof UnitIcon>[0]['u'];
    const tech = { pic: 'bloodlines' };
    const building = { pic: 101 };
    try {
      const lazyTree = renderInRouter(
        createElement(
          'div',
          null,
          createElement(CivIcon, { c: civ }),
          createElement(UnitIcon, { u: unit }),
          createElement(TechIcon, { t: tech }),
          createElement(BuildingIcon, { b: building }),
        ),
        '/',
      );
      const lazyImgs = lazyTree.root.findAllByType('img');
      expect(lazyImgs.map((el) => [el.props.loading, el.props.width, el.props.height, el.props.decoding, el.props.fetchpriority])).toEqual([
        ['lazy', 96, 96, undefined, undefined],
        ['lazy', 128, 128, 'async', undefined],
        ['lazy', 128, 128, undefined, undefined],
        ['lazy', 128, 128, undefined, undefined],
      ]);

      act(() =>
        lazyTree.update(
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement(
              'div',
              null,
              createElement(CivIcon, { c: civ, eager: true, fetchPriority: 'high' }),
              createElement(UnitIcon, { u: unit, eager: true, fetchPriority: 'high' }),
              createElement(TechIcon, { t: tech, eager: true, fetchPriority: 'high' }),
              createElement(BuildingIcon, { b: building, eager: true, fetchPriority: 'high' }),
            ),
          ),
        ),
      );
      const eagerImgs = lazyTree.root.findAllByType('img');
      expect(eagerImgs.map((el) => [el.props.loading, el.props.width, el.props.height, el.props.decoding, el.props.fetchpriority])).toEqual([
        ['eager', 96, 96, undefined, 'high'],
        ['eager', 128, 128, 'sync', 'high'],
        ['eager', 128, 128, undefined, 'high'],
        ['eager', 128, 128, undefined, 'high'],
      ]);
      expect(errSpy.mock.calls.flat().join(' ')).not.toMatch(/fetchPriority/i);
    } finally {
      errSpy.mockRestore();
    }

    const civPickerSrc = readFileSync('src/shared/ui/CivPicker.tsx', 'utf8');
    expect((civPickerSrc.match(/eager\b/g) ?? []).length).toBe(1);
    const unitPickerSrc = readFileSync('src/shared/ui/UnitPicker.tsx', 'utf8');
    expect((unitPickerSrc.match(/eager\b/g) ?? []).length).toBe(1);
    expect(readFileSync('src/features/simulator/components/SimResultExtras.tsx', 'utf8')).not.toMatch(/\beager\b/);
    for (const file of ['SimTechAuditPicker.tsx', 'SimTechAuditRow.tsx', 'SimTechAuditSection.tsx']) {
      expect(readFileSync(`src/features/simulator/components/${file}`, 'utf8'), file).not.toMatch(/\beager\b/);
    }
  });
});
