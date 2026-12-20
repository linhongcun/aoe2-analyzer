/** 「步骤清单」页签左栏主内容：按开始时代分组、筛选、同刻多步、收支分离、子事件定位与首步开局对账。 */
import { useMemo, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { Core } from '../../../data';
import type { BuildOrder } from '../../../domain/buildOrder';
import type { BuildTimeline, OpeningLedgerSummary, Stock } from '../../../domain/buildSim';
import type { EnclosedKind } from '../../../domain/mapModelTypes';
import { formatSandboxClock } from '../../../domain/sandboxDuelCore';
import type { SandboxOrderedStepItem, SandboxStepFilter } from '../../../domain/sandboxTimelineContract';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { NumUnitText } from '../NumUnitText';
import { RowSegs } from '../RowSegs';
import { TimelineSegmentList } from '../TimelineChart';
import { AGE_FULL_ZH } from '../timelineChartModel';
import { stepEntities, villagerGroups } from '../timelineFollowups';
import { mmss, noteParts, prereqDetail, RES_ZH, ROW_SEG_MAX, rowSegments, segLabel, type TimelineView } from '../timelineModel';
import { OpeningLedgerSection } from './OpeningLedgerSection';
import { SandboxExtensionEventsList } from './SandboxExtensionEventsList';
import { SandboxStepFinance } from './SandboxStepFinance';

const EPS = 1e-6;
const FILTER_OPTIONS: readonly { readonly id: SandboxStepFilter; readonly label: string }[] = [
  { id: 'all', label: '全部步骤' },
  { id: 'key', label: '只看关键节点' },
];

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
  readonly depletedSteps?: { readonly goldStep: number | null; readonly stoneStep: number | null; readonly isOpenMap?: boolean; readonly enclosedKind?: EnclosedKind };
  readonly onFilterChange: (filter: SandboxStepFilter) => void;
  readonly onSelectStep: (stepIndex: number | null) => void;
  readonly onSeekKeepStep: (sec: number, announce: string) => void;
  readonly onSeekFree?: (sec: number, announce: string) => void;
  readonly onCurveAnchorRelease?: () => void;
}

function mineDepletedLabel(kind: 'gold' | 'stone', depleted: NonNullable<SandboxStepListProps['depletedSteps']>): string {
  const res = kind === 'gold' ? '金' : '石';
  if (depleted.enclosedKind === 'forest_choke') return `主空地${res}耗尽`;
  return depleted.isOpenMap || depleted.enclosedKind === 'open' ? `主${res}耗尽` : `墙内${res}耗尽`;
}

