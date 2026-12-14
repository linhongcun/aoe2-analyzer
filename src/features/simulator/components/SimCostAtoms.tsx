import { Fragment } from 'react';
import { RES_ZH } from '../../../domain/ratings';
import { ARMY_RES } from '../../../domain/researchCostMath';
import type { SimEffectiveCostView } from '../../../domain/simEffectiveCost';
import type { SimResearchSummary } from '../../../domain/simResearchCost';
import type { Cost, Unit } from '../../../domain/types';
import { RK, StatIcon } from '../../../shared/ui/art';

const RES_SHORT: Record<string, string> = { Food: '食', Wood: '木', Gold: '金', Stone: '石' };

function fmtCostNum(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded) < 1e-9 || Object.is(rounded, -0)) return '0';
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

/** Fixed-order resource cost with game icons and Chinese short suffixes, keeping every item .num.nw. */
export function SimResourceList({ cost, base, compact = false }: { cost: Cost; base?: Cost; compact?: boolean }) {
  const keys = ARMY_RES.filter((res) => (cost[res] ?? 0) > 0 || (cost[res] === 0 && (base?.[res] ?? 0) > 0));
  if (!keys.length) return <span className="num nw">—</span>;
  return (
    <span className={compact ? 'simw-res-list is-compact' : 'simw-res-list'}>
      {keys.map((res) => (
        <span key={res} className="simw-res-item num nw" data-res={res} data-zero={cost[res] === 0 ? 'true' : undefined}>
          <StatIcon k={RK[res] ?? ''} t={RES_ZH[res]} />
          {fmtCostNum(cost[res] ?? 0)} {RES_SHORT[res] ?? res}
        </span>
      ))}
    </span>
  );
}

