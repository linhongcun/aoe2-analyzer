/** 1v1 掉血时间线显式回看的安全区滚动、焦点分流与主动接管取消。 */
export interface ReplaySeekOptions {
  readonly review?: boolean;
  readonly fromKeyboard?: boolean;
}

export type ReplaySeekHandler = (t: number, options?: ReplaySeekOptions) => void;

export interface ReplayReviewGeometry {
  readonly sectionTop: number;
  readonly headTop: number;
  readonly canvasBottom: number;
  readonly viewportHeight: number;
  readonly rangeTop?: number;
  readonly rangeBottom?: number;
  readonly topbarBottom?: number;
  readonly fallbackNavHeight: number;
  readonly bottomBarTop?: number;
}

export interface ReplayReviewDecision {
  readonly safeTop: number;
  readonly safeBottom: number;
  readonly coreVisible: boolean;
  readonly delta: number;
  readonly scrollDelta: number;
  readonly shouldScroll: boolean;
  readonly rangePrioritized: boolean;
  readonly rangeVisible: boolean | null;
}

const SCROLL_TOLERANCE_PX = 2;
const RANGE_FOCUS_OUTER_PX = 4;
const REVIEW_FOCUS_CLASS = 'br-range-review-focus';

export function decideReplayReviewScroll(
  input: ReplayReviewGeometry,
  { preferRangeVisible = false }: { readonly preferRangeVisible?: boolean } = {},
): ReplayReviewDecision {
  const safeTop = (input.topbarBottom ?? input.fallbackNavHeight) + 8;
  const safeBottom = Math.max(safeTop, (input.bottomBarTop ?? input.viewportHeight) - 8);
  const coreVisible = input.headTop >= safeTop && input.canvasBottom <= safeBottom;
  const delta = input.sectionTop - safeTop;
  let scrollDelta = !coreVisible && Math.abs(delta) > SCROLL_TOLERANCE_PX ? delta : 0;
  let rangePrioritized = false;
  let rangeVisible: boolean | null = null;

  if (preferRangeVisible && input.rangeTop !== undefined && input.rangeBottom !== undefined) {
    const measure = (afterDelta: number) => {
      const top = input.rangeTop! - afterDelta - RANGE_FOCUS_OUTER_PX;
      const bottom = input.rangeBottom! - afterDelta + RANGE_FOCUS_OUTER_PX;
      return { top, bottom, visible: top >= safeTop - SCROLL_TOLERANCE_PX && bottom <= safeBottom + SCROLL_TOLERANCE_PX };
    };
    let rangeBox = measure(scrollDelta);
    const bottomOverflow = rangeBox.bottom - safeBottom;
    if (bottomOverflow > SCROLL_TOLERANCE_PX) {
      scrollDelta += bottomOverflow;
      rangePrioritized = true;
      rangeBox = measure(scrollDelta);
    }
    const rangeOuterHeight = input.rangeBottom - input.rangeTop + RANGE_FOCUS_OUTER_PX * 2;
    const topOverflow = safeTop - rangeBox.top;
    if (topOverflow > SCROLL_TOLERANCE_PX && rangeOuterHeight <= safeBottom - safeTop) {
      scrollDelta -= topOverflow;
      rangePrioritized = true;
      rangeBox = measure(scrollDelta);
    }
    rangeVisible = rangeBox.visible;
  }

  return {
    safeTop,
    safeBottom,
    coreVisible,
    delta,
    scrollDelta,
    shouldScroll: Math.abs(scrollDelta) > SCROLL_TOLERANCE_PX,
    rangePrioritized,
    rangeVisible,
  };
}

export function replayReviewScrollBehavior(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'auto' : 'smooth';
}

export function chooseReplayReviewFocus({
  fromKeyboard, shouldScroll, rangeAvailable,
}: {
  readonly fromKeyboard: boolean; readonly shouldScroll: boolean; readonly rangeAvailable: boolean;
}): 'range' | 'section' | 'none' {
  if (fromKeyboard) return rangeAvailable ? 'range' : 'section';
  return shouldScroll ? 'section' : 'none';
}

export function isReplayReviewTakeoverKey(key: string): boolean {
  return !['Alt', 'CapsLock', 'Control', 'Meta', 'NumLock', 'ScrollLock', 'Shift'].includes(key);
}

