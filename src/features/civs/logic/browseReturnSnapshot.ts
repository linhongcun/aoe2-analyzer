/**
 * Issue 1685：文明列表回程快照纯逻辑与轻量 session 存储。
 * 只允许进 location.state/sessionStorage，绝不写 URL。
 */
import { civByEn } from '../../../data';

export const CIV_BROWSE_RETURN_KEY = 'aoe2.civBrowseReturn.v1';
export const CIV_BROWSE_RETURN_LIMIT = 12;

export interface CivBrowseReturnSnapshot {
  version: 1;
  id: string;
  sourceKey: string;
  sourceIdx: number;
  view: 'list';
  search: string;
  civ: string;
  createdAt: number;
  consumed?: boolean;
  listView?: 'grid' | 'compact';
  scrollY?: number;
  cardTop?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  civChanged?: boolean;
}

export interface CivBrowseRestoreState {
  originId?: string;
  sourceView?: 'list';
  targetCiv: string;
}

export interface CivBrowseRestoreRequest {
  targetCiv: string;
  originId?: string;
  source: 'state' | 'pop';
  key: string;
  snapshot?: CivBrowseReturnSnapshot;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateCivBrowseReturnSnapshot(raw: unknown): CivBrowseReturnSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    item.version !== 1 ||
    !nonEmptyString(item.id) ||
    !nonEmptyString(item.sourceKey) ||
    !finiteNumber(item.sourceIdx) ||
    item.view !== 'list' ||
    typeof item.search !== 'string' ||
    !nonEmptyString(item.civ) ||
    !finiteNumber(item.createdAt)
  )
    return null;
  const listView = item.listView === 'grid' || item.listView === 'compact' ? item.listView : undefined;
  const scrollY = finiteNumber(item.scrollY) ? item.scrollY : undefined;
  const cardTop = finiteNumber(item.cardTop) ? item.cardTop : undefined;
  const viewportWidth = finiteNumber(item.viewportWidth) ? item.viewportWidth : undefined;
  const viewportHeight = finiteNumber(item.viewportHeight) ? item.viewportHeight : undefined;
  const civChanged = item.civChanged === true ? true : undefined;
  return {
    version: 1,
    id: item.id,
    sourceKey: item.sourceKey,
    sourceIdx: item.sourceIdx,
    view: 'list',
    search: item.search,
    civ: item.civ,
    createdAt: item.createdAt,
    ...(item.consumed === true ? { consumed: true } : {}),
    ...(listView ? { listView } : {}),
    ...(scrollY !== undefined ? { scrollY } : {}),
    ...(cardTop !== undefined ? { cardTop } : {}),
    ...(viewportWidth !== undefined ? { viewportWidth } : {}),
    ...(viewportHeight !== undefined ? { viewportHeight } : {}),
    ...(civChanged ? { civChanged: true } : {}),
  };
}

export function parseCivBrowseReturnSnapshots(raw: string | null): CivBrowseReturnSnapshot[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(validateCivBrowseReturnSnapshot)
      .filter((item): item is CivBrowseReturnSnapshot => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, CIV_BROWSE_RETURN_LIMIT);
  } catch {
    return [];
  }
}

export function upsertCivBrowseReturnSnapshot(items: readonly CivBrowseReturnSnapshot[], snapshot: CivBrowseReturnSnapshot): CivBrowseReturnSnapshot[] {
  return [snapshot, ...items.filter((item) => item.id !== snapshot.id)].sort((a, b) => b.createdAt - a.createdAt).slice(0, CIV_BROWSE_RETURN_LIMIT);
}

export function consumeCivBrowseReturnSnapshotInList(items: readonly CivBrowseReturnSnapshot[], id: string): CivBrowseReturnSnapshot[] {
  return items.map((item) => (item.id === id ? { ...item, consumed: true } : item));
}

export function findCivBrowseReturnById(items: readonly CivBrowseReturnSnapshot[], id: unknown): CivBrowseReturnSnapshot | null {
  if (!nonEmptyString(id)) return null;
  return items.find((item) => item.id === id && !item.consumed) ?? null;
}

export function findCivBrowseReturnForPop(
  items: readonly CivBrowseReturnSnapshot[],
  criteria: { sourceKey: string; sourceIdx: number; search: string },
): CivBrowseReturnSnapshot | null {
  return items.find((item) => !item.consumed && item.sourceKey === criteria.sourceKey && item.sourceIdx === criteria.sourceIdx && item.search === criteria.search) ?? null;
}

export function readCivBrowseRestoreState(raw: unknown): CivBrowseRestoreState | null {
  if (!raw || typeof raw !== 'object') return null;
  const restore = (raw as Record<string, unknown>).civBrowseRestore;
  if (!restore || typeof restore !== 'object') return null;
  const item = restore as Record<string, unknown>;
  if (!nonEmptyString(item.targetCiv) || !civByEn(item.targetCiv)) return null;
  const sourceView = item.sourceView === 'list' ? item.sourceView : undefined;
  const originId = nonEmptyString(item.originId) ? item.originId : undefined;
  return { targetCiv: item.targetCiv, ...(sourceView ? { sourceView } : {}), ...(originId ? { originId } : {}) };
}

