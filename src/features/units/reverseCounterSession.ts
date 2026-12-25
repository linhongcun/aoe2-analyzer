import { useCallback, useState } from 'react';

export interface ReverseCounterLocation {
  pathname: string;
  search: string;
  hash: string;
}

export interface ReverseCounterSession {
  version: 1;
  location: ReverseCounterLocation;
  filters: { civ: string; age: number | null };
  collapsed: string[];
  expandedRows: string[];
  openPk: { category: string; id: number } | null;
  anchor: string | null;
  fallbackAnchor: string | null;
  offset: number;
  focus: string | null;
  detailsExpanded?: boolean;
}

export interface ReverseCounterScrollAnchor {
  readonly version: 1;
  readonly targetId: number;
  readonly location: ReverseCounterLocation;
  readonly anchor: string | null;
  readonly fallbackAnchor: string | null;
  readonly offset: number;
  readonly focus: string | null;
}

type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const SCROLL_KEY_PREFIX = 'unit-reverse-counters-scroll:v1:';
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 100 && value.every((item) => typeof item === 'string' && item.length <= 160);
const sameLocation = (a: ReverseCounterLocation, b: ReverseCounterLocation) => a.pathname === b.pathname && a.search === b.search && a.hash === b.hash;

export function reverseCounterScrollKey(entryId: string | null | undefined): string | null {
  if (!entryId || typeof entryId !== 'string') return null;
  return `${SCROLL_KEY_PREFIX}${entryId}`;
}

export function readReverseCounterScroll(
  entryId: string | null | undefined,
  targetId: number | null,
  location: ReverseCounterLocation,
  storage: SessionStorageLike | null = sessionStorageOrNull(),
): ReverseCounterScrollAnchor | null {
  const key = reverseCounterScrollKey(entryId);
  if (!key || !storage || targetId === null || !Number.isSafeInteger(targetId) || targetId <= 0) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (record.version !== 1 || record.targetId !== targetId) return null;
    if (!record.location || typeof record.location !== 'object' || Array.isArray(record.location)) return null;
    const savedLoc = record.location as Record<string, unknown>;
    if (
      typeof savedLoc.pathname !== 'string' ||
      typeof savedLoc.search !== 'string' ||
      typeof savedLoc.hash !== 'string' ||
      !sameLocation({ pathname: savedLoc.pathname, search: savedLoc.search, hash: savedLoc.hash }, location)
    ) {
      return null;
    }
    if (typeof record.offset !== 'number' || !Number.isFinite(record.offset) || Math.abs(record.offset) > 10_000) return null;
    const safeOptional = (item: unknown): string | null => (typeof item === 'string' && item.length <= 160 ? item : null);
    return {
      version: 1,
      targetId,
      location: { pathname: savedLoc.pathname, search: savedLoc.search, hash: savedLoc.hash },
      anchor: safeOptional(record.anchor),
      fallbackAnchor: safeOptional(record.fallbackAnchor),
      offset: record.offset,
      focus: safeOptional(record.focus),
    };
  } catch {
    return null;
  }
}

export function writeReverseCounterScroll(
  entryId: string | null | undefined,
  value: ReverseCounterScrollAnchor,
  storage: SessionStorageLike | null = sessionStorageOrNull(),
): boolean {
  const key = reverseCounterScrollKey(entryId);
  if (!key || !storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function reverseCounterSessionKey(targetId: number | null, civ: string, location: ReverseCounterLocation): string | null {
  if (targetId === null || !Number.isSafeInteger(targetId) || targetId <= 0) return null;
  const locationScope = encodeURIComponent(JSON.stringify([civ.trim() ? civ : 'none', location.pathname, location.search, location.hash]));
  return `unit-reverse-counters:v2:${targetId}:${locationScope}`;
}

export function decodeReverseCounterSession(raw: string | null, location: ReverseCounterLocation): ReverseCounterSession | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (record.version !== 1 || !record.location || typeof record.location !== 'object' || Array.isArray(record.location)) return null;
    const savedLocation = record.location as Record<string, unknown>;
    if (
      typeof savedLocation.pathname !== 'string' ||
      typeof savedLocation.search !== 'string' ||
      typeof savedLocation.hash !== 'string' ||
      !sameLocation({ pathname: savedLocation.pathname, search: savedLocation.search, hash: savedLocation.hash }, location)
    )
      return null;
    if (!record.filters || typeof record.filters !== 'object' || Array.isArray(record.filters)) return null;
    const filters = record.filters as Record<string, unknown>;
    if (typeof filters.civ !== 'string' || filters.civ.length > 80) return null;
    if (filters.age !== null && ![1, 2, 3, 4].includes(filters.age as number)) return null;
    if (!isStringList(record.collapsed) || !isStringList(record.expandedRows)) return null;
    if (record.detailsExpanded !== undefined && typeof record.detailsExpanded !== 'boolean') return null;
    if (typeof record.offset !== 'number' || !Number.isFinite(record.offset) || Math.abs(record.offset) > 10_000) return null;
    const safeOptional = (item: unknown): string | null => (typeof item === 'string' && item.length <= 160 ? item : null);
    const savedPk = record.openPk && typeof record.openPk === 'object' && !Array.isArray(record.openPk) ? (record.openPk as Record<string, unknown>) : null;
    const openPk =
      savedPk &&
      typeof savedPk.category === 'string' &&
      savedPk.category.length > 0 &&
      savedPk.category.length <= 160 &&
      Number.isSafeInteger(savedPk.id) &&
      (savedPk.id as number) > 0
        ? { category: savedPk.category, id: savedPk.id as number }
        : null;
    return {
      version: 1,
      location: { pathname: savedLocation.pathname, search: savedLocation.search, hash: savedLocation.hash },
      filters: { civ: filters.civ, age: filters.age as number | null },
      collapsed: [...new Set(record.collapsed)],
      expandedRows: [...new Set(record.expandedRows)],
      openPk,
      anchor: safeOptional(record.anchor),
      fallbackAnchor: safeOptional(record.fallbackAnchor),
      offset: record.offset,
      focus: safeOptional(record.focus),
      ...(typeof record.detailsExpanded === 'boolean' ? { detailsExpanded: record.detailsExpanded } : {}),
    };
  } catch {
    return null;
  }
}