/** Plain-text fixed-order resource list (no icons), used for catalog base prices and itemized comparisons. */
export function SimPlainCost({ cost, base }: { cost: Cost; base?: Cost }) {
  const keys = ARMY_RES.filter((res) => (cost[res] ?? 0) > 0 || (cost[res] === 0 && (base?.[res] ?? 0) > 0));
  if (!keys.length) return <span className="num nw">—</span>;
  return (
    <span className="simw-plain-cost">
      {keys.map((res, idx) => (
        <Fragment key={res}>
          {idx > 0 && ' '}
          <span className="num nw">
            {fmtCostNum(cost[res] ?? 0)} {RES_SHORT[res] ?? res}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Compact one-line training price summary shown at the foot of the live card. */
export function SimUnitTrainingInline({ unit, effectiveCost }: { unit: Unit; effectiveCost: SimEffectiveCostView | undefined }) {
  const origin = unit.formOrigin;
  if (origin) {
    return (
      <p className="simw-train-inline" data-t="simw-train-inline">
        <span className="simw-train-label">造价归属原单位「{origin.ownerZh}」</span>
        <SimResourceList cost={origin.ownerCost} compact />
      </p>
    );
  }
  if (!effectiveCost) return null;
  const isPair = (effectiveCost.trainCount ?? 1) > 1;
  return (
    <p className="simw-train-inline" data-t="simw-train-inline">
      <span className="simw-train-label">{isPair ? '每对训练价' : '单兵训练价'}</span>
      <SimResourceList cost={effectiveCost.cost} base={effectiveCost.base} compact />
    </p>
  );
}

/** Unified research bill card content shared by the desktop live card and the full result ledger. */
export function SimResearchBlock({
  selectedCount,
  summary,
  asLedger = false,
}: {
  selectedCount: number;
  summary: SimResearchSummary;
  /** Render with .sim-summary and .sim-summary-title hooks in the full result section. */
  asLedger?: boolean;
}) {
  const TitleTag = asLedger ? 'h3' : 'p';
  const showBaseLine = summary.verifiedCount > 0 && (summary.discounted || summary.allFree || summary.allVerifiedFree) && summary.costDiffersFromBase;

  const costContent = (() => {
    if (summary.state === 'empty') {
      return <span className="simw-bill-empty num nw">—</span>;
    }
    if (summary.state === 'unverified-only') {
      return (
        <span className="simw-bill-unverified nw" data-t={asLedger ? 'sim-summary-unverified-only' : undefined}>
          费用未核实
        </span>
      );
    }
    if (summary.state === 'partial') {
      return (
        <span className="simw-bill-partial">
          <span className="simw-bill-partial-tag nw">已核小计</span>
          {summary.allVerifiedFree ? (
            <span className="simw-bill-zero num nw" data-t={asLedger ? 'sim-summary-free' : undefined}>
              0 资源
            </span>
          ) : (
            <SimResourceList cost={summary.cost} base={summary.discounted ? summary.baseCost : undefined} />
          )}
        </span>
      );
    }
    if (summary.state === 'free' || summary.allVerifiedFree) {
      return (
        <span className="simw-bill-zero num nw" data-t={asLedger ? 'sim-summary-free' : undefined}>
          0 资源
        </span>
      );
    }
    return <SimResourceList cost={summary.cost} base={summary.discounted ? summary.baseCost : undefined} />;
  })();

  return (
    <section
      id={asLedger ? 'sim-research-bill' : undefined}
      tabIndex={asLedger ? -1 : undefined}
      className={asLedger ? 'sim-summary simw-bill-card' : 'simw-bill-inline'}
      aria-label="累计研究费用"
      data-t={asLedger ? 'simw-research-ledger' : 'simw-live-research'}
    >
      <div className="simw-bill-head">
        <TitleTag className={asLedger ? 'sim-summary-title simw-bill-title' : 'simw-bill-title'}>
          累计研究费用
          {asLedger && <span className="sr-only">（{selectedCount} 项）</span>}
        </TitleTag>
        <span className="simw-bill-counts" data-t={asLedger ? 'simw-bill-counts' : undefined}>
          <span className="num nw">{selectedCount} 项</span>
          <span aria-hidden="true"> · </span>
          <span className="num nw">免费 {summary.freeCount} 项</span>
        </span>
      </div>

      <div className="simw-bill-grid">
        <div className="simw-bill-col">
          <span className="simw-bill-k">一次性实付</span>
          <div className="sim-summary-cost simw-bill-val" data-state={summary.state}>
            {costContent}
          </div>
        </div>
        <div className="simw-bill-col is-right">
          <span className="simw-bill-k">目录时长</span>
          <strong className="simw-bill-time num nw">{summary.time} 秒</strong>
        </div>
      </div>

      {showBaseLine && (
        <p className="simw-bill-base" data-t={asLedger ? 'sim-summary-base' : undefined}>
          <span>目录原价</span> <SimPlainCost cost={summary.baseCost} />
        </p>
      )}

      {summary.state === 'empty' && <p className="simw-bill-hint">尚未勾选科技，自动效果照常计入。</p>}

      {summary.unverifiedCount > 0 && (
        <p className="simw-bill-callout is-warn" data-t={asLedger ? 'sim-summary-unverified-note' : undefined}>
          有 <span className="num nw">{summary.unverifiedCount} 项</span>费用未核实，未计入金额。项数与目录时长照计。
        </p>
      )}

      {summary.orderConflict && (
        <p className="simw-bill-callout is-warn" data-t={asLedger ? 'sim-summary-order-note' : undefined}>
          研究顺序可能影响费用。{summary.orderConflict.modifierNames.join('、')}会影响
          {summary.orderConflict.affectedNames.join('、')}的费用，请核对研究顺序。
        </p>
      )}

      {summary.decimalCount > 0 && (
        <p className="simw-bill-callout is-info" data-t={asLedger ? 'sim-summary-decimal-note' : undefined}>
          折后价最多保留两位小数，游戏内是否取整未核实。
        </p>
      )}

      <p className="simw-bill-time-note" data-t={asLedger ? 'sim-summary-time-note' : undefined}>
        未扣免费科技瞬时完成，未计加速与并行。目录时长不代表实际等待。
      </p>
    </section>
  );
}
