/**
 * 「步骤清单」页签左栏主内容：
 * 按开始时已达时代分组、全部/关键节点筛选、同刻多步标识、四段收支分离（步骤开始/待付及缺口/已付/当前可用）、
 * 独立子事件定位与首步开局收支对账（完整保留开局收支组件）。
 */
import { useMemo, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildTimeline, OpeningLedgerSummary, Res, Stock } from '../../../domain/buildSim';
import type { EnclosedKind } from '../../../domain/mapModelTypes';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxOrderedStepItem, SandboxStepFilter } from '../../../domain/sandboxTimelineContract';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { NumUnitText } from '../NumUnitText';
import { RowSegs } from '../RowSegs';
import { TimelineSegmentList } from '../TimelineChart';
import { AGE_FULL_ZH } from '../timelineChartModel';
import { stepEntities, villagerGroups } from '../timelineFollowups';
import { mmss, noteParts, prereqDetail, ROW_SEG_MAX, rowSegments, segLabel, type TimelineView } from '../timelineModel';
import { OpeningLedgerSection } from './OpeningLedgerSection';
import { formatAutoCampBuildingLabel } from './sandboxCashflowLabel';
import { SandboxStepFinance } from './SandboxStepFinance';

const EPS = 1e-6;
const RES4: readonly Res[] = ['food', 'wood', 'gold', 'stone'];
const RES_SHORT: Readonly<Record<Res, string>> = { food: '食', wood: '木', gold: '金', stone: '石' };
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');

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
  readonly currentStock: Readonly<Stock>;
  readonly openingLedger: OpeningLedgerSummary | null;
  readonly depletedSteps?: {
    readonly goldStep: number | null;
    readonly stoneStep: number | null;
    readonly isOpenMap?: boolean;
    readonly enclosedKind?: EnclosedKind;
  };
  readonly onFilterChange: (filter: SandboxStepFilter) => void;
  readonly onSelectStep: (stepIndex: number | null) => void;
  readonly onSeekKeepStep: (sec: number, announce: string) => void;
  readonly onSeekFree?: (sec: number, announce: string) => void;
  readonly onCurveAnchorRelease?: () => void;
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
    currentStock,
    openingLedger,
    depletedSteps,
    onFilterChange,
    onSelectStep,
    onSeekKeepStep,
    onSeekFree,
    onCurveAnchorRelease,
  } = props;

  const listWrapRef = useRef<HTMLDivElement | null>(null);
  const releaseCurveAnchor = () => onCurveAnchorRelease?.();
  const selectStepFromList = (stepIndex: number | null) => {
    releaseCurveAnchor();
    onSelectStep(stepIndex);
  };
  const changeFilterFromList = (next: SandboxStepFilter) => {
    releaseCurveAnchor();
    onFilterChange(next);
  };
  const seekKeepStepFromList = (sec: number, announce: string) => {
    releaseCurveAnchor();
    onSeekKeepStep(sec, announce);
  };
  const badSteps = useMemo(() => new Set(timeline.steps.filter((s) => s.anomalies.length > 0).map((s) => s.index)), [timeline.steps]);
  const visibleSteps = useMemo(() => (filter === 'key' ? orderedSteps.filter((s) => s.isKeyNode) : orderedSteps), [orderedSteps, filter]);
  const visibleIndexSet = useMemo(() => new Set(visibleSteps.map((s) => s.stepIndex)), [visibleSteps]);

  const activeHighlightIndex = selectedStepIndex ?? focusedStep?.stepIndex ?? null;
  const hiddenSelectedItem =
    activeHighlightIndex !== null && !visibleIndexSet.has(activeHighlightIndex)
      ? (orderedSteps.find((s) => s.stepIndex === activeHighlightIndex) ?? null)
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

  const handleRowKeyDown = (e: KeyboardEvent<HTMLButtonElement>, stepIndex: number) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      selectStepFromList(null);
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
    <div ref={listWrapRef} className="sbx-steps-wrap" data-testid="sbx-step-list" onWheel={releaseCurveAnchor} onTouchStart={releaseCurveAnchor}>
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
                onClick={() => changeFilterFromList(opt.id)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p className="sbx-steps-readonly-note">确定性推演结果，仅供方案分析与比较</p>
      </div>

      {filter === 'key' && (
        <div
          className={`sbx-hidden-step-bar${hiddenSelectedItem ? '' : ' is-reserved'}`}
          data-testid={hiddenSelectedItem ? 'sbx-hidden-step-bar' : undefined}
          aria-hidden={hiddenSelectedItem ? undefined : true}
        >
          <span>
            第 <span className="num nw">{hiddenSelectedItem?.displayStepNo ?? 9999}</span> 步已隐藏
          </span>
          <button
            type="button"
            className="sbx-reveal-hidden-btn"
            data-testid={hiddenSelectedItem ? 'sbx-reveal-hidden-btn' : undefined}
            tabIndex={hiddenSelectedItem ? undefined : -1}
            onClick={() => {
              if (!hiddenSelectedItem) return;
              changeFilterFromList('all');
              requestAnimationFrame(() => {
                const el = listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${hiddenSelectedItem.stepIndex}"] .tl-step`);
                el?.scrollIntoView({ block: 'center' });
                el?.focus({ preventScroll: true });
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
                    onClick={() => selectStepFromList(isSelected ? null : i)}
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
                                onClick={() => {
                                  if (!visibleIndexSet.has(sib.stepIndex)) changeFilterFromList('all');
                                  selectStepFromList(sib.stepIndex);
                                  requestAnimationFrame(() => {
                                    listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${sib.stepIndex}"] .tl-step`)?.focus({ preventScroll: true });
                                  });
                                }}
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
                                onClick={() => seekKeepStepFromList(ev.atSec, `已定位第 ${item.displayStepNo} 步${ev.labelZh}，${clock}`)}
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

                      <SandboxStepFinance
                        item={item}
                        currentSec={currentSec}
                        effectiveEndSec={effectiveEndSec}
                        currentStock={currentStock}
                        core={core}
                        onSeekKeepStep={seekKeepStepFromList}
                      />

                      <div className="sbx-detail-meta">
                        <span>
                          人口{' '}
                          <b className="tl-num">
                            {s.pop.used}/{s.pop.cap}
                          </b>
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
                              {(ref.kind === 'unit' ? core.unitById[ref.id] : ref.kind === 'tech' ? core.techById[ref.id] : core.buildingById[ref.id])?.zh ??
                                `${ref.kind} ${ref.id}`}
                            </Link>
                          ))}
                        </div>
                      )}

                      {rowSegments(s.anomalies, s.researchAt !== undefined ? { from: s.startAt, to: s.researchAt } : undefined).length > ROW_SEG_MAX && (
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

      {lastStep && effectiveEndSec > lastStep.startAtSec + EPS && (() => {
        const obs = timeline.observationTrace;
        const autoCamps = (obs?.buildings ?? [])
          .filter((b) => b.source === 'auto_camp')
          .sort((a, b) => (a.paidAt ?? Number.POSITIVE_INFINITY) - (b.paidAt ?? Number.POSITIVE_INFINITY) || a.id - b.id);
        const cfBySeq = new Map((obs?.cashflowEvents ?? []).map((e) => [e.seq, e]));
        return (
          <section className="sbx-tail-section" data-testid="sbx-post-steps-tail">
            <h4>末步已开始 · 在途与延展段</h4>
            <p className="note">
              第 <span className="num nw">{lastStep.displayStepNo}</span> 步始于 <span className="num nw">{formatSandboxClock(lastStep.startAtSec)}</span>
              {hasHorizonExt ? (
                autoCamps.length > 0 ? (
                  <>
                    ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
                    <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段。自动增营不另编步骤。
                  </>
                ) : (
                  <>
                    ，实际开局落地 <span className="num nw">{formatSandboxClock(landingEndSec)}</span>，此后至{' '}
                    <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 为延展段（继续更新生产与经济，不补造清单行）。
                  </>
                )
              ) : (
                <>
                  ，至 <span className="num nw">{formatSandboxClock(effectiveEndSec)}</span> 完成剩余在途建造与训练。
                </>
              )}
            </p>
            {autoCamps.length > 0 && (
              <ul className="sbx-ext-camp-list" data-testid="sbx-ext-camp-list">
                {autoCamps.map((b) => {
                  const fullLabel = formatAutoCampBuildingLabel(b.buildingId, b.campTask, core, true);
                  const missingRecord = !obs?.ledgerComplete || b.paidAt === null || !Number.isFinite(b.paidAt);
                  const paidClock = !missingRecord ? formatSandboxClock(b.paidAt!) : null;
                  const costs: Partial<Record<Res, number>> = {};
                  for (const seq of b.cashflowSeqs ?? []) {
                    const ev = cfBySeq.get(seq);
                    if (!ev) continue;
                    for (const r of RES4) {
                      if (ev.delta[r] < -EPS) costs[r] = (costs[r] ?? 0) + -ev.delta[r];
                    }
                  }
                  const costItems = RES4.filter((r) => (costs[r] ?? 0) > EPS).map((r) => ({ res: r, amount: costs[r]! }));
                  const costDesc = costItems.map((c) => `-${fmtInt(c.amount)} ${RES_SHORT[c.res]}`).join(' ');
                  const stillBuilding = !missingRecord && (b.doneAt === null || b.doneAt > effectiveEndSec + EPS);
                  const doneClock = !missingRecord && !stillBuilding && b.doneAt !== null ? formatSandboxClock(b.doneAt) : null;
                  return (
                    <li key={b.id} className="sbx-ext-camp-row" data-testid="sbx-ext-camp-row">
                      {paidClock !== null ? (
                        <button
                          type="button"
                          className="sbx-ev-time-btn num nw"
                          data-testid="sbx-ext-camp-time-btn"
                          aria-label={`定位至 ${paidClock} ${fullLabel}${costDesc ? ` ${costDesc}` : ''}`}
                          onClick={() => {
                            releaseCurveAnchor();
                            if (onSeekFree) onSeekFree(b.paidAt!, `已定位至 ${paidClock} ${fullLabel}`);
                            else onSeekKeepStep(b.paidAt!, `已定位至 ${paidClock} ${fullLabel}`);
                          }}
                        >
                          {paidClock}
                        </button>
                      ) : (
                        <span className="sbx-ext-camp-time-missing num nw">缺记录</span>
                      )}
                      <span className="sbx-ext-camp-label">{fullLabel}</span>
                      {costItems.length > 0 && (
                        <span className="sbx-ext-camp-costs">
                          {costItems.map((c) => (
                            <span key={c.res} className="sbx-ext-camp-cost num nw is-spend">
                              -{fmtInt(c.amount)} {RES_SHORT[c.res]}
                            </span>
                          ))}
                        </span>
                      )}
                      <span className="sbx-ext-camp-status">
                        {missingRecord ? (
                          '完工时间缺记录'
                        ) : stillBuilding ? (
                          '终点仍在施工'
                        ) : (
                          <>
                            <span className="num nw">{doneClock}</span> 完工
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })()}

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
                      <button type="button" onClick={() => selectStepFromList(event.step)}>
                        村民 {idx + 1} ·{' '}
                        <span className="nw">
                          约 {mmss(event.from)}–{mmss(event.to)}
                        </span>{' '}
                        · 第 {event.step + 1} 步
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
