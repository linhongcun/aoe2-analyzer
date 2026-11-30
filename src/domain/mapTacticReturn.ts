/**
 * Issue 1685：地图战术卡跨工具回程快照的纯逻辑。
 * 只做类型、校验、LRU 归并与匹配；不接触 window/sessionStorage。
 */
import type { MapTacticsCollection } from './mapTactics';

export const MAP_TACTIC_RETURN_VERSION = 1;
export const MAP_TACTIC_RETURN_LIMIT = 12;
export const MAP_TACTIC_RETURN_TTL_MS = 24 * 60 * 60 * 1000;

export interface MapTacticReturnSnapshot {
  version: 1;
  id: string;
  originKey: string;
  originIdx: number;
  mapId: string;
  mapNameZh: string;
  originSearch: string;
  expandedIds: string[];
  originTacticId: string;
  originTacticTitle: string;
  toolPathname: string;
  createdAt: number;
  consumed?: boolean;
}

export interface MapTacticReturnInput {
  id: string;
  originKey: string;
  originIdx: number;
  mapId: string;
  mapNameZh: string;
  originSearch: string;
  expandedIds: readonly string[];
  originTacticId: string;
  originTacticTitle: string;
  toolPathname: string;
  createdAt?: number;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateMapTacticReturnSnapshot(raw: unknown): MapTacticReturnSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    item.version !== MAP_TACTIC_RETURN_VERSION ||
    !nonEmptyString(item.id) ||
    !nonEmptyString(item.originKey) ||
    !finiteNumber(item.originIdx) ||
    !nonEmptyString(item.mapId) ||
    !nonEmptyString(item.mapNameZh) ||
    typeof item.originSearch !== 'string' ||
    !Array.isArray(item.expandedIds) ||
    !item.expandedIds.every(nonEmptyString) ||
    !nonEmptyString(item.originTacticId) ||
    !nonEmptyString(item.originTacticTitle) ||
    !nonEmptyString(item.toolPathname) ||
    !item.toolPathname.startsWith('/') ||
    item.toolPathname.startsWith('//') ||
    !finiteNumber(item.createdAt)
  )
    return null;
  return {
    version: 1,
    id: item.id,
    originKey: item.originKey,
    originIdx: item.originIdx,
    mapId: item.mapId,
    mapNameZh: item.mapNameZh,
    originSearch: item.originSearch,
    expandedIds: [...new Set(item.expandedIds as string[])],
    originTacticId: item.originTacticId,
    originTacticTitle: item.originTacticTitle,
    toolPathname: item.toolPathname,
    createdAt: item.createdAt,
    ...(item.consumed === true ? { consumed: true } : {}),
  };
}

export function parseMapTacticReturnSnapshots(raw: string | null, now = Date.now()): MapTacticReturnSnapshot[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(validateMapTacticReturnSnapshot)
      .filter((item): item is MapTacticReturnSnapshot => item !== null)
      .filter((item) => now - item.createdAt <= MAP_TACTIC_RETURN_TTL_MS)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAP_TACTIC_RETURN_LIMIT);
  } catch {
    return [];
  }
}

export function serializeMapTacticReturnSnapshots(items: readonly MapTacticReturnSnapshot[]): string {
  return JSON.stringify(items.slice(0, MAP_TACTIC_RETURN_LIMIT));
}

export function upsertMapTacticReturnSnapshot(items: readonly MapTacticReturnSnapshot[], input: MapTacticReturnInput): { snapshot: MapTacticReturnSnapshot; items: MapTacticReturnSnapshot[] } {
  const snapshot: MapTacticReturnSnapshot = {
    version: 1,
    id: input.id,
    originKey: input.originKey,
    originIdx: input.originIdx,
    mapId: input.mapId,
    mapNameZh: input.mapNameZh,
    originSearch: input.originSearch,
    expandedIds: [...new Set(input.expandedIds)],
    originTacticId: input.originTacticId,
    originTacticTitle: input.originTacticTitle,
    toolPathname: input.toolPathname,
    createdAt: input.createdAt ?? Date.now(),
  };
  const next = [snapshot, ...items.filter((item) => item.id !== snapshot.id)].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAP_TACTIC_RETURN_LIMIT);
  return { snapshot, items: next };
}

export function consumeMapTacticReturnSnapshot(items: readonly MapTacticReturnSnapshot[], id: string): MapTacticReturnSnapshot[] {
  return items.map((item) => (item.id === id ? { ...item, consumed: true } : item));
}

export function discardMapTacticReturnSnapshot(items: readonly MapTacticReturnSnapshot[], id: string): MapTacticReturnSnapshot[] {
  return items.filter((item) => item.id !== id);
}

export function findMapTacticReturnById(items: readonly MapTacticReturnSnapshot[], id: unknown): MapTacticReturnSnapshot | null {
  if (typeof id !== 'string' || !id) return null;
  return items.find((item) => item.id === id && !item.consumed) ?? null;
}

/** Resolve the visit before selecting a map: on a bare URL, the map is in the visit, not the query. */
export function resolveMapTacticReturnLanding(
  items: readonly MapTacticReturnSnapshot[],
  criteria: { action: 'PUSH' | 'POP' | 'REPLACE'; state: unknown; entryKey: string | null; entryIdx: number; search: URLSearchParams; knownIds: readonly string[] },
): MapTacticReturnSnapshot | null {
  const { action, entryKey, entryIdx, search, knownIds } = criteria;
  const state = criteria.state && typeof criteria.state === 'object' ? (criteria.state as Record<string, unknown>) : null;
  const visit = action === 'PUSH' && state?.mapTacticReturnExplicit === true
    ? findMapTacticReturnById(items, state.mapTacticReturnId)
    : action === 'POP' && entryKey
      ? items.find((item) => !item.consumed && item.originKey === entryKey && item.originIdx === entryIdx)
      : null;
  const raw = search.get('map');
  if (!visit || visit.originSearch !== search.toString() || !knownIds.includes(visit.mapId) || (raw !== null && raw !== visit.mapId)) return null;
  return visit;
}

export function restorableExpandedTacticIds(snapshot: MapTacticReturnSnapshot, collection: MapTacticsCollection): string[] {
  const valid = new Set(collection.tactics.map((item) => item.id));
  if (!valid.has(snapshot.originTacticId)) return [];
  const restored = snapshot.expandedIds.filter((id) => valid.has(id));
  return restored.includes(snapshot.originTacticId) ? restored : [...restored, snapshot.originTacticId];
}
