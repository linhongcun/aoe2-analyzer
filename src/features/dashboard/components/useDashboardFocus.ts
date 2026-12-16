import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && element.getBoundingClientRect().height > 0;
}

function visibleRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('li[data-en], tbody tr[data-en], [data-dash-row], li.ceil-dom-row, li.ceil-range-row, li.ceil-early-card'),
  ).filter((row) => visible(row) && !row.classList.contains('dash-evidence-row') && !row.classList.contains('econ-baseline-row'));
}

function topbarBottom(): number {
  return document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
}

function dashboardRankScope(container: HTMLElement): HTMLElement {
  return container.closest<HTMLElement>('[data-dash-rank-scope]') ?? container;
}

function rankContextHeight(element: HTMLElement): number {
  if (element.closest('[data-dash-rank-bar]')) return 0;
  const scope = element.closest<HTMLElement>('[data-dash-rank-scope][data-rank-expanded="true"]');
  const bar = scope?.querySelector<HTMLElement>('[data-dash-rank-bar]');
  return bar && visible(bar) ? bar.getBoundingClientRect().height : 0;
}

function stickyTableHeadHeight(element: HTMLElement): number {
  if (element.closest('thead')) return 0;
  const wrap = element.closest<HTMLElement>('[data-dash-sticky-table]');
  const cell = wrap?.querySelector<HTMLElement>('thead th');
  if (!wrap || !cell || window.getComputedStyle(cell).position !== 'sticky') return 0;
  return cell.closest('thead')?.getBoundingClientRect().height ?? 0;
}

function withinActiveStickyLayer(element: HTMLElement): boolean {
  if (element.closest('[data-dash-rank-bar]')) return true;
  const header = element.closest('th');
  return Boolean(header && header.closest('[data-dash-sticky-table]') && window.getComputedStyle(header).position === 'sticky');
}

let dashboardFocusIntentSerial = 0;

function nextDashboardFocusIntent(): number {
  dashboardFocusIntentSerial += 1;
  return dashboardFocusIntentSerial;
}

function dashboardFocusIntentCurrent(token: number): boolean {
  return token === dashboardFocusIntentSerial;
}

function ensureUnobscured(element: HTMLElement): void {
  const edgeMargin = withinActiveStickyLayer(element) ? 0 : 12;
  const safeTop = topbarBottom() + edgeMargin + rankContextHeight(element) + stickyTableHeadHeight(element);
  const rect = element.getBoundingClientRect();
  if (rect.top < safeTop) window.scrollBy(0, rect.top - safeTop);
  else if (rect.bottom > window.innerHeight - 12) window.scrollBy(0, rect.bottom - window.innerHeight + 12);
}

/** Reveals a dashboard focus target below the active sticky context and table-header layers. */
export function ensureDashboardElementUnobscured(element: HTMLElement): void {
  ensureUnobscured(element);
}

function cloneEntryValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneEntryValue(item)) as T;
  if (value && typeof value === 'object') {
    if (value instanceof Date || value instanceof RegExp) return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, cloneEntryValue(item)])) as T;
  }
  return value;
}

type DashboardEntryBucket = Map<string, unknown>;
const dashboardEntryStates = new Map<string, DashboardEntryBucket>();
let lastDashboardEntryKey: string | null = null;

function entryBucket(locationKey: string, navigationType: string, inheritUiState: boolean, resetEntryKeys: readonly string[]): DashboardEntryBucket {
  if (locationKey !== lastDashboardEntryKey) {
    const previousKey = lastDashboardEntryKey;
    if (
      (navigationType === 'PUSH' || navigationType === 'REPLACE') &&
      inheritUiState &&
      previousKey &&
      dashboardEntryStates.has(previousKey) &&
      !dashboardEntryStates.has(locationKey)
    ) {
      const inherited = new Map<string, unknown>();
      const skipped = new Set(resetEntryKeys);
      for (const [key, value] of dashboardEntryStates.get(previousKey!)!) {
        if (!skipped.has(key)) inherited.set(key, cloneEntryValue(value));
      }
      dashboardEntryStates.set(locationKey, inherited);
    }
    lastDashboardEntryKey = locationKey;
  }
  let bucket = dashboardEntryStates.get(locationKey);
  if (!bucket) {
    bucket = new Map();
    dashboardEntryStates.set(locationKey, bucket);
  }
  if (dashboardEntryStates.size > 80) {
    const excess = dashboardEntryStates.size - 80;
    for (const key of dashboardEntryStates.keys()) {
      if (key === locationKey) continue;
      dashboardEntryStates.delete(key);
      if (dashboardEntryStates.size <= 80 || excess <= 0) break;
    }
  }
  return bucket;
}

