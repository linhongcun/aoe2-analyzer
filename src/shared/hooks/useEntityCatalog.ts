import { useEffect, useRef, useState, type RefObject } from 'react';
import { CATALOG_SIDE_BY_SIDE_QUERY } from '../utils/catalogSelection';
import {
  ensureCatalogPanelVisible,
  focusCatalogFallback,
  isCatalogOverlayActive,
  measureTopbarHeight,
  refineEntityCardPosition,
  restoreEntityCardPosition,
} from '../utils/entityCatalogDom';
import { consumeEntityReturnSnapshot, type EntityCatalogRestoreRequest } from '../utils/entityCatalogReturn';

export function getEntityDesktopSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(CATALOG_SIDE_BY_SIDE_QUERY).matches;
}

export function useEntityDesktopSideBySide(): boolean {
  const [desktop, setDesktop] = useState<boolean>(getEntityDesktopSnapshot);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(CATALOG_SIDE_BY_SIDE_QUERY);
    const sync = () => setDesktop(getEntityDesktopSnapshot());
    if (typeof media.addEventListener === 'function') media.addEventListener('change', sync);
    window.addEventListener('resize', sync, { passive: true });
    return () => {
      if (typeof media.removeEventListener === 'function') media.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, []);
  return desktop;
}

/** 窄屏抽屉打开时锁滚动并给页面根加 inert，保持挂在根外的抽屉与弹层选择器可交互。 */
export function useEntityDrawerLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    const appRoot = document.getElementById('root') as (HTMLElement & { inert: boolean }) | null;
    const prevInert = appRoot ? appRoot.inert : false;
    document.body.style.overflow = 'hidden';
    if (appRoot) appRoot.inert = true;
    return () => {
      document.body.style.overflow = prevOverflow;
      if (appRoot) appRoot.inert = prevInert;
    };
  }, [locked]);
}

/**
 * 桌面并排吸顶工具栏与右栏起始偏移计算：
 * 视口高度 >= H + F + 482 时筛选卡吸顶于 H + 6，右栏起于 H + F + 20；否则随页滚动，右栏起于 H + 12。
 */
export function useEntityStickyLayout(rootRef: RefObject<HTMLElement>, isDesktop: boolean, layoutDeps: string): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const syncSticky = () => {
      const slot = root.querySelector<HTMLElement>('.cat-toolbar-slot');
      const card = slot?.querySelector<HTMLElement>('.cat-filter-card');
      const headerH = measureTopbarHeight();
      root.style.setProperty('--ec-header-h', `${headerH}px`);
      root.style.setProperty('--ec-toolbar-sticky-top', `${headerH + 6}px`);
      if (!isDesktop || !slot || !card) {
        slot?.classList.remove('is-sticky-toolbar');
        root.style.setProperty('--ec-aside-top', `${headerH + 12}px`);
        return;
      }
      const cardH = Math.ceil(card.getBoundingClientRect().height);
      const shouldStick = cardH > 0 && window.innerHeight >= headerH + cardH + 482;
      slot.classList.toggle('is-sticky-toolbar', shouldStick);
      root.style.setProperty('--ec-aside-top', `${shouldStick ? headerH + cardH + 20 : headerH + 12}px`);
    };
    syncSticky();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSticky) : null;
    const card = root.querySelector<HTMLElement>('.cat-filter-card');
    const header = document.querySelector<HTMLElement>('header.topbar');
    if (ro && card) ro.observe(card);
    if (ro && header) ro.observe(header);
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      void document.fonts.ready.then(syncSticky);
    }
    window.addEventListener('resize', syncSticky, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncSticky);
    };
  }, [rootRef, isDesktop, layoutDeps]);
}

export function useEntityCatalogHotkeys(args: {
  previewOpen: boolean;
  narrowModalOpen: boolean;
  searchRef: RefObject<HTMLInputElement>;
  closePreview: () => void;
}): void {
  const { previewOpen, narrowModalOpen, searchRef, closePreview } = args;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isCatalogOverlayActive()) return;
      if (event.key === 'Escape') {
        if (previewOpen) {
          event.preventDefault();
          closePreview();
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
  }, [previewOpen, narrowModalOpen, searchRef, closePreview]);
}

