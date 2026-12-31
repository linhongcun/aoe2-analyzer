/** 帝王稳态模式切换、目标村民人口输入、互斥阻断卡与语义对比表。 */
import { type KeyboardEvent } from 'react';
import type { FormationImperialSteadySuccess } from '../../../domain/formationImperialSteady';
import { computeSplitTargetArmyPopMilli, type SplitTargetBounds } from '../../../domain/formationSplitBounds';
import type { ImperialSteadyAnalysis, SameCivSteadyAlternative } from '../../../domain/formationSteadyAnalysis';
import type { FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import { Icon } from '../../../shared/ui/Icon';
import { fmtInt } from '../logic/formationQueryParams';
import {
  SPLIT_QUICK_PRESETS,
  fmtPopMilliExact,
  isCommittedSplitInRange,
  type SplitDisplayState,
} from '../logic/formationSteadySplitActions';
import type { FormationSteadyControlPatch } from '../logic/useFormationsBatchControls';
import { focusElementSafely } from '../logic/useSteadyFeedback';
import { FormationSteadyLadder } from './FormationSteadyLadder';

function focusSplitInput() {
  requestAnimationFrame(() => {
    const el = document.getElementById('fm-steady-split-input');
    if (el instanceof HTMLInputElement && !el.disabled) {
      focusElementSafely(el);
      el.select();
    }
  });
}

export function FormationSteadySplitSection({
  steady,
  values,
  bounds,
  displayState,
  analysis,
  modeSwitchDisabled,
  inputsDisabled,
  splitDraft,
  rawSplitDraftValue,
  scopeKey,
  onSplitDraftChange,
  onClearDrafts,
  onUpdateSteady,
  onApplyCapFix,
  onAdjustFeitoria,
  onSwitchAlternative,
}: {
  readonly steady: FormationImperialSteadySuccess;
  readonly values: FormationSteadyQueryValues;
  readonly bounds: SplitTargetBounds;
  readonly displayState: SplitDisplayState;
  readonly analysis: ImperialSteadyAnalysis | null;
  readonly modeSwitchDisabled: boolean;
  readonly inputsDisabled: boolean;
  readonly splitDraft: string;
  readonly rawSplitDraftValue: string | null;
  readonly scopeKey: string;
  readonly onSplitDraftChange: (scope: string, value: string | null) => void;
  readonly onClearDrafts: () => void;
  readonly onUpdateSteady: (patch: FormationSteadyControlPatch) => void;
  readonly onApplyCapFix: (targetMax: number) => void;
  readonly onAdjustFeitoria: (hasFeitoria: boolean) => void;
  readonly onSwitchAlternative: (alt: SameCivSteadyAlternative) => void;
}) {
  const showSplitControls = values.mode === 'split' && displayState.kind !== 'facility-full' && displayState.kind !== 'pool-below-min-army';
  const showRange = showSplitControls;
  const committedInRange = isCommittedSplitInRange(values.splitVillagerPop, bounds);
  const restoreLabel = committedInRange ? '恢复有效值' : '恢复原值';
  const describedBy =
    displayState.kind === 'draft-error'
      ? 'fm-steady-split-range fm-steady-split-error'
      : displayState.kind === 'split-exceeds-pool' || displayState.kind === 'split-below-min'
        ? 'fm-steady-split-block'
        : displayState.kind === 'split-zero-vil-short'
          ? 'fm-steady-split-range fm-steady-split-block'
          : 'fm-steady-split-range';

  const handleRestoreSplitDraft = () => {
    onSplitDraftChange(scopeKey, null);
    focusSplitInput();
  };

  const handleSplitKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && rawSplitDraftValue !== null) {
      e.preventDefault();
      handleRestoreSplitDraft();
    }
  };

  const handleSplitChange = (raw: string) => {
    onSplitDraftChange(scopeKey, raw);
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return;
    const n = Number(trimmed);
    if (Number.isSafeInteger(n) && n >= bounds.minSplit && n <= bounds.maxSplit) {
      onSplitDraftChange(scopeKey, null);
      onUpdateSteady({ mode: 'split', splitVillagerPop: n });
    }
  };

  const targetVilMilli = values.splitVillagerPop * 1000;
  const targetArmyMilli = computeSplitTargetArmyPopMilli(bounds, values.splitVillagerPop);
  const showFacilityCol = bounds.facilityPopMilli > 0;
  const showShipCol = bounds.fishingShipPopMilli > 0;
  const showHeroCol = bounds.heroPopMilli > 0;
  const targetSumMilli = targetVilMilli + targetArmyMilli + bounds.facilityPopMilli + bounds.fishingShipPopMilli + bounds.heroPopMilli;
  const actualSumMilli = steady.villagerPopMilli + steady.remainingPopMilli + steady.facilityPopMilli + steady.fishingShipPopMilli + steady.heroPopMilli;
  const splitDiffers = steady.villagerPopMilli !== targetVilMilli || steady.remainingPopMilli !== targetArmyMilli;
  const colCount = 4 + (showFacilityCol ? 1 : 0) + (showShipCol ? 1 : 0) + (showHeroCol ? 1 : 0);

  return (
    <div className="fm-steady-split-wrap ds-stack-md">
      <div className="fm-steady-mode-grid">
        <div className="fm-segmented" role="group" aria-label="稳态模式" data-testid="fm-steady-mode-control">
          {([
            ['pace', '按战损节奏'],
            ['split', '按农军人口'],
            ['bldg', '按建筑座数'],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              data-testid={`fm-steady-mode-${mode}`}
              aria-pressed={values.mode === mode}
              disabled={modeSwitchDisabled}
              onClick={() => {
                if (!modeSwitchDisabled) onUpdateSteady({ mode });
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {showSplitControls && (
          <div className="fm-steady-split-control" data-testid="fm-steady-split-control">
            <div className="fm-steady-split-input-row">
              <label htmlFor="fm-steady-split-input">目标村民人口</label>
              <input
                id="fm-steady-split-input"
                type="text"
                inputMode="numeric"
                data-testid="fm-steady-split-input"
                aria-invalid={displayState.kind === 'draft-error' ? true : undefined}
                aria-describedby={describedBy}
                value={splitDraft}
                disabled={inputsDisabled}
                onChange={(e) => handleSplitChange(e.target.value)}
                onKeyDown={handleSplitKeyDown}
              />
            </div>
            <div className="fm-segmented fm-steady-quick" role="group" aria-label="村民人口快捷档">
              {SPLIT_QUICK_PRESETS.map((n) => {
                const outOfBounds = n < bounds.minSplit || n > bounds.maxSplit;
                const pressed = !displayState.isDraftError && !outOfBounds && values.splitVillagerPop === n;
                return (
                  <button
                    key={n}
                    type="button"
                    data-testid={`fm-steady-split-${n}`}
                    aria-pressed={pressed}
                    disabled={inputsDisabled || outOfBounds}
                    onClick={() => {
                      onClearDrafts();
                      onUpdateSteady({ mode: 'split', splitVillagerPop: n });
                    }}
                  >
                    <span className="num nw">{n}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {showRange && (
        <p id="fm-steady-split-range" className="fm-steady-split-range" data-testid="fm-steady-split-range">
          可填 <span className="num nw">{bounds.minSplit}–{bounds.maxSplit}</span>
          {bounds.hasFacility && (
            <>
              。剩余 <span className="num nw">{fmtInt(bounds.popPool)} 人口</span>，军队至少需 <span className="num nw">{fmtInt(bounds.minExact)} 人口</span>。
            </>
          )}
        </p>
      )}

      {displayState.kind === 'facility-full' && (
        <div className="fm-steady-block-card is-warn" role="status" data-testid="fm-steady-unreachable">
          <p className="fm-steady-block-title"><Icon name="triangle-alert" /><span>没有可分配的人口</span></p>
          <p className="fm-steady-block-body">
            <span className="num nw">{values.feitoria} 座</span>大商站已占满 <span className="num nw">{fmtInt(bounds.popCap)} 人口</span>。请减少座数，再分配村民和军队。
          </p>
          <div className="fm-steady-block-actions">
            <button type="button" className="fm-btn" data-testid="fm-steady-block-action" onClick={() => onAdjustFeitoria(true)}>
              调整大商站座数
            </button>
          </div>
        </div>
      )}

      {displayState.kind === 'pool-below-min-army' && (
        <div className="fm-steady-block-card is-warn" role="status" data-testid="fm-steady-unreachable">
          <p className="fm-steady-block-title"><Icon name="triangle-alert" /><span>没有足够的军队人口</span></p>
          <p className="fm-steady-block-body">
            剩余 <span className="num nw">{fmtInt(bounds.popPool)} 人口</span>，军队至少需 <span className="num nw">{fmtInt(bounds.minExact)} 人口</span>。请减少占用人口的供给。
          </p>
          <div className="fm-steady-block-actions">
            <button type="button" className="fm-btn" data-testid="fm-steady-block-action" onClick={() => onAdjustFeitoria(values.feitoria > 0)}>
              {values.feitoria > 0 ? '调整大商站座数' : '查看供给设置'}
            </button>
          </div>
        </div>
      )}

      {values.mode === 'split' && displayState.kind === 'draft-error' && (
        <div id="fm-steady-split-error" className="fm-steady-draft-bar" role="alert" data-testid="fm-steady-split-error">
          <span className="fm-steady-draft-msg">
            <Icon name="triangle-alert" />
            <span>请输入 <span className="num nw">{bounds.minSplit}–{bounds.maxSplit}</span> 的整数。</span>
          </span>
          <button type="button" className="fm-btn fm-steady-draft-restore" data-testid="fm-steady-restore-draft" onClick={handleRestoreSplitDraft}>
            {restoreLabel}
          </button>
        </div>
      )}

      {values.mode === 'split' && displayState.kind === 'split-exceeds-pool' && (
        <div id="fm-steady-split-block" className="fm-steady-block-card is-bad" role="alert" data-testid="fm-steady-split-block">
          <p className="fm-steady-block-title"><Icon name="triangle-alert" /><span>村民目标超出可用上限</span></p>
          <p className="fm-steady-block-body">
            {values.feitoria > 0 ? (
              <>
                <span className="num nw">{values.feitoria} 座</span>大商站占用 <span className="num nw">{fmtPopMilliExact(bounds.facilityPopMilli)} 人口</span>，剩余 <span className="num nw">{fmtInt(bounds.popPool)} 人口</span>。军队至少需 <span className="num nw">{fmtInt(bounds.minExact)} 人口</span>。
              </>
            ) : (
              <>
                剩余 <span className="num nw">{fmtInt(bounds.popPool)} 人口</span>，军队至少需 <span className="num nw">{fmtInt(bounds.minExact)} 人口</span>。
              </>
            )}
          </p>
          <p className="fm-steady-block-body">
            目标为 <span className="num nw">{fmtInt(values.splitVillagerPop)} 村民</span>，最多可分配 <span className="num nw">{fmtInt(bounds.maxSplit)} 村民</span>。
          </p>
          <div className="fm-steady-block-actions">
            <button type="button" className="fm-btn fm-btn-primary" data-testid="fm-steady-block-action" onClick={() => onApplyCapFix(bounds.maxSplit)}>
              按可用上限调整
            </button>
          </div>
        </div>
      )}

      {values.mode === 'split' && displayState.kind === 'split-below-min' && (
        <div id="fm-steady-split-block" className="fm-steady-block-card is-bad" role="alert" data-testid="fm-steady-split-block">
          <p className="fm-steady-block-title"><Icon name="triangle-alert" /><span>村民目标低于下限</span></p>
          <p className="fm-steady-block-body">
            没有大商站时，目标村民人口须为 <span className="num nw">{bounds.minSplit}–{bounds.maxSplit}</span> 的整数。
          </p>
          <div className="fm-steady-block-actions">
            <button type="button" className="fm-btn" data-testid="fm-steady-block-action" onClick={focusSplitInput}>
              修改村民目标
            </button>
          </div>
        </div>
      )}

      {values.mode === 'split' && displayState.kind === 'split-zero-vil-short' && (
        <div id="fm-steady-split-block" className="fm-steady-block-card is-warn" role="status" data-testid="fm-steady-split-block">
          <p className="fm-steady-block-title"><Icon name="triangle-alert" /><span>仅靠大商站无法持续补兵</span></p>
          <p className="fm-steady-block-body">
            当前 <span className="num nw">{values.feitoria} 座</span>大商站的产出不足以让每类生产建筑各有 <span className="num nw">1 座</span>满产。请增加目标村民人口。
          </p>
          <div className="fm-steady-block-actions">
            <button type="button" className="fm-btn" data-testid="fm-steady-block-action" onClick={focusSplitInput}>
              修改村民目标
            </button>
          </div>
        </div>
      )}

      {values.mode === 'split' && displayState.kind === 'ok' && steady.status === 'ok' && (
        <div className={`fm-steady-split-table-wrap${colCount > 5 ? ' is-wide' : ''}`} data-testid="fm-steady-split-compare">
          <table className="fm-steady-split-table" aria-label="目标与实际人口分配">
            <caption className="sr-only">目标与实际人口分配</caption>
            <thead>
              <tr>
                <th scope="col">人口</th>
                <th scope="col">村民</th>
                <th scope="col">军队</th>
                {showFacilityCol && <th scope="col">设施</th>}
                {showShipCol && <th scope="col">渔船</th>}
                {showHeroCol && <th scope="col">英雄</th>}
                <th scope="col">合计</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">已选目标</th>
                <td data-label="村民" className="num nw">{fmtPopMilliExact(targetVilMilli)}</td>
                <td data-label="军队" className="num nw">{fmtPopMilliExact(targetArmyMilli)}</td>
                {showFacilityCol && <td data-label="设施" className="num nw">{fmtPopMilliExact(bounds.facilityPopMilli)}</td>}
                {showShipCol && <td data-label="渔船" className="num nw">{fmtPopMilliExact(bounds.fishingShipPopMilli)}</td>}
                {showHeroCol && <td data-label="英雄" className="num nw">{fmtPopMilliExact(bounds.heroPopMilli)}</td>}
                <td data-label="合计" className="num nw">{fmtPopMilliExact(targetSumMilli)}</td>
              </tr>
              <tr>
                <th scope="row">实际人口</th>
                <td data-label="村民" className="num nw">{fmtPopMilliExact(steady.villagerPopMilli)}</td>
                <td data-label="军队" className="num nw">{fmtPopMilliExact(steady.remainingPopMilli)}</td>
                {showFacilityCol && <td data-label="设施" className="num nw">{fmtPopMilliExact(steady.facilityPopMilli)}</td>}
                {showShipCol && <td data-label="渔船" className="num nw">{fmtPopMilliExact(steady.fishingShipPopMilli)}</td>}
                {showHeroCol && <td data-label="英雄" className="num nw">{fmtPopMilliExact(steady.heroPopMilli)}</td>}
                <td data-label="合计" className="num nw">{fmtPopMilliExact(actualSumMilli)}</td>
              </tr>
            </tbody>
          </table>
          {splitDiffers && <p className="fm-steady-compare-reason">建筑按整座安排，实际分配与目标有差异。</p>}
        </div>
      )}

      {displayState.kind !== 'facility-full' && displayState.kind !== 'pool-below-min-army' && (
        <FormationSteadyLadder
          mode={values.mode}
          paceMinutes={values.paceMinutes}
          analysis={analysis}
          disabled={modeSwitchDisabled}
          hideModeHint={displayState.isDraftError}
          onSelectPace={(pace) => {
            if (!modeSwitchDisabled) onUpdateSteady({ mode: 'pace', paceMinutes: pace });
          }}
          onBackToPace={() => {
            if (!modeSwitchDisabled) onUpdateSteady({ mode: 'pace', paceMinutes: values.paceMinutes });
          }}
          onSwitchAlternative={onSwitchAlternative}
        />
      )}
    </div>
  );
}
