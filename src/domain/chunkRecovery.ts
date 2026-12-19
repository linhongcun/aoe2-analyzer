export const CHUNK_RELOAD_STORAGE_KEY = 'aoe2-chunk-reload';
export const CHUNK_RELOAD_WINDOW_MS = 30_000;
export const BONUS_DIALOG_RECOVERY_STORAGE_KEY = 'aoe2-bonus-dialog-recovery';
export const BONUS_DIALOG_RECOVERY_WINDOW_MS = 30_000;

export interface ReloadStorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; }
export interface ChunkReloadRecord { path: string; ts: number; }
export interface BonusDialogRecoveryIntent { civ: string; bonusId: string; scrollY: number; ts: number; }
type BonusDialogRecoveryPeekResult = { status: 'empty' } | { status: 'discard' } | { status: 'matched'; intent: BonusDialogRecoveryIntent };
export type ChunkReloadState = 'none' | 'already-retried' | 'storage-unavailable';
export type ChunkReloadDecision =
  | { shouldReload: true; reason: 'first-attempt' | 'manual-retry'; path: string }
  | { shouldReload: false; reason: 'already-retried' | 'storage-unavailable'; path: string };

const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
  /ChunkLoadError/i, /Failed to fetch dynamically imported module/i, /Importing a module script failed/i,
  /error loading dynamically imported module/i, /Unable to preload CSS/i, /Loading (?:CSS )?chunk [\w-]+ failed/i,
];
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const SCRIPT_OPEN_TAG_RE = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const HTML_ATTR_RE = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const isViteClientScript = (rawSrc: string) => rawSrc.startsWith('/@vite/') || rawSrc.startsWith('/@react-refresh');
const inWindow = (now: number, ts: number, win: number) => { const d = now - ts; return d >= 0 && d < win; };

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch { return null; }
}

/** 从入口 HTML 文档提取首个应用入口 `<script type="module" src="...">` 的原始 src 属性。 */
export function extractEntryModuleScriptSrc(html: string): string | null {
  if (typeof html !== 'string' || !html.trim()) return null;
  const cleaned = html.replace(HTML_COMMENT_RE, '');
  SCRIPT_OPEN_TAG_RE.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = SCRIPT_OPEN_TAG_RE.exec(cleaned)) !== null; ) {
    let typeVal = '', srcVal = '';
    HTML_ATTR_RE.lastIndex = 0;
    for (let a: RegExpExecArray | null; (a = HTML_ATTR_RE.exec(m[1] ?? '')) !== null; ) {
      const name = a[1]?.toLowerCase() ?? '', val = a[2] ?? a[3] ?? a[4] ?? '';
      if (name === 'type') typeVal = val.trim().toLowerCase();
      else if (name === 'src') srcVal = val.replace(/&amp;/gi, '&').trim();
    }
    if (typeVal === 'module' && srcVal && !isViteClientScript(srcVal)) return srcVal;
  }
  return null;
}

/** 基于站点入口 baseUrl 规范化同源入口脚本 URL（兼容相对路径与绝对 URL）。 */
export function normalizeEntryScriptUrl(rawSrc: string | null | undefined, baseUrl: string): string | null {
  if (typeof rawSrc !== 'string' || typeof baseUrl !== 'string') return null;
  const s = rawSrc.trim(), b = baseUrl.trim();
  if (!s || !b) return null;
  try {
    const base = new URL(b);
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
    const resolved = new URL(s, base);
    if ((resolved.protocol !== 'http:' && resolved.protocol !== 'https:') || resolved.origin !== base.origin) return null;
    resolved.hash = '';
    return resolved.href;
  } catch { return null; }
}

export function isCrossDeployEntryHtml(html: string, currentScriptUrl: string | null | undefined, baseUrl: string): boolean {
  const current = normalizeEntryScriptUrl(currentScriptUrl, baseUrl);
  const nextSrc = current ? extractEntryModuleScriptSrc(html) : null;
  const next = nextSrc ? normalizeEntryScriptUrl(nextSrc, baseUrl) : null;
  return Boolean(current && next && next !== current);
}

export function normalizeHashPath(hash: string): string {
  const t = hash.trim();
  return !t || t === '#' ? '#/' : t.startsWith('#') ? t : `#${t}`;
}

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  let name = '', message = '';
  if (typeof error === 'string') message = error;
  else if (typeof error === 'object') {
    const rec = error as { name?: unknown; message?: unknown };
    if (typeof rec.name === 'string') name = rec.name;
    if (typeof rec.message === 'string') message = rec.message;
  }
  if (name === 'ChunkLoadError') return true;
  const combined = `${name} ${message}`.trim();
  return Boolean(combined) && CHUNK_ERROR_PATTERNS.some((p) => p.test(combined));
}

function parseReloadRecord(raw: string | null): ChunkReloadRecord | null {
  const obj = parseJsonObject(raw);
  if (!obj || typeof obj.path !== 'string' || typeof obj.ts !== 'number' || !Number.isFinite(obj.ts)) return null;
  return { path: normalizeHashPath(obj.path), ts: obj.ts };
}

const isActiveRetryRecord = (rec: ChunkReloadRecord | null, path: string, now: number) =>
  Boolean(rec && rec.path === path && inWindow(now, rec.ts, CHUNK_RELOAD_WINDOW_MS));

export function readChunkReloadState(storage: ReloadStorageLike | null | undefined, hash: string, now = Date.now()): ChunkReloadState {
  if (!storage) return 'storage-unavailable';
  const path = normalizeHashPath(hash);
  try { return isActiveRetryRecord(parseReloadRecord(storage.getItem(CHUNK_RELOAD_STORAGE_KEY)), path, now) ? 'already-retried' : 'none'; }
  catch { return 'storage-unavailable'; }
}

