/** 「沙盘动画」页签四项实时库存卡与滚动收支原位核账。 */
import { useEffect, useRef, useState } from 'react';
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
import { buildSpendSummaryEntries } from '../sandboxSpendSummary';
import { formatCashflowEventLabel, formatCashflowEventSubnote, formatDowntimeSec } from './sandboxCashflowLabel';
import { fmtInt, fmtSignedInt, RES_META, RES_ZH } from './sandboxUiParts';
import { formatSandboxWaitSeconds, resolveSandboxWaitHint } from './sandboxWaitHint';
import { ScrollRegion } from './ScrollRegion';

const fmtGathered = (n: number) => (Math.round(n) > 0 ? `+${fmtInt(n)}` : fmtInt(n));
const fmtPaid = (n: number) => (Math.round(n) > 0 ? `-${fmtInt(n)}` : fmtInt(n));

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
  onSeekEvent,
}: {
  readonly tag: string;
  readonly ev: SimCashflowEvent;
  readonly res: Res;
  readonly core?: Core;
  readonly onSeekEvent: (ev: SimCashflowEvent, res: Res, label: string, scopeAttr: string) => void;
}) {
  const clock = formatSandboxClock(ev.atSec);
  const delta = ev.delta[res];
  const label = formatCashflowEventLabel(ev, core);
  const scopeAttr = tag === '上一笔' ? 'prev' : 'latest';
  return (
    <div className="sbx-ev-jump-row">
      <span className="sbx-ev-tag">{tag}</span>
      <button
        type="button"
        className="sbx-ev-time-btn num nw"
        data-ev-scope={scopeAttr}
        data-ev-seq={ev.seq}
        aria-label={`定位至 ${clock} ${label} ${RES_ZH[res]} ${fmtSignedInt(delta)}`}
        onClick={() => onSeekEvent(ev, res, label, scopeAttr)}
      >
        {clock}
      </button>
      <span className="sbx-ev-lbl">{label}</span>
      <span className={`sbx-ev-delta num nw${delta < 0 ? ' is-spend' : ' is-gain'}`}>{fmtSignedInt(delta)}</span>
    </div>
  );
}

function reconRowsOf(led: RollingResourceLedger) {
  return [
    { key: 'opening', label: '期初', value: fmtInt(led.opening), testId: 'sbx-recon-opening' },
    { key: 'in', label: '采集入库', value: `+${fmtInt(led.gatheredIn)}`, cls: 'is-gain', testId: 'sbx-recon-in' },
    ...(Math.abs(led.otherGrants) > 1e-6 ? [{ key: 'grants', label: '其他实得', value: fmtSignedInt(led.otherGrants), cls: 'is-gain' }] : []),
    ...(Math.abs(led.marketNet) > 1e-6
      ? [{ key: 'market', label: '市场净变动', value: fmtSignedInt(led.marketNet), cls: led.marketNet >= 0 ? 'is-gain' : 'is-spend', testId: 'sbx-recon-market' }]
      : []),
    { key: 'paid', label: '已付费用', value: fmtPaid(led.paidOut), cls: led.paidOut > 1e-6 ? 'is-spend' : '', testId: 'sbx-recon-paid' },
    ...(led.stockLoss > 1e-6 ? [{ key: 'loss', label: '实际损耗', value: `-${fmtInt(led.stockLoss)}`, cls: 'is-spend' }] : []),
    { key: 'closing', label: '期末（当前可用）', value: fmtInt(led.closing), wrapCls: 'is-closing', testId: 'sbx-recon-closing' },
  ];
}

