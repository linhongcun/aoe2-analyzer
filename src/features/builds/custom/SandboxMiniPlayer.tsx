import { useEffect, useRef, useState } from 'react';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { Icon } from '../../../shared/ui/Icon';
import { resolveSandboxMiniPlayerVisibility, sandboxMiniPlayIcon, sandboxMiniPlayLabel } from './sandboxMiniPlayerModel';
import { useSandboxStepAvailability } from './SandboxResultTimePlayer';
import type { SandboxReadingState } from './useSandboxReadingState';

const INPUT_FOCUS_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

function hasVisibleDialog(): boolean {
  for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')) {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') continue;
    if (el.getClientRects().length > 0) return true;
  }
  return false;
}

function containsOverlayNode(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return Boolean(
    node.matches('[role="dialog"], [role="alertdialog"], .cbo-summary-sheet-root') ||
    node.querySelector('[role="dialog"], [role="alertdialog"], .cbo-summary-sheet-root'),
  );
}

function readMiniVisibility(eligible: boolean): boolean {
  if (!eligible) return false;
  const player = document.querySelector<HTMLElement>('[data-testid="sbx-time-player"]');
  const panel = document.querySelector<HTMLElement>('#sbx-panel-animation');
  const midGrid = document.querySelector<HTMLElement>('.sbx-base-mid-grid');
  const topbar = document.querySelector<HTMLElement>('header.topbar');
  if (!player || !panel || !midGrid || !topbar) return false;
  const active = document.activeElement;
  const inputFocused = active instanceof HTMLElement && active.matches(INPUT_FOCUS_SELECTOR);
  return resolveSandboxMiniPlayerVisibility({
    eligible,
    viewportWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    playerBottom: player.getBoundingClientRect().bottom,
    topbarBottom: topbar.getBoundingClientRect().bottom,
    midGridTop: midGrid.getBoundingClientRect().top,
    panelBottom: panel.getBoundingClientRect().bottom,
    overlayOpen: hasVisibleDialog(),
    inputFocused,
  });
}

export interface SandboxMiniPlayerBarProps {
  readonly clock: string;
  readonly playLabel: '播放' | '暂停' | '重播';
  readonly canPlay: boolean;
  readonly canStepPrev: boolean;
  readonly canStepNext: boolean;
  readonly onStepPrev: () => void;
  readonly onStepNext: () => void;
  readonly onTogglePlay: () => void;
  readonly onReturnToPlayer: () => void;
}

export function SandboxMiniPlayerBar({
  clock,
  playLabel,
  canPlay,
  canStepPrev,
  canStepNext,
  onStepPrev,
  onStepNext,
  onTogglePlay,
  onReturnToPlayer,
}: SandboxMiniPlayerBarProps) {
  return (
    <div className="sbx-mini-player" data-testid="sbx-mini-player" role="group" aria-label="方案回看">
      <span className="sbx-mini-clock num nw" data-testid="sbx-mini-clock" aria-label={`当前时刻 ${clock}`}>
        {clock}
      </span>
      <button type="button" className="sbx-mini-btn" data-testid="sbx-mini-prev" disabled={!canStepPrev} onClick={onStepPrev}>
        上一步
      </button>
      <button type="button" className="sbx-mini-btn is-primary" data-testid="sbx-mini-play" disabled={!canPlay} aria-label={playLabel} onClick={onTogglePlay}>
        <Icon name={sandboxMiniPlayIcon(playLabel)} />
        <span className="sr-only">{playLabel}</span>
      </button>
      <button type="button" className="sbx-mini-btn" data-testid="sbx-mini-next" disabled={!canStepNext} onClick={onStepNext}>
        下一步
      </button>
      <button type="button" className="sbx-mini-btn sbx-mini-return" data-testid="sbx-mini-return" onClick={onReturnToPlayer}>
        <Icon name="arrow-up" />
        <span>回主时间轴</span>
      </button>
    </div>
  );
}

export function SandboxMiniPlayer({
  reading,
  canPlay,
  eligible,
}: {
  readonly reading: SandboxReadingState;
  readonly canPlay: boolean;
  readonly eligible: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const returnTimerRef = useRef<number | null>(null);
  const { canStepPrev, canStepNext } = useSandboxStepAvailability(reading);

  useEffect(() => {
    if (!eligible) return undefined;
    let frame = 0;
    const evaluate = () => {
      frame = 0;
      const next = readMiniVisibility(eligible);
      setVisible((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(evaluate);
    };
    schedule();

    const player = document.querySelector<HTMLElement>('[data-testid="sbx-time-player"]');
    const panel = document.querySelector<HTMLElement>('#sbx-panel-animation');
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const midGrid = document.querySelector<HTMLElement>('.sbx-base-mid-grid');
    const resizeObserver = new ResizeObserver(schedule);
    for (const el of [player, panel, topbar, midGrid]) {
      if (el) resizeObserver.observe(el);
    }
    const mutationObserver = new MutationObserver((mutations) => {
      const relevant = mutations.some((mutation) => {
        if (mutation.type === 'childList') return [...mutation.addedNodes, ...mutation.removedNodes].some(containsOverlayNode);
        const target = mutation.target;
        return target instanceof Element && (target.matches('nav.mainnav') || target.matches('[role="dialog"], [role="alertdialog"], .cbo-summary-sheet-root'));
      });
      if (relevant) schedule();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'open', 'style', 'role', 'aria-hidden'],
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
    };
  }, [eligible]);

  useEffect(
    () => () => {
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
    },
    [],
  );

  if (!eligible || !visible) return null;

  const returnToPlayer = () => {
    const player = document.querySelector<HTMLElement>('[data-testid="sbx-time-player"]');
    const slider = document.querySelector<HTMLElement>('[data-testid="sbx-timeline-slider"]');
    if (!player || !slider) return;
    const topbarBottom = document.querySelector<HTMLElement>('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const targetY = Math.max(0, player.getBoundingClientRect().top + window.scrollY - topbarBottom - 8);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: targetY, behavior: reduced ? 'auto' : 'smooth' });
    const focusSlider = () => slider.focus({ preventScroll: true });
    if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
    if (reduced) requestAnimationFrame(focusSlider);
    else returnTimerRef.current = window.setTimeout(focusSlider, 420);
  };

  const playLabel = sandboxMiniPlayLabel(reading.playback, reading.currentTenth, reading.plan.effectiveEndTenth);
  return (
    <SandboxMiniPlayerBar
      clock={formatSandboxClock(reading.displaySec)}
      playLabel={playLabel}
      canPlay={canPlay}
      canStepPrev={canStepPrev}
      canStepNext={canStepNext}
      onStepPrev={() => reading.stepBy('prev')}
      onStepNext={() => reading.stepBy('next')}
      onTogglePlay={reading.togglePlay}
      onReturnToPlayer={returnToPlayer}
    />
  );
}
