/** Pure URL protocol for the extensible 1v1 dashboard shell (issue 2622: sub-tabs & legacy links). */
import { civByEn } from '../data';
import type { EvalTheater } from './civEvaluationTypes';
import { asSearchParams } from './shared/queryCodec';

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

export interface DashboardSubTabDef {
  readonly key: string;
  readonly index: string;
  readonly label: string;
  readonly title: string;
  readonly params: readonly string[];
  readonly reservedParams?: readonly string[];
  readonly anchors: readonly string[];
}

export const DASHBOARD_SUBTABS: Readonly<Partial<Record<DashboardViewKey, readonly DashboardSubTabDef[]>>> = Object.freeze({
  economy: [
    { key: 'resources', index: '01', label: '01 省钱与免金', title: '省钱与免金', params: ['age', 'cost'], anchors: ['dash-econ-resources', 'dash-econ-a2'] },
    { key: 'payoff', index: '02', label: '02 科技回本', title: '科技回本', params: ['tech', 'order'], reservedParams: ['farm'], anchors: ['dash-econ-payoff'] },
    { key: 'production', index: '03', label: '03 双建筑爆兵', title: '双建筑爆兵', params: ['knight', 'xbow', 'pike', 'scout'], anchors: ['dash-econ-production'] },
    { key: 'construction', index: '04', label: '04 建城与血量', title: '建城与血量', params: [], anchors: ['dash-econ-construction'] },
    { key: 'relic', index: '05', label: '05 产金与圣物', title: '产金与圣物', params: [], anchors: ['dash-econ-relic', 'dash-econ-passive-gold', 'dash-econ-three-relics'] },
    { key: 'pop-hybrid', index: '06', label: '06 人口与混合图', title: '人口与混合图', params: ['res'], anchors: ['dash-econ-pop-hybrid'] },
    { key: 'physical', index: '07', label: '07 农田与林线', title: '农田与林线', params: ['farms', 'hc'], anchors: ['dash-econ-physical', 'dash-econ-farm', 'dash-econ-woodline'] },
  ],
  combat: [
    { key: 'breakpoints', index: '01', label: '01 升级少打几下', title: '升级少打几下', params: ['age', 'effect'], anchors: ['dash-combat-breakpoints'] },
    { key: 'mechanisms', index: '02', label: '02 克制与特殊机制', title: '克制与特殊机制', params: ['armor'], anchors: ['dash-combat-mechanisms', 'dash-combat-counters', 'dash-combat-negative-armor', 'dash-combat-special'] },
    { key: 'team-bonuses', index: '03', label: '03 1v1 团队加成', title: '1v1 团队加成', params: ['use', 'q', 'water', 'limited'], anchors: ['dash-combat-team-bonuses'] },
  ],
  ceilings: [
    { key: 'range', index: '01', label: '01 谁射程最远', title: '谁射程最远', params: ['ra', 'rc', 'rl'], anchors: ['thresholds-range'] },
    { key: 'dominance', index: '02', label: '02 单项第一', title: '单项第一', params: ['da', 'dc', 'dl', 'metric', 'civ'], anchors: ['thresholds-dominance'] },
  ],
});

export function defaultDashboardSubTab(tab: DashboardViewKey): string | undefined {
  return DASHBOARD_SUBTABS[tab]?.[0]?.key;
}

export function isDashboardSubTab(tab: DashboardViewKey, sub: string): boolean {
  return Boolean(DASHBOARD_SUBTABS[tab]?.some((item) => item.key === sub));
}

export const DASHBOARD_LEGACY_ANCHOR_REDIRECTS: Readonly<Record<string, { readonly target: DashboardViewKey; readonly sourceTab: DashboardViewKey }>> =
  Object.freeze({
    '#dash-scissors': { target: 'nogold', sourceTab: 'windows' },
    '#thresholds-early': { target: 'early', sourceTab: 'ceilings' },
  });

