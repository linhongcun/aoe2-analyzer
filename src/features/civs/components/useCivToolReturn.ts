import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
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

interface RouteId { civ: string; key: string; pathname: string; search: string; hash: string }

const snapshots: CivToolSnapshot[] = [];
const consumed = new WeakSet<CivToolSnapshot>();
let arrivalOwner: { route: RouteId; snapshot: CivToolSnapshot } | null = null;
let hookMount = 0;

const sameRoute = (a: RouteId, b: RouteId) =>
  a.civ === b.civ && a.key === b.key && a.pathname === b.pathname && a.search === b.search && a.hash === b.hash;

const matchSnapshotRoute = (s: CivToolSnapshot, r: RouteId) =>
  s.civ === r.civ && s.sourceKey === r.key && s.sourcePath === r.pathname && s.sourceSearch === r.search && s.sourceHash === r.hash;

function removeConsumedAt(route: RouteId) {
  for (let i = snapshots.length - 1; i >= 0; i--) {
    if (consumed.has(snapshots[i]!) && matchSnapshotRoute(snapshots[i]!, route)) snapshots.splice(i, 1);
  }
}

export function matchesCivToolReturn(
  snapshot: CivToolSnapshot,
  current: RouteId,
  previous: { idx: number | null | undefined; pathname?: string; hash?: string } | undefined,
  history: HistoryState | null,
): boolean {
  const curIdx = typeof history?.idx === 'number' ? history.idx : null;
  const idxOk = snapshot.sourceIdx === null ? curIdx === null : curIdx === snapshot.sourceIdx && previous?.idx === snapshot.sourceIdx + 1;
  return matchSnapshotRoute(snapshot, current) && idxOk && previous?.pathname === snapshot.destinationPath && (!snapshot.destinationHash || previous?.hash === snapshot.destinationHash);
}

const INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export function useCivToolReturn(civ: string) {
  const loc = useLocation(), nav = useNavigationType(), prev = usePreviousHistoryEntry();
  const current: RouteId = { civ, key: loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
  const routeRef = useRef<RouteId>(current);
  const [notice, setNotice] = useState('');

  const matching = nav === 'POP'
    ? snapshots.find((s) => matchesCivToolReturn(s, current, prev, typeof window === 'undefined' ? null : (window.history.state as HistoryState | null)))
    : undefined;
  const frozen = arrivalOwner && sameRoute(arrivalOwner.route, current) ? arrivalOwner.snapshot : undefined;
  const ownsRestore = Boolean(matching ?? frozen);
  useClaimRouteScroll(ownsRestore, 'civ-tool-return');
  const { transitionSeq, completeOwnerScroll } = useRouteScrollContext();

  useLayoutEffect(() => {
    const route: RouteId = { civ, key: loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
    if (!sameRoute(routeRef.current, route)) { removeConsumedAt(routeRef.current); setNotice(''); }
    routeRef.current = route;
    if (arrivalOwner && !sameRoute(arrivalOwner.route, route)) { removeConsumedAt(arrivalOwner.route); arrivalOwner = null; }
    if (!matching) return;
    arrivalOwner = { route, snapshot: matching };
    if (consumed.has(matching)) return;

    let cancelled = false, timer = 0, ro: ResizeObserver | undefined;
    const stop = () => {
      if (cancelled) return;
      cancelled = true;
      ro?.disconnect(); ro = undefined;
      if (timer) window.clearTimeout(timer); timer = 0;
      for (const evt of INTERRUPT_EVENTS) window.removeEventListener(evt, stop);
      completeOwnerScroll('civ-tool-return', transitionSeq);
    };
    const apply = (initial: boolean) => {
      if (cancelled) return;
      const curIdx = typeof (window.history.state as HistoryState | null)?.idx === 'number' ? (window.history.state as HistoryState).idx : null;
      if (!matchSnapshotRoute(matching, routeRef.current) || curIdx !== matching.sourceIdx) return;
      window.scrollTo(0, matching.scrollY);
      const target = document.querySelector<HTMLElement>(`[data-testid="${matching.targetTestId}"]`);
      const fallback = matching.targetTestId === 'civ-head-techtree'
        ? document.querySelector<HTMLElement>('#identity h1')
        : document.getElementById('civ-profile-title');
      const focusEl = target ?? fallback;
      if (!target && initial && matching.targetTestId !== 'civ-head-techtree') setNotice('原入口已不可用，已返回工具。');
      if (initial || document.activeElement === document.body || document.activeElement === focusEl) focusEl?.focus({ preventScroll: true });
      if (focusEl) {
        const safeTop = Math.max(document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0, document.querySelector<HTMLElement>('nav.civ-chapters')?.getBoundingClientRect().bottom ?? 0) + 12;
        const rect = focusEl.getBoundingClientRect();
        if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
        else if (rect.bottom > window.innerHeight - 12) window.scrollBy(0, rect.bottom - window.innerHeight + 12);
      }
    };
    const frame = requestAnimationFrame(() => {
      apply(true);
      consumed.add(matching);
      const readRoot = !cancelled && typeof ResizeObserver !== 'undefined' ? document.querySelector<HTMLElement>('.civ-read') : null;
      if (!readRoot) return;
      for (const evt of INTERRUPT_EVENTS) window.addEventListener(evt, stop, { passive: true, once: true });
      let lastH = readRoot.getBoundingClientRect().height;
      ro = new ResizeObserver(() => {
        if (cancelled) return;
        const h = readRoot.getBoundingClientRect().height;
        if (Math.abs(h - lastH) >= 1) { lastH = h; apply(false); }
      });
      ro.observe(readRoot);
      timer = window.setTimeout(stop, 1200);
    });
    return () => { cancelAnimationFrame(frame); stop(); };
  }, [civ, completeOwnerScroll, loc.hash, loc.key, loc.pathname, loc.search, matching, transitionSeq]);

  useEffect(() => {
    const mount = ++hookMount;
    return () => {
      queueMicrotask(() => {
        if (hookMount !== mount) return;
        removeConsumedAt(routeRef.current);
        if (arrivalOwner && sameRoute(arrivalOwner.route, routeRef.current)) arrivalOwner = null;
      });
    };
  }, []);

  const captureClick = useCallback((targetTestId: string, destinationPath: string, destinationHash?: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || !isUnmodifiedPrimaryClick(event)) return;
    const h = window.history.state as HistoryState | null;
    const src = routeRef.current;
    const snapshot: CivToolSnapshot = {
      sourceKey: src.key, sourcePath: src.pathname, sourceSearch: src.search, sourceHash: src.hash,
      sourceIdx: typeof h?.idx === 'number' ? h.idx : null, civ: src.civ, targetTestId, destinationPath,
      ...(destinationHash ? { destinationHash } : {}), scrollY: window.scrollY,
    };
    const idx = snapshots.findIndex((item) => item.sourceKey === snapshot.sourceKey);
    if (idx >= 0) snapshots.splice(idx, 1);
    snapshots.push(snapshot);
    if (snapshots.length > 8) snapshots.shift();
  }, []);

  return { ownsRestore, captureClick, notice };
}
