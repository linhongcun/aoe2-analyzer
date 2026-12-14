import type { EntityCatalogReturnSnapshot } from './entityCatalogReturn';

export function measureTopbarHeight(): number {
  const header = document.querySelector<HTMLElement>('header.topbar');
  const h = header ? Math.round(header.getBoundingClientRect().height) : 64;
  return h > 0 ? h : 64;
}

/**
 * 测算目录页顶部固定/吸顶遮挡下沿：
 * 桌面端使用吸顶后的实际位置（stickyTop + toolbarHeight），避免 scrollY=0 时尚未吸顶导致测算偏大。
 */
export function measureCatalogStickyBottom(root: HTMLElement | null, isDesktop: boolean): number {
  const headerH = measureTopbarHeight();
  if (isDesktop) {
    const slot = root?.querySelector<HTMLElement>('.cat-toolbar-slot.is-sticky-toolbar');
    const card = slot?.querySelector<HTMLElement>('.cat-filter-card');
    if (slot && card) {
      const cardH = Math.ceil(card.getBoundingClientRect().height);
      if (cardH > 0) {
        const computedTop = Number.parseFloat(window.getComputedStyle(slot).top);
        const stickyTop = Number.isFinite(computedTop) ? computedTop : headerH + 6;
        return Math.ceil(stickyTop + cardH);
      }
    }
    return headerH;
  }
  const mobileBar = root?.querySelector<HTMLElement>('[data-cat-mobile-bar="true"]');
  if (mobileBar) {
    const rect = mobileBar.getBoundingClientRect();
    if (rect.height > 0) return Math.ceil(rect.bottom);
  }
  return headerH;
}

export function isCatalogOverlayActive(): boolean {
  return Boolean(document.querySelector('.cmdk-mask, nav.mainnav.open, dialog[open], .cp-panel, .up-panel, .agep-panel'));
}

export function focusCatalogFallback(
  root: HTMLElement | null,
  searchEl: HTMLInputElement | null,
  headingEl: HTMLElement | null,
): void {
  const candidates = [
    root?.querySelector<HTMLElement>('[data-cat-toolbar="active-bar"] button'),
    root?.querySelector<HTMLElement>('.ec-empty-reset, .ec-retry-btn'),
    searchEl,
    headingEl,
  ];
  for (const el of candidates) {
    if (el && el.isConnected && el.getClientRects().length > 0 && !el.hasAttribute('disabled')) {
      el.focus({ preventScroll: true });
      return;
    }
  }
}

export function ensureCatalogPanelVisible(
  root: HTMLElement | null,
  panelEl: HTMLElement | null,
  isDesktop: boolean,
): void {
  if (!panelEl || !isDesktop) return;
  const topSafe = measureCatalogStickyBottom(root, true) + 8;
  const rect = panelEl.getBoundingClientRect();
  if (rect.top < topSafe) {
    const targetY = Math.max(0, window.scrollY + rect.top - topSafe);
    window.scrollTo({ top: targetY, behavior: 'auto' });
  }
}

export function restoreEntityCardPosition(
  root: HTMLElement | null,
  card: HTMLElement,
  snapshot: EntityCatalogReturnSnapshot | undefined,
  currentView: 'grid' | 'compact',
  isDesktop: boolean,
): void {
  const headerH = measureTopbarHeight();
  const cardRect = card.getBoundingClientRect();
  const sameLayout =
    Boolean(snapshot) &&
    snapshot?.cardTop !== undefined &&
    snapshot?.viewportWidth === window.innerWidth &&
    snapshot.listView === currentView;

  const estimatedTopSafe = isDesktop
    ? measureCatalogStickyBottom(root, true) + 6
    : headerH + (snapshot && (snapshot.scrollY ?? 0) > 200 ? 60 : 8);

  if (
    sameLayout &&
    snapshot?.cardTop !== undefined &&
    snapshot.cardTop >= estimatedTopSafe - 6 &&
    snapshot.cardTop + Math.min(cardRect.height, 80) <= window.innerHeight
  ) {
    const desiredScrollY = Math.max(0, window.scrollY + (cardRect.top - snapshot.cardTop));
    window.scrollTo({ top: desiredScrollY, behavior: 'auto' });
    return;
  }

  const topSafe = measureCatalogStickyBottom(root, isDesktop) + 12;
  const targetY = Math.max(0, window.scrollY + cardRect.top - topSafe);
  window.scrollTo({ top: targetY, behavior: 'auto' });
}

export function refineEntityCardPosition(
  root: HTMLElement | null,
  card: HTMLElement,
  snapshot: EntityCatalogReturnSnapshot | undefined,
  currentView: 'grid' | 'compact',
  isDesktop: boolean,
): void {
  const rect = card.getBoundingClientRect();
  const sameLayout =
    Boolean(snapshot) &&
    snapshot?.cardTop !== undefined &&
    snapshot?.viewportWidth === window.innerWidth &&
    snapshot.listView === currentView;
  const topSafe = measureCatalogStickyBottom(root, isDesktop) + 6;

  if (
    sameLayout &&
    snapshot?.cardTop !== undefined &&
    snapshot.cardTop >= topSafe - 6 &&
    snapshot.cardTop + Math.min(rect.height, 80) <= window.innerHeight
  ) {
    const delta = rect.top - snapshot.cardTop;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.max(0, Math.min(maxScroll, window.scrollY + delta));
    if (Math.abs(targetY - window.scrollY) > 1) {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    }
    const settled = card.getBoundingClientRect();
    if (settled.top < topSafe) {
      window.scrollTo({ top: Math.max(0, window.scrollY + (settled.top - topSafe - 4)), behavior: 'auto' });
    } else if (settled.bottom > window.innerHeight - 6 && settled.height <= window.innerHeight - topSafe - 12) {
      window.scrollTo({ top: Math.max(0, window.scrollY + (settled.bottom - (window.innerHeight - 10))), behavior: 'auto' });
    }
    return;
  }

  if (rect.top < topSafe) {
    window.scrollTo({ top: Math.max(0, window.scrollY + (rect.top - topSafe - 4)), behavior: 'auto' });
  } else if (rect.bottom > window.innerHeight - 8 && rect.height <= window.innerHeight - topSafe - 12) {
    window.scrollTo({ top: Math.max(0, window.scrollY + (rect.bottom - (window.innerHeight - 12))), behavior: 'auto' });
  }
}

/** 窄屏中段切视图时寻找首个完整可见卡片，切完后定位同一对象续读。 */
export function findFirstVisibleEntityId(root: HTMLElement | null, itemSelector: string, idAttr: string): string | null {
  if (!root) return null;
  const topSafe = measureCatalogStickyBottom(root, false);
  const cards = root.querySelectorAll<HTMLElement>(itemSelector);
  let partialFirst: string | null = null;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.bottom <= topSafe || rect.top >= window.innerHeight) continue;
    const id = card.getAttribute(idAttr);
    if (!id) continue;
    if (rect.top >= topSafe - 2 && rect.bottom <= window.innerHeight + 2) return id;
    if (!partialFirst) partialFirst = id;
  }
  return partialFirst;
}
