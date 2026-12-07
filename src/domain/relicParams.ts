/** issue 1383：圣物驻守件数 URL 查询参数纯函数（零数据依赖，保留原编码与顺序）。 */
export const DEFAULT_MAX_RELICS = 4;

export function parseRelicCount(raw: unknown, max = DEFAULT_MAX_RELICS): number {
  if (typeof raw !== 'string' || !Number.isInteger(max) || max < 0 || !/^(?:0|[1-9]\d*)$/.test(raw)) return 0;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 && n <= max ? n : 0;
}

const splitRawSearch = (search: string): string[] => {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  return raw ? raw.split('&') : [];
};

function isRelicsSegment(segment: string): boolean {
  const eq = segment.indexOf('='), rawKey = eq === -1 ? segment : segment.slice(0, eq);
  if (rawKey === 'relics') return true;
  try { return decodeURIComponent(rawKey.replace(/\+/g, ' ')) === 'relics'; } catch { return false; }
}

export function readQueryRelics(search: string, max = DEFAULT_MAX_RELICS): { value: number; dirty: boolean } {
  const matches = splitRawSearch(search).filter(isRelicsSegment);
  if (!matches.length) return { value: 0, dirty: false };
  if (matches.length > 1) return { value: 0, dirty: true };
  const seg = matches[0]!, eq = seg.indexOf('=');
  if (eq === -1) return { value: 0, dirty: true };
  const parsed = parseRelicCount(seg.slice(eq + 1), max);
  return parsed >= 1 && seg === `relics=${parsed}` ? { value: parsed, dirty: false } : { value: 0, dirty: true };
}

export function stripQueryRelics(search: string): string {
  const kept = splitRawSearch(search).filter((seg) => !isRelicsSegment(seg));
  return kept.length ? `?${kept.join('&')}` : '';
}

export function withQueryRelics(search: string, relics: number): string {
  const n = Number.isInteger(relics) && relics > 0 ? relics : 0;
  if (n === 0) return stripQueryRelics(search);
  const out: string[] = [];
  let replaced = false;
  for (const seg of splitRawSearch(search)) {
    if (isRelicsSegment(seg)) {
      if (!replaced) { out.push(`relics=${n}`); replaced = true; }
    } else out.push(seg);
  }
  if (!replaced) out.push(`relics=${n}`);
  return `?${out.join('&')}`;
}

export const sameSearchIgnoringRelics = (a: string, b: string): boolean => stripQueryRelics(a) === stripQueryRelics(b);
