import { createElement, useEffect, type RefObject } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePortalNavigationCoordinator } from '../../src/app/navigation/usePortalNavigationCoordinator';
import { useRouteScrollCoordinator } from '../../src/app/navigation/useRouteScrollCoordinator';
import { useAnchorActivation } from '../../src/shared/ui/useSettledAnchorScroll';
import { RouteScrollContext, type RouteScrollContextValue } from '../../src/shared/utils/routeScrollOwner';
import {
  canContinueInternalReplace,
  clampScrollTarget,
  isSameFullRoute,
  matchSearchReturnRecord,
  normalizeFullRoute,
  resolveDesktopFocusSelector,
  type SearchReturnRecord,
} from '../../src/domain/portalNavigation';
import {
  clampRestoredScrollY,
  classifyRouteScrollTransition,
  detectExplicitScrollTarget,
  hasExplicitScrollTarget,
  hasPendingTreeSummaryFocus,
  normalizeInitialDocumentNavKind,
  routePageIdentity,
  upsertScrollRecordLru,
} from '../../src/domain/routeScroll';
import {
  ALL,
  DRAWER_QUICK_SECTIONS,
  HOME_GROUPS,
  TOPBAR_DIRECT_SECTIONS,
  WIKI_MENU_SECTIONS,
  getDesktopToolGroups,
  getDrawerMoreGroups,
} from '../../src/shared/nav/sections';
import { safeDecodeSegment, safeDisplayPathname } from '../../src/shared/utils/safePath';

const recordBase: SearchReturnRecord = {
  token: 'portal-doc-1-1',
  sourceKey: 'source-key',
  sourceIdx: 4,
  sourceFullUrl: '/sandbox?civ=Franks',
  scrollY: 498,
  hadSandboxResult: true,
  trigger: { kind: 'topbar-search' },
};

