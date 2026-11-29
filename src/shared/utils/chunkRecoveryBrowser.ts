import {
  clearChunkReloadMarker,
  decideChunkReload,
  isChunkLoadError,
  isCrossDeployEntryHtml,
  normalizeEntryScriptUrl,
  normalizeHashPath,
  readChunkReloadState,
  type ReloadStorageLike,
} from '../../domain/chunkRecovery';

const DEFAULT_ENTRY_PROBE_TIMEOUT_MS = 4_000;

type CrossDeployProbeStatus = 'cross-deploy' | 'same-entry' | 'no-running-entry' | 'probe-failed';

type CrossDeployRecoveryReason =
  | 'reloaded'
  | 'manual-reloaded'
  | 'not-chunk-error'
  | 'no-running-entry'
  | 'probe-failed'
  | 'same-entry'
  | 'already-retried'
  | 'storage-unavailable'
  | 'aborted';

export interface CrossDeployRecoveryResult {
  recovered: boolean;
  reason: CrossDeployRecoveryReason;
}

export interface CrossDeployRecoveryOptions {
  /** 用户主动点击既有重试按钮触发；证实跨版时先清当前路径旧标记再执行 1 次重载（含隐私模式）。 */
  manual?: boolean;
  /** 获准重载前同步执行（如写入弹窗恢复意图）；抛错不影响重载。 */
  beforeReload?: () => void;
  /** 探针完成后若返回 false（如组件已卸载或弹层已切换），放弃重载。 */
  shouldProceed?: () => boolean;
  /** 仅用于单测或高级调用方注入环境。 */
  win?: Window;
  doc?: Document;
  fetchImpl?: typeof fetch;
  reload?: () => void;
  getStorage?: () => ReloadStorageLike | null;
  now?: () => number;
  timeoutMs?: number;
}

const markedPreloadErrors = new WeakSet<object>();
const inflightProbes = new WeakMap<typeof fetch, Map<string, Promise<CrossDeployProbeStatus>>>();

/** 记录经 Vite vite:preloadError 上报的原始错误对象，便于错误边界与未捕获拒绝识别。 */
export function markPreloadError(error: unknown): void {
  if (typeof error === 'object' && error !== null) {
    markedPreloadErrors.add(error);
  }
}

/** 判断错误是否曾由 Vite vite:preloadError 上报（不受浏览器本地化文案限制）。 */
export function isMarkedPreloadError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && markedPreloadErrors.has(error);
}

/** 判断错误是否属于分包动态加载或 Vite 预加载失败。 */
function isChunkFailure(error: unknown): boolean {
  return isChunkLoadError(error) || isMarkedPreloadError(error);
}

/** 安全读取 sessionStorage，在隐私模式或禁用存储时绝不二次抛错。 */
export function getSafeSessionStorage(win: Window | undefined = typeof window !== 'undefined' ? window : undefined): ReloadStorageLike | null {
  if (!win) return null;
  try {
    return win.sessionStorage;
  } catch {
    return null;
  }
}

/** 获取当前浏览器 hash 路径（保留查询参数）。 */
export function getCurrentHashPath(win: Window | undefined = typeof window !== 'undefined' ? window : undefined): string {
  if (!win) return '#/';
  try {
    return normalizeHashPath(win.location.hash);
  } catch {
    return '#/';
  }
}

