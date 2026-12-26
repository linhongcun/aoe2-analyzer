/** 应用壳层统一路由滚动协调器：四重防污染捕获、全程取消守卫与可取消执行器。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { extractSameDocHashRoute, normalizeFullRoute } from '../../domain/portalNavigation';
import {
  classifyRouteScrollTransition,
  detectExplicitScrollTarget,
  routePageIdentity,
  type InitialDocumentNavKind,
  type RouteScrollDecision,
  type RouteScrollNavigationIntent,
} from '../../domain/routeScroll';
import { hasLiveEntityCatalogReturnState } from '../../shared/utils/entityCatalogReturnCheck';
import type {
  RouteScrollContextValue,
  RouteScrollOwnerId,
  RouteScrollReservation,
} from '../../shared/utils/routeScrollOwner';
import { addUserInterventionListeners, isMainShowingLoading } from './portalDom';
import { recordLandedOrDefer, startResetTopSession, startRestoreHistorySession } from './routeScrollRunner';
import {
  cleanupShellSession,
  createRouteScrollStore,
  isSameCivCaseMatch,
  matchReservation,
  mintEntryId,
  readHistoryEntryId,
  readHistoryStateObject,
  readInitialDocumentNavKind,
  readWindowHashRoute,
  stampHistoryEntryId,
  type ShellSessionState,
} from './routeScrollStorage';

const MAX_CANCELLED_SEQS = 32;
const OWNER_CLAIM_GRACE_MS = 1200;
const OWNER_CANCEL_WATCH_MAX_MS = 10_000;

interface ActiveFrameSnapshot {
  readonly seq: number;
  readonly entryId: string;
  readonly pageKey: string;
  readonly fullUrl: string;
  readonly isRedirect: boolean;
  readonly intent: RouteScrollNavigationIntent;
  readonly isTrueHistoryPop: boolean;
  readonly suppressAnchorOnHistoryPop: boolean;
  readonly decision: RouteScrollDecision;
  readonly needsStamp: boolean;
}

interface CoordinatorSnapshot {
  readonly signature: string;
  readonly frame: ActiveFrameSnapshot;
  readonly initialDocNavKind: InitialDocumentNavKind;
  readonly prevCommitted: {
    readonly fullUrl: string;
    readonly pathname: string;
    readonly entryId: string;
    readonly pageKey: string;
    readonly isRedirect: boolean;
    readonly intent: RouteScrollNavigationIntent;
  } | null;
}

export interface RouteScrollCoordinatorHandle {
  readonly contextValue: RouteScrollContextValue;
  readonly registerMainElement: (el: HTMLElement | null) => void;
}

export function useRouteScrollCoordinator(): RouteScrollCoordinatorHandle {
  const location = useLocation();
  const navigationType = useNavigationType();
  const fullUrl = normalizeFullRoute(location);
  const { pageKey, isRedirect } = routePageIdentity(location.pathname, location.search);

  const [store] = useState(() => createRouteScrollStore());
  const mainElRef = useRef<HTMLElement | null>(null);
  const cancelledSeqsRef = useRef<number[]>([]);
  const cancelListenersRef = useRef(new Map<number, Set<() => void>>());
  const cancelWatchRef = useRef<{ seq: number; detach: () => void; timerId: ReturnType<typeof setTimeout> } | null>(null);
  const claimedOwnerBySeqRef = useRef(new Map<number, RouteScrollOwnerId>());
  const completedSeqRef = useRef<Set<number>>(new Set());
  const activeShellSessionRef = useRef<ShellSessionState | null>(null);
  const deferredLandedRef = useRef<{ seq: number; cleanup: () => void } | null>(null);
  const ownerGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCaptureRef = useRef<{ fullUrl: string; entryId: string; pageKey: string; capturing: boolean; scrollRafId: number | null }>({
    fullUrl: '',
    entryId: '',
    pageKey: '',
    capturing: false,
    scrollRafId: null,
  });
  const currentFrameRef = useRef<ActiveFrameSnapshot | null>(null);
  const handledSignatureRef = useRef<string>('');
  const [snapshot, setSnapshot] = useState<CoordinatorSnapshot | null>(null);

  const disarmCancelWatch = useCallback((seq?: number) => {
    const watch = cancelWatchRef.current;
    if (!watch || (seq !== undefined && watch.seq !== seq)) return;
    cancelWatchRef.current = null;
    clearTimeout(watch.timerId);
    watch.detach();
  }, []);

  const clearOwnerGraceTimer = useCallback(() => {
    if (ownerGraceTimerRef.current !== null) {
      clearTimeout(ownerGraceTimerRef.current);
      ownerGraceTimerRef.current = null;
    }
  }, []);

  const clearDeferredLanded = useCallback((seq?: number) => {
    const active = deferredLandedRef.current;
    if (!active || (seq !== undefined && active.seq !== seq)) return;
    deferredLandedRef.current = null;
    active.cleanup();
  }, []);

  const abortShellSession = useCallback(() => {
    const session = activeShellSessionRef.current;
    activeShellSessionRef.current = null;
    cleanupShellSession(session);
  }, []);

  const sampleLanded = useCallback(
    (seq: number) => {
      const active = activeCaptureRef.current;
      recordLandedOrDefer({
        getMain: () => mainElRef.current,
        isValid: () =>
          currentFrameRef.current?.seq === seq &&
          !currentFrameRef.current.isRedirect &&
          Boolean(active.entryId && active.pageKey) &&
          !claimedOwnerBySeqRef.current.has(seq) &&
          readWindowHashRoute() === active.fullUrl,
        recordOnceIfMissing: () => {
          if (!store.getRecords().some((rec) => rec.entryId === active.entryId && rec.pageKey === active.pageKey)) {
            store.record(active.entryId, active.pageKey, window.scrollY, true);
          }
        },
        registerCleanup: (cleanup) => { deferredLandedRef.current = { seq, cleanup }; },
        clearCleanup: () => clearDeferredLanded(seq),
      });
    },
    [clearDeferredLanded, store],
  );

  const isTransitionCancelled = useCallback((seq?: number): boolean => {
    const targetSeq = seq ?? currentFrameRef.current?.seq;
    return targetSeq !== undefined && cancelledSeqsRef.current.includes(targetSeq);
  }, []);

  const cancelTransition = useCallback(
    (seq: number) => {
      if (cancelledSeqsRef.current.includes(seq)) return;
      cancelledSeqsRef.current.push(seq);
      if (cancelledSeqsRef.current.length > MAX_CANCELLED_SEQS) cancelledSeqsRef.current.shift();
      disarmCancelWatch(seq);
      if (activeShellSessionRef.current?.seq === seq) abortShellSession();
      clearOwnerGraceTimer();
      if (currentFrameRef.current?.seq === seq) {
        activeCaptureRef.current.capturing = true;
        // 仅解耦 reset-top 的只读首次落点采样：程序滚动已终止，但占位期早取消仍须在正文就绪后补记一次实际落点
        if (currentFrameRef.current.decision.kind === 'reset-top') {
          if (deferredLandedRef.current?.seq !== seq) sampleLanded(seq);
        } else {
          clearDeferredLanded(seq);
        }
      } else {
        clearDeferredLanded(seq);
      }
      const listeners = cancelListenersRef.current.get(seq);
      if (!listeners) return;
      cancelListenersRef.current.delete(seq);
      for (const listener of [...listeners]) {
        try { listener(); } catch { /* 隔离单订阅者异常 */ }
      }
    },
    [abortShellSession, clearDeferredLanded, clearOwnerGraceTimer, disarmCancelWatch, sampleLanded],
  );

  const armTransitionCancelWatch = useCallback(
    (seq: number) => {
      if (completedSeqRef.current.has(seq) || cancelledSeqsRef.current.includes(seq)) return;
      if (cancelWatchRef.current?.seq === seq) return;
      disarmCancelWatch();
      const detach = addUserInterventionListeners(() => cancelTransition(seq));
      // 安全上限到期作为取消终态处理：先作废并通知订阅者，再清理监听
      const timerId = setTimeout(() => cancelTransition(seq), OWNER_CANCEL_WATCH_MAX_MS);
      cancelWatchRef.current = { seq, detach, timerId };
    },
    [cancelTransition, disarmCancelWatch],
  );

  const subscribeTransitionCancel = useCallback((seq: number, listener: () => void): (() => void) => {
    if (cancelledSeqsRef.current.includes(seq)) {
      listener();
      return () => {};
    }
    let set = cancelListenersRef.current.get(seq);
    if (!set) {
      set = new Set();
      cancelListenersRef.current.set(seq, set);
    }
    set.add(listener);
    return () => {
      const current = cancelListenersRef.current.get(seq);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) cancelListenersRef.current.delete(seq);
    };
  }, []);

  const makeRunnerHooks = useCallback(
    (seq: number) => ({
      seq,
      main: mainElRef.current,
      getMain: () => mainElRef.current,
      isCancelled: () => isTransitionCancelled(seq),
      isClaimed: () => claimedOwnerBySeqRef.current.has(seq),
      isActiveSession: (session: ShellSessionState) => activeShellSessionRef.current === session,
      onSessionCreated: (session: ShellSessionState) => {
        activeShellSessionRef.current = session;
      },
      clearActiveSession: (session: ShellSessionState) => {
        if (activeShellSessionRef.current === session) activeShellSessionRef.current = null;
      },
      onCompleted: (recordLanded = false) => {
        completedSeqRef.current.add(seq);
        disarmCancelWatch(seq);
        if (recordLanded) sampleLanded(seq);
      },
      onUnlockCapture: () => {
        activeCaptureRef.current.capturing = true;
      },
    }),
    [disarmCancelWatch, isTransitionCancelled, sampleLanded],
  );

  const runResetTopSession = useCallback(
    (seq: number) => {
      if (isTransitionCancelled(seq) || claimedOwnerBySeqRef.current.has(seq)) {
        activeCaptureRef.current.capturing = true;
        return;
      }
      armTransitionCancelWatch(seq);
      abortShellSession();
      startResetTopSession(makeRunnerHooks(seq));
    },
    [abortShellSession, armTransitionCancelWatch, isTransitionCancelled, makeRunnerHooks],
  );

  const runRestoreHistorySession = useCallback(
    (seq: number, savedY: number) => {
      if (isTransitionCancelled(seq) || claimedOwnerBySeqRef.current.has(seq)) {
        activeCaptureRef.current.capturing = true;
        return;
      }
      armTransitionCancelWatch(seq);
      abortShellSession();
      startRestoreHistorySession(savedY, makeRunnerHooks(seq));
    },
    [abortShellSession, armTransitionCancelWatch, isTransitionCancelled, makeRunnerHooks],
  );

  const reserveOwner = useCallback((reservation: RouteScrollReservation) => store.reserve(reservation), [store]);

  const claimOwner = useCallback(
    (ownerId: RouteScrollOwnerId, seq?: number) => {
      const targetSeq = seq ?? currentFrameRef.current?.seq;
      if (targetSeq === undefined || claimedOwnerBySeqRef.current.get(targetSeq) === ownerId) return;
      claimedOwnerBySeqRef.current.set(targetSeq, ownerId);
      store.removeReservation(ownerId);
      clearOwnerGraceTimer();
      clearDeferredLanded(targetSeq);
      abortShellSession();
      // 仅停止壳层写滚位；只读取消守卫保持激活直至 completeOwnerScroll 或取消/切换
      armTransitionCancelWatch(targetSeq);
    },
    [abortShellSession, armTransitionCancelWatch, clearDeferredLanded, clearOwnerGraceTimer, store],
  );

  const releaseReservation = useCallback(
    (ownerId: RouteScrollOwnerId) => {
      store.removeReservation(ownerId);
      const frame = currentFrameRef.current;
      if (!frame || frame.decision.kind !== 'await-owner-claim' || frame.decision.ownerId !== ownerId) return;
      if (claimedOwnerBySeqRef.current.has(frame.seq)) return;
      clearOwnerGraceTimer();
      if (isTransitionCancelled(frame.seq)) {
        activeCaptureRef.current.capturing = true;
        return;
      }
      if (frame.decision.fallbackSavedY !== null) runRestoreHistorySession(frame.seq, frame.decision.fallbackSavedY);
      else activeCaptureRef.current.capturing = true;
    },
    [clearOwnerGraceTimer, isTransitionCancelled, runRestoreHistorySession, store],
  );

  const completeOwnerScroll = useCallback(
    (ownerId: RouteScrollOwnerId, seq?: number) => {
      const targetSeq = seq ?? currentFrameRef.current?.seq;
      if (targetSeq === undefined) return;
      const claimed = claimedOwnerBySeqRef.current.get(targetSeq);
      if (claimed && claimed !== ownerId) return;
      completedSeqRef.current.add(targetSeq);
      disarmCancelWatch(targetSeq);
      clearOwnerGraceTimer();
      if (currentFrameRef.current?.seq === targetSeq) activeCaptureRef.current.capturing = true;
    },
    [clearOwnerGraceTimer, disarmCancelWatch],
  );

  const registerMainElement = useCallback((el: HTMLElement | null) => {
    mainElRef.current = el;
  }, []);

  const locationSignature = `${location.key}|${navigationType}|${fullUrl}`;
  const computeNextSnapshot = (base: CoordinatorSnapshot | null): CoordinatorSnapshot => {
    const prev = base?.prevCommitted ?? null;
    const hasPreviousInDoc = prev !== null;
    const initialDocNavKind = base?.initialDocNavKind ?? readInitialDocumentNavKind();
    const rawEntryId = readHistoryEntryId();
    const pendingRedirect = prev?.isRedirect ? { entryId: prev.entryId, intent: prev.intent } : null;
    const samePageKey = prev !== null && prev.pageKey === pageKey;

    let entryId: string;
    let needsStamp = false;
    let isTrueHistoryPop = false;
    let isDirectNav = false;

    if (!hasPreviousInDoc) {
      if (rawEntryId) {
        entryId = rawEntryId;
        isTrueHistoryPop = initialDocNavKind === 'back_forward';
      } else {
        entryId = mintEntryId();
        needsStamp = true;
        isDirectNav = initialDocNavKind !== 'reload' && initialDocNavKind !== 'back_forward';
      }
    } else if (pendingRedirect) {
      entryId = rawEntryId ?? pendingRedirect.entryId;
      needsStamp = !rawEntryId;
      isTrueHistoryPop = pendingRedirect.intent === 'history-pop';
      isDirectNav = pendingRedirect.intent === 'direct-nav';
    } else if (navigationType === 'REPLACE' && samePageKey) {
      entryId = rawEntryId ?? prev.entryId;
      needsStamp = !rawEntryId;
    } else if (navigationType === 'POP') {
      if (rawEntryId) {
        entryId = rawEntryId;
        isTrueHistoryPop = true;
      } else {
        entryId = mintEntryId();
        needsStamp = true;
        isDirectNav = true;
      }
    } else {
      entryId = rawEntryId && rawEntryId !== prev.entryId ? rawEntryId : mintEntryId();
      needsStamp = rawEntryId !== entryId;
    }

    const matchedRecord = store.getRecords().find((item) => item.entryId === entryId && item.pageKey === pageKey);
    const savedY = matchedRecord ? matchedRecord.scrollY : null;
    const implicitOwner: RouteScrollOwnerId | null =
      !isRedirect && navigationType !== 'POP' && hasLiveEntityCatalogReturnState(location.state, location.pathname, location.search)
        ? 'entity-catalog-return'
        : !isRedirect && isSameCivCaseMatch(location.pathname, location.state)
          ? 'tree-summary-return'
          : !isRedirect && isSameCivCaseMatch(location.pathname, readHistoryStateObject()?.usr)
            ? 'tree-summary-return'
            : null;
    const matchedReservation = matchReservation(store.getReservations(), {
      isTrueHistoryPop,
      entryId,
      pageKey,
      search: location.search,
      previousPath: prev?.pathname ?? null,
    });
    const reservedOwnerId = implicitOwner ?? matchedReservation?.ownerId ?? null;
    const explicitTarget = detectExplicitScrollTarget(location.pathname, location.search, location.hash, location.state, navigationType);
    const seq = (base?.frame.seq ?? 0) + 1;

    const decision = classifyRouteScrollTransition({
      hasPreviousInDoc,
      initialDocNavKind: hasPreviousInDoc ? null : initialDocNavKind,
      navigationType,
      isTrueHistoryPop,
      isDirectNav,
      samePageKey,
      isRedirect,
      inheritedIntent: pendingRedirect?.intent ?? null,
      savedY,
      entryId,
      claimedOwnerId: null,
      reservedOwnerId,
      explicitTarget,
    });

    const frame: ActiveFrameSnapshot = {
      seq,
      entryId,
      pageKey,
      fullUrl,
      isRedirect,
      intent: decision.intent,
      isTrueHistoryPop,
      suppressAnchorOnHistoryPop: decision.suppressAnchorOnPop,
      decision,
      needsStamp,
    };

    return {
      signature: locationSignature,
      frame,
      initialDocNavKind,
      prevCommitted: { fullUrl: frame.fullUrl, pathname: location.pathname, entryId: frame.entryId, pageKey: frame.pageKey, isRedirect: frame.isRedirect, intent: frame.intent },
    };
  };

  let activeSnapshot = snapshot;
  if (!activeSnapshot || activeSnapshot.signature !== locationSignature) {
    activeSnapshot = computeNextSnapshot(activeSnapshot);
    setSnapshot(activeSnapshot);
  }
  const activeFrame = activeSnapshot.frame;

  useLayoutEffect(() => {
    const frame = activeFrame;
    if (handledSignatureRef.current === locationSignature) return;
    handledSignatureRef.current = locationSignature;
    if (activeCaptureRef.current.scrollRafId !== null) {
      cancelAnimationFrame(activeCaptureRef.current.scrollRafId);
      activeCaptureRef.current.scrollRafId = null;
    }
    store.flush();
    if (frame.needsStamp) stampHistoryEntryId(frame.entryId);

    const prevSeq = currentFrameRef.current?.seq;
    if (prevSeq !== undefined && prevSeq !== frame.seq) {
      abortShellSession();
      clearDeferredLanded(prevSeq);
      clearOwnerGraceTimer();
      disarmCancelWatch(prevSeq);
      cancelListenersRef.current.delete(prevSeq);
      completedSeqRef.current.delete(prevSeq);
    }

    currentFrameRef.current = frame;
    activeCaptureRef.current = { fullUrl: frame.fullUrl, entryId: frame.entryId, pageKey: frame.pageKey, capturing: false, scrollRafId: null };

    if (
      frame.decision.kind === 'reset-top' ||
      frame.decision.kind === 'restore-history' ||
      frame.decision.kind === 'await-owner-claim' ||
      frame.decision.kind === 'yield-owner' ||
      frame.decision.kind === 'yield-explicit'
    ) {
      armTransitionCancelWatch(frame.seq);
    }
  }, [abortShellSession, activeFrame, armTransitionCancelWatch, clearDeferredLanded, clearOwnerGraceTimer, disarmCancelWatch, locationSignature, store]);

  useEffect(() => {
    const frame = activeFrame;
    if (currentFrameRef.current?.seq !== frame.seq || claimedOwnerBySeqRef.current.has(frame.seq)) return;
    const { decision } = frame;
    if (decision.kind === 'await-owner-claim') {
      clearOwnerGraceTimer();
      ownerGraceTimerRef.current = setTimeout(() => {
        ownerGraceTimerRef.current = null;
        if (currentFrameRef.current?.seq !== frame.seq || claimedOwnerBySeqRef.current.has(frame.seq) || isTransitionCancelled(frame.seq)) return;
        if (decision.fallbackSavedY !== null) runRestoreHistorySession(frame.seq, decision.fallbackSavedY);
        else {
          disarmCancelWatch(frame.seq);
          activeCaptureRef.current.capturing = true;
        }
      }, OWNER_CLAIM_GRACE_MS);
      return;
    }
    if (decision.kind === 'restore-history') {
      runRestoreHistorySession(frame.seq, decision.savedY);
      return;
    }
    if (decision.kind === 'reset-top') {
      runResetTopSession(frame.seq);
      return;
    }
    if (decision.kind === 'yield-explicit' || decision.kind === 'yield-owner') {
      // 保留本次转换的用户介入取消监听，供异步二次校正阶段（如 rankTech 待 trees）检查取消态
      activeCaptureRef.current.capturing = true;
      return;
    }
    disarmCancelWatch(frame.seq);
    activeCaptureRef.current.capturing = true;
  }, [activeFrame, clearOwnerGraceTimer, disarmCancelWatch, isTransitionCancelled, runResetTopSession, runRestoreHistorySession]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevRestoration = (() => {
      try {
        const value = window.history.scrollRestoration;
        window.history.scrollRestoration = 'manual';
        return value;
      } catch {
        return null;
      }
    })();

    const sampleActiveScroll = (flushNow = false) => {
      const active = activeCaptureRef.current;
      if (!active.entryId || !active.pageKey || !active.capturing) return;
      if (readWindowHashRoute() !== active.fullUrl || isMainShowingLoading(mainElRef.current)) return;
      store.record(active.entryId, active.pageKey, window.scrollY, flushNow);
    };
    const onScroll = () => {
      const active = activeCaptureRef.current;
      if (!active.capturing || active.scrollRafId !== null) return;
      active.scrollRafId = requestAnimationFrame(() => {
        active.scrollRafId = null;
        sampleActiveScroll(false);
      });
    };
    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!extractSameDocHashRoute(anchor?.getAttribute('href') ?? null, window.location.href)) return;
      const active = activeCaptureRef.current;
      if (!active.entryId || !active.pageKey || readWindowHashRoute() !== active.fullUrl || isMainShowingLoading(mainElRef.current)) return;
      store.record(active.entryId, active.pageKey, window.scrollY, true);
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        sampleActiveScroll(true);
        store.flush();
      }
    };
    const onPageHide = () => {
      sampleActiveScroll(true);
      store.flush();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClickCapture, { capture: true });
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('click', onClickCapture, { capture: true });
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
      if (activeCaptureRef.current.scrollRafId !== null) {
        cancelAnimationFrame(activeCaptureRef.current.scrollRafId);
        activeCaptureRef.current.scrollRafId = null;
      }
      store.flush();
      abortShellSession();
      clearDeferredLanded();
      clearOwnerGraceTimer();
      disarmCancelWatch();
      if (prevRestoration) {
        try { window.history.scrollRestoration = prevRestoration; } catch { /* 忽略恢复异常 */ }
      }
    };
  }, [abortShellSession, clearDeferredLanded, clearOwnerGraceTimer, disarmCancelWatch, store]);

  const contextValue = useMemo<RouteScrollContextValue>(
    () => ({
      transitionSeq: activeFrame.seq,
      currentEntryId: activeFrame.entryId,
      navigationIntent: activeFrame.intent,
      isTrueHistoryPop: activeFrame.isTrueHistoryPop,
      suppressAnchorOnHistoryPop: activeFrame.suppressAnchorOnHistoryPop,
      isTransitionCancelled, subscribeTransitionCancel, reserveOwner, claimOwner, releaseReservation, completeOwnerScroll,
    }),
    [
      activeFrame.entryId, activeFrame.intent, activeFrame.isTrueHistoryPop, activeFrame.seq, activeFrame.suppressAnchorOnHistoryPop,
      claimOwner, completeOwnerScroll, isTransitionCancelled, releaseReservation, reserveOwner, subscribeTransitionCancel,
    ],
  );

  return { contextValue, registerMainElement };
}