export function decideChunkReload(
  storage: ReloadStorageLike | null | undefined, hash: string, now = Date.now(), options: { manual?: boolean } = {},
): ChunkReloadDecision {
  const path = normalizeHashPath(hash);
  if (options.manual) { clearChunkReloadMarker(storage); return { shouldReload: true, reason: 'manual-retry', path }; }
  if (!storage) return { shouldReload: false, reason: 'storage-unavailable', path };
  try {
    if (isActiveRetryRecord(parseReloadRecord(storage.getItem(CHUNK_RELOAD_STORAGE_KEY)), path, now)) {
      return { shouldReload: false, reason: 'already-retried', path };
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, JSON.stringify({ path, ts: now }));
    return { shouldReload: true, reason: 'first-attempt', path };
  } catch { return { shouldReload: false, reason: 'storage-unavailable', path }; }
}

export function clearChunkReloadMarker(storage: ReloadStorageLike | null | undefined, hash?: string, now = Date.now()): boolean {
  if (!storage) return false;
  try {
    if (hash === undefined) { storage.removeItem(CHUNK_RELOAD_STORAGE_KEY); return true; }
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (raw === null) return false;
    if (!isActiveRetryRecord(parseReloadRecord(raw), normalizeHashPath(hash), now)) {
      storage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
      return true;
    }
    return false;
  } catch { return false; }
}

export function serializeBonusDialogRecoveryIntent(intent: BonusDialogRecoveryIntent): string | null {
  const civ = typeof intent.civ === 'string' ? intent.civ.trim() : '';
  const bonusId = typeof intent.bonusId === 'string' ? intent.bonusId.trim() : '';
  if (!civ || !bonusId || !Number.isFinite(intent.scrollY) || !Number.isFinite(intent.ts)) return null;
  return JSON.stringify({ civ, bonusId, scrollY: Math.max(0, Math.round(intent.scrollY)), ts: intent.ts });
}

export function parseBonusDialogRecoveryIntent(raw: string | null): BonusDialogRecoveryIntent | null {
  const obj = parseJsonObject(raw);
  if (!obj) return null;
  const { civ, bonusId, scrollY, ts } = obj;
  if (
    typeof civ !== 'string' || !civ.trim() || typeof bonusId !== 'string' || !bonusId.trim() ||
    typeof scrollY !== 'number' || !Number.isFinite(scrollY) || scrollY < 0 ||
    typeof ts !== 'number' || !Number.isFinite(ts)
  ) return null;
  return { civ: civ.trim(), bonusId: bonusId.trim(), scrollY: Math.round(scrollY), ts };
}

export const isValidBonusDialogRecoveryIntent = (intent: BonusDialogRecoveryIntent | null, civ: string, now = Date.now()): intent is BonusDialogRecoveryIntent =>
  Boolean(intent && intent.civ === civ && inWindow(now, intent.ts, BONUS_DIALOG_RECOVERY_WINDOW_MS));

export function saveBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined, intent: Omit<BonusDialogRecoveryIntent, 'ts'>, now = Date.now(),
): boolean {
  const serialized = storage ? serializeBonusDialogRecoveryIntent({ ...intent, ts: now }) : null;
  if (!storage || !serialized) return false;
  try { storage.setItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY, serialized); return true; }
  catch { return false; }
}

export function clearBonusDialogRecoveryIntent(storage: ReloadStorageLike | null | undefined): boolean {
  if (!storage) return false;
  try { storage.removeItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY); return true; }
  catch { return false; }
}

const hasBonusId = (valid: ReadonlySet<string> | readonly string[], id: string) =>
  Array.isArray(valid) ? valid.includes(id) : (valid as ReadonlySet<string>).has(id);

export function peekBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined, civ: string, validBonusIds: ReadonlySet<string> | readonly string[], now = Date.now(),
): BonusDialogRecoveryPeekResult {
  if (!storage) return { status: 'empty' };
  try {
    const raw = storage.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY);
    if (raw === null) return { status: 'empty' };
    const intent = parseBonusDialogRecoveryIntent(raw);
    return isValidBonusDialogRecoveryIntent(intent, civ, now) && hasBonusId(validBonusIds, intent.bonusId) ? { status: 'matched', intent } : { status: 'discard' };
  } catch { return { status: 'empty' }; }
}

export function consumeBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined, civ: string, validBonusIds: ReadonlySet<string> | readonly string[], now = Date.now(),
): BonusDialogRecoveryIntent | null {
  const peeked = peekBonusDialogRecoveryIntent(storage, civ, validBonusIds, now);
  if (peeked.status === 'empty') return null;
  clearBonusDialogRecoveryIntent(storage);
  return peeked.status === 'matched' ? peeked.intent : null;
}

export function formatErrorDetail(error: unknown): string {
  const firstLine = (s: string) => s.split(/\r?\n/)[0]?.trim() ?? '';
  if (error instanceof Error) {
    const name = error.name.trim() || 'Error', msg = firstLine(error.message || '');
    return msg ? `${name}: ${msg}` : `${name}: 未知渲染异常`;
  }
  if (typeof error === 'string') return firstLine(error) || '未知渲染异常';
  if (error && typeof error === 'object') {
    const rec = error as { name?: unknown; message?: unknown };
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const msg = typeof rec.message === 'string' ? firstLine(rec.message) : '';
    if (name && msg) return `${name}: ${msg}`;
    return msg || (name ? `${name}: 未知渲染异常` : '未知渲染异常');
  }
  return '未知渲染异常';
}
