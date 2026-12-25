import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearBuildingCivGuide,
  focusBuildingElementAfterRender,
  openBuildingCivFrom,
  settleBuildingCivGuide,
} from '../../src/features/buildings/buildingCivGuide';
import {
  measureChapterFade,
  observeDetailChapterSpy,
  scrollChapterItemIntoView,
} from '../../src/shared/utils/entityPreviewShared';

interface FakeElement {
  id: string;
  isConnected: boolean;
  ariaExpanded: string;
  rect: { top: number; bottom: number };
  scrollIntoView: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  click: ReturnType<typeof vi.fn>;
  getAttribute: (name: string) => string | null;
  getBoundingClientRect: () => { top: number; bottom: number };
  closest: (selector: string) => FakeElement | null;
}

function makeElement(id: string, opts: { top?: number; bottom?: number; expanded?: boolean; isConnected?: boolean } = {}): FakeElement {
  const el: FakeElement = {
    id,
    isConnected: opts.isConnected ?? true,
    ariaExpanded: opts.expanded ? 'true' : 'false',
    rect: { top: opts.top ?? 120, bottom: opts.bottom ?? 164 },
    scrollIntoView: vi.fn(),
    focus: vi.fn(),
    click: vi.fn(() => {
      el.ariaExpanded = 'true';
    }),
    getAttribute(name: string) {
      return name === 'aria-expanded' ? el.ariaExpanded : null;
    },
    getBoundingClientRect() {
      return el.rect;
    },
    closest() {
      return null;
    },
  };
  return el;
}

describe('buildingCivGuide（issue 2058）', () => {
  let elements: Map<string, FakeElement>;
  let mediaMatches: Record<string, boolean>;
  let scrollToSpy: ReturnType<typeof vi.fn>;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let cancelRafSpy: ReturnType<typeof vi.fn>;

  function flushFrames(count = 2) {
    for (let i = 0; i < count; i++) {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) cb(0);
    }
  }

  beforeEach(() => {
    elements = new Map();
    mediaMatches = {
      '(max-width: 900px)': false,
      '(prefers-reduced-motion: reduce)': false,
    };
    scrollToSpy = vi.fn();
    rafQueue = new Map();
    nextRafId = 1;
    cancelRafSpy = vi.fn((id: number) => {
      rafQueue.delete(id);
    });

    vi.stubGlobal('window', {
      innerHeight: 900,
      scrollY: 640,
      scrollX: 0,
      scrollTo: scrollToSpy,
      matchMedia: vi.fn((query: string) => ({
        matches: Boolean(mediaMatches[query]),
        media: query,
      })),
    });

    vi.stubGlobal('document', {
      getElementById: (id: string) => elements.get(id) ?? null,
      querySelector: (selector: string) => {
        if (selector === 'nav.detail-chapters') {
          return { getBoundingClientRect: () => ({ top: 68, bottom: 113 }) };
        }
        return null;
      },
    });

    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);
  });

  afterEach(() => {
    clearBuildingCivGuide();
    vi.unstubAllGlobals();
  });

  it('<= 900px 手机底部抽屉跳过滚屏，直接聚焦并点击 #building-civ', () => {
    mediaMatches['(max-width: 900px)'] = true;
    const picker = makeElement('building-civ', { top: -240, bottom: -196 });
    const trigger = makeElement('trigger-btn');
    elements.set('building-civ', picker);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);

    expect(picker.scrollIntoView).not.toHaveBeenCalled();
    expect(picker.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(picker.click).toHaveBeenCalledTimes(1);
  });

  it('> 900px 桌面弹层在 #building-civ 离屏时先平滑滚屏再点击打开', () => {
    const picker = makeElement('building-civ', { top: -120, bottom: -76 });
    const trigger = makeElement('trigger-btn');
    elements.set('building-civ', picker);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);

    expect(picker.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
    expect(picker.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(picker.click).toHaveBeenCalledTimes(1);
  });

  it('select 选定有效文明后经双帧 rAF 将工具区滚入视口并落焦目标已解锁链接', () => {
    const picker = makeElement('building-civ', { top: 140, bottom: 184 });
    const trigger = makeElement('trigger-btn');
    const unlockedLink = makeElement('building-healing-entry', { top: 1120, bottom: 1164 });
    const toolsWrap = makeElement('tools-wrap', { top: 1080, bottom: 1200 });
    unlockedLink.closest = (sel: string) => (sel === '.bd-tools-wrap' ? toolsWrap : null);
    elements.set('building-civ', picker);
    elements.set('building-healing-entry', unlockedLink);

    openBuildingCivFrom('building-healing-entry', trigger as unknown as HTMLElement);
    settleBuildingCivGuide('select', 'Britons');

    expect(unlockedLink.focus).not.toHaveBeenCalled();
    flushFrames(1);
    expect(unlockedLink.focus).not.toHaveBeenCalled();
    flushFrames(1);

    expect(toolsWrap.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
    expect(unlockedLink.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(scrollToSpy).not.toHaveBeenCalled();
  });

  it('cancel 或清空选择时还原原 scrollY 并将焦点退回原触发按钮', () => {
    const picker = makeElement('building-civ', { top: 140, bottom: 184 });
    const trigger = makeElement('trigger-btn');
    elements.set('building-civ', picker);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);
    settleBuildingCivGuide('cancel');
    flushFrames(2);

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'smooth' });
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });

    scrollToSpy.mockClear();
    trigger.focus.mockClear();
    picker.ariaExpanded = 'false';

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);
    settleBuildingCivGuide('select', '');
    flushFrames(2);

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'smooth' });
    expect(trigger.focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('outside 关闭不抢滚位和焦点，仅清理挂起状态', () => {
    const picker = makeElement('building-civ', { top: 140, bottom: 184 });
    const trigger = makeElement('trigger-btn');
    const unlockedLink = makeElement('building-construction-entry', { top: 1000, bottom: 1044 });
    elements.set('building-civ', picker);
    elements.set('building-construction-entry', unlockedLink);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);
    settleBuildingCivGuide('outside');
    settleBuildingCivGuide('select', 'Franks');
    flushFrames(2);

    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(trigger.focus).not.toHaveBeenCalled();
    expect(unlockedLink.focus).not.toHaveBeenCalled();
  });

  it('clearBuildingCivGuide 同步取消挂起的 rAF 且清空挂起状态', () => {
    const picker = makeElement('building-civ', { top: 140, bottom: 184 });
    const trigger = makeElement('trigger-btn');
    const unlockedLink = makeElement('building-construction-entry', { top: 1000, bottom: 1044 });
    elements.set('building-civ', picker);
    elements.set('building-construction-entry', unlockedLink);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);
    settleBuildingCivGuide('select', 'Franks');
    clearBuildingCivGuide();
    flushFrames(2);

    expect(cancelRafSpy).toHaveBeenCalledTimes(1);
    expect(unlockedLink.focus).not.toHaveBeenCalled();

    // 唯一文明一步解锁后的 rAF 同样可被 clearBuildingCivGuide 取消
    focusBuildingElementAfterRender('building-construction-entry');
    flushFrames(1);
    clearBuildingCivGuide();
    flushFrames(1);
    expect(cancelRafSpy).toHaveBeenCalledTimes(2);
    expect(unlockedLink.focus).not.toHaveBeenCalled();
  });

  it('prefers-reduced-motion: reduce 时所有滚屏降级为 behavior: auto', () => {
    mediaMatches['(prefers-reduced-motion: reduce)'] = true;
    const picker = makeElement('building-civ', { top: -120, bottom: -76 });
    const trigger = makeElement('trigger-btn');
    elements.set('building-civ', picker);

    openBuildingCivFrom('building-construction-entry', trigger as unknown as HTMLElement);
    expect(picker.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });

    settleBuildingCivGuide('cancel');
    flushFrames(2);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'auto' });
  });
});

