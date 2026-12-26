import { isPlainRecord, STRICT_POS_INT_RE } from '../shared/utils/queryCodec';
import { isLegacyMixedRule, MIXED_RULE } from './mixedFight';

const MIXED_DEFAULT_SEED = 188329;
const MIXED_SEED_MAX = 0x7fffffff;
/** 与 SIM2D_MAX_BUILDINGS_PER_SIDE / SIM2D_DEFENSE_BUILDING_IDS 同值（零静态 sim2d 依赖，单测强断言对齐）。 */
export const MIXED_MAX_BUILDINGS_PER_SIDE = 3;
export const MIXED_MAX_GARRISON_GROUPS = 4;
const MIXED_MAX_GARRISON_QTY = 25;
const MIXED_DEFENSE_BUILDING_ID_SET = new Set(['79', '234', '235', '82', '109', '236', '1665', '1251', '1806']);

export type MixedBuildingPlacement = 'front' | 'middle' | 'rear';
export type MixedGarrisonEntry = 'enter' | 'created' | 'deposit';

export interface MixedBuildingGarrisonInput {
  uid: string;
  qty: string;
  /** 省略时由领域层按候选首选方式解析（圣物 285 固定 deposit，其余优先 enter，其次 created）。 */
  entry?: MixedGarrisonEntry;
}

export interface MixedBuildingInput {
  bid: string;
  pos: MixedBuildingPlacement;
  /** 仅非空时输出；最多 4 组。 */
  garrison?: MixedBuildingGarrisonInput[];
}

export interface MixedRamGarrisonInput { uid: string; qty: string; }
export interface MixedRowInput { uid: string; qty: string; garrison?: MixedRamGarrisonInput; }
export interface MixedSideInput {
  civ: string;
  age: string;
  techs: string[];
  rows: MixedRowInput[];
  /** 零建筑态严格省略该属性（既不输出 buildings: []，也不挂 buildings: undefined）。 */
  buildings?: MixedBuildingInput[];
  kite?: boolean;
  relics?: string;
}
export interface MixedDuelInput {
  rule: string;
  data: string;
  a: MixedSideInput;
  b: MixedSideInput;
  seed?: number;
  friendlyFire?: false;
  elevation?: 'a' | 'b';
  terrain?: 'chokepoint';
  staggered?: 'a' | 'b' | 'ab';
}

function isPlacement(v: unknown): v is MixedBuildingPlacement {
  return v === 'front' || v === 'middle' || v === 'rear';
}

function isGarrisonEntry(v: unknown): v is MixedGarrisonEntry {
  return v === 'enter' || v === 'created' || v === 'deposit';
}

function parseRawBuildings(raw: unknown): { buildings: MixedBuildingInput[]; dirty: boolean } {
  if (!Array.isArray(raw)) return { buildings: [], dirty: true };
  if (raw.length === 0) return { buildings: [], dirty: true };
  let dirty = false;
  const out: MixedBuildingInput[] = [];
  for (const item of raw) {
    if (out.length >= MIXED_MAX_BUILDINGS_PER_SIDE) {
      dirty = true;
      break;
    }
    if (!isPlainRecord(item)) {
      dirty = true;
      continue;
    }
    if (Object.keys(item).some((k) => k !== 'bid' && k !== 'pos' && k !== 'garrison')) dirty = true;
    const bid = typeof item.bid === 'string' ? item.bid : '';
    if (!MIXED_DEFENSE_BUILDING_ID_SET.has(bid)) {
      dirty = true;
      continue;
    }
    let pos: MixedBuildingPlacement = 'front';
    if (isPlacement(item.pos)) pos = item.pos;
    else dirty = true;

    const garOut: MixedBuildingGarrisonInput[] = [];
    if ('garrison' in item) {
      if (!Array.isArray(item.garrison) || item.garrison.length === 0) {
        dirty = true;
      } else {
        const seenUids = new Set<string>();
        for (const g of item.garrison) {
          if (garOut.length >= MIXED_MAX_GARRISON_GROUPS) {
            dirty = true;
            break;
          }
          if (!isPlainRecord(g)) {
            dirty = true;
            continue;
          }
          if (Object.keys(g).some((k) => k !== 'uid' && k !== 'qty' && k !== 'entry')) dirty = true;
          const uid = typeof g.uid === 'string' ? g.uid : '';
          const qty = typeof g.qty === 'string' ? g.qty : '';
          const uidNum = STRICT_POS_INT_RE.test(uid) ? Number(uid) : NaN;
          const qtyNum = STRICT_POS_INT_RE.test(qty) ? Number(qty) : NaN;
          if (!Number.isSafeInteger(uidNum) || !Number.isSafeInteger(qtyNum) || qtyNum < 1 || qtyNum > MIXED_MAX_GARRISON_QTY) {
            dirty = true;
            continue;
          }
          if (seenUids.has(uid)) {
            dirty = true;
            continue;
          }
          seenUids.add(uid);
          let entry: MixedGarrisonEntry | undefined;
          if ('entry' in g) {
            if (isGarrisonEntry(g.entry)) entry = g.entry;
            else dirty = true;
          }
          garOut.push({ uid, qty, ...(entry ? { entry } : {}) });
        }
      }
    }
    out.push({ bid, pos, ...(garOut.length ? { garrison: garOut } : {}) });
  }
  return { buildings: out, dirty };
}