export function SandboxStepList(props: SandboxStepListProps) {
  const { order, timeline, v, core, orderedSteps, currentSec, effectiveEndSec, selectedStepIndex, focusedStep, filter, currentStock, openingLedger, depletedSteps, onFilterChange, onSelectStep, onSeekKeepStep, onSeekFree, onCurveAnchorRelease } = props;
  const listWrapRef = useRef<HTMLDivElement | null>(null);
  const releaseCurveAnchor = () => onCurveAnchorRelease?.();
  const selectStep = (idx: number | null) => { releaseCurveAnchor(); onSelectStep(idx); };
  const changeFilter = (next: SandboxStepFilter) => { releaseCurveAnchor(); onFilterChange(next); };
  const seekKeepStep = (sec: number, announce: string) => { releaseCurveAnchor(); onSeekKeepStep(sec, announce); };

  const badSteps = useMemo(() => new Set(timeline.steps.filter((s) => s.anomalies.length > 0).map((s) => s.index)), [timeline.steps]);
  const visibleSteps = useMemo(() => (filter === 'key' ? orderedSteps.filter((s) => s.isKeyNode) : orderedSteps), [orderedSteps, filter]);
  const visibleIndexSet = useMemo(() => new Set(visibleSteps.map((s) => s.stepIndex)), [visibleSteps]);
  const activeHighlightIndex = selectedStepIndex ?? focusedStep?.stepIndex ?? null;
  const hiddenSelected = activeHighlightIndex !== null && !visibleIndexSet.has(activeHighlightIndex) ? (orderedSteps.find((s) => s.stepIndex === activeHighlightIndex) ?? null) : null;

  const ageGroups = useMemo(() => {
    const out: { age: 1 | 2 | 3 | 4; items: SandboxOrderedStepItem[] }[] = [];
    for (const item of visibleSteps) {
      const last = out.at(-1);
      if (last && last.age === item.startAge) last.items.push(item);
      else out.push({ age: item.startAge, items: [item] });
    }
    return out;
  }, [visibleSteps]);

  const handleRowKeyDown = (e: KeyboardEvent<HTMLButtonElement>, stepIndex: number) => {
    if (e.key === 'Escape') { e.preventDefault(); selectStep(null); return; }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const pos = visibleSteps.findIndex((s) => s.stepIndex === stepIndex);
    if (pos < 0) return;
    const next = visibleSteps[Math.max(0, Math.min(visibleSteps.length - 1, pos + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1)))];
    if (next) listWrapRef.current?.querySelector<HTMLButtonElement>(`[data-step="${next.stepIndex}"] .tl-step`)?.focus();
  };

  const lastStep = orderedSteps.at(-1) ?? null;
  const landingEndSec = timeline.timelineSeries?.landingEndSec ?? effectiveEndSec;
  const groups = useMemo(() => villagerGroups(timeline), [timeline]);
  const sameTickByGroup = useMemo(() => {
    const map = new Map<string, SandboxOrderedStepItem[]>();
    for (const item of orderedSteps) (map.get(item.sameTickGroupKey) ?? map.set(item.sameTickGroupKey, []).get(item.sameTickGroupKey)!).push(item);
    return map;
  }, [orderedSteps]);

  return (
    <div ref={listWrapRef} className="sbx-steps-wrap" data-testid="sbx-step-list" onWheel={releaseCurveAnchor} onTouchStart={releaseCurveAnchor}>
      <div className="sbx-steps-toolbar">
        <div className="sbx-filter-seg" role="radiogroup" aria-label="步骤筛选" onKeyDown={radioKeyboard}>
          {FILTER_OPTIONS.map((opt) => (
            <button key={opt.id} type="button" role="radio" aria-checked={filter === opt.id} tabIndex={filter === opt.id ? 0 : -1} className={`sbx-filter-btn${filter === opt.id ? ' is-on' : ''}`} data-testid={`sbx-filter-${opt.id}`} onClick={() => changeFilter(opt.id)}>
              {opt.label}
            </button>
          ))}
        </div>
        <p className="sbx-steps-readonly-note">确定性推演结果，仅供方案分析与比较</p>
      </div>

      {filter === 'key' && (
        <div className={`sbx-hidden-step-bar${hiddenSelected ? '' : ' is-reserved'}`} data-testid={hiddenSelected ? 'sbx-hidden-step-bar' : undefined} aria-hidden={hiddenSelected ? undefined : true}>
          <span>第 <span className="num nw">{hiddenSelected?.displayStepNo ?? 9999}</span> 步已隐藏</span>
          <button
            type="button"
            className="sbx-reveal-hidden-btn"
            data-testid={hiddenSelected ? 'sbx-reveal-hidden-btn' : undefined}
            tabIndex={hiddenSelected ? undefined : -1}
            onClick={() => {
              if (!hiddenSelected) return;
              changeFilter('all');
              requestAnimationFrame(() => {
                const el = listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${hiddenSelected.stepIndex}"] .tl-step`);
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
              const isCur = activeHighlightIndex === i && !isSelected;
              const siblings = item.sameTickTotal > 1 ? (sameTickByGroup.get(item.sameTickGroupKey) ?? []) : [];
              const segs = rowSegments(s.anomalies, s.researchAt !== undefined ? { from: s.startAt, to: s.researchAt } : undefined);
              const entities = stepEntities(st);
              return (
                <li key={i} data-step={i} data-start-at={item.startAtSec} data-same-tick-group={item.sameTickGroupKey} className={`${badSteps.has(i) ? 'is-bad' : ''}${isSelected ? ' is-sel' : ''}${isCur ? ' is-cur' : ''}`} data-selected={isSelected ? 'true' : undefined}>
                  <button type="button" className="tl-step" onKeyDown={(e) => handleRowKeyDown(e, i)} onClick={() => selectStep(isSelected ? null : i)} aria-expanded={isSelected}>
                    <span className="tl-num i">{item.displayStepNo}</span>
                    <span className="tl-num t" data-time>{formatSandboxClock(item.startAtSec)}</span>
                    <span className="n">
                      {noteParts(st.note ?? '', st.houseText, timeline.noHouses).map((x, k) =>
                        x.skip ? <span key={k} className="tl-skip" data-t="house-skip"><s><NumUnitText text={x.text} /></s><span className="tl-no-need">匈奴不需要</span></span> : <span key={k}><NumUnitText text={x.text} /></span>,
                      )}
                      {item.sameTickTotal > 1 && <span className="sbx-same-tick-badge num nw" data-testid={`sbx-same-tick-badge-${i}`}>同刻 {item.sameTickPos}/{item.sameTickTotal}</span>}
                      {depletedSteps?.goldStep === i && <span className="tl-mine-depleted-badge nw" data-t="mine-depleted-gold">{mineDepletedLabel('gold', depletedSteps)}</span>}
                      {depletedSteps?.stoneStep === i && <span className="tl-mine-depleted-badge nw" data-t="mine-depleted-stone">{mineDepletedLabel('stone', depletedSteps)}</span>}
                    </span>
                    {s.anomalies.length > 0 && <span className="r"><RowSegs segs={segs} tOut={v.tOut} /></span>}
                  </button>

                  {isSelected && (
                    <div role="region" aria-label={`第 ${item.displayStepNo} 步详情`} className="tl-detail sbx-step-detail">
                      {i === 0 && openingLedger && <OpeningLedgerSection ledger={openingLedger} core={core} />}

                      {siblings.length > 1 && (
                        <div className="sbx-detail-sametick" data-testid="sbx-detail-sametick">
                          <span>同刻共 <span className="num nw">{siblings.length}</span> 步。切步只换明细，余额已含本刻全部收支。</span>
                          <div className="sbx-same-tick-btns">
                            {siblings.map((sib) => (
                              <button
                                key={sib.stepIndex}
                                type="button"
                                className={`sbx-sib-btn num nw${sib.stepIndex === i ? ' is-on' : ''}`}
                                aria-pressed={sib.stepIndex === i}
                                onClick={() => {
                                  if (!visibleIndexSet.has(sib.stepIndex)) changeFilter('all');
                                  selectStep(sib.stepIndex);
                                  requestAnimationFrame(() => listWrapRef.current?.querySelector<HTMLElement>(`[data-step="${sib.stepIndex}"] .tl-step`)?.focus({ preventScroll: true }));
                                }}
                              >
                                第 {sib.displayStepNo} 步
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {item.subEvents.length > 0 && (
                        <div className="sbx-subevents" role="group" aria-label="步骤子事件时刻">
                          {item.subEvents.map((ev) => {
                            const clock = formatSandboxClock(ev.atSec);
                            const isAt = Math.abs(currentSec - ev.atSec) <= 0.05;
                            return ev.withinRange ? (
                              <button key={`${ev.kind}-${ev.atTenth}`} type="button" className={`sbx-subev-btn${isAt ? ' is-on' : ''}`} data-subev-kind={ev.kind} aria-pressed={isAt} onClick={() => seekKeepStep(ev.atSec, `已定位第 ${item.displayStepNo} 步${ev.labelZh}，${clock}`)}>
                                <span>{ev.labelZh}</span> <span className="num nw">{clock}</span>
                              </button>
                            ) : (
                              <span key={`${ev.kind}-${ev.atTenth}`} className="sbx-subev-btn is-out">{ev.labelZh} <span className="num nw">{clock}</span>（超出观察期）</span>
                            );
                          })}
                        </div>
                      )}

                      {segs.some((x) => x.a.type === 'resource_short') && (
                        <div className="sbx-step-wait-banner" data-testid="sbx-step-wait-banner">
                          {segs
                            .filter((x) => x.a.type === 'resource_short')
                            .map((x, k) => {
                              const sec = Math.max(0, x.end - x.start);
                              const res = x.a.resource ? RES_ZH[x.a.resource] : '资源';
                              const gap = x.a.shortfall ?? '?';
                              const waitText = sec < 1 ? '不足 1 秒' : `约等 ${Math.max(1, Math.round(sec))} 秒`;
                              return (
                                <span key={k} className="num nw">
                                  本步{res}差 {gap} {waitText}
                                </span>
                              );
                            })}
                        </div>
                      )}

                      <SandboxStepFinance item={item} currentSec={currentSec} effectiveEndSec={effectiveEndSec} currentStock={currentStock} core={core} onSeekKeepStep={seekKeepStep} />

                      <div className="sbx-detail-meta">
                        <span>人口 <b className="tl-num">{s.pop.used}/{s.pop.cap}</b></span>
                        <span>
                          步始分民：食 <b className="tl-num">{item.stepVillagers.food}</b> · 木 <b className="tl-num">{item.stepVillagers.wood}</b> · 金 <b className="tl-num">{item.stepVillagers.gold}</b> · 石 <b className="tl-num">{item.stepVillagers.stone}</b> · 建造 <b className="tl-num">{item.stepVillagers.build}</b>
                        </span>
                      </div>

                      {entities.length > 0 && (
                        <div className="tl-entities">
                          {entities.map((ref) => (
                            <Link className="ulink" key={`${ref.kind}-${ref.id}`} to={`/${ref.kind}/${ref.id}`}>
                              {(ref.kind === 'unit' ? core.unitById[ref.id] : ref.kind === 'tech' ? core.techById[ref.id] : core.buildingById[ref.id])?.zh ?? `${ref.kind} ${ref.id}`}
                            </Link>
                          ))}
                        </div>
                      )}

                      {segs.length > ROW_SEG_MAX && <span className="note" data-t="seg-all">{segs.map((x) => segLabel(x, v.tOut)).join('；')}</span>}
                      {s.anomalies.filter((a) => a.type === 'prereq_wait').map((a, k) => <span key={`pre-${k}`} className="note" data-t="prereq-detail"><NumUnitText text={prereqDetail(a)} /></span>)}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      {lastStep && effectiveEndSec > lastStep.startAtSec + EPS && (
        <SandboxExtensionEventsList
          timeline={timeline}
          core={core}
          lastStep={lastStep}
          hasHorizonExt={effectiveEndSec > landingEndSec + 0.5}
          landingEndSec={landingEndSec}
          effectiveEndSec={effectiveEndSec}
          releaseCurveAnchor={releaseCurveAnchor}
          onSeekFree={onSeekFree}
          onSeekKeepStep={onSeekKeepStep}
        />
      )}

      <details className="tl-extra-controls">
        <summary>时间线分段、操作与村民生产</summary>
        <TimelineSegmentList v={v} tl={timeline} />
        <section className="tl-villagers" aria-label="村民生产分段">
          {groups.filter((g) => g.length > 1).map((g, gi) => (
            <details key={`${g[0]!.from}-${g[0]!.tcSlot ?? 0}-${gi}`}>
              <summary>村民 <span className="nw">×{g.length}</span> · <span className="nw">约 {mmss(g[0]!.from)}–{mmss(g.at(-1)!.to)}</span></summary>
              <ol>
                {g.map((ev, idx) => (
                  <li key={`${ev.from}-${ev.to}-${ev.tcSlot ?? 0}-${idx}`}>
                    <button type="button" onClick={() => selectStep(ev.step)}>村民 {idx + 1} · <span className="nw">约 {mmss(ev.from)}–{mmss(ev.to)}</span> · 第 {ev.step + 1} 步</button>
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
