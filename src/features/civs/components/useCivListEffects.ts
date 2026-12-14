import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Civ } from '../../../domain/types';
import { CATALOG_SIDE_BY_SIDE_QUERY } from '../../../shared/utils/catalogSelection';
import {
  consumeStoredCivBrowseReturnSnapshot,
  type CivBrowseRestoreRequest,
} from '../logic/browseReturnSnapshot';
import {
  ensurePanelHeaderVisible,
  focusFallbackControl,
  isTopOverlayActive,
  measureTopbarHeight,
  refineReturnedCardPosition,
  restoreReturnedCardPosition,
} from './civBrowseDom';

export function getDesktopSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(CATALOG_SIDE_BY_SIDE_QUERY).matches;
}

export function useDesktopSideBySide(): boolean {
  const [desktop, setDesktop] = useState<boolean>(getDesktopSnapshot);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(CATALOG_SIDE_BY_SIDE_QUERY);
    const sync = () => setDesktop(getDesktopSnapshot());
    if (typeof media.addEventListener === 'function') media.addEventListener('change', sync);
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      if (typeof media.removeEventListener === 'function') media.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);
  return desktop;
}

export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [locked]);
}

export function useStickyFilterToolbar(rootRef: RefObject<HTMLElement>, isDesktop: boolean, layoutDeps: string): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const syncSticky = () => {
      const slot = root.querySelector<HTMLElement>('.cat-toolbar-slot');
      const card = slot?.querySelector<HTMLElement>('.cat-filter-card');
      const headerH = measureTopbarHeight();
      root.style.setProperty('--civ-header-h', `${headerH}px`);
      if (!isDesktop || !slot || !card) {
        slot?.classList.remove('is-sticky-toolbar');
        root.style.setProperty('--civ-sticky-top', `${headerH + 16}px`);
        return;
      }
      const cardH = Math.ceil(card.getBoundingClientRect().height);
      const shouldStick = cardH > 0 && cardH <= 235 && window.innerHeight - headerH - cardH > 548;
      slot.classList.toggle('is-sticky-toolbar', shouldStick);
      root.style.setProperty('--civ-sticky-top', `${shouldStick ? headerH + 4 + cardH + 12 : headerH + 16}px`);
    };
    syncSticky();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSticky) : null;
    const card = root.querySelector<HTMLElement>('.cat-filter-card');
    const header = document.querySelector<HTMLElement>('header.topbar');
    if (ro && card) ro.observe(card);
    if (ro && header) ro.observe(header);
    window.addEventListener('resize', syncSticky, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncSticky);
    };
  }, [rootRef, isDesktop, layoutDeps]);
}

export function useCivListHotkeys(args: {
  filterOpen: boolean;
  detailOpen: boolean;
  narrowModalOpen: boolean;
  searchRef: RefObject<HTMLInputElement>;
  closeFilterPanel: () => void;
  closePreviewPanel: () => void;
}): void {
  const { filterOpen, detailOpen, narrowModalOpen, searchRef, closeFilterPanel, closePreviewPanel } = args;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isTopOverlayActive()) return;
      if (event.key === 'Escape') {
        if (filterOpen) {
          event.preventDefault();
          closeFilterPanel();
          return;
        }
        if (detailOpen) {
          event.preventDefault();
          closePreviewPanel();
          return;
        }
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || narrowModalOpen) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [filterOpen, detailOpen, narrowModalOpen, searchRef, closeFilterPanel, closePreviewPanel]);
}

