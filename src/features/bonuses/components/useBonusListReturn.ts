import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useClaimRouteScroll, useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import {
  chooseBonusVisibilityDelta,
  correctBonusScrollForElements,
  measureBonusStickyBottom,
  missingBonusVisibilityElements,
} from './bonusReturnGeometry';

export { chooseBonusVisibilityDelta };

export interface BonusListReturnSnapshot {
  sourceKey: string; sourcePath: string; sourceSearch: string; sourceIdx: number | null;
  q: string; cat: string; lv: string;
  targetKind: 'bonus' | 'civ'; targetCiv: string; targetIdx: string; destinationPath: string;
  scrollY: number; rowTop: number; viewportWidth: number;
}

interface HistoryState { key?: string; idx?: number }
interface RouteIdentity { key: string; pathname: string; search: string }
interface BonusReturnTargetIdentity { kind: 'bonus' | 'civ'; civ: string; idx: string }
interface BonusEventTargetLike {
  addEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(type: string, listener: EventListener, options?: AddEventListenerOptions | boolean): void;
}
interface BonusFocusableLike { focus(options?: { preventScroll?: boolean }): void }
interface BonusInputLike extends BonusFocusableLike {
  selectionStart: number | null; selectionEnd: number | null; selectionDirection: 'forward' | 'backward' | 'none' | null;
  setSelectionRange(start: number, end: number, direction?: 'forward' | 'backward' | 'none'): void;
}

const snapshots: BonusListReturnSnapshot[] = [];
const consumedSnapshots = new WeakSet<BonusListReturnSnapshot>();
const appliedIncomingKeys: string[] = [];
export const BONUS_RETURN_CANCEL_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'input', 'compositionstart'] as const;
const RETURN_NOTICE_TEXT = '原条目已不在结果中，已返回当前结果。';
const RETURN_FOCUS_CLASS = 'bon-return-focus';
let activeReturnSession: object | null = null;

export const hasAppliedBonusIncomingKey = (key: string) => appliedIncomingKeys.includes(key);
export function markAppliedBonusIncomingKey(key: string): void {
  if (appliedIncomingKeys.includes(key)) return;
  appliedIncomingKeys.push(key);
  if (appliedIncomingKeys.length > 32) appliedIncomingKeys.shift();
}
export const currentBonusHistoryEntryKey = (locationKey: string): string | null =>
  locationKey !== 'default' ? locationKey : readReturnHistoryEntry().key;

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

export function bonusReturnFiltersMatch(snapshot: BonusListReturnSnapshot, current: { q: string; cat: string; lv: string }): boolean {
  return snapshot.q === current.q && snapshot.cat === current.cat && snapshot.lv === current.lv;
}

export const isBonusReturnSnapshotConsumed = (snapshot: BonusListReturnSnapshot) => consumedSnapshots.has(snapshot);
export function consumeBonusReturnSnapshot(snapshot: BonusListReturnSnapshot): void {
  consumedSnapshots.add(snapshot);
}

export function bonusTargetInRows(
  target: BonusReturnTargetIdentity,
  rows: readonly { civ: string; idx: string | number }[],
): boolean {
  if (target.kind === 'civ') return rows.some((row) => row.civ === target.civ);
  return rows.some((row) => row.civ === target.civ && String(row.idx) === target.idx);
}

export function attachBonusReturnCancelListeners(target: BonusEventTargetLike, onCancel: () => void): () => void {
  let active = true;
  const listener = () => {
    if (!active) return;
    active = false;
    onCancel();
  };
  for (const type of BONUS_RETURN_CANCEL_EVENTS) target.addEventListener(type, listener, { passive: true, capture: true });
  return () => {
    active = false;
    for (const type of BONUS_RETURN_CANCEL_EVENTS) target.removeEventListener(type, listener, { capture: true });
  };
}

export function focusBonusReturnCountOrInput<C extends BonusFocusableLike, I extends BonusInputLike>(
  count: C | null,
  input: I | null,
  isActive: (element: unknown) => boolean,
): C | I | null {
  if (count) {
    count.focus({ preventScroll: true });
    if (isActive(count)) return count;
  }
  if (input) {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const direction = input.selectionDirection ?? 'none';
    input.focus({ preventScroll: true });
    if (isActive(input)) {
      if (start !== null && end !== null) input.setSelectionRange(start, end, direction);
      return input;
    }
  }
  return null;
}

function markReturnFocus(element: HTMLElement): () => void {
  element.classList.add(RETURN_FOCUS_CLASS);
  const clear = () => element.classList.remove(RETURN_FOCUS_CLASS);
  element.addEventListener('blur', clear, { once: true });
  return () => {
    element.removeEventListener('blur', clear);
    clear();
  };
}