export function useEntityPanelFocus(args: {
  rootRef: RefObject<HTMLElement>;
  previewOpen: boolean;
  selectedId: string | null;
  isDesktop: boolean;
  focusPreviewCloseRef: { current: boolean };
  previewPanelRef: RefObject<HTMLElement>;
  closeBtnRef: RefObject<HTMLButtonElement>;
}): void {
  const { rootRef, previewOpen, selectedId, isDesktop, focusPreviewCloseRef, previewPanelRef, closeBtnRef } = args;
  useEffect(() => {
    if (!previewOpen || !focusPreviewCloseRef.current) return;
    focusPreviewCloseRef.current = false;
    window.requestAnimationFrame(() => {
      ensureCatalogPanelVisible(rootRef.current, previewPanelRef.current, isDesktop);
      closeBtnRef.current?.focus({ preventScroll: true });
    });
  }, [rootRef, previewOpen, selectedId, isDesktop, focusPreviewCloseRef, previewPanelRef, closeBtnRef]);
}

export function useEntityCatalogReturnRestore(args: {
  restoreRequest: EntityCatalogRestoreRequest | null;
  blockedOrLoading: boolean;
  hasEntity: (entityId: string) => boolean;
  cardSelector: (entityId: string) => string;
  linkSelector: string;
  view: 'grid' | 'compact';
  setView: (next: 'grid' | 'compact') => void;
  isDesktop: boolean;
  rootRef: RefObject<HTMLElement>;
  searchRef: RefObject<HTMLInputElement>;
  resultsHeadingRef: RefObject<HTMLHeadingElement>;
  onRestoreMissing: () => void;
  onRestoreTarget: (entityId: string, actualUnitId?: number) => void;
}): void {
  const {
    restoreRequest,
    blockedOrLoading,
    hasEntity,
    cardSelector,
    linkSelector,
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
    if (!restoreRequest || blockedOrLoading || consumedKeysRef.current.has(restoreRequest.key)) return;
    const expectedView = restoreRequest.snapshot.listView;
    const targetId = restoreRequest.entityId;
    const finishConsume = () => {
      consumedKeysRef.current.add(restoreRequest.key);
      consumeEntityReturnSnapshot(restoreRequest.originId);
    };

    if (expectedView !== view) {
      const frame = window.requestAnimationFrame(() => setView(expectedView));
      return () => window.cancelAnimationFrame(frame);
    }

    if (!hasEntity(targetId)) {
      const frame = window.requestAnimationFrame(() => {
        if (consumedKeysRef.current.has(restoreRequest.key)) return;
        finishConsume();
        onRestoreMissing();
        const firstLink = rootRef.current?.querySelector<HTMLElement>(linkSelector);
        if (firstLink) firstLink.focus({ preventScroll: true });
        else focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    let stopped = false;
    let raf2 = 0;
    let settleTimer = 0;
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stopSettle = () => {
      stopped = true;
      if (raf2) window.cancelAnimationFrame(raf2);
      if (settleTimer) window.clearTimeout(settleTimer);
      for (const ev of userEvents) window.removeEventListener(ev, stopSettle);
    };

    const raf1 = window.requestAnimationFrame(() => {
      if (consumedKeysRef.current.has(restoreRequest.key)) return;
      const root = rootRef.current;
      const card = root?.querySelector<HTMLElement>(cardSelector(targetId)) ?? null;
      const link = card?.querySelector<HTMLAnchorElement>(linkSelector) ?? null;
      if (!card || !link) return;
      finishConsume();
      onRestoreTarget(targetId, restoreRequest.actualUnitId);
      restoreEntityCardPosition(root, card, restoreRequest.snapshot, view, isDesktop);
      link.focus({ preventScroll: true });
      for (const ev of userEvents) window.addEventListener(ev, stopSettle, { passive: true, once: true });
      raf2 = window.requestAnimationFrame(() => {
        if (stopped) return;
        const settledCard = rootRef.current?.querySelector<HTMLElement>(cardSelector(targetId)) ?? null;
        const settledLink = settledCard?.querySelector<HTMLAnchorElement>(linkSelector) ?? null;
        if (settledCard) refineEntityCardPosition(rootRef.current, settledCard, restoreRequest.snapshot, view, isDesktop);
        settledLink?.focus({ preventScroll: true });
        settleTimer = window.setTimeout(() => {
          if (stopped) return;
          const finalCard = rootRef.current?.querySelector<HTMLElement>(cardSelector(targetId)) ?? null;
          if (finalCard) refineEntityCardPosition(rootRef.current, finalCard, restoreRequest.snapshot, view, isDesktop);
          stopSettle();
        }, 120);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      stopSettle();
    };
  }, [
    restoreRequest,
    blockedOrLoading,
    hasEntity,
    cardSelector,
    linkSelector,
    view,
    setView,
    isDesktop,
    rootRef,
    searchRef,
    resultsHeadingRef,
    onRestoreMissing,
    onRestoreTarget,
  ]);
}