function parseValidMixedSeed(raw: string | null): number | undefined {
  if (raw === null || !STRICT_POS_INT_RE.test(raw)) return undefined;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > MIXED_SEED_MAX || n === MIXED_DEFAULT_SEED) return undefined;
  return n;
}

export const emptyMixedSide = (): MixedSideInput => ({ civ: '', age: '4', techs: [], rows: [] });
export const emptyMixedDuel = (data: string): MixedDuelInput => ({ rule: MIXED_RULE, data, a: emptyMixedSide(), b: emptyMixedSide() });
const scalar = (x: unknown) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');

export const isMixedDuelLink = (params: URLSearchParams): boolean =>
  params.getAll('m').includes('mix') || ['ma', 'mb', 'rule'].some((k) => params.has(k));

export function isPureMixedDuelEntry(params: URLSearchParams): boolean {
  let seen = false;
  for (const [k, v] of params) {
    if (seen || k !== 'm' || v !== 'mix') return false;
    seen = true;
  }
  return seen;
}

export interface MixedDuelDecodeResult {
  input: MixedDuelInput;
  errors: string[];
  sharedErrors: string[];
  sideErrors: Record<'a' | 'b', string[]>;
  legacy: boolean;
  bPending: boolean;
}

export interface EncodeMixedDuelOptions {
  readonly omitB?: boolean;
}

