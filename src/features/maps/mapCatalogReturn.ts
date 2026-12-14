/** 地图目录与详情/沙盘之间的同标签页回程快照与卡位恢复（仅写 history.state 与 sessionStorage，不进 URL）。 */
import { measureTopbarHeight } from '../../shared/utils/entityCatalogDom';

export const MAP_CATALOG_RETURN_KEY = 'aoe2.mapCatalogReturn.v1';
export const MAP_CATALOG_RETURN_LIMIT = 16;

export interface MapCatalogReturnSnapshot {
  readonly version: 1;
  readonly id: string;
  readonly sourceKey: string;
  readonly sourceIdx: number;
  readonly search: string;
  readonly mapId: string;
  readonly listView: 'grid' | 'compact';
  readonly createdAt: number;
  readonly consumed?: boolean;
  readonly scrollY?: number;
  readonly cardTop?: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
}

export interface MapCatalogReturnState {
  readonly originId: string;
  readonly mapId: string;
}

export interface MapCatalogRestoreRequest {
  readonly mapId: string;
  readonly originId: string;
  readonly source: 'state' | 'pop';
  readonly key: string;
  readonly snapshot: MapCatalogReturnSnapshot;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateMapReturnSnapshot(raw: unknown): MapCatalogReturnSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    item.version !== 1 ||
    !nonEmptyString(item.id) ||
    !nonEmptyString(item.sourceKey) ||
    !finiteNumber(item.sourceIdx) ||
    typeof item.search !== 'string' ||
    !nonEmptyString(item.mapId) ||
    (item.listView !== 'grid' && item.listView !== 'compact') ||
    !finiteNumber(item.createdAt)
  ) {
    return null;
  }
  return {
    version: 1,
    id: item.id,
    sourceKey: item.sourceKey,
    sourceIdx: item.sourceIdx,
    search: item.search,
    mapId: item.mapId,
    listView: item.listView,
    createdAt: item.createdAt,
    ...(item.consumed === true ? { consumed: true } : {}),
    ...(finiteNumber(item.scrollY) ? { scrollY: item.scrollY } : {}),
    ...(finiteNumber(item.cardTop) ? { cardTop: item.cardTop } : {}),
    ...(finiteNumber(item.viewportWidth) ? { viewportWidth: item.viewportWidth } : {}),
    ...(finiteNumber(item.viewportHeight) ? { viewportHeight: item.viewportHeight } : {}),
  };
}

let memoryRaw: string | null = null;

function readStorage(): string | null {
  if (typeof window === 'undefined') return memoryRaw;
  try {
    return window.sessionStorage.getItem(MAP_CATALOG_RETURN_KEY);
  } catch {
    return memoryRaw;
  }
}

function writeStorage(value: string): void {
  memoryRaw = value;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(MAP_CATALOG_RETURN_KEY, value);
  } catch {
    // 禁用存储权限时回退到模块内存。
  }
}

export function readMapReturnSnapshots(): MapCatalogReturnSnapshot[] {
  const raw = readStorage();
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(validateMapReturnSnapshot)
      .filter((item): item is MapCatalogReturnSnapshot => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAP_CATALOG_RETURN_LIMIT);
  } catch {
    return [];
  }
}

export function captureMapReturnSnapshot(input: Omit<MapCatalogReturnSnapshot, 'version' | 'createdAt'> & { createdAt?: number }): MapCatalogReturnSnapshot {
  const snapshot: MapCatalogReturnSnapshot = {
    version: 1,
    id: input.id,
    sourceKey: input.sourceKey,
    sourceIdx: input.sourceIdx,
    search: input.search,
    mapId: input.mapId,
    listView: input.listView,
    createdAt: input.createdAt ?? Date.now(),
    ...(finiteNumber(input.scrollY) ? { scrollY: input.scrollY } : {}),
    ...(finiteNumber(input.cardTop) ? { cardTop: input.cardTop } : {}),
    ...(finiteNumber(input.viewportWidth) ? { viewportWidth: input.viewportWidth } : {}),
    ...(finiteNumber(input.viewportHeight) ? { viewportHeight: input.viewportHeight } : {}),
  };
  const next = [snapshot, ...readMapReturnSnapshots().filter((item) => item.id !== snapshot.id)]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAP_CATALOG_RETURN_LIMIT);
  writeStorage(JSON.stringify(next));
  return snapshot;
}

export function consumeMapReturnSnapshot(id: string): void {
  const next = readMapReturnSnapshots().map((item) => (item.id === id ? { ...item, consumed: true } : item));
  writeStorage(JSON.stringify(next));
}

export function findMapReturnById(items: readonly MapCatalogReturnSnapshot[], id: unknown): MapCatalogReturnSnapshot | null {
  if (!nonEmptyString(id)) return null;
  return items.find((item) => item.id === id && !item.consumed) ?? null;
}

export function readMapReturnState(raw: unknown): MapCatalogReturnState | null {
  if (!raw || typeof raw !== 'object') return null;
  const inner = (raw as Record<string, unknown>).mapCatalogReturn;
  if (!inner || typeof inner !== 'object') return null;
  const item = inner as Record<string, unknown>;
  if (!nonEmptyString(item.originId) || !nonEmptyString(item.mapId)) return null;
  return { originId: item.originId, mapId: item.mapId };
}

