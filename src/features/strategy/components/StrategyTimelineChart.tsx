/** 共享轻量纯 SVG 时序曲线（支持分段线性与右连续 step-after，issue 2681，零外部图表依赖）。 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
import { Icon } from '../../../shared/ui/Icon';
import type { StrategyTimelineChartProps } from '../strategyWorkbenchContract';
import {
  buildTimelinePathD,
  buildVisibleXTicks,
  computeYDomain,
  formatAxisNum,
  nearestXGroupLastIndex,
  resolveDefaultActiveIndex,
} from './strategyTimelineChartMath';

const VIEW_H_DEFAULT = 174;
const PAD_LEFT = 54;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 30;

export function StrategyTimelineChart({
  id,
  title,
  subtitle,
  yUnitLabel,
  xOriginLabel,
  interpolation,
  points,
  xTicks,
  thresholds = [],
  markers = [],
  selectedX,
  selectedPointId,
  currentReadingLabel,
  readOnly = false,
  onSelectPoint,
  emptyState,
  tableToggleLabel = '查看逐点读数',
  heightPx = VIEW_H_DEFAULT,
  onInteractStart,
  onInteractCancel,
  sliderDataAttrs,
}: StrategyTimelineChartProps) {
  const uid = useId();
  const plotWrapRef = useRef<HTMLDivElement | null>(null);
  const [plotEl, setPlotEl] = useState<HTMLDivElement | null>(null);
  const [svgWidth, setSvgWidth] = useState(640);
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [tableOpen, setTableOpen] = useState(false);

  const setPlotNode = useCallback((node: HTMLDivElement | null) => {
    plotWrapRef.current = node;
    setPlotEl(node);
  }, []);

  // callback ref + useLayoutEffect：确保从空态/加载态挂载、失败重试、切图或缩放时立即同步宽度并绑定 ResizeObserver（issue 2681 R1 P1-5）。
  useIsomorphicLayoutEffect(() => {
    if (!plotEl) return;
    const syncWidth = (raw?: number) => {
      const w = raw ?? plotEl.getBoundingClientRect().width;
      if (w && w > 120) {
        const nextW = Math.round(w);
        setSvgWidth((prev) => (prev === nextW ? prev : nextW));
      }
    };
    syncWidth();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver((entries) => {
      syncWidth(entries[0]?.contentRect.width);
    });
    ro.observe(plotEl);
    return () => ro.disconnect();
  }, [plotEl]);

  const defaultIdx = useMemo(
    () => resolveDefaultActiveIndex(points, selectedX, selectedPointId),
    [points, selectedX, selectedPointId],
  );
  const activeIdx = previewIdx !== null && previewIdx >= 0 && previewIdx < points.length ? previewIdx : defaultIdx;
  const activePoint = activeIdx >= 0 ? points[activeIdx] ?? null : null;

  const isEmpty = Boolean(emptyState) || points.length === 0;
  const isNarrow = svgWidth < 430;
  const padLeft = isNarrow ? 48 : PAD_LEFT;
  const padRight = isNarrow ? 14 : PAD_RIGHT;
  const plotW = Math.max(80, svgWidth - padLeft - padRight);
  const plotH = Math.max(60, heightPx - PAD_TOP - PAD_BOTTOM);

  const { xMin, xMax, yMin, yMax } = useMemo(() => {
    if (points.length === 0) return { xMin: 0, xMax: 1, yMin: 0, yMax: 100 };
    const xs = points.map((p) => p.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const [dMinY, dMaxY] = computeYDomain(points, thresholds.map((t) => t.y), markers.map((m) => m.y));
    return { xMin: minX, xMax: maxX, yMin: dMinY, yMax: dMaxY };
  }, [points, thresholds, markers]);

  const mapX = (x: number): number => {
    if (xMax === xMin) return padLeft + plotW / 2;
    return padLeft + ((x - xMin) / (xMax - xMin)) * plotW;
  };
  const mapY = (y: number): number => {
    if (yMax === yMin) return PAD_TOP + plotH / 2;
    return PAD_TOP + plotH - ((y - yMin) / (yMax - yMin)) * plotH;
  };

  const pathD = useMemo(
    () => buildTimelinePathD(points, interpolation, mapX, mapY),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, interpolation, xMin, xMax, yMin, yMax, padLeft, plotW, plotH],
  );

  const areaD = useMemo(() => {
    if (points.length < 2 || interpolation === 'step-after') return '';
    const baseY = mapY(Math.max(yMin, 0));
    const firstX = mapX(points[0]!.x);
    const lastX = mapX(points[points.length - 1]!.x);
    return `${pathD} L ${lastX.toFixed(1)} ${baseY.toFixed(1)} L ${firstX.toFixed(1)} ${baseY.toFixed(1)} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathD, points, interpolation, yMin, yMax, xMin, xMax, padLeft, plotW, plotH]);

  const visibleXTicks = useMemo(
    () => buildVisibleXTicks(points, xTicks, isNarrow, mapX),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [xTicks, points, isNarrow, xMin, xMax, padLeft, plotW],
  );

  const yTicks = useMemo(() => {
    if (yMax === yMin) return [yMin];
    return [yMin, (yMin + yMax) / 2, yMax];
  }, [yMin, yMax]);

  const indexFromClientX = (clientX: number): number => {
    const el = plotWrapRef.current;
    if (!el || points.length === 0) return -1;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return defaultIdx;
    const svgX = ((clientX - rect.left) / rect.width) * svgWidth;
    const ratio = plotW > 0 ? Math.max(0, Math.min(1, (svgX - padLeft) / plotW)) : 0.5;
    const targetX = xMax === xMin ? xMin : xMin + ratio * (xMax - xMin);
    return nearestXGroupLastIndex(points, targetX);
  };

  const confirmIndex = (idx: number) => {
    if (readOnly || !onSelectPoint || idx < 0 || idx >= points.length) return;
    const pt = points[idx]!;
    if (!pt.selectable) return;
    onSelectPoint(pt);
    setPreviewIdx(null);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const idx = indexFromClientX(e.clientX);
    if (idx >= 0) setPreviewIdx(idx);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    onInteractStart?.();
  };

  const handlePointerCancel = () => {
    setPreviewIdx(null);
    onInteractCancel?.();
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const idx = indexFromClientX(e.clientX);
    if (idx >= 0) {
      setPreviewIdx(idx);
      const pt = points[idx]!;
      if (!readOnly && pt.selectable && onSelectPoint) {
        onSelectPoint(pt);
        setPreviewIdx(null);
      }
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (points.length === 0) return;
    const cur = activeIdx >= 0 ? activeIdx : 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      setPreviewIdx(Math.min(points.length - 1, cur + 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      setPreviewIdx(Math.max(0, cur - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setPreviewIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setPreviewIdx(points.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      confirmIndex(cur);
    } else if (e.key === 'Escape' && previewIdx !== null) {
      e.preventDefault();
      e.stopPropagation();
      setPreviewIdx(null);
    }
  };

  const readingText = activePoint ? `${activePoint.xLabel} · ${activePoint.yLabel}` : currentReadingLabel ?? '—';
  const isPreviewing = previewIdx !== null && previewIdx !== defaultIdx;
  const tableId = `${uid}-points-table`;

  if (isEmpty) {
    return (
      <section id={id} className="st-chart-card" aria-label={title}>
        <div className="st-chart-head">
          <div>
            <h3>{title}</h3>
            <p className="st-muted-xs">{subtitle} · 起点：{xOriginLabel}</p>
          </div>
        </div>
        <div className="st-empty-box">
          <p>{emptyState?.reason ?? '暂无可绘制的时序数据点。'}</p>
          {emptyState?.actionLabel && emptyState.onAction && (
            <button type="button" className="st-btn st-btn-secondary" onClick={emptyState.onAction}>
              {emptyState.actionLabel}
            </button>
          )}
        </div>
      </section>
    );
  }

  const activePx = activePoint ? mapX(activePoint.x) : 0;

  return (
    <section id={id} className="st-chart-card" aria-label={title}>
      <div className="st-chart-head">
        <div>
          <h3>{title}</h3>
          <p className="st-muted-xs">{subtitle} · 起点：{xOriginLabel} · 单位：{yUnitLabel}</p>
        </div>
        <div className="st-chart-reading" aria-live="off">
          <span className="st-chart-reading-tag">{isPreviewing ? '预读' : '当前'}</span>
          <strong className="num nw">{readingText}</strong>
          {activePoint?.yBeforeLabel && (
            <span className="st-muted-xs num nw">扣前 {activePoint.yBeforeLabel}</span>
          )}
          {activePoint && !readOnly && !activePoint.selectable && (
            <span className="st-muted-xs">仅查读（不可写回地址）</span>
          )}
        </div>
      </div>

      <div
        ref={setPlotNode}
        className="st-chart-slider"
        role="slider"
        tabIndex={0}
        aria-label={`${title}时序读数`}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, points.length - 1)}
        aria-valuenow={Math.max(0, activeIdx)}
        aria-valuetext={activePoint?.ariaValueText ?? ''}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => setPreviewIdx(null)}
        onKeyDown={handleKeyDown}
        {...sliderDataAttrs}
      >
        <svg
          className="st-chart-svg"
          viewBox={`0 0 ${svgWidth} ${heightPx}`}
          width="100%"
          height={heightPx}
          aria-hidden="true"
        >
          {/* 网格与纵轴刻度 */}
          {yTicks.map((yt, idx) => {
            const yy = mapY(yt);
            return (
              <g key={`yt-${idx}`}>
                <line x1={padLeft} y1={yy} x2={svgWidth - padRight} y2={yy} className="st-chart-grid" />
                <text x={padLeft - 6} y={yy + 4} textAnchor="end" className="st-chart-axis-text">
                  {formatAxisNum(yt)}
                </text>
              </g>
            );
          })}

          {/* 水平阈值虚线 */}
          {thresholds.map((th) => {
            const ty = mapY(th.y);
            return (
              <g key={th.id}>
                <line
                  x1={padLeft}
                  y1={ty}
                  x2={svgWidth - padRight}
                  y2={ty}
                  className={`st-chart-threshold is-${th.tone}`}
                />
                {!isNarrow && (
                  <text x={svgWidth - padRight - 2} y={Math.max(PAD_TOP + 10, ty - 5)} textAnchor="end" className={`st-chart-th-label is-${th.tone}`}>
                    {th.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* 面积与主曲线 */}
          {areaD && <path d={areaD} className="st-chart-area" />}
          {pathD && <path d={pathD} className="st-chart-line" />}

          {/* 选中/预读竖虚线 */}
          {activePoint && (
            <line
              x1={activePx}
              y1={PAD_TOP}
              x2={activePx}
              y2={PAD_TOP + plotH}
              className="st-chart-cursor"
            />
          )}

          {/* 事件点 */}
          {points.map((pt, idx) => {
            const px = mapX(pt.x);
            const py = mapY(pt.y);
            const isAct = idx === activeIdx;
            const r = isAct ? 5.5 : pt.kind === 'payback' || pt.kind === 'event' ? 4 : 3;
            return (
              <circle
                key={pt.id}
                cx={px}
                cy={py}
                r={r}
                className={`st-chart-dot is-${pt.kind}${isAct ? ' is-active' : ''}`}
              />
            );
          })}

          {/* 额外标记（如回本交点：垂直引线 + 充裕上下偏移与描边光晕，防止压线，issue 2681 R1 P2-4） */}
          {!isNarrow && markers.map((mk) => {
            const mx = mapX(mk.x);
            const my = mapY(mk.y);
            const placeBelow = my < PAD_TOP + 34;
            const labelY = placeBelow ? Math.min(PAD_TOP + plotH - 4, my + 28) : Math.max(PAD_TOP + 11, my - 28);
            const anchor = mx > padLeft + plotW * 0.65 ? 'end' : 'start';
            const dx = anchor === 'end' ? -6 : 6;
            return (
              <g key={mk.id}>
                <line
                  x1={mx}
                  y1={placeBelow ? my + 4.5 : my - 4.5}
                  x2={mx}
                  y2={placeBelow ? labelY - 11 : labelY + 2}
                  className={`st-chart-mk-leader is-${mk.tone}`}
                />
                <circle cx={mx} cy={my} r={4.5} className={`st-chart-marker is-${mk.tone}`} />
                <text x={mx + dx} y={labelY} textAnchor={anchor} className={`st-chart-mk-label is-${mk.tone}`}>
                  {mk.label}
                </text>
              </g>
            );
          })}

          {/* 横轴刻度 */}
          {visibleXTicks.map((tk, idx) => {
            const tx = mapX(tk.x);
            const anchor = visibleXTicks.length === 1
              ? 'middle'
              : idx === 0
                ? 'start'
                : idx === visibleXTicks.length - 1
                  ? 'end'
                  : 'middle';
            return (
              <text key={`xt-${tk.x}-${idx}`} x={tx} y={heightPx - 8} textAnchor={anchor} className="st-chart-axis-text">
                {tk.label}
              </text>
            );
          })}
        </svg>
      </div>

      {/* 窄屏移至图下的阈值与标记图例，防遮挡 */}
      {(isNarrow && (thresholds.length > 0 || markers.length > 0)) && (
        <div className="st-chart-legend">
          {thresholds.map((th) => (
            <span key={th.id} className={`st-chart-legend-item is-${th.tone}`}>{th.label}</span>
          ))}
          {markers.map((mk) => (
            <span key={mk.id} className={`st-chart-legend-item is-${mk.tone}`}>{mk.label}</span>
          ))}
        </div>
      )}

      <div className="st-chart-footer">
        <span className="st-muted-xs">方向键逐点查看，回车或轻触确认可选时点。</span>
        <button
          type="button"
          className="st-link-btn"
          aria-expanded={tableOpen}
          aria-controls={tableId}
          onClick={() => setTableOpen((v) => !v)}
        >
          <span>{tableToggleLabel}</span>
          <Icon name={tableOpen ? 'chevron-up' : 'chevron-down'} className="ic" />
        </button>
      </div>

      {tableOpen && (
        <div id={tableId} className="st-table-wrap" tabIndex={0} role="region" aria-label={`${title}逐点读数`}>
          <table className="st-table">
            <caption>{title}逐点读数（含重合事件）</caption>
            <thead>
              <tr>
                <th scope="col">时间</th>
                <th scope="col">事件</th>
                {interpolation === 'step-after' && <th scope="col">扣前</th>}
                <th scope="col">数值</th>
              </tr>
            </thead>
            <tbody>
              {points.map((pt, idx) => (
                <tr key={pt.id} className={idx === activeIdx ? 'is-selected' : undefined}>
                  <th scope="row" className="num nw">{pt.xLabel}</th>
                  <td>{pt.eventLabel}</td>
                  {interpolation === 'step-after' && (
                    <td className="num nw">{pt.yBeforeLabel ?? '—'}</td>
                  )}
                  <td className="num nw">{pt.yLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
