/** Pure URL protocol for the 9 atomic dashboards (issue 2643). */
import { civByEn } from '../data';
import type { DashboardSlug } from '../shared/nav/pageRegistry';
import type { EvalTheater } from './civEvaluationTypes';
import { asSearchParams } from '../shared/utils/queryCodec';

export type { DashboardSlug };

export const DASHBOARD_PATH_PREFIX = '/dashboards/';
export const DASHBOARD_LEGACY_PATHS = Object.freeze(['/dashboard', '/insights', '/highlights', '/strategy-dashboard'] as const);

export interface DashboardSubTabDef {
  readonly key: string;
  readonly label: string;
  readonly title: string;
  readonly params: readonly string[];
  readonly reservedParams?: readonly string[];
  readonly anchors: readonly string[];
}

export const BOARD_SUBTABS: Readonly<Partial<Record<DashboardSlug, readonly DashboardSubTabDef[]>>> = Object.freeze({
  ceilings: [
    { key: 'range', label: '谁射程最远', title: '谁射程最远', params: ['ra', 'rc', 'rl'], anchors: ['thresholds-range'] },
    { key: 'dominance', label: '单项第一', title: '单项第一', params: ['da', 'dc', 'dl', 'metric', 'civ'], anchors: ['thresholds-dominance'] },
  ],
  gathering: [
    { key: 'physical', label: '农田与林线', title: '农田与林线', params: ['farms', 'hc'], anchors: ['dash-econ-physical', 'dash-econ-farm', 'dash-econ-woodline'] },
    { key: 'pop-hybrid', label: '人口与混合图', title: '人口与混合图', params: ['res'], anchors: ['dash-econ-pop-hybrid'] },
  ],
  'gold-and-cost': [
    { key: 'relic', label: '圣物与多元金流', title: '圣物与多元金流', params: [], anchors: ['dash-econ-relic', 'dash-econ-passive-gold', 'dash-econ-three-relics', 'dash-econ-trade'] },
    { key: 'resources', label: '省钱与免金', title: '省钱与免金', params: ['age', 'cost'], anchors: ['dash-econ-resources', 'dash-econ-a2'] },
  ],
  'eco-benchmarks': [
    { key: 'payoff', label: '科技回本', title: '科技回本', params: ['tech', 'order'], reservedParams: ['farm'], anchors: ['dash-econ-payoff'] },
    { key: 'production', label: '双建筑爆兵', title: '双建筑爆兵', params: ['knight', 'xbow', 'pike', 'scout'], anchors: ['dash-econ-production'] },
    { key: 'construction', label: '建城与血量', title: '建城与血量', params: [], anchors: ['dash-econ-construction'] },
  ],
  'civ-model': [
    { key: 'windows', label: '各时代强势', title: '各时代强势', params: ['theater', 'age', 'span', 'scope'], anchors: ['dash-age-windows', 'dash-naval', 'dash-windows-eco-cliff', 'dash-polarization'] },
    { key: 'nogold', label: '后期缺金榜', title: '后期缺金榜', params: ['age', 'sort'], anchors: ['dash-scissors', 'dash-nogold-eco'] },
  ],
});

export const BOARD_PARAMS: Readonly<Record<DashboardSlug, readonly string[]>> = Object.freeze({
  ceilings: ['ra', 'rc', 'rl', 'da', 'dc', 'dl', 'metric', 'civ'],
  'early-unlocks': ['age', 'kind'],
  'team-bonuses': ['use', 'scope', 'q', 'water', 'limited'],
  breakpoints: ['age', 'effect'],
  mechanisms: ['armor'],
  gathering: ['farms', 'hc', 'res'],
  'gold-and-cost': ['age', 'cost'],
  'eco-benchmarks': ['tech', 'order', 'knight', 'xbow', 'pike', 'scout'],
  'civ-model': ['theater', 'age', 'span', 'scope', 'sort'],
});

