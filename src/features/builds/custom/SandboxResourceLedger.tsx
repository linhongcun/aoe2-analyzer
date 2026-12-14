/**
 * 「沙盘动画」页签左栏下部：四项实时库存卡与近 1 分钟 (t-60, t] / [0, t] 滚动收支原位核账。
 */
import { useState } from 'react';
import type { Core } from '../../../data';
import type { Res } from '../../../domain/buildSim';
import type { SimCashflowEvent } from '../../../domain/buildSimLedgerTypes';
import type { BuildSimObservationTrace } from '../../../domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../../domain/buildSimTimelineSeries';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { computeRollingResourceLedger, type RollingResourceLedger } from '../../../domain/sandboxRollingLedger';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';

const RES_META: readonly { readonly key: Res; readonly zh: string; readonly short: string }[] = [
  { key: 'food', zh: '食物', short: '食' },
  { key: 'wood', zh: '木材', short: '木' },
  { key: 'gold', zh: '黄金', short: '金' },
  { key: 'stone', zh: '石料', short: '石' },
];

const fmtInt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
const fmtSignedInt = (n: number) => {
  if (!Number.isFinite(n)) return '—';
  const r = Math.round(n);
  return r > 0 ? `+${r.toLocaleString('en-US')}` : r.toLocaleString('en-US');
};

const formatCashflowLabel = (labelZh: string, core?: Core): string => {
  if (!core) return labelZh;
  const bMatch = /^建筑\s+(\d+)$/.exec(labelZh);
  if (bMatch) return core.buildingById[Number(bMatch[1])]?.zh ?? labelZh;
  const uMatch = /^单位\s+(\d+)$/.exec(labelZh);
  if (uMatch) return core.unitById[Number(uMatch[1])]?.zh ?? labelZh;
  const tMatch = /^科技\s+(\d+)$/.exec(labelZh);
  if (tMatch) return core.techById[Number(tMatch[1])]?.zh ?? labelZh;
  return labelZh;
};

export interface SandboxResourceLedgerProps {
  readonly obs: BuildSimObservationTrace | null | undefined;
  readonly series: TimelineSeriesTrace | null | undefined;
  readonly currentSec: number;
  readonly core?: Core;
  readonly onSeekSec: (sec: number, opts?: { readonly announce?: string }) => void;
}

function EventJumpRow({
  tag,
  ev,
  res,
  core,
  onSeekSec,
}: {
  readonly tag: string;
  readonly ev: SimCashflowEvent;
  readonly res: Res;
  readonly core?: Core;
  readonly onSeekSec: (sec: number, opts?: { readonly announce?: string }) => void;
}) {
  const clock = formatSandboxClock(ev.atSec);
  const delta = ev.delta[res];
  const label = formatCashflowLabel(ev.labelZh, core);
  return (
    <div className="sbx-ev-jump-row">
      <span className="sbx-ev-tag">{tag}</span>
      <button
        type="button"
        className="sbx-ev-time-btn num nw"
        onClick={() => onSeekSec(ev.atSec, { announce: `已定位至 ${clock} ${label}` })}
      >
        {clock}
      </button>
      <span className="sbx-ev-lbl">{label}</span>
      <span className={`sbx-ev-delta num nw${delta < 0 ? ' is-spend' : ' is-gain'}`}>
        {fmtSignedInt(delta)}
      </span>
    </div>
  );
}

