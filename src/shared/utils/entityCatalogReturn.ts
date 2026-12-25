/**
 * 百科目录共享回程快照与状态匹配（单位、建筑、科技、文明、地图）。
 * 仅写入 location.state 与 sessionStorage，绝不写入 URL 参数。
 */
export const ENTITY_CATALOG_RETURN_KEY = 'aoe2.entityCatalogReturn.v1';
export const ENTITY_CATALOG_RETURN_LIMIT = 16;

export type EntityCatalogKind = 'units' | 'buildings' | 'techs' | 'civs' | 'maps';

export interface EntityCatalogReturnSnapshot {
  version: 1;
  id: string;
  sourceKey: string;
  sourceIdx: number;
  catalog: EntityCatalogKind;
  search: string;
  entityId: string;
  actualUnitId?: number;
  listView: 'grid' | 'compact';
  createdAt: number;
  consumed?: boolean;
  scrollY?: number;
  cardTop?: number;
  viewportWidth?: number;
  viewportHeight?: number;
}

export interface EntityCatalogReturnState {
  originId: string;
  catalog: EntityCatalogKind;
  entityId: string;
  actualUnitId?: number;
}

export interface EntityCatalogRestoreRequest {
  catalog: EntityCatalogKind;
  entityId: string;
  actualUnitId?: number;
  originId: string;
  source: 'state' | 'pop';
  key: string;
  snapshot: EntityCatalogReturnSnapshot;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCatalogKind(value: unknown): value is EntityCatalogKind {
  return value === 'units' || value === 'buildings' || value === 'techs' || value === 'civs' || value === 'maps';
}

export function validateEntityReturnSnapshot(raw: unknown): EntityCatalogReturnSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (
    item.version !== 1 ||
    !nonEmptyString(item.id) ||
    !nonEmptyString(item.sourceKey) ||
    !finiteNumber(item.sourceIdx) ||
    !isCatalogKind(item.catalog) ||
    typeof item.search !== 'string' ||
    !nonEmptyString(item.entityId) ||
    (item.listView !== 'grid' && item.listView !== 'compact') ||
    !finiteNumber(item.createdAt)
  ) {
    return null;
  }
  const actualUnitId = finiteNumber(item.actualUnitId) ? Math.trunc(item.actualUnitId) : undefined;
  const scrollY = finiteNumber(item.scrollY) ? item.scrollY : undefined;
  const cardTop = finiteNumber(item.cardTop) ? item.cardTop : undefined;
  const viewportWidth = finiteNumber(item.viewportWidth) ? item.viewportWidth : undefined;
  const viewportHeight = finiteNumber(item.viewportHeight) ? item.viewportHeight : undefined;
  return {
    version: 1,
    id: item.id,
    sourceKey: item.sourceKey,
    sourceIdx: item.sourceIdx,
    catalog: item.catalog,
    search: item.search,
    entityId: item.entityId,
    listView: item.listView,
    createdAt: item.createdAt,
    ...(actualUnitId !== undefined ? { actualUnitId } : {}),
    ...(item.consumed === true ? { consumed: true } : {}),
    ...(scrollY !== undefined ? { scrollY } : {}),
    ...(cardTop !== undefined ? { cardTop } : {}),
    ...(viewportWidth !== undefined ? { viewportWidth } : {}),
    ...(viewportHeight !== undefined ? { viewportHeight } : {}),
  };
}

export function parseEntityReturnSnapshots(raw: string | null): EntityCatalogReturnSnapshot[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(validateEntityReturnSnapshot)
      .filter((item): item is EntityCatalogReturnSnapshot => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, ENTITY_CATALOG_RETURN_LIMIT);
  } catch {
    return [];
  }
}

let memoryRaw: string | null = null;

function storageGet(): string | null {
  try {
    return window.sessionStorage.getItem(ENTITY_CATALOG_RETURN_KEY);
  } catch {
    return memoryRaw;
  }
}

function storageSet(value: string): void {
  memoryRaw = value;
  try {
    window.sessionStorage.setItem(ENTITY_CATALOG_RETURN_KEY, value);
  } catch {
    // sessionStorage 不可用时使用模块内存兜底。
  }
}

export function readEntityReturnSnapshots(): EntityCatalogReturnSnapshot[] {
  if (typeof window === 'undefined') return parseEntityReturnSnapshots(memoryRaw);
  return parseEntityReturnSnapshots(storageGet());
}

function writeEntityReturnSnapshots(items: readonly EntityCatalogReturnSnapshot[]): void {
  storageSet(JSON.stringify(items.slice(0, ENTITY_CATALOG_RETURN_LIMIT)));
}

export function captureEntityReturnSnapshot(
  input: Omit<EntityCatalogReturnSnapshot, 'version' | 'createdAt'> & { createdAt?: number },
): EntityCatalogReturnSnapshot {
  const snapshot: EntityCatalogReturnSnapshot = {
    version: 1,
    id: input.id,
    sourceKey: input.sourceKey,
    sourceIdx: input.sourceIdx,
    catalog: input.catalog,
    search: input.search,
    entityId: input.entityId,
    listView: input.listView,
    createdAt: input.createdAt ?? Date.now(),
    ...(finiteNumber(input.actualUnitId) ? { actualUnitId: Math.trunc(input.actualUnitId) } : {}),
    ...(finiteNumber(input.scrollY) ? { scrollY: input.scrollY } : {}),
    ...(finiteNumber(input.cardTop) ? { cardTop: input.cardTop } : {}),
    ...(finiteNumber(input.viewportWidth) ? { viewportWidth: input.viewportWidth } : {}),
    ...(finiteNumber(input.viewportHeight) ? { viewportHeight: input.viewportHeight } : {}),
  };
  const next = [snapshot, ...readEntityReturnSnapshots().filter((item) => item.id !== snapshot.id)]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, ENTITY_CATALOG_RETURN_LIMIT);
  writeEntityReturnSnapshots(next);
  return snapshot;
}

