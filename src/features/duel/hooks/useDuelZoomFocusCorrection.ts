/** 单挑 1v1 页面缩放/尺寸变化后的焦点可见性校正钩子。 */
import { useEffect } from 'react';
import {
  computeZoomFocusScrollDelta,
  isBoxInsideSafeZone,
  isBrowserResizeScroll,
  isZoomFocusCancelKey,
  isZoomFocusCancelWheel,
  matchesZoomFocusIdentity,
  readViewportMetrics,
  readZoomFocusOuterBox,
  resolveZoomFocusTarget,
  viewportMetricsChanged,
  type ViewportMetrics,
  type ZoomFocusTargetIdentity,
} from '../logic/duelZoomFocus';
import { readReplaySafeBounds } from '../logic/replayReview';

const QUIET_MS = 125;
const STABLE_EPS_PX = 0.05;
const MAX_DETACHED_WAIT_FRAMES = 8;

interface FocusSnapshot {
  identity: ZoomFocusTargetIdentity;
  wasVisible: boolean;
  viewport: ViewportMetrics;
}

interface PendingCycle {
  identity: ZoomFocusTargetIdentity;
  allowScroll: boolean;
  sawResizeRaf: boolean;
  lastScrollY: number;
  lastTargetTop: number | null;
  timerId: number | null;
  rafId: number | null;
  resizeRafId: number | null;
}

function currentMaxScrollY(): number {
  const docHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  return Math.max(0, docHeight - window.innerHeight);
}

function connectedTargetTop(el: HTMLElement): number | null {
  return el.isConnected ? el.getBoundingClientRect().top : null;
}

function sameGeometry(a: { top: number; bottom: number; safeTop: number; safeBottom: number }, b: typeof a): boolean {
  return (
    Math.abs(a.top - b.top) <= STABLE_EPS_PX &&
    Math.abs(a.bottom - b.bottom) <= STABLE_EPS_PX &&
    Math.abs(a.safeTop - b.safeTop) <= STABLE_EPS_PX &&
    Math.abs(a.safeBottom - b.safeBottom) <= STABLE_EPS_PX
  );
}

