/** 壳层可取消滚动执行器：统一处理无锚点冷温回顶与历史滚位稳定恢复。 */
import { clampRestoredScrollY } from '../../domain/routeScroll';
import { hasPendingLoadIndicator, isMainShowingLoading } from './portalDom';
import { cleanupShellSession, type ShellSessionState } from './routeScrollStorage';

const RESET_TOP_LOAD_TIMEOUT_MS = 1500;
const DEFERRED_LANDED_SAMPLE_TIMEOUT_MS = 10_000;
const RESTORE_QUIET_MS = 180;
const RESTORE_SHORT_PAGE_QUIET_MS = 450;
const RESTORE_TIMEOUT_MS = 3500;

export interface DeferredLandedSampleOptions {
  readonly getMain: () => HTMLElement | null;
  readonly isValid: () => boolean;
  readonly onLanded: () => void;
}

/** 分包慢于 1500ms 回顶写入上限时，仅挂载只读一次性落点采样观察器（零 scrollTo、到期或就绪即销毁）。 */
export function startDeferredLandedSampleObserver(opts: DeferredLandedSampleOptions): () => void {
  let done = false;
  let rafId: number | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;

  const cleanup = () => {
    if (done) return;
    done = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    observer?.disconnect();
    observer = null;
  };

  const check = () => {
    if (done) return;
    if (!opts.isValid()) {
      cleanup();
      return;
    }
    if (!isMainShowingLoading(opts.getMain())) {
      cleanup();
      opts.onLanded();
    }
  };

  const main = opts.getMain();
  if (!opts.isValid()) return cleanup;
  if (!isMainShowingLoading(main)) {
    cleanup();
    opts.onLanded();
    return cleanup;
  }

  if (typeof MutationObserver === 'function' && main) {
    observer = new MutationObserver(() => {
      if (done) return;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        check();
      });
    });
    observer.observe(main, { childList: true, subtree: true });
  }
  timeoutId = setTimeout(cleanup, DEFERRED_LANDED_SAMPLE_TIMEOUT_MS);
  return cleanup;
}

/** 立即记录有效落点，或若仍在加载则挂载一次性只读落点采样观察器（不覆盖已有记录）。 */
export function recordLandedOrDefer(opts: {
  readonly getMain: () => HTMLElement | null;
  readonly isValid: () => boolean;
  readonly recordOnceIfMissing: () => void;
  readonly registerCleanup: (cleanup: () => void) => void;
  readonly clearCleanup: () => void;
}): void {
  if (!opts.isValid()) return;
  if (!isMainShowingLoading(opts.getMain())) {
    opts.recordOnceIfMissing();
    return;
  }
  opts.clearCleanup();
  const cleanup = startDeferredLandedSampleObserver({
    getMain: opts.getMain,
    isValid: opts.isValid,
    onLanded: () => {
      opts.clearCleanup();
      if (opts.isValid() && !isMainShowingLoading(opts.getMain())) {
        opts.recordOnceIfMissing();
      }
    },
  });
  opts.registerCleanup(cleanup);
}

export interface ScrollRunnerHooks {
  readonly seq: number;
  readonly main: HTMLElement | null;
  readonly getMain: () => HTMLElement | null;
  readonly isCancelled: () => boolean;
  readonly isClaimed: () => boolean;
  readonly isActiveSession: (session: ShellSessionState) => boolean;
  readonly onSessionCreated: (session: ShellSessionState) => void;
  readonly clearActiveSession: (session: ShellSessionState) => void;
  readonly onCompleted: (recordLanded?: boolean) => void;
  readonly onUnlockCapture: () => void;
}

/** 执行可取消的回顶会话；非加载态且已在顶时零开销快路径直返 null。 */
export function startResetTopSession(hooks: ScrollRunnerHooks): ShellSessionState | null {
  const { seq, main, getMain, isCancelled, isClaimed, isActiveSession, onSessionCreated, clearActiveSession, onCompleted, onUnlockCapture } = hooks;
  const loading = isMainShowingLoading(main);
  if (!loading && window.scrollY <= 0) {
    onCompleted(true);
    onUnlockCapture();
    return null;
  }

  const session: ShellSessionState = {
    active: true,
    seq,
    rafId: null,
    timeoutId: null,
    quietTimerId: null,
    resizeObserver: null,
    mutationObserver: null,
  };

  const finishReset = (fromTimeout: boolean) => {
    if (!session.active || !isActiveSession(session)) return;
    clearActiveSession(session);
    cleanupShellSession(session);
    if (!isCancelled() && !isClaimed()) {
      const stillLoading = isMainShowingLoading(getMain());
      // 1500ms 超时且仍在加载时停止一切迟到回顶写入，仅交由只读落点采样在就绪后补记
      if (!fromTimeout || !stillLoading) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      onCompleted(true);
    }
    onUnlockCapture();
  };

  if (!loading) {
    // 同步立即回顶，确保调用方只需持有已结束语义
    if (!isCancelled() && !isClaimed()) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      onCompleted(true);
    }
    onUnlockCapture();
    return null;
  }

  const checkReady = () => {
    if (!session.active || isCancelled() || isClaimed()) {
      if (isActiveSession(session)) clearActiveSession(session);
      cleanupShellSession(session);
      onUnlockCapture();
      return;
    }
    if (!isMainShowingLoading(getMain())) finishReset(false);
  };

  // 先注册活动会话，再挂载观察器与定时器
  onSessionCreated(session);
  if (typeof MutationObserver === 'function' && main) {
    session.mutationObserver = new MutationObserver(() => {
      if (session.rafId !== null) cancelAnimationFrame(session.rafId);
      session.rafId = requestAnimationFrame(() => {
        session.rafId = null;
        checkReady();
      });
    });
    session.mutationObserver.observe(main, { childList: true, subtree: true });
  }
  session.timeoutId = setTimeout(() => finishReset(true), RESET_TOP_LOAD_TIMEOUT_MS);
  return session;
}