export function SandboxResourceLedger({ obs, series, currentSec, core, onSeekSec }: SandboxResourceLedgerProps) {
  const [expandedRes, setExpandedRes] = useState<Res | null>(null);
  const [showAllEvents, setShowAllEvents] = useState(false);

  const ledgers: Record<Res, RollingResourceLedger> = {
    food: computeRollingResourceLedger(obs, series, currentSec, 'food'),
    wood: computeRollingResourceLedger(obs, series, currentSec, 'wood'),
    gold: computeRollingResourceLedger(obs, series, currentSec, 'gold'),
    stone: computeRollingResourceLedger(obs, series, currentSec, 'stone'),
  };

  const activeLedger = expandedRes ? ledgers[expandedRes] : null;
  const activeMeta = expandedRes ? RES_META.find((r) => r.key === expandedRes)! : null;

  return (
    <section className="sbx-card sbx-res-card" aria-labelledby="sbx-res-heading" data-testid="sbx-resource-ledger">
      <div className="sbx-card-head">
        <div>
          <h4 id="sbx-res-heading">资源库存与近 1 分钟收支</h4>
          <p className="sbx-card-sub">
            点击任意资源核对期初、入库、支出与期末明细（时刻 <span className="num nw">{formatSandboxClock(currentSec)}</span> 结算后）。
          </p>
        </div>
      </div>

      <div className="sbx-res-grid">
        {RES_META.map((item) => {
          const led = ledgers[item.key];
          const isOpen = expandedRes === item.key;
          const subLabel = led.includesZeroSec
            ? `开局至今 ${Number.isInteger(led.windowDurationSec) ? led.windowDurationSec : led.windowDurationSec.toFixed(1)} 秒净变动`
            : '近 1 分钟净变动';
          return (
            <button
              key={item.key}
              type="button"
              className={`sbx-res-tile${isOpen ? ' is-open' : ''}${!led.complete ? ' is-incomplete' : ''}`}
              aria-expanded={isOpen}
              data-testid={`sbx-res-tile-${item.key}`}
              onClick={() => {
                setExpandedRes((prev) => (prev === item.key ? null : item.key));
                setShowAllEvents(false);
              }}
            >
              <span className="sbx-res-tile-top">
                <StatIcon k={item.key} t={item.zh} />
                <span className="sbx-res-name">{item.zh}</span>
                <Icon name="chevron-down" />
              </span>
              <strong className="sbx-res-val num nw" data-testid={`sbx-res-val-${item.key}`}>
                {led.complete ? fmtInt(led.closing) : '缺记录'}
              </strong>
              <span className="sbx-res-net-row">
                <span className="sbx-res-net-lbl">{subLabel}</span>
                <span
                  className={`sbx-res-net num nw${led.complete && led.netDelta > 0.05 ? ' is-gain' : led.complete && led.netDelta < -0.05 ? ' is-spend' : ''}`}
                  data-testid={`sbx-res-net-${item.key}`}
                >
                  {led.complete ? fmtSignedInt(led.netDelta) : '缺记录'}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {activeLedger && activeMeta && (
        <div className="sbx-res-detail" data-testid={`sbx-res-detail-${activeMeta.key}`}>
          <div className="sbx-res-detail-head">
            <strong>
              {activeMeta.zh}收支核账（
              <span className="num nw">
                {activeLedger.includesZeroSec ? '[' : '('}
                {formatSandboxClock(activeLedger.windowStartSec)}–{formatSandboxClock(activeLedger.windowEndSec)}]
              </span>
              ）
            </strong>
            <button
              type="button"
              className="sbx-close-mini"
              aria-label={`收起${activeMeta.zh}收支核账`}
              onClick={() => setExpandedRes(null)}
            >
              <Icon name="x" />
            </button>
          </div>

          {!activeLedger.complete ? (
            <p className="sbx-incomplete-msg" data-testid="sbx-res-incomplete">
              <Icon name="circle-alert" /> 缺记录 · 收支记录不完整，无法核对本段明细。
            </p>
          ) : (
            <>
              <dl className="sbx-recon-grid">
                <div>
                  <dt>期初</dt>
                  <dd className="num nw" data-testid="sbx-recon-opening">
                    {fmtInt(activeLedger.opening)}
                  </dd>
                </div>
                <div>
                  <dt>采集入库</dt>
                  <dd className="num nw is-gain" data-testid="sbx-recon-in">
                    +{fmtInt(activeLedger.gatheredIn)}
                  </dd>
                </div>
                {Math.abs(activeLedger.otherGrants) > 1e-6 && (
                  <div>
                    <dt>其他实得</dt>
                    <dd className="num nw is-gain">{fmtSignedInt(activeLedger.otherGrants)}</dd>
                  </div>
                )}
                {Math.abs(activeLedger.marketNet) > 1e-6 && (
                  <div>
                    <dt>市场净变动</dt>
                    <dd className={`num nw${activeLedger.marketNet >= 0 ? ' is-gain' : ' is-spend'}`} data-testid="sbx-recon-market">
                      {fmtSignedInt(activeLedger.marketNet)}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>已付费用</dt>
                  <dd className="num nw is-spend" data-testid="sbx-recon-paid">
                    -{fmtInt(activeLedger.paidOut)}
                  </dd>
                </div>
                {activeLedger.stockLoss > 1e-6 && (
                  <div>
                    <dt>实际损耗</dt>
                    <dd className="num nw is-spend">-{fmtInt(activeLedger.stockLoss)}</dd>
                  </div>
                )}
                <div className="is-closing">
                  <dt>期末（当前可用）</dt>
                  <dd className="num nw" data-testid="sbx-recon-closing">
                    {fmtInt(activeLedger.closing)}
                  </dd>
                </div>
              </dl>

              {activeLedger.spendByPurpose.length > 0 && (
                <div className="sbx-purpose-bar">
                  <span className="sbx-sub-kicker">本段支出用途</span>
                  <div className="sbx-chip-list">
                    {activeLedger.spendByPurpose.map((p) => (
                      <span key={p.labelZh} className="sbx-chip">
                        <span>{formatCashflowLabel(p.labelZh, core)}</span>
                        {p.count > 1 && <span className="num nw">×{p.count}</span>}
                        <span className="num nw is-spend">-{fmtInt(p.amount)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeLedger.roundingTailNote && (
                <p className="sbx-tail-note">各项分别取整，尾差来自显示精度。</p>
              )}

              <div className="sbx-last-events">
                {activeLedger.prevEvent && (
                  <EventJumpRow tag="上一笔" ev={activeLedger.prevEvent} res={activeMeta.key} core={core} onSeekSec={onSeekSec} />
                )}
                {activeLedger.latestEvent ? (
                  <EventJumpRow tag="本笔" ev={activeLedger.latestEvent} res={activeMeta.key} core={core} onSeekSec={onSeekSec} />
                ) : (
                  <p className="sbx-muted-empty">尚无收支记录</p>
                )}
              </div>

              {activeLedger.windowEvents.length > 0 && (
                <div className="sbx-all-evs-wrap">
                  <button
                    type="button"
                    className="sbx-expand-evs-btn"
                    aria-expanded={showAllEvents}
                    onClick={() => setShowAllEvents((x) => !x)}
                  >
                    <span>
                      {showAllEvents ? '收起' : '展开'}本段 <span className="num nw">{activeLedger.windowEvents.length}</span> 笔收支
                    </span>
                    <Icon name="chevron-down" />
                  </button>
                  {showAllEvents && (
                    <ul className="sbx-all-evs-list" data-testid="sbx-res-window-events">
                      {activeLedger.windowEvents.map((ev) => {
                        const d = ev.delta[activeMeta.key];
                        const clock = formatSandboxClock(ev.atSec);
                        const label = formatCashflowLabel(ev.labelZh, core);
                        return (
                          <li key={ev.seq}>
                            <button
                              type="button"
                              className="sbx-ev-time-btn num nw"
                              onClick={() => onSeekSec(ev.atSec, { announce: `已定位至 ${clock} ${label}` })}
                            >
                              {clock}
                            </button>
                            <span className="sbx-ev-lbl">{label}</span>
                            <span className={`num nw${d < 0 ? ' is-spend' : ' is-gain'}`}>{fmtSignedInt(d)}</span>
                            <span className="sbx-ev-after num nw">
                              {fmtInt(ev.before[activeMeta.key])} 至 {fmtInt(ev.after[activeMeta.key])}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
