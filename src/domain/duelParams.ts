/** issue 281 / 1483：单位 PK 的 URL 数值/拉扯/圣物参数编解码、校验、调整检测与规范化写回。 */
import { parseClampedFloorInt, parsePosInt, setOrDelete, STRICT_POS_INT_RE, type ParamReader } from '../shared/utils/queryCodec';
import type { Mode } from './duelState';
import { DEFAULT_MIN, DEFAULT_VILS } from './realCost';
import { DEFAULT_MAX_RELICS, parseRelicCount } from './relicParams';

export type { ParamReader };
export type DuelNumericKey = 'na' | 'nb' | 'bud' | 'vil' | 'min';
export interface DuelNumericBound { readonly min: number; readonly max: number; readonly def: number; }
export interface DuelNumericAdjustment { readonly key: DuelNumericKey; readonly value: number; }
export interface DuelParams { mode: Mode; na: number; nb: number; bud: number; vils: number; mins: number; }
export interface DuelKite { a: boolean; b: boolean; }
export interface DuelRelics { a: number; b: number; }

export const DUEL_NUMERIC_BOUNDS: Readonly<Record<DuelNumericKey, DuelNumericBound>> = {
  na: { min: 1, max: 200, def: 10 }, nb: { min: 1, max: 200, def: 10 }, bud: { min: 100, max: 100000, def: 3000 },
  vil: { min: 1, max: 200, def: DEFAULT_VILS }, min: { min: 1, max: 120, def: DEFAULT_MIN },
};
export const DUEL_MODE_NUMERIC_KEYS: Readonly<Record<Mode, readonly DuelNumericKey[]>> = { '1': [], n: ['na', 'nb'], r: ['bud'], w: ['bud'], t: ['vil', 'min'] };

const MODES: readonly string[] = ['1', 'n', 'r', 'w', 't'];
const decodeInt = (raw: string | null, b: DuelNumericBound) => parseClampedFloorInt(raw, b.min, b.max, b.def);

export const parseDuelNumericInput = (key: DuelNumericKey, raw: string): number | null => {
  const { min, max } = DUEL_NUMERIC_BOUNDS[key];
  return parsePosInt(raw, min, max);
};

export const duelNumericValue = (p: DuelParams, key: DuelNumericKey): number =>
  key === 'vil' ? p.vils : key === 'min' ? p.mins : p[key];

export function decodeDuelParams(q: ParamReader): DuelParams {
  const m = q.get('m');
  return {
    mode: (MODES.includes(m ?? '') ? m : '1') as Mode,
    na: decodeInt(q.get('na'), DUEL_NUMERIC_BOUNDS.na), nb: decodeInt(q.get('nb'), DUEL_NUMERIC_BOUNDS.nb),
    bud: decodeInt(q.get('bud'), DUEL_NUMERIC_BOUNDS.bud), vils: decodeInt(q.get('vil'), DUEL_NUMERIC_BOUNDS.vil),
    mins: decodeInt(q.get('min'), DUEL_NUMERIC_BOUNDS.min),
  };
}

export function adjustedDuelNumericParams(q: ParamReader, decoded: DuelParams): DuelNumericAdjustment[] {
  const out: DuelNumericAdjustment[] = [];
  for (const key of DUEL_MODE_NUMERIC_KEYS[decoded.mode]) {
    const raw = q.get(key);
    if (raw === null) continue;
    const value = duelNumericValue(decoded, key);
    if (!STRICT_POS_INT_RE.test(raw) || String(value) !== raw) out.push({ key, value });
  }
  return out;
}

export function canonDuelParams(base: URLSearchParams, p: DuelParams): URLSearchParams {
  const canon = new URLSearchParams(base);
  if (p.mode === 'r' || p.mode === 'w') canon.set('bud', String(p.bud));
  setOrDelete(canon, 'vil', p.mode === 't' && p.vils !== DEFAULT_VILS ? String(p.vils) : null);
  setOrDelete(canon, 'min', p.mode === 't' && p.mins !== DEFAULT_MIN ? String(p.mins) : null);
  if (p.mode === 'n') { canon.set('na', String(p.na)); canon.set('nb', String(p.nb)); }
  return canon;
}

export const decodeDuelKite = (q: ParamReader): DuelKite => ({ a: q.get('ka') === '1', b: q.get('kb') === '1' });

export function canonDuelKite(base: URLSearchParams, kite: DuelKite, eligible?: DuelKite): URLSearchParams {
  const canon = new URLSearchParams(base);
  setOrDelete(canon, 'ka', kite.a && (!eligible || eligible.a) ? '1' : null);
  setOrDelete(canon, 'kb', kite.b && (!eligible || eligible.b) ? '1' : null);
  return canon;
}

