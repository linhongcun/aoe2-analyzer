import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import type { TreeEntityKind, TreePreviewTriggerKind } from '../../../domain/treePreview';
import { usePreviousHistoryEntry } from '../../../shared/utils/navigationEntry';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../../../shared/utils/returnHistoryEntry';
import { useRouteScrollContext } from '../../../shared/utils/routeScrollOwner';
import {
  computeTreeAxisCorrection,
  matchesTreeNodeReturn,
  type TreeHistoryState,
  type TreeNodeReturnSnapshot,
  type TreeReturnRouteIdentity,
} from '../logic/treeReturn';

const snapshots: TreeNodeReturnSnapshot[] = [];
const consumedSnapshots = new WeakSet<TreeNodeReturnSnapshot>();
const USER_INTERRUPT_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export interface TreeNodeCaptureInput {
  nodeKey: string;
  triggerKind: TreePreviewTriggerKind;
  bid: number | null;
  row: number | null;
  col: number | null;
  entityKind: TreeEntityKind;
  entityId: number;
  destinationPath: string;
}

function measureSafeTop(): number {
  let bottom = 0;
  for (const selector of ['header.topbar', 'nav.civ-chapters']) {
    const rect = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
    if (rect && Number.isFinite(rect.bottom)) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom + 4;
}

function findTreeTarget(scroller: HTMLElement | null, snapshot: TreeNodeReturnSnapshot): HTMLElement | null {
  if (snapshot.triggerKind === 'header' && snapshot.bid !== null) {
    return scroller?.querySelector<HTMLElement>(`a.tbld[data-bid="${snapshot.bid}"]`) ?? null;
  }
  if (snapshot.triggerKind === 'cell') {
    return scroller?.querySelector<HTMLElement>(`a.tcell[data-preview-key="${CSS.escape(snapshot.nodeKey)}"]`) ?? null;
  }
  return document.querySelector<HTMLElement>(`.civ-techtree a.tother-link[data-preview-key="${CSS.escape(snapshot.nodeKey)}"]`);
}

export function useTreeNodeReturn(args: {
  civEn: string;
  cmp: string | null;
  scrollerRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  onRestoreCompare: (nextCmp: string) => void;
  onSuppressPreviewFocus: (key: string) => void;
}) {
  const { civEn, cmp, scrollerRef, disabled, onRestoreCompare, onSuppressPreviewFocus } = args;
  const location = useLocation();
  const navigation = useNavigationType();
  const previous = usePreviousHistoryEntry();
  const {
    transitionSeq,
    currentEntryId,
    isTransitionCancelled,
    subscribeTransitionCancel,
    reserveOwner,
    claimOwner,
    releaseReservation,
    completeOwnerScroll,
  } = useRouteScrollContext();
  const resolvedEntryKey = location.key !== 'default' ? location.key : (readReturnHistoryEntry().key ?? location.key);
  const current: TreeReturnRouteIdentity = {
    civ: civEn,
    key: resolvedEntryKey,
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
  };
  const currentRoute = useRef<TreeReturnRouteIdentity>(current);
  const cmpRef = useRef(cmp ?? '');
  const [returnStatus, setReturnStatus] = useState('');

  const matching =
    !disabled && navigation === 'POP'
      ? snapshots.find((snapshot) =>
          matchesTreeNodeReturn(
            snapshot,
            current,
            previous,
            typeof window === 'undefined' ? null : (window.history.state as TreeHistoryState | null),
          ),
        )
      : undefined;

  const [restoredCompareFor, setRestoredCompareFor] = useState<TreeNodeReturnSnapshot | null>(null);
  if (matching && !consumedSnapshots.has(matching) && restoredCompareFor !== matching) {
    setRestoredCompareFor(matching);
    if ((cmp ?? '') !== matching.cmp) onRestoreCompare(matching.cmp);
  }

  useLayoutEffect(() => {
    cmpRef.current = cmp ?? '';
  }, [cmp]);

  useLayoutEffect(() => {
    const entryKey = location.key !== 'default' ? location.key : (readReturnHistoryEntry().key ?? location.key);
    const route: TreeReturnRouteIdentity = {
      civ: civEn,
      key: entryKey,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    };
    if (currentRoute.current.key !== route.key || currentRoute.current.civ !== route.civ) {
      setReturnStatus('');
    }
    currentRoute.current = route;

    if (!matching || consumedSnapshots.has(matching)) {
      if (navigation === 'POP' && !disabled && !matching) releaseReservation('tree-node-return');
      return;
    }
    if (isTransitionCancelled(transitionSeq)) {
      consumedSnapshots.add(matching);
      completeOwnerScroll('tree-node-return', transitionSeq);
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) return;
    claimOwner('tree-node-return', transitionSeq);

    let cancelled = false;
    let settleObserver: ResizeObserver | undefined;
    let settleTimer = 0;
    let maxTimer = 0;
    let rafId = 0;
    let expectedScrollY = matching.scrollY;
    let expectedScrollLeft = matching.scrollLeft;

    const stopSettle = () => {
      if (cancelled) return;
      cancelled = true;
      settleObserver?.disconnect();
      settleObserver = undefined;
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = 0;
      if (maxTimer) window.clearTimeout(maxTimer);
      maxTimer = 0;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      for (const evt of USER_INTERRUPT_EVENTS) window.removeEventListener(evt, stopSettle);
      unsubscribeCancel();
      completeOwnerScroll('tree-node-return', transitionSeq);
    };
    const unsubscribeCancel = subscribeTransitionCancel(transitionSeq, stopSettle);

    const applyPositionAndFocus = (initial: boolean) => {
      if (cancelled) return;
      const activeScroller = scrollerRef.current;
      if (!activeScroller) return;
      const target = findTreeTarget(activeScroller, matching);
      if (!target) {
        if (initial) {
          setReturnStatus('原节点已不可用，已返回科技树。');
          document.getElementById('techtree')?.focus({ preventScroll: true });
        }
        return;
      }

      window.scrollTo({ top: expectedScrollY, behavior: 'instant' });
      if (matching.triggerKind !== 'offcolumn') {
        activeScroller.scrollLeft = expectedScrollLeft;
      }

      const targetRect = target.getBoundingClientRect();
      const scrollerRect = activeScroller.getBoundingClientRect();
      const ageBandWidth = activeScroller.querySelector<HTMLElement>('.tband-age')?.getBoundingClientRect().width ?? 50;
      const safeTop = measureSafeTop();

      if (matching.triggerKind === 'offcolumn') {
        const safeBottom = window.innerHeight - 4;
        if (targetRect.top < safeTop) {
          expectedScrollY = Math.max(0, window.scrollY + (targetRect.top - safeTop));
          window.scrollTo({ top: expectedScrollY, behavior: 'instant' });
        } else if (targetRect.bottom > safeBottom) {
          expectedScrollY = Math.max(0, window.scrollY + (targetRect.bottom - safeBottom));
          window.scrollTo({ top: expectedScrollY, behavior: 'instant' });
        }
      } else {
        const { dx, dy } = computeTreeAxisCorrection({
          targetRect,
          scrollerRect,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          safeTop,
          ageBandWidth,
          isHeader: matching.triggerKind === 'header',
        });
        if (dx !== 0) {
          expectedScrollLeft = Math.max(0, Math.min(activeScroller.scrollWidth - activeScroller.clientWidth, activeScroller.scrollLeft + dx));
          activeScroller.scrollLeft = expectedScrollLeft;
        }
        if (dy !== 0) {
          expectedScrollY = Math.max(0, window.scrollY + dy);
          window.scrollTo({ top: expectedScrollY, behavior: 'instant' });
        }
      }

      if (initial || document.activeElement === document.body || document.activeElement === target) {
        onSuppressPreviewFocus(matching.nodeKey);
        target.focus({ preventScroll: true });
      }
    };

    const scheduleStop = () => {
      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(stopSettle, 350);
    };

    for (const evt of USER_INTERRUPT_EVENTS) window.addEventListener(evt, stopSettle, { passive: true, once: true });

    applyPositionAndFocus(true);
    consumedSnapshots.add(matching);

    rafId = requestAnimationFrame(() => {
      rafId = 0;
      applyPositionAndFocus(false);
    });

    const readRoot = document.querySelector<HTMLElement>('.civ-read');
    if (readRoot && typeof ResizeObserver !== 'undefined') {
      let lastHeight = readRoot.getBoundingClientRect().height;
      settleObserver = new ResizeObserver(() => {
        if (cancelled) return;
        const nextHeight = readRoot.getBoundingClientRect().height;
        if (Math.abs(nextHeight - lastHeight) < 1) {
          scheduleStop();
          return;
        }
        lastHeight = nextHeight;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          applyPositionAndFocus(false);
          scheduleStop();
        });
      });
      settleObserver.observe(readRoot);
      scheduleStop();
      maxTimer = window.setTimeout(stopSettle, 1800);
    } else {
      scheduleStop();
    }

    return () => stopSettle();
  }, [
    civEn,
    claimOwner,
    completeOwnerScroll,
    disabled,
    isTransitionCancelled,
    location.hash,
    location.key,
    location.pathname,
    location.search,
    matching,
    navigation,
    onSuppressPreviewFocus,
    releaseReservation,
    scrollerRef,
    subscribeTransitionCancel,
    transitionSeq,
  ]);

  const captureNodeReturn = useCallback(
    (input: TreeNodeCaptureInput) => {
      const source = currentRoute.current;
      const stampedKey = source.key === 'default' ? (readReturnHistoryEntry().key ?? markReturnHistoryEntry().key) : source.key;
      const history = window.history.state as TreeHistoryState | null;
      const sourceIdx = typeof history?.idx === 'number' ? history.idx : null;
      reserveOwner({
        ownerId: 'tree-node-return',
        mode: 'return-pop',
        sourceEntryId: currentEntryId,
        sourcePageKey: `detail:civ:${source.civ.toLowerCase()}`,
      });
      const snapshot: TreeNodeReturnSnapshot = {
        sourceKey: stampedKey,
        sourcePath: `/civ/${source.civ}`,
        sourceSearch: source.search,
        sourceHash: '#techtree',
        sourceIdx,
        civ: source.civ,
        cmp: cmpRef.current,
        nodeKey: input.nodeKey,
        triggerKind: input.triggerKind,
        bid: input.bid,
        row: input.row,
        col: input.col,
        entityKind: input.entityKind,
        entityId: input.entityId,
        destinationPath: input.destinationPath,
        scrollY: window.scrollY,
        scrollLeft: scrollerRef.current?.scrollLeft ?? 0,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      };
      const existing = snapshots.findIndex((item) => item.sourceKey === snapshot.sourceKey);
      if (existing >= 0) snapshots.splice(existing, 1);
      snapshots.push(snapshot);
      if (snapshots.length > 12) snapshots.shift();
    },
    [currentEntryId, reserveOwner, scrollerRef],
  );

  return { captureNodeReturn, returnStatus };
}
