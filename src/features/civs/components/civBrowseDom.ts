import type { CivBrowseReturnSnapshot } from '../logic/browseReturnSnapshot';

export function measureTopbarHeight(): number {
  const header = document.querySelector<HTMLElement>('header.topbar');
  const h = header ? Math.round(header.getBoundingClientRect().height) : 64;
  return h > 0 ? h : 64;
}

export function measureStickyObstacleBottom(isDesktop: boolean): number {
  const headerH = measureTopbarHeight();
  if (isDesktop) {
    const stickyCard = document.querySelector<HTMLElement>('#list .cat-toolbar-slot.is-sticky-toolbar .cat-filter-card');
    if (stickyCard) {
      const rect = stickyCard.getBoundingClientRect();
      if (rect.height > 0) {
        const stuckBottom = headerH + 4 + rect.height;
        const effectiveBottom = Math.min(rect.bottom, stuckBottom);
        if (effectiveBottom > headerH) return Math.ceil(effectiveBottom);
      }
    }
    return headerH;
  }
  const mobileBar = document.querySelector<HTMLElement>('#list [data-cat-mobile-bar="true"]');
  if (mobileBar) {
    const rect = mobileBar.getBoundingClientRect();
    if (rect.height > 0) return Math.ceil(rect.bottom);
  }
  return headerH;
}

export function isTopOverlayActive(): boolean {
  return Boolean(document.querySelector('.cmdk-mask, nav.mainnav.open, dialog[open]'));
}

export function focusFallbackControl(root: HTMLElement | null, searchEl: HTMLInputElement | null, headingEl: HTMLElement | null): void {
  const candidates = [
    root?.querySelector<HTMLElement>('[data-cat-toolbar="active-bar"] button'),
    root?.querySelector<HTMLElement>('.civ-empty-reset, .civ-retry-btn'),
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

export function ensurePanelHeaderVisible(panelEl: HTMLElement | null, isDesktop: boolean): void {
  if (!panelEl || !isDesktop) return;
  const topSafe = measureStickyObstacleBottom(true) + 8;
  const rect = panelEl.getBoundingClientRect();
  if (rect.top < topSafe) {
    const targetY = Math.max(0, window.scrollY + rect.top - topSafe);
    window.scrollTo({ top: targetY, behavior: 'auto' });
  }
}

export function restoreReturnedCardPosition(
  card: HTMLElement,
  snapshot: CivBrowseReturnSnapshot | undefined,
  currentView: 'grid' | 'compact',
  isDesktop: boolean,
): void {
  const headerH = measureTopbarHeight();
  const cardRect = card.getBoundingClientRect();
  const sameLayout =
    Boolean(snapshot) &&
    !snapshot?.civChanged &&
    snapshot?.cardTop !== undefined &&
    snapshot?.viewportWidth === window.innerWidth &&
    (snapshot?.listView ?? currentView) === currentView;

  const estimatedTopSafe = isDesktop ? measureStickyObstacleBottom(true) + 8 : headerH + (snapshot && (snapshot.scrollY ?? 0) > 200 ? 60 : 8);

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

  const topSafe = measureStickyObstacleBottom(isDesktop) + 12;
  const targetY = Math.max(0, window.scrollY + cardRect.top - topSafe);
  window.scrollTo({ top: targetY, behavior: 'auto' });
}

export function refineReturnedCardPosition(
  card: HTMLElement,
  snapshot: CivBrowseReturnSnapshot | undefined,
  currentView: 'grid' | 'compact',
  isDesktop: boolean,
): void {
  const rect = card.getBoundingClientRect();
  const sameLayout =
    Boolean(snapshot) &&
    !snapshot?.civChanged &&
    snapshot?.cardTop !== undefined &&
    snapshot?.viewportWidth === window.innerWidth &&
    (snapshot?.listView ?? currentView) === currentView;
  const topSafe = measureStickyObstacleBottom(isDesktop) + 8;

  if (sameLayout && snapshot?.cardTop !== undefined && snapshot.cardTop >= topSafe - 6 && snapshot.cardTop + Math.min(rect.height, 80) <= window.innerHeight) {
    const delta = rect.top - snapshot.cardTop;
    if (Math.abs(delta) > 1 && window.scrollY + delta >= 0) {
      window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'auto' });
    }
    return;
  }

  if (rect.top < topSafe) {
    window.scrollTo({ top: Math.max(0, window.scrollY + (rect.top - topSafe - 4)), behavior: 'auto' });
  } else if (rect.bottom > window.innerHeight - 8) {
    const delta = rect.bottom - (window.innerHeight - 12);
    window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'auto' });
  }
}