describe('observeDetailChapterSpy / measureChapterFade / scrollChapterItemIntoView', () => {
  it('measureChapterFade 在 2px 容差内不显示渐隐，溢出时按左右滚动位置切换', () => {
    expect(measureChapterFade({ scrollWidth: 302, clientWidth: 300, scrollLeft: 0 } as HTMLElement)).toEqual({ left: false, right: false });
    expect(measureChapterFade({ scrollWidth: 420, clientWidth: 300, scrollLeft: 0 } as HTMLElement)).toEqual({ left: false, right: true });
    expect(measureChapterFade({ scrollWidth: 420, clientWidth: 300, scrollLeft: 50 } as HTMLElement)).toEqual({ left: true, right: true });
    expect(measureChapterFade({ scrollWidth: 420, clientWidth: 300, scrollLeft: 120 } as HTMLElement)).toEqual({ left: true, right: false });
  });

  it('scrollChapterItemIntoView 首末项贴边、中间项预留 42px 渐隐与焦环安全区', () => {
    const scrollTo = vi.fn();
    const makeTrack = (scrollLeft: number) =>
      ({ scrollWidth: 600, clientWidth: 300, scrollLeft, scrollTo, getBoundingClientRect: () => ({ left: 0, width: 300 }) }) as unknown as HTMLElement;
    const makeBtn = (left: number, width: number) =>
      ({ offsetLeft: left, offsetWidth: width, getBoundingClientRect: () => ({ left, width }) }) as unknown as HTMLElement;

    scrollChapterItemIntoView(makeTrack(90), makeBtn(0, 60), true, false);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'auto' });

    scrollChapterItemIntoView(makeTrack(0), makeBtn(520, 80), false, true);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 300, behavior: 'auto' });

    scrollChapterItemIntoView(makeTrack(0), makeBtn(240, 60), false, false);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 42, behavior: 'auto' });
  });

  it('共享 scroll-spy 支持折叠末节触底保护、锁定防闪、手动收起回退与滚轮打断', () => {
    let scrollY = 0;
    let docHeight = 2000;
    let rafId = 1;
    const rafs = new Map<number, FrameRequestCallback>();
    const listeners = new Map<string, Set<EventListener>>();
    const cssVars = new Map<string, string>();
    const sections = new Map<string, { top: number; rect: { top: number; bottom: number; height: number } }>([
      ['sec-topology', { top: 300, rect: { top: 300, bottom: 700, height: 400 } }],
      ['sec-resources', { top: 700, rect: { top: 700, bottom: 1100, height: 400 } }],
      ['sec-opening', { top: 1100, rect: { top: 1100, bottom: 1700, height: 600 } }],
      ['sec-provenance', { top: 1700, rect: { top: 1700, bottom: 1750, height: 50 } }],
    ]);
    const flush = (times = 1) => {
      for (let i = 0; i < times; i++) {
        const list = [...rafs.entries()];
        rafs.clear();
        for (const [, cb] of list) cb(0);
      }
    };
    const add = (t: string, fn: EventListener) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t)!.add(fn); };
    const rem = (t: string, fn: EventListener) => { listeners.get(t)?.delete(fn); };

    vi.stubGlobal('window', {
      innerHeight: 800,
      get scrollY() { return scrollY; },
      requestAnimationFrame: (cb: FrameRequestCallback) => { const id = rafId++; rafs.set(id, cb); return id; },
      cancelAnimationFrame: (id: number) => { rafs.delete(id); },
      setTimeout: vi.fn(() => 99),
      clearTimeout: vi.fn(),
      addEventListener: add,
      removeEventListener: rem,
    });
    const root = {
      style: {
        getPropertyValue: (k: string) => cssVars.get(k) ?? '',
        setProperty: (k: string, v: string) => { cssVars.set(k, v); },
      },
    };
    vi.stubGlobal('document', {
      documentElement: { get scrollHeight() { return docHeight; } },
      querySelector: (sel: string) => (sel === 'header.topbar' ? { getBoundingClientRect: () => ({ height: 64 }) } : null),
      getElementById: (id: string) => {
        const s = sections.get(id);
        return s ? { getBoundingClientRect: () => s.rect } : null;
      },
    });

    const nav = {
      parentElement: root,
      closest: () => root,
      getBoundingClientRect: () => ({ top: 64, bottom: 121, height: 57 }),
    } as unknown as HTMLElement;

    const excluded = new Set<string>(['sec-provenance']);
    let preferred: string | null = null;
    let active: string | null = null;
    const spy = observeDetailChapterSpy({
      nav,
      itemIds: ['sec-topology', 'sec-resources', 'sec-opening', 'sec-provenance'],
      firstId: 'sec-topology',
      fallbackBarHeight: 57,
      fallbackBottom: 121,
      heightCssVar: '--civ-chapter-bar-height',
      getExcludedIds: () => excluded,
      getPreferredId: () => preferred,
      clearPreferredId: () => { preferred = null; },
      onActiveId: (id) => { active = id; },
    });
    flush(1);
    expect(cssVars.get('--detail-nav-top')).toBe('64px');
    expect(cssVars.get('--detail-chapter-bar-h')).toBe('57px');
    expect(cssVars.get('--civ-chapter-bar-height')).toBe('57px');
    expect(active).toBe('sec-topology');

    // 折叠态触底不抢占为 sec-provenance，保持 sec-opening
    scrollY = 1200;
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-opening');

    // 展开态触底即切换为 sec-provenance；再次折叠立即回退 sec-opening
    excluded.delete('sec-provenance');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-provenance');
    excluded.add('sec-provenance');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-opening');

    // 点选折叠的 sec-provenance 时先锁住目标（不因尚未提交 open 而立刻解锁）
    spy.lockTarget('sec-provenance');
    expect(active).toBe('sec-provenance');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-provenance');

    // React 提交展开后再收起 -> 立即解除锁并回退 sec-opening
    excluded.delete('sec-provenance');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-provenance');
    excluded.add('sec-provenance');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-opening');

    // 平滑滚动锁定期间经过中间节不闪烁；wheel 打断立刻按真实位置重算
    scrollY = 200;
    docHeight = 2000;
    sections.set('sec-topology', { top: 0, rect: { top: -80, bottom: 320, height: 400 } });
    sections.set('sec-resources', { top: 400, rect: { top: 100, bottom: 500, height: 400 } });
    sections.set('sec-opening', { top: 800, rect: { top: 500, bottom: 1100, height: 600 } });
    spy.lockTarget('sec-opening');
    expect(active).toBe('sec-opening');
    spy.schedule();
    flush(1);
    expect(active).toBe('sec-opening');
    for (const fn of listeners.get('wheel') ?? []) fn(new Event('wheel'));
    flush(1);
    expect(active).toBe('sec-resources');

    spy.disconnect();
    vi.unstubAllGlobals();
  });
});