export function consumeEntityReturnSnapshot(id: string): void {
  writeEntityReturnSnapshots(
    readEntityReturnSnapshots().map((item) => (item.id === id ? { ...item, consumed: true } : item)),
  );
}

export function findEntityReturnById(
  items: readonly EntityCatalogReturnSnapshot[],
  id: unknown,
  catalog?: EntityCatalogKind,
): EntityCatalogReturnSnapshot | null {
  if (!nonEmptyString(id)) return null;
  return items.find((item) => item.id === id && !item.consumed && (!catalog || item.catalog === catalog)) ?? null;
}

export function readEntityReturnState(raw: unknown): EntityCatalogReturnState | null {
  if (!raw || typeof raw !== 'object') return null;
  const inner = (raw as Record<string, unknown>).entityCatalogReturn;
  if (!inner || typeof inner !== 'object') return null;
  const item = inner as Record<string, unknown>;
  if (!nonEmptyString(item.originId) || !isCatalogKind(item.catalog) || !nonEmptyString(item.entityId)) return null;
  const actualUnitId = finiteNumber(item.actualUnitId) ? Math.trunc(item.actualUnitId) : undefined;
  return {
    originId: item.originId,
    catalog: item.catalog,
    entityId: item.entityId,
    ...(actualUnitId !== undefined ? { actualUnitId } : {}),
  };
}

export function makeEntityReturnState(input: EntityCatalogReturnState): { entityCatalogReturn: EntityCatalogReturnState } {
  return { entityCatalogReturn: input };
}

const BREADCRUMB_CATALOG_BY_PATH: Readonly<Record<string, EntityCatalogKind>> = {
  '/units': 'units',
  '/buildings': 'buildings',
  '/techs': 'techs',
  '/civs': 'civs',
  '/maps': 'maps',
};

export function hasLiveEntityCatalogReturnState(rawState: unknown, pathname: string, search = ''): boolean {
  const catalog: EntityCatalogKind | null = BREADCRUMB_CATALOG_BY_PATH[pathname] ?? null;
  if (!catalog) return false;
  if (pathname === '/maps' && new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).has('map')) return false;
  const state = readEntityReturnState(rawState);
  if (!state || state.catalog !== catalog) return false;
  return Boolean(findEntityReturnById(readEntityReturnSnapshots(), state.originId, catalog));
}

export function readLiveEntityBreadcrumbReturn(
  rawState: unknown,
  sectionPath: string,
): { to: string; state: { entityCatalogReturn: EntityCatalogReturnState } } | null {
  const catalog: EntityCatalogKind | null = BREADCRUMB_CATALOG_BY_PATH[sectionPath] ?? null;
  if (!catalog) return null;
  const state = readEntityReturnState(rawState);
  if (!state || state.catalog !== catalog) return null;
  const snapshot = findEntityReturnById(readEntityReturnSnapshots(), state.originId, catalog);
  if (!snapshot) return null;
  return {
    to: snapshot.search ? `${sectionPath}?${snapshot.search}` : sectionPath,
    state: makeEntityReturnState(state),
  };
}

export function resolveEntityReturnRequest(args: {
  catalog: EntityCatalogKind;
  state: unknown;
  navigationType: 'POP' | 'PUSH' | 'REPLACE';
  locationKey: string;
  locationSearch: string;
  sourceKey: string | null;
  sourceIdx: number;
  snapshots: readonly EntityCatalogReturnSnapshot[];
}): EntityCatalogRestoreRequest | null {
  const state = readEntityReturnState(args.state);
  if (args.navigationType === 'PUSH' && state && state.catalog === args.catalog) {
    const snapshot = findEntityReturnById(args.snapshots, state.originId, args.catalog);
    if (!snapshot) return null;
    return {
      catalog: args.catalog,
      entityId: state.entityId,
      ...(state.actualUnitId !== undefined ? { actualUnitId: state.actualUnitId } : {}),
      originId: snapshot.id,
      source: 'state',
      key: `state:${args.locationKey}:${snapshot.id}:${state.entityId}`,
      snapshot,
    };
  }
  if (args.navigationType !== 'POP' || !args.sourceKey) return null;
  const cleanSearch = args.locationSearch.replace(/^\?/u, '');
  const snapshot =
    args.snapshots.find(
      (item) =>
        !item.consumed &&
        item.catalog === args.catalog &&
        item.sourceKey === args.sourceKey &&
        item.sourceIdx === args.sourceIdx &&
        item.search === cleanSearch,
    ) ?? null;
  if (!snapshot) return null;
  return {
    catalog: args.catalog,
    entityId: snapshot.entityId,
    ...(snapshot.actualUnitId !== undefined ? { actualUnitId: snapshot.actualUnitId } : {}),
    originId: snapshot.id,
    source: 'pop',
    key: `pop:${snapshot.id}`,
    snapshot,
  };
}
