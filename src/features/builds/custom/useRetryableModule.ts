/**
 * 可重试异步分包加载 Hook（issue 2620）：
 * 1) 绕开模块级 React.lazy 永久缓存拒绝态；
 * 2) 重试时为同源失败 .js 分包追加 ?retry=N，绕开浏览器 ES 模块映射的失败缓存；
 * 3) 保留 issue 1669 跨版分包失效探测，并配合独立 LazyBoundary 隔离渲染异常。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';

export type RetryableModuleStatus = 'idle' | 'loading' | 'ready' | 'error';

const JS_URL_RE = /https?:\/\/[^\s'")]+?\.js(?:\?[^\s'")]*)?/i;

function resolveSameOriginChunkUrl(candidate: string, chunkPattern?: RegExp): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = new URL(candidate, window.location.href);
    if (parsed.origin !== window.location.origin) return null;
    if (chunkPattern && !chunkPattern.test(parsed.pathname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function extractFailedChunkUrl(error: unknown, chunkPattern?: RegExp): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = message ? JS_URL_RE.exec(message) : null;
  if (match?.[0]) {
    const resolved = resolveSameOriginChunkUrl(match[0], chunkPattern);
    if (resolved) return resolved;
  }
  if (chunkPattern && typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
    const entries = performance.getEntriesByType('resource');
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const name = entries[i]?.name;
      if (!name) continue;
      const resolved = resolveSameOriginChunkUrl(name, chunkPattern);
      if (resolved) return resolved;
    }
  }
  return null;
}

function withRetryQuery(rawUrl: string, attempt: number): string {
  const parsed = new URL(rawUrl);
  parsed.searchParams.set('retry', String(attempt));
  return parsed.href;
}

export function useRetryableModule<T>(params: {
  readonly enabled: boolean;
  readonly loader: () => Promise<T>;
  readonly chunkPattern?: RegExp;
}) {
  const { enabled, loader, chunkPattern } = params;
  const loaderRef = useRef(loader);
  const patternRef = useRef(chunkPattern);
  const failedUrlRef = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ readonly status: RetryableModuleStatus; readonly mod: T | null }>({
    status: 'idle',
    mod: null,
  });

  useEffect(() => {
    loaderRef.current = loader;
    patternRef.current = chunkPattern;
  }, [loader, chunkPattern]);

  const status = state.status;
  useEffect(() => {
    if (!enabled || state.mod !== null || status === 'error') return;
    let live = true;
    const targetUrl = attempt > 0 ? failedUrlRef.current : null;
    const loadPromise: Promise<T> = targetUrl
      ? (import(/* @vite-ignore */ withRetryQuery(targetUrl, attempt)) as Promise<T>)
      : loaderRef.current();
    loadPromise
      .then((mod) => {
        if (!live) return;
        failedUrlRef.current = null;
        setState({ status: 'ready', mod });
      })
      .catch((error: unknown) => {
        if (!live) return;
        const captured = extractFailedChunkUrl(error, patternRef.current);
        if (captured) failedUrlRef.current = captured;
        handleDynamicImportError(
          error,
          () => {
            if (live) setState({ status: 'error', mod: null });
          },
          { manual: attempt > 0, shouldProceed: () => live },
        );
      });
    return () => {
      live = false;
    };
  }, [enabled, attempt, status, state.mod]);

  const retry = useCallback(() => {
    setState({ status: 'loading', mod: null });
    setAttempt((n) => n + 1);
  }, []);

  const markError = useCallback(() => {
    setState({ status: 'error', mod: null });
  }, []);

  const resetIfError = useCallback(() => {
    setState((prev) => (prev.status === 'error' ? { status: 'idle', mod: null } : prev));
    setAttempt((n) => (status === 'error' ? n + 1 : n));
  }, [status]);

  return {
    status: state.mod !== null ? ('ready' as const) : enabled && status === 'idle' ? ('loading' as const) : status,
    mod: state.mod,
    attempt,
    retry,
    markError,
    resetIfError,
  };
}
