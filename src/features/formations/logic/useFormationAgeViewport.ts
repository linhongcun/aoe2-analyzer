import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import type { FormationAge } from './useFormationsOrigin';

const TOP_SAFE_GAP_PX = 12;
const BOTTOM_SAFE_GAP_PX = 16;
const SAFETY_INTERIOR_PX = 0.5;
const PAGE_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const STEPPER_FOCUS_MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
const ALWAYS_SCROLL_CANCEL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End']);

export interface FormationAgeViewportMeasurement {
  readonly beforeTop: number;
  readonly stepperTop: number;
  readonly firstBottom: number;
  readonly safeTop: number;
  readonly viewportHeight: number;
}

export interface FormationAgeViewportKeyContext {
  readonly inAgeControl: boolean;
  readonly inInteractive: boolean;
}

export function shouldCancelFormationAgeAnchorKey(key: string, context: FormationAgeViewportKeyContext): boolean {
  const pageScrollKey = PAGE_SCROLL_KEYS.has(key);
  const stepperFocusMoveKey = STEPPER_FOCUS_MOVE_KEYS.has(key);
  if (!pageScrollKey && !stepperFocusMoveKey) return false;
  if (context.inAgeControl) return key !== ' ';
  if (ALWAYS_SCROLL_CANCEL_KEYS.has(key)) return true;
  if (context.inInteractive) return false;
  return pageScrollKey;
}

export interface FormationAgeFocusSnapshot {
  readonly hasActiveElement: boolean;
  readonly activeIsBody: boolean;
  readonly activeInsideStepper: boolean;
  readonly activeIsTargetAge: boolean;
}

export function shouldRestoreFormationAgeFocus(snapshot: FormationAgeFocusSnapshot): boolean {
  return !snapshot.hasActiveElement || snapshot.activeIsBody || (snapshot.activeInsideStepper && snapshot.activeIsTargetAge);
}

export function computeFormationAgeScrollDelta(measurement: FormationAgeViewportMeasurement): number {
  const contentHeight = Math.max(0, measurement.firstBottom - measurement.stepperTop);
  const bottomLimitedTop = measurement.viewportHeight - BOTTOM_SAFE_GAP_PX - contentHeight;
  let targetTop =
    bottomLimitedTop >= measurement.safeTop ? Math.max(measurement.safeTop, Math.min(measurement.beforeTop, bottomLimitedTop)) : measurement.safeTop;
  if (targetTop === measurement.safeTop) targetTop += SAFETY_INTERIOR_PX;
  else if (targetTop === bottomLimitedTop && bottomLimitedTop < measurement.beforeTop) targetTop -= SAFETY_INTERIOR_PX;
  return measurement.stepperTop - targetTop;
}

interface PendingAgeAnchor {
  readonly token: number;
  readonly age: FormationAge;
  readonly civ: string;
  readonly search: string;
  readonly beforeTop: number;
  readonly panelHeight: number;
  readonly status: 'waiting' | 'settled' | 'error-settled';
  readonly anchorEnabled: boolean;
}

interface UseFormationAgeViewportOptions {
  readonly rootRef: RefObject<HTMLElement>;
  readonly civ: string;
  readonly effectiveAge: FormationAge;
  readonly ready: boolean;
  readonly failed: boolean;
}

function formationAgeButton(root: HTMLElement | null, age: FormationAge): HTMLButtonElement | null {
  return root?.querySelector<HTMLButtonElement>(`[data-testid="fm-tri-age-${age}"]`) ?? null;
}

function targetBottomWithin(panel: Element): HTMLElement | null {
  return (
    panel.querySelector<HTMLElement>('.fm-roster-row') ??
    panel.querySelector<HTMLElement>('.fm-route-main .formation-state-card') ??
    panel.querySelector<HTMLElement>('.fm-route-main .formation-warning') ??
    panel.querySelector<HTMLElement>('.fm-route-main .fm-age-transition-loading')
  );
}

