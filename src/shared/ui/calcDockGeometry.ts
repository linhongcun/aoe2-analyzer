export type CalcDockRectLike = {
  top: number;
  bottom: number;
};

export const CALC_DOCK_SAFE_GAP = 8;

export function calcDockSafeBottom(viewportHeight: number, fixedBarTop: number | null): number {
  return Math.min(viewportHeight, fixedBarTop ?? viewportHeight) - CALC_DOCK_SAFE_GAP;
}

export function calcDockJumpNeeded({
  titleRect,
  criticalRect,
  criticalPending = false,
  viewportHeight,
  fixedBarTop,
}: {
  titleRect: CalcDockRectLike | null;
  criticalRect: CalcDockRectLike | null;
  criticalPending?: boolean;
  viewportHeight: number;
  fixedBarTop: number | null;
}): boolean {
  if (!titleRect) return false;
  if (titleRect.top <= -CALC_DOCK_SAFE_GAP) return false;
  const safeBottom = calcDockSafeBottom(viewportHeight, fixedBarTop);
  const criticalBottom = criticalRect ? criticalRect.bottom : criticalPending ? Number.POSITIVE_INFINITY : titleRect.bottom;
  return titleRect.bottom > safeBottom || criticalBottom > safeBottom;
}

export function fixedCalcDockBarTop(bottomBar: HTMLElement | null): number | null {
  if (!bottomBar?.isConnected || typeof window === 'undefined') return null;
  if (getComputedStyle(bottomBar).position !== 'fixed') return null;
  const rect = bottomBar.getBoundingClientRect();
  return rect.height > 0 ? rect.top : null;
}

export function resolveCalcDockCritical(targetEl: HTMLElement, criticalSelector?: string, scopeEl?: HTMLElement | null): HTMLElement | null {
  if (!criticalSelector) return targetEl;
  return (scopeEl?.isConnected ? scopeEl : targetEl).querySelector<HTMLElement>(criticalSelector);
}

export function measureCalcDockJumpNeeded(
  targetEl: HTMLElement | null,
  bottomBar: HTMLElement | null,
  criticalSelector?: string,
  scopeEl?: HTMLElement | null,
): boolean {
  if (!targetEl?.isConnected || typeof window === 'undefined') return false;
  const critical = resolveCalcDockCritical(targetEl, criticalSelector, scopeEl);
  return calcDockJumpNeeded({
    titleRect: targetEl.getBoundingClientRect(),
    criticalRect: critical?.getBoundingClientRect() ?? null,
    criticalPending: Boolean(criticalSelector && !critical),
    viewportHeight: window.innerHeight,
    fixedBarTop: fixedCalcDockBarTop(bottomBar),
  });
}
