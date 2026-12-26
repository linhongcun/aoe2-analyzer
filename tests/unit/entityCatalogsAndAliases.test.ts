import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { civByEn, civs } from '../../src/data';
import { PENDING_UNIT_ALIASES, UNIT_ALIAS_ROWS, UNIT_ALIASES } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { formatCatalogResultText, isCatalogResultZero } from '../../src/domain/catalogResultCount';
import { EMPTY_CIV_FILTERS, readCivRequirements } from '../../src/domain/civRequirements';
import { civNote, dupIdsIn, dupNameGroups, dupPeers, nameKey } from '../../src/domain/dupNames';
import { collapse } from '../../src/domain/family';
import { score, search, TIER, type SearchItem } from '../../src/domain/search';
import { filterUnitFamilies, type UnitFilters } from '../../src/domain/unitFilters';
import { resolveUnitPeers } from '../../src/domain/unitPeers';
import { buildBuildingCatalog, readBuildingCatalogQuery, writeBuildingCatalogQuery } from '../../src/features/buildings/logic/buildingCatalog';
import { evaluateBuildingPreviewTools } from '../../src/features/buildings/logic/buildingPreviewTools';
import { CivActiveFilterBar } from '../../src/features/civs/components/CivCatalogToolbarCard';
import { browseCivs } from '../../src/features/civs/logic/browse';
import { dashboardOverviewFullSlots } from '../../src/features/dashboard/components/DashboardRankBar';
import { buildTechCatalog, readTechCatalogQuery, writeTechCatalogQuery } from '../../src/features/techs/logic/techCatalog';
import { evaluateTechPreviewTools } from '../../src/features/techs/logic/techPreviewTools';
import { buildUnitCatalog, readUnitCatalogQuery, unitBatchCostInfo, writeUnitCatalogQuery } from '../../src/features/units/logic/unitCatalog';
import { evaluateUnitPreviewTools } from '../../src/features/units/logic/unitPreviewTools';
import { createEntityCompactFocusGuard, syncEntityStickyLayout, useEntityCatalogHotkeys, useEntityStickyLayout } from '../../src/shared/hooks/useEntityCatalog';
import { EntityActiveFilterBar, EntityStateBox } from '../../src/shared/ui/EntityCatalogParts';
import { measureCatalogStickyBottom, measureCatalogStickyReserve, revealCatalogKeyboardFocus } from '../../src/shared/utils/entityCatalogDom';
import {
  captureEntityReturnSnapshot,
  consumeEntityReturnSnapshot,
  makeEntityReturnState,
  readEntityReturnSnapshots,
  readLiveEntityBreadcrumbReturn,
  resolveEntityReturnRequest,
} from '../../src/shared/utils/entityCatalogReturn';
import {
  buildCatalogStatusAndBox,
  CATALOG_FILTERED_EMPTY_BODY,
  isCatalogFilteredEmpty,
  isCatalogResultFilteredEmpty,
} from '../../src/shared/utils/entityPreviewShared';
import { TREES as trees } from './helpers/coreContext';

