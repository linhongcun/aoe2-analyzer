import { useLayoutEffect, type MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useLastRouteTransition, type NavigationEntry, type RouteTransition } from '../../../shared/utils/navigationEntry';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { committedDestination, isUnmodifiedPrimaryClick } from './useCivBonusReturn';

export interface CivCatalogSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number | null;
  civ: string;
  scrollY: number;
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

// 同一对条目可前进再后退。每次 POP 有独立的 transition，重绘或重挂载不重复消费。
const snapshots = new Map<string, CivCatalogSnapshot>();
const consumed = new WeakSet<RouteTransition>();
const INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin', 'popstate'] as const;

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

function tryFocus(el: HTMLElement) {
  if (
    el.closest('[hidden],[inert],[aria-hidden="true"]') ||
    el.matches('[disabled],[aria-disabled="true"],a:not([href]),a[href=""]') ||
    getComputedStyle(el).visibility !== 'visible' ||
    !el.getClientRects().length
  )
    return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

// 目录和文明页共用 main。即使减少动效，内边距仍可能在首帧过渡，
// 章节栏的吸顶位置也要等顶栏高度同步。过渡中的相同读数不能算稳定。
function catalogLayout(section: HTMLElement) {
  const header = document.querySelector('header.topbar');
  const chapters = document.querySelector('nav.civ-chapters');
  const containers = [section.closest('main'), header, chapters];
  if (containers.some((el) => el?.getAnimations().some((a) => a instanceof CSSTransition && a.playState === 'running'))) return null;

  const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
  // DetailChapterNav 通过 ResizeObserver 更新吸顶偏移，顶栏过渡结束时它可能仍是旧值。
  if (header && chapters && Math.abs(parseFloat(getComputedStyle(chapters).top) - headerBottom) > 0.5) return null;
  const layout = [headerBottom, chapters?.getBoundingClientRect().bottom ?? 0, window.innerHeight];
  for (const el of section.querySelectorAll('.civ-bonus-catalog-link, #civ-bonus-title')) {
    const { left, top, bottom } = el.getBoundingClientRect();
    layout.push(left, top, bottom);
  }
  return layout;
}

function revealTarget(el: HTMLElement) {
  const bars = document.querySelectorAll('header.topbar, nav.civ-chapters');
  const safeTop = Math.max(0, ...Array.from(bars, (bar) => bar.getBoundingClientRect().bottom));
  const style = getComputedStyle(el);
  // 给焦点框预留空间，指针回程不改变浏览器自己的 :focus-visible 判定。
  const pad = Math.max(4, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  const delta = civCatalogRevealDelta(el.getBoundingClientRect(), safeTop, window.innerHeight, pad);
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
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

  useLayoutEffect(() => {
    if (!matching || !transition || consumed.has(transition)) return;
    const arrival = transition;
    const { sourceIdx, sourceKey, scrollY } = matching;
    const initialFocus = document.activeElement;
    let settledY: number | undefined;
    let previousLayout: number[] | null = null;
    const sourceUrl = window.location.href;
    let frame = 0;
    let observer: MutationObserver | undefined;
    function stop() {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      for (const event of INTERRUPT_EVENTS) window.removeEventListener(event, cancel, true);
    }
    function cancel() {
      consumed.add(arrival);
      stop();
    }
    function restore() {
      stop();
      const entry = sourceEntry();
      if (
        !claimCatalogArrival(arrival) ||
        window.location.href !== sourceUrl ||
        entry?.idx !== sourceIdx ||
        entry.key !== sourceKey ||
        document.activeElement !== initialFocus
      )
        return;
      if (settledY !== undefined && settledY !== window.scrollY) return;
      const target = focusCatalogTarget(
        document.querySelector<HTMLElement>('#bonuses .civ-bonus-catalog-link'),
        document.getElementById('civ-bonus-title'),
        tryFocus,
      );
      if (!target) return;
      if (window.scrollY !== scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' });
      revealTarget(target);
    }
    // 标题与入口在同一节同步提交。等本轮布局可测后再判失效，计入结果不参与回焦。
    function measure() {
      settledY ??= window.scrollY;
      const section = document.getElementById('bonuses');
      if (!section || section.ariaBusy === 'true' || !section.getClientRects().length) {
        previousLayout = null;
        observer ??= new MutationObserver(measure);
        observer.observe(section ?? document.body, { childList: true, attributes: true, subtree: !section });
        return;
      }
      observer?.disconnect();
      const layout = catalogLayout(section);
      const previous = previousLayout;
      if (layout && previous?.length === layout.length && layout.every((value, i) => value === previous[i])) {
        restore();
        return;
      }
      previousLayout = layout;
      frame = requestAnimationFrame(measure);
    }
    for (const event of INTERRUPT_EVENTS) window.addEventListener(event, cancel, { capture: true, passive: true });
    frame = requestAnimationFrame(measure);
    return stop;
  }, [matching, transition]);

  function captureClick(event: MouseEvent<HTMLAnchorElement>) {
    const link = event.currentTarget;
    if (event.defaultPrevented || !isUnmodifiedPrimaryClick(event) || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
    const destinationSearch = '?q=' + encodeURIComponent(civZh);
    const expectedUrl = new URL('#/bonuses' + destinationSearch, window.location.href).href;
    if (link.href !== expectedUrl) return;
    const entry = sourceEntry(true);
    if (!entry) return;
    const scrollY = window.scrollY;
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
        destinationSearch,
        destinationKey: dest.key,
        destinationIdx: dest.idx,
      });
      if (snapshots.size > 50) snapshots.delete(snapshots.keys().next().value!);
    });
  }
  return { ownsRestore: Boolean(matching), captureClick };
}
