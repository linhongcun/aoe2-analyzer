import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { isUnmodifiedPrimaryClick, type HistoryState } from './useCivBonusReturn';

export interface CivToolSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number | null;
  civ: string;
  targetTestId: string;
  destinationPath: string;
  destinationHash?: string;
  scrollY: number;
}

interface RouteIdentity {
  civ: string;
  key: string;
  pathname: string;
  search: string;
  hash: string;
}

const snapshots: CivToolSnapshot[] = [];
const consumedSnapshots = new WeakSet<CivToolSnapshot>();
let arrivalOwner: { route: RouteIdentity; snapshot: CivToolSnapshot } | null = null;
let hookMount = 0;

function sameRoute(left: RouteIdentity, right: RouteIdentity) {
  return (
    left.civ === right.civ &&
    left.key === right.key &&
    left.pathname === right.pathname &&
    left.search === right.search &&
    left.hash === right.hash
  );
}

function removeConsumedAt(route: RouteIdentity) {
  for (let index = snapshots.length - 1; index >= 0; index--) {
    const snapshot = snapshots[index]!;
    if (
      consumedSnapshots.has(snapshot) &&
      snapshot.sourceKey === route.key &&
      snapshot.sourcePath === route.pathname &&
      snapshot.sourceSearch === route.search &&
      snapshot.sourceHash === route.hash &&
      snapshot.civ === route.civ
    )
      snapshots.splice(index, 1);
  }
}

export function matchesCivToolReturn(
  snapshot: CivToolSnapshot,
  current: { civ: string; key: string; pathname: string; search: string; hash: string },
  previous: { idx: number | null | undefined; pathname?: string; hash?: string } | undefined,
  history: HistoryState | null,
): boolean {
  const currentIdx = typeof history?.idx === 'number' ? history.idx : null;
  const idxMatches = snapshot.sourceIdx === null ? currentIdx === null : currentIdx === snapshot.sourceIdx && previous?.idx === snapshot.sourceIdx + 1;
  const hashMatches = snapshot.destinationHash ? previous?.hash === snapshot.destinationHash : true;
  return (
    snapshot.civ === current.civ &&
    snapshot.sourceKey === current.key &&
    snapshot.sourcePath === current.pathname &&
    snapshot.sourceSearch === current.search &&
    snapshot.sourceHash === current.hash &&
    idxMatches &&
    previous?.pathname === snapshot.destinationPath &&
    hashMatches
  );
}

