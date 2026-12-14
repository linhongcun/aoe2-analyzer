import { useRef, type KeyboardEvent } from 'react';
import type { FormationBatchEvaluation, FormationGoldTierOption } from '../../../domain/civFormations';
import { formatShareTenths, type FormationGoldTierId } from '../../../domain/formationBatchAlloc';
import { Icon } from '../../../shared/ui/Icon';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';

const RES_META = [
  { key: 'Food' as const, label: '食' },
  { key: 'Wood' as const, label: '木' },
  { key: 'Gold' as const, label: '金' },
  { key: 'Stone' as const, label: '石' },
];

function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
}

function fmtSigned(value: number): string {
  if (value === 0) return '0';
  const sign = value > 0 ? '+' : '−';
  return `${sign}${fmtVal(Math.abs(value))}`;
}

interface FormationGoldTiersPanelProps {
  readonly evaluation: FormationBatchEvaluation;
  readonly projectionPending: boolean;
  readonly shiftDraft: string;
  readonly shiftDraftError: LocalDraftError | null;
  readonly hasTotalError: boolean;
  readonly announcement: string;
  readonly onShiftInputChange: (raw: string) => void;
  readonly onStepShift: (delta: number) => void;
  readonly onResetShiftToOne: () => void;
  readonly onSelectTier: (tierId: FormationGoldTierId) => void;
}

