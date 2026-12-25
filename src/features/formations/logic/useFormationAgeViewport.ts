import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import type { FormationAge } from './useFormationsOrigin';

const TOP_SAFE_GAP_PX = 12, BOTTOM_SAFE_GAP_PX = 16, SAFETY_INTERIOR_PX = 0.5;
const PAGE_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const STEPPER_FOCUS_MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
const ALWAYS_SCROLL_CANCEL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End']);

export interface FormationAgeViewportMeasurement {
  readonly beforeTop: number; readonly stepperTop: number; readonly firstBottom: number;
  readonly safeTop: number; readonly viewportHeight: number;
}
export interface FormationAgeViewportKeyContext { readonly inAgeControl: boolean; readonly inInteractive: boolean; }
export interface FormationAgeFocusSnapshot {
  readonly hasActiveElement: boolean; readonly activeIsBody: boolean;
  readonly activeInsideStepper: boolean; readonly activeIsTargetAge: boolean;
}

export function shouldCancelFormationAgeAnchorKey(key: string, context: FormationAgeViewportKeyContext): boolean {
  const pageScrollKey = PAGE_SCROLL_KEYS.has(key);
  if (!pageScrollKey && !STEPPER_FOCUS_MOVE_KEYS.has(key)) return false;
  if (context.inAgeControl) return key !== ' ';
  if (ALWAYS_SCROLL_CANCEL_KEYS.has(key)) return true;
  return !context.inInteractive && pageScrollKey;
}

export function shouldRestoreFormationAgeFocus(s: FormationAgeFocusSnapshot): boolean {
  return !s.hasActiveElement || s.activeIsBody || (s.activeInsideStepper && s.activeIsTargetAge);
}

export function computeFormationAgeScrollDelta(m: FormationAgeViewportMeasurement): number {
  const bottomLimitedTop = m.viewportHeight - BOTTOM_SAFE_GAP_PX - Math.max(0, m.firstBottom - m.stepperTop);
  let targetTop = bottomLimitedTop >= m.safeTop ? Math.max(m.safeTop, Math.min(m.beforeTop, bottomLimitedTop)) : m.safeTop;
  if (targetTop === m.safeTop) targetTop += SAFETY_INTERIOR_PX;
  else if (targetTop === bottomLimitedTop && bottomLimitedTop < m.beforeTop) targetTop -= SAFETY_INTERIOR_PX;
  return m.stepperTop - targetTop;
}

interface PendingAgeAnchor {
  readonly token: number; readonly age: FormationAge; readonly civ: string; readonly search: string;
  readonly beforeTop: number; readonly panelHeight: number;
  readonly status: 'waiting' | 'settled' | 'error-settled'; readonly anchorEnabled: boolean;
}

const targetBottomWithin = (panel: Element): HTMLElement | null =>
  panel.querySelector<HTMLElement>('.fm-roster-row, .fm-route-main .formation-state-card, .fm-route-main .formation-warning, .fm-route-main .fm-age-transition-loading');

