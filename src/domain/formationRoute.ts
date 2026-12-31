import { catalogCivByRouteEn } from './civRoute';
export {
  FUN_FORMATION_CIVS, hasFunFormations, resolveLegacyCivFormationRedirect, type LegacyFormationRedirect,
} from './civFormationLegacyRedirect';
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

export const FUN_CATEGORY_VALUES = ['tower-push', 'fort-tc-push', 'mobile-quirk'] as const;
export type FunCategoryParam = (typeof FUN_CATEGORY_VALUES)[number];
export type FunCategoryFilter = 'all' | FunCategoryParam;
export type FormationModeQuery = { readonly kind: 'default' } | { readonly kind: 'fun' } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' | 'unknown' };

const FUN_CATEGORY_SET: ReadonlySet<string> = new Set<string>(FUN_CATEGORY_VALUES);
const FUN_STRIP_STANDARD_KEYS: ReadonlySet<string> = new Set<string>([
  'age', 'sm', 'pace', 'sv', 'sites', 'sw', 'sf', 'stech', 'maha', 'reseed',
  'relics', 'ath', 'feit', 'fc', 'msheep', 'mcow', 'tuntian', 'tunt', 'vin', 'pm',
  'queue', 'pick', 'unlock', 'ctech',
]);

export type FormationsRouteQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly routeId: string } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };
export type FormationAgeQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly age: 2 | 3 | 4 } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' | 'unknown' };
export type FormationPickQuery = { readonly kind: 'default' } | { readonly kind: 'explicit'; readonly raw: string } | { readonly kind: 'invalid'; readonly reason: 'blank' | 'duplicate' };

