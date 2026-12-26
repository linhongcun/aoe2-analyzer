/** 单位 PK 双方首屏对照卡头。摘要卡承担常态配置展示与真实可折展「编辑/收起」开关。 */
import { Fragment, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import { AGE_ZH } from '../../../domain/ratings';
import { CivIcon, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { isUnavail, type SideState } from '../logic/duelSide';
import { unitTrainCount } from '../../../domain/trainBatch';
import {
  buildMixedSummaryViewModel,
  singleInvestmentDetailText,
  singleInvestmentPrimaryText,
  type MixedInvestment,
  type SingleInvestment,
} from '../logic/duelInvestment';
import type { MixedSideView } from '../logic/mixedDuel';
import type { MixedSideTechCountView } from '../logic/mixedTechCounts';
import { BuildingThumb } from './BuildingOptionPicker';
import { PkCost } from './PkCost';

function Metric({ label, value, invalid, wrap }: { label: string; value: ReactNode; invalid?: boolean; wrap?: boolean }) {
  return (
    <div className={`duel-compare-metric metric-${label === '训练投入' || label === '加权投入' || label === '配置投入' ? 'investment' : label === '已选科技' ? 'techs' : 'count'}`}>
      <dt>{label}</dt>
      <dd className={`duel-compare-value${wrap ? '' : ' num nw'}${invalid ? ' is-invalid' : ''}`}>{value}</dd>
    </div>
  );
}

export interface CompareToggleProps {
  readonly open?: boolean;
  readonly forcedOpen?: boolean;
  readonly forcedReason?: string;
  readonly controlsIds?: string;
  readonly onToggle?: () => void;
}

export function SingleDuelSummaryCard({
  k,
  side,
  count,
  investment,
  mode,
  unitSec = 0,
  vils = 1,
  open = false,
  forcedOpen = false,
  forcedReason,
  controlsIds,
  onToggle,
}: {
  k: 'a' | 'b';
  side: SideState;
  count: number | null;
  investment: SingleInvestment | null;
  mode: '1' | 'n' | 'r' | 'w' | 't';
  unitSec?: number;
  vils?: number;
} & CompareToggleProps) {
  const unavailable = isUnavail(side);
  const civ = civByEn(side.civ);
  const explicitTechs = Array.isArray(side.spec.techs) ? new Set(side.spec.techs).size : null;
  const techCount = unavailable ? explicitTechs : side.sel.size;
  const displayCount = unavailable ? null : count;
  const trainCount = unitTrainCount(side.owner);
  const sideLabel = `${k.toUpperCase()} 方`;
  const effectiveOpen = open || forcedOpen;
  const actionLabel = effectiveOpen ? '收起' : '编辑';
  const reasonId = forcedOpen && forcedReason ? `duel-compare-lock-${k}` : undefined;
  return (
    <article className={`duel-compare-card duel-compare-${k} side-${k}${effectiveOpen ? ' is-open' : ''}`} data-t={`duel-compare-${k}`}>
      <div className="duel-compare-top">
        <div className="duel-compare-media">
          <UnitIcon u={side.u} big />
          <span className={`ds-pill civ-side-badge is-${k} duel-compare-badge-narrow`}>{sideLabel}</span>
        </div>
        <div className="duel-compare-identity">
          <h2>
            <span className={`ds-pill civ-side-badge is-${k} duel-compare-badge-wide`}>{sideLabel}</span>
            <span className="duel-compare-name">{side.u.zh}</span>
          </h2>
          <p>
            {civ && <CivIcon c={civ} alt="" />}
            <span className="nw">{civ?.zh ?? side.civ}</span>
            <span aria-hidden="true">·</span>
            <span className="nw">{AGE_ZH[side.age]}</span>
          </p>
          {!unavailable && (
            <small className="duel-compare-price">
              <span className="duel-compare-price-label num nw">{trainCount > 1 ? `每批 ${trainCount} 名` : '每名单价'}</span>
              <PkCost cost={side.training.price.cost} base={side.training.before} />
            </small>
          )}
        </div>
        <button
          type="button"
          id={`duel-compare-edit-${k}`}
          className={`duel-compare-edit${effectiveOpen ? ' is-open' : ''}`}
          aria-expanded={effectiveOpen}
          aria-controls={controlsIds ?? `duel-form-${k}`}
          aria-disabled={forcedOpen ? 'true' : undefined}
          aria-describedby={reasonId}
          aria-label={`${actionLabel} ${sideLabel}`}
          onClick={() => {
            if (forcedOpen) return;
            onToggle?.();
          }}
        >
          <span>{actionLabel}</span>
          <Icon name={effectiveOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>
      <dl className="duel-compare-metrics">
        <Metric label="派出" value={displayCount === null ? '待修正' : `${displayCount} 名`} invalid={displayCount === null} />
        <Metric
          label={mode === 'w' ? '加权投入' : '训练投入'}
          value={investment ? singleInvestmentPrimaryText(investment, mode) : unavailable ? '暂无法核算' : displayCount === null ? '待修正' : '暂无法核算'}
          invalid={!investment}
        />
        <Metric label="已选科技" value={techCount === null ? '—' : `${techCount} 项`} invalid={unavailable} />
      </dl>
      {singleInvestmentDetailText(investment, mode, unitSec, vils) && (
        <p className="duel-compare-breakdown">{singleInvestmentDetailText(investment, mode, unitSec, vils)}</p>
      )}
      {unavailable && <p id={reasonId} className="duel-compare-warning">待修正：当前文明无法训练该单位</p>}
      {!unavailable && reasonId && forcedReason && <p id={reasonId} className="duel-compare-warning">{forcedReason}</p>}
    </article>
  );
}

export function MixedDuelSummaryCard({
  side,
  input,
  view,
  investment,
  pending = false,
  open = false,
  forcedOpen = false,
  forcedReason,
  controlsIds,
  onToggle,
  techCountView,
  onOpenSteadyModal,
}: {
  side: 'a' | 'b';
  input: MixedSideInput;
  view: MixedSideView;
  investment: MixedInvestment;
  pending?: boolean;
  techCountView?: MixedSideTechCountView | null;
  onOpenSteadyModal?: () => void;
} & CompareToggleProps) {
  const civ = civByEn(input.civ);
  const firstRow = view.rows[0];
  const firstBuilding = view.buildings?.[0];
  const title = pending ? '待配置对手' : (firstRow?.unit?.zh ?? firstBuilding?.building?.zh ?? '待配置');
  const summary = buildMixedSummaryViewModel(input, view, investment, pending);
  const fallbackTechCount = new Set(input.techs.filter(Boolean)).size;
  const techSummaryText = techCountView
    ? techCountView.summaryText
    : fallbackTechCount === 0
      ? '已选 0 项（无科技）'
      : `已选 ${fallbackTechCount} 项`;
  const techInvalid = techCountView ? techCountView.hasInvalid : summary.techInvalid;
  const sideLabel = `${side.toUpperCase()} 方`;
  const effectiveOpen = open || forcedOpen;
  const actionLabel = effectiveOpen ? '收起' : '编辑';
  const reasonId = forcedOpen && forcedReason ? `mix-compare-lock-${side}` : undefined;
  return (
    <article
      className={`duel-compare-card mix-compare-card duel-compare-${side} mix-compare-${side} side-${side} is-mixed${pending ? ' is-pending' : ''}${effectiveOpen ? ' is-open' : ''}`}
      data-t={`mix-compare-${side}`}
    >
      <div className="duel-compare-top">
        <div className="duel-compare-media">
          {!pending && firstRow?.unit ? (
            <UnitIcon u={firstRow.unit} big />
          ) : !pending && firstBuilding ? (
            <BuildingThumb pic={firstBuilding.building?.pic} size="md" />
          ) : (
            <span className="duel-compare-emptyicon" aria-hidden="true"><Icon name="castle" /></span>
          )}
          <span className={`ds-pill civ-side-badge is-${side} duel-compare-badge-narrow`}>{sideLabel}</span>
        </div>
        <div className="duel-compare-identity">
          <h2>
            <span className={`ds-pill civ-side-badge is-${side} duel-compare-badge-wide`}>{sideLabel}</span>
            <span className="duel-compare-name">{title}</span>
          </h2>
          {pending ? (
            <p>
              <span className="nw">{AGE_ZH[Number(input.age)] ?? '帝王时代'}</span>
            </p>
          ) : (
            <p>
              {civ && <CivIcon c={civ} alt="" />}
              <span className="nw">{civ?.zh ?? input.civ}</span>
              <span aria-hidden="true">·</span>
              <span className="nw">{AGE_ZH[Number(input.age)] ?? '时代待修正'}</span>
            </p>
          )}
          {!pending && (
            <small className="duel-compare-price duel-compare-mixcomp">
              <span className="duel-compare-mixkind num nw">
                {summary.kindLabel}
                {summary.extraRowsLabel && (
                  <>
                    <span aria-hidden="true"> · </span>
                    {summary.extraRowsLabel}
                  </>
                )}
              </span>
              {summary.compItems.map((item) => (
                <Fragment key={item}>
                  <span className="duel-compare-sep" aria-hidden="true">
                    {' · '}
                  </span>
                  <span className="num nw">{item}</span>
                </Fragment>
              ))}
            </small>
          )}
        </div>
        <button
          type="button"
          id={`mix-compare-edit-${side}`}
          className={`duel-compare-edit${effectiveOpen ? ' is-open' : ''}`}
          aria-expanded={effectiveOpen}
          aria-controls={controlsIds ?? `mix-form-${side}`}
          aria-disabled={forcedOpen ? 'true' : undefined}
          aria-describedby={reasonId}
          aria-label={`${actionLabel} ${sideLabel}`}
          onClick={() => {
            if (forcedOpen) return;
            onToggle?.();
          }}
        >
          <span>{actionLabel}</span>
          <Icon name={effectiveOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>
      {pending ? (
        <div className="duel-compare-pending" data-testid={`mix-compare-pending-${side}`}>
          <p>请先配置 B 方；配置完成后可核对双方投入</p>
          {onOpenSteadyModal && (
            <button type="button" className="mix-pending-pick-btn" data-testid={`mix-compare-pick-${side}`} onClick={onOpenSteadyModal}>
              <Icon name="scale" className="ic" />
              <span>选推荐对手</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <dl className="duel-compare-metrics">
            <Metric label={summary.countLabel} value={summary.countValue} invalid={summary.countInvalid} />
            <Metric label="配置投入" value={summary.investmentValue} invalid={summary.investmentInvalid} />
            <Metric label="已选科技" value={techSummaryText} invalid={techInvalid} wrap={techInvalid || techSummaryText.length > 8} />
          </dl>
          {summary.breakdownItems.length > 0 && (
            <p className="duel-compare-breakdown">
              {summary.breakdownItems.map((item, index) => (
                <span key={item.key} className="duel-compare-breakdown-group">
                  <span className="duel-compare-breakdown-item">
                    {item.label ? `${item.label} ` : ''}
                    <span className="num nw">{item.value}</span>
                  </span>
                  {index < summary.breakdownItems.length - 1 && (
                    <span className="duel-compare-breakdown-sep" aria-hidden="true">
                      {' · '}
                    </span>
                  )}
                </span>
              ))}
            </p>
          )}
          {summary.showWarning && <p id={reasonId} className="duel-compare-warning">待修正：修正本方配置后可核对训练费用。</p>}
          {!summary.showWarning && reasonId && forcedReason && <p id={reasonId} className="duel-compare-warning">{forcedReason}</p>}
        </>
      )}
    </article>
  );
}