describe('portalNavigation 纯逻辑', () => {
  it('normalizeFullRoute 规范路径、查询与 hash 编码且绝不抛畸形 URI 输入', () => {
    expect(normalizeFullRoute('#/bonuses/?q=城堡#加成')).toBe('/bonuses?q=%E5%9F%8E%E5%A0%A1#%E5%8A%A0%E6%88%90');
    expect(normalizeFullRoute('/bonuses?q=%e5%9f%8e%e5%a0%a1')).toBe('/bonuses?q=%E5%9F%8E%E5%A0%A1');
    expect(normalizeFullRoute('/civ/%ZZ/extra/?q=%E5%9F%8E')).toBe('/civ/%ZZ/extra?q=%E5%9F%8E');
    expect(normalizeFullRoute('/')).toBe('/');
    expect(normalizeFullRoute({ pathname: '/bonuses/', search: '?q=城堡', hash: '#加成' })).toBe('/bonuses?q=%E5%9F%8E%E5%A0%A1#%E5%8A%A0%E6%88%90');
  });

  it('isSameFullRoute 把中文原文与不同大小写百分号编码视为同一路由', () => {
    for (const target of ['/bonuses?q=城堡', '/bonuses?q=%E5%9F%8E%E5%A0%A1', '/bonuses?q=%e5%9f%8e%e5%a0%a1']) {
      expect(isSameFullRoute('/bonuses?q=城堡', target)).toBe(true);
    }
    expect(isSameFullRoute('/bonuses?q=%ZZ', '/bonuses?q=%ZZ')).toBe(true);
    expect(isSameFullRoute('/bonuses?q=%ZZ', '/bonuses?q=%zz')).toBe(false);
  });

  it('matchSearchReturnRecord 严格校验文档、key、idx 与完整地址四重绑定', () => {
    const current = { docToken: 'portal-doc-1-', key: 'source-key', idx: 4, fullUrl: '/sandbox?civ=Franks' };
    const previous = { idx: 5 };
    expect(matchSearchReturnRecord([recordBase], current, previous)).toBe(recordBase);
    for (const mismatch of [
      { ...current, key: 'other-key' },
      { ...current, idx: 3 },
      { ...current, fullUrl: '/sandbox?civ=Britons' },
      { ...current, docToken: 'portal-other-' },
    ]) {
      expect(matchSearchReturnRecord([recordBase], mismatch, previous)).toBeNull();
    }
    expect(matchSearchReturnRecord([recordBase], current, { idx: 7 })).toBeNull();
    expect(matchSearchReturnRecord([recordBase], current, null)).toBe(recordBase);
  });

  it('matchSearchReturnRecord 仅接受最新一条且允许未知 idx 环境的相邻 previous', () => {
    const older = { ...recordBase, token: 'portal-doc-1-0' };
    const newer = { ...recordBase, token: 'portal-doc-1-2' };
    const current = { docToken: 'portal-doc-1-', key: 'source-key', idx: 4, fullUrl: '/sandbox?civ=Franks' };
    expect(matchSearchReturnRecord([newer, older], current, { idx: 5 })).toBe(newer);
    expect(matchSearchReturnRecord([older, newer], current, { idx: 5 })).toBe(older);
    expect(matchSearchReturnRecord([{ ...recordBase, sourceIdx: null }], { ...current, idx: null }, { idx: null })).toEqual({ ...recordBase, sourceIdx: null });
  });

  it('canContinueInternalReplace 只允许活跃会话同索引同完整地址的 REPLACE', () => {
    const session = { active: true, sourceIdx: 4, sourceFullUrl: '/sandbox?civ=Franks' };
    expect(canContinueInternalReplace(session, { navigationType: 'REPLACE', idx: 4, fullUrl: '/sandbox?civ=Franks' })).toBe(true);
    expect(canContinueInternalReplace(session, { navigationType: 'POP', idx: 4, fullUrl: '/sandbox?civ=Franks' })).toBe(false);
    expect(canContinueInternalReplace(session, { navigationType: 'REPLACE', idx: 5, fullUrl: '/sandbox?civ=Franks' })).toBe(false);
    expect(canContinueInternalReplace(session, { navigationType: 'REPLACE', idx: 4, fullUrl: '/sandbox?civ=Britons' })).toBe(false);
    expect(canContinueInternalReplace({ ...session, active: false }, { navigationType: 'REPLACE', idx: 4, fullUrl: '/sandbox?civ=Franks' })).toBe(false);
    expect(canContinueInternalReplace(null, { navigationType: 'REPLACE', idx: 4, fullUrl: '/sandbox?civ=Franks' })).toBe(false);
  });

  it('clampScrollTarget 用锚点相对位移修正并夹在可滚动范围', () => {
    expect(clampScrollTarget(498, 1200, 800, 900)).toBe(598);
    expect(clampScrollTarget(498, 550, 800, 900)).toBe(550);
    expect(clampScrollTarget(20, 550, 800, 700)).toBe(0);
    expect(clampScrollTarget(498, -1, 800, 900)).toBe(0);
    expect(clampScrollTarget(498, 1200)).toBe(498);
  });

  it('resolveDesktopFocusSelector 从导航登记派生各语义区焦点候选', () => {
    expect(resolveDesktopFocusSelector('/')).toEqual(['header.topbar a[data-t="home"]', 'header.topbar a.brand']);
    expect(resolveDesktopFocusSelector('/civ/Franks')).toEqual(['header.topbar button[aria-controls="wiki-menu"]', 'header.topbar a.brand']);
    expect(resolveDesktopFocusSelector('/sandbox')).toEqual(['header.topbar a[data-t="sandbox"]', 'header.topbar a.brand']);
    expect(resolveDesktopFocusSelector('/production')).toEqual(['header.topbar button[aria-controls="tools-menu"]', 'header.topbar a.brand']);
    expect(resolveDesktopFocusSelector('/about-data')).toEqual(['header.topbar a.topbar-ver', 'header.topbar a.brand']);
    expect(resolveDesktopFocusSelector('/unknown')).toEqual(['header.topbar a.brand']);
  });
  it('safePath 逐段容错解码并替换控制与双向隔离字符', () => {
    expect(safeDecodeSegment('%ZZ')).toBe('%ZZ');
    expect(safeDecodeSegment('%E5%9F%8E%E5%A0%A1')).toBe('城堡');
    expect(safeDisplayPathname('/civ/%ZZ/extra/unknown')).toBe('/civ/%ZZ/extra/unknown');
    expect(safeDisplayPathname('/civ/%E5%9F%8E%E5%A0%A1/x')).toBe('/civ/城堡/x');
    expect(safeDisplayPathname('/bad/%ZZ')).toBe('/bad/%ZZ');
    expect(safeDisplayPathname(`/x/${String.fromCharCode(0x202e)}abc${String.fromCharCode(0)}`)).toBe('/x/�abc�');
  });

  it('首页、桌面导航与移动抽屉三套投影均精确覆盖有效登记且互不重复', () => {
    const active = ALL.filter((section) => section.status !== 'planned');
    const keysOf = (sections: readonly { key: string }[]) => sections.map((section) => section.key).sort();
    expect(keysOf(HOME_GROUPS.flatMap((group) => group.sections))).toEqual(keysOf(active));
    const desktop = [...WIKI_MENU_SECTIONS, ...TOPBAR_DIRECT_SECTIONS, ...getDesktopToolGroups().flatMap((entry) => entry.sections)];
    expect(keysOf(desktop)).toEqual(keysOf(active));
    expect(new Set(desktop.map((section) => section.key)).size).toBe(desktop.length);
    const drawer = [...WIKI_MENU_SECTIONS, ...DRAWER_QUICK_SECTIONS, ...getDrawerMoreGroups().flatMap((entry) => entry.sections)];
    expect(keysOf(drawer)).toEqual(keysOf(active));
    expect(new Set(drawer.map((section) => section.key)).size).toBe(drawer.length);
    expect(getDesktopToolGroups().map((entry) => entry.sections.length)).toEqual([2, 4, 9]);
    expect(getDrawerMoreGroups().map((entry) => entry.sections.length)).toEqual([2, 2, 9]);
  });
});

