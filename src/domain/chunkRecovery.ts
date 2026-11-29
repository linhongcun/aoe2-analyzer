export const CHUNK_RELOAD_STORAGE_KEY = 'aoe2-chunk-reload';
export const CHUNK_RELOAD_WINDOW_MS = 30_000;
export const BONUS_DIALOG_RECOVERY_STORAGE_KEY = 'aoe2-bonus-dialog-recovery';
export const BONUS_DIALOG_RECOVERY_WINDOW_MS = 30_000;

export interface ReloadStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ChunkReloadRecord {
  path: string;
  ts: number;
}

export interface BonusDialogRecoveryIntent {
  civ: string;
  bonusId: string;
  scrollY: number;
  ts: number;
}

type BonusDialogRecoveryPeekResult = { status: 'empty' } | { status: 'discard' } | { status: 'matched'; intent: BonusDialogRecoveryIntent };

export type ChunkReloadState = 'none' | 'already-retried' | 'storage-unavailable';

export type ChunkReloadDecision =
  | { shouldReload: true; reason: 'first-attempt' | 'manual-retry'; path: string }
  | { shouldReload: false; reason: 'already-retried' | 'storage-unavailable'; path: string };

const CHUNK_ERROR_PATTERNS: readonly RegExp[] = [
  /ChunkLoadError/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Unable to preload CSS/i,
  /Loading (?:CSS )?chunk [\w-]+ failed/i,
];

const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const SCRIPT_OPEN_TAG_RE = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const HTML_ATTR_RE = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function isViteClientScript(rawSrc: string): boolean {
  return rawSrc.startsWith('/@vite/') || rawSrc.startsWith('/@react-refresh');
}

/** 从入口 HTML 文档提取首个应用入口 `<script type="module" src="...">` 的原始 src 属性。 */
export function extractEntryModuleScriptSrc(html: string): string | null {
  if (typeof html !== 'string' || !html.trim()) return null;
  const cleaned = html.replace(HTML_COMMENT_RE, '');
  SCRIPT_OPEN_TAG_RE.lastIndex = 0;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = SCRIPT_OPEN_TAG_RE.exec(cleaned)) !== null) {
    const attrText = tagMatch[1] ?? '';
    let typeValue = '';
    let srcValue = '';
    HTML_ATTR_RE.lastIndex = 0;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = HTML_ATTR_RE.exec(attrText)) !== null) {
      const name = attrMatch[1]?.toLowerCase() ?? '';
      const rawValue = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      if (name === 'type') typeValue = rawValue.trim().toLowerCase();
      else if (name === 'src') srcValue = rawValue.replace(/&amp;/gi, '&').trim();
    }
    if (typeValue === 'module' && srcValue && !isViteClientScript(srcValue)) {
      return srcValue;
    }
  }
  return null;
}

