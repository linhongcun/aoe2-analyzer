import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';

export interface BonusSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number;
  civ: string;
  bonusId: string;
  scrollY: number;
  expectedUrl: string;
  destinationKey: string;
  destinationIdx: number;
}
export interface HistoryState { key?: string; idx?: number }
interface RouteId { civ: string; key: string; pathname: string; search: string; hash: string }

const snapshots: BonusSnapshot[] = [];
const consumed = new WeakSet<BonusSnapshot>();
let arrivalOwner: { route: RouteId; snapshot: BonusSnapshot } | null = null;
let hookMount = 0;

const sameRoute = (a: RouteId, b: RouteId) =>
  a.civ === b.civ && a.key === b.key && a.pathname === b.pathname && a.search === b.search && a.hash === b.hash;
const matchRoute = (s: BonusSnapshot, r: RouteId) =>
  s.civ === r.civ && s.sourceKey === r.key && s.sourcePath === r.pathname && s.sourceSearch === r.search && s.sourceHash === r.hash;

function removeConsumedAt(route: RouteId) {
  for (let i = snapshots.length - 1; i >= 0; i--) {
    if (consumed.has(snapshots[i]!) && matchRoute(snapshots[i]!, route)) snapshots.splice(i, 1);
  }
}

export function isUnmodifiedPrimaryClick(event: Pick<MouseEvent<HTMLElement>, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function committedDestination(expectedUrl: string, sourceKey: string, sourceIdx: number, currentUrl: string, history: HistoryState | null) {
  if (currentUrl !== expectedUrl || typeof history?.idx !== 'number' || history.idx !== sourceIdx + 1 || typeof history.key !== 'string' || history.key === sourceKey) {
    return undefined;
  }
  return { key: history.key, idx: history.idx };
}

export function matchesBonusReturn(
  snapshot: BonusSnapshot,
  current: RouteId,
  previous: { key: string; idx: number | undefined } | undefined,
  history: HistoryState | null,
) {
  return matchRoute(snapshot, current) && snapshot.destinationKey === previous?.key && snapshot.destinationIdx === previous?.idx && history?.idx === snapshot.sourceIdx;
}

export function useCivBonusReturn(civ: string) {
  const loc = useLocation(), nav = useNavigationType(), prev = usePreviousHistoryEntry();
  const current: RouteId = { civ, key: loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
  const routeRef = useRef<RouteId>(current);
  const matching = nav === 'POP'
    ? snapshots.find((s) => matchesBonusReturn(s, current, prev, typeof window === 'undefined' ? null : (window.history.state as HistoryState | null)))
    : undefined;
  const frozen = arrivalOwner && sameRoute(arrivalOwner.route, current) ? arrivalOwner.snapshot : undefined;
  const ownsRestore = Boolean(matching ?? frozen);
  useClaimRouteScroll(ownsRestore, 'civ-bonus-return');
  const { transitionSeq, completeOwnerScroll } = useRouteScrollContext();

  useLayoutEffect(() => {
    const route: RouteId = { civ, key: loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
    if (!sameRoute(routeRef.current, route)) removeConsumedAt(routeRef.current);
    routeRef.current = route;
    if (arrivalOwner && !sameRoute(arrivalOwner.route, route)) { removeConsumedAt(arrivalOwner.route); arrivalOwner = null; }
    if (!matching) return;
    arrivalOwner = { route, snapshot: matching };
    if (consumed.has(matching)) return;
    const frame = requestAnimationFrame(() => {
      if (!matchRoute(matching, routeRef.current) || (window.history.state as HistoryState | null)?.idx !== matching.sourceIdx) return;
      window.scrollTo(0, matching.scrollY);
      const trigger = Array.from(document.querySelectorAll<HTMLElement>('[data-bonus-action]')).find((el) => el.dataset.bonusAction === matching.bonusId);
      (trigger ?? document.getElementById('civ-bonus-title') ?? document.querySelector<HTMLElement>('#bonuses h2'))?.focus({ preventScroll: true });
      consumed.add(matching);
      completeOwnerScroll('civ-bonus-return', transitionSeq);
    });
    return () => cancelAnimationFrame(frame);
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

  const captureLink = useCallback((event: MouseEvent<HTMLElement>, bonusId: string, scrollY: number) => {
    if (!isUnmodifiedPrimaryClick(event)) return;
    const target = event.target instanceof Element ? event.target.closest('a') : null;
    if (!(target instanceof HTMLAnchorElement) || target.hasAttribute('download') || (target.target && target.target !== '_self')) return;
    const expected = new URL(target.href, window.location.href);
    const h = window.history.state as HistoryState | null;
    if (expected.origin !== window.location.origin || !expected.hash.startsWith('#/') || expected.href === window.location.href || typeof h?.idx !== 'number') return;
    const src = routeRef.current, sourceIdx = h.idx, expectedUrl = expected.href;
    return () => {
      const dest = committedDestination(expectedUrl, src.key, sourceIdx, window.location.href, window.history.state as HistoryState | null);
      if (!dest) return;
      const snapshot: BonusSnapshot = {
        sourceKey: src.key, sourcePath: src.pathname, sourceSearch: src.search, sourceHash: src.hash, sourceIdx,
        civ: src.civ, bonusId, scrollY, expectedUrl, destinationKey: dest.key, destinationIdx: dest.idx,
      };
      const idx = snapshots.findIndex((item) => item.sourceKey === snapshot.sourceKey);
      if (idx >= 0) snapshots.splice(idx, 1);
      snapshots.push(snapshot);
      if (snapshots.length > 8) snapshots.shift();
    };
  }, []);

  return { ownsRestore, captureLink };
}
