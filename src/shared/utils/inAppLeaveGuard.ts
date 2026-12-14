export interface InAppLeaveOptions {
  readonly triggerEl?: HTMLElement | null;
  readonly onCancel?: () => void;
}

export type InAppLeaveGuard = (targetPath: string, proceed: () => void, options?: InAppLeaveOptions) => boolean;
export type InAppForwardNavigator = (targetPath: string) => void;

let activeGuard: InAppLeaveGuard | null = null;
let forwardNavigator: InAppForwardNavigator | null = null;
let leaveDialogActive = false;

export function registerInAppLeaveGuard(guard: InAppLeaveGuard): () => void {
  activeGuard = guard;
  return () => {
    if (activeGuard === guard) activeGuard = null;
  };
}

export function registerInAppForwardNavigator(navigator: InAppForwardNavigator): () => void {
  forwardNavigator = navigator;
  return () => {
    if (forwardNavigator === navigator) forwardNavigator = null;
  };
}

export function normalizeInAppTargetPath(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.startsWith('javascript:') || value.startsWith('mailto:') || value.startsWith('tel:')) return null;
  if (value.startsWith('#') && !value.startsWith('#/')) return null;
  try {
    if (value.startsWith('#/')) return value.slice(1);
    if (value.startsWith('/')) return value;
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (url.hash.startsWith('#/')) return url.hash.slice(1);
    if (url.pathname.startsWith('/')) return `${url.pathname}${url.search}`;
    return null;
  } catch {
    return null;
  }
}

export function currentInAppPath(): string {
  if (typeof window === 'undefined') return '/';
  const hash = window.location.hash;
  if (hash.startsWith('#/')) return hash.slice(1);
  return `${window.location.pathname}${window.location.search}`;
}

export function splitInAppPath(path: string): { readonly pathname: string; readonly search: string } {
  const q = path.indexOf('?');
  return q >= 0 ? { pathname: path.slice(0, q), search: path.slice(q) } : { pathname: path, search: '' };
}

export function leavesCurrentSandboxPlan(targetPath: string, currentPath = currentInAppPath()): boolean {
  const current = splitInAppPath(currentPath);
  const target = splitInAppPath(targetPath);
  if (current.pathname !== '/sandbox') return false;
  if (target.pathname !== '/sandbox') return true;
  return `${target.pathname}${target.search}` !== `${current.pathname}${current.search}`;
}

export function requestInAppLeave(targetPath: string, proceed: () => void, options?: InAppLeaveOptions): void {
  if (!leavesCurrentSandboxPlan(targetPath)) {
    proceed();
    return;
  }
  if (activeGuard?.(targetPath, proceed, options)) return;
  proceed();
}

export function performInAppForwardNavigate(targetPath: string, fallback?: (targetPath: string) => void): void {
  if (forwardNavigator) {
    forwardNavigator(targetPath);
    return;
  }
  if (fallback) {
    fallback(targetPath);
    return;
  }
  window.location.hash = targetPath.startsWith('/') ? `#${targetPath}` : `#/${targetPath}`;
}

export function setInAppLeaveDialogActive(active: boolean): void {
  leaveDialogActive = active;
}

export function hasActiveInAppLeaveDialog(): boolean {
  return leaveDialogActive || (typeof document !== 'undefined' && document.querySelector('[data-practice-clear-dialog]') !== null);
}
