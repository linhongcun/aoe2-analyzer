import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { LandAxisKey, NavalAxisKey } from '../../../domain/civEvaluationTypes';
import { LAND_AXES, NAVAL_AXES } from '../../../domain/civEvaluationTypes';
import type { RankedRow } from '../../../domain/dashboardRank';
import { CivIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

export function DashboardSliceSkeleton({ label }: { label: string }) {
  return (
    <div className="dash-skeleton" role="status" aria-live="polite">
      <span className="dash-skeleton-bar" />
      <span className="dash-skeleton-bar short" />
      <p>正在按需加载「{label}」切片…</p>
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
          <Icon name="circle-alert" /> 切片数据加载失败
        </h3>
        <p>「{sliceLabel}」切片未能加载或校验失败，不会输出残缺榜单。请检查网络后重试，或切回已缓存的其他切片。</p>
      </div>
      <div className="dash-error-actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          <Icon name="rotate-ccw" /> 重新加载当前切片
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
    <span className="dash-rank-badge">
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
    <>
      {ens.map((en, index) => (
        <span key={en}>{index > 0 ? '、' : ''}<DashboardCivName en={en} icon={false} /></span>
      ))}
    </>
  );
}

export function DashboardCivActions({ en, compareHref, naval = false }: { en: string; compareHref: string; naval?: boolean }) {
  return (
    <span className="dash-row-actions">
      <Link className="dash-action" to={`/civ/${en}`}>
        文明详情
      </Link>
      <Link className="dash-action primary" to={compareHref}>
        <span className="dash-action-full">{naval ? '在对比页验证海战切片' : '在对比页验证此切片'}</span>
        <span className="dash-action-short">对比验证</span>
      </Link>
    </span>
  );
}

export function DashboardExpandButton({ expanded, total, onToggle }: { expanded: boolean; total: number; onToggle: () => void }) {
  return (
    <button type="button" className="btn btn-secondary dash-expand-btn" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? (
        <>
          收起至 <span className="num nw">Top 8</span>
          <Icon name="chevron-up" />
        </>
      ) : (
        <>
          展开全部 <span className="num nw">{total} 国</span>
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

export function DashboardRepresentativeLink({ href, a, b }: { href: string; a: string; b: string }) {
  return (
    <Link className="dash-rep-link" to={href}>
      <span className="dash-rep-label">代表对照</span>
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

export function visibleRanked<T>(ranked: readonly RankedRow<T>[], shown: readonly RankedRow<T>[], expanded: boolean): readonly RankedRow<T>[] {
  return expanded ? ranked : shown;
}

export function DashboardListNote({ children }: { children: ReactNode }) {
  return <p className="dash-list-note">{children}</p>;
}
