import type { SearchReturnRecord, SearchTrigger } from '../../domain/portalNavigation';

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Tab']);

export function isVisible(el: Element | null | undefined): el is HTMLElement {
  return el instanceof HTMLElement && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function cssEscape(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

function visibleByTestId(id: string): HTMLElement | null {
  const el = document.querySelector(`[data-testid="${id}"]`);
  return isVisible(el) ? el : null;
}

function firstVisibleSelector(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll(selector)) {
    if (isVisible(el)) return el;
  }
  return null;
}

export function focusAsTarget(el: HTMLElement, options?: FocusOptions) {
  if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/u.test(el.tagName)) {
    el.setAttribute('tabindex', '-1');
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
  }
  el.focus(options);
}

export function findAnchorInMain(main: HTMLElement | null) {
  if (!main) return undefined;
  const headerBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  for (const el of main.querySelectorAll<HTMLElement>('[id]')) {
    if (!isVisible(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.bottom >= headerBottom && rect.top < window.innerHeight * 0.75) {
      return { id: el.id, top: rect.top + window.scrollY };
    }
  }
  return undefined;
}

export function resolveReturnFocusElement(
  trigger: SearchTrigger,
  directEl: HTMLElement | null,
  main: HTMLElement | null,
  allowDirect: boolean,
): HTMLElement | null {
  if (allowDirect && directEl?.isConnected && isVisible(directEl)) return directEl;
  let semantic: HTMLElement | null = null;
  if (trigger.kind === 'home-search') semantic = firstVisibleSelector('[data-search-trigger="home-search"]');
  else if (trigger.kind === 'home-hot' && trigger.term) semantic = firstVisibleSelector(`[data-search-hot="${cssEscape(trigger.term)}"]`);
  else if (trigger.kind === 'topbar-search') semantic = firstVisibleSelector('header.topbar .searchbtn');
  else if (trigger.kind === 'not-found-search') semantic = firstVisibleSelector('[data-search-trigger="not-found-search"]');
  else if (trigger.kind === 'hotkey' && trigger.elementId) semantic = document.getElementById(trigger.elementId);
  if (semantic && isVisible(semantic)) return semantic;
  const topbar = firstVisibleSelector('header.topbar .searchbtn');
  if (topbar) return topbar;
  return main;
}

function parseRouteSearch(fullUrl: string): URLSearchParams {
  const noHash = fullUrl.split('#')[0] ?? fullUrl;
  const queryAt = noHash.indexOf('?');
  return new URLSearchParams(queryAt >= 0 ? noHash.slice(queryAt + 1) : '');
}

function formationsPageReady(sourceFullUrl: string): boolean {
  if (['formations-error', 'formations-invalid-civ', 'formations-no-routes', 'formations-invalid-route'].some((id) => visibleByTestId(id))) return true;
  const params = parseRouteSearch(sourceFullUrl);
  const hasCivOrRoute = params.has('civ') || params.has('route');
  if (!hasCivOrRoute) return Boolean(visibleByTestId('formations-empty'));
  if (visibleByTestId('formations-loading')) return false;
  const panel = visibleByTestId('formation-route-panel');
  if (!panel) return false;
  const routeId = params.get('route');
  if (!routeId) return true;
  const anchor = document.getElementById(`formation-${routeId}`);
  if (!anchor || !panel.contains(anchor)) return false;
  const tablist = document.querySelector('[role="tablist"]');
  if (tablist) {
    const tab = document.getElementById(`formation-tab-${routeId}`);
    if (!tab || tab.getAttribute('aria-selected') !== 'true' || tab.getAttribute('aria-controls') !== `formation-panel-${routeId}`) return false;
  }
  return true;
}

function sandboxPageReady(hadResult: boolean): boolean {
  const stateEl = document.querySelector('[data-sandbox-replay-state]');
  const state = stateEl?.getAttribute('data-sandbox-replay-state');
  if (state === 'error' || visibleByTestId('error-recovery')) return true;
  if (!state) return false;
  if (hadResult) return state === 'ready' && isVisible(document.querySelector('.cbo-result'));
  return (state === 'idle' || state === 'ready') && isVisible(document.querySelector('.cbo-layout'));
}

export function pageReadyForRestore(record: SearchReturnRecord, main: HTMLElement | null): boolean {
  if (visibleByTestId('error-recovery')) return true;
  const path = record.sourceFullUrl.split(/[?#]/u)[0] ?? record.sourceFullUrl;
  if (path === '/sandbox') return sandboxPageReady(record.hadSandboxResult);
  if (path === '/formations') return formationsPageReady(record.sourceFullUrl);
  if (path === '/duel')
    return Boolean(isVisible(document.querySelector('#duel-res')) || isVisible(document.querySelector('.duel-sides')) || visibleByTestId('error-recovery'));
  if (!main) return false;
  return Boolean(
    [...main.children].some((child) => {
      if (!isVisible(child)) return false;
      const onlyLoading = child.tagName === 'P' && child.textContent?.trim() === '加载中…';
      return !onlyLoading;
    }),
  );
}

export function addUserInterventionListeners(cancel: () => void): () => void {
  const keydown = (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.key)) cancel();
  };
  window.addEventListener('wheel', cancel, { capture: true, passive: true });
  window.addEventListener('touchmove', cancel, { capture: true, passive: true });
  window.addEventListener('pointerdown', cancel, { capture: true });
  window.addEventListener('keydown', keydown, { capture: true });
  return () => {
    window.removeEventListener('wheel', cancel, { capture: true });
    window.removeEventListener('touchmove', cancel, { capture: true });
    window.removeEventListener('keydown', keydown, { capture: true });
    window.removeEventListener('pointerdown', cancel, { capture: true });
  };
}
