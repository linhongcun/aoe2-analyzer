import { Link } from 'react-router-dom';
import { civByEn } from '../../data';
import type { EcoPayoffConfig, EcoPayoffResult as EcoPayoffResultData } from '../../domain/ecoPayoff';
import { AGE_ZH, RES_ZH } from '../../domain/ratings';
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

const PCT_RE = /([+\-\u2212]?\d+(?:\.\d+)?%)/g;
const NUM_UNIT_RE = /([+\-\u2212]?\d+(?:\.\d+)?(?:\s*(?:秒|分钟|村民秒|格|人))?)/g;

const TONE_ICON: Record<'good' | 'warn' | 'bad' | 'neutral', IconName> = {
  good: 'check',
  warn: 'triangle-alert',
  bad: 'circle-alert',
  neutral: 'info',
};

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
  onFocusPrereq: (techId: number) => void;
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
  onFocusPrereq,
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
  const toneClass = analysis.tone === 'good' ? 'ds-tone-good' : analysis.tone === 'warn' ? 'ds-tone-warn' : analysis.tone === 'bad' ? 'ds-tone-bad' : 'ds-tone-muted';

  return (
    <div className={`eco-results${hasErrors ? ' is-sticky-error' : ''}`} id="eco-result">
      {hasErrors ? (
        <section className="eco-card eco-errors ds-panel" role="alert">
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
              <button type="button" className="btn btn-primary" onClick={onReset}>
                <Icon name="rotate-ccw" />
                重置为默认方案
              </button>
            ) : (
              <>
                {targetUnavailable && !hasNoTargets && (
                  <button type="button" className="btn" onClick={() => onFocusField('eco-target')}>
                    改选科技
                  </button>
                )}
                {missingPrereqs.map((tech) => (
                  <button
                    key={tech.id}
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onFocusPrereq(tech.id)}
                  >
                    去勾选{tech.zh}
                  </button>
                ))}
                {hasInvalidKnown && (
                  <>
                    <button type="button" className="btn" onClick={onViewInvalidKnown}>
                      查看失效科技
                    </button>
                    <button type="button" className="btn" onClick={onClearInvalidKnown}>
                      清除不可用的已有科技
                    </button>
                  </>
                )}
                {hasNoTargets && (
                  <button type="button" className="btn" onClick={onFocusAge}>
                    改选时代
                  </button>
                )}
                {firstFieldErrorId && (
                  <button type="button" className="btn" onClick={() => onFocusField(firstFieldErrorId)}>
                    修正输入
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      ) : (
        <>
          <section className={`ds-panel eco-card eco-result-card is-tone-${analysis.tone}`}>
            <div className="eco-identity">
              <div className="eco-identity-main">
                {result.target && <TechIcon t={result.target} />}
                {civ && <CivIcon c={civ} alt="" />}
                <AgeImg age={config.age} className="eco-age-icon" />
                <div className="eco-identity-text">
                  <p className="eco-identity-meta">
                    {civ?.zh ?? config.civ} · {AGE_ZH[config.age] ?? ''}
                  </p>
                  <h2 id="eco-result-title" className="calc-dock-target" tabIndex={-1} data-testid="eco-lead">
                    {result.target?.zh ?? '经济科技'}
                  </h2>
                </div>
              </div>
              <span className={`ds-pill eco-status-pill ${toneClass}`} data-testid="eco-verdict">
                <Icon name={TONE_ICON[analysis.tone]} />
                <span>{analysis.statusLabel}</span>
              </span>
            </div>

            {result.state === 'ready' && result.complete ? (
              <div className="eco-kpi-group">
                <div className="eco-kpi-hero">
                  <div className="eco-kpi-primary">
                    <span className="eco-kpi-label">
                      <span className="num nw">{config.minutes.trim()} 分钟</span>内净折合
                    </span>
                    <strong className="eco-kpi-value" data-testid="eco-net">
                      {renderNumText(analysis.netText, NUM_UNIT_RE)}
                    </strong>
                  </div>
                  <div className="eco-kpi-clock" data-testid="eco-balance">
                    <span className="eco-kpi-label">
                      <Icon name="clock" />
                      <span>长期平衡</span>
                    </span>
                    {result.balance !== null ? (
                      <strong className="eco-clock-value">
                        从现在起约 <span className="num nw">{fmtClock(result.balance)}</span> 平衡
                      </strong>
                    ) : (
                      <strong className="eco-clock-value">无有限平衡时间</strong>
                    )}
                  </div>
                </div>

                <div className="eco-kpi-pair">
                  <div className="eco-metric-tile ds-inset">
                    <span>期内额外劳动量</span>
                    <strong className="num nw" data-testid="eco-window-labour">
                      {fmtFixed2(result.windowLabourGain)} 村民秒
                    </strong>
                  </div>
                  <div className="eco-metric-tile ds-inset">
                    <span>研究投入</span>
                    <strong className="num nw" data-testid="eco-investment">
                      {fmtFixed2(result.investment)} 村民秒
                    </strong>
                  </div>
                </div>

                {analysis.researchIncomplete && (
                  <p className="eco-callout eco-callout-warn" data-testid="eco-window-short">
                    观察期结束时仍在研究，累计增量为零。研究需要{' '}
                    <span className="num nw">{fmtCompact(result.time)} 秒</span>，本次只观察{' '}
                    <span className="num nw">{fmtExactSeconds(analysis.windowSeconds)} 秒</span>。
                  </p>
                )}
                {analysis.sameClockNote && (
                  <p className="eco-callout eco-callout-info" data-testid="eco-same-clock-note">
                    {renderNumText(analysis.sameClockNote, NUM_UNIT_RE)}
                  </p>
                )}
                {analysis.zeroWorkers && (
                  <p className="eco-callout eco-callout-neutral">四项采集人数均为零。</p>
                )}
                {analysis.noExtraGain && (
                  <p className="eco-callout eco-callout-neutral">当前分配下，研究后没有额外收入。</p>
                )}
              </div>
            ) : result.state === 'already' || result.state === 'free' ? (
              <div className="eco-kpi-group">
                <p className="eco-state-headline" data-testid="eco-balance">
                  基准已拥有，无新增费用和增益。
                </p>
                <p className="note" data-testid="eco-already">
                  {result.state === 'free' ? '当前文明在对应时代自动免费获得该科技。' : '已在「已研究科技」中勾选该科技。'}
                </p>
              </div>
            ) : (
              <div className="eco-kpi-group">
                <p className="eco-state-headline eco-incomplete" data-testid="eco-balance">
                  仅展示已核实的分项，暂不计算净折合与平衡时间。
                </p>
                <p className="note" data-testid="eco-incomplete">
                  下方「具体未计入项」列出了本方案未涵盖的机制。
                </p>
              </div>
            )}

            <p className="eco-disclaimer">只比较采集工时，平衡不代表资源已到账。</p>

            {result.state === 'ready' && result.extraNotes.length > 0 && (
              <aside className="eco-extra-note ds-alert" data-testid="eco-extra-note" role="note">
                <Icon name="info" />
                <p>
                  <strong>额外未计入收益：</strong>
                  {renderNumText(result.extraNotes.join(' '), PCT_RE)}
                </p>
              </aside>
            )}

            <div className="eco-gain-summary">
              <div className="eco-section-bar">
                <h3>完成后多采多少</h3>
                <span className="eco-uncosted-tag">累计未扣研究费用</span>
              </div>
              {visibleResources.length > 0 ? (
                <div className="eco-gain-rows" data-testid="eco-gain-rows">
                  {visibleResources.map((r) => (
                    <div className="eco-gain-row ds-inset" key={r.key} data-testid={'eco-summary-' + r.key}>
                      <div className="eco-gain-res">
                        <StatIcon k={RK[r.key] ?? ''} t="" />
                        <span>{RES_ZH[r.key]}</span>
                        <span className="eco-gain-workers num nw">{r.workers} 人</span>
                      </div>
                      <div className="eco-gain-nums">
                        <div>
                          <span className="eco-gain-label">每分钟</span>
                          <strong className="num nw">{fmtFixed2(r.gainPerMinute)}</strong>
                        </div>
                        <div>
                          <span className="eco-gain-label">期内累计</span>
                          <strong className="num nw">{fmtFixed2(r.gain)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="eco-empty-note" data-testid="eco-summary-empty">
                  分配村民后，可查看每分钟和期内增量。
                </p>
              )}
            </div>

            <div className="eco-card-foot">
              <button
                type="button"
                className="btn eco-return-btn"
                data-testid="eco-return-btn"
                onClick={onReturnToInput}
              >
                <Icon name="arrow-up" />
                {returnLabel}
              </button>
            </div>
          </section>

          <section className="eco-card ds-panel">
            <div className="eco-section-bar">
              <h2>研究费用</h2>
              <span className="eco-research-time">
                研究用时{' '}
                <strong className="num nw" data-testid="eco-research-time">
                  {fmtCompact(result.time)} 秒
                </strong>
              </span>
            </div>
            <div className="eco-costs">
              {result.resources.map((r) => (
                <div className="eco-cost-chip ds-inset" key={r.key}>
                  <span className="eco-cost-name">
                    <StatIcon k={RK[r.key] ?? ''} t="" />
                    {RES_ZH[r.key]}
                  </span>
                  <strong className="num nw" data-testid={'eco-cost-' + r.key}>
                    {fmtCompact(r.cost)}
                  </strong>
                </div>
              ))}
            </div>
            {result.costNotes.length > 0 && (
              <p className="note eco-cost-notes">科研修正：{result.costNotes.join('；')}</p>
            )}
            <p className="note">研究期间村民照常采集，完成后开始累计额外收入。</p>
          </section>

          <section className="eco-card ds-panel" data-testid="eco-detail-section">
            <div className="eco-section-bar">
              <h2>逐资源收入与增量</h2>
              <span className="eco-uncosted-tag">累计未扣研究费用</span>
            </div>
            {visibleResources.length > 0 ? (
              <div
                className={`eco-resource-grid${visibleResources.length % 2 === 1 ? ' is-odd' : ''}`}
                data-testid="eco-resource-grid"
              >
                {visibleResources.map((r) => (
                  <article className="eco-resource ds-inset" key={r.key} data-testid={'eco-resource-' + r.key}>
                    <h3>
                      <StatIcon k={RK[r.key] ?? ''} t="" />
                      <span>{RES_ZH[r.key]}</span>
                      <span className="eco-resource-workers num nw">{r.workers} 人</span>
                    </h3>
                    <dl>
                      <div>
                        <dt>单人研究前</dt>
                        <dd className="num nw">{fmtFixed2(r.beforeRate * 60)} / 分钟</dd>
                      </div>
                      <div>
                        <dt>单人完成后</dt>
                        <dd className="num nw">{fmtFixed2(r.afterRate * 60)} / 分钟</dd>
                      </div>
                      <div>
                        <dt>总收入 · 研究前</dt>
                        <dd className="num nw">{fmtFixed2(r.beforeIncome)} / 分钟</dd>
                      </div>
                      <div>
                        <dt>总收入 · 完成后</dt>
                        <dd className="num nw">{fmtFixed2(r.afterIncome)} / 分钟</dd>
                      </div>
                      <div>
                        <dt>每分钟增量</dt>
                        <dd className="num nw">{fmtFixed2(r.gainPerMinute)}</dd>
                      </div>
                      <div className={`eco-resource-total${hasPositiveResourceGain(r) ? ' is-emph' : ''}`}>
                        <dt>期内累计</dt>
                        <dd className="num nw" data-testid={'eco-gain-' + r.key}>
                          {fmtFixed2(r.gain)}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            ) : (
              <p className="eco-empty-note" data-testid="eco-detail-empty">
                四项资源均未分配村民，暂无总收入与增量。
              </p>
            )}
            {idleResources.length > 0 && (
              <div className="eco-idle-rates" data-testid="eco-idle-rates">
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
                    <span className="eco-idle-summary">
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
                        <th scope="col">
                          研究前<span className="nw"> / 分钟</span>
                        </th>
                        <th scope="col">
                          完成后<span className="nw"> / 分钟</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {idleResources.map((r) => {
                        const changed = hasSingleRateChange(r);
                        return (
                          <tr key={r.key} data-rate-changed={changed ? 'true' : undefined}>
                            <th scope="row">
                              <span className="eco-rate-res">
                                <StatIcon k={RK[r.key] ?? ''} t="" />
                                <span>{RES_ZH[r.key]}</span>
                                <span className="eco-rate-workers num nw">{r.workers} 人</span>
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

          {result.warnings.length > 0 && (
            <section className="eco-card eco-warnings ds-panel" data-testid="eco-warnings">
              <h2>具体未计入项</h2>
              <ul>
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <p className="note eco-source">
        数据：DE Update {__DATA_SOURCES__.patch.build}，固定游戏 .dat 导出。
        <Link to="/about-data">查看数据来源</Link>
      </p>
    </div>
  );
}
