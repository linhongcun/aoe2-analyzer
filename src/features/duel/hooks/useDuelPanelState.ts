/**
 * issue 2616：单位 PK 编辑面板折展、跨断点同步与提交后精确聚焦钩子。
 * 供 Duel（单兵）与 MixedDuelInteraction（混编）共用。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  DUEL_LINKED_BREAKPOINT_QUERY,
  isDuelLinkedViewport,
  resolveEffectivePanelOpen,
  syncDuelPanelAcrossBreakpoint,
  toggleDuelPanelState,
  type DuelPanelOpenState,
} from '../logic/duelPanelState';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function focusElementClearOfChrome(el: HTMLElement): void {
  const topbar = document.querySelector('header.topbar');
  const safeTop = (topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0) + 12;
  const sticky = document.querySelector<HTMLElement>('[data-testid="duel-sticky-result"]');
  const safeBottom = sticky && getComputedStyle(sticky).position === 'fixed' ? Math.max(0, window.innerHeight - sticky.getBoundingClientRect().top) + 12 : 16;
  const rect = el.getBoundingClientRect();
  if (rect.top < safeTop || rect.bottom > window.innerHeight - safeBottom) {
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    const targetTop = Math.max(0, window.scrollY + rect.top - safeTop - Math.max(0, (window.innerHeight - safeTop - safeBottom - rect.height) * 0.25));
    window.scrollTo({ top: targetTop, behavior });
  }
  el.focus({ preventScroll: true });
}

export function useDuelPanelState(forced: DuelPanelOpenState) {
  const [linked, setLinked] = useState(isDuelLinkedViewport);
  const [manual, setManual] = useState<DuelPanelOpenState>({ a: false, b: false });
  const pendingFocusIdRef = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const lastSideRef = useRef<'a' | 'b'>('a');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DUEL_LINKED_BREAKPOINT_QUERY);
    const onChange = () => {
      const nextLinked = mq.matches;
      setLinked(nextLinked);
      setManual((prev) => syncDuelPanelAcrossBreakpoint(prev, nextLinked));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const open = resolveEffectivePanelOpen(manual, forced, linked);

  useLayoutEffect(() => {
    const id = pendingFocusIdRef.current;
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) {
      pendingFocusIdRef.current = null;
      return;
    }
    const hiddenAncestor = el.closest('[hidden]');
    if (hiddenAncestor) return;
    pendingFocusIdRef.current = null;
    const details = el.closest('details');
    if (details && !details.open) details.open = true;
    focusElementClearOfChrome(el);
  }, [open.a, open.b, focusTick]);

  const toggle = useCallback((side: 'a' | 'b', openFocusId: string, closeFocusId: string) => {
    lastSideRef.current = side;
    const res = toggleDuelPanelState(manual, side, linked, forced);
    if (res.action === 'blocked') return;
    setManual(res.next);
    pendingFocusIdRef.current = res.action === 'open' ? openFocusId : closeFocusId;
    setFocusTick((t) => t + 1);
  }, [manual, linked, forced]);

  const expandAndFocus = useCallback((side: 'a' | 'b' | 'both', targetId: string) => {
    if (side === 'a' || side === 'b') lastSideRef.current = side;
    setManual((prev) => {
      if (linked || side === 'both') return { a: true, b: true };
      return { ...prev, [side]: true };
    });
    pendingFocusIdRef.current = targetId;
    setFocusTick((t) => t + 1);
  }, [linked]);

  const pinOpen = useCallback((side: 'a' | 'b') => {
    lastSideRef.current = side;
    setManual((prev) => {
      if (prev[side] && (!linked || (prev.a && prev.b))) return prev;
      return linked ? { a: true, b: true } : { ...prev, [side]: true };
    });
  }, [linked]);

  const collapseAll = useCallback(() => {
    setManual({ a: false, b: false });
  }, []);

  return { linked, open, toggle, expandAndFocus, pinOpen, collapseAll, lastSideRef };
}
