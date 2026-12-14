import { describe, expect, it } from 'vitest';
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
    expect(getDesktopToolGroups().map((entry) => entry.sections.length)).toEqual([3, 5, 1]);
    expect(getDrawerMoreGroups().map((entry) => entry.sections.length)).toEqual([2, 4]);
  });
});
