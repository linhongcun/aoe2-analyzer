import { useLayoutEffect, type MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useLastRouteTransition, type NavigationEntry, type RouteTransition } from '../../../shared/utils/navigationEntry';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import { committedDestination, isUnmodifiedPrimaryClick } from './useCivBonusReturn';

export interface CivCatalogSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number | null;
  civ: string;
  scrollY: number;
  viewportWidth?: number;
  viewportHeight?: number;
  destinationSearch: string;
  destinationKey: string;
  destinationIdx: number;
}

interface RouteId {
  civ: string;
  key: string;
  pathname: string;
  search: string;
  hash: string;
}

interface CatalogLayout {
  key: string;
  targetTop: number;
}

// 同一对条目可前进再后退。每次 POP 有独立的 transition，重绘或重挂载不重复消费。
const snapshots = new Map<string, CivCatalogSnapshot>();
const consumed = new WeakSet<RouteTransition>();
const USER_INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'popstate'] as const;
const PROTECTION_FRAME_LIMIT = 120;
const REQUIRED_STABLE_FRAMES = 3;
const PASSIVE_TOP_TOLERANCE_PX = 0.6;

const matchRoute = (s: CivCatalogSnapshot, r: RouteId) =>
  s.civ === r.civ && s.sourceKey === r.key && s.sourcePath === r.pathname && s.sourceSearch === r.search && s.sourceHash === r.hash;

export function matchesCivCatalogReturn(
  snapshot: CivCatalogSnapshot,
  current: RouteId,
  previous: NavigationEntry | undefined,
  history: { key: string; idx: number | null } | null,
): boolean {
  return (
    matchRoute(snapshot, current) &&
    snapshot.destinationKey === previous?.key &&
    snapshot.destinationIdx === previous.idx &&
    previous.pathname === '/bonuses' &&
    previous.search === snapshot.destinationSearch &&
    previous.hash === '' &&
    (snapshot.sourceIdx ?? 0) + 1 === snapshot.destinationIdx &&
    history?.idx === snapshot.sourceIdx &&
    history.key === snapshot.sourceKey
  );
}

export function focusCatalogTarget<T>(link: T | null, title: T | null, focus: (el: T) => boolean): T | null {
  if (link && focus(link)) return link;
  if (title && focus(title)) return title;
  return null;
}

export function claimCatalogArrival(arrival: RouteTransition): boolean {
  if (consumed.has(arrival)) return false;
  consumed.add(arrival);
  return true;
}

export function civCatalogRevealDelta(rect: { top: number; bottom: number }, safeTop: number, viewportBottom: number, focusRingPad = 0): number {
  if (viewportBottom <= safeTop || rect.bottom <= rect.top) return 0;
  if (rect.top - focusRingPad < safeTop) return Math.floor(rect.top - focusRingPad - safeTop);
  if (rect.bottom + focusRingPad > viewportBottom) return Math.ceil(rect.bottom + focusRingPad - viewportBottom);
  return 0;
}

export function civCatalogVisibilityState(
  rect: { left: number; top: number; right: number; bottom: number },
  safeTop: number,
  viewportWidth: number,
  viewportBottom: number,
  focusRingPad = 0,
) {
  const height = rect.bottom - rect.top;
  const width = rect.right - rect.left;
  const horizontallyExposed = rect.left - focusRingPad >= 0 && rect.right + focusRingPad <= viewportWidth;
  const horizontalAreaCanFit = width + focusRingPad * 2 <= viewportWidth;
  const verticalAreaCanFit = height + focusRingPad * 2 <= viewportBottom - safeTop;
  const delta = civCatalogRevealDelta(rect, safeTop, viewportBottom, focusRingPad);
  return {
    delta,
    horizontallyExposed,
    horizontalAreaCanFit,
    verticalAreaCanFit,
    geometricallyExposed: horizontallyExposed && verticalAreaCanFit && delta === 0,
  };
}

export function classifyCivCatalogScroll(signal: {
  own: boolean;
  historyPending: boolean;
  sourceY: number;
  previousY: number | null;
  currentY: number;
  targetTopBefore: number | null;
  targetTopAfter: number | null;
  viewportChanged: boolean;
  layoutSyncPending: boolean;
}): 'own' | 'history' | 'layout' | 'independent' {
  if (signal.own) return 'own';
  if (signal.historyPending && signal.currentY === signal.sourceY) return 'history';
  if (signal.targetTopBefore !== null && signal.targetTopAfter !== null) {
    // 滚动锚定会让目标在视口中保持原位；普通滚动则让目标反向移动相同距离。
    const topDelta = signal.targetTopAfter - signal.targetTopBefore;
    if (Math.abs(topDelta) <= PASSIVE_TOP_TOLERANCE_PX) return 'layout';
    if (signal.previousY !== null && Math.abs(topDelta + signal.currentY - signal.previousY) <= PASSIVE_TOP_TOLERANCE_PX) return 'independent';
  }
  if (signal.viewportChanged && signal.layoutSyncPending) return 'layout';
  return 'independent';
}

