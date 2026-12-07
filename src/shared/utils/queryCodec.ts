/** 零依赖声明式 URL / Query 编解码共享原语（供 domain/ 与 features/ 共用，保持 CORE-free）。 */

export interface ParamReader {
  get(key: string): string | null;
  getAll?(key: string): string[];
}

export const STRICT_INT_RE = /^-?\d+$/;
export const STRICT_POS_INT_RE = /^[1-9]\d*$/;
export const NON_NEG_INT_RE = /^\d+$/;

export const asSearchParams = (input: string | URLSearchParams): URLSearchParams =>
  new URLSearchParams(typeof input === 'string' ? input : input.toString());

export const clampNum = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function parseIntInRange(raw: string | null | undefined, min: number, max: number): number | null {
  if (raw == null) return null;
  const t = raw.trim();
  if (!STRICT_INT_RE.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

export function parsePosInt(raw: string | null | undefined, min = 1, max = Number.MAX_SAFE_INTEGER): number | null {
  if (raw == null || !STRICT_POS_INT_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

export function parseClampedFloorInt(raw: string | null | undefined, min: number, max: number, fallback: number): number {
  return clampNum(Math.floor(Number(raw)) || fallback, min, max);
}

export function parseEnumParam<T extends string>(
  raw: string | null | undefined,
  allowed: readonly T[] | ReadonlySet<string>,
  fallback: T,
): T {
  const t = raw?.trim() ?? '';
  const ok = allowed instanceof Set ? allowed.has(t) : (allowed as readonly string[]).includes(t);
  return ok ? (t as T) : fallback;
}

export function splitCsvTokens(raw: string | null | undefined): string[] {
  return raw ? raw.split(',').map((x) => x.trim()).filter(Boolean) : [];
}

export function parsePosIntCsv(raw: string | null | undefined): number[] {
  if (!raw) return [];
  const ids = new Set<number>();
  for (const token of splitCsvTokens(raw)) {
    const id = parsePosInt(token);
    if (id !== null) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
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

export function hashRouteUrl(routePath: string, query: string, baseURI: string): string {
  const url = new URL('./', baseURI);
  url.hash = `#${routePath}?${query}`;
  return url.href;
}

export const isPlainRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
