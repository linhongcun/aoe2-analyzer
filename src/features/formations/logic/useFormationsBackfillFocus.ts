/** 阵容推荐回执、候选路线与生产返程聚焦副作用（自 FormationsPage 抽离以控行数，issue 2621）。 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { formationAnchor } from '../../../domain/formationRoute';
import type { FormationBackfillReceipt } from '../../../domain/formationProductionOrigin';
import type { RouteScrollOwnerId } from '../../../shared/utils/routeScrollOwner';
import type { ProjectedFormationBundle } from './formationsLoader';

interface UseFormationsBackfillFocusOptions {
  readonly rootRef: RefObject<HTMLElement>;
  readonly locationKey: string;
  readonly locationSearch: string;
  readonly initialLocationKey: string;
  readonly navigationType: string;
  readonly enteredFromProductionReturn: boolean;
  readonly ownsEntityRestore: boolean;
  readonly shouldSkipAgeScrollTop: (search: string) => boolean;
  readonly transitionSeq: number;
  readonly isTransitionCancelled: (seq: number) => boolean;
  readonly subscribeTransitionCancel: (seq: number, cb: () => void) => () => void;
  readonly claimOwner: (owner: RouteScrollOwnerId, seq?: number) => void;
  readonly completeOwnerScroll: (owner: RouteScrollOwnerId, seq?: number) => void;
  readonly stateFocusRouteId: unknown;
  readonly stateFocusUnlockTechId: unknown;
  readonly rawBackfillReceipt: FormationBackfillReceipt | null;
  readonly activeBackfillReceipt: FormationBackfillReceipt | null;
  readonly receiptToken: string | null;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly effectiveDisplayedBundle: ProjectedFormationBundle | null;
  readonly funReadyRouteId?: string | null;
}

function focusWithTopbarOffset(el: HTMLElement) {
  el.focus({ preventScroll: true });
  const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const rect = el.getBoundingClientRect();
  if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
    window.scrollBy(0, rect.top - (topbarBottom + 16));
  }
}

export function useFormationsBackfillFocus(opts: UseFormationsBackfillFocusOptions) {
  const {
    rootRef, locationKey, locationSearch, initialLocationKey, navigationType, enteredFromProductionReturn,
    ownsEntityRestore, shouldSkipAgeScrollTop, transitionSeq, isTransitionCancelled, subscribeTransitionCancel,
    claimOwner, completeOwnerScroll, stateFocusRouteId, stateFocusUnlockTechId, rawBackfillReceipt,
    activeBackfillReceipt, receiptToken, activeBundle, effectiveDisplayedBundle, funReadyRouteId,
  } = opts;

  const consumedFocusKeyRef = useRef<string | null>(null);
  const consumedProdReturnKeyRef = useRef<string | null>(null);
  const focusedReceiptTokenRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (navigationType === 'POP' || ownsEntityRestore) return;
    const hasEligibleFocus = typeof stateFocusRouteId === 'string' && stateFocusRouteId && consumedFocusKeyRef.current !== locationKey;
    const hasEligibleReceipt = Boolean(activeBackfillReceipt && receiptToken && focusedReceiptTokenRef.current !== receiptToken);
    const hasEligibleProdReturn = Boolean(
      enteredFromProductionReturn &&
        locationKey === initialLocationKey &&
        !rawBackfillReceipt &&
        !(typeof stateFocusRouteId === 'string' && stateFocusRouteId) &&
        !shouldSkipAgeScrollTop(locationSearch) &&
        consumedProdReturnKeyRef.current !== locationKey,
    );
    if (hasEligibleFocus || hasEligibleReceipt || hasEligibleProdReturn) claimOwner('formations-focus', transitionSeq);
  }, [activeBackfillReceipt, claimOwner, enteredFromProductionReturn, initialLocationKey, locationKey, locationSearch, navigationType, ownsEntityRestore, rawBackfillReceipt, receiptToken, shouldSkipAgeScrollTop, stateFocusRouteId, transitionSeq]);

  useEffect(() => {
    const standardReady = Boolean(effectiveDisplayedBundle && effectiveDisplayedBundle.view.route.id === stateFocusRouteId);
    const funReady = Boolean(funReadyRouteId && funReadyRouteId === stateFocusRouteId);
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId || (!standardReady && !funReady)) return;
    if (navigationType === 'POP' || ownsEntityRestore || consumedFocusKeyRef.current === locationKey) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumedFocusKeyRef.current = locationKey;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      consumedFocusKeyRef.current = locationKey;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      consumedFocusKeyRef.current = locationKey;
      const unlockTarget =
        typeof stateFocusUnlockTechId === 'number' && Number.isSafeInteger(stateFocusUnlockTechId) && stateFocusUnlockTechId > 0
          ? document.querySelector<HTMLElement>(`[data-testid="fm-assume-unlock-${stateFocusUnlockTechId}"]`)
          : null;
      const target = unlockTarget ?? document.getElementById(formationAnchor(stateFocusRouteId));
      if (target && rootRef.current?.contains(target)) focusWithTopbarOffset(target);
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => { cancelled = true; if (frame) cancelAnimationFrame(frame); unsubscribe(); };
  }, [completeOwnerScroll, effectiveDisplayedBundle, funReadyRouteId, isTransitionCancelled, locationKey, navigationType, ownsEntityRestore, rootRef, stateFocusRouteId, stateFocusUnlockTechId, subscribeTransitionCancel, transitionSeq]);

  useEffect(() => {
    if (!enteredFromProductionReturn || locationKey !== initialLocationKey || !effectiveDisplayedBundle) return;
    if (navigationType === 'POP' || ownsEntityRestore || rawBackfillReceipt || (typeof stateFocusRouteId === 'string' && stateFocusRouteId) || shouldSkipAgeScrollTop(locationSearch)) return;
    if (consumedProdReturnKeyRef.current === locationKey) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumedProdReturnKeyRef.current = locationKey;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      consumedProdReturnKeyRef.current = locationKey;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      consumedProdReturnKeyRef.current = locationKey;
      const active = document.activeElement;
      if (!active || active === document.body || active === document.documentElement) {
        const target =
          rootRef.current?.querySelector<HTMLElement>('#fm-steady-conclusion') ??
          document.getElementById(formationAnchor(effectiveDisplayedBundle.view.route.id));
        if (target && rootRef.current?.contains(target)) focusWithTopbarOffset(target);
      }
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => { cancelled = true; if (frame) cancelAnimationFrame(frame); unsubscribe(); };
  }, [completeOwnerScroll, effectiveDisplayedBundle, enteredFromProductionReturn, initialLocationKey, isTransitionCancelled, locationKey, locationSearch, navigationType, ownsEntityRestore, rawBackfillReceipt, rootRef, shouldSkipAgeScrollTop, stateFocusRouteId, subscribeTransitionCancel, transitionSeq]);

  useEffect(() => {
    if (!activeBackfillReceipt || !receiptToken || !activeBundle || focusedReceiptTokenRef.current === receiptToken) return;
    if (navigationType === 'POP' || ownsEntityRestore) {
      if (document.querySelector('[data-testid="fm-backfill-summary"]')) focusedReceiptTokenRef.current = receiptToken;
      return;
    }
    if (isTransitionCancelled(transitionSeq)) {
      focusedReceiptTokenRef.current = receiptToken;
      completeOwnerScroll('formations-focus', transitionSeq);
      return;
    }
    let cancelled = false;
    let frame = 0;
    const unsubscribe = subscribeTransitionCancel(transitionSeq, () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      focusedReceiptTokenRef.current = receiptToken;
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      const el = document.querySelector<HTMLElement>('[data-testid="fm-backfill-summary"]');
      if (el) {
        focusedReceiptTokenRef.current = receiptToken;
        focusWithTopbarOffset(el);
      }
      completeOwnerScroll('formations-focus', transitionSeq);
    });
    return () => { cancelled = true; if (frame) cancelAnimationFrame(frame); unsubscribe(); };
  }, [activeBackfillReceipt, activeBundle, completeOwnerScroll, isTransitionCancelled, navigationType, ownsEntityRestore, receiptToken, subscribeTransitionCancel, transitionSeq]);
}