describe('routeScroll 纯领域决策与条目标识', () => {
  it('routePageIdentity 覆盖全站 26 视图、8 重定向与 404，区分同页更新与跨页切换', () => {
    expect(routePageIdentity('/')).toEqual({ pageKey: 'home', isRedirect: false });
    expect(routePageIdentity('/about-data')).toEqual({ pageKey: 'about-data', isRedirect: false });
    for (const name of ['civs', 'units', 'buildings', 'techs', 'bonuses']) {
      expect(routePageIdentity(`/${name}`, '?q=test')).toEqual({ pageKey: `catalog:${name}`, isRedirect: false });
    }
    expect(routePageIdentity('/maps', '?q=arabia')).toEqual({ pageKey: 'catalog:maps', isRedirect: false });
    expect(routePageIdentity('/maps', '?map=arabia&size=1v1')).toEqual({ pageKey: 'detail:map:arabia', isRedirect: false });
    expect(routePageIdentity('/maps', '?map=Arabia&seed=42&herd=2')).toEqual({ pageKey: 'detail:map:arabia', isRedirect: false });
    expect(routePageIdentity('/civ/Franks')).toEqual({ pageKey: 'detail:civ:franks', isRedirect: false });
    expect(routePageIdentity('/civ/franks/bonus/0')).toEqual({ pageKey: 'detail:bonus:franks:0', isRedirect: false });
    expect(routePageIdentity('/unit/569/Franks/4/1,2')).toEqual({ pageKey: 'detail:unit:569', isRedirect: false });
    expect(routePageIdentity('/unit/569')).toEqual({ pageKey: 'detail:unit:569', isRedirect: false });
    expect(routePageIdentity('/unit/1759')).toEqual({ pageKey: 'detail:unit:1759', isRedirect: false });
    expect(routePageIdentity('/unit/1738')).toEqual({ pageKey: 'detail:unit:1738', isRedirect: false });
    expect(routePageIdentity('/tech/22', '?tab=affects&civ=Chinese')).toEqual({ pageKey: 'detail:tech:22', isRedirect: false });
    expect(routePageIdentity('/building/82', '?tab=tech')).toEqual({ pageKey: 'detail:building:82', isRedirect: false });
    expect(routePageIdentity('/formations', '?civ=Britons&age=3')).toEqual({ pageKey: 'tool:formations:britons', isRedirect: false });
    expect(routePageIdentity('/formations', '')).toEqual({ pageKey: 'tool:formations:empty', isRedirect: false });
    for (const tool of ['sandbox', 'simulator', 'duel', 'siege', 'production', 'construction', 'eco-payoff', 'market']) {
      expect(routePageIdentity(`/${tool}`)).toEqual({ pageKey: `tool:${tool}`, isRedirect: false });
    }
    for (const slug of ['ceilings', 'early-unlocks', 'team-bonuses', 'breakpoints', 'mechanisms', 'gathering', 'gold-and-cost', 'eco-benchmarks', 'civ-model']) {
      expect(routePageIdentity(`/dashboards/${slug}`)).toEqual({ pageKey: `tool:dashboards/${slug}`, isRedirect: false });
    }
    for (const redir of ['/compare', '/tree', '/tree/Franks', '/dlc', '/builds', '/list', '/relic-income', '/garrison-healing', '/garrison', '/garrison-general', '/dashboard', '/insights', '/highlights', '/strategy-dashboard']) {
      expect(routePageIdentity(redir).isRedirect).toBe(true);
    }
    expect(routePageIdentity('/missing/page')).toEqual({ pageKey: 'not-found:/missing/page', isRedirect: false });
  });

  it('detectExplicitScrollTarget 精准识别 hash / ?tab= / ?rankTech（含空值）/ state 聚焦并排除无效项', () => {
    expect(detectExplicitScrollTarget('/civ/Franks', '', '#techtree')).toEqual({ kind: 'hash', value: 'techtree' });
    expect(detectExplicitScrollTarget('/duel', '', '#duel-model')).toEqual({ kind: 'hash', value: 'duel-model' });
    expect(detectExplicitScrollTarget('/building/82', '', '#repair-cost')).toEqual({ kind: 'hash', value: 'repair-cost' });
    expect(detectExplicitScrollTarget('/building/82', '', '#market-fees')).toEqual({ kind: 'hash', value: 'market-fees' });
    expect(detectExplicitScrollTarget('/building/82', '', '#pop')).toEqual({ kind: 'hash', value: 'pop' });
    expect(detectExplicitScrollTarget('/tech/22', '?tab=affects', '')).toEqual({ kind: 'tab', value: 'affects' });
    expect(detectExplicitScrollTarget('/tech/22', '?tab=history', '')).toEqual({ kind: 'tab', value: 'history' });
    expect(detectExplicitScrollTarget('/building/82', '?tab=tech', '')).toEqual({ kind: 'tab', value: 'tech' });
    expect(detectExplicitScrollTarget('/building/82', '?tab=ov', '')).toBeNull();
    expect(detectExplicitScrollTarget('/dashboard', '?tab=windows', '')).toBeNull();
    expect(detectExplicitScrollTarget('/civ/Franks', '?tab=ov', '')).toEqual({ kind: 'tab', value: 'ov' });
    expect(detectExplicitScrollTarget('/civ/Franks', '?tab=data', '')).toEqual({ kind: 'tab', value: 'data' });
    expect(detectExplicitScrollTarget('/unit/569', '?tab=sim', '')).toBeNull();
    expect(detectExplicitScrollTarget('/simulator', '?tab=audit', '', null, 'PUSH')).toEqual({ kind: 'state-focus', value: 'sim-tech-audit' });
    expect(detectExplicitScrollTarget('/simulator', '', '', { focusAudit: true }, 'PUSH')).toEqual({ kind: 'state-focus', value: 'sim-tech-audit' });
    expect(detectExplicitScrollTarget('/simulator', '?opp=569.Franks.4.f&tab=stats', '', null, 'PUSH')).toBeNull();
    expect(detectExplicitScrollTarget('/simulator', '?opp=569.Franks.4.f', '', null, 'PUSH')).toEqual({ kind: 'state-focus', value: 'sim-tech-audit' });
    expect(detectExplicitScrollTarget('/unit/569', '?rankTech=211', '')).toEqual({ kind: 'rank-tech', value: '211' });
    expect(detectExplicitScrollTarget('/unit/569', '?rankTech=', '')).toEqual({ kind: 'rank-tech', value: '' });
    expect(detectExplicitScrollTarget('/tree/Japanese', '', '')).toEqual({ kind: 'redirect-tree-civ', value: 'Japanese' });
    expect(detectExplicitScrollTarget('/formations', '', '', { focusFormationRoute: 'britons-archers' }, 'PUSH')).toEqual({
      kind: 'state-focus',
      value: 'britons-archers',
    });
    expect(detectExplicitScrollTarget('/formations', '', '', { focusFormationRoute: 'britons-archers' }, 'POP')).toBeNull();
    expect(hasExplicitScrollTarget('/tech/22?tab=affects')).toBe(true);
    expect(hasExplicitScrollTarget('/unit/569?rankTech=')).toBe(true);
    expect(hasExplicitScrollTarget('/building/82')).toBe(false);
    expect(hasExplicitScrollTarget('/maps?map=arabia')).toBe(false);
  });

  it('hasPendingTreeSummaryFocus 仅在存在非空 focus 时认领，消费后仅剩 open:true 返回 false', () => {
    expect(hasPendingTreeSummaryFocus({ treeSummary: { version: 1, civ: 'Japanese', source: '/civ/Japanese#techtree', open: true, focus: '82:t321' } }, 'Japanese')).toBe(true);
    expect(hasPendingTreeSummaryFocus({ treeSummary: { version: 1, civ: 'Japanese', source: '/civ/Japanese#techtree', open: true } }, 'Japanese')).toBe(false);
    expect(hasPendingTreeSummaryFocus({ treeSummary: { version: 1, civ: 'Japanese', source: '/civ/Japanese#techtree', open: true, focus: '82:t321' } }, 'Franks')).toBe(false);
  });

  it('classifyRouteScrollTransition 覆盖首次三态、冷/温/直切/POP/让权与重定向透传', () => {
    const base = {
      hasPreviousInDoc: true,
      initialDocNavKind: null,
      navigationType: 'PUSH' as const,
      isTrueHistoryPop: false,
      isDirectNav: false,
      samePageKey: false,
      isRedirect: false,
      inheritedIntent: null,
      savedY: null,
      entryId: 'e1',
      claimedOwnerId: null,
      reservedOwnerId: null,
      explicitTarget: null,
    };

    expect(normalizeInitialDocumentNavKind('reload')).toBe('reload');
    expect(normalizeInitialDocumentNavKind('back_forward')).toBe('back_forward');
    expect(normalizeInitialDocumentNavKind('navigate')).toBe('navigate');
    expect(normalizeInitialDocumentNavKind(undefined)).toBe('navigate');

    expect(classifyRouteScrollTransition({ ...base, hasPreviousInDoc: false, initialDocNavKind: 'reload', savedY: 800 })).toEqual({
      kind: 'reset-top',
      reason: 'reload',
      intent: 'reload',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, hasPreviousInDoc: false, initialDocNavKind: 'back_forward', savedY: 640 })).toEqual({
      kind: 'restore-history',
      savedY: 640,
      entryId: 'e1',
      intent: 'history-pop',
      suppressAnchorOnPop: true,
    });
    expect(classifyRouteScrollTransition({ ...base, hasPreviousInDoc: false, initialDocNavKind: 'navigate' })).toEqual({
      kind: 'noop',
      reason: 'initial-load',
      intent: 'initial',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'REPLACE', samePageKey: true })).toEqual({
      kind: 'noop',
      reason: 'same-page',
      intent: 'same-page-replace',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'PUSH', samePageKey: true, explicitTarget: { kind: 'hash', value: 'techtree' } })).toEqual({
      kind: 'yield-explicit',
      target: { kind: 'hash', value: 'techtree' },
      intent: 'forward',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'POP', isTrueHistoryPop: true, savedY: 1890, explicitTarget: { kind: 'tab', value: 'affects' } })).toEqual({
      kind: 'restore-history',
      savedY: 1890,
      entryId: 'e1',
      intent: 'history-pop',
      suppressAnchorOnPop: true,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'POP', isTrueHistoryPop: true, savedY: 1890, reservedOwnerId: 'tech-affects-return' })).toEqual({
      kind: 'await-owner-claim',
      ownerId: 'tech-affects-return',
      fallbackSavedY: 1890,
      intent: 'history-pop',
      suppressAnchorOnPop: true,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'POP', isTrueHistoryPop: true, savedY: null, explicitTarget: { kind: 'tab', value: 'affects' } })).toEqual({
      kind: 'yield-explicit',
      target: { kind: 'tab', value: 'affects' },
      intent: 'history-pop',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, navigationType: 'POP', isDirectNav: true })).toEqual({
      kind: 'reset-top',
      reason: 'direct-nav',
      intent: 'direct-nav',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, isRedirect: true, isDirectNav: true })).toEqual({
      kind: 'noop',
      reason: 'redirect-pending',
      intent: 'direct-nav',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, inheritedIntent: 'direct-nav' })).toEqual({
      kind: 'reset-top',
      reason: 'direct-nav',
      intent: 'direct-nav',
      suppressAnchorOnPop: false,
    });
    expect(classifyRouteScrollTransition({ ...base, inheritedIntent: 'forward' })).toEqual({
      kind: 'reset-top',
      reason: 'cross-page-redirect',
      intent: 'forward',
      suppressAnchorOnPop: false,
    });
  });

  it('clampRestoredScrollY 与 upsertScrollRecordLru 严格钳位并维持 64 条上限', () => {
    expect(clampRestoredScrollY(1500, 900)).toBe(900);
    expect(clampRestoredScrollY(-20, 900)).toBe(0);
    expect(clampRestoredScrollY(Number.NaN, 900)).toBe(0);
    expect(clampRestoredScrollY(300.6, 900)).toBe(301);

    let list = upsertScrollRecordLru([], { entryId: 'e0', pageKey: 'home', scrollY: 10, updatedAt: 1 }, 3);
    list = upsertScrollRecordLru(list, { entryId: 'e1', pageKey: 'home', scrollY: 20, updatedAt: 2 }, 3);
    list = upsertScrollRecordLru(list, { entryId: 'e2', pageKey: 'home', scrollY: 30, updatedAt: 3 }, 3);
    list = upsertScrollRecordLru(list, { entryId: 'e0', pageKey: 'home', scrollY: 99, updatedAt: 4 }, 3);
    expect(list.map((x) => `${x.entryId}:${x.scrollY}`)).toEqual(['e1:20', 'e2:30', 'e0:99']);
    list = upsertScrollRecordLru(list, { entryId: 'e3', pageKey: 'home', scrollY: 40, updatedAt: 5 }, 3);
    expect(list.map((x) => x.entryId)).toEqual(['e2', 'e0', 'e3']);
  });
});

