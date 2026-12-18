import { useRef, type KeyboardEvent, type RefObject } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { RK, img } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtVal } from '../logic/formationQueryParams';
import type { BatchFormationActionsDescription } from '../logic/formationActions';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';

const RESOURCE_ITEMS = [
  { key: 'Food' as const, label: '食物', optional: false },
  { key: 'Wood' as const, label: '木材', optional: false },
  { key: 'Gold' as const, label: '黄金', optional: false },
  { key: 'Stone' as const, label: '石料', optional: true },
];

interface FormationCostPanelProps {
  readonly evaluation: FormationBatchEvaluation;
  readonly actions: BatchFormationActionsDescription;
  readonly totalDraft: string;
  readonly totalDraftError: LocalDraftError | null;
  readonly minTotalLiftNotice: string | null;
  readonly disabled: boolean;
  readonly onTotalInputChange: (raw: string) => void;
  readonly onStepTotal: (delta: number) => void;
  readonly onRestoreValidTotal: (inputRef?: RefObject<HTMLInputElement>) => void;
  readonly onResetTotalTo: (target: number) => void;
  readonly onToggleUnlockTech: (techId: number, zh: string) => void;
  readonly onToggleCostTech: (techId: number, zh: string) => void;
}

export function FormationCostPanel({
  evaluation,
  actions,
  totalDraft,
  totalDraftError,
  minTotalLiftNotice,
  disabled,
  onTotalInputChange,
  onStepTotal,
  onRestoreValidTotal,
  onResetTotalTo,
  onToggleUnlockTech,
  onToggleCostTech,
}: FormationCostPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inPlaceErr = !totalDraftError ? evaluation.inPlaceError : null;
  const hasError = Boolean(totalDraftError || inPlaceErr);
  const missingNames = evaluation.missingUnlocks.map((u) => u.zh).join('、');
  const estimateTechNames = evaluation.costTechOptions
    .filter((opt) => opt.selected && (!opt.supported || opt.partial))
    .map((opt) => opt.zh)
    .join('、');
  const freeGoldHintByTech = new Map(evaluation.freeGoldTechHints.map((hint) => [hint.techId, hint]));
  const hasTechSwitches = evaluation.requiredUnlocks.length > 0 || evaluation.costTechOptions.length > 0;

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onStepTotal(1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onStepTotal(-1);
    }
  };

  return (
    <section className="fm-cost-section" aria-label="兵量与训练费用" data-testid="fm-cost-panel">
      <div className="fm-total-row">
        <label htmlFor="fm-total-input" className="fm-section-label">
          总兵量
        </label>
        <div className="fm-total-stepper">
          <button
            type="button"
            className="fm-step-btn"
            data-testid="fm-total-minus"
            aria-label="减少一名"
            disabled={disabled || evaluation.total <= evaluation.minTotal}
            onClick={() => onStepTotal(-1)}
          >
            <Icon name="minus" />
          </button>
          <div className="fm-total-input-box">
            <input
              ref={inputRef}
              id="fm-total-input"
              type="text"
              inputMode="numeric"
              className="fm-total-input num"
              data-testid="fm-total-input"
              maxLength={4}
              autoComplete="off"
              aria-label="总兵量，单位为名"
              aria-invalid={hasError ? true : undefined}
              aria-describedby={hasError ? 'fm-total-error' : undefined}
              disabled={disabled}
              value={totalDraft}
              onChange={(event) => onTotalInputChange(event.target.value)}
              onKeyDown={handleInputKeyDown}
            />
            <span className="fm-total-unit nw" aria-hidden="true">
              名
            </span>
          </div>
          <button
            type="button"
            className="fm-step-btn"
            data-testid="fm-total-plus"
            aria-label="增加一名"
            disabled={disabled || evaluation.total >= evaluation.maxTotal}
            onClick={() => onStepTotal(1)}
          >
            <Icon name="plus" />
          </button>
        </div>
      </div>

      {totalDraftError && (
        <div id="fm-total-error" className="fm-total-error" role="alert" data-testid="fm-total-error">
          <p>{totalDraftError.message}</p>
          <button
            type="button"
            className="fm-fix-total-btn"
            data-testid="fm-fix-total"
            onClick={() => onRestoreValidTotal(inputRef)}
          >
            恢复 <span className="num nw">{totalDraftError.restoreTotal} 名</span>
          </button>
        </div>
      )}

      {inPlaceErr && (
        <div id="fm-total-error" className="fm-total-error" role="alert" data-testid="fm-total-error">
          <p>{inPlaceErr.message}</p>
          {inPlaceErr.suggestedTotal !== undefined && (
            <button
              type="button"
              className="fm-fix-total-btn"
              data-testid="fm-fix-total"
              onClick={() => onResetTotalTo(inPlaceErr.suggestedTotal!)}
            >
              恢复 <span className="num nw">{inPlaceErr.suggestedTotal} 名</span>
            </button>
          )}
        </div>
      )}

      {minTotalLiftNotice && !hasError && (
        <p className="fm-lift-notice" role="status" data-testid="fm-lift-notice">
          {minTotalLiftNotice}
        </p>
      )}

      <div className="fm-bill-head">
        <h2>训练总费</h2>
        <span className="nw">不含研究与建筑</span>
      </div>

      {hasTechSwitches && (
        <div className="fm-tech-switches" data-testid="fm-tech-switches">
          {evaluation.requiredUnlocks.map((unlock) => (
            <div className="fm-tech-switch-item" key={`unlock-${unlock.techId}`}>
              <button
                type="button"
                role="switch"
                aria-checked={unlock.selected}
                className="fm-tech-switch"
                data-testid={`fm-assume-unlock-${unlock.techId}`}
                disabled={disabled || !unlock.selectable}
                onClick={() => onToggleUnlockTech(unlock.techId, unlock.zh)}
              >
                <span className="fm-tech-switch-label">假设已研究{unlock.zh}</span>
                <span className={`fm-switch-track${unlock.selected ? ' is-on' : ''}`} aria-hidden="true">
                  <span className="fm-switch-thumb" />
                </span>
              </button>
            </div>
          ))}
          {evaluation.costTechOptions.map((opt) => {
            const freeHint = freeGoldHintByTech.get(opt.techId);
            return (
              <div className="fm-tech-switch-item" key={`ctech-${opt.techId}`}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={opt.selected}
                  className="fm-tech-switch"
                  data-testid={`fm-cost-tech-${opt.techId}`}
                  disabled={disabled}
                  onClick={() => onToggleCostTech(opt.techId, opt.zh)}
                >
                  <span className="fm-tech-switch-label">假设已研究{opt.zh}</span>
                  <span className={`fm-switch-track${opt.selected ? ' is-on' : ''}`} aria-hidden="true">
                    <span className="fm-switch-thumb" />
                  </span>
                </button>
                {freeHint && (
                  <p className="fm-tech-hint" data-testid={`fm-free-gold-hint-${opt.techId}`}>
                    {freeHint.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {evaluation.pricingStatus === 'unlock-required' ? (
        <p className="fm-price-notice is-warn" data-testid="fm-unlock-required-note">
          需先确认{missingNames}，才能核费并带入其他工具。
        </p>
      ) : evaluation.pricingStatus === 'estimate' ? (
        <p className="fm-price-notice is-warn" data-testid="fm-estimate-note">
          估算 · {estimateTechNames || '所选科技'}的部分费用效果尚未核实，暂不显示精确总额。
        </p>
      ) : evaluation.pricingStatus === 'unavailable' || !evaluation.totals ? (
        <p className="fm-price-notice is-warn" data-testid="fm-unavailable-price-note">
          {evaluation.unavailableReason ?? '当前搭配暂时无法核费。'}
        </p>
      ) : (
        <div className="fm-prices" data-testid="fm-total-prices">
          {RESOURCE_ITEMS.map(({ key, label, optional }) => {
            const value = evaluation.totals![key];
            if (optional && value <= 0) return null;
            return (
              <div key={key} className={`fm-price-item${value === 0 ? ' is-zero' : ''}`}>
                <span className="fm-price-label">
                  <img className="fm-res-ico" src={img(`stats/${RK[key]}.webp`)} alt="" aria-hidden="true" draggable={false} />
                  <span>{label}</span>
                </span>
                <strong className="num nw" data-testid={`fm-total-${key.toLowerCase()}`}>
                  {fmtVal(value)}
                </strong>
              </div>
            );
          })}
        </div>
      )}

      {evaluation.totalSurplusQty > 0 && (
        <p className="fm-info-box" data-testid="fm-surplus-note">
          目标 <span className="num nw">{evaluation.total} 名</span>，实际交付 <span className="num nw">{evaluation.totalDeliveredQty} 名</span>，多出的{' '}
          <span className="num nw">{evaluation.totalSurplusQty} 名</span>不进入单位 PK。
        </p>
      )}

      {actions.trebuchetNote && (
        <p className="fm-info-box" data-testid="fm-trebuchet-note">
          {actions.trebuchetNote}
        </p>
      )}

      {actions.fastFallbackNotice && (
        <p className="fm-info-box" data-testid="fm-fast-fallback-note">
          {actions.fastFallbackNotice}
        </p>
      )}

      {actions.partialNotes.length > 0 && (
        <div className="fm-info-box" data-testid="fm-partial-notes">
          {actions.partialNotes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}

      {actions.queueError && (
        <p className="fm-price-notice is-warn" role="alert" data-testid="fm-queue-error">
          {actions.queueError}
        </p>
      )}
    </section>
  );
}
