/**
 * Issue 1685：文明列表/地球回程快照纯逻辑与轻量 session 存储。
 * 只允许进 location.state/sessionStorage，绝不写 URL。
 */
import { civByEn } from '../../../data';
import { clampPose, dotVec3, horizonDotThreshold, latLngToUnitVec3 } from '../globe/math';
import type { CameraPose } from '../globe/types';

export const CIV_BROWSE_RETURN_KEY = 'aoe2.civBrowseReturn.v1';
export const CIV_BROWSE_RETURN_LIMIT = 12;

export interface CivBrowseReturnSnapshot {
  version: 1;
  id: string;
  sourceKey: string;
  sourceIdx: number;
  view: 'list' | 'globe';
  search: string;
  civ: string;
  pose?: CameraPose;
  poseCiv?: string;
  createdAt: number;
  consumed?: boolean;
}

export interface CivBrowseRestoreState {
  originId?: string;
  sourceView?: 'list' | 'globe';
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

function validPose(raw: unknown): CameraPose | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const pose = raw as Record<string, unknown>;
  if (!finiteNumber(pose.lat) || !finiteNumber(pose.lng) || !finiteNumber(pose.altitude)) return undefined;
  return clampPose({ lat: pose.lat, lng: pose.lng, altitude: pose.altitude });
}

export function validateCivBrowseReturnSnapshot(raw: unknown): CivBrowseReturnSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    item.version !== 1 ||
    !nonEmptyString(item.id) ||
    !nonEmptyString(item.sourceKey) ||
    !finiteNumber(item.sourceIdx) ||
    (item.view !== 'list' && item.view !== 'globe') ||
    typeof item.search !== 'string' ||
    !nonEmptyString(item.civ) ||
    !finiteNumber(item.createdAt)
  )
    return null;
  // Older v1 snapshots kept a pose only while its owner was also the POP target.
  const owner = Object.hasOwn(item, 'poseCiv') ? item.poseCiv : item.civ;
  const poseCiv = typeof owner === 'string' && civByEn(owner) ? owner : undefined;
  const pose = item.view === 'globe' && poseCiv ? validPose(item.pose) : undefined;
  return {
    version: 1,
    id: item.id,
    sourceKey: item.sourceKey,
    sourceIdx: item.sourceIdx,
    view: item.view,
    search: item.search,
    civ: item.civ,
    ...(pose ? { pose, poseCiv } : {}),
    createdAt: item.createdAt,
    ...(item.consumed === true ? { consumed: true } : {}),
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
  criteria: { sourceKey: string; sourceIdx: number; view: 'list' | 'globe'; search: string },
): CivBrowseReturnSnapshot | null {
  return (
    items.find(
      (item) =>
        !item.consumed && item.sourceKey === criteria.sourceKey && item.sourceIdx === criteria.sourceIdx && item.view === criteria.view && item.search === criteria.search,
    ) ?? null
  );
}

export function readCivBrowseRestoreState(raw: unknown): CivBrowseRestoreState | null {
  if (!raw || typeof raw !== 'object') return null;
  const restore = (raw as Record<string, unknown>).civBrowseRestore;
  if (!restore || typeof restore !== 'object') return null;
  const item = restore as Record<string, unknown>;
  if (!nonEmptyString(item.targetCiv) || !civByEn(item.targetCiv)) return null;
  const sourceView = item.sourceView === 'list' || item.sourceView === 'globe' ? item.sourceView : undefined;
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
  view: 'list' | 'globe';
  snapshots: readonly CivBrowseReturnSnapshot[];
}): CivBrowseRestoreRequest | null {
  const state = readCivBrowseRestoreState(args.state);
  if (args.navigationType === 'PUSH' && state && (!state.sourceView || state.sourceView === args.view)) {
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
    view: args.view,
    search: args.locationSearch.replace(/^\?/u, ''),
  });
  if (!snapshot) return null;
  return { targetCiv: snapshot.civ, originId: snapshot.id, source: 'pop', key: `pop:${snapshot.id}`, snapshot };
}

/** 同一文明且快照镜头里目标图钉仍在正面可见半球时才原位恢复。 */
export function isCivFrontVisibleFromPose(civLat: number, civLng: number, pose: CameraPose): boolean {
  const civVec = latLngToUnitVec3(civLat, civLng);
  const cameraVec = latLngToUnitVec3(pose.lat, pose.lng);
  return dotVec3(civVec, cameraVec) >= horizonDotThreshold(pose.altitude);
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

export function captureCivBrowseReturnSnapshot(input: Omit<CivBrowseReturnSnapshot, 'version' | 'createdAt' | 'poseCiv'> & { createdAt?: number }): CivBrowseReturnSnapshot {
  const pose = validPose(input.pose);
  const snapshot: CivBrowseReturnSnapshot = {
    version: 1,
    id: input.id,
    sourceKey: input.sourceKey,
    sourceIdx: input.sourceIdx,
    view: input.view,
    search: input.search,
    civ: input.civ,
    ...(pose ? { pose, poseCiv: input.civ } : {}),
    createdAt: input.createdAt ?? Date.now(),
  };
  writeCivBrowseReturnSnapshots(upsertCivBrowseReturnSnapshot(readCivBrowseReturnSnapshots(), snapshot));
  return snapshot;
}

export function consumeStoredCivBrowseReturnSnapshot(id: string): void {
  writeCivBrowseReturnSnapshots(consumeCivBrowseReturnSnapshotInList(readCivBrowseReturnSnapshots(), id));
}

export function updateStoredCivBrowseReturnSnapshotCiv(id: string, civ: string): void {
  writeCivBrowseReturnSnapshots(
    readCivBrowseReturnSnapshots().map((item) => (item.id === id && !item.consumed && item.civ !== civ ? { ...item, civ } : item)),
  );
}

export function makeCivBrowseRestoreState(input: CivBrowseRestoreState): { civBrowseRestore: CivBrowseRestoreState } {
  return { civBrowseRestore: input };
}
