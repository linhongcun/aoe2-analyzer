import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { dashboardPageKey, isDashboardPathname } from '../../../domain/dashboardUrl';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';

const visible = (el: HTMLElement) => el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0;
const topbarBottom = () => document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
const rankScope = (el: HTMLElement) => el.closest<HTMLElement>('[data-dash-rank-scope]') ?? el;
const visibleRows = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLElement>('li[data-en], tbody tr[data-en], [data-dash-row], li.ceil-dom-row, li.ceil-range-row, li.ceil-early-card')).filter(
    (r) => visible(r) && !r.classList.contains('dash-evidence-row') && !r.classList.contains('econ-baseline-row'),
  );

function rankContextHeight(el: HTMLElement): number {
  if (el.closest('[data-dash-rank-bar]')) return 0;
  const bar = el.closest<HTMLElement>('[data-dash-rank-scope][data-rank-expanded="true"]')?.querySelector<HTMLElement>('[data-dash-rank-bar]');
  return bar && visible(bar) ? bar.getBoundingClientRect().height : 0;
}

function stickyTableHeadHeight(el: HTMLElement): number {
  if (el.closest('thead')) return 0;
  const cell = el.closest<HTMLElement>('[data-dash-sticky-table]')?.querySelector<HTMLElement>('thead th');
  return cell && window.getComputedStyle(cell).position === 'sticky' ? (cell.closest('thead')?.getBoundingClientRect().height ?? 0) : 0;
}

function withinActiveStickyLayer(el: HTMLElement): boolean {
  if (el.closest('[data-dash-rank-bar]')) return true;
  const th = el.closest('th');
  return Boolean(th?.closest('[data-dash-sticky-table]') && window.getComputedStyle(th).position === 'sticky');
}

let focusIntentSerial = 0;
const nextIntent = () => ++focusIntentSerial;
const isCurrentIntent = (token: number) => token === focusIntentSerial;

export function ensureDashboardElementUnobscured(el: HTMLElement): void {
  const safeTop = topbarBottom() + (withinActiveStickyLayer(el) ? 0 : 12) + rankContextHeight(el) + stickyTableHeadHeight(el);
  const rect = el.getBoundingClientRect();
  if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
  else if (rect.bottom > window.innerHeight - 12) window.scrollBy(0, rect.bottom - window.innerHeight + 12);
}

function findVisibleHeading(root: HTMLElement | null, selectors: readonly string[]): HTMLElement | null {
  if (!root) return null;
  for (const selector of selectors) {
    const match = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(visible);
    if (match) return match;
  }
  return null;
}

function resolveRankOriginHeading(scope: HTMLElement): HTMLElement | null {
  const explicitId = scope.getAttribute('data-dash-rank-origin-title');
  if (explicitId) {
    const explicit = document.getElementById(explicitId);
    if (explicit && visible(explicit)) return explicit;
  }
  return (
    findVisibleHeading(scope, ['[data-dash-collapsed-title]', '[data-dash-rank-origin-title]', 'h2', 'h3']) ??
    findVisibleHeading(scope.closest<HTMLElement>('section'), ['header h2', 'h2', 'h3'])
  );
}

function focusHeadingTarget(el: HTMLElement | null): void {
  if (!el) return;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
  ensureDashboardElementUnobscured(el);
}

function cloneEntryValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneEntryValue(item)) as T;
  if (value && typeof value === 'object' && !(value instanceof Date) && !(value instanceof RegExp)) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, cloneEntryValue(v)])) as T;
  }
  return value;
}

const entryStates = new Map<string, Map<string, unknown>>();
let lastEntryKey: string | null = null;