export function decodeDuelRelics(q: ParamReader): DuelRelics {
  const read = (k: 'ra' | 'rb') => (q.getAll && q.getAll(k).length > 1 ? 0 : parseRelicCount(q.get(k)));
  return { a: read('ra'), b: read('rb') };
}

export const DUEL_DEFAULT_SEED = 188329;
export const DUEL_SEED_MAX = 0x7fffffff;

export function decodeDuelSeed(q: ParamReader, defaultSeed = DUEL_DEFAULT_SEED): number {
  if (q.getAll && q.getAll('seed').length > 1) return defaultSeed;
  const raw = q.get('seed');
  if (raw === null || !STRICT_POS_INT_RE.test(raw)) return defaultSeed;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 && n <= DUEL_SEED_MAX ? n : defaultSeed;
}

export function canonDuelSeed(base: URLSearchParams, seed: number, defaultSeed = DUEL_DEFAULT_SEED): URLSearchParams {
  const canon = new URLSearchParams(base);
  const valid = Number.isSafeInteger(seed) && seed >= 1 && seed <= DUEL_SEED_MAX && seed !== defaultSeed;
  setOrDelete(canon, 'seed', valid ? String(seed) : null);
  return canon;
}

export function canonDuelRelics(base: URLSearchParams, relics: DuelRelics, maxBySide?: { a: number; b: number }): URLSearchParams {
  const canon = new URLSearchParams(base);
  for (const [k, v, lim] of [['ra', relics.a, maxBySide?.a ?? DEFAULT_MAX_RELICS], ['rb', relics.b, maxBySide?.b ?? DEFAULT_MAX_RELICS]] as const) {
    setOrDelete(canon, k, Number.isInteger(v) && v >= 1 && v <= lim ? String(v) : null);
  }
  return canon;
}

/** issue 2022：默认开启远程溅射友伤（true）；仅当单键且严格等于 '0' 时返回 false。 */
export function decodeDuelFriendlyFire(q: ParamReader): boolean {
  if (q.getAll && q.getAll('ff').length > 1) return true;
  return q.get('ff') !== '0';
}

/** issue 2022：仅在非默认关闭态且当前模式含已建模溅射时写入 ff=0，其余静默清除。 */
export function canonDuelFriendlyFire(base: URLSearchParams, friendlyFireOnAllies: boolean, eligible?: boolean): URLSearchParams {
  const canon = new URLSearchParams(base);
  setOrDelete(canon, 'ff', !friendlyFireOnAllies && (eligible ?? true) ? '0' : null);
  return canon;
}

export type DuelElevation = 'flat' | 'a' | 'b';
export type DuelTerrain = 'open' | 'chokepoint';
export type DuelStaggered = 'none' | 'a' | 'b' | 'ab';
export interface DuelEnvState {
  readonly elevation: DuelElevation;
  readonly terrain: DuelTerrain;
  readonly staggered: DuelStaggered;
}

/** issue 2047 / issue 2586：解码战场环境（el=a|b，tf=c，sf=a|b|ab；旧 tf=s 在无有效单值 sf 时兜底映射为 open + sf=ab）。 */
export function decodeDuelEnv(q: ParamReader): DuelEnvState {
  const rawEl = q.getAll && q.getAll('el').length > 1 ? null : q.get('el');
  const elevation: DuelElevation = rawEl === 'a' || rawEl === 'b' ? rawEl : 'flat';
  const rawTf = q.getAll && q.getAll('tf').length > 1 ? null : q.get('tf');
  const rawSf = q.getAll && q.getAll('sf').length > 1 ? null : q.get('sf');
  const validSf: DuelStaggered | null = rawSf === 'a' || rawSf === 'b' || rawSf === 'ab' ? rawSf : null;
  if (validSf !== null) {
    return {
      elevation,
      terrain: rawTf === 'c' ? 'chokepoint' : 'open',
      staggered: validSf,
    };
  }
  if (rawTf === 's') {
    return { elevation, terrain: 'open', staggered: 'ab' };
  }
  return {
    elevation,
    terrain: rawTf === 'c' ? 'chokepoint' : 'open',
    staggered: 'none',
  };
}

/** issue 2047 / issue 2586：规范化战场环境 URL 参数；默认态省略，1v1（allowTerrainFormation=false）静默剥离 tf 与 sf。 */
export function canonDuelEnv(base: URLSearchParams, env: DuelEnvState, allowTerrainFormation = true): URLSearchParams {
  const canon = new URLSearchParams(base);
  setOrDelete(canon, 'el', env.elevation === 'a' || env.elevation === 'b' ? env.elevation : null);
  setOrDelete(canon, 'tf', allowTerrainFormation && env.terrain === 'chokepoint' ? 'c' : null);
  const sfCode = allowTerrainFormation && (env.staggered === 'a' || env.staggered === 'b' || env.staggered === 'ab') ? env.staggered : null;
  setOrDelete(canon, 'sf', sfCode);
  return canon;
}
