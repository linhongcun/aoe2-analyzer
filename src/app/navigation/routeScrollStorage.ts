/** 路由滚动条目标记、LRU 持久化存储与预留匹配工具（非 React 渲染层）。 */
import { normalizeFullRoute } from '../../domain/portalNavigation';
import {
  hasPendingTreeSummaryFocus,
  normalizeInitialDocumentNavKind,
  upsertScrollRecordLru,
  type InitialDocumentNavKind,
  type RouteScrollRecord,
} from '../../domain/routeScroll';
import type { RouteScrollOwnerId, RouteScrollReservation } from '../../shared/utils/routeScrollOwner';

export const SCROLL_ENTRY_STATE_KEY = 'aoe2ScrollEntry';
export const SCROLL_STORAGE_KEY = 'aoe2.routeScroll.v1';
export const MAX_SCROLL_RECORDS = 64;
export const DEFAULT_RESERVATION_TTL_MS = 8000;

export interface ActiveReservation extends RouteScrollReservation {
  readonly expiresAt: number;
}

export interface ShellSessionState {
  active: boolean;
  readonly seq: number;
  rafId: number | null;
  timeoutId: ReturnType<typeof setTimeout> | null;
  quietTimerId: ReturnType<typeof setTimeout> | null;
  resizeObserver: ResizeObserver | null;
  mutationObserver: MutationObserver | null;
}

export function readWindowHashRoute(): string {
  if (typeof window === 'undefined') return '/';
  const raw = window.location.hash.replace(/^#/, '');
  return normalizeFullRoute(raw || '/');
}

export function readHistoryStateObject(): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  const raw: unknown = window.history.state;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
}

