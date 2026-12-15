import type { ReactNode, RefObject } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import '../duel-result-2230.css';
import '../duel-result-2230-mobile.css';
import '../opening-2151.css';

export interface DuelOutcomeHeaderProps {
  readonly title: string;
  readonly model: string;
  readonly tone: 'a' | 'b' | 'draw' | 'warn';
  readonly durationText?: ReactNode;
  readonly primaryMetric?: ReactNode;
  readonly secondaryMetrics?: ReactNode;
  readonly showSecondaryOnMobile?: boolean;
  readonly eyebrow?: ReactNode;
  readonly neutral?: boolean;
  readonly headingRef?: RefObject<HTMLHeadingElement>;
  readonly headingId?: string;
  readonly onBackToConfig?: () => void;
  readonly backLabel?: string;
}

/** 单位 PK 结果卡头：终局结论、模型、推算时长、胜方剩余与返回配置共用一处主题自适应布局。 */
export function DuelOutcomeHeader({
  title,
  model,
  tone,
  durationText,
  primaryMetric,
  secondaryMetrics,
  showSecondaryOnMobile = false,
  eyebrow,
  neutral = false,
  headingRef,
  headingId,
  onBackToConfig,
  backLabel = '返回配置',
}: DuelOutcomeHeaderProps) {
  return (
    <header className={`duel-outcome-head is-${tone}${showSecondaryOnMobile ? ' has-mobile-secondary' : ''}`} data-t="duel-outcome-head">
      <div className="duel-outcome-mainline">
        <span className={`duel-outcome-medal${neutral ? ' is-neutral' : ''}`} aria-hidden="true">
          <Icon name={neutral ? 'flag' : 'trophy'} />
        </span>
        <div className="duel-outcome-copy">
          {eyebrow && <div className="duel-outcome-eyebrow">{eyebrow}</div>}
          <h2 className={`duel-win w-${tone}`} ref={headingRef} id={headingId} tabIndex={-1}>
            <span className="duel-outcome-title">{title}</span>{' '}
            <span className={`duel-engine-pill ${model === '2D 逐单位仿真' ? 'is-sim2d' : 'is-fallback'}`} data-t="duel-engine-pill">
              {model}
            </span>
          </h2>
          {durationText && <div className="duel-outcome-duration">{durationText}</div>}
        </div>
        {primaryMetric && <div className="duel-outcome-primary">{primaryMetric}</div>}
        {onBackToConfig && (
          <button type="button" className="duel-back-config" data-t="duel-back-config" onClick={onBackToConfig}>
            <Icon name="arrow-up" />
            <span>{backLabel}</span>
          </button>
        )}
      </div>
      {secondaryMetrics && <div className="duel-outcome-secondary">{secondaryMetrics}</div>}
    </header>
  );
}
