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
import type { EnemyIntel, EnemyPartnerMode, EnemyThreatKind } from './formationEnemyCatalog';

export {
  BATCH_QUERY_KEYS,
  buildProductionTargetHref,
  formatQueueParam,
  formatUidQtyPairs,
  type FormationBatchQuery,
  type FormationBatchQueryValues,
  type FormationBatchSearchParams,
  type FormationQueueQuery,
  type FormationQueueRowSpec,
  type FormationRosterPair,
} from './formationBatchRoute';

const THREAT_KINDS = new Set<string>(['rush', 'archer', 'skirm', 'spear', 'infantry', 'siege']);
const PARTNER_MODES = new Set<string>(['unknown', 'none', 'known']);
const ENEMY_KEYS = ['kind', 'wing', 'eg', 'ec', 'ea', 'enemy', 'partner', 'seen'] as const;
const ACTION_KEYS = ['tight', 'act', 'field', 'hold', 'tech'] as const;
const POSITIVE_INT_LIST_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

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

export type FormationEnemyQuery =
  | { readonly kind: 'none' }
  | { readonly kind: 'valid'; readonly intel: Exclude<EnemyIntel, { readonly mode: 'none' }> }
  | { readonly kind: 'invalid'; readonly reason: string };

export interface FormationActionQueryValues {
  readonly tight: boolean;
  readonly act?: readonly number[];
  readonly field: boolean;
  readonly hold?: readonly number[];
  readonly tech?: readonly number[];
}

export type FormationActionQuery =
  | { readonly kind: 'valid'; readonly values: FormationActionQueryValues }
  | { readonly kind: 'invalid'; readonly reason: string };

export type FormationsQueryState =
  | { readonly kind: 'empty'; readonly age: FormationAgeQuery; readonly needsCanonicalize?: boolean; readonly canonicalSearch?: string }
  | {
      readonly kind: 'invalid-civ';
      readonly reason:
        | 'blank'
        | 'unknown'
        | 'missing-with-route'
        | 'missing-with-pick'
        | 'missing-with-enemy'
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
      readonly enemy: FormationEnemyQuery;
      readonly action: FormationActionQuery;
      readonly batch: FormationBatchQuery;
      readonly queue: FormationQueueQuery;
    };

