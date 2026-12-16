/**
 * 「沙盘动画」页签左栏下部：四项实时库存卡与近 1 分钟 (t-60, t] / [0, t] 滚动收支原位核账。
 */
import { useState } from 'react';
import type { Core } from '../../../data';
import type { Res, Stock } from '../../../domain/buildSim';
import type { SimCashflowEvent } from '../../../domain/buildSimLedgerTypes';
import type { BuildSimObservationTrace } from '../../../domain/buildSimObservationTypes';
import type { TimelineSeriesTrace } from '../../../domain/buildSimTimelineSeries';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import { computeRollingResourceLedger, type RollingResourceLedger } from '../../../domain/sandboxRollingLedger';
import type { SandboxOrderedStepItem } from '../../../domain/sandboxTimelineContract';
import { StatIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import type { TimelineView } from '../timelineModel';
import { formatCashflowLabel } from './sandboxCashflowLabel';
import { formatSandboxWaitSeconds, resolveSandboxWaitHint } from './sandboxWaitHint';
import { ScrollRegion } from './ScrollRegion';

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
const fmtGathered = (n: number) => {
  const r = Math.round(n);
  return r > 0 ? `+${fmtInt(n)}` : fmtInt(n);
};
const fmtPaid = (n: number) => {
  const r = Math.round(n);
  return r > 0 ? `-${fmtInt(n)}` : fmtInt(n);
};

export interface SandboxResourceLedgerProps {
  readonly obs: BuildSimObservationTrace | null | undefined;
  readonly series: TimelineSeriesTrace | null | undefined;
  readonly currentSec: number;
  readonly core?: Core;
  readonly v: TimelineView;
  readonly activeStep: SandboxOrderedStepItem | null;
  readonly currentStock: Readonly<Stock>;
  readonly onSeekSec: (sec: number, opts?: { readonly announce?: string }) => void;
  readonly onJumpStep: (stepIndex: number) => void;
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
      <button type="button" className="sbx-ev-time-btn num nw" onClick={() => onSeekSec(ev.atSec, { announce: `已定位至 ${clock} ${label}` })}>
        {clock}
      </button>
      <span className="sbx-ev-lbl">{label}</span>
      <span className={`sbx-ev-delta num nw${delta < 0 ? ' is-spend' : ' is-gain'}`}>{fmtSignedInt(delta)}</span>
    </div>
  );
}

