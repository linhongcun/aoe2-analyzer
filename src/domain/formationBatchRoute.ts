/**
 * 阵容推荐同兵量与生产队列的 URL 编解码模块（8 个新增查询键）。
 * 严格零循环依赖、零 CORE 依赖，仅引用零依赖的 formationBatchAlloc.ts。
 */
import {
  FORMATION_BATCH_DEFAULT_SHIFT,
  FORMATION_BATCH_DEFAULT_TOTAL,
  FORMATION_BATCH_MAX_TOTAL,
  FORMATION_PRODUCTION_BUILDING_MAX,
  FORMATION_PRODUCTION_ROW_LIMIT,
  type FormationGoldTierId,
} from './formationBatchAlloc';

export const BATCH_QUERY_KEYS = ['n', 'k', 'tier', 'roster', 'lock', 'unlock', 'ctech', 'queue'] as const;
const BATCH_CORE_KEYS = ['n', 'k', 'tier', 'roster', 'lock', 'unlock', 'ctech'] as const;
const VALID_TIERS = new Set<string>(['high', 'base', 'low']);
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const NON_NEG_INT_RE = /^(?:0|[1-9]\d*)$/;
const POSITIVE_INT_LIST_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;

export interface FormationRosterPair {
  readonly uid: number;
  readonly qty: number;
}

export interface FormationQueueRowSpec {
  readonly unit: number;
  readonly building: number;
  readonly count: number;
}

export interface FormationBatchQueryValues {
  readonly total: number;
  readonly shift: number;
  readonly tier: FormationGoldTierId;
  readonly hasExplicitTotal: boolean;
  readonly hasExplicitShift: boolean;
  readonly hasExplicitTier: boolean;
  readonly roster?: readonly FormationRosterPair[];
  readonly locks?: readonly FormationRosterPair[];
  readonly unlockTechIds?: readonly number[];
  readonly costTechIds?: readonly number[];
}

export type FormationBatchQuery =
  | { readonly kind: 'valid'; readonly values: FormationBatchQueryValues }
  | { readonly kind: 'invalid'; readonly reason: string };

export type FormationQueueQuery =
  | { readonly kind: 'default' }
  | { readonly kind: 'explicit'; readonly rows: readonly FormationQueueRowSpec[] }
  | { readonly kind: 'invalid'; readonly reason: string };

export interface FormationBatchSearchParams {
  readonly n?: number | string;
  readonly k?: number | string;
  readonly tier?: FormationGoldTierId;
  readonly roster?: string;
  readonly lock?: string;
  readonly unlock?: string;
  readonly ctech?: string;
  readonly queue?: string;
}

function singleKey(
  params: URLSearchParams,
  key: string,
): { readonly present: false } | { readonly present: true; readonly duplicate: true } | { readonly present: true; readonly duplicate: false; readonly value: string } {
  const all = params.getAll(key);
  if (all.length === 0) return { present: false };
  if (all.length > 1) return { present: true, duplicate: true };
  return { present: true, duplicate: false, value: all[0]! };
}

