/** 同类雷达总说明与单轴数值/样本复算原生模态（桌面 580×90dvh，移动端底部面板，焦点陷阱与回焦）。 */
import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { EPSILON } from '../../../domain/unitCoreDelta';
import type { PeerAxisAggregate, PeerRadarReferenceModel, PeerStatAxisKey } from '../../../domain/unitPeerRadar';
import { fmtTrim4, type PeerStatCellModel } from '../../../domain/unitPeerRadarView';
import { UnitIcon } from '../../../shared/ui/art';
import { DRAWER_FOCUSABLE_SELECTOR, trapFocusTab } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  'age-auto': '时代自动',
  civ: '文明加成',
  'own-team': '本方团队',
  tech: '科技',
};

export type PeerSampleModalState = { readonly kind: 'overview' } | { readonly kind: 'axis'; readonly axisKey: PeerStatAxisKey };

export interface UnitPeerSampleModalProps {
  readonly modal: PeerSampleModalState | null;
  readonly reference: PeerRadarReferenceModel | null;
  readonly cells: readonly PeerStatCellModel[];
  readonly onClose: () => void;
}

function ratioPctText(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—';
  return `${(ratio * 100).toFixed(2)}%`;
}

function AxisSampleBody({ cell, agg, reference }: { cell: PeerStatCellModel; agg: PeerAxisAggregate; reference: PeerRadarReferenceModel }) {
  const excludedCols = reference.dedupColumns.filter((d) => !d.included);
  const baseIsZero = cell.baseValue !== null && Math.abs(cell.baseValue) <= EPSILON;

  return (
    <div className="ud-modal-stack">
      <div className="ud-modal-kpi-grid">
        <div className="ud-modal-kpi">
          <span className="ud-modal-kpi-lab">当前</span>
          <strong className="num nw">{cell.currentText}</strong>
          {cell.refStatus === 'ready' && cell.currentRatio !== null && (
            <span className="ud-modal-kpi-sub">
              实线占比 <span className="num nw">{ratioPctText(cell.currentRatio)}</span>
            </span>
          )}
        </div>
        <div className="ud-modal-kpi">
          <span className="ud-modal-kpi-lab">同类均值</span>
          <strong className="num nw">{cell.meanDetailText ?? '—'}</strong>
          {cell.refStatus === 'ready' && cell.meanRatio !== null && (
            <span className="ud-modal-kpi-sub">
              虚线占比 <span className="num nw">{ratioPctText(cell.meanRatio)}</span>
            </span>
          )}
        </div>
        <div className="ud-modal-kpi">
          <span className="ud-modal-kpi-lab">同类上限</span>
          <strong className="num nw">{cell.peakText ?? '—'}</strong>
        </div>
        <div className="ud-modal-kpi">
          <span className="ud-modal-kpi-lab">较均值</span>
          <strong className="num nw">
            {cell.diffFromMeanText ?? '—'}
            {cell.pctFromMeanText ? ` (${cell.pctFromMeanText})` : ''}
          </strong>
        </div>
      </div>

      {cell.refStatus === 'signed-only' && <p className="ud-modal-notice">本项含负值，仅看原值与点差，不比较半径或高低。</p>}
      {cell.refStatus === 'all-zero' && <p className="ud-modal-notice">上限和均值均为 0，不计算占比、变化率或高低。</p>}
      {cell.refStatus === 'insufficient-sample' && <p className="ud-modal-notice">有效单位不足 3 个，本项不作同类比较。</p>}
      {cell.exceedsPeak && <p className="ud-modal-notice">当前实值超出同类上限，图示封顶于外圈，点差与变化率仍按原值计算。</p>}
      {!agg.currentIncluded && agg.status !== 'no-table' && <p className="ud-modal-notice">本项未计入自身。</p>}

      {cell.baseText !== null && (
        <section className="ud-modal-section" aria-label="较自身基础与四项来源">
          <h3>较自身基础</h3>
          <p className="ud-modal-line">
            同档同形态基础 <span className="num nw">{cell.baseText}</span> {cell.unitLabel}
            {cell.selfDeltaText !== null && (
              <>
                {' · '}差值 <strong className="num nw">{cell.selfDeltaText}</strong>
              </>
            )}
          </p>
          {cell.selfDeltaParts.length > 0 && (
            <ul className="ud-modal-parts">
              {cell.selfDeltaParts.map((part) => (
                <li key={part.source}>
                  <span>{SOURCE_LABELS[part.source] ?? part.source}</span>
                  <span className="num nw">{part.deltaText}</span>
                </li>
              ))}
            </ul>
          )}
          {baseIsZero && <p className="ud-modal-sub">基础为 0，只显示点差。</p>}
          <p className="ud-modal-sub">先用原值求差，再取两位小数。</p>
        </section>
      )}

      {agg.peakHolders.length > 0 && (
        <section className="ud-modal-section" aria-label="同类上限峰值来源">
          <h3>
            同类上限峰值（<span className="num nw">{cell.peakText}</span>）
          </h3>
          <ul className="ud-modal-peaks">
            {agg.peakHolders.map((holder) => (
              <li key={`${holder.unitId}-${holder.civ}`}>
                <Link to={`/unit/${holder.unitId}?civ=${holder.civ}`} onClick={() => undefined}>
                  {holder.civZh} · {holder.unitZh}
                </Link>
                <span className="num nw">{fmtTrim4(holder.value)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ud-modal-section" aria-label="逐单位逐文明样本复算">
        <h3>
          <span className="num nw">{agg.subjectCount} 个有效单位</span> · <span className="num nw">{agg.comboCount} 组文明</span> · 帝王满科技
        </h3>
        <div className="ud-modal-subjects">
          {agg.subjects.map((subject) => {
            const ageLabel = AGE_SHORT_ZH[subject.column.displayAge as 1 | 2 | 3 | 4] ?? String(subject.column.displayAge);
            return (
              <details key={subject.column.id} className="ud-modal-subject" data-sample-unit={subject.column.id}>
                <summary className="ud-modal-subject-sum">
                  <span className="ud-modal-subject-main">
                    <UnitIcon u={subject.column.unit} />
                    <span>
                      <strong>{subject.column.unit.zh}</strong>
                      {subject.isCurrent && <span className="ud-modal-pill">当前</span>}
                      {subject.column.crossAgeWarning && <span className="ud-modal-pill is-warn">跨时代</span>}
                      <span className="ud-modal-subject-meta">
                        {ageLabel}时代 · 有效 <span className="num nw">{subject.validCount}</span> / <span className="num nw">{subject.totalCivs} 文明</span>
                      </span>
                    </span>
                  </span>
                  <span className="ud-modal-subject-mean num nw">
                    {subject.unitMean !== null ? fmtTrim4(subject.unitMean) : (subject.excludedReason ?? '无有效样本')}
                  </span>
                </summary>
                {subject.civSamples.length > 0 ? (
                  <ul className="ud-modal-civ-list">
                    {subject.civSamples.map((sample) => (
                      <li key={sample.civ}>
                        <Link to={`/unit/${subject.column.id}?civ=${sample.civ}`}>{sample.civZh}</Link>
                        <span className="num nw">{fmtTrim4(sample.value)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="ud-modal-sub">无有效样本（{subject.excludedReason ?? '不适用'}）。</p>
                )}
              </details>
            );
          })}
          {excludedCols.map((item) => (
            <div key={item.column.id} className="ud-modal-excluded">
              <UnitIcon u={item.column.unit} />
              <span>
                <strong>{item.column.unit.zh}</strong> · 同一单位的另一形态，未重复计入
              </span>
            </div>
          ))}
        </div>
      </section>

      <p className="ud-modal-foot-note">显示值按需舍入，提示按原值判断。只作资料对照。</p>
    </div>
  );
}

export function UnitPeerSampleModal({ modal, reference, cells, onClose }: UnitPeerSampleModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!modal || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      trapFocusTab(event, dialogRef.current, DRAWER_FOCUSABLE_SELECTOR);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modal, onClose]);

  if (!modal) return null;

  const isAxis = modal.kind === 'axis';
  const cell = isAxis ? cells.find((c) => c.key === modal.axisKey) : undefined;
  const agg = isAxis && reference ? reference.axes[modal.axisKey] : undefined;
  const heading = isAxis && cell ? `${cell.label} · 数值与样本` : '雷达图的比较依据';

  return (
    <div
      className="ud-modal-backdrop"
      data-t="unit-peer-sample-modal"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="ud-modal-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="ud-modal-head">
          <h2 id={titleId}>{heading}</h2>
          <button ref={closeBtnRef} type="button" className="ud-modal-close" onClick={onClose} aria-label="关闭说明">
            <Icon name="x" />
            <span>关闭说明</span>
          </button>
        </header>

        <div className="ud-modal-body">
          {isAxis && cell && agg && reference ? (
            <AxisSampleBody cell={cell} agg={agg} reference={reference} />
          ) : (
            <div className="ud-modal-stack">
              <h3>青色实线看当前，灰色虚线看均值</h3>
              <p>
                当前值随文明与科技变化。参照统一用帝王满科技，先求各单位在可训练文明中的平均值，再把各单位等权平均。每项外圈取所有有效组合中的最高值，各项上限可能来自不同配置。
              </p>
              <p>
                裸 DPS 只算单次主攻击除以有效间隔。未计额外弹道、命中、目标护甲或克制。图形面积和高低提示不能预测胜负。
              </p>
              {reference && reference.dedupColumns.length > 0 && (
                <section className="ud-modal-section" aria-label="当前同类样本组成">
                  <h3>当前参照：本表同类 · {reference.archetypeZh}</h3>
                  <ul className="ud-modal-peaks">
                    {reference.dedupColumns.map((entry) => (
                      <li key={entry.column.id}>
                        <span>{entry.column.unit.zh}</span>
                        <span>{entry.included ? '计入参照' : '同一单位的另一形态，未重复计入'}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="ud-modal-foot-note">显示值按需舍入，提示按原值判断。只作资料对照。</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
