import { useEffect, useState, type RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelSummary } from '../logic/duelSummary';
import '../duel-sticky.css';

export type DuelStickyTone = 'result' | 'stale' | 'ready';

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

function measureStickyVisible(targetEl: HTMLElement | null, tone: DuelStickyTone): boolean {
  if (!targetEl?.isConnected || typeof window === 'undefined') return false;
  const topbar = document.querySelector('header.topbar');
  const topbarBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
  const targetRect = targetEl.getBoundingClientRect();
  if (tone !== 'result') return targetRect.top >= window.innerHeight;
  const replayEl = targetEl.querySelector('[data-t="battle-replay"]');
  const replayBottom = replayEl ? replayEl.getBoundingClientRect().bottom : targetRect.bottom;
  return targetRect.top > topbarBottom + 20 && replayBottom > window.innerHeight;
}

/**
 * issue 1279 / issue 1635 / issue 2616：窄屏（<= 780px）底部实时胜负摘要/重算定位条。
 * 有效结果顶边仍在吸顶栏下方且回放下沿仍超出视口时保持可见；点「看结果」对齐吸顶栏下约 8px 并聚焦胜负标题。
 */
export function DuelStickyResult({ summary, targetEl, headingRef, action, tone = 'result', ariaLabel = '当前对战结果摘要' }: DuelStickyResultProps) {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY).matches : false,
  );
  const [shouldShow, setShouldShow] = useState(false);
  const [dismissedAtTarget, setDismissedAtTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_QUERY);
    const sync = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!isNarrow || !targetEl || !summary) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const vis = measureStickyVisible(targetEl, tone);
      setShouldShow(vis);
      if (!vis) setDismissedAtTarget(null);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(targetEl);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
  }, [isNarrow, targetEl, summary, tone]);

  const visible = Boolean(isNarrow && targetEl && summary && shouldShow && dismissedAtTarget !== targetEl);
  if (!visible || !summary) return null;

  const jumpToResult = () => {
    if (!targetEl) return;
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const topbar = document.querySelector('header.topbar');
    const topbarBottom = topbar ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
    const targetTop = Math.max(0, window.scrollY + targetEl.getBoundingClientRect().top - topbarBottom - 8);
    setDismissedAtTarget(targetEl);
    window.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });
    headingRef.current?.focus({ preventScroll: true });
  };

  const actionLabel = action?.label ?? '看结果';
  const actionIcon = action?.icon ?? 'arrow-down';
  const iconBefore = action ? action.iconPosition === 'before' : false;
  const handleAction = action ? action.onClick : jumpToResult;
  const asideClass = tone === 'result' ? 'duel-sticky' : `duel-sticky is-${tone}`;

  return (
    <aside className={asideClass} data-testid="duel-sticky-result" data-state={tone} aria-label={ariaLabel}>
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
  );
}
