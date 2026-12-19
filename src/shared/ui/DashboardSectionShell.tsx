import type { ReactNode } from 'react';
import { Icon } from './Icon';

const cx = (...parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

export interface SectionFrameProps {
  readonly id?: string;
  readonly kicker?: string;
  readonly title: ReactNode;
  readonly titleId?: string;
  readonly desc?: ReactNode;
  readonly controls?: ReactNode;
  readonly className?: string;
  readonly headClassName?: string;
  readonly children?: ReactNode;
}

/** 看板专题板块统一骨架：kicker 复用全局 .ds-kicker + .ds-diamond，收口标题、说明与控制条插槽。 */
export function SectionFrame({ id, kicker, title, titleId, desc, controls, className, headClassName, children }: SectionFrameProps) {
  const headingId = titleId ?? (id ? `${id}-title` : undefined);
  return (
    <section id={id} className={cx('dash-section', className)} aria-labelledby={headingId}>
      <header className={cx('dash-section-head', headClassName)}>
        <div className="dash-section-head-copy">
          {kicker && (
            <p className="ds-kicker">
              <span className="ds-diamond" aria-hidden="true" />
              {kicker}
            </p>
          )}
          <h2 id={headingId}>{title}</h2>
          {desc != null && desc !== '' && <p className="dash-section-desc">{desc}</p>}
        </div>
        {controls && <div className="dash-section-controls">{controls}</div>}
      </header>
      {children}
    </section>
  );
}

export interface AnchorJumpItem {
  readonly id: string;
  readonly index?: string;
  readonly label: string;
}

export interface AnchorJumpNavProps {
  readonly items: readonly AnchorJumpItem[];
  readonly ariaLabel: string;
  readonly className?: string;
  readonly onJump?: (id: string) => void;
}

function defaultScrollToSection(id: string): void {
  if (typeof document === 'undefined') return;
  const target = document.getElementById(id);
  if (!target || typeof target.scrollIntoView !== 'function') return;
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

/** 专题内板块快跳条：默认保留 .econ-anchor-nav 既有类名并遵守 prefers-reduced-motion。 */
export function AnchorJumpNav({ items, ariaLabel, className = 'econ-anchor-nav', onJump }: AnchorJumpNavProps) {
  if (items.length === 0) return null;
  const handleJump = onJump ?? defaultScrollToSection;
  return (
    <nav className={className} aria-label={ariaLabel}>
      {items.map((item) => (
        <button key={item.id} type="button" onClick={() => handleJump(item.id)}>
          {item.index !== undefined && <span className="num nw">{item.index}</span>} {item.label}
        </button>
      ))}
    </nav>
  );
}

export interface ExpandableRankCardProps {
  readonly boardId?: string;
  readonly rankScope?: boolean;
  readonly expanded: boolean;
  readonly total: number;
  readonly initialCount?: number;
  readonly onToggle: (viaKeyboard: boolean) => void;
  readonly expandLabel?: ReactNode;
  readonly collapseLabel?: ReactNode;
  readonly header?: ReactNode;
  readonly bar?: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string;
  readonly listClassName?: string;
  readonly children?: ReactNode;
}

/** 看板排行展开卡片：完整透传 data-dash-board / data-dash-rank-scope / data-rank-expanded 与 .dash-expand-btn。 */
export function ExpandableRankCard({
  boardId, rankScope = true, expanded, total, initialCount = 8, onToggle,
  expandLabel, collapseLabel, header, bar, footer, className, listClassName, children,
}: ExpandableRankCardProps) {
  const canExpand = total > initialCount;
  return (
    <div
      className={cx('dash-subcard', rankScope && 'dash-rank-scope', className)}
      data-dash-board={boardId}
      data-dash-rank-scope={rankScope ? '' : undefined}
      data-rank-expanded={expanded ? 'true' : undefined}
    >
      {header}
      {expanded && bar}
      <div className={cx('dash-mini-ranking', listClassName)}>{children}</div>
      {canExpand && (
        <button
          type="button"
          className="btn btn-secondary dash-expand-btn"
          aria-expanded={expanded}
          onClick={(event) => onToggle(event.detail === 0)}
        >
          {expanded ? (
            <>
              {collapseLabel ?? (<>收起至前 <span className="num nw">{initialCount} 国</span></>)}
              <Icon name="chevron-up" />
            </>
          ) : (
            <>
              {expandLabel ?? (<>展开全部 <span className="num nw">{total} 国</span></>)}
              <Icon name="chevron-down" />
            </>
          )}
        </button>
      )}
      {footer}
    </div>
  );
}

export interface SliceStateGuardProps {
  readonly status: 'ready' | 'loading' | 'error' | 'incomplete';
  readonly label: string;
  readonly loadingText?: string;
  readonly errorTitle?: string;
  readonly errorMessage?: string;
  readonly detail?: string | null;
  readonly onRetry?: () => void;
  readonly retryLabel?: string;
  readonly secondaryAction?: { readonly label: string; readonly onClick: () => void };
  readonly className?: string;
  readonly children?: ReactNode;
}

/** 看板数据分片三态守卫：统一加载骨架、失败重试与数据不完整提示。 */
export function SliceStateGuard({
  status, label, loadingText, errorTitle, errorMessage, detail,
  onRetry, retryLabel = '重新加载', secondaryAction, className, children,
}: SliceStateGuardProps) {
  if (status === 'ready') return <>{children}</>;
  if (status === 'loading') {
    return (
      <div className={cx('dash-skeleton', className)} role="status" aria-live="polite" aria-busy="true">
        <span className="dash-skeleton-bar ds-skeleton-bar" />
        <span className="dash-skeleton-bar ds-skeleton-bar is-short short" />
        <p>{loadingText ?? `正在读取${label}数据…`}</p>
      </div>
    );
  }
  const heading = errorTitle ?? `${label} · ${status === 'incomplete' ? '数据不完整' : '读取失败'}`;
  return (
    <div className={cx('dash-error ds-error-card', className)} role="alert">
      <div className="dash-error-copy">
        <h3>
          <Icon name="circle-alert" /> {heading}
        </h3>
        <p>{errorMessage ?? '已暂停显示相关摘要和排名。保留当前条件，重新加载后再比较。'}</p>
        {detail && <p className="dash-error-detail ds-muted-xs">{detail}</p>}
      </div>
      {(onRetry || secondaryAction) && (
        <div className="dash-error-actions">
          {onRetry && (
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <Icon name="rotate-ccw" /> {retryLabel}
            </button>
          )}
          {secondaryAction && (
            <button type="button" className="btn btn-secondary" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
