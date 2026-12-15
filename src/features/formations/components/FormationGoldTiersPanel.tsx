import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { FormationBatchEvaluation, FormationGoldTierOption } from '../../../domain/civFormations';
import type { FormationGoldTierId } from '../../../domain/formationBatchAlloc';
import { Icon } from '../../../shared/ui/Icon';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';

function fmtVal(value: number): string {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 3 });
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

function tierDeltaText(tier: FormationGoldTierOption): string {
  if (tier.id === 'base') return '金差基准';
  const delta = tier.deltaFromBase.Gold;
  return delta > 0 ? `较均衡 +${fmtVal(delta)} 金` : `较均衡 −${fmtVal(Math.abs(delta))} 金`;
}

function TierCardBody({ tier, selected, singleTierMode }: { readonly tier: FormationGoldTierOption; readonly selected: boolean; readonly singleTierMode: boolean }) {
  return (
    <>
      <span className="fm-tier-card-head">
        <span className="fm-tier-title-wrap">
          <span className="fm-tier-name">{singleTierMode ? '本队用金' : tier.label}</span>
          {selected && !singleTierMode && (
            <span className="fm-tier-current-badge">
              <Icon name="check" />
              当前
            </span>
          )}
        </span>
        <span className="fm-tier-gold num nw" data-testid={`fm-tier-gold-${tier.id}`}>
          {fmtVal(tier.total.Gold)} 金
        </span>
      </span>
      <span className="fm-tier-compact-rows">
        {tier.rows.map((row) => (
          <span key={row.unitId} className="fm-tier-compact-row">
            {row.unitZh} <span className="num nw">{row.qty} 名</span>
          </span>
        ))}
      </span>
      <span className="fm-tier-compact-bar" aria-hidden="true">
        {tier.rows.map((row, index) => (
          <span key={row.unitId} className={`fm-tier-compact-seg is-unit-${index % 4}`} style={{ width: `${(row.shareTenths / 10).toFixed(1)}%` }} />
        ))}
      </span>
      <span className="fm-tier-card-foot">
        <span className="fm-tier-share num nw" data-testid={`fm-tier-share-${tier.id}`}>
          用金占比 {tier.goldSharePct !== null ? `${fmtVal(tier.goldSharePct)}%` : '—'}
        </span>
        {!singleTierMode && (
          <span className="fm-tier-delta num nw" data-testid={`fm-tier-gold-delta-${tier.id}`}>
            {tierDeltaText(tier)}
          </span>
        )}
      </span>
    </>
  );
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
  const body: ReactNode = <TierCardBody tier={tier} selected={selected} singleTierMode={singleTierMode} />;
  if (singleTierMode) {
    return (
      <article className="fm-tier-card is-static is-tier-base" data-testid={`fm-tier-card-${tier.id}`}>
        {body}
      </article>
    );
  }
  return (
    <button
      type="button"
      className={`fm-tier-card is-selectable${selected ? ' is-selected' : ''} is-tier-${tier.id}`}
      data-testid={`fm-tier-card-${tier.id}`}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onSelect}
    >
      {body}
    </button>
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
  const activeShiftError = shiftDraftError ? shiftDraftError.message : inPlaceShiftErr ? inPlaceShiftErr.message : null;
  const isExact = evaluation.pricingStatus === 'exact';
  const showShiftControl = isExact && !evaluation.hideShiftControl && evaluation.maxShift > 0;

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
        <h4 id="fm-tiers-heading">黄金档位</h4>
        {showShiftControl && (
          <div className="fm-shift-bar fm-shift-compact">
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
          </div>
        )}
      </div>

      {projectionPending ? (
        <div className="fm-batch-pending" role="status" data-testid="fm-tiers-pending">
          <p>正在核对兵种和训练费…</p>
          <p className="fm-batch-pending-sub">已保留你的选择，核对完成后再测算。</p>
        </div>
      ) : !isExact ? (
        <div className="fm-tiers-notice" data-testid="fm-tiers-non-exact">
          <p>
            {evaluation.pricingStatus === 'unlock-required'
              ? '解锁后可比较用金。请在成型费用中确认研究条件。'
              : evaluation.pricingStatus === 'estimate'
                ? '当前费用仅供估算，暂不比较档位。'
                : (evaluation.unavailableReason ?? '当前组合暂无法比较用金档位。')}
          </p>
        </div>
      ) : (
        <>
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
