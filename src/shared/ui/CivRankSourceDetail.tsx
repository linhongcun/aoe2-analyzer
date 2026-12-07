import type { ReactNode } from 'react';
import { AGE_ZH } from '../../domain/ratings';
import type { AutoGroup, RankDifference } from '../../domain/rankSource';
import { Icon } from './Icon';
import { NumWrappedText } from './widgets';

export const sourceKindLabel = { civ: '文明自动', 'own-team': '本方团队自动', regional: '地区共通' } as const;

export function RankSourceTrigger({
  narrow,
  panelId,
  triggerKey,
  label,
  expanded,
  onClick,
  text,
  testId,
}: {
  narrow: boolean;
  panelId: string;
  triggerKey: string;
  label: string;
  expanded: boolean;
  onClick: () => void;
  text: string;
  testId?: string;
}) {
  if (narrow)
    return (
      <span className="ucr-source-text" data-t={testId}>
        <NumWrappedText text={text} />
      </span>
    );
  return (
    <button
      type="button"
      className="ucr-source-btn"
      data-t={testId}
      data-rank-trigger={triggerKey}
      aria-label={`${expanded ? '收起' : '展开'}${label}：${text}`}
      aria-controls={panelId}
      aria-expanded={expanded}
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
    >
      <span>
        <NumWrappedText text={text} />
      </span>
      <Icon name={expanded ? 'chevron-up' : 'chevron-down'} aria-hidden="true" />
    </button>
  );
}

export function RankRowTrigger({ civZh, panelId, expanded, onClick }: { civZh: string; panelId: string; expanded: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ucr-exp-btn"
      data-rank-trigger="row"
      aria-expanded={expanded}
      aria-controls={panelId}
      aria-label={`${expanded ? '收起' : '展开'}${civZh}明细`}
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
    >
      <Icon name={expanded ? 'chevron-up' : 'chevron-down'} aria-hidden="true" />
    </button>
  );
}

export function RankDetailRow({
  panelId,
  civ,
  open,
  narrow,
  colSpan,
  children,
}: {
  panelId: string;
  civ: string;
  open: boolean;
  narrow: boolean;
  colSpan: number;
  children?: ReactNode;
}) {
  return (
    <tr
      id={panelId}
      hidden={!open}
      className={`ucr-detail-row${narrow ? '' : ' ucr-source-detail-row'}`}
      data-rank-panel=""
      data-rank-civ={civ}
      data-civ-detail={narrow && open ? civ : undefined}
    >
      <td colSpan={colSpan}>{open && children}</td>
    </tr>
  );
}

export function RankSourceCard({
  title,
  condition,
  note,
  details,
  label,
  testId,
  contentKey,
  children,
}: {
  title: string;
  condition: string;
  note?: string;
  details?: readonly string[];
  label: string;
  testId: string;
  contentKey: string;
  children: ReactNode;
}) {
  return (
    <section className="ucr-source-card" aria-label={label} data-t={testId} data-rank-content={contentKey}>
      <div className="ucr-source-copy">
        <div className="ucr-source-head ds-wrap">
          <strong>
            <NumWrappedText text={title} />
          </strong>
          <span>
            <NumWrappedText text={condition} />
          </span>
        </div>
        {note && (
          <p className="ucr-source-note">
            <NumWrappedText text={note} />
          </p>
        )}
        {!!details?.length && (
          <ul className="ucr-source-notes">
            {details.map((text, i) => (
              <li key={i}>
                <NumWrappedText text={text} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="ucr-source-values">{children}</div>
    </section>
  );
}

export function RankDifferenceTable<C extends string>({
  metrics,
  labels,
  columns,
  value,
}: {
  metrics: readonly RankDifference<C>[];
  labels: Record<C, string>;
  columns: readonly [string, string];
  value: (col: C, amount: number, after: boolean) => ReactNode;
}) {
  return (
    <table className="ucr-source-metrics">
      <thead>
        <tr>
          <th scope="col">属性</th>
          {columns.map((text) => (
            <th key={text} scope="col">
              {text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {metrics.map(({ col, before, after }) => (
          <tr key={col} data-metric={col}>
            <th scope="row">{labels[col]}</th>
            <td>{value(col, before, false)}</td>
            <td>
              <strong>{value(col, after, true)}</strong>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AutoRankCard<C extends AutoGroup['diffs'][number]['col']>({
  group,
  civZh,
  labels,
  value,
  building = false,
}: {
  group: AutoGroup<C>;
  civZh: string;
  labels: Record<C, string>;
  value: (col: C, value: number) => ReactNode;
  building?: boolean;
}) {
  const { key, kind, title, age, diffs, notes } = group;
  const condition = `${AGE_ZH[age]} · ${sourceKindLabel[kind]}${kind !== 'regional' && !building ? '生效' : ''}`;
  const note = kind === 'own-team' ? `只选${civZh}也生效。` : '仅比较这项加成，其余条件相同。';
  return (
    <RankSourceCard title={title} condition={condition} note={note} details={notes} label={`${title}来源明细`} testId="rank-auto-detail" contentKey={key}>
      <RankDifferenceTable metrics={diffs} labels={labels} columns={['未计入本项', '已计入本项']} value={value} />
    </RankSourceCard>
  );
}