export interface FormationsSearchParams extends FormationBatchSearchParams {
  readonly civ?: string;
  readonly route?: string;
  readonly age?: number | string;
  readonly pick?: string;
  readonly kind?: EnemyThreatKind;
  readonly wing?: EnemyThreatKind;
  readonly eg?: '1' | boolean;
  readonly ec?: string;
  readonly ea?: 2 | 3 | 4 | string;
  readonly enemy?: string;
  readonly partner?: EnemyPartnerMode;
  readonly seen?: '1' | boolean;
  readonly tight?: '1' | boolean;
  readonly act?: string;
  readonly field?: '1' | boolean;
  readonly hold?: string;
  readonly tech?: string;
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

export function parseDotIdList(raw: string): { readonly ok: true; readonly ids: number[] } | { readonly ok: false; readonly reason: 'blank' | 'malformed' | 'duplicate' } {
  if (raw.trim() === '') return { ok: false, reason: 'blank' };
  if (!POSITIVE_INT_LIST_RE.test(raw)) return { ok: false, reason: 'malformed' };
  const ids = raw.split('.').map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return { ok: false, reason: 'malformed' };
  if (new Set(ids).size !== ids.length) return { ok: false, reason: 'duplicate' };
  return { ok: true, ids };
}

export function buildFormationsSearch(params: FormationsSearchParams): string {
  const query = new URLSearchParams();
  if (params.civ !== undefined) query.set('civ', params.civ);
  if (params.age !== undefined) query.set('age', String(params.age));
  if (params.route !== undefined) query.set('route', params.route);
  if (params.pick !== undefined) query.set('pick', params.pick);
  if (params.kind !== undefined) query.set('kind', params.kind);
  if (params.wing !== undefined) query.set('wing', params.wing);
  if (params.eg === '1' || params.eg === true) query.set('eg', '1');
  if (params.ec !== undefined) query.set('ec', params.ec);
  if (params.ea !== undefined) query.set('ea', String(params.ea));
  if (params.enemy !== undefined) query.set('enemy', params.enemy);
  if (params.partner !== undefined) query.set('partner', params.partner);
  if (params.seen === '1' || params.seen === true) query.set('seen', '1');
  if (params.tight === '1' || params.tight === true) query.set('tight', '1');
  if (params.act !== undefined) query.set('act', params.act);
  if (params.field === '1' || params.field === true) query.set('field', '1');
  if (params.hold !== undefined) query.set('hold', params.hold);
  if (params.tech !== undefined) query.set('tech', params.tech);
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

function singleParam(params: URLSearchParams, key: string): { readonly present: false } | { readonly present: true; readonly duplicate: true } | { readonly present: true; readonly duplicate: false; readonly value: string } {
  const all = params.getAll(key);
  if (all.length === 0) return { present: false };
  if (all.length > 1) return { present: true, duplicate: true };
  return { present: true, duplicate: false, value: all[0]! };
}

function parseEnemyParams(
  params: URLSearchParams,
  civCatalog: readonly { en: string }[],
): { readonly query: FormationEnemyQuery; readonly canonicalEc?: string } {
  for (const key of ENEMY_KEYS) {
    if (params.getAll(key).length > 1) return { query: { kind: 'invalid', reason: `敌情参数 ${key} 重复。` } };
  }
  const kindP = singleParam(params, 'kind');
  const wingP = singleParam(params, 'wing');
  const egP = singleParam(params, 'eg');
  const ecP = singleParam(params, 'ec');
  const eaP = singleParam(params, 'ea');
  const enemyP = singleParam(params, 'enemy');
  const partnerP = singleParam(params, 'partner');
  const seenP = singleParam(params, 'seen');

  const hasKindSide = kindP.present || wingP.present || egP.present;
  const hasSpecificSide = ecP.present || eaP.present || enemyP.present || partnerP.present || seenP.present;

  if (!hasKindSide && !hasSpecificSide) return { query: { kind: 'none' } };
  if (hasKindSide && hasSpecificSide) return { query: { kind: 'invalid', reason: '大类敌情与具体兵种敌情不能同时填写。' } };

  if (hasKindSide) {
    if (!kindP.present || kindP.duplicate || !THREAT_KINDS.has(kindP.value)) {
      return { query: { kind: 'invalid', reason: '无法识别敌方压力类别。' } };
    }
    const kind = kindP.value as EnemyThreatKind;
    let wing: EnemyThreatKind | undefined;
    if (wingP.present) {
      if (wingP.duplicate || !THREAT_KINDS.has(wingP.value)) return { query: { kind: 'invalid', reason: '无法识别敌方搭档类别。' } };
      if (wingP.value === kind) return { query: { kind: 'invalid', reason: '敌方搭档类别不能与主要类别相同。' } };
      wing = wingP.value as EnemyThreatKind;
    }
    let exampleActive = false;
    if (egP.present) {
      if (egP.duplicate || egP.value !== '1') return { query: { kind: 'invalid', reason: '示例开关参数无效。' } };
      if (wing !== undefined) return { query: { kind: 'invalid', reason: '同时选择两个大类时不能启用单项示例。' } };
      exampleActive = true;
    }
    return { query: { kind: 'valid', intel: { mode: 'kind', kind, ...(wing ? { wing } : {}), exampleActive } } };
  }

  if (!ecP.present || ecP.duplicate || !eaP.present || eaP.duplicate || !enemyP.present || enemyP.duplicate || !partnerP.present || partnerP.duplicate) {
    return { query: { kind: 'invalid', reason: '具体敌情缺少必填的文明、时代、主力或搭档状态。' } };
  }
  const matchedEc = catalogCivByRouteEn(civCatalog, ecP.value);
  if (!matchedEc) return { query: { kind: 'invalid', reason: '无法识别敌方文明。' } };
  if (eaP.value !== '2' && eaP.value !== '3' && eaP.value !== '4') return { query: { kind: 'invalid', reason: '敌方时代无效，应为封建、城堡或帝王。' } };
  const ea = Number(eaP.value) as 2 | 3 | 4;
  if (!PARTNER_MODES.has(partnerP.value)) return { query: { kind: 'invalid', reason: '敌方搭档状态无效。' } };
  const partnerMode = partnerP.value as EnemyPartnerMode;
  const parsedEnemy = parseDotIdList(enemyP.value);
  if (!parsedEnemy.ok) {
    return {
      query: {
        kind: 'invalid',
        reason: parsedEnemy.reason === 'duplicate' ? '敌方主力与搭档不能是同一个单位。' : '敌方单位参数格式无效。',
      },
    };
  }
  if (partnerMode === 'known' && parsedEnemy.ids.length !== 2) {
    return { query: { kind: 'invalid', reason: '已知搭档时必须提供主力与搭档两个不同单位。' } };
  }
  if (partnerMode !== 'known' && parsedEnemy.ids.length !== 1) {
    return { query: { kind: 'invalid', reason: '未确认搭档或只有主力时只能提供单个主力单位。' } };
  }
  let testSeenOnly = false;
  if (seenP.present) {
    if (seenP.duplicate || seenP.value !== '1') return { query: { kind: 'invalid', reason: '只测所见参数无效。' } };
    if (partnerMode !== 'unknown') return { query: { kind: 'invalid', reason: '仅在搭档未知时允许启用「只测所见主力」。' } };
    testSeenOnly = true;
  }
  return {
    canonicalEc: ecP.value !== matchedEc.en ? matchedEc.en : undefined,
    query: {
      kind: 'valid',
      intel: {
        mode: 'specific',
        civ: matchedEc.en,
        age: ea,
        mainUnitId: parsedEnemy.ids[0]!,
        partnerMode,
        ...(parsedEnemy.ids[1] !== undefined ? { partnerUnitId: parsedEnemy.ids[1] } : {}),
        testSeenOnly,
      },
    },
  };
}

function parseActionParams(params: URLSearchParams, enemyQuery: FormationEnemyQuery): FormationActionQuery {
  for (const key of ACTION_KEYS) {
    if (params.getAll(key).length > 1) return { kind: 'invalid', reason: `调整参数 ${key} 重复。` };
  }
  const tightP = singleParam(params, 'tight');
  const actP = singleParam(params, 'act');
  const fieldP = singleParam(params, 'field');
  const holdP = singleParam(params, 'hold');
  const techP = singleParam(params, 'tech');

  let tight = false;
  if (tightP.present) {
    if (tightP.duplicate || tightP.value !== '1') return { kind: 'invalid', reason: '金紧退守参数无效。' };
    tight = true;
  }
  let act: number[] | undefined;
  if (actP.present) {
    if (actP.duplicate) return { kind: 'invalid', reason: '已采用组合参数重复。' };
    const parsed = parseDotIdList(actP.value);
    if (!parsed.ok) return { kind: 'invalid', reason: '已采用组合参数格式无效。' };
    act = parsed.ids;
  }
  if (tight && act !== undefined) return { kind: 'invalid', reason: '「金紧或来不及」与「选用调整」不能同时生效。' };

  let field = false;
  if (fieldP.present) {
    if (fieldP.duplicate || fieldP.value !== '1') return { kind: 'invalid', reason: '停补拆防开关参数无效。' };
    field = true;
  }

  let hold: number[] | undefined;
  if (holdP.present) {
    if (holdP.duplicate) return { kind: 'invalid', reason: '保留组合参数重复。' };
    const parsed = parseDotIdList(holdP.value);
    if (!parsed.ok) return { kind: 'invalid', reason: '保留组合参数格式无效。' };
    hold = parsed.ids;
  }

  let tech: number[] | undefined;
  if (techP.present) {
    if (techP.duplicate) return { kind: 'invalid', reason: '声明研究参数重复。' };
    const parsed = parseDotIdList(techP.value);
    if (!parsed.ok) return { kind: 'invalid', reason: '声明研究参数格式无效。' };
    tech = parsed.ids;
  }

  if (enemyQuery.kind === 'none' && (tight || act !== undefined || field)) {
    return { kind: 'invalid', reason: '未填写敌情时不能携带对敌调整参数。' };
  }

  return {
    kind: 'valid',
    values: {
      tight,
      ...(act ? { act } : {}),
      field,
      ...(hold ? { hold } : {}),
      ...(tech ? { tech } : {}),
    },
  };
}

export function stripLegacyFormationBatchKeys(search: string): { readonly search: string; readonly stripped: boolean } {
  const params = new URLSearchParams(search);
  let stripped = false;
  for (const key of ['k', 'tier', 'roster']) {
    if (params.has(key)) {
      params.delete(key);
      stripped = true;
    }
  }
  if (!stripped) return { search, stripped: false };
  const encoded = params.toString();
  return { search: encoded ? `?${encoded}` : '', stripped: true };
}

export function parseFormationsQuery(search: string, civCatalog: readonly { en: string }[]): FormationsQueryState {
  const legacy = stripLegacyFormationBatchKeys(search);
  const legacyCanon = legacy.stripped ? { needsCanonicalize: true, canonicalSearch: legacy.search } : {};
  const params = new URLSearchParams(legacy.search);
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

  const hasEnemyOrAction = [...ENEMY_KEYS, ...ACTION_KEYS].some((key) => params.has(key));
  const hasBatchOrQueue = BATCH_QUERY_KEYS.some((key) => params.has(key));
  if (rawCivs.length === 0) {
    if (rawRoutes.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-route', age, ...legacyCanon };
    if (rawPicks.length > 0) return { kind: 'invalid-civ', reason: 'missing-with-pick', age, ...legacyCanon };
    if (hasEnemyOrAction) return { kind: 'invalid-civ', reason: 'missing-with-enemy', age, ...legacyCanon };
    if (hasBatchOrQueue) return { kind: 'invalid-civ', reason: 'missing-with-batch', age, ...legacyCanon };
    if (age.kind === 'invalid') return { kind: 'invalid-age', age, ...legacyCanon };
    return { kind: 'empty', age, ...legacyCanon };
  }
  if (rawCivs.length > 1) {
    return { kind: 'invalid-civ', reason: 'duplicate', rawCiv: rawCivs[0], age, ...legacyCanon };
  }
  const rawCiv = rawCivs[0]!;
  if (rawCiv.trim() === '') {
    return { kind: 'invalid-civ', reason: 'blank', rawCiv, age, ...legacyCanon };
  }
  const matched = catalogCivByRouteEn(civCatalog, rawCiv);
  if (!matched) {
    return { kind: 'invalid-civ', reason: 'unknown', rawCiv, age, ...legacyCanon };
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

  const { query: enemy, canonicalEc } = parseEnemyParams(params, civCatalog);
  const action = parseActionParams(params, enemy);
  const batch = parseBatchParams(params);
  const queue = parseQueueParam(params);

  const needsCanonicalize = legacy.stripped || rawCiv !== matched.en || canonicalEc !== undefined;
  const canonical = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (key === 'civ') canonical.append(key, matched.en);
    else if (key === 'ec' && canonicalEc !== undefined) canonical.append(key, canonicalEc);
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
    enemy,
    action,
    batch,
    queue,
  };
}
