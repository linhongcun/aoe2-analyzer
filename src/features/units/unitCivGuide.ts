/** 单位详情跨区引导打开页顶唯一文明选择器（#unitciv）与关闭后滚动/回焦契约。 */
import type { CivPickerCloseReason } from '../../shared/ui/CivPicker';

interface PendingGuide {
  readonly anchorId: string;
  readonly trigger: HTMLElement | null;
  readonly scrollY: number;
}

let pending: PendingGuide | null = null;

function inVisibleBand(el: Element, reserve = 0): boolean {
  const bar = document.querySelector('nav.detail-chapters')?.getBoundingClientRect();
  const top = (bar ? Math.max(bar.bottom, 0) : 0) + 8;
  const rect = el.getBoundingClientRect();
  return rect.top >= top && rect.bottom <= window.innerHeight - reserve - 8;
}

function pickerReserve(): number {
  const h = window.innerHeight;
  return window.matchMedia('(max-width: 899px)').matches ? Math.min(h * 0.75, h - 48) : 444;
}

export function clearUnitCivGuide(): void {
  pending = null;
}

export function openUnitCivFrom(anchorId: string, trigger: HTMLElement | null): void {
  const picker = document.getElementById('unitciv');
  if (!picker) return;
  pending = { anchorId, trigger, scrollY: window.scrollY };
  if (!inVisibleBand(picker, pickerReserve())) picker.scrollIntoView({ block: 'start' });
  picker.focus({ preventScroll: true });
  if (picker.getAttribute('aria-expanded') !== 'true') picker.click();
}

export function settleUnitCivGuide(reason: CivPickerCloseReason): void {
  const guide = pending;
  pending = null;
  if (!guide || reason === 'outside') return;
  const run = () => {
    const anchor = document.getElementById(guide.anchorId);
    const trigger = reason !== 'select' && guide.trigger?.isConnected ? guide.trigger : null;
    const target = trigger ?? anchor;
    if (!target) return;
    if (trigger) {
      window.scrollTo(0, guide.scrollY);
      if (!inVisibleBand(trigger)) trigger.scrollIntoView({ block: 'center' });
    } else if (!inVisibleBand(target)) {
      (target.closest('.ud-core, .ud-section, #unit-reverse-counters') ?? target).scrollIntoView({ block: 'start' });
    }
    target.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => requestAnimationFrame(run));
}

export function focusUnitElementAfterRender(id: string): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target) return;
      if (!inVisibleBand(target)) target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    }),
  );
}
