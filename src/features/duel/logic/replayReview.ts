/** 1v1 掉血时间线显式回看的安全区滚动与焦点分流纯逻辑。 */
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
  readonly topbarBottom?: number;
  readonly fallbackNavHeight: number;
  readonly bottomBarTop?: number;
}

export interface ReplayReviewDecision {
  readonly safeTop: number;
  readonly safeBottom: number;
  readonly coreVisible: boolean;
  readonly delta: number;
  readonly shouldScroll: boolean;
}

export function decideReplayReviewScroll(input: ReplayReviewGeometry): ReplayReviewDecision {
  const safeTop = (input.topbarBottom ?? input.fallbackNavHeight) + 8;
  const safeBottom = Math.max(safeTop, (input.bottomBarTop ?? input.viewportHeight) - 8);
  const coreVisible = input.headTop >= safeTop && input.canvasBottom <= safeBottom;
  const delta = input.sectionTop - safeTop;
  return { safeTop, safeBottom, coreVisible, delta, shouldScroll: !coreVisible && Math.abs(delta) > 2 };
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

function visibleFixedBottomBarTop(): number | undefined {
  const tops = Array.from(document.querySelectorAll<HTMLElement>('aside.duel-sticky')).flatMap((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight && (style.position === 'fixed' || style.position === 'sticky') ? [rect.top] : [];
  });
  return tops.length ? Math.min(...tops) : undefined;
}

export function readReplayReviewGeometry(section: HTMLElement): ReplayReviewGeometry {
  const sectionRect = section.getBoundingClientRect();
  const headRect = section.querySelector<HTMLElement>('.br-head')?.getBoundingClientRect();
  const canvasRect = section.querySelector<HTMLElement>('[data-t="replay-stage-canvas"]')?.getBoundingClientRect();
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  const topbarRect = topbar?.isConnected ? topbar.getBoundingClientRect() : undefined;
  const navH = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h'));
  return {
    sectionTop: sectionRect.top,
    headTop: headRect?.top ?? sectionRect.top,
    canvasBottom: canvasRect?.bottom ?? sectionRect.bottom,
    viewportHeight: window.innerHeight,
    topbarBottom: topbarRect && topbarRect.height > 0 ? Math.max(0, topbarRect.bottom) : undefined,
    fallbackNavHeight: Number.isFinite(navH) && navH > 0 ? navH : window.innerWidth > 900 ? 64 : 60,
    bottomBarTop: visibleFixedBottomBarTop(),
  };
}

export function reviewBattleReplaySection(section: HTMLElement, fromKeyboard: boolean): void {
  const decision = decideReplayReviewScroll(readReplayReviewGeometry(section));
  if (decision.shouldScroll) {
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, window.scrollY + decision.delta), behavior: replayReviewScrollBehavior(reduced) });
  }
  const range = section.querySelector<HTMLInputElement>('input.br-range:not(:disabled)');
  const targetKind = chooseReplayReviewFocus({ fromKeyboard, shouldScroll: decision.shouldScroll, rangeAvailable: Boolean(range) });
  const target = targetKind === 'range' ? range : targetKind === 'section' ? section : null;
  target?.focus({ preventScroll: true });
}
