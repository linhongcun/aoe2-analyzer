/** 帝王稳态三档阶梯微条、激战补兵压力预警与同文明正式变阵入口（issue 2584）。 */
import type { ImperialSteadyAnalysis, SameCivSteadyAlternative } from '../../../domain/formationSteadyAnalysis';
import type { FormationSteadyMode, FormationSteadyPace } from '../../../domain/formationSteadyRoute';
import { Icon } from '../../../shared/ui/Icon';
import { fmtPopMilli } from '../logic/formationQueryParams';

function fmtMinutesTwoDec(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '';
  return minutes.toFixed(2);
}

export function FormationSteadyLadder({
  mode,
  paceMinutes,
  analysis,
  disabled,
  hideModeHint = false,
  onSelectPace,
  onBackToPace,
  onSwitchAlternative,
}: {
  readonly mode: FormationSteadyMode;
  readonly paceMinutes: FormationSteadyPace;
  readonly analysis: ImperialSteadyAnalysis | null;
  readonly disabled: boolean;
  readonly hideModeHint?: boolean;
  readonly onSelectPace: (pace: FormationSteadyPace) => void;
  readonly onBackToPace: () => void;
  readonly onSwitchAlternative: (alt: SameCivSteadyAlternative) => void;
}) {
  if (mode !== 'pace') {
    const modeHint = mode === 'split'
      ? '按农军人口计算。比较三档需切回战损节奏。'
      : '按固定座数计算。比较三档需切回战损节奏。';
    return (
      <div className="fm-steady-ladder-hint" data-testid="fm-steady-ladder-mode-hint">
        {!hideModeHint && <span>{modeHint}</span>}
        <button
          type="button"
          className="fm-inline-btn"
          data-testid="fm-steady-back-to-pace"
          disabled={disabled}
          onClick={onBackToPace}
        >
          切回按战损节奏
        </button>
      </div>
    );
  }

  if (!analysis) return null;

  const warning = analysis.warning;
  const rec = warning?.recommendation ?? null;

  return (
    <div className="fm-steady-ladder-wrap" data-testid="fm-steady-ladder-wrap">
      <div className="fm-steady-ladder" role="group" aria-label="战损节奏" data-testid="fm-steady-pace-control">
        {analysis.ladder.map((tier) => {
          const paceKey = String(tier.paceMinutes).replace('.', '-');
          const hasArmy = tier.armyPopMilli !== null;
          const isHeroOnly = tier.status === 'hero-only';
          const isUnavailable = tier.status === 'unreachable' || tier.status === 'insufficient-army' || tier.status === 'invalid';
          const rebuildText = fmtMinutesTwoDec(tier.actualRebuildMinutes);
          return (
            <button
              key={paceKey}
              type="button"
              id={tier.paceMinutes === 3 ? 'fm-steady-pace-3' : undefined}
              className={`fm-ladder-tier${tier.paceMinutes === paceMinutes ? ' is-active' : ''}${isUnavailable ? ' is-unavailable' : ''}`}
              data-testid={`fm-steady-pace-${paceKey}`}
              aria-pressed={tier.paceMinutes === paceMinutes}
              disabled={disabled}
              onClick={() => onSelectPace(tier.paceMinutes)}
            >
              <span className="fm-ladder-label">{tier.label}</span>
              <span className="fm-ladder-army num nw">
                {hasArmy ? `${fmtPopMilli(tier.armyPopMilli!)} 军` : isUnavailable ? '不可达' : '—'}
              </span>
              <span className="fm-ladder-rebuild">
                {isHeroOnly
                  ? '仅有固定英雄，无需持续补兵。'
                  : rebuildText
                    ? <span className="num nw">实补 {rebuildText} 分</span>
                    : (tier.unavailableReason ?? '不可达')}
              </span>
              <span className="fm-ladder-bar" aria-hidden="true">
                <span className="fm-ladder-bar-fill" style={{ width: `${tier.barPct}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      {warning && (
        <section
          className="fm-steady-warning"
          role="region"
          aria-label="激战补兵压力"
          data-testid="fm-steady-pressure-warning"
        >
          <div className="fm-warning-head">
            <Icon name="triangle-alert" className="ic fm-warning-ico" />
            <strong>激战补兵压力</strong>
            <span>{warning.reasonText}</span>
          </div>
          {rec ? (
            <div className="fm-warning-rec">
              <div className="fm-warning-rec-copy">
                <strong className="fm-warning-rec-title">{rec.displayTitle}</strong>
                <span className="fm-warning-rec-meta">
                  <span>{rec.goldTierLabel}档</span>
                  <span aria-hidden="true"> · </span>
                  <span className="num nw">激战 {fmtPopMilli(rec.army20Milli)} 军</span>
                  {rec.actualRebuild20Minutes !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="num nw">实补 {fmtMinutesTwoDec(rec.actualRebuild20Minutes)} 分</span>
                    </>
                  )}
                  <span aria-hidden="true"> · </span>
                  <span>{rec.unlockLabel}</span>
                </span>
              </div>
              <button
                type="button"
                className="fm-warning-switch-btn"
                data-testid="fm-steady-switch-alt"
                disabled={disabled}
                onClick={() => onSwitchAlternative(rec)}
              >
                换用这套搭配
              </button>
            </div>
          ) : (
            <p className="fm-warning-empty">当前已是本文明 2.0 分较高稳态配置</p>
          )}
        </section>
      )}
    </div>
  );
}
