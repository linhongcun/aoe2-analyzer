/** 零数据依赖 URL / Query 参数解析、紧凑确定性序列化与声明式编解码原语（100% CORE-free / 零 React，供 domain/ 与 features/ 共用）。 */

export interface ParamReader {
  get(key: string): string | null;
  getAll?(key: string): string[];
}

export type CompactParamScalar = string | number | boolean | readonly (string | number)[] | null | undefined;

export interface CompactParamEntry {
  readonly key: string;
  readonly value: CompactParamScalar;
  readonly defaultValue?: CompactParamScalar;
  /** 是否省略空字符串值，默认 true。 */
  readonly omitEmpty?: boolean;
}

export interface EncodeCompactParamsOptions {
  /** 是否按键名 ASCII 码点确定性升序排序，默认 true。 */
  readonly sortKeys?: boolean;
  /** 是否在非空结果前添加 '?'，默认 false。 */
  readonly leadingQuestionMark?: boolean;
  /** 数组值拼接分隔符，默认 ','。 */
  readonly arraySep?: string;
}

export interface ParseIntParamOptions {
  /** 越界时是否钳位而非回退到 fallback，默认 false（严格校验，越界回退）。 */
  readonly clamp?: boolean;
}

export interface ParseIdListParamOptions {
  /** 分隔符，默认 ','。 */
  readonly sep?: string;
  /** 是否按升序排序，默认 false（保持首次出现顺序）。 */
  readonly sort?: boolean;
}

export const STRICT_INT_RE = /^-?\d+$/;
export const STRICT_POS_INT_RE = /^[1-9]\d*$/;

const TRUTHY_TOKENS = new Set(['1', 'true', 'yes', 'on']);
const FALSY_TOKENS = new Set(['0', 'false', 'no', 'off']);

/** 将查询串或 URLSearchParams 统一规整为全新 URLSearchParams 实例。 */
export function asSearchParams(input: string | URLSearchParams): URLSearchParams {
  return new URLSearchParams(typeof input === 'string' ? input : input.toString());
}

export const clampNum = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function parseIntInRange(raw: string | null | undefined, min: number, max: number): number | null {
  if (raw == null) return null;
  const t = raw.trim();
  if (!STRICT_INT_RE.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n >= min && n <= max ? (n === 0 ? 0 : n) : null;
}

export function parsePosInt(raw: string | null | undefined, min = 1, max = Number.MAX_SAFE_INTEGER): number | null {
  if (raw == null || !STRICT_POS_INT_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

export function parseClampedFloorInt(raw: string | null | undefined, min: number, max: number, fallback: number): number {
  return clampNum(Math.floor(Number(raw)) || fallback, min, max);
}

/**
 * 解析十进制整数查询参数：
 * - 非法格式/空值/非安全整数返回 fallback；
 * - 默认严格校验闭区间 [min, max]，越界返回 fallback；传入 `{ clamp: true }` 时越界钳位到区间端点。
 */
export function parseIntParam(
  raw: string | null | undefined,
  min: number,
  max: number,
  fallback: number,
  options?: ParseIntParamOptions,
): number {
  if (raw == null) return fallback;
  const trimmed = raw.trim();
  if (!STRICT_INT_RE.test(trimmed)) return fallback;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n)) return fallback;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (n < lo || n > hi) {
    return options?.clamp ? Math.min(hi, Math.max(lo, n)) : fallback;
  }
  return n === 0 ? 0 : n;
}

/** 校验枚举查询参数；命中允许集合返回强类型枚举值，否则回退 fallback。 */
export function parseEnumParam<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[] | ReadonlySet<string>,
  fallback: T,
): T {
  if (raw == null) return fallback;
  const trimmed = raw.trim();
  const ok = allowed instanceof Set ? allowed.has(trimmed) : (allowed as readonly string[]).includes(trimmed);
  return ok ? (trimmed as T) : fallback;
}

/**
 * 解析正整数 ID 列表（默认逗号分隔）：
 * - 自动过滤非法/非正整数项并按首次出现顺序去重；
 * - 可选 maxLen 限制最多保留条目数，可选 sep/sort。
 */
export function parseIdListParam(
  raw: string | null | undefined,
  maxLen?: number,
  options?: ParseIdListParamOptions,
): number[] {
  if (raw == null) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const cap = maxLen === undefined ? Number.POSITIVE_INFINITY : Math.max(0, Math.trunc(maxLen));
  if (cap === 0) return [];
  const sep = options?.sep ?? ',';
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of trimmed.split(sep)) {
    const token = part.trim();
    if (!STRICT_POS_INT_RE.test(token)) continue;
    const id = Number(token);
    if (!Number.isSafeInteger(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= cap) break;
  }
  return options?.sort ? out.sort((a, b) => a - b) : out;
}

