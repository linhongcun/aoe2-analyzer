/** issue 1794: pure URL protocol for the extensible 1v1 dashboard shell. */
import type { EvalAge, EvalTheater, GoldState } from './civEvaluationTypes';

export const DASHBOARD_VIEW_KEYS = ['windows', 'nogold', 'ceilings', 'early', 'economy', 'combat'] as const;
export type DashboardViewKey = (typeof DASHBOARD_VIEW_KEYS)[number];
export const DEFAULT_DASHBOARD_VIEW: DashboardViewKey = 'windows';

export const DASHBOARD_RESERVED_LABELS: Readonly<Record<DashboardViewKey, string>> = Object.freeze({
  windows: '各时代强势',
  nogold: '后期缺金榜',
  ceilings: '满科之最',
  early: '提前解锁',
  economy: '经济与爆兵',
  combat: '实战冷知识',
});

/** 历史迁出小节锚点单点静默重定向表（仅当未指定冲突的其他有效 tab 时生效）。 */
export const DASHBOARD_LEGACY_ANCHOR_REDIRECTS: Readonly<
  Record<string, { readonly target: DashboardViewKey; readonly sourceTab: DashboardViewKey }>
> = Object.freeze({
  '#dash-scissors': { target: 'nogold', sourceTab: 'windows' },
  '#thresholds-early': { target: 'early', sourceTab: 'ceilings' },
});

export interface DashboardViewMeta {
  readonly key: DashboardViewKey;
  readonly label: string;
  readonly shortDesc: string;
  /** Query keys owned by this view; they are dropped when another view becomes active. */
  readonly ownedParams: readonly string[];
}

export interface DashboardQuery {
  readonly tab: DashboardViewKey;
  readonly theater: EvalTheater;
  /** Canonical search string, either empty or beginning with '?'. */
  readonly search: string;
  readonly needsReplace: boolean;
  /** First non-empty unknown or offline tab value; undefined means silent normalization. */
  readonly fallbackTab?: string;
}

const asParams = (input: string | URLSearchParams) => new URLSearchParams(typeof input === 'string' ? input : input.toString());
const originalSearch = (input: string | URLSearchParams) => {
  const raw = typeof input === 'string' ? input : input.toString();
  if (!raw) return '';
  return raw.startsWith('?') ? raw : `?${raw}`;
};

function firstNonEmpty(values: readonly string[]): string | undefined {
  return values.find((value) => value.length > 0);
}

function validSingleValue(values: readonly string[], accepted: readonly string[]): string | undefined {
  return values.length === 1 && accepted.includes(values[0]!) ? values[0] : undefined;
}

/**
 * Resolve and canonicalize /dashboard query parameters. Unknown or offline tabs fall back to
 * windows with no view parameters; registered non-default views retain only their ownedParams.
 */
export function resolveDashboardQuery(
  input: string | URLSearchParams,
  registeredViews: readonly DashboardViewMeta[],
  hash = '',
): DashboardQuery {
  const params = asParams(input);
  const original = originalSearch(input);
  const rawHash = hash.trim();
  const normalizedHash = rawHash.toLowerCase();
  const tabValues = params.getAll('tab');
  const invalidTab = firstNonEmpty(tabValues.filter((value) => !registeredViews.some((view) => view.key === value)));
  const validValues = tabValues.filter((value) => registeredViews.some((view) => view.key === value));
  let requestedTab = invalidTab ? DEFAULT_DASHBOARD_VIEW : ((validValues[0] ?? DEFAULT_DASHBOARD_VIEW) as DashboardViewKey);

  // 迁出小节历史锚点单点重定向：仅在无非法 tab、目标视图已注册，且未显式指定其他无关 tab 时生效。
  if (!invalidTab && normalizedHash) {
    const legacy = DASHBOARD_LEGACY_ANCHOR_REDIRECTS[normalizedHash];
    if (
      legacy &&
      registeredViews.some((view) => view.key === legacy.target) &&
      (validValues.length === 0 || requestedTab === legacy.sourceTab || requestedTab === legacy.target)
    ) {
      requestedTab = legacy.target;
    }
  }

  const activeView =
    registeredViews.find((view) => view.key === requestedTab) ??
    registeredViews.find((view) => view.key === DEFAULT_DASHBOARD_VIEW);
  if (!activeView) throw new Error('1v1 数据看板缺少默认 windows 视图注册。');

  const canonical = new URLSearchParams();
  if (!invalidTab && activeView.key !== DEFAULT_DASHBOARD_VIEW) canonical.set('tab', activeView.key);
  let theater: EvalTheater = 'land';
  if (!invalidTab) {
    for (const key of activeView.ownedParams) {
      const values = params.getAll(key);
      if (key === 'theater' && activeView.key === 'windows') {
        const value = validSingleValue(values, ['land', 'naval']);
        if (value === 'naval') {
          theater = 'naval';
          canonical.set('theater', 'naval');
        }
      } else {
        const value = values.length === 1 && values[0] !== '' ? values[0] : undefined;
        if (value !== undefined) canonical.set(key, value);
      }
    }
  }
  const serialized = canonical.toString();
  const search = serialized ? `?${serialized}` : '';
  return {
    tab: activeView.key,
    theater,
    search,
    needsReplace: original !== search || rawHash.length > 0,
    ...(invalidTab ? { fallbackTab: invalidTab } : {}),
  };
}

