import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';

interface DashboardCivSnapshot {
  readonly key: string;
  readonly sourcePath: string;
  readonly sourceSearch: string;
  readonly sourceHash: string;
  readonly sourceIdx: number | null;
  readonly destinationPath: string;
  readonly scrollY: number;
}

const civSnapshots: DashboardCivSnapshot[] = [];
const consumedSnapshots = new WeakSet<DashboardCivSnapshot>();

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && element.getBoundingClientRect().height > 0;
}

function visibleRows(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('li, tbody tr')).filter(visible);
}

function topbarBottom(): number {
  return document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
}

function ensureUnobscured(element: HTMLElement): void {
  const safeTop = topbarBottom() + 12;
  const rect = element.getBoundingClientRect();
  if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
  else if (rect.bottom > window.innerHeight - 12) window.scrollBy(0, rect.bottom - window.innerHeight + 12);
}

function parseCurrentHashRoute(): { pathname: string; search: string; hash: string } {
  const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const withSlash = rawHash.startsWith('/') ? rawHash : `/${rawHash}`;
  const innerHashIndex = withSlash.indexOf('#');
  const beforeInnerHash = innerHashIndex >= 0 ? withSlash.slice(0, innerHashIndex) : withSlash;
  const queryIndex = beforeInnerHash.indexOf('?');
  return {
    pathname: beforeInnerHash.slice(0, queryIndex >= 0 ? queryIndex : beforeInnerHash.length) || '/',
    search: queryIndex >= 0 ? beforeInnerHash.slice(queryIndex) : '',
    hash: innerHashIndex >= 0 ? withSlash.slice(innerHashIndex) : '',
  };
}

function unmodifiedPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Captures the dashboard row origin before opening a civilization detail link. */
export function captureDashboardCivNavigation(event: MouseEvent<HTMLAnchorElement>, key: string, destinationPath: string): void {
  if (!unmodifiedPrimaryClick(event)) return;
  const route = parseCurrentHashRoute();
  const nativeIdx = window.history.state && typeof window.history.state.idx === 'number' ? window.history.state.idx : null;
  const snapshot: DashboardCivSnapshot = {
    key,
    sourcePath: route.pathname,
    sourceSearch: route.search,
    sourceHash: route.hash,
    sourceIdx: nativeIdx,
    destinationPath,
    scrollY: window.scrollY,
  };
  const existing = civSnapshots.findIndex((item) => item.key === key && item.sourcePath === snapshot.sourcePath && item.sourceSearch === snapshot.sourceSearch);
  if (existing >= 0) civSnapshots.splice(existing, 1);
  civSnapshots.push(snapshot);
  if (civSnapshots.length > 8) civSnapshots.shift();
}

/** Restores scroll and focus to the originating dashboard civilization link after browser Back. */
export function useDashboardCivReturn(activeViewKey: string): void {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previous = usePreviousHistoryEntry();

  useLayoutEffect(() => {
    if (navigationType !== 'POP' || location.pathname !== '/dashboard' || !previous?.pathname?.startsWith('/civ/')) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const nativeIdx = window.history.state && typeof window.history.state.idx === 'number' ? window.history.state.idx : null;
    const snapshot = [...civSnapshots].reverse().find((item) => {
      if (consumedSnapshots.has(item)) return false;
      if (item.sourcePath !== location.pathname || item.sourceSearch !== location.search || item.sourceHash !== location.hash) return false;
      if (item.sourceIdx !== null && nativeIdx !== null && item.sourceIdx !== nativeIdx) return false;
      return item.destinationPath === previous.pathname;
    });
    if (!snapshot) return;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, snapshot.scrollY);
      const candidates = Array.from(document.querySelectorAll<HTMLElement>(`[data-dash-civ-key="${CSS.escape(snapshot.key)}"]`)).filter(visible);
      const target = candidates[0] ?? document.getElementById(`dash-tab-${activeViewKey}`);
      target?.focus({ preventScroll: true });
      if (target) ensureUnobscured(target);
      consumedSnapshots.add(snapshot);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeViewKey, location.hash, location.key, location.pathname, location.search, navigationType, previous]);
}

export interface DashboardExpandFocusArgs {
  readonly resolveContainer: () => HTMLElement | null;
  readonly expanded: boolean;
  readonly viaKeyboard: boolean;
}

/** Keeps keyboard users oriented when a long dashboard ranking expands or collapses. */
export function useDashboardExpandFocus() {
  return useCallback(({ resolveContainer, expanded, viaKeyboard }: DashboardExpandFocusArgs) => {
    if (!viaKeyboard) return;
    const button = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const beforeContainer = resolveContainer();
    const beforeCount = beforeContainer ? visibleRows(beforeContainer).length : 0;
    const containerWasMissing = !beforeContainer;
    const expanding = !expanded;
    window.requestAnimationFrame(() => {
      if (!button?.isConnected) return;
      if (!expanding) {
        const rect = button.getBoundingClientRect();
        if (rect.bottom < topbarBottom() || rect.top > window.innerHeight) button.scrollIntoView({ block: 'nearest' });
        button.focus({ preventScroll: true });
        return;
      }
      const rect = button.getBoundingClientRect();
      const pushedOut = rect.bottom > window.innerHeight || rect.top < topbarBottom();
      if (!pushedOut && !containerWasMissing) return;
      const container = resolveContainer();
      const rows = container ? visibleRows(container) : [];
      if (!rows.length) return;
      const row = rows[Math.min(beforeCount, rows.length - 1)]!;
      const link = Array.from(row.querySelectorAll<HTMLElement>('a.dash-civ-link')).find(visible);
      const focusTarget = link ?? row;
      if (!link) {
        row.setAttribute('tabindex', '-1');
        row.addEventListener('blur', () => row.removeAttribute('tabindex'), { once: true });
      }
      focusTarget.focus({ preventScroll: true });
      ensureUnobscured(focusTarget);
    });
  }, []);
}

/** Returns a retry marker that restores focus to the section heading after a successful reload. */
export function useDashboardRetryFocus(targetId: string, ready: boolean) {
  const retryPending = useRef(false);
  useEffect(() => {
    if (!retryPending.current || !ready) return;
    retryPending.current = false;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      document.getElementById(targetId)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, targetId]);
  return useCallback(() => {
    retryPending.current = true;
  }, []);
}
