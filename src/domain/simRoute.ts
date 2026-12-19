/** 解析/生成 #unit/<id>/<civ>/<age>/<ids>（兼容历史 5 段旧链 /<team> 并静默忽略第 5 段）。 */
export interface SimRoute { id: number; civ?: string; age?: number; ids: number[]; }
export type SimCanonical = { kind: 'ignore' } | { kind: 'keep' } | { kind: 'replace'; path: string };

const UNIT_PATH_RE = /^\/?unit\/(\d+)(?:\/([^/]*))?(?:\/(\d))?(?:\/([\d,]*))?(?:\/([^/?#]*))?/;
const nums = (s?: string) => (s ?? '').split(',').filter(Boolean).map(Number);

export function parseUnitPath(path: string): SimRoute | null {
  const m = path.match(UNIT_PATH_RE);
  return m ? { id: +m[1]!, civ: m[2] || undefined, age: m[3] ? +m[3] : undefined, ids: nums(m[4]) } : null;
}

export const unitPath = (id: number, civ: string, age: number, sel: Iterable<number>) => `/unit/${id}/${civ}/${age}/${[...sel].join(',')}`;

function simRoutesMatch(pathname: string, canonical: string): boolean {
  const m = pathname.match(UNIT_PATH_RE);
  if (m && m[5] !== undefined) return false;
  const cur = parseUnitPath(pathname), next = parseUnitPath(canonical);
  return !!cur && !!next && cur.id === next.id && cur.civ === next.civ && cur.age === next.age &&
    cur.ids.length === next.ids.length && cur.ids.every((n, i) => n === next.ids[i]);
}

export const routeWithQueryCiv = (route: SimRoute, queryCiv: string | undefined, available: readonly string[]): SimRoute =>
  route.civ || !queryCiv || !available.includes(queryCiv) ? route : { ...route, civ: queryCiv };

export function unitHashLocation(hash: string): { pathname: string; search: string } {
  const decoded = decodeURIComponent(hash.startsWith('#') ? hash.slice(1) : hash);
  const q = decoded.indexOf('?'), path = q >= 0 ? decoded.slice(0, q) : decoded;
  return { pathname: path ? (path.startsWith('/') ? path : `/${path}`) : '/', search: q >= 0 ? decoded.slice(q) : '' };
}

export function decideSimCanonical(livePathname: string, route: SimRoute, resolved: { civ: string; age: number; ids: number[] }): SimCanonical {
  const live = parseUnitPath(livePathname);
  if (live && live.id !== route.id) return { kind: 'ignore' };
  if (live?.civ && live.civ !== route.civ && live.civ !== resolved.civ) return { kind: 'ignore' };
  const path = unitPath(route.id, resolved.civ, resolved.age, resolved.ids);
  return live && simRoutesMatch(livePathname, path) ? { kind: 'keep' } : { kind: 'replace', path };
}
