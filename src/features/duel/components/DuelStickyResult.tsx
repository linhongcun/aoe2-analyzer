import { useEffect, useState, type RefObject } from 'react';
import { useBelowViewport } from '../../../shared/ui/useBelowViewport';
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

/**
 * issue 1279 / issue 1635：窄屏（<= 780px）底部实时胜负摘要/重算定位条。
 * 通过 callback ref state 绑定实际挂载的结果/计算节点，结果卡因 key 重挂载或目标切换时自动解绑旧节点并重绑新节点；
 * 仅当监听目标尚在视口下方未露出时显示，入屏或滑过至底部/页脚自动隐藏。
 */
export function DuelStickyResult({ summary, targetEl, headingRef, action, tone = 'result', ariaLabel = '当前对战结果摘要' }: DuelStickyResultProps) {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY).matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_QUERY);
    const sync = () => setIsNarrow(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const hasSummary = Boolean(summary);
  const belowViewport = useBelowViewport(targetEl, isNarrow && hasSummary);

  const visible = Boolean(isNarrow && targetEl && summary && belowViewport);
  if (!visible || !summary) return null;

  const jumpToResult = () => {
    if (!targetEl) return;
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    targetEl.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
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
