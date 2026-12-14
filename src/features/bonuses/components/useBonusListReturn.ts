import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';

export interface BonusListReturnSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceIdx: number | null;
  q: string;
  cat: string;
  lv: string;
  targetKind: 'bonus' | 'civ';
  targetCiv: string;
  targetIdx: string;
  destinationPath: string;
  scrollY: number;
  rowTop: number;
  viewportWidth: number;
}

interface HistoryState {
  key?: string;
  idx?: number;
}

interface RouteIdentity {
  key: string;
  pathname: string;
  search: string;
}

const snapshots: BonusListReturnSnapshot[] = [];
const consumedSnapshots = new WeakSet<BonusListReturnSnapshot>();
const appliedIncomingKeys: string[] = [];
const USER_INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export function hasAppliedBonusIncomingKey(key: string): boolean {
  return appliedIncomingKeys.includes(key);
}

export function markAppliedBonusIncomingKey(key: string): void {
  if (appliedIncomingKeys.includes(key)) return;
  appliedIncomingKeys.push(key);
  if (appliedIncomingKeys.length > 32) appliedIncomingKeys.shift();
}

export function currentBonusHistoryEntryKey(locationKey: string): string | null {
  if (locationKey !== 'default') return locationKey;
  return readReturnHistoryEntry().key;
}

export function matchesBonusListReturn(
  snapshot: BonusListReturnSnapshot,
  current: RouteIdentity,
  previous: { idx?: number | null; pathname?: string } | undefined,
  history: HistoryState | null,
): boolean {
  const currentIdx = typeof history?.idx === 'number' ? history.idx : null;
  const idxMatches = snapshot.sourceIdx === null ? currentIdx === null : currentIdx === snapshot.sourceIdx && previous?.idx === snapshot.sourceIdx + 1;
  return (
    snapshot.sourceKey === current.key &&
    snapshot.sourcePath === current.pathname &&
    snapshot.sourceSearch === current.search &&
    idxMatches &&
    previous?.pathname === snapshot.destinationPath
  );
}

function measureStickyTop(root: HTMLElement | null): number {
  const headerBottom = document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  if (!root) return headerBottom;
  const narrow = window.matchMedia('(max-width: 720px)').matches;
  const stickyEl = root.querySelector<HTMLElement>(narrow ? '.bon-filter-main' : '.bon-filter');
  const stickyBottom = stickyEl ? stickyEl.getBoundingClientRect().bottom : 0;
  return Math.max(headerBottom, stickyBottom);
}

