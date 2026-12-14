/** 同类六轴 SVG 雷达图（环形分段、孤立单顶点、真零图心、双主题高对比与高低清单）。 */
import { PEER_RADAR_AXIS_ORDER, type PeerRadarAxisKey } from '../../../domain/unitPeerRadar';
import { radarPointForAxis, type PeerPortraitViewModel } from '../../../domain/unitPeerRadarView';
import { Icon } from '../../../shared/ui/Icon';

const AXIS_LABEL: Readonly<Record<PeerRadarAxisKey, string>> = {
  dps: '裸 DPS',
  hp: '生命',
  ma: '近甲',
  pa: '穿甲',
  spd: '移速',
  los: '视野',
};

const LABEL_POS: readonly { readonly x: number; readonly y: number; readonly anchor: 'middle' | 'start' | 'end' }[] = [
  { x: 120, y: 18, anchor: 'middle' },
  { x: 198, y: 69, anchor: 'start' },
  { x: 198, y: 161, anchor: 'start' },
  { x: 120, y: 214, anchor: 'middle' },
  { x: 42, y: 161, anchor: 'end' },
  { x: 42, y: 69, anchor: 'end' },
];

const RING_RATIOS = [1 / 3, 2 / 3, 1] as const;

function hexPolygonPoints(ratio: number): string {
  return PEER_RADAR_AXIS_ORDER.map((_, idx) => {
    const [x, y] = radarPointForAxis(idx, ratio);
    return `${x},${y}`;
  }).join(' ');
}

export interface UnitPeerRadarSvgProps {
  readonly view: PeerPortraitViewModel;
  readonly referenceState: 'ready' | 'loading' | 'error' | 'no-table';
  readonly onOpenOverview: (trigger: HTMLElement | null) => void;
}

