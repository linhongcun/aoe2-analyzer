/** `#/production` legacy 支路的阵容来源快照（fm=）白名单编解码；零 CORE / civ-formations / production 依赖。 */
import { civByEn } from '../data';
import { buildFormationsSearch } from './formationRoute';

export interface FormationBackfillReceipt {
  readonly v: 1;
  readonly receiptId?: string;
  readonly civ: string;
  readonly route: string;
  readonly pick?: string;
  readonly changes: readonly string[];
  readonly ignoredExternalSupplies: readonly string[];
  readonly extraUnits: readonly string[];
  readonly removedUnits: readonly string[];
  readonly missingPaidUnlocks: readonly string[];
  readonly carriedSupplies?: readonly string[];
}

export interface FormationProductionQueueRow { readonly unit: number; readonly building: number; readonly count: number }
export interface FormationProductionSiteRow { readonly unit: number; readonly building: number }
export interface FormationProductionOriginV1 {
  readonly v: 1;
  readonly civ: string;
  readonly route: string;
  readonly pick?: string;
  readonly age: 4;
  readonly unitIds: readonly number[];
  readonly heroIds?: readonly number[];
  readonly prevMode: 'pace' | 'split' | 'bldg';
  readonly prevPace?: '4.5' | '3' | '2';
  readonly prevSplit?: number;
  readonly prevQueue?: readonly FormationProductionQueueRow[];
  readonly prevSites?: readonly FormationProductionSiteRow[];
  readonly prevWalk?: number;
  readonly prevFarm?: number;
  readonly prevStech?: readonly number[] | 'default';
  readonly prevMaha?: boolean;
  readonly prevManualN?: number;
  readonly unlockIds?: readonly number[];
  readonly ctechIds?: readonly number[];
  readonly sentRows: readonly FormationProductionQueueRow[];
  readonly sentTechs: readonly number[];
  readonly sentWalk: number;
  readonly sentFarm: number;
  readonly sentMaha: boolean;
}

export type FormationProductionOriginDecode =
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid'; readonly reason: string }
  | { readonly kind: 'parsed'; readonly rawFm: string; readonly origin: FormationProductionOriginV1 };

export interface LegacyFmInspection {
  readonly isLegacyCandidate: boolean;
  readonly fmRawValues: readonly string[];
  readonly nonFmSearch: string;
}

const RESERVED_MODE_KEYS = new Set(['mode', 'v', 'unit', 'n', 'civs', 'asv', 'asSource', 'asPlan']);
const ALLOWED_KEYS = new Set([
  'v', 'civ', 'route', 'pick', 'age', 'unitIds', 'heroIds',
  'prevMode', 'prevPace', 'prevSplit', 'prevQueue', 'prevSites',
  'prevWalk', 'prevFarm', 'prevStech', 'prevMaha', 'prevManualN',
  'unlockIds', 'ctechIds', 'sentRows', 'sentTechs', 'sentWalk', 'sentFarm', 'sentMaha',
]);
const ROUTE_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const PICK_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;
const BUILDING_LIMIT = 100;

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isUniquePosIntArr = (v: unknown, maxLen: number): v is number[] =>
  Array.isArray(v) && v.length <= maxLen && v.every(isPosInt) && new Set(v).size === v.length;
const isFiniteDist = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10;

/** 扫描原始键名；任一坏编码或保留键命中即 fail-closed，交由既有非 legacy 解码原样处理。 */
export function inspectRawQueryForLegacyFm(search: string): LegacyFmInspection {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) return { isLegacyCandidate: true, fmRawValues: [], nonFmSearch: '' };
  const fmRawValues: string[] = [];
  const otherParts: string[] = [];
  for (const part of raw.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    const rawVal = eq >= 0 ? part.slice(eq + 1) : '';
    let decodedKey: string;
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
    } catch {
      return { isLegacyCandidate: false, fmRawValues: [], nonFmSearch: search };
    }
    if (RESERVED_MODE_KEYS.has(decodedKey) || decodedKey.startsWith('ac')) {
      return { isLegacyCandidate: false, fmRawValues: [], nonFmSearch: search };
    }
    if (decodedKey === 'fm') fmRawValues.push(rawVal);
    else otherParts.push(part);
  }
  return { isLegacyCandidate: true, fmRawValues, nonFmSearch: otherParts.join('&') };
}

