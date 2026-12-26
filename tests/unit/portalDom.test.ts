import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addUserInterventionListeners,
  focusRestoredReturnTarget,
  hasPendingLoadIndicator,
  isMainShowingLoading,
  pageReadyForRestore,
  resolveReturnFocusElement,
  terminalRestoreErrorTarget,
} from '../../src/app/navigation/portalDom';
import type { SearchReturnRecord } from '../../src/domain/portalNavigation';

class FakeClassList {
  private readonly values = new Set<string>();

  constructor(initial = '') {
    for (const value of initial.split(/\s+/u)) if (value) this.values.add(value);
  }

  contains(value: string): boolean {
    return this.values.has(value);
  }

  add(value: string) {
    this.values.add(value);
  }

  toArray(): string[] {
    return [...this.values];
  }
}

class FakeHTMLElement {
  readonly tagName: string;
  readonly classList: FakeClassList;
  readonly children: FakeHTMLElement[] = [];
  parent: FakeHTMLElement | null = null;
  textContent = '';
  visible = true;
  id = '';
  isConnected = true;
  scrollIntoViewCalls = 0;
  private readonly attrs = new Map<string, string>();

  constructor(tagName: string, attrs: Record<string, string> = {}, text = '') {
    this.tagName = tagName.toUpperCase();
    this.classList = new FakeClassList(attrs.class ?? '');
    this.textContent = text;
    for (const [name, value] of Object.entries(attrs)) {
      if (name !== 'class') this.attrs.set(name, value);
      if (name === 'id') this.id = value;
    }
  }

