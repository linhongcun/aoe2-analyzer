/** 单位 PK 双方首屏对照卡头。表单只保留编辑控件，读数在此唯一展示。 */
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
import { BuildingThumb } from './BuildingOptionPicker';
import { PkCost } from './PkCost';

const focusById = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
};

function Metric({ label, value, invalid }: { label: string; value: ReactNode; invalid?: boolean }) {
  return (
    <div className={`duel-compare-metric metric-${label === '训练投入' || label === '加权投入' || label === '配置投入' ? 'investment' : label === '已选科技' ? 'techs' : 'count'}`}>
      <dt>{label}</dt>
      <dd className={invalid ? 'duel-compare-value num nw is-invalid' : 'duel-compare-value num nw'}>{value}</dd>
    </div>
  );
}

export function SingleDuelSummaryCard({
  k,
  side,
  count,
  investment,
  mode,
  unitSec = 0,
  vils = 1,
}: {
  k: 'a' | 'b';
  side: SideState;
  count: number | null;
  investment: SingleInvestment | null;
  mode: '1' | 'n' | 'r' | 'w' | 't';
  unitSec?: number;
  vils?: number;
}) {
  const unavailable = isUnavail(side);
  const civ = civByEn(side.civ);
  const explicitTechs = Array.isArray(side.spec.techs) ? new Set(side.spec.techs).size : null;
  const techCount = unavailable ? explicitTechs : side.sel.size;
  const displayCount = unavailable ? null : count;
  const trainCount = unitTrainCount(side.owner);
  return (
    <article className={`duel-compare-card duel-compare-${k} side-${k}`} data-t={`duel-compare-${k}`}>
      <div className="duel-compare-top">
        <UnitIcon u={side.u} big />
        <div className="duel-compare-identity">
          <h2>
            <span className={`ds-pill civ-side-badge is-${k}`}>{k.toUpperCase()} 方</span>
            <span>{side.u.zh}</span>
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
        <button type="button" id={`duel-compare-edit-${k}`} className="duel-compare-edit" aria-label={`编辑 ${k.toUpperCase()} 方`} onClick={() => focusById(`duel-${k}-unit`)}>
          编辑
          <Icon name="chevron-down" className="ic" />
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
      {unavailable && <p className="duel-compare-warning">待修正：当前文明无法训练该单位</p>}
    </article>
  );
}

export function MixedDuelSummaryCard({
  side,
  input,
  view,
  investment,
  pending = false,
}: {
  side: 'a' | 'b';
  input: MixedSideInput;
  view: MixedSideView;
  investment: MixedInvestment;
  pending?: boolean;
}) {
  const civ = civByEn(input.civ);
  const firstRow = view.rows[0];
  const firstBuilding = view.buildings?.[0];
  const title = pending ? '待配置对手' : (firstRow?.unit?.zh ?? firstBuilding?.building?.zh ?? '待配置');
  const techCount = new Set(input.techs.filter(Boolean)).size;
  const summary = buildMixedSummaryViewModel(input, view, investment, pending);
  return (
    <article
      className={`duel-compare-card mix-compare-card duel-compare-${side} mix-compare-${side} side-${side} is-mixed${pending ? ' is-pending' : ''}`}
      data-t={`mix-compare-${side}`}
    >
      <div className="duel-compare-top">
        {!pending && firstRow?.unit ? (
          <UnitIcon u={firstRow.unit} big />
        ) : !pending && firstBuilding ? (
          <BuildingThumb pic={firstBuilding.building?.pic} size="md" />
        ) : (
          <span className="duel-compare-emptyicon" aria-hidden="true"><Icon name="castle" /></span>
        )}
        <div className="duel-compare-identity">
          <h2>
            <span className={`ds-pill civ-side-badge is-${side}`}>{side.toUpperCase()} 方</span>
            <span>{title}</span>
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
          className="duel-compare-edit"
          aria-label={`编辑 ${side.toUpperCase()} 方`}
          onClick={() => focusById(pending || !input.rows.length ? `mix-${side}-civ` : `mix-${side}-unit-0`)}
        >
          编辑
          <Icon name="chevron-down" className="ic" />
        </button>
      </div>
      {pending ? (
        <p className="duel-compare-pending" data-testid={`mix-compare-pending-${side}`}>
          配置完成后可核对双方投入
        </p>
      ) : (
        <>
          <dl className="duel-compare-metrics">
            <Metric label={summary.countLabel} value={summary.countValue} invalid={summary.countInvalid} />
            <Metric label="配置投入" value={summary.investmentValue} invalid={summary.investmentInvalid} />
            <Metric label="已选科技" value={`${techCount} 项`} invalid={summary.techInvalid} />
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
          {summary.showWarning && <p className="duel-compare-warning">待修正：修正本方配置后可核对训练费用。</p>}
        </>
      )}
    </article>
  );
}