function isFocusable(el: HTMLElement) {
  return !(
    el.closest('[hidden],[inert],[aria-hidden="true"]') ||
    el.matches('[disabled],[aria-disabled="true"],a:not([href]),a[href=""]') ||
    getComputedStyle(el).visibility !== 'visible' ||
    !el.getClientRects().length
  );
}

function focusRingPad(el: HTMLElement) {
  const style = getComputedStyle(el);
  // 给焦点框预留空间，指针回程不改变浏览器自己的 :focus-visible 判定。
  return Math.max(4, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
}

function fixedSafeTop() {
  const bars = document.querySelectorAll('header.topbar, nav.civ-chapters');
  return Math.max(0, ...Array.from(bars, (bar) => bar.getBoundingClientRect().bottom));
}

function targetHitFlags(el: HTMLElement, rect: { left: number; top: number; right: number; bottom: number }) {
  const centerX = (rect.left + rect.right) / 2;
  const centerY = (rect.top + rect.bottom) / 2;
  const points: Array<[number, number]> = [
    [centerX, centerY],
    [rect.left + 1, centerY],
    [rect.right - 1, centerY],
    [centerX, rect.top + 1],
    [centerX, rect.bottom - 1],
  ];
  return points.map(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return hit !== null && el.contains(hit);
  });
}

function inspectTarget(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const pad = focusRingPad(el);
  const safeTop = fixedSafeTop();
  return {
    rect,
    pad,
    safeTop,
    visibility: civCatalogVisibilityState(rect, safeTop, window.innerWidth, window.innerHeight, pad),
    hits: targetHitFlags(el, rect),
  };
}

// 目录和文明页共用 main。即使减少动效，内边距仍可能在首帧过渡，
// 章节栏的吸顶位置也要等顶栏高度同步。过渡中的相同读数不能算稳定。
function catalogLayout(section: HTMLElement, target: HTMLElement): CatalogLayout | null {
  const header = document.querySelector('header.topbar');
  const chapters = document.querySelector('nav.civ-chapters');
  const containers = [section.closest('main'), header, chapters, target];
  const transitionRunning = containers.some(
    (el) =>
      el?.getAnimations().some((a) => typeof CSSTransition !== 'undefined' && a instanceof CSSTransition && a.playState === 'running'),
  );
  if (transitionRunning) return null;

  const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
  // DetailChapterNav 通过 ResizeObserver 更新吸顶偏移，顶栏过渡结束时它可能仍是旧值。
  const chapterTop = chapters ? parseFloat(getComputedStyle(chapters).top) : 0;
  if (header && chapters && Math.abs(chapterTop - headerBottom) > 0.5) return null;
  const chapterBottom = chapters?.getBoundingClientRect().bottom ?? 0;
  const rect = target.getBoundingClientRect();
  const doc = document.documentElement;
  const values = [
    window.innerWidth,
    window.innerHeight,
    window.scrollX,
    window.scrollY,
    doc.scrollWidth,
    doc.scrollHeight,
    headerBottom,
    chapterTop,
    chapterBottom,
    rect.left,
    rect.top,
    rect.right,
    rect.bottom,
  ];
  return { key: values.join('|'), targetTop: rect.top };
}

// 同文档手输 hash 产生的原生条目没有 Router key 或 idx。仅在激活入口时标记，
// 保留空索引，HashRouter 随后的 PUSH 从 1 开始。
function sourceEntry(mark = false) {
  const state = typeof window === 'undefined' ? null : (window.history.state as { key?: string; idx?: number | null } | null);
  if (typeof state?.idx === 'number') return { key: state.key ?? 'default', idx: state.idx };
  const key = readReturnHistoryEntry().key ?? (mark ? markReturnHistoryEntry().key : null);
  return key ? { key, idx: null } : null;
}

