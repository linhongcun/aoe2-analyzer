import { useEffect, useRef, useState } from 'react';
import { civByEn } from '../../data';
import type { RelicIncomeConfig, RelicIncomeData, RelicIncomeResult, RelicResource } from '../../domain/relicIncome';
import { RK, StatIcon } from '../../shared/ui/art';
import type { RelicIncomeStatus } from '../../shared/hooks/useRelicIncomeData';
import { relicAtheismSummary, relicCountNumber, relicMinutesNumber, relicResultDisplay, relicResultErrorText, relicTargetNumber, relicTimelineRows } from './relicIncomeView';

const resourceNames: Record<RelicResource, string> = { Gold: '黄金', Food: '食物', Wood: '木材', Stone: '石料' };
const resourceUnits: Record<RelicResource, string> = { Gold: '金', Food: '食物', Wood: '木材', Stone: '石料' };

export const relicNum = (value: number) =>
  value.toLocaleString(
    'zh-CN',
    Math.abs(value) >= 1e7 || (value !== 0 && Math.abs(value) < 0.01) ? { notation: 'scientific', maximumFractionDigits: 4 } : { maximumFractionDigits: 2 },
  );

function ResourceCard({ result, resource }: { result: RelicIncomeResult; resource: 'Gold' | 'Food' }) {
  const value = result.resources[resource];
  return (
    <section className={`relic-resource is-${resource.toLowerCase()}`} aria-label={`${resourceNames[resource]}收入`}>
      <h3>
        <StatIcon k={RK[resource] ?? ''} t={resourceNames[resource]} />
        {resourceNames[resource]}
      </h3>
      <p className="relic-rate">
        <span className="relic-big num nw" data-testid={`relic-rate-${resource}`}>
          {value.perMinute === null ? '未核实，暂停' : `${relicNum(value.perMinute)} ${resourceUnits[resource]}／游戏分钟`}
        </span>
      </p>
      <p className="relic-total">
        累计{' '}
        <span className="num nw" data-testid={`relic-total-${resource}`}>
          {value.total === null ? '未核实，暂停' : `${relicNum(value.total)} ${resourceUnits[resource]}`}
        </span>
      </p>
    </section>
  );
}

function useStickyWhenFits<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setFits(window.innerWidth > 900 && element.getBoundingClientRect().height + 104 <= window.innerHeight);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return [ref, fits] as const;
}

