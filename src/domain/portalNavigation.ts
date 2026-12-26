import { navPlacement } from '../shared/nav/sections';
import type { SearchTriggerKind } from '../shared/search/globalSearch';
import { clamp } from './shared/formatNumbers';

export interface RouteParts { readonly pathname: string; readonly search: string; readonly hash: string; }
export interface PortalRouteFrame { readonly key: string | null; readonly idx: number | null; readonly fullUrl: string; readonly docToken?: string; }
export interface SearchTriggerDescriptor {
  readonly elementId?: string; readonly testId?: string; readonly dataT?: string; readonly searchTrigger?: string;
  readonly searchHot?: string; readonly dataK?: string; readonly dataMode?: string; readonly href?: string;
  readonly role?: string; readonly tag?: string; readonly name?: string; readonly groupLabel?: string;
  readonly landmark?: 'header' | 'main' | 'nav' | 'footer';
}
export interface SearchTrigger { readonly kind: SearchTriggerKind; readonly term?: string; readonly elementId?: string; readonly descriptor?: SearchTriggerDescriptor; }
export interface SearchReturnRecord {
  readonly token: string; readonly sourceKey: string | null; readonly sourceIdx: number | null; readonly sourceFullUrl: string;
  readonly scrollY: number; readonly anchorId?: string; readonly anchorTopBefore?: number;
  readonly hadSandboxResult: boolean; readonly trigger: SearchTrigger;
}
export interface RestoreSessionShape { readonly active: boolean; readonly sourceIdx: number | null; readonly sourceFullUrl: string; }
export interface NavigationFrame { readonly navigationType: 'POP' | 'PUSH' | 'REPLACE'; readonly idx: number | null; readonly fullUrl: string; }

function canonicalSegment(segment: string): string {
  try { return encodeURIComponent(decodeURIComponent(segment)); } catch { return segment; }
}

function normalizePathname(raw: string): string {
  const s = raw.startsWith('/') ? raw : `/${raw}`;
  const normalized = (s.length > 1 ? s.replace(/\/+$/u, '') : s) || '/';
  return normalized === '/' ? '/' : normalized.split('/').map((seg, i) => (i === 0 ? seg : canonicalSegment(seg))).join('/');
}

function splitRouteString(input: string): RouteParts {
  let text = input.startsWith('#') ? input.slice(1) : input, hash = '', search = '';
  const hashAt = text.indexOf('#');
  if (hashAt >= 0) { hash = text.slice(hashAt + 1); text = text.slice(0, hashAt); }
  const queryAt = text.indexOf('?');
  if (queryAt >= 0) { search = text.slice(queryAt + 1); text = text.slice(0, queryAt); }
  return { pathname: text || '/', search, hash };
}

/** 规范化 HashRouter 完整内部地址；畸形百分号编码原样保留，任何输入都不抛 URIError。 */
export function normalizeFullRoute(input: string | RouteParts): string {
  const parts = typeof input === 'string' ? splitRouteString(input) : input;
  const pathname = normalizePathname(parts.pathname || '/');
  const qBody = (parts.search || '').replace(/^\?/, '');
  const search = qBody ? new URLSearchParams(qBody).toString() : '';
  const hBody = (parts.hash || '').replace(/^#/, '');
  const hash = hBody ? canonicalSegment(hBody) : '';
  return `${pathname}${search ? `?${search}` : ''}${hash ? `#${hash}` : ''}`;
}

export const isSameFullRoute = (current: string | RouteParts, targetHref: string | RouteParts): boolean =>
  normalizeFullRoute(current) === normalizeFullRoute(targetHref);

/** 搜索返回记录四重绑定校验；previous 缺失时只校验来源帧本身。 */
export function matchSearchReturnRecord<T extends SearchReturnRecord>(
  records: readonly T[], current: PortalRouteFrame, previous?: Pick<PortalRouteFrame, 'idx'> | null,
): T | null {
  for (const r of records) {
    if (!current.docToken || !r.token.startsWith(current.docToken) || r.sourceKey !== current.key) continue;
    if (r.sourceIdx !== current.idx && (r.sourceIdx !== null || current.idx !== null)) continue;
    if (previous && previous.idx !== null && r.sourceIdx !== null && previous.idx !== r.sourceIdx + 1) continue;
    if (r.sourceFullUrl === current.fullUrl) return r;
  }
  return null;
}

export const canContinueInternalReplace = (session: RestoreSessionShape | null, next: NavigationFrame): boolean =>
  Boolean(session?.active && next.navigationType === 'REPLACE' && next.idx === session.sourceIdx && next.fullUrl === session.sourceFullUrl);

export function clampScrollTarget(savedY: number, maxScrollY: number, anchorTopBefore?: number, anchorTopNow?: number): number {
  const anchored = anchorTopBefore !== undefined && anchorTopNow !== undefined ? savedY + (anchorTopNow - anchorTopBefore) : savedY;
  return clamp(Math.round(anchored), 0, Math.max(0, maxScrollY));
}

/** 从同文档锚点或带 <base> 前缀的绝对 href 提取 HashRouter 路由（保留内部 ?query 与第二个 #anchor，issue 2643）。 */
export function extractSameDocHashRoute(rawHref: string | null, currentHref: string): string | null {
  if (!rawHref) return null;
  if (rawHref.startsWith('#/')) return rawHref.slice(1);
  const hashIdx = rawHref.indexOf('#');
  if (hashIdx < 0) return null;
  const route = rawHref.slice(hashIdx + 1);
  if (!route.startsWith('/')) return null;
  try {
    const resolved = new URL(rawHref, currentHref);
    const current = new URL(currentHref);
    if (resolved.origin !== current.origin || resolved.pathname !== current.pathname || resolved.search !== current.search) return null;
    return route;
  } catch {
    return null;
  }
}

export function resolveDesktopFocusSelector(pathname: string): readonly string[] {
  const placement = navPlacement(pathname);
  const brand = 'header.topbar a.brand';
  if (pathname === '/') return ['header.topbar a[data-t="home"]', brand];
  if (placement.type === 'wiki') return ['header.topbar button[aria-controls="wiki-menu"]', brand];
  if (placement.type === 'primary') return [`header.topbar a[data-t="${placement.section.key}"]`, brand];
  if (placement.type === 'quick' || placement.type === 'detail') return ['header.topbar button[aria-controls="tools-menu"]', brand];
  if (pathname === '/about-data') return ['header.topbar a.topbar-ver', brand];
  return [brand];
}
