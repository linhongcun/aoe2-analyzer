/** 驻军回血主结果卡与「草药前后对照」组件（极小正时长、单侧不适用、织布机整体校验与严禁误导文案）。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../data';
import { AGE_ZH } from '../../domain/ratings';
import type { HealingConfig, HealingResult } from '../../domain/garrisonHealing';
import type { Building, Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { renderNumText } from '../../shared/ui/ToolShell';
import { ENTRY_LABEL } from './HealingConfigPanel';
import {
  formatHealingExact,
  formatHealingNumber,
  formatHealingSeconds,
  healingBarPercent,
  healingPausedHeadline,
  healingTimeDelta,
} from './healingDisplay';

const PILL_TEXT: Record<string, string> = {
  valid: '静态驻军治疗 · 可计算',
  complete: '已达目标，无需恢复',
  'zero-rate': '零治疗速率 · 已暂停',
  ineligible: '无治疗资格 · 已暂停',
  unverified: '资格待核实 · 已暂停',
  invalid: '输入无效 · 已暂停',
};

interface HealingResultPanelProps {
  config: HealingConfig;
  result: HealingResult;
  building: Building | undefined;
  unit: Unit | undefined;
  unitName: string;
  hasCandidates: boolean;
  locked: boolean;
  errors: readonly string[];
  hasHerbalAvailable: boolean;
  isHerbalFree: boolean;
  isHerbalActive: boolean;
  sourceNote: string | null;
  actionsSlot: ReactNode;
}

export function HealingResultPanel({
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
  sourceNote,
  actionsSlot,
}: HealingResultPanelProps) {
  const displayStatus = locked ? 'invalid' : !hasCandidates ? 'ineligible' : result.status;
  const isComputable = !locked && hasCandidates && (result.status === 'valid' || result.status === 'complete');
  const isInvalidInPage = !locked && result.status === 'invalid';
  const civZh = civByEn(config.civ)?.zh ?? config.civ;
  const ageZh = AGE_ZH[config.age as 1 | 2 | 3 | 4] ?? `${config.age} 时代`;
  const buildingZh = building?.zh ?? `建筑 ${config.buildingId}`;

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
    <section
      className="healing-card healing-result ds-panel"
      aria-labelledby="healing-result-title"
      data-testid="healing-result"
      data-status={displayStatus}
    >
      <div className="healing-result-top">
        <div className="healing-identity">
          {hasCandidates && unit && <UnitIcon u={unit} />}
          <div className="healing-identity-copy">
            {sourceNote && (
              <p className="healing-source-note" data-testid="healing-source-note">
                {sourceNote}
              </p>
            )}
            <h2 id="healing-result-title" className="calc-dock-target" tabIndex={-1}>
              {buildingZh} · {hasCandidates ? unitName : '无可用驻留单位'}
            </h2>
          </div>
        </div>
        <span className={`ds-pill healing-status-pill is-${displayStatus}`}>{PILL_TEXT[displayStatus]}</span>
      </div>

      <div className="healing-cond-strip" data-testid="healing-conditions">
        <span className="healing-chip nw">{civZh}</span>
        <span className="healing-chip nw">{ageZh}</span>
        <span className="healing-chip nw">{ENTRY_LABEL[config.entry]}</span>
        <span className={isHerbalActive ? 'healing-chip is-accent nw' : 'healing-chip nw'}>{herbalBadge}</span>
      </div>

      {isComputable ? (
        <>
          <div className={result.status === 'complete' ? 'healing-hero-box is-complete' : 'healing-hero-box'}>
            <span className="healing-hero-label">预计恢复用时</span>
            <div className="healing-hero-value">
              <strong className="healing-hero-num num nw" data-testid="healing-seconds">
                {formatHealingSeconds(result.seconds, result.status)}
              </strong>
              {result.status === 'complete' && (
                <span className="healing-complete-badge nw" data-testid="healing-complete-badge">
                  已达目标，无需恢复
                </span>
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

          <details className="healing-calc-details" data-testid="healing-calc-details">
            <summary className="healing-calc-summary">
              <span className="ds-row-sm">
                <Icon name="calculator" />
                <span>计算方式</span>
              </span>
              <Icon name="chevron-down" className="ic healing-calc-chevron" />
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
                <p>
                  当前生命已达到或超过目标生命且未超过上限，因此恢复用时为 <span className="num nw">0 游戏秒</span>。
                </p>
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
          className={locked || isInvalidInPage ? 'healing-paused-box is-error' : 'healing-paused-box is-warn'}
          role={isInvalidInPage ? 'alert' : undefined}
          data-testid="healing-paused"
        >
          <div className="healing-paused-head ds-row">
            <Icon name="triangle-alert" />
            <strong>{locked ? '链接无效，配置已锁定' : healingPausedHeadline(result.status, config.entry, hasCandidates)}</strong>
          </div>
          {isInvalidInPage && errors.length > 0 ? (
            <ul className="healing-error-list">
              {errors.map((err) => (
                <li key={err}>{renderNumText(err)}</li>
              ))}
            </ul>
          ) : (
            !locked && <p className="healing-paused-reason">{result.reason}</p>
          )}
          <p className="healing-paused-sub">
            {locked
              ? '请点击「重置回血方案」恢复默认配置。'
              : isInvalidInPage
                ? '主结果与草药对照已暂停。地址仅保留上次有效值，修正后再分享。'
                : '主结果与草药对照已暂停。该状态不能用 0 游戏秒表示。'}
          </p>
        </div>
      )}

      {actionsSlot}
    </section>
  );
}

interface HealingHerbalCompareProps {
  result: HealingResult;
  config: HealingConfig;
  hasCandidates: boolean;
  locked: boolean;
  isHerbalActive: boolean;
}

export function HealingHerbalCompare({ result, config, hasCandidates, locked, isHerbalActive }: HealingHerbalCompareProps) {
  const paused = locked || !hasCandidates || result.status === 'invalid' || result.status === 'zero-rate' || result.status === 'ineligible' || result.status === 'unverified';
  const before = result.beforeHerbal;
  const after = result.afterHerbal;
  const currentSide = isHerbalActive ? after : before;

  const beforeValid = before.status === 'valid' || before.status === 'complete';
  const afterValid = after.status === 'valid' || after.status === 'complete';
  const maxSeconds = Math.max(beforeValid && before.seconds ? before.seconds : 0, afterValid && after.seconds ? after.seconds : 0);

  const bothRatePositive =
    !paused &&
    beforeValid &&
    afterValid &&
    before.hpPerSecond !== null &&
    before.hpPerSecond > 0 &&
    after.hpPerSecond !== null &&
    after.hpPerSecond > 0;
  const multiplier = bothRatePositive ? after.hpPerSecond! / before.hpPerSecond! : null;

  const rows = [
    { key: 'before', label: '未研究草药', value: before, active: !isHerbalActive, testId: 'healing-before' },
    { key: 'after', label: '草药生效后', value: after, active: isHerbalActive, testId: 'healing-after' },
  ] as const;

  return (
    <section className="healing-card healing-compare-card ds-panel" aria-labelledby="healing-herbal-title" data-testid="healing-comparison">
      <div className="healing-compare-head">
        <h3 id="healing-herbal-title">草药前后对照</h3>
        <p className="healing-note">锁定同一对象与绝对区间（{config.currentHp} 至 {config.targetHp} HP），仅对比草药生效前后；实际切换请勾选「相关科技」中的草药。</p>
      </div>

      {paused ? (
        <p className="healing-compare-paused" data-testid="healing-compare-paused">
          主结果与草药对照已暂停。{locked ? '请先重置损坏链接。' : !hasCandidates ? '当前建筑没有可用驻留单位，请更换建筑。' : result.status === 'invalid' ? '请修正超限或无效的生命值后比较。' : healingPausedHeadline(result.status, config.entry, hasCandidates)}
        </p>
      ) : (
        <>
          <div className="healing-compare-rows">
            {rows.map(({ key, label, value, active, testId }) => {
              const sideComputable = value.status === 'valid' || value.status === 'complete';
              const delta = !active && sideComputable ? healingTimeDelta(value, currentSide) : null;
              const barWidth = sideComputable ? healingBarPercent(value.seconds, maxSeconds) : 0;

              return (
                <article
                  key={key}
                  className={active ? 'healing-compare-row is-active' : 'healing-compare-row'}
                  data-testid={testId}
                  data-status={value.status}
                  aria-current={active ? 'true' : undefined}
                >
                  <div className="healing-compare-row-top">
                    <span className="healing-compare-name">
                      <strong>{label}</strong>
                      {active && <span className="healing-current-tag nw">当前</span>}
                    </span>
                    {sideComputable ? (
                      <span className="healing-compare-val">
                        <strong className="num nw">{formatHealingSeconds(value.seconds, value.status)}</strong>
                        {value.hpPerMinute !== null && (
                          <span className="healing-compare-rate num nw">{formatHealingNumber(value.hpPerMinute)} HP / 分钟</span>
                        )}
                      </span>
                    ) : (
                      <span className="healing-compare-na nw">不可比较</span>
                    )}
                  </div>

                  {sideComputable ? (
                    <div className="healing-compare-meta">
                      <span className="healing-bar-track" aria-hidden="true">
                        {barWidth > 0 && <span className={active ? 'healing-bar-fill is-current' : 'healing-bar-fill'} style={{ width: `${barWidth}%` }} />}
                      </span>
                      {delta && <span className={`healing-delta is-${delta.kind} num nw`}>{delta.text}</span>}
                    </div>
                  ) : (
                    <p className="healing-compare-reason">{value.reason}</p>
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
