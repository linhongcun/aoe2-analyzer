import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import {
  canContinueInternalReplace,
  clampScrollTarget,
  isSameFullRoute,
  matchSearchReturnRecord,
  normalizeFullRoute,
  type PortalRouteFrame,
  type SearchReturnRecord,
  type SearchTrigger,
} from '../../domain/portalNavigation';
import { hasExplicitScrollTarget, routePageIdentity } from '../../domain/routeScroll';
import type { GlobalSearchOpenOptions } from '../../shared/search/globalSearch';
import { lockBodyScroll } from '../../shared/utils/bodyScrollLock';
import { useRouteScrollContext } from '../../shared/utils/routeScrollOwner';
import {
  addUserInterventionListeners,
  describeFallbackSection,
  describeTriggerElement,
  findAnchorInMain,
  focusAsTarget,
  focusRestoredReturnTarget,
  isVisible,
  pageReadyForRestore,
  resolveReturnFocusElement,
  revealTerminalRestoreError,
  terminalRestoreErrorTarget,
  type ReturnFocusFallback,
} from './portalDom';

const DOC_TOKEN = `portal-${Math.random().toString(36).slice(2)}-`;
const RESTORE_TIMEOUT_MS = 3500;
const RESTORE_QUIET_MS = 180;
const FORWARD_TIMEOUT_MS = 2200;

function historyIdx(): number | null {
  if (typeof window === 'undefined') return null;
  const idx = (window.history.state as { idx?: unknown } | null)?.idx;
  return typeof idx === 'number' && Number.isFinite(idx) ? idx : null;
}

interface OpenTriggerState {
  readonly trigger: SearchTrigger;
  readonly directEl: HTMLElement | null;
}

interface StoredSearchReturnRecord extends SearchReturnRecord {
  readonly directEl: HTMLElement | null;
  readonly fallback?: ReturnFocusFallback;
}