export function stripProductionFmFromLegacySearch(search: string): string {
  const inspected = inspectRawQueryForLegacyFm(search);
  if (!inspected.isLegacyCandidate) return search;
  return inspected.nonFmSearch ? `?${inspected.nonFmSearch}` : '';
}

function exactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && actual.every((key) => keys.includes(key));
}

const isQueueRows = (v: unknown): v is FormationProductionQueueRow[] =>
  Array.isArray(v) && v.length >= 1 && v.length <= 12 &&
  v.every((row) => {
    if (!exactKeys(row, ['unit', 'building', 'count'])) return false;
    return isPosInt(row.unit) && isPosInt(row.building) &&
      typeof row.count === 'number' && Number.isSafeInteger(row.count) && row.count >= 0 && row.count <= BUILDING_LIMIT;
  }) && new Set(v.map((row) => row.unit)).size === v.length && v.some((row) => row.count > 0);

const isSiteRows = (v: unknown): v is FormationProductionSiteRow[] =>
  Array.isArray(v) && v.length >= 1 && v.length <= 12 &&
  v.every((row) => exactKeys(row, ['unit', 'building']) && isPosInt(row.unit) && isPosInt(row.building)) &&
  new Set(v.map((row) => row.unit)).size === v.length;

/** 第一层严格语法解析。rawFm 保持 URL 中的原始编码值，供逐字节透传。 */
export function decodeFormationProductionOrigin(search: string): FormationProductionOriginDecode {
  const { isLegacyCandidate, fmRawValues } = inspectRawQueryForLegacyFm(search);
  if (!isLegacyCandidate || fmRawValues.length === 0) return { kind: 'absent' };
  if (fmRawValues.length > 1) return { kind: 'invalid', reason: 'duplicate-fm' };
  const rawFm = fmRawValues[0]!;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawFm.replace(/\+/g, ' '));
  } catch {
    return { kind: 'invalid', reason: 'malformed-encoding' };
  }
  if (!decoded || decoded.length > 2048) return { kind: 'invalid', reason: 'length' };
  let raw: unknown;
  try {
    raw = JSON.parse(decoded);
  } catch {
    return { kind: 'invalid', reason: 'json' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'invalid', reason: 'not-object' };
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) if (!ALLOWED_KEYS.has(key)) return { kind: 'invalid', reason: `unknown-key:${key}` };
  if (obj.v !== 1 || obj.age !== 4) return { kind: 'invalid', reason: 'version-or-age' };
  if (typeof obj.civ !== 'string' || !civByEn(obj.civ) || civByEn(obj.civ)!.en !== obj.civ) return { kind: 'invalid', reason: 'civ' };
  if (typeof obj.route !== 'string' || !ROUTE_RE.test(obj.route)) return { kind: 'invalid', reason: 'route-format' };
  if (obj.pick !== undefined && (typeof obj.pick !== 'string' || !PICK_RE.test(obj.pick))) return { kind: 'invalid', reason: 'pick-format' };
  if (!isUniquePosIntArr(obj.unitIds, 12) || obj.unitIds.length === 0) return { kind: 'invalid', reason: 'unitIds' };
  if (obj.heroIds !== undefined && (!isUniquePosIntArr(obj.heroIds, 12) || obj.heroIds.some((id) => (obj.unitIds as number[]).includes(id)))) {
    return { kind: 'invalid', reason: 'heroIds' };
  }

  if (obj.prevMode !== 'pace' && obj.prevMode !== 'split' && obj.prevMode !== 'bldg') return { kind: 'invalid', reason: 'prevMode' };
  if (obj.prevMode === 'pace') {
    if (obj.prevPace !== undefined && obj.prevPace !== '4.5' && obj.prevPace !== '3' && obj.prevPace !== '2') return { kind: 'invalid', reason: 'prevPace' };
    if (obj.prevSplit !== undefined || obj.prevQueue !== undefined) return { kind: 'invalid', reason: 'pace-forbids-split-queue' };
    if (obj.prevSites !== undefined && !isSiteRows(obj.prevSites)) return { kind: 'invalid', reason: 'prevSites' };
  } else if (obj.prevMode === 'split') {
    if (typeof obj.prevSplit !== 'number' || !Number.isSafeInteger(obj.prevSplit) || obj.prevSplit < 20 || obj.prevSplit > 180) {
      return { kind: 'invalid', reason: 'split-requires-prevSplit' };
    }
    if (obj.prevPace !== undefined || obj.prevQueue !== undefined) return { kind: 'invalid', reason: 'split-forbids-pace-queue' };
    if (obj.prevSites !== undefined && !isSiteRows(obj.prevSites)) return { kind: 'invalid', reason: 'prevSites' };
  } else {
    if (!isQueueRows(obj.prevQueue)) return { kind: 'invalid', reason: 'bldg-requires-prevQueue' };
    if (obj.prevPace !== undefined || obj.prevSplit !== undefined || obj.prevSites !== undefined) return { kind: 'invalid', reason: 'bldg-forbids-pace-split-sites' };
  }

  if (obj.prevWalk !== undefined && !isFiniteDist(obj.prevWalk)) return { kind: 'invalid', reason: 'prevWalk' };
  if (obj.prevFarm !== undefined && !isFiniteDist(obj.prevFarm)) return { kind: 'invalid', reason: 'prevFarm' };
  if (obj.prevStech !== undefined && obj.prevStech !== 'default' && !isUniquePosIntArr(obj.prevStech, 40)) return { kind: 'invalid', reason: 'prevStech' };
  if (obj.prevMaha !== undefined && typeof obj.prevMaha !== 'boolean') return { kind: 'invalid', reason: 'prevMaha' };
  if (obj.prevManualN !== undefined && (!Number.isSafeInteger(obj.prevManualN) || (obj.prevManualN as number) < 1 || (obj.prevManualN as number) > 200)) {
    return { kind: 'invalid', reason: 'prevManualN' };
  }
  if (obj.unlockIds !== undefined && !isUniquePosIntArr(obj.unlockIds, 10)) return { kind: 'invalid', reason: 'unlockIds' };
  if (obj.ctechIds !== undefined && !isUniquePosIntArr(obj.ctechIds, 16)) return { kind: 'invalid', reason: 'ctechIds' };
  if (!isQueueRows(obj.sentRows) || !isUniquePosIntArr(obj.sentTechs, 40) || !isFiniteDist(obj.sentWalk) || !isFiniteDist(obj.sentFarm) || typeof obj.sentMaha !== 'boolean') {
    return { kind: 'invalid', reason: 'sent-snapshot' };
  }
  return { kind: 'parsed', rawFm, origin: obj as unknown as FormationProductionOriginV1 };
}