export function UnitPeerRadarSvg({ view, referenceState, onOpenOverview }: UnitPeerRadarSvgProps) {
  if (referenceState === 'no-table') {
    return (
      <div className="ud-radar is-empty" id="unit-core-radar" data-t="unit-radar">
        <p className="ud-radar-note ds-text2-sm" data-t="unit-radar-no-table">
          暂无同类对照表，仅列本单位读数与变化。
        </p>
      </div>
    );
  }

  if (referenceState === 'loading') {
    return (
      <div className="ud-radar is-loading" id="unit-core-radar" data-t="unit-radar">
        <div className="ud-radar-placeholder ds-subcard" role="status">
          <Icon name="refresh-cw" />
          <span>参照待恢复</span>
        </div>
      </div>
    );
  }

  if (referenceState === 'error' || !view.geometry) {
    return (
      <div className="ud-radar is-error" id="unit-core-radar" data-t="unit-radar">
        <p className="ud-radar-note ds-text2-sm">参照待恢复，暂列当前单位读数。</p>
      </div>
    );
  }

  const { geometry, highAxes, lowAxes, svgAriaLabel } = view;

  return (
    <div className="ud-radar" id="unit-core-radar" data-t="unit-radar">
      {geometry.canRenderPolygon ? (
        <svg
          className="ud-radar-svg"
          viewBox={geometry.viewBox}
          role="img"
          aria-label={svgAriaLabel}
          data-t="unit-radar-svg"
          data-axes="6"
        >
          <g className="ud-radar-grid" aria-hidden="true">
            {RING_RATIOS.map((ratio, idx) => (
              <polygon
                key={idx}
                points={hexPolygonPoints(ratio)}
                fill="none"
                stroke={idx === 2 ? 'var(--color-border)' : 'var(--color-line)'}
                strokeWidth={idx === 2 ? 1.15 : 1}
                strokeDasharray={idx === 2 ? '2 3' : undefined}
              />
            ))}
            {PEER_RADAR_AXIS_ORDER.map((key, idx) => {
              const [x, y] = radarPointForAxis(idx, 1);
              return (
                <line
                  key={key}
                  x1={geometry.cx}
                  y1={geometry.cy}
                  x2={x}
                  y2={y}
                  stroke="var(--color-line)"
                  strokeWidth={1}
                />
              );
            })}
          </g>

          <g className="ud-radar-mean-layer" aria-hidden="true">
            {geometry.meanSegments.map((seg, idx) => (
              <path
                key={`mean-${idx}`}
                d={seg.d}
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth={1.65}
                strokeDasharray="4 3"
                strokeLinejoin="round"
                data-t="radar-mean-path"
                data-closed={seg.closed ? 'true' : 'false'}
              />
            ))}
            {geometry.points.map((pt) =>
              pt.meanPoint ? (
                <circle
                  key={`mean-v-${pt.key}`}
                  cx={pt.meanPoint[0]}
                  cy={pt.meanPoint[1]}
                  r={3}
                  fill="var(--color-surface)"
                  stroke="var(--color-muted)"
                  strokeWidth={1.5}
                  data-radar-mean-vertex={pt.key}
                />
              ) : null,
            )}
          </g>

          <g className="ud-radar-cur-layer" aria-hidden="true">
            {geometry.currentSegments.map((seg, idx) => (
              <path
                key={`cur-${idx}`}
                d={seg.d}
                fill={geometry.currentFillable ? 'var(--color-accent-soft)' : 'none'}
                stroke="var(--color-accent)"
                strokeWidth={2.2}
                strokeLinejoin="round"
                data-t="radar-current-path"
                data-closed={seg.closed ? 'true' : 'false'}
              />
            ))}
            {geometry.points.map((pt) =>
              pt.currentPoint ? (
                <circle
                  key={`cur-v-${pt.key}`}
                  cx={pt.currentPoint[0]}
                  cy={pt.currentPoint[1]}
                  r={3.6}
                  fill="var(--color-accent)"
                  stroke="var(--color-surface)"
                  strokeWidth={1.2}
                  data-radar-vertex={pt.key}
                  data-radar-zero={pt.isZero ? 'true' : undefined}
                />
              ) : null,
            )}
          </g>

          <g className="ud-radar-labels" aria-hidden="true">
            {PEER_RADAR_AXIS_ORDER.map((key, idx) => {
              const pos = LABEL_POS[idx]!;
              return (
                <text
                  key={key}
                  x={pos.x}
                  y={pos.y}
                  textAnchor={pos.anchor}
                  fill="var(--color-text)"
                  fontSize="12"
                  fontWeight="600"
                >
                  {AXIS_LABEL[key]}
                </text>
              );
            })}
          </g>
        </svg>
      ) : (
        <p className="ud-radar-degraded ds-text2-sm" data-t="unit-radar-degraded">
          可绘项少于 3 项，仅列读数。
        </p>
      )}

      <div className="ud-radar-legend ds-wrap" aria-label="雷达图例">
        <span className="ud-radar-legend-item">
          <span className="ud-legend-line is-current" aria-hidden="true" />
          当前
        </span>
        <span className="ud-radar-legend-item">
          <span className="ud-legend-line is-mean" aria-hidden="true" />
          同类均值
        </span>
        <span className="ud-radar-legend-item">
          <span className="ud-legend-line is-peak" aria-hidden="true" />
          上限
        </span>
      </div>

      <div className="ud-radar-flags" data-t="unit-radar-flags">
        <div className="ud-radar-flag-row">
          <span className="ud-radar-flag-lab">高于同类</span>
          <span className="ud-radar-flag-vals" data-t="radar-high-list">
            {highAxes.length > 0 ? (
              highAxes.map((cell) => (
                <span key={cell.key} className="ud-flag-pill is-high">
                  {cell.shortLabel} <span className="num nw">{cell.pctFromMeanText}</span>
                </span>
              ))
            ) : (
              <span className="ud-flag-none">无</span>
            )}
          </span>
        </div>
        <div className="ud-radar-flag-row">
          <span className="ud-radar-flag-lab">低于同类</span>
          <span className="ud-radar-flag-vals" data-t="radar-low-list">
            {lowAxes.length > 0 ? (
              lowAxes.map((cell) => (
                <span key={cell.key} className="ud-flag-pill is-low">
                  {cell.shortLabel} <span className="num nw">{cell.pctFromMeanText}</span>
                </span>
              ))
            ) : (
              <span className="ud-flag-none">无</span>
            )}
          </span>
        </div>
        <p className="ud-radar-threshold-note ds-muted-xs">
          高 <span className="num nw">≥ +25%</span>　低 <span className="num nw">≤ {'\u2212'}20%</span>
        </p>
      </div>

      <div className="ud-radar-foot">
        <p className="ud-radar-disclaimer ds-muted-xs">
          同类按帝王满科技比较。均值下方为点差与变化率，点数值格查看样本和来源。仅作资料对照，不代表胜负。
        </p>
        <button
          type="button"
          className="ud-btn ud-radar-help-btn"
          data-t="unit-radar-help"
          onClick={(event) => onOpenOverview(event.currentTarget)}
        >
          <Icon name="circle-help" />
          <span>雷达图说明</span>
        </button>
      </div>
    </div>
  );
}
