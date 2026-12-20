import type { EntityCatalogReturnSnapshot } from './entityCatalogReturn';

export function measureTopbarHeight(): number {
  const header = document.querySelector<HTMLElement>('header.topbar');
  const h = header ? Math.round(header.getBoundingClientRect().height) : 64;
  return h > 0 ? h : 64;
}

interface CatalogClearScrollGeometry {
  readonly headerBottom: number;
  readonly inputTop: number;
  readonly focusRingOutset: number;
  readonly initialScrollY: number;
  readonly currentScrollY: number;
  readonly sticky: boolean;
}

export function resolveCatalogClearScrollTarget({
  headerBottom,
  inputTop,
  focusRingOutset,
  initialScrollY,
  currentScrollY,
  sticky,
}: CatalogClearScrollGeometry): number {
  const topAtInitialScroll = sticky ? inputTop : inputTop + currentScrollY - initialScrollY;
  if (topAtInitialScroll - focusRingOutset >= headerBottom) return initialScrollY;
  const delta = Math.ceil(headerBottom + 8 + Math.max(5, focusRingOutset) - topAtInitialScroll);
  return Math.max(0, initialScrollY - delta);
}

function measureTopbarBottom(): number {
  const header = document.querySelector<HTMLElement>('header.topbar');
  const rect = header?.getBoundingClientRect();
  return rect && rect.height > 0 ? rect.bottom : measureTopbarHeight();
}

function measuredFocusRingOutset(input: HTMLInputElement, expected: number): number {
  const style = window.getComputedStyle(input);
  const width = Number.parseFloat(style.outlineWidth);
  const offset = Number.parseFloat(style.outlineOffset);
  const measured = (Number.isFinite(width) ? width : 0) + (Number.isFinite(offset) ? offset : 0);
  return Math.max(expected, measured);
}

function hasStickyAncestor(input: HTMLInputElement): boolean {
  for (let node = input.parentElement; node; node = node.parentElement) {
    if (window.getComputedStyle(node).position === 'sticky') return true;
  }
  return false;
}

/** 记录全清前滚位与当前输入框引用；随后由调用方在原回焦时机执行返回的聚焦与最小补滚。 */
export function prepareCatalogClearSearchFocus(
  inputSource: HTMLInputElement | null | { readonly current: HTMLInputElement | null },
  { focusRingOutset }: { readonly focusRingOutset: number },
): () => void {
  const input = inputSource && 'current' in inputSource ? inputSource.current : inputSource;
  const initialScrollY = window.scrollY;
  return () => {
    if (!input) return;
    input.focus({ preventScroll: true });
    if (!input.isConnected || document.activeElement !== input) return;
    const currentScrollY = window.scrollY;
    const targetY = resolveCatalogClearScrollTarget({
      headerBottom: measureTopbarBottom(),
      inputTop: input.getBoundingClientRect().top,
      focusRingOutset: measuredFocusRingOutset(input, focusRingOutset),
      initialScrollY,
      currentScrollY,
      sticky: hasStickyAncestor(input),
    });
    if (currentScrollY !== targetY) window.scrollTo({ top: targetY, behavior: 'instant' });
  };
}

const COMPACT_HEAD_SELECTOR = '.unit-head, .b-head, .tech-head';
const COMPACT_GRID_SELECTOR = '#ugrid[data-view="compact"], #bgrid[data-view="compact"], #tgrid[data-view="compact"]';

interface VisibleCompactHead {
  head: HTMLElement;
  rect: DOMRect;
}

function findVisibleCompactHead(root: HTMLElement | null): VisibleCompactHead | null {
  if (!root) return null;
  for (const head of root.querySelectorAll<HTMLElement>(COMPACT_HEAD_SELECTOR)) {
    const rect = head.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(head) : null;
    if (style?.display === 'none' || style?.visibility === 'hidden') continue;
    return { head, rect };
  }
  return null;
}

