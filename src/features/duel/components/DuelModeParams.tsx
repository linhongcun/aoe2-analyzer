/** 单兵种 PK 的群战数量与等资源口径参数条。 */
import type { DuelCapPatch } from '../../../domain/duelCapCompare';
import type { DuelNumericKey } from '../../../domain/duelParams';
import { fmtClock } from '../../../domain/realCost';
import type { Mode } from '../../../domain/duelState';
import { Icon } from '../../../shared/ui/Icon';
import { duelCapActionLabel, fitDuelCapFromSides } from '../logic/duelCap';
import type { DuelNumericDrafts, DuelNumericError } from '../logic/duelNumericDraft';
import type { SideState } from '../logic/duelSide';
import { DUEL_HERO_BUDGET_REASON_ID, DUEL_HERO_N_ALERT_ID, duelNumericHeroBounds, type DuelHeroBlock } from '../logic/duelHeroPolicy';
import { DuelFieldErrors, DuelNumericField } from './DuelNumericFeedback';
import { DuelNPairHints } from './DuelTradeAndBudget';
import { radioKeyboard } from './radioKeyboard';
import { WeightedBudgetBar } from './WeightedBudgetBar';
import { CapActionText } from './CapActionText';
import '../cap-compare.css';

const splitSource = (text: string) => {
  const index = text.indexOf(' · ');
  if (index < 0) return { label: text, value: '' };
  return { label: text.slice(0, index), value: text.slice(index + 3) };
};

