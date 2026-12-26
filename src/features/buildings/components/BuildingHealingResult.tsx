/** 建筑详情内单目标驻军回血结果卡与「草药前后对照」（issue 2626）。 */
import { civByEn } from '../../../data';
import type { HealingConfig, HealingResult } from '../../../domain/garrisonHealing';
import { AGE_ZH } from '../../../domain/ratings';
import type { Building, Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { renderNumText } from '../../../shared/ui/ToolShell';
import {
  formatHealingExact,
  formatHealingNumber,
  formatHealingSeconds,
  healingBarPercent,
  healingPausedHeadline,
  healingTimeDelta,
} from '../logic/healingDisplay';
import { HEALING_ENTRY_LABEL } from './BuildingHealingForm';

const PILL_TEXT: Record<string, string> = {
  valid: '静态驻军治疗 · 可计算',
  complete: '已达目标，无需恢复',
  'zero-rate': '零治疗速率 · 已暂停',
  ineligible: '无治疗资格 · 已暂停',
  unverified: '资格待核实 · 已暂停',
  invalid: '输入无效，已暂停估算',
};

interface BuildingHealingResultProps {
  readonly config: HealingConfig;
  readonly result: HealingResult;
  readonly building: Building;
  readonly unit: Unit | undefined;
  readonly unitName: string;
  readonly hasCandidates: boolean;
  readonly locked: boolean;
  readonly errors: readonly string[];
  readonly hasHerbalAvailable: boolean;
  readonly isHerbalFree: boolean;
  readonly isHerbalActive: boolean;
  readonly onFixTargetHp?: () => void;
  readonly onReset: () => void;
}

export function BuildingHealingResult({
  config,
  result,
  building,
  unit,
  unitName,
  hasCandidates,
  locked,
  errors,
  hasHerbalAvailable,
  isHerbalFree,
  isHerbalActive,
  onFixTargetHp,
  onReset,
}: BuildingHealingResultProps) {
  const displayStatus = locked ? 'invalid' : !hasCandidates ? 'ineligible' : result.status;
  const isComputable = !locked && hasCandidates && (result.status === 'valid' || result.status === 'complete');
  const isInvalidInPage = !locked && result.status === 'invalid';
  const civZh = civByEn(config.civ)?.zh ?? config.civ;
  const ageZh = AGE_ZH[config.age as 1 | 2 | 3 | 4] ?? `${config.age} 时代`;

  const herbalBadge = isHerbalFree
    ? '草药免费生效（已锁定）'
    : !hasHerbalAvailable
      ? '此文明或时代尚不能研究草药。'
      : isHerbalActive
        ? '草药生效后'
        : '未研究草药';

  const currentVal = Number(config.currentHp);
  const targetVal = Number(config.targetHp);
  const deficit = Number.isFinite(currentVal) && Number.isFinite(targetVal) ? Math.max(0, targetVal - currentVal) : null;
  const isTinyPositive =
    result.status === 'valid' && result.seconds !== null && result.seconds > 0 && Number(result.seconds.toFixed(2)) === 0;

  return (
    <div className="healing-output">
      <section
        className="healing-card healing-result ds-card-lg"
        aria-labelledby="healing-result-title"
        data-testid="healing-result"
        data-status={displayStatus}
      >
        <div className="healing-result-top">
          <div className="healing-identity ds-row ds-min-0">
            {hasCandidates && unit && <UnitIcon u={unit} />}
            <div className="ds-min-0">
              <h3 id="healing-result-title" className="calc-dock-target" tabIndex={-1}>
                {building.zh} · {hasCandidates ? unitName : '无可用驻留单位'}
              </h3>
            </div>
          </div>
          <span className={`ds-pill healing-status-pill is-${displayStatus}`}>{PILL_TEXT[displayStatus]}</span>
        </div>

        <div className="healing-cond-strip ds-wrap-sm" data-testid="healing-conditions">
          <span className="healing-chip nw">{civZh}</span>
          <span className="healing-chip nw">{ageZh}</span>
          <span className="healing-chip nw">{HEALING_ENTRY_LABEL[config.entry]}</span>
          <span className={isHerbalActive ? 'healing-chip is-accent nw' : 'healing-chip nw'}>{herbalBadge}</span>
        </div>

        {isComputable ? (
          <>
            <div className={`healing-hero-box${result.status === 'complete' ? ' is-complete' : ''}`}>
              <span className="healing-hero-label">预计恢复用时</span>
              <div className="healing-hero-value">
                <strong className="healing-hero-num num nw" data-testid="healing-seconds">
                  {formatHealingSeconds(result.seconds, result.status)}
                </strong>
                {result.status === 'complete' && (
                  <span className="healing-complete-badge nw" data-testid="healing-complete-badge">已达目标，无需恢复</span>
                )}
              </div>
              <p className="healing-hero-sub">仅估 1 个已驻留且不再受伤的对象，时间均为游戏时间。</p>
            </div>

            <dl className="healing-metrics" data-testid="healing-metrics">
              <div>
                <dt>恢复区间</dt>
                <dd className="num nw">
                  {config.currentHp} 至 {config.targetHp} HP
                  {result.maxHp !== null && <span className="healing-metric-sub num nw">上限 {formatHealingNumber(result.maxHp)} HP</span>}
                </dd>
              </div>
              <div>
                <dt>还需恢复</dt>
                <dd className="num nw" data-testid="healing-deficit">
                  {deficit !== null ? `${formatHealingNumber(deficit, 4)} HP` : '待核实'}
                </dd>
              </div>
              <div>
                <dt>建筑治疗速率</dt>
                <dd className="num nw" data-testid="healing-rate">
                  {result.hpPerMinute === null ? '待核实' : `${formatHealingNumber(result.hpPerMinute)} HP / 分钟`}
                </dd>
              </div>
            </dl>

            <details className="healing-calc-details ds-disclosure" data-testid="healing-calc-details">
              <summary className="healing-calc-summary">
                <span className="ds-row-sm">
                  <Icon name="calculator" />
                  <span>计算方式</span>
                </span>
                <Icon name="chevron-down" className="ic healing-calc-chevron ds-disclosure-chevron" />
              </summary>
              <div className="healing-calc-body ds-text2-sm">
                <p>
                  还需恢复 ={' '}
                  <span className="num nw">
                    {config.targetHp} − {config.currentHp} = {deficit !== null ? formatHealingExact(deficit) : '待核实'} HP
                  </span>
                  （当前上限 <span className="num nw">{result.maxHp !== null ? `${formatHealingNumber(result.maxHp)} HP` : '待核实'}</span>）。
                </p>
                {result.status === 'complete' ? (
                  <p>当前生命已达到或超过目标生命且未超过上限，因此恢复用时为 <span className="num nw">0 游戏秒</span>。</p>
                ) : (
                  <p>
                    游戏秒 = 缺口 × <span className="num">60</span> ÷ 每分钟速率 ={' '}
                    <span className="num nw">
                      {deficit !== null ? formatHealingExact(deficit) : '?'} × 60 ÷{' '}
                      {result.hpPerMinute !== null ? formatHealingExact(result.hpPerMinute) : '?'} ={' '}
                      {result.seconds !== null ? formatHealingExact(result.seconds) : '?'} 游戏秒
                    </span>
                    {isTinyPositive && '（按显示精度会舍入为零，界面标为「不足 0.01 游戏秒」）'}。
                  </p>
                )}
                <p>只估算建筑对单个已驻留对象的静态治疗，不加自身再生、僧侣、范围治疗及行军。</p>
              </div>
            </details>
          </>
        ) : (
          <div
            className={`healing-paused-box ${locked || isInvalidInPage ? 'is-error' : 'is-warn'}`}
            role={locked || isInvalidInPage ? 'alert' : undefined}
            data-testid="healing-paused"
          >
            <div className="healing-paused-head ds-row">
              <Icon name="triangle-alert" />
              <strong>{locked ? '输入无效，已暂停估算' : healingPausedHeadline(result.status, config.entry, hasCandidates)}</strong>
            </div>
            {(locked || isInvalidInPage) && errors.length > 0 ? (
              <ul className="healing-error-list">
                {errors.map((err) => <li key={err}>{renderNumText(err)}</li>)}
              </ul>
            ) : (
              <p className="healing-paused-reason">{result.reason}</p>
            )}
            <p className="healing-paused-sub">
              {locked
                ? '原链接参数无效，已暂停计算。点击「重置回血条件」恢复默认状态。'
                : isInvalidInPage
                  ? '主结果与草药对照已暂停。修正后再分享。'
                  : '主结果与草药对照已暂停。该状态不能用 0 游戏秒表示。'}
            </p>
            {locked ? (
              <button type="button" className="healing-action-btn is-primary" onClick={onReset}>
                <Icon name="rotate-ccw" />
                <span>重置回血条件</span>
              </button>
            ) : isInvalidInPage && onFixTargetHp && result.fieldErrors.targetHp ? (
              <button type="button" className="healing-action-btn" onClick={onFixTargetHp}>
                修正目标 HP
              </button>
            ) : null}
          </div>
        )}
      </section>

      <HealingHerbalCompare
        result={result}
        config={config}
        hasCandidates={hasCandidates}
        locked={locked}
        isHerbalActive={isHerbalActive}
      />
    </div>
  );
}

function HealingHerbalCompare({
  result,
  config,
  hasCandidates,
  locked,
  isHerbalActive,
}: {
  readonly result: HealingResult;
  readonly config: HealingConfig;
  readonly hasCandidates: boolean;
  readonly locked: boolean;
  readonly isHerbalActive: boolean;
}) {
  const paused =
    locked ||
    !hasCandidates ||
    result.status === 'invalid' ||
    result.status === 'zero-rate' ||
    result.status === 'ineligible' ||
    result.status === 'unverified';
  const { beforeHerbal: before, afterHerbal: after } = result;
  const currentSide = isHerbalActive ? after : before;
  const beforeValid = before.status === 'valid' || before.status === 'complete';
  const afterValid = after.status === 'valid' || after.status === 'complete';
  const maxSeconds = Math.max(beforeValid && before.seconds ? before.seconds : 0, afterValid && after.seconds ? after.seconds : 0);
  const multiplier =
    !paused && beforeValid && afterValid && before.hpPerSecond && after.hpPerSecond
      ? after.hpPerSecond / before.hpPerSecond
      : null;

  const rows = [
    { key: 'before', label: '未研究草药', value: before, active: !isHerbalActive, testId: 'healing-before' },
    { key: 'after', label: '草药生效后', value: after, active: isHerbalActive, testId: 'healing-after' },
  ] as const;

  return (
    <section className="healing-card healing-compare-card ds-card-lg" aria-labelledby="healing-herbal-title" data-testid="healing-comparison">
      <div className="healing-compare-head">
        <h3 id="healing-herbal-title">草药前后对照</h3>
        <p className="healing-note">锁定同一对象与绝对区间（<span className="num nw">{config.currentHp} 至 {config.targetHp} HP</span>），仅对比草药生效前后。</p>
      </div>

      {paused ? (
        <p className="healing-compare-paused" data-testid="healing-compare-paused">
          主结果与草药对照已暂停。{locked ? '请先重置回血条件。' : result.status === 'invalid' ? '修正后再分享。' : healingPausedHeadline(result.status, config.entry, hasCandidates)}
        </p>
      ) : (
        <>
          <div className="ds-stack-sm">
            {rows.map(({ key, label, value, active, testId }) => {
              const sideComputable = value.status === 'valid' || value.status === 'complete';
              const delta = !active && sideComputable ? healingTimeDelta(value, currentSide) : null;
              const barWidth = sideComputable ? healingBarPercent(value.seconds, maxSeconds) : 0;
              return (
                <article
                  key={key}
                  className={`healing-compare-row ds-surface${active ? ' is-active' : ''}`}
                  data-testid={testId}
                  data-status={value.status}
                  aria-current={active ? 'true' : undefined}
                >
                  <div className="healing-compare-row-top">
                    <span className="healing-compare-name ds-inline-sm">
                      <strong>{label}</strong>
                      {active && <span className="healing-current-tag nw">当前</span>}
                    </span>
                    {sideComputable ? (
                      <span className="healing-compare-val">
                        <strong className="num nw">{formatHealingSeconds(value.seconds, value.status)}</strong>
                        {value.hpPerMinute !== null && (
                          <span className="ds-muted-xs num nw">{formatHealingNumber(value.hpPerMinute)} HP / 分钟</span>
                        )}
                      </span>
                    ) : (
                      <span className="ds-muted-xs nw">不可比较</span>
                    )}
                  </div>
                  {sideComputable ? (
                    <div className="healing-compare-meta">
                      <span className="healing-bar-track" aria-hidden="true">
                        {barWidth > 0 && (
                          <span className={`healing-bar-fill${active ? ' is-current' : ''}`} style={{ width: `${barWidth}%` }} />
                        )}
                      </span>
                      {delta && <span className={`healing-delta is-${delta.kind} num nw`}>{delta.text}</span>}
                    </div>
                  ) : (
                    <p className="healing-compare-reason ds-muted-xs">{value.reason}</p>
                  )}
                </article>
              );
            })}
          </div>
          {multiplier !== null && (
            <p className="healing-multiplier ds-text2-sm" data-testid="healing-multiplier">
              草药生效后速率为原来的 <strong className="num nw">{formatHealingNumber(multiplier)} 倍</strong>，增加{' '}
              <strong className="num nw">{formatHealingNumber((multiplier - 1) * 100)}%</strong>。
            </p>
          )}
        </>
      )}
    </section>
  );
}
