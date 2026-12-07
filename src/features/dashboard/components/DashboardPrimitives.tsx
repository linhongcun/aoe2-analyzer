import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { LandAxisKey, NavalAxisKey } from '../../../domain/civEvaluationTypes';
import { LAND_AXES, NAVAL_AXES } from '../../../domain/civEvaluationTypes';
import { sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { AgePicker, type AgePickerOption } from '../../../shared/ui/AgePicker';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

export function readDashboardFocusSection(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as { focusSection?: unknown }).focusSection;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function scrollToDashboardSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export const deltaToneClass = (delta10: number): string => (delta10 > 0 ? 'win-delta-good' : delta10 < 0 ? 'win-delta-bad' : 'win-delta-flat');

export function DashboardSliceSkeleton({ label }: { label: string }) {
  return (
    <div className="dash-skeleton" role="status" aria-live="polite">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在加载「{label}」数据…</p>
    </div>
  );
}

export function DashboardSliceError({
  sliceLabel,
  onRetry,
  secondaryAction,
}: {
  sliceLabel: string;
  onRetry: () => void;
  secondaryAction?: { label: string; onClick: () => void };
}) {
  return (
    <div className="dash-error" role="alert">
      <div className="dash-error-copy">
        <h3>
          <Icon name="circle-alert" /> 数据加载失败
        </h3>
        <p>「{sliceLabel}」数据未能加载，暂时不显示残缺榜单。请检查网络后重试，或切回其他专题。</p>
      </div>
      <div className="dash-error-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="rotate-ccw" /> 重新加载
        </button>
        {secondaryAction && (
          <button type="button" className="btn btn-secondary" onClick={secondaryAction.onClick}>
            {secondaryAction.label}
          </button>
        )}
      </div>
    </div>
  );
}

export function DashboardRankBadge({ rank, tied }: { rank: number; tied: boolean }) {
  return (
    <span className="dash-rank-badge ds-inline-sm">
      <span className="num nw">第 {rank}</span>
      {tied && <span className="dash-tied-badge">并列</span>}
    </span>
  );
}

export function DashboardCivName({ en, icon = true }: { en: string; icon?: boolean }) {
  const civ = civByEn(en);
  return (
    <span className="dash-civ-name">
      {icon && civ && <CivIcon c={civ} />}
      <span>{civ?.zh ?? en}</span>
    </span>
  );
}

export function DashboardCivNames({ ens }: { ens: readonly string[] }) {
  return (
    <span className="dash-civ-list">
      {ens.map((en, index) => {
        const label = civByEn(en)?.zh ?? en;
        const hasNext = index < ens.length - 1;
        return (
          <Fragment key={en}>
            <span className="dash-civ-item nw">{hasNext ? `${label}、` : label}</span>
            {hasNext ? <wbr /> : null}
          </Fragment>
        );
      })}
    </span>
  );
}

export function DashboardCivLink({ en, icon = true }: { en: string; icon?: boolean }) {
  const civ = civByEn(en);
  const zh = civ?.zh ?? en;
  return (
    <Link className="dash-civ-link" to={`/civ/${en}`} aria-label={`${zh}，文明详情`}>
      {icon && civ && <CivIcon c={civ} alt="" />}
      <span>{zh}</span>
    </Link>
  );
}

export function DashboardRowCompare({ en, href, scopeLabel }: { en: string; href: string; scopeLabel: string }) {
  const zh = civByEn(en)?.zh ?? en;
  return (
    <Link className="dash-row-compare" to={href} aria-label={`去对比：${zh}（${scopeLabel}）`}>
      <Icon name="arrow-left-right" />
      <span>去对比</span>
    </Link>
  );
}

export function DashboardExpandButton({
  expanded,
  total,
  onToggle,
  collapseLabel,
  expandLabel,
}: {
  expanded: boolean;
  total: number;
  onToggle: () => void;
  collapseLabel?: ReactNode;
  expandLabel?: ReactNode;
}) {
  return (
    <button type="button" className="btn btn-secondary dash-expand-btn" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? (
        <>
          {collapseLabel ?? (
            <>
              收起至{' '}
              <span className="num nw">
                Top <span className="dash-cap-wide">8</span>
                <span className="dash-cap-narrow">5</span>
              </span>
            </>
          )}
          <Icon name="chevron-up" />
        </>
      ) : (
        <>
          {expandLabel ?? (
            <>
              展开全部 <span className="num nw">{total} 国</span>
            </>
          )}
          <Icon name="chevron-down" />
        </>
      )}
    </button>
  );
}