export function useFormationAgeViewport({ rootRef, civ, effectiveAge, ready, failed }: UseFormationAgeViewportOptions) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const nextTokenRef = useRef(0);
  const pendingRef = useRef<PendingAgeAnchor | null>(null);
  const [pendingState, setPendingState] = useState<PendingAgeAnchor | null>(null);

  const updatePending = useCallback((next: PendingAgeAnchor | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const begin = useCallback(
    (age: FormationAge, search: string) => {
      if (!civ) return;
      const root = rootRef.current;
      const stepper = root?.querySelector<HTMLElement>('.fm-age-stepper');
      if (!root || !stepper) return;
      nextTokenRef.current += 1;
      updatePending({
        token: nextTokenRef.current,
        age,
        civ,
        search,
        beforeTop: stepper.getBoundingClientRect().top,
        panelHeight: root.querySelector<HTMLElement>('[data-testid="formation-route-panel"]')?.getBoundingClientRect().height ?? 0,
        status: 'waiting',
        anchorEnabled: true,
      });
    },
    [civ, rootRef, updatePending],
  );

  const pending = pendingState && pendingState.civ === civ && pendingState.search === location.search && navigationType !== 'POP' ? pendingState : null;

  useEffect(() => {
    if (!pendingState || (pendingState.civ === civ && pendingState.search === location.search && navigationType !== 'POP')) return;
    const frame = requestAnimationFrame(() => updatePending(null));
    return () => cancelAnimationFrame(frame);
  }, [civ, location.search, navigationType, pendingState, updatePending]);

  const waitingToken = pending?.status === 'waiting' && pending.anchorEnabled ? pending.token : null;
  useEffect(() => {
    if (waitingToken === null) return;
    const cancel = () => {
      const current = pendingRef.current;
      if (current?.token === waitingToken && current.status === 'waiting') updatePending({ ...current, anchorEnabled: false });
    };
    const exemptInteractiveArea = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.fm-age-stepper, .fm-age-notice'));
    const onPointerDown = (event: PointerEvent) => {
      if (!exemptInteractiveArea(event.target)) cancel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const inAgeControl = exemptInteractiveArea(event.target);
      const inInteractive = event.target instanceof HTMLElement && Boolean(event.target.closest('button, a, input, select, textarea, [role="button"]'));
      if (shouldCancelFormationAgeAnchorKey(event.key, { inAgeControl, inInteractive })) cancel();
    };
    window.addEventListener('wheel', cancel, { passive: true });
    window.addEventListener('touchmove', cancel, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', cancel);
    return () => {
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchmove', cancel);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', cancel);
    };
  }, [updatePending, waitingToken]);

  useLayoutEffect(() => {
    if (!pending || pending.status !== 'waiting' || effectiveAge !== pending.age || (!ready && !failed)) return;
    const root = rootRef.current;
    const current = pendingRef.current;
    if (!root || !current || current.token !== pending.token) return;

    const stepper = root.querySelector<HTMLElement>('.fm-age-stepper');
    const panel = root.querySelector<HTMLElement>('[data-testid="formation-route-panel"]') ?? root;
    const firstBottomEl = targetBottomWithin(panel);
    if (current.anchorEnabled && stepper && firstBottomEl) {
      const stepperTop = stepper.getBoundingClientRect().top;
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const delta = computeFormationAgeScrollDelta({
        beforeTop: current.beforeTop,
        stepperTop,
        firstBottom: firstBottomEl.getBoundingClientRect().bottom,
        safeTop: topbarBottom + TOP_SAFE_GAP_PX,
        viewportHeight: window.innerHeight,
      });
      if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: 'auto' });
    }

    const active = document.activeElement;
    const targetButton = formationAgeButton(root, current.age);
    const activeStepButton = active instanceof HTMLElement ? active.closest<HTMLButtonElement>('.fm-age-step') : null;
    const shouldRestoreFocus = shouldRestoreFormationAgeFocus({
      hasActiveElement: Boolean(active),
      activeIsBody: active === document.body,
      activeInsideStepper: Boolean(activeStepButton),
      activeIsTargetAge: activeStepButton === targetButton,
    });
    if (shouldRestoreFocus) targetButton?.focus({ preventScroll: true });
    if (failed) {
      updatePending({ ...current, status: 'error-settled' });
      return;
    }
    updatePending({ ...current, status: 'settled' });
    requestAnimationFrame(() => {
      const latest = pendingRef.current;
      if (latest?.token === current.token && latest.status === 'settled') updatePending(null);
    });
  }, [effectiveAge, failed, pending, ready, rootRef, updatePending]);

  const resumeAfterError = useCallback(() => {
    const current = pendingRef.current;
    if (current?.status !== 'error-settled') return;
    const beforeTop = rootRef.current?.querySelector<HTMLElement>('.fm-age-stepper')?.getBoundingClientRect().top;
    updatePending({ ...current, beforeTop: beforeTop ?? current.beforeTop, status: 'waiting', anchorEnabled: true });
  }, [rootRef, updatePending]);

  const shouldSkipScrollTop = useCallback((search: string) => pendingRef.current?.search === search, []);

  return { begin, pending, resumeAfterError, shouldSkipScrollTop };
}
