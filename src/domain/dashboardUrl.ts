/** Pure URL protocol for the extensible 1v1 dashboard shell. */
import { civByEn } from '../data';
import { asSearchParams } from '../shared/utils/queryCodec';
import type { EvalTheater } from './civEvaluationTypes';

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

export const DASHBOARD_LEGACY_ANCHOR_REDIRECTS: Readonly<Record<string, { readonly target: DashboardViewKey; readonly sourceTab: DashboardViewKey }>> =
  Object.freeze({
    '#dash-scissors': { target: 'nogold', sourceTab: 'windows' },
    '#thresholds-early': { target: 'early', sourceTab: 'ceilings' },
  });

/** Maps pre-tab dashboard anchor links to the view that now owns that section. */
export function dashboardAnchorView(hash: string): DashboardViewKey | null {
  const id = hash.trim().replace(/^#/, '').toLowerCase();
  if (!id) return null;
  if (id === 'dash-age-windows' || id === 'dash-naval' || id === 'dash-windows-eco-cliff' || id === 'dash-polarization') return 'windows';
  if (id === 'dash-scissors' || id === 'dash-nogold-eco') return 'nogold';
  if (id === 'thresholds-range' || id === 'thresholds-dominance') return 'ceilings';
  if (id === 'thresholds-early') return 'early';
  if (id.startsWith('dash-econ-')) return 'economy';
  if (id.startsWith('dash-combat-')) return 'combat';
  return null;
}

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
  readonly invalidNotice: boolean;
  readonly fallbackTab?: string;
  readonly anchorId?: string;
}

export const DASHBOARD_VIEW_PARAMS: Readonly<Record<DashboardViewKey, readonly string[]>> = Object.freeze({
  windows: ['theater', 'age', 'span', 'scope'],
  nogold: ['age', 'sort'],
  ceilings: ['ra', 'rc', 'rl', 'da', 'dc', 'dl', 'metric', 'civ'],
  early: ['age', 'kind'],
  economy: ['age', 'cost', 'tech', 'order', 'knight', 'xbow', 'pike', 'scout', 'res'],
  combat: ['age', 'effect', 'armor', 'use', 'q', 'water', 'limited'],
});

const orderedKeys = (tab: DashboardViewKey): readonly string[] => DASHBOARD_VIEW_PARAMS[tab];
const ages234 = ['2', '3', '4'] as const;
const ceilingCategories = ['all', 'land', 'naval', 'building'] as const;
const unitMetrics = ['hp', 'atk', 'rof', 'dps', 'ma', 'pa', 'rng', 'spd', 'totalCost', 'gold', 'bt'] as const;
const buildingMetrics = ['food', 'hp', 'atk', 'rof', 'rng', 'ma', 'pa', 'barm', 'gar', 'totalCost', 'stone', 'gold', 'bt'] as const;
const allMetrics = [...new Set([...unitMetrics, ...buildingMetrics])];
const payoffTechs = ['202', '203', '221', '55', '182', '278', '279'] as const;

const defaultsFor = (tab: DashboardViewKey): Readonly<Record<string, string>> => {
  switch (tab) {
    case 'windows':
      return { age: '4', span: '34', scope: 'full' };
    case 'nogold':
      return { age: '4', sort: 'drop' };
    case 'ceilings':
      return { ra: '4', rc: 'all', rl: '0', da: '4', dc: 'land', dl: '0', metric: 'all' };
    case 'early':
      return { age: 'all', kind: 'all' };
    case 'economy':
      return { age: 'all', cost: 'total', tech: '202', order: 'fast', knight: 'speed', xbow: 'speed', pike: 'speed', scout: 'speed', res: 'Wood' };
    case 'combat':
      return { age: '0', effect: 'all', armor: 'melee', use: 'all', water: '0', limited: '0' };
  }
};

const has = <T extends readonly string[]>(values: T, value: string): boolean => (values as readonly string[]).includes(value);

function validMetric(metric: string, category: string): boolean {
  if (metric === 'all') return true;
  if (category === 'land' || category === 'naval') return has(unitMetrics, metric);
  if (category === 'building') return has(buildingMetrics, metric);
  return allMetrics.includes(metric as (typeof allMetrics)[number]);
}