export function DashboardSegmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={`dash-segmented-wrap ${className}`.trim()}>
      <span className="dash-control-label">{label}</span>
      <div className="dash-segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className={option.value === value ? 'on' : ''}
            aria-pressed={option.value === value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DashboardAgeSegmented({
  label,
  value,
  options,
  onChange,
  className = '',
}: {
  label: string;
  value: string;
  options: readonly AgePickerOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={`dash-segmented-wrap ${className}`.trim()}>
      <span className="dash-control-label">{label}</span>
      <AgePicker variant="inline" inlineStyle="segmented" compact label={label} value={value} options={options} onChange={onChange} />
    </div>
  );
}

export function DashboardRepresentativeLink({ href, a, b }: { href: string; a: string; b: string }) {
  return (
    <Link className="dash-rep-link" to={href}>
      <span className="dash-rep-label">典型对比</span>
      <span className="dash-rep-civs">
        <DashboardCivName en={a} icon={false} /> × <DashboardCivName en={b} icon={false} />
      </span>
      <Icon name="arrow-right" />
    </Link>
  );
}

export function landAxisZh(key: LandAxisKey): string {
  return LAND_AXES.find((axis) => axis.key === key)?.zh ?? key;
}

export function navalAxisZh(key: NavalAxisKey): string {
  return NAVAL_AXES.find((axis) => axis.key === key)?.zh ?? key;
}

export function DashboardListNote({ children }: { children: ReactNode }) {
  return <p className="dash-list-note ds-muted-xs">{children}</p>;
}

export function DashboardMiniRankingCard<T extends { en: string }>({
  title, caption, ranked, expanded, onToggle, scopeLabel, compareHref, renderMetrics, renderExtraBadges, headerExtra, className = '',
}: {
  title: string; caption: ReactNode; ranked: readonly RankedRow<T>[]; expanded: boolean; onToggle: () => void;
  scopeLabel: string; compareHref: (en: string) => string; renderMetrics: (row: T) => ReactNode;
  renderExtraBadges?: (row: T) => ReactNode; headerExtra?: ReactNode; className?: string;
}) {
  const shown = expanded ? ranked : sliceTopWithTies(ranked);
  const narrowCapCount = expanded ? shown.length : sliceTopWithTies(ranked, 5).length;
  return (
    <article className={`dash-subcard ${className ? `${className} ` : ''}ds-card`}>
      <header className="dash-subcard-head ds-row-between"><h3>{title}</h3><span className="dash-count-pill num nw">{ranked.length} 国</span></header>
      {headerExtra}
      <p className="dash-subcard-caption ds-muted-xs">{caption}</p>
      <ol className="dash-mini-ranking ds-grid-sm ds-list-reset">
        {shown.map(({ rank, tied, item: row }, index) => (
          <li key={row.en} className={!expanded && index >= narrowCapCount ? 'dash-row-wide-only' : undefined}>
            <div className="dash-mini-main ds-row-wrap">
              <DashboardRankBadge rank={rank} tied={tied} />
              <DashboardCivLink en={row.en} />
              {renderExtraBadges?.(row)}
              <DashboardRowCompare en={row.en} href={compareHref(row.en)} scopeLabel={scopeLabel} />
              <div className="dash-mini-metrics ds-text2-xs">{renderMetrics(row)}</div>
            </div>
          </li>
        ))}
      </ol>
      <DashboardExpandButton expanded={expanded} total={ranked.length} onToggle={onToggle} />
    </article>
  );
}
