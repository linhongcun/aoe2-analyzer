/** `#/production` legacy 支路的阵容来源快照（fm=）白名单编解码；零 CORE / civ-formations / production 依赖。 */
import { civByEn } from '../data';
import {
  formatFrontlineParam,
  FRONTLINE_DEFENSE_BUILDING_ID_SET,
  hasDetinetsEligibleRow,
  isValidFrontlinePeriod,
  type FrontlineBuildingRow,
} from './frontlineRoute';
import { buildFormationsSearch } from './formationRoute';
import { appendOriginSupplySnapshotParams } from './formationProductionSupplyDiff';
import { SPLIT_NO_FACILITY_MIN } from './formationSplitBounds';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_RELIC_MAX,
  SUPPLY_TUNTIAN_MAX,
} from './productionSupplyTypes';
import type { GatherRes } from './realCost';

export interface FormationOriginSupplySnapshot {
  readonly relics?: string;
  readonly ath?: true;
  readonly feit?: string;
  readonly fc?: readonly GatherRes[];
  readonly msheep?: string;
  readonly mcow?: string;
  readonly tuntian?: true;
  readonly tunt?: string;
  readonly vin?: true;
  readonly pm?: true;
}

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
  readonly hasSupplyChanges?: boolean;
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
  readonly prevReseed?: boolean;
  readonly prevSupply?: FormationOriginSupplySnapshot;
  readonly sentSupply?: FormationOriginSupplySnapshot;
  /** 撒克逊已控城镇中心与城堡数（1..4，issue 2636）。 */
  readonly prevStc?: 1 | 2 | 3 | 4;
  readonly sentStc?: 1 | 2 | 3 | 4;
  /** 前线拍防御建筑计划（1..3 行，issue 2636）。 */
  readonly prevFb?: readonly FrontlineBuildingRow[];
  readonly sentFb?: readonly FrontlineBuildingRow[];
  /** 斯拉夫罗斯堡垒开关（issue 2636）。 */
  readonly prevFb455?: true;
  readonly sentFb455?: true;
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
  'prevReseed', 'prevSupply', 'sentSupply',
  'prevStc', 'sentStc', 'prevFb', 'sentFb', 'prevFb455', 'sentFb455',
  'unlockIds', 'ctechIds', 'sentRows', 'sentTechs', 'sentWalk', 'sentFarm', 'sentMaha',
]);
const ALLOWED_SUPPLY_KEYS = new Set(['relics', 'ath', 'feit', 'fc', 'msheep', 'mcow', 'tuntian', 'tunt', 'vin', 'pm']);
const ROUTE_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const PICK_RE = /^[1-9]\d*(?:\.[1-9]\d*)*$/;
const POSITIVE_CANONICAL_INT_RE = /^[1-9]\d*$/;
const BUILDING_LIMIT = 100;

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isUniquePosIntArr = (v: unknown, maxLen: number): v is number[] =>
  Array.isArray(v) && v.length <= maxLen && v.every(isPosInt) && new Set(v).size === v.length;
const isFiniteDist = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10;

function isCanonicalBoundedStr(v: unknown, max: number): v is string {
  if (typeof v !== 'string' || !POSITIVE_CANONICAL_INT_RE.test(v)) return false;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 1 && n <= max;
}

function isSupplySnapshot(v: unknown): v is FormationOriginSupplySnapshot {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  for (const key of keys) if (!ALLOWED_SUPPLY_KEYS.has(key)) return false;
  if (obj.relics !== undefined && !isCanonicalBoundedStr(obj.relics, SUPPLY_RELIC_MAX)) return false;
  if (obj.ath !== undefined && obj.ath !== true) return false;
  if (obj.feit !== undefined && !isCanonicalBoundedStr(obj.feit, SUPPLY_FEITORIA_MAX)) return false;
  if (obj.fc !== undefined) {
    if (!Array.isArray(obj.fc) || obj.fc.length === 0) return false;
    const seen = new Set<string>();
    for (const r of obj.fc) {
      if (typeof r !== 'string' || !(LEDGER_RESOURCE_ORDER as readonly string[]).includes(r) || seen.has(r)) return false;
      seen.add(r);
    }
  }
  if (obj.msheep !== undefined && !isCanonicalBoundedStr(obj.msheep, SUPPLY_LIVESTOCK_MAX)) return false;
  if (obj.mcow !== undefined && !isCanonicalBoundedStr(obj.mcow, SUPPLY_LIVESTOCK_MAX)) return false;
  if (obj.tuntian !== undefined && obj.tuntian !== true) return false;
  if (obj.tunt !== undefined) {
    if (obj.tuntian !== true || !isCanonicalBoundedStr(obj.tunt, SUPPLY_TUNTIAN_MAX)) return false;
  }
  if (obj.vin !== undefined && obj.vin !== true) return false;
  if (obj.pm !== undefined && obj.pm !== true) return false;
  return true;
}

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