/** 执行可取消的历史滚位恢复会话（覆盖 savedY <= 1 与 savedY > 1）。 */
export function startRestoreHistorySession(savedY: number, hooks: ScrollRunnerHooks): ShellSessionState {
  const { seq, main, getMain, isCancelled, isClaimed, isActiveSession, onSessionCreated, clearActiveSession, onCompleted, onUnlockCapture } = hooks;
  const session: ShellSessionState = {
    active: true,
    seq,
    rafId: null,
    timeoutId: null,
    quietTimerId: null,
    resizeObserver: null,
    mutationObserver: null,
  };

  const abortIfInvalid = (): boolean => {
    if (!session.active || isCancelled() || isClaimed()) {
      if (isActiveSession(session)) clearActiveSession(session);
      cleanupShellSession(session);
      onUnlockCapture();
      return true;
    }
    return false;
  };

  const applyAndFinish = () => {
    if (!session.active || !isActiveSession(session)) return;
    clearActiveSession(session);
    cleanupShellSession(session);
    if (!isCancelled() && !isClaimed()) {
      const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const targetY = clampRestoredScrollY(savedY, maxScrollY);
      if (Math.abs(window.scrollY - targetY) > 0.5) window.scrollTo({ top: targetY, behavior: 'instant' });
      onCompleted();
    }
    onUnlockCapture();
  };

  const startMeasure = () => {
    if (abortIfInvalid()) return;
    session.mutationObserver?.disconnect();
    session.mutationObserver = null;
    if (savedY <= 1) {
      applyAndFinish();
      return;
    }
    let lastHeight = -1;
    let stableFrames = 0;
    let lastChangeAt = performance.now();
    const measure = () => {
      if (abortIfInvalid()) return;
      const height = document.documentElement.scrollHeight;
      const maxScrollY = Math.max(0, height - window.innerHeight);
      const now = performance.now();
      if (lastHeight >= 0 && Math.abs(height - lastHeight) < 1) stableFrames += 1;
      else {
        stableFrames = 0;
        lastChangeAt = now;
      }
      lastHeight = height;
      const quietMs = now - lastChangeAt;
      if (maxScrollY >= savedY - 2 && (stableFrames >= 2 || quietMs >= RESTORE_QUIET_MS)) {
        applyAndFinish();
        return;
      }
      if (!hasPendingLoadIndicator(getMain()) && quietMs >= RESTORE_SHORT_PAGE_QUIET_MS) {
        applyAndFinish();
        return;
      }
      session.rafId = requestAnimationFrame(measure);
    };
    if (typeof ResizeObserver === 'function') {
      session.resizeObserver = new ResizeObserver(() => {
        stableFrames = 0;
        lastChangeAt = performance.now();
      });
      const curMain = getMain();
      if (curMain) session.resizeObserver.observe(curMain);
      session.resizeObserver.observe(document.body);
    }
    measure();
  };

  const waitForContent = () => {
    if (abortIfInvalid()) return;
    if (!isMainShowingLoading(getMain())) {
      startMeasure();
      return;
    }
    session.rafId = requestAnimationFrame(waitForContent);
  };

  // 先注册活动会话，避免已就绪内容在同步完成时因身份未登记被吞掉而退回 3.5s 超时
  onSessionCreated(session);
  if (typeof MutationObserver === 'function' && main) {
    session.mutationObserver = new MutationObserver(() => {
      if (!session.active) return;
      if (session.rafId !== null) cancelAnimationFrame(session.rafId);
      session.rafId = requestAnimationFrame(waitForContent);
    });
    session.mutationObserver.observe(main, { childList: true, subtree: true });
  }
  session.timeoutId = setTimeout(applyAndFinish, RESTORE_TIMEOUT_MS);
  waitForContent();
  return session;
}
