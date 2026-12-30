/** StrategyCivComparisonTable 单元格与组合副指标展示组件（issue 2681）。 */
import { formatComparisonDelta } from '../strategyComparisonFormat';
import type {
  StrategyCivComparisonCell,
  StrategyCivComparisonColumn,
  StrategyComparisonMetricItem,
} from '../strategyWorkbenchContract';

function SecondaryMetricList({
  items,
  colNeutral,
}: {
  readonly items: readonly StrategyComparisonMetricItem[];
  readonly colNeutral: boolean;
}) {
  return (
    <ul className="st-cmp-secondary">
      {items.map((item) => {
        const d = formatComparisonDelta(item, colNeutral);
        return (
          <li key={item.key} className="st-cmp-sec-item">
            <span className="st-cmp-sec-label">{item.label ?? item.key}</span>
            <span className="num nw">{item.formattedValue}</span>
            {d.text && (
              <span className={`st-cmp-delta is-${d.tone}`} title={d.title}>
                <span className="num nw">{d.text}</span>
              </span>
            )}
            {item.neutral && item.neutralReason && (
              <span className="st-cmp-reason">{item.neutralReason}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ComparisonCellView({
  cell,
  col,
}: {
  readonly cell: StrategyCivComparisonCell | undefined;
  readonly col: StrategyCivComparisonColumn;
}) {
  if (!cell || cell.kind === 'na') {
    const reason = cell?.kind === 'na' ? cell.notApplicableReason : '当前条件无数据';
    return (
      <div className="st-cmp-cell-body is-na">
        <span className="st-cmp-na">不适用（{reason}）</span>
        {cell?.subNote && <span className="st-cmp-subnote">{cell.subNote}</span>}
      </div>
    );
  }
  const colNeutral = Boolean(col.neutral || col.direction === 'neutral');
  if (cell.kind === 'category') {
    return (
      <div className="st-cmp-cell-body">
        <span className={`st-cmp-cat is-${cell.categoryTone ?? 'neutral'}`}>{cell.categoryLabel}</span>
        {cell.secondary && cell.secondary.length > 0 && (
          <SecondaryMetricList items={cell.secondary} colNeutral={colNeutral} />
        )}
        {cell.subNote && <span className="st-cmp-subnote">{cell.subNote}</span>}
      </div>
    );
  }
  const primaryDelta = formatComparisonDelta(cell.primary, colNeutral);
  return (
    <div className="st-cmp-cell-body">
      <div className="st-cmp-primary-line">
        <strong className="st-cmp-primary-val num nw">{cell.primary.formattedValue}</strong>
        {primaryDelta.text && (
          <span className={`st-cmp-delta is-${primaryDelta.tone}`} title={primaryDelta.title}>
            <span className="num nw">{primaryDelta.text}</span>
          </span>
        )}
      </div>
      {cell.primary.neutral && cell.primary.neutralReason && (
        <span className="st-cmp-reason">{cell.primary.neutralReason}</span>
      )}
      {cell.secondary && cell.secondary.length > 0 && (
        <SecondaryMetricList items={cell.secondary} colNeutral={colNeutral} />
      )}
      {cell.subNote && <span className="st-cmp-subnote">{cell.subNote}</span>}
    </div>
  );
}