export function useBonusListReturn(args: {
  q: string;
  cat: string;
  lv: string;
  applyFilters: (next: { q: string; cat: string; lv: string }) => void;
  rootRef: { current: HTMLElement | null };
  getFilters?: () => { q: string; cat: string; lv: string };
  getTargetPresence?: (target: BonusReturnTargetIdentity) => boolean;
}) {
  const { q, cat, lv, applyFilters, rootRef } = args;
  const location = useLocation();
  const navigation = useNavigationType();
  const previous = usePreviousHistoryEntry();
  const current: RouteIdentity = {
    key: currentBonusHistoryEntryKey(location.key) ?? location.key,
    pathname: location.pathname,
    search: location.search,
  };
  const currentRoute = useRef<RouteIdentity>(current);
  const filtersRef = useRef({ q, cat, lv });
  const getFiltersRef = useRef<(() => { q: string; cat: string; lv: string }) | undefined>(undefined);
  const getTargetPresenceRef = useRef<((target: BonusReturnTargetIdentity) => boolean) | undefined>(undefined);
  const [returnNotice, setReturnNotice] = useState('');

  const matching =
    navigation === 'POP'
      ? snapshots.find((snapshot) =>
          matchesBonusListReturn(snapshot, current, previous, typeof window === 'undefined' ? null : (window.history.state as HistoryState | null)),
        )
      : undefined;
  const ownsBonusRestore = Boolean(matching && !isBonusReturnSnapshotConsumed(matching));
  useClaimRouteScroll(ownsBonusRestore, 'bonus-list-return');
  const { transitionSeq, completeOwnerScroll, isTransitionCancelled } = useRouteScrollContext();

  const [restoredFilterFor, setRestoredFilterFor] = useState<BonusListReturnSnapshot | null>(null);
  if (matching && !isBonusReturnSnapshotConsumed(matching) && restoredFilterFor !== matching) {
    setRestoredFilterFor(matching);
    if (q !== matching.q || cat !== matching.cat || lv !== matching.lv) applyFilters({ q: matching.q, cat: matching.cat, lv: matching.lv });
  }

  useLayoutEffect(() => {
    filtersRef.current = { q, cat, lv };
    getFiltersRef.current = args.getFilters;
    getTargetPresenceRef.current = args.getTargetPresence;
  }, [q, cat, lv, args.getFilters, args.getTargetPresence]);

  useLayoutEffect(() => {
    const route: RouteIdentity = {
      key: currentBonusHistoryEntryKey(location.key) ?? location.key,
      pathname: location.pathname,
      search: location.search,
    };
    if (currentRoute.current.key !== route.key || currentRoute.current.search !== route.search) setReturnNotice('');
    currentRoute.current = route;
    if (!matching || isBonusReturnSnapshotConsumed(matching)) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumeBonusReturnSnapshot(matching);
      completeOwnerScroll('bonus-list-return', transitionSeq);
      return;
    }
    // 全局设 scrollRestoration='manual' 后，在 POP 首帧同步回填离开前滚位，不依赖上一页已归零
    if (matching.scrollY > 0 && Math.abs(window.scrollY - matching.scrollY) > 1) {
      window.scrollTo({ top: matching.scrollY, behavior: 'instant' });
    }

    const session = {};
    activeReturnSession = session;
    let cancelled = false;
    let raf = 0;
    let waitFrames = 0;
    let phase: 'pending' | 'row-verify' | 'missing-notice' | 'missing-focus' | 'missing-correct' | 'done' = 'pending';
    let focusedElement: HTMLElement | null = null;
    let unmarkFocus: (() => void) | null = null;
    let detachCancel = () => {};
    let focusinRaf = 0;
    let focusinTimer = 0;
    let firstKeyActive = false;
    let firstKeyExpected = false;
    let focusinListener: ((event: FocusEvent) => void) | null = null;
    let firstKeyListener: ((event: KeyboardEvent) => void) | null = null;
    let detachFirstKeyCancel = () => {};
    let detachResize = () => {};

    const removeFirstKey = () => {
      firstKeyActive = false;
      firstKeyExpected = false;
      if (focusinListener) document.removeEventListener('focusin', focusinListener);
      focusinListener = null;
      if (firstKeyListener) document.removeEventListener('keydown', firstKeyListener, true);
      firstKeyListener = null;
      detachFirstKeyCancel();
      detachFirstKeyCancel = () => {};
      if (focusinRaf) cancelAnimationFrame(focusinRaf);
      focusinRaf = 0;
      if (focusinTimer) window.clearTimeout(focusinTimer);
      focusinTimer = 0;
    };
    const removeResize = () => {
      detachResize();
      detachResize = () => {};
    };
    const invalidate = () => {
      if (cancelled) return;
      cancelled = true;
      consumeBonusReturnSnapshot(matching);
      detachCancel();
      removeResize();
      if (raf) cancelAnimationFrame(raf);
      removeFirstKey();
      completeOwnerScroll('bonus-list-return', transitionSeq);
    };
    detachCancel = attachBonusReturnCancelListeners(window, invalidate);

    const selector =
      matching.targetKind === 'bonus'
        ? `[data-bonus-key="${CSS.escape(`${matching.targetCiv}:${matching.targetIdx}`)}"]`
        : `[data-civ-head="${CSS.escape(matching.targetCiv)}"]`;
    const targetIdentity = { kind: matching.targetKind, civ: matching.targetCiv, idx: matching.targetIdx };

    const positionAndFocus = (target: HTMLElement, initial: boolean) => {
      if (initial) window.scrollTo({ top: matching.scrollY, behavior: 'auto' });
      const rect = target.getBoundingClientRect();
      const safeTop = measureBonusStickyBottom(rootRef.current) + 8;
      const safeBottom = window.innerHeight - 8;
      const sameWidth = Math.abs(window.innerWidth - matching.viewportWidth) <= 1;
      if (sameWidth && matching.rowTop >= safeTop - 4 && matching.rowTop + Math.min(rect.height, 44) <= safeBottom) {
        if (Math.abs(rect.top - matching.rowTop) > 1) window.scrollBy(0, rect.top - matching.rowTop);
      } else if (rect.top < safeTop) {
        window.scrollBy(0, rect.top - safeTop);
      } else if (rect.bottom > safeBottom) {
        window.scrollBy(0, rect.bottom - safeBottom);
      }
      if (initial || document.activeElement === document.body || document.activeElement === target) target.focus({ preventScroll: true });
    };

    const correctMissingScroll = () => {
      if (!focusedElement || !rootRef.current) return;
      correctBonusScrollForElements(rootRef.current, missingBonusVisibilityElements(rootRef.current, focusedElement));
    };

    const attachActiveResize = (root: HTMLElement) => {
      removeResize();
      const onResize = () => {
        if (cancelled || activeReturnSession !== session || !focusedElement || !rootRef.current) return;
        if (phase === 'missing-focus' || phase === 'missing-correct') correctMissingScroll();
      };
      const visual = window.visualViewport;
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
      const filterEl = root.querySelector<HTMLElement>('.bon-filter');
      const filterMainEl = root.querySelector<HTMLElement>('.bon-filter-main');
      const headerEl = document.querySelector<HTMLElement>('header.topbar');
      for (const el of [headerEl, filterEl, filterMainEl]) {
        if (el && getComputedStyle(el).display !== 'contents') ro?.observe(el);
      }
      visual?.addEventListener('resize', onResize);
      window.addEventListener('resize', onResize);
      detachResize = () => {
        ro?.disconnect();
        visual?.removeEventListener('resize', onResize);
        window.removeEventListener('resize', onResize);
      };
    };

    const finish = (withFirstKeyAvoidance: boolean) => {
      if (cancelled || phase === 'done') return;
      phase = 'done';
      consumeBonusReturnSnapshot(matching);
      detachCancel();
      removeResize();
      completeOwnerScroll('bonus-list-return', transitionSeq);
      if (!withFirstKeyAvoidance || !focusedElement || !rootRef.current) return;
      firstKeyActive = true;
      const cancelOther = () => removeFirstKey();
      const onBlur = () => {
        if (!firstKeyExpected) removeFirstKey();
      };
      focusedElement.addEventListener('blur', onBlur, { once: true });
      const nonKeyCancel = (event: Event) => {
        if (event.type !== 'keydown') removeFirstKey();
      };
      for (const type of BONUS_RETURN_CANCEL_EVENTS) {
        if (type !== 'keydown') window.addEventListener(type, nonKeyCancel, { passive: true, capture: true });
      }
      detachFirstKeyCancel = () => {
        focusedElement?.removeEventListener('blur', onBlur);
        for (const type of BONUS_RETURN_CANCEL_EVENTS) {
          if (type !== 'keydown') window.removeEventListener(type, nonKeyCancel, { capture: true });
        }
      };
      firstKeyListener = (event: KeyboardEvent) => {
        if (!firstKeyActive) return;
        if (event.key === 'Shift') return;
        if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) {
          cancelOther();
          return;
        }
        firstKeyExpected = true;
        if (firstKeyListener) document.removeEventListener('keydown', firstKeyListener, true);
        firstKeyListener = null;
        focusinTimer = window.setTimeout(() => {
          if (firstKeyExpected) removeFirstKey();
        }, 0);
      };
      focusinListener = (event: FocusEvent) => {
        if (!firstKeyExpected) return;
        const next = event.target;
        firstKeyExpected = false;
        if (focusinListener) document.removeEventListener('focusin', focusinListener);
        focusinListener = null;
        if (focusinTimer) window.clearTimeout(focusinTimer);
        focusinTimer = 0;
        if (!(next instanceof HTMLElement) || next === focusedElement || !rootRef.current?.contains(next)) {
          removeFirstKey();
          return;
        }
        detachFirstKeyCancel();
        detachFirstKeyCancel = attachBonusReturnCancelListeners(window, removeFirstKey);
        focusinRaf = requestAnimationFrame(() => {
          focusinRaf = 0;
          removeFirstKey();
          if (!cancelled && activeReturnSession === session && rootRef.current && document.activeElement === next) {
            correctBonusScrollForElements(rootRef.current, [{ element: next, focusFrame: true }]);
          }
        });
      };
      document.addEventListener('keydown', firstKeyListener, true);
      document.addEventListener('focusin', focusinListener);
    };

    const step = () => {
      if (cancelled || activeReturnSession !== session || phase === 'done') return;
      const root = rootRef.current;
      if (!root) {
        raf = requestAnimationFrame(step);
        return;
      }
      if (!bonusReturnFiltersMatch(matching, { q, cat, lv })) {
        waitFrames += 1;
        if (waitFrames > 8) invalidate();
        else raf = requestAnimationFrame(step);
        return;
      }

      const target = root.querySelector<HTMLElement>(selector);
      const presence = getTargetPresenceRef.current?.(targetIdentity);
      if ((presence === true || presence === undefined) && target) {
        if (phase === 'pending') {
          positionAndFocus(target, true);
          phase = 'row-verify';
          raf = requestAnimationFrame(step);
        } else if (phase === 'row-verify') {
          positionAndFocus(target, false);
          finish(false);
        }
        return;
      }
      if (presence !== false) {
        waitFrames += 1;
        if (waitFrames > 8) invalidate();
        else raf = requestAnimationFrame(step);
        return;
      }

      if (phase === 'pending') {
        setReturnNotice(RETURN_NOTICE_TEXT);
        phase = 'missing-notice';
        raf = requestAnimationFrame(step);
        return;
      }
      if (phase === 'missing-notice') {
        if (!root.querySelector('[data-bon-return="true"]')) {
          raf = requestAnimationFrame(step);
          return;
        }
        const count = document.getElementById('bcnt');
        const input = document.getElementById('bq');
        focusedElement = focusBonusReturnCountOrInput(
          count,
          input instanceof HTMLInputElement ? input : null,
          (element) => document.activeElement === element,
        );
        if (!focusedElement) {
          finish(false);
          return;
        }
        unmarkFocus = markReturnFocus(focusedElement);
        attachActiveResize(root);
        phase = 'missing-focus';
        raf = requestAnimationFrame(step);
        return;
      }
      if (phase === 'missing-focus') {
        correctMissingScroll();
        phase = 'missing-correct';
        raf = requestAnimationFrame(step);
        return;
      }
      if (phase === 'missing-correct') {
        correctMissingScroll();
        finish(true);
      }
    };

    raf = requestAnimationFrame(step);
    return () => {
      if (!cancelled && phase !== 'done') {
        queueMicrotask(() => {
          if (activeReturnSession === session) consumeBonusReturnSnapshot(matching);
        });
      }
      if (raf) cancelAnimationFrame(raf);
      detachCancel();
      removeResize();
      removeFirstKey();
      unmarkFocus?.();
    };
  }, [location.key, location.pathname, location.search, matching, q, cat, lv, rootRef, completeOwnerScroll, isTransitionCancelled, transitionSeq]);

  const captureRowClick = useCallback(
    (target: { kind: 'bonus' | 'civ'; civ: string; idx: string; destinationPath: string }) => (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const source = currentRoute.current;
      const stampedKey = source.key === 'default' ? (readReturnHistoryEntry().key ?? markReturnHistoryEntry().key) : source.key;
      const history = window.history.state as HistoryState | null;
      const urlQ = new URLSearchParams(source.search).get('q');
      if (urlQ !== null) markAppliedBonusIncomingKey(`${stampedKey}:${urlQ}`);
      const snapshot: BonusListReturnSnapshot = {
        sourceKey: stampedKey,
        sourcePath: source.pathname,
        sourceSearch: source.search,
        sourceIdx: typeof history?.idx === 'number' ? history.idx : null,
        ...(getFiltersRef.current?.() ?? filtersRef.current),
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
    },
    [],
  );

  return {
    ownsRestore: Boolean(matching && !isBonusReturnSnapshotConsumed(matching)),
    captureRowClick,
    returnNotice,
    clearReturnNotice: () => setReturnNotice(''),
  };
}