export function SandboxResourceLedger({ obs, series, currentSec, core, v, activeStep, currentStock, onSeekSec, onJumpStep }: SandboxResourceLedgerProps) {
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
  const narrowSpend = useMediaQuery('(max-width: 1060px)');
  const waitHint = resolveSandboxWaitHint({ v, activeStep, currentSec, currentStock });
  const waitText = waitHint
    ? `此刻等待：${waitHint.resourceZh}差 ${Math.max(1, Math.ceil(waitHint.shortfall - 1e-6))}${
        formatSandboxWaitSeconds(waitHint.waitSec) ? ` · 约再等 ${formatSandboxWaitSeconds(waitHint.waitSec)}` : ''
      }（第 ${waitHint.stepNo} 步）`
    : null;

  const closeDetail = (res: Res) => {
    setExpandedRes(null);
    setShowAllEvents(false);
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-testid="sbx-res-tile-${res}"]`)?.focus({ preventScroll: true });
    });
  };

  const spendRows = new Map<string, { label: string; count: number; parts: Partial<Record<Res, number>> }>();
  for (const meta of RES_META) {
    for (const item of ledgers[meta.key].spendByPurpose) {
      const label = formatCashflowLabel(item.labelZh, core, { stripSingleCount: true });
      const row = spendRows.get(label) ?? { label, count: 0, parts: {} };
      row.count = Math.max(row.count, item.count);
      row.parts[meta.key] = (row.parts[meta.key] ?? 0) + item.amount;
      spendRows.set(label, row);
    }
  }
  const spendEntries = [...spendRows.values()].sort(
    (a, b) =>
      Math.max(...Object.values(b.parts).map((n) => n ?? 0)) - Math.max(...Object.values(a.parts).map((n) => n ?? 0)) ||
      a.label.localeCompare(b.label, 'zh-Hans-CN'),
  );
  const spendLimit = narrowSpend ? 1 : 3;
  const spendIncomplete = RES_META.some((meta) => !ledgers[meta.key].complete);
  const spendWindowZh = ledgers.food.includesZeroSec ? '开局至今' : '近 1 分钟';
  const reserveWaitSlot = v.bottlenecks.some((b) => b.type === 'resource_short');

  return (
    <section className="sbx-card sbx-res-card" aria-labelledby="sbx-res-heading" data-testid="sbx-resource-ledger">
      <div className="sbx-card-head">
        <div>
          <h4 id="sbx-res-heading">资源库存</h4>
          <p className="sbx-card-sub">
            {spendWindowZh} · 点资源核账（时刻 <span className="num nw">{formatSandboxClock(currentSec)}</span> 结算后）
          </p>
        </div>
      </div>

      <div className="sbx-res-grid">
        {RES_META.map((item) => {
          const led = ledgers[item.key];
          const isOpen = expandedRes === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`sbx-res-tile${isOpen ? ' is-open' : ''}${!led.complete ? ' is-incomplete' : ''}`}
              aria-expanded={isOpen}
              data-testid={`sbx-res-tile-${item.key}`}
              onClick={() => {
                if (expandedRes === item.key) closeDetail(item.key);
                else {
                  setExpandedRes(item.key);
                  setShowAllEvents(false);
                }
              }}
            >
              <span className="sbx-res-tile-top">
                <StatIcon k={item.key} t={item.zh} />
                <span className="sbx-res-name">{item.zh}</span>
                <Icon name="chevron-down" />
              </span>
              <span className="sbx-res-stock-row">
                <strong className="sbx-res-val num nw" data-testid={`sbx-res-val-${item.key}`}>
                  {led.complete ? fmtInt(led.closing) : '缺记录'}
                </strong>
                <span
                  className={`sbx-res-net num nw${led.complete && led.netDelta > 0.05 ? ' is-gain' : led.complete && led.netDelta < -0.05 ? ' is-spend' : ''}`}
                  data-testid={`sbx-res-net-${item.key}`}
                >
                  净变动 {led.complete ? fmtSignedInt(led.netDelta) : '缺记录'}
                </span>
              </span>
              <span className="sbx-res-flow-row num nw">
                <span className="is-gain" data-testid={`sbx-res-gather-${item.key}`}>
                  采集 {led.complete ? fmtGathered(led.gatheredIn) : '缺记录'}
                </span>
                <span className="is-spend" data-testid={`sbx-res-paid-${item.key}`}>
                  支出 {led.complete ? fmtPaid(led.paidOut) : '缺记录'}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="sbx-spend-line" data-testid="sbx-spend-summary" aria-label={`${spendWindowZh}支出用途`}>
        {spendIncomplete ? (
          <span className="sbx-spend-missing">缺记录 · 无法核对本段支出。</span>
        ) : (
          spendEntries.length > 0 && (
            <>
              <span className="sbx-spend-label">{spendWindowZh}花在：</span>
              {spendEntries.slice(0, spendLimit).map((row) => (
                <span key={row.label} className="sbx-spend-item num nw">
                  {row.count > 1 ? `${row.label} ×${row.count}` : row.label}{' '}
                  {RES_META.filter((meta) => row.parts[meta.key] !== undefined)
                    .map((meta) => `${meta.short} ${fmtInt(row.parts[meta.key] ?? 0)}`)
                    .join(' · ')}
                </span>
              ))}
              {spendEntries.length > spendLimit && <span className="sbx-spend-more num nw">+{spendEntries.length - spendLimit} 项</span>}
            </>
          )
        )}
      </div>

      {reserveWaitSlot ? (
        <div className="sbx-wait-slot" data-testid="sbx-wait-hint-slot">
          {waitHint && waitText && (
            <button type="button" className="sbx-wait-hint" data-testid="sbx-wait-hint" onClick={() => onJumpStep(waitHint.stepIndex)}>
              <Icon name="triangle-alert" />
              <span>{waitText}</span>
              <Icon name="arrow-right" />
            </button>
          )}
        </div>
      ) : null}

      {activeLedger && activeMeta && (
        <ScrollRegion
          className={`sbx-res-detail${showAllEvents ? ' is-events-open' : ''}`}
          testId={`sbx-res-detail-${activeMeta.key}`}
          label={`${activeMeta.zh}收支核账明细`}
          resetKey={`${activeMeta.key}:${showAllEvents ? 'events' : 'summary'}`}
          onEscape={() => closeDetail(activeMeta.key)}
        >
          <div className="sbx-res-detail-head">
            <strong>
              {activeMeta.zh}收支核账（
              <span className="num nw">
                {activeLedger.includesZeroSec ? '[' : '('}
                {formatSandboxClock(activeLedger.windowStartSec)}–{formatSandboxClock(activeLedger.windowEndSec)}]
              </span>
              ）
            </strong>
            <button type="button" className="sbx-close-mini" aria-label={`收起${activeMeta.zh}收支核账`} onClick={() => closeDetail(activeMeta.key)}>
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
                        <span>{formatCashflowLabel(p.labelZh, core, { stripSingleCount: true })}</span>
                        {p.count > 1 && <span className="num nw">×{p.count}</span>}
                        <span className="num nw is-spend">-{fmtInt(p.amount)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeLedger.roundingTailNote && <p className="sbx-tail-note">各项分别取整，尾差来自显示精度。</p>}

              <div className="sbx-last-events">
                {activeLedger.prevEvent && <EventJumpRow tag="上一笔" ev={activeLedger.prevEvent} res={activeMeta.key} core={core} onSeekSec={onSeekSec} />}
                {activeLedger.latestEvent ? (
                  <EventJumpRow tag="本笔" ev={activeLedger.latestEvent} res={activeMeta.key} core={core} onSeekSec={onSeekSec} />
                ) : (
                  <p className="sbx-muted-empty">尚无收支记录</p>
                )}
              </div>

              {activeLedger.windowEvents.length > 0 && (
                <div className="sbx-all-evs-wrap">
                  <button type="button" className="sbx-expand-evs-btn" aria-expanded={showAllEvents} onClick={() => setShowAllEvents((x) => !x)}>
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
        </ScrollRegion>
      )}
    </section>
  );
}
