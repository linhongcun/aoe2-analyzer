import { catalogCivByRouteEn } from './civRoute';
import {
  appendBatchSearchParams, BATCH_QUERY_KEYS, parseBatchParams, parseQueueParam,
  type FormationBatchQuery, type FormationBatchSearchParams, type FormationQueueQuery,
} from './formationBatchRoute';
import { appendFormationSteadySearchParams, FORMATION_STEADY_QUERY_KEYS, parseFormationSteadyParams, type FormationSteadyQuery, type FormationSteadySearchParams } from './formationSteadyRoute';

export {
  BATCH_QUERY_KEYS, buildProductionTargetHref, formatQueueParam, type FormationBatchQuery,
  type FormationBatchQueryValues, type FormationBatchSearchParams, type FormationQueueQuery, type FormationQueueRowSpec,
} from './formationBatchRoute';

export const DEFAULT_FORMATIONS_CIV = 'Franks';
export const RETIRED_FORMATION_QUERY_KEYS = [
  'k', 'tier', 'roster', 'kind', 'wing', 'eg', 'ec', 'ea', 'enemy', 'partner', 'seen',
  'tight', 'act', 'field', 'hold', 'tech', 'lock',
] as const;

const RETIRED_KEY_SET: ReadonlySet<string> = new Set<string>(RETIRED_FORMATION_QUERY_KEYS);

export type LegacyFormationRedirect = { readonly to: string; readonly focusRouteId?: string };
export type FormationsRouteQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly routeId: string } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };
export type FormationAgeQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly age: 2 | 3 | 4 } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' | 'unknown' };
export type FormationPickQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly raw: string } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };

export type FormationsQueryState =
  | { readonly kind: 'empty'; readonly age: FormationAgeQuery; readonly steady?: FormationSteadyQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'invalid-civ';
      readonly reason: 'blank' | 'unknown' | 'missing-with-route' | 'missing-with-pick' | 'missing-with-batch' | 'duplicate';
      readonly rawCiv?: string; readonly age: FormationAgeQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string;
    }
  | { readonly kind: 'invalid-age'; readonly age: Extract<FormationAgeQuery, { readonly kind: 'invalid' }>; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'civ'; readonly civ: string; readonly needsCanonicalize: boolean; readonly canonicalSearch: string;
      readonly route: FormationsRouteQuery; readonly age: FormationAgeQuery; readonly pick: FormationPickQuery;
      readonly batch: FormationBatchQuery; readonly queue: FormationQueueQuery; readonly steady: FormationSteadyQuery;
    };

export interface FormationsSearchParams extends FormationBatchSearchParams, FormationSteadySearchParams {
  readonly civ?: string; readonly route?: string; readonly age?: number | string; readonly pick?: string;
}

export const formationAnchor = (id: string) => `formation-${id}`;
export const isFormationAnchorHash = (hash: string): boolean => hash === '#formations' || hash.startsWith('#formation-');

export function parseFormationAnchorId(hash: string): string | null {
  if (!hash.startsWith('#formation-')) return null;
  const raw = hash.slice('#formation-'.length);
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export function buildFormationsSearch(params: FormationsSearchParams): string {
  const query = new URLSearchParams();
  if (params.civ !== undefined) query.set('civ', params.civ);
  if (params.age !== undefined) query.set('age', String(params.age));
  if (params.route !== undefined) query.set('route', params.route);
  if (params.pick !== undefined) query.set('pick', params.pick);
  appendBatchSearchParams(query, params);
  appendFormationSteadySearchParams(query, params);
  const encoded = query.toString();
  return encoded ? `?${encoded}` : '';
}

export const buildFormationsShareUrl = (baseUri: string, params: FormationsSearchParams): string =>
  `${new URL('./', baseUri).toString()}#/formations${buildFormationsSearch(params)}`;

/** 将文明详情页上的历史阵容锚点或 tab=formations 单向映射为独立工具路由。 */
export function resolveLegacyCivFormationRedirect(civEn: string, search: string, hash: string): LegacyFormationRedirect | null {
  if (hash.startsWith('#formation-')) {
    const routeId = parseFormationAnchorId(hash) ?? '';
    const to = `/formations${buildFormationsSearch({ civ: civEn, route: routeId })}`;
    return routeId ? { to, focusRouteId: routeId } : { to };
  }
  if (hash === '#formations') return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  if (new URLSearchParams(search).get('tab') === 'formations' && (!hash || hash === '#')) return { to: `/formations${buildFormationsSearch({ civ: civEn })}` };
  return null;
}

/** 按原始 URLSearchParams 条目顺序剥离全部 17 个退役键，完整保留合法 8 键的重复键与顺序。 */
export function stripRetiredFormationQueryKeys(search: string): { readonly params: URLSearchParams; readonly search: string; readonly stripped: boolean } {
  const raw = new URLSearchParams(search), kept = new URLSearchParams();
  let stripped = false;
  for (const [k, v] of raw.entries()) {
    if (RETIRED_KEY_SET.has(k)) stripped = true;
    else kept.append(k, v);
  }
  if (!stripped) return { params: raw, search, stripped: false };
  const encoded = kept.toString();
  return { params: kept, search: encoded ? `?${encoded}` : '', stripped: true };
}

function parseNonBlankSingle(values: readonly string[]): { readonly kind: 'default' } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' } | { readonly kind: 'explicit'; readonly value: string } {
  if (values.length === 0) return { kind: 'default' };
  if (values.length > 1) return { kind: 'invalid', reason: 'duplicate' };
  return values[0]!.trim() === '' ? { kind: 'invalid', reason: 'blank' } : { kind: 'explicit', value: values[0]! };
}

