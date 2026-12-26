/** 通用 4 格物理诱因条与样本限制折叠块（issue 2644）。 */
import { useState } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import type { StrategyPhysicalCardItem } from '../strategyWorkbenchContract';

export interface StrategyPhysicalStripProps {
  readonly cards: readonly [
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
    StrategyPhysicalCardItem,
  ];
  readonly sampleMetaLine: string;
  readonly sampleLimitsLines: readonly string[];
  readonly busyMessage: string | null;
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

export function StrategyPhysicalStrip({ cards, sampleMetaLine, sampleLimitsLines, busyMessage }: StrategyPhysicalStripProps) {
  const [open, setOpen] = useState(false);

  return (
    <section className="st-card st-physical" aria-label="地图物理条件" aria-busy={busyMessage ? 'true' : undefined}>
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

      <div className="st-physical-meta">
        <span className="st-meta-text">{busyMessage ?? sampleMetaLine}</span>
        <button
          type="button"
          className="st-link-btn"
          aria-expanded={open}
          aria-controls="strategy-sample-limits"
          onClick={() => setOpen((v) => !v)}
        >
          <span>查看样本与限制</span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>

      {open && (
        <div id="strategy-sample-limits" className="st-limits-panel">
          <ul>
            {sampleLimitsLines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