function validDashboardParam(tab: DashboardViewKey, key: string, value: string, values: Readonly<Record<string, string | undefined>>): boolean {
  if (value === '') return false;
  switch (tab) {
    case 'windows':
      if (key === 'theater') return value === 'naval';
      if (key === 'age') return values.theater === 'naval' && has(ages234, value);
      if (key === 'span') return values.theater !== 'naval' && (value === '34' || value === '24');
      return key === 'scope' && values.theater !== 'naval' && (value === 'full' || value === 'all');
    case 'nogold':
      if (key === 'age') return has(ages234, value);
      return key === 'sort' && (value === 'drop' || value === 'noneAvg' || value === 'noneMilPeak');
    case 'ceilings':
      if (key === 'ra' || key === 'da') return has(ages234, value);
      if (key === 'rc' || key === 'dc') return has(ceilingCategories, value);
      if (key === 'rl' || key === 'dl') return value === '1';
      if (key === 'metric') return validMetric(value, values.dc ?? 'land');
      return key === 'civ' && Boolean(civByEn(value));
    case 'early':
      if (key === 'age') return value === 'all' || value === '1' || value === '2' || value === '3';
      return key === 'kind' && (value === 'all' || value === 'building' || value === 'unit' || value === 'tech');
    case 'economy':
      if (key === 'age') return value === 'all' || has(ages234, value);
      if (key === 'cost') return value === 'total' || value === 'single';
      if (key === 'tech') return has(payoffTechs, value);
      if (key === 'order') return value === 'fast' || value === 'slow';
      if (key === 'knight' || key === 'xbow' || key === 'pike' || key === 'scout') return value === 'speed' || value === 'villagers';
      return key === 'res' && (value === 'Wood' || value === 'Food' || value === 'Gold' || value === 'Stone');
    case 'combat':
      if (key === 'age') return value === '0' || has(ages234, value);
      if (key === 'effect') return value === 'all' || value === 'crossed' || value === 'unchanged';
      if (key === 'armor') return value === 'melee' || value === 'all';
      if (key === 'use') return value === 'all' || value === 'speed' || value === 'unlock' || value === 'combat' || value === 'eco' || value === 'vision';
      if (key === 'water' || key === 'limited') return value === '1';
      return key === 'q' && value.length <= 80;
  }
}

export interface NormalizedDashboardParams {
  readonly params: Readonly<Record<string, string>>;
  readonly invalidKeys: readonly string[];
}

/** Validate and canonically normalize one view's user-owned query parameters. Defaults are omitted. */
export function normalizeDashboardParams(
  tab: DashboardViewKey,
  input: string | URLSearchParams | Record<string, string | undefined>,
): NormalizedDashboardParams {
  const grouped = new Map<string, string[]>();
  if (typeof input === 'string' || input instanceof URLSearchParams) {
    for (const [key, value] of asSearchParams(input).entries()) {
      if (key === 'tab') continue;
      grouped.set(key, [...(grouped.get(key) ?? []), value]);
    }
  } else {
    for (const [key, value] of Object.entries(input)) if (value !== undefined) grouped.set(key, [value]);
  }

  const owned = new Set(orderedKeys(tab));
  const invalid = new Set<string>();
  const rawValues: Record<string, string | undefined> = {};
  for (const key of orderedKeys(tab)) {
    const values = grouped.get(key) ?? [];
    if (values.length === 1) rawValues[key] = values[0];
    else if (values.length > 1) invalid.add(key);
  }
  for (const key of grouped.keys()) if (!owned.has(key)) invalid.add(key);

  const validValues: Record<string, string | undefined> = {};
  for (const key of orderedKeys(tab)) {
    const value = rawValues[key];
    if (value === undefined || invalid.has(key)) continue;
    const validationValues: Record<string, string | undefined> = { ...rawValues, ...validValues };
    for (const rejected of invalid) delete validationValues[rejected];
    if (validDashboardParam(tab, key, value, validationValues)) validValues[key] = value;
    else invalid.add(key);
  }

  const defaults = defaultsFor(tab);
  const params: Record<string, string> = {};
  for (const key of orderedKeys(tab)) {
    const value = validValues[key];
    if (value === undefined) continue;
    if (value === defaults[key]) continue;
    params[key] = value;
  }
  return { params, invalidKeys: [...invalid].sort() };
}