export const BOARD_ANCHORS: Readonly<Record<DashboardSlug, readonly string[]>> = Object.freeze({
  ceilings: ['thresholds-range', 'thresholds-dominance'],
  'early-unlocks': ['thresholds-early'],
  'team-bonuses': ['dash-combat-team-bonuses'],
  breakpoints: ['dash-combat-breakpoints'],
  mechanisms: ['dash-combat-mechanisms', 'dash-combat-counters', 'dash-combat-negative-armor', 'dash-combat-special'],
  gathering: ['dash-econ-physical', 'dash-econ-farm', 'dash-econ-woodline', 'dash-econ-pop-hybrid'],
  'gold-and-cost': ['dash-econ-relic', 'dash-econ-passive-gold', 'dash-econ-three-relics', 'dash-econ-trade', 'dash-econ-resources', 'dash-econ-a2'],
  'eco-benchmarks': ['dash-econ-payoff', 'dash-econ-production', 'dash-econ-construction'],
  'civ-model': ['dash-age-windows', 'dash-naval', 'dash-windows-eco-cliff', 'dash-polarization', 'dash-scissors', 'dash-nogold-eco'],
});

const DEFAULTS: Readonly<Record<DashboardSlug, Readonly<Record<string, string>>>> = Object.freeze({
  ceilings: { ra: '4', rc: 'all', rl: '0', da: '4', dc: 'land', dl: '0', metric: 'all' },
  'early-unlocks': { age: 'all', kind: 'all' },
  'team-bonuses': { use: 'all', scope: 'all', water: '0', limited: '0' },
  breakpoints: { age: '0', effect: 'all' },
  mechanisms: { armor: 'melee' },
  gathering: { farms: '36', hc: '0', res: 'Wood' },
  'gold-and-cost': { age: 'all', cost: 'total' },
  'eco-benchmarks': { tech: '202', order: 'fast', knight: 'speed', xbow: 'speed', pike: 'speed', scout: 'speed' },
  'civ-model': { age: '4', span: '34', scope: 'full', sort: 'drop' },
});

const LAND_ONLY_ANCHORS = new Set(['dash-age-windows', 'dash-windows-eco-cliff', 'dash-polarization']);
const AGES234 = new Set(['2', '3', '4']);
const CEILING_CATS = new Set(['all', 'land', 'naval', 'building']);
const UNIT_METRICS = new Set(['hp', 'atk', 'rof', 'dps', 'ma', 'pa', 'rng', 'spd', 'totalCost', 'gold', 'bt']);
const BUILDING_METRICS = new Set(['food', 'hp', 'atk', 'rof', 'rng', 'ma', 'pa', 'barm', 'gar', 'totalCost', 'stone', 'gold', 'bt']);
const ALL_METRICS = new Set([...UNIT_METRICS, ...BUILDING_METRICS]);
const PAYOFF_TECHS = new Set(['202', '203', '221', '55', '182', '278', '279']);
const ECON_FARM_SCALES = new Set(['12', '24', '36', '48']);
const TEAM_USES = new Set(['all', 'trade', 'speed', 'unlock', 'combat', 'eco', 'vision']);
const TEAM_SCOPES = new Set(['all', 'solo', 'team-trade', 'shared-unit']);

const validMetric = (metric: string, category: string): boolean =>
  metric === 'all' ||
  (category === 'land' || category === 'naval' ? UNIT_METRICS.has(metric) : category === 'building' ? BUILDING_METRICS.has(metric) : ALL_METRICS.has(metric));

function normalizePath(raw: string): string {
  const s = raw.startsWith('/') ? raw : `/${raw}`;
  return (s.length > 1 ? s.replace(/\/+$/u, '') : s) || '/';
}

const SLUG_SET = new Set<string>(Object.keys(BOARD_PARAMS));

export function dashboardSlugFromPath(pathname: string): DashboardSlug | null {
  const norm = normalizePath(pathname);
  if (!norm.startsWith(DASHBOARD_PATH_PREFIX)) return null;
  const slug = norm.slice(DASHBOARD_PATH_PREFIX.length);
  return SLUG_SET.has(slug) ? (slug as DashboardSlug) : null;
}