/** Build the canonical search after a user switches tabs; all old owned params are intentionally absent. */
export function dashboardTabSearch(tab: DashboardViewKey): string {
  return tab === DEFAULT_DASHBOARD_VIEW ? '' : `?tab=${encodeURIComponent(tab)}`;
}

/** Update owned params for the currently active view while retaining a non-default tab parameter. */
export function updateDashboardViewSearch(
  view: DashboardViewMeta,
  currentSearch: string | URLSearchParams,
  updates: Record<string, string | undefined>,
): string {
  const current = asParams(currentSearch);
  const params = new URLSearchParams();
  if (view.key !== DEFAULT_DASHBOARD_VIEW) params.set('tab', view.key);
  for (const key of view.ownedParams) {
    const existing = current.getAll(key).filter((value) => value !== '')[0];
    const value = key in updates ? updates[key] : existing;
    if (value !== undefined && value !== '') params.set(key, value);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

/** Compare deep-link builder following compare defaults: land/age 4/full gold are omitted. */
export function buildCompareEvalHref(opts: { a: string; b?: string; theater?: EvalTheater; age?: EvalAge; gold?: GoldState }): string {
  const theater: EvalTheater = opts.theater ?? 'land';
  const age: EvalAge = opts.age ?? 4;
  const gold: GoldState = theater === 'naval' ? 'full' : (opts.gold ?? 'full');
  const params = new URLSearchParams();
  params.set('a', opts.a);
  if (opts.b) params.set('b', opts.b);
  if (theater !== 'land') params.set('theater', theater);
  if (age !== 4) params.set('age', String(age));
  if (theater === 'land' && gold !== 'full') params.set('gold', gold);
  return `/compare?${params.toString()}#compare-eval`;
}

function parseHashPath(browserHash: string): { pathname: string; search: string; hash: string } | null {
  try {
    let raw = browserHash.startsWith('#') ? browserHash.slice(1) : browserHash;
    if (!raw.startsWith('/') && !raw.startsWith('.')) raw = `/${raw}`;
    const hashIndex = raw.indexOf('#');
    const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
    const hash = hashIndex >= 0 ? raw.slice(hashIndex) : '';
    const queryIndex = beforeHash.indexOf('?');
    const pathname = beforeHash.slice(0, queryIndex >= 0 ? queryIndex : beforeHash.length) || '/';
    const search = queryIndex >= 0 ? beforeHash.slice(queryIndex) : '';
    const decodedPath = pathname
      .split('/')
      .map((segment) => decodeURIComponent(segment).replace(/\//g, '%2F'))
      .join('/');
    return { pathname: decodedPath.replace(/\/+$/, '') || '/', search, hash };
  } catch {
    return null;
  }
}

/** A delayed normalization may replace only the same still-current dashboard hash location. */
export function dashboardLocationIsCurrent(snapshot: { pathname?: string | null; search?: string | null; hash?: string | null }, browserHash: string): boolean {
  const current = parseHashPath(browserHash);
  if (!current || current.pathname !== '/dashboard') return false;
  const snapshotPath = (snapshot.pathname ?? '/').replace(/\/+$/, '') || '/';
  return current.pathname === snapshotPath && current.search === (snapshot.search ?? '') && current.hash === (snapshot.hash ?? '');
}
