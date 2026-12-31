/**
 * 战略页竞技场扩展结果块（issue 2695）：双方案同屏对照与确定性拆城/终局并列。
 * 零领域/sim2d 导入；样式局部限定在 .st-cs-*，保证阿拉伯 F1–F5 / P1–P5 零改动。
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';
import type {
  StrategyArenaDeterministicOutcome,
  StrategyCaseDeterministicSiegeOutcome,
  StrategyCaseDualSchemeOutcome,
  StrategyFlexibleDualSchemeOutcome,
} from './strategyCaseStudyTypes';
import './strategy-case-study-arena.css';

const ARENA_TOKEN_RE =
  /(\d+(?:,\d{3})*(?:\.\d+)?\s*[–-]\s*\d+(?:,\d{3})*(?:\.\d+)?\s*秒|\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?|\d+(?:,\d{3})*(?:\.\d+)?\s*\/\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*HP)?|\d+(?:\.\d+)?:\d+|\d+(?:\.\d+)?×|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:秒|资|HP|血|食|箭伤|伤|格|次掷骰|次|名|局|胜|组|座|塔|民|头|骑|轮|支|发|枚|倍|%|精锐战车|战车|精锐突骑|蒙古突骑|突骑|精锐诸葛弩|诸葛弩|精锐钦察|钦察|胡斯派战车|胡斯派|精锐首领|首领|精锐掷矛|长戟兵|长戟|长枪兵|长枪|重型冲车|重冲|轻型冲车|轻冲|攻城战象|装甲战象|冲象|冲车|劲弩手|劲弩|弩手|游侠|翼骑|火枪手|火枪|手推炮|炮|轻骑|轻投|骑士|答刺罕|村民|斥候|步弓|武士|掷矛|长矛|铁匠|科)|(?<![A-Za-z\d])\d+(?:,\d{3})*(?:\.\d+)?(?!D\b|\d))/gu;

export function renderArenaTokens(text: string): ReactNode {
  return text.split(ARENA_TOKEN_RE).map((part, i) => (
    i % 2 === 1 ? <span key={i} className="num nw">{part}</span> : part
  ));
}

export interface DualSchemeOutcomeBlockProps {
  readonly outcome: StrategyCaseDualSchemeOutcome;
  readonly sectionPrefix: string;
  readonly itemId: string;
  readonly replayHrefs: readonly [string | null, string | null] | null;
}

export function DualSchemeOutcomeBlock({
  outcome,
  sectionPrefix,
  itemId,
  replayHrefs,
}: DualSchemeOutcomeBlockProps) {
  const showLinks = replayHrefs !== null && replayHrefs[0] !== null && replayHrefs[1] !== null;
  return (
    <div className="st-cs-ds-wrap">
      <p className="st-cs-ds-sample-head">{renderArenaTokens(outcome.sampleNote)}</p>
      <div className="st-cs-ds-grid">
        {outcome.schemes.map((scheme, sIdx) => {
          const href = showLinks ? replayHrefs[sIdx]! : null;
          return (
            <div
              key={scheme.key}
              className={`st-cs-ds-col${showLinks ? '' : ' is-no-replay'}`}
            >
              <div className="st-cs-ds-head">
                <strong className="st-cs-ds-name">{scheme.name}</strong>
                {scheme.costText && (
                  <span className="st-cs-ds-cost">{renderArenaTokens(scheme.costText)}</span>
                )}
              </div>
              <div className="st-cs-ds-cond">
                {scheme.conditionLines.map((line) => (
                  <span key={line} className="st-cs-ds-cond-line">{renderArenaTokens(line)}</span>
                ))}
              </div>
              <div className="st-cs-ds-sides">
                {scheme.sides.map((side, idx) => (
                  <div key={side.winner} className="st-cs-ds-side-row">
                    <span className="st-cs-ds-side-main">
                      <span className="st-cs-ds-winner">{side.winner}</span>
                      <span className="st-cs-ds-wins num nw">{side.wins} 胜</span>
                    </span>
                    <span className="st-cs-ds-surv">{renderArenaTokens(scheme.avgSurvivors[idx]!)}</span>
                  </div>
                ))}
              </div>
              <div className="st-cs-ds-single">
                <span className="st-cs-ds-single-lbl">默认单局</span>
                <span className="st-cs-ds-single-val">{renderArenaTokens(scheme.defaultSingleText)}</span>
              </div>
              {href && (
                <div className="st-cs-ds-action">
                  <Link
                    id={`${sectionPrefix}-cs-replay-${itemId}-${scheme.idSuffix}`}
                    className="btn btn-secondary st-cs-btn st-cs-ds-replay-btn"
                    to={href}
                    aria-label={scheme.replayAriaLabel}
                  >
                    <span className="st-cs-ds-btn-text">
                      <span className="nw">{scheme.replayLabel}</span>
                      <span className="nw">{scheme.replaySchemeText}</span>
                    </span>
                    <Icon name="arrow-right" className="ic" />
                  </Link>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DeterministicSiegeOutcomeBlock({ outcome }: { readonly outcome: StrategyCaseDeterministicSiegeOutcome }) {
  return (
    <div className="st-cs-sg-wrap">
      <div className="st-cs-sg-grid">
        <div className="st-cs-sg-cell">
          <span className="st-cs-sg-label">{outcome.buildingLabel}</span>
          <strong className="st-cs-sg-headline">{outcome.buildingHeadline}</strong>
          {outcome.buildingLines.map((line) => (
            <span key={line} className="st-cs-sg-line">{renderArenaTokens(line)}</span>
          ))}
        </div>
        <div className="st-cs-sg-cell">
          <span className="st-cs-sg-label">{outcome.endLabel}</span>
          <strong className="st-cs-sg-headline">{outcome.endHeadline}</strong>
          {outcome.endLines.map((line) => (
            <span key={line} className="st-cs-sg-line">{renderArenaTokens(line)}</span>
          ))}
        </div>
      </div>
      {outcome.warningLine && (
        <p className="st-cs-sg-warn">
          <Icon name="triangle-alert" className="ic" />
          <span>{renderArenaTokens(outcome.warningLine)}</span>
        </p>
      )}
      <p className="st-cs-sample-note">{renderArenaTokens(outcome.sampleNote)}</p>
    </div>
  );
}

export function ArenaDeterministicOutcomeBlock({ outcome }: { readonly outcome: StrategyArenaDeterministicOutcome }) {
  return (
    <div className="st-cs-outcome st-cs-far-single">
      <div className="st-cs-mc-sides">
        <span className="st-cs-winner">{outcome.winner}</span>
      </div>
      {outcome.metricsLines.map((line) => (
        <p key={line} className="st-cs-metrics">{renderArenaTokens(line)}</p>
      ))}
      <p className="st-cs-sample-note">{renderArenaTokens(outcome.sampleNote)}</p>
    </div>
  );
}

export interface FlexibleDualSchemeOutcomeBlockProps {
  readonly outcome: StrategyFlexibleDualSchemeOutcome;
  readonly sectionPrefix: string;
  readonly itemId: string;
  readonly replayHrefs: readonly [string | null, string | null] | null;
}

export function FlexibleDualSchemeOutcomeBlock({
  outcome,
  sectionPrefix,
  itemId,
  replayHrefs,
}: FlexibleDualSchemeOutcomeBlockProps) {
  const showLinks = replayHrefs !== null && replayHrefs[0] !== null && replayHrefs[1] !== null;
  return (
    <div className="st-cs-ds-wrap st-cs-flex-wrap">
      <div className="st-cs-flex-grid">
        {outcome.schemes.map((scheme, sIdx) => {
          const href = showLinks ? replayHrefs[sIdx]! : null;
          return (
            <div key={scheme.key} className="st-cs-flex-col">
              <div className="st-cs-ds-head">
                <strong className="st-cs-ds-name">{scheme.name}</strong>
                {scheme.costText && (
                  <span className="st-cs-ds-cost">{renderArenaTokens(scheme.costText)}</span>
                )}
              </div>
              <div className="st-cs-ds-cond">
                {scheme.conditionLines.map((line) => (
                  <span key={line} className="st-cs-ds-cond-line">{renderArenaTokens(line)}</span>
                ))}
              </div>
              {scheme.sampleKind === 'deterministic' ? (
                <div className="st-cs-flex-body">
                  <span className="st-cs-ds-winner">{scheme.winner}</span>
                  {scheme.metricsLines.map((line) => (
                    <span key={line} className="st-cs-flex-metric">{renderArenaTokens(line)}</span>
                  ))}
                  <span className="st-cs-flex-sample">{renderArenaTokens(scheme.sampleNote)}</span>
                </div>
              ) : (
                <div className="st-cs-flex-body">
                  <span className="st-cs-flex-sample">{renderArenaTokens(scheme.sampleNote)}</span>
                  <div className="st-cs-ds-sides">
                    {scheme.sides.map((side, idx) => (
                      <div key={side.winner} className="st-cs-ds-side-row">
                        <span className="st-cs-ds-side-main">
                          <span className="st-cs-ds-winner">{side.winner}</span>
                          <span className="st-cs-ds-wins num nw">{side.wins} 胜</span>
                        </span>
                        <span className="st-cs-ds-surv">{renderArenaTokens(scheme.avgSurvivors[idx]!)}</span>
                      </div>
                    ))}
                  </div>
                  <span className="st-cs-flex-metric">{renderArenaTokens(scheme.batchMetricsLine)}</span>
                  <div className="st-cs-ds-single">
                    <span className="st-cs-ds-single-lbl">{renderArenaTokens(`默认单局（种子 ${scheme.defaultSingleSeed}）`)}</span>
                    <span className="st-cs-ds-single-val">{renderArenaTokens(scheme.defaultSingleText)}</span>
                  </div>
                </div>
              )}
              {href && (
                <div className="st-cs-ds-action">
                  <Link
                    id={`${sectionPrefix}-cs-replay-${itemId}-${scheme.idSuffix}`}
                    className="btn btn-secondary st-cs-btn st-cs-ds-replay-btn"
                    to={href}
                    aria-label={scheme.replayAriaLabel}
                  >
                    <span className="st-cs-ds-btn-text">
                      <span className="nw">{scheme.replayLabel}</span>
                      <span className="nw">{scheme.replaySchemeText}</span>
                    </span>
                    <Icon name="arrow-right" className="ic" />
                  </Link>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
