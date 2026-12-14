import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

export const DEFAULT_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const DRAWER_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export const PICKER_FOCUSABLE_SELECTOR = 'input:not([disabled]), button:not([disabled]), [role="listbox"][tabindex="0"]';

export function visibleFocusables(container: HTMLElement | null, selector = DEFAULT_FOCUSABLE_SELECTOR): HTMLElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLElement>(selector)].filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  );
}

export function trapFocusTab(
  event: Pick<KeyboardEvent | ReactKeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  container: HTMLElement | null,
  selector = PICKER_FOCUSABLE_SELECTOR,
): boolean {
  if (event.key !== 'Tab') return false;
  const items = visibleFocusables(container, selector);
  if (!items.length) return false;
  const idx = items.indexOf(document.activeElement as HTMLElement);
  const next = event.shiftKey ? (idx <= 0 ? items.length - 1 : idx - 1) : idx === items.length - 1 ? 0 : idx + 1;
  event.preventDefault();
  items[next]?.focus();
  return true;
}

export function moveRovingFocus(
  event: Pick<KeyboardEvent | ReactKeyboardEvent, 'key' | 'preventDefault'>,
  items: readonly HTMLElement[],
  horizontal = false,
): number {
  if (!items.length) return -1;
  const idx = items.indexOf(document.activeElement as HTMLElement);
  let next: number;
  if (event.key === 'ArrowDown' || (horizontal && event.key === 'ArrowRight')) next = (idx + 1) % items.length;
  else if (event.key === 'ArrowUp' || (horizontal && event.key === 'ArrowLeft')) next = (idx + items.length - 1) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else return -1;
  event.preventDefault();
  items[next]?.focus();
  return next;
}
