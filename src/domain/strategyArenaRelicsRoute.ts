/**
 * 竞技场圣物专题零 relicIncome 依赖的路由状态、圣物池与无损编解码（issue 2644）。
 * 供 StrategyPage 壳层静态导入，确保拍堡专题零静态依赖 relicIncome。
 */
import { civByEn } from '../data';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from './mapModelTypes';
import type { StrategyInvalidField } from './strategyRoute';

export type RelicMetricMode = 'straight' | 'walk';
export type RelicDistSlot = 'nearest' | 'median' | 'farthest';
export type RelicGiftOwner = 'self' | 'opp';
export type RelicCarrierUnitId = 125 | 775 | 1811;
export type RelicAtheismOption = 'none' | 'one' | 'unknown' | 'changing';

export interface RelicEscortSpec { readonly unitId: number; readonly qty: number; }
export interface ArenaRelicsState {
  readonly metric: RelicMetricMode; readonly dist: RelicDistSlot; readonly tier: DistanceTier;
  readonly own: number; readonly minutes: number;
  readonly ca: 1 | 2; readonly cb: 1 | 2;
  readonly cua: RelicCarrierUnitId; readonly cub: RelicCarrierUnitId;
  readonly ta: readonly number[]; readonly tb: readonly number[];
  readonly ea: RelicEscortSpec | null; readonly eb: RelicEscortSpec | null;
  readonly gift: RelicGiftOwner | null;
  readonly gtra: boolean; readonly gtrb: boolean;
  readonly atha: RelicAtheismOption; readonly athb: RelicAtheismOption;
}

export const RELIC_OWN_QUERY_KEYS = [
  'metric', 'dist', 'tier', 'own', 'min', 'ca', 'cb', 'cua', 'cub',
  'ta', 'tb', 'ea', 'eb', 'gift', 'gtra', 'gtrb', 'gtr', 'atha', 'athb', 'ath',
] as const;
const RELIC_OWN_KEY_SET: ReadonlySet<string> = new Set(RELIC_OWN_QUERY_KEYS);
const DEFAULT_MINUTES = 30;
const VALID_ATHEISM: ReadonlySet<string> = new Set(['none', 'one', 'unknown', 'changing']);

export function defaultCarrierForCiv(civ: string): RelicCarrierUnitId {
  if (civ === 'Spanish') return 775;
  if (civ === 'Armenians') return 1811;
  return 125;
}
export function availableCarriersForCiv(civ: string): readonly RelicCarrierUnitId[] {
  if (civ === 'Spanish') return [775, 125];
  if (civ === 'Armenians') return [1811, 125];
  return [125];
}
export function basePoolForSize(size: MapMatchSize, model: MapPhysicalModel | null): number {
  if (model) return model.zones.center.relicCount;
  return size === '1v1' ? 5 : size === '2v2' ? 7 : size === '3v3' ? 8 : 9;
}
export function defaultOwnCount(size: MapMatchSize, pool: number): number {
  return size === '1v1' ? Math.min(3, pool) : Math.ceil(pool / 2);
}
export function createDefaultArenaRelicsState(size: MapMatchSize, model: MapPhysicalModel | null, civ: string, opp: string): ArenaRelicsState {
  const pool = basePoolForSize(size, model);
  return {
    metric: size === '1v1' ? 'straight' : 'walk', dist: 'nearest', tier: 'typical',
    own: defaultOwnCount(size, pool), minutes: DEFAULT_MINUTES, ca: 1, cb: 1,
    cua: defaultCarrierForCiv(civ), cub: defaultCarrierForCiv(opp),
    ta: [], tb: [], ea: null, eb: null, gift: null,
    gtra: false, gtrb: false, atha: 'none', athb: 'none',
  };
}

const parsePosInt = (raw: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};
const parseCsvIds = (raw: string): number[] | null => {
  if (raw === 'none') return [];
  const out: number[] = [];
  for (const p of raw.split(',')) {
    const id = parsePosInt(p, 1, 100_000);
    if (id === null) return null;
    out.push(id);
  }
  return [...new Set(out)].sort((a, b) => a - b);
};
const parseEscort = (raw: string): RelicEscortSpec | null => {
  const m = /^(\d+):(\d+)$/.exec(raw);
  if (!m) return null;
  const unitId = parsePosInt(m[1]!, 1, 100_000);
  const qty = parsePosInt(m[2]!, 1, 200);
  return unitId !== null && qty !== null ? { unitId, qty } : null;
};

