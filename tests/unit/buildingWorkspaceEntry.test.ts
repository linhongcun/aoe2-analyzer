import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { GARRISON_HOST_IDS } from '../../src/data/garrisonHosts';
import { resolveBuildingConstructionPlan } from '../../src/domain/buildingConditionState';
import { decodeSiege } from '../../src/domain/siege';
import type { Building, Trees } from '../../src/domain/types';
import { BuildingCostSidebarCard } from '../../src/features/buildings/components/BuildingCostSidebarCard';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import { buildBuildingCatalog, readBuildingCatalogQuery } from '../../src/features/buildings/logic/buildingCatalog';
import { evaluateBuildingPreviewTools } from '../../src/features/buildings/logic/buildingPreviewTools';
import { preferredScrollBehavior, runWorkspaceFocusIntent } from '../../src/features/buildings/workspaceFocus';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
});

function renderBuildingRoute(route: string): string {
  return renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: route },
      createElement(Routes, null, createElement(Route, { path: '/building/:id', element: createElement(BuildingDetail) })),
    ),
  );
}

describe('建筑详情唯一工作区入口、三态文案与零工具分组收口', () => {
  it('全库 38 座建筑三态概览均零侧栏模拟入口，工作区保留唯一打开建筑科技模拟按钮', () => {
    expect(core.buildings).toHaveLength(38);
    const nonHosts: number[] = [];

    for (const b of core.buildings) {
      const uniqueCivs = [...new Set(b.civs)];
      const sampleCiv = uniqueCivs[0]!;
      const unavailableCiv = civs.find((c) => !uniqueCivs.includes(c.en))?.en ?? null;
      const isHost = GARRISON_HOST_IDS.includes(b.id);
      if (!isHost) nonHosts.push(b.id);

      const routes = [`/building/${b.id}`, `/building/${b.id}?civ=${sampleCiv}`, ...(unavailableCiv ? [`/building/${b.id}?civ=${unavailableCiv}`] : [])];
      for (const route of routes) {
        const html = renderBuildingRoute(route);
        expect(html, route).not.toContain('sidebar-open-sim');
        expect(html.match(/data-testid="building-workspace-sim"/g)?.length ?? 0, route).toBe(1);
        expect(html, route).toContain('打开建筑科技模拟');
        expect(html, route).toContain('id="building-open-sim"');
        expect(html, route).toContain('aria-describedby="building-workspace-status"');
        expect(html, route).toContain('>属性</button><button type="button" class="bd-jump-btn">工作区</button>');
        if (isHost) {
          expect(html, route).toContain('data-t="workspace-open-garrison"');
        } else {
          expect(html, route).not.toContain('data-t="workspace-open-garrison"');
        }
        if (b.id === 199) {
          expect(html, route).toContain('data-t="construction-unsupported"');
          expect(html, route).not.toContain('building-construction-entry');
          expect(html, route).not.toContain('building-healing-entry');
          expect(html, route).toContain('building-siege-entry');
        }
      }
    }

    expect(nonHosts).toHaveLength(18);
  });

  it('校验三态工作区文案、不可建改选文明、展开态区域语义及未知文明回退未选态', () => {
    const selectedCastle = renderBuildingRoute('/building/82?civ=Franks');
    expect(selectedCastle).toContain('在本页模拟，沿用已选文明、时代与科技。返回概览时保留调整。');
    expect(selectedCastle).toContain('也可查看驻军火力与单目标回血。');

    const unselectedCastle = renderBuildingRoute('/building/82');
    expect(unselectedCastle).toContain('可在模拟面板中选择文明。');
    expect(unselectedCastle).toContain('也可查看驻军火力与单目标回血。');
    expect(unselectedCastle).toContain('未指定文明');

    const unavailableStable = renderBuildingRoute('/building/101?civ=Aztecs');
    expect(unavailableStable).toContain('<strong class="bd-workspace-warn">阿兹特克无法建造马厩。</strong>可在模拟面板中改选能建造它的文明。');
    expect(unavailableStable).toContain('也可查看驻军火力与单目标回血。');
    expect(unavailableStable).toContain('改选文明');

    const unknownCastle = renderBuildingRoute('/building/82?civ=Fake');
    expect(unknownCastle).toContain('可在模拟面板中选择文明。');
    expect(unknownCastle).not.toContain('bd-workspace-warn');

    const simCastle = renderBuildingRoute('/building/82?civ=Franks&tab=sim');
    expect(simCastle).toContain('正在本页模拟建筑科技。返回概览时保留调整。');
    expect(simCastle).toContain('data-t="workspace-return"');
    expect(simCastle).toContain('id="building-sim" role="region" aria-label="建筑科技模拟" tabindex="-1"');

    const garrisonCastle = renderBuildingRoute('/building/82?civ=Franks&tab=garrison');
    expect(garrisonCastle).toContain('正在配置驻军火力与单目标回血。');
    expect(garrisonCastle).toContain('id="building-garrison" role="region" aria-label="驻军预览" tabindex="-1"');
    expect(garrisonCastle).toContain('data-t="workspace-return"');
    expect(garrisonCastle).toContain('data-testid="building-workspace-sim"');
  });

  it('侧栏按子项数据条件显隐分组：铁匠铺树加载/失败不留空标题，城堡保留独立项，仅播报时不留空栈', () => {
    const renderSidebar = (
      b: Building,
      opts: { treesPending?: boolean; treesError?: boolean; showSiege?: boolean; healingSupported?: boolean; unlockNotice?: boolean },
    ) => {
      const constructionPlan = resolveBuildingConstructionPlan({
        core,
        trees: opts.treesPending || opts.treesError ? null : trees,
        treesPending: Boolean(opts.treesPending),
        treesError: Boolean(opts.treesError),
        building: b,
        civ: 'Franks',
        age: 3,
        selectedTechIds: [],
      });
      return renderToStaticMarkup(
        createElement(
          StaticRouter,
          { location: `/building/${b.id}?civ=Franks` },
          createElement(BuildingCostSidebarCard, {
            b,
            civ: 'Franks',
            age: 3,
            selectedTechCount: 0,
            unavailableCivName: null,
            effectiveCost: null,
            researchSummary: null,
            constructionPlan,
            showSiege: Boolean(opts.showSiege),
            siegeHref: opts.showSiege ? `/siege?bldg=${b.id}&dciv=Franks&bage=3` : undefined,
            siegeNote: opts.showSiege ? '守方为法兰克 · 城堡时代 · 未选防御科技' : undefined,
            healingState: { supported: Boolean(opts.healingSupported), status: 'loading', href: null, summary: null, retry: () => {} },
            showCivRank: false,
            treesPending: Boolean(opts.treesPending),
            treesError: Boolean(opts.treesError),
            unlockNotice: opts.unlockNotice ? { scopeKey: `${b.id}:Franks`, civName: '法兰克', targetLabel: '比较多人施工', fromUnavailable: false } : null,
            onRetryTrees: () => {},
            onJumpHeroCost: () => {},
            onFocusAgeControl: () => {},
            onOpenUnlockPanel: () => {},
            onGuideSelect: () => {},
          }),
        ),
      );
    };

    const blacksmith = core.buildingById[103]!;
    const castle = core.buildingById[82]!;

    for (const flags of [{ treesPending: true }, { treesError: true }]) {
      const bsHtml = renderSidebar(blacksmith, flags);
      expect(bsHtml).not.toContain('bd-tools-wrap');
      expect(bsHtml).not.toContain('用工具继续研究');

      const castleHtml = renderSidebar(castle, { ...flags, showSiege: true, healingSupported: true });
      expect(castleHtml).toContain('bd-tools-wrap');
      expect(castleHtml).toContain('用工具继续研究');
      expect(castleHtml).toContain('building-siege-entry');
      expect(castleHtml).toContain('dciv=Franks&amp;bage=3');
      expect(castleHtml).toContain('守方为法兰克 · 城堡时代 · 未选防御科技');
    }

    const noticeOnlyHtml = renderSidebar(blacksmith, { treesPending: true, unlockNotice: true });
    expect(noticeOnlyHtml).toContain('bd-tools-wrap');
    expect(noticeOnlyHtml).toContain('data-t="civ-unlock-status"');
    expect(noticeOnlyHtml).not.toContain('bd-tools-stack');
  });

  it('聚落 2556 南美 4 国与特殊建筑 104/1251/1806 的 Hero、目录与速览生产计数三端同源', () => {
    const entries = new Map(buildBuildingCatalog(core, readBuildingCatalogQuery(new URLSearchParams()).query).items.map((e) => [e.b.id, e]));
    const cases: readonly (readonly [number, string, number, number])[] = [
      [2556, 'Incas', 0, 4],
      [2556, 'Muisca', 0, 4],
      [2556, 'Tupi', 0, 4],
      [2556, 'Mapuche', 4, 4],
      [104, 'Bulgarians', 1, 3],
      [104, 'Muisca', 2, 3],
      [1251, 'Bulgarians', 2, 2],
      [1806, 'Armenians', 2, 2],
      [1806, 'Georgians', 1, 2],
    ];
    for (const [bId, civ, avail, total] of cases) {
      const tag = `${bId}:${civ}`;
      const html = renderBuildingRoute(`/building/${bId}?civ=${civ}`);
      expect(html, tag).toContain(`data-hero-stat="prod"`);
      expect(html, tag).toContain(`>可生产</span><span class="bd-hero-stat-val num nw">${avail}/${total}</span>`);
      expect(html, tag).toContain(`data-t="catalog-count" data-available="${avail}" data-total="${total}"`);
      const tools = evaluateBuildingPreviewTools({ entry: entries.get(bId)!, core, trees, treesError: false, pickedCiv: civ, pickedAge: '', tcChoice: null });
      const zh = civs.find((c) => c.en === civ)?.zh ?? civ;
      expect(tools.productionRoster.title, tag).toBe(`生产 · ${zh} ${avail} / 全文明 ${total}`);
    }
  });
});

