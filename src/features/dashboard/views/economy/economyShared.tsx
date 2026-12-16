import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DashboardRankBadge } from '../../components/DashboardPrimitives';
import { DashboardRankBar, type DashboardRankSwitchTarget } from '../../components/DashboardRankBar';
import type { CollapsedRanking } from '../../../../domain/dashboardEconomyTypes';
import type { RankedRow } from '../../../../domain/dashboardRank';
import { useDashboardExpandFocus } from '../../components/useDashboardFocus';
import { RES_ZH } from '../../../../domain/ratings';

/** 合并多条告警说明：前句已带句末标点时直接拼接，否则以分号连接，杜绝反向连续标点。 */
export function joinWarnings(warnings: readonly string[]): string {
  let out = '';
  for (const raw of warnings) {
    const part = raw.trim();
    if (!part) continue;
    if (!out) out = part;
    else out += /[。！？；]$/.test(out) ? part : `；${part}`;
  }
  return out;
}

export function Num({ children }: { children: ReactNode }) {
  return <span className="num nw">{children}</span>;
}

const NUM_UNIT_TOKEN_RE =
  /(1v1|[+−]?\d+(?:\.\d+)?(?:\s*(?:金\/(?:人口|船|伐木工|农夫)\/分|(?:食|木|金|石)\/座\/分|木\/千食|食\/船\/分|人口\/村|金\/分|木\/分|食\/分|石\/分|食\/场|木\/场|供给人口|个单位|座攻城工坊|座马厩|座靶场|座兵营|座|艘|船|名|件|格|国|城|马厩|圣物|人口|分钟|金|木|食|石|分|%|×))?)/g;

/** 自动将短说明中的数值与「数字+单位」包裹进 .num.nw，避免 360px 窄屏折行。 */
export function NumText({ text }: { text: string }) {
  const parts = text.split(NUM_UNIT_TOKEN_RE);
  return (
    <>
      {parts.map((part, index) => {
        if (!part) return null;
        return index % 2 === 1 ? (
          <span key={index} className="num nw">
            {part}
          </span>
        ) : (
          part
        );
      })}
    </>
  );
}