  appendChild(child: FakeHTMLElement) {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.classList.toArray().join(' ') || null;
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string) {
    if (name === 'id') this.id = value;
    this.attrs.set(name, value);
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  matches(selector: string): boolean {
    if (selector === ':disabled') return this.attrs.has('disabled');
    return matchesSelector(this as unknown as HTMLElement, selector);
  }

  closest(selector: string): FakeHTMLElement | null {
    if (matchesSelector(this as unknown as HTMLElement, selector)) return this;
    let current = this.parent;
    while (current) {
      if (matchesSelector(current as unknown as HTMLElement, selector)) return current;
      current = current.parent;
    }
    return null;
  }

  contains(node: FakeHTMLElement): boolean {
    let current: FakeHTMLElement | null = node;
    while (current) {
      if (current === this) return true;
      current = current.parent;
    }
    return false;
  }

  getClientRects() {
    return this.visible ? [{ width: 10, height: 10 }] : [];
  }

  getBoundingClientRect() {
    return { top: 100, bottom: 110, left: 0, right: 10, width: 10, height: 10, x: 0, y: 100, toJSON: () => ({}) };
  }

  focus() {}

  scrollIntoView() {
    this.scrollIntoViewCalls += 1;
  }

  addEventListener() {}

  querySelector(selector: string) {
    return queryWithin(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string) {
    return queryWithin(this, selector);
  }
}

function descendants(root: FakeHTMLElement): FakeHTMLElement[] {
  return root.children.flatMap((child) => [child, ...descendants(child)]);
}

function splitSelectors(selector: string): string[] {
  return selector.split(',').map((part) => part.trim());
}

function matchesOne(el: FakeHTMLElement, selector: string): boolean {
  const typeClass = selector.match(/^([a-zA-Z][a-zA-Z0-9]*)\.([a-zA-Z0-9_-]+)$/u);
  if (typeClass) return el.tagName.toLowerCase() === typeClass[1] && el.classList.contains(typeClass[2] ?? '');
  const attrEquals = selector.match(/^\[([a-zA-Z0-9-]+)="([^"]*)"\]$/u);
  if (attrEquals) return el.getAttribute(attrEquals[1] ?? '') === attrEquals[2];
  const attrPresent = selector.match(/^\[([a-zA-Z0-9-]+)\]$/u);
  if (attrPresent) return el.getAttribute(attrPresent[1] ?? '') !== null;
  if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

function matchesSelector(el: HTMLElement, selector: string): boolean {
  const fake = el as unknown as FakeHTMLElement;
  return splitSelectors(selector).some((part) => matchesOne(fake, part));
}

function queryWithin(root: FakeHTMLElement, selector: string): FakeHTMLElement[] {
  return descendants(root).filter((el) => matchesSelector(el as unknown as HTMLElement, selector));
}

function installDom() {
  const body = new FakeHTMLElement('body');
  const documentMock = {
    querySelector: (selector: string) => queryWithin(body, selector)[0] ?? null,
    querySelectorAll: (selector: string) => queryWithin(body, selector),
    getElementById: (id: string) => descendants(body).find((el) => el.id === id) ?? null,
  };
  vi.stubGlobal('HTMLElement', FakeHTMLElement);
  vi.stubGlobal('document', documentMock);
  vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  return body;
}

function el(parent: FakeHTMLElement, tagName: string, attrs: Record<string, string> = {}, text = '', visible = true): FakeHTMLElement {
  const node = new FakeHTMLElement(tagName, attrs, text);
  node.visible = visible;
  return parent.appendChild(node);
}

function recordFor(sourceFullUrl: string, hadSandboxResult = false): SearchReturnRecord {
  return {
    token: 'portal-test-1',
    sourceKey: 'key',
    sourceIdx: 1,
    sourceFullUrl,
    scrollY: 0,
    hadSandboxResult,
    trigger: { kind: 'hotkey' },
  };
}

describe('portalDom 恢复终态', () => {
  let body: FakeHTMLElement;
  let main: FakeHTMLElement;

  beforeEach(() => {
    body = installDom();
    main = el(body, 'main');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['formations-invalid-age', 'formations-invalid-pick', 'formations-candidate-only'])('阵容终态 %s 立即就绪', (testId) => {
    el(main, 'section', { 'data-testid': testId });
    expect(pageReadyForRestore(recordFor('/formations?civ=Britons&age=1'), main as unknown as HTMLElement)).toBe(true);
  });

  it('阵容已有四个终态仍立即就绪', () => {
    for (const testId of ['formations-error', 'formations-invalid-civ', 'formations-no-routes', 'formations-invalid-route']) {
      while (main.children.length) main.children.pop();
      el(main, 'section', { 'data-testid': testId });
      expect(pageReadyForRestore(recordFor('/formations?civ=Britons'), main as unknown as HTMLElement)).toBe(true);
    }
  });

  it('阵容加载骨架仍等待', () => {
    el(main, 'section', { 'data-testid': 'formations-loading' });
    expect(pageReadyForRestore(recordFor('/formations?civ=Britons'), main as unknown as HTMLElement)).toBe(false);
  });

  it('阵容成功态不依赖 tablist，有无无关 tablist 均判定就绪', () => {
    const panel = el(main, 'section', { 'data-testid': 'formation-route-panel' });
    el(panel, 'div', { id: 'formation-britons-halberdier-arbalest' });
    expect(
      pageReadyForRestore(
        recordFor('/formations?civ=Britons&age=4&route=britons-halberdier-arbalest'),
        main as unknown as HTMLElement,
      ),
    ).toBe(true);

    el(main, 'div', { role: 'tablist' });
    expect(
      pageReadyForRestore(
        recordFor('/formations?civ=Britons&age=4&route=britons-halberdier-arbalest'),
        main as unknown as HTMLElement,
      ),
    ).toBe(true);
  });

  it('沙盘 data-sandbox-replay-state=error 是失败终态', () => {
    const root = el(main, 'div', { 'data-sandbox-replay-state': 'error' });
    el(root, 'button', {}, '重试');
    expect(pageReadyForRestore(recordFor('/sandbox?v=1', true), main as unknown as HTMLElement)).toBe(true);
    expect(terminalRestoreErrorTarget(recordFor('/sandbox?v=1', true))).toBeTruthy();
  });

  it('沙盘 cbo-solve-error 即使状态属性滞后也立即就绪', () => {
    const root = el(main, 'div', { 'data-sandbox-replay-state': 'solving' });
    const error = el(root, 'div', { 'data-testid': 'cbo-solve-error' });
    el(error, 'button', {}, '重试');
    expect(pageReadyForRestore(recordFor('/sandbox?v=1', true), main as unknown as HTMLElement)).toBe(true);
    expect(terminalRestoreErrorTarget(recordFor('/sandbox?v=1', true))).toBeTruthy();
  });

  it('沙盘求解中与加载态仍等待，结果 ready 仍要求结果区可见', () => {
    const root = el(main, 'div', { 'data-sandbox-replay-state': 'solving' });
    el(root, 'div', { class: 'cbo-layout' });
    expect(pageReadyForRestore(recordFor('/sandbox?v=1', true), main as unknown as HTMLElement)).toBe(false);

    root.setAttribute('data-sandbox-replay-state', 'ready');
    expect(pageReadyForRestore(recordFor('/sandbox?v=1', true), main as unknown as HTMLElement)).toBe(false);
    el(root, 'div', { class: 'cbo-result' });
    expect(pageReadyForRestore(recordFor('/sandbox?v=1', true), main as unknown as HTMLElement)).toBe(true);
  });

  it('建筑驻军预览页需等待 garrison-preview 就绪，且入口消失时回焦所属区标题', () => {
    expect(pageReadyForRestore(recordFor('/building/82?tab=garrison&civ=Britons'), main as unknown as HTMLElement)).toBe(false);
    const section = el(main, 'section', { 'data-testid': 'garrison-preview', 'aria-labelledby': 'garrison-title' });
    const heading = el(section, 'h2', { id: 'garrison-title' }, '驻军配置与弹丸预览');
    expect(pageReadyForRestore(recordFor('/building/82?tab=garrison&civ=Britons'), main as unknown as HTMLElement)).toBe(true);

    const target = resolveReturnFocusElement(
      { kind: 'hotkey', descriptor: { testId: 'missing-entry', role: 'link', name: '不存在' } },
      null,
      main as unknown as HTMLElement,
      false,
      { sectionHeadingId: 'garrison-title' },
    );
    expect(target).toBe(heading);
  });

  it('后退恢复只对 main 内非顶栏目标做遮挡滚动补偿', () => {
    vi.stubGlobal('window', { innerHeight: 500 });
    const header = el(body, 'header', { class: 'topbar' });
    const topbarButton = el(header, 'button', { class: 'searchbtn' }, '搜索');
    const outside = el(body, 'button', {}, '外部');
    const inside = el(main, 'button', {}, '内容');
    const mainEl = main as unknown as HTMLElement;

    focusRestoredReturnTarget(inside as unknown as HTMLElement, mainEl);
    expect(inside.scrollIntoViewCalls).toBe(1);

    focusRestoredReturnTarget(mainEl, mainEl);
    expect(main.scrollIntoViewCalls).toBe(0);

    focusRestoredReturnTarget(topbarButton as unknown as HTMLElement, mainEl);
    expect(topbarButton.scrollIntoViewCalls).toBe(0);

    focusRestoredReturnTarget(outside as unknown as HTMLElement, mainEl);
    expect(outside.scrollIntoViewCalls).toBe(0);
  });

  it('isMainShowingLoading 精准识别 Loading 占位，hasPendingLoadIndicator 排除常驻 role="status"', () => {
    const mainEl = main as unknown as HTMLElement;
    expect(isMainShowingLoading(null)).toBe(true);
    expect(isMainShowingLoading(mainEl)).toBe(true);

    el(main, 'p', { class: 'note' }, '加载中…');
    expect(isMainShowingLoading(mainEl)).toBe(true);

    while (main.children.length) main.children.pop();
    el(main, 'div', { class: 'td-full-state' }, '加载科技中…');
    expect(isMainShowingLoading(mainEl)).toBe(true);

    el(main, 'h1', {}, '城堡');
    expect(isMainShowingLoading(mainEl)).toBe(false);

    // 常驻 live region / 命中计数 role="status" 不得被误判为加载中
    el(main, 'div', { role: 'status' }, '已切换为基础属性。');
    expect(hasPendingLoadIndicator(mainEl)).toBe(false);

    el(main, 'p', { class: 'civ-tt-skel', role: 'status' }, '正在加载科技树…');
    expect(hasPendingLoadIndicator(mainEl)).toBe(true);
  });

  it('addUserInterventionListeners 监听四类介入事件并可干净卸除', () => {
    const listeners = new Map<string, Set<EventListener>>();
    const win = {
      addEventListener: (type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      },
    };
    vi.stubGlobal('window', win);
    let cancels = 0;
    const detach = addUserInterventionListeners(() => {
      cancels += 1;
    });
    expect([...listeners.keys()].sort()).toEqual(['keydown', 'pointerdown', 'touchmove', 'wheel']);
    for (const fn of listeners.get('keydown')!) fn({ key: 'Shift' } as KeyboardEvent);
    expect(cancels).toBe(0);
    for (const fn of listeners.get('keydown')!) fn({ key: 'ArrowDown' } as KeyboardEvent);
    expect(cancels).toBe(1);
    for (const fn of listeners.get('wheel')!) fn({} as Event);
    expect(cancels).toBe(2);
    detach();
    for (const set of listeners.values()) expect(set.size).toBe(0);
  });

  it('裸 /formations 与 /formations?age=2 等待可见 formation-route-panel 而非旧空态（issue 2615）', () => {
    const mainEl = main as unknown as HTMLElement;
    expect(pageReadyForRestore(recordFor('/formations'), mainEl)).toBe(false);
    expect(pageReadyForRestore(recordFor('/formations?age=2'), mainEl)).toBe(false);
    el(main, 'div', { 'data-testid': 'formations-loading' });
    expect(pageReadyForRestore(recordFor('/formations'), mainEl)).toBe(false);
    while (main.children.length) main.children.pop();
    el(main, 'div', { 'data-testid': 'formation-route-panel' });
    expect(pageReadyForRestore(recordFor('/formations'), mainEl)).toBe(true);
    expect(pageReadyForRestore(recordFor('/formations?age=2'), mainEl)).toBe(true);
    while (main.children.length) main.children.pop();
    el(main, 'div', { 'data-testid': 'formations-invalid-age' });
    expect(pageReadyForRestore(recordFor('/formations?age=9'), mainEl)).toBe(true);
  });
});