function entryBucket(locationKey: string, navType: string, inherit: boolean, resetKeys: readonly string[]): Map<string, unknown> {
  if (locationKey !== lastEntryKey) {
    const prevKey = lastEntryKey;
    if ((navType === 'PUSH' || navType === 'REPLACE') && inherit && prevKey && entryStates.has(prevKey) && !entryStates.has(locationKey)) {
      const skipped = new Set(resetKeys);
      const inherited = new Map<string, unknown>();
      for (const [k, v] of entryStates.get(prevKey)!) if (!skipped.has(k)) inherited.set(k, cloneEntryValue(v));
      entryStates.set(locationKey, inherited);
    }
    lastEntryKey = locationKey;
  }
  let bucket = entryStates.get(locationKey);
  if (!bucket) {
    bucket = new Map();
    entryStates.set(locationKey, bucket);
  }
  if (entryStates.size > 80) {
    for (const k of entryStates.keys()) {
      if (k === locationKey) continue;
      entryStates.delete(k);
      if (entryStates.size <= 80) break;
    }
  }
  return bucket;
}

/** Stores transient dashboard UI state by the exact history entry key. */
export function useDashboardEntryState<T>(key: string, initialValue: T): readonly [T, (next: T | ((cur: T) => T)) => void, () => void] {
  const location = useLocation();
  const navType = useNavigationType();
  const st = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const resetKeys = Array.isArray(st?.dashboardResetEntryKeys) ? st.dashboardResetEntryKeys.filter((k): k is string => typeof k === 'string') : [];
  const bucket = entryBucket(location.key, navType, st?.dashboardStateMutation === true, resetKeys);
  const [, bump] = useReducer((v: number) => v + 1, 0);
  const value = bucket.has(key) ? (bucket.get(key) as T) : initialValue;
  const setValue = (next: T | ((cur: T) => T)) => {
    const cur = bucket.has(key) ? (bucket.get(key) as T) : initialValue;
    bucket.set(key, typeof next === 'function' ? (next as (cur: T) => T)(cur) : next);
    bump();
  };
  return [value, setValue, () => { bucket.delete(key); bump(); }] as const;
}

interface ReturnSnapshot { readonly key: string; readonly sectionId: string; readonly href: string; readonly scrollY: number; }
const returnSnapshots = new Map<string, ReturnSnapshot>();

export function hasDashboardReturnSnapshot(entryId: string): boolean {
  return returnSnapshots.has(entryId);
}

function routeFromHref(rawHref: string): string | null {
  const idx = rawHref.indexOf('#');
  const route = idx >= 0 ? rawHref.slice(idx + 1) : rawHref;
  return route.startsWith('/') ? route : null;
}

const sectionIdOf = (a: HTMLAnchorElement) =>
  a.closest<HTMLElement>('section[id]')?.id ?? a.closest<HTMLElement>('[data-dashboard-section]')?.getAttribute('data-dashboard-section') ?? 'dashboard';