export function isDashboardPathname(pathname: string): boolean {
  return dashboardSlugFromPath(pathname) !== null;
}

export function dashboardPageKey(pathname: string): string {
  const slug = dashboardSlugFromPath(pathname);
  return slug ? `tool:dashboards/${slug}` : `tool:${normalizePath(pathname)}`;
}

export function dashboardPath(slug: DashboardSlug): string {
  return `${DASHBOARD_PATH_PREFIX}${slug}`;
}

export function defaultBoardSubTab(slug: DashboardSlug): string | undefined {
  return BOARD_SUBTABS[slug]?.[0]?.key;
}

export function isBoardSubTab(slug: DashboardSlug, sub: string): boolean {
  return Boolean(BOARD_SUBTABS[slug]?.some((item) => item.key === sub));
}

const ANCHOR_INDEX: Readonly<Record<string, { readonly slug: DashboardSlug; readonly sub?: string }>> = (() => {
  const map: Record<string, { readonly slug: DashboardSlug; readonly sub?: string }> = {};
  for (const [slug, anchors] of Object.entries(BOARD_ANCHORS) as [DashboardSlug, readonly string[]][]) {
    const subs = BOARD_SUBTABS[slug];
    for (const anchor of anchors) {
      const sub = subs?.find((item) => item.anchors.includes(anchor))?.key;
      map[anchor] = sub ? { slug, sub } : { slug };
    }
  }
  return Object.freeze(map);
})();

