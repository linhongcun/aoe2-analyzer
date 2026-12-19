import { Fragment, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import type { CivEvaluationState } from '../../../data/civEvaluation';
import type { LandAxisKey, NavalAxisKey } from '../../../domain/civEvaluationTypes';
import { LAND_AXES, NAVAL_AXES } from '../../../domain/civEvaluationTypes';
import { sliceTopWithTies, type RankedRow } from '../../../domain/dashboardRank';
import { assertCompleteLandSlice } from '../../../domain/dashboardWindows';
import { AgePicker, type AgePickerOption } from '../../../shared/ui/AgePicker';
import { CivIcon } from '../../../shared/ui/art';
import { ExpandableRankCard, SliceStateGuard } from '../../../shared/ui/DashboardSectionShell';
import { Icon } from '../../../shared/ui/Icon';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { DashboardRankBar, type DashboardRankSwitchTarget } from './DashboardRankBar';
import { captureDashboardCivNavigation, useDashboardExpandFocus } from './useDashboardFocus';

export function readDashboardFocusSection(state: unknown): string | null {
  const value = state && typeof state === 'object' ? (state as { focusSection?: unknown }).focusSection : null;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function scrollToDashboardSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

export const deltaToneClass = (delta10: number) => (delta10 > 0 ? 'win-delta-good' : delta10 < 0 ? 'win-delta-bad' : 'win-delta-flat');
export const landAxisZh = (key: LandAxisKey) => LAND_AXES.find((a) => a.key === key)?.zh ?? key;
export const navalAxisZh = (key: NavalAxisKey) => NAVAL_AXES.find((a) => a.key === key)?.zh ?? key;

export function landSliceValidationError(state: CivEvaluationState): string | null {
  if (!state.data) return null;
  try {
    assertCompleteLandSlice(state.data, civs);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function collectLandSliceFailures<K extends string>(entries: readonly { key: K; state: CivEvaluationState; label?: string }[]) {
  return entries.flatMap((entry) => {
    const invalid = landSliceValidationError(entry.state);
    return entry.state.error || invalid ? [{ ...entry, invalid }] : [];
  });
}

export function DashboardSliceSkeleton({ label, className }: { label: string; className?: string }) {
  return <SliceStateGuard status="loading" label={label} className={className} />;
}

function localizedErrorDetail(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const missing = detail.match(/文明 ([A-Za-z]+)/);
  return missing ? `${civByEn(missing[1]!)?.zh ?? missing[1]}的数据不完整` : detail;
}

export function DashboardSliceError({
  sliceLabel,
  onRetry,
  secondaryAction,
  incomplete = false,
  detail,
  className,
}: {
  sliceLabel: string;
  onRetry: () => void;
  secondaryAction?: { label: string; onClick: () => void };
  incomplete?: boolean;
  detail?: string | null;
  className?: string;
}) {
  const loc = localizedErrorDetail(detail);
  const titleSuffix = incomplete ? (loc?.endsWith('数据不完整') ? loc : '数据不完整') : '读取失败';
  return (
    <SliceStateGuard
      status={incomplete ? 'incomplete' : 'error'}
      label={sliceLabel}
      errorTitle={`${sliceLabel} · ${titleSuffix}`}
      detail={loc && loc !== titleSuffix ? loc : null}
      onRetry={onRetry}
      secondaryAction={secondaryAction}
      className={className}
    />
  );
}

const clampTenthPct = (value10: number) => Math.max(0, Math.min(100, Math.abs(value10)));

export function DashboardScoreVisual({ value10, children }: { value10: number; children: ReactNode }) {
  return (
    <span className="dash-score-visual">
      <span className="dash-bar-track dash-score-track" aria-hidden="true">
        <span className="dash-bar-fill" style={{ width: `${clampTenthPct(value10)}%` }} />
      </span>
      <span className="num nw">{children}</span>
    </span>
  );
}

export function DashboardDeltaVisual({ delta10, children }: { delta10: number; children: ReactNode }) {
  return (
    <span className={`dash-delta-visual ${deltaToneClass(delta10)}`}>
      <span className={`dash-bar-track win-diverging-track dash-delta-track${delta10 === 0 ? ' is-flat' : ''}`} aria-hidden="true">
        <span className="win-bar-zero" />
        {delta10 !== 0 && (
          <span
            className={`dash-bar-fill ${delta10 > 0 ? 'win-bar-fill-good' : 'win-bar-fill-bad'}`}
            style={{ width: `${(clampTenthPct(delta10) / 2).toFixed(2)}%` }}
          />
        )}
      </span>
      <span className="num nw">{children}</span>
    </span>
  );
}

export function DashboardRankBadge({ rank, tied }: { rank: number; tied: boolean }) {
  return (
    <span className="dash-rank-badge ds-inline-sm">
      <span className="num nw">
        <span className="sr-only">第 </span>
        {rank}
      </span>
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
      {ens.map((en, i) => {
        const label = civByEn(en)?.zh ?? en;
        const hasNext = i < ens.length - 1;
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

export function DashboardCivLink({ en, icon = true, boardId }: { en: string; icon?: boolean; boardId: string }) {
  const civ = civByEn(en);
  const zh = civ?.zh ?? en;
  const key = `${boardId}:${en}`;
  return (
    <Link
      className="dash-civ-link"
      to={`/civ/${en}`}
      aria-label={`${zh}，文明详情`}
      data-dash-civ-key={key}
      onClick={(e) => captureDashboardCivNavigation(e, key, `/civ/${en}`)}
    >
      {icon && civ && <CivIcon c={civ} alt="" />}
      <span>{zh}</span>
    </Link>
  );
}

export function DashboardExpandButton({
  expanded,
  total,
  initialCount = 8,
  onToggle,
  collapseLabel,
  expandLabel,
}: {
  expanded: boolean;
  total: number;
  initialCount?: number;
  onToggle: (viaKeyboard: boolean) => void;
  collapseLabel?: ReactNode;
  expandLabel?: ReactNode;
}) {
  if (total <= initialCount) return null;
  return (
    <button type="button" className="btn btn-secondary dash-expand-btn" aria-expanded={expanded} onClick={(e) => onToggle(e.detail === 0)}>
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
        {options.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            className={opt.value === value ? 'on' : ''}
            aria-pressed={opt.value === value}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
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

export function DashboardListNote({ children }: { children: ReactNode }) {
  return <p className="dash-list-note ds-muted-xs">{children}</p>;
}

export function DashboardMiniRankingCard<T extends { en: string }>({
  title,
  caption,
  ranked,
  expanded,
  onToggle,
  boardId,
  renderMetrics,
  renderExtraBadges,
  renderEvidence,
  evidenceKeys,
  evidenceKey,
  onEvidenceToggle,
  headerExtra,
  className = '',
  rankTitle,
  rankConditions = [],
  rankUnit = '国',
  switchTargets = [],
  focusMode = 'row',
}: {
  title: string;
  caption: ReactNode;
  ranked: readonly RankedRow<T>[];
  expanded: boolean;
  onToggle: () => void;
  boardId: string;
  renderMetrics: (row: T) => ReactNode;
  renderExtraBadges?: (row: T) => ReactNode;
  renderEvidence?: (row: T) => ReactNode;
  evidenceKeys?: ReadonlySet<string>;
  evidenceKey?: (row: T) => string;
  onEvidenceToggle?: (row: T) => void;
  headerExtra?: ReactNode;
  className?: string;
  rankTitle?: string;
  rankConditions?: readonly string[];
  rankUnit?: string;
  switchTargets?: readonly DashboardRankSwitchTarget[];
  focusMode?: 'row' | 'title';
}) {
  const narrow = useMediaQuery('(max-width: 720px)');
  const initialCount = sliceTopWithTies(ranked, narrow ? 5 : 8).length;
  const shown = expanded ? ranked : sliceTopWithTies(ranked, narrow ? 5 : 8);
  const listRef = useRef<HTMLOListElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const leaders = ranked.filter((row) => row.rank === 1).map((row) => row.item.en);

  return (
    <ExpandableRankCard
      boardId={boardId}
      expanded={expanded}
      total={ranked.length}
      initialCount={initialCount}
      className={`${className ? `${className} ` : ''}ds-card`}
      listClassName="dash-mini-ranking-wrap"
      onToggle={(viaKeyboard) => {
        expandFocus({ resolveContainer: () => listRef.current, expanded, viaKeyboard, focusMode });
        onToggle();
      }}
      bar={
        <DashboardRankBar
          title={rankTitle ?? title}
          count={ranked.length}
          unit={rankUnit}
          conditions={rankConditions}
          switchTargets={switchTargets}
          onCollapse={() => onToggle()}
        />
      }
      header={
        <>
          <header className="dash-subcard-head ds-row-between">
            <h3 data-dash-collapsed-title>{title}</h3>
            <span className="dash-count-pill num nw">已显示 {shown.length} / {ranked.length} 国</span>
          </header>
          {headerExtra}
          {leaders.length > 0 && (
            <p className="dash-subcard-leaders ds-muted-xs">
              领先：<DashboardCivNames ens={leaders} />
            </p>
          )}
          <p className="dash-subcard-caption ds-muted-xs">{caption}</p>
        </>
      }
    >
      <ol ref={listRef} className="dash-mini-ranking ds-grid-sm ds-list-reset">
        {shown.map(({ rank, tied, item: row }) => {
          const eKey = evidenceKey?.(row) ?? row.en;
          const eId = `${boardId}-${eKey}-evidence`;
          const eOpen = evidenceKeys?.has(eKey) === true;
          return (
            <li key={row.en} data-en={row.en}>
              <div className="dash-mini-main ds-row-wrap">
                <DashboardRankBadge rank={rank} tied={tied} />
                <DashboardCivLink en={row.en} boardId={boardId} />
                {renderExtraBadges?.(row)}
                <div className="dash-mini-metrics ds-text2-xs">{renderMetrics(row)}</div>
                {renderEvidence && onEvidenceToggle && (
                  <button
                    type="button"
                    className="dash-evidence-toggle"
                    aria-expanded={eOpen}
                    aria-controls={eId}
                    aria-label={`${civByEn(row.en)?.zh ?? row.en}${eOpen ? '收起依据' : '查看依据'}`}
                    onClick={() => onEvidenceToggle(row)}
                  >
                    <Icon name={eOpen ? 'chevron-up' : 'chevron-down'} />
                  </button>
                )}
              </div>
              {renderEvidence && eOpen && (
                <div id={eId} className="dash-row-evidence" data-evidence-for={row.en}>
                  {renderEvidence(row)}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </ExpandableRankCard>
  );
}