function TierCard({
  tier,
  selected,
  singleTierMode,
  disabled,
  onSelect,
}: {
  readonly tier: FormationGoldTierOption;
  readonly selected: boolean;
  readonly singleTierMode: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
}) {
  const selectLabel = selected ? '已选用' : `选用${tier.shortLabel}`;
  const goldDelta = tier.deltaFromBase.Gold;
  const goldDeltaText =
    tier.id === 'base'
      ? '基准参照'
      : goldDelta > 0
        ? `+${fmtVal(goldDelta)} 金`
        : `−${fmtVal(Math.abs(goldDelta))} 金`;

  return (
    <article
      className={`fm-tier-card${selected ? ' is-selected' : ''} is-tier-${tier.id}`}
      data-testid={`fm-tier-card-${tier.id}`}
    >
      <div className="fm-tier-head">
        <div className="fm-tier-title-wrap">
          <h5 className="fm-tier-name">{singleTierMode ? '本队' : tier.label}</h5>
          {selected && <span className="fm-tier-current-badge">当前</span>}
        </div>
        <div className="fm-tier-gold-wrap">
          <span className="fm-tier-gold num nw" data-testid={`fm-tier-gold-${tier.id}`}>
            {fmtVal(tier.total.Gold)} 金
          </span>
          {!singleTierMode && (
            <span
              className={`fm-tier-gold-delta num nw${goldDelta > 0 ? ' is-up' : goldDelta < 0 ? ' is-down' : ''}`}
              data-testid={`fm-tier-gold-delta-${tier.id}`}
            >
              {goldDeltaText}
            </span>
          )}
        </div>
      </div>

      <ul className="fm-tier-rows">
        {tier.rows.map((row) => (
          <li className="fm-tier-unit-row" key={row.unitId}>
            <span className="fm-tier-unit-name">
              {row.unitZh}
              {row.locked && <small className="fm-locked-inline">已锁定</small>}
            </span>
            <span className="fm-tier-unit-nums num nw">
              <b>{row.qty} 名</b>
              <span className="fm-tier-unit-pct">{formatShareTenths(row.shareTenths)}</span>
            </span>
          </li>
        ))}
      </ul>

      <div className="fm-tier-res-grid">
        {RES_META.map(({ key, label }) => {
          const val = tier.total[key];
          const delta = tier.deltaFromBase[key];
          return (
            <div className="fm-tier-res-cell" key={key}>
              <span className="fm-tier-res-val num nw">
                {fmtVal(val)} {label}
              </span>
              {!singleTierMode && (
                <span className={`fm-tier-res-delta num nw${delta > 0 ? ' is-up' : delta < 0 ? ' is-down' : ''}`}>
                  {tier.id === 'base' ? '0' : fmtSigned(delta)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="fm-tier-foot">
        <span className="fm-tier-change">{tier.changeSummary}</span>
        {!singleTierMode && (
          <button
            type="button"
            className={`fm-btn fm-btn-sm fm-tier-select-btn${selected ? ' fm-btn-primary is-selected' : ''}`}
            data-testid={`fm-select-tier-${tier.id}`}
            aria-pressed={selected}
            disabled={disabled}
            onClick={onSelect}
          >
            {selected && <Icon name="check" />}
            <span>{selectLabel}</span>
          </button>
        )}
      </div>
    </article>
  );
}

export function FormationGoldTiersPanel({
  evaluation,
  projectionPending,
  shiftDraft,
  shiftDraftError,
  hasTotalError,
  announcement,
  onShiftInputChange,
  onStepShift,
  onResetShiftToOne,
  onSelectTier,
}: FormationGoldTiersPanelProps) {
  const shiftInputRef = useRef<HTMLInputElement>(null);
  const inPlaceShiftErr = evaluation.inPlaceError?.kind === 'shift-out-of-range' ? evaluation.inPlaceError : null;
  const activeShiftError = shiftDraftError
    ? shiftDraftError.message
    : inPlaceShiftErr
      ? inPlaceShiftErr.message
      : null;

  const isExact = evaluation.pricingStatus === 'exact';
  const showSingleHeading = evaluation.singleTierMode && evaluation.hideShiftControl;
  const panelTitle = showSingleHeading ? '本队用金' : '同兵量比用金';

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onStepShift(1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onStepShift(-1);
    }
  };

  return (
    <section className="fm-batch-card fm-tiers-panel" data-testid="fm-gold-tiers-panel" aria-labelledby="fm-tiers-heading">
      <div className="fm-tiers-head">
        <h4 id="fm-tiers-heading">{panelTitle}</h4>
        {!showSingleHeading && isExact && (
          <p className="fm-tiers-sub">每档人数相同。下排是相对均衡档的差额。</p>
        )}
      </div>

      {projectionPending ? (
        <div className="fm-batch-pending" role="status" data-testid="fm-tiers-pending">
          <p>正在核对兵种和训练费…</p>
          <p className="fm-batch-pending-sub">已保留你的选择，核对完成后再测算。</p>
        </div>
      ) : !isExact ? (
        <div className="fm-tiers-notice" data-testid="fm-tiers-non-exact">
          {evaluation.pricingStatus === 'unlock-required' ? (
            <p>
              {evaluation.missingUnlocks.map((u) => `${u.affectedUnitNames.join('、')}需要${u.zh}`).join('；')}。
              先确认研究条件，再比较整队用金。
            </p>
          ) : evaluation.pricingStatus === 'estimate' ? (
            <p>当前含未完整核实的费用减免或科技效果，暂不比较整队用金与高低档。</p>
          ) : (
            <p>{evaluation.unavailableReason ?? '当前组合暂无法比较三档用金。'}</p>
          )}
        </div>
      ) : (
        <>
          {!evaluation.hideShiftControl && evaluation.maxShift > 0 && (
            <div className="fm-shift-bar">
              <label className="fm-stepper-label" htmlFor="fm-shift-input">
                试换人数
              </label>
              <div className="fm-stepper-control">
                <button
                  type="button"
                  className="fm-step-btn"
                  data-testid="fm-shift-dec"
                  aria-label="减少试换人数"
                  disabled={!shiftDraftError && evaluation.shift <= 1}
                  onClick={() => onStepShift(-1)}
                >
                  <Icon name="minus" />
                </button>
                <input
                  ref={shiftInputRef}
                  id="fm-shift-input"
                  type="text"
                  inputMode="numeric"
                  className="fm-step-input num"
                  data-testid="fm-shift-input"
                  value={shiftDraft}
                  aria-invalid={activeShiftError ? true : undefined}
                  aria-describedby={activeShiftError ? 'fm-shift-error' : undefined}
                  onChange={(event) => onShiftInputChange(event.target.value)}
                  onKeyDown={handleKeyDown}
                />
                <span className="fm-step-unit nw" aria-hidden="true">
                  名
                </span>
                <button
                  type="button"
                  className="fm-step-btn"
                  data-testid="fm-shift-inc"
                  aria-label="增加试换人数"
                  disabled={!shiftDraftError && evaluation.shift >= evaluation.maxShift}
                  onClick={() => onStepShift(1)}
                >
                  <Icon name="plus" />
                </button>
              </div>
              <span className="fm-stepper-hint num nw">最多 {evaluation.maxShift} 名</span>
            </div>
          )}

          {activeShiftError && (
            <div id="fm-shift-error" className="fm-inline-error" role="alert" data-testid="fm-shift-error">
              <p>{activeShiftError}</p>
              <button
                type="button"
                className="fm-btn fm-btn-sm fm-btn-primary"
                data-testid="fm-reset-shift"
                onClick={() => {
                  onResetShiftToOne();
                  requestAnimationFrame(() => shiftInputRef.current?.focus());
                }}
              >
                重设为 <span className="num nw">1 名</span>
              </button>
            </div>
          )}

          {evaluation.comparisonReason && (
            <p className="fm-tiers-reason" data-testid="fm-tiers-reason">
              {evaluation.comparisonReason}
            </p>
          )}

          {evaluation.tiers.length > 0 && (
            <div className="fm-tiers-list" data-testid="fm-tiers-list">
              {evaluation.tiers.map((tier) => (
                <TierCard
                  key={tier.id}
                  tier={tier}
                  selected={tier.id === evaluation.selectedTierId}
                  singleTierMode={evaluation.singleTierMode}
                  disabled={hasTotalError || Boolean(activeShiftError) || Boolean(evaluation.linkError)}
                  onSelect={() => onSelectTier(tier.id)}
                />
              ))}
            </div>
          )}

          {(evaluation.missingHighReason || evaluation.missingLowReason || evaluation.suggestedShiftK !== null) && (
            <div className="fm-tiers-missing-notes" data-testid="fm-tiers-missing-notes">
              {evaluation.missingHighReason && <p>{evaluation.missingHighReason}</p>}
              {evaluation.missingLowReason && <p>{evaluation.missingLowReason}</p>}
              {evaluation.suggestedShiftK !== null && (
                <p className="fm-tiers-suggest" data-testid="fm-tiers-suggest-k">
                  试换 <span className="num nw">{evaluation.suggestedShiftK} 名</span>可比较更多档位。
                </p>
              )}
            </div>
          )}
        </>
      )}

      <span className="sr-only" role="status" aria-live="polite" data-testid="fm-batch-live">
        {announcement}
      </span>
    </section>
  );
}
