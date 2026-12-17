import { catalogCivByRouteEn } from './civRoute';
import {
  appendBatchSearchParams,
  BATCH_QUERY_KEYS,
  parseBatchParams,
  parseQueueParam,
  type FormationBatchQuery,
  type FormationBatchSearchParams,
  type FormationQueueQuery,
} from './formationBatchRoute';

export {
  BATCH_QUERY_KEYS,
  buildProductionTargetHref,
  formatQueueParam,
  type FormationBatchQuery,
  type FormationBatchQueryValues,
  type FormationBatchSearchParams,
  type FormationQueueQuery,
  type FormationQueueRowSpec,
} from './formationBatchRoute';

export const RETIRED_FORMATION_QUERY_KEYS = [
  'k', 'tier', 'roster',
  'kind', 'wing', 'eg', 'ec', 'ea', 'enemy', 'partner', 'seen',
  'tight', 'act', 'field', 'hold', 'tech',
  'lock',
] as const;

const RETIRED_KEY_SET: ReadonlySet<string> = new Set<string>(RETIRED_FORMATION_QUERY_KEYS);

export type LegacyFormationRedirect = {
  readonly to: string;
  readonly focusRouteId?: string;
};

export type FormationsRouteQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'explicit'; readonly routeId: string }
  | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };

export type FormationAgeQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'explicit'; readonly age: 2 | 3 | 4 }
  | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' | 'unknown' };

export type FormationPickQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'explicit'; readonly raw: string }
  | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };

export type FormationsQueryState =
  | { readonly kind: 'empty'; readonly age: FormationAgeQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'invalid-civ';
      readonly reason:
        | 'blank'
        | 'unknown'
        | 'missing-with-route'
        | 'missing-with-pick'
        | 'missing-with-batch'
        | 'duplicate';
      readonly rawCiv?: string;
      readonly age: FormationAgeQuery;
      readonly needsCanonicalize?: boolean;
      readonly canonicalSearch?: string;
    }
  | {
      readonly kind: 'invalid-age';
      readonly age: Extract<FormationAgeQuery, { readonly kind: 'invalid' }>;
      readonly needsCanonicalize?: boolean;
      readonly canonicalSearch?: string;
    }
  | {
      readonly kind: 'civ';
      readonly civ: string;
      readonly needsCanonicalize: boolean;
      readonly canonicalSearch: string;
      readonly route: FormationsRouteQuery;
      readonly age: FormationAgeQuery;
      readonly pick: FormationPickQuery;
      readonly batch: FormationBatchQuery;
      readonly queue: FormationQueueQuery;
    };

export interface FormationsSearchParams extends FormationBatchSearchParams {
  readonly civ?: string;
  readonly route?: string;
  readonly age?: number | string;
  readonly pick?: string;
}

export const formationAnchor = (id: string) => `formation-${id}`;

export function isFormationAnchorHash(hash: string): boolean {
  return hash === '#formations' || hash.startsWith('#formation-');
}