export type FormationsQueryState =
  | { readonly kind: 'empty'; readonly age: FormationAgeQuery; readonly steady?: FormationSteadyQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'fun-collection'; readonly funCategory: FunCategoryFilter; readonly funCategoryInvalid: boolean;
      readonly needsCanonicalize: boolean; readonly canonicalSearch: string;
    }
  | {
      readonly kind: 'invalid-civ';
      readonly reason: 'blank' | 'unknown' | 'missing-with-route' | 'missing-with-pick' | 'missing-with-batch' | 'duplicate';
      readonly rawCiv?: string; readonly age: FormationAgeQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string;
    }
  | { readonly kind: 'invalid-age'; readonly age: Extract<FormationAgeQuery, { readonly kind: 'invalid' }>; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | { readonly kind: 'invalid-mode'; readonly mode: Extract<FormationModeQuery, { readonly kind: 'invalid' }>; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'civ'; readonly civ: string; readonly needsCanonicalize: boolean; readonly canonicalSearch: string;
      readonly mode: FormationModeQuery; readonly funCategory: FunCategoryFilter; readonly funCategoryInvalid: boolean;
      readonly route: FormationsRouteQuery; readonly age: FormationAgeQuery; readonly pick: FormationPickQuery;
      readonly batch: FormationBatchQuery; readonly queue: FormationQueueQuery; readonly steady: FormationSteadyQuery;
    };

export interface FormationsSearchParams extends FormationBatchSearchParams, FormationSteadySearchParams {
  readonly civ?: string; readonly age?: number | string; readonly route?: string; readonly pick?: string;
  readonly mode?: 'fun'; readonly funCategory?: FunCategoryFilter;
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
  if (params.mode === 'fun') {
    query.set('mode', 'fun');
    if (params.route !== undefined) query.set('route', params.route);
    if (params.n !== undefined && String(params.n).trim() !== '') query.set('n', String(params.n));
    if (params.funCategory && params.funCategory !== 'all') query.set('funCategory', params.funCategory);
    const encoded = query.toString();
    return encoded ? `?${encoded}` : '';
  }
  if (params.age !== undefined) query.set('age', String(params.age));
  if (params.route !== undefined) query.set('route', params.route);
  if (params.pick !== undefined) query.set('pick', params.pick);
  appendBatchSearchParams(query, params);
  appendFormationSteadySearchParams(query, params);
  const encoded = query.toString();
  return encoded ? `?${encoded}` : '';
}

/** 步骤 4：目标为趣味视图时白名单保留 {civ, mode=fun, route, n, funCategory}，一次性剥离常规键。 */
export function canonicalizeFunSearch(search: string, civ?: string, routeId?: string, funCategory?: FunCategoryFilter): string {
  const raw = new URLSearchParams(search), out = new URLSearchParams();
  if (civ) out.set('civ', civ);
  out.set('mode', 'fun');
  const nextRoute = routeId ?? (raw.getAll('route').length === 1 && raw.get('route')!.trim() ? raw.get('route')! : undefined);
  if (nextRoute && civ) out.set('route', nextRoute);
  const rawN = raw.getAll('n');
  if (civ && rawN.length === 1 && rawN[0]!.trim() !== '') out.set('n', rawN[0]!);
  const nextCat = funCategory ?? (raw.getAll('funCategory').length === 1 && FUN_CATEGORY_SET.has(raw.get('funCategory')!) ? raw.get('funCategory') as FunCategoryParam : undefined);
  if (nextCat && nextCat !== 'all') out.set('funCategory', nextCat);
  return `?${out.toString()}`;
}

/** 步骤 4：目标为常规视图时剥离冲突的 mode/funCategory，完整保留常规参数。 */
export function stripFunQueryKeys(search: string): string {
  const raw = new URLSearchParams(search), out = new URLSearchParams();
  for (const [k, v] of raw.entries()) {
    if (k !== 'mode' && k !== 'funCategory') out.append(k, v);
  }
  const encoded = out.toString();
  return encoded ? `?${encoded}` : '';
}

export function isStandardKeyLeakedIntoFun(search: string): boolean {
  const raw = new URLSearchParams(search);
  return [...raw.keys()].some((k) => FUN_STRIP_STANDARD_KEYS.has(k));
}

export const buildFormationsShareUrl = (baseUri: string, params: FormationsSearchParams): string =>
  `${new URL('./', baseUri).toString()}#/formations${buildFormationsSearch(params)}`;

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

function parseFunCategory(values: readonly string[]): { readonly funCategory: FunCategoryFilter; readonly funCategoryInvalid: boolean } {
  if (values.length === 0) return { funCategory: 'all', funCategoryInvalid: false };
  if (values.length === 1 && FUN_CATEGORY_SET.has(values[0]!)) return { funCategory: values[0] as FunCategoryParam, funCategoryInvalid: false };
  return { funCategory: 'all', funCategoryInvalid: true };
}

export function parseFormationsQuery(
  search: string,
  civCatalog: readonly { en: string }[],
  options: { readonly resolveMaxSplit?: (civ: string) => number } = {},
): FormationsQueryState {
  // 步骤 1：仅剥离 17 个退役键，完整保留现行键（含 mode、funCategory、age、pick、steady、queue、unlock、ctech）
  const { params, search: cleanedSearch, stripped } = stripRetiredFormationQueryKeys(search);
  const retiredCanon = stripped ? { needsCanonicalize: true, canonicalSearch: cleanedSearch } : {};
  const rawCivs = params.getAll('civ'), rawRoutes = params.getAll('route'), rawAges = params.getAll('age'), rawPicks = params.getAll('pick');
  const rawModes = params.getAll('mode'), rawCats = params.getAll('funCategory');

  const ageSingle = parseNonBlankSingle(rawAges);
  const age: FormationAgeQuery = ageSingle.kind !== 'explicit' ? ageSingle
    : ageSingle.value === '2' || ageSingle.value === '3' || ageSingle.value === '4'
      ? { kind: 'explicit', age: Number(ageSingle.value) as 2 | 3 | 4 }
      : { kind: 'invalid', reason: 'unknown' };

  const modeSingle = parseNonBlankSingle(rawModes);
  const mode: FormationModeQuery = modeSingle.kind !== 'explicit' ? modeSingle
    : modeSingle.value === 'fun' ? { kind: 'fun' } : { kind: 'invalid', reason: 'unknown' };
  const { funCategory, funCategoryInvalid } = parseFunCategory(rawCats);

  // 步骤 2：硬判非法文明、时代、模式与重复项（零加载阵容包）
  const hasBatchOrQueue = BATCH_QUERY_KEYS.some((k) => params.has(k));
  const steadyKeySet: ReadonlySet<string> = new Set<string>(FORMATION_STEADY_QUERY_KEYS);
  if (rawCivs.length === 0) {
    if (rawRoutes.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-route', age, ...retiredCanon };
    if (rawPicks.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-pick', age, ...retiredCanon };
    if (hasBatchOrQueue) return { kind: 'invalid-civ', reason: 'missing-with-batch', age, ...retiredCanon };
    if (age.kind === 'invalid') return { kind: 'invalid-age', age, ...retiredCanon };
    if (mode.kind === 'invalid') return { kind: 'invalid-mode', mode, ...retiredCanon };
    if (mode.kind === 'fun') {
      // P2-1：非法的 funCategory 保留在 URL 中以稳定展示筛选恢复提示，直至用户主动选择有效筛选或清除。
      const nextSearch = funCategoryInvalid ? cleanedSearch : canonicalizeFunSearch(cleanedSearch, undefined, undefined, funCategory);
      return { kind: 'fun-collection', funCategory, funCategoryInvalid, needsCanonicalize: stripped || nextSearch !== cleanedSearch, canonicalSearch: nextSearch };
    }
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
  if (mode.kind === 'invalid') return { kind: 'invalid-mode', mode, ...retiredCanon };

  const routeParsed = parseNonBlankSingle(rawRoutes);
  const route: FormationsRouteQuery = routeParsed.kind === 'explicit' ? { kind: 'explicit', routeId: routeParsed.value } : routeParsed;
  const pickParsed = parseNonBlankSingle(rawPicks);
  const pick: FormationPickQuery = pickParsed.kind === 'explicit' ? { kind: 'explicit', raw: pickParsed.value } : pickParsed;

  // 若带 mode=fun 且有显式 route，暂不剥离常规参数，留待步骤 3 查实 route.style 后由步骤 4 单次 REPLACE 裁决。
  const deferConflictStrip = mode.kind === 'fun' && route.kind === 'explicit';
  const explicitNonImperial = !deferConflictStrip && age.kind === 'explicit' && age.age !== 4;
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
    canonicalSearch: canonicalBody ? `?${canonicalBody}` : '', mode, funCategory, funCategoryInvalid, route, age, pick,
    batch: parseBatchParams(steadyParams),
    queue: parseQueueParam(steadyParams),
    steady: parseFormationSteadyParams(steadyParams, {
      civ: matched.en,
      ...(options.resolveMaxSplit ? { maxSplit: options.resolveMaxSplit(matched.en) } : {}),
    }),
  };
}
