/** 百科目录回程态的轻量存在性检测（供入口协调器静态引用，剥离完整快照读写逻辑）。 */
export const ENTITY_CATALOG_RETURN_KEY = 'aoe2.entityCatalogReturn.v1';

export type EntityCatalogReturnKind = 'units' | 'buildings' | 'techs' | 'civs' | 'maps';

export const BREADCRUMB_CATALOG_BY_PATH: Readonly<Record<string, EntityCatalogReturnKind>> = {
  '/units': 'units',
  '/buildings': 'buildings',
  '/techs': 'techs',
  '/civs': 'civs',
  '/maps': 'maps',
};

let memoryRaw: string | null = null;

export function setEntityCatalogReturnMemoryRaw(value: string): void {
  memoryRaw = value;
}

export function getEntityCatalogReturnRaw(): string | null {
  if (typeof window === 'undefined') return memoryRaw;
  try {
    return window.sessionStorage.getItem(ENTITY_CATALOG_RETURN_KEY);
  } catch {
    return memoryRaw;
  }
}

export function hasLiveEntityCatalogReturnState(rawState: unknown, pathname: string, search = ''): boolean {
  const catalog = BREADCRUMB_CATALOG_BY_PATH[pathname];
  if (!catalog) return false;
  if (pathname === '/maps' && new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).has('map')) return false;
  if (!rawState || typeof rawState !== 'object') return false;
  const inner = (rawState as Record<string, unknown>).entityCatalogReturn;
  if (!inner || typeof inner !== 'object') return false;
  const state = inner as Record<string, unknown>;
  if (typeof state.originId !== 'string' || !state.originId || state.catalog !== catalog) return false;
  const raw = getEntityCatalogReturnRaw();
  if (!raw) return false;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some((entry) => {
      if (!entry || typeof entry !== 'object') return false;
      const item = entry as Record<string, unknown>;
      return (
        item.version === 1 &&
        item.id === state.originId &&
        item.catalog === catalog &&
        item.consumed !== true
      );
    });
  } catch {
    return false;
  }
}