export function makeMapReturnState(input: MapCatalogReturnState): { mapCatalogReturn: MapCatalogReturnState } {
  return { mapCatalogReturn: input };
}

export function resolveMapReturnRequest(args: {
  state: unknown;
  navigationType: 'POP' | 'PUSH' | 'REPLACE';
  locationKey: string;
  locationSearch: string;
  sourceKey: string | null;
  sourceIdx: number;
  snapshots: readonly MapCatalogReturnSnapshot[];
}): MapCatalogRestoreRequest | null {
  const state = readMapReturnState(args.state);
  if (args.navigationType === 'PUSH' && state) {
    const snapshot = findMapReturnById(args.snapshots, state.originId);
    if (!snapshot) return null;
    return {
      mapId: state.mapId,
      originId: snapshot.id,
      source: 'state',
      key: `state:${args.locationKey}:${snapshot.id}:${state.mapId}`,
      snapshot,
    };
  }
  if (args.navigationType !== 'POP' || !args.sourceKey) return null;
  const cleanSearch = args.locationSearch.replace(/^\?/u, '');
  const snapshot =
    args.snapshots.find((item) => !item.consumed && item.sourceKey === args.sourceKey && item.sourceIdx === args.sourceIdx && item.search === cleanSearch) ??
    null;
  if (!snapshot) return null;
  return {
    mapId: snapshot.mapId,
    originId: snapshot.id,
    source: 'pop',
    key: `pop:${snapshot.id}`,
    snapshot,
  };
}

function measureMapTopObstruction(root: HTMLElement | null): number {
  const headerH = measureTopbarHeight();
  const quickBar = root?.querySelector<HTMLElement>('[data-map-mobile-bar="true"]');
  if (quickBar) {
    const rect = quickBar.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > headerH) return Math.ceil(rect.bottom);
  }
  return headerH;
}

/** 恢复目录卡顶相对视口位置；若发生重排或卡片触及顶栏/轻条/底边，则确保整卡完整露出。 */
export function restoreMapCardPosition(root: HTMLElement | null, card: HTMLElement, snapshot: MapCatalogReturnSnapshot, currentView: 'grid' | 'compact'): void {
  const cardRect = card.getBoundingClientRect();
  const topSafe = measureMapTopObstruction(root) + 8;
  const sameLayout = snapshot.cardTop !== undefined && snapshot.viewportWidth === window.innerWidth && snapshot.listView === currentView;

  if (
    sameLayout &&
    snapshot.cardTop !== undefined &&
    snapshot.cardTop >= topSafe - 4 &&
    snapshot.cardTop + Math.min(cardRect.height, 96) <= window.innerHeight - 6
  ) {
    const desiredScrollY = Math.max(0, window.scrollY + (cardRect.top - snapshot.cardTop));
    window.scrollTo({ top: desiredScrollY, behavior: 'auto' });
    return;
  }

  const targetY = Math.max(0, window.scrollY + cardRect.top - topSafe);
  window.scrollTo({ top: targetY, behavior: 'auto' });
}

/** 重排落定后的单次微调：精确收敛卡顶位置并确保不被顶栏或手机回筛轻条遮挡。 */
export function refineMapCardPosition(root: HTMLElement | null, card: HTMLElement, snapshot: MapCatalogReturnSnapshot, currentView: 'grid' | 'compact'): void {
  const topSafe = measureMapTopObstruction(root) + 8;
  const rect = card.getBoundingClientRect();
  const sameLayout = snapshot.cardTop !== undefined && snapshot.viewportWidth === window.innerWidth && snapshot.listView === currentView;

  if (
    sameLayout &&
    snapshot.cardTop !== undefined &&
    snapshot.cardTop >= topSafe - 4 &&
    snapshot.cardTop + Math.min(rect.height, 96) <= window.innerHeight - 6
  ) {
    const delta = rect.top - snapshot.cardTop;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.max(0, Math.min(maxScroll, window.scrollY + delta));
    if (Math.abs(targetY - window.scrollY) > 0.5) {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    }
    const settled = card.getBoundingClientRect();
    if (settled.top < topSafe) {
      window.scrollTo({ top: Math.max(0, window.scrollY + (settled.top - topSafe - 4)), behavior: 'auto' });
    } else if (settled.bottom > window.innerHeight - 6 && settled.height <= window.innerHeight - topSafe - 12) {
      window.scrollTo({ top: Math.max(0, window.scrollY + (settled.bottom - (window.innerHeight - 10))), behavior: 'auto' });
    }
    return;
  }

  if (rect.top < topSafe) {
    window.scrollTo({ top: Math.max(0, window.scrollY + (rect.top - topSafe - 4)), behavior: 'auto' });
  } else if (rect.bottom > window.innerHeight - 8 && rect.height <= window.innerHeight - topSafe - 12) {
    window.scrollTo({ top: Math.max(0, window.scrollY + (rect.bottom - (window.innerHeight - 12))), behavior: 'auto' });
  }
}
