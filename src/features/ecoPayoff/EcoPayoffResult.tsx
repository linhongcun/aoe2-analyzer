import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import type { EcoPayoffConfig, EcoPayoffResult as EcoPayoffResultData } from '../../domain/ecoPayoff';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
import { formatClock } from '../../domain/formatTime';
import { fmtClock } from '../../domain/realCost';
import type { Tech } from '../../domain/types';
import { AgeImg, CivIcon, RK, StatIcon, TechIcon } from '../../shared/ui/art';
import { Icon, type IconName } from '../../shared/ui/Icon';
import { renderNumText } from '../../shared/ui/ToolShell';
import {
  analyzePayoffWindow,
  fmtCompact,
  fmtExactSeconds,
  fmtFixed2,
  formatEcoParseError,
  hasPositiveResourceGain,
  hasSingleRateChange,
  partitionPayoffResources,
} from './ecoPayoffFormat';
import { EcoBlockedNotice, EcoFarmReseedCard, EcoPrecisionNotice, EcoTcOccupancyCard } from './EcoPayoffSpecialCards';

const PCT_RE = /([+\-\u2212]?\d+(?:\.\d+)?%)/g;
const NUM_UNIT_RE = /([+\-\u2212]?\d+(?:\.\d+)?(?:\s*(?:秒|分钟|村民秒|格|人))?)/g;
const TONE_ICON: Record<'good' | 'warn' | 'bad' | 'neutral', IconName> = {
  good: 'check',
  warn: 'triangle-alert',
  bad: 'circle-alert',
  neutral: 'info',
};
const TONE_CLASS = { good: 'ds-tone-good', warn: 'ds-tone-warn', bad: 'ds-tone-bad', neutral: 'ds-tone-muted' } as const;

export interface EcoPayoffResultProps {
  config: EcoPayoffConfig;
  result: EcoPayoffResultData;
  parseErrors: string[];
  errors: string[];
  missingPrereqs: Tech[];
  hasInvalidKnown: boolean;
  hasNoTargets: boolean;
  firstFieldErrorId: string | null;
  idleRatesOpen: boolean;
  onToggleIdleRates: () => void;
  returnLabel: string;
  onReturnToInput: () => void;
  onReset: () => void;
  onApplyMissingPrereqs: (techIds: number[]) => void;
  onViewInvalidKnown: () => void;
  onClearInvalidKnown: () => void;
  onFocusAge: () => void;
  onFocusField: (id: string) => void;
}