export function useBonusListReturn(args: {
  q: string;
  cat: string;
  lv: string;
  applyFilters: (next: { q: string; cat: string; lv: string }) => void;
  rootRef: { current: HTMLElement | null };
}) {
  const { q, cat, lv, applyFilters, rootRef } = args;
  const location = useLocation();
  const navigation = useNavigationType();
  const previous = usePreviousHistoryEntry();
  const entryKey = currentBonusHistoryEntryKey(location.key) ?? location.key;
  const current: RouteIdentity = { key: entryKey, pathname: location.pathname, search: location.search };
  const currentRoute = useRef<RouteIdentity>(current);
  const filtersRef = useRef({ q, cat, lv });
  const [returnNotice, setReturnNotice] = useState('');

  const matching =
    navigation === 'POP'
      ? snapshots.find((snapshot) =>
          matchesBonusListReturn(snapshot, current, previous, typeof window === 'undefined' ? null : (window.history.state as HistoryState | null)),
        )
      : undefined;

  const [restoredFilterFor, setRestoredFilterFor] = useState<BonusListReturnSnapshot | null>(null);
  if (matching && !consumedSnapshots.has(matching) && restoredFilterFor !== matching) {
    setRestoredFilterFor(matching);
    if (q !== matching.q || cat !== matching.cat || lv !== matching.lv) {
      applyFilters({ q: matching.q, cat: matching.cat, lv: matching.lv });
    }
  }

  useLayoutEffect(() => {
    filtersRef.current = { q, cat, lv };
  }, [q, cat, lv]);

  useLayoutEffect(() => {
    const resolvedKey = currentBonusHistoryEntryKey(location.key) ?? location.key;
    const route: RouteIdentity = { key: resolvedKey, pathname: location.pathname, search: location.search };
    if (currentRoute.current.key !== route.key || currentRoute.current.search !== route.search) {
      setReturnNotice('');
    }
    currentRoute.current = route;
    if (!matching || consumedSnapshots.has(matching)) return;

    let cancelled = false;
    let raf2 = 0;
    const stop = () => {
      cancelled = true;
      for (const evt of USER_INTERRUPT_EVENTS) window.removeEventListener(evt, stop);
    };
    for (const evt of USER_INTERRUPT_EVENTS) window.addEventListener(evt, stop, { passive: true, once: true });

    const selector =
      matching.targetKind === 'bonus'
        ? `[data-bonus-key="${CSS.escape(`${matching.targetCiv}:${matching.targetIdx}`)}"]`
        : `[data-civ-head="${CSS.escape(matching.targetCiv)}"]`;

    const positionAndFocus = (initial: boolean) => {
      if (cancelled) return;
      const target = rootRef.current?.querySelector<HTMLElement>(selector) ?? null;
      if (!target) {
        if (initial) {
          setReturnNotice('原条目已不在结果中，已返回当前结果。');
          const fallback = document.getElementById('bcnt') ?? document.getElementById('bq');
          fallback?.focus({ preventScroll: true });
        }
        return;
      }

      if (initial) window.scrollTo({ top: matching.scrollY, behavior: 'auto' });
      const rect = target.getBoundingClientRect();
      const safeTop = measureStickyTop(rootRef.current) + 8;
      const safeBottom = window.innerHeight - 8;
      const sameWidth = Math.abs(window.innerWidth - matching.viewportWidth) <= 1;

      if (sameWidth && matching.rowTop >= safeTop - 4 && matching.rowTop + Math.min(rect.height, 44) <= safeBottom) {
        const delta = rect.top - matching.rowTop;
        if (Math.abs(delta) > 1) window.scrollBy(0, delta);
      } else if (rect.top < safeTop) {
        window.scrollBy(0, rect.top - safeTop);
      } else if (rect.bottom > safeBottom) {
        window.scrollBy(0, rect.bottom - safeBottom);
      }

      if (initial || document.activeElement === document.body || document.activeElement === target) {
        target.focus({ preventScroll: true });
      }
    };

    const raf1 = requestAnimationFrame(() => {
      positionAndFocus(true);
      consumedSnapshots.add(matching);
      raf2 = requestAnimationFrame(() => {
        positionAndFocus(false);
        stop();
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      stop();
    };
  }, [location.key, location.pathname, location.search, matching, q, cat, lv, rootRef]);

  const captureRowClick = useCallback(
    (target: { kind: 'bonus' | 'civ'; civ: string; idx: string; destinationPath: string }) => {
      return (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const source = currentRoute.current;
        const stampedKey = source.key === 'default' ? (readReturnHistoryEntry().key ?? markReturnHistoryEntry().key) : source.key;
        const history = window.history.state as HistoryState | null;
        const sourceIdx = typeof history?.idx === 'number' ? history.idx : null;
        const latest = filtersRef.current;
        const urlQ = new URLSearchParams(source.search).get('q');
        if (urlQ !== null) markAppliedBonusIncomingKey(`${stampedKey}:${urlQ}`);
        const snapshot: BonusListReturnSnapshot = {
          sourceKey: stampedKey,
          sourcePath: source.pathname,
          sourceSearch: source.search,
          sourceIdx,
          q: latest.q,
          cat: latest.cat,
          lv: latest.lv,
          targetKind: target.kind,
          targetCiv: target.civ,
          targetIdx: target.idx,
          destinationPath: target.destinationPath,
          scrollY: window.scrollY,
          rowTop: event.currentTarget.getBoundingClientRect().top,
          viewportWidth: window.innerWidth,
        };
        const existing = snapshots.findIndex((item) => item.sourceKey === snapshot.sourceKey);
        if (existing >= 0) snapshots.splice(existing, 1);
        snapshots.push(snapshot);
        if (snapshots.length > 12) snapshots.shift();
      };
    },
    [],
  );

  const clearReturnNotice = () => setReturnNotice('');

  return {
    ownsRestore: Boolean(matching && !consumedSnapshots.has(matching)),
    captureRowClick,
    returnNotice,
    clearReturnNotice,
  };
}
