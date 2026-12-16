import { useMemo, useSyncExternalStore } from 'react';
import { measureCalcDockJumpNeeded, resolveCalcDockCritical } from './calcDockGeometry';

function createCalcDockVisibilityStore(
  targetEl: HTMLElement | null,
  bottomBar: HTMLElement | null,
  criticalSelector: string | undefined,
  scopeEl: HTMLElement | null | undefined,
  enabled: boolean,
) {
  const active = Boolean(enabled && targetEl && typeof window !== 'undefined');
  let needed = active ? measureCalcDockJumpNeeded(targetEl, bottomBar, criticalSelector, scopeEl) : false;
  let raf = 0;
  let resizeObserver: ResizeObserver | null = null;
  let observedCritical: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  const emit = (next: boolean) => {
    if (next === needed) return;
    needed = next;
    for (const listener of listeners) listener();
  };
  const measure = () => {
    raf = 0;
    if (!active || !targetEl) {
      emit(false);
      return;
    }
    const critical = resolveCalcDockCritical(targetEl, criticalSelector, scopeEl);
    if (resizeObserver && critical !== observedCritical) {
      if (observedCritical) resizeObserver.unobserve(observedCritical);
      observedCritical = critical;
      if (critical) resizeObserver.observe(critical);
    }
    emit(measureCalcDockJumpNeeded(targetEl, bottomBar, criticalSelector, scopeEl));
  };
  const schedule = () => {
    if (!raf && active) raf = requestAnimationFrame(measure);
  };

  return {
    getSnapshot: () => needed,
    getServerSnapshot: () => false,
    subscribe: (listener: () => void) => {
      if (!active || !targetEl) return () => {};
      listeners.add(listener);
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(targetEl);
        if (bottomBar) resizeObserver.observe(bottomBar);
        if (scopeEl && scopeEl !== targetEl) resizeObserver.observe(scopeEl);
      }
      const mutations = new MutationObserver(schedule);
      mutations.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      window.addEventListener('scroll', schedule, { passive: true });
      window.addEventListener('resize', schedule, { passive: true });
      measure();
      return () => {
        listeners.delete(listener);
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        mutations.disconnect();
        resizeObserver?.disconnect();
        resizeObserver = null;
        observedCritical = null;
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
      };
    },
  };
}

/** 观测结果标题与关键读数是否仍需吸底跳转；目标替换时整组观察随 store 重建并清理。 */
export function useCalcDockVisibility({
  targetEl,
  bottomBar,
  criticalSelector,
  scopeEl,
  enabled = true,
}: {
  targetEl: HTMLElement | null;
  bottomBar: HTMLElement | null;
  criticalSelector?: string;
  scopeEl?: HTMLElement | null;
  enabled?: boolean;
}): boolean {
  const store = useMemo(
    () => createCalcDockVisibilityStore(targetEl, bottomBar, criticalSelector, scopeEl, enabled),
    [bottomBar, criticalSelector, enabled, scopeEl, targetEl],
  );
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}