export function parseArenaRelicsQuery(
  sp: URLSearchParams, size: MapMatchSize, model: MapPhysicalModel | null, civ: string, opp: string,
): { state: ArenaRelicsState; invalidFields: StrategyInvalidField[]; droppedNotices: string[] } {
  const def = createDefaultArenaRelicsState(size, model, civ, opp);
  const pool = basePoolForSize(size, model);
  const invalid: StrategyInvalidField[] = [];
  const dropped: string[] = [];
  const readOne = (k: string, label: string): string | null => {
    const vals = sp.getAll(k);
    if (vals.length === 0) return null;
    if (vals.length > 1) { invalid.push({ param: k, label, reason: `参数 ${k} 重复。` }); return null; }
    const v = vals[0] ?? '';
    if (!v.trim()) { invalid.push({ param: k, label, reason: `参数 ${k} 不能为空。` }); return null; }
    return v;
  };
  for (const k of new Set(sp.keys())) {
    if (['map', 'topic', 'size', 'civ', 'opp', 'age'].includes(k)) continue;
    if (!RELIC_OWN_KEY_SET.has(k)) invalid.push({ param: k, label: k, reason: `圣物专题不支持参数 ${k}。` });
  }
  let metric = def.metric;
  const rawMetric = readOne('metric', '距离口径');
  if (rawMetric !== null) {
    if (rawMetric === 'straight' || rawMetric === 'walk') {
      if (size !== '1v1' && rawMetric === 'straight') { metric = 'walk'; dropped.push('团战仅提供可通行距离口径，已切换为可通行距离。'); }
      else metric = rawMetric;
    } else invalid.push({ param: 'metric', label: '距离口径', reason: `无效距离口径 ${rawMetric}。` });
  }
  let dist = def.dist;
  const rawDist = readOne('dist', '圣物远近');
  if (rawDist !== null) {
    if (rawDist === 'nearest' || rawDist === 'median' || rawDist === 'farthest') dist = rawDist;
    else invalid.push({ param: 'dist', label: '圣物远近', reason: `无效圣物档位 ${rawDist}。` });
  }
  let tier = def.tier;
  const rawTier = readOne('tier', '距离分位');
  if (rawTier !== null) {
    if (rawTier === 'min' || rawTier === 'typical' || rawTier === 'max') tier = rawTier;
    else invalid.push({ param: 'tier', label: '距离分位', reason: `无效分位 ${rawTier}。` });
  }
  let own = def.own;
  const rawOwn = readOne('own', '墙外分配');
  if (rawOwn !== null) {
    const n = parsePosInt(rawOwn, 0, pool);
    if (n !== null) own = n;
    else invalid.push({ param: 'own', fieldId: 'relic-own', label: '墙外分配', reason: `请输入 0–${pool} 件的整数。` });
  }
  let minutes = def.minutes;
  const rawMin = readOne('min', '持有时间');
  if (rawMin !== null) {
    const ok = /^\d+(?:\.\d+)?$/.test(rawMin) && Number.isFinite(Number(rawMin)) && Number(rawMin) >= 0 && Number(rawMin) <= 1_000_000;
    if (ok) minutes = Number(rawMin);
    else invalid.push({ param: 'min', fieldId: 'relic-minutes', label: '持有时间', reason: '请输入 0–1,000,000 分钟。' });
  }
  let ca = def.ca, cb = def.cb;
  const rawCa = readOne('ca', '己方出发人数');
  if (rawCa !== null) { if (rawCa === '1' || rawCa === '2') ca = Number(rawCa) as 1 | 2; else invalid.push({ param: 'ca', label: '己方出发人数', reason: '出发人数须为 1 或 2。' }); }
  const rawCb = readOne('cb', '对手出发人数');
  if (rawCb !== null) { if (rawCb === '1' || rawCb === '2') cb = Number(rawCb) as 1 | 2; else invalid.push({ param: 'cb', label: '对手出发人数', reason: '对手出发人数须为 1 或 2。' }); }
  const parseCarrier = (k: 'cua' | 'cub', who: string, ownerCiv: string, fallback: RelicCarrierUnitId): RelicCarrierUnitId => {
    const v = readOne(k, who);
    if (v === null) return fallback;
    const id = parsePosInt(v, 1, 9999);
    if (id !== 125 && id !== 775 && id !== 1811) { invalid.push({ param: k, label: who, reason: `无效载体 ${v}。` }); return fallback; }
    if (!availableCarriersForCiv(ownerCiv).includes(id)) { invalid.push({ param: k, label: who, reason: `${civByEn(ownerCiv)?.zh ?? ownerCiv}不可训练该载体。` }); return fallback; }
    return id;
  };
  const cua = parseCarrier('cua', '己方载体', civ, def.cua);
  const cub = parseCarrier('cub', '对手载体', opp, def.cub);
  const parseTech = (k: 'ta' | 'tb', label: string): number[] => {
    const v = readOne(k, label);
    if (v === null) return [];
    const parsed = parseCsvIds(v);
    if (parsed === null) { invalid.push({ param: k, label, reason: `科技列表格式无效：${v}。` }); return []; }
    return parsed;
  };
  const ta = parseTech('ta', '己方科技');
  const tb = parseTech('tb', '对手科技');
  const parseEsc = (k: 'ea' | 'eb', label: string): RelicEscortSpec | null => {
    const v = readOne(k, label);
    if (v === null) return null;
    const parsed = parseEscort(v);
    if (!parsed) { invalid.push({ param: k, label, reason: `护送参数格式无效：${v}。` }); return null; }
    return parsed;
  };
  const ea = parseEsc('ea', '己方护送');
  const eb = parseEsc('eb', '对手护送');
  let gift: RelicGiftOwner | null = null;
  const rawGift = readOne('gift', '赠送圣物归属');
  if (rawGift !== null) {
    if (rawGift === 'self' || rawGift === 'opp') gift = rawGift;
    else invalid.push({ param: 'gift', label: '赠送圣物归属', reason: '赠送归属须为 self 或 opp。' });
  }
  const hasGtr = sp.has('gtr');
  if (hasGtr && (sp.has('gtra') || sp.has('gtrb'))) invalid.push({ param: 'gtr', label: '大干道', reason: 'gtr 与 gtra/gtrb 不可同时传入。' });
  const parseBool = (k: string, label: string): boolean | null => {
    const v = readOne(k, label);
    if (v === null) return null;
    if (v === '0' || v === '1') return v === '1';
    invalid.push({ param: k, label, reason: `${label}须为 0 或 1。` });
    return null;
  };
  let gtra = parseBool('gtra', '己方大干道') ?? false;
  let gtrb = parseBool('gtrb', '对手大干道') ?? false;
  if (hasGtr && !sp.has('gtra') && !sp.has('gtrb')) {
    const gVal = parseBool('gtr', '大干道') ?? false;
    if (civ === 'Hindustanis' && opp !== 'Hindustanis') gtra = gVal;
    else if (opp === 'Hindustanis' && civ !== 'Hindustanis') gtrb = gVal;
    else if (gVal) invalid.push({ param: 'gtr', label: '大干道', reason: '镜像或非印度斯坦对局请显式使用 gtra/gtrb。' });
  }
  if (gtra && civ !== 'Hindustanis') invalid.push({ param: 'gtra', label: '己方大干道', reason: '仅印度斯坦可使用大干道。' });
  if (gtrb && opp !== 'Hindustanis') invalid.push({ param: 'gtrb', label: '对手大干道', reason: '仅印度斯坦可使用大干道。' });
  const hasAth = sp.has('ath');
  if (hasAth && (sp.has('atha') || sp.has('athb'))) invalid.push({ param: 'ath', label: '无神论', reason: 'ath 与 atha/athb 不可同时传入。' });
  const parseAth = (k: string, label: string): RelicAtheismOption => {
    const v = readOne(k, label);
    if (v === null) return 'none';
    if (VALID_ATHEISM.has(v)) return v as RelicAtheismOption;
    invalid.push({ param: k, label, reason: `无效无神论状态 ${v}。` });
    return 'none';
  };
  let atha = parseAth('atha', '己方所受无神论');
  const athb = parseAth('athb', '对手所受无神论');
  if (hasAth && !sp.has('atha') && !sp.has('athb')) {
    const v = parseAth('ath', '无神论');
    if (opp === 'Huns' && civ !== 'Huns') atha = v;
    else if (v !== 'none') invalid.push({ param: 'ath', label: '无神论', reason: '镜像或非匈奴对局请显式使用 atha/athb。' });
  }
  return { state: { metric, dist, tier, own, minutes, ca, cb, cua, cub, ta, tb, ea, eb, gift, gtra, gtrb, atha, athb }, invalidFields: invalid, droppedNotices: dropped };
}