/** Stores transient dashboard UI state by the exact history entry key. */
export function useDashboardEntryState<T>(key: string, initialValue: T): readonly [T, (next: T | ((current: T) => T)) => void, () => void] {
  const location = useLocation();
  const navigationType = useNavigationType();
  const locationState = typeof location.state === 'object' && location.state !== null ? (location.state as Record<string, unknown>) : null;
  const inheritUiState = locationState?.dashboardStateMutation === true;
  const resetState = locationState?.dashboardResetEntryKeys;
  const resetEntryKeys = Array.isArray(resetState) ? resetState.filter((key): key is string => typeof key === 'string') : [];
  const bucket = entryBucket(location.key, navigationType, inheritUiState, resetEntryKeys);
  const [, forceRender] = useReducer((value: number) => value + 1, 0);
  const value = bucket.has(key) ? (bucket.get(key) as T) : initialValue;
  const setValue = (next: T | ((current: T) => T)) => {
    const current = bucket.has(key) ? (bucket.get(key) as T) : initialValue;
    const resolved = typeof next === 'function' ? (next as (current: T) => T)(current) : next;
    bucket.set(key, resolved);
    forceRender();
  };
  const resetValue = () => {
    bucket.delete(key);
    forceRender();
  };
  return [value, setValue, resetValue] as const;
}

interface DashboardReturnSnapshot {
  readonly key: string;
  readonly sectionId: string;
  readonly href: string;
  readonly scrollY: number;
}

const returnSnapshots = new Map<string, DashboardReturnSnapshot>();

function routeFromHref(rawHref: string): string | null {
  const hashIndex = rawHref.indexOf('#');
  if (hashIndex >= 0) {
    const route = rawHref.slice(hashIndex + 1);
    return route.startsWith('/') ? route : null;
  }
  return rawHref.startsWith('/') ? rawHref : null;
}

function dashboardSectionId(anchor: HTMLAnchorElement): string {
  return (
    anchor.closest<HTMLElement>('section[id]')?.id ??
    anchor.closest<HTMLElement>('[data-dashboard-section]')?.getAttribute('data-dashboard-section') ??
    'dashboard'
  );
}

function normalizedText(element: HTMLElement): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function dashboardReturnKeyForAnchor(anchor: HTMLAnchorElement): string {
  const explicit = anchor.getAttribute('data-dash-return-key') ?? anchor.getAttribute('data-dash-civ-key');
  if (explicit) return explicit;
  const scoped = anchor.closest<HTMLElement>('[data-dash-return-scope]')?.getAttribute('data-dash-return-scope');
  const sectionId = dashboardSectionId(anchor);
  const href = routeFromHref(anchor.getAttribute('href') ?? '') ?? '';
  if (scoped) return `${sectionId}|${scoped}|${normalizedText(anchor)}|${href}`;
  const context = anchor.closest<HTMLElement>('[data-en], [data-team-civ], [data-breakpoint-id], [data-mechanism-id], tr, li, article');
  const contextKey = context ? normalizedText(context).slice(0, 240) : normalizedText(anchor);
  return `${sectionId}|${contextKey}|${normalizedText(anchor)}|${href}`;
}