/** 解析布尔查询参数（支持 1/0、true/false、yes/no、on/off，不区分大小写）；无法识别时返回 fallback。 */
export function parseBoolParam(raw: string | null | undefined, fallback: boolean): boolean {
  if (raw == null) return fallback;
  const token = raw.trim().toLowerCase();
  if (TRUTHY_TOKENS.has(token)) return true;
  if (FALSY_TOKENS.has(token)) return false;
  return fallback;
}

export function splitCsvTokens(raw: string | null | undefined): string[] {
  return raw ? raw.split(',').map((x) => x.trim()).filter(Boolean) : [];
}

export function pushUnique(list: string[], msg: string): void {
  if (!list.includes(msg)) list.push(msg);
}

export function setIfNotDefault(
  sp: URLSearchParams,
  key: string,
  value: string | number | null | undefined,
  def?: string | number | null,
): void {
  if (value !== null && value !== undefined && value !== '' && value !== def) sp.set(key, String(value));
}

export function setOrDelete(sp: URLSearchParams, key: string, value: string | null | undefined): void {
  if (value !== null && value !== undefined) sp.set(key, value);
  else sp.delete(key);
}

export function partitionExtraParams(
  sp: URLSearchParams,
  reserved: ReadonlySet<string>,
  future?: ReadonlySet<string>,
): { preservedFuture: [string, string][]; unknown: [string, string][] } {
  const preservedFuture: [string, string][] = [];
  const unknown: [string, string][] = [];
  for (const [k, v] of sp.entries()) {
    if (future?.has(k)) preservedFuture.push([k, v]);
    else if (!reserved.has(k)) unknown.push([k, v]);
  }
  return { preservedFuture, unknown };
}

export function appendExtraParams(
  sp: URLSearchParams,
  preservedFuture: readonly (readonly [string, string])[] | undefined,
  unknown: readonly (readonly [string, string])[] | undefined,
  reserved: ReadonlySet<string>,
  future?: ReadonlySet<string>,
): void {
  for (const [k, v] of preservedFuture ?? []) if (future?.has(k)) sp.append(k, v);
  for (const [k, v] of unknown ?? []) if (!reserved.has(k) && !future?.has(k)) sp.append(k, v);
}

function serializeScalar(value: CompactParamScalar, arraySep: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return Number.isFinite(value) ? String(Object.is(value, -0) ? 0 : value) : null;
  const parts: string[] = [];
  for (const item of value) {
    if (typeof item === 'number') {
      if (Number.isFinite(item)) parts.push(String(Object.is(item, -0) ? 0 : item));
    } else if (item !== '') {
      parts.push(item);
    }
  }
  return parts.join(arraySep);
}

/**
 * 紧凑且确定性地编码 URL 查询参数：
 * - 自动省略 null/undefined/非有限数、默认空串以及与 defaultValue 相等的项；
 * - 默认按 ASCII 键名升序稳定输出（同名键后值覆盖前值）。
 */
export function encodeCompactParams(
  entries: readonly CompactParamEntry[],
  options?: EncodeCompactParamsOptions,
): string {
  const arraySep = options?.arraySep ?? ',';
  const resolved = new Map<string, string>();
  for (const entry of entries) {
    const key = entry.key.trim();
    if (!key) continue;
    const rawVal = serializeScalar(entry.value, arraySep);
    if (rawVal === null) {
      resolved.delete(key);
      continue;
    }
    if (entry.omitEmpty !== false && rawVal === '') {
      resolved.delete(key);
      continue;
    }
    if (entry.defaultValue !== undefined) {
      const defVal = serializeScalar(entry.defaultValue, arraySep);
      if (defVal !== null && rawVal === defVal) {
        resolved.delete(key);
        continue;
      }
    }
    resolved.set(key, rawVal);
  }

  const keys = [...resolved.keys()];
  if (options?.sortKeys !== false) {
    keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const params = new URLSearchParams();
  for (const key of keys) params.set(key, resolved.get(key)!);
  const query = params.toString();
  if (!query) return '';
  return options?.leadingQuestionMark ? `?${query}` : query;
}

export function hashRouteUrl(routePath: string, query: string, baseURI: string): string {
  const url = new URL('./', baseURI);
  url.hash = `#${routePath}?${query}`;
  return url.href;
}

export const isPlainRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