export function parseFormationAnchorId(hash: string): string | null {
  if (!hash.startsWith('#formation-')) return null;
  const raw = hash.slice('#formation-'.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function buildFormationsSearch(params: FormationsSearchParams): string {
  const query = new URLSearchParams();
  if (params.civ !== undefined) query.set('civ', params.civ);
  if (params.age !== undefined) query.set('age', String(params.age));
  if (params.route !== undefined) query.set('route', params.route);
  if (params.pick !== undefined) query.set('pick', params.pick);
  appendBatchSearchParams(query, params);
  const encoded = query.toString();
  return encoded ? `?${encoded}` : '';
}

export function buildFormationsShareUrl(baseUri: string, params: FormationsSearchParams): string {
  const base = new URL('./', baseUri).toString();
  return `${base}#/formations${buildFormationsSearch(params)}`;
}

/** 将文明详情页上的历史阵容锚点或 tab=formations 单向映射为独立工具路由。 */
export function resolveLegacyCivFormationRedirect(civEn: string, search: string, hash: string): LegacyFormationRedirect | null {
  if (hash.startsWith('#formation-')) {
    const routeId = parseFormationAnchorId(hash) ?? '';
    const to = `/formations${buildFormationsSearch({ civ: civEn, route: routeId })}`;
    return routeId ? { to, focusRouteId: routeId } : { to };
  }
  if (hash === '#formations') {
    return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  }
  const tab = new URLSearchParams(search).get('tab');
  if (tab === 'formations' && (!hash || hash === '#')) {
    return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  }
  return null;
}

/**
 * 按原始 URLSearchParams 条目顺序剥离全部 17 个退役键（含任意重复出现）。
 * 严禁转为 plain object，从而完整保留合法 8 键的重复键与原始顺序供后续严格校验。
 */
export function stripRetiredFormationQueryKeys(search: string): {
  readonly params: URLSearchParams;
  readonly search: string;
  readonly stripped: boolean;
} {
  const raw = new URLSearchParams(search);
  const kept = new URLSearchParams();
  let stripped = false;
  for (const [key, value] of raw.entries()) {
    if (RETIRED_KEY_SET.has(key)) {
      stripped = true;
      continue;
    }
    kept.append(key, value);
  }
  if (!stripped) return { params: raw, search, stripped: false };
  const encoded = kept.toString();
  return { params: kept, search: encoded ? `?${encoded}` : '', stripped: true };
}

export function parseFormationsQuery(search: string, civCatalog: readonly { en: string }[]): FormationsQueryState {
  const { params, search: cleanedSearch, stripped } = stripRetiredFormationQueryKeys(search);
  const retiredCanon = stripped ? { needsCanonicalize: true, canonicalSearch: cleanedSearch } : {};
  const rawCivs = params.getAll('civ');
  const rawRoutes = params.getAll('route');
  const rawAges = params.getAll('age');
  const rawPicks = params.getAll('pick');

  let age: FormationAgeQuery;
  if (rawAges.length === 0) {
    age = { kind: 'default' };
  } else if (rawAges.length > 1) {
    age = { kind: 'invalid', reason: 'duplicate' };
  } else {
    const rawAge = rawAges[0]!;
    age =
      rawAge.trim() === ''
        ? { kind: 'invalid', reason: 'blank' }
        : rawAge === '2' || rawAge === '3' || rawAge === '4'
          ? { kind: 'explicit', age: Number(rawAge) as 2 | 3 | 4 }
          : { kind: 'invalid', reason: 'unknown' };
  }

  const hasBatchOrQueue = BATCH_QUERY_KEYS.some((key) => params.has(key));
  if (rawCivs.length === 0) {
    if (rawRoutes.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-route', age, ...retiredCanon };
    if (rawPicks.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-pick', age, ...retiredCanon };
    if (hasBatchOrQueue) return { kind: 'invalid-civ', reason: 'missing-with-batch', age, ...retiredCanon };
    if (age.kind === 'invalid') return { kind: 'invalid-age', age, ...retiredCanon };
    return { kind: 'empty', age, ...retiredCanon };
  }
  if (rawCivs.length > 1) {
    return { kind: 'invalid-civ', reason: 'duplicate', rawCiv: rawCivs[0], age, ...retiredCanon };
  }
  const rawCiv = rawCivs[0]!;
  if (rawCiv.trim() === '') {
    return { kind: 'invalid-civ', reason: 'blank', rawCiv, age, ...retiredCanon };
  }
  const matched = catalogCivByRouteEn(civCatalog, rawCiv);
  if (!matched) {
    return { kind: 'invalid-civ', reason: 'unknown', rawCiv, age, ...retiredCanon };
  }

  let route: FormationsRouteQuery;
  if (rawRoutes.length === 0) {
    route = { kind: 'default' };
  } else if (rawRoutes.length > 1) {
    route = { kind: 'invalid', reason: 'duplicate' };
  } else {
    const rawRoute = rawRoutes[0]!;
    route = rawRoute.trim() === '' ? { kind: 'invalid', reason: 'blank' } : { kind: 'explicit', routeId: rawRoute };
  }

  let pick: FormationPickQuery;
  if (rawPicks.length === 0) {
    pick = { kind: 'default' };
  } else if (rawPicks.length > 1) {
    pick = { kind: 'invalid', reason: 'duplicate' };
  } else {
    const rawPick = rawPicks[0]!;
    pick = rawPick.trim() === '' ? { kind: 'invalid', reason: 'blank' } : { kind: 'explicit', raw: rawPick };
  }

  const batch = parseBatchParams(params);
  const queue = parseQueueParam(params);

  const needsCanonicalize = stripped || rawCiv !== matched.en;
  const canonical = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (key === 'civ') canonical.append(key, matched.en);
    else canonical.append(key, value);
  }
  const canonicalBody = canonical.toString();
  const canonicalSearch = canonicalBody ? `?${canonicalBody}` : '';

  return {
    kind: 'civ',
    civ: matched.en,
    needsCanonicalize,
    canonicalSearch,
    route,
    age,
    pick,
    batch,
    queue,
  };
}
