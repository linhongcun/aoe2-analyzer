/** 零依赖文明详情页历史阵容锚点重定向与趣味收录索引 helper（切断文明详情对 formationRoute 的静态依赖，issue 2624 / issue 2635）。 */
export type LegacyFormationRedirect = { readonly to: string; readonly focusRouteId?: string };

export const FUN_FORMATION_CIVS = [
  'Malians', 'Koreans', 'Saxons', 'Sicilians', 'Bulgarians',
  'Georgians', 'Teutons', 'Spanish', 'Bohemians', 'Byzantines',
] as const;

const FUN_FORMATION_CIV_SET: ReadonlySet<string> = new Set(FUN_FORMATION_CIVS);
export const hasFunFormations = (civEn: string): boolean => FUN_FORMATION_CIV_SET.has(civEn);

function parseFormationAnchorIdLocal(hash: string): string | null {
  if (!hash.startsWith('#formation-')) return null;
  const raw = hash.slice('#formation-'.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function buildCivFormationsSearch(civEn: string, routeId?: string): string {
  const query = new URLSearchParams();
  query.set('civ', civEn);
  if (routeId !== undefined) query.set('route', routeId);
  return `?${query.toString()}`;
}

/** 将文明详情页上的历史阵容锚点或 tab=formations 单向映射为独立工具路由。 */
export function resolveLegacyCivFormationRedirect(civEn: string, search: string, hash: string): LegacyFormationRedirect | null {
  if (hash.startsWith('#formation-')) {
    const routeId = parseFormationAnchorIdLocal(hash) ?? '';
    const to = `/formations${buildCivFormationsSearch(civEn, routeId)}`;
    return routeId ? { to, focusRouteId: routeId } : { to };
  }
  if (hash === '#formations') return { to: `/formations${buildCivFormationsSearch(civEn)}` };
  if (new URLSearchParams(search).get('tab') === 'formations' && (!hash || hash === '#')) {
    return { to: `/formations${buildCivFormationsSearch(civEn)}` };
  }
  return null;
}
