import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TestInfo } from '@playwright/test';
import type { Page } from '../fixtures';

const OVERLAY_SELECTORS = {
  cmdk: '.cmdk-mask',
  navOpen: 'nav.mainnav.open',
  dialogOpen: 'dialog[open]',
  cpPanel: '.cp-panel',
  upPanel: '.up-panel',
  agepPanel: '.agep-panel',
  filterPanel: '#filter-panel',
} as const;

interface SlashFocusTraceState {
  t0: number;
  prevUq: Element | null;
  uqSeq: number;
  beforePress: Record<string, unknown> | null;
  listenerEvents: Record<string, unknown>[];
  uqMutations: Record<string, unknown>[];
  events: Record<string, unknown>[];
  cleanup: () => void;
}

type TracedWindow = Window & { __slashFocusTrace?: SlashFocusTraceState };

/** 在同一文档内无侵入记录切页至 /units 期间的 #uq 挂载替换、keydown 监听注册与焦点事件轨迹。 */
export async function installSlashFocusTrace(page: Page): Promise<void> {
  await page.evaluate((selectors) => {
    const win = window as TracedWindow;
    win.__slashFocusTrace?.cleanup();
    const t0 = performance.now();
    const now = () => +(performance.now() - t0).toFixed(2);
    const describe = (node: EventTarget | null): string => {
      if (!(node instanceof Element)) return node ? String(node) : 'null';
      const cls = typeof node.className === 'string' ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
      return `${node.tagName}${node.id ? `#${node.id}` : ''}${cls ? `.${cls}` : ''}`;
    };
    const readOverlays = () => Object.fromEntries(Object.entries(selectors).map(([k, sel]) => [k, Boolean(document.querySelector(sel))]));
    const state: SlashFocusTraceState = {
      t0,
      prevUq: document.querySelector('#uq'),
      uqSeq: document.querySelector('#uq') ? 1 : 0,
      beforePress: null,
      listenerEvents: [],
      uqMutations: [],
      events: [],
      cleanup: () => {},
    };
    const origAdd = Document.prototype.addEventListener;
    const origRem = Document.prototype.removeEventListener;
    const trackListener = (kind: 'add' | 'remove', target: Document, type: string, listener: EventListenerOrEventListenerObject | null) => {
      if (target !== document || type !== 'keydown' || !listener) return;
      const src = typeof listener === 'function' ? Function.prototype.toString.call(listener) : '';
      state.listenerEvents.push({
        t: now(),
        kind,
        hash: location.hash,
        hasSlash: src.includes('"/"') || src.includes("'/'"),
        uqConnected: Boolean(document.querySelector('#uq')?.isConnected),
      });
    };
    Document.prototype.addEventListener = function (type, listener, options) {
      trackListener('add', this, type, listener);
      return origAdd.call(this, type, listener, options);
    };
    Document.prototype.removeEventListener = function (type, listener, options) {
      trackListener('remove', this, type, listener);
      return origRem.call(this, type, listener, options);
    };
    const mo = new MutationObserver(() => {
      const cur = document.querySelector('#uq');
      if (cur === state.prevUq) return;
      const kind = !state.prevUq && cur ? 'mounted' : state.prevUq && !cur ? 'removed' : 'replaced';
      state.prevUq = cur;
      if (cur) state.uqSeq += 1;
      state.uqMutations.push({ t: now(), kind, uqSeq: state.uqSeq, hash: location.hash, active: describe(document.activeElement) });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    const onKeyCap = (e: Event) => {
      if (!(e instanceof KeyboardEvent)) return;
      state.events.push({
        t: now(),
        type: 'keydown-capture',
        key: e.key,
        hash: location.hash,
        target: describe(e.target),
        active: describe(document.activeElement),
        defaultPrevented: e.defaultPrevented,
        isComposing: e.isComposing,
        meta: e.metaKey,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        overlays: readOverlays(),
      });
    };
    const onKeyBub = (e: Event) => {
      if (!(e instanceof KeyboardEvent)) return;
      state.events.push({
        t: now(),
        type: 'keydown-bubble',
        key: e.key,
        hash: location.hash,
        target: describe(e.target),
        active: describe(document.activeElement),
        defaultPrevented: e.defaultPrevented,
      });
    };
    const onFocus = (e: Event) => {
      if (!(e instanceof FocusEvent)) return;
      state.events.push({
        t: now(),
        type: e.type,
        hash: location.hash,
        target: describe(e.target),
        related: describe(e.relatedTarget),
        active: describe(document.activeElement),
      });
    };
    origAdd.call(document, 'keydown', onKeyCap, true);
    origAdd.call(document, 'keydown', onKeyBub, false);
    origAdd.call(document, 'focusin', onFocus, true);
    origAdd.call(document, 'focusout', onFocus, true);
    state.cleanup = () => {
      mo.disconnect();
      origRem.call(document, 'keydown', onKeyCap, true);
      origRem.call(document, 'keydown', onKeyBub, false);
      origRem.call(document, 'focusin', onFocus, true);
      origRem.call(document, 'focusout', onFocus, true);
      if (Document.prototype.addEventListener !== origAdd) Document.prototype.addEventListener = origAdd;
      if (Document.prototype.removeEventListener !== origRem) Document.prototype.removeEventListener = origRem;
      delete win.__slashFocusTrace;
    };
    win.__slashFocusTrace = state;
  }, OVERLAY_SELECTORS);
}

/** 在触发单次 '/' 按键前采样当前焦点、浮层/抽屉状态与 #uq 挂载态。 */
export async function snapshotSlashFocusBeforePress(page: Page): Promise<void> {
  await page.evaluate((selectors) => {
    const win = window as TracedWindow;
    const state = win.__slashFocusTrace;
    if (!state) return;
    const uq = document.querySelector<HTMLInputElement>('#uq');
    const active = document.activeElement;
    state.beforePress = {
      t: +(performance.now() - state.t0).toFixed(2),
      hash: location.hash,
      activeTag: active?.tagName ?? null,
      activeId: active?.id ?? null,
      activeEditable: active instanceof HTMLElement ? active.isContentEditable : false,
      overlays: Object.fromEntries(Object.entries(selectors).map(([k, sel]) => [k, Boolean(document.querySelector(sel))])),
      uq: uq ? { isConnected: uq.isConnected, value: uq.value, uqSeq: state.uqSeq } : null,
    };
  }, OVERLAY_SELECTORS);
}

/** 失败时导出完整事件轨迹 JSON 供附件排查，不改变原断言错误。 */
export async function collectSlashFocusTrace(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const win = window as TracedWindow;
    const state = win.__slashFocusTrace;
    const active = document.activeElement;
    const uq = document.querySelector<HTMLInputElement>('#uq');
    return {
      finalHash: location.hash,
      finalActive: active ? { tag: active.tagName, id: active.id || null } : null,
      finalUq: uq ? { isConnected: uq.isConnected, value: uq.value, focused: active === uq } : null,
      beforePress: state?.beforePress ?? null,
      listenerEvents: state?.listenerEvents ?? [],
      uqMutations: state?.uqMutations ?? [],
      events: state?.events ?? [],
    };
  });
}

/** 失败时将事件轨迹写入 testInfo.outputPath 并以 path 附加，确保 --reporter=line 也会落盘进 test-results。 */
export async function attachSlashFocusTrace(testInfo: TestInfo, diag: Record<string, unknown>): Promise<string> {
  const filePath = testInfo.outputPath('slash-focus-diagnostics.json');
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(diag, null, 2), 'utf8');
  await testInfo.attach('slash-focus-diagnostics', {
    path: filePath,
    contentType: 'application/json',
  });
  return filePath;
}

/** 清理诊断监听器与原型包装，避免影响后续测试步骤。 */
export async function cleanupSlashFocusTrace(page: Page): Promise<void> {
  if (page.isClosed()) return;
  await page.evaluate(() => {
    (window as TracedWindow).__slashFocusTrace?.cleanup();
  });
}