export function useDuelZoomFocusCorrection(root: HTMLDivElement | null, resetKey: string): void {
  useEffect(() => {
    if (!root || typeof window === 'undefined') return;

    let snapshot: FocusSnapshot | null = null;
    let pending: PendingCycle | null = null;
    let lastViewport: ViewportMetrics = readViewportMetrics();

    const clearPendingTimers = (cycle: PendingCycle) => {
      if (cycle.timerId !== null) window.clearTimeout(cycle.timerId);
      if (cycle.rafId !== null) window.cancelAnimationFrame(cycle.rafId);
      if (cycle.resizeRafId !== null) window.cancelAnimationFrame(cycle.resizeRafId);
      cycle.timerId = null;
      cycle.rafId = null;
      cycle.resizeRafId = null;
    };

    const cancelPending = () => {
      if (!pending) return;
      clearPendingTimers(pending);
      pending = null;
    };

    const refreshSnapshot = () => {
      const vp = readViewportMetrics();
      lastViewport = vp;
      const active = document.activeElement;
      const identity =
        snapshot && active === snapshot.identity.element && active.isConnected
          ? snapshot.identity
          : resolveZoomFocusTarget(root, active);
      if (!identity) {
        snapshot = null;
        return;
      }
      const box = readZoomFocusOuterBox(identity.element);
      const safe = readReplaySafeBounds();
      snapshot = { identity, wasVisible: isBoxInsideSafeZone(box, safe), viewport: vp };
    };

    const finalize = (cycle: PendingCycle) => {
      if (pending !== cycle) return;
      clearPendingTimers(cycle);
      pending = null;
      if (!root.isConnected) return;
      const vp = readViewportMetrics();
      lastViewport = vp;
      const matched = matchesZoomFocusIdentity(cycle.identity, document.activeElement, root);
      if (!matched) {
        refreshSnapshot();
        return;
      }
      if (cycle.allowScroll) {
        const box = readZoomFocusOuterBox(matched.element);
        const safe = readReplaySafeBounds();
        const delta = computeZoomFocusScrollDelta(box, safe, vp.dpr);
        if (delta !== 0) {
          const maxScrollY = currentMaxScrollY();
          const nextTop = Math.min(maxScrollY, Math.max(0, window.scrollY + delta));
          if (Math.abs(nextTop - window.scrollY) > 0) {
            window.scrollTo({ top: nextTop, left: window.scrollX, behavior: 'instant' });
          }
        }
      }
      // 无论本轮是否执行滚动，稳定后都保留已延续的身份并刷新下一轮可见性快照。
      const settledBox = readZoomFocusOuterBox(matched.element);
      const settledSafe = readReplaySafeBounds();
      snapshot = { identity: matched, wasVisible: isBoxInsideSafeZone(settledBox, settledSafe), viewport: vp };
    };

    const waitForStableFrames = (cycle: PendingCycle) => {
      if (pending !== cycle) return;
      let prev: { top: number; bottom: number; safeTop: number; safeBottom: number } | null = null;
      let stableCount = 0;
      let detachedFrames = 0;
      const step = () => {
        if (pending !== cycle) return;
        const matched = matchesZoomFocusIdentity(cycle.identity, document.activeElement, root);
        if (!matched) {
          // 节点刚脱离文档、等待分组布局效应恢复时保留有限帧窗口；否则视为已失焦或主动移焦。
          if (!cycle.identity.element.isConnected && document.activeElement === document.body && detachedFrames < MAX_DETACHED_WAIT_FRAMES) {
            detachedFrames += 1;
            stableCount = 0;
            prev = null;
            cycle.rafId = window.requestAnimationFrame(step);
            return;
          }
          cancelPending();
          refreshSnapshot();
          return;
        }
        detachedFrames = 0;
        cycle.identity = matched;
        if (snapshot) snapshot = { ...snapshot, identity: matched };
        const box = readZoomFocusOuterBox(matched.element);
        const safe = readReplaySafeBounds();
        const cur = { top: box.top, bottom: box.bottom, safeTop: safe.safeTop, safeBottom: safe.safeBottom };
        if (prev && sameGeometry(prev, cur)) {
          stableCount += 1;
          if (stableCount >= 2) {
            finalize(cycle);
            return;
          }
        } else {
          prev = cur;
          stableCount = 0;
        }
        cycle.rafId = window.requestAnimationFrame(step);
      };
      cycle.rafId = window.requestAnimationFrame(step);
    };

    const scheduleCycle = (cycle: PendingCycle) => {
      if (cycle.timerId !== null) window.clearTimeout(cycle.timerId);
      if (cycle.rafId !== null) window.cancelAnimationFrame(cycle.rafId);
      if (cycle.resizeRafId !== null) window.cancelAnimationFrame(cycle.resizeRafId);
      cycle.sawResizeRaf = false;
      cycle.resizeRafId = window.requestAnimationFrame(() => {
        cycle.resizeRafId = window.requestAnimationFrame(() => {
          cycle.resizeRafId = null;
          if (pending === cycle) cycle.sawResizeRaf = true;
        });
      });
      cycle.timerId = window.setTimeout(() => {
        cycle.timerId = null;
        waitForStableFrames(cycle);
      }, QUIET_MS);
    };

    const beginOrExtendPending = (nextViewport: ViewportMetrics): PendingCycle | null => {
      lastViewport = nextViewport;
      if (pending) {
        const matched = matchesZoomFocusIdentity(pending.identity, document.activeElement, root);
        if (matched) {
          pending.identity = matched;
          if (snapshot) snapshot = { ...snapshot, identity: matched };
        }
        pending.lastScrollY = window.scrollY;
        pending.lastTargetTop = connectedTargetTop(pending.identity.element);
        scheduleCycle(pending);
        return pending;
      }
      if (!snapshot) return null;
      // 即使本轮变化前不可见（allowScroll=false），也必须开启周期以延续跨分组下标并在稳定后刷新下一轮可见性快照。
      const cycle: PendingCycle = {
        identity: snapshot.identity,
        allowScroll: snapshot.wasVisible,
        sawResizeRaf: false,
        lastScrollY: window.scrollY,
        lastTargetTop: connectedTargetTop(snapshot.identity.element),
        timerId: null,
        rafId: null,
        resizeRafId: null,
      };
      pending = cycle;
      scheduleCycle(cycle);
      return cycle;
    };

    const onResize = () => {
      const vp = readViewportMetrics();
      if (!viewportMetricsChanged(lastViewport, vp)) {
        if (pending) scheduleCycle(pending);
        return;
      }
      beginOrExtendPending(vp);
    };

    const onScroll = () => {
      const vp = readViewportMetrics();
      if (viewportMetricsChanged(lastViewport, vp)) {
        beginOrExtendPending(vp);
        return;
      }
      if (pending) {
        const nextScrollY = window.scrollY;
        const nextTargetTop = connectedTargetTop(pending.identity.element);
        const canJudge = pending.sawResizeRaf || (pending.lastTargetTop !== null && nextTargetTop !== null);
        if (
          canJudge &&
          !isBrowserResizeScroll({
            prevScrollY: pending.lastScrollY,
            nextScrollY,
            prevTargetTop: pending.lastTargetTop,
            nextTargetTop,
            dpr: vp.dpr,
            maxScrollY: currentMaxScrollY(),
          })
        ) {
          cancelPending();
          refreshSnapshot();
          return;
        }
        pending.lastScrollY = nextScrollY;
        pending.lastTargetTop = nextTargetTop;
        return;
      }
      refreshSnapshot();
    };

    const syncMatchedIdentity = (cycle: PendingCycle, matched: ZoomFocusTargetIdentity) => {
      cycle.identity = matched;
      if (snapshot) snapshot = { ...snapshot, identity: matched };
      cycle.lastScrollY = window.scrollY;
      cycle.lastTargetTop = connectedTargetTop(matched.element);
    };

    const onFocusIn = (event: FocusEvent) => {
      const vp = readViewportMetrics();
      if (viewportMetricsChanged(lastViewport, vp)) {
        if (pending) {
          const matched = matchesZoomFocusIdentity(pending.identity, event.target, root);
          if (matched) {
            syncMatchedIdentity(pending, matched);
            beginOrExtendPending(vp);
            return;
          }
          cancelPending();
        } else {
          const started = beginOrExtendPending(vp);
          const matched = started ? matchesZoomFocusIdentity(started.identity, event.target, root) : null;
          if (matched && started) {
            syncMatchedIdentity(started, matched);
            return;
          }
          cancelPending();
        }
        refreshSnapshot();
        return;
      }
      if (pending) {
        const matched = matchesZoomFocusIdentity(pending.identity, event.target, root);
        if (matched) {
          syncMatchedIdentity(pending, matched);
          return;
        }
        cancelPending();
      } else if (snapshot) {
        const matched = matchesZoomFocusIdentity(snapshot.identity, event.target, root);
        if (matched) {
          snapshot = {
            identity: matched,
            wasVisible: isBoxInsideSafeZone(readZoomFocusOuterBox(matched.element), readReplaySafeBounds()),
            viewport: vp,
          };
          return;
        }
      }
      refreshSnapshot();
    };

    const onWheel = (event: WheelEvent) => {
      if (pending && isZoomFocusCancelWheel(event)) {
        cancelPending();
        refreshSnapshot();
      }
    };

    const onTouchMove = () => {
      if (pending) {
        cancelPending();
        refreshSnapshot();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (pending && isZoomFocusCancelKey(event)) {
        cancelPending();
      }
    };

    const onPointerDown = () => {
      if (pending) {
        cancelPending();
      }
    };

    const onClick = () => {
      if (pending) {
        cancelPending();
      }
    };

    const onDetailsToggle = (event: Event) => {
      if (event.target instanceof HTMLDetailsElement && root.contains(event.target)) {
        if (pending) {
          cancelPending();
          refreshSnapshot();
        } else if (!viewportMetricsChanged(lastViewport, readViewportMetrics())) {
          refreshSnapshot();
        }
      }
    };

    const onNavigate = () => {
      cancelPending();
      snapshot = null;
    };

    refreshSnapshot();

    window.addEventListener('resize', onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('focusin', onFocusIn, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('click', onClick, true);
    root.addEventListener('toggle', onDetailsToggle, true);
    window.addEventListener('hashchange', onNavigate);
    window.addEventListener('popstate', onNavigate);
    window.addEventListener('pagehide', onNavigate);

    return () => {
      cancelPending();
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('touchmove', onTouchMove, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('click', onClick, true);
      root.removeEventListener('toggle', onDetailsToggle, true);
      window.removeEventListener('hashchange', onNavigate);
      window.removeEventListener('popstate', onNavigate);
      window.removeEventListener('pagehide', onNavigate);
    };
  }, [root, resetKey]);
}
