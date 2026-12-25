import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CATALOG_SIDE_BY_SIDE_QUERY } from '../utils/catalogSelection';
import {
  ensureCatalogPanelVisible,
  focusCatalogFallback,
  isCatalogOverlayActive,
  measureTopbarHeight,
  refineEntityCardPosition,
  restoreEntityCardPosition,
  revealCatalogKeyboardFocus,
} from '../utils/entityCatalogDom';
import { consumeEntityReturnSnapshot, type EntityCatalogRestoreRequest } from '../utils/entityCatalogReturn';
import { useRouteScrollContext } from '../utils/routeScrollOwner';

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

/** 同步三实体目录实际顶栏高度：吸顶表头与桌面右栏都以同一条顶栏下沿为起点。 */
export function syncEntityStickyLayout(root: HTMLElement): void {
  const headerH = measureTopbarHeight();
  root.style.setProperty('--ec-header-h', `${headerH}px`);
  root.style.setProperty('--ec-aside-top', `${headerH}px`);
}

/** 顶栏高度在初次布局、字体就绪、尺寸与布局变化时写入目录根；首帧由 CSS 令牌回退承接。 */
export function useEntityStickyLayout(rootRef: RefObject<HTMLElement>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const syncSticky = () => syncEntityStickyLayout(root);
    syncSticky();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncSticky) : null;
    const header = document.querySelector<HTMLElement>('header.topbar');
    if (ro) ro.observe(root);
    if (ro && header) ro.observe(header);
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      void document.fonts.ready.then(syncSticky);
    }
    window.addEventListener('resize', syncSticky, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncSticky);
    };
  }, [rootRef]);
}

/**
 * 键盘聚焦宽表行内名称或速览按钮后，在下一帧按真实吸顶下沿做最小补滚。
 * 指针、滚轮、触摸、非 Tab 按键或卸载都会取消待补滚；返回清理函数便于直接测试取消路径。
 */
export function createEntityCompactFocusGuard(
  root: HTMLElement,
  reveal: typeof revealCatalogKeyboardFocus = revealCatalogKeyboardFocus,
): () => void {
  let keyboardNavigation = false;
  let frame = 0;
  const cancelFrame = () => {
    if (!frame) return;
    window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const cancelKeyboard = () => {
    keyboardNavigation = false;
    cancelFrame();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab' && !event.defaultPrevented && !event.isComposing && !isCatalogOverlayActive()) {
      keyboardNavigation = true;
      return;
    }
    cancelKeyboard();
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!keyboardNavigation) return;
    keyboardNavigation = false;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !root.contains(target)) return;
    if (!target.matches('.ec-name-link, .ec-preview-trigger')) return;
    cancelFrame();
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (document.activeElement !== target || isCatalogOverlayActive()) return;
      reveal(root, target);
    });
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('focusin', onFocusIn, true);
  for (const type of ['pointerdown', 'wheel', 'touchstart'] as const) {
    window.addEventListener(type, cancelKeyboard, { passive: true, capture: true });
  }
  return () => {
    cancelKeyboard();
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('focusin', onFocusIn, true);
    for (const type of ['pointerdown', 'wheel', 'touchstart'] as const) window.removeEventListener(type, cancelKeyboard, true);
  };
}

export function useEntityCompactFocusGuard(rootRef: RefObject<HTMLElement>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return createEntityCompactFocusGuard(root);
  }, [rootRef]);
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useEntityCatalogHotkeys(args: {
  previewOpen: boolean;
  narrowModalOpen: boolean;
  searchRef: RefObject<HTMLInputElement>;
  closePreview: () => void;
}): void {
  const { previewOpen, narrowModalOpen, searchRef, closePreview } = args;
  const stateRef = useRef({ previewOpen, narrowModalOpen, closePreview });
  useBrowserLayoutEffect(() => {
    stateRef.current = { previewOpen, narrowModalOpen, closePreview };
  }, [previewOpen, narrowModalOpen, closePreview]);
  useBrowserLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { previewOpen: isPreviewOpen, narrowModalOpen: isNarrowModalOpen, closePreview: onClosePreview } = stateRef.current;
      if (event.defaultPrevented || event.isComposing || isCatalogOverlayActive()) return;
      if (event.key === 'Escape') {
        if (isPreviewOpen) {
          event.preventDefault();
          onClosePreview();
        }
        return;
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || isNarrowModalOpen) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const searchInput = searchRef.current;
      if (!searchInput || searchInput.isConnected === false) return;
      event.preventDefault();
      searchInput.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [searchRef]);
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
  const { transitionSeq, isTransitionCancelled, subscribeTransitionCancel, completeOwnerScroll } = useRouteScrollContext();

  useEffect(() => {
    if (!restoreRequest || blockedOrLoading || consumedKeysRef.current.has(restoreRequest.key)) return;
    if (isTransitionCancelled(transitionSeq)) {
      consumedKeysRef.current.add(restoreRequest.key);
      consumeEntityReturnSnapshot(restoreRequest.originId);
      completeOwnerScroll('entity-catalog-return', transitionSeq);
      return;
    }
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
        if (consumedKeysRef.current.has(restoreRequest.key) || isTransitionCancelled(transitionSeq)) return;
        finishConsume();
        onRestoreMissing();
        const firstLink = rootRef.current?.querySelector<HTMLElement>(linkSelector);
        if (firstLink) firstLink.focus({ preventScroll: true });
        else focusCatalogFallback(rootRef.current, searchRef.current, resultsHeadingRef.current);
        completeOwnerScroll('entity-catalog-return', transitionSeq);
      });
      return () => window.cancelAnimationFrame(frame);
    }

    let stopped = false;
    let raf2 = 0;
    let settleTimer = 0;
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stopSettle = () => {
      if (stopped) return;
      stopped = true;
      if (raf2) window.cancelAnimationFrame(raf2);
      if (settleTimer) window.clearTimeout(settleTimer);
      for (const ev of userEvents) window.removeEventListener(ev, stopSettle);
      unsubscribeCancel();
      completeOwnerScroll('entity-catalog-return', transitionSeq);
    };
    const unsubscribeCancel = subscribeTransitionCancel(transitionSeq, stopSettle);

    const raf1 = window.requestAnimationFrame(() => {
      if (stopped || consumedKeysRef.current.has(restoreRequest.key) || isTransitionCancelled(transitionSeq)) return;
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
        if (stopped || isTransitionCancelled(transitionSeq)) return;
        const settledCard = rootRef.current?.querySelector<HTMLElement>(cardSelector(targetId)) ?? null;
        const settledLink = settledCard?.querySelector<HTMLAnchorElement>(linkSelector) ?? null;
        if (settledCard) refineEntityCardPosition(rootRef.current, settledCard, restoreRequest.snapshot, view, isDesktop);
        settledLink?.focus({ preventScroll: true });
        settleTimer = window.setTimeout(() => {
          if (stopped || isTransitionCancelled(transitionSeq)) return;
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
    transitionSeq,
    isTransitionCancelled,
    subscribeTransitionCancel,
    completeOwnerScroll,
  ]);
}
