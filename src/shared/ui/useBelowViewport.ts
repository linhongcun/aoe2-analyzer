import { useMemo, useSyncExternalStore } from 'react';

function visibleBottom(bottomBar: HTMLElement | null) {
  if (!bottomBar?.isConnected || getComputedStyle(bottomBar).position !== 'fixed') return window.innerHeight;
  return Math.min(window.innerHeight, bottomBar.getBoundingClientRect().top);
}

export function isBelowViewport(target: HTMLElement | null, bottomBar: HTMLElement | null) {
  return !!target?.isConnected && target.getBoundingClientRect().top >= visibleBottom(bottomBar);
}

function createBelowViewportStore(targetEl: HTMLElement | null, enabled: boolean, bottomBar: HTMLElement | null) {
  const active = Boolean(enabled && targetEl && typeof window !== 'undefined');
  let below = active ? isBelowViewport(targetEl, bottomBar) : false;
  let raf = 0;
  const listeners = new Set<() => void>();
  const measure = () => {
    raf = 0;
    const next = isBelowViewport(targetEl, bottomBar);
    if (next === below) return;
    below = next;
    for (const listener of listeners) listener();
  };
  const schedule = () => {
    if (!raf && active) raf = requestAnimationFrame(measure);
  };

  return {
    getSnapshot: () => below,
    getServerSnapshot: () => false,
    subscribe: (listener: () => void) => {
      if (!active || !targetEl) return () => {};
      listeners.add(listener);
      let observer: IntersectionObserver | null = null;
      // Rebuild the observer's usable viewport when wrapping or live feedback changes the bar.
      const observeBounds = () => {
        observer?.disconnect();
        if (typeof IntersectionObserver !== 'undefined') {
          observer = new IntersectionObserver(schedule, { rootMargin: `0px 0px ${visibleBottom(bottomBar) - window.innerHeight}px 0px` });
          observer.observe(targetEl);
        }
        schedule();
      };
      const barResize = bottomBar && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(observeBounds) : null;
      if (bottomBar) barResize?.observe(bottomBar, { box: 'border-box' });
      observeBounds();
      measure();
      window.addEventListener('scroll', schedule, { passive: true });
      window.addEventListener('resize', observeBounds, { passive: true });
      return () => {
        listeners.delete(listener);
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        observer?.disconnect();
        barResize?.disconnect();
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', observeBounds);
      };
    },
  };
}

/** 观测目标是否仍完全位于视口下方；目标元素本身作为状态键，替换后不会沿用旧几何。 */
export function useBelowViewport(targetEl: HTMLElement | null, enabled = true, bottomBar: HTMLElement | null = null): boolean {
  const store = useMemo(() => createBelowViewportStore(targetEl, enabled, bottomBar), [targetEl, enabled, bottomBar]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}