const originalSearch = (input: string | URLSearchParams) => {
  const raw = typeof input === 'string' ? input : input.toString();
  return !raw ? '' : raw.startsWith('?') ? raw : `?${raw}`;
};

function serialize(view: DashboardViewKey, params: Readonly<Record<string, string>>): string {
  const canonical = new URLSearchParams();
  if (view !== DEFAULT_DASHBOARD_VIEW) canonical.set('tab', view);
  for (const key of orderedKeys(view)) {
    const value = params[key];
    if (value !== undefined && value !== '') canonical.set(key, value);
  }
  const serialized = canonical.toString();
  return serialized ? `?${serialized}` : '';
}

export function resolveDashboardQuery(input: string | URLSearchParams, registeredViews: readonly DashboardViewMeta[], hash = ''): DashboardQuery {
  const params = asSearchParams(input);
  const original = originalSearch(input);
  const rawHash = hash.trim();
  const normalizedHash = rawHash.toLowerCase();
  const isRegistered = (key: string) => registeredViews.some((view) => view.key === key);
  const tabValues = params.getAll('tab');
  const tabKeyInvalid = tabValues.length > 1 || tabValues.some((value) => value.length === 0 || !isRegistered(value));
  const invalidTab = tabKeyInvalid ? (tabValues.find((value) => value.length > 0 && !isRegistered(value)) ?? tabValues[0] ?? '') : '';
  let requestedTab: DashboardViewKey = tabKeyInvalid || !tabValues.length ? DEFAULT_DASHBOARD_VIEW : (tabValues[0] as DashboardViewKey);

  const anchorId = normalizedHash ? normalizedHash.slice(1) : '';
  const anchorTarget = anchorId ? dashboardAnchorView(anchorId) : null;
  if (!tabKeyInvalid && anchorTarget && isRegistered(anchorTarget)) {
    const explicitTab = tabValues.length > 0;
    const legacy = DASHBOARD_LEGACY_ANCHOR_REDIRECTS[normalizedHash];
    const mayFollowLegacy = legacy
      ? !explicitTab || requestedTab === legacy.sourceTab || requestedTab === legacy.target
      : !explicitTab || requestedTab === anchorTarget;
    if (mayFollowLegacy) requestedTab = anchorTarget;
  }

  const activeView = registeredViews.find((view) => view.key === requestedTab) ?? registeredViews.find((view) => view.key === DEFAULT_DASHBOARD_VIEW);
  if (!activeView) throw new Error('1v1 数据看板缺少默认 windows 视图注册。');

  const normalized = normalizeDashboardParams(activeView.key, params);
  const search = serialize(activeView.key, normalized.params);
  const invalidNotice = tabKeyInvalid || normalized.invalidKeys.length > 0;
  return {
    tab: activeView.key,
    theater: normalized.params.theater === 'naval' ? 'naval' : 'land',
    search,
    needsReplace: original !== search || rawHash.length > 0,
    invalidNotice,
    ...(invalidTab ? { fallbackTab: invalidTab } : {}),
    ...(anchorId ? { anchorId } : {}),
  };
}

export const dashboardTabSearch = (tab: DashboardViewKey): string => (tab === DEFAULT_DASHBOARD_VIEW ? '' : `?tab=${encodeURIComponent(tab)}`);

export function updateDashboardViewSearch(
  view: DashboardViewMeta,
  currentSearch: string | URLSearchParams,
  updates: Record<string, string | undefined>,
): string {
  const current = normalizeDashboardParams(view.key, currentSearch).params;
  const merged: Record<string, string | undefined> = { ...current, ...updates };
  const normalized = normalizeDashboardParams(view.key, merged).params;
  return serialize(view.key, normalized);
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
      .map((part) => decodeURIComponent(part).replace(/\//g, '%2F'))
      .join('/');
    return { pathname: decodedPath.replace(/\/+$/, '') || '/', search, hash };
  } catch {
    return null;
  }
}

export function dashboardLocationIsCurrent(snapshot: { pathname?: string | null; search?: string | null; hash?: string | null }, browserHash: string): boolean {
  const current = parseHashPath(browserHash);
  if (!current || current.pathname !== '/dashboard') return false;
  return (
    current.pathname === ((snapshot.pathname ?? '/').replace(/\/+$/, '') || '/') &&
    current.search === (snapshot.search ?? '') &&
    current.hash === (snapshot.hash ?? '')
  );
}
