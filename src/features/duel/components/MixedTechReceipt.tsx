/**
 * 混编对战共用科技列表与单位行明细的逐行说明展示组件。
 * 复用 mixedTechReceipt.ts 同源推导，保持原生 label/checkbox 与 details/summary 语义不变。
 */
import type { ReactNode } from 'react';
import { formatMixedBallisticsScope } from '../../../domain/ballistics';
import type { MixedSideInput } from '../../../domain/mixedDuelParams';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import {
  buildMixedRowTechReceipts,
  buildMixedTechOptionReceipt,
  type MixedTechReceiptContext,
} from '../logic/mixedTechReceipt';
import type { MixedSideView, MixedTechOption } from '../logic/mixedDuel';
import '../mixed-tech-receipt.css';

export type { MixedReceiptPhase, MixedTechReceiptContext } from '../logic/mixedTechReceipt';

export function MixedTechOptionContent({
  ctx,
  side,
  opt,
  input,
  sideView,
  receiptCtx,
  formatLegacyEffect,
}: {
  ctx: SimContext;
  side: 'a' | 'b';
  opt: MixedTechOption;
  input: MixedSideInput;
  sideView: MixedSideView;
  receiptCtx?: MixedTechReceiptContext;
  formatLegacyEffect: (opt: MixedTechOption) => ReactNode;
}) {
  const receipt = buildMixedTechOptionReceipt({ ctx, side, opt, input, sideView, receiptCtx });
  const { t, rows, chargeOnlyRows, buildingIndices, garrisonBuildingIndices } = opt;

  if (receipt.useLegacyFixedFormat) {
    const scope = rows.length ? formatMixedBallisticsScope(rows, chargeOnlyRows ?? []) : null;
    const targetParts: string[] = [];
    if (rows.length) targetParts.push(`第 ${rows.map((i) => i + 1).join('、')} 行`);
    if (buildingIndices?.length) targetParts.push(`建筑 ${buildingIndices.map((i) => i + 1).join('、')}`);
    if (garrisonBuildingIndices?.length) targetParts.push(`驻军（建筑 ${garrisonBuildingIndices.map((i) => i + 1).join('、')}）`);
    return (
      <span className="mtr-body">
        <span className="mtr-name">{t.zh}</span>
        <small>
          {receipt.ageLabel} · 适用 <span className="num nw">{targetParts.join('、')}</span> · {formatLegacyEffect(opt)}
        </small>
        {scope && (
          <span className="mix-check-scope" data-t="mix-scope-note">
            {scope.kind === 'rows' ? (
              <>
                <span className="num nw">第 {scope.rowNumbers} 行</span>仅蓄力远程攻击适用。
              </>
            ) : (
              scope.text
            )}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="mtr-body" data-t="mix-tech-receipt">
      <span className="mtr-head">
        <span className="mtr-name">{t.zh}</span>
        {receipt.pills.map((pill, idx) => (
          <span key={`${pill.text}-${idx}`} className={`mtr-pill is-${pill.tone} nw`} data-t="mix-tech-pill">
            {pill.text}
          </span>
        ))}
      </span>
      <span className="mtr-sub">
        <span className="mtr-age nw">{receipt.ageLabel}</span>
        {receipt.segments.map((seg) => {
          const joinedRows = seg.rowCodes.join('、');
          if (seg.kind === 'excluded') {
            return (
              <span key={seg.key} className="mtr-scope is-excluded">
                <span className="num nw">{joinedRows}</span> <span className="nw">{seg.text}</span>
              </span>
            );
          }
          return (
            <span
              key={seg.key}
              className="mtr-scope"
              data-t={seg.isBallisticsChargeOnly ? 'mix-scope-note' : undefined}
            >
              <span className="mtr-scope-lead">
                {seg.modePrefix && <span className="nw">{seg.modePrefix} ·</span>}
                {seg.modePrefix ? ' ' : null}
                {seg.applyPrefix ? '适用 ' : null}
                <span className="num nw">{joinedRows}</span>
              </span>{' '}
              <span className="mtr-scope-text">{seg.text}</span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

export function MixedRowTechReceiptGroup({
  ctx,
  side,
  rowIndex,
  unit,
  input,
  sideView,
  receiptCtx,
}: {
  ctx: SimContext;
  side: 'a' | 'b';
  rowIndex: number;
  unit: Unit;
  input: MixedSideInput;
  sideView: MixedSideView;
  receiptCtx?: MixedTechReceiptContext;
}) {
  const items = buildMixedRowTechReceipts({ ctx, side, rowIndex, input, sideView, receiptCtx });
  if (!items.length) return null;

  const rowCode = `${side.toUpperCase()}${rowIndex + 1}`;
  return (
    <section className="mtr-row" data-t={`mix-row-tech-receipt-${side}-${rowIndex}`} aria-label={`${rowCode} ${unit.zh} 已选科技说明`}>
      <header className="mtr-row-head">
        <strong className="mtr-row-title">
          <span className="num nw">{rowCode}</span> {unit.zh}
        </strong>
        <span className="mtr-row-tag nw">已选科技</span>
      </header>
      <ul className="mtr-row-list">
        {items.map((item) => (
          <li key={item.key} className="mtr-row-item" data-tech-id={item.techId}>
            <div className="mtr-row-item-head">
              <span className="mtr-row-tech">{item.techZh}</span>
              {item.pill && (
                <span className={`mtr-pill is-${item.pill.tone} nw`} data-t="mix-row-tech-pill">
                  {item.pill.text}
                </span>
              )}
            </div>
            <p className="mtr-row-desc">
              {item.modePrefix ? (
                <>
                  <span className="nw">{item.modePrefix}</span> · {item.effectText}
                </>
              ) : (
                item.effectText
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
