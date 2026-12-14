import { navPlacement } from '../shared/nav/sections';
import type { SearchTriggerKind } from '../shared/search/globalSearch';

export interface RouteParts {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}

export interface PortalRouteFrame {
  readonly key: string | null;
  readonly idx: number | null;
  readonly fullUrl: string;
  readonly docToken?: string;
}

export interface SearchTriggerDescriptor {
  readonly elementId?: string;
  readonly testId?: string;
  readonly dataT?: string;
  readonly searchTrigger?: string;
  readonly searchHot?: string;
  readonly dataK?: string;
  readonly dataMode?: string;
  readonly href?: string;
  readonly role?: string;
  readonly tag?: string;
  readonly name?: string;
  readonly groupLabel?: string;
  readonly landmark?: 'header' | 'main' | 'nav' | 'footer';
}

export interface SearchTrigger {
  readonly kind: SearchTriggerKind;
  readonly term?: string;
  readonly elementId?: string;
  readonly descriptor?: SearchTriggerDescriptor;
}

export interface SearchReturnRecord {
  readonly token: string;
  readonly sourceKey: string | null;
  readonly sourceIdx: number | null;
  readonly sourceFullUrl: string;
  readonly scrollY: number;
  readonly anchorId?: string;
  readonly anchorTopBefore?: number;
  readonly hadSandboxResult: boolean;
  readonly trigger: SearchTrigger;
}

export interface RestoreSessionShape {
  readonly active: boolean;
  readonly sourceIdx: number | null;
  readonly sourceFullUrl: string;
}

export interface NavigationFrame {
  readonly navigationType: 'POP' | 'PUSH' | 'REPLACE';
  readonly idx: number | null;
  readonly fullUrl: string;
}

function canonicalSegment(segment: string): string {
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return segment;
  }
}

function normalizePathname(raw: string): string {
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  const trimmed = withSlash.length > 1 ? withSlash.replace(/\/+$/u, '') : withSlash;
  const normalized = trimmed || '/';
  if (normalized === '/') return '/';
  return normalized
    .split('/')
    .map((segment, index) => (index === 0 ? segment : canonicalSegment(segment)))
    .join('/');
}

function normalizeSearch(raw: string): string {
  const body = raw.startsWith('?') ? raw.slice(1) : raw;
  if (!body) return '';
  return new URLSearchParams(body).toString();
}

function normalizeHash(raw: string): string {
  const body = raw.startsWith('#') ? raw.slice(1) : raw;
  if (!body) return '';
  return canonicalSegment(body);
}

function splitRouteString(input: string): RouteParts {
  let text = input.startsWith('#') ? input.slice(1) : input;
  let hash = '';
  const hashAt = text.indexOf('#');
  if (hashAt >= 0) {
    hash = text.slice(hashAt + 1);
    text = text.slice(0, hashAt);
  }
  let search = '';
  const queryAt = text.indexOf('?');
  if (queryAt >= 0) {
    search = text.slice(queryAt + 1);
    text = text.slice(0, queryAt);
  }
  return { pathname: text || '/', search, hash };
}

/** 规范化 HashRouter 完整内部地址；畸形百分号编码原样保留，任何输入都不抛 URIError。 */
export function normalizeFullRoute(input: string | RouteParts): string {
  const parts = typeof input === 'string' ? splitRouteString(input) : input;
  const pathname = normalizePathname(parts.pathname || '/');
  const search = normalizeSearch(parts.search || '');
  const hash = normalizeHash(parts.hash || '');
  return `${pathname}${search ? `?${search}` : ''}${hash ? `#${hash}` : ''}`;
}

export function isSameFullRoute(current: string | RouteParts, targetHref: string | RouteParts): boolean {
  return normalizeFullRoute(current) === normalizeFullRoute(targetHref);
}

/** 搜索返回记录四重绑定校验；previous 缺失时只校验来源帧本身。 */
export function matchSearchReturnRecord<T extends SearchReturnRecord>(
  records: readonly T[],
  current: PortalRouteFrame,
  previous?: Pick<PortalRouteFrame, 'idx'> | null,
): T | null {
  for (const record of records) {
    if (!current.docToken || !record.token.startsWith(current.docToken)) continue;
    if (record.sourceKey !== current.key) continue;
    if (record.sourceIdx !== current.idx && (record.sourceIdx !== null || current.idx !== null)) continue;
    if (previous && previous.idx !== null && record.sourceIdx !== null && previous.idx !== record.sourceIdx + 1) continue;
    if (record.sourceFullUrl !== current.fullUrl) continue;
    return record;
  }
  return null;
}

/** 仅允许同历史索引、同完整地址的内部 REPLACE 延续恢复会话。 */
export function canContinueInternalReplace(session: RestoreSessionShape | null, next: NavigationFrame): boolean {
  return Boolean(session?.active && next.navigationType === 'REPLACE' && next.idx === session.sourceIdx && next.fullUrl === session.sourceFullUrl);
}

/** 按锚点相对位移修正阅读位置，并夹在可滚动范围内。 */
export function clampScrollTarget(savedY: number, maxScrollY: number, anchorTopBefore?: number, anchorTopNow?: number): number {
  const anchored = anchorTopBefore !== undefined && anchorTopNow !== undefined ? savedY + (anchorTopNow - anchorTopBefore) : savedY;
  return Math.max(0, Math.min(Math.max(0, maxScrollY), Math.round(anchored)));
}

/** 抽屉因视口扩宽卸载时，按当前导航归属迁移到首个可见桌面入口。 */
export function resolveDesktopFocusSelector(pathname: string): readonly string[] {
  const placement = navPlacement(pathname);
  if (pathname === '/') return ['header.topbar a[data-t="home"]', 'header.topbar a.brand'];
  if (placement.type === 'wiki') return ['header.topbar button[aria-controls="wiki-menu"]', 'header.topbar a.brand'];
  if (placement.type === 'primary') return [`header.topbar a[data-t="${placement.section.key}"]`, 'header.topbar a.brand'];
  if (placement.type === 'quick' || placement.type === 'detail') return ['header.topbar button[aria-controls="tools-menu"]', 'header.topbar a.brand'];
  if (pathname === '/about-data') return ['header.topbar a.topbar-ver', 'header.topbar a.brand'];
  return ['header.topbar a.brand'];
}
