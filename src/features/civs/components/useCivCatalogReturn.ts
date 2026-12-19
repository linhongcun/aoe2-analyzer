import { useLayoutEffect, type MouseEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { useLastRouteTransition, type NavigationEntry, type RouteTransition } from '../../../shared/utils/navigationEntry';
import { committedDestination, isUnmodifiedPrimaryClick, type HistoryState } from './useCivBonusReturn';

export interface CivCatalogSnapshot {
  sourceKey: string;
  sourcePath: string;
  sourceSearch: string;
  sourceHash: string;
  sourceIdx: number;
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
const snapshots: CivCatalogSnapshot[] = [];
const consumed = new WeakSet<RouteTransition>();
const INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin', 'popstate'] as const;

const matchRoute = (s: CivCatalogSnapshot, r: RouteId) =>
  s.civ === r.civ && s.sourceKey === r.key && s.sourcePath === r.pathname && s.sourceSearch === r.search && s.sourceHash === r.hash;

export function matchesCivCatalogReturn(
  snapshot: CivCatalogSnapshot,
  current: RouteId,
  previous: NavigationEntry | undefined,
  history: HistoryState | null,
): boolean {
  return (
    matchRoute(snapshot, current) &&
    snapshot.destinationKey === previous?.key &&
    snapshot.destinationIdx === previous.idx &&
    previous.pathname === '/bonuses' &&
    previous.search === snapshot.destinationSearch &&
    previous.hash === '' &&
    snapshot.sourceIdx + 1 === snapshot.destinationIdx &&
    history?.idx === snapshot.sourceIdx &&
    (history.key ?? 'default') === snapshot.sourceKey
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

function revealTarget(el: HTMLElement) {
  const bars = document.querySelectorAll('header.topbar, nav.civ-chapters');
  const safeTop = Math.max(0, ...Array.from(bars, (bar) => bar.getBoundingClientRect().bottom));
  const style = getComputedStyle(el);
  // 给焦点框预留空间，指针回程不改变浏览器自己的 :focus-visible 判定。
  const pad = Math.max(4, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  const delta = civCatalogRevealDelta(el.getBoundingClientRect(), safeTop, window.innerHeight, pad);
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
}

export function useCivCatalogReturn(civ: string, civZh: string) {
  const loc = useLocation();
  const transition = useLastRouteTransition();
  const current = { civ, key: loc.key, pathname: loc.pathname, search: loc.search, hash: loc.hash };
  const matching = transition?.navType === 'POP'
    ? snapshots.find((s) => matchesCivCatalogReturn(s, current, transition.from, window.history.state))
    : undefined;

  useLayoutEffect(() => {
    if (!matching || !transition || consumed.has(transition)) return;
    const arrival = transition;
    const { sourceIdx, sourceKey, scrollY } = matching;
    const initialFocus = document.activeElement;
    let settledY: number | undefined;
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
      if (
        !claimCatalogArrival(arrival) ||
        window.location.href !== sourceUrl ||
        window.history.state?.idx !== sourceIdx ||
        (window.history.state?.key ?? 'default') !== sourceKey ||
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
        observer ??= new MutationObserver(measure);
        observer.observe(section ?? document.body, { childList: true, attributes: true, subtree: !section });
        return;
      }
      observer?.disconnect();
      frame = requestAnimationFrame(restore);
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
    const sourceIdx = window.history.state?.idx;
    if (link.href !== expectedUrl || typeof sourceIdx !== 'number') return;
    const scrollY = window.scrollY;
    queueMicrotask(() => {
      const dest = committedDestination(expectedUrl, loc.key, sourceIdx, window.location.href, window.history.state);
      if (!dest) return;
      // 新 PUSH 覆盖前进分支，保留更早的有效往返关系。
      while (snapshots.length && snapshots[snapshots.length - 1]!.destinationIdx >= dest.idx) snapshots.pop();
      snapshots.push({
        sourceKey: loc.key,
        sourcePath: loc.pathname,
        sourceSearch: loc.search,
        sourceHash: loc.hash,
        sourceIdx,
        civ,
        scrollY,
        destinationSearch,
        destinationKey: dest.key,
        destinationIdx: dest.idx,
      });
    });
  }
  return { ownsRestore: Boolean(matching), captureClick };
}