const isStcVal = (v: unknown): v is 1 | 2 | 3 | 4 => v === 1 || v === 2 || v === 3 || v === 4;
const isFrontlineRows = (v: unknown): v is FrontlineBuildingRow[] =>
  Array.isArray(v) && v.length >= 1 && v.length <= 3 &&
  v.every((row) =>
    exactKeys(row, ['buildingId', 'periodMin']) &&
    isPosInt(row.buildingId) &&
    FRONTLINE_DEFENSE_BUILDING_ID_SET.has(row.buildingId) &&
    typeof row.periodMin === 'number' &&
    isValidFrontlinePeriod(row.periodMin),
  );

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
  if (obj.prevSupply !== undefined && !isSupplySnapshot(obj.prevSupply)) return { kind: 'invalid', reason: 'prevSupply' };
  const allowZeroPrevSplit =
    obj.civ === 'Portuguese' &&
    obj.prevSupply !== undefined &&
    (obj.prevSupply as FormationOriginSupplySnapshot).feit !== undefined;
  if (obj.prevMode === 'pace') {
    if (obj.prevPace !== undefined && obj.prevPace !== '4.5' && obj.prevPace !== '3' && obj.prevPace !== '2') return { kind: 'invalid', reason: 'prevPace' };
    if (obj.prevSplit !== undefined || obj.prevQueue !== undefined) return { kind: 'invalid', reason: 'pace-forbids-split-queue' };
    if (obj.prevSites !== undefined && !isSiteRows(obj.prevSites)) return { kind: 'invalid', reason: 'prevSites' };
  } else if (obj.prevMode === 'split') {
    // 第一层仅做语法上界（200）；文明动态上限由第二层 verifyFormationProductionOrigin 校验。
    const minPrevSplit = allowZeroPrevSplit ? 0 : SPLIT_NO_FACILITY_MIN;
    if (typeof obj.prevSplit !== 'number' || !Number.isSafeInteger(obj.prevSplit) || obj.prevSplit < minPrevSplit || obj.prevSplit > 200) {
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
  if (obj.prevReseed !== undefined && typeof obj.prevReseed !== 'boolean') return { kind: 'invalid', reason: 'prevReseed' };
  if (obj.sentSupply !== undefined && !isSupplySnapshot(obj.sentSupply)) return { kind: 'invalid', reason: 'sentSupply' };
  if (obj.prevStc !== undefined && !isStcVal(obj.prevStc)) return { kind: 'invalid', reason: 'prevStc' };
  if (obj.sentStc !== undefined && !isStcVal(obj.sentStc)) return { kind: 'invalid', reason: 'sentStc' };
  if ((obj.prevStc !== undefined) !== (obj.sentStc !== undefined)) return { kind: 'invalid', reason: 'stc-unpaired' };
  if (obj.civ !== 'Saxons' && obj.prevStc !== undefined) return { kind: 'invalid', reason: 'stc-non-saxons' };
  if (obj.prevFb !== undefined && !isFrontlineRows(obj.prevFb)) return { kind: 'invalid', reason: 'prevFb' };
  if (obj.sentFb !== undefined && !isFrontlineRows(obj.sentFb)) return { kind: 'invalid', reason: 'sentFb' };
  if ((obj.prevFb !== undefined) !== (obj.sentFb !== undefined)) return { kind: 'invalid', reason: 'fb-unpaired' };
  if (obj.prevFb455 !== undefined && obj.prevFb455 !== true) return { kind: 'invalid', reason: 'prevFb455' };
  if (obj.sentFb455 !== undefined && obj.sentFb455 !== true) return { kind: 'invalid', reason: 'sentFb455' };
  if ((obj.prevFb455 !== undefined) !== (obj.sentFb455 !== undefined)) return { kind: 'invalid', reason: 'fb455-unpaired' };
  if (obj.prevFb455 === true) {
    if (obj.civ !== 'Slavs' || !hasDetinetsEligibleRow(obj.prevFb as FrontlineBuildingRow[] | undefined) || !hasDetinetsEligibleRow(obj.sentFb as FrontlineBuildingRow[] | undefined)) {
      return { kind: 'invalid', reason: 'fb455-inapplicable' };
    }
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
  if (origin.prevReseed === true) query.set('reseed', '1');
  if (origin.civ === 'Saxons' && origin.prevStc) query.set('stc', String(origin.prevStc));
  if (origin.prevFb?.length) query.set('fb', formatFrontlineParam(origin.prevFb));
  if (origin.civ === 'Slavs' && origin.prevFb455 === true && origin.prevFb?.some((r) => r.buildingId === 79 || r.buildingId === 234 || r.buildingId === 82)) {
    query.set('fb455', '1');
  }
  appendOriginSupplySnapshotParams(query, origin.prevSupply);
  return `/formations?${query.toString()}`;
}
