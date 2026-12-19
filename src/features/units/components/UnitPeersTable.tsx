/** 同类对照 3 至 4 列属性表。 */
import { useId, type FocusEvent } from 'react';
import { Link } from 'react-router-dom';
import type { PeerColumn, PeerComparisonResult } from '../../../domain/unitPeers';
import type { PeerMetricCell, PeerMetricTextPart } from '../../../domain/unitPeersMetrics';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { AgeImg, CostView, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

const typeShort = (type: PeerColumn['unit']['type']) => (type === 'UniqueUnit' ? '独特' : type === 'RegionalUnit' ? '区域' : '通用');

function CivSummary({ column, cz, id }: { column: PeerColumn; cz: (en: string) => string | undefined; id?: string }) {
  const names = column.unit.civs.map((en) => cz(en) ?? en);
  return (
    <span id={id} className="upeers-civs ds-muted-xs">
      {typeShort(column.unit.type)} · {names.length === 1 ? names[0] : names.length <= 3 ? names.join('、') : null}
      {names.length > 1 && <>{names.length <= 3 ? '（' : ''}<span className="num nw">{names.length} 文明</span>{names.length <= 3 ? '）' : ''}</>}
    </span>
  );
}

const PartsView = ({ parts }: { parts: readonly PeerMetricTextPart[] }) => (
  <>
    {parts.map((p, i) => {
      const cls = [p.num ? 'num' : '', p.nowrap ? 'nw' : ''].filter(Boolean).join(' ');
      return cls ? <span key={i} className={cls}>{p.text}</span> : <span key={i}>{p.text}</span>;
    })}
  </>
);

function CellMain({ rowKey, cell, column }: { rowKey: string; cell: PeerMetricCell; column: PeerColumn }) {
  if (cell.empty) return <span className="upeers-empty">—</span>;
  const source = column.isSubform ? column.owner : column.unit;
  if (rowKey === 'cost' && Object.values(source.cost).some((v) => typeof v === 'number' && v > 0)) {
    return <span className="upeers-cost num nw"><CostView c={source.cost} /></span>;
  }
  return <PartsView parts={cell.parts} />;
}

function revealFocusedColumn(event: FocusEvent<HTMLAnchorElement>) {
  const link = event.currentTarget;
  if (!link.matches(':focus-visible')) return;
  const head = link.closest<HTMLTableCellElement>('th.upeers-unit-head');
  const wrap = link.closest<HTMLElement>('.upeers-table-wrap');
  if (!head || !wrap) return;
  requestAnimationFrame(() => {
    if (!link.isConnected || document.activeElement !== link || !link.matches(':focus-visible') || wrap.scrollWidth <= wrap.clientWidth + 1) return;
    const wrapRect = wrap.getBoundingClientRect(), headRect = head.getBoundingClientRect();
    const metric = wrap.querySelector<HTMLElement>('.upeers-metric-head');
    const leftEdge = metric && getComputedStyle(metric).position === 'sticky' ? metric.getBoundingClientRect().right : wrapRect.left;
    const delta = headRect.left < leftEdge ? headRect.left - leftEdge : headRect.right > wrapRect.right ? headRect.right - wrapRect.right : 0;
    if (delta !== 0) wrap.scrollLeft += Math.sign(delta) * Math.ceil(Math.abs(delta));
  });
}

function ColumnHead({ column, cz }: { column: PeerColumn; cz: (en: string) => string | undefined }) {
  const baseId = useId();
  const [roleId, enId, ageId, civsId] = [`${baseId}-role`, `${baseId}-en`, `${baseId}-age`, `${baseId}-civs`];
  const zhName = <span className="upeers-head-zh nw">{column.unit.zh}</span>;
  return (
    <th scope="col" className={`upeers-unit-head${column.role === 'current' ? ' is-current' : ''}`}>
      <span className="upeers-head-inner ds-stack-md">
        <span id={roleId} className="upeers-head-topline ds-row-wrap">
          {column.crossAgeWarning && column.role === 'anchor' ? (
            <span className="upeers-cross-badge"><Icon name="triangle-alert" />跨代标杆</span>
          ) : (
            <span className={column.role === 'current' ? 'upeers-current-badge' : 'upeers-role-badge'}>{column.roleLabel}</span>
          )}
          {column.crossAgeWarning && column.role !== 'anchor' && <span className="upeers-cross-badge"><Icon name="triangle-alert" />跨代</span>}
        </span>
        <span className="upeers-head-mainline ds-row">
          <UnitIcon u={column.unit} />
          <span className="upeers-head-names ds-stack-md">
            {column.role === 'current' ? zhName : (
              <Link className="upeers-head-link" to={`/unit/${column.id}`} aria-describedby={`${roleId} ${enId} ${ageId} ${civsId}`} onFocus={revealFocusedColumn}>{zhName}</Link>
            )}
            <span id={enId} className="upeers-head-en nw">{column.unit.en}</span>
          </span>
        </span>
        <span className="upeers-head-meta ds-stack-md">
          <span id={ageId} className={`upeers-age num nw${column.crossAgeWarning ? ' is-cross-age' : ''}`}>
            <span className="upeers-age-icon" aria-hidden="true"><AgeImg age={column.displayAge} /></span>
            {AGE_SHORT_ZH[column.displayAge as 1 | 2 | 3 | 4]}时代
          </span>
          <CivSummary column={column} cz={cz} id={civsId} />
        </span>
      </span>
    </th>
  );
}

export function UnitPeersTable({ data, cz }: { data: PeerComparisonResult; cz: (en: string) => string | undefined }) {
  return (
    <div className="upeers-table-wrap ds-surface" role="region" tabIndex={0} aria-label="同类对照属性表" data-t="peers-table-wrap">
      <table className={`upeers-table upeers-table-cols-${data.columns.length}`} data-t="peers-table">
        <colgroup>
          <col className="upeers-col-metric" />
          {data.columns.map((c) => <col key={c.id} className="upeers-col-unit" />)}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="upeers-metric-head">对照项</th>
            {data.columns.map((c) => <ColumnHead key={`${c.id}:${c.role}`} column={c} cz={cz} />)}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row) => (
            <tr key={row.key} data-metric={row.key}>
              <th scope="row" className="upeers-metric-cell">{row.label}</th>
              {row.cells.map((cell, index) => {
                const column = data.columns[index]!;
                return (
                  <td key={`${row.key}:${column.id}`} className={`upeers-data-cell${index === 0 ? ' is-current' : ''}${cell.changed ? ' is-changed' : ''}`} {...(cell.changed ? { 'data-changed': 'true' } : {})}>
                    <span className="upeers-value"><CellMain rowKey={row.key} cell={cell} column={column} /></span>
                    {(cell.subParts?.length || cell.sub) && <span className="upeers-subvalue ds-field-label">{cell.subParts?.length ? <PartsView parts={cell.subParts} /> : cell.sub}</span>}
                    {cell.changed && <span className="upeers-changed-label">变化</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
