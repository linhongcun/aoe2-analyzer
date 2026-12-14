/** 建筑详情七轴文明峰值雷达 SVG（viewBox 260×240，半径 82，环形扫描闭合 6→0 边，真零精确落圆心）。 */
import type { BuildingPeakPortraitViewModel } from '../../../domain/buildingPeakPortraitView';
import type { BuildingPeakAxisKey } from '../../../domain/buildingPeakScale';
import { Icon } from '../../../shared/ui/Icon';

export interface BuildingPeakRadarSvgProps {
  readonly portrait: BuildingPeakPortraitViewModel;
  readonly onVerifyAxis?: (axis: BuildingPeakAxisKey, trigger: HTMLElement | null) => void;
}

export function BuildingPeakRadarSvg({ portrait, onVerifyAxis }: BuildingPeakRadarSvgProps) {
  const { geometry, hasGap, defaultCheckAxis } = portrait;
  const closedMain = geometry.shouldFillArea && geometry.currentSegments[0]?.closed ? geometry.currentSegments[0].d : null;

  return (
    <div className="bd-radar-wrap" data-t="building-peak-radar">
      <svg className="bd-radar-svg" viewBox={geometry.viewBox} width="260" height="240" aria-hidden="true" focusable="false">
        {geometry.gridRingPaths.map((d, idx) => (
          <path key={idx} className="bd-radar-grid" d={d} fill="none" />
        ))}
        <path className="bd-radar-ref" d={geometry.referenceOuterPath} fill="none" />
        {geometry.vertices.map((v) => (
          <line key={`spoke-${v.key}`} className="bd-radar-spoke" x1={geometry.cx} y1={geometry.cy} x2={v.axisX} y2={v.axisY} />
        ))}
        {closedMain && <path className="bd-radar-fill" d={closedMain} data-t="radar-area-fill" />}
        {geometry.currentSegments.map((seg, idx) => (
          <path key={idx} className="bd-radar-line" d={seg.d} fill="none" data-axes={seg.axisIndices.join(',')} data-closed={seg.closed ? 'true' : 'false'} />
        ))}
        {geometry.vertices.map((v) =>
          v.plottable ? (
            <circle
              key={`dot-${v.key}`}
              className="bd-radar-dot"
              cx={v.x}
              cy={v.y}
              r={4}
              data-axis={v.key}
              data-ratio={v.ratio === null ? '' : String(v.ratio)}
            />
          ) : null,
        )}
        {geometry.vertices.map((v) => {
          const anchor = Math.abs(v.labelX - geometry.cx) < 8 ? 'middle' : v.labelX > geometry.cx ? 'start' : 'end';
          const dy = v.labelY < geometry.cy - 60 ? '-0.2em' : v.labelY > geometry.cy + 60 ? '0.8em' : '0.32em';
          return (
            <text key={`lab-${v.key}`} className={`bd-radar-label${v.plottable ? '' : ' is-gap'}`} x={v.labelX} y={v.labelY} textAnchor={anchor} dy={dy}>
              {v.shortLabel}
            </text>
          );
        })}
      </svg>

      <div className="bd-radar-legend" aria-hidden="true">
        <span className="bd-legend-item">
          <span className="bd-legend-swatch is-current" />
          当前
        </span>
        <span className="bd-legend-item">
          <span className="bd-legend-swatch is-ref" />
          帝王峰值
        </span>
      </div>

      <p className="bd-radar-note" data-t="radar-note">
        {hasGap ? '只画可比较的轴，缺口请查对应数值。' : ''}
        各项峰值可能来自不同文明，不能合成一套配置。
      </p>

      {defaultCheckAxis && onVerifyAxis && (
        <button
          type="button"
          className="bd-btn bd-verify-peak-btn"
          data-t="verify-imperial-peak"
          onClick={(e) => onVerifyAxis(defaultCheckAxis, e.currentTarget)}
        >
          <Icon name="table" />
          <span>核对帝王峰值</span>
        </button>
      )}
    </div>
  );
}