interface MockElement {
  id: string;
  rect: { top: number; bottom: number; height: number };
  scrollIntoView: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  getBoundingClientRect: () => { top: number; bottom: number; height: number };
}

function makeMockElement(id: string, top = 240, height = 120): MockElement {
  const el: MockElement = {
    id,
    rect: { top, bottom: top + height, height },
    scrollIntoView: vi.fn(),
    focus: vi.fn(() => {
      (document as unknown as { activeElement: unknown }).activeElement = el;
    }),
    getBoundingClientRect: () => el.rect,
  };
  return el;
}

describe('workspaceFocus 显式意图滚屏与焦点管理', () => {
  let elements: Map<string, MockElement>;
  let reducedMotion = false;
  let rafQueue: FrameRequestCallback[];
  let listeners: Map<string, Set<EventListener>>;
  let mutationCallback: MutationCallback | null;
  let resizeCallback: ResizeObserverCallback | null;

  beforeEach(() => {
    elements = new Map();
    reducedMotion = false;
    rafQueue = [];
    listeners = new Map();
    mutationCallback = null;
    resizeCallback = null;

    const add = (type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    };
    const remove = (type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    };

    vi.stubGlobal('window', {
      innerHeight: 900,
      matchMedia: vi.fn(() => ({ matches: reducedMotion })),
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelAnimationFrame: vi.fn(),
      addEventListener: add,
      removeEventListener: remove,
    });

    vi.stubGlobal('document', {
      activeElement: null,
      getElementById: (id: string) => elements.get(id) ?? null,
      querySelector: () => ({ getBoundingClientRect: () => ({ top: 64, bottom: 116, height: 52 }) }),
      addEventListener: add,
      removeEventListener: remove,
    });

    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(cb: MutationCallback) {
          mutationCallback = cb;
        }
        observe = vi.fn();
        disconnect = vi.fn(() => {
          mutationCallback = null;
        });
      },
    );

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe = vi.fn();
        disconnect = vi.fn(() => {
          resizeCallback = null;
        });
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('遵循 prefers-reduced-motion 并正确执行模拟展开、懒加载补正与返回概览回焦', () => {
    expect(preferredScrollBehavior()).toBe('smooth');
    reducedMotion = true;
    expect(preferredScrollBehavior()).toBe('auto');

    const sim = makeMockElement('building-sim', 420, 60);
    elements.set('building-sim', sim);
    const cleanup = runWorkspaceFocusIntent({ buildingId: 82, seq: 1, kind: 'sim', targetSurface: 'sim' });
    rafQueue.shift()?.(0);
    expect(sim.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    expect(sim.focus).toHaveBeenCalledWith({ preventScroll: true });

    // 模拟懒加载内容展开后补正滚位
    sim.rect = { top: 420, bottom: 1220, height: 800 };
    resizeCallback?.([], {} as ResizeObserver);
    expect(sim.scrollIntoView).toHaveBeenCalledTimes(2);
    cleanup();

    const ws = makeMockElement('building-workspace', 200, 180);
    const btn = makeMockElement('building-open-sim', 310, 48);
    elements.set('building-workspace', ws);
    elements.set('building-open-sim', btn);
    const cleanupReturn = runWorkspaceFocusIntent({ buildingId: 82, seq: 2, kind: 'return', targetSurface: 'overview' });
    rafQueue.shift()?.(0);
    expect(ws.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    expect(btn.focus).toHaveBeenCalledWith({ preventScroll: true });
    cleanupReturn();
  });

  it('延迟解锁面板加载完成时仅在焦点未离开时移焦；用户移焦或滚屏后取消不拉回', () => {
    const sim = makeMockElement('building-sim', 300, 80);
    elements.set('building-sim', sim);
    const cleanup = runWorkspaceFocusIntent({ buildingId: 236, seq: 1, kind: 'unlock', targetSurface: 'sim' });
    rafQueue.shift()?.(0);
    expect(sim.focus).toHaveBeenCalledTimes(1);

    const unlock = makeMockElement('building-shape-unlock-panel', 320, 180);
    elements.set('building-shape-unlock-panel', unlock);
    mutationCallback?.([], {} as MutationObserver);
    expect(unlock.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(unlock.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    cleanup();

    // 第二轮：延迟加载期间用户滚屏/移焦，挂载后不得抢焦
    elements.delete('building-shape-unlock-panel');
    const cleanup2 = runWorkspaceFocusIntent({ buildingId: 236, seq: 2, kind: 'unlock', targetSurface: 'sim' });
    rafQueue.shift()?.(0);
    for (const fn of listeners.get('wheel') ?? []) fn(new Event('wheel'));
    const unlock2 = makeMockElement('building-shape-unlock-panel', 320, 180);
    elements.set('building-shape-unlock-panel', unlock2);
    mutationCallback?.([], {} as MutationObserver);
    expect(unlock2.focus).not.toHaveBeenCalled();
    expect(unlock2.scrollIntoView).not.toHaveBeenCalled();
    cleanup2();
  });

  it('无文明且未手改时代时，全 38 座建筑目录速览攻城链接与落地时代严格一致（issue 2613）', () => {
    const allBuildings = buildBuildingCatalog(core, readBuildingCatalogQuery(new URLSearchParams()).query).items;
    expect(allBuildings).toHaveLength(38);
    const siegeCat = { ...core, trees };
    for (const entry of allBuildings) {
      const tools = evaluateBuildingPreviewTools({
        entry,
        core,
        trees,
        treesError: false,
        pickedCiv: '',
        pickedAge: '',
        tcChoice: null,
      });
      expect(tools.siege.supported, String(entry.b.id)).toBe(true);
      const expectedHref = tools.effectiveCiv
        ? `/siege?bldg=${entry.b.id}&dciv=${encodeURIComponent(tools.effectiveCiv)}&bage=${tools.effectiveAge}`
        : `/siege?bldg=${entry.b.id}&bage=${tools.effectiveAge}`;
      expect(tools.siege.href, String(entry.b.id)).toBe(expectedHref);
      const landed = decodeSiege(tools.siege.href!.slice('/siege'.length), siegeCat);
      expect(landed.bldg, String(entry.b.id)).toBe(entry.b.id);
      expect(landed.dciv, String(entry.b.id)).toBe(tools.effectiveCiv);
      expect(landed.bage, String(entry.b.id)).toBe(tools.effectiveAge);
    }
  });
});