export function parseFormationsQuery(
  search: string,
  civCatalog: readonly { en: string }[],
  options: { readonly resolveMaxSplit?: (civ: string) => number } = {},
): FormationsQueryState {
  const { params, search: cleanedSearch, stripped } = stripRetiredFormationQueryKeys(search);
  const retiredCanon = stripped ? { needsCanonicalize: true, canonicalSearch: cleanedSearch } : {};
  const rawCivs = params.getAll('civ'), rawRoutes = params.getAll('route'), rawAges = params.getAll('age'), rawPicks = params.getAll('pick');

  const ageSingle = parseNonBlankSingle(rawAges);
  const age: FormationAgeQuery = ageSingle.kind !== 'explicit' ? ageSingle
    : ageSingle.value === '2' || ageSingle.value === '3' || ageSingle.value === '4'
      ? { kind: 'explicit', age: Number(ageSingle.value) as 2 | 3 | 4 }
      : { kind: 'invalid', reason: 'unknown' };

  const hasBatchOrQueue = BATCH_QUERY_KEYS.some((k) => params.has(k));
  const steadyKeySet: ReadonlySet<string> = new Set<string>(FORMATION_STEADY_QUERY_KEYS);
  if (rawCivs.length === 0) {
    if (rawRoutes.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-route', age, ...retiredCanon };
    if (rawPicks.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-pick', age, ...retiredCanon };
    if (hasBatchOrQueue) return { kind: 'invalid-civ', reason: 'missing-with-batch', age, ...retiredCanon };
    if (age.kind === 'invalid') return { kind: 'invalid-age', age, ...retiredCanon };
    const hasSteadyKey = FORMATION_STEADY_QUERY_KEYS.some((k) => params.has(k));
    if (!hasSteadyKey) return { kind: 'empty', age, ...retiredCanon };
    if (age.kind === 'explicit' && age.age !== 4) {
      const cleaned = new URLSearchParams();
      for (const [k, v] of params.entries()) {
        if (!steadyKeySet.has(k)) cleaned.append(k, v);
      }
      const body = cleaned.toString();
      return { kind: 'empty', age, needsCanonicalize: true, canonicalSearch: body ? `?${body}` : '' };
    }
    return { kind: 'empty', age, steady: parseFormationSteadyParams(params), ...retiredCanon };
  }
  if (rawCivs.length > 1) return { kind: 'invalid-civ', reason: 'duplicate', rawCiv: rawCivs[0], age, ...retiredCanon };
  const rawCiv = rawCivs[0]!;
  if (rawCiv.trim() === '') return { kind: 'invalid-civ', reason: 'blank', rawCiv, age, ...retiredCanon };
  const matched = catalogCivByRouteEn(civCatalog, rawCiv);
  if (!matched) return { kind: 'invalid-civ', reason: 'unknown', rawCiv, age, ...retiredCanon };

  const routeParsed = parseNonBlankSingle(rawRoutes);
  const route: FormationsRouteQuery = routeParsed.kind === 'explicit' ? { kind: 'explicit', routeId: routeParsed.value } : routeParsed;
  const pickParsed = parseNonBlankSingle(rawPicks);
  const pick: FormationPickQuery = pickParsed.kind === 'explicit' ? { kind: 'explicit', raw: pickParsed.value } : pickParsed;

  const explicitNonImperial = age.kind === 'explicit' && age.age !== 4;
  const steadyParams = new URLSearchParams();
  let strippedCrossAgeSteady = false;
  for (const [k, v] of params.entries()) {
    if (explicitNonImperial && (steadyKeySet.has(k) || k === 'queue')) strippedCrossAgeSteady = true;
    else steadyParams.append(k, v);
  }

  const canonical = new URLSearchParams();
  for (const [k, v] of steadyParams.entries()) canonical.append(k, k === 'civ' ? matched.en : v);
  const canonicalBody = canonical.toString();

  return {
    kind: 'civ', civ: matched.en, needsCanonicalize: stripped || rawCiv !== matched.en || strippedCrossAgeSteady,
    canonicalSearch: canonicalBody ? `?${canonicalBody}` : '', route, age, pick,
    batch: parseBatchParams(steadyParams),
    queue: parseQueueParam(steadyParams),
    steady: parseFormationSteadyParams(steadyParams, {
      ...(options.resolveMaxSplit ? { maxSplit: options.resolveMaxSplit(matched.en) } : {}),
    }),
  };
}