function maxScrollTop(): number {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 测算目录页顶部固定/吸顶遮挡下沿：
 * 桌面端读取真实可见且已压到顶栏下沿的紧凑表头；手机轻量吸顶条分支保持原样。
 */
export function measureCatalogStickyBottom(root: HTMLElement | null, isDesktop: boolean): number {
  const headerH = measureTopbarHeight();
  const visible = findVisibleCompactHead(root);
  if (visible) {
    const rect = visible.rect;
    if (rect.top <= headerH + 0.5) return Math.ceil(Math.max(headerH, rect.bottom));
    return headerH;
  }
  if (isDesktop) return headerH;
  const mobileBar = root?.querySelector<HTMLElement>('[data-cat-mobile-bar="true"]');
  if (mobileBar) {
    const rect = mobileBar.getBoundingClientRect();
    if (rect.height > 0) return Math.ceil(rect.bottom);
  }
  return headerH;
}

/** 回程首帧按完整表头高度预留；布局稳定后的复核仍使用真实吸顶下沿，避免长期计虚高。 */
export function measureCatalogStickyReserve(root: HTMLElement | null, isDesktop: boolean): number {
  const actual = measureCatalogStickyBottom(root, isDesktop);
  const visible = findVisibleCompactHead(root);
  if (!visible) return actual;
  return Math.ceil(Math.max(actual, measureTopbarHeight() + visible.rect.height));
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

  const hasCompactHead = Boolean(findVisibleCompactHead(root));
  const estimatedTopSafe = hasCompactHead || isDesktop
    ? measureCatalogStickyReserve(root, isDesktop) + 6
    : headerH + (snapshot && (snapshot.scrollY ?? 0) > 200 ? 60 : 8);

  if (
    sameLayout &&
    snapshot?.cardTop !== undefined &&
    snapshot.cardTop >= estimatedTopSafe - 6 &&
    snapshot.cardTop + Math.min(cardRect.height, 80) <= window.innerHeight
  ) {
    const desiredScrollY = clamp(window.scrollY + (cardRect.top - snapshot.cardTop), 0, maxScrollTop());
    window.scrollTo({ top: desiredScrollY, behavior: 'auto' });
    return;
  }

  const topSafe = measureCatalogStickyReserve(root, isDesktop) + 12;
  const targetY = clamp(window.scrollY + cardRect.top - topSafe, 0, maxScrollTop());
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

/** 键盘聚焦后按真实吸顶下沿最小补滚；整行可放下时优先完整露出整行，否则优先露出当前控件。 */
export function revealCatalogKeyboardFocus(root: HTMLElement, target: HTMLElement): boolean {
  const grid = target.closest<HTMLElement>(COMPACT_GRID_SELECTOR);
  if (!grid || !root.contains(grid)) return false;
  const head = grid.querySelector<HTMLElement>(COMPACT_HEAD_SELECTOR);
  if (!head) return false;
  const headRect = head.getBoundingClientRect();
  if (headRect.width <= 0 || headRect.height <= 0) return false;
  const item = target.closest<HTMLElement>('.ec-item');
  if (!item || !grid.contains(item)) return false;

  const itemRect = item.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const topSafe = measureCatalogStickyBottom(root, true) + 6;
  const bottomSafe = window.innerHeight - 8;
  const availableHeight = bottomSafe - topSafe;
  let delta = 0;
  if (itemRect.height <= availableHeight) {
    if (itemRect.top < topSafe) delta = itemRect.top - topSafe;
    else if (itemRect.bottom > bottomSafe) delta = itemRect.bottom - bottomSafe;
  } else {
    if (targetRect.top < topSafe) delta = targetRect.top - topSafe;
    else if (targetRect.bottom > bottomSafe) delta = targetRect.bottom - bottomSafe;
  }
  if (Math.abs(delta) < 0.5) return false;
  const nextY = clamp(window.scrollY + delta, 0, maxScrollTop());
  if (Math.abs(nextY - window.scrollY) < 0.5) return false;
  window.scrollTo({ top: nextY, behavior: 'auto' });
  return true;
}
