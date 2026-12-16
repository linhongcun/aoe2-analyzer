import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntityCompactFocusGuard, syncEntityStickyLayout, useEntityStickyLayout } from '../../src/shared/hooks/useEntityCatalog';
import {
  measureCatalogStickyBottom,
  measureCatalogStickyReserve,
  revealCatalogKeyboardFocus,
} from '../../src/shared/utils/entityCatalogDom';

type Listener = (event: Record<string, unknown>) => void;

function rect(top: number, bottom: number, left = 0, right = 800): DOMRect {
  return {
    top,
    bottom,
    left,
    right,
    width: right - left,
    height: bottom - top,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function matchOne(el: FakeElement, selector: string): boolean {
  const attrs = [...selector.matchAll(/\[([\w-]+)="([^"]+)"\]/g)].map((m) => [m[1]!, m[2]!] as const);
  const bare = selector.replace(/\[[\w-]+="[^"]+"\]/g, '');
  const id = bare.match(/^#([\w-]+)/)?.[1];
  const classes = bare
    .replace(/^#[\w-]+/, '')
    .split('.')
    .map((x) => x.trim())
    .filter(Boolean);
  if (id && el.id !== id) return false;
  if (classes.some((name) => !el.classes.has(name))) return false;
  if (attrs.some(([name, value]) => el.attrs.get(name) !== value)) return false;
  return Boolean(id || classes.length || attrs.length);
}

class FakeElement {
  id = '';
  classes = new Set<string>();
  attrs = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  display = 'grid';
  visibility = 'visible';
  box = rect(0, 0);
  style = {
    values: new Map<string, string>(),
    setProperty(name: string, value: string) {
      this.values.set(name, value);
    },
  };

  constructor(init?: { id?: string; classes?: string[]; attrs?: Record<string, string>; box?: DOMRect; display?: string }) {
    if (init?.id) this.id = init.id;
    for (const cls of init?.classes ?? []) this.classes.add(cls);
    for (const [key, value] of Object.entries(init?.attrs ?? {})) this.attrs.set(key, value);
    if (init?.box) this.box = init.box;
    if (init?.display) this.display = init.display;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }

  contains(node: FakeElement | null): boolean {
    for (let cur: FakeElement | null = node; cur; cur = cur.parent) if (cur === this) return true;
    return false;
  }

  matches(selector: string): boolean {
    return selector.split(',').some((part) => matchOne(this, part.trim()));
  }

  closest(selector: string): FakeElement | null {
    if (this.matches(selector)) return this;
    return this.parent?.closest(selector) ?? null;
  }

  private walk(out: FakeElement[] = []): FakeElement[] {
    for (const child of this.children) {
      out.push(child);
      child.walk(out);
    }
    return out;
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.walk().filter((el) => el.matches(selector));
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  getBoundingClientRect(): DOMRect {
    return this.box;
  }
}

class FakeWindow {
  innerHeight = 900;
  scrollY = 1000;
  listeners = new Map<string, Set<Listener>>();
  rafQueue = new Map<number, Listener>();
  nextRafId = 1;
  scrollCalls: number[] = [];

  getComputedStyle = (el: FakeElement) => ({ display: el.display, visibility: el.visibility });

  scrollTo = (opts: { top: number }) => {
    this.scrollCalls.push(opts.top);
    this.scrollY = opts.top;
  };

  requestAnimationFrame = (cb: Listener) => {
    const id = this.nextRafId++;
    this.rafQueue.set(id, cb);
    return id;
  };

  cancelAnimationFrame = (id: number) => {
    this.rafQueue.delete(id);
  };

  addEventListener(type: string, cb: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }

  removeEventListener(type: string, cb: Listener): void {
    this.listeners.get(type)?.delete(cb);
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const cb of [...(this.listeners.get(type) ?? [])]) cb(event);
  }

  runRaf(): void {
    const queue = [...this.rafQueue.values()];
    this.rafQueue.clear();
    for (const cb of queue) cb({});
  }
}

let fakeWindow: FakeWindow;
let header: FakeElement;
let overlay: FakeElement | null;
let fakeDocument: {
  activeElement: FakeElement | null;
  documentElement: { scrollHeight: number };
  querySelector: (selector: string) => FakeElement | null;
};

function installGlobals(): void {
  fakeWindow = new FakeWindow();
  header = new FakeElement({ box: rect(0, 64) });
  overlay = null;
  fakeDocument = {
    activeElement: null,
    documentElement: { scrollHeight: 5000 },
    querySelector(selector: string) {
      if (selector === 'header.topbar') return header;
      if (selector.includes('.cp-panel')) return overlay;
      return null;
    },
  };
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('HTMLElement', FakeElement);
}

function catalogFixture(headBox = rect(64, 104), itemBox = rect(80, 144), targetBox = rect(90, 122)) {
  const root = new FakeElement({ id: 'units' });
  const grid = new FakeElement({ id: 'ugrid', attrs: { 'data-view': 'compact' } });
  const head = new FakeElement({ classes: ['unit-head'], box: headBox });
  const item = new FakeElement({ classes: ['ec-item', 'unit-row'], box: itemBox });
  const target = new FakeElement({ classes: ['ec-name-link'], box: targetBox });
  root.append(grid);
  grid.append(head, item);
  item.append(target);
  return { root, grid, head, item, target };
}

describe('实体目录宽容器吸顶测量', () => {
  beforeEach(installGlobals);
  afterEach(() => vi.unstubAllGlobals());

  it('顶栏高度同步写入吸顶表头与右栏共用变量', () => {
    const root = new FakeElement();
    syncEntityStickyLayout(root as unknown as HTMLElement);
    expect(root.style.values.get('--ec-header-h')).toBe('64px');
    expect(root.style.values.get('--ec-aside-top')).toBe('64px');
  });

  it('布局 hook 挂载即同步变量，卸载时移除窗口监听', async () => {
    const root = new FakeElement();
    const rootRef = { current: root as unknown as HTMLElement };
    function Harness() {
      useEntityStickyLayout(rootRef);
      return null;
    }
    let view: ReactTestRenderer | undefined;
    await act(async () => {
      view = create(createElement(Harness));
    });
    expect(root.style.values.get('--ec-header-h')).toBe('64px');
    expect(root.style.values.get('--ec-aside-top')).toBe('64px');
    expect(fakeWindow.listeners.get('resize')?.size).toBe(1);
    await act(async () => view?.unmount());
    expect(fakeWindow.listeners.get('resize')?.size ?? 0).toBe(0);
  });

  it('无表头、隐藏表头与正常文档流表头都不计虚高', () => {
    expect(measureCatalogStickyBottom(null, true)).toBe(64);
    const hidden = catalogFixture(rect(0, 0));
    expect(measureCatalogStickyBottom(hidden.root as unknown as HTMLElement, true)).toBe(64);
    const unstuck = catalogFixture(rect(220, 260));
    expect(measureCatalogStickyBottom(unstuck.root as unknown as HTMLElement, true)).toBe(64);
  });

  it('吸顶、部分释放与完全释放按真实下沿测量', () => {
    const stuck = catalogFixture(rect(64, 104));
    expect(measureCatalogStickyBottom(stuck.root as unknown as HTMLElement, true)).toBe(104);
    const partial = catalogFixture(rect(44, 84));
    expect(measureCatalogStickyBottom(partial.root as unknown as HTMLElement, true)).toBe(84);
    const released = catalogFixture(rect(20, 61));
    expect(measureCatalogStickyBottom(released.root as unknown as HTMLElement, true)).toBe(64);
  });

  it('回程预留在可见宽表时包含完整表头，无表头手机轻条分支保持原样', () => {
    const unstuck = catalogFixture(rect(220, 260));
    expect(measureCatalogStickyReserve(unstuck.root as unknown as HTMLElement, true)).toBe(104);
    const noHead = catalogFixture(rect(0, 0));
    const mobileBar = new FakeElement({ attrs: { 'data-cat-mobile-bar': 'true' }, box: rect(0, 92) });
    noHead.root.append(mobileBar);
    expect(measureCatalogStickyReserve(noHead.root as unknown as HTMLElement, false)).toBe(92);
    expect(measureCatalogStickyBottom(noHead.root as unknown as HTMLElement, false)).toBe(92);
  });

  it('非并排宽表可见紧凑表头优先计量，释放后实际下沿不计虚高', () => {
    header.box = rect(0, 60);
    const stuck = catalogFixture(rect(60, 100));
    expect(measureCatalogStickyBottom(stuck.root as unknown as HTMLElement, false)).toBe(100);
    expect(measureCatalogStickyReserve(stuck.root as unknown as HTMLElement, false)).toBe(100);

    const unstuck = catalogFixture(rect(220, 260));
    expect(measureCatalogStickyBottom(unstuck.root as unknown as HTMLElement, false)).toBe(60);
    expect(measureCatalogStickyReserve(unstuck.root as unknown as HTMLElement, false)).toBe(100);

    const partial = catalogFixture(rect(44, 84));
    expect(measureCatalogStickyBottom(partial.root as unknown as HTMLElement, false)).toBe(84);
    const released = catalogFixture(rect(19, 59));
    expect(measureCatalogStickyBottom(released.root as unknown as HTMLElement, false)).toBe(60);
    expect(measureCatalogStickyReserve(released.root as unknown as HTMLElement, false)).toBe(100);

    const noHead = catalogFixture(rect(0, 0));
    noHead.root.append(new FakeElement({ attrs: { 'data-cat-mobile-bar': 'true' }, box: rect(0, 92) }));
    expect(measureCatalogStickyBottom(noHead.root as unknown as HTMLElement, false)).toBe(92);
    expect(measureCatalogStickyReserve(noHead.root as unknown as HTMLElement, false)).toBe(92);
  });

  it('键盘补滚把被盖整行移到表头下沿后，已完整可见时不滚动', () => {
    const covered = catalogFixture();
    expect(revealCatalogKeyboardFocus(covered.root as unknown as HTMLElement, covered.target as unknown as HTMLElement)).toBe(true);
    expect(fakeWindow.scrollCalls).toEqual([970]);

    fakeWindow.scrollCalls = [];
    const visible = catalogFixture(rect(64, 104), rect(112, 176), rect(122, 154));
    expect(revealCatalogKeyboardFocus(visible.root as unknown as HTMLElement, visible.target as unknown as HTMLElement)).toBe(false);
    expect(fakeWindow.scrollCalls).toEqual([]);
  });

  it('窄容器无表头或网格视图目标不触发补滚', () => {
    const noHead = catalogFixture();
    noHead.head.box = rect(0, 0);
    expect(revealCatalogKeyboardFocus(noHead.root as unknown as HTMLElement, noHead.target as unknown as HTMLElement)).toBe(false);
    const gridMode = catalogFixture();
    gridMode.grid.attrs.set('data-view', 'grid');
    expect(revealCatalogKeyboardFocus(gridMode.root as unknown as HTMLElement, gridMode.target as unknown as HTMLElement)).toBe(false);
  });
});

describe('宽表键盘聚焦补滚调度', () => {
  beforeEach(installGlobals);
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const { root, target } = catalogFixture();
    const reveal = vi.fn(() => true);
    const cleanup = createEntityCompactFocusGuard(root as unknown as HTMLElement, reveal as never);
    fakeDocument.activeElement = target;
    return { root, target, reveal, cleanup };
  }

  it('Tab 后的行内控件 focusin 在下一帧补滚', () => {
    const { target, reveal, cleanup } = setup();
    fakeWindow.dispatch('keydown', { key: 'Tab', defaultPrevented: false, isComposing: false });
    fakeWindow.dispatch('focusin', { target });
    expect(reveal).not.toHaveBeenCalled();
    fakeWindow.runRaf();
    expect(reveal).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it('指针、滚轮、触摸与非 Tab 按键都会取消待补滚', () => {
    for (const type of ['pointerdown', 'wheel', 'touchstart']) {
      const { target, reveal, cleanup } = setup();
      fakeWindow.dispatch('keydown', { key: 'Tab', defaultPrevented: false, isComposing: false });
      fakeWindow.dispatch('focusin', { target });
      fakeWindow.dispatch(type, {});
      fakeWindow.runRaf();
      expect(reveal, type).not.toHaveBeenCalled();
      cleanup();
    }
    const { target, reveal, cleanup } = setup();
    fakeWindow.dispatch('keydown', { key: 'Enter', defaultPrevented: false, isComposing: false });
    fakeWindow.dispatch('focusin', { target });
    fakeWindow.runRaf();
    expect(reveal).not.toHaveBeenCalled();
    cleanup();
  });

  it('浮层打开、焦点已离开或监听器拆除后不补滚', () => {
    const first = setup();
    overlay = new FakeElement({ classes: ['cp-panel'] });
    fakeWindow.dispatch('keydown', { key: 'Tab', defaultPrevented: false, isComposing: false });
    fakeWindow.dispatch('focusin', { target: first.target });
    expect(fakeWindow.rafQueue.size).toBe(0);
    first.cleanup();

    overlay = null;
    const second = setup();
    fakeWindow.dispatch('keydown', { key: 'Tab', defaultPrevented: false, isComposing: false });
    fakeWindow.dispatch('focusin', { target: second.target });
    fakeDocument.activeElement = null;
    fakeWindow.runRaf();
    expect(second.reveal).not.toHaveBeenCalled();
    second.cleanup();

    const third = setup();
    third.cleanup();
    fakeWindow.dispatch('keydown', { key: 'Tab', defaultPrevented: false, isComposing: false });
    fakeWindow.dispatch('focusin', { target: third.target });
    fakeWindow.runRaf();
    expect(third.reveal).not.toHaveBeenCalled();
  });
});
