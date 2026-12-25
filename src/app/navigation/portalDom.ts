import type { SearchReturnRecord, SearchTrigger, SearchTriggerDescriptor } from '../../domain/portalNavigation';

const SCROLL_KEYS = new Set(['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Tab']);
const GROUP_SELECTOR = '[role="radiogroup"][aria-label], [role="group"][aria-label]';

export const PENDING_LOAD_SELECTOR =
  '[aria-busy="true"], .dash-skeleton, .econ-loading, .et-skeleton, .civ-tt-skel, .civ-kit-status, [data-t="affects-loading"], [data-t="simw-loading"], [data-testid="formations-loading"], .map-wb-fallback, .bonus-loading';

/** 仅当 main 可见子元素全为 Loading 或全页加载占位时返回 true。 */
export function isMainShowingLoading(main: HTMLElement | null): boolean {
  if (!main) return true;
  const visibleChildren = [...main.children].filter((child) => isVisible(child));
  if (visibleChildren.length === 0) return true;
  return visibleChildren.every(
    (child) =>
      (child.tagName === 'P' && child.textContent?.trim() === '加载中…') ||
      child.classList.contains('td-full-state'),
  );
}

/** 检查 main 内是否存在明确加载指示器（绝不裸匹配常驻 role="status"）。 */
export function hasPendingLoadIndicator(main: HTMLElement | null): boolean {
  if (!main) return false;
  for (const el of main.querySelectorAll(PENDING_LOAD_SELECTOR)) {
    if (isVisible(el)) return true;
  }
  return false;
}