function shouldTrackDetailToolLink(currentPath: string, rawHref: string): boolean {
  const hashPart = rawHref.startsWith('#') ? rawHref.slice(1) : rawHref;
  const normalized = normalizeFullRoute(hashPart);
  const path = normalized.split(/[?#]/u)[0] ?? '';
  if (path === '/siege' || path === '/garrison-healing') return true;
  if (currentPath.startsWith('/unit/') && path.startsWith('/building/')) {
    const q = normalized.indexOf('?');
    const params = new URLSearchParams(q >= 0 ? normalized.slice(q + 1) : '');
    return params.get('tab') === 'garrison';
  }
  return false;
}

interface ActiveRestoreSession {
  active: boolean;
  readonly record: StoredSearchReturnRecord;
  readonly transitionSeq: number;
  currentKey: string | null;
  readonly sourceIdx: number | null;
  readonly sourceFullUrl: string;
  rafId: number | null;
  timeoutId: ReturnType<typeof setTimeout> | null;
  resizeObserver: ResizeObserver | null;
  mutationObserver: MutationObserver | null;
  removeUserListeners: (() => void) | null;
  unsubscribeCancel: (() => void) | null;
}

/** 全局搜索、前向落焦与浏览器后退滚位恢复协调器。 */
export function usePortalNavigationCoordinator({ mainRef }: { mainRef: RefObject<HTMLElement | null> }) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const routeScroll = useRouteScrollContext();
  const {
    transitionSeq,
    currentEntryId,
    isTransitionCancelled,
    subscribeTransitionCancel,
    reserveOwner,
    claimOwner,
    completeOwnerScroll,
  } = routeScroll;
  const [cmdk, setCmdk] = useState(false);
  const [cmdkSeq, setCmdkSeq] = useState(0);
  const [pendingQuery, setPendingQuery] = useState('');
  const openTriggerRef = useRef<OpenTriggerState | null>(null);
  const recordsRef = useRef<StoredSearchReturnRecord[]>([]);
  const recordSeqRef = useRef(0);
  const previousFrameRef = useRef<PortalRouteFrame | null>(null);
  const activeRestoreRef = useRef<ActiveRestoreSession | null>(null);
  const pendingForwardRef = useRef<{ targetFullUrl: string } | null>(null);
  const forwardCleanupRef = useRef<(() => void) | null>(null);

  const focusMain = useCallback(
    (options?: FocusOptions) => {
      const target = mainRef.current;
      if (!target) return;
      focusAsTarget(target, options);
    },
    [mainRef],
  );

  const removeRecord = useCallback((token: string) => {
    recordsRef.current = recordsRef.current.filter((record) => record.token !== token);
  }, []);

  const cleanupRestoreSession = useCallback((session: ActiveRestoreSession) => {
    session.active = false;
    if (session.rafId !== null) cancelAnimationFrame(session.rafId);
    if (session.timeoutId !== null) clearTimeout(session.timeoutId);
    session.resizeObserver?.disconnect();
    session.mutationObserver?.disconnect();
    session.removeUserListeners?.();
    session.unsubscribeCancel?.();
  }, []);

  const abortRestore = useCallback(
    (consume = true) => {
      const session = activeRestoreRef.current;
      if (!session) return;
      activeRestoreRef.current = null;
      cleanupRestoreSession(session);
      completeOwnerScroll('portal-return', session.transitionSeq);
      if (consume) removeRecord(session.record.token);
    },
    [cleanupRestoreSession, completeOwnerScroll, removeRecord],
  );

  const finishRestore = useCallback(
    (session: ActiveRestoreSession) => {
      if (!session.active || activeRestoreRef.current !== session) return;
      activeRestoreRef.current = null;
      cleanupRestoreSession(session);
      const { record } = session;
      if (isTransitionCancelled(session.transitionSeq)) {
        completeOwnerScroll('portal-return', session.transitionSeq);
        removeRecord(record.token);
        return;
      }
      const main = mainRef.current;
      const terminalErrorTarget = terminalRestoreErrorTarget(record);
      if (terminalErrorTarget) {
        revealTerminalRestoreError(terminalErrorTarget);
        completeOwnerScroll('portal-return', session.transitionSeq);
        removeRecord(record.token);
        return;
      }
      let anchorTopNow: number | undefined;
      if (record.anchorId && main) {
        const anchor = document.getElementById(record.anchorId);
        if (anchor && main.contains(anchor) && isVisible(anchor)) anchorTopNow = anchor.getBoundingClientRect().top + window.scrollY;
      }
      const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const targetY = clampScrollTarget(record.scrollY, maxScrollY, record.anchorTopBefore, anchorTopNow);
      window.scrollTo(0, targetY);
      const target = resolveReturnFocusElement(record.trigger, record.directEl, main, true, record.fallback);
      focusRestoredReturnTarget(target, main);
      completeOwnerScroll('portal-return', session.transitionSeq);
      removeRecord(record.token);
    },
    [cleanupRestoreSession, completeOwnerScroll, isTransitionCancelled, mainRef, removeRecord],
  );

  const startRestore = useCallback(
    (record: StoredSearchReturnRecord, armedSeq: number) => {
      abortRestore(false);
      if (isTransitionCancelled(armedSeq)) {
        completeOwnerScroll('portal-return', armedSeq);
        removeRecord(record.token);
        return;
      }
      const session: ActiveRestoreSession = {
        active: true,
        record,
        transitionSeq: armedSeq,
        currentKey: location.key,
        sourceIdx: record.sourceIdx,
        sourceFullUrl: record.sourceFullUrl,
        rafId: null,
        timeoutId: null,
        resizeObserver: null,
        mutationObserver: null,
        removeUserListeners: null,
        unsubscribeCancel: null,
      };
      activeRestoreRef.current = session;
      session.removeUserListeners = addUserInterventionListeners(() => abortRestore());
      session.unsubscribeCancel = subscribeTransitionCancel(armedSeq, () => abortRestore());
      session.timeoutId = setTimeout(() => finishRestore(session), RESTORE_TIMEOUT_MS);

      const beginStableMeasurement = () => {
        if (!session.active) return;
        session.mutationObserver?.disconnect();
        let lastHeight = -1;
        let stableFrames = 0;
        let lastChange = performance.now();
        const measure = () => {
          if (!session.active) return;
          const height = document.documentElement.scrollHeight;
          const maxScrollY = Math.max(0, height - window.innerHeight);
          const now = performance.now();
          if (lastHeight >= 0 && Math.abs(height - lastHeight) < 1) stableFrames += 1;
          else {
            stableFrames = 0;
            lastChange = now;
          }
          lastHeight = height;
          if (maxScrollY >= record.scrollY - 2 && (stableFrames >= 2 || now - lastChange >= RESTORE_QUIET_MS)) {
            finishRestore(session);
            return;
          }
          session.rafId = requestAnimationFrame(measure);
        };
        if (typeof ResizeObserver === 'function' && mainRef.current) {
          session.resizeObserver = new ResizeObserver(() => {
            stableFrames = 0;
            lastChange = performance.now();
          });
          session.resizeObserver.observe(mainRef.current);
          session.resizeObserver.observe(document.body);
        }
        measure();
      };

      const pollReady = () => {
        if (!session.active) return;
        if (pageReadyForRestore(record, mainRef.current)) {
          if (terminalRestoreErrorTarget(record)) finishRestore(session);
          else beginStableMeasurement();
          return;
        }
        session.rafId = requestAnimationFrame(pollReady);
      };
      if (typeof MutationObserver === 'function' && mainRef.current) {
        session.mutationObserver = new MutationObserver(() => {
          if (!session.active) return;
          if (session.rafId !== null) cancelAnimationFrame(session.rafId);
          session.rafId = requestAnimationFrame(pollReady);
        });
        session.mutationObserver.observe(mainRef.current, { childList: true, subtree: true, attributes: true });
      }
      pollReady();
    },
    [abortRestore, completeOwnerScroll, finishRestore, isTransitionCancelled, location.key, mainRef, removeRecord, subscribeTransitionCancel],
  );

  const returnFocusAfterCancel = useCallback(() => {
    const state = openTriggerRef.current;
    requestAnimationFrame(() => {
      const dialogOpen = [...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')].some((d) => d.getClientRects().length > 0);
      if (dialogOpen) return;
      const target = resolveReturnFocusElement(state?.trigger ?? { kind: 'hotkey' }, state?.directEl ?? null, mainRef.current, true);
      if (target) focusAsTarget(target, { preventScroll: true });
    });
  }, [mainRef]);

  const closeSearch = useCallback(
    (mode: 'cancel' | 'navigate' = 'cancel') => {
      setCmdk(false);
      if (mode === 'cancel') returnFocusAfterCancel();
    },
    [returnFocusAfterCancel],
  );

  const openSearch = useCallback((initialQuery?: string, options?: GlobalSearchOpenOptions) => {
    forwardCleanupRef.current?.();
    forwardCleanupRef.current = null;
    pendingForwardRef.current = null;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const directEl = options && 'triggerEl' in options ? (options.triggerEl ?? null) : active;
    const kind = options?.kind ?? 'hotkey';
    openTriggerRef.current = {
      trigger: {
        kind,
        term: options?.term ?? initialQuery,
        elementId: directEl?.id || undefined,
        descriptor: directEl ? describeTriggerElement(directEl) : undefined,
      },
      directEl,
    };
    setPendingQuery(initialQuery ?? '');
    setCmdkSeq((n) => n + 1);
    setCmdk(true);
  }, []);

  const captureRecord = useCallback(
    (triggerState: OpenTriggerState | null): StoredSearchReturnRecord => {
      const fullUrl = normalizeFullRoute(location);
      const anchor = findAnchorInMain(mainRef.current);
      return {
        token: `${DOC_TOKEN}${++recordSeqRef.current}`,
        sourceKey: location.key,
        sourceIdx: historyIdx(),
        sourceFullUrl: fullUrl,
        scrollY: Math.max(0, Math.round(window.scrollY)),
        anchorId: anchor?.id,
        anchorTopBefore: anchor?.top,
        hadSandboxResult: location.pathname === '/sandbox' && isVisible(document.querySelector('.cbo-result')),
        trigger: triggerState?.trigger ?? { kind: 'hotkey' },
        directEl: triggerState?.directEl ?? null,
      };
    },
    [location, mainRef],
  );

  const scheduleForwardFocus = useCallback(
    (targetFullUrl: string) => {
      forwardCleanupRef.current?.();
      forwardCleanupRef.current = null;
      const targetHash = targetFullUrl.includes('#') ? (targetFullUrl.split('#')[1] ?? '') : '';
      let fragment: string | null = null;
      if (targetHash) {
        try {
          fragment = decodeURIComponent(targetHash);
        } catch {
          fragment = targetHash;
        }
      }
      if (!fragment && hasExplicitScrollTarget(targetFullUrl)) {
        return;
      }
      let stopped = false;
      let rafId: number | null = null;
      const cancel = () => {
        if (stopped) return;
        stopped = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        observer?.disconnect();
        clearTimeout(timeoutId);
        removeUserListeners();
      };
      const scheduleEvaluate = () => {
        if (stopped || rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          evaluate();
        });
      };
      const removeUserListeners = addUserInterventionListeners(cancel);
      let focusedAt: number | null = null;
      let focusedTarget: HTMLElement | null = null;
      const targetPathname = targetFullUrl.split(/[?#]/u)[0] ?? '';
      const targetSearch = targetFullUrl.split('?')[1]?.split('#')[0] ?? '';
      const isMapDetailTarget = !fragment && targetPathname === '/maps' && new URLSearchParams(targetSearch).has('map');
      const evaluate = () => {
        if (stopped) return;
        if (normalizeFullRoute(window.location.hash.replace(/^#/, '') || '/') !== targetFullUrl) {
          cancel();
          return;
        }
        const main = mainRef.current;
        if (!main) {
          scheduleEvaluate();
          return;
        }
        let target: HTMLElement | null = null;
        if (fragment) {
          const el = document.getElementById(fragment);
          if (el && main.contains(el) && isVisible(el)) target = el as HTMLElement;
        } else {
          target = ([...main.querySelectorAll('h1')].find((el) => isVisible(el) && !el.classList.contains('sr-only')) as HTMLElement | undefined) ?? null;
        }
        if (target) {
          const active = document.activeElement;
          if (active === target) {
            if (isMapDetailTarget && target.classList.contains('map-detail-h1')) {
              focusedTarget = target;
              focusedAt = performance.now();
              cancel();
              return;
            }
            if (focusedTarget === target && focusedAt !== null && performance.now() - focusedAt >= 500) {
              cancel();
              return;
            }
          } else if (isMapDetailTarget && active instanceof HTMLElement && active !== main && main.contains(active)) {
            cancel();
            return;
          } else if (focusedTarget?.isConnected) {
            cancel();
            return;
          } else {
            if (fragment) {
              const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
              const chaptersBottom = document.querySelector('.detail-chapters')?.getBoundingClientRect().bottom ?? 0;
              const top = target.getBoundingClientRect().top + window.scrollY - Math.max(topbarBottom, chaptersBottom) - 12;
              window.scrollTo(0, Math.max(0, top));
            } else window.scrollTo(0, 0);
            focusAsTarget(target, { preventScroll: true });
            if (document.activeElement === target) {
              focusedTarget = target;
              focusedAt = performance.now();
            }
          }
        } else if (!fragment) {
          const loaded = [...main.children].some((child) => isVisible(child) && !(child.tagName === 'P' && child.textContent?.trim() === '加载中…'));
          if (loaded && performance.now() - startedAt > 500) {
            focusMain({ preventScroll: true });
            cancel();
            return;
          }
        }
        scheduleEvaluate();
      };
      const startedAt = performance.now();
      const timeoutId = setTimeout(() => {
        if (!stopped && focusedAt === null) focusMain({ preventScroll: true });
        cancel();
      }, FORWARD_TIMEOUT_MS);
      const observer = typeof MutationObserver === 'function' && mainRef.current ? new MutationObserver(scheduleEvaluate) : null;
      observer?.observe(mainRef.current!, { childList: true, subtree: true });
      scheduleEvaluate();
      forwardCleanupRef.current = cancel;
    },
    [focusMain, mainRef],
  );

  const navigateForward = useCallback(
    (targetPath: string) => {
      if (isSameFullRoute(location, targetPath)) return;
      const targetFullUrl = normalizeFullRoute(targetPath);
      pendingForwardRef.current = { targetFullUrl };
      navigate(targetPath);
    },
    [location, navigate],
  );

  const selectSearchResult = useCallback(
    (href: string) => {
      if (isSameFullRoute(location, href)) {
        closeSearch('cancel');
        return;
      }
      const record = captureRecord(openTriggerRef.current);
      recordsRef.current = [record, ...recordsRef.current].slice(0, 8);
      reserveOwner({
        ownerId: 'portal-return',
        mode: 'return-pop',
        sourceEntryId: currentEntryId,
        sourcePageKey: routePageIdentity(location.pathname, location.search).pageKey,
      });
      pendingForwardRef.current = { targetFullUrl: normalizeFullRoute(href) };
      closeSearch('navigate');
      navigate(href);
    },
    [captureRecord, closeSearch, currentEntryId, location, navigate, reserveOwner],
  );

  useEffect(() => {
    if (!cmdk) return;
    return lockBodyScroll();
  }, [cmdk]);

  useEffect(() => {
    const pending = pendingForwardRef.current;
    if (!pending) return;
    const currentFullUrl = normalizeFullRoute(location);
    if (currentFullUrl !== pending.targetFullUrl) return;
    pendingForwardRef.current = null;
    scheduleForwardFocus(pending.targetFullUrl);
  }, [location, scheduleForwardFocus]);

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const main = mainRef.current;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>('a[href]');
      if (!main || !link || !main.contains(link)) return;
      const href = link.getAttribute('href') ?? '';
      if (!href.startsWith('#')) return;
      if (!shouldTrackDetailToolLink(location.pathname, href)) return;
      if (isSameFullRoute(location, href.slice(1))) return;
      const record: StoredSearchReturnRecord = {
        ...captureRecord({
          trigger: {
            kind: 'hotkey',
            elementId: link.id || undefined,
            descriptor: describeTriggerElement(link),
          },
          directEl: link,
        }),
        fallback: describeFallbackSection(link),
      };
      recordsRef.current = [record, ...recordsRef.current.filter((item) => item.sourceIdx !== record.sourceIdx)].slice(0, 12);
      reserveOwner({
        ownerId: 'portal-return',
        mode: 'return-pop',
        sourceEntryId: currentEntryId,
        sourcePageKey: routePageIdentity(location.pathname, location.search).pageKey,
      });
    };
    document.addEventListener('click', onDocumentClick, { capture: true });
    return () => document.removeEventListener('click', onDocumentClick, { capture: true });
  }, [captureRecord, currentEntryId, location, mainRef, reserveOwner]);

  useLayoutEffect(() => {
    const frame: PortalRouteFrame = {
      key: location.key,
      idx: historyIdx(),
      fullUrl: normalizeFullRoute(location),
      docToken: DOC_TOKEN,
    };
    const active = activeRestoreRef.current;
    if (active) {
      if (canContinueInternalReplace(active, { navigationType, idx: frame.idx, fullUrl: frame.fullUrl })) {
        active.currentKey = location.key;
      } else {
        abortRestore();
      }
    }
    if (!activeRestoreRef.current && navigationType === 'POP') {
      const hit = matchSearchReturnRecord(recordsRef.current, frame, previousFrameRef.current);
      if (hit) {
        claimOwner('portal-return', transitionSeq);
        startRestore(hit, transitionSeq);
      }
    }
    previousFrameRef.current = frame;
  }, [location, navigationType, abortRestore, claimOwner, startRestore, transitionSeq]);

  useEffect(
    () => () => {
      abortRestore(false);
      forwardCleanupRef.current?.();
    },
    [abortRestore],
  );

  return {
    cmdk,
    cmdkSeq,
    pendingQuery,
    setPendingQuery,
    openSearch,
    closeSearch,
    selectSearchResult,
    navigateForward,
    focusMain,
  };
}
