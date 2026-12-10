import { isPlainRecord, STRICT_POS_INT_RE } from '../shared/utils/queryCodec';
import { isLegacyMixedRule, MIXED_RULE } from './mixedFight';

const MIXED_DEFAULT_SEED = 188329;
const MIXED_SEED_MAX = 0x7fffffff;

export interface MixedRowInput { uid: string; qty: string; }
export interface MixedSideInput { civ: string; age: string; techs: string[]; rows: MixedRowInput[]; kite?: boolean; relics?: string; }
export interface MixedDuelInput {
  rule: string;
  data: string;
  a: MixedSideInput;
  b: MixedSideInput;
  seed?: number;
  friendlyFire?: false;
  elevation?: 'a' | 'b';
  terrainFormation?: 'staggered' | 'chokepoint';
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

export function decodeMixedDuel(params: URLSearchParams): {
  input: MixedDuelInput; errors: string[]; sharedErrors: string[]; sideErrors: Record<'a' | 'b', string[]>; legacy: boolean;
} {
  const sharedErrors: string[] = [], sideErrors = { a: [] as string[], b: [] as string[] };
  const known = new Set(['m', 'rule', 'data', 'ma', 'mb', 'seed', 'ff', 'el', 'tf']);
  for (const key of new Set(params.keys())) {
    if (!known.has(key)) sharedErrors.push(`未知混编参数：${key}`);
    if (key !== 'seed' && key !== 'ff' && key !== 'el' && key !== 'tf' && params.getAll(key).length !== 1) (key === 'ma' ? sideErrors.a : key === 'mb' ? sideErrors.b : sharedErrors).push(`重复混编参数：${key}`);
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
    if (Object.keys(obj).some((k) => !['civ', 'age', 'techs', 'team', 'rows', 'kite', 'relics'].includes(k))) fail('配置含未知字段');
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
      if (Object.keys(row).some((k) => !['uid', 'qty'].includes(k)) || typeof row.uid !== 'string' || typeof row.qty !== 'string') fail(`第 ${i + 1} 行字段格式无效`);
      return { uid: scalar(row.uid), qty: scalar(row.qty) };
    });
    return {
      civ: scalar(obj.civ), age: scalar(obj.age), techs, rows,
      ...(obj.kite === true ? { kite: true } : {}),
      ...(typeof obj.relics === 'string' && /^[1-4]$/.test(obj.relics) ? { relics: obj.relics } : {}),
    };
  };
  const seed = params.getAll('seed').length === 1 ? parseValidMixedSeed(params.get('seed')) : undefined;
  const friendlyFireOff = params.getAll('ff').length === 1 && params.get('ff') === '0';
  const rawEl = params.getAll('el').length === 1 ? params.get('el') : null;
  const elevation: 'a' | 'b' | undefined = rawEl === 'a' || rawEl === 'b' ? rawEl : undefined;
  const rawTf = params.getAll('tf').length === 1 ? params.get('tf') : null;
  const terrainFormation: 'staggered' | 'chokepoint' | undefined = rawTf === 's' ? 'staggered' : rawTf === 'c' ? 'chokepoint' : undefined;
  const input: MixedDuelInput = {
    rule,
    data,
    a: side('a'),
    b: side('b'),
    ...(seed !== undefined ? { seed } : {}),
    ...(friendlyFireOff ? { friendlyFire: false as const } : {}),
    ...(elevation ? { elevation } : {}),
    ...(terrainFormation ? { terrainFormation } : {}),
  };
  const errors = [...sharedErrors, ...sideErrors.a, ...sideErrors.b];
  return { input, errors, sharedErrors, sideErrors, legacy: isLegacyMixedRule(rule) && !errors.length };
}

export const emptyMixedDuelDecode = (data: string): ReturnType<typeof decodeMixedDuel> => ({
  input: emptyMixedDuel(data), errors: [], sharedErrors: [], sideErrors: { a: [], b: [] }, legacy: false,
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
  if (tfs.length > 1 || (tfs.length === 1 && tfs[0] !== 's' && tfs[0] !== 'c')) return true;
  return false;
};

const serializeMixedSide = (side: MixedSideInput): MixedSideInput => ({
  civ: side.civ, age: side.age, techs: side.techs, rows: side.rows,
  ...(side.kite === true ? { kite: true } : {}),
  ...(typeof side.relics === 'string' && /^[1-4]$/.test(side.relics) ? { relics: side.relics } : {}),
});

export const encodeMixedDuel = (input: MixedDuelInput): URLSearchParams => {
  const out = new URLSearchParams({
    m: 'mix',
    rule: input.rule,
    data: input.data,
    ma: JSON.stringify(serializeMixedSide(input.a)),
    mb: JSON.stringify(serializeMixedSide(input.b)),
  });
  if (typeof input.seed === 'number' && Number.isSafeInteger(input.seed) && input.seed >= 1 && input.seed <= MIXED_SEED_MAX && input.seed !== MIXED_DEFAULT_SEED) {
    out.set('seed', String(input.seed));
  }
  if (input.friendlyFire === false) {
    out.set('ff', '0');
  }
  if (input.elevation === 'a' || input.elevation === 'b') {
    out.set('el', input.elevation);
  }
  if (input.terrainFormation === 'staggered') {
    out.set('tf', 's');
  } else if (input.terrainFormation === 'chokepoint') {
    out.set('tf', 'c');
  }
  return out;
};

export function mixedDataVersion(sources: { patch?: { build: number }; sources?: Record<string, { commit: string; sha256?: string }> }): string {
  const pins = Object.entries(sources.sources ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([n, p]) => `${n}:${p.sha256 ?? p.commit}`);
  return `DE-${sources.patch?.build ?? 'unknown'}|${pins.join('|')}`;
}