/** Carry only a live browse origin through navigation within a detail visit. */
export function readLiveCivBrowseOrigin(raw: unknown, civ: string) {
  const state = readCivBrowseRestoreState(raw);
  if (!state?.originId || state.targetCiv !== civ) return undefined;
  const snapshot = findCivBrowseReturnById(readCivBrowseReturnSnapshots(), state.originId);
  if (!snapshot || (state.sourceView && state.sourceView !== snapshot.view)) return undefined;
  return { originId: snapshot.id, sourceView: snapshot.view };
}

export function resolveCivBrowseRestoreRequest(args: {
  state: unknown;
  navigationType: 'POP' | 'PUSH' | 'REPLACE';
  locationKey: string;
  locationSearch: string;
  sourceKey: string | null;
  sourceIdx: number;
  snapshots: readonly CivBrowseReturnSnapshot[];
}): CivBrowseRestoreRequest | null {
  const state = readCivBrowseRestoreState(args.state);
  if (args.navigationType === 'PUSH' && state) {
    if (!state.originId) return null;
    const snapshot = findCivBrowseReturnById(args.snapshots, state.originId);
    if (!snapshot) return null;
    const targetCiv = state.targetCiv;
    return {
      targetCiv,
      originId: state.originId,
      source: 'state',
      key: `state:${args.locationKey}:${snapshot.id}:${targetCiv}`,
      snapshot,
    };
  }
  if (args.navigationType !== 'POP' || !args.sourceKey) return null;
  const snapshot = findCivBrowseReturnForPop(args.snapshots, {
    sourceKey: args.sourceKey,
    sourceIdx: args.sourceIdx,
    search: args.locationSearch.replace(/^\?/u, ''),
  });
  if (!snapshot) return null;
  return { targetCiv: snapshot.civ, originId: snapshot.id, source: 'pop', key: `pop:${snapshot.id}`, snapshot };
}

let memoryRaw: string | null = null;

function storageGet(): string | null {
  try {
    return window.sessionStorage.getItem(CIV_BROWSE_RETURN_KEY);
  } catch {
    return memoryRaw;
  }
}

function storageSet(value: string): void {
  memoryRaw = value;
  try {
    window.sessionStorage.setItem(CIV_BROWSE_RETURN_KEY, value);
  } catch {
    // sessionStorage 不可用时使用模块内存 fallback。
  }
}

export function readCivBrowseReturnSnapshots(): CivBrowseReturnSnapshot[] {
  if (typeof window === 'undefined') return parseCivBrowseReturnSnapshots(memoryRaw);
  return parseCivBrowseReturnSnapshots(storageGet());
}

function writeCivBrowseReturnSnapshots(items: readonly CivBrowseReturnSnapshot[]): void {
  storageSet(JSON.stringify(items.slice(0, CIV_BROWSE_RETURN_LIMIT)));
}

export function captureCivBrowseReturnSnapshot(input: Omit<CivBrowseReturnSnapshot, 'version' | 'createdAt'> & { createdAt?: number }): CivBrowseReturnSnapshot {
  const snapshot: CivBrowseReturnSnapshot = {
    version: 1,
    id: input.id,
    sourceKey: input.sourceKey,
    sourceIdx: input.sourceIdx,
    view: input.view,
    search: input.search,
    civ: input.civ,
    createdAt: input.createdAt ?? Date.now(),
    ...(input.listView ? { listView: input.listView } : {}),
    ...(finiteNumber(input.scrollY) ? { scrollY: input.scrollY } : {}),
    ...(finiteNumber(input.cardTop) ? { cardTop: input.cardTop } : {}),
    ...(finiteNumber(input.viewportWidth) ? { viewportWidth: input.viewportWidth } : {}),
    ...(finiteNumber(input.viewportHeight) ? { viewportHeight: input.viewportHeight } : {}),
    ...(input.civChanged ? { civChanged: true } : {}),
  };
  writeCivBrowseReturnSnapshots(upsertCivBrowseReturnSnapshot(readCivBrowseReturnSnapshots(), snapshot));
  return snapshot;
}

export function consumeStoredCivBrowseReturnSnapshot(id: string): void {
  writeCivBrowseReturnSnapshots(consumeCivBrowseReturnSnapshotInList(readCivBrowseReturnSnapshots(), id));
}

export function updateStoredCivBrowseReturnSnapshotCiv(id: string, civ: string): void {
  writeCivBrowseReturnSnapshots(
    readCivBrowseReturnSnapshots().map((item) => (item.id === id && !item.consumed && item.civ !== civ ? { ...item, civ, civChanged: true } : item)),
  );
}

export function makeCivBrowseRestoreState(input: CivBrowseRestoreState): { civBrowseRestore: CivBrowseRestoreState } {
  return { civBrowseRestore: input };
}
