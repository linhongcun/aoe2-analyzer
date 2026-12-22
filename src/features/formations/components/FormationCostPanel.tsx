import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP, FORMATION_AGE_POP_PRESETS } from '../../../domain/formationBatchAlloc';
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import type { FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import { img, RK } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import type { BatchFormationActionsDescription } from '../logic/formationActions';
import {
  describePopulationDiff,
  fmtInt,
  fmtPopMilli,
  fmtPopValue,
  fmtVal,
  formatBuildingSummary,
  formatSteadyModeBadge,
  isImperialBudgetSameAsSteady,
} from '../logic/formationQueryParams';
import type { LocalDraftError } from '../logic/useFormationsBatchControls';

const RESOURCE_ITEMS = [
  { key: 'Food' as const, label: '食物', optional: false },
  { key: 'Wood' as const, label: '木材', optional: false },
  { key: 'Gold' as const, label: '黄金', optional: false },
  { key: 'Stone' as const, label: '石料', optional: true },
];

function formatCostText(cost: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>): string {
  const labels = { Food: '食', Wood: '木', Gold: '金', Stone: '石' } as const;
  return RESOURCE_ITEMS.map(({ key }) => ({ key, value: cost[key] ?? 0 }))
    .filter(({ value }) => value > 0)
    .map(({ key, value }) => `${fmtVal(value)} ${labels[key]}`)
    .join('、');
}

const NUM_UNIT_RE = /(\d+(?:\.\d+)?\s*(?:人口|名|实体|只|架|批))/g;

function renderNoticeWithNowrap(text: string) {
  return text.split(NUM_UNIT_RE).map((part, i) =>
    i % 2 === 1 ? <span key={`${i}-${part}`} className="num nw">{part}</span> : part,
  );
}

interface ResetFocusRequest {
  readonly token: number;
  readonly scope: string;
  readonly total: number;
}

interface FormationCostPanelProps {
  readonly evaluation: FormationBatchEvaluation;
  readonly actions: BatchFormationActionsDescription;
  readonly totalDraft: string;
  readonly totalDraftError: LocalDraftError | null;
  readonly minTotalLiftNotice: string | null;
  readonly disabled: boolean;
  readonly inputDisabled?: boolean;
  readonly presetsDisabled?: boolean;
  readonly steadyBlockedText?: string | null;
  readonly steady?: FormationImperialSteadySuccess | null;
  readonly steadyQuery?: FormationSteadyQuery;
  readonly isMobile?: boolean;
  readonly resetFocusRequest?: ResetFocusRequest | null;
  readonly onConsumeResetFocus?: () => void;
  readonly onTotalInputChange: (raw: string) => void;
  readonly onStepTotal: (delta: number) => void;
  readonly onRestoreValidTotal: () => void;
  readonly onResetTotalTo: (target: number) => void;
  readonly onApplyAuto?: () => void;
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
  inputDisabled,
  presetsDisabled = false,
  steadyBlockedText = null,
  steady = null,
  steadyQuery,
  isMobile = false,
  resetFocusRequest = null,
  onConsumeResetFocus,
  onTotalInputChange,
  onStepTotal,
  onRestoreValidTotal,
  onResetTotalTo,
  onApplyAuto,
  onToggleUnlockTech,
  onToggleCostTech,
}: FormationCostPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<{ scope: string; total: number; hadLinkError: boolean } | null>(null);
  const focusScope = `${evaluation.civ}|${evaluation.age}|${evaluation.unitIds.join(',')}`;
  const inPlaceErr = !totalDraftError ? evaluation.inPlaceError : null;
  const errMessage = totalDraftError?.message ?? inPlaceErr?.message ?? null;
  const restoreTotal = totalDraftError ? totalDraftError.restoreTotal : inPlaceErr?.suggestedTotal;

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    if (pending.scope !== focusScope || (!pending.hadLinkError && evaluation.linkError)) {
      pendingFocusRef.current = null;
      return;
    }
    if (disabled || errMessage || evaluation.total !== pending.total) return;
    pendingFocusRef.current = null;
    inputRef.current?.focus({ preventScroll: true });
  }, [disabled, errMessage, evaluation.linkError, evaluation.total, focusScope]);

  useEffect(() => {
    if (!resetFocusRequest) return;
    const curScope = `${evaluation.civ}|${evaluation.age}`;
    if (resetFocusRequest.scope !== curScope) {
      onConsumeResetFocus?.();
      return;
    }
    if (disabled || errMessage || evaluation.linkError || evaluation.total !== resetFocusRequest.total) return;
    onConsumeResetFocus?.();
    inputRef.current?.focus({ preventScroll: true });
  }, [disabled, errMessage, evaluation.age, evaluation.civ, evaluation.linkError, evaluation.total, onConsumeResetFocus, resetFocusRequest]);

  const effectiveInputDisabled = inputDisabled ?? disabled;
  const effectivePresetsDisabled = Boolean(disabled || presetsDisabled || evaluation.linkError || evaluation.inPlaceError);
  const isImperial = evaluation.age === 4;
  const isImperialAuto = isImperial && !evaluation.hasExplicitTotal;
  const hasValidSteady = Boolean(isImperial && steady?.ok && steadyQuery?.kind === 'valid' && !evaluation.linkError && !evaluation.inPlaceError);
  const steadyOk = Boolean(hasValidSteady && steady?.status === 'ok');
  const steadyIsBlocked = Boolean(hasValidSteady && (steady?.status === 'unreachable' || steady?.status === 'insufficient-army'));
  const armyBudgetMilli = steady ? steady.heroPopMilli + steady.remainingPopMilli : 0;
  const sameAsSteady = Boolean(steadyOk && steady && evaluation.hasExplicitTotal && isImperialBudgetSameAsSteady(evaluation.total, steady));
  const showStatusBar = Boolean(hasValidSteady && steady && steadyQuery?.kind === 'valid' && (evaluation.hasExplicitTotal || steadyOk));
  const showRestoreAutoBtn = Boolean(showStatusBar && evaluation.hasExplicitTotal && steadyOk && onApplyAuto);
  const evalRows = evaluation.rows ?? [];
  const evalHasHero = evaluation.allocation.ok && evaluation.allocation.rows.some((r) => r.lockedByTrainLimit);
  const evalAllCapped = evaluation.allocation.ok && evaluation.allocation.rows.length > 0 && evaluation.allocation.rows.every((r) => r.hitCap || r.lockedByTrainLimit);
  const evalDiff = describePopulationDiff({
    targetMilli: Math.round(evaluation.total * 1000),
    usedMilli: Math.round(evaluation.totalPopUsed * 1000),
    unspentMilli: evaluation.unspentPopMilli,
    totalQty: evaluation.totalQty,
    hasHero: evalHasHero,
    allCapped: evalAllCapped,
  });
  const desktopContextNote =
    !isMobile && steady && steadyQuery?.kind === 'valid'
      ? [formatSteadyModeBadge(steadyQuery.values), formatBuildingSummary(steady.rows)].filter(Boolean).join(' · ')
      : '';
  const inputDescribedBy = [errMessage ? 'fm-total-error' : null, showStatusBar ? 'fm-cost-status' : null].filter(Boolean).join(' ') || undefined;

  const freeGoldHintByTech = new Map(evaluation.freeGoldTechHints.map((h) => [h.techId, h.text]));
  const switches = [
    ...evaluation.requiredUnlocks.map((u) => ({
      key: `unlock-${u.techId}`,
      testId: `fm-assume-unlock-${u.techId}`,
      checked: u.selected,
      disabled: disabled || !u.selectable,
      label: `假设已研究${u.zh}`,
      onClick: () => onToggleUnlockTech(u.techId, u.zh),
      hint: undefined as string | undefined,
      hintTestId: undefined as string | undefined,
    })),
    ...evaluation.costTechOptions.map((opt) => ({
      key: `ctech-${opt.techId}`,
      testId: `fm-cost-tech-${opt.techId}`,
      checked: opt.selected,
      disabled,
      label: `假设已研究${opt.zh}`,
      onClick: () => onToggleCostTech(opt.techId, opt.zh),
      hint: opt.effectKind === 'pop-space'
        ? `仅影响人口占用（每只占 ${opt.effectivePopSpace ?? 1} 人口），不改训练单价。研究费用不计。`
        : freeGoldHintByTech.get(opt.techId),
      hintTestId: opt.effectKind === 'pop-space' ? `fm-pop-tech-hint-${opt.techId}` : `fm-free-gold-hint-${opt.techId}`,
    })),
  ];

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (effectiveInputDisabled) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); onStepTotal(1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); onStepTotal(-1); }
  };

  const handleFixTotalClick = () => {
    if (restoreTotal === undefined) return;
    pendingFocusRef.current = { scope: focusScope, total: restoreTotal, hadLinkError: Boolean(evaluation.linkError) };
    if (totalDraftError && !totalDraftError.requiresCommit) onRestoreValidTotal();
    else onResetTotalTo(restoreTotal);
  };

  const isPureLowCount =
    !evaluation.linkError &&
    evaluation.inPlaceError?.kind === 'total-out-of-range' &&
    evaluation.pricingStatus === 'exact' &&
    !evaluation.totals &&
    !evaluation.rows?.length;

  const priceNotice =
    steadyBlockedText
      ? { testId: 'fm-steady-cost-blocked-note', text: steadyBlockedText }
      : evaluation.pricingStatus === 'unlock-required'
      ? { testId: 'fm-unlock-required-note', text: `需先确认${evaluation.missingUnlocks.map((u) => u.zh).join('、')}，才能核费并带入其他工具。` }
      : evaluation.pricingStatus === 'estimate'
        ? { testId: 'fm-estimate-note', text: `估算 · ${evaluation.costTechOptions.filter((o) => o.selected && (!o.supported || o.partial)).map((o) => o.zh).join('、') || '所选科技'}的部分费用效果尚未核实，暂不显示精确总额。` }
        : evaluation.pricingStatus === 'unavailable'
          ? { testId: 'fm-unavailable-price-note', text: evaluation.unavailableReason ?? '当前搭配暂时无法核费。' }
          : isPureLowCount
            ? { testId: 'fm-low-count-price-note', text: '人口预算不足，请在上方调整或恢复人口预算后再核对。' }
            : !evaluation.totals
              ? { testId: 'fm-unavailable-price-note', text: evaluation.unavailableReason ?? '当前搭配暂时无法核费。' }
              : null;

  return (
    <section className="fm-cost-section ds-stack-md" aria-label="兵量与训练费用" data-testid="fm-cost-panel">
      {showStatusBar && steady && steadyQuery?.kind === 'valid' && (
        <div
          id="fm-cost-status"
          className={`fm-cost-status${evaluation.hasExplicitTotal ? ' is-manual' : ' is-auto'}`}
          data-testid="fm-cost-status"
          data-mode={evaluation.hasExplicitTotal ? (steadyIsBlocked ? 'manual-blocked' : sameAsSteady ? 'manual-same' : 'manual') : 'auto'}
        >
          <div className="fm-cost-status-body">
            <div className="fm-cost-status-head">
              <strong>
                {!evaluation.hasExplicitTotal
                  ? '自动同步稳态 · 编队与费用'
                  : steadyIsBlocked || !sameAsSteady
                    ? <>手动 <span className="num nw">{fmtInt(evaluation.total)} 人口</span> · 仅试算编队与费用</>
                    : <>手动固定 <span className="num nw">{fmtInt(evaluation.total)} 人口</span> · 编队与费用</>}
              </strong>
              {!evaluation.hasExplicitTotal && (
                <span className="fm-cost-status-pop num nw">
                  {evalDiff.isSimple ? `共 ${fmtPopValue(evaluation.total)} 人口` : `余军 ${fmtPopMilli(armyBudgetMilli)} 人口`}
                </span>
              )}
            </div>
            {evaluation.hasExplicitTotal ? (
              <p className="fm-cost-status-sub">
                {steadyIsBlocked
                  ? '稳态余军不足，请减少建筑座数。'
                  : sameAsSteady
                    ? '与稳态相同，切节奏恢复自动。'
                    : <>稳态仍为 <span className="num nw">{fmtPopMilli(armyBudgetMilli)} 人口</span>，切节奏恢复自动。</>}
              </p>
            ) : (
              desktopContextNote && <p className="fm-cost-status-sub">{desktopContextNote}</p>
            )}
          </div>
          {showRestoreAutoBtn && (
            <button
              type="button"
              id="fm-restore-auto"
              className="fm-restore-auto-btn"
              data-testid="fm-restore-auto"
              disabled={effectivePresetsDisabled}
              onClick={() => { if (!effectivePresetsDisabled) onApplyAuto?.(); }}
            >
              恢复自动
            </button>
          )}
        </div>
      )}

      <div className="fm-total-row ds-row-between">
        <label htmlFor="fm-total-input" className="fm-section-label">{isImperial ? '核费人口' : '军队人口'}</label>
        <div className="fm-total-stepper ds-surface-2">
          <button type="button" className="fm-step-btn" data-testid="fm-total-minus" aria-label="减少 1 人口" disabled={disabled || evaluation.total <= evaluation.minTotal} onClick={() => onStepTotal(-1)}>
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
              maxLength={3}
              autoComplete="off"
              placeholder={isImperialAuto ? '自动' : undefined}
              aria-label={isImperial ? '核费人口预算，单位为人口' : '军队人口预算，单位为人口'}
              aria-invalid={errMessage ? true : undefined}
              aria-describedby={inputDescribedBy}
              disabled={effectiveInputDisabled}
              value={totalDraft}
              onChange={(e) => {
                pendingFocusRef.current = null;
                onTotalInputChange(e.target.value);
              }}
              onKeyDown={handleKeyDown}
            />
            <span className="fm-total-unit nw" aria-hidden="true">人口</span>
          </div>
          <button type="button" className="fm-step-btn" data-testid="fm-total-plus" aria-label="增加 1 人口" disabled={disabled || evaluation.total >= evaluation.maxTotal} onClick={() => onStepTotal(1)}>
            <Icon name="plus" />
          </button>
        </div>
      </div>

      <div
        className={`fm-pop-presets${isImperial ? ' is-imperial' : ''}`}
        role="group"
        data-testid="fm-pop-presets"
        aria-label={isImperial ? '核费人口快捷档' : '军队人口快捷档'}
        aria-describedby={showStatusBar ? 'fm-cost-status' : undefined}
      >
        {isImperial && (
          <button
            type="button"
            id="fm-pop-auto"
            className="fm-pop-preset is-auto-btn"
            data-testid="fm-pop-auto"
            aria-pressed={isImperialAuto}
            disabled={effectivePresetsDisabled || Boolean(steady && !steadyOk)}
            onClick={() => { if (!effectivePresetsDisabled && (!steady || steadyOk)) onApplyAuto?.(); }}
          >
            <span className="nw">自动（默认）</span>
          </button>
        )}
        {FORMATION_AGE_POP_PRESETS[evaluation.age].map((preset) => (
          <button
            key={preset}
            type="button"
            className="fm-pop-preset"
            data-testid={`fm-pop-preset-${preset}`}
            aria-pressed={evaluation.hasExplicitTotal && evaluation.total === preset}
            disabled={effectivePresetsDisabled}
            onClick={() => { if (!effectivePresetsDisabled) onResetTotalTo(preset); }}
          >
            <span className="num nw">{preset} 人口</span>
            {!isImperial && preset === FORMATION_AGE_DEFAULT_POP[evaluation.age] && <span className="fm-pop-preset-default">默认</span>}
          </button>
        ))}
      </div>

      {errMessage && (
        <div id="fm-total-error" className="fm-total-error ds-stack-sm" role="alert" data-testid="fm-total-error">
          <p>{errMessage}</p>
          {restoreTotal !== undefined && (
            <button
              type="button"
              className="fm-fix-total-btn"
              data-testid="fm-fix-total"
              onClick={handleFixTotalClick}
            >
              恢复 <span className="num nw">{restoreTotal} 人口</span>
            </button>
          )}
        </div>
      )}

      {minTotalLiftNotice && !errMessage && <p className="fm-lift-notice" role="status" data-testid="fm-lift-notice">{minTotalLiftNotice}</p>}

      <div className="fm-bill-head">
        <h2>训练总费</h2>
        <span className="nw">不含研究与建筑</span>
      </div>

      {switches.length > 0 && (
        <div className="fm-tech-switches ds-stack-sm" data-testid="fm-tech-switches">
          {switches.map((sw) => (
            <div className="fm-tech-switch-item ds-stack-xs" key={sw.key}>
              <button
                type="button"
                role="switch"
                aria-checked={sw.checked}
                aria-describedby={sw.hint && sw.hintTestId ? sw.hintTestId : undefined}
                className="fm-tech-switch"
                data-testid={sw.testId}
                disabled={sw.disabled}
                onClick={sw.onClick}
              >
                <span className="fm-tech-switch-label">{sw.label}</span>
                <span className={`fm-switch-track${sw.checked ? ' is-on' : ''}`} aria-hidden="true"><span className="fm-switch-thumb" /></span>
              </button>
              {sw.hint && <p id={sw.hintTestId} className="fm-tech-hint ds-muted-xs" data-testid={sw.hintTestId}>{renderNoticeWithNowrap(sw.hint)}</p>}
            </div>
          ))}
        </div>
      )}

      {evaluation.researchCostItems.length > 0 && (
        <div className="fm-research-cost-note ds-inset ds-text2-xs" data-testid="fm-research-cost-note">
          <strong>可选研究费（不计入训练费）</strong>
          <ul className="ds-list-reset">
            {evaluation.researchCostItems.map((item) => (
              <li key={item.techId} data-testid={`fm-research-cost-${item.techId}`}>
                {item.zh} <span className="num nw">{formatCostText(item.cost)}</span>
              </li>
            ))}
          </ul>
          {evaluation.researchCostTotals && <p>合计 <span className="num nw">{formatCostText(evaluation.researchCostTotals)}</span>，重复前置只记一次。</p>}
        </div>
      )}

      {priceNotice ? (
        <p className="fm-price-notice is-warn" data-testid={priceNotice.testId}>{priceNotice.text}</p>
      ) : (
        <div className="fm-prices ds-wrap" data-testid="fm-total-prices">
          {RESOURCE_ITEMS.map(({ key, label, optional }) => {
            const val = evaluation.totals![key];
            if (optional && val <= 0) return null;
            return (
              <div key={key} className={`fm-price-item${val === 0 ? ' is-zero' : ''}`}>
                <span className="fm-price-label">
                  <img className="fm-res-ico" src={img(`stats/${RK[key]}.webp`)} alt="" aria-hidden="true" draggable={false} />
                  <span>{label}</span>
                </span>
                <strong className="num nw" data-testid={`fm-total-${key.toLowerCase()}`}>{fmtVal(val)}</strong>
              </div>
            );
          })}
        </div>
      )}

      {!steadyBlockedText && evalRows.length > 0 && !(isImperialAuto && steadyOk) && (() => {
        if (evalDiff.isSimple) {
          return (
            <p className="fm-info-box ds-inset ds-text2-xs" data-testid="fm-population-summary">
              共 <span className="num nw">{fmtInt(evaluation.total)} 人口</span>
            </p>
          );
        }
        const parts: JSX.Element[] = [
          <span key="target">目标 <span className="num nw">{fmtInt(evaluation.total)} 人口</span></span>,
        ];
        if (evalDiff.showUsed) {
          parts.push(<span key="used">实占 <span className="num nw">{fmtPopValue(evaluation.totalPopUsed)} 人口</span></span>);
        }
        if (evalDiff.showQty) {
          parts.push(<span key="qty">实编 <span className="num nw">{fmtInt(evaluation.totalQty)} 只</span></span>);
        }
        if (evalDiff.showUnspent) {
          parts.push(<span key="unspent">未用 <span className="num nw">{fmtPopValue(evaluation.unspentPop)} 人口</span>（{evalDiff.unspentReason}）</span>);
        }
        return (
          <p className="fm-info-box ds-inset ds-text2-xs" data-testid="fm-population-summary">
            {parts.map((part, idx) => (
              <span key={part.key}>{idx > 0 ? '，' : ''}{part}</span>
            ))}。
          </p>
        );
      })()}
      {!steadyBlockedText && evaluation.rows?.some((row) => row.trainCount > 1) && (
        <p className="fm-info-box ds-inset ds-text2-xs" data-testid="fm-surplus-note">
          整批交付 <span className="num nw">{evaluation.totalDeliveredQty} 只</span>，留余 <span className="num nw">{evaluation.totalSurplusQty} 只</span>；留余不进入单位 PK。
        </p>
      )}
      {actions.trebuchetNote && <p className="fm-info-box ds-inset ds-text2-xs" data-testid="fm-trebuchet-note">{renderNoticeWithNowrap(actions.trebuchetNote)}</p>}
      {actions.fastFallbackNotice && <p className="fm-info-box ds-inset ds-text2-xs" id="fm-fast-fallback-note" data-testid="fm-fast-fallback-note">{renderNoticeWithNowrap(actions.fastFallbackNotice)}</p>}
      {actions.duelOverCapNotice && <p className="fm-price-notice is-warn" id="fm-duel-cap-note" role="alert" data-testid="fm-duel-cap-note">{renderNoticeWithNowrap(actions.duelOverCapNotice)}</p>}
      {actions.partialNotes.length > 0 && (
        <div className="fm-info-box ds-inset ds-text2-xs" data-testid="fm-partial-notes">
          {actions.partialNotes.map((n) => <p key={n}>{n}</p>)}
        </div>
      )}
      {actions.queueError && <p className="fm-price-notice is-warn" role="alert" data-testid="fm-queue-error">{actions.queueError}</p>}
    </section>
  );
}
