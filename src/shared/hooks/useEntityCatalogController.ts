import { useCallback, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { resolveCatalogSelection, transitionCatalogViewport } from '../utils/catalogSelection';
import { findFirstVisibleEntityId, focusCatalogFallback, measureCatalogStickyBottom } from '../utils/entityCatalogDom';
import {
  captureEntityReturnSnapshot,
  makeEntityReturnState,
  readEntityReturnSnapshots,
  resolveEntityReturnRequest,
  type EntityCatalogKind,
} from '../utils/entityCatalogReturn';
import { markReturnHistoryEntry, readReturnHistoryEntry } from '../utils/returnHistoryEntry';
import { useClaimRouteScroll } from '../utils/routeScrollOwner';
import { useSticky } from '../utils/sticky';
import {
  getEntityDesktopSnapshot,
  useEntityCatalogHotkeys,
  useEntityCatalogReturnRestore,
  useEntityCompactFocusGuard,
  useEntityDesktopSideBySide,
  useEntityDrawerLock,
  useEntityPanelFocus,
  useEntityStickyLayout,
} from './useEntityCatalog';

export interface EntityCatalogControllerOptions<TItem> {
  readonly catalog: EntityCatalogKind;
  readonly viewStorageKey: string;
  readonly defaultView?: 'grid' | 'compact';
  readonly items: readonly TItem[];
  readonly getItemId: (item: TItem) => string;
  readonly getItemLabel?: (item: TItem) => string;
  readonly blockedOrLoading: boolean;
  readonly canonicalShareSearch: string;
  readonly gridId: string;
  readonly itemAttr: string;
  readonly nameLinkSelector: string;
  readonly previewButtonSelector: string;
  readonly suppressPreview?: boolean;
  readonly extraModalOpen?: boolean;
  readonly onViewportTransition?: (isDesktop: boolean) => void;
  readonly onRestoreTarget?: (entityId: string, actualUnitId?: number) => void;
  readonly onRestoreMissing?: () => void;
}

export interface EntityCatalogController<TItem> {
  readonly isDesktop: boolean;
  readonly view: 'grid' | 'compact';
  readonly setView: (next: 'grid' | 'compact') => void;
  readonly toggleMobileView: () => void;
  readonly selectedId: string | null;
  readonly activeItem: TItem | null;
  readonly previewOpen: boolean;
  readonly hasSidePanel: boolean;
  readonly narrowModalOpen: boolean;
  readonly returnTargetId: string | null;
  readonly liveNotice: string;
  readonly setLiveNotice: (notice: string) => void;
  readonly openPreview: (id: string, fromKeyboard: boolean) => void;
  readonly closePreview: () => void;
  readonly captureReturn: (entityId: string, actualUnitId?: number) => string;
  readonly openDetail: (entityId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>, actualUnitId?: number) => void;
  readonly openTool: (entityId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>, actualUnitId?: number) => void;
  readonly scheduleFocusGuard: () => void;
  readonly rootRef: RefObject<HTMLElement>;
  readonly searchRef: RefObject<HTMLInputElement>;
  readonly resultsHeadingRef: RefObject<HTMLHeadingElement>;
  readonly toggleRef: RefObject<HTMLButtonElement>;
  readonly panelRef: RefObject<HTMLDivElement>;
  readonly previewPanelRef: RefObject<HTMLElement>;
  readonly previewCloseRef: RefObject<HTMLButtonElement>;
}

const escapeAttr = (value: string): string =>
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/["\\]/g, '\\$&');
const isPrimaryClick = (event: ReactMouseEvent<HTMLAnchorElement>): boolean =>
  !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** 泛型百科目录页控制器：收口桌面/窄屏切换、选中回退播报、回程快照定位、抽屉锁滚动、快捷键与焦点回收。 */
export function useEntityCatalogController<TItem>(opts: EntityCatalogControllerOptions<TItem>): EntityCatalogController<TItem> {
  const {
    catalog, viewStorageKey, defaultView = 'compact', items, getItemId, getItemLabel, blockedOrLoading,
    canonicalShareSearch, gridId, itemAttr, nameLinkSelector, previewButtonSelector,
    suppressPreview = false, extraModalOpen = false, onViewportTransition, onRestoreTarget, onRestoreMissing,
  } = opts;
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const isDesktop = useEntityDesktopSideBySide();
  const [view, setView] = useSticky<'grid' | 'compact'>(viewStorageKey, defaultView);
  const [liveNotice, setLiveNotice] = useState('');
  const { key: sourceKey, idx: sourceIdx } = readReturnHistoryEntry();
  const restoreRequest = useMemo(
    () => resolveEntityReturnRequest({ catalog, state: location.state, navigationType, locationKey: location.key, locationSearch: location.search, sourceKey, sourceIdx, snapshots: readEntityReturnSnapshots() }),
    [catalog, location.key, location.search, location.state, navigationType, sourceKey, sourceIdx],
  );
  useClaimRouteScroll(Boolean(restoreRequest), 'entity-catalog-return');
  const [selectedId, setSelectedId] = useState<string | null>(() => restoreRequest?.entityId ?? null);
  const [previewIntentOpen, setPreviewIntentOpen] = useState<boolean>(() => (restoreRequest ? false : getEntityDesktopSnapshot()));
  const [userClosed, setUserClosed] = useState<boolean>(() => Boolean(restoreRequest));
  const [returnTargetId, setReturnTargetId] = useState<string | null>(null);
  const [observedDesktop, setObservedDesktop] = useState(isDesktop);
  const [lastKnownSelectedId, setLastKnownSelectedId] = useState<string | null>(null);

  if (observedDesktop !== isDesktop) {
    setObservedDesktop(isDesktop);
    const next = transitionCatalogViewport(observedDesktop, isDesktop, { selectedId, previewOpen: previewIntentOpen, userClosed });
    setSelectedId(next.selectedId);
    setPreviewIntentOpen(next.previewOpen);
    setUserClosed(next.userClosed);
    onViewportTransition?.(isDesktop);
  }

  const selection = resolveCatalogSelection(items, getItemId, {
    selectedId, previewOpen: previewIntentOpen, userClosed, isDesktop, blockedOrLoading,
  });

  if (blockedOrLoading || items.length === 0) {
    if (selectedId !== null) setSelectedId(null);
    if (lastKnownSelectedId !== null) setLastKnownSelectedId(null);
    if (returnTargetId !== null) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen) setPreviewIntentOpen(false);
  } else {
    if (selection.selectedId !== selectedId) {
      const wasTracked = selectedId !== null && selectedId === lastKnownSelectedId;
      const stillExists = selectedId !== null && items.some((item) => getItemId(item) === selectedId);
      if (wasTracked && !stillExists) {
        const nextItem = items.find((item) => getItemId(item) === selection.selectedId);
        const nextLabel = nextItem && getItemLabel ? getItemLabel(nextItem) : '';
        setLiveNotice(nextLabel ? `原选项已不在结果中，已选中${nextLabel}。` : '原选项已不在结果中。');
      }
      setSelectedId(selection.selectedId);
    }
    if (selection.selectedId !== lastKnownSelectedId) setLastKnownSelectedId(selection.selectedId);
    if (returnTargetId && !items.some((item) => getItemId(item) === returnTargetId)) setReturnTargetId(null);
    if (!isDesktop && previewIntentOpen && !selection.selectedId) setPreviewIntentOpen(false);
  }

  const activeItem = selection.selectedId ? (items.find((item) => getItemId(item) === selection.selectedId) ?? null) : null;
  const previewOpen = !suppressPreview && selection.previewOpen && activeItem !== null;
  const hasSidePanel = isDesktop && previewOpen;
  const narrowModalOpen = !isDesktop && (previewOpen || extraModalOpen);

  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previewPanelRef = useRef<HTMLElement>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const focusPreviewCloseRef = useRef(false);

  useEntityDrawerLock(narrowModalOpen);
  useEntityStickyLayout(rootRef);
  useEntityCompactFocusGuard(rootRef);

  const cardSelector = useCallback((id: string) => `#${gridId} [${itemAttr}="${escapeAttr(id)}"]`, [gridId, itemAttr]);

  const scheduleFocusGuard = useCallback(() => {
    window.requestAnimationFrame(() => {
      const cur = document.activeElement;
      if (!cur || cur === document.body || cur === document.documentElement) {
        focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
      }
    });
  }, []);

  const captureReturn = useCallback(
    (entityId: string, actualUnitId?: number): string => {
      const entry = markReturnHistoryEntry();
      const card = rootRef.current?.querySelector<HTMLElement>(cardSelector(entityId));
      captureEntityReturnSnapshot({
        id: entry.key, sourceKey: entry.key, sourceIdx: entry.idx, catalog, search: canonicalShareSearch,
        entityId, actualUnitId, listView: view, scrollY: window.scrollY,
        cardTop: card ? card.getBoundingClientRect().top : undefined,
        viewportWidth: window.innerWidth, viewportHeight: window.innerHeight,
      });
      return entry.key;
    },
    [canonicalShareSearch, cardSelector, catalog, view],
  );

  const openDetail = useCallback(
    (entityId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>, actualUnitId?: number) => {
      if (!isPrimaryClick(event)) return;
      event.preventDefault();
      navigate(to, { state: makeEntityReturnState({ originId: captureReturn(entityId, actualUnitId), catalog, entityId, actualUnitId }) });
    },
    [captureReturn, catalog, navigate],
  );

  const openTool = useCallback(
    (entityId: string, to: string, event: ReactMouseEvent<HTMLAnchorElement>, actualUnitId?: number) => {
      if (!isPrimaryClick(event)) return;
      event.preventDefault();
      captureReturn(entityId, actualUnitId);
      navigate(to);
    },
    [captureReturn, navigate],
  );

  const openPreview = useCallback((id: string, fromKeyboard: boolean) => {
    focusPreviewCloseRef.current = fromKeyboard || !isDesktop;
    setSelectedId(id);
    setReturnTargetId(null);
    setUserClosed(false);
    setPreviewIntentOpen(true);
  }, [isDesktop]);

  const closePreview = useCallback(() => {
    const restoreId = selection.selectedId;
    setUserClosed(true);
    setPreviewIntentOpen(false);
    window.requestAnimationFrame(() => {
      const btn = restoreId ? rootRef.current?.querySelector<HTMLButtonElement>(`${cardSelector(restoreId)} ${previewButtonSelector}`) : null;
      if (btn && btn.isConnected && btn.getClientRects().length > 0) btn.focus({ preventScroll: true });
      else focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
    });
  }, [cardSelector, previewButtonSelector, selection.selectedId]);

  const hasEntity = useCallback((id: string) => items.some((item) => getItemId(item) === id), [items, getItemId]);
  const handleRestoreMissing = useCallback(() => {
    setReturnTargetId(null);
    if (!isDesktop) { setSelectedId(null); setPreviewIntentOpen(false); }
    onRestoreMissing?.();
  }, [isDesktop, onRestoreMissing]);
  const handleRestoreTarget = useCallback((entityId: string, actualUnitId?: number) => {
    setPreviewIntentOpen(false);
    setUserClosed(true);
    setSelectedId(entityId);
    setReturnTargetId(entityId);
    onRestoreTarget?.(entityId, actualUnitId);
  }, [onRestoreTarget]);

  useEntityCatalogReturnRestore({
    restoreRequest, blockedOrLoading, hasEntity, cardSelector, linkSelector: nameLinkSelector,
    view, setView, isDesktop, rootRef, searchRef, resultsHeadingRef,
    onRestoreMissing: handleRestoreMissing, onRestoreTarget: handleRestoreTarget,
  });
  useEntityPanelFocus({ rootRef, previewOpen, selectedId: selection.selectedId, isDesktop, focusPreviewCloseRef, previewPanelRef, closeBtnRef: previewCloseRef });
  useEntityCatalogHotkeys({ previewOpen, narrowModalOpen, searchRef, closePreview });

  const toggleMobileView = useCallback(() => {
    const anchorId = findFirstVisibleEntityId(rootRef.current, `#${gridId} [${itemAttr}]`, itemAttr);
    setView(view === 'grid' ? 'compact' : 'grid');
    if (!anchorId) return;
    window.requestAnimationFrame(() => {
      const card = rootRef.current?.querySelector<HTMLElement>(cardSelector(anchorId));
      if (!card) return;
      window.scrollTo({ top: Math.max(0, window.scrollY + card.getBoundingClientRect().top - measureCatalogStickyBottom(rootRef.current, false) - 8), behavior: 'auto' });
    });
  }, [cardSelector, gridId, itemAttr, setView, view]);

  return {
    isDesktop, view, setView, toggleMobileView, selectedId: selection.selectedId, activeItem, previewOpen, hasSidePanel, narrowModalOpen,
    returnTargetId, liveNotice, setLiveNotice, openPreview, closePreview, captureReturn, openDetail, openTool, scheduleFocusGuard,
    rootRef, searchRef, resultsHeadingRef, toggleRef, panelRef, previewPanelRef, previewCloseRef,
  };
}
