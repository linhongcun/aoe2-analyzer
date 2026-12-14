/**
 * 「步骤清单」页签左栏主内容：
 * 按开始时已达时代分组、全部/关键节点筛选、自动跟随、同刻多步标识、四段收支分离（步骤开始/待付及缺口/已付/当前可用）、
 * 独立子事件定位与首步开局收支对账（完整保留开局收支组件）。
 */
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildTimeline, OpeningLedgerSummary, Res, Stock } from '../../../domain/buildSim';
import type { EnclosedKind } from '../../../domain/mapModelTypes';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxOrderedStepItem, SandboxStepFilter } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { NumUnitText } from '../NumUnitText';
import { RowSegs } from '../RowSegs';
import { TimelineSegmentList } from '../TimelineChart';
import { AGE_FULL_ZH } from '../timelineChartModel';
import { stepEntities, villagerGroups } from '../timelineFollowups';
import {
  mmss,
  noteParts,
  prereqDetail,
  RES_ZH,
  ROW_SEG_MAX,
  rowSegments,
  segLabel,
  type TimelineView,
} from '../timelineModel';
import { OpeningLedgerSection } from './OpeningLedgerSection';
import { formatCashflowLabel } from './sandboxCashflowLabel';

const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const EPS = 1e-6;
const fmtStockInt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtShortfall = (n: number) => (n > 0 && n < 1 ? n.toFixed(1) : String(Math.ceil(n - 1e-9)));

export interface SandboxStepListProps {
  readonly order: BuildOrder;
  readonly timeline: BuildTimeline;
  readonly v: TimelineView;
  readonly core: Core;
  readonly orderedSteps: readonly SandboxOrderedStepItem[];
  readonly currentSec: number;
  readonly effectiveEndSec: number;
  readonly selectedStepIndex: number | null;
  readonly focusedStep: SandboxOrderedStepItem | null;
  readonly filter: SandboxStepFilter;
  readonly autoFollow: boolean;
  readonly currentStock: Readonly<Stock>;
  readonly openingLedger: OpeningLedgerSummary | null;
  readonly depletedSteps?: {
    readonly goldStep: number | null;
    readonly stoneStep: number | null;
    readonly isOpenMap?: boolean;
    readonly enclosedKind?: EnclosedKind;
  };
  readonly onFilterChange: (filter: SandboxStepFilter) => void;
  readonly onAutoFollowChange: (follow: boolean) => void;
  readonly onSelectStep: (stepIndex: number | null) => void;
  readonly onSeekKeepStep: (sec: number, announce: string) => void;
}