describe('useAnchorActivation / 协调器取消守卫 / navigateForward 契约', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function installMinimalBrowser() {
    const listeners = new Map<string, Set<EventListener>>();
    const docListeners = new Map<string, Set<EventListener>>();
    const scrollTo = vi.fn();
    let hash = '#/civ/Franks';
    const historyState: Record<string, unknown> = { idx: 0, key: 'k0' };
    const win = {
      innerWidth: 1280,
      innerHeight: 900,
      scrollY: 0,
      scrollTo,
      location: {
        get hash() {
          return hash;
        },
        set hash(val: string) {
          hash = val;
        },
      },
      history: {
        scrollRestoration: 'auto' as ScrollRestoration,
        get state() {
          return historyState;
        },
        replaceState(next: Record<string, unknown>) {
          Object.assign(historyState, next);
        },
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
      addEventListener(type: string, fn: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        listeners.get(type)?.delete(fn);
      },
    };
    const doc = {
      visibilityState: 'visible',
      activeElement: null as unknown,
      documentElement: { scrollHeight: 2000 },
      body: {},
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener(type: string, fn: EventListener) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener) {
        docListeners.get(type)?.delete(fn);
      },
    };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
    return { listeners, scrollTo, setHash: (h: string) => { hash = h; } };
  }

  it('useAnchorActivation：POP 抑制后 same-page-replace 不拉回，切换 targetId 与手动 activate 可激活', () => {
    let latest: ReturnType<typeof useAnchorActivation> | null = null;
    function Probe(props: { ctx: RouteScrollContextValue; entityId: string; targetId: string | null; enabled: boolean }) {
      const value = useAnchorActivation({ entityId: props.entityId, targetId: props.targetId, enabled: props.enabled });
      useEffect(() => {
        latest = value;
      });
      return null;
    }
    const baseCtx: RouteScrollContextValue = {
      transitionSeq: 1,
      currentEntryId: 'e1',
      navigationIntent: 'history-pop',
      isTrueHistoryPop: true,
      suppressAnchorOnHistoryPop: true,
      isTransitionCancelled: () => false,
      subscribeTransitionCancel: () => () => {},
      reserveOwner: () => {},
      claimOwner: () => {},
      releaseReservation: () => {},
      completeOwnerScroll: () => {},
    };
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        createElement(
          RouteScrollContext.Provider,
          { value: baseCtx },
          createElement(Probe, { ctx: baseCtx, entityId: '22', targetId: 'affects', enabled: true }),
        ),
      );
    });
    expect(latest!.activation).toBeNull();

    // 同页筛选 REPLACE 不得拉回
    const replaceCtx: RouteScrollContextValue = { ...baseCtx, transitionSeq: 2, navigationIntent: 'same-page-replace', suppressAnchorOnHistoryPop: false };
    act(() => {
      renderer.update(
        createElement(
          RouteScrollContext.Provider,
          { value: replaceCtx },
          createElement(Probe, { ctx: replaceCtx, entityId: '22', targetId: 'affects', enabled: true }),
        ),
      );
    });
    expect(latest!.activation).toBeNull();

    // 切换目标（同 default key 直切）重新激活
    const switchCtx: RouteScrollContextValue = { ...baseCtx, transitionSeq: 3, navigationIntent: 'direct-nav', suppressAnchorOnHistoryPop: false };
    act(() => {
      renderer.update(
        createElement(
          RouteScrollContext.Provider,
          { value: switchCtx },
          createElement(Probe, { ctx: switchCtx, entityId: '22', targetId: 'tech-notes', enabled: true }),
        ),
      );
    });
    expect(latest!.activation?.key).toContain('tech-notes');

    // 手动点击章节无条件递增激活
    const beforeSeq = latest!.activation!.seq;
    act(() => {
      latest!.activate();
    });
    expect(latest!.activation!.seq).toBe(beforeSeq + 1);
    act(() => renderer.unmount());
  });

  it('转换级取消守卫在 claimOwner 后仍监听用户介入，且 10s 安全超时作废待定位状态', () => {
    vi.useFakeTimers();
    const { listeners } = installMinimalBrowser();
    let capturedCtx: RouteScrollContextValue | null = null;
    function Harness() {
      const { contextValue } = useRouteScrollCoordinator();
      useEffect(() => {
        capturedCtx = contextValue;
      });
      return null;
    }
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(MemoryRouter, { initialEntries: ['/civ/Japanese#techtree'] }, createElement(Harness)));
    });
    expect(capturedCtx).not.toBeNull();
    const seq1 = capturedCtx!.transitionSeq;
    let notified = 0;
    act(() => {
      capturedCtx!.claimOwner('tree-summary-return');
      capturedCtx!.subscribeTransitionCancel(seq1, () => {
        notified += 1;
      });
    });
    expect(capturedCtx!.isTransitionCancelled(seq1)).toBe(false);
    // 模拟加载期用户介入滚轮
    act(() => {
      for (const fn of listeners.get('wheel') ?? []) fn({} as Event);
    });
    expect(capturedCtx!.isTransitionCancelled(seq1)).toBe(true);
    expect(notified).toBe(1);
    act(() => renderer.unmount());

    // 独立验证 10 秒安全守卫到期作为取消终态（R3 P2）
    let timeoutCtx: RouteScrollContextValue | null = null;
    function TimeoutHarness() {
      const { contextValue } = useRouteScrollCoordinator();
      useEffect(() => {
        timeoutCtx = contextValue;
      });
      return null;
    }
    act(() => {
      renderer = create(createElement(MemoryRouter, { initialEntries: ['/civ/Japanese#techtree'] }, createElement(TimeoutHarness)));
    });
    const seq2 = timeoutCtx!.transitionSeq;
    let timeoutNotified = 0;
    act(() => {
      timeoutCtx!.claimOwner('tree-summary-return');
      timeoutCtx!.subscribeTransitionCancel(seq2, () => {
        timeoutNotified += 1;
      });
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(timeoutCtx!.isTransitionCancelled(seq2)).toBe(true);
    expect(timeoutNotified).toBe(1);
    for (const evt of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
      expect(listeners.get(evt)?.size ?? 0).toBe(0);
    }
    act(() => renderer.unmount());
    for (const set of listeners.values()) expect(set.size).toBe(0);
  });

  it('usePortalNavigationCoordinator.navigateForward 对 ?tab= 与 ?rankTech 不调用 scrollTo(0, 0)', () => {
    vi.useFakeTimers();
    const { scrollTo, setHash } = installMinimalBrowser();
    let api: ReturnType<typeof usePortalNavigationCoordinator> | null = null;
    let navFn: ReturnType<typeof useNavigate> | null = null;
    const mainRef: RefObject<HTMLElement | null> = { current: null };
    function Harness() {
      api = usePortalNavigationCoordinator({ mainRef });
      navFn = useNavigate();
      return null;
    }
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(createElement(MemoryRouter, { initialEntries: ['/building/82'] }, createElement(Harness)));
    });
    for (const target of ['/tech/22?tab=affects', '/unit/569?rankTech=211']) {
      scrollTo.mockClear();
      setHash(`#${target}`);
      act(() => {
        api!.navigateForward(target);
      });
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(scrollTo).not.toHaveBeenCalled();
    }
    expect(navFn).not.toBeNull();
    act(() => renderer.unmount());
  });
});
