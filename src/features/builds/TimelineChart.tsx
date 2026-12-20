/** 沙盘单方案多维度实算曲线图主容器：维度形态栏、SVG 曲线、跨维实时读数条、交互图例与估算说明。 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { findTimelineSeriesSampleAt, type BuildTimeline } from '../../domain/buildSim';
import { timelineBottleneckLayout } from '../../domain/buildTimelineLayout';
import { resolveActiveStepAt } from '../../domain/sandboxReadingModel';
import type { SandboxOrderedStepItem } from '../../domain/sandboxTimelineContract';
import { Icon } from '../../shared/ui/Icon';
import { radioKeyboard } from '../../shared/ui/radioKeyboard';
import { resolveSandboxWaitHint } from './custom/sandboxWaitHint';
import './custom/sandboxExtras.css';
import './custom/sandboxTimelineView.css';
import { NumUnitText } from './NumUnitText';
import { TimelineChartReadout } from './TimelineChartReadout';
import { TimelineChartSvg, type ChartKeyAction } from './TimelineChartSvg';
import {
  analyzeSeriesFeatures,
  CHART_DIMS,
  fallbackTimelineSeriesFromSteps,
  findContextBottleneck,
  findContextHarassWindows,
  formatSrLiveAnnouncement,
  getAvailableSeries,
  getFiniteAges,
  resolveDefaultCursor,
  TOTAL_VILS_SERIES,
  VILLAGER_SHAPES,
  type ChartDim,
  type ChartSeriesSpec,
  type VillagerShape,
} from './timelineChartModel';
import { mmss, RES_ZH, type RowKey, type TimelineView } from './timelineModel';
import { enumerateNonGatherMeasureStates, enumerateTimelineContextMeasureStates } from './timelineReadoutModel';

const ROWS: { key: RowKey; zh: string }[] = [
  { key: 'tc', zh: '城镇中心' },
  { key: 'food', zh: RES_ZH.food },
  { key: 'wood', zh: RES_ZH.wood },
  { key: 'gold', zh: RES_ZH.gold },
  { key: 'stone', zh: RES_ZH.stone },
  { key: 'military', zh: '军事' },
];
const EMPTY_HIDDEN: Record<ChartDim, readonly string[]> = { villagers: [], stock: [], pop: [], gathered: [] };
const BENGALI_AGE: Record<number, string> = { 101: '封建', 102: '城堡', 103: '帝王' };

export function TimelineSegmentList({ v, tl }: { v: TimelineView; tl?: BuildTimeline }) {
  const harassWindows = tl?.harassmentReport?.windows ?? [];
  return (
    <ul className="tl-segment-list ds-grid-sm" aria-label="全部时间线分段">
      {ROWS.filter((row) => row.key !== 'stone' || v.rows.stone.length > 0).flatMap((row) =>
        v.rows[row.key].map((segment, index) => (
          <li key={`${row.key}-${index}`}>
            {row.zh}{' '}
            <span className="nw">
              <NumUnitText text={segment.label} />
              {['food', 'wood', 'gold'].includes(row.key) && '人'}
            </span>
            {!segment.label.includes(`约 ${mmss(segment.from)}–${mmss(segment.to)}`) && (
              <>
                {' · 约 '}
                <span className="num nw">{mmss(segment.from)}</span> 到 <span className="num nw">{mmss(segment.to)}</span>
              </>
            )}
          </li>
        )),
      )}
      {harassWindows.map((w) => (
        <li key={w.id} data-harass-seg={w.type}><NumUnitText text={w.ariaLabelZh} /></li>
      ))}
    </ul>
  );
}

function LegendSwatch({ spec }: { spec: ChartSeriesSpec }) {
  const m = spec.marker;
  return (
    <svg className="tlc-lsw" width="20" height="12" viewBox="0 0 20 12" aria-hidden="true">
      {spec.isStackBand ? (
        <rect x="1" y="2" width="18" height="8" rx="2" fill={spec.colorVar} fillOpacity="0.34" stroke={spec.colorVar} strokeWidth="1.2" />
      ) : (
        <>
          <line x1="1" y1="6" x2="19" y2="6" stroke={spec.colorVar} strokeWidth="2" strokeDasharray={spec.dash} />
          {m === 'square' && <rect x="7.5" y="3.5" width="5" height="5" fill={spec.colorVar} />}
          {m === 'diamond' && <polygon points="10,2.5 13.5,6 10,9.5 6.5,6" fill={spec.colorVar} />}
          {m === 'triangle' && <polygon points="10,2.5 13.2,8.8 6.8,8.8" fill={spec.colorVar} />}
          {m === 'hollow' && <circle cx="10" cy="6" r="3" fill="var(--color-surface)" stroke={spec.colorVar} strokeWidth="1.6" />}
          {m === 'circle' && <circle cx="10" cy="6" r="3" fill={spec.colorVar} />}
        </>
      )}
    </svg>
  );
}

export interface TimelineChartPrefs {
  readonly dim: ChartDim;
  readonly shape: VillagerShape;
  readonly showTotalVils: boolean;
  readonly hiddenByDim: Record<ChartDim, readonly string[]>;
}

export function TimelineChart({
  v,
  selectedStep,
  tl,
  showAssume,
  setShowAssume,
  chartMode = 'legacy',
  orderedSteps,
  onSelectStep,
  controlledSec,
  isControlledLocked,
  onSeekSec,
  onUnlockCursor,
  onAnnounce,
  prefs,
  onPrefsChange,
}: {
  v: TimelineView;
  selectedStep: number | null;
  tl: BuildTimeline;
  showAssume: boolean;
  setShowAssume: (value: boolean | ((old: boolean) => boolean)) => void;
  chartMode?: 'legacy' | 'custom';
  orderedSteps?: readonly SandboxOrderedStepItem[];
  onSelectStep?: (step: number) => void;
  controlledSec?: number;
  isControlledLocked?: boolean;
  onSeekSec?: (sec: number) => void;
  onUnlockCursor?: () => void;
  onAnnounce?: (text: string) => void;
  prefs?: TimelineChartPrefs;
  onPrefsChange?: (next: TimelineChartPrefs) => void;
}) {
  const scopeKey = chartMode === 'custom' ? 'custom' : tl.buildId;
  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey);
  const [localPrefs, setLocalPrefs] = useState<TimelineChartPrefs>({ dim: 'villagers', shape: 'step', showTotalVils: true, hiddenByDim: EMPTY_HIDDEN });
  const [preview, setPreview] = useState<{ readonly sec: number; readonly kind: 'hover' | 'drag' } | null>(null);
  const [lockedSec, setLockedSec] = useState<number | null>(null);
  const [whiteboardHint, setWhiteboardHint] = useState(false);
  const [srLive, setSrLive] = useState('');
  const svgWrapRef = useRef<HTMLDivElement | null>(null);
  const handleSvgWrapRef = useCallback((el: HTMLDivElement | null) => {
    svgWrapRef.current = el;
  }, []);

  const curPrefs = prefs ?? localPrefs;
  const { dim, shape, showTotalVils, hiddenByDim } = curPrefs;
  const updatePrefs = (patch: Partial<TimelineChartPrefs>) => {
    const next: TimelineChartPrefs = { ...curPrefs, ...patch };
    if (onPrefsChange) onPrefsChange(next);
    else setLocalPrefs(next);
  };

  if (prevScopeKey !== scopeKey) {
    setPrevScopeKey(scopeKey);
    if (!prefs) setLocalPrefs({ dim: 'villagers', shape: 'step', showTotalVils: true, hiddenByDim: EMPTY_HIDDEN });
    setPreview(null);
    setLockedSec(null);
    setWhiteboardHint(false);
    setSrLive('');
  }

  const series = useMemo(() => tl.timelineSeries ?? fallbackTimelineSeriesFromSteps(tl, v), [tl, v]);
  const features = useMemo(() => analyzeSeriesFeatures(series.samples), [series.samples]);
  const availableSeries = useMemo(() => getAvailableSeries(dim, shape, features), [dim, shape, features]);
  const effectiveVisible = useMemo(() => {
    const hiddenSet = new Set(hiddenByDim[dim]);
    const filtered = availableSeries.filter((s) => !hiddenSet.has(s.id));
    return filtered.length > 0 ? filtered : availableSeries;
  }, [availableSeries, hiddenByDim, dim]);
  const effectiveVisibleIds = useMemo(() => new Set(effectiveVisible.map((s) => s.id)), [effectiveVisible]);

  const isControlled = controlledSec !== undefined && Boolean(onSeekSec);
  const effectiveLockedSec = isControlled ? (isControlledLocked ? controlledSec : null) : lockedSec !== null && lockedSec <= series.endSec + 1e-6 ? lockedSec : null;
  const effectivePreviewSec = preview !== null && preview.sec <= series.endSec + 1e-6 ? preview.sec : null;
  const defaultCursor = useMemo(() => resolveDefaultCursor(v, series), [v, series]);
  const activeSec = isControlled ? (effectivePreviewSec ?? effectiveLockedSec ?? controlledSec!) : (effectivePreviewSec ?? effectiveLockedSec ?? defaultCursor.sec);
  const cursorMode: 'default' | 'hover' | 'drag' | 'locked' = effectivePreviewSec !== null && preview ? preview.kind : effectiveLockedSec !== null ? 'locked' : 'default';

  const activeSample = useMemo(() => findTimelineSeriesSampleAt(series.samples, activeSec) ?? series.samples[0]!, [series.samples, activeSec]);
  const { tagged, merged } = useMemo(() => timelineBottleneckLayout(v.bottlenecks, v.top), [v.bottlenecks, v.top]);
  const harassWindows = useMemo(() => tl.harassmentReport?.windows ?? [], [tl.harassmentReport]);
  const contextBn = useMemo(() => findContextBottleneck(v, activeSec), [v, activeSec]);
  const liveWaitHint = useMemo(() => {
    if (!orderedSteps) return undefined;
    const isPreviewing = effectivePreviewSec !== null;
    const activeStep =
      selectedStep !== null && !isPreviewing && isControlled && activeSec === controlledSec
        ? (orderedSteps.find((s) => s.stepIndex === selectedStep) ?? resolveActiveStepAt(orderedSteps, activeSec))
        : resolveActiveStepAt(orderedSteps, activeSec);
    return resolveSandboxWaitHint({ v, activeStep, orderedSteps, currentSec: activeSec, currentStock: activeSample.stock });
  }, [orderedSteps, selectedStep, effectivePreviewSec, isControlled, activeSec, controlledSec, v, activeSample.stock]);
  const contextHarass = useMemo(() => findContextHarassWindows(harassWindows, activeSec), [harassWindows, activeSec]);
  const nonGatherMeasureStates = useMemo(() => (features.hasNonGathering ? enumerateNonGatherMeasureStates(series.samples) : []), [features.hasNonGathering, series.samples]);
  const contextMeasureStates = useMemo(() => enumerateTimelineContextMeasureStates(v, harassWindows), [v, harassWindows]);
  const finiteAges = useMemo(() => getFiniteAges(v), [v]);
  const hasHorizonExt = series.endSec > series.landingEndSec + 10;
  const inHorizonTail = hasHorizonExt && activeSec > series.landingEndSec + 0.5;
  const bengali = tl.civ === 'Bengalis';

  const toggleSeries = (id: string) => {
    const isOn = effectiveVisibleIds.has(id);
    if (isOn && effectiveVisible.length <= 1) {
      setWhiteboardHint(true);
      return;
    }
    setWhiteboardHint(false);
    const nextHidden = availableSeries.filter((s) => (s.id === id ? isOn : !effectiveVisibleIds.has(s.id))).map((s) => s.id);
    updatePrefs({ hiddenByDim: { ...hiddenByDim, [dim]: nextHidden } });
  };

  const commitLock = (sec: number) => {
    setPreview(null);
    if (isControlled) onSeekSec!(sec);
    else setLockedSec(sec);
  };
  const commitUnlock = () => {
    setPreview(null);
    if (isControlled) onUnlockCursor?.();
    else setLockedSec(null);
  };
  const announceLive = (msg: string) => {
    setSrLive(msg);
    onAnnounce?.(msg);
  };

  const handleKeyStep = (action: ChartKeyAction) => {
    if (action === 'escape') {
      commitUnlock();
      announceLive('已解除时刻锁定，恢复默认里程碑读数');
      return;
    }
    const base = effectiveLockedSec ?? activeSec;
    const next =
      action === 'home' ? 0 : action === 'end' ? series.endSec : action === 'shift-left' ? Math.max(0, base - 30) : action === 'shift-right' ? Math.min(series.endSec, base + 30) : action === 'left' ? Math.max(0, base - 10) : Math.min(series.endSec, base + 10);
    const rounded = Math.round(next * 10) / 10;
    commitLock(rounded);
    const nextSample = findTimelineSeriesSampleAt(series.samples, rounded) ?? activeSample;
    announceLive(formatSrLiveAnnouncement(nextSample, findContextBottleneck(v, rounded), findContextHarassWindows(harassWindows, rounded), rounded));
  };

  const staticLegendItems: { show: boolean; cls: string; label: string; testId?: string }[] = [
    { show: finiteAges.length > 0, cls: 'is-band', label: '估算范围' },
    { show: v.bottlenecks.length > 0, cls: 'is-bad', label: '卡点' },
    { show: harassWindows.length > 0, cls: 'is-harass', label: '外部骚扰窗口', testId: 'tl-legend-harass' },
    { show: hasHorizonExt, cls: 'is-horizon', label: '纵深延展' },
    { show: Boolean(tl.bonusVillagerEvents?.length), cls: 'is-bonus', label: bengali ? '时代赠村' : '研究赠村' },
  ];

  return (
    <div className="tl-card">
      <div className="tl-chart" role="region" aria-label="时间线" data-testid="timeline-chart">
        <div className="tlc-head">
          <div className="tlc-dim-seg" role="radiogroup" aria-label="时间线曲线维度" onKeyDown={radioKeyboard}>
            {CHART_DIMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                className={`tlc-seg-btn${dim === item.id ? ' is-on' : ''}`}
                aria-checked={dim === item.id}
                tabIndex={dim === item.id ? 0 : -1}
                data-dim={item.id}
                onClick={() => {
                  updatePrefs({ dim: item.id });
                  setWhiteboardHint(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          {dim === 'villagers' && (
            <div className="tlc-sub-controls">
              <div className="tlc-shape-seg" role="radiogroup" aria-label="村民分配图表形态" onKeyDown={radioKeyboard}>
                {VILLAGER_SHAPES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    className={`tlc-seg-btn${shape === item.id ? ' is-on' : ''}`}
                    aria-checked={shape === item.id}
                    tabIndex={shape === item.id ? 0 : -1}
                    data-shape={item.id}
                    onClick={() => {
                      updatePrefs({ shape: item.id });
                      setWhiteboardHint(false);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <TimelineChartSvg
          dim={dim}
          shape={shape}
          showTotalVils={showTotalVils}
          series={series}
          visibleSeries={effectiveVisible}
          v={v}
          tl={tl}
          tagged={tagged}
          merged={merged}
          selectedStep={selectedStep}
          activeSec={activeSec}
          activeSample={activeSample}
          cursorMode={cursorMode}
          onPreviewSec={(sec, kind = 'hover') => setPreview(sec !== null && sec <= series.endSec + 1e-6 ? { sec, kind } : null)}
          onCommitSec={commitLock}
          onKeyStep={handleKeyStep}
          onWrapRef={handleSvgWrapRef}
        />

        <div className="tlc-legend-group" role="group" aria-label="曲线系列显隐">
          {availableSeries.map((spec) => {
            const on = effectiveVisibleIds.has(spec.id);
            return (
              <button key={spec.id} type="button" className={`tlc-legend-btn${on ? '' : ' is-off'}`} aria-pressed={on} data-legend-series={spec.id} onClick={() => toggleSeries(spec.id)}>
                <span className="tlc-legend-pill"><LegendSwatch spec={spec} /><span>{spec.label}</span></span>
              </button>
            );
          })}
          {dim === 'villagers' && (
            <button
              type="button"
              role="switch"
              className={`tlc-legend-btn tlc-total-switch${showTotalVils ? '' : ' is-off'}`}
              aria-checked={showTotalVils}
              data-total-vils-switch=""
              onClick={() => updatePrefs({ showTotalVils: !showTotalVils })}
            >
              <span className="tlc-total-sep" aria-hidden="true" />
              <span className="tlc-legend-pill"><LegendSwatch spec={TOTAL_VILS_SERIES} /><span>总村民线</span></span>
            </button>
          )}
        </div>

        {whiteboardHint && <p className="tlc-wb-hint" role="status" data-testid="tlc-wb-hint">至少保留一条曲线显示，请先开启其他系列后再隐藏当前项。</p>}

        <TimelineChartReadout
          dim={dim}
          activeSec={activeSec}
          sample={activeSample}
          features={features}
          cursorMode={cursorMode}
          defaultBadgeZh={defaultCursor.badgeZh}
          hasHorizonExt={hasHorizonExt}
          inHorizonTail={inHorizonTail}
          isTimeout={v.timeout || Number.isFinite(v.tOut)}
          contextBn={contextBn}
          liveWaitHint={liveWaitHint}
          contextHarass={contextHarass}
          nonGatherMeasureStates={nonGatherMeasureStates}
          contextMeasureStates={contextMeasureStates}
          onUnlock={() => {
            commitUnlock();
            svgWrapRef.current?.focus({ preventScroll: true });
            announceLive('已解除时刻锁定，恢复默认里程碑读数');
          }}
          onSelectStep={onSelectStep}
        />

        <div className="tlc-foot">
          <div className="tlc-static-legend">
            {staticLegendItems.filter((x) => x.show).map((x) => (
              <span key={x.label} className="tlc-static-item" data-testid={x.testId}>
                <i className={`tlc-sw ${x.cls}`} aria-hidden="true" /><span>{x.label}</span>
              </span>
            ))}
          </div>
          <button type="button" className="tl-est" onClick={() => setShowAssume((x) => !x)} aria-expanded={showAssume}>
            <Icon name="info" /><span>估算</span>
          </button>
        </div>
        <div className="sr-only" aria-live="polite" data-testid="tlc-sr-live">{srLive}</div>
      </div>

      {tl.bonusVillagerEvents && (
        <div className="tl-civ-note tl-wei-grants" role="group" aria-label={bengali ? '孟加拉时代赠送村民' : '魏研究赠送村民'}>
          <p>
            城镇中心训练：<span className="nw" data-t="paid-villager-total" data-count={tl.villagerEvents?.length ?? 0}>{tl.villagerEvents?.length ?? 0}个村民</span>
            {bengali ? '；时代赠送：' : '；研究赠送：'}
            <span className="nw" data-t="bonus-villager-total">{tl.bonusVillagerEvents.reduce((n, ev) => n + ev.count, 0)}个村民</span>
          </p>
          {!!tl.bonusVillagerEvents.length && (
            <ul>
              {tl.bonusVillagerEvents.map((ev) => (
                <li key={ev.tech} data-t="bonus-villager-event" data-at={ev.at} data-trigger={ev.trigger} data-count={ev.count}>
                  <span className="num nw">约{mmss(ev.at)}</span> {bengali ? `到达${BENGALI_AGE[ev.trigger]}时代` : '经济研究完成'}，赠送<span className="nw">{ev.count}个村民</span>； 人口
                  <span className="num nw">{ev.pop.used}/{ev.pop.cap}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {showAssume && (
        <div role="dialog" aria-label="估算说明" className="tl-assume">
          <ul>{tl.model.assumptions.map((a, i) => <li key={i}><NumUnitText text={a} /></li>)}</ul>
          <span className="note">模型版本 <span className="num nw">{tl.model.version}</span></span>
        </div>
      )}
    </div>
  );
}