type Listener = (e: Record<string, unknown>) => void;
const rect = (top: number, bottom: number, left = 0, right = 800): DOMRect =>
  ({ top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

class FakeElement {
  id = '';
  classes = new Set<string>();
  attrs = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  display = 'grid';
  visibility = 'visible';
  box = rect(0, 0);
  style = { values: new Map<string, string>(), setProperty(n: string, v: string) { this.values.set(n, v); } };
  constructor(init?: { id?: string; classes?: string[]; attrs?: Record<string, string>; box?: DOMRect }) {
    if (init?.id) this.id = init.id;
    for (const c of init?.classes ?? []) this.classes.add(c);
    for (const [k, v] of Object.entries(init?.attrs ?? {})) this.attrs.set(k, v);
    if (init?.box) this.box = init.box;
  }
  append(...nodes: FakeElement[]) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  contains(node: FakeElement | null): boolean { for (let c = node; c; c = c.parent) if (c === this) return true; return false; }
  matches(sel: string): boolean {
    return sel.split(',').some((p) => {
      const s = p.trim();
      const attrs = [...s.matchAll(/\[([\w-]+)="([^"]+)"\]/g)];
      const bare = s.replace(/\[[\w-]+="[^"]+"\]/g, '');
      const id = bare.match(/^#([\w-]+)/)?.[1];
      const cls = bare.replace(/^#[\w-]+/, '').split('.').map((x) => x.trim()).filter(Boolean);
      if (id && this.id !== id) return false;
      if (cls.some((c) => !this.classes.has(c))) return false;
      if (attrs.some((m) => this.attrs.get(m[1]!) !== m[2]!)) return false;
      return Boolean(id || cls.length || attrs.length);
    });
  }
  closest(sel: string): FakeElement | null { return this.matches(sel) ? this : (this.parent?.closest(sel) ?? null); }
  private walk(out: FakeElement[] = []): FakeElement[] { for (const c of this.children) { out.push(c); c.walk(out); } return out; }
  querySelectorAll(sel: string) { return this.walk().filter((el) => el.matches(sel)); }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
  getBoundingClientRect() { return this.box; }
}

class FakeWindow {
  innerHeight = 900;
  scrollY = 1000;
  listeners = new Map<string, Set<Listener>>();
  rafQueue = new Map<number, Listener>();
  nextRafId = 1;
  scrollCalls: number[] = [];
  getComputedStyle = (el: FakeElement) => ({ display: el.display, visibility: el.visibility });
  scrollTo = (o: { top: number }) => { this.scrollCalls.push(o.top); this.scrollY = o.top; };
  requestAnimationFrame = (cb: Listener) => { const id = this.nextRafId++; this.rafQueue.set(id, cb); return id; };
  cancelAnimationFrame = (id: number) => void this.rafQueue.delete(id);
  addEventListener(t: string, cb: Listener) { (this.listeners.get(t) ?? this.listeners.set(t, new Set()).get(t)!).add(cb); }
  removeEventListener(t: string, cb: Listener) { this.listeners.get(t)?.delete(cb); }
  dispatch(t: string, e: Record<string, unknown>) { for (const cb of [...(this.listeners.get(t) ?? [])]) cb(e); }
  runRaf() { const q = [...this.rafQueue.values()]; this.rafQueue.clear(); for (const cb of q) cb({}); }
}

describe('三类实体目录、预览工具资格、回程快照与结果计数', () => {
  it('单位/建筑/科技目录排序筛选、预览工具资格与共享回程快照', () => {
    expect(buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams()).query).total).toBe(163);
    expect([
      buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士')).query).items.map((x) => x.u.id),
      buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&sort=hp')).query).items.map((x) => x.u.id),
      buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&sort=cost')).query).items.map((x) => x.u.id),
      buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&age=4')).query).items.map((x) => x.u.id),
      buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&age=1')).query).items.length,
    ]).toEqual([[38, 283, 569, 25], [569, 283, 38, 25], [25, 38, 283, 569], [283, 569, 554], 0]);
    expect([unitBatchCostInfo(CORE.unitById[2579]!), unitBatchCostInfo(CORE.unitById[1260]!)]).toEqual([{ kind: 'value', total: 85 }, { kind: 'free-summon', total: null }]);

    const unitBase = { core: CORE, trees, treesPending: false, treesError: false, filterCiv: '', filterAge: '', pickedCiv: '', pickedAge: '', pickedOppId: null, pickedOppCiv: '' };
    const kTrial = evaluateUnitPreviewTools({ ...unitBase, unit: CORE.unitById[38]! });
    expect([kTrial.production.ready, kTrial.simulator.ready, kTrial.duel.ready, kTrial.production.trainTotalHref]).toEqual([
      true, false, false, '/production?mode=train-total&civ=Franks&age=3&units=38%3A1',
    ]);
    const kDuel = evaluateUnitPreviewTools({ ...unitBase, unit: CORE.unitById[38]!, filterAge: '3', pickedCiv: 'Franks', pickedOppId: 25, pickedOppCiv: 'Teutons' });
    expect([kDuel.simulator.href, kDuel.duel.href]).toEqual(['/simulator?u=38&civ=Franks&age=3&techs=', '/duel?a=38.Franks.3.c&b=25.Teutons.3.c&m=r&bud=3000']);
    expect(evaluateUnitPreviewTools({ ...unitBase, unit: CORE.unitById[2579]! }).production.trainTotalHref).toContain('units=2579%3A2');
    expect(evaluateUnitPreviewTools({ ...unitBase, unit: CORE.unitById[1260]! })).toMatchObject({ isFreeSummon: true, production: { productionHref: null }, duel: { href: null } });
    expect(readUnitCatalogQuery(new URLSearchParams('age=3&age=2&civ=UnknownCiv&sort=bogus'))).toMatchObject({ hasInvalidFilters: true, sortInvalid: true });
    expect(writeUnitCatalogQuery({ q: ' 骑士 ', civ: '', role: '', age: '3', type: '', dlc: '', sort: 'cost' }).toString()).toBe('q=%E9%AA%91%E5%A3%AB&age=3&sort=cost');

    // 建筑目录
    const allB = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams()).query);
    expect([
      allB.total,
      buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('produces=1&sort=hp')).query).items.length,
      buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('produces=0')).query).items.length,
      buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('sort=hp')).query).items.slice(0, 2).map((x) => x.b.id),
      buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('sort=age')).query).items.slice(0, 3).map((x) => x.b.id),
      writeBuildingCatalogQuery({ q: '', type: '', age: '', produces: '1', dlc: '', sort: 'hp' }).toString(),
    ]).toEqual([38, 13, 25, [82, 276], [235, 236, 276], 'produces=1&sort=hp']);
    const stableEntry = allB.items.find((x) => x.b.id === 101)!;
    const stableFr = evaluateBuildingPreviewTools({ entry: stableEntry, core: CORE, trees, treesError: false, pickedCiv: 'Franks', pickedAge: '', tcChoice: null });
    expect([stableFr.productionRoster.title, stableFr.researchRoster.title, stableFr.construction.ready, stableFr.healing.href]).toEqual([
      '生产 · 法兰克 5 / 全文明 18', '研究 · 法兰克 1 / 全文明 2', true, '/building/101?tab=garrison&gmode=heal&civ=Franks&age=3',
    ]);
    expect(evaluateBuildingPreviewTools({ entry: allB.items.find((x) => x.b.id === 199)!, core: CORE, trees, treesError: false, pickedCiv: 'Franks', pickedAge: '', tcChoice: null }).construction).toMatchObject({
      isFishTrap: true, href: null,
    });
    expect(evaluateBuildingPreviewTools({ entry: allB.items.find((x) => x.b.id === 109)!, core: CORE, trees, treesError: false, pickedCiv: 'Franks', pickedAge: '1', tcChoice: 'first' }).construction).toMatchObject({
      ready: true, summary: '首座 · 基准 150 秒',
    });

    // 科技目录
    const validIds = new Set(buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams(), null).query).buildingIds);
    expect([
      readTechCatalogQuery(new URLSearchParams('building=50'), validIds).hasInvalidFilters,
      buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('sort=time'), validIds).query).items[0]?.id,
      buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('sort=civs'), validIds).query).items[0]?.id,
      buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('building=562&sort=time'), validIds).query).items.map((t) => [t.id, t.rt]),
      writeTechCatalogQuery({ q: '', type: '', age: '', building: '562', release: '', sort: 'time' }).toString(),
    ]).toEqual([true, 408, 315, [[202, 25], [203, 50], [221, 100]], 'building=562&sort=time']);
    const tBase = { core: CORE, trees, treesError: false, pickedCiv: '', pickedAge: '', checkedPrereqs: new Set<number>() };
    expect([
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[202]! }).payoff.href,
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[202]!, pickedCiv: 'Burmese' }).payoff.ready,
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[203]! }).payoff.ready,
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[203]!, checkedPrereqs: new Set([202]) }).payoff.href,
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[756]! }).payoff.supported,
      evaluateTechPreviewTools({ ...tBase, tech: CORE.techById[435]! }).affectedGroupCount,
    ]).toEqual([
      '/eco-payoff?civ=Byzantines&age=2&target=202&known=&distance=3&farm=1&minutes=10&food=0&wood=10&gold=0&stone=0',
      false,
      false,
      '/eco-payoff?civ=Byzantines&age=3&target=203&known=202&distance=3&farm=1&minutes=10&food=0&wood=10&gold=0&stone=0',
      false,
      45,
    ]);

    // 回程快照 + 结果计数 + 看板卡片排布
    const snap = captureEntityReturnSnapshot({ id: 'tok-u', sourceKey: 'tok-u', sourceIdx: 3, catalog: 'units', search: 'q=%E9%AA%91%E5%A3%AB&age=3', entityId: '25', actualUnitId: 554, listView: 'compact', scrollY: 120, cardTop: 280, viewportWidth: 1280, viewportHeight: 900 });
    const st = makeEntityReturnState({ originId: snap.id, catalog: 'units', entityId: '25', actualUnitId: 554 });
    expect([
      readLiveEntityBreadcrumbReturn(st, '/units')?.to,
      resolveEntityReturnRequest({ catalog: 'units', state: st, navigationType: 'PUSH', locationKey: 'k1', locationSearch: '?q=%E9%AA%91%E5%A3%AB&age=3', sourceKey: null, sourceIdx: -1, snapshots: readEntityReturnSnapshots() })?.actualUnitId,
      resolveEntityReturnRequest({ catalog: 'units', state: null, navigationType: 'POP', locationKey: 'k2', locationSearch: '?q=%E9%AA%91%E5%A3%AB&age=3', sourceKey: 'tok-u', sourceIdx: 3, snapshots: readEntityReturnSnapshots() })?.source,
    ]).toEqual(['/units?q=%E9%AA%91%E5%A3%AB&age=3', 554, 'pop']);
    consumeEntityReturnSnapshot(snap.id);
    expect(readLiveEntityBreadcrumbReturn(st, '/units')).toBeNull();

    expect([
      formatCatalogResultText({ kind: 'count', matched: 56, total: 56, unit: '个文明', filtered: false }),
      formatCatalogResultText({ kind: 'count', matched: 281, total: 281, unit: '条', filtered: false, secondary: { count: 56, unit: '个文明' } }),
      formatCatalogResultText({ kind: 'count', matched: 0, total: 56, unit: '个文明', filtered: true }),
      formatCatalogResultText({ kind: 'status', label: '加载中', detail: '正在核对' }),
      isCatalogResultZero({ kind: 'count', matched: 0, total: 56, unit: '个文明', filtered: true }),
      isCatalogResultZero({ kind: 'status', label: '读取中' }),
    ]).toEqual(['共 56 个文明', '共 281 条 · 56 个文明', '0 / 56 个文明', '加载中 正在核对', true, false]);

    expect([
      dashboardOverviewFullSlots(3, null), dashboardOverviewFullSlots(3, 0), dashboardOverviewFullSlots(3, 1),
      dashboardOverviewFullSlots(4, 0), dashboardOverviewFullSlots(4, 2), dashboardOverviewFullSlots(1, 0),
    ]).toEqual([[false, false, false], [true, false, false], [true, true, true], [true, false, false, true], [false, false, true, true], [true]]);
  });

  it('单位别名、翼骑兵白名单、完全重名自动识别与辨名提示', () => {
    const fams = collapse(CORE.units, CORE.fam);
    const cz = (en: string) => civByEn(en)?.zh;
    const items: SearchItem[] = fams.map(({ u }) => ({ kind: 'unit', id: String(u.id), zh: u.zh, en: u.en, href: `/unit/${u.id}`, sub: '', aliases: UNIT_ALIASES[u.id] }));

    expect(UNIT_ALIAS_ROWS.map(([, a]) => a).sort()).toEqual(['冲车', '和尚', '圣骑士', '投石车', '斥候', '波斯象', '骆驼', '骑射', '匈牙利轻骑兵', '匈牙利輕騎兵'].sort());
    const official = new Set(CORE.units.map((u) => nameKey(u.zh)));
    for (const [id, a] of UNIT_ALIAS_ROWS) {
      expect(official.has(a)).toBe(false);
      const hit = search(items, a).find((x) => x.id === String(id))!;
      expect(score(hit, a)).toBeGreaterThanOrEqual(TIER.alias);
    }
    const allAliases = Object.values(UNIT_ALIASES).flat();
    for (const bad of ['散兵', '投石机', '游侠骑兵', '战象', '侦察骑', '条顿', '芒古代', ...PENDING_UNIT_ALIASES.map(([, a]) => a)]) expect(allAliases).not.toContain(bad);
    expect([UNIT_ALIASES[441], UNIT_ALIASES[1707], search(items, '战象')[0]?.id, search(items, '游侠')[0]?.id]).toEqual([['匈牙利轻骑兵', '匈牙利輕騎兵'], undefined, '239', '569']);

    for (const alias of ['匈牙利轻骑兵', '匈牙利輕騎兵']) {
      expect(search(items, alias).map((x) => x.id)).toEqual(['441']);
      const sel = (o: Partial<UnitFilters> = {}) => filterUnitFamilies(CORE.units, CORE.fam, { query: alias, type: '', age: '', dlc: '', ...o }).map(({ u }) => u.id);
      expect([sel(), sel({ civ: 'Cumans', type: 'UnitUpgrade', age: '4', role: 'cavalry' }), sel({ civ: 'Poles' })]).toEqual([[441], [441], []]);
    }
    for (const [q, ids] of [['Hussar', ['441', '1707']], ['Winged Hussar', ['1707']], ['翼骑兵', ['441', '1707']], ['波兰翼骑兵', ['1707']]] as const) {
      const r = search(items, q);
      expect([r.map((x) => x.id), score(r[0]!, q)]).toEqual([[...ids], TIER.exact]);
    }

    const g = dupNameGroups(CORE.units);
    expect([[...g.keys()].sort(), g.get('楼船')!.map((u) => u.id).sort(), g.get('战车')!.map((u) => u.id).sort(), nameKey(' 战<BR/>车 ')]).toEqual([
      ['战车', '楼船'], [1750, 1948], [1759, 1962], '战车',
    ]);
    expect([
      dupPeers(CORE.unitById[1750]!, CORE.units).map((u) => u.id),
      dupPeers(CORE.unitById[1759]!, CORE.units).map((u) => u.id),
      civNote(CORE.unitById[1750]!, cz),
      civNote(CORE.unitById[1948]!, cz),
      dupIdsIn([CORE.unitById[1750]!, CORE.unitById[1948]!]),
      dupIdsIn([CORE.unitById[1750]!, CORE.unitById[441]!]).size,
    ]).toEqual([[1948], [1962], '达罗毗荼', '中国等 5 个文明', new Set([1750, 1948]), 0]);
    expect(resolveUnitPeers(CORE.unitById[441]!, CORE.units, { unitById: CORE.unitById, fam: CORE.fam })?.confusableNotice).toMatchObject({ otherId: 1707, ctaLabel: '查看波兰翼骑兵详情' });
    expect(resolveUnitPeers(CORE.unitById[1707]!, CORE.units, { unitById: CORE.unitById, fam: CORE.fam })?.confusableNotice).toMatchObject({ otherId: 441, ctaLabel: '查看翼骑兵详情' });
    for (const id of [239, 1132, 1750, 1948, 1759, 1962]) expect(resolveUnitPeers(CORE.unitById[id]!, CORE.units, { unitById: CORE.unitById, fam: CORE.fam })?.confusableNotice).toBeNull();
  });
});