export function useFormationAgeViewport({ rootRef, civ, effectiveAge, ready, failed }: {
  readonly rootRef: RefObject<HTMLElement>; readonly civ: string; readonly effectiveAge: FormationAge;
  readonly ready: boolean; readonly failed: boolean;
}) {
  const location = useLocation(), navigationType = useNavigationType();
  const { transitionSeq, reserveOwner, completeOwnerScroll } = useRouteScrollContext();
  const nextTokenRef = useRef(0), pendingRef = useRef<PendingAgeAnchor | null>(null);
  const [pendingState, setPendingState] = useState<PendingAgeAnchor | null>(null);
  const updatePending = useCallback((next: PendingAgeAnchor | null) => { pendingRef.current = next; setPendingState(next); }, []);

  const begin = useCallback((age: FormationAge, search: string) => {
    const root = rootRef.current, stepper = root?.querySelector<HTMLElement>('.fm-age-radiogroup');
    if (!civ || !root || !stepper) return;
    reserveOwner({
      ownerId: 'formations-age-viewport',
      mode: 'next-forward',
      targetPageKey: `tool:formations:${civ.toLowerCase()}`,
      expectedSearch: search,
    });
    nextTokenRef.current += 1;
    updatePending({
      token: nextTokenRef.current, age, civ, search, beforeTop: stepper.getBoundingClientRect().top,
      panelHeight: root.querySelector<HTMLElement>('[data-testid="formation-route-panel"]')?.getBoundingClientRect().height ?? 0,
      status: 'waiting', anchorEnabled: true,
    });
  }, [civ, reserveOwner, rootRef, updatePending]);

  const pending = pendingState && pendingState.civ === civ && pendingState.search === location.search && navigationType !== 'POP' ? pendingState : null;
  useClaimRouteScroll(Boolean(pending), 'formations-age-viewport');

  useEffect(() => {
    if (!pendingState || (pendingState.civ === civ && pendingState.search === location.search && navigationType !== 'POP')) return;
    const frame = requestAnimationFrame(() => updatePending(null));
    return () => cancelAnimationFrame(frame);
  }, [civ, location.search, navigationType, pendingState, updatePending]);

  const waitingToken = pending?.status === 'waiting' && pending.anchorEnabled ? pending.token : null;
  useEffect(() => {
    if (waitingToken === null) return;
    const cancel = () => {
      const cur = pendingRef.current;
      if (cur?.token === waitingToken && cur.status === 'waiting') updatePending({ ...cur, anchorEnabled: false });
    };
    const inAge = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest('.fm-age-radiogroup'));
    const onPointerDown = (e: PointerEvent) => { if (!inAge(e.target)) cancel(); };
    const onKeyDown = (e: KeyboardEvent) => {
      const inInteractive = e.target instanceof HTMLElement && Boolean(e.target.closest('button, a, input, select, textarea, [role="button"]'));
      if (shouldCancelFormationAgeAnchorKey(e.key, { inAgeControl: inAge(e.target), inInteractive })) cancel();
    };
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchmove', cancel, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', cancel);
    return () => {
      window.removeEventListener('wheel', cancel); window.removeEventListener('touchmove', cancel);
      window.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', cancel);
    };
  }, [updatePending, waitingToken]);

  useLayoutEffect(() => {
    if (!pending || pending.status !== 'waiting' || effectiveAge !== pending.age || (!ready && !failed)) return;
    const root = rootRef.current, current = pendingRef.current;
    if (!root || !current || current.token !== pending.token) return;
    const stepper = root.querySelector<HTMLElement>('.fm-age-radiogroup');
    const firstBottomEl = targetBottomWithin(root.querySelector<HTMLElement>('[data-testid="formation-route-panel"]') ?? root);
    if (current.anchorEnabled && stepper && firstBottomEl) {
      const delta = computeFormationAgeScrollDelta({
        beforeTop: current.beforeTop, stepperTop: stepper.getBoundingClientRect().top,
        firstBottom: firstBottomEl.getBoundingClientRect().bottom,
        safeTop: (document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0) + TOP_SAFE_GAP_PX,
        viewportHeight: window.innerHeight,
      });
      if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: 'auto' });
    }
    const active = document.activeElement;
    const targetButton = root.querySelector<HTMLButtonElement>(`[data-testid="fm-tri-age-${current.age}"]`);
    const activeStepButton = active instanceof HTMLElement ? active.closest<HTMLButtonElement>('.fm-age-step') : null;
    if (shouldRestoreFormationAgeFocus({ hasActiveElement: Boolean(active), activeIsBody: active === document.body, activeInsideStepper: Boolean(activeStepButton), activeIsTargetAge: activeStepButton === targetButton })) {
      targetButton?.focus({ preventScroll: true });
    }
    if (failed) {
      updatePending({ ...current, status: 'error-settled' });
      completeOwnerScroll('formations-age-viewport', transitionSeq);
      return;
    }
    updatePending({ ...current, status: 'settled' });
    completeOwnerScroll('formations-age-viewport', transitionSeq);
    requestAnimationFrame(() => { if (pendingRef.current?.token === current.token && pendingRef.current.status === 'settled') updatePending(null); });
  }, [completeOwnerScroll, effectiveAge, failed, pending, ready, rootRef, transitionSeq, updatePending]);

  const resumeAfterError = useCallback(() => {
    const cur = pendingRef.current;
    if (cur?.status !== 'error-settled') return;
    const beforeTop = rootRef.current?.querySelector<HTMLElement>('.fm-age-radiogroup')?.getBoundingClientRect().top;
    updatePending({ ...cur, beforeTop: beforeTop ?? cur.beforeTop, status: 'waiting', anchorEnabled: true });
  }, [rootRef, updatePending]);

  return { begin, pending, resumeAfterError, shouldSkipScrollTop: useCallback((search: string) => pendingRef.current?.search === search, []) };
}