export function DuelModeParams({
  mode,
  eq,
  na,
  nb,
  bud,
  vils,
  mins,
  activeDrafts,
  numericErrors,
  hasNumericErrors,
  groupSourceText,
  budgetSourceText,
  timeSourceText,
  onNumericChange,
  fieldVal,
  onEqualMode,
  onSelectWeightedBudget,
  onApplyCapPatch,
  A,
  B,
  cntA,
  cntB,
  heroBlock = null,
}: {
  mode: Mode;
  eq: boolean;
  na: number;
  nb: number;
  bud: number;
  vils: number;
  mins: number;
  activeDrafts: DuelNumericDrafts;
  numericErrors: readonly DuelNumericError[];
  hasNumericErrors: boolean;
  groupSourceText: string;
  budgetSourceText: string;
  timeSourceText: string;
  onNumericChange: (key: DuelNumericKey, raw: string) => void;
  fieldVal: (key: DuelNumericKey, cur: number) => string;
  onEqualMode: (mode: 'r' | 'w' | 't') => void;
  onSelectWeightedBudget: (nextBud: number) => void;
  onApplyCapPatch?: (patch: DuelCapPatch) => void;
  A: SideState;
  B: SideState;
  cntA: number | null;
  cntB: number | null;
  heroBlock?: DuelHeroBlock | null;
}) {
  const heroN = heroBlock?.kind === 'n' ? heroBlock : null;
  const heroBudget = heroBlock?.kind === 'budget' ? heroBlock : null;
  const capGear = (mode === 'r' || mode === 't') && !hasNumericErrors && !heroBudget ? fitDuelCapFromSides({ mode, A, B, cntA, cntB, bud, vils, mins }) : null;
  const capValid = capGear?.status === 'valid' ? capGear : null;
  const focusCapInput = () => {
    requestAnimationFrame(() => {
      const input = document.getElementById(mode === 't' ? 'duel-vil' : 'duel-bud');
      if (input instanceof HTMLElement) input.focus({ preventScroll: true });
    });
  };
  const capTop = capValid && onApplyCapPatch && (
    <div className="cap-top" data-t="cap-top">
      <span className="cap-top-status" role="status">
        超 2D 上限 · 每侧 <span className="num nw">≤ 120 个实体</span>
      </span>
      <button
        type="button"
        className="cap-top-run"
        data-t="cap-top-run"
        aria-label={duelCapActionLabel(capValid)}
        onClick={() => {
          onApplyCapPatch(capValid.patch);
          focusCapInput();
        }}
      >
        <CapActionText gear={capValid} />
      </button>
    </div>
  );
  if (mode !== 'n' && !eq) return null;
  const equalSource = splitSource(mode === 't' ? timeSourceText : budgetSourceText);
  return (
    <div className="duel-config" data-t="duel-config" role="group" aria-labelledby="duel-config-label">
      <span id="duel-config-label" className="duel-config-label">{mode === 'n' ? '群战数量' : '等资源口径'}</span>
      {mode === 'n' && (
        <>
          <p className="duel-param-source" data-t="duel-na-source">
            来源：{groupSourceText} · 当前 <span className="num nw">{na} 对 {nb}</span>
          </p>
          <div className="duel-config-row duel-config-counts">
            <div className="duel-mode-extra">
              <DuelNumericField
                fieldKey="na"
                label="A 数量"
                value={fieldVal('na', na)}
                invalid={activeDrafts.na !== undefined || Boolean(heroN?.overA)}
                describedByError={activeDrafts.na !== undefined}
                boundsOverride={duelNumericHeroBounds('na', mode, A, B)}
                describedByExtra={heroN?.overA ? DUEL_HERO_N_ALERT_ID : undefined}
                stepper
                onChange={onNumericChange}
              />
              <DuelNumericField
                fieldKey="nb"
                label="B 数量"
                value={fieldVal('nb', nb)}
                invalid={activeDrafts.nb !== undefined || Boolean(heroN?.overB)}
                describedByError={activeDrafts.nb !== undefined}
                boundsOverride={duelNumericHeroBounds('nb', mode, A, B)}
                describedByExtra={heroN?.overB ? DUEL_HERO_N_ALERT_ID : undefined}
                stepper
                onChange={onNumericChange}
              />
            </div>
            <DuelFieldErrors errors={numericErrors} />
            {heroN && onApplyCapPatch && (
              <div id={DUEL_HERO_N_ALERT_ID} className="duel-hero-n-alert" role="alert" data-t="duel-hero-n-alert">
                <Icon name="triangle-alert" className="ic" />
                <span>{heroN.message}</span>
                <button
                  type="button"
                  className="duel-hero-fix-btn"
                  data-t="duel-hero-fix-n-inline"
                  onClick={() => {
                    onApplyCapPatch(heroN.patch);
                    requestAnimationFrame(() => {
                      const el = document.getElementById(heroN.focusKey === 'nb' ? 'duel-nb' : 'duel-na') as HTMLInputElement | null;
                      el?.focus({ preventScroll: true });
                      el?.select();
                    });
                  }}
                >
                  {heroN.actionLabel}
                </button>
              </div>
            )}
          </div>
          <DuelNPairHints A={A} B={B} na={activeDrafts.na !== undefined ? null : na} nb={activeDrafts.nb !== undefined ? null : nb} />
        </>
      )}
      {eq && (
        <>
          <div className="rc-seg">
            <span className="seg" role="radiogroup" aria-label="比法" data-t="rc-toggle" onKeyDown={radioKeyboard}>
              <button type="button" id="duel-eq-mode-r" role="radio" aria-checked={mode === 'r'} tabIndex={mode === 'r' ? 0 : -1} className={mode === 'r' ? 'on' : undefined} onClick={() => onEqualMode('r')}>
                纯总资源
              </button>
              <button type="button" id="duel-eq-mode-w" role="radio" aria-checked={mode === 'w'} tabIndex={mode === 'w' ? 0 : -1} className={mode === 'w' ? 'on' : undefined} onClick={() => onEqualMode('w')}>
                <Icon name="scale" className="ic" />加权性价比
              </button>
              <button type="button" id="duel-eq-mode-t" role="radio" aria-checked={mode === 't'} tabIndex={mode === 't' ? 0 : -1} className={mode === 't' ? 'on' : undefined} onClick={() => onEqualMode('t')}>
                <Icon name="clock" className="ic" />等采集时间
              </button>
            </span>
            <span className={mode === 't' ? 'duel-param-source is-time' : 'duel-param-source'} data-t="duel-eq-source">
              <span className="duel-param-conversion">{mode === 't' ? '按采集时间换算' : '按预算换算'} · </span>
              <span className="duel-param-source-label">{equalSource.label}</span>
              {equalSource.value && <span className="duel-param-source-sep" aria-hidden="true"> · </span>}
              {equalSource.value && <span className="duel-param-source-value num nw">{equalSource.value}</span>}
            </span>
          </div>
          {(mode === 'r' || mode === 'w') && (
            <div className="duel-config-row duel-config-budget">
              <div className="duel-mode-extra">
                <DuelNumericField
                  fieldKey="bud"
                  label={mode === 'w' ? '加权预算' : '资源预算'}
                  value={fieldVal('bud', bud)}
                  invalid={activeDrafts.bud !== undefined}
                  describedByExtra={heroBudget ? DUEL_HERO_BUDGET_REASON_ID : undefined}
                  stepper
                  onChange={onNumericChange}
                />
              </div>
              <DuelFieldErrors errors={numericErrors} />
              {mode === 'r' && <p className="note duel-budget-note" data-t="duel-budget-note">按有效训练价整批派出，一次研究费另计。</p>}
              {mode === 'r' && capTop}
            </div>
          )}
          {mode === 'w' && (
            <WeightedBudgetBar bud={bud} A={A} B={B} cntA={cntA} cntB={cntB} hasInputErrors={hasNumericErrors} hideCapControls={Boolean(heroBudget)} onSelectBudget={onSelectWeightedBudget} />
          )}
          {mode === 't' && (
            <div className="rc-budget" data-t="rc-budget">
              <span className="rc-budget-summary">
                村民时间{' '}
                {hasNumericErrors ? <b data-t="rc-budget-text" className="rc-budget-invalid">待修正输入</b> : <b data-t="rc-budget-text" className="num nw">{`${vils} 个村民 × ${fmtClock(mins * 60)}`}</b>}
              </span>
              <DuelNumericField fieldKey="vil" label="村民" value={fieldVal('vil', vils)} invalid={activeDrafts.vil !== undefined} describedByExtra={heroBudget ? DUEL_HERO_BUDGET_REASON_ID : undefined} stepper onChange={onNumericChange} />
              <DuelNumericField fieldKey="min" label="分钟" value={fieldVal('min', mins)} invalid={activeDrafts.min !== undefined} describedByExtra={heroBudget ? DUEL_HERO_BUDGET_REASON_ID : undefined} stepper onChange={onNumericChange} />
              <DuelFieldErrors errors={numericErrors} />
              {capTop}
            </div>
          )}
        </>
      )}
    </div>
  );
}