export function readHistoryEntryId(): string | null {
  const val = readHistoryStateObject()?.[SCROLL_ENTRY_STATE_KEY];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

export function mintEntryId(): string {
  if (typeof window !== 'undefined' && typeof window.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(3);
    window.crypto.getRandomValues(buf);
    return `rs-${Array.from(buf, (n) => n.toString(36)).join('-')}`;
  }
  return `rs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function stampHistoryEntryId(entryId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const state = readHistoryStateObject();
    if (state?.[SCROLL_ENTRY_STATE_KEY] === entryId) return;
    window.history.replaceState({ ...(state ?? {}), idx: state?.idx ?? null, [SCROLL_ENTRY_STATE_KEY]: entryId }, '');
  } catch {
    // 忽略受限历史栈写入异常
  }
}

export function readInitialDocumentNavKind(): InitialDocumentNavKind {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return 'navigate';
  const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  return normalizeInitialDocumentNavKind(entry?.type);
}

export function loadPersistedRecords(): RouteScrollRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: RouteScrollRecord[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Partial<RouteScrollRecord>;
      if (
        typeof rec.entryId === 'string' &&
        rec.entryId.length > 0 &&
        typeof rec.pageKey === 'string' &&
        rec.pageKey.length > 0 &&
        typeof rec.scrollY === 'number' &&
        Number.isFinite(rec.scrollY) &&
        rec.scrollY >= 0 &&
        typeof rec.updatedAt === 'number' &&
        Number.isFinite(rec.updatedAt)
      ) {
        valid.push({
          entryId: rec.entryId,
          pageKey: rec.pageKey,
          scrollY: Math.round(rec.scrollY),
          updatedAt: rec.updatedAt,
        });
      }
    }
    return valid.slice(-MAX_SCROLL_RECORDS);
  } catch {
    return [];
  }
}

export function persistRecords(records: readonly RouteScrollRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(records.slice(-MAX_SCROLL_RECORDS)));
  } catch {
    // 隐私模式或禁写存储时自动退化为纯内存
  }
}

function matchCivRouteParam(pathname: string): string | null {
  const match = /^\/civ\/([^/]+)\/?$/u.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function isSameCivCaseMatch(pathname: string, state: unknown): boolean {
  const rawCiv = matchCivRouteParam(pathname);
  if (!rawCiv) return false;
  if (hasPendingTreeSummaryFocus(state, rawCiv)) return true;
  if (state && typeof state === 'object' && !Array.isArray(state)) {
    const ts = (state as Record<string, unknown>).treeSummary;
    if (ts && typeof ts === 'object' && !Array.isArray(ts)) {
      const civ = (ts as Record<string, unknown>).civ;
      if (typeof civ === 'string' && hasPendingTreeSummaryFocus(state, civ)) return true;
    }
  }
  return false;
}

export function matchReservation(
  reservations: readonly ActiveReservation[],
  args: {
    readonly isTrueHistoryPop: boolean;
    readonly entryId: string;
    readonly pageKey: string;
    readonly search: string;
    readonly previousPath: string | null;
  },
): ActiveReservation | null {
  const now = Date.now();
  for (let i = reservations.length - 1; i >= 0; i -= 1) {
    const r = reservations[i]!;
    if (r.expiresAt < now) continue;
    if (args.isTrueHistoryPop) {
      if (r.mode !== 'return-pop') continue;
      if (r.sourceEntryId && r.sourceEntryId !== args.entryId) continue;
      if (r.sourcePageKey && r.sourcePageKey !== args.pageKey) continue;
      if (r.expectedPreviousPath && args.previousPath !== r.expectedPreviousPath) continue;
      return r;
    }
    if (r.mode !== 'next-forward') continue;
    if (r.targetPageKey && r.targetPageKey !== args.pageKey) continue;
    if (r.expectedSearch !== undefined && r.expectedSearch !== args.search) continue;
    return r;
  }
  return null;
}

export function cleanupShellSession(session: ShellSessionState | null): void {
  if (!session) return;
  session.active = false;
  if (session.rafId !== null) cancelAnimationFrame(session.rafId);
  if (session.timeoutId !== null) clearTimeout(session.timeoutId);
  if (session.quietTimerId !== null) clearTimeout(session.quietTimerId);
  session.resizeObserver?.disconnect();
  session.mutationObserver?.disconnect();
}

export interface RouteScrollStore {
  getRecords(): RouteScrollRecord[];
  record(entryId: string, pageKey: string, rawY: number, flushNow: boolean): void;
  flush(): void;
  getReservations(): ActiveReservation[];
  reserve(reservation: RouteScrollReservation): void;
  removeReservation(ownerId: RouteScrollOwnerId): void;
}

export function createRouteScrollStore(): RouteScrollStore {
  let records: RouteScrollRecord[] | null = null;
  let dirty = false;
  let reservations: ActiveReservation[] = [];

  const ensureRecords = (): RouteScrollRecord[] => {
    if (records === null) records = loadPersistedRecords();
    return records;
  };

  return {
    getRecords: ensureRecords,
    record(entryId, pageKey, rawY, flushNow) {
      if (!entryId || !pageKey || !Number.isFinite(rawY)) return;
      const y = Math.max(0, Math.round(rawY));
      records = upsertScrollRecordLru(
        ensureRecords(),
        { entryId, pageKey, scrollY: y, updatedAt: Date.now() },
        MAX_SCROLL_RECORDS,
      );
      dirty = true;
      if (flushNow) {
        dirty = false;
        persistRecords(records);
      }
    },
    flush() {
      if (!dirty || !records) return;
      dirty = false;
      persistRecords(records);
    },
    getReservations() {
      return reservations;
    },
    reserve(reservation) {
      const ttl = reservation.ttlMs ?? DEFAULT_RESERVATION_TTL_MS;
      const now = Date.now();
      reservations = [
        ...reservations.filter((item) => item.expiresAt >= now && item.ownerId !== reservation.ownerId),
        { ...reservation, expiresAt: now + ttl },
      ];
    },
    removeReservation(ownerId) {
      reservations = reservations.filter((item) => item.ownerId !== ownerId);
    },
  };
}