function parseStrictPositiveInt(raw: string, max: number): number | null {
  if (!POSITIVE_INT_RE.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 1 && num <= max ? num : null;
}

function parseStrictNonNegInt(raw: string, max: number): number | null {
  if (!NON_NEG_INT_RE.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num >= 0 && num <= max ? num : null;
}

function parseDotIds(raw: string): { readonly ok: true; readonly ids: number[] } | { readonly ok: false } {
  if (!POSITIVE_INT_LIST_RE.test(raw)) return { ok: false };
  const ids = raw.split('.').map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return { ok: false };
  if (new Set(ids).size !== ids.length) return { ok: false };
  return { ok: true, ids };
}

function parseUidQtyPairs(raw: string, maxQty: number): { readonly ok: true; readonly pairs: FormationRosterPair[] } | { readonly ok: false } {
  if (!raw) return { ok: false };
  const items = raw.split(',');
  const seen = new Set<number>();
  const pairs: FormationRosterPair[] = [];
  for (const item of items) {
    const parts = item.split(':');
    if (parts.length !== 2) return { ok: false };
    const uid = parseStrictPositiveInt(parts[0]!, Number.MAX_SAFE_INTEGER);
    const qty = parseStrictPositiveInt(parts[1]!, maxQty);
    if (uid === null || qty === null || seen.has(uid)) return { ok: false };
    seen.add(uid);
    pairs.push({ uid, qty });
  }
  return pairs.length > 0 ? { ok: true, pairs } : { ok: false };
}

export function parseBatchParams(params: URLSearchParams): FormationBatchQuery {
  for (const key of BATCH_CORE_KEYS) {
    if (params.getAll(key).length > 1) {
      return { kind: 'invalid', reason: `链接参数 ${key} 重复。` };
    }
  }

  const nP = singleKey(params, 'n');
  const kP = singleKey(params, 'k');
  const tierP = singleKey(params, 'tier');
  const rosterP = singleKey(params, 'roster');
  const lockP = singleKey(params, 'lock');
  const unlockP = singleKey(params, 'unlock');
  const ctechP = singleKey(params, 'ctech');

  let total = FORMATION_BATCH_DEFAULT_TOTAL;
  let hasExplicitTotal = false;
  if (nP.present) {
    if (nP.duplicate) return { kind: 'invalid', reason: '总兵量参数重复。' };
    const parsed = parseStrictPositiveInt(nP.value, FORMATION_BATCH_MAX_TOTAL);
    if (parsed === null) return { kind: 'invalid', reason: '链接中的总兵量格式或范围无效。' };
    total = parsed;
    hasExplicitTotal = true;
  }

  let shift = FORMATION_BATCH_DEFAULT_SHIFT;
  let hasExplicitShift = false;
  if (kP.present) {
    if (kP.duplicate) return { kind: 'invalid', reason: '试换人数参数重复。' };
    const parsed = parseStrictPositiveInt(kP.value, FORMATION_BATCH_MAX_TOTAL - 1);
    if (parsed === null) return { kind: 'invalid', reason: '链接中的试换人数格式或范围无效。' };
    shift = parsed;
    hasExplicitShift = true;
  }

  let tier: FormationGoldTierId = 'base';
  let hasExplicitTier = false;
  if (tierP.present) {
    if (tierP.duplicate || !VALID_TIERS.has(tierP.value)) {
      return { kind: 'invalid', reason: '链接中的用金档位参数无效。' };
    }
    tier = tierP.value as FormationGoldTierId;
    hasExplicitTier = true;
  }

  let roster: FormationRosterPair[] | undefined;
  if (rosterP.present) {
    if (rosterP.duplicate) return { kind: 'invalid', reason: '配比参数重复。' };
    const parsed = parseUidQtyPairs(rosterP.value, FORMATION_BATCH_MAX_TOTAL);
    if (!parsed.ok) return { kind: 'invalid', reason: '链接中的兵种配比格式无效。' };
    const sum = parsed.pairs.reduce((acc, item) => acc + item.qty, 0);
    if (sum !== total) return { kind: 'invalid', reason: '链接中的兵种配比合计与总兵量不符。' };
    roster = parsed.pairs;
  }

  let locks: FormationRosterPair[] | undefined;
  if (lockP.present) {
    if (lockP.duplicate) return { kind: 'invalid', reason: '小队锁定参数重复。' };
    const parsed = parseUidQtyPairs(lockP.value, FORMATION_BATCH_MAX_TOTAL);
    if (!parsed.ok) return { kind: 'invalid', reason: '链接中的小队锁定参数格式无效。' };
    locks = parsed.pairs;
  }

  let unlockTechIds: number[] | undefined;
  if (unlockP.present) {
    if (unlockP.duplicate) return { kind: 'invalid', reason: '训练解锁参数重复。' };
    const parsed = parseDotIds(unlockP.value);
    if (!parsed.ok) return { kind: 'invalid', reason: '链接中的训练解锁参数格式无效。' };
    unlockTechIds = parsed.ids;
  }

  let costTechIds: number[] | undefined;
  if (ctechP.present) {
    if (ctechP.duplicate) return { kind: 'invalid', reason: '费用科技参数重复。' };
    const parsed = parseDotIds(ctechP.value);
    if (!parsed.ok) return { kind: 'invalid', reason: '链接中的费用科技参数格式无效。' };
    costTechIds = parsed.ids;
  }

  return {
    kind: 'valid',
    values: {
      total,
      shift,
      tier,
      hasExplicitTotal,
      hasExplicitShift,
      hasExplicitTier,
      ...(roster ? { roster } : {}),
      ...(locks ? { locks } : {}),
      ...(unlockTechIds ? { unlockTechIds } : {}),
      ...(costTechIds ? { costTechIds } : {}),
    },
  };
}

export function parseQueueParam(params: URLSearchParams): FormationQueueQuery {
  const all = params.getAll('queue');
  if (all.length === 0) return { kind: 'default' };
  if (all.length > 1) return { kind: 'invalid', reason: '生产建筑队列参数重复。' };
  const raw = all[0]!;
  if (!raw) return { kind: 'invalid', reason: '生产建筑队列参数为空。' };
  const items = raw.split(',');
  if (items.length > FORMATION_PRODUCTION_ROW_LIMIT) {
    return { kind: 'invalid', reason: `生产建筑队列超过 ${FORMATION_PRODUCTION_ROW_LIMIT} 行上限。` };
  }
  const seenUnits = new Set<number>();
  const rows: FormationQueueRowSpec[] = [];
  for (const item of items) {
    const parts = item.split(':');
    if (parts.length !== 3) return { kind: 'invalid', reason: '生产建筑队列参数格式无效。' };
    const unit = parseStrictPositiveInt(parts[0]!, Number.MAX_SAFE_INTEGER);
    const building = parseStrictPositiveInt(parts[1]!, Number.MAX_SAFE_INTEGER);
    const count = parseStrictNonNegInt(parts[2]!, FORMATION_PRODUCTION_BUILDING_MAX);
    if (unit === null || building === null || count === null || seenUnits.has(unit)) {
      return { kind: 'invalid', reason: '生产建筑队列包含无效建筑、座数或重复兵种。' };
    }
    seenUnits.add(unit);
    rows.push({ unit, building, count });
  }
  if (!rows.length || rows.every((row) => row.count === 0)) {
    return { kind: 'invalid', reason: '生产建筑队列全部暂停，至少需保留一行在产。' };
  }
  return { kind: 'explicit', rows };
}

export function formatRosterParam(pairs: readonly FormationRosterPair[]): string {
  return pairs.map((item) => `${item.uid}:${item.qty}`).join(',');
}

export function formatQueueParam(rows: readonly FormationQueueRowSpec[]): string {
  return rows.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',');
}

/** 构造与 encodeProduction 完全一致的持续生产目标路由，零 CORE 依赖。 */
export function buildProductionTargetHref(
  civ: string,
  age: number,
  techIds: readonly number[],
  rows: readonly FormationQueueRowSpec[],
): string {
  const params = new URLSearchParams({
    civ,
    age: String(age),
    walk: '3',
    farm: '1',
    techs: [...new Set(techIds)].sort((a, b) => a - b).join(','),
    rows: rows.map((r) => `${r.unit}:${r.building}:${r.count}`).join(','),
  });
  return `/production?${params.toString()}`;
}

export function appendBatchSearchParams(query: URLSearchParams, params: FormationBatchSearchParams): void {
  if (params.n !== undefined) query.set('n', String(params.n));
  if (params.k !== undefined) query.set('k', String(params.k));
  if (params.tier !== undefined) query.set('tier', params.tier);
  if (params.roster !== undefined) query.set('roster', params.roster);
  if (params.lock !== undefined) query.set('lock', params.lock);
  if (params.unlock !== undefined) query.set('unlock', params.unlock);
  if (params.ctech !== undefined) query.set('ctech', params.ctech);
  if (params.queue !== undefined) query.set('queue', params.queue);
}
