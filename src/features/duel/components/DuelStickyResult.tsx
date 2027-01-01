import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelSummary } from '../logic/duelSummary';
import '../duel-sticky.css';

export type DuelStickyTone = 'result' | 'stale' | 'ready';
export type DuelStickyPlacement = 'docked' | 'fixed' | 'hidden';

export interface DuelStickyAction {
  label: string;
  icon: 'arrow-down' | 'rotate-ccw' | 'calculator';
  iconPosition?: 'before' | 'after';
  onClick: () => void;
}

export interface DuelStickyResultProps {
  summary: DuelSummary | null;
  targetEl: HTMLElement | null;
  headingRef: RefObject<HTMLHeadingElement>;
  action?: DuelStickyAction;
  tone?: DuelStickyTone;
  ariaLabel?: string;
}

const NARROW_QUERY = '(max-width: 780px)';
const INTERACTIVE_SEL =
  'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

function isNodeVisible(el: HTMLElement): boolean {
  if (!el.isConnected || el.closest('[hidden], [aria-hidden="true"]')) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none';
}

function measureNeedsJump(targetEl: HTMLElement | null, tone: DuelStickyTone, topbarBottom: number): boolean {
  if (!targetEl?.isConnected || typeof window === 'undefined') return false;
  const targetRect = targetEl.getBoundingClientRect();
  if (tone !== 'result') return targetRect.top >= window.innerHeight;
  const replayEl = targetEl.querySelector('[data-t="battle-replay"]');
  const replayBottom = replayEl ? replayEl.getBoundingClientRect().bottom : targetRect.bottom;
  return targetRect.top > topbarBottom + 20 && replayBottom > window.innerHeight;
}

function hasInteractiveOverlap(slotEl: HTMLElement, fixedTop: number, fixedBottom: number, fixedLeft: number, fixedRight: number): boolean {
  const root = document.getElementById('duel');
  if (!root) return false;
  const nodes = root.querySelectorAll<HTMLElement>(INTERACTIVE_SEL);
  for (const node of nodes) {
    if (slotEl.contains(node) || node.closest('[data-testid="duel-sticky-result"]')) continue;
    if (!isNodeVisible(node)) continue;
    const r = node.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
    if (r.bottom > fixedTop - 4 && r.top < fixedBottom + 4 && r.right > fixedLeft && r.left < fixedRight) {
      return true;
    }
  }
  return false;
}

function computePlacement(
  slotEl: HTMLElement | null,
  targetEl: HTMLElement | null,
  tone: DuelStickyTone,
  slotHeight: number,
  dismissed: boolean,
): DuelStickyPlacement {
  if (!slotEl?.isConnected || !targetEl?.isConnected || typeof window === 'undefined' || dismissed) return 'hidden';
  const topbar = document.querySelector('header.topbar');
  const topbarBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
  if (!measureNeedsJump(targetEl, tone, topbarBottom)) return 'hidden';

  const slotRect = slotEl.getBoundingClientRect();
  if (slotRect.top >= topbarBottom - 4 && slotRect.bottom <= window.innerHeight) return 'docked';

  const nearBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - Math.max(80, slotHeight + 24);
  if (nearBottom) return 'hidden';

  const pad = 12;
  const fixedBottom = window.innerHeight - pad;
  const fixedTop = fixedBottom - slotHeight;
  const fixedLeft = pad;
  const fixedRight = window.innerWidth - pad;
  if (hasInteractiveOverlap(slotEl, fixedTop, fixedBottom, fixedLeft, fixedRight)) return 'hidden';
  return 'fixed';
}

export function DuelStickyResult({
  summary,
  targetEl,
  headingRef,
  action,
  tone = 'result',
  ariaLabel = '当前对战结果摘要',
}: DuelStickyResultProps) {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY).matches : false,
  );
  const slotRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const [slotHeight, setSlotHeight] = useState(64);
  const [placement, setPlacement] = useState<DuelStickyPlacement>('docked');
  const [dismissedAtTarget, setDismissedAtTarget] = useState<HTMLElement | null>(null);
  const slotHeightRef = useRef(slotHeight);
  useLayoutEffect(() => {
    slotHeightRef.current = slotHeight;
  }, [slotHeight]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_QUERY);
    const sync = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    if (!isNarrow || !targetEl || !summary || !asideRef.current || placement === 'hidden') return;
    const measured = Math.ceil(asideRef.current.getBoundingClientRect().height);
    if (measured > slotHeightRef.current) {
      slotHeightRef.current = measured;
      setSlotHeight(measured);
    }
  }, [isNarrow, targetEl, summary, placement]);

  useLayoutEffect(() => {
    if (!isNarrow || !targetEl || !summary) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const topbar = document.querySelector('header.topbar');
      const topbarBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
      const needsJump = measureNeedsJump(targetEl, tone, topbarBottom);
      const isDismissed = needsJump && dismissedAtTarget === targetEl;
      if (!needsJump && dismissedAtTarget === targetEl) setDismissedAtTarget(null);
      const next = computePlacement(slotRef.current, targetEl, tone, slotHeightRef.current, isDismissed);
      setPlacement((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(targetEl);
      if (slotRef.current) ro.observe(slotRef.current);
      const duelRoot = document.getElementById('duel');
      if (duelRoot) ro.observe(duelRoot);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      ro?.disconnect();
    };
  }, [isNarrow, targetEl, summary, tone, dismissedAtTarget]);

  if (!isNarrow || !targetEl || !summary) return null;

  const jumpToResult = () => {
    if (!targetEl) return;
    const reduced =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const topbar = document.querySelector('header.topbar');
    const topbarBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
    const targetTop = Math.max(0, window.scrollY + targetEl.getBoundingClientRect().top - topbarBottom - 8);
    setDismissedAtTarget(targetEl);
    setPlacement('hidden');
    window.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });
    headingRef.current?.focus({ preventScroll: true });
  };

  const actionLabel = action?.label ?? '看结果';
  const actionIcon = action?.icon ?? 'arrow-down';
  const iconBefore = action ? action.iconPosition === 'before' : false;
  const handleAction = action ? action.onClick : jumpToResult;
  const asideClass = tone === 'result' ? 'duel-sticky' : `duel-sticky is-${tone}`;

  return (
    <div
      ref={slotRef}
      className="duel-sticky-slot"
      data-placement={placement}
      style={{ minHeight: `${slotHeight}px`, marginBottom: 'var(--space-3)' }}
    >
      {placement !== 'hidden' && (
        <aside
          ref={asideRef}
          className={asideClass}
          data-testid="duel-sticky-result"
          data-state={tone}
          data-placement={placement}
          aria-label={ariaLabel}
        >
          <div className="duel-sticky-copy">
            <p className={`duel-sticky-title w-${summary.winner}`}>
              {summary.modelLabel && tone === 'result' ? (
                <span className="duel-sticky-model" data-t="cap-model">
                  {summary.modelLabel}
                </span>
              ) : (
                <Icon name={summary.icon} />
              )}
              <strong>{summary.headline}</strong>
            </p>
            <p className="duel-sticky-metrics">
              {summary.metrics.map((metric, index) => (
                <span key={index} className="duel-sticky-metric">
                  {metric.prefix}
                  {metric.value && <span className="num nw">{metric.value}</span>}
                </span>
              ))}
            </p>
          </div>
          <button type="button" className="duel-sticky-jump" onClick={handleAction}>
            {iconBefore && <Icon name={actionIcon} />}
            {actionLabel}
            {!iconBefore && <Icon name={actionIcon} />}
          </button>
        </aside>
      )}
    </div>
  );
}