const normText = (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

export function dashboardReturnKeyForAnchor(anchor: HTMLAnchorElement): string {
  const explicit = anchor.getAttribute('data-dash-return-key') ?? anchor.getAttribute('data-dash-civ-key');
  if (explicit) return explicit;
  const sectionId = sectionIdOf(anchor);
  const href = routeFromHref(anchor.getAttribute('href') ?? '') ?? '';
  const scoped = anchor.closest<HTMLElement>('[data-dash-return-scope]')?.getAttribute('data-dash-return-scope');
  if (scoped) return `${sectionId}|${scoped}|${normText(anchor)}|${href}`;
  const ctx = anchor.closest<HTMLElement>('[data-en], [data-team-civ], [data-breakpoint-id], [data-mechanism-id], tr, li, article');
  return `${sectionId}|${ctx ? normText(ctx).slice(0, 240) : normText(anchor)}|${normText(anchor)}|${href}`;
}

const primaryClick = (e: MouseEvent<HTMLElement>) => !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

export function useDashboardReturnCapture() {
  const { pathname } = useLocation();
  const { currentEntryId, reserveOwner } = useRouteScrollContext();
  return useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!primaryClick(event) || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.target === '_blank') return;
      const href = routeFromHref(anchor.getAttribute('href') ?? '');
      if (!href) return;
      const destPath = (href.split(/[?#]/)[0] ?? '').replace(/\/+$/, '') || '/';
      const curPath = pathname.replace(/\/+$/, '') || '/';
      if (destPath === curPath) return;
      returnSnapshots.set(currentEntryId, { key: dashboardReturnKeyForAnchor(anchor), sectionId: sectionIdOf(anchor), href, scrollY: window.scrollY });
      reserveOwner({
        ownerId: 'dashboard-return',
        mode: 'return-pop',
        sourceEntryId: currentEntryId,
        sourcePageKey: dashboardPageKey(pathname),
      });
      if (returnSnapshots.size > 60) {
        const first = returnSnapshots.keys().next().value;
        if (first) returnSnapshots.delete(first);
      }
    },
    [currentEntryId, pathname, reserveOwner],
  );
}

function findReturnTarget(snap: ReturnSnapshot): HTMLElement | null {
  const esc = CSS.escape(snap.key);
  const direct = Array.from(document.querySelectorAll<HTMLElement>(`#dashboard [data-dash-return-key="${esc}"], #dashboard [data-dash-civ-key="${esc}"]`)).find(visible);
  return direct ?? Array.from(document.querySelectorAll<HTMLAnchorElement>('#dashboard a[href]')).find((a) => visible(a) && dashboardReturnKeyForAnchor(a) === snap.key) ?? null;
}

function bindUserCancel(cancel: () => void): () => void {
  const opts = { capture: true, passive: true } as const;
  window.addEventListener('keydown', cancel, true);
  window.addEventListener('wheel', cancel, opts);
  window.addEventListener('touchstart', cancel, opts);
  window.addEventListener('pointerdown', cancel, opts);
  return () => {
    window.removeEventListener('keydown', cancel, true);
    window.removeEventListener('wheel', cancel, true);
    window.removeEventListener('touchstart', cancel, true);
    window.removeEventListener('pointerdown', cancel, true);
  };
}

export function useDashboardReturnRestore(activeSlug: string): string | null {
  const location = useLocation();
  const { transitionSeq, currentEntryId, isTrueHistoryPop, isTransitionCancelled, subscribeTransitionCancel, completeOwnerScroll } = useRouteScrollContext();
  const [notice, setNotice] = useState<{ key: string; message: string } | null>(null);
  const onBoard = isDashboardPathname(location.pathname);
  const hasPendingSnap = isTrueHistoryPop && onBoard && returnSnapshots.has(currentEntryId);
  useClaimRouteScroll(hasPendingSnap, 'dashboard-return');

  useLayoutEffect(() => {
    if (!isTrueHistoryPop || !onBoard) return;
    const snap = returnSnapshots.get(currentEntryId);
    if (!snap) return;
    if (isTransitionCancelled(transitionSeq)) {
      completeOwnerScroll('dashboard-return', transitionSeq);
      return;
    }
    let stopped = false;
    let timer = 0;
    let frame = 0;
    const startedAt = Date.now();
    const finish = () => {
      if (stopped) return;
      stopped = true;
      if (timer) window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      unbind();
      unsubscribeCancel();
      completeOwnerScroll('dashboard-return', transitionSeq);
    };
    const unbind = bindUserCancel(finish);
    const unsubscribeCancel = subscribeTransitionCancel(transitionSeq, finish);
    const attempt = () => {
      if (stopped || isTransitionCancelled(transitionSeq)) { finish(); return; }
      const target = findReturnTarget(snap);
      if (target) {
        window.scrollTo(0, snap.scrollY);
        target.focus({ preventScroll: true });
        ensureDashboardElementUnobscured(target);
        if (Math.abs(window.scrollY - snap.scrollY) <= 1) return finish();
        const end = Date.now() + 500;
        const settle = () => {
          if (stopped || isTransitionCancelled(transitionSeq) || !target.isConnected || document.activeElement !== target || Date.now() >= end) return finish();
          window.scrollTo(0, snap.scrollY);
          ensureDashboardElementUnobscured(target);
          if (Math.abs(window.scrollY - snap.scrollY) <= 1) return finish();
          frame = window.requestAnimationFrame(settle);
        };
        frame = window.requestAnimationFrame(settle);
        return;
      }
      const loading = Boolean(document.querySelector('#dashboard .dash-skeleton[aria-busy="true"], #dashboard .econ-loading[aria-busy="true"]'));
      if ((!loading && Date.now() - startedAt >= 500) || Date.now() - startedAt >= 6000) {
        finish();
        const fallback = document.getElementById(snap.sectionId)?.querySelector<HTMLElement>('h1, h2, h3, [tabindex="-1"]') ?? document.getElementById('dashboard-title');
        if (fallback) {
          focusHeadingTarget(fallback);
          setNotice({ key: currentEntryId, message: '原条目已不在当前结果中，已回到本区标题。' });
        }
        return;
      }
      timer = window.setTimeout(attempt, 100);
    };
    frame = window.requestAnimationFrame(attempt);
    return finish;
  }, [activeSlug, completeOwnerScroll, currentEntryId, isTransitionCancelled, isTrueHistoryPop, onBoard, subscribeTransitionCancel, transitionSeq]);

  return notice?.key === currentEntryId ? notice.message : null;
}

export function captureDashboardCivNavigation(event: MouseEvent<HTMLAnchorElement>, _key: string, _dest: string): void {
  void _key;
  void _dest;
  primaryClick(event);
}

export interface DashboardExpandFocusArgs {
  readonly resolveContainer: () => HTMLElement | null;
  readonly expanded: boolean;
  readonly viaKeyboard: boolean;
  readonly focusMode?: 'row' | 'title';
}

const rowIdentity = (row: HTMLElement) => row.getAttribute('data-dash-return-scope') ?? row.getAttribute('data-en') ?? row.getAttribute('data-team-civ');

function scheduleLayoutAlign(token: number, run: () => { scope: HTMLElement; expectedTop: number } | null): void {
  let stopped = false;
  let f1 = 0;
  let f2 = 0;
  const cleanup = () => {
    if (f1) window.cancelAnimationFrame(f1);
    if (f2) window.cancelAnimationFrame(f2);
    unbind();
  };
  const unbind = bindUserCancel(() => { stopped = true; cleanup(); });
  f1 = window.requestAnimationFrame(() => {
    f1 = 0;
    if (stopped || !isCurrentIntent(token)) return cleanup();
    const follow = run();
    if (!follow) return cleanup();
    const settledY = window.scrollY;
    f2 = window.requestAnimationFrame(() => {
      f2 = 0;
      if (!stopped && isCurrentIntent(token) && follow.scope.isConnected && Math.abs(window.scrollY - settledY) <= 1) {
        const delta = follow.scope.getBoundingClientRect().top - follow.expectedTop;
        if (Math.abs(delta) > 1) window.scrollBy(0, delta);
      }
      cleanup();
    });
  });
}

export function useDashboardExpandFocus() {
  return useCallback(({ resolveContainer, expanded, viaKeyboard, focusMode = 'row' }: DashboardExpandFocusArgs) => {
    const button = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const before = resolveContainer();
    const beforeRows = before ? visibleRows(before) : [];
    const beforeKeys = new Set(beforeRows.map(rowIdentity).filter((k): k is string => Boolean(k)));
    const beforeScope = before ? rankScope(before) : null;
    const beforeTop = beforeScope?.getBoundingClientRect().top ?? 0;
    const topHidden = beforeScope ? beforeTop < topbarBottom() + 12 : false;
    scheduleLayoutAlign(nextIntent(), () => {
      const container = resolveContainer();
      const scope = container ? rankScope(container) : null;
      if (expanded) {
        const expectedTop = scope ? (topHidden ? topbarBottom() + 12 : beforeTop) : null;
        if (scope && expectedTop !== null) window.scrollBy(0, scope.getBoundingClientRect().top - expectedTop);
        if (viaKeyboard && button?.isConnected) {
          button.focus({ preventScroll: true });
          if (!scope) ensureDashboardElementUnobscured(button);
        }
        return scope && expectedTop !== null ? { scope, expectedTop } : null;
      }
      if (focusMode === 'title') {
        if (!scope) return null;
        const expectedTop = topbarBottom() + 12;
        window.scrollBy(0, scope.getBoundingClientRect().top - expectedTop);
        focusHeadingTarget(findVisibleHeading(scope, ['[data-dash-rank-title]', '[data-dash-collapsed-title]', 'h2', 'h3']));
        return { scope, expectedTop };
      }
      if (!viaKeyboard && scope) {
        const expectedTop = topbarBottom() + 12;
        const rect = scope.getBoundingClientRect();
        if (topHidden || rect.top < expectedTop || rect.top > window.innerHeight - 200) {
          window.scrollBy(0, rect.top - expectedTop);
          return { scope, expectedTop };
        }
      }
      if (viaKeyboard && button?.isConnected) {
        const rows = container ? visibleRows(container) : [];
        const row = rows.find((c) => { const k = rowIdentity(c); return Boolean(k) && !beforeKeys.has(k!); }) ?? rows[Math.min(beforeRows.length, rows.length - 1)];
        if (row) {
          const link = Array.from(row.querySelectorAll<HTMLElement>('a.dash-civ-link, a.econ-civ-chip, a.ceil-civ-detail')).find(visible);
          const target = link ?? row;
          if (!link) {
            row.setAttribute('tabindex', '-1');
            row.addEventListener('blur', () => row.removeAttribute('tabindex'), { once: true });
          }
          target.focus({ preventScroll: true });
          ensureDashboardElementUnobscured(target);
        } else {
          button.focus({ preventScroll: true });
          ensureDashboardElementUnobscured(button);
        }
      }
      return null;
    });
  }, []);
}

export function focusDashboardSortHeader(sectionId: string): void {
  const token = nextIntent();
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      if (!isCurrentIntent(token)) return;
      const section = document.getElementById(sectionId);
      if (!section) return;
      window.scrollBy(0, section.getBoundingClientRect().top - (topbarBottom() + 12));
      focusHeadingTarget(section.querySelector<HTMLElement>('thead th[aria-sort]'));
    }, 30);
  });
}