export function sessionWarrantsDetailsOpen(record: ReverseCounterSession | null): boolean {
  if (!record) return false;
  if (record.detailsExpanded === true) return true;
  if (record.detailsExpanded === false) return false;
  return Boolean(
    record.filters.civ ||
    record.filters.age !== null ||
    record.openPk ||
    record.expandedRows.length > 0 ||
    record.collapsed.length > 0 ||
    record.anchor ||
    record.fallbackAnchor ||
    record.focus,
  );
}

function sessionStorageOrNull(): SessionStorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readReverseCounterSession(
  key: string | null,
  location: ReverseCounterLocation,
  storage: SessionStorageLike | null = sessionStorageOrNull(),
): ReverseCounterSession | null {
  if (!key) return null;
  try {
    return storage ? decodeReverseCounterSession(storage.getItem(key), location) : null;
  } catch {
    return null;
  }
}

export function writeReverseCounterSession(
  key: string | null,
  value: ReverseCounterSession,
  storage: SessionStorageLike | null = sessionStorageOrNull(),
): boolean {
  if (!key || !storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function useReverseCounterSession(
  targetId: number | null,
  civ: string,
  location: ReverseCounterLocation,
  entryId: string,
  isTrueHistoryPop: boolean,
) {
  const key = reverseCounterSessionKey(targetId, civ, location);
  const handledKey = JSON.stringify([key, entryId, isTrueHistoryPop, location.pathname, location.search, location.hash]);
  const readCombined = (): ReverseCounterSession | null => {
    const uiSession = readReverseCounterSession(key, location);
    const scrollAnchor = isTrueHistoryPop ? readReverseCounterScroll(entryId, targetId, location) : null;
    if (!uiSession && !scrollAnchor) return null;
    if (uiSession) {
      return {
        ...uiSession,
        anchor: scrollAnchor?.anchor ?? null,
        fallbackAnchor: scrollAnchor?.fallbackAnchor ?? null,
        offset: scrollAnchor?.offset ?? 0,
        focus: scrollAnchor?.focus ?? null,
      };
    }
    return {
      version: 1,
      location: scrollAnchor!.location,
      filters: { civ: '', age: null },
      collapsed: [],
      expandedRows: [],
      openPk: null,
      anchor: scrollAnchor!.anchor,
      fallbackAnchor: scrollAnchor!.fallbackAnchor,
      offset: scrollAnchor!.offset,
      focus: scrollAnchor!.focus,
      detailsExpanded: true,
    };
  };
  const [snapshot, setSnapshot] = useState(() => ({
    identity: handledKey,
    lifecycle: 1,
    record: readCombined(),
  }));
  let captured = snapshot;
  if (snapshot.identity !== handledKey) {
    captured = {
      identity: handledKey,
      lifecycle: snapshot.lifecycle + 1,
      record: readCombined(),
    };
    setSnapshot(captured);
  }
  const [restoredSnapshot, setRestoredSnapshot] = useState<typeof snapshot | null>(null);
  const restoreHandled = restoredSnapshot === captured;
  const restorePending = Boolean(captured.record && isTrueHistoryPop && (captured.record.anchor || captured.record.fallbackAnchor)) && !restoreHandled;
  const markRestored = useCallback(() => setRestoredSnapshot(captured), [captured]);
  return {
    key,
    identity: captured,
    record: captured.record,
    restorePending,
    restoreHandled,
    markRestored,
  };
}
