/**
 * 阿拉伯 4 专题通用 4 格物理指标正文组件（issue 2682）。
 * 作为 physicalCustomBody 传给共享壳层以展示自定义 physicalSectionTitle，样本限制仍由壳层单次渲染。
 */
import type { StrategyPhysicalCardItem } from '../strategyWorkbenchContract';

export interface StrategyArabiaPhysicalGridProps {
  readonly cards: readonly [
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
  ];
}

function renderRangeOrCount(text: string) {
  const idx = text.indexOf('：');
  if (idx > 0 && text.startsWith('P10–P90')) {
    const label = text.slice(0, idx + 1);
    const val = text.slice(idx + 1).trim();
    return (
      <>
        <span>{label}</span>
        <span className="num nw">{val}</span>
      </>
    );
  }
  return <span className="num">{text}</span>;
}

export function StrategyArabiaPhysicalGrid({ cards }: StrategyArabiaPhysicalGridProps) {
  return (
    <div className="st-physical-grid">
      {cards.map((card) => (
        <div key={card.id} className="st-phys-cell">
          <div className="st-phys-label">
            <span>{card.label}</span>
            {card.metricTag && <span className="st-phys-tag">{card.metricTag}</span>}
          </div>
          <div className="st-phys-val num nw">{card.missingReason ? '样本不足' : card.valueText}</div>
          <div className="st-phys-sub">{card.missingReason ?? renderRangeOrCount(card.rangeOrCountText)}</div>
        </div>
      ))}
    </div>
  );
}