export function useCivCatalogReturn(civ: string, civZh: string) {
  const loc = useLocation();
  const transition = useLastRouteTransition();
  const source = sourceEntry();
  const current = { civ, key: loc.key === 'default' && source ? source.key : loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
  const snapshot = transition?.navType === 'POP' && transition.from ? snapshots.get(transition.from.key) : undefined;
  const matching = snapshot && matchesCivCatalogReturn(snapshot, current, transition?.from, source) ? snapshot : undefined;
  useClaimRouteScroll(Boolean(matching), 'civ-catalog-return');
  const { transitionSeq, completeOwnerScroll, isTransitionCancelled } = useRouteScrollContext();

  useLayoutEffect(() => {
    if (!matching || !transition || consumed.has(transition)) return;
    const arrival = transition;
    if (!claimCatalogArrival(arrival)) return;
    const match = matching;
    const { sourceIdx, sourceKey, scrollY } = match;
    const sourceUrl = window.location.href;
    let frame = 0;
    let frames = 0;
    let stopped = false;
    let target: HTMLElement | null = null;
    let expectedFocus: HTMLElement | null = null;
    let suppressFocusin = false;
    let stableKey: string | null = null;
    let stableCount = 0;
    let revealScrolled = false;
    let scrollSnap: { y: number; targetTop: number | null } = { y: window.scrollY, targetTop: null };
    let historyRestorePending = true;
    let passiveLayoutScrollSeen = false;
    let ownScrollCredit = 0;
    let ownScrollY = 0;

    function removeListeners() {
      for (const event of USER_INTERRUPT_EVENTS) window.removeEventListener(event, cancel, true);
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('pagehide', cancel, true);
    }
    function finish() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(frame);
      removeListeners();
      completeOwnerScroll('civ-catalog-return', transitionSeq);
    }
    function cancel() {
      finish();
    }
    function viewportChanged() {
      return (
        match.viewportWidth !== undefined &&
        match.viewportHeight !== undefined &&
        (match.viewportWidth !== window.innerWidth || match.viewportHeight !== window.innerHeight)
      );
    }
    function routeIsCurrent() {
      const entry = sourceEntry();
      return window.location.href === sourceUrl && entry?.idx === sourceIdx && entry.key === sourceKey;
    }
    function currentTarget(section?: HTMLElement | null) {
      return (
        target ??
        section?.querySelector<HTMLElement>('.civ-bonus-catalog-link') ??
        document.querySelector<HTMLElement>('#bonuses .civ-bonus-catalog-link') ??
        document.getElementById('civ-bonus-title')
      );
    }
    function recordSnap(y: number, targetTop: number | null) {
      scrollSnap = { y, targetTop };
    }
    function reconcileScroll(measuredTarget: HTMLElement | null, fromScrollEvent: boolean) {
      if (stopped) return false;
      const currentY = window.scrollY;
      const targetTopAfter = measuredTarget?.getBoundingClientRect().top ?? null;
      if (currentY === scrollSnap.y) {
        if (fromScrollEvent && ownScrollCredit > 0 && Math.abs(currentY - ownScrollY) <= 0.5) ownScrollCredit = 0;
        recordSnap(currentY, targetTopAfter);
        return true;
      }
      const own = ownScrollCredit > 0 && Math.abs(currentY - ownScrollY) <= 0.5;
      const cause = classifyCivCatalogScroll({
        own,
        historyPending: historyRestorePending,
        sourceY: scrollY,
        previousY: scrollSnap.y,
        currentY,
        targetTopBefore: scrollSnap.targetTop,
        targetTopAfter,
        viewportChanged: viewportChanged(),
        layoutSyncPending: stableCount < REQUIRED_STABLE_FRAMES,
      });
      if (cause === 'independent') {
        cancel();
        return false;
      }
      if (cause === 'own') ownScrollCredit = 0;
      if (cause === 'history') historyRestorePending = false;
      if (cause === 'layout') passiveLayoutScrollSeen = true;
      recordSnap(currentY, targetTopAfter);
      return true;
    }
    function performScrollTo(top: number) {
      const before = window.scrollY;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const clamped = Math.max(0, Math.min(maxScroll, top));
      if (before === clamped) return;
      ownScrollCredit = 1;
      ownScrollY = clamped;
      window.scrollTo({ top: clamped, behavior: 'instant' });
      ownScrollY = window.scrollY;
      recordSnap(window.scrollY, currentTarget()?.getBoundingClientRect().top ?? null);
      if (before === ownScrollY) ownScrollCredit = 0;
    }
    function tryFocus(el: HTMLElement) {
      if (!isFocusable(el)) return false;
      expectedFocus = el;
      suppressFocusin = true;
      try {
        el.focus({ preventScroll: true });
      } finally {
        suppressFocusin = false;
        expectedFocus = null;
      }
      return document.activeElement === el;
    }
    function onFocusIn(event: Event) {
      if (stopped) return;
      if (suppressFocusin && event.target === expectedFocus) return;
      cancel();
    }
    function onScroll() {
      reconcileScroll(currentTarget(), true);
    }
    function resetStability() {
      stableKey = null;
      stableCount = 0;
    }
    function schedule() {
      if (!stopped) frame = requestAnimationFrame(measure);
    }
    function focusOnce(section: HTMLElement) {
      if (!routeIsCurrent()) {
        finish();
        return false;
      }
      if (!passiveLayoutScrollSeen && !viewportChanged() && window.scrollY !== scrollY) performScrollTo(scrollY);
      target = focusCatalogTarget(
        section.querySelector<HTMLElement>('.civ-bonus-catalog-link'),
        document.getElementById('civ-bonus-title'),
        tryFocus,
      );
      if (!target) {
        finish();
        return false;
      }
      recordSnap(window.scrollY, target.getBoundingClientRect().top);
      return true;
    }
    function assessAndReveal() {
      if (!target || !routeIsCurrent() || document.activeElement !== target) {
        finish();
        return;
      }
      const first = inspectTarget(target);
      if (!first.visibility.horizontalAreaCanFit || !first.visibility.verticalAreaCanFit || !first.visibility.horizontallyExposed) {
        finish();
        return;
      }
      if (first.visibility.delta !== 0) {
        if (revealScrolled) {
          finish();
          return;
        }
        revealScrolled = true;
        performScrollTo(window.scrollY + first.visibility.delta);
        resetStability();
        schedule();
        return;
      }
      if (first.hits.every(Boolean)) finish();
      else schedule();
    }
    function measure() {
      if (stopped) return;
      frames += 1;
      if (frames > PROTECTION_FRAME_LIMIT) {
        finish();
        return;
      }
      const section = document.getElementById('bonuses');
      if (!reconcileScroll(currentTarget(section), false)) return;
      if (!section || section.ariaBusy === 'true' || !section.getClientRects().length) {
        resetStability();
        schedule();
        return;
      }
      if (!target) {
        if (focusOnce(section)) resetStability();
        schedule();
        return;
      }
      if (!routeIsCurrent() || document.activeElement !== target) {
        finish();
        return;
      }
      const layout = catalogLayout(section, target);
      if (!layout) {
        resetStability();
        schedule();
        return;
      }
      if (window.scrollY === scrollY) historyRestorePending = false;
      if (layout.key === stableKey) stableCount += 1;
      else {
        stableKey = layout.key;
        stableCount = 1;
      }
      if (stableCount < REQUIRED_STABLE_FRAMES) {
        schedule();
        return;
      }
      assessAndReveal();
    }

    for (const event of USER_INTERRUPT_EVENTS) window.addEventListener(event, cancel, { capture: true, passive: true });
    window.addEventListener('focusin', onFocusIn, { capture: true, passive: true });
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('pagehide', cancel, { capture: true, passive: true });
    // 全局设 scrollRestoration='manual' 后，在 POP 首帧同步回填历史滚位，不依赖上一页已归零
    if (!isTransitionCancelled(transitionSeq) && scrollY > 0 && Math.abs(window.scrollY - scrollY) > 1) {
      performScrollTo(scrollY);
      historyRestorePending = false;
    }
    frame = requestAnimationFrame(measure);
    return finish;
  }, [completeOwnerScroll, isTransitionCancelled, matching, transition, transitionSeq]);

  function captureClick(event: MouseEvent<HTMLAnchorElement>) {
    const link = event.currentTarget;
    if (event.defaultPrevented || !isUnmodifiedPrimaryClick(event) || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const destinationSearch = '?q=' + encodeURIComponent(civZh);
    const expectedUrl = new URL('#/bonuses' + destinationSearch, window.location.href).href;
    if (link.href !== expectedUrl) return;
    const entry = sourceEntry(true);
    if (!entry) return;
    const scrollY = window.scrollY;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    queueMicrotask(() => {
      const dest = committedDestination(expectedUrl, entry.key, entry.idx ?? 0, window.location.href, window.history.state);
      if (!dest) return;
      // 同一来源重新进入时覆盖旧位置。不同原生分支的 idx 可能相同，不能按索引清空。
      for (const [key, item] of snapshots) {
        if (item.sourceKey === entry.key) snapshots.delete(key);
      }
      snapshots.set(dest.key, {
        sourceKey: entry.key,
        sourcePath: loc.pathname,
        sourceSearch: loc.search,
        sourceHash: loc.hash,
        sourceIdx: entry.idx,
        civ,
        scrollY,
        viewportWidth,
        viewportHeight,
        destinationSearch,
        destinationKey: dest.key,
        destinationIdx: dest.idx,
      });
      if (snapshots.size > 50) snapshots.delete(snapshots.keys().next().value!);
    });
  }
  return { ownsRestore: Boolean(matching), captureClick };
}
