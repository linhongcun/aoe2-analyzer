/** 建筑详情工作区显式切换与返回概览的焦点及滚屏控制（零静态导入 garrison / trees）。 */
export type WorkspaceFocusKind = 'sim' | 'garrison' | 'unlock' | 'return';

export interface WorkspaceFocusIntent {
  readonly buildingId: number;
  readonly seq: number;
  readonly kind: WorkspaceFocusKind;
  readonly targetSurface: 'overview' | 'sim' | 'garrison';
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const CANCEL_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const HEIGHT_GROWTH_THRESHOLD_PX = 40;
const POSITION_TOLERANCE_PX = 4;
const PANEL_SETTLE_MS = 3500;
const UNLOCK_WAIT_MS = 10_000;

export function preferredScrollBehavior(): ScrollBehavior {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'auto';
  return window.matchMedia(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth';
}

function stickyClearanceBottom(): number {
  if (typeof document === 'undefined') return 0;
  const chapter = document.querySelector<HTMLElement>('#building nav.bd-jump');
  if (chapter) {
    const rect = chapter.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > 0) return rect.bottom + 12;
  }
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  return (topbar ? topbar.getBoundingClientRect().height : 0) + 12;
}

function scrollAndFocus(el: HTMLElement, behavior: ScrollBehavior): void {
  el.scrollIntoView({ block: 'start', behavior });
  el.focus({ preventScroll: true });
}

export function runWorkspaceFocusIntent(intent: WorkspaceFocusIntent): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  let cancelled = false;
  let frameId: number | null = null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let mutationObserver: MutationObserver | null = null;
  let listenersAttached = false;
  let focusGuardTarget: (() => HTMLElement | null) | null = null;

  const detachObserversAndListeners = () => {
    if (frameId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frameId);
      frameId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    if (listenersAttached) {
      listenersAttached = false;
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', cancel);
      document.removeEventListener('focusin', onFocusIn, true);
    }
  };

  function cancel() {
    if (cancelled) return;
    cancelled = true;
    detachObserversAndListeners();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (CANCEL_KEYS.has(event.key)) cancel();
  }

  function onFocusIn(event: FocusEvent) {
    if (!focusGuardTarget) return;
    const expected = focusGuardTarget();
    if (expected && event.target !== expected) cancel();
  }

  const attachUserCancelListeners = (expectedTarget: () => HTMLElement | null) => {
    focusGuardTarget = expectedTarget;
    if (listenersAttached) return;
    listenersAttached = true;
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchmove', cancel, { passive: true });
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('popstate', cancel);
    document.addEventListener('focusin', onFocusIn, true);
  };

  const watchPanelGrowth = (panel: HTMLElement, initialHeight: number) => {
    if (typeof ResizeObserver === 'undefined') return;
    attachUserCancelListeners(() => panel);
    resizeObserver = new ResizeObserver(() => {
      if (cancelled) return;
      const nextHeight = panel.getBoundingClientRect().height;
      if (nextHeight <= initialHeight + HEIGHT_GROWTH_THRESHOLD_PX) return;
      if (document.activeElement !== panel) {
        cancel();
        return;
      }
      const desiredTop = stickyClearanceBottom();
      const actualTop = panel.getBoundingClientRect().top;
      if (Math.abs(actualTop - desiredTop) > POSITION_TOLERANCE_PX) {
        panel.scrollIntoView({ block: 'start', behavior: 'auto' });
      }
      detachObserversAndListeners();
    });
    resizeObserver.observe(panel);
    timerId = setTimeout(detachObserversAndListeners, PANEL_SETTLE_MS);
  };

  const execute = () => {
    frameId = null;
    if (cancelled) return;
    const behavior = preferredScrollBehavior();

    if (intent.kind === 'return') {
      const btn = document.getElementById('building-open-sim');
      if (!btn) return;
      const workspace = document.getElementById('building-workspace');
      if (workspace) {
        const wsRect = workspace.getBoundingClientRect();
        const btnRect = btn.getBoundingClientRect();
        const availableHeight = window.innerHeight - stickyClearanceBottom();
        if (btnRect.bottom - wsRect.top <= availableHeight) {
          workspace.scrollIntoView({ block: 'start', behavior });
        } else {
          btn.scrollIntoView({ block: 'center', behavior });
        }
      } else {
        btn.scrollIntoView({ block: 'center', behavior });
      }
      btn.focus({ preventScroll: true });
      return;
    }

    if (intent.kind === 'unlock') {
      const unlockPanel = document.getElementById('building-shape-unlock-panel');
      if (unlockPanel) {
        scrollAndFocus(unlockPanel, behavior);
        return;
      }
      const simPanel = document.getElementById('building-sim');
      if (!simPanel) return;
      scrollAndFocus(simPanel, behavior);
      if (typeof MutationObserver === 'undefined') return;
      attachUserCancelListeners(() => simPanel);
      mutationObserver = new MutationObserver(() => {
        if (cancelled) return;
        const found = document.getElementById('building-shape-unlock-panel');
        if (!found) return;
        if (document.activeElement !== simPanel) {
          cancel();
          return;
        }
        detachObserversAndListeners();
        scrollAndFocus(found, 'auto');
      });
      mutationObserver.observe(simPanel, { childList: true, subtree: true });
      timerId = setTimeout(detachObserversAndListeners, UNLOCK_WAIT_MS);
      return;
    }

    const panelId = intent.kind === 'sim' ? 'building-sim' : 'building-garrison';
    const panel = document.getElementById(panelId);
    if (!panel) return;
    const initialHeight = panel.getBoundingClientRect().height;
    scrollAndFocus(panel, behavior);
    watchPanelGrowth(panel, initialHeight);
  };

  if (typeof window.requestAnimationFrame === 'function') {
    frameId = window.requestAnimationFrame(execute);
  } else {
    execute();
  }

  return cancel;
}