export function EcoPayoffResult({
  config,
  result,
  parseErrors,
  errors,
  missingPrereqs,
  hasInvalidKnown,
  hasNoTargets,
  firstFieldErrorId,
  idleRatesOpen,
  onToggleIdleRates,
  returnLabel,
  onReturnToInput,
  onReset,
  onApplyMissingPrereqs,
  onViewInvalidKnown,
  onClearInvalidKnown,
  onFocusAge,
  onFocusField,
}: EcoPayoffResultProps) {
  const locked = parseErrors.length > 0;
  const hasErrors = errors.length > 0;
  const targetUnavailable = !locked && result.errors.some((e) => e.includes('当前文明或时代不可用') && !e.startsWith('已有科技'));
  const analysis = analyzePayoffWindow(result, config.minutes);
  const civ = civByEn(config.civ);
  const { visible: visibleResources, idle: idleResources } = partitionPayoffResources(result.resources);
  const idleNames = idleResources.map((r) => RES_ZH[r.key]).join('、');
  const isFarm = result.targetCategory === 'farm';
  const isWheel = result.targetCategory === 'wheel';
  const isBlocked = result.state === 'ready' && result.precision === 'blocked';
  const isEstimated = result.state === 'ready' && result.precision === 'estimated';
  const hasUnreliableResources = result.resources.some((r) => !r.reliable);

  const primaryNetLabel = isFarm ? '稳态净折合' : '净折合';
  const clockLabel = isFarm ? '稳态平衡' : isWheel ? '直接资源平衡' : '长期平衡';
  const prereqBtnLabel =
    missingPrereqs.length === 1
      ? `去勾选${missingPrereqs[0]!.zh}`
      : `去勾选前置（${missingPrereqs.map((t) => t.zh).join('、')}）`;

  return (
    <div className={`eco-results${hasErrors ? ' is-sticky-error' : ''}`} id="eco-result">
      {hasErrors ? (
        <section className="eco-card eco-errors ds-card-lg" role="alert">
          <div className="eco-error-head">
            <Icon name="circle-alert" />
            <div>
              <h2 id="eco-result-title" className="calc-dock-target" tabIndex={-1} data-testid="eco-lead">
                {locked ? '方案链接有误' : '当前方案无法计算'}
              </h2>
              {locked && <p className="eco-error-sub">已暂停编辑和复制。重置后可重新配置。</p>}
            </div>
          </div>
          <ul className="eco-error-list">
            {(locked ? parseErrors.map(formatEcoParseError) : errors).map((err, index) => (
              <li key={`${err}-${index}`}>{renderNumText(err, NUM_UNIT_RE)}</li>
            ))}
          </ul>
          <div className="eco-error-actions ds-wrap">
            {locked ? (
              <button type="button" className="btn btn-primary ds-touch-y" onClick={onReset}>
                <Icon name="rotate-ccw" />
                重置为默认方案
              </button>
            ) : (
              <>
                {targetUnavailable && !hasNoTargets && (
                  <button type="button" className="btn btn-secondary ds-touch-y" onClick={() => onFocusField('eco-target')}>改选科技</button>
                )}
                {missingPrereqs.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary ds-touch-y"
                    data-testid="eco-apply-prereqs"
                    onClick={() => onApplyMissingPrereqs(missingPrereqs.map((t) => t.id))}
                  >
                    {prereqBtnLabel}
                  </button>
                )}
                {hasInvalidKnown && (
                  <>
                    <button type="button" className="btn btn-secondary ds-touch-y" onClick={onViewInvalidKnown}>查看失效科技</button>
                    <button type="button" id="eco-clear-invalid-known-error" className="btn btn-secondary ds-touch-y" onClick={onClearInvalidKnown}>清除不可用的已有科技</button>
                  </>
                )}
                {hasNoTargets && <button type="button" className="btn btn-secondary ds-touch-y" onClick={onFocusAge}>改选时代</button>}
                {firstFieldErrorId && (
                  <button type="button" className="btn btn-secondary ds-touch-y" onClick={() => onFocusField(firstFieldErrorId)}>修正输入</button>
                )}
              </>
            )}
          </div>
        </section>
      ) : (
        <>
          <section className={`ds-card-lg eco-card eco-result-card is-tone-${analysis.tone}`}>
            <div className="eco-identity ds-row-wrap-between">
              <div className="eco-identity-main ds-row ds-min-0">
                {result.target && <TechIcon t={result.target} eager fetchPriority="high" />}
                {civ && <CivIcon c={civ} alt="" eager />}
                <AgeImg age={config.age} className="eco-age-icon" />
                <div className="ds-min-0">
                  <p className="eco-identity-meta ds-muted-xs">
                    {civ?.zh ?? config.civ} · {AGE_ZH[config.age] ?? ''}
                  </p>
                  <h2 id="eco-result-title" className="calc-dock-target" tabIndex={-1} data-testid="eco-lead">
                    {result.target?.zh ?? '经济科技'}
                  </h2>
                </div>
              </div>
              <span className={`ds-pill eco-status-pill ${TONE_CLASS[analysis.tone]}`} data-testid="eco-verdict">
                <Icon name={TONE_ICON[analysis.tone]} />
                <span>{analysis.statusLabel}</span>
              </span>
            </div>

            {result.state === 'ready' && !isBlocked ? (
              <div className="ds-grid">
                <div className="eco-kpi-hero">
                  <div className="eco-kpi-primary ds-kpi ds-kpi-primary">
                    <span className="eco-kpi-label">
                      <span className="num nw">{config.minutes.trim()} 分钟</span>内{primaryNetLabel}
                    </span>
                    <strong className="eco-kpi-value" data-testid="eco-net">
                      {renderNumText(analysis.netText, NUM_UNIT_RE)}
                    </strong>
                  </div>
                  <div className="eco-kpi-clock ds-kpi" data-testid="eco-balance">
                    <span className="eco-kpi-label">
                      <Icon name="clock" />
                      <span>{clockLabel}</span>
                    </span>
                    <strong className="eco-clock-value">
                      {result.balance !== null ? (
                        <>从现在起约 <span className="num nw">{fmtClock(result.balance)}</span> 平衡</>
                      ) : (
                        '无有限平衡时间'
                      )}
                    </strong>
                  </div>
                </div>

                {(() => {
                  const hasInlineFarmLifespan = Boolean(result.farmReseed && !result.farmReseed.zeroFarmers);
                  const farmLifespan = hasInlineFarmLifespan
                    ? formatClock(result.farmReseed!.singleFarmLifespanSec, { hours: true, rounding: 'nearest' })
                    : null;
                  const extraOmissions = hasInlineFarmLifespan
                    ? result.omissions.filter((o) => o.key !== 'approx:farm-reseed')
                    : result.omissions;
                  const inlineOnlyFarmApprox = hasInlineFarmLifespan && isEstimated && extraOmissions.length === 0;
                  return (
                    <>
                      {hasInlineFarmLifespan && farmLifespan && (
                        <div className={inlineOnlyFarmApprox ? 'eco-precision-box' : 'eco-callout eco-callout-info'} data-testid="eco-farm-lifespan">
                          {inlineOnlyFarmApprox && (
                            <div className="eco-precision-head">
                              <span className="ds-pill ds-tone-warn eco-est-badge" data-testid="eco-precision-badge">
                                <Icon name="triangle-alert" />
                                <span>估算</span>
                              </span>
                              <span className="ds-muted-xs">稳态补种近似</span>
                            </div>
                          )}
                          <p className="eco-special-note">
                            净折合与平衡时间按新田稳态估算，回本可能偏早。旧田不增储量，单块满田约{' '}
                            <strong className="num nw">{farmLifespan}</strong> 耗尽，换新田后才开始省木。若先研后铺，首批新田到{' '}
                            <strong className="num nw">{farmLifespan}</strong> 时可省一次补种木耗。
                          </p>
                        </div>
                      )}
                      {isEstimated && extraOmissions.length > 0 && <EcoPrecisionNotice omissions={extraOmissions} />}
                    </>
                  );
                })()}

                <div className="eco-kpi-pair ds-grid-2">
                  {[
                    ['期内额外劳动量', 'eco-window-labour', result.windowLabourGain],
                    ['研究投入', 'eco-investment', result.investment],
                  ].map(([label, testId, val]) => (
                    <div className="eco-metric-tile ds-inset" key={testId as string}>
                      <span className="ds-muted-xs">{label as string}</span>
                      <strong className="num nw" data-testid={testId as string}>{fmtFixed2(val as number)} 村民秒</strong>
                    </div>
                  ))}
                </div>

                {analysis.researchIncomplete && (
                  <p className="eco-callout eco-callout-warn" data-testid="eco-window-short">
                    观察期结束时仍在研究，累计增量为零。研究需要 <span className="num nw">{fmtCompact(result.time)} 秒</span>，本次只观察{' '}
                    <span className="num nw">{fmtExactSeconds(analysis.windowSeconds)} 秒</span>。
                  </p>
                )}
                {analysis.sameClockNote && (
                  <p className="eco-callout eco-callout-info" data-testid="eco-same-clock-note">
                    {renderNumText(analysis.sameClockNote, NUM_UNIT_RE)}
                  </p>
                )}
                {analysis.zeroWorkers && <p className="eco-callout eco-callout-neutral">四项采集人数均为零。</p>}
                {analysis.noExtraGain && <p className="eco-callout eco-callout-neutral">当前分配下，研究后没有额外收入。</p>}
              </div>
            ) : result.state === 'already' || result.state === 'free' ? (
              <div className="ds-grid">
                <p className="eco-state-headline" data-testid="eco-balance">基准已拥有，无新增费用和增益。</p>
                <p className="note" data-testid="eco-already">
                  {result.state === 'free' ? '当前文明在对应时代自动免费获得该科技。' : '已在「已研究科技」中勾选该科技。'}
                </p>
              </div>
            ) : (
              <EcoBlockedNotice reasons={result.blockingReasons} />
            )}

            <p className="eco-disclaimer ds-muted-xs">只比较采集工时，平衡不代表资源已到账。</p>

            {result.state === 'ready' && result.extraNotes.length > 0 && (
              <aside className="eco-extra-note ds-alert" data-testid="eco-extra-note" role="note">
                <Icon name="info" />
                <p>
                  <strong>额外未计入收益：</strong>
                  {renderNumText(result.extraNotes.join(' '), PCT_RE)}
                </p>
              </aside>
            )}

            <div>
              <div className="eco-section-bar">
                <h3>完成后多采多少</h3>
                <span className="eco-uncosted-tag ds-muted-xs">累计未扣研究费用</span>
              </div>
              {visibleResources.length > 0 ? (
                <div className="ds-grid-sm" data-testid="eco-gain-rows">
                  {visibleResources.map((r) => (
                    <div className="eco-gain-row ds-inset ds-row-wrap-between" key={r.key} data-testid={'eco-summary-' + r.key}>
                      <div className="eco-gain-res ds-inline">
                        <StatIcon k={RK[r.key] ?? ''} t="" />
                        <span>{RES_ZH[r.key]}</span>
                        <span className="eco-gain-workers ds-muted-xs num nw">{r.workers} 人</span>
                      </div>
                      <div className="eco-gain-nums">
                        <div>
                          <span className="ds-muted-xs">每分钟</span>
                          <strong className="num nw">{fmtFixed2(r.gainPerMinute)}</strong>
                        </div>
                        <div>
                          <span className="ds-muted-xs">期内累计</span>
                          <strong className="num nw">{fmtFixed2(r.gain)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="eco-empty-note ds-muted-sm" data-testid="eco-summary-empty">
                  {isBlocked && hasUnreliableResources ? '没有可核实的采集增量。' : '分配村民后，可查看每分钟和期内增量。'}
                </p>
              )}
            </div>

            <div className="eco-card-foot">
              <button type="button" className="btn btn-secondary eco-return-btn ds-touch-y" data-testid="eco-return-btn" onClick={onReturnToInput}>
                <Icon name="arrow-up" />
                {returnLabel}
              </button>
            </div>
          </section>

          {result.tcOccupancy && <EcoTcOccupancyCard tc={result.tcOccupancy} />}
          {result.farmReseed && <EcoFarmReseedCard farm={result.farmReseed} />}

          <section className="eco-card ds-card-lg">
            <div className="eco-section-bar">
              <h2>研究费用</h2>
              <span className="ds-text2-sm">
                研究用时 <strong className="num nw" data-testid="eco-research-time">{fmtCompact(result.time)} 秒</strong>
              </span>
            </div>
            <div className="eco-costs">
              {result.resources.map((r) => (
                <div className="eco-cost-chip ds-inset" key={r.key}>
                  <span className="eco-cost-name ds-inline ds-muted-xs">
                    <StatIcon k={RK[r.key] ?? ''} t="" />
                    {RES_ZH[r.key]}
                  </span>
                  <strong className="num nw" data-testid={'eco-cost-' + r.key}>{fmtCompact(r.cost)}</strong>
                </div>
              ))}
            </div>
            {result.tcOccupancy && (
              <p className="eco-cost-equiv ds-inset" data-testid="eco-cost-equiv-food">
                <span>等效村民食费（不并入研究费）</span>
                <strong className="num nw">
                  {fmtCompact(result.tcOccupancy.equivalentVillagerFood)} 食物
                </strong>
                <span className="ds-muted-xs">
                  （<span className="num nw">{fmtFixed2(result.tcOccupancy.forgoneVillagers)} 名</span> ×{' '}
                  <span className="num nw">{fmtCompact(result.tcOccupancy.villagerFoodCost)} 食物</span>）
                </span>
              </p>
            )}
            {result.costNotes.length > 0 && <p className="note eco-cost-notes">科研修正：{result.costNotes.join('；')}</p>}
            <p className="note">研究期间村民照常采集，完成后开始累计额外收入。</p>
          </section>

          <section className="eco-card ds-card-lg" data-testid="eco-detail-section">
            <div className="eco-section-bar">
              <h2>逐资源收入与增量</h2>
              <span className="eco-uncosted-tag ds-muted-xs">累计未扣研究费用</span>
            </div>
            {visibleResources.length > 0 ? (
              <div className={`eco-resource-grid ds-grid-2${visibleResources.length % 2 === 1 ? ' is-odd' : ''}`} data-testid="eco-resource-grid">
                {visibleResources.map((r) => (
                  <article className="eco-resource ds-inset ds-min-0" key={r.key} data-testid={'eco-resource-' + r.key}>
                    <h3>
                      <StatIcon k={RK[r.key] ?? ''} t="" />
                      <span>{RES_ZH[r.key]}</span>
                      <span className="eco-resource-workers ds-muted-xs num nw">{r.workers} 人</span>
                    </h3>
                    <dl>
                      {[
                        ['单人研究前', `${fmtFixed2(r.beforeRate * 60)} / 分钟`],
                        ['单人完成后', `${fmtFixed2(r.afterRate * 60)} / 分钟`],
                        ['总收入 · 研究前', `${fmtFixed2(r.beforeIncome)} / 分钟`],
                        ['总收入 · 完成后', `${fmtFixed2(r.afterIncome)} / 分钟`],
                        ['每分钟增量', fmtFixed2(r.gainPerMinute)],
                      ].map(([dt, dd]) => (
                        <div key={dt}>
                          <dt>{dt}</dt>
                          <dd className="num nw">{dd}</dd>
                        </div>
                      ))}
                      <div className={`eco-resource-total${hasPositiveResourceGain(r) ? ' is-emph' : ''}`}>
                        <dt>期内累计</dt>
                        <dd className="num nw" data-testid={'eco-gain-' + r.key}>{fmtFixed2(r.gain)}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            ) : (
              <p className="eco-empty-note ds-muted-sm" data-testid="eco-detail-empty">
                {isBlocked && hasUnreliableResources ? '没有可核实的采集增量。' : '四项资源均未分配村民，暂无总收入与增量。'}
              </p>
            )}
            {idleResources.length > 0 && (
              <div className="eco-idle-rates ds-surface" data-testid="eco-idle-rates">
                <button
                  type="button"
                  className="eco-idle-toggle"
                  aria-expanded={idleRatesOpen}
                  aria-controls="eco-rate-list"
                  data-testid="eco-idle-toggle"
                  onClick={onToggleIdleRates}
                >
                  <span className="eco-idle-toggle-text">
                    <span className="eco-idle-action">{idleRatesOpen ? '收起单人采集率' : '查看单人采集率'}</span>
                    <span className="eco-idle-summary ds-muted-xs">
                      无人采集（<span className="num nw">{idleResources.length} 项</span>）{idleNames}
                    </span>
                  </span>
                  <Icon name="chevron-down" />
                </button>
                <div id="eco-rate-list" className="eco-rate-panel" hidden={!idleRatesOpen}>
                  <table className="eco-rate-table" aria-label="无人采集资源的单人采集率">
                    <thead>
                      <tr>
                        <th scope="col">资源</th>
                        <th scope="col">研究前<span className="nw"> / 分钟</span></th>
                        <th scope="col">完成后<span className="nw"> / 分钟</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {idleResources.map((r) => {
                        const changed = hasSingleRateChange(r);
                        return (
                          <tr key={r.key} data-rate-changed={changed ? 'true' : undefined}>
                            <th scope="row">
                              <span className="eco-rate-res ds-inline ds-min-0">
                                <StatIcon k={RK[r.key] ?? ''} t="" />
                                <span>{RES_ZH[r.key]}</span>
                                <span className="ds-muted-xs num nw">{r.workers} 人</span>
                              </span>
                            </th>
                            <td className="num nw">{fmtFixed2(r.beforeRate * 60)}</td>
                            <td className={`num nw${changed ? ' is-changed' : ''}`}>
                              {changed ? (
                                <span className="eco-rate-changed">
                                  <Icon name="arrow-right" />
                                  <span className="sr-only">速率有变化，</span>
                                  <span>{fmtFixed2(r.afterRate * 60)}</span>
                                </span>
                              ) : (
                                fmtFixed2(r.afterRate * 60)
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <p className="note eco-detail-note">各资源分别核对，不直接相加。</p>
          </section>
        </>
      )}

      <p className="note eco-source ds-muted-xs">
        数据：DE Update {__DATA_SOURCES__.patch.build}，固定游戏 .dat 导出。
        <Link to="/about-data">查看数据来源</Link>
      </p>
    </div>
  );
}