export function fmt2(value: number): string {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtCompact(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function fmtPct(value: number): string {
  return `-${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

export function EconomySection({ id, kicker, title, desc, children }: { id: string; kicker: string; title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="econ-section" aria-labelledby={`${id}-title`}>
      <header className="econ-section-head">
        <p className="ds-kicker">
          <span className="ds-diamond" aria-hidden="true" />
          {kicker}
        </p>
        <h2 id={`${id}-title`}>{title}</h2>
        <p>{desc}</p>
      </header>
      {children}
    </section>
  );
}

export function EconomyCard({
  icon,
  title,
  note,
  children,
  className = '',
  rankScope = false,
  rankExpanded = false,
  hideHeading = false,
  rankBoardId,
  twoColumn = false,
}: {
  icon?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
  rankScope?: boolean;
  rankExpanded?: boolean;
  hideHeading?: boolean;
  rankBoardId?: string;
  twoColumn?: boolean;
}) {
  return (
    <article
      className={`econ-card ${className}`.trim()}
      data-dash-rank-scope={rankScope ? '' : undefined}
      data-rank-expanded={rankExpanded ? 'true' : undefined}
      data-econ-board={rankBoardId}
      data-rank-two-col={twoColumn ? 'true' : undefined}
    >
      <h3 className={hideHeading ? 'dash-rank-hidden-heading' : undefined} data-dash-collapsed-title>
        {icon}
        <span className="econ-heading-text">{title}</span>
      </h3>
      {note && <p className="econ-card-note ds-text2-xs">{note}</p>}
      {children}
    </article>
  );
}

export function EconomyRankedCard({
  expanded,
  onCollapse,
  rankTitle,
  count,
  unit,
  conditions,
  switchTargets = [],
  twoColumn = false,
  boardId,
  children,
  ...cardProps
}: {
  expanded: boolean;
  onCollapse: (viaKeyboard: boolean) => void;
  rankTitle: string;
  count: number;
  unit: string;
  conditions: readonly string[];
  switchTargets?: readonly DashboardRankSwitchTarget[];
  twoColumn?: boolean;
  boardId: string;
  children: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  return (
    <EconomyCard {...cardProps} rankScope rankExpanded={expanded} hideHeading={expanded} rankBoardId={boardId} twoColumn={twoColumn}>
      {expanded && (
        <DashboardRankBar title={rankTitle} count={count} unit={unit} conditions={conditions} switchTargets={switchTargets} onCollapse={onCollapse} />
      )}
      {children}
    </EconomyCard>
  );
}

export function CostParts({ cost, strike = false, zeroKeys = [] }: { cost: Readonly<Record<string, number>>; strike?: boolean; zeroKeys?: readonly string[] }) {
  const entries = ['Food', 'Wood', 'Gold', 'Stone'].filter((key) => Number(cost[key] ?? 0) !== 0 || zeroKeys.includes(key));
  return (
    <span className="econ-cost">
      {entries.map((key) => (
        <span key={key} className={`econ-res-item${strike ? ' strike' : ''}`}>
          <Num>
            {cost[key]} {RES_ZH[key] ?? key}
          </Num>
        </span>
      ))}
    </span>
  );
}

export function EconomyRankingList<T>({
  ranked,
  collapsed,
  expanded,
  onToggle,
  renderRow,
  empty,
  totalUnitLabel = '文明',
  focusMode = 'row',
  manageFocus = true,
}: {
  ranked: readonly RankedRow<T>[];
  collapsed: CollapsedRanking<T>;
  expanded: boolean;
  onToggle: (viaKeyboard: boolean) => void;
  renderRow: (row: RankedRow<T>) => ReactNode;
  empty?: ReactNode;
  totalUnitLabel?: string;
  focusMode?: 'row' | 'title';
  manageFocus?: boolean;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const expandFocus = useDashboardExpandFocus();
  if (!ranked.length) return <p className="econ-empty ds-text2-sm">{empty ?? '当前口径没有可排序的文明。'}</p>;
  const rows = expanded ? ranked : collapsed.rows;
  return (
    <div className="econ-ranking">
      <ol ref={listRef} className="econ-ranking-list ds-list-reset">
        {rows.map((row, index) => (
          <li key={`${row.rank}-${index}`} className="econ-rank-row ds-surface" data-dash-row>
            <DashboardRankBadge rank={row.rank} tied={row.tied} />
            <div className="econ-rank-main">{renderRow(row)}</div>
          </li>
        ))}
        {!expanded && collapsed.baselineGroup && (
          <li className="econ-rank-row econ-baseline-row ds-surface" data-dash-row>
            <DashboardRankBadge rank={collapsed.baselineGroup.rank} tied />
            <div className="econ-rank-main">
              <span className="econ-baseline-count ds-text2-xs">
                <Num>{collapsed.baselineGroup.count} 文明</Num> 并列常规基线
              </span>
              {renderRow(collapsed.baselineGroup.representative)}
            </div>
          </li>
        )}
      </ol>
      {ranked.length > collapsed.rows.length || collapsed.baselineGroup ? (
        <button
          type="button"
          className="btn btn-secondary econ-expand"
          aria-expanded={expanded}
          onClick={(event) => {
            if (manageFocus) expandFocus({ resolveContainer: () => listRef.current, expanded, viaKeyboard: event.detail === 0, focusMode });
            onToggle(event.detail === 0);
          }}
        >
          <span className="econ-btn-label">
            {expanded ? (
              collapsed.baselineGroup ? (
                '收起并列组'
              ) : (
                '收起至首组'
              )
            ) : (
              <>
                展开全部{' '}
                <Num>
                  {ranked.length} {totalUnitLabel}
                </Num>
              </>
            )}
          </span>
        </button>
      ) : null}
    </div>
  );
}

export function CivChipLink({ en, zh }: { en: string; zh: string }) {
  return (
    <Link className="econ-civ-chip" to={`/civ/${en}`}>
      {zh}
    </Link>
  );
}