export function encodeFormationProductionOrigin(origin: FormationProductionOriginV1): string {
  return encodeURIComponent(JSON.stringify(origin));
}

/** 固定返回路径只由已核验快照字段构造，绝不接受任意 URL。 */
export function buildFormationProductionReturnOriginalHref(origin: FormationProductionOriginV1): string {
  const base = buildFormationsSearch({
    civ: origin.civ,
    age: 4,
    route: origin.route,
    ...(origin.pick ? { pick: origin.pick } : {}),
    ...(origin.prevManualN !== undefined ? { n: origin.prevManualN } : {}),
    ...(origin.unlockIds?.length ? { unlock: origin.unlockIds.join('.') } : {}),
    ...(origin.ctechIds?.length ? { ctech: origin.ctechIds.join('.') } : {}),
    ...(origin.prevMode === 'bldg' && origin.prevQueue
      ? { queue: origin.prevQueue.map((row) => `${row.unit}:${row.building}:${row.count}`).join(',') }
      : {}),
  });
  const query = new URLSearchParams(base.replace(/^\?/, ''));
  if (origin.prevMode === 'split') {
    query.set('sm', 'split');
    query.set('sv', String(origin.prevSplit));
  } else if (origin.prevMode === 'bldg') {
    query.set('sm', 'bldg');
  } else if (origin.prevPace && origin.prevPace !== '3') {
    query.set('pace', origin.prevPace);
  }
  if (origin.prevSites?.length) query.set('sites', origin.prevSites.map((row) => `${row.unit}:${row.building}`).join(','));
  if (origin.prevWalk !== undefined && origin.prevWalk !== 3) query.set('sw', String(origin.prevWalk));
  if (origin.prevFarm !== undefined && origin.prevFarm !== 1) query.set('sf', String(origin.prevFarm));
  if (origin.prevStech !== undefined && origin.prevStech !== 'default') query.set('stech', origin.prevStech.length ? origin.prevStech.join('.') : 'none');
  if (origin.civ === 'Bengalis' && origin.prevMaha === false) query.set('maha', '0');
  return `/formations?${query.toString()}`;
}