function visibleFixedBottomBarTop(): number | undefined {
  const tops = Array.from(document.querySelectorAll<HTMLElement>('aside.duel-sticky')).flatMap((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight && (style.position === 'fixed' || style.position === 'sticky') ? [rect.top] : [];
  });
  return tops.length ? Math.min(...tops) : undefined;
}

export interface ViewportSafeBounds {
  readonly safeTop: number;
  readonly safeBottom: number;
  readonly topbarBottom: number | undefined;
  readonly fallbackNavHeight: number;
  readonly bottomBarTop: number | undefined;
}

export function readReplaySafeBounds(): ViewportSafeBounds {
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topbarRect = topbar?.isConnected ? topbar.getBoundingClientRect() : undefined;
  const navH = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h'));
  const topbarBottom = topbarRect && topbarRect.height > 0 ? Math.max(0, topbarRect.bottom) : undefined;
  const fallbackNavHeight = Number.isFinite(navH) && navH > 0 ? navH : window.innerWidth > 900 ? 64 : 60;
  const bottomBarTop = visibleFixedBottomBarTop();
  const safeTop = (topbarBottom ?? fallbackNavHeight) + 8;
  const safeBottom = Math.max(safeTop, (bottomBarTop ?? window.innerHeight) - 8);
  return { safeTop, safeBottom, topbarBottom, fallbackNavHeight, bottomBarTop };
}

export function readReplayReviewGeometry(section: HTMLElement): ReplayReviewGeometry {
  const sectionRect = section.getBoundingClientRect();
  const headRect = section.querySelector<HTMLElement>('.br-head')?.getBoundingClientRect();
  const canvasRect = section.querySelector<HTMLElement>('[data-t="replay-stage-canvas"]')?.getBoundingClientRect();
  const rangeRect = section.querySelector<HTMLInputElement>('input.br-range:not(:disabled)')?.getBoundingClientRect();
  const bounds = readReplaySafeBounds();
  return {
    sectionTop: sectionRect.top,
    headTop: headRect?.top ?? sectionRect.top,
    canvasBottom: canvasRect?.bottom ?? sectionRect.bottom,
    viewportHeight: window.innerHeight,
    rangeTop: rangeRect?.top,
    rangeBottom: rangeRect?.bottom,
    topbarBottom: bounds.topbarBottom,
    fallbackNavHeight: bounds.fallbackNavHeight,
    bottomBarTop: bounds.bottomBarTop,
  };
}

const focusAssistCleanups = new WeakMap<HTMLInputElement, () => void>();

export function clearReplayRangeFocusAssist(range: HTMLInputElement): void {
  focusAssistCleanups.get(range)?.();
}

export function clearReplayReviewFocus(section: HTMLElement): void {
  section.querySelectorAll<HTMLInputElement>(`input.br-range.${REVIEW_FOCUS_CLASS}`).forEach((range) => clearReplayRangeFocusAssist(range));
}

export function applyReplayRangeFocusAssist(range: HTMLInputElement): void {
  clearReplayRangeFocusAssist(range);
  range.classList.add(REVIEW_FOCUS_CLASS);
  const onBlur = () => {
    range.classList.remove(REVIEW_FOCUS_CLASS);
    range.removeEventListener('blur', onBlur);
    focusAssistCleanups.delete(range);
  };
  range.addEventListener('blur', onBlur, { once: true });
  focusAssistCleanups.set(range, () => {
    range.removeEventListener('blur', onBlur);
    range.classList.remove(REVIEW_FOCUS_CLASS);
    focusAssistCleanups.delete(range);
  });
}

export interface BattleReplayReviewSession {
  cancel(reason?: string): void;
  readonly cancelled: boolean;
  readonly settled: boolean;
}