export function boardAnchorTarget(hash: string): { readonly slug: DashboardSlug; readonly sub?: string; readonly anchorId: string } | null {
  const id = hash.trim().replace(/^#/, '').toLowerCase();
  if (!id) return null;
  const exact = Object.hasOwn(ANCHOR_INDEX, id) ? ANCHOR_INDEX[id] : undefined;
  return exact ? { ...exact, anchorId: id } : null;
}

export function validBoardParam(
  slug: DashboardSlug,
  key: string,
  value: string,
  values: Readonly<Record<string, string | undefined>>,
  sub?: string,
): boolean {
  if (value === '') return false;
  switch (slug) {
    case 'ceilings':
      if (key === 'ra' || key === 'da') return AGES234.has(value);
      if (key === 'rc' || key === 'dc') return CEILING_CATS.has(value);
      if (key === 'rl' || key === 'dl') return value === '1';
      return key === 'metric' ? validMetric(value, values.dc ?? 'land') : key === 'civ' && Boolean(civByEn(value));
    case 'early-unlocks':
      return key === 'age' ? ['all', '1', '2', '3'].includes(value) : key === 'kind' && ['all', 'building', 'unit', 'tech'].includes(value);
    case 'team-bonuses':
      if (key === 'use') return TEAM_USES.has(value);
      if (key === 'scope') return TEAM_SCOPES.has(value);
      if (key === 'water' || key === 'limited') return value === '1';
      return key === 'q' && value.length <= 80;
    case 'breakpoints':
      return key === 'age' ? value === '0' || AGES234.has(value) : key === 'effect' && ['all', 'crossed', 'unchanged'].includes(value);
    case 'mechanisms':
      return key === 'armor' && (value === 'melee' || value === 'all');
    case 'gathering':
      if (key === 'farms') return ECON_FARM_SCALES.has(value);
      if (key === 'hc') return value === '0' || value === '1';
      return key === 'res' && ['Wood', 'Food', 'Gold', 'Stone'].includes(value);
    case 'gold-and-cost':
      return key === 'age' ? value === 'all' || AGES234.has(value) : key === 'cost' && (value === 'total' || value === 'single');
    case 'eco-benchmarks':
      if (key === 'tech') return PAYOFF_TECHS.has(value);
      if (key === 'order') return value === 'fast' || value === 'slow';
      return ['knight', 'xbow', 'pike', 'scout'].includes(key) && (value === 'speed' || value === 'villagers');
    case 'civ-model':
      if (sub === 'nogold') return key === 'age' ? AGES234.has(value) : key === 'sort' && ['drop', 'noneAvg', 'noneMilPeak'].includes(value);
      if (key === 'theater') return value === 'naval';
      if (key === 'age') return values.theater === 'naval' && AGES234.has(value);
      if (key === 'span') return values.theater !== 'naval' && (value === '34' || value === '24');
      return key === 'scope' && values.theater !== 'naval' && (value === 'full' || value === 'all');
  }
}

function allowedKeys(slug: DashboardSlug, sub?: string): readonly string[] {
  if (!sub) return BOARD_PARAMS[slug];
  return BOARD_SUBTABS[slug]?.find((item) => item.key === sub)?.params ?? BOARD_PARAMS[slug];
}

export function inferBoardSub(slug: DashboardSlug, params: URLSearchParams): string | undefined {
  const defs = BOARD_SUBTABS[slug];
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

export interface NormalizedBoardParams {
  readonly params: Readonly<Record<string, string>>;
  readonly invalidKeys: readonly string[];
}

export function normalizeBoardParams(
  slug: DashboardSlug,
  input: string | URLSearchParams | Record<string, string | undefined>,
  sub?: string,
): NormalizedBoardParams {
  const grouped = new Map<string, string[]>();
  if (typeof input === 'string' || input instanceof URLSearchParams) {
    for (const [k, v] of asSearchParams(input).entries()) {
      if (k !== 'sub') (grouped.get(k) ?? (grouped.set(k, []), grouped.get(k)!)).push(v);
    }
  } else {
    for (const [k, v] of Object.entries(input)) if (v !== undefined) grouped.set(k, [v]);
  }
  const keys = allowedKeys(slug, sub);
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
    if (validBoardParam(slug, key, value, ctxValues, sub)) validValues[key] = value;
    else invalid.add(key);
  }
  const defaults = DEFAULTS[slug];
  const params: Record<string, string> = {};
  for (const key of keys) {
    const value = validValues[key];
    if (value !== undefined && value !== defaults[key]) params[key] = value;
  }
  return { params, invalidKeys: [...invalid].sort() };
}

export function serializeBoardSearch(slug: DashboardSlug, params: Readonly<Record<string, string>>, sub?: string): string {
  const canonical = new URLSearchParams();
  const defaultSub = defaultBoardSubTab(slug);
  if (sub && defaultSub && sub !== defaultSub) canonical.set('sub', sub);
  for (const key of allowedKeys(slug, sub)) {
    const value = params[key];
    if (value !== undefined && value !== '') canonical.set(key, value);
  }
  const s = canonical.toString();
  return s ? `?${s}` : '';
}

export interface BoardQuery {
  readonly slug: DashboardSlug;
  readonly sub?: string;
  readonly theater: EvalTheater;
  readonly search: string;
  readonly needsReplace: boolean;
  readonly invalidNotice: boolean;
  readonly invalidKeys?: readonly string[];
  readonly anchorId?: string;
}

export function isCivModelAnchorConflict(theater: string | undefined, anchorId: string | undefined): boolean {
  if (!anchorId) return false;
  if (theater === 'naval') return LAND_ONLY_ANCHORS.has(anchorId);
  return anchorId === 'dash-naval';
}

export function resolveBoardQuery(slug: DashboardSlug, input: string | URLSearchParams, hash = ''): BoardQuery {
  const params = asSearchParams(input);
  const rawInput = typeof input === 'string' ? input : input.toString();
  const original = !rawInput ? '' : rawInput.startsWith('?') ? rawInput : `?${rawInput}`;
  const rawHash = hash.trim();
  const anchorInfo = rawHash ? boardAnchorTarget(rawHash) : null;
  const subDefs = BOARD_SUBTABS[slug];
  const subValues = params.getAll('sub');
  const cleanParams = new URLSearchParams(params);
  let resolvedSub: string | undefined;
  let subInvalid = false;

  if (subDefs) {
    const defaultSub = subDefs[0]!.key;
    if (subValues.length > 0) {
      if (subValues.length === 1 && subValues[0] && isBoardSubTab(slug, subValues[0])) {
        resolvedSub = subValues[0];
      } else {
        resolvedSub = defaultSub;
        subInvalid = true;
      }
    } else if (anchorInfo && anchorInfo.slug === slug && anchorInfo.sub) {
      resolvedSub = anchorInfo.sub;
    } else {
      resolvedSub = inferBoardSub(slug, cleanParams) ?? defaultSub;
    }
  } else if (subValues.length > 0) {
    subInvalid = true;
  }

  // Bare #dash-naval with no conflicting land params injects theater=naval on civ-model windows.
  if (
    slug === 'civ-model' &&
    resolvedSub === 'windows' &&
    anchorInfo?.anchorId === 'dash-naval' &&
    !cleanParams.has('theater') &&
    !cleanParams.has('span') &&
    !cleanParams.has('scope')
  ) {
    cleanParams.set('theater', 'naval');
  }

  const normalized = normalizeBoardParams(slug, cleanParams, resolvedSub);
  const navalConflict =
    slug === 'civ-model' &&
    resolvedSub === 'windows' &&
    isCivModelAnchorConflict(normalized.params.theater, anchorInfo?.anchorId);
  const anchorMatches = Boolean(
    anchorInfo &&
    !navalConflict &&
    anchorInfo.slug === slug &&
    (!anchorInfo.sub || anchorInfo.sub === resolvedSub),
  );
  const hasInvalidAnchor = Boolean(rawHash && !anchorMatches);
  const invalidKeys = subInvalid ? [...new Set([...normalized.invalidKeys, 'sub'])].sort() : normalized.invalidKeys;
  const search = serializeBoardSearch(slug, normalized.params, resolvedSub);
  const nextHash = anchorInfo && anchorMatches ? `#${anchorInfo.anchorId}` : '';

  return {
    slug,
    ...(resolvedSub ? { sub: resolvedSub } : {}),
    theater: normalized.params.theater === 'naval' ? 'naval' : 'land',
    search,
    needsReplace: original !== search || rawHash !== nextHash,
    invalidNotice: subInvalid || normalized.invalidKeys.length > 0 || navalConflict || hasInvalidAnchor,
    ...(invalidKeys.length > 0 ? { invalidKeys } : {}),
    ...(anchorInfo && anchorMatches ? { anchorId: anchorInfo.anchorId } : {}),
  };
}

export function updateBoardSearch(
  slug: DashboardSlug,
  currentSearch: string | URLSearchParams,
  updates: Record<string, string | undefined>,
  explicitSub?: string,
): string {
  const subDefs = BOARD_SUBTABS[slug];
  let sub = explicitSub;
  if (subDefs && !sub) {
    const params = asSearchParams(currentSearch);
    const rawSub = params.get('sub');
    sub = rawSub && isBoardSubTab(slug, rawSub) ? rawSub : (inferBoardSub(slug, params) ?? subDefs[0]!.key);
  }
  const current = normalizeBoardParams(slug, currentSearch, sub).params;
  return serializeBoardSearch(slug, normalizeBoardParams(slug, { ...current, ...updates }, sub).params, sub);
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

export function dashboardLocationIsCurrent(
  snapshot: { pathname?: string | null; search?: string | null; hash?: string | null },
  browserHash: string,
): boolean {
  const current = parseHashPath(browserHash);
  const snapPath = (snapshot.pathname ?? '/').replace(/\/+$/, '') || '/';
  return Boolean(
    current &&
    isDashboardPathname(current.pathname) &&
    current.pathname === snapPath &&
    current.search === (snapshot.search ?? '') &&
    current.hash === (snapshot.hash ?? ''),
  );
}