export function decodeMixedDuel(params: URLSearchParams): MixedDuelDecodeResult {
  const sharedErrors: string[] = [], sideErrors = { a: [] as string[], b: [] as string[] };
  const known = new Set(['m', 'rule', 'data', 'ma', 'mb', 'seed', 'ff', 'el', 'tf', 'sf']);
  for (const key of new Set(params.keys())) {
    if (!known.has(key)) sharedErrors.push(`未知混编参数：${key}`);
    if (key !== 'seed' && key !== 'ff' && key !== 'el' && key !== 'tf' && key !== 'sf' && params.getAll(key).length !== 1) (key === 'ma' ? sideErrors.a : key === 'mb' ? sideErrors.b : sharedErrors).push(`重复混编参数：${key}`);
  }
  if (params.get('m') !== 'mix') sharedErrors.push('混编模式标识无效');
  const rule = params.get('rule') ?? '';
  if (rule !== MIXED_RULE && !isLegacyMixedRule(rule)) sharedErrors.push(`规则版本不受支持：${rule || '缺失'}`);
  const data = params.get('data') ?? '';
  if (!data) sharedErrors.push('缺少链接数据版本标识');

  const side = (key: 'a' | 'b'): MixedSideInput => {
    const fail = (msg: string) => sideErrors[key].push(`${key.toUpperCase()} 方${msg}`);
    let obj: unknown;
    try { obj = JSON.parse(params.get(`m${key}`) ?? ''); } catch { fail('链接 JSON 格式损坏'); return emptyMixedSide(); }
    if (!isPlainRecord(obj)) { fail('配置须为对象'); return emptyMixedSide(); }
    if (Object.keys(obj).some((k) => !['civ', 'age', 'techs', 'team', 'rows', 'buildings', 'kite', 'relics'].includes(k))) fail('配置含未知字段');
    for (const k of ['civ', 'age']) if (typeof obj[k] !== 'string') fail(`${k} 字段格式无效`);
    if ('kite' in obj && typeof obj.kite !== 'boolean') fail('kite 字段须为布尔值');
    let techs: string[] = [];
    if (!Array.isArray(obj.techs)) fail('techs 字段须为列表');
    else {
      if (obj.techs.some((x) => typeof x !== 'string')) fail('techs 列表项格式无效');
      techs = obj.techs.map(scalar);
    }
    if (!Array.isArray(obj.rows)) fail('单位行须为列表');
    const rows = (Array.isArray(obj.rows) ? obj.rows : []).map((row, i) => {
      if (!isPlainRecord(row)) { fail(`第 ${i + 1} 行格式无效`); return { uid: '', qty: '' }; }
      if (Object.keys(row).some((k) => k !== 'uid' && k !== 'qty' && k !== 'garrison') || typeof row.uid !== 'string' || typeof row.qty !== 'string') fail(`第 ${i + 1} 行字段格式无效`);
      let garrison: MixedRamGarrisonInput | undefined;
      if ('garrison' in row) {
        const g = row.garrison;
        if (!isPlainRecord(g) || Object.keys(g).some((k) => k !== 'uid' && k !== 'qty') || typeof g.uid !== 'string' || typeof g.qty !== 'string') fail(`第 ${i + 1} 行驻军格式无效`);
        else garrison = { uid: g.uid, qty: g.qty };
      }
      return { uid: scalar(row.uid), qty: scalar(row.qty), ...(garrison ? { garrison } : {}) };
    });
    const parsedBuildings = 'buildings' in obj ? parseRawBuildings(obj.buildings).buildings : [];
    return {
      civ: scalar(obj.civ), age: scalar(obj.age), techs, rows,
      ...(parsedBuildings.length ? { buildings: parsedBuildings } : {}),
      ...(obj.kite === true ? { kite: true } : {}),
      ...(typeof obj.relics === 'string' && /^[1-4]$/.test(obj.relics) ? { relics: obj.relics } : {}),
    };
  };
  const seed = params.getAll('seed').length === 1 ? parseValidMixedSeed(params.get('seed')) : undefined;
  const friendlyFireOff = params.getAll('ff').length === 1 && params.get('ff') === '0';
  const rawEl = params.getAll('el').length === 1 ? params.get('el') : null;
  const elevation: 'a' | 'b' | undefined = rawEl === 'a' || rawEl === 'b' ? rawEl : undefined;
  const rawTf = params.getAll('tf').length === 1 ? params.get('tf') : null;
  const rawSf = params.getAll('sf').length === 1 ? params.get('sf') : null;
  const validSf: 'a' | 'b' | 'ab' | undefined = rawSf === 'a' || rawSf === 'b' || rawSf === 'ab' ? rawSf : undefined;
  const terrain: 'chokepoint' | undefined = rawTf === 'c' ? 'chokepoint' : undefined;
  const staggered: 'a' | 'b' | 'ab' | undefined = validSf ?? (rawTf === 's' ? 'ab' : undefined);
  const aSide = side('a');
  const canBePendingB =
    rule === MIXED_RULE &&
    !params.has('mb') &&
    params.has('ma') &&
    sharedErrors.length === 0 &&
    sideErrors.a.length === 0;
  const bPending = canBePendingB;
  const bSide: MixedSideInput = bPending
    ? { civ: '', age: /^[1-4]$/.test(aSide.age) ? aSide.age : '4', techs: [], rows: [] }
    : side('b');
  const input: MixedDuelInput = {
    rule,
    data,
    a: aSide,
    b: bSide,
    ...(seed !== undefined ? { seed } : {}),
    ...(friendlyFireOff ? { friendlyFire: false as const } : {}),
    ...(elevation ? { elevation } : {}),
    ...(terrain ? { terrain } : {}),
    ...(staggered ? { staggered } : {}),
  };
  const errors = [...sharedErrors, ...sideErrors.a, ...sideErrors.b];
  return { input, errors, sharedErrors, sideErrors, legacy: isLegacyMixedRule(rule) && !errors.length, bPending };
}

export const emptyMixedDuelDecode = (data: string): MixedDuelDecodeResult => ({
  input: emptyMixedDuel(data), errors: [], sharedErrors: [], sideErrors: { a: [], b: [] }, legacy: false, bPending: false,
});

function hasRawSideMatch(params: URLSearchParams, pred: (obj: Record<string, unknown>) => boolean): boolean {
  for (const key of ['ma', 'mb'] as const) {
    const raw = params.get(key);
    if (!raw) continue;
    try {
      const obj: unknown = JSON.parse(raw);
      if (isPlainRecord(obj) && pred(obj)) return true;
    } catch { /* ignore */ }
  }
  return false;
}

export const mixedRawRelicsDirty = (params: URLSearchParams): boolean =>
  hasRawSideMatch(params, (o) => 'relics' in o && !(typeof o.relics === 'string' && /^[1-4]$/.test(o.relics)));