/** 关联一次显式回看请求；玩家接管、重新选时或当局失效时撤销剩余动作。 */
export function startBattleReplayReview(
  section: HTMLElement,
  fromKeyboard: boolean,
  isReviewCurrent: () => boolean = () => true,
): BattleReplayReviewSession {
  type State = 'pending' | 'running' | 'settled' | 'cancelled';
  let state: State = 'pending';
  let focusRange: HTMLInputElement | null = null;
  let focusTargetKind: ReturnType<typeof chooseReplayReviewFocus> = 'none';
  let ignoreFocusTarget: HTMLElement | null = null;
  let scrollInitiated = false;
  let scrollBehavior: ScrollBehavior = 'auto';
  let targetY = window.scrollY;
  let corrections = 0;
  const frameIds = new Set<number>();

  const cancelFrames = () => {
    frameIds.forEach((id) => cancelAnimationFrame(id));
    frameIds.clear();
  };

  const schedule = (step: () => void) => {
    const id = requestAnimationFrame(() => {
      frameIds.delete(id);
      step();
    });
    frameIds.add(id);
  };

  const removeFocusAssist = (keepWhileRangeFocused: boolean) => {
    if (!focusRange) return;
    if (keepWhileRangeFocused && document.activeElement === focusRange) return;
    clearReplayRangeFocusAssist(focusRange);
  };

  const stopInFlightScroll = () => {
    if (scrollInitiated && scrollBehavior === 'smooth') {
      window.scrollTo({ top: window.scrollY, behavior: 'auto' });
    }
  };

  const cleanupWindowListeners = () => {
    window.removeEventListener('focusin', onTakeoverEvent, true);
    window.removeEventListener('keydown', onTakeoverEvent, true);
    window.removeEventListener('pointerdown', onTakeoverEvent, true);
    window.removeEventListener('touchstart', onTakeoverEvent, true);
    window.removeEventListener('touchmove', onTakeoverEvent, true);
    window.removeEventListener('wheel', onTakeoverEvent, true);
    window.removeEventListener('click', onTakeoverEvent, true);
    window.removeEventListener('input', onTakeoverEvent, true);
    window.removeEventListener('change', onTakeoverEvent, true);
    window.removeEventListener('hashchange', onTakeoverEvent, true);
    window.removeEventListener('popstate', onTakeoverEvent, true);
    window.removeEventListener('pagehide', onTakeoverEvent, true);
  };

  const cancelSession = (_reason = 'cancelled', keepWhileRangeFocused = document.activeElement === focusRange) => {
    void _reason;
    if (state === 'settled' || state === 'cancelled') return;
    state = 'cancelled';
    cleanupWindowListeners();
    cancelFrames();
    stopInFlightScroll();
    removeFocusAssist(keepWhileRangeFocused);
  };

  function onTakeoverEvent(event: Event): void {
    if (state !== 'pending' && state !== 'running') return;
    if (event.type === 'focusin') {
      if (ignoreFocusTarget && event.target === ignoreFocusTarget) {
        ignoreFocusTarget = null;
        return;
      }
      cancelSession('focusin', false);
      return;
    }
    if (event.type === 'keydown' && !isReplayReviewTakeoverKey((event as KeyboardEvent).key)) return;
    cancelSession(event.type, document.activeElement === focusRange);
  }

  const settle = () => {
    if (state !== 'running') return;
    state = 'settled';
    cleanupWindowListeners();
    cancelFrames();
  };

  const reviewStillValid = () => section.isConnected && isReviewCurrent();
  const cancelInvalidReview = () => cancelSession('invalidated', false);

  const currentDecision = () => decideReplayReviewScroll(readReplayReviewGeometry(section), { preferRangeVisible: focusTargetKind === 'range' });

  const clampedTargetY = (deltaY: number) => {
    const docHeight = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
    const maxScrollY = Math.max(0, docHeight - window.innerHeight);
    return Math.min(maxScrollY, Math.max(0, window.scrollY + deltaY));
  };

  const verifyAndFinish = () => {
    if (state !== 'running') return;
    if (!reviewStillValid()) {
      cancelInvalidReview();
      return;
    }
    const decision = currentDecision();
    if (decision.shouldScroll && corrections < 2) {
      const nextTargetY = clampedTargetY(decision.scrollDelta);
      if (Math.abs(nextTargetY - window.scrollY) <= SCROLL_TOLERANCE_PX) {
        settle();
        return;
      }
      corrections += 1;
      targetY = nextTargetY;
      scrollInitiated = true;
      window.scrollTo({ top: targetY, behavior: 'auto' });
      const after = currentDecision();
      if (!after.shouldScroll || Math.abs(clampedTargetY(after.scrollDelta) - window.scrollY) <= SCROLL_TOLERANCE_PX) {
        settle();
        return;
      }
      schedule(verifyAndFinish);
      return;
    }
    settle();
  };

  const watchScroll = () => {
    let lastY = window.scrollY;
    let stationaryFrames = 0;
    const step = () => {
      if (state !== 'running') return;
      if (!reviewStillValid()) {
        cancelInvalidReview();
        return;
      }
      const y = window.scrollY;
      if (Math.abs(y - targetY) <= 1) {
        verifyAndFinish();
        return;
      }
      stationaryFrames = Math.abs(y - lastY) < 0.25 ? stationaryFrames + 1 : 0;
      lastY = y;
      if (stationaryFrames >= 8) {
        verifyAndFinish();
        return;
      }
      schedule(step);
    };
    schedule(step);
  };

  const focusReviewTarget = (range: HTMLInputElement | null) => {
    const target = focusTargetKind === 'range' ? range : focusTargetKind === 'section' ? section : null;
    if (!target) return;
    if (focusTargetKind === 'range' && range) {
      focusRange = range;
      applyReplayRangeFocusAssist(range);
    }
    ignoreFocusTarget = target;
    target.focus({ preventScroll: true });
    queueMicrotask(() => {
      if (ignoreFocusTarget === target) ignoreFocusTarget = null;
    });
    if (focusTargetKind === 'range' && range && document.activeElement !== range) clearReplayRangeFocusAssist(range);
  };

  const begin = () => {
    if (state !== 'pending') return;
    if (!reviewStillValid()) {
      cancelInvalidReview();
      return;
    }
    state = 'running';
    const range = section.querySelector<HTMLInputElement>('input.br-range:not(:disabled)');
    const rangeAvailable = Boolean(range);
    focusTargetKind = fromKeyboard ? chooseReplayReviewFocus({ fromKeyboard, shouldScroll: true, rangeAvailable }) : 'none';
    const decision = decideReplayReviewScroll(readReplayReviewGeometry(section), { preferRangeVisible: focusTargetKind === 'range' });
    if (!fromKeyboard) focusTargetKind = chooseReplayReviewFocus({ fromKeyboard, shouldScroll: decision.shouldScroll, rangeAvailable });
    if (focusTargetKind !== 'range') clearReplayReviewFocus(section);
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollBehavior = replayReviewScrollBehavior(reduced);
    const nextTargetY = decision.shouldScroll ? clampedTargetY(decision.scrollDelta) : window.scrollY;
    const needsScroll = decision.shouldScroll && Math.abs(nextTargetY - window.scrollY) > SCROLL_TOLERANCE_PX;
    if (needsScroll) {
      targetY = nextTargetY;
      scrollInitiated = true;
      window.scrollTo({ top: targetY, behavior: scrollBehavior });
    }
    focusReviewTarget(range ?? null);
    if (!needsScroll) {
      settle();
      return;
    }
    if (scrollBehavior === 'smooth') watchScroll();
    else verifyAndFinish();
  };

  window.addEventListener('focusin', onTakeoverEvent, true);
  window.addEventListener('keydown', onTakeoverEvent, true);
  window.addEventListener('pointerdown', onTakeoverEvent, true);
  window.addEventListener('touchstart', onTakeoverEvent, { capture: true, passive: true });
  window.addEventListener('touchmove', onTakeoverEvent, { capture: true, passive: true });
  window.addEventListener('wheel', onTakeoverEvent, { capture: true, passive: true });
  window.addEventListener('click', onTakeoverEvent, true);
  window.addEventListener('input', onTakeoverEvent, true);
  window.addEventListener('change', onTakeoverEvent, true);
  window.addEventListener('hashchange', onTakeoverEvent, true);
  window.addEventListener('popstate', onTakeoverEvent, true);
  window.addEventListener('pagehide', onTakeoverEvent, true);
  schedule(begin);

  return {
    cancel: (reason = 'cancelled') => cancelSession(reason),
    get cancelled() { return state === 'cancelled'; },
    get settled() { return state === 'settled'; },
  };
}
