import type { ReactNode, RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { finalReading, type FinalReading } from '../logic/duelOutcomeCopy';
import '../duel-result.css';

export function FinalMetric(props: FinalReading) {
  const { primary, percent, percentText, health, form } = finalReading(props);
  return (
    <div className="duel-final-metric">
      <strong className="num nw">{primary}</strong>
      {percentText && <b className="duel-final-percent num nw">{percentText}</b>}
      {percent !== undefined && (
        <span className="duel-final-track" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </span>
      )}
      {(health || form) && <small className="num nw">{[health, form].filter(Boolean).join(' · ')}</small>}
    </div>
  );
}

export interface DuelOutcomeHeaderProps {
  readonly title: string;
  readonly model: string;
  readonly tone: 'a' | 'b' | 'draw' | 'warn';
  readonly durationText?: ReactNode;
  readonly inlineDurationExtra?: ReactNode;
  readonly primaryMetric?: ReactNode;
  readonly keyClashNote?: ReactNode;
  readonly secondaryMetrics?: ReactNode;
  readonly showSecondaryOnMobile?: boolean;
  readonly neutral?: boolean;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly headingId?: string;
  readonly onBackToConfig?: () => void;
  readonly backLabel?: string;
  readonly riskAnchorLabel?: string | null;
  readonly onJumpToMechBox?: () => void;
}

/** 单位 PK 结果卡头：终局结论、模型、推算时长、胜方剩余、风险锚标与返回配置共用一处主题自适应布局。 */
export function DuelOutcomeHeader({
  title,
  model,
  tone,
  durationText,
  inlineDurationExtra,
  primaryMetric,
  keyClashNote,
  secondaryMetrics,
  showSecondaryOnMobile = false,
  neutral = false,
  headingRef,
  headingId,
  onBackToConfig,
  backLabel = '返回配置',
  riskAnchorLabel,
  onJumpToMechBox,
}: DuelOutcomeHeaderProps) {
  const headerClass = `duel-outcome-head is-${tone}${showSecondaryOnMobile ? ' has-mobile-secondary' : ''}${keyClashNote ? ' has-key-clash' : ''}`;
  return (
    <header className={headerClass} data-t="duel-outcome-head">
      <div className="duel-outcome-mainline">
        <div className="duel-outcome-copy">
          <h2 className={`duel-win w-${tone}`} ref={headingRef} id={headingId} tabIndex={-1}>
            <span className="duel-outcome-title">
              {neutral || (tone !== 'a' && tone !== 'b') ? title : <><span className="duel-winner">{title[0]}</span>{title.slice(1)}</>}
            </span>{' '}
            <span className={`duel-engine-pill ${model === '2D 逐单位仿真' ? 'is-sim2d' : 'is-fallback'}`} data-t="duel-engine-pill">
              {model}
            </span>
            {riskAnchorLabel && onJumpToMechBox && (
              <button type="button" className="duel-risk-anchor" data-t="duel-risk-anchor" onClick={onJumpToMechBox}>
                <Icon name="triangle-alert" className="ic" />
                <span>{riskAnchorLabel}</span>
              </button>
            )}
          </h2>
          {durationText && (
            <div className="duel-outcome-duration">
              <span>{durationText}</span>
              {inlineDurationExtra}
            </div>
          )}
        </div>
        {primaryMetric && <div className="duel-outcome-primary">{primaryMetric}</div>}
        {onBackToConfig && (
          <button type="button" className="duel-back-config" data-t="duel-back-config" onClick={onBackToConfig}>
            <Icon name="arrow-up" />
            <span>{backLabel}</span>
          </button>
        )}
      </div>
      {keyClashNote}
      {secondaryMetrics && <div className="duel-outcome-secondary">{secondaryMetrics}</div>}
    </header>
  );
}