export function useCivPanelFocus(args: {
  filterOpen: boolean;
  detailOpen: boolean;
  activeSelectedEn: string | null;
  isDesktop: boolean;
  focusOptionSearchRef: { current: boolean };
  focusPreviewCloseRef: { current: boolean };
  filterPanelRef: RefObject<HTMLElement>;
  filterCloseRef: RefObject<HTMLButtonElement>;
  previewPanelRef: RefObject<HTMLElement>;
  detailCloseRef: RefObject<HTMLButtonElement>;
}): void {
  const {
    filterOpen,
    detailOpen,
    activeSelectedEn,
    isDesktop,
    focusOptionSearchRef,
    focusPreviewCloseRef,
    filterPanelRef,
    filterCloseRef,
    previewPanelRef,
    detailCloseRef,
  } = args;

  useEffect(() => {
    if (!filterOpen) return;
    const wantSearch = focusOptionSearchRef.current;
    focusOptionSearchRef.current = false;
    window.requestAnimationFrame(() => {
      ensurePanelHeaderVisible(filterPanelRef.current, isDesktop);
      const target = wantSearch ? document.querySelector<HTMLInputElement>('#option-search') : filterCloseRef.current;
      target?.focus({ preventScroll: true });
    });
  }, [filterOpen, isDesktop, focusOptionSearchRef, filterPanelRef, filterCloseRef]);

  useEffect(() => {
    if (!detailOpen || !focusPreviewCloseRef.current) return;
    focusPreviewCloseRef.current = false;
    window.requestAnimationFrame(() => {
      ensurePanelHeaderVisible(previewPanelRef.current, isDesktop);
      detailCloseRef.current?.focus({ preventScroll: true });
    });
  }, [detailOpen, activeSelectedEn, isDesktop, focusPreviewCloseRef, previewPanelRef, detailCloseRef]);
}

export function useCivReturnRestore(args: {
  restoreRequest: CivBrowseRestoreRequest | null;
  unverified: boolean;
  visibleCivs: readonly Civ[];
  view: 'grid' | 'compact';
  setView: (next: 'grid' | 'compact') => void;
  isDesktop: boolean;
  rootRef: RefObject<HTMLElement>;
  searchRef: RefObject<HTMLInputElement>;
  resultsHeadingRef: RefObject<HTMLHeadingElement>;
  onRestoreMissing: () => void;
  onRestoreTarget: (targetCiv: string) => void;
}): void {
  const {
    restoreRequest,
    unverified,
    visibleCivs,
    view,
    setView,
    isDesktop,
    rootRef,
    searchRef,
    resultsHeadingRef,
    onRestoreMissing,
    onRestoreTarget,
  } = args;
  const consumedKeysRef = useRef(new Set<string>());

  useEffect(() => {
    if (!restoreRequest || unverified || consumedKeysRef.current.has(restoreRequest.key)) return;
    const expectedView = restoreRequest.snapshot?.listView;
    const targetCiv = restoreRequest.targetCiv;
    const finishConsume = () => {
      consumedKeysRef.current.add(restoreRequest.key);
      if (restoreRequest.originId) consumeStoredCivBrowseReturnSnapshot(restoreRequest.originId);
    };

    if (expectedView && expectedView !== view) {
      const frame = window.requestAnimationFrame(() => setView(expectedView));
      return () => window.cancelAnimationFrame(frame);
    }

    if (!visibleCivs.some((civ) => civ.en === targetCiv)) {
      const frame = window.requestAnimationFrame(() => {
        if (consumedKeysRef.current.has(restoreRequest.key)) return;
        finishConsume();
        onRestoreMissing();
        const firstLink = document.querySelector<HTMLElement>('#grid .card .civ-card-link');
        if (firstLink) firstLink.focus({ preventScroll: true });
        else focusFallbackControl(rootRef.current, searchRef.current, resultsHeadingRef.current);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      if (consumedKeysRef.current.has(restoreRequest.key)) return;
      const card = document.querySelector<HTMLElement>(`#grid .card[data-civ="${CSS.escape(targetCiv)}"]`);
      const link = card?.querySelector<HTMLAnchorElement>('.civ-card-link');
      if (!card || !link) return;
      finishConsume();
      onRestoreTarget(targetCiv);
      restoreReturnedCardPosition(card, restoreRequest.snapshot, view, isDesktop);
      link.focus({ preventScroll: true });
      raf2 = window.requestAnimationFrame(() => {
        const settledCard = document.querySelector<HTMLElement>(`#grid .card[data-civ="${CSS.escape(targetCiv)}"]`);
        const settledLink = settledCard?.querySelector<HTMLAnchorElement>('.civ-card-link');
        if (settledCard) refineReturnedCardPosition(settledCard, restoreRequest.snapshot, view, isDesktop);
        settledLink?.focus({ preventScroll: true });
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [restoreRequest, unverified, visibleCivs, view, setView, isDesktop, rootRef, searchRef, resultsHeadingRef, onRestoreMissing, onRestoreTarget]);
}