export function isVisible(el: Element | null | undefined): el is HTMLElement {
  return el instanceof HTMLElement && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function cssEscape(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

function attrSelector(name: string, value: string): string {
  return `[${name}="${cssEscape(value)}"]`;
}

function visibleByTestId(id: string): HTMLElement | null {
  const el = document.querySelector(attrSelector('data-testid', id));
  return isVisible(el) ? el : null;
}

function isUsable(el: HTMLElement): boolean {
  return el.getAttribute('aria-disabled') !== 'true' && !el.matches(':disabled');
}

function isFocusableControl(el: HTMLElement): boolean {
  if (/^(BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/u.test(el.tagName)) return true;
  if (el.tagName === 'A' && el.hasAttribute('href')) return true;
  if (el.hasAttribute('tabindex')) return true;
  return ['button', 'link', 'radio', 'checkbox', 'tab', 'combobox', 'textbox', 'searchbox', 'menuitem', 'option', 'switch'].includes(elementRole(el));
}

function firstVisibleSelector(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll(selector)) {
    if (isVisible(el) && isUsable(el)) return el;
  }
  return null;
}

function firstVisibleWithin(root: ParentNode, selector: string): HTMLElement | null {
  for (const el of root.querySelectorAll(selector)) {
    if (isVisible(el) && isUsable(el)) return el;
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

function normalizedName(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label')?.trim();
  const raw = aria || el.textContent || (el.tagName === 'INPUT' ? (el as HTMLInputElement).value : '') || el.getAttribute('title') || '';
  return raw.replace(/\s+/gu, ' ').trim();
}

function implicitRole(el: HTMLElement): string {
  if (el.tagName === 'A' && el.hasAttribute('href')) return 'link';
  if (el.tagName === 'BUTTON') return 'button';
  if (el.tagName === 'SELECT') return 'combobox';
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') return 'textbox';
  if (el.tagName === 'SUMMARY') return 'button';
  return '';
}

function elementRole(el: HTMLElement): string {
  return el.getAttribute('role') || implicitRole(el);
}

function landmarkOf(el: HTMLElement): SearchTriggerDescriptor['landmark'] {
  if (el.closest('main')) return 'main';
  if (el.closest('nav')) return 'nav';
  if (el.closest('header')) return 'header';
  if (el.closest('footer')) return 'footer';
  return undefined;
}

export function describeTriggerElement(el: HTMLElement): SearchTriggerDescriptor {
  const group = el.closest(GROUP_SELECTOR);
  return {
    elementId: el.id || undefined,
    testId: el.getAttribute('data-testid') ?? undefined,
    dataT: el.getAttribute('data-t') ?? undefined,
    searchTrigger: el.getAttribute('data-search-trigger') ?? undefined,
    searchHot: el.getAttribute('data-search-hot') ?? undefined,
    dataK: el.getAttribute('data-k') ?? undefined,
    dataMode: el.getAttribute('data-mode') ?? undefined,
    href: el.tagName === 'A' ? (el.getAttribute('href') ?? undefined) : undefined,
    role: elementRole(el) || undefined,
    tag: el.tagName.toLowerCase(),
    name: normalizedName(el) || undefined,
    groupLabel: group?.getAttribute('aria-label') ?? undefined,
    landmark: landmarkOf(el),
  };
}

function landmarkSelector(landmark: SearchTriggerDescriptor['landmark']): string {
  if (landmark === 'main') return 'main';
  if (landmark === 'nav') return 'nav.mainnav';
  if (landmark === 'header') return 'header.topbar';
  if (landmark === 'footer') return 'footer';
  return '';
}

function scopedSelector(base: string, landmark: SearchTriggerDescriptor['landmark']): string {
  const scope = landmarkSelector(landmark);
  return scope ? `${scope} ${base}` : base;
}

function visibleCandidates(selector: string): HTMLElement[] {
  return [...document.querySelectorAll(selector)].filter((el): el is HTMLElement => isVisible(el) && isUsable(el));
}

function firstSemanticMatch(selector: string, descriptor: SearchTriggerDescriptor, filter?: (el: HTMLElement) => boolean): HTMLElement | null {
  const candidates = visibleCandidates(selector).filter((el) => (filter ? filter(el) : true));
  if (candidates.length === 0) return null;
  if (descriptor.name) {
    const named = candidates.filter((el) => normalizedName(el) === descriptor.name);
    const firstNamed = named[0];
    if (firstNamed) return firstNamed;
  }
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

function resolveById(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  return isVisible(el) && isUsable(el) ? el : null;
}

function resolveDescriptor(descriptor: SearchTriggerDescriptor): HTMLElement | null {
  if (descriptor.elementId) {
    const byId = resolveById(descriptor.elementId);
    if (byId) return byId;
  }
  if (descriptor.searchTrigger) {
    const found = firstSemanticMatch(attrSelector('data-search-trigger', descriptor.searchTrigger), descriptor);
    if (found) return found;
  }
  if (descriptor.searchHot) {
    const found = firstSemanticMatch(attrSelector('data-search-hot', descriptor.searchHot), descriptor);
    if (found) return found;
  }
  if (descriptor.testId) {
    const found = firstSemanticMatch(attrSelector('data-testid', descriptor.testId), descriptor);
    if (found) return found;
  }
  if (descriptor.dataT) {
    const found = firstSemanticMatch(scopedSelector(attrSelector('data-t', descriptor.dataT), descriptor.landmark), descriptor);
    if (found) return found;
  }
  if (descriptor.dataK) {
    const found = firstSemanticMatch(scopedSelector(attrSelector('data-k', descriptor.dataK), descriptor.landmark), descriptor);
    if (found) return found;
  }
  if (descriptor.dataMode) {
    const found = firstSemanticMatch(scopedSelector(attrSelector('data-mode', descriptor.dataMode), descriptor.landmark), descriptor, (el) =>
      descriptor.groupLabel ? el.closest(GROUP_SELECTOR)?.getAttribute('aria-label') === descriptor.groupLabel : true,
    );
    if (found) return found;
  }
  if (descriptor.href) {
    const found = firstSemanticMatch(scopedSelector(`a[href="${cssEscape(descriptor.href)}"]`, descriptor.landmark), descriptor);
    if (found) return found;
  }
  if (descriptor.role && descriptor.name) {
    const base = descriptor.tag ?? 'a, button, input, select, textarea, summary, [role], [tabindex]';
    const found = firstSemanticMatch(scopedSelector(base, descriptor.landmark), descriptor, (el) => {
      if (elementRole(el) !== descriptor.role) return false;
      if (!descriptor.groupLabel) return true;
      return el.closest(GROUP_SELECTOR)?.getAttribute('aria-label') === descriptor.groupLabel;
    });
    if (found) return found;
  }
  return null;
}

export interface ReturnFocusFallback {
  readonly sectionHeadingId?: string;
  readonly sectionId?: string;
}

export function describeFallbackSection(el: HTMLElement): ReturnFocusFallback {
  const section = el.closest<HTMLElement>('section, aside, article, [role="region"]');
  if (section) {
    const labelledBy = section.getAttribute('aria-labelledby')?.trim();
    const firstLabelId = labelledBy ? labelledBy.split(/\s+/u)[0] : undefined;
    const heading = section.querySelector<HTMLElement>('h2[id], h3[id], h1[id]');
    const sectionHeadingId = firstLabelId || heading?.id || undefined;
    const sectionId = section.id || el.closest<HTMLElement>('[id]')?.id || undefined;
    return { sectionHeadingId, sectionId };
  }
  const nearest = el.closest<HTMLElement>('[id]');
  return nearest?.id ? { sectionId: nearest.id } : {};
}

export function resolveReturnFocusElement(
  trigger: SearchTrigger,
  directEl: HTMLElement | null,
  main: HTMLElement | null,
  allowDirect: boolean,
  fallback?: ReturnFocusFallback,
): HTMLElement | null {
  if (allowDirect && directEl?.isConnected && isVisible(directEl) && isUsable(directEl) && isFocusableControl(directEl)) return directEl;
  let semantic: HTMLElement | null = null;
  if (trigger.kind === 'home-search') semantic = firstVisibleSelector('[data-search-trigger="home-search"]');
  else if (trigger.kind === 'home-hot' && trigger.term) semantic = firstVisibleSelector(`[data-search-hot="${cssEscape(trigger.term)}"]`);
  else if (trigger.kind === 'topbar-search') semantic = firstVisibleSelector('header.topbar .searchbtn');
  else if (trigger.kind === 'not-found-search') semantic = firstVisibleSelector('[data-search-trigger="not-found-search"]');
  else if (trigger.kind === 'hotkey' && trigger.elementId) semantic = resolveById(trigger.elementId);
  if (!semantic && trigger.descriptor) semantic = resolveDescriptor(trigger.descriptor);
  if (semantic && isVisible(semantic) && isUsable(semantic)) return semantic;
  if (fallback?.sectionHeadingId) {
    const heading = document.getElementById(fallback.sectionHeadingId);
    if (isVisible(heading)) return heading;
  }
  if (fallback?.sectionId) {
    const section = document.getElementById(fallback.sectionId);
    if (isVisible(section)) {
      const heading = firstVisibleWithin(section, 'h2, h3, h1');
      return heading ?? section;
    }
  }
  const topbar = firstVisibleSelector('header.topbar .searchbtn');
  if (topbar) return topbar;
  return main;
}

export function focusRestoredReturnTarget(target: HTMLElement | null, main: HTMLElement | null) {
  if (!target) return;
  if (target !== main && Boolean(main?.contains(target)) && !target.closest('header.topbar')) {
    const rect = target.getBoundingClientRect();
    const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    if (rect.top < topbarBottom + 8 || rect.bottom > window.innerHeight - 8) {
      target.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }
  focusAsTarget(target, { preventScroll: true });
}

function parseRouteSearch(fullUrl: string): URLSearchParams {
  const noHash = fullUrl.split('#')[0] ?? fullUrl;
  const queryAt = noHash.indexOf('?');
  return new URLSearchParams(queryAt >= 0 ? noHash.slice(queryAt + 1) : '');
}

function routePath(fullUrl: string): string {
  return fullUrl.split(/[?#]/u)[0] ?? fullUrl;
}

function formationsPageReady(sourceFullUrl: string): boolean {
  if (
    [
      'formations-error',
      'formations-invalid-civ',
      'formations-no-routes',
      'formations-invalid-route',
      'formations-invalid-age',
      'formations-invalid-pick',
      'formations-candidate-only',
    ].some((id) => visibleByTestId(id))
  )
    return true;
  const params = parseRouteSearch(sourceFullUrl);
  const hasCivOrRoute = params.has('civ') || params.has('route');
  if (!hasCivOrRoute) return Boolean(visibleByTestId('formations-empty'));
  if (visibleByTestId('formations-loading')) return false;
  const panel = visibleByTestId('formation-route-panel');
  if (!panel) return false;
  const routeId = params.get('route');
  if (!routeId) return true;
  const anchor = document.getElementById(`formation-${routeId}`);
  return Boolean(anchor && panel.contains(anchor));
}

function sandboxPageReady(hadResult: boolean): boolean {
  const stateEl = document.querySelector('[data-sandbox-replay-state]');
  const state = stateEl?.getAttribute('data-sandbox-replay-state');
  if (state === 'error' || visibleByTestId('cbo-solve-error') || visibleByTestId('error-recovery')) return true;
  if (!state) return false;
  if (hadResult) return state === 'ready' && isVisible(document.querySelector('.cbo-result'));
  return (state === 'idle' || state === 'ready') && isVisible(document.querySelector('.cbo-layout'));
}

export interface TerminalRestoreErrorTarget {
  readonly scrollEl: HTMLElement;
  readonly focusEl: HTMLElement;
}

export function terminalRestoreErrorTarget(record: SearchReturnRecord): TerminalRestoreErrorTarget | null {
  const recovery = visibleByTestId('error-recovery');
  if (recovery) return { scrollEl: recovery, focusEl: firstVisibleWithin(recovery, 'button, a[href]') ?? recovery };
  if (routePath(record.sourceFullUrl) !== '/sandbox') return null;
  const explicit = visibleByTestId('cbo-solve-error');
  const scrollEl = explicit ?? firstVisibleSelector('[data-sandbox-replay-state="error"]');
  if (!scrollEl) return null;
  return { scrollEl, focusEl: firstVisibleWithin(scrollEl, 'button, a[href]') ?? scrollEl };
}

export function revealTerminalRestoreError(target: TerminalRestoreErrorTarget) {
  const headerBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
  const rect = target.scrollEl.getBoundingClientRect();
  if (rect.top < headerBottom + 8 || rect.bottom > window.innerHeight - 8) {
    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.max(0, Math.min(maxScrollY, rect.top + window.scrollY - headerBottom - 12));
    window.scrollTo(0, targetY);
  }
  focusAsTarget(target.focusEl, { preventScroll: true });
}

export function pageReadyForRestore(record: SearchReturnRecord, main: HTMLElement | null): boolean {
  if (visibleByTestId('error-recovery')) return true;
  const path = routePath(record.sourceFullUrl);
  if (path === '/sandbox') return sandboxPageReady(record.hadSandboxResult);
  if (path === '/formations') return formationsPageReady(record.sourceFullUrl);
  if (path === '/duel')
    return Boolean(isVisible(document.querySelector('#duel-res')) || isVisible(document.querySelector('.duel-sides')) || visibleByTestId('error-recovery'));
  if (path.startsWith('/building/')) {
    const params = parseRouteSearch(record.sourceFullUrl);
    if (params.get('tab') === 'garrison') return Boolean(visibleByTestId('garrison-preview'));
    if (record.trigger.descriptor?.testId === 'building-healing-entry') {
      return Boolean(
        visibleByTestId('building-healing-entry') ||
          visibleByTestId('building-healing-guide') ||
          isVisible(document.querySelector('[data-t="healing-error"]')) ||
          isVisible(document.querySelector('[data-t="healing-no-target"]')),
      );
    }
    return Boolean(isVisible(document.querySelector('#building h1')));
  }
  if (path.startsWith('/unit/')) {
    return Boolean(isVisible(document.querySelector('#unit h1')));
  }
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
