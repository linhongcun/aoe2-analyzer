/** 帝王次级全宽「按指定人数单批试算」折叠面板（issue 2621）；与上方稳态主区严格隔离。 */
import { useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { FormationBatchProjection, FormationCatalog } from '../../../domain/civFormations';
import { FORMATION_AGE_POP_PRESETS } from '../../../domain/formationBatchAlloc';
import { img, RK, UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { fmtDurationSec, fmtInt, fmtPopMilli, fmtPopValue, fmtVal } from '../logic/formationQueryParams';
import type { useFormationImperialTrial } from '../logic/useFormationImperialTrial';
import { FormationDuelScalePreview } from './FormationDuelScalePreview';

const RES_ITEMS = [
  { key: 'Food' as const, label: '食物' },
  { key: 'Wood' as const, label: '木材' },
  { key: 'Gold' as const, label: '黄金' },
  { key: 'Stone' as const, label: '石料' },
];

export function FormationImperialTrialPanel({
  batch,
  catalog,
  trial,
  wholeArmyBudgetMilli,
  wholeArmyRebuildMinutes,
  liftNotice,
  disabled,
  onNavigateTool,
}: {
  readonly batch: FormationBatchProjection;
  readonly catalog: FormationCatalog;
  readonly trial: ReturnType<typeof useFormationImperialTrial>;
  readonly wholeArmyBudgetMilli: number;
  readonly wholeArmyRebuildMinutes: number | null;
  readonly liftNotice: string | null;
  readonly disabled: boolean;
  readonly onNavigateTool: (href: string, domId: string) => void;
}) {
  const summaryRef = useRef<HTMLElement>(null);
  const manualTrial = batch.manualTrial;
  const { trialOpen, unlockLocked, minTotal, maxTotal, shownDraft, draftError, validUrlN } = trial;
  const activeReady = Boolean(
    !draftError &&
      manualTrial?.status === 'ready' &&
      manualTrial.evaluation &&
      manualTrial.evaluation.rows &&
      manualTrial.evaluation.totals,
  );
  const trialEval = activeReady ? manualTrial!.evaluation! : null;
  const trialTrain = activeReady ? manualTrial!.trainTotal : null;
  const trialDuel = activeReady ? manualTrial!.duel : null;
  const activeN = activeReady ? manualTrial!.activeTotal! : validUrlN;
  const wholeDuration = batch.wholeArmyRebuildTimeUsable ? fmtDurationSec(wholeArmyRebuildMinutes) : '';
  const summaryDisabled = unlockLocked && !trialOpen;

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (disabled || unlockLocked) return;
    if (e.key === 'ArrowUp') { e.preventDefault(); trial.handleStep(1); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); trial.handleStep(-1); }
  };

  const errId = 'fm-trial-error';
  const showErr = Boolean(trialOpen && !unlockLocked && draftError);
  const duelOver200 = Boolean(trialDuel && trialDuel.aFieldTotal > 200);
  const duelFast = Boolean(trialDuel && trialDuel.aFieldTotal > 120 && trialDuel.aFieldTotal <= 200);

  return (
    <details
      className="fm-trial-disclosure ds-disclosure"
      open={trialOpen}
      data-testid="fm-trial-panel"
    >
      <summary
        id="fm-trial-summary"
        ref={summaryRef}
        className="fm-trial-summary"
        data-testid="fm-trial-toggle"
        aria-disabled={summaryDisabled || undefined}
        onClick={(e) => {
          e.preventDefault();
          if (summaryDisabled) return;
          trial.handleToggle();
        }}
      >
        <span className="fm-trial-summary-main">
          <Icon name="calculator" className="ic fm-trial-ico" />
          <strong>按指定人数单批试算</strong>
          {trialOpen && activeN !== undefined && !showErr && (
            <span className="fm-trial-summary-chip num nw">{fmtInt(activeN)} 人口</span>
          )}
        </span>
        <Icon name="chevron-down" className={`ic fm-trial-chevron${trialOpen ? ' is-open' : ''}`} />
      </summary>

      {trialOpen && (
        <div className="fm-trial-body" data-testid="fm-trial-body">
          {unlockLocked ? (
            <p className="fm-price-notice is-warn" data-testid="fm-trial-unlock-note">
              需先确认{batch.evaluation.missingUnlocks.map((u) => u.zh).join('、')}，才能试算本批编队和费用。
            </p>
          ) : (
            <div className="fm-trial-grid">
              <div className="fm-trial-col-input ds-stack-sm">
                <div className="fm-trial-input-head">
                  <label htmlFor="fm-trial-input" className="fm-section-label">试算人口</label>
                  <div className="fm-total-stepper ds-surface-2">
                    <button
                      type="button"
                      className="fm-step-btn"
                      data-testid="fm-trial-minus"
                      aria-label="减少 1 试算人口"
                      disabled={disabled || (activeN !== undefined && activeN <= minTotal)}
                      onClick={() => trial.handleStep(-1)}
                    >
                      <Icon name="minus" />
                    </button>
                    <div className="fm-total-input-box">
                      <input
                        id="fm-trial-input"
                        type="text"
                        inputMode="numeric"
                        className="fm-total-input num"
                        data-testid="fm-trial-input"
                        maxLength={3}
                        autoComplete="off"
                        aria-invalid={showErr || undefined}
                        aria-describedby={showErr ? errId : undefined}
                        disabled={disabled}
                        value={shownDraft}
                        onChange={(e) => trial.handleInputChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                      />
                      <span className="fm-total-unit nw" aria-hidden="true">人口</span>
                    </div>
                    <button
                      type="button"
                      className="fm-step-btn"
                      data-testid="fm-trial-plus"
                      aria-label="增加 1 试算人口"
                      disabled={disabled || (activeN !== undefined && activeN >= maxTotal)}
                      onClick={() => trial.handleStep(1)}
                    >
                      <Icon name="plus" />
                    </button>
                  </div>
                </div>
                <div className="fm-trial-presets" role="group" aria-label="试算人口快捷档">
                  {FORMATION_AGE_POP_PRESETS[4].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="fm-pop-preset"
                      data-testid={`fm-trial-preset-${preset}`}
                      aria-pressed={!showErr && validUrlN === preset}
                      disabled={disabled || preset < minTotal}
                      onClick={() => trial.handlePreset(preset)}
                    >
                      <span className="num nw">{preset} 人口</span>
                    </button>
                  ))}
                </div>
                {showErr && draftError && (
                  <div id={errId} className="fm-total-error ds-stack-sm" role="alert" data-testid="fm-trial-error">
                    <p>{draftError.message}</p>
                    <button
                      type="button"
                      className="fm-fix-total-btn"
                      data-testid="fm-trial-restore"
                      onClick={trial.handleRestore}
                    >
                      恢复 <span className="num nw">{draftError.restoreTotal} 人口</span>
                    </button>
                  </div>
                )}
                {liftNotice && !showErr && (
                  <p className="fm-lift-notice" role="status" data-testid="fm-lift-notice">{liftNotice}</p>
                )}
              </div>

              <div className="fm-trial-col-result ds-stack-sm">
                {trialEval && trialEval.rows && trialEval.totals ? (
                  <>
                    <div className="fm-trial-roster" data-testid="fm-trial-roster">
                      {trialEval.rows.map((row) => {
                        const unit = catalog.core.unitById[row.unitId];
                        return (
                          <span key={row.unitId} className="fm-trial-unit" data-testid={`fm-trial-unit-${row.unitId}`}>
                            {unit && <UnitIcon u={unit} />}
                            <span>{row.unitZh}</span>
                            <b className="num nw">{fmtInt(row.qty)} 只</b>
                          </span>
                        );
                      })}
                    </div>
                    <p className="fm-trial-cost-title">单批训练总费 · 不含研究与建筑</p>
                    <div className="fm-prices fm-trial-prices" data-testid="fm-trial-prices">
                      {RES_ITEMS.map(({ key, label }) => {
                        const val = trialEval.totals![key];
                        return (
                          <div key={key} className={`fm-price-item${val === 0 ? ' is-zero' : ''}`}>
                            <span className="fm-price-label">
                              <img className="fm-res-ico" src={img(`stats/${RK[key]}.webp`)} alt="" aria-hidden="true" draggable={false} />
                              <span>{label}</span>
                            </span>
                            <strong className="num nw" data-testid={`fm-trial-${key.toLowerCase()}`}>{fmtVal(val)}</strong>
                          </div>
                        );
                      })}
                    </div>
                    {(trialEval.unspentPopMilli > 0 || trialEval.totalPopUsedMilli !== Math.round(trialEval.total * 1000)) && (
                      <p className="fm-trial-diff ds-muted-xs">
                        实占 <span className="num nw">{fmtPopValue(trialEval.totalPopUsed)} 人口</span> · 实编 <span className="num nw">{fmtInt(trialEval.totalQty)} 只</span>
                        {trialEval.unspentPopMilli > 0 && <> · 未用 <span className="num nw">{fmtPopValue(trialEval.unspentPop)} 人口</span></>}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="fm-trial-empty" data-testid="fm-trial-empty">输入有效人口后显示本批编队和费用。</p>
                )}
              </div>

              <div className="fm-trial-col-actions ds-stack-sm">
                {trialTrain?.href && !disabled && activeN !== undefined ? (
                  <Link
                    id="fm-trial-train-total"
                    className="fm-tool-btn"
                    data-testid="fm-trial-train-total"
                    to={trialTrain.href}
                    onClick={(e) => {
                      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      onNavigateTool(trialTrain.href!, 'fm-trial-train-total');
                    }}
                  >
                    <Icon name="calculator" className="ic fm-tool-ico" />
                    <span>按 <span className="num nw">{fmtInt(activeN)} 人口</span>核对训练总价</span>
                  </Link>
                ) : (
                  <button type="button" id="fm-trial-train-total" className="fm-tool-btn" data-testid="fm-trial-train-total" disabled>
                    <Icon name="calculator" className="ic fm-tool-ico" />
                    <span>按 {activeN !== undefined ? fmtInt(activeN) : '指定'} 人口核对训练总价</span>
                  </button>
                )}
                {trialDuel?.href && !disabled && activeN !== undefined ? (
                  <Link
                    id="fm-trial-duel"
                    className="fm-tool-btn"
                    data-testid="fm-trial-duel"
                    to={trialDuel.href}
                    onClick={(e) => {
                      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      onNavigateTool(trialDuel.href!, 'fm-trial-duel');
                    }}
                  >
                    <Icon name="swords" className="ic fm-tool-ico" />
                    <span>
                      按 <span className="num nw">{fmtInt(activeN)} 人口</span>进单位 PK
                      {duelFast && <small className="fm-trial-duel-tag nw">（快速解析）</small>}
                    </span>
                  </Link>
                ) : (
                  <button type="button" id="fm-trial-duel" className="fm-tool-btn" data-testid="fm-trial-duel" disabled title={trialDuel?.blockedReason ?? undefined}>
                    <Icon name="swords" className="ic fm-tool-ico" />
                    <span>按 {activeN !== undefined ? fmtInt(activeN) : '指定'} 人口进单位 PK</span>
                  </button>
                )}
                {trialEval && trialDuel && (duelFast || duelOver200) && (
                  <FormationDuelScalePreview
                    scope="trial"
                    duel={trialDuel}
                    evaluation={trialEval}
                    catalog={catalog}
                    resetKey={`trial|${trialEval.civ}|${trialEval.unitIds.join(',')}|${trialEval.total}|${trialEval.totalQty}`}
                    disabled={disabled}
                    isManualBatch
                    onNavigateTool={onNavigateTool}
                  />
                )}
              </div>
            </div>
          )}

          <div className="fm-trial-footer">
            <p className="fm-trial-scope-note" data-testid="fm-trial-scope-note">
              {wholeDuration
                ? <>本区只计算单批编队和费用。上方 <span className="num nw">{wholeDuration}</span> 仍对应稳态 <span className="num nw">{fmtPopMilli(wholeArmyBudgetMilli)} 人口</span>整队。</>
                : '本区只计算单批编队和费用。本批不估算补齐时间。'}
            </p>
            <button
              type="button"
              className="fm-inline-btn fm-trial-clear-btn"
              data-testid="fm-trial-clear"
              onClick={trial.handleCloseAndClear}
            >
              收起并清除试算
            </button>
          </div>
        </div>
      )}
    </details>
  );
}
