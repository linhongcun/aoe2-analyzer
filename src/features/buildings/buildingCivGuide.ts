/** 建筑详情跨区引导打开页顶文明选择器（#building-civ）与关闭后滚动/回焦契约（issue 2058）。 */
import type { CivPickerCloseReason } from '../../shared/ui/CivPicker';

interface PendingGuide {
  readonly targetAnchorId: string;
  readonly trigger: HTMLElement | null;
  readonly scrollY: number;
}

const MOBILE_DRAWER_QUERY = '(max-width: 900px)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const DESKTOP_PICKER_RESERVE = 444;

let pending: PendingGuide | null = null;
let pendingAsyncFocusId: string | null = null;
let raf1: number | null = null;
let raf2: number | null = null;

function matchesMedia(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false;
}

function scrollBehavior(): ScrollBehavior {
  return matchesMedia(REDUCED_MOTION_QUERY) ? 'auto' : 'smooth';
}

function inVisibleBand(el: Element, reserve = 0): boolean {
  const bar = document.querySelector('nav.detail-chapters')?.getBoundingClientRect();
  const top = (bar ? Math.max(bar.bottom, 0) : 0) + 8;
  const rect = el.getBoundingClientRect();
  return rect.top >= top && rect.bottom <= window.innerHeight - reserve - 8;
}

function cancelPendingFrames(): void {
  if (raf1 !== null) {
    cancelAnimationFrame(raf1);
    raf1 = null;
  }
  if (raf2 !== null) {
    cancelAnimationFrame(raf2);
    raf2 = null;
  }
}

function scheduleAfterRender(run: () => void): void {
  cancelPendingFrames();
  raf1 = requestAnimationFrame(() => {
    raf1 = null;
    raf2 = requestAnimationFrame(() => {
      raf2 = null;
      run();
    });
  });
}

export function clearBuildingCivGuide(): void {
  cancelPendingFrames();
  pending = null;
  pendingAsyncFocusId = null;
}

export function openBuildingCivFrom(targetAnchorId: string, trigger: HTMLElement | null): void {
  const picker = document.getElementById('building-civ');
  if (!picker) return;
  cancelPendingFrames();
  pendingAsyncFocusId = null;
  pending = { targetAnchorId, trigger, scrollY: window.scrollY };
  if (!matchesMedia(MOBILE_DRAWER_QUERY) && !inVisibleBand(picker, DESKTOP_PICKER_RESERVE)) {
    picker.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }
  picker.focus({ preventScroll: true });
  if (picker.getAttribute('aria-expanded') !== 'true') picker.click();
}

export function settleBuildingCivGuide(reason: CivPickerCloseReason, selectedCiv?: string | null): void {
  const guide = pending;
  pending = null;
  if (!guide || reason === 'outside') {
    pendingAsyncFocusId = null;
    return;
  }
  const didSelectValidCiv = reason === 'select' && (selectedCiv === undefined ? true : Boolean(selectedCiv));
  scheduleAfterRender(() => {
    const behavior = scrollBehavior();
    if (didSelectValidCiv) {
      const target = document.getElementById(guide.targetAnchorId);
      if (!target) {
        pendingAsyncFocusId = guide.targetAnchorId;
        return;
      }
      pendingAsyncFocusId = null;
      const scrollTarget = target.closest('.bd-tools-wrap') ?? target.closest('.bd-cost-col') ?? target;
      if (!inVisibleBand(scrollTarget)) scrollTarget.scrollIntoView({ block: 'center', behavior });
      target.focus({ preventScroll: true });
      return;
    }
    pendingAsyncFocusId = null;
    window.scrollTo({ top: guide.scrollY, left: window.scrollX, behavior });
    if (guide.trigger?.isConnected) guide.trigger.focus({ preventScroll: true });
  });
}

export function focusBuildingElementAfterRender(id: string): void {
  scheduleAfterRender(() => {
    const target = document.getElementById(id);
    if (!target) {
      pendingAsyncFocusId = id;
      return;
    }
    pendingAsyncFocusId = null;
    const scrollTarget = target.closest('.bd-tools-wrap') ?? target;
    if (!inVisibleBand(scrollTarget)) scrollTarget.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    target.focus({ preventScroll: true });
  });
}

export function retryPendingBuildingFocus(id: string): void {
  if (pendingAsyncFocusId !== id) return;
  pendingAsyncFocusId = null;
  focusBuildingElementAfterRender(id);
}