describe('实体目录宽容器吸顶测量与键盘聚焦补滚调度', () => {
  let fakeWindow: FakeWindow;
  let header: FakeElement;
  let overlay: FakeElement | null;
  let fakeDoc: { activeElement: FakeElement | null; documentElement: { scrollHeight: number }; querySelector: (s: string) => FakeElement | null };

  const fixture = (headBox = rect(64, 104), itemBox = rect(80, 144), targetBox = rect(90, 122)) => {
    const root = new FakeElement({ id: 'units' });
    const grid = new FakeElement({ id: 'ugrid', attrs: { 'data-view': 'compact' } });
    const head = new FakeElement({ classes: ['unit-head'], box: headBox });
    const item = new FakeElement({ classes: ['ec-item', 'unit-row'], box: itemBox });
    const target = new FakeElement({ classes: ['ec-name-link'], box: targetBox });
    root.append(grid);
    grid.append(head, item);
    item.append(target);
    return { root, grid, head, item, target };
  };

  beforeEach(() => {
    fakeWindow = new FakeWindow();
    header = new FakeElement({ box: rect(0, 64) });
    overlay = null;
    fakeDoc = {
      activeElement: null,
      documentElement: { scrollHeight: 5000 },
      querySelector: (s) => (s === 'header.topbar' ? header : s.includes('.cp-panel') ? overlay : null),
    };
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('HTMLElement', FakeElement);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('吸顶变量同步、hook 卸载、吸顶/释放/手机轻条测量与键盘补滚守卫', async () => {
    const root = new FakeElement();
    syncEntityStickyLayout(root as unknown as HTMLElement);
    expect([root.style.values.get('--ec-header-h'), root.style.values.get('--ec-aside-top')]).toEqual(['64px', '64px']);

    let view: ReactTestRenderer | undefined;
    function Harness() { useEntityStickyLayout({ current: root as unknown as HTMLElement }); return null; }
    await act(async () => { view = create(createElement(Harness)); });
    expect(fakeWindow.listeners.get('resize')?.size).toBe(1);
    await act(async () => view?.unmount());
    expect(fakeWindow.listeners.get('resize')?.size ?? 0).toBe(0);

    expect([
      measureCatalogStickyBottom(null, true),
      measureCatalogStickyBottom(fixture(rect(0, 0)).root as unknown as HTMLElement, true),
      measureCatalogStickyBottom(fixture(rect(220, 260)).root as unknown as HTMLElement, true),
      measureCatalogStickyBottom(fixture(rect(64, 104)).root as unknown as HTMLElement, true),
      measureCatalogStickyBottom(fixture(rect(44, 84)).root as unknown as HTMLElement, true),
      measureCatalogStickyBottom(fixture(rect(20, 61)).root as unknown as HTMLElement, true),
      measureCatalogStickyReserve(fixture(rect(220, 260)).root as unknown as HTMLElement, true),
    ]).toEqual([64, 64, 64, 104, 84, 64, 104]);

    const mobile = fixture(rect(0, 0));
    mobile.root.append(new FakeElement({ attrs: { 'data-cat-mobile-bar': 'true' }, box: rect(0, 92) }));
    expect([measureCatalogStickyBottom(mobile.root as unknown as HTMLElement, false), measureCatalogStickyReserve(mobile.root as unknown as HTMLElement, false)]).toEqual([92, 92]);

    const covered = fixture();
    expect([revealCatalogKeyboardFocus(covered.root as unknown as HTMLElement, covered.target as unknown as HTMLElement), fakeWindow.scrollCalls]).toEqual([true, [970]]);
    const visible = fixture(rect(64, 104), rect(112, 176), rect(122, 154));
    expect(revealCatalogKeyboardFocus(visible.root as unknown as HTMLElement, visible.target as unknown as HTMLElement)).toBe(false);
    const gridMode = fixture();
    gridMode.grid.attrs.set('data-view', 'grid');
    expect(revealCatalogKeyboardFocus(gridMode.root as unknown as HTMLElement, gridMode.target as unknown as HTMLElement)).toBe(false);

    // focus guard: Tab -> focusin -> rAF; pointer/wheel/touch/Enter/overlay cancel
    const runGuard = (cancelEvent?: string, useOverlay = false) => {
      const { root: r, target: t } = fixture();
      const reveal = vi.fn(() => true);
      const cleanup = createEntityCompactFocusGuard(r as unknown as HTMLElement, reveal as never);
      fakeDoc.activeElement = t;
      overlay = useOverlay ? new FakeElement({ classes: ['cp-panel'] }) : null;
      fakeWindow.dispatch('keydown', { key: cancelEvent === 'Enter' ? 'Enter' : 'Tab', defaultPrevented: false, isComposing: false });
      fakeWindow.dispatch('focusin', { target: t });
      if (cancelEvent && cancelEvent !== 'Enter') fakeWindow.dispatch(cancelEvent, {});
      fakeWindow.runRaf();
      cleanup();
      return reveal.mock.calls.length;
    };
    expect([runGuard(), runGuard('pointerdown'), runGuard('wheel'), runGuard('touchstart'), runGuard('Enter'), runGuard(undefined, true)]).toEqual([1, 0, 0, 0, 0, 0]);
  });
});

describe('四目录零结果去重、状态判定优先级与无词筛空组合', () => {
  it('覆盖加载/失败/无效/全量为零/无条件/有命中/真零结果状态分支与文案', () => {
    const onRetry = vi.fn();
    const onReset = vi.fn();
    const base = {
      prefix: 'units' as const,
      entityZh: '单位',
      countUnit: '个系列',
      emptyClassName: 'unit-filter-empty',
      corePending: false,
      coreError: false,
      hasInvalidFilters: false,
      matched: 0,
      total: 163,
      filtered: true,
      onRetry,
      onReset,
    };

    // 1. 加载/失败/坏条件优先，绝不隐藏栏内全清
    const loading = buildCatalogStatusAndBox({ ...base, corePending: true });
    expect([loading.stateBox?.kind, loading.showActiveBarReset, isCatalogResultFilteredEmpty(loading.resultState, true)]).toEqual(['loading', true, false]);
    const errored = buildCatalogStatusAndBox({ ...base, coreError: true });
    expect([errored.stateBox?.kind, errored.stateBox?.kind === 'error' ? errored.stateBox.actionLabel : null, errored.showActiveBarReset]).toEqual(['error', '重试', true]);
    const invalid = buildCatalogStatusAndBox({ ...base, hasInvalidFilters: true });
    expect([invalid.stateBox?.kind, invalid.stateBox?.kind === 'invalid' ? invalid.stateBox.actionLabel : null, invalid.showActiveBarReset]).toEqual(['invalid', '清空筛选', true]);

    // 2. 数据全量为零：不隐藏原恢复手段，也不承诺清空筛选可恢复
    for (const filtered of [true, false]) {
      const zeroTotal = buildCatalogStatusAndBox({ ...base, total: 0, matched: 0, filtered });
      expect(zeroTotal.showActiveBarReset).toBe(true);
      expect(isCatalogResultFilteredEmpty(zeroTotal.resultState, false)).toBe(false);
      expect(zeroTotal.stateBox).toMatchObject({ kind: 'empty', title: '暂无单位资料' });
      expect(zeroTotal.stateBox && 'actionLabel' in zeroTotal.stateBox ? zeroTotal.stateBox.actionLabel : undefined).toBeUndefined();
    }

    // 3. 无生效条件与有命中（含全量命中）：仅栏内保留全清（无条件时不渲染条件栏）
    const noFilter = buildCatalogStatusAndBox({ ...base, filtered: false, matched: 163 });
    expect([noFilter.stateBox, noFilter.showActiveBarReset]).toEqual([null, true]);
    for (const matched of [40, 163]) {
      const hit = buildCatalogStatusAndBox({ ...base, filtered: true, matched });
      expect([hit.stateBox, hit.showActiveBarReset, isCatalogResultFilteredEmpty(hit.resultState, false)]).toEqual([null, true, false]);
    }

    // 4. 真零结果：三实体统一文案与唯一空卡全清，栏内全清卸载
    for (const [prefix, entityZh, countUnit, emptyClassName, total] of [
      ['units', '单位', '个系列', 'unit-filter-empty', 163],
      ['buildings', '建筑', '座建筑', 'b-empty', 38],
      ['techs', '科技', '项科技', 'tech-empty', 199],
    ] as const) {
      const empty = buildCatalogStatusAndBox({ ...base, prefix, entityZh, countUnit, emptyClassName, total, matched: 0, filtered: true });
      expect(empty.showActiveBarReset).toBe(false);
      expect(isCatalogResultFilteredEmpty(empty.resultState, false)).toBe(true);
      expect(empty.stateBox).toEqual({
        kind: 'empty',
        title: `没有符合条件的${entityZh}`,
        body: CATALOG_FILTERED_EMPTY_BODY,
        actionLabel: '清空筛选',
        onAction: onReset,
        className: emptyClassName,
        testId: `${prefix}-empty`,
      });
    }

    expect([
      isCatalogFilteredEmpty({ loading: true, error: false, invalid: false, total: 56, filtered: true, matched: 0 }),
      isCatalogFilteredEmpty({ loading: false, error: true, invalid: false, total: 56, filtered: true, matched: 0 }),
      isCatalogFilteredEmpty({ loading: false, error: false, invalid: true, total: 56, filtered: true, matched: 0 }),
      isCatalogFilteredEmpty({ loading: false, error: false, invalid: false, total: 0, filtered: true, matched: 0 }),
      isCatalogFilteredEmpty({ loading: false, error: false, invalid: false, total: 56, filtered: false, matched: 0 }),
      isCatalogFilteredEmpty({ loading: false, error: false, invalid: false, total: 56, filtered: true, matched: 1 }),
      isCatalogFilteredEmpty({ loading: false, error: false, invalid: false, total: 56, filtered: true, matched: 0 }),
    ]).toEqual([false, false, false, false, false, false, true]);
  });

  it('条件栏按状态挂载或卸载栏内全清，且四页无词候选合法并确为零交集', () => {
    const noop = () => {};
    const chips = [{ key: 'q', label: '搜索 · “zzzxxx”', removeLabel: '移除搜索zzzxxx', onRemove: noop }];
    const countButtons = (node: ReturnType<typeof createElement>) => {
      const tree = create(node);
      const resetBtns = tree.root.findAll((el) => el.type === 'button' && el.props.className === 'cat-reset-btn');
      const allBtns = tree.root.findAllByType('button');
      tree.unmount();
      return { resetCount: resetBtns.length, totalButtons: allBtns.length };
    };

    expect(countButtons(createElement(EntityActiveFilterBar, { chips, invalidParams: [], onReset: noop }))).toEqual({ resetCount: 1, totalButtons: 2 });
    expect(countButtons(createElement(EntityActiveFilterBar, { chips, invalidParams: [], showReset: false, onReset: noop }))).toEqual({ resetCount: 0, totalButtons: 1 });
    expect(countButtons(createElement(EntityActiveFilterBar, { chips: [], invalidParams: [], showReset: true, onReset: noop }))).toEqual({ resetCount: 0, totalButtons: 0 });
    expect(countButtons(createElement(EntityStateBox, { kind: 'empty', title: '暂无单位资料', body: '当前没有可显示的单位资料。' }))).toEqual({ resetCount: 0, totalButtons: 0 });

    const civBarProps = {
      filters: { q: 'zzzxxx', ty: 'cav', dlc: '' },
      conditions: [],
      resolved: [],
      hasContext: true,
      onRemoveFilter: noop,
      onRemoveCondition: noop,
      onReset: noop,
    };
    expect(countButtons(createElement(MemoryRouter, null, createElement(CivActiveFilterBar, civBarProps)))).toEqual({ resetCount: 1, totalButtons: 3 });
    expect(countButtons(createElement(MemoryRouter, null, createElement(CivActiveFilterBar, { ...civBarProps, isFilteredEmpty: true })))).toEqual({ resetCount: 0, totalButtons: 2 });

    // 验证四页无词筛空组合均合法且交集确为零，单删后恢复预期数量
    const civCtx = { units: CORE.units, techs: CORE.techs, trees };
    const civNoQ = readCivRequirements(new URLSearchParams('ty=cav&req=u:759'), EMPTY_CIV_FILTERS);
    const civZero = browseCivs(civs, civNoQ.filters, civNoQ.conditions, civCtx);
    const civRestored = browseCivs(civs, civNoQ.filters, [], civCtx);
    expect([civZero.loading, civZero.blocked, civZero.civs.length, civRestored.civs.length]).toEqual([false, false, 0, 28]);

    const unitNoQ = readUnitCatalogQuery(new URLSearchParams('type=UniqueUnit&age=1'));
    expect([unitNoQ.hasInvalidFilters, buildUnitCatalog(CORE, unitNoQ.query).items.length, buildUnitCatalog(CORE, { ...unitNoQ.query, type: '' }).items.length]).toEqual([false, 0, 5]);

    const bldgNoQ = readBuildingCatalogQuery(new URLSearchParams('type=other&age=1'));
    expect([bldgNoQ.hasInvalidFilters, buildBuildingCatalog(CORE, bldgNoQ.query).items.length, buildBuildingCatalog(CORE, { ...bldgNoQ.query, age: '' }).items.length]).toEqual([false, 0, 5]);

    const validBuildingIds = new Set(buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams(), null).query).buildingIds);
    const techNoQ = readTechCatalogQuery(new URLSearchParams('type=UniqueTech&building=12'), validBuildingIds);
    expect([techNoQ.hasInvalidFilters, buildTechCatalog(CORE, techNoQ.query).items.length, buildTechCatalog(CORE, { ...techNoQ.query, building: '' }).items.length]).toEqual([false, 0, 112]);
  });
});