export function useDashboardRankCollapse() {
  return useCallback((resolveScope: () => HTMLElement | null) => {
    const scope = resolveScope();
    if (!scope) return;
    const explicitId = scope.getAttribute('data-dash-rank-origin-title');
    const explicit = explicitId ? document.getElementById(explicitId) : null;
    const anchor = explicit && visible(explicit) ? explicit : scope;
    const beforeTop = anchor.getBoundingClientRect().top;
    const topHidden = beforeTop < topbarBottom() + 12;
    scheduleLayoutAlign(nextIntent(), () => {
      if (!scope.isConnected) return null;
      const target = resolveRankOriginHeading(scope);
      const alignEl = target && !scope.contains(target) ? target : scope;
      const expectedTop = topHidden ? topbarBottom() + 12 : beforeTop;
      window.scrollBy(0, alignEl.getBoundingClientRect().top - expectedTop);
      focusHeadingTarget(target);
      return { scope: alignEl, expectedTop };
    });
  }, []);
}

export function useDashboardRetryFocus(targetId: string, ready: boolean) {
  const pending = useRef(false);
  useEffect(() => {
    if (!pending.current || !ready) return;
    pending.current = false;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      focusHeadingTarget(document.getElementById(targetId));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, targetId]);
  return useCallback(() => { pending.current = true; }, []);
}
