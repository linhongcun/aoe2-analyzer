import { Fragment, useRef, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { RankedRow } from '../../../domain/dashboardRank';
import { Icon } from '../../../shared/ui/Icon';
import { DashboardCivLink, DashboardExpandButton, DashboardRankBadge } from './DashboardPrimitives';
import { DashboardRankBar } from './DashboardRankBar';
import { useDashboardExpandFocus } from './useDashboardFocus';

export function EvidenceToggleButton({
  en,
  open,
  controlId,
  onToggle,
}: {
  en: string;
  open: boolean;
  controlId: string;
  onToggle: () => void;
}) {
  const zh = civByEn(en)?.zh ?? en;
  return (
    <button
      type="button"
      className="dash-evidence-toggle"
      aria-expanded={open}
      aria-controls={controlId}
      aria-label={`${zh}${open ? '收起依据' : '查看依据'}`}
      onClick={onToggle}
    >
      {open ? '收起' : '依据'}
      <Icon name={open ? 'chevron-up' : 'chevron-down'} />
    </button>
  );
}

export interface AxisEvidenceRow {
  readonly key: string;
  readonly label: string;
  readonly cells: readonly ReactNode[];
}

export function AxisEvidenceTable({
  title,
  firstColHeader,
  colHeaders,
  rows,
  summary,
}: {
  title: string;
  firstColHeader: string;
  colHeaders: readonly string[];
  rows: readonly AxisEvidenceRow[];
  summary: ReactNode;
}) {
  return (
    <div className="dash-evidence-panel">
      <h4>{title}</h4>
      <div className="dash-evidence-scroll">
        <table className="dash-evidence-table">
          <thead>
            <tr>
              <th scope="col">{firstColHeader}</th>
              {colHeaders.map((h) => <th key={h} scope="col">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label}</th>
                {row.cells.map((cell, idx) => <td key={idx}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ds-muted-xs">{summary}</p>
    </div>
  );
}

export interface RankTableColumn<T, S extends string = string> {
  readonly key: string;
  readonly header: string;
  readonly className?: string;
  readonly sort?: { readonly key: S; readonly direction: 'ascending' | 'descending' };
  readonly renderCell: (row: T) => ReactNode;
  readonly mobileLabel?: string;
  readonly renderMobile?: (row: T) => ReactNode;
}

export interface RankTableMobileSpec<T> {
  readonly headExtra?: (row: T) => ReactNode;
  readonly headClassName?: string;
  readonly items?: (row: T) => readonly { readonly label: string; readonly value: ReactNode }[];
}

export function DashboardRankTable<T extends { en: string }, S extends string = string>({
  rows,
  total,
  initialCount,
  expanded,
  onToggleExpand,
  boardId,
  tableClassName = '',
  wrapClassName = '',
  wrapTestId,
  columns,
  activeSort,
  onSortChange,
  rankBar,
  evidence,
  mobile,
  expandLabel,
  collapseLabel,
}: {
  rows: readonly RankedRow<T>[];
  total: number;
  initialCount: number;
  expanded: boolean;
  onToggleExpand: () => void;
  boardId: string;
  tableClassName?: string;
  wrapClassName?: string;
  wrapTestId?: string;
  columns: readonly RankTableColumn<T, S>[];
  activeSort?: S;
  onSortChange?: (key: S) => void;
  rankBar: { readonly title: string; readonly conditions: readonly string[]; readonly onCollapse: () => void };
  evidence?: {
    readonly isOpen: (row: T) => boolean;
    readonly onToggle: (row: T) => void;
    readonly render: (row: T) => ReactNode;
  };
  mobile?: RankTableMobileSpec<T>;
  expandLabel?: ReactNode;
  collapseLabel?: ReactNode;
}) {
  const tableRef = useRef<HTMLDivElement>(null);
  const expandFocus = useDashboardExpandFocus();
  const totalCols = 2 + columns.length + (evidence ? 1 : 0);

  return (
    <>
      {expanded && (
        <DashboardRankBar title={rankBar.title} count={total} unit="国" conditions={rankBar.conditions} onCollapse={rankBar.onCollapse} />
      )}
      <div ref={tableRef} className={`dash-table-wrap ${wrapClassName} ds-surface`.trim()} data-testid={wrapTestId} data-dash-sticky-table>
        <table className={`dash-table ${tableClassName}`.trim()}>
          <thead>
            <tr>
              <th>排名</th>
              <th>文明</th>
              {columns.map((col) => {
                const isSorted = col.sort && activeSort === col.sort.key;
                return (
                  <th key={col.key} className={col.className} aria-sort={isSorted ? col.sort!.direction : undefined}>
                    {col.sort && onSortChange ? (
                      <button type="button" className="dash-sort-btn" onClick={() => onSortChange(col.sort!.key)} disabled={isSorted}>
                        {col.header}
                        {isSorted && <Icon name={col.sort.direction === 'ascending' ? 'arrow-up' : 'arrow-down'} />}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
              {evidence && <th>分项</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ rank, tied, item: row }) => {
              const open = evidence?.isOpen(row) === true;
              const desktopId = `${boardId}-${row.en}-evidence-desktop`;
              return (
                <Fragment key={row.en}>
                  <tr data-en={row.en}>
                    <td><DashboardRankBadge rank={rank} tied={tied} /></td>
                    <td><DashboardCivLink en={row.en} boardId={boardId} /></td>
                    {columns.map((col) => (
                      <td key={col.key} className={col.className}>{col.renderCell(row)}</td>
                    ))}
                    {evidence && (
                      <td>
                        <EvidenceToggleButton en={row.en} open={open} controlId={desktopId} onToggle={() => evidence.onToggle(row)} />
                      </td>
                    )}
                  </tr>
                  {evidence && open && (
                    <tr className="dash-evidence-row" data-evidence-for={row.en}>
                      <td colSpan={totalCols} id={desktopId}>{evidence.render(row)}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <ol className="dash-mobile-list">
          {rows.map(({ rank, tied, item: row }) => {
            const open = evidence?.isOpen(row) === true;
            const mobileId = `${boardId}-${row.en}-evidence-mobile`;
            const dlItems = mobile?.items
              ? mobile.items(row)
              : columns
                  .filter((col) => col.mobileLabel !== undefined)
                  .map((col) => ({ label: col.mobileLabel!, value: (col.renderMobile ?? col.renderCell)(row) }));
            return (
              <li key={row.en} data-en={row.en}>
                <div className={`dash-mobile-head${mobile?.headClassName ? ` ${mobile.headClassName}` : ''}`}>
                  <DashboardRankBadge rank={rank} tied={tied} />
                  <DashboardCivLink en={row.en} boardId={boardId} />
                  {mobile?.headExtra?.(row)}
                  {evidence && <EvidenceToggleButton en={row.en} open={open} controlId={mobileId} onToggle={() => evidence.onToggle(row)} />}
                </div>
                {dlItems.length > 0 && (
                  <dl>
                    {dlItems.map((item) => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {evidence && open && <div id={mobileId}>{evidence.render(row)}</div>}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="dash-table-footer">
        <DashboardExpandButton
          expanded={expanded}
          total={total}
          initialCount={initialCount}
          expandLabel={expandLabel}
          collapseLabel={collapseLabel}
          onToggle={(viaKeyboard) => {
            expandFocus({ resolveContainer: () => tableRef.current, expanded, viaKeyboard });
            onToggleExpand();
          }}
        />
      </div>
    </>
  );
}