const ANCHOR_MAP: Readonly<Record<string, { readonly tab: DashboardViewKey; readonly sub?: string }>> = (() => {
  const map: Record<string, { readonly tab: DashboardViewKey; readonly sub?: string }> = {
    'dash-age-windows': { tab: 'windows' },
    'dash-naval': { tab: 'windows' },
    'dash-windows-eco-cliff': { tab: 'windows' },
    'dash-polarization': { tab: 'windows' },
    'dash-scissors': { tab: 'nogold' },
    'dash-nogold-eco': { tab: 'nogold' },
    'thresholds-early': { tab: 'early' },
  };
  for (const [tab, defs] of Object.entries(DASHBOARD_SUBTABS) as [DashboardViewKey, readonly DashboardSubTabDef[]][]) {
    for (const def of defs) {
      for (const anchor of def.anchors) map[anchor] = { tab, sub: def.key };
    }
  }
  return Object.freeze(map);
})();

export function dashboardAnchorTarget(hash: string): { readonly tab: DashboardViewKey; readonly sub?: string; readonly anchorId: string } | null {
  const id = hash.trim().replace(/^#/, '').toLowerCase();
  if (!id) return null;
  const exact = ANCHOR_MAP[id];
  if (exact) return { tab: exact.tab, ...(exact.sub ? { sub: exact.sub } : {}), anchorId: id };
  if (id.startsWith('dash-econ-')) return { tab: 'economy', anchorId: id };
  if (id.startsWith('dash-combat-')) return { tab: 'combat', anchorId: id };
  return null;
}

/** Maps pre-tab dashboard anchor links to the view that now owns that section. */
export function dashboardAnchorView(hash: string): DashboardViewKey | null {
  return dashboardAnchorTarget(hash)?.tab ?? null;
}

export interface DashboardViewMeta {
  readonly key: DashboardViewKey;
  readonly label: string;
  readonly shortDesc: string;
  readonly ownedParams: readonly string[];
}
export interface DashboardQuery {
  readonly tab: DashboardViewKey;
  readonly sub?: string;
  readonly theater: EvalTheater;
  readonly search: string;
  readonly needsReplace: boolean;
  readonly invalidNotice: boolean;
  readonly invalidKeys?: readonly string[];
  readonly fallbackTab?: string;
  readonly anchorId?: string;
}
export interface NormalizedDashboardParams {
  readonly params: Readonly<Record<string, string>>;
  readonly invalidKeys: readonly string[];
}

export const DASHBOARD_VIEW_PARAMS: Readonly<Record<DashboardViewKey, readonly string[]>> = Object.freeze({
  windows: ['theater', 'age', 'span', 'scope'],
  nogold: ['age', 'sort'],
  ceilings: ['ra', 'rc', 'rl', 'da', 'dc', 'dl', 'metric', 'civ'],
  early: ['age', 'kind'],
  economy: ['age', 'cost', 'tech', 'order', 'knight', 'xbow', 'pike', 'scout', 'res', 'farms', 'hc'],
  combat: ['age', 'effect', 'armor', 'use', 'q', 'water', 'limited'],
});

const DEFAULTS: Readonly<Record<DashboardViewKey, Readonly<Record<string, string>>>> = {
  windows: { age: '4', span: '34', scope: 'full' },
  nogold: { age: '4', sort: 'drop' },
  ceilings: { ra: '4', rc: 'all', rl: '0', da: '4', dc: 'land', dl: '0', metric: 'all' },
  early: { age: 'all', kind: 'all' },
  economy: { age: 'all', cost: 'total', tech: '202', order: 'fast', knight: 'speed', xbow: 'speed', pike: 'speed', scout: 'speed', res: 'Wood', farms: '36', hc: '0' },
  combat: { age: '0', effect: 'all', armor: 'melee', use: 'all', water: '0', limited: '0' },
};

const AGES234 = new Set(['2', '3', '4']);
const CEILING_CATS = new Set(['all', 'land', 'naval', 'building']);
const UNIT_METRICS = new Set(['hp', 'atk', 'rof', 'dps', 'ma', 'pa', 'rng', 'spd', 'totalCost', 'gold', 'bt']);
const BUILDING_METRICS = new Set(['food', 'hp', 'atk', 'rof', 'rng', 'ma', 'pa', 'barm', 'gar', 'totalCost', 'stone', 'gold', 'bt']);
const ALL_METRICS = new Set([...UNIT_METRICS, ...BUILDING_METRICS]);
const PAYOFF_TECHS = new Set(['202', '203', '221', '55', '182', '278', '279']);
const ECON_FARM_SCALES = new Set(['12', '24', '36', '48']);

const validMetric = (metric: string, category: string): boolean =>
  metric === 'all' ||
  (category === 'land' || category === 'naval' ? UNIT_METRICS.has(metric) : category === 'building' ? BUILDING_METRICS.has(metric) : ALL_METRICS.has(metric));

function validDashboardParam(tab: DashboardViewKey, key: string, value: string, values: Readonly<Record<string, string | undefined>>): boolean {
  if (value === '') return false;
  switch (tab) {
    case 'windows':
      if (key === 'theater') return value === 'naval';
      if (key === 'age') return values.theater === 'naval' && AGES234.has(value);
      if (key === 'span') return values.theater !== 'naval' && (value === '34' || value === '24');
      return key === 'scope' && values.theater !== 'naval' && (value === 'full' || value === 'all');
    case 'nogold':
      return key === 'age' ? AGES234.has(value) : key === 'sort' && (value === 'drop' || value === 'noneAvg' || value === 'noneMilPeak');
    case 'ceilings':
      if (key === 'ra' || key === 'da') return AGES234.has(value);
      if (key === 'rc' || key === 'dc') return CEILING_CATS.has(value);
      if (key === 'rl' || key === 'dl') return value === '1';
      return key === 'metric' ? validMetric(value, values.dc ?? 'land') : key === 'civ' && Boolean(civByEn(value));
    case 'early':
      return key === 'age'
        ? value === 'all' || value === '1' || value === '2' || value === '3'
        : key === 'kind' && ['all', 'building', 'unit', 'tech'].includes(value);
    case 'economy':
      if (key === 'age') return value === 'all' || AGES234.has(value);
      if (key === 'cost') return value === 'total' || value === 'single';
      if (key === 'tech') return PAYOFF_TECHS.has(value);
      if (key === 'order') return value === 'fast' || value === 'slow';
      if (key === 'knight' || key === 'xbow' || key === 'pike' || key === 'scout') return value === 'speed' || value === 'villagers';
      if (key === 'farms') return ECON_FARM_SCALES.has(value);
      if (key === 'hc') return value === '0' || value === '1';
      return key === 'res' && ['Wood', 'Food', 'Gold', 'Stone'].includes(value);
    case 'combat':
      if (key === 'age') return value === '0' || AGES234.has(value);
      if (key === 'effect') return ['all', 'crossed', 'unchanged'].includes(value);
      if (key === 'armor') return value === 'melee' || value === 'all';
      if (key === 'use') return ['all', 'speed', 'unlock', 'combat', 'eco', 'vision'].includes(value);
      return key === 'water' || key === 'limited' ? value === '1' : key === 'q' && value.length <= 80;
  }
}

function allowedKeysFor(tab: DashboardViewKey, sub?: string): readonly string[] {
  if (!sub) return DASHBOARD_VIEW_PARAMS[tab];
  const def = DASHBOARD_SUBTABS[tab]?.find((item) => item.key === sub);
  return def ? def.params : DASHBOARD_VIEW_PARAMS[tab];
}

function inferSubFromParams(tab: DashboardViewKey, params: URLSearchParams): string | undefined {
  const defs = DASHBOARD_SUBTABS[tab];
  if (!defs) return undefined;
  const rawKeys = new Set<string>();
  for (const key of params.keys()) {
    if (key !== 'tab' && key !== 'view' && key !== 'sub') rawKeys.add(key);
  }
  for (const def of defs) {
    const owned = def.reservedParams ? [...def.params, ...def.reservedParams] : def.params;
    if (owned.some((k) => rawKeys.has(k))) return def.key;
  }
  return defs[0]?.key;
}

/** Validate and canonically normalize one view's (or sub-tab's) user-owned query parameters. Defaults are omitted. */
export function normalizeDashboardParams(
  tab: DashboardViewKey,
  input: string | URLSearchParams | Record<string, string | undefined>,
  sub?: string,
): NormalizedDashboardParams {
  const grouped = new Map<string, string[]>();
  if (typeof input === 'string' || input instanceof URLSearchParams) {
    for (const [k, v] of asSearchParams(input).entries()) {
      if (k !== 'tab' && k !== 'sub') (grouped.get(k) ?? (grouped.set(k, []), grouped.get(k)!)).push(v);
    }
  } else {
    for (const [k, v] of Object.entries(input)) if (v !== undefined) grouped.set(k, [v]);
  }

  const keys = allowedKeysFor(tab, sub);
  const owned = new Set(keys);
  const invalid = new Set<string>();
  const rawValues: Record<string, string | undefined> = {};
  for (const key of keys) {
    const vals = grouped.get(key) ?? [];
    if (vals.length === 1) rawValues[key] = vals[0];
    else if (vals.length > 1) invalid.add(key);
  }
  for (const key of grouped.keys()) if (!owned.has(key)) invalid.add(key);

  const validValues: Record<string, string | undefined> = {};
  for (const key of keys) {
    const value = rawValues[key];
    if (value === undefined || invalid.has(key)) continue;
    const ctxValues: Record<string, string | undefined> = { ...rawValues, ...validValues };
    for (const rejected of invalid) delete ctxValues[rejected];
    if (validDashboardParam(tab, key, value, ctxValues)) validValues[key] = value;
    else invalid.add(key);
  }

  const defaults = DEFAULTS[tab];
  const params: Record<string, string> = {};
  for (const key of keys) {
    const value = validValues[key];
    if (value !== undefined && value !== defaults[key]) params[key] = value;
  }
  return { params, invalidKeys: [...invalid].sort() };
}

function serialize(view: DashboardViewKey, params: Readonly<Record<string, string>>, sub?: string): string {
  const canonical = new URLSearchParams();
  if (view !== DEFAULT_DASHBOARD_VIEW) canonical.set('tab', view);
  const defaultSub = defaultDashboardSubTab(view);
  if (sub && defaultSub && sub !== defaultSub) canonical.set('sub', sub);
  for (const key of allowedKeysFor(view, sub)) {
    const value = params[key];
    if (value !== undefined && value !== '') canonical.set(key, value);
  }
  const s = canonical.toString();
  return s ? `?${s}` : '';
}

export function resolveDashboardQuery(input: string | URLSearchParams, registeredViews: readonly DashboardViewMeta[], hash = ''): DashboardQuery {
  const params = asSearchParams(input);
  const rawInput = typeof input === 'string' ? input : input.toString();
  const original = !rawInput ? '' : rawInput.startsWith('?') ? rawInput : `?${rawInput}`;
  const rawHash = hash.trim();
  const normalizedHash = rawHash.toLowerCase();
  const isRegistered = (key: string) => registeredViews.some((v) => v.key === key);

  const tabValues = params.getAll('tab');
  const viewValues = params.getAll('view');
  const hasTab = tabValues.length > 0;
  let usedLegacyView = false;
  let viewKeyInvalid = false;

  const tabKeyInvalid = tabValues.length > 1 || tabValues.some((v) => v.length === 0 || !isRegistered(v));
  const invalidTab = tabKeyInvalid ? (tabValues.find((v) => v.length > 0 && !isRegistered(v)) ?? tabValues[0] ?? '') : '';
  let requestedTab: DashboardViewKey = tabKeyInvalid || !hasTab ? DEFAULT_DASHBOARD_VIEW : (tabValues[0] as DashboardViewKey);

  const cleanParams = new URLSearchParams(params);
  if (!hasTab && viewValues.length > 0) {
    if (viewValues.length === 1 && viewValues[0] && isRegistered(viewValues[0])) {
      requestedTab = viewValues[0] as DashboardViewKey;
      usedLegacyView = true;
      cleanParams.delete('view');
    } else {
      viewKeyInvalid = true;
      cleanParams.delete('view');
    }
  }

  const anchorInfo = normalizedHash ? dashboardAnchorTarget(normalizedHash) : null;
  if (!tabKeyInvalid && !viewKeyInvalid && !usedLegacyView && anchorInfo && isRegistered(anchorInfo.tab)) {
    const legacy = DASHBOARD_LEGACY_ANCHOR_REDIRECTS[normalizedHash];
    if (legacy ? !hasTab || requestedTab === legacy.sourceTab || requestedTab === legacy.target : !hasTab || requestedTab === anchorInfo.tab) {
      requestedTab = anchorInfo.tab;
    }
  }

  const activeView = registeredViews.find((v) => v.key === requestedTab) ?? registeredViews.find((v) => v.key === DEFAULT_DASHBOARD_VIEW);
  if (!activeView) throw new Error('1v1 数据看板缺少默认 windows 视图注册。');

  const subDefs = DASHBOARD_SUBTABS[activeView.key];
  const subValues = cleanParams.getAll('sub');
  let resolvedSub: string | undefined;
  let subInvalid = false;

  if (subDefs) {
    const defaultSub = subDefs[0]!.key;
    if (subValues.length > 0) {
      if (subValues.length === 1 && subValues[0] && isDashboardSubTab(activeView.key, subValues[0])) {
        resolvedSub = subValues[0];
      } else {
        resolvedSub = defaultSub;
        subInvalid = true;
      }
    } else if (anchorInfo && anchorInfo.tab === activeView.key && anchorInfo.sub) {
      resolvedSub = anchorInfo.sub;
    } else {
      resolvedSub = inferSubFromParams(activeView.key, cleanParams) ?? defaultSub;
    }
  } else if (subValues.length > 0) {
    subInvalid = true;
  }

  const normalized = normalizeDashboardParams(activeView.key, cleanParams, resolvedSub);
  const invalidKeys = subInvalid ? [...new Set([...normalized.invalidKeys, 'sub'])].sort() : normalized.invalidKeys;
  const search = serialize(activeView.key, normalized.params, resolvedSub);
  const anchorMatches = Boolean(
    anchorInfo &&
    anchorInfo.tab === activeView.key &&
    (!anchorInfo.sub || anchorInfo.sub === resolvedSub),
  );

  return {
    tab: activeView.key,
    ...(resolvedSub ? { sub: resolvedSub } : {}),
    theater: normalized.params.theater === 'naval' ? 'naval' : 'land',
    search,
    needsReplace: original !== search || rawHash.length > 0,
    invalidNotice: tabKeyInvalid || viewKeyInvalid || subInvalid || normalized.invalidKeys.length > 0,
    ...(invalidKeys.length > 0 ? { invalidKeys } : {}),
    ...(invalidTab ? { fallbackTab: invalidTab } : {}),
    ...(anchorInfo && anchorMatches ? { anchorId: anchorInfo.anchorId } : {}),
  };
}

export function dashboardTabSearch(tab: DashboardViewKey, sub?: string): string {
  const params = new URLSearchParams();
  if (tab !== DEFAULT_DASHBOARD_VIEW) params.set('tab', tab);
  const defaultSub = defaultDashboardSubTab(tab);
  if (sub && defaultSub && sub !== defaultSub) params.set('sub', sub);
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function updateDashboardViewSearch(
  view: DashboardViewMeta,
  currentSearch: string | URLSearchParams,
  updates: Record<string, string | undefined>,
  explicitSub?: string,
): string {
  const subDefs = DASHBOARD_SUBTABS[view.key];
  let sub = explicitSub;
  if (subDefs && !sub) {
    const params = asSearchParams(currentSearch);
    const rawSub = params.get('sub');
    if (rawSub && isDashboardSubTab(view.key, rawSub)) sub = rawSub;
    else sub = inferSubFromParams(view.key, params) ?? subDefs[0]!.key;
  }
  const current = normalizeDashboardParams(view.key, currentSearch, sub).params;
  return serialize(view.key, normalizeDashboardParams(view.key, { ...current, ...updates }, sub).params, sub);
}

function parseHashPath(browserHash: string): { pathname: string; search: string; hash: string } | null {
  try {
    let raw = browserHash.startsWith('#') ? browserHash.slice(1) : browserHash;
    if (!raw.startsWith('/') && !raw.startsWith('.')) raw = `/${raw}`;
    const hashIdx = raw.indexOf('#');
    const beforeHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const queryIdx = beforeHash.indexOf('?');
    const pathname = (queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash) || '/';
    const decodedPath = pathname
      .split('/')
      .map((part) => decodeURIComponent(part).replace(/\//g, '%2F'))
      .join('/');
    return {
      pathname: decodedPath.replace(/\/+$/, '') || '/',
      search: queryIdx >= 0 ? beforeHash.slice(queryIdx) : '',
      hash: hashIdx >= 0 ? raw.slice(hashIdx) : '',
    };
  } catch {
    return null;
  }
}

export function dashboardLocationIsCurrent(snapshot: { pathname?: string | null; search?: string | null; hash?: string | null }, browserHash: string): boolean {
  const current = parseHashPath(browserHash);
  return Boolean(
    current &&
    current.pathname === '/dashboard' &&
    current.pathname === ((snapshot.pathname ?? '/').replace(/\/+$/, '') || '/') &&
    current.search === (snapshot.search ?? '') &&
    current.hash === (snapshot.hash ?? ''),
  );
}