function isDevEntryScriptSrc(rawSrc: string): boolean {
  const trimmed = rawSrc.trim();
  return trimmed.startsWith('/@vite/') || trimmed.startsWith('/@react-refresh') || /(?:^|\/)src\/main\.[jt]sx?(?:[?#]|$)/.test(trimmed);
}

/** 读取当前运行文档的入口 `<script type="module" src>` 规范化 URL；Node 单测或 dev 环境返回 null。 */
function getRunningEntryScriptUrl(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined, baseUrl?: string): string | null {
  if (!doc) return null;
  try {
    const resolvedBase = baseUrl ?? doc.baseURI;
    if (!resolvedBase) return null;
    const scripts = doc.querySelectorAll('script[type="module"][src]');
    for (const script of Array.from(scripts)) {
      const rawSrc = script.getAttribute('src')?.trim() ?? '';
      if (!rawSrc || isDevEntryScriptSrc(rawSrc)) continue;
      const normalized = normalizeEntryScriptUrl(rawSrc, resolvedBase);
      if (normalized) return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

function getProbeMap(fetcher: typeof fetch): Map<string, Promise<CrossDeployProbeStatus>> {
  let map = inflightProbes.get(fetcher);
  if (!map) {
    map = new Map();
    inflightProbes.set(fetcher, map);
  }
  return map;
}

/**
 * 发起同源入口文档轻量探针（`cache: 'no-store'`，带超时与并发去重）：
 * 仅 HTTP 200 且新入口脚本 URL 明确不同于当前运行入口脚本时返回 `'cross-deploy'`。
 */
export function probeCrossDeployEntry(options: Pick<CrossDeployRecoveryOptions, 'doc' | 'fetchImpl' | 'timeoutMs'> = {}): Promise<CrossDeployProbeStatus> {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!doc) return Promise.resolve('no-running-entry');
  let baseUri: string;
  try {
    baseUri = doc.baseURI;
  } catch {
    return Promise.resolve('no-running-entry');
  }
  const currentScriptUrl = getRunningEntryScriptUrl(doc, baseUri);
  if (!currentScriptUrl) return Promise.resolve('no-running-entry');

  let entryUrl: string;
  try {
    entryUrl = new URL('./', baseUri).href;
  } catch {
    return Promise.resolve('no-running-entry');
  }

  const fetcher = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetcher) return Promise.resolve('probe-failed');

  const key = `${entryUrl}\0${currentScriptUrl}`;
  const map = getProbeMap(fetcher);
  const existing = map.get(key);
  if (existing) return existing;

  const timeoutMs = options.timeoutMs ?? DEFAULT_ENTRY_PROBE_TIMEOUT_MS;
  const run = (async (): Promise<CrossDeployProbeStatus> => {
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller?.abort();
        resolve('timeout');
      }, timeoutMs);
    });
    try {
      const fetchTask = (async (): Promise<CrossDeployProbeStatus> => {
        const response = await fetcher(entryUrl, {
          cache: 'no-store',
          credentials: 'same-origin',
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (response.status !== 200) return 'probe-failed';
        const html = await response.text();
        return isCrossDeployEntryHtml(html, currentScriptUrl, entryUrl) ? 'cross-deploy' : 'same-entry';
      })();
      // 防止超时先完成时未捕获的 fetchTask 拒绝冒泡。
      fetchTask.catch(() => {});
      const outcome = await Promise.race([fetchTask, timeoutPromise]);
      return outcome === 'timeout' ? 'probe-failed' : outcome;
    } catch {
      return 'probe-failed';
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  })();

  map.set(key, run);
  void run.finally(() => {
    if (map.get(key) === run) map.delete(key);
  });
  return run;
}

/** 同步快速预判是否值得发起跨版探针，避免非分包错误、Node 单测或已拦截状态引入多余微任务与网络请求。 */
function canAttemptCrossDeployRecovery(
  error: unknown,
  options: Pick<CrossDeployRecoveryOptions, 'manual' | 'win' | 'doc' | 'getStorage' | 'now'> = {},
): boolean {
  if (!isChunkFailure(error)) return false;
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!getRunningEntryScriptUrl(doc)) return false;
  if (!options.manual) {
    const win = options.win ?? (typeof window !== 'undefined' ? window : undefined);
    const storage = options.getStorage ? options.getStorage() : getSafeSessionStorage(win);
    const now = options.now ? options.now() : Date.now();
    if (readChunkReloadState(storage, getCurrentHashPath(win), now) !== 'none') return false;
  }
  return true;
}

/**
 * 全站共享跨版分包失效恢复流程（Issue 1669）：
 * 仅对分包/预加载错误探测入口文档；仅确认跨版时走 30s 同路径防死循环守卫并单次重载。
 */
export async function tryRecoverCrossDeployChunkError(error: unknown, options: CrossDeployRecoveryOptions = {}): Promise<CrossDeployRecoveryResult> {
  if (!isChunkFailure(error)) return { recovered: false, reason: 'not-chunk-error' };
  const win = options.win ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : undefined);
  const manual = options.manual === true;
  const resolveStorage = () => (options.getStorage ? options.getStorage() : getSafeSessionStorage(win));
  const resolveNow = () => (options.now ? options.now() : Date.now());

  if (!manual) {
    const state = readChunkReloadState(resolveStorage(), getCurrentHashPath(win), resolveNow());
    if (state !== 'none') return { recovered: false, reason: state };
  }

  const probe = await probeCrossDeployEntry({ doc, fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs });
  if (probe !== 'cross-deploy') return { recovered: false, reason: probe };
  if (options.shouldProceed && !options.shouldProceed()) return { recovered: false, reason: 'aborted' };

  const decision = decideChunkReload(resolveStorage(), getCurrentHashPath(win), resolveNow(), { manual });
  if (!decision.shouldReload) return { recovered: false, reason: decision.reason };

  try {
    options.beforeReload?.();
  } catch {
    /* 恢复意图写入失败不得阻断跨版重载。 */
  }

  const doReload = options.reload ?? (win ? () => win.location.reload() : undefined);
  if (!doReload) return { recovered: false, reason: 'no-running-entry' };
  doReload();
  return { recovered: true, reason: manual ? 'manual-reloaded' : 'reloaded' };
}

