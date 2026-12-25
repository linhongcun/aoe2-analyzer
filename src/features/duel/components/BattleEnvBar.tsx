/**
 * issue 2047 / issue 2586：单兵与混编共用的紧凑合组「战场环境」单卡控制栏。
 * 支持高地坡度单选（平地/A/B）、地形单选（开阔/窄口 4.0 格）与分侧散阵独立勾选（A 散阵/B 散阵）。
 */
import type { DuelElevation, DuelStaggered, DuelTerrain } from '../../../domain/duelParams';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { radioKeyboard } from './radioKeyboard';
import '../duel-extras.css';
import '../duel-env-stagger.css';

export interface BattleEnvBarProps {
  readonly envView: DuelBattleEnvView;
  readonly isOneVOne?: boolean;
  readonly fallbackKind?: 'over-unit-cap' | 'static-fallback' | null;
  readonly capLimit?: number;
  readonly onChangeElevation: (next: DuelElevation) => void;
  readonly onChangeTerrain: (next: DuelTerrain) => void;
  readonly onChangeStaggered: (next: DuelStaggered) => void;
}

const ELEVATION_OPTIONS: readonly { readonly value: DuelElevation; readonly label: string }[] = [
  { value: 'flat', label: '平地' },
  { value: 'a', label: 'A 占高地' },
  { value: 'b', label: 'B 占高地' },
];

const TERRAIN_OPTIONS: readonly { readonly value: DuelTerrain; readonly label: string }[] = [
  { value: 'open', label: '开阔' },
  { value: 'chokepoint', label: '窄口 4.0 格' },
];

function toggleSideStagger(cur: DuelStaggered, side: 'a' | 'b', checked: boolean): DuelStaggered {
  const aOn = side === 'a' ? checked : cur === 'a' || cur === 'ab';
  const bOn = side === 'b' ? checked : cur === 'b' || cur === 'ab';
  if (aOn && bOn) return 'ab';
  if (aOn) return 'a';
  if (bOn) return 'b';
  return 'none';
}