export function SandboxStepList(props: SandboxStepListProps) {
  const {
    order,
    timeline,
    v,
    core,
    orderedSteps,
    currentSec,
    effectiveEndSec,
    selectedStepIndex,
    focusedStep,
    filter,
    autoFollow,
    currentStock,
    openingLedger,
    depletedSteps,
    onFilterChange,
    onAutoFollowChange,
    onSelectStep,
    onSeekKeepStep,
  } = props;

  const listWrapRef = useRef<HTMLDivElement | null>(null);
  const badSteps = useMemo(() => new Set(timeline.steps.filter((s) => s.anomalies.length > 0).map((s) => s.index)), [timeline.steps]);
  const visibleSteps = useMemo(
    () => (filter === 'key' ? orderedSteps.filter((s) => s.isKeyNode) : orderedSteps),
    [orderedSteps, filter],
  );
  const visibleIndexSet = useMemo(() => new Set(visibleSteps.map((s) => s.stepIndex)), [visibleSteps]);

  const activeHighlightIndex = selectedStepIndex ?? focusedStep?.stepIndex ?? null;
  const hiddenSelectedItem =
    activeHighlightIndex !== null && !visibleIndexSet.has(activeHighlightIndex)
      ? orderedSteps.find((s) => s.stepIndex === activeHighlightIndex) ?? null
      : null;

  const ageGroups = useMemo(() => {
    const groups: { age: 1 | 2 | 3 | 4; items: SandboxOrderedStepItem[] }[] = [];
    for (const item of visibleSteps) {
      const last = groups[groups.length - 1];
      if (last && last.age === item.startAge) last.items.push(item);
      else groups.push({ age: item.startAge, items: [item] });
    }
    return groups;
  }, [visibleSteps]);

  // 自动跟随当前高亮步
  useEffect(() => {
    if (!autoFollow || activeHighlightIndex === null) return;
    const el = listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${activeHighlightIndex}"] .tl-step`);
    if (!el) return;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [autoFollow, activeHighlightIndex]);

  const handleRowKeyDown = (e: KeyboardEvent<HTMLButtonElement>, stepIndex: number) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onSelectStep(null);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const pos = visibleSteps.findIndex((s) => s.stepIndex === stepIndex);
    if (pos < 0) return;
    const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    const next = visibleSteps[Math.max(0, Math.min(visibleSteps.length - 1, pos + delta))];
    if (!next) return;
    listWrapRef.current?.querySelector<HTMLButtonElement>(`[data-step="${next.stepIndex}"] .tl-step`)?.focus();
  };

  const scrollToActiveRow = () => {
    if (activeHighlightIndex === null) return;
    if (hiddenSelectedItem) onFilterChange('all');
    requestAnimationFrame(() => {
      const el = listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${activeHighlightIndex}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };

  const lastStep = orderedSteps[orderedSteps.length - 1] ?? null;
  const landingEndSec = timeline.timelineSeries?.landingEndSec ?? effectiveEndSec;
  const hasHorizonExt = effectiveEndSec > landingEndSec + 0.5;
  const groups = useMemo(() => villagerGroups(timeline), [timeline]);
  const sameTickByGroup = useMemo(() => {
    const map = new Map<string, SandboxOrderedStepItem[]>();
    for (const item of orderedSteps) {
      const arr = map.get(item.sameTickGroupKey);
      if (arr) arr.push(item);
      else map.set(item.sameTickGroupKey, [item]);
    }
    return map;
  }, [orderedSteps]);

  return (
    <div
      ref={listWrapRef}
      className="sbx-steps-wrap"
      data-testid="sbx-step-list"
      onWheel={() => {
        if (autoFollow) onAutoFollowChange(false);
      }}
    >
      <div className="sbx-steps-toolbar">
        <div className="sbx-filter-seg" role="radiogroup" aria-label="步骤筛选" onKeyDown={radioKeyboard}>
          {(
            [
              { id: 'all', label: '全部步骤' },
              { id: 'key', label: '只看关键节点' },
            ] as const
          ).map((opt) => {
            const on = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className={`sbx-filter-btn${on ? ' is-on' : ''}`}
                data-testid={`sbx-filter-${opt.id}`}
                onClick={() => onFilterChange(opt.id)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <div className="sbx-toolbar-right">
          <button
            type="button"
            role="switch"
            aria-checked={autoFollow}
            className={`sbx-follow-switch${autoFollow ? ' is-on' : ''}`}
            data-testid="sbx-autofollow-switch"
            onClick={() => onAutoFollowChange(!autoFollow)}
          >
            <span>自动跟随</span>
          </button>
          {!autoFollow && activeHighlightIndex !== null && (
            <button type="button" className="sbx-return-row-btn num nw" onClick={scrollToActiveRow}>
              回到第 {activeHighlightIndex + 1} 步
            </button>
          )}
        </div>
      </div>

      {hiddenSelectedItem && (
        <div className="sbx-hidden-step-bar" data-testid="sbx-hidden-step-bar">
          <span>
            第 <span className="num nw">{hiddenSelectedItem.displayStepNo}</span> 步已隐藏
          </span>
          <button
            type="button"
            className="sbx-reveal-hidden-btn"
            data-testid="sbx-reveal-hidden-btn"
            onClick={() => {
              onFilterChange('all');
              requestAnimationFrame(() => {
                listWrapRef.current
                  ?.querySelector<HTMLElement>(`[data-step="${hiddenSelectedItem.stepIndex}"] .tl-step`)
                  ?.scrollIntoView({ block: 'center' });
              });
            }}
          >
            显示这一步
          </button>
        </div>
      )}

      {ageGroups.map((grp) => (
        <section key={grp.age} className="sbx-age-group" aria-label={AGE_FULL_ZH[grp.age]}>
          <h4 className="sbx-age-group-title">{AGE_FULL_ZH[grp.age]}</h4>
          <ol className="tl-steps" aria-label={`${AGE_FULL_ZH[grp.age]}步骤`}>
            {grp.items.map((item) => {
              const i = item.stepIndex;
              const st = order.steps[i]!;
              const s = timeline.steps[i]!;
              const isSelected = selectedStepIndex === i;
              const isCurrentHighlight = activeHighlightIndex === i;
              const siblings = item.sameTickTotal > 1 ? (sameTickByGroup.get(item.sameTickGroupKey) ?? []) : [];

              return (
                <li
                  key={i}
                  data-step={i}
                  data-start-at={item.startAtSec}
                  data-same-tick-group={item.sameTickGroupKey}
                  className={`${badSteps.has(i) ? 'is-bad' : ''}${isSelected ? ' is-sel' : ''}${isCurrentHighlight && !isSelected ? ' is-cur' : ''}`}
                  data-selected={isSelected ? 'true' : undefined}
                >
                  <button
                    type="button"
                    className="tl-step"
                    onKeyDown={(e) => handleRowKeyDown(e, i)}
                    onClick={() => onSelectStep(isSelected ? null : i)}
                    aria-expanded={isSelected}
                  >
                    <span className="tl-num i">{item.displayStepNo}</span>
                    <span className="tl-num t" data-time>
                      {formatSandboxClock(item.startAtSec)}
                    </span>
                    <span className="n">
                      {noteParts(st.note ?? '', st.houseText, timeline.noHouses).map((x, k) =>
                        x.skip ? (
                          <span key={k} className="tl-skip" data-t="house-skip">
                            <s>
                              <NumUnitText text={x.text} />
                            </s>
                            <span className="tl-no-need">匈奴不需要</span>
                          </span>
                        ) : (
                          <span key={k}>
                            <NumUnitText text={x.text} />
                          </span>
                        ),
                      )}
                      {item.sameTickTotal > 1 && (
                        <span className="sbx-same-tick-badge num nw" data-testid={`sbx-same-tick-badge-${i}`}>
                          同刻 {item.sameTickPos}/{item.sameTickTotal}
                        </span>
                      )}
                      {depletedSteps?.goldStep === i && (
                        <span className="tl-mine-depleted-badge nw" data-t="mine-depleted-gold">
                          {depletedSteps.enclosedKind === 'forest_choke'
                            ? '主空地金耗尽'
                            : depletedSteps.isOpenMap || depletedSteps.enclosedKind === 'open'
                              ? '主金耗尽'
                              : '墙内金耗尽'}
                        </span>
                      )}
                      {depletedSteps?.stoneStep === i && (
                        <span className="tl-mine-depleted-badge nw" data-t="mine-depleted-stone">
                          {depletedSteps.enclosedKind === 'forest_choke'
                            ? '主空地石耗尽'
                            : depletedSteps.isOpenMap || depletedSteps.enclosedKind === 'open'
                              ? '主石耗尽'
                              : '墙内石耗尽'}
                        </span>
                      )}
                    </span>
                    {s.anomalies.length > 0 && (
                      <span className="r">
                        <RowSegs
                          segs={rowSegments(s.anomalies, s.researchAt !== undefined ? { from: s.startAt, to: s.researchAt } : undefined)}
                          tOut={v.tOut}
                        />
                      </span>
                    )}
                  </button>

                  {isSelected && (
                    <div role="region" aria-label={`第 ${item.displayStepNo} 步详情`} className="tl-detail sbx-step-detail">
                      {i === 0 && openingLedger && <OpeningLedgerSection ledger={openingLedger} core={core} />}

                      {siblings.length > 1 && (
                        <div className="sbx-detail-sametick" data-testid="sbx-detail-sametick">
                          <span>
                            同刻共 <span className="num nw">{siblings.length}</span> 步。切步只换明细，余额已含本刻全部收支。
                          </span>
                          <div className="sbx-same-tick-btns">
                            {siblings.map((sib) => (
                              <button
                                key={sib.stepIndex}
                                type="button"
                                className={`sbx-sib-btn num nw${sib.stepIndex === i ? ' is-on' : ''}`}
                                aria-pressed={sib.stepIndex === i}
                                onClick={() => onSelectStep(sib.stepIndex)}
                              >
                                第 {sib.displayStepNo} 步
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 独立子事件定位芯片：点击只改全局时刻 t，不切行 */}
                      {item.subEvents.length > 0 && (
                        <div className="sbx-subevents" role="group" aria-label="步骤子事件时刻">
                          {item.subEvents.map((ev) => {
                            const clock = formatSandboxClock(ev.atSec);
                            const isAt = Math.abs(currentSec - ev.atSec) <= 0.05;
                            return ev.withinRange ? (
                              <button
                                key={`${ev.kind}-${ev.atTenth}`}
                                type="button"
                                className={`sbx-subev-btn${isAt ? ' is-on' : ''}`}
                                data-subev-kind={ev.kind}
                                aria-pressed={isAt}
                                onClick={() => onSeekKeepStep(ev.atSec, `已定位第 ${item.displayStepNo} 步${ev.labelZh}，${clock}`)}
                              >
                                <span>{ev.labelZh}</span> <span className="num nw">{clock}</span>
                              </button>
                            ) : (
                              <span key={`${ev.kind}-${ev.atTenth}`} className="sbx-subev-btn is-out">
                                {ev.labelZh} <span className="num nw">{clock}</span>（超出观察期）
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* 四段收支分离：步骤开始 / 待付及缺口 / 已付 / 当前可用 */}
                      <div className="sbx-step-finance" data-testid="sbx-step-finance">
                        <div className="sbx-fin-row" data-testid="sbx-fin-start">
                          <span className="sbx-fin-key">步骤开始（{formatSandboxClock(item.startAtSec)}）</span>
                          <span className="sbx-fin-vals">
                            {RES4.map((r) => (
                              <span key={r} className="num nw">
                                {RES_ZH[r]} {fmtStockInt(item.preStock[r])}
                              </span>
                            ))}
                          </span>
                        </div>

                        {item.actions.length === 0 ? (
                          <p className="sbx-fin-empty">本步没有独立支出。</p>
                        ) : (
                          item.actions.map((act) => {
                            const isPaidAtCurrent = act.paidAt !== null && act.paidAt <= currentSec + EPS;
                            if (!isPaidAtCurrent) {
                              const deficits = RES4.map((r) => ({ res: r, diff: Math.max(0, act.cost[r] - currentStock[r]) })).filter(
                                (d) => d.diff > 1e-9,
                              );
                              const paidClock = act.paidAt !== null ? formatSandboxClock(act.paidAt) : null;
                              const verb = act.kind === 'build' ? '放地基' : '付款';
                              return (
                                <div key={act.actionIndex} className="sbx-fin-block is-pending" data-testid="sbx-fin-pending">
                                  <div className="sbx-fin-row">
                                    <span className="sbx-fin-key">待付</span>
                                    <span className="sbx-fin-vals">
                                      {deficits.length === 0 && paidClock ? (
                                        <span>
                                          待付（资源已足，将于 <span className="num nw">{paidClock}</span> {verb}）
                                        </span>
                                      ) : deficits.length > 0 ? (
                                        <span>
                                          尚差{' '}
                                          {deficits.map((d, di) => (
                                            <span key={d.res} className="num nw">
                                              {di > 0 ? ' · ' : ''}
                                              {RES_ZH[d.res]} {fmtShortfall(d.diff)}（不足）
                                            </span>
                                          ))}
                                        </span>
                                      ) : (
                                        <span>等待前置条件或人口就绪</span>
                                      )}
                                    </span>
                                  </div>
                                  {act.paidAt !== null && act.paidAt <= effectiveEndSec + EPS && (
                                    <button
                                      type="button"
                                      className="sbx-pay-jump-btn"
                                      data-testid="sbx-jump-paid-btn"
                                      onClick={() =>
                                        onSeekKeepStep(act.paidAt!, `已定位第 ${item.displayStepNo} 步实付时刻 ${formatSandboxClock(act.paidAt!)}`)
                                      }
                                    >
                                      <span>
                                        待付 · 定位实付 <span className="num nw">{formatSandboxClock(act.paidAt)}</span>
                                      </span>
                                      <Icon name="arrow-right" />
                                    </button>
                                  )}
                                </div>
                              );
                            }

                            const evs = item.cashflowEvents.filter((e) => act.cashflowSeqs.includes(e.seq));
                            return (
                              <div key={act.actionIndex} className="sbx-fin-block is-paid" data-testid="sbx-fin-paid">
                                <div className="sbx-fin-row">
                                  <span className="sbx-fin-key">已付</span>
                                  <span className="sbx-fin-note">
                                    已支付，完成时不再扣费。
                                    {act.kind === 'train' ? '付款后按产线排队，训练完成才计入已成军。' : ''}
                                  </span>
                                </div>
                                {evs.map((ev) => (
                                  <div key={ev.seq} className="sbx-paid-ev">
                                    <span className="num nw">{formatSandboxClock(ev.atSec)}</span>
                                    <span>{formatCashflowLabel(ev.labelZh, core)}</span>
                                    {RES4.filter((r) => Math.abs(ev.delta[r]) > 1e-6).map((r) => (
                                      <span key={r} className="num nw">
                                        {RES_ZH[r]} {fmtStockInt(ev.before[r])} 至 {fmtStockInt(ev.after[r])}（
                                        {ev.delta[r] > 0 ? `+${fmtStockInt(ev.delta[r])}` : fmtStockInt(ev.delta[r])}）
                                      </span>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            );
                          })
                        )}

                        <div className="sbx-fin-row is-current" data-testid="sbx-fin-current">
                          <span className="sbx-fin-key">当前可用（{formatSandboxClock(currentSec)} 结算后）</span>
                          <span className="sbx-fin-vals">
                            {RES4.map((r) => (
                              <span key={r} className="num nw">
                                {RES_ZH[r]} {fmtStockInt(currentStock[r])}
                              </span>
                            ))}
                          </span>
                        </div>
                      </div>

                      <div className="sbx-detail-meta">
                        <span>
                          人口 <b className="tl-num">{s.pop.used}/{s.pop.cap}</b>
                        </span>
                        <span>
                          步始分民：食 <b className="tl-num">{item.stepVillagers.food}</b> · 木 <b className="tl-num">{item.stepVillagers.wood}</b> · 金{' '}
                          <b className="tl-num">{item.stepVillagers.gold}</b> · 石 <b className="tl-num">{item.stepVillagers.stone}</b> · 建造{' '}
                          <b className="tl-num">{item.stepVillagers.build}</b>
                        </span>
                      </div>

                      {stepEntities(st).length > 0 && (
                        <div className="tl-entities">
                          {stepEntities(st).map((ref) => (
                            <Link className="ulink" key={`${ref.kind}-${ref.id}`} to={`/${ref.kind}/${ref.id}`}>
                              {(ref.kind === 'unit'
                                ? core.unitById[ref.id]
                                : ref.kind === 'tech'
                                  ? core.techById[ref.id]
                                  : core.buildingById[ref.id])?.zh ?? `${ref.kind} ${ref.id}`}
                            </Link>
                          ))}
                        </div>
                      )}

                      {rowSegments(s.anomalies, s.researchAt !== undefined ? { from: s.startAt, to: s.researchAt } : undefined).length >
                        ROW_SEG_MAX && (
                        <span className="note" data-t="seg-all">
                          {rowSegments(s.anomalies, s.researchAt !== undefined ? { from: s.startAt, to: s.researchAt } : undefined)
                            .map((x) => segLabel(x, v.tOut))
                            .join('；')}
                        </span>
                      )}
                      {s.anomalies
                        .filter((a) => a.type === 'prereq_wait')
                        .map((a, k) => (
                          <span key={`pre-${k}`} className="note" data-t="prereq-detail">
                            <NumUnitText text={prereqDetail(a)} />
                          </span>
                        ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      {lastStep && effectiveEndSec > lastStep.startAtSec + EPS && (
        <section className="sbx-tail-section" data-testid="sbx-post-steps-tail">
          <h4>末步已开始 · 在途与延展段</h4>
          <p className="note">
            第 <span className="num nw">{lastStep.displayStepNo}</span> 步始于 <span className="num nw">{formatSandboxClock(lastStep.startAtSec)}</span>
            {hasHorizonExt ? (
              <>
                ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
                <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段（继续更新生产与经济，不补造清单行）。
              </>
            ) : (
              <>
                ，至 <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 完成剩余在途建造与训练。
              </>
            )}
          </p>
        </section>
      )}

      <details className="tl-extra-controls">
        <summary>时间线分段、操作与村民生产</summary>
        <TimelineSegmentList v={v} tl={timeline} />
        <section className="tl-villagers" aria-label="村民生产分段">
          {groups
            .filter((g) => g.length > 1)
            .map((g, gi) => (
              <details key={`${g[0]!.from}-${g[0]!.tcSlot ?? 0}-${gi}`}>
                <summary>
                  村民 <span className="nw">×{g.length}</span> ·{' '}
                  <span className="nw">
                    约 {mmss(g[0]!.from)}–{mmss(g.at(-1)!.to)}
                  </span>
                </summary>
                <ol>
                  {g.map((event, idx) => (
                    <li key={`${event.from}-${event.to}-${event.tcSlot ?? 0}-${idx}`}>
                      <button type="button" onClick={() => onSelectStep(event.step)}>
                        村民 {idx + 1} · <span className="nw">约 {mmss(event.from)}–{mmss(event.to)}</span> · 第 {event.step + 1} 步
                      </button>
                    </li>
                  ))}
                </ol>
              </details>
            ))}
        </section>
      </details>
    </div>
  );
}