export function RelicResult({
  config,
  data: relicData,
  loadStatus,
  result,
  errors,
  onBackToEdit,
  onConfirmAtheism,
  onRetry,
  onFixInput,
}: {
  config: RelicIncomeConfig;
  data: RelicIncomeData | null;
  loadStatus: RelicIncomeStatus;
  result: RelicIncomeResult | null;
  errors: readonly string[];
  onBackToEdit: () => void;
  onConfirmAtheism: () => void;
  onRetry: () => void;
  onFixInput: () => void;
}) {
  const paused = result?.status === 'paused';
  const title = !errors.length && paused ? '黄金与食物已暂停' : '分资源收入';
  const statusText = errors.length ? '待确认' : paused ? '待确认' : '1v1 · 固定圣物';
  const busy = loadStatus === 'loading' || loadStatus === 'retrying';
  const minutes = relicMinutesNumber(config.minutes);
  const rows = result ? relicTimelineRows(result, minutes) : [];
  const target = result?.target ?? relicTargetNumber(config.target);
  const display = result ? relicResultDisplay(result) : null;
  const progress = result && display?.hasTarget && result.covered !== null ? Math.min(100, (result.covered / target) * 100) : 0;
  const count = relicCountNumber(config.count);
  const [resultRef, sticky] = useStickyWhenFits();

  return (
    <section
      ref={resultRef}
      className={`relic-card relic-result${sticky ? ' is-sticky' : ''}`}
      aria-labelledby="relic-result-title"
      data-testid="relic-result"
      data-status={errors.length ? 'invalid' : (result?.status ?? 'loading')}
      aria-busy={busy || undefined}
    >
      <div className="relic-result-head">
        <h2 id="relic-result-title" className="calc-dock-target" tabIndex={-1}>
          {title}
        </h2>
        <span className={`relic-status-pill is-${errors.length || paused ? 'paused' : 'valid'}`} data-testid="relic-status-pill">
          {statusText}
        </span>
      </div>
      <p className="relic-config-line">
        {civByEn(config.civ)?.zh ?? config.civ} · <span className="num nw">{config.count || '—'} 件</span> ·{' '}
        <span className="num nw">{config.minutes || '—'} 游戏分钟</span> · {relicAtheismSummary[config.atheism] ?? '待确认'}
      </p>

      {!relicData ? (
        <div className={`relic-load-state${loadStatus === 'error' ? ' is-error' : ''}`} data-relic-critical role={loadStatus === 'error' ? 'alert' : undefined}>
          {loadStatus === 'error' ? (
            <>
              <h3>固定圣物数据加载失败，已暂停计算。</h3>
              <p>已保留本局条件，重试后按最新输入计算。</p>
              <button className="btn" type="button" onClick={onRetry}>
                重试加载数据
              </button>
            </>
          ) : (
            <>
              <p role="status">{loadStatus === 'retrying' ? '正在重试加载数据…' : '正在加载固定圣物数据…'}</p>
              <p>已保留本局条件，待数据就绪后计算。</p>
            </>
          )}
        </div>
      ) : errors.length ? (
        <div className="relic-error" role="alert" data-relic-critical>
          <h3>输入有误，已暂停计算</h3>
          <p>{relicResultErrorText(errors)}</p>
          <button className="btn" type="button" onClick={onFixInput}>
            修正输入
          </button>
        </div>
      ) : result ? (
        paused ? (
          <>
            <div className="relic-pause" data-relic-critical>
              <h3>请确认对手无神论是否全程生效</h3>
              <p>黄金、食物、来源贡献、目标覆盖、缺口和时间对照均已暂停。</p>
              <p>
                已保留目标 <span className="num nw">{relicNum(target)} 金／游戏分钟</span>。
              </p>
              <button className="btn" type="button" onClick={onConfirmAtheism}>
                确认无神论状态
              </button>
            </div>
            <p className="relic-note">
              木材、石料收入均为 <span className="num nw">0</span>。食物不抵黄金，黄金达标不代表整条产线可以持续。
            </p>
            <button className="relic-back" type="button" onClick={onBackToEdit}>
              返回编辑
            </button>
          </>
        ) : display ? (
          <>
            <div className={`relic-resources${display.hasFood ? '' : ' is-single'}`}>
              <ResourceCard result={result} resource="Gold" />
              {display.hasFood && <ResourceCard result={result} resource="Food" />}
            </div>
            <div className={`relic-summary-block${display.hasFood && display.hasTarget ? ' is-full' : ''}`} data-relic-critical>
              {(!display.hasFood || !display.hasTarget) && (
                <p className="relic-compact-hint" data-testid="relic-compact-hint">
                  {!display.hasFood && !display.hasTarget ? (
                    <>
                      食物收入为 <span className="num nw">0</span> · 未设置黄金目标
                    </>
                  ) : !display.hasFood ? (
                    <>
                      食物收入为 <span className="num nw">0</span>
                    </>
                  ) : (
                    '未设置黄金目标'
                  )}
                </p>
              )}
              {display.hasTarget && (
                <section className="relic-target-block" aria-labelledby="relic-target-title">
                  <div className="relic-section-head">
                    <h3 id="relic-target-title">黄金供需</h3>
                    <span data-testid="relic-target-status">{display.targetStatusLabel}</span>
                  </div>
                  <dl className="relic-target">
                    {([
                      ['目标', 'relic-target-value', target],
                      ['已覆盖', 'relic-covered', result.covered ?? 0],
                      ['还缺', 'relic-gap', result.gap ?? 0],
                    ] as const).map(([label, testId, val]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd data-testid={testId}><span className="num nw">{relicNum(val)} 金</span></dd>
                      </div>
                    ))}
                  </dl>
                  <div
                    className="relic-progress"
                    role="progressbar"
                    aria-label="黄金目标覆盖比例"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress)}
                  >
                    <span style={{ width: `${progress}%` }} />
                  </div>
                </section>
              )}
              {count === 0 && <p className="relic-note">没有生效的圣物，本期无贡献。</p>}
              <p className="relic-note">
                木材、石料收入均为 <span className="num nw">0</span>。食物不抵黄金，黄金达标不代表整条产线可以持续。
              </p>
            </div>

            <section className="relic-timeline" aria-labelledby="relic-timeline-title">
              <h3 id="relic-timeline-title">累计收入</h3>
              <div className={`relic-timeline-grid${display.hasFood ? '' : ' is-two-col'}`} role="table" aria-label="累计收入时间对照">
                <div role="rowgroup">
                  <div role="row" className="relic-timeline-row is-head">
                    <span role="columnheader">游戏分钟</span>
                    <span role="columnheader">黄金</span>
                    {display.hasFood && <span role="columnheader">食物</span>}
                  </div>
                </div>
                <div role="rowgroup">
                  {rows.map((row) => (
                    <div role="row" key={row.time} className={`relic-timeline-row${row.end ? ' is-end' : ''}`}>
                      <span role="rowheader"><span className="num nw">{relicNum(row.time)}{row.end ? ' 终点' : ''}</span></span>
                      <span role="cell"><span className="num nw">{relicNum(row.gold)}</span></span>
                      {display.hasFood && <span role="cell"><span className="num nw">{relicNum(row.food)}</span></span>}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {result.warnings.length > 0 && (
              <ul className="relic-note relic-warning-list" data-testid="relic-warnings">
                {result.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}

            <details className="relic-details">
              <summary>来源贡献与计算顺序</summary>
              <p className="relic-note">依次计入通用规则、本方团队、大干道和对手无神论。仅显示时四舍五入，合计可能有尾差。</p>
              <ul className="relic-ledger">
                {result.sources
                  .filter((row) => row.resource === 'Gold' || row.resource === 'Food')
                  .map((row) => (
                    <li key={row.id} data-testid={`relic-source-${row.id}`}>
                      <strong>{row.label} · {resourceNames[row.resource]}</strong>
                      <p>{row.providers.join('、')}；{row.rule}</p>
                      <p>
                        {row.perMinute === null ? '受影响贡献暂停计算' : (
                          <>
                            <span className="num nw">每游戏分钟 {row.perMinute > 0 ? '+' : ''}{relicNum(row.perMinute)} {resourceUnits[row.resource]}</span>
                            <span className="relic-ledger-total num nw">累计 {row.total !== null && row.total > 0 ? '+' : ''}{row.total === null ? '暂停' : relicNum(row.total)} {resourceUnits[row.resource]}</span>
                          </>
                        )}
                      </p>
                    </li>
                  ))}
              </ul>
              <p className="relic-note">木材、石料收入均为 <span className="num nw">0</span>。</p>
            </details>
            <button className="relic-back" type="button" onClick={onBackToEdit}>返回编辑</button>
          </>
        ) : null
      ) : null}
    </section>
  );
}