const USER_INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export function useCivToolReturn(civ: string) {
  const location = useLocation();
  const navigation = useNavigationType();
  const previous = usePreviousHistoryEntry();
  const current: RouteIdentity = { civ, key: location.key, pathname: location.pathname, search: location.search, hash: location.hash };
  const currentRoute = useRef<RouteIdentity>(current);
  const [notice, setNotice] = useState('');

  const matching =
    navigation === 'POP'
      ? snapshots.find((snapshot) =>
          matchesCivToolReturn(snapshot, current, previous, typeof window === 'undefined' ? null : (window.history.state as HistoryState | null)),
        )
      : undefined;
  const frozenOwner = arrivalOwner && sameRoute(arrivalOwner.route, current) ? arrivalOwner.snapshot : undefined;
  const activeSnapshot = matching ?? frozenOwner;
  const ownsRestore = !!activeSnapshot;

  useLayoutEffect(() => {
    const route: RouteIdentity = { civ, key: location.key, pathname: location.pathname, search: location.search, hash: location.hash };
    const priorRoute = currentRoute.current;
    if (!sameRoute(priorRoute, route)) {
      removeConsumedAt(priorRoute);
      setNotice('');
    }
    currentRoute.current = route;
    if (arrivalOwner && !sameRoute(arrivalOwner.route, route)) {
      removeConsumedAt(arrivalOwner.route);
      arrivalOwner = null;
    }
    if (!matching) return;
    arrivalOwner = { route, snapshot: matching };
    if (consumedSnapshots.has(matching)) return;

    let cancelled = false;
    let settleTimer = 0;
    let settleObserver: ResizeObserver | undefined;
    const stopSettle = () => {
      cancelled = true;
      settleObserver?.disconnect();
      settleObserver = undefined;
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = 0;
      for (const evt of USER_INTERRUPT_EVENTS) window.removeEventListener(evt, stopSettle);
    };

    const applyPositionAndFocus = (initial: boolean) => {
      if (cancelled) return;
      const arrived = currentRoute.current;
      const history = window.history.state as HistoryState | null;
      const currentIdx = typeof history?.idx === 'number' ? history.idx : null;
      if (
        arrived.civ !== matching.civ ||
        arrived.key !== matching.sourceKey ||
        arrived.pathname !== matching.sourcePath ||
        arrived.search !== matching.sourceSearch ||
        arrived.hash !== matching.sourceHash ||
        currentIdx !== matching.sourceIdx
      )
        return;
      window.scrollTo(0, matching.scrollY);
      const target = document.querySelector<HTMLElement>(`[data-testid="${matching.targetTestId}"]`);
      const fallback = matching.targetTestId === 'civ-head-techtree'
        ? document.querySelector<HTMLElement>('#identity h1')
        : matching.targetTestId.startsWith('civ-profile-tool-')
          ? (document.getElementById('civ-profile-title') ?? document.getElementById('civ-more-title'))
          : (document.getElementById('civ-more-title') ?? document.querySelector<HTMLElement>('#more h2'));
      const focusEl = target ?? fallback;
      if (!target && initial && matching.targetTestId !== 'civ-head-techtree') {
        setNotice('原入口已不可用，已返回工具。');
      }
      if (initial || document.activeElement === document.body || document.activeElement === focusEl) {
        focusEl?.focus({ preventScroll: true });
      }
      if (focusEl) {
        const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
        const chapterNav = document.querySelector<HTMLElement>('nav.civ-chapters');
        const chapterBottom = chapterNav ? chapterNav.getBoundingClientRect().bottom : 0;
        const safeTop = Math.max(topbarBottom, chapterBottom) + 12;
        const rect = focusEl.getBoundingClientRect();
        if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
        else if (rect.bottom > window.innerHeight - 12) window.scrollBy(0, rect.bottom - window.innerHeight + 12);
      }
    };

    const frame = requestAnimationFrame(() => {
      applyPositionAndFocus(true);
      consumedSnapshots.add(matching);
      if (cancelled || typeof ResizeObserver === 'undefined') return;
      const readRoot = document.querySelector<HTMLElement>('.civ-read');
      if (!readRoot) return;
      for (const evt of USER_INTERRUPT_EVENTS) window.addEventListener(evt, stopSettle, { passive: true, once: true });
      let lastHeight = readRoot.getBoundingClientRect().height;
      settleObserver = new ResizeObserver(() => {
        if (cancelled) return;
        const nextHeight = readRoot.getBoundingClientRect().height;
        if (Math.abs(nextHeight - lastHeight) < 1) return;
        lastHeight = nextHeight;
        applyPositionAndFocus(false);
      });
      settleObserver.observe(readRoot);
      settleTimer = window.setTimeout(stopSettle, 1200);
    });
    return () => {
      cancelAnimationFrame(frame);
      stopSettle();
    };
  }, [civ, location.hash, location.key, location.pathname, location.search, matching]);

  useEffect(() => {
    const mount = ++hookMount;
    return () => {
      queueMicrotask(() => {
        if (hookMount !== mount) return;
        const route = currentRoute.current;
        removeConsumedAt(route);
        if (arrivalOwner && sameRoute(arrivalOwner.route, route)) arrivalOwner = null;
      });
    };
  }, []);

  const captureClick = useCallback((targetTestId: string, destinationPath: string, destinationHash?: string) => {
    return (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || !isUnmodifiedPrimaryClick(event)) return;
      const history = window.history.state as HistoryState | null;
      const sourceIdx = typeof history?.idx === 'number' ? history.idx : null;
      const source = currentRoute.current;
      const snapshot: CivToolSnapshot = {
        sourceKey: source.key,
        sourcePath: source.pathname,
        sourceSearch: source.search,
        sourceHash: source.hash,
        sourceIdx,
        civ: source.civ,
        targetTestId,
        destinationPath,
        ...(destinationHash ? { destinationHash } : {}),
        scrollY: window.scrollY,
      };
      const existing = snapshots.findIndex((item) => item.sourceKey === snapshot.sourceKey);
      if (existing >= 0) snapshots.splice(existing, 1);
      snapshots.push(snapshot);
      if (snapshots.length > 8) snapshots.shift();
    };
  }, []);

  return { ownsRestore, captureClick, notice };
}
