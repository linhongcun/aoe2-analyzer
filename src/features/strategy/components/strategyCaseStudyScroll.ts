/**
 * 战略页固定战例视口安全区与平滑滚动纯非 JSX 辅助（issue 2725 拆分自 StrategyCaseStudyViewer.tsx）。
 */

export function getSafeViewportBounds(): { top: number; bottom: number } {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topbarRect = topbar?.isConnected ? topbar.getBoundingClientRect() : null;
  const top = (topbarRect && topbarRect.height > 0 ? Math.max(0, topbarRect.bottom) : 0) + 10;

  let bottom = window.innerHeight - 10;
  // 手机端 .calc-dock 常为 display: contents（高度 0），实际 fixed 吸底的是外层 .tool-head-actions.tool-head-dock-fixed（issue 2689）。
  const docks = document.querySelectorAll<HTMLElement>('.tool-head-actions.tool-head-dock-fixed, .calc-dock');
  for (const dock of docks) {
    if (!dock.isConnected || getComputedStyle(dock).position !== 'fixed') continue;
    const dockRect = dock.getBoundingClientRect();
    if (dockRect.height > 0) bottom = Math.min(bottom, dockRect.top - 10);
  }
  return { top, bottom };
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function scrollDelta(deltaY: number): void {
  if (Math.abs(deltaY) < 1) return;
  window.scrollBy({ top: deltaY, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

export function ensureRangeVisible(topEl: Element | null, bottomEl: Element | null): void {
  if (!topEl || !bottomEl) return;
  const { top: safeTop, bottom: safeBottom } = getSafeViewportBounds();
  const topRect = topEl.getBoundingClientRect();
  const botRect = bottomEl.getBoundingClientRect();
  const span = botRect.bottom - topRect.top;
  const avail = safeBottom - safeTop;
  if (span <= avail) {
    if (topRect.top < safeTop) scrollDelta(Math.floor(topRect.top - safeTop));
    else if (botRect.bottom > safeBottom) scrollDelta(Math.ceil(botRect.bottom - safeBottom));
    return;
  }
  scrollDelta(Math.floor(topRect.top - safeTop));
}