/** Captures the stable row/action identity before a same-tab navigation leaves the dashboard. */
export function useDashboardReturnCapture() {
  const location = useLocation();
  return useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.target === '_blank') return;
      const href = routeFromHref(anchor.getAttribute('href') ?? '');
      if (!href || href === '/dashboard' || href.startsWith('/dashboard?')) return;
      returnSnapshots.set(location.key, {
        key: dashboardReturnKeyForAnchor(anchor),
        sectionId: dashboardSectionId(anchor),
        href,
        scrollY: window.scrollY,
      });
      if (returnSnapshots.size > 60) {
        const first = returnSnapshots.keys().next().value;
        if (first) returnSnapshots.delete(first);
      }
    },
    [location.key],
  );
}

function findDashboardReturnTarget(snapshot: DashboardReturnSnapshot): HTMLElement | null {
  const escaped = CSS.escape(snapshot.key);
  const direct = Array.from(
    document.querySelectorAll<HTMLElement>(`#dashboard [data-dash-return-key="${escaped}"], #dashboard [data-dash-civ-key="${escaped}"]`),
  ).find(visible);
  if (direct) return direct;
  const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('#dashboard a[href]'));
  return anchors.find((anchor) => visible(anchor) && dashboardReturnKeyForAnchor(anchor) === snapshot.key) ?? null;
}

function sectionTitle(sectionId: string): HTMLElement | null {
  const section = document.getElementById(sectionId);
  return section?.querySelector<HTMLElement>('h1, h2, h3, [tabindex="-1"]') ?? null;
}

function bindDashboardUserCancel(cancel: () => void): () => void {
  window.addEventListener('keydown', cancel, true);
  window.addEventListener('wheel', cancel, { capture: true, passive: true });
  window.addEventListener('touchstart', cancel, { capture: true, passive: true });
  window.addEventListener('pointerdown', cancel, { capture: true, passive: true });
  return () => {
    window.removeEventListener('keydown', cancel, true);
    window.removeEventListener('wheel', cancel, true);
    window.removeEventListener('touchstart', cancel, true);
    window.removeEventListener('pointerdown', cancel, true);
  };
}

/** Restores the captured source link after browser Back, without overriding a user who has already taken control. */
export function useDashboardReturnRestore(activeViewKey: string): string | null {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [noticeState, setNoticeState] = useState<{ key: string; message: string } | null>(null);

  useLayoutEffect(() => {
    if (navigationType !== 'POP' || location.pathname !== '/dashboard') return;
    const snapshot = returnSnapshots.get(location.key);
    if (!snapshot) return;
    let stopped = false;
    let timer = 0;
    let frame = 0;
    const startedAt = Date.now();
    const unbind = bindDashboardUserCancel(() => {
      if (stopped) return;
      stopped = true;
      cleanup();
    });
    const cleanup = () => {
      if (timer) window.clearTimeout(timer);
      if (frame) window.cancelAnimationFrame(frame);
      unbind();
    };
    const finish = () => {
      stopped = true;
      cleanup();
    };
    const attempt = () => {
      if (stopped) return;
      const target = findDashboardReturnTarget(snapshot);
      if (target) {
        window.scrollTo(0, snapshot.scrollY);
        target.focus({ preventScroll: true });
        ensureUnobscured(target);
        if (Math.abs(window.scrollY - snapshot.scrollY) <= 1) return finish();
        const settleEnd = Date.now() + 500;
        const settleScroll = () => {
          if (stopped || !target.isConnected || document.activeElement !== target || Date.now() >= settleEnd) return finish();
          window.scrollTo(0, snapshot.scrollY);
          ensureUnobscured(target);
          if (Math.abs(window.scrollY - snapshot.scrollY) <= 1) return finish();
          frame = window.requestAnimationFrame(settleScroll);
        };
        frame = window.requestAnimationFrame(settleScroll);
        return;
      }
      const stillLoading = Boolean(document.querySelector('#dashboard .dash-skeleton[aria-busy="true"], #dashboard .econ-loading[aria-busy="true"]'));
      if ((!stillLoading && Date.now() - startedAt >= 500) || Date.now() - startedAt >= 6000) {
        finish();
        const fallback = sectionTitle(snapshot.sectionId) ?? document.getElementById(`dash-tab-${activeViewKey}`);
        if (fallback) {
          if (!fallback.hasAttribute('tabindex')) fallback.setAttribute('tabindex', '-1');
          fallback.focus({ preventScroll: true });
          ensureUnobscured(fallback);
          setNoticeState({ key: location.key, message: '原条目已不在当前结果中，已回到本区标题。' });
        }
        return;
      }
      timer = window.setTimeout(attempt, 100);
    };
    frame = window.requestAnimationFrame(attempt);
    return finish;
  }, [activeViewKey, location.key, location.pathname, navigationType]);

  return noticeState?.key === location.key ? noticeState.message : null;
}

function unmodifiedPrimaryClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Kept for row-level civilization links; shell-level capture handles all other tool links. */
export function captureDashboardCivNavigation(event: MouseEvent<HTMLAnchorElement>, _key: string, _destinationPath: string): void {
  void _key;
  void _destinationPath;
  if (!unmodifiedPrimaryClick(event)) return;
}

export interface DashboardExpandFocusArgs {
  readonly resolveContainer: () => HTMLElement | null;
  readonly expanded: boolean;
  readonly viaKeyboard: boolean;
  readonly focusMode?: 'row' | 'title';
}

function focusRow(row: HTMLElement): void {
  const link = Array.from(row.querySelectorAll<HTMLElement>('a.dash-civ-link, a.econ-civ-chip, a.ceil-civ-detail')).find(visible);
  const focusTarget = link ?? row;
  if (!link) {
    row.setAttribute('tabindex', '-1');
    row.addEventListener('blur', () => row.removeAttribute('tabindex'), { once: true });
  }
  focusTarget.focus({ preventScroll: true });
  ensureUnobscured(focusTarget);
}

function rowIdentity(row: HTMLElement): string | null {
  return row.getAttribute('data-dash-return-scope') ?? row.getAttribute('data-en') ?? row.getAttribute('data-team-civ');
}

function scheduleDashboardLayoutAlign(
  intentToken: number,
  run: () => { scope: HTMLElement; expectedTop: number } | null,
): void {
  let stopped = false;
  let frame = 0;
  let settleFrame = 0;
  const unbind = bindDashboardUserCancel(() => {
    stopped = true;
    cleanup();
  });
  const cleanup = () => {
    if (frame) window.cancelAnimationFrame(frame);
    if (settleFrame) window.cancelAnimationFrame(settleFrame);
    unbind();
  };
  frame = window.requestAnimationFrame(() => {
    frame = 0;
    if (stopped || !dashboardFocusIntentCurrent(intentToken)) {
      cleanup();
      return;
    }
    const followUp = run();
    if (!followUp) {
      cleanup();
      return;
    }
    const settledY = window.scrollY;
    settleFrame = window.requestAnimationFrame(() => {
      settleFrame = 0;
      if (!stopped && dashboardFocusIntentCurrent(intentToken) && followUp.scope.isConnected && Math.abs(window.scrollY - settledY) <= 1) {
        const delta = followUp.scope.getBoundingClientRect().top - followUp.expectedTop;
        if (Math.abs(delta) > 1) window.scrollBy(0, delta);
      }
      cleanup();
    });
  });
}