export function SandboxResourceLedger({ obs, series, currentSec, core, v, activeStep, currentStock, onSeekSec, onJumpStep }: SandboxResourceLedgerProps) {
  const [expandedState, setExpandedState] = useState<{ obs: BuildSimObservationTrace | null | undefined; res: Res | null; showAll: boolean }>({
    obs,
    res: null,
    showAll: false,
  });
  const [compactMeasureKey, setCompactMeasureKey] = useState<string | null>(null);
  const spendLineRef = useRef<HTMLDivElement | null>(null);

  const expandedRes = expandedState.obs === obs ? expandedState.res : null;
  const showAllEvents = expandedState.obs === obs ? expandedState.showAll : false;
  const ledgers = Object.fromEntries(RES_META.map((m) => [m.key, computeRollingResourceLedger(obs, series, currentSec, m.key)])) as Record<Res, RollingResourceLedger>;
  const activeLedger = expandedRes ? ledgers[expandedRes] : null;
  const activeMeta = expandedRes ? RES_META.find((r) => r.key === expandedRes)! : null;
  const activeCashflowCount = activeLedger ? (activeLedger.windowCashflowCount ?? activeLedger.windowEvents.filter((e) => e.kind !== 'mule_relocate').length) : 0;
  const activeRelocateCount = activeLedger ? (activeLedger.windowRelocateCount ?? activeLedger.windowEvents.filter((e) => e.kind === 'mule_relocate').length) : 0;

  const narrowSpend = useMediaQuery('(max-width: 1060px)');
  const waitHint = resolveSandboxWaitHint({ v, activeStep, currentSec, currentStock });
  const waitMainText = waitHint
    ? `此刻等待：${waitHint.resourceZh}差 ${Math.max(1, Math.ceil(waitHint.shortfall - 1e-6))}${formatSandboxWaitSeconds(waitHint.waitSec) ? ` · 约再等 ${formatSandboxWaitSeconds(waitHint.waitSec)}` : ''}`
    : null;

  const closeDetail = (res: Res) => {
    setExpandedState({ obs, res: null, showAll: false });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="sbx-res-tile-${res}"]`)?.focus({ preventScroll: true }));
  };
  const handleSeekEvent = (ev: SimCashflowEvent, res: Res, label: string, scopeAttr: string) => {
    onSeekSec(ev.atSec, { announce: `已定位至 ${formatSandboxClock(ev.atSec)} ${label}` });
    requestAnimationFrame(() => {
      const btn =
        document.querySelector<HTMLElement>(`[data-ev-scope="${scopeAttr}"][data-ev-seq="${ev.seq}"]`) ??
        document.querySelector<HTMLElement>(`[data-ev-seq="${ev.seq}"]`);
      (btn ?? document.querySelector<HTMLElement>(`[data-testid="sbx-res-tile-${res}"]`))?.focus({ preventScroll: true });
    });
  };

  const spendEntries = buildSpendSummaryEntries(ledgers, core);
  const spendLimit = narrowSpend ? 1 : 3;
  const visibleSpendEntries = spendEntries.slice(0, spendLimit);
  const spendIncomplete = RES_META.some((m) => !ledgers[m.key].complete);
  const spendWindowZh = ledgers.food.includesZeroSec ? '开局至今' : '近 1 分钟';
  const reserveWaitSlot = v.bottlenecks.some((b) => b.type === 'resource_short');
  const spendMeasureKey = `${spendLimit}|${visibleSpendEntries.map((e) => `${e.groupKey}:${e.amountsText}`).join('|')}`;
  const compactSpendLabels = compactMeasureKey === spendMeasureKey;
  const canShortenSpend = visibleSpendEntries.some((e) => e.level2Label !== e.level1Label);

  useEffect(() => {
    if (!canShortenSpend || !spendLineRef.current) return;
    const el = spendLineRef.current;
    const check = () => {
      if (el.scrollWidth > el.clientWidth + 1) setCompactMeasureKey(spendMeasureKey);
    };
    const raf = requestAnimationFrame(check);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [spendMeasureKey, canShortenSpend]);

  return (
    <section className="sbx-card sbx-res-card" aria-labelledby="sbx-res-heading" data-testid="sbx-resource-ledger">
      <div className="sbx-card-head">
        <h4 id="sbx-res-heading">资源库存</h4>
        <p className="sbx-card-sub">{spendWindowZh} · 点资源核账</p>
      </div>

      <div className="sbx-res-grid">
        {RES_META.map((item) => {
          const led = ledgers[item.key];
          const isOpen = expandedRes === item.key;
          const netCls = led.complete && led.netDelta > 0.05 ? ' is-gain' : led.complete && led.netDelta < -0.05 ? ' is-spend' : '';
          return (
            <button
              key={item.key}
              type="button"
              className={`sbx-res-tile${isOpen ? ' is-open' : ''}${!led.complete ? ' is-incomplete' : ''}`}
              aria-expanded={isOpen}
              data-testid={`sbx-res-tile-${item.key}`}
              onClick={() => (isOpen ? closeDetail(item.key) : setExpandedState({ obs, res: item.key, showAll: false }))}
            >
              <span className="sbx-res-tile-top">
                <StatIcon k={item.key} t={item.zh} />
                <span className="sbx-res-name">{item.zh}</span>
                <Icon name="chevron-down" />
              </span>
              <span className="sbx-res-stock-row">
                <strong className="sbx-res-val num nw" data-testid={`sbx-res-val-${item.key}`}>{led.complete ? fmtInt(led.closing) : '缺记录'}</strong>
                <span className={`sbx-res-net num nw${netCls}`} data-testid={`sbx-res-net-${item.key}`}>净变动 {led.complete ? fmtSignedInt(led.netDelta) : '缺记录'}</span>
              </span>
              <span className="sbx-res-flow-row num nw">
                <span className="is-gain" data-testid={`sbx-res-gather-${item.key}`}>采集 {led.complete ? fmtGathered(led.gatheredIn) : '缺记录'}</span>
                <span className="is-spend" data-testid={`sbx-res-paid-${item.key}`}>支出 {led.complete ? fmtPaid(led.paidOut) : '缺记录'}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div ref={spendLineRef} className="sbx-spend-line" data-testid="sbx-spend-summary" aria-label={`${spendWindowZh}支出用途`}>
        {spendIncomplete ? (
          <span className="sbx-spend-missing">缺记录 · 无法核对本段支出</span>
        ) : (
          spendEntries.length > 0 && (
            <>
              <span className="sbx-spend-label">{spendWindowZh}花在：</span>
              {visibleSpendEntries.map((row) => (
                <span key={row.groupKey} className="sbx-spend-item" aria-label={row.ariaLabel} title={row.ariaLabel}>
                  <span>{compactSpendLabels ? row.level2Label : row.level1Label}</span> <span className="num nw">{row.amountsText}</span>
                </span>
              ))}
              {spendEntries.length > spendLimit && <span className="sbx-spend-more num nw">+{spendEntries.length - spendLimit} 项</span>}
            </>
          )
        )}
      </div>

      {reserveWaitSlot && (
        <div className="sbx-wait-slot" data-testid="sbx-wait-hint-slot">
          {waitHint && waitMainText && (
            <button type="button" className="sbx-wait-hint" data-testid="sbx-wait-hint" onClick={() => onJumpStep(waitHint.stepIndex)}>
              <Icon name="triangle-alert" />
              <span className="sbx-wait-copy">
                <span className="sbx-wait-main">{waitMainText}</span>
                <span className="sbx-wait-step num nw" data-testid="sbx-wait-step">（第 {waitHint.stepNo} 步）</span>
              </span>
              <Icon name="arrow-right" className="ic sbx-wait-arrow" />
            </button>
          )}
        </div>
      )}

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
              {activeMeta.zh}收支核账（<span className="num nw">{activeLedger.includesZeroSec ? '[' : '('}{formatSandboxClock(activeLedger.windowStartSec)}–{formatSandboxClock(activeLedger.windowEndSec)}]</span>）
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
                {reconRowsOf(activeLedger).map((row) => (
                  <div key={row.key} className={row.wrapCls}>
                    <dt>{row.label}</dt>
                    <dd className={`num nw${row.cls ? ` ${row.cls}` : ''}`} data-testid={row.testId}>{row.value}</dd>
                  </div>
                ))}
              </dl>

              {activeLedger.spendByPurpose.length > 0 && (
                <div className="sbx-purpose-bar">
                  <span className="sbx-sub-kicker">本段支出用途</span>
                  <div className="sbx-chip-list">
                    {activeLedger.spendByPurpose.map((p) => (
                      <span key={p.groupKey ?? p.labelZh} className="sbx-chip">
                        <span>{formatCashflowEventLabel(p, core, { stripSingleCount: true, includeCampTask: true })}</span>
                        <span className="num nw is-spend">-{fmtInt(p.amount)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeLedger.roundingTailNote && <p className="sbx-tail-note">各项分别取整，尾差来自显示精度。</p>}

              {(activeLedger.prevEvent || activeLedger.latestEvent || activeRelocateCount === 0) && (
                <div className="sbx-last-events">
                  {activeLedger.prevEvent && <EventJumpRow tag="上一笔" ev={activeLedger.prevEvent} res={activeMeta.key} core={core} onSeekEvent={handleSeekEvent} />}
                  {activeLedger.latestEvent ? (
                    <EventJumpRow tag="本笔" ev={activeLedger.latestEvent} res={activeMeta.key} core={core} onSeekEvent={handleSeekEvent} />
                  ) : activeRelocateCount === 0 && <p className="sbx-muted-empty">尚无收支记录</p>}
                </div>
              )}

              {activeLedger.windowEvents.length > 0 && (
                <div className="sbx-all-evs-wrap">
                  <button
                    type="button"
                    className="sbx-expand-evs-btn"
                    data-testid="sbx-expand-evs-btn"
                    aria-expanded={showAllEvents}
                    onClick={() => setExpandedState((prev) => ({ obs, res: expandedRes, showAll: prev.obs === obs ? !prev.showAll : true }))}
                  >
                    <span>
                      {showAllEvents ? '收起' : '展开'}本段{' '}
                      {activeCashflowCount > 0 && activeRelocateCount > 0 ? (
                        <><span className="num nw">{activeCashflowCount}</span> 笔收支 · <span className="num nw">{activeRelocateCount}</span> 次前移</>
                      ) : activeCashflowCount === 0 && activeRelocateCount > 0 ? (
                        <><span className="num nw">{activeRelocateCount}</span> 次前移</>
                      ) : (
                        <><span className="num nw">{activeCashflowCount}</span> 笔收支</>
                      )}
                    </span>
                    <Icon name="chevron-down" />
                  </button>
                  {showAllEvents && (
                    <ul className="sbx-all-evs-list" data-testid="sbx-res-window-events">
                      {activeLedger.windowEvents.map((ev) => {
                        const d = ev.delta[activeMeta.key];
                        const clock = formatSandboxClock(ev.atSec);
                        const label = formatCashflowEventLabel(ev, core, { includeCampTask: true });
                        const isMule = ev.kind === 'mule_relocate';
                        const subnote = formatCashflowEventSubnote(ev);
                        const ariaDetail = isMule ? `停工 ${formatDowntimeSec(ev.relocateDowntimeSec ?? 5)} 秒` : `${activeMeta.zh} ${fmtSignedInt(d)}`;
                        return (
                          <li key={ev.seq} className={isMule ? 'is-neutral-marker' : undefined}>
                            <button
                              type="button"
                              className="sbx-ev-time-btn num nw"
                              data-ev-scope="list"
                              data-ev-seq={ev.seq}
                              aria-label={`定位至 ${clock} ${label} ${ariaDetail}`}
                              onClick={() => handleSeekEvent(ev, activeMeta.key, label, 'list')}
                            >
                              {clock}
                            </button>
                            <span className="sbx-ev-lbl">{label}</span>
                            {isMule ? <span className="sbx-ev-neutral num nw">0 木 · 0 食</span> : <span className={`num nw${d < 0 ? ' is-spend' : ' is-gain'}`}>{fmtSignedInt(d)}</span>}
                            <span className="sbx-ev-after num nw">{fmtInt(ev.before[activeMeta.key])} 至 {fmtInt(ev.after[activeMeta.key])}</span>
                            {subnote && <span className="sbx-ev-subnote">{subnote}</span>}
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