describe('useEntityCatalogHotkeys 布局阶段同步挂载与跨目录切换防吞键', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('在 commit 的 layout 阶段同步切换 document keydown 监听、跳过无效引用且不因状态变化重绑', async () => {
    class MockEl {
      tagName: string;
      isContentEditable: boolean;
      isConnected: boolean;
      focus = vi.fn();
      constructor(tagName = 'DIV', opts: { editable?: boolean; connected?: boolean } = {}) {
        this.tagName = tagName;
        this.isContentEditable = Boolean(opts.editable);
        this.isConnected = opts.connected ?? true;
      }
    }
    const listeners = new Set<(e: Record<string, unknown>) => void>();
    const addSpy = vi.fn((type: string, cb: (e: Record<string, unknown>) => void) => {
      if (type === 'keydown') listeners.add(cb);
    });
    const removeSpy = vi.fn((type: string, cb: (e: Record<string, unknown>) => void) => {
      if (type === 'keydown') listeners.delete(cb);
    });
    let overlayOpen = false;
    vi.stubGlobal('window', {});
    vi.stubGlobal('HTMLElement', MockEl);
    vi.stubGlobal('document', {
      addEventListener: addSpy,
      removeEventListener: removeSpy,
      querySelector: () => (overlayOpen ? new MockEl('DIV') : null),
    });

    const fire = (overrides: Record<string, unknown> = {}) => {
      const ev = {
        key: '/',
        defaultPrevented: false,
        isComposing: false,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: new MockEl('BODY'),
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...overrides,
      };
      for (const cb of [...listeners]) cb(ev);
      return ev;
    };

    const civSearch = new MockEl('INPUT', { connected: true });
    const unitSearch = new MockEl('INPUT', { connected: true });
    const civRef: { current: HTMLInputElement | null } = { current: civSearch as unknown as HTMLInputElement };
    const unitRef: { current: HTMLInputElement | null } = { current: unitSearch as unknown as HTMLInputElement };

    function Harness({ route, previewOpen, narrowModalOpen, onClose }: { route: 'civs' | 'units'; previewOpen: boolean; narrowModalOpen: boolean; onClose: () => void }) {
      useEntityCatalogHotkeys({
        previewOpen,
        narrowModalOpen,
        searchRef: route === 'civs' ? civRef : unitRef,
        closePreview: onClose,
      });
      return null;
    }

    const close1 = vi.fn();
    const close2 = vi.fn();
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(createElement(Harness, { route: 'civs', previewOpen: false, narrowModalOpen: false, onClose: close1 }));
    });
    expect([addSpy.mock.calls.length, removeSpy.mock.calls.length, listeners.size]).toEqual([1, 0, 1]);

    // 切换路由时旧监听同步卸下、新监听同步挂上，直接命中 #uq 而不会被旧目录吞键
    await act(async () => {
      view.update(createElement(Harness, { route: 'units', previewOpen: true, narrowModalOpen: false, onClose: close2 }));
    });
    expect([addSpy.mock.calls.length, removeSpy.mock.calls.length, listeners.size]).toEqual([2, 1, 1]);
    const slashUnit = fire();
    expect([slashUnit.defaultPrevented, civSearch.focus.mock.calls.length, unitSearch.focus.mock.calls.length]).toEqual([true, 0, 1]);

    // 状态与回调更新不重绑 document 监听，Escape 仍读取最新回调
    await act(async () => {
      view.update(createElement(Harness, { route: 'units', previewOpen: true, narrowModalOpen: false, onClose: close1 }));
    });
    expect([addSpy.mock.calls.length, removeSpy.mock.calls.length, listeners.size]).toEqual([2, 1, 1]);
    const esc = fire({ key: 'Escape' });
    expect([esc.defaultPrevented, close1.mock.calls.length, close2.mock.calls.length]).toEqual([true, 1, 0]);

    // 浮层、可编辑目标、修饰键、合成态、窄屏模态均不抢焦且不拦截
    overlayOpen = true;
    expect(fire().defaultPrevented).toBe(false);
    overlayOpen = false;
    expect(fire({ target: new MockEl('INPUT') }).defaultPrevented).toBe(false);
    expect(fire({ target: new MockEl('DIV', { editable: true }) }).defaultPrevented).toBe(false);
    expect(fire({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(fire({ isComposing: true }).defaultPrevented).toBe(false);
    await act(async () => {
      view.update(createElement(Harness, { route: 'units', previewOpen: false, narrowModalOpen: true, onClose: close1 }));
    });
    expect(fire().defaultPrevented).toBe(false);

    // 断开连接或空 searchRef 不调用 preventDefault，避免静默吞掉 '/'
    await act(async () => {
      view.update(createElement(Harness, { route: 'units', previewOpen: false, narrowModalOpen: false, onClose: close1 }));
    });
    unitSearch.isConnected = false;
    expect(fire().defaultPrevented).toBe(false);
    unitRef.current = null;
    expect(fire().defaultPrevented).toBe(false);
    await act(async () => view.unmount());
    expect(listeners.size).toBe(0);
  });
});