export function BattleEnvBar({
  envView,
  isOneVOne = false,
  fallbackKind = null,
  capLimit = SIM2D_MAX_PER_SIDE,
  onChangeElevation,
  onChangeTerrain,
  onChangeStaggered,
}: BattleEnvBarProps) {
  const isOverCap = fallbackKind === 'over-unit-cap';
  const isStaticFb = fallbackKind === 'static-fallback';
  const isFallback = isOverCap || isStaticFb;
  const isActive = !envView.isDefault && !isFallback;
  const showPassiveGood = isActive && envView.hasAnyCivPassive;

  let pillText: string | null = null;
  let pillTone: 'is-default' | 'is-active' | 'is-good' | 'is-neutral' = 'is-default';
  if (isOverCap) {
    pillText = '超 2D 上限 · 解析暂不计';
    pillTone = 'is-neutral';
  } else if (isStaticFb) {
    pillText = isOneVOne ? '静态对照 · 暂不计高地' : '静态对照 · 暂不计环境';
    pillTone = 'is-neutral';
  } else if (isActive && envView.statusPillLabel) {
    pillText = envView.statusPillLabel;
    pillTone = showPassiveGood ? 'is-good' : 'is-active';
  }

  const showSummary = (isActive && Boolean(envView.barSummaryLine)) || (isFallback && !envView.isDefault);
  const aStagger = envView.effectiveStaggered === 'a' || envView.effectiveStaggered === 'ab';
  const bStagger = envView.effectiveStaggered === 'b' || envView.effectiveStaggered === 'ab';

  return (
    <section
      className={`ds-subcard env-bar${isActive ? ' is-active' : ''}${isFallback ? ' is-fallback' : ''}${isOneVOne ? ' is-one' : ''}`}
      data-t="duel-env-bar"
      aria-label="战场环境"
    >
      <div className="env-bar-main">
        <div className="env-bar-head">
          <span className="env-bar-title">
            <Icon name="map" className="ic" />
            <span>战场环境</span>
          </span>
          {pillText && (
            <span className={`env-status-pill ${pillTone}`} data-t="duel-env-status">
              {showPassiveGood && <Icon name="check" className="ic" />}
              <span>{pillText}</span>
            </span>
          )}
        </div>

        <div className="env-bar-groups">
          <div className="env-group">
            <span className="env-group-label" id="duel-env-el-label">高地坡度</span>
            <div
              className="env-seg"
              role="radiogroup"
              aria-labelledby="duel-env-el-label"
              data-t="duel-env-el-group"
              onKeyDown={radioKeyboard}
            >
              {ELEVATION_OPTIONS.map((opt) => {
                const selected = envView.elevation === opt.value;
                const toneClass =
                  selected && opt.value === 'a'
                    ? isFallback ? 'is-selected is-fb-selected' : 'is-selected is-a-selected'
                    : selected && opt.value === 'b'
                      ? isFallback ? 'is-selected is-fb-selected' : 'is-selected is-b-selected'
                      : selected ? 'is-selected is-default-selected' : '';
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    className={`env-seg-btn ${toneClass}`}
                    data-t={`duel-env-el-${opt.value}`}
                    onClick={() => onChangeElevation(opt.value)}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!isOneVOne && (
            <>
              <span className="env-group-divider" aria-hidden="true" />
              <div className="env-group">
                <span className="env-group-label" id="duel-env-tf-label">地形</span>
                <div
                  className="env-seg"
                  role="radiogroup"
                  aria-labelledby="duel-env-tf-label"
                  data-t="duel-env-tf-group"
                  onKeyDown={radioKeyboard}
                >
                  {TERRAIN_OPTIONS.map((opt) => {
                    const selected = envView.effectiveTerrain === opt.value;
                    const toneClass =
                      selected && opt.value !== 'open'
                        ? isFallback ? 'is-selected is-fb-selected' : 'is-selected is-a-selected'
                        : selected ? 'is-selected is-default-selected' : '';
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={selected ? 0 : -1}
                        className={`env-seg-btn ${toneClass}`}
                        data-t={`duel-env-tf-${opt.value}`}
                        onClick={() => onChangeTerrain(opt.value)}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <span className="env-group-divider" aria-hidden="true" />
              <div className="env-group">
                <span className="env-group-label" id="duel-env-sf-label">分侧散阵</span>
                <div className="duel-env-stagger-row" role="group" aria-labelledby="duel-env-sf-label" data-t="duel-env-sf-group">
                  <label className={`duel-env-stagger-opt${aStagger ? ' is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={aStagger}
                      data-t="duel-env-sf-a"
                      onChange={(e) => onChangeStaggered(toggleSideStagger(envView.effectiveStaggered, 'a', e.target.checked))}
                    />
                    <span>A 散阵</span>
                  </label>
                  <label className={`duel-env-stagger-opt${bStagger ? ' is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={bStagger}
                      data-t="duel-env-sf-b"
                      onChange={(e) => onChangeStaggered(toggleSideStagger(envView.effectiveStaggered, 'b', e.target.checked))}
                    />
                    <span>B 散阵</span>
                  </label>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {showSummary && (
        <p className="env-bar-summary" data-t="duel-env-summary">
          {isOverCap ? (
            <>
              当前单侧人数超过 2D 上限，已回落快速解析引擎（暂不计{envView.shortLabel}）；将单侧人数降至{' '}
              <span className="num nw">{capLimit}</span> 以内即可按此环境实算（链接已保留所选参数）。
            </>
          ) : isStaticFb ? (
            <>
              当前对阵已回落静态对照（暂不计{isOneVOne ? '高地坡度' : envView.shortLabel}）；更换为支持 2D 仿真的常规战斗单位即可按此设置实算（链接已保留）。
            </>
          ) : (
            envView.barSummaryLine
          )}
        </p>
      )}
    </section>
  );
}
