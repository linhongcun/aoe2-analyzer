import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { NavigationType } from 'react-router-dom';
import type { SimLandingTabResolution } from '../../../domain/simWorkbenchCodec';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';

const OWNER_ID = 'sim-audit-focus';

function measureAuditTopSafe(): number {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const headerBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
  return headerBottom + 12;
}

/** 协调科技体检直达分享与看板跳转聚焦，首屏已可见时不触发滚屏（issue 2585 / issue 2619）。 */
export function useSimAuditScroll({
  ready,
  landing,
  navigationType,
  headingRef,
}: {
  ready: boolean;
  landing: SimLandingTabResolution;
  navigationType: NavigationType;
  headingRef: RefObject<HTMLHeadingElement>;
}) {
  const {
    transitionSeq,
    currentEntryId,
    isTrueHistoryPop,
    isTransitionCancelled,
    subscribeTransitionCancel,
    claimOwner,
    completeOwnerScroll,
  } = useRouteScrollContext();

  const handledEntryIdRef = useRef<string | null>(null);
  const markAuditHandled = useCallback(() => {
    handledEntryIdRef.current = currentEntryId;
  }, [currentEntryId]);

  useEffect(() => {
    if (!ready || isTrueHistoryPop) return;
    if (handledEntryIdRef.current === currentEntryId) return;
    // 仅站内直达/PUSH 接焦；冷直开、刷新与历史 POP 不抢焦不强制滚屏
    const shouldFocus =
      landing.targetsAuditFocus &&
      (landing.source === 'focus-audit' || (navigationType === 'PUSH' && landing.targetsAuditFocus));
    if (!shouldFocus) return;

    const el = headingRef.current;
    if (!el) return;

    if (isTransitionCancelled(transitionSeq)) {
      handledEntryIdRef.current = currentEntryId;
      completeOwnerScroll(OWNER_ID, transitionSeq);
      return;
    }

    handledEntryIdRef.current = currentEntryId;
    claimOwner(OWNER_ID, transitionSeq);

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    let timer = 0;
    const stop = () => {
      if (cancelled) return;
      cancelled = true;
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (timer) window.clearTimeout(timer);
      raf1 = 0;
      raf2 = 0;
      timer = 0;
      unsubscribeCancel();
      completeOwnerScroll(OWNER_ID, transitionSeq);
    };
    const unsubscribeCancel = subscribeTransitionCancel(transitionSeq, stop);

    const align = () => {
      if (cancelled || isTransitionCancelled(transitionSeq)) return;
      const target = headingRef.current;
      if (!target) return;
      const head = target.closest<HTMLElement>('.sta-head') ?? target;
      const topSafe = measureAuditTopSafe();
      const rect = head.getBoundingClientRect();
      const inViewport = rect.top >= topSafe - 1 && rect.bottom <= window.innerHeight;
      if (!inViewport) {
        const delta = rect.top - topSafe;
        if (Math.abs(delta) > 1) {
          window.scrollBy({ top: delta, behavior: 'auto' });
        }
      }
      target.focus({ preventScroll: true });
    };

    align();
    raf1 = window.requestAnimationFrame(() => {
      raf1 = 0;
      align();
      raf2 = window.requestAnimationFrame(() => {
        raf2 = 0;
        align();
      });
    });
    timer = window.setTimeout(() => {
      align();
      stop();
    }, 120);

    return () => {
      stop();
    };
  }, [
    ready,
    landing,
    navigationType,
    headingRef,
    transitionSeq,
    currentEntryId,
    isTrueHistoryPop,
    isTransitionCancelled,
    subscribeTransitionCancel,
    claimOwner,
    completeOwnerScroll,
  ]);

  return { markAuditHandled };
}