/** Keeps pointer and keyboard users oriented when a long dashboard ranking expands or collapses. */
export function useDashboardExpandFocus() {
  return useCallback(({ resolveContainer, expanded, viaKeyboard, focusMode = 'row' }: DashboardExpandFocusArgs) => {
    const button = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const beforeContainer = resolveContainer();
    const beforeRows = beforeContainer ? visibleRows(beforeContainer) : [];
    const beforeCount = beforeRows.length;
    const beforeKeys = new Set(beforeRows.map(rowIdentity).filter((key): key is string => Boolean(key)));
    const beforeScope = beforeContainer ? dashboardRankScope(beforeContainer) : null;
    const beforeScopeTop = beforeScope?.getBoundingClientRect().top ?? 0;
    const topWasHidden = beforeScope ? beforeScopeTop < topbarBottom() + 12 : false;
    const expanding = !expanded;
    scheduleDashboardLayoutAlign(nextDashboardFocusIntent(), () => {
      const container = resolveContainer();
      const scope = container ? dashboardRankScope(container) : null;
      if (!expanding) {
        let expectedTop: number | null = null;
        if (scope) {
          expectedTop = topWasHidden ? topbarBottom() + 12 : beforeScopeTop;
          window.scrollBy(0, scope.getBoundingClientRect().top - expectedTop);
        }
        if (viaKeyboard && button?.isConnected) {
          button.focus({ preventScroll: true });
          if (!scope) ensureUnobscured(button);
        }
        return scope && expectedTop !== null ? { scope, expectedTop } : null;
      }
      if (focusMode === 'title') {
        if (!scope) return null;
        const expectedTop = topbarBottom() + 12;
        window.scrollBy(0, scope.getBoundingClientRect().top - expectedTop);
        const title =
          scope.querySelector<HTMLElement>('[data-dash-rank-title]') ??
          scope.querySelector<HTMLElement>('[data-dash-collapsed-title]') ??
          scope.querySelector<HTMLElement>('h2, h3');
        if (title) {
          if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
          title.focus({ preventScroll: true });
          ensureUnobscured(title);
        }
        return { scope, expectedTop };
      }
      if (!viaKeyboard && scope) {
        const expectedTop = topbarBottom() + 12;
        const rect = scope.getBoundingClientRect();
        if (topWasHidden || rect.top < expectedTop || rect.top > window.innerHeight - 200) {
          window.scrollBy(0, rect.top - expectedTop);
          return { scope, expectedTop };
        }
      }
      if (viaKeyboard && button?.isConnected) {
        const rows = container ? visibleRows(container) : [];
        const row =
          rows.find((candidate) => {
            const key = rowIdentity(candidate);
            return Boolean(key) && !beforeKeys.has(key!);
          }) ?? rows[Math.min(beforeCount, rows.length - 1)];
        if (row) focusRow(row);
        else {
          button.focus({ preventScroll: true });
          ensureUnobscured(button);
        }
      }
      return null;
    });
  }, []);
}

/** After a table-sort history mutation, returns to the section start and focuses the active sortable header cell. */
export function focusDashboardSortHeader(sectionId: string): void {
  const intentToken = nextDashboardFocusIntent();
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      if (!dashboardFocusIntentCurrent(intentToken)) return;
      const section = document.getElementById(sectionId);
      if (!section) return;
      window.scrollBy(0, section.getBoundingClientRect().top - (topbarBottom() + 12));
      const header = section.querySelector<HTMLElement>('thead th[aria-sort]');
      if (!header) return;
      if (!header.hasAttribute('tabindex')) header.setAttribute('tabindex', '-1');
      header.focus({ preventScroll: true });
      ensureUnobscured(header);
    }, 30);
  });
}

/** Returns an expanded ranking to its own top after its sticky collapse control unmounts. */
export function useDashboardRankCollapse() {
  return useCallback((resolveScope: () => HTMLElement | null) => {
    const scope = resolveScope();
    if (!scope) return;
    const beforeScopeTop = scope.getBoundingClientRect().top;
    const topWasHidden = beforeScopeTop < topbarBottom() + 12;
    scheduleDashboardLayoutAlign(nextDashboardFocusIntent(), () => {
      if (!scope.isConnected) return null;
      const expectedTop = topWasHidden ? topbarBottom() + 12 : beforeScopeTop;
      window.scrollBy(0, scope.getBoundingClientRect().top - expectedTop);
      const title =
        scope.querySelector<HTMLElement>('[data-dash-collapsed-title]') ?? scope.querySelector<HTMLElement>('h2, h3, [data-dash-rank-origin-title]');
      if (title) {
        if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1');
        title.focus({ preventScroll: true });
        ensureUnobscured(title);
      }
      return { scope, expectedTop };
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
      const target = document.getElementById(targetId);
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
        ensureUnobscured(target);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, targetId]);
  return useCallback(() => {
    retryPending.current = true;
  }, []);
}