export const mixedRawTeamDirty = (params: URLSearchParams): boolean =>
  hasRawSideMatch(params, (o) => 'team' in o);

export const mixedRawBuildingsDirty = (params: URLSearchParams): boolean =>
  hasRawSideMatch(params, (o) => 'buildings' in o && parseRawBuildings(o.buildings).dirty);

export const mixedRawSeedDirty = (params: URLSearchParams): boolean => {
  const all = params.getAll('seed');
  if (!all.length) return false;
  if (all.length > 1) return true;
  return parseValidMixedSeed(all[0] ?? null) === undefined;
};

export const mixedRawFriendlyFireDirty = (params: URLSearchParams): boolean => {
  const all = params.getAll('ff');
  if (!all.length) return false;
  return all.length > 1 || all[0] !== '0';
};

export const mixedRawEnvDirty = (params: URLSearchParams): boolean => {
  const els = params.getAll('el');
  if (els.length > 1 || (els.length === 1 && els[0] !== 'a' && els[0] !== 'b')) return true;
  const tfs = params.getAll('tf');
  if (tfs.length > 1 || (tfs.length === 1 && tfs[0] !== 'c')) return true;
  const sfs = params.getAll('sf');
  if (sfs.length > 1 || (sfs.length === 1 && sfs[0] !== 'a' && sfs[0] !== 'b' && sfs[0] !== 'ab')) return true;
  return false;
};

const serializeMixedBuildings = (buildings?: readonly MixedBuildingInput[]): MixedBuildingInput[] | undefined => {
  if (!buildings?.length) return undefined;
  return buildings.map((b) => {
    const garrison = b.garrison?.length
      ? b.garrison.map((g) => ({ uid: g.uid, qty: g.qty, ...(g.entry ? { entry: g.entry } : {}) }))
      : undefined;
    return { bid: b.bid, pos: b.pos, ...(garrison ? { garrison } : {}) };
  });
};

const serializeMixedSide = (side: MixedSideInput): MixedSideInput => {
  const buildings = serializeMixedBuildings(side.buildings);
  const rows = side.rows.map((r) => (r.garrison ? { uid: r.uid, qty: r.qty, garrison: { uid: r.garrison.uid, qty: r.garrison.qty } } : { uid: r.uid, qty: r.qty }));
  return {
    civ: side.civ, age: side.age, techs: side.techs, rows,
    ...(buildings ? { buildings } : {}),
    ...(side.kite === true ? { kite: true } : {}),
    ...(typeof side.relics === 'string' && /^[1-4]$/.test(side.relics) ? { relics: side.relics } : {}),
  };
};

export const serializeMixedSideJson = (side: MixedSideInput): string => JSON.stringify(serializeMixedSide(side));

export const encodeMixedDuel = (input: MixedDuelInput, options?: EncodeMixedDuelOptions): URLSearchParams => {
  const base: Record<string, string> = {
    m: 'mix',
    rule: input.rule,
    data: input.data,
    ma: serializeMixedSideJson(input.a),
  };
  if (!options?.omitB) base.mb = serializeMixedSideJson(input.b);
  const out = new URLSearchParams(base);
  if (typeof input.seed === 'number' && Number.isSafeInteger(input.seed) && input.seed >= 1 && input.seed <= MIXED_SEED_MAX && input.seed !== MIXED_DEFAULT_SEED) {
    out.set('seed', String(input.seed));
  }
  if (input.friendlyFire === false) {
    out.set('ff', '0');
  }
  if (input.elevation === 'a' || input.elevation === 'b') {
    out.set('el', input.elevation);
  }
  if (input.terrain === 'chokepoint') {
    out.set('tf', 'c');
  }
  if (input.staggered === 'a' || input.staggered === 'b' || input.staggered === 'ab') {
    out.set('sf', input.staggered);
  }
  return out;
};

export const encodeMixedDuelPendingB = (input: Omit<MixedDuelInput, 'b'>): URLSearchParams =>
  encodeMixedDuel({ ...input, b: emptyMixedSide() }, { omitB: true });

function fnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function mixedDataVersion(sources: { patch?: { build: number }; sources?: Record<string, { commit: string; sha256?: string }> }): string {
  const build = sources.patch?.build ?? 'unknown';
  const pins = Object.entries(sources.sources ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([n, p]) => `${n}:${p.sha256 ?? p.commit}`);
  return pins.length > 0 ? `DE-${build}-${fnv1a32Hex(pins.join('|'))}` : `DE-${build}`;
}
