/** issue 1794: pure URL protocol for the extensible 1v1 dashboard shell. */
import { asSearchParams, setIfNotDefault } from '../shared/utils/queryCodec';
import type { EvalAge, EvalTheater, GoldState } from './civEvaluationTypes';

export const DASHBOARD_VIEW_KEYS = ['windows', 'nogold', 'ceilings', 'early', 'economy', 'combat'] as const;
export type DashboardViewKey = (typeof DASHBOARD_VIEW_KEYS)[number];
export const DEFAULT_DASHBOARD_VIEW: DashboardViewKey = 'windows';

export const DASHBOARD_RESERVED_LABELS: Readonly<Record<DashboardViewKey, string>> = Object.freeze({
  windows: '各时代强势', nogold: '后期缺金榜', ceilings: '满科之最', early: '提前解锁', economy: '经济与爆兵', combat: '实战冷知识',
});

export const DASHBOARD_LEGACY_ANCHOR_REDIRECTS: Readonly<Record<string, { readonly target: DashboardViewKey; readonly sourceTab: DashboardViewKey }>> =
  Object.freeze({ '#dash-scissors': { target: 'nogold', sourceTab: 'windows' }, '#thresholds-early': { target: 'early', sourceTab: 'ceilings' } });

export interface DashboardViewMeta {
  readonly key: DashboardViewKey;
  readonly label: string;
  readonly shortDesc: string;
  readonly ownedParams: readonly string[];
}

export interface DashboardQuery {
  readonly tab: DashboardViewKey;
  readonly theater: EvalTheater;
  readonly search: string;
  readonly needsReplace: boolean;
  readonly fallbackTab?: string;
}

const originalSearch = (input: string | URLSearchParams) => {
  const raw = typeof input === 'string' ? input : input.toString();
  return !raw ? '' : raw.startsWith('?') ? raw : `?${raw}`;
};

export function resolveDashboardQuery(input: string | URLSearchParams, registeredViews: readonly DashboardViewMeta[], hash = ''): DashboardQuery {
  const params = asSearchParams(input);
  const original = originalSearch(input);
  const rawHash = hash.trim(), normalizedHash = rawHash.toLowerCase();
  const isReg = (k: string) => registeredViews.some((v) => v.key === k);
  const tabValues = params.getAll('tab');
  const invalidTab = tabValues.find((v) => v.length > 0 && !isReg(v));
  const validValues = tabValues.filter(isReg);
  let requestedTab = invalidTab ? DEFAULT_DASHBOARD_VIEW : ((validValues[0] ?? DEFAULT_DASHBOARD_VIEW) as DashboardViewKey);

  if (!invalidTab && normalizedHash) {
    const legacy = DASHBOARD_LEGACY_ANCHOR_REDIRECTS[normalizedHash];
    if (legacy && isReg(legacy.target) && (!validValues.length || requestedTab === legacy.sourceTab || requestedTab === legacy.target)) {
      requestedTab = legacy.target;
    }
  }

  const activeView = registeredViews.find((v) => v.key === requestedTab) ?? registeredViews.find((v) => v.key === DEFAULT_DASHBOARD_VIEW);
  if (!activeView) throw new Error('1v1 数据看板缺少默认 windows 视图注册。');

  const canonical = new URLSearchParams();
  if (!invalidTab && activeView.key !== DEFAULT_DASHBOARD_VIEW) canonical.set('tab', activeView.key);
  let theater: EvalTheater = 'land';
  if (!invalidTab) {
    for (const key of activeView.ownedParams) {
      const values = params.getAll(key);
      if (key === 'theater' && activeView.key === 'windows') {
        if (values.length === 1 && values[0] === 'naval') { theater = 'naval'; canonical.set('theater', 'naval'); }
      } else if (values.length === 1 && values[0] !== '') {
        canonical.set(key, values[0]!);
      }
    }
  }
  const serialized = canonical.toString();
  const search = serialized ? `?${serialized}` : '';
  return { tab: activeView.key, theater, search, needsReplace: original !== search || rawHash.length > 0, ...(invalidTab ? { fallbackTab: invalidTab } : {}) };
}

export const dashboardTabSearch = (tab: DashboardViewKey): string => (tab === DEFAULT_DASHBOARD_VIEW ? '' : `?tab=${encodeURIComponent(tab)}`);

export function updateDashboardViewSearch(view: DashboardViewMeta, currentSearch: string | URLSearchParams, updates: Record<string, string | undefined>): string {
  const current = asSearchParams(currentSearch);
  const params = new URLSearchParams();
  if (view.key !== DEFAULT_DASHBOARD_VIEW) params.set('tab', view.key);
  for (const key of view.ownedParams) {
    const value = key in updates ? updates[key] : current.getAll(key).find((v) => v !== '');
    if (value !== undefined && value !== '') params.set(key, value);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function buildCompareEvalHref(opts: { a: string; b?: string; theater?: EvalTheater; age?: EvalAge; gold?: GoldState }): string {
  const theater: EvalTheater = opts.theater ?? 'land', age: EvalAge = opts.age ?? 4;
  const gold: GoldState = theater === 'naval' ? 'full' : (opts.gold ?? 'full');
  const params = new URLSearchParams({ a: opts.a });
  setIfNotDefault(params, 'b', opts.b);
  setIfNotDefault(params, 'theater', theater, 'land');
  setIfNotDefault(params, 'age', age, 4);
  if (theater === 'land') setIfNotDefault(params, 'gold', gold, 'full');
  return `/compare?${params.toString()}#compare-eval`;
}

function parseHashPath(browserHash: string): { pathname: string; search: string; hash: string } | null {
  try {
    let raw = browserHash.startsWith('#') ? browserHash.slice(1) : browserHash;
    if (!raw.startsWith('/') && !raw.startsWith('.')) raw = `/${raw}`;
    const hi = raw.indexOf('#'), beforeHash = hi >= 0 ? raw.slice(0, hi) : raw, hash = hi >= 0 ? raw.slice(hi) : '';
    const qi = beforeHash.indexOf('?'), pathname = beforeHash.slice(0, qi >= 0 ? qi : beforeHash.length) || '/', search = qi >= 0 ? beforeHash.slice(qi) : '';
    const decodedPath = pathname.split('/').map((s) => decodeURIComponent(s).replace(/\//g, '%2F')).join('/');
    return { pathname: decodedPath.replace(/\/+$/, '') || '/', search, hash };
  } catch {
    return null;
  }
}

export function dashboardLocationIsCurrent(snapshot: { pathname?: string | null; search?: string | null; hash?: string | null }, browserHash: string): boolean {
  const cur = parseHashPath(browserHash);
  if (!cur || cur.pathname !== '/dashboard') return false;
  return cur.pathname === ((snapshot.pathname ?? '/').replace(/\/+$/, '') || '/') && cur.search === (snapshot.search ?? '') && cur.hash === (snapshot.hash ?? '');
}