/**
 * 供业务 `.catch()` 动态 import 边界统一调用：
 * - 非分包错误、无运行入口脚本（如 Node 单测/dev）或自动模式已受防循环/隐私模式拦截时，同步进入 onFallback；
 * - 需探针时保持既有 pending 态等待确认，未触发重载时才调用 onFallback。
 */
export function handleDynamicImportError(error: unknown, onFallback: () => void, options: CrossDeployRecoveryOptions = {}): void {
  if (!canAttemptCrossDeployRecovery(error, options)) {
    onFallback();
    return;
  }
  void tryRecoverCrossDeployChunkError(error, options).then((result) => {
    if (!result.recovered) onFallback();
  });
}

/** 既有整页刷新重试按钮在手动点击时先清理防循环标记再重载。 */
export function reloadAfterManualReset(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
  getStorage: () => ReloadStorageLike | null = () => getSafeSessionStorage(win),
): void {
  clearChunkReloadMarker(getStorage());
  win?.location.reload();
}

/**
 * 监听 Vite 分包预加载失败事件（Issue 1278 / Issue 1669）：
 * - 当事件携带 payload 时，仅标记该错误并放行由调用方接管：
 *   1) 业务页面自带 `.catch()` 的数据/组件分包经共享跨版探针区分跨版 404 与断网/同版瞬断；
 *   2) 未由业务捕获的 `React.lazy()` 路由/组件分包错误直达 ErrorBoundary，执行同路径 30s 单次自动重载或降级到中文恢复界面；
 *   3) React 树外的未捕获动态 import 拒绝由 `unhandledrejection` 兜底触发单次重载。
 * - 当事件不带 payload（直接派发的 `vite:preloadError` 信号）时，立即按单次防循环规则安全重载。
 */
export function installPreloadErrorRecovery(
  win: Window = window,
  reload: () => void = () => win.location.reload(),
  getStorage: () => ReloadStorageLike | null = () => getSafeSessionStorage(win),
): () => void {
  const tryReload = (event: Event) => {
    const decision = decideChunkReload(getStorage(), getCurrentHashPath(win));
    if (decision.shouldReload) {
      event.preventDefault();
      reload();
    }
  };
  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (payload !== undefined) {
      markPreloadError(payload);
      return;
    }
    tryReload(event);
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (isMarkedPreloadError(event.reason)) {
      tryReload(event);
    }
  };
  win.addEventListener('vite:preloadError', onPreloadError);
  win.addEventListener('unhandledrejection', onUnhandledRejection);
  return () => {
    win.removeEventListener('vite:preloadError', onPreloadError);
    win.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