/** 基于站点入口 baseUrl 规范化同源入口脚本 URL（兼容相对路径与绝对 URL）。 */
export function normalizeEntryScriptUrl(rawSrc: string | null | undefined, baseUrl: string): string | null {
  if (typeof rawSrc !== 'string' || typeof baseUrl !== 'string') return null;
  const trimmedSrc = rawSrc.trim();
  const trimmedBase = baseUrl.trim();
  if (!trimmedSrc || !trimmedBase) return null;
  try {
    const base = new URL(trimmedBase);
    if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
    const resolved = new URL(trimmedSrc, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    if (resolved.origin !== base.origin) return null;
    resolved.hash = '';
    return resolved.href;
  } catch {
    return null;
  }
}

/** 比对新拉取的入口 HTML 与当前运行入口脚本 URL，仅当两者均合法且明确不同才判定为跨版部署。 */
export function isCrossDeployEntryHtml(html: string, currentScriptUrl: string | null | undefined, baseUrl: string): boolean {
  const current = normalizeEntryScriptUrl(currentScriptUrl, baseUrl);
  if (!current) return false;
  const nextSrc = extractEntryModuleScriptSrc(html);
  if (!nextSrc) return false;
  const next = normalizeEntryScriptUrl(nextSrc, baseUrl);
  if (!next) return false;
  return next !== current;
}

/** 归一化 hash 路由地址，保留查询参数；空或仅 # 统一记作 #/。 */
export function normalizeHashPath(hash: string): string {
  const trimmed = hash.trim();
  if (!trimmed || trimmed === '#') return '#/';
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

/** 识别 Vite / 浏览器动态 import 与分包加载失败错误。 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  let name = '';
  let message = '';
  if (typeof error === 'string') {
    message = error;
  } else if (typeof error === 'object') {
    const rec = error as { name?: unknown; message?: unknown };
    if (typeof rec.name === 'string') name = rec.name;
    if (typeof rec.message === 'string') message = rec.message;
  }
  if (name === 'ChunkLoadError') return true;
  const combined = `${name} ${message}`.trim();
  if (!combined) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(combined));
}

function parseReloadRecord(raw: string | null): ChunkReloadRecord | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { path, ts } = parsed as { path?: unknown; ts?: unknown };
    if (typeof path !== 'string' || typeof ts !== 'number' || !Number.isFinite(ts)) return null;
    return { path: normalizeHashPath(path), ts };
  } catch {
    return null;
  }
}

function isActiveRetryRecord(record: ChunkReloadRecord | null, path: string, now: number): boolean {
  if (!record || record.path !== path) return false;
  const elapsed = now - record.ts;
  return elapsed >= 0 && elapsed < CHUNK_RELOAD_WINDOW_MS;
}

/** 只读检查当前路径在短时间窗口内是否已自动重载过，或存储不可用。 */
export function readChunkReloadState(storage: ReloadStorageLike | null | undefined, hash: string, now = Date.now()): ChunkReloadState {
  if (!storage) return 'storage-unavailable';
  const path = normalizeHashPath(hash);
  try {
    const record = parseReloadRecord(storage.getItem(CHUNK_RELOAD_STORAGE_KEY));
    return isActiveRetryRecord(record, path, now) ? 'already-retried' : 'none';
  } catch {
    return 'storage-unavailable';
  }
}

/**
 * 判定遇到分包加载失败时是否允许执行一次安全重载。
 * - 自动模式：同路径在 30 秒内只自动重载 1 次；存储不可用时安全降级为不重载。
 * - 手动重试模式（manual: true，需由探针证实跨版后调用）：先清除当前路径旧标记并放行 1 次重载（含隐私模式）。
 */
export function decideChunkReload(
  storage: ReloadStorageLike | null | undefined,
  hash: string,
  now = Date.now(),
  options: { manual?: boolean } = {},
): ChunkReloadDecision {
  const path = normalizeHashPath(hash);
  if (options.manual) {
    clearChunkReloadMarker(storage);
    return { shouldReload: true, reason: 'manual-retry', path };
  }
  if (!storage) return { shouldReload: false, reason: 'storage-unavailable', path };
  try {
    const record = parseReloadRecord(storage.getItem(CHUNK_RELOAD_STORAGE_KEY));
    if (isActiveRetryRecord(record, path, now)) {
      return { shouldReload: false, reason: 'already-retried', path };
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, JSON.stringify({ path, ts: now }));
    return { shouldReload: true, reason: 'first-attempt', path };
  } catch {
    return { shouldReload: false, reason: 'storage-unavailable', path };
  }
}

/**
 * 清理自动重载标记：
 * - 不传 hash 时无条件清理（用户手动点击刷新、手动重试跨版或返回首页）；
 * - 传入当前 hash 时，仅清理已过期、损坏或属于其他路径的旧标记；
 *   当前路径处于 30 秒防循环窗口内的活跃标记必须保留，防止路由壳/元数据提交后、页内嵌套懒加载分包继续 404 时陷入死循环。
 */
export function clearChunkReloadMarker(storage: ReloadStorageLike | null | undefined, hash?: string, now = Date.now()): boolean {
  if (!storage) return false;
  try {
    if (hash === undefined) {
      storage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
      return true;
    }
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (raw === null) return false;
    const record = parseReloadRecord(raw);
    const path = normalizeHashPath(hash);
    if (!record || record.path !== path || now - record.ts >= CHUNK_RELOAD_WINDOW_MS || now - record.ts < 0) {
      storage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** 序列化文明加成弹窗一次性恢复意图（Issue 1669）。 */
export function serializeBonusDialogRecoveryIntent(intent: BonusDialogRecoveryIntent): string | null {
  const civ = typeof intent.civ === 'string' ? intent.civ.trim() : '';
  const bonusId = typeof intent.bonusId === 'string' ? intent.bonusId.trim() : '';
  if (!civ || !bonusId || !Number.isFinite(intent.scrollY) || !Number.isFinite(intent.ts)) return null;
  const scrollY = Math.max(0, Math.round(intent.scrollY));
  return JSON.stringify({ civ, bonusId, scrollY, ts: intent.ts });
}

/** 解析文明加成弹窗一次性恢复意图；损坏、缺字段或非有限数字返回 null。 */
export function parseBonusDialogRecoveryIntent(raw: string | null): BonusDialogRecoveryIntent | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { civ, bonusId, scrollY, ts } = parsed as { civ?: unknown; bonusId?: unknown; scrollY?: unknown; ts?: unknown };
    if (
      typeof civ !== 'string' ||
      !civ.trim() ||
      typeof bonusId !== 'string' ||
      !bonusId.trim() ||
      typeof scrollY !== 'number' ||
      !Number.isFinite(scrollY) ||
      scrollY < 0 ||
      typeof ts !== 'number' ||
      !Number.isFinite(ts)
    ) {
      return null;
    }
    return { civ: civ.trim(), bonusId: bonusId.trim(), scrollY: Math.round(scrollY), ts };
  } catch {
    return null;
  }
}

/** 校验恢复意图是否属于当前文明且仍在 30 秒 TTL 窗口内。 */
export function isValidBonusDialogRecoveryIntent(intent: BonusDialogRecoveryIntent | null, civ: string, now = Date.now()): intent is BonusDialogRecoveryIntent {
  if (!intent || intent.civ !== civ) return false;
  const elapsed = now - intent.ts;
  return elapsed >= 0 && elapsed < BONUS_DIALOG_RECOVERY_WINDOW_MS;
}

/** 在跨版重载前写入一次性弹窗恢复意图；存储不可用时静默返回 false 不抛异常。 */
export function saveBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined,
  intent: Omit<BonusDialogRecoveryIntent, 'ts'>,
  now = Date.now(),
): boolean {
  if (!storage) return false;
  const serialized = serializeBonusDialogRecoveryIntent({ ...intent, ts: now });
  if (!serialized) return false;
  try {
    storage.setItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

/** 清除弹窗恢复意图（用于一次性消费或丢弃失效记录）。 */
export function clearBonusDialogRecoveryIntent(storage: ReloadStorageLike | null | undefined): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function hasBonusId(validBonusIds: ReadonlySet<string> | readonly string[], bonusId: string): boolean {
  return Array.isArray(validBonusIds) ? validBonusIds.includes(bonusId) : (validBonusIds as ReadonlySet<string>).has(bonusId);
}

/** 只读检查弹窗恢复意图（便于 React StrictMode 惰性初始化不丢失状态，由提交期 effect 统一清理）。 */
export function peekBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined,
  civ: string,
  validBonusIds: ReadonlySet<string> | readonly string[],
  now = Date.now(),
): BonusDialogRecoveryPeekResult {
  if (!storage) return { status: 'empty' };
  try {
    const raw = storage.getItem(BONUS_DIALOG_RECOVERY_STORAGE_KEY);
    if (raw === null) return { status: 'empty' };
    const intent = parseBonusDialogRecoveryIntent(raw);
    if (!isValidBonusDialogRecoveryIntent(intent, civ, now) || !hasBonusId(validBonusIds, intent.bonusId)) {
      return { status: 'discard' };
    }
    return { status: 'matched', intent };
  } catch {
    return { status: 'empty' };
  }
}

/** 一次性读取并移除弹窗恢复意图；损坏、过期、跨文明或条目不存在时静默丢弃并返回 null。 */
export function consumeBonusDialogRecoveryIntent(
  storage: ReloadStorageLike | null | undefined,
  civ: string,
  validBonusIds: ReadonlySet<string> | readonly string[],
  now = Date.now(),
): BonusDialogRecoveryIntent | null {
  const peeked = peekBonusDialogRecoveryIntent(storage, civ, validBonusIds, now);
  if (peeked.status === 'empty') return null;
  clearBonusDialogRecoveryIntent(storage);
  return peeked.status === 'matched' ? peeked.intent : null;
}

/** 生成简洁的单行排障摘要，避免向玩家暴露冗长堆栈。 */
export function formatErrorDetail(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name.trim() || 'Error';
    const firstLine = (error.message || '').split(/\r?\n/)[0]?.trim() ?? '';
    return firstLine ? `${name}: ${firstLine}` : `${name}: 未知渲染异常`;
  }
  if (typeof error === 'string') {
    const firstLine = error.split(/\r?\n/)[0]?.trim() ?? '';
    return firstLine || '未知渲染异常';
  }
  if (error && typeof error === 'object') {
    const rec = error as { name?: unknown; message?: unknown };
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const msg = typeof rec.message === 'string' ? (rec.message.split(/\r?\n/)[0]?.trim() ?? '') : '';
    if (name && msg) return `${name}: ${msg}`;
    if (msg) return msg;
    if (name) return `${name}: 未知渲染异常`;
  }
  return '未知渲染异常';
}