export function encodeArenaRelicsQuery(state: ArenaRelicsState, size: MapMatchSize, model: MapPhysicalModel | null, civ: string, opp: string): Record<string, string | undefined> {
  const def = createDefaultArenaRelicsState(size, model, civ, opp);
  const sortCsv = (ids: readonly number[]) => (ids.length ? [...new Set(ids)].sort((a, b) => a - b).join(',') : undefined);
  return {
    metric: state.metric !== def.metric ? state.metric : undefined,
    dist: state.dist !== def.dist ? state.dist : undefined,
    tier: state.tier !== def.tier ? state.tier : undefined,
    own: state.own !== def.own ? String(state.own) : undefined,
    min: state.minutes !== def.minutes ? String(state.minutes) : undefined,
    ca: state.ca !== def.ca ? String(state.ca) : undefined,
    cb: state.cb !== def.cb ? String(state.cb) : undefined,
    cua: state.cua !== def.cua ? String(state.cua) : undefined,
    cub: state.cub !== def.cub ? String(state.cub) : undefined,
    ta: sortCsv(state.ta),
    tb: sortCsv(state.tb),
    ea: state.ea ? `${state.ea.unitId}:${state.ea.qty}` : undefined,
    eb: state.eb ? `${state.eb.unitId}:${state.eb.qty}` : undefined,
    gift: civ === 'Armenians' && opp === 'Armenians' && state.gift ? state.gift : undefined,
    gtra: state.gtra ? '1' : undefined,
    gtrb: state.gtrb ? '1' : undefined,
    atha: state.atha !== 'none' ? state.atha : undefined,
    athb: state.athb !== 'none' ? state.athb : undefined,
  };
}
