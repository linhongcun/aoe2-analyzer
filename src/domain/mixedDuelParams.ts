import { isPlainRecord } from '../shared/utils/queryCodec';
import { LEGACY_MIXED_RULE, MIXED_RULE } from './mixedFight';

export interface MixedRowInput { uid: string; qty: string; }
export interface MixedSideInput { civ: string; age: string; techs: string[]; rows: MixedRowInput[]; kite?: boolean; relics?: string; }
export interface MixedDuelInput { rule: string; data: string; a: MixedSideInput; b: MixedSideInput; }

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
  const known = new Set(['m', 'rule', 'data', 'ma', 'mb']);
  for (const key of new Set(params.keys())) {
    if (!known.has(key)) sharedErrors.push(`未知混编参数：${key}`);
    if (params.getAll(key).length !== 1) (key === 'ma' ? sideErrors.a : key === 'mb' ? sideErrors.b : sharedErrors).push(`重复混编参数：${key}`);
  }
  if (params.get('m') !== 'mix') sharedErrors.push('混编模式标识无效');
  const rule = params.get('rule') ?? '';
  if (rule !== MIXED_RULE && rule !== LEGACY_MIXED_RULE) sharedErrors.push(`规则版本不受支持：${rule || '缺失'}`);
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
  const input = { rule, data, a: side('a'), b: side('b') };
  const errors = [...sharedErrors, ...sideErrors.a, ...sideErrors.b];
  return { input, errors, sharedErrors, sideErrors, legacy: rule === LEGACY_MIXED_RULE && !errors.length };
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

const serializeMixedSide = (side: MixedSideInput): MixedSideInput => ({
  civ: side.civ, age: side.age, techs: side.techs, rows: side.rows,
  ...(side.kite === true ? { kite: true } : {}),
  ...(typeof side.relics === 'string' && /^[1-4]$/.test(side.relics) ? { relics: side.relics } : {}),
});

export const encodeMixedDuel = (input: MixedDuelInput): URLSearchParams =>
  new URLSearchParams({ m: 'mix', rule: input.rule, data: input.data, ma: JSON.stringify(serializeMixedSide(input.a)), mb: JSON.stringify(serializeMixedSide(input.b)) });

export function mixedDataVersion(sources: { patch?: { build: number }; sources?: Record<string, { commit: string; sha256?: string }> }): string {
  const pins = Object.entries(sources.sources ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([n, p]) => `${n}:${p.sha256 ?? p.commit}`);
  return `DE-${sources.patch?.build ?? 'unknown'}|${pins.join('|')}`;
}
