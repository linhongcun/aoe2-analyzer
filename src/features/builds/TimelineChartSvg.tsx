/**
 * 沙盘多维曲线图 · 1:1 CSS px 动态坐标 SVG 画布 + 4 叠加层 + 44px 双泳道紧凑事件微轨。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { chooseCurveXAxisTicks, formatCurveYAxisTick, layoutNonOverlappingLabels, pickNiceYMax, type LabelCandidate } from '../../domain/buildTimelineLayout';
import type { BuildTimeline, TimelineSeriesSample, TimelineSeriesTrace } from '../../domain/buildSim';
import { buildSmoothLinePath, buildStackedAreaPaths, buildStepLinePath, estimateLabelPx, getFiniteAges, TOTAL_VILS_SERIES, type ChartDim, type ChartSeriesSpec, type MarkerShape, type VillagerShape } from './timelineChartModel';
import { mmss, type Bottleneck, type TimelineView } from './timelineModel';

export type ChartKeyAction = 'left' | 'right' | 'shift-left' | 'shift-right' | 'home' | 'end' | 'escape';

interface TimelineChartSvgProps {
  readonly dim: ChartDim;
  readonly shape: VillagerShape;
  readonly showTotalVils: boolean;
  readonly series: TimelineSeriesTrace;
  readonly visibleSeries: readonly ChartSeriesSpec[];
  readonly v: TimelineView;
  readonly tl: BuildTimeline;
  readonly tagged: Bottleneck | undefined;
  readonly merged: readonly { readonly from: number; readonly to: number; readonly types: Set<string> }[];
  readonly selectedStep: number | null;
  readonly activeSec: number;
  readonly activeSample: TimelineSeriesSample;
  readonly cursorMode: 'default' | 'hover' | 'drag' | 'locked';
  readonly onPreviewSec: (sec: number | null, kind?: 'hover' | 'drag') => void;
  readonly onCommitSec: (sec: number) => void;
  readonly onKeyStep: (action: ChartKeyAction) => void;
  readonly onWrapRef?: (el: HTMLDivElement | null) => void;
}

const PAD_R = 26;
const PAD_T = 26;
const MICRO_H = 44;
const AXIS_H = 26;
const PATTERNS = [
  ['warn', 'var(--color-warn)', '0.22', '2.4'],
  ['bad', 'var(--color-bad)', '0.22', '2.4'],
  ['link', 'var(--color-link)', '0.11', '1.8'],
] as const;

function renderMarker(shape: MarkerShape, x: number, y: number, color: string, key: string) {
  if (shape === 'square') return <rect key={key} x={x - 3.5} y={y - 3.5} width="7" height="7" fill={color} stroke="var(--color-surface)" strokeWidth="1.4" />;
  if (shape === 'diamond') return <polygon key={key} points={`${x},${y - 4.5} ${x + 4.5},${y} ${x},${y + 4.5} ${x - 4.5},${y}`} fill={color} stroke="var(--color-surface)" strokeWidth="1.3" />;
  if (shape === 'triangle') return <polygon key={key} points={`${x},${y - 4.5} ${x + 4.2},${y + 3.5} ${x - 4.2},${y + 3.5}`} fill={color} stroke="var(--color-surface)" strokeWidth="1.3" />;
  if (shape === 'hollow') return <circle key={key} cx={x} cy={y} r="4" fill="var(--color-surface)" stroke={color} strokeWidth="2" />;
  return <circle key={key} cx={x} cy={y} r="4" fill={color} stroke="var(--color-surface)" strokeWidth="1.5" />;
}

export function TimelineChartSvg(props: TimelineChartSvgProps) {
  const { dim, shape, showTotalVils, series, visibleSeries, v, tl, tagged, merged, selectedStep, activeSec, activeSample, cursorMode, onPreviewSec, onCommitSec, onKeyStep, onWrapRef } = props;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; locked: 'none' | 'horizontal' | 'vertical'; isMouse: boolean } | null>(null);
  const [chartW, setChartW] = useState(680);
  const uid = useId().replace(/:/g, '');
  const setWrapRef = useCallback((el: HTMLDivElement | null) => { wrapRef.current = el; onWrapRef?.(el); }, [onWrapRef]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) {
        const clamped = Math.max(280, Math.min(1120, Math.round(w)));
        setChartW((prev) => (prev === clamped ? prev : clamped));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    // With touch-action: manipulation, cancel single-finger horizontal touchmove so Chromium
    // does not start a horizontal pan/fling or drop the next tap click (avoiding pan-y swallow).
    const onTouchMove = (e: TouchEvent) => {
      const d = dragRef.current;
      if (!d || d.isMouse || e.touches.length !== 1 || !e.cancelable || d.locked === 'vertical') return;
      const touch = e.touches[0];
      if (!touch) return;
      const [dx, dy] = [Math.abs(touch.clientX - d.startX), Math.abs(touch.clientY - d.startY)];
      if (d.locked === 'horizontal' || (Math.max(dx, dy) >= 7 && dx >= dy)) e.preventDefault();
    };
    svg.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => svg.removeEventListener('touchmove', onTouchMove);
  }, []);

  const isNarrow = chartW < 520;
  const isResource = dim === 'stock' || dim === 'gathered';
  const PAD_L = isResource ? (isNarrow ? 44 : 50) : isNarrow ? 34 : 42;
  const PLOT_W = Math.max(120, chartW - PAD_L - PAD_R);
  const PLOT_H = isNarrow ? 176 : 204;
  const PLOT_Y2 = PAD_T + PLOT_H;
  const SVG_H = PAD_T + PLOT_H + MICRO_H + AXIS_H;

  const finiteAges = useMemo(() => getFiniteAges(v), [v]);
  const axisEnd = useMemo(() => Math.max(60, series.endSec, ...finiteAges.map((a) => a.reachAt + a.errSec.late)), [series.endSec, finiteAges]);
  const hasHorizonExt = series.endSec > series.landingEndSec + 10;
  const isStacked = dim === 'villagers' && shape === 'area';
  const showTotalRef = dim === 'villagers' && showTotalVils;
  const harassWindows = useMemo(() => (tl.harassmentReport?.windows ?? []).filter((w) => w.from < axisEnd), [tl.harassmentReport, axisEnd]);

  const geom = useMemo(() => {
    const xOf = (sec: number) => PAD_L + (Math.max(0, Math.min(axisEnd, sec)) / axisEnd) * PLOT_W;
    let rawMax = 0;
    for (const s of series.samples) {
      if (isStacked) {
        let sum = 0;
        for (const sp of visibleSeries) sum += Math.max(0, sp.valueOf(s));
        if (sum > rawMax) rawMax = sum;
      } else {
        for (const sp of visibleSeries) { const val = sp.valueOf(s); if (val > rawMax) rawMax = val; }
      }
      if (showTotalRef && s.aliveVillagers > rawMax) rawMax = s.aliveVillagers;
    }
    const yScale = pickNiceYMax(rawMax, isResource);
    const yOf = (val: number) => PAD_T + PLOT_H - (Math.max(0, Math.min(yScale.yMax, val)) / yScale.yMax) * PLOT_H;

    const stackedBands = isStacked ? buildStackedAreaPaths(series.samples, visibleSeries, xOf, yOf) : [];
    const linePaths = isStacked ? [] : visibleSeries.map((spec) => ({
      spec, d: dim === 'gathered' ? buildSmoothLinePath(series.samples, spec.valueOf, xOf, yOf) : buildStepLinePath(series.samples, spec.valueOf, xOf, yOf),
    }));
    const totalRefPath = showTotalRef ? buildStepLinePath(series.samples, TOTAL_VILS_SERIES.valueOf, xOf, yOf) : '';
    const xTicks = chooseCurveXAxisTicks(axisEnd, PLOT_W, isNarrow);
    const layoutBounds = { minX: PAD_L, maxX: PAD_L + PLOT_W, minGap: 6 };

    const topMeta = new Map<string, { text: string; tone: 'focus' | 'accent' | 'warn' | 'bad' | 'link' }>();
    const topCands: LabelCandidate[] = [];
    const selStepObj = selectedStep !== null ? tl.steps[selectedStep] : undefined;
    const selStepSec = selStepObj ? Math.min(axisEnd, selStepObj.startAt) : null;
    if (selStepSec !== null && selectedStep !== null) {
      const text = `第 ${selectedStep + 1} 步`;
      topMeta.set('sel-step', { text, tone: 'focus' });
      topCands.push({ id: 'sel-step', anchorX: xOf(selStepSec), width: estimateLabelPx(text, 11, 10), priority: 140 });
    }
    if (hasHorizonExt) {
      const text = isNarrow ? `落地 ${mmss(series.landingEndSec)}` : `开局落地 约 ${mmss(series.landingEndSec)}`;
      topMeta.set('horizon', { text, tone: 'accent' });
      topCands.push({ id: 'horizon', anchorX: xOf(series.landingEndSec), width: estimateLabelPx(text, 11, 12), priority: 120 });
    }
    harassWindows.forEach((w, idx) => {
      const id = `h-${w.id}`;
      topMeta.set(id, { text: w.shortLabelZh, tone: w.clamped ? 'bad' : w.type === 'gold_relocate' ? 'link' : 'warn' });
      topCands.push({ id, anchorX: (xOf(w.from) + xOf(Math.min(axisEnd, w.to))) / 2, width: estimateLabelPx(w.shortLabelZh, 11, 10), priority: 90 - idx });
    });
    const placedTop = layoutNonOverlappingLabels(topCands, layoutBounds);

    const ageMeta = new Map<string, { age: string; text: string }>();
    const placedAges = layoutNonOverlappingLabels(finiteAges.map((a, idx) => {
      const text = isNarrow ? `${a.nameZh} ${mmss(a.reachAt)}` : `${a.nameZh} · ${mmss(a.reachAt)}`;
      ageMeta.set(a.age, { age: a.age, text });
      return { id: a.age, anchorX: xOf(a.reachAt), width: estimateLabelPx(text, 11, 12), priority: 100 + idx };
    }), layoutBounds);

    const milSegs = v.rows.military.filter((s) => s.from < axisEnd);
    const milMeta = new Map<string, { text: string }>();
    const placedMil = layoutNonOverlappingLabels(milSegs.map((s, idx) => {
      const id = `mil-${idx}`;
      const x1 = xOf(s.from);
      const width = Math.max(xOf(Math.min(axisEnd, s.to)) - x1, estimateLabelPx(s.label, 11, 10));
      milMeta.set(id, { text: s.label });
      return { id, anchorX: x1 + width / 2, width, priority: 50 - idx };
    }), layoutBounds);

    return { xOf, yOf, yTicks: yScale.ticks, xTicks, stackedBands, linePaths, totalRefPath, selStepSec, topMeta, placedTop, ageMeta, placedAges, milSegs, milMeta, placedMil };
  }, [PAD_L, PLOT_W, PLOT_H, axisEnd, series, visibleSeries, isStacked, showTotalRef, isResource, isNarrow, dim, selectedStep, tl.steps, hasHorizonExt, harassWindows, finiteAges, v.rows.military]);

  const secFromClientX = (clientX: number, target: Element): number => {
    const rect = target.getBoundingClientRect();
    if (!(rect.width > 0)) return 0;
    const frac = Math.max(0, Math.min(1, (((clientX - rect.left) / rect.width) * chartW - PAD_L) / PLOT_W));
    return Math.round(Math.max(0, Math.min(series.endSec, frac * axisEnd)) * 10) / 10;
  };
  const tryCapture = (el: SVGSVGElement, pointerId: number, release = false) => {
    try {
      if (release) { if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId); }
      else el.setPointerCapture(pointerId);
    } catch { /* 合成事件兜底 */ }
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    wrapRef.current?.focus({ preventScroll: true });
    const isMouse = e.pointerType === 'mouse';
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, locked: isMouse ? 'horizontal' : 'none', isMouse };
    if (isMouse) { tryCapture(e.currentTarget, e.pointerId); onPreviewSec(secFromClientX(e.clientX, e.currentTarget), 'drag'); }
  };
  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (d && d.pointerId === e.pointerId) {
      if (d.locked === 'vertical') return;
      if (d.locked === 'none') {
        const [dx, dy] = [Math.abs(e.clientX - d.startX), Math.abs(e.clientY - d.startY)];
        if (Math.max(dx, dy) < 7) return;
        d.locked = dy > dx ? 'vertical' : 'horizontal';
        if (d.locked === 'vertical') return;
        tryCapture(e.currentTarget, e.pointerId);
      }
      onPreviewSec(secFromClientX(e.clientX, e.currentTarget), 'drag');
      return;
    }
    if (e.pointerType === 'mouse' && cursorMode !== 'locked') onPreviewSec(secFromClientX(e.clientX, e.currentTarget), 'hover');
  };
  const handlePointerEnd = (e: PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (e.type === 'pointercancel') onPreviewSec(null);
    else if (d.locked === 'horizontal' || (!d.isMouse && d.locked === 'none')) { onPreviewSec(null); onCommitSec(secFromClientX(e.clientX, e.currentTarget)); }
    tryCapture(e.currentTarget, e.pointerId, true);
  };
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const act: ChartKeyAction | undefined = ({ ArrowLeft: e.shiftKey ? 'shift-left' : 'left', ArrowRight: e.shiftKey ? 'shift-right' : 'right', Home: 'home', End: 'end', Escape: 'escape' } as const)[e.key as 'Home'];
    if (act) { e.preventDefault(); onKeyStep(act); }
  };

  const cursorX = geom.xOf(activeSec);
  const ageUpBars = v.rows.tc.filter((s) => s.kind === 'ageup' && s.from < axisEnd);
  const idleTcBars = v.bottlenecks.filter((b) => b.type === 'idle_tc' && b.to > b.from && b.from < axisEnd);
  const bonusEvents = (tl.bonusVillagerEvents ?? []).filter((ev) => ev.at <= axisEnd + 1e-6);

  const activeMarkers = useMemo(() => {
    const out: { id: string; shape: MarkerShape; y: number; color: string }[] = [];
    let acc = 0;
    for (const spec of visibleSeries) {
      const val = spec.valueOf(activeSample);
      acc = isStacked ? acc + Math.max(0, val) : val;
      out.push({ id: spec.id, shape: spec.marker, y: geom.yOf(acc), color: spec.colorVar });
    }
    if (showTotalRef) out.push({ id: TOTAL_VILS_SERIES.id, shape: TOTAL_VILS_SERIES.marker, y: geom.yOf(activeSample.aliveVillagers), color: TOTAL_VILS_SERIES.colorVar });
    return out;
  }, [isStacked, visibleSeries, activeSample, showTotalRef, geom]);

  const taggedX1 = tagged && tagged.from < axisEnd ? geom.xOf(tagged.from) : null;
  const taggedX2 = tagged && tagged.from < axisEnd ? geom.xOf(Math.min(axisEnd, tagged.to)) : null;

  return (
    <div ref={setWrapRef} className="tlc-svg-wrap" tabIndex={0} role="group" aria-roledescription="交互曲线图" aria-label={`时间线曲线画布，0:00 至 ${mmss(series.endSec)}，支持左右方向键移动时刻、Escape 解除锁定`} onKeyDown={handleKeyDown}>
      <svg
        ref={svgRef}
        className="tlc-svg" style={{ touchAction: 'manipulation' }} viewBox={`0 0 ${chartW} ${SVG_H}`} width="100%" height={SVG_H}
        onPointerDown={handlePointerDown} onPointerMove={handlePointerMove}
        onPointerLeave={(e) => { if (!dragRef.current && e.pointerType === 'mouse' && cursorMode !== 'locked') onPreviewSec(null); }}
        onPointerUp={handlePointerEnd} onPointerCancel={handlePointerEnd}
        onLostPointerCapture={(e) => { if (dragRef.current?.pointerId === e.pointerId) { dragRef.current = null; onPreviewSec(null); } }}
      >
        <defs>
          {PATTERNS.map(([k, stroke, op, sw]) => (
            <pattern key={k} id={`${uid}-${k}`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke={stroke} strokeOpacity={op} strokeWidth={sw} />
            </pattern>
          ))}
        </defs>

        {geom.yTicks.map((val) => {
          const y = geom.yOf(val);
          return (
            <g key={val} pointerEvents="none">
              <line x1={PAD_L} y1={y} x2={PAD_L + PLOT_W} y2={y} stroke="var(--color-line)" strokeWidth="1" />
              <text x={PAD_L - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">{formatCurveYAxisTick(val, isResource)}</text>
            </g>
          );
        })}

        <g pointerEvents="none">
          {hasHorizonExt && (
            <>
              <rect x={geom.xOf(series.landingEndSec)} y={PAD_T} width={Math.max(1, geom.xOf(series.endSec) - geom.xOf(series.landingEndSec))} height={PLOT_H} fill="var(--color-surface-2)" fillOpacity="0.72" />
              <line data-horizon-divider="" x1={geom.xOf(series.landingEndSec)} y1={PAD_T} x2={geom.xOf(series.landingEndSec)} y2={PLOT_Y2 + MICRO_H} stroke="var(--color-accent)" strokeWidth="1.5" strokeDasharray="4 3" />
            </>
          )}
          {finiteAges.map((a) => {
            const x1 = geom.xOf(Math.max(0, a.reachAt - a.errSec.early));
            const x2 = geom.xOf(Math.min(axisEnd, a.reachAt + a.errSec.late));
            return (
              <g key={`err-${a.age}`}>
                <rect data-errband="" data-early={a.errSec.early} data-late={a.errSec.late} x={x1} y={PAD_T} width={Math.max(2, x2 - x1)} height={PLOT_H} fill="var(--color-timeline-band)" fillOpacity="0.58" />
                <line x1={geom.xOf(a.reachAt)} y1={PAD_T} x2={geom.xOf(a.reachAt)} y2={PLOT_Y2} stroke="var(--color-accent-border)" strokeWidth="1" strokeDasharray="3 3" />
              </g>
            );
          })}
          {merged.filter((b) => b.from < axisEnd).map((b, idx) => (
            <rect key={`m-${idx}`} className="tlc-bn-soft" data-anomaly={[...b.types].join(' ')} data-short-range={b.types.has('resource_short') ? '' : undefined} x={geom.xOf(b.from)} y={PAD_T} width={Math.max(2, geom.xOf(Math.min(axisEnd, b.to)) - geom.xOf(b.from))} height={PLOT_H} />
          ))}
          {tagged && taggedX1 !== null && taggedX2 !== null && (
            <g>
              <rect className="tlc-bn-top" data-anomaly={tagged.type} data-short-range={tagged.type === 'resource_short' ? '' : undefined} x={taggedX1} y={PAD_T} width={Math.max(3, taggedX2 - taggedX1)} height={PLOT_H} />
              <line x1={taggedX1} y1={PAD_T} x2={taggedX1} y2={PLOT_Y2} stroke="var(--color-bad)" strokeWidth="1" strokeOpacity="0.65" />
              <line x1={taggedX2} y1={PAD_T} x2={taggedX2} y2={PLOT_Y2} stroke="var(--color-bad)" strokeWidth="1" strokeOpacity="0.65" />
            </g>
          )}
          {harassWindows.map((w) => {
            const x1 = geom.xOf(w.from);
            const pat = w.clamped ? `${uid}-bad` : w.type === 'gold_relocate' ? `${uid}-link` : `${uid}-warn`;
            const stroke = w.clamped ? 'var(--color-bad)' : w.type === 'gold_relocate' ? 'var(--color-link)' : 'var(--color-warn)';
            return <rect key={w.id} data-harass-win={w.type} data-harass-target={w.rowKey} data-clamped={w.clamped ? 'true' : undefined} x={x1} y={PAD_T} width={Math.max(3, geom.xOf(Math.min(axisEnd, w.to)) - x1)} height={PLOT_H} fill={`url(#${pat})`} stroke={stroke} strokeWidth="1" strokeDasharray={w.type === 'gold_relocate' ? '4 3' : undefined} />;
          })}
        </g>

        <g pointerEvents="none">
          {geom.placedTop.map((p) => {
            const meta = geom.topMeta.get(p.id);
            return meta ? <g key={p.id} className={`tlc-top-tag is-${meta.tone}`}><rect x={p.left} y={4} width={p.width} height={17} rx={8.5} /><text x={p.left + p.width / 2} y={16} textAnchor="middle" fontSize="11">{meta.text}</text></g> : null;
          })}
        </g>

        <g pointerEvents="none">
          {isStacked
            ? geom.stackedBands.map((b) => (
                <g key={b.spec.id} data-series={b.spec.id}>
                  <path d={b.areaPath} fill={b.spec.colorVar} fillOpacity={b.spec.isStackBand ? 0.28 : 0.24} />
                  <path d={b.topLinePath} fill="none" stroke={b.spec.colorVar} strokeWidth={b.spec.isStackBand ? 1.4 : 1.8} strokeDasharray={b.spec.dash} />
                </g>
              ))
            : geom.linePaths.map(({ spec, d }) => (
                <g key={spec.id} data-series={spec.id}><path d={d} fill="none" stroke={spec.colorVar} strokeWidth="2.1" strokeLinejoin="round" strokeDasharray={spec.dash} /></g>
              ))}
          {showTotalRef && geom.totalRefPath && <g data-series-ref="totalVils"><path d={geom.totalRefPath} fill="none" stroke={TOTAL_VILS_SERIES.colorVar} strokeWidth="1.6" strokeDasharray={TOTAL_VILS_SERIES.dash} /></g>}
        </g>

        <g pointerEvents="none">
          {geom.selStepSec !== null && selectedStep !== null && <line data-selected-step-line={selectedStep} x1={geom.xOf(geom.selStepSec)} y1={PAD_T} x2={geom.xOf(geom.selStepSec)} y2={PLOT_Y2 + MICRO_H} stroke="var(--color-focus)" strokeWidth="1.75" strokeDasharray="4 3" />}
          <line data-testid="tlc-crosshair" x1={cursorX} y1={PAD_T} x2={cursorX} y2={PLOT_Y2 + MICRO_H} stroke={cursorMode === 'locked' ? 'var(--color-accent)' : 'var(--color-text-2)'} strokeWidth={cursorMode === 'locked' ? '1.8' : '1.25'} strokeDasharray={cursorMode === 'locked' ? undefined : '3 3'} />
          {activeMarkers.map((m) => renderMarker(m.shape, cursorX, m.y, m.color, m.id))}
        </g>

        <g pointerEvents="none">
          <line x1={PAD_L} y1={PLOT_Y2} x2={PAD_L + PLOT_W} y2={PLOT_Y2} stroke="var(--color-border)" strokeWidth="1" />
          <text x={PAD_L - 8} y={PLOT_Y2 + 26} textAnchor="end" fontSize="11" fill="var(--color-muted)">事件</text>
          {ageUpBars.map((s, idx) => <rect key={`au-${idx}`} x={geom.xOf(s.from)} y={PLOT_Y2 + 19} width={Math.max(2, geom.xOf(Math.min(axisEnd, s.to)) - geom.xOf(s.from))} height="4" rx="2" fill="var(--color-timeline-ageup)" />)}
          {idleTcBars.map((b, idx) => <rect key={`idle-${idx}`} x={geom.xOf(b.from)} y={PLOT_Y2 + 19} width={Math.max(2, geom.xOf(Math.min(axisEnd, b.to)) - geom.xOf(b.from))} height="4" rx="1.5" fill="var(--color-bad)" />)}
          {finiteAges.map((a) => { const x = geom.xOf(a.reachAt); const cy = PLOT_Y2 + 21; return <polygon key={`ad-${a.age}`} points={`${x},${cy - 4} ${x + 4},${cy} ${x},${cy + 4} ${x - 4},${cy}`} fill="var(--color-accent)" />; })}
          {geom.placedAges.map((p) => { const meta = geom.ageMeta.get(p.id); return meta ? <g key={`al-${p.id}`} data-age-label={meta.age} className="tlc-age-pill"><rect x={p.left} y={PLOT_Y2 + 2} width={p.width} height={15} rx={7.5} /><text x={p.left + p.width / 2} y={PLOT_Y2 + 13} textAnchor="middle" fontSize="11">{meta.text}</text></g> : null; })}
          {geom.milSegs.map((s, idx) => <rect key={`mt-${idx}`} x={geom.xOf(s.from)} y={PLOT_Y2 + 33} width="2.5" height="6" rx="1" fill="var(--color-link)" fillOpacity="0.6" />)}
          {geom.placedMil.map((p) => { const meta = geom.milMeta.get(p.id); return meta ? <g key={p.id} className="tlc-mil-pill"><rect x={p.left} y={PLOT_Y2 + 27} width={p.width} height={15} rx={7.5} /><text x={p.left + p.width / 2} y={PLOT_Y2 + 38} textAnchor="middle" fontSize="11">{meta.text}</text></g> : null; })}
          {bonusEvents.map((ev) => { const x = geom.xOf(ev.at); const cy = PLOT_Y2 + 34.5; return <polygon key={`bv-${ev.tech}`} data-bonus-marker="" points={`${x},${cy - 4.5} ${x + 4.5},${cy} ${x},${cy + 4.5} ${x - 4.5},${cy}`} fill="var(--color-accent)" stroke="var(--color-surface)" strokeWidth="1" />; })}
        </g>

        <g pointerEvents="none">
          <line x1={PAD_L} y1={PLOT_Y2 + MICRO_H} x2={PAD_L + PLOT_W} y2={PLOT_Y2 + MICRO_H} stroke="var(--color-border)" strokeWidth="1" />
          {geom.xTicks.map((sec, idx) => {
            const x = geom.xOf(sec);
            return (
              <g key={`${sec}-${idx}`}>
                <line x1={x} y1={PLOT_Y2 + MICRO_H} x2={x} y2={PLOT_Y2 + MICRO_H + 5} stroke="var(--color-border)" strokeWidth="1" />
                <text data-x-tick="" x={x} y={PLOT_Y2 + MICRO_H + 19} textAnchor={idx === 0 ? 'start' : idx === geom.xTicks.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--color-muted)">{mmss(sec)}</text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
