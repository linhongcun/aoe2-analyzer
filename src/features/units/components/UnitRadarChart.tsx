/** 纯数据驱动的 5-6 轴双轮廓客观战力雷达 SVG（零 Router 依赖，100% 消费 tokens.css）。 */
import type { UnitPortraitRadarModel, UnitRadarAxisPoint } from '../../../domain/unitPortrait';

const CX = 180, CY = 142, R = 82, LABEL_R = 98;
const RINGS = [0.25, 0.5, 0.75, 1] as const;
const n2 = (v: number) => Number(v.toFixed(2));
const axisAngle = (i: number, n: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
const pointAt = (i: number, n: number, ratio: number, radius = R): [number, number] => {
  const t = axisAngle(i, n);
  return [n2(CX + radius * ratio * Math.cos(t)), n2(CY + radius * ratio * Math.sin(t))];
};
const polygonPoints = (ratios: readonly number[]) => ratios.map((r, i) => pointAt(i, ratios.length, r).join(',')).join(' ');

function labelPlacement(i: number, n: number): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } {
  const t = axisAngle(i, n), cos = Math.cos(t), sin = Math.sin(t);
  if (Math.abs(cos) < 0.2) return { x: CX, y: sin < 0 ? n2(CY - R - 28) : n2(CY + R + 18), anchor: 'middle' };
  return { x: n2(CX + LABEL_R * cos), y: n2(CY + LABEL_R * sin - 4), anchor: cos > 0 ? 'start' : 'end' };
}

const vertexColor = (a: UnitRadarAxisPoint, cmp: boolean) =>
  a.clampKind === 'high' ? 'var(--color-warn)' : a.clampKind === 'negative' ? 'var(--color-bad)' : cmp && a.changed ? (a.tone === 'bad' ? 'var(--color-bad)' : 'var(--color-good)') : 'var(--color-accent)';

export function UnitRadarChart({ radar }: { radar: UnitPortraitRadarModel }) {
  const count = radar.axes.length;
  const baseRatios = radar.axes.map((a) => a.baseRatio);
  const currentRatios = radar.axes.map((a) => a.currentRatio);

  return (
    <div className="ud-radar" data-t="unit-radar" data-archetype={radar.archetype}>
      <svg className="ud-radar-svg" viewBox="0 0 360 284" role="img" aria-label={radar.ariaLabel} data-t="unit-radar-svg" data-axes={count}>
        <g className="ud-radar-grid" aria-hidden="true">
          {RINGS.map((ratio) => (
            <polygon key={ratio} points={polygonPoints(radar.axes.map(() => ratio))} fill="none" stroke={ratio === 1 ? 'var(--color-border)' : 'var(--color-line)'} strokeWidth={1} />
          ))}
          {radar.axes.map((axis, i) => {
            const [x, y] = pointAt(i, count, 1);
            return <line key={axis.key} x1={CX} y1={CY} x2={x} y2={y} stroke="var(--color-border)" strokeWidth={1} />;
          })}
        </g>
        {radar.hasComparison ? (
          <>
            <polygon points={polygonPoints(baseRatios)} fill="none" stroke="var(--color-muted)" strokeWidth={1.6} strokeDasharray="4 3" data-radar-layer="base" />
            <polygon points={polygonPoints(currentRatios)} fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth={2.2} data-radar-layer="current" />
          </>
        ) : (
          <polygon points={polygonPoints(baseRatios)} fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth={2} data-radar-layer="base" />
        )}
        <g className="ud-radar-dots" aria-hidden="true">
          {radar.axes.map((axis, i) => {
            const [x, y] = pointAt(i, count, radar.hasComparison ? axis.currentRatio : axis.baseRatio);
            const clamp = radar.hasComparison ? axis.clampKind : axis.baseClampKind;
            return (
              <g key={axis.key} data-radar-vertex={axis.key} data-clamp={clamp ?? 'none'}>
                {clamp && <circle cx={x} cy={y} r={7.5} fill={clamp === 'high' ? 'var(--color-warn-soft)' : 'var(--color-bad-soft)'} stroke={clamp === 'high' ? 'var(--color-warn)' : 'var(--color-bad)'} strokeWidth={1.5} />}
                <circle cx={x} cy={y} r={axis.changed ? 4 : 3.5} fill={vertexColor(axis, radar.hasComparison)} stroke="var(--color-surface-2)" strokeWidth={1.5} />
              </g>
            );
          })}
        </g>
        <g className="ud-radar-labels" aria-hidden="true">
          {radar.axes.map((axis, i) => {
            const pos = labelPlacement(i, count);
            const clamp = radar.hasComparison ? axis.clampKind : axis.baseClampKind;
            return (
              <g key={axis.key} data-radar-axis={axis.key}>
                <text x={pos.x} y={pos.y} textAnchor={pos.anchor} fontSize={12} fontWeight={600} fill="var(--color-text-2)">{axis.label}</text>
                <text x={pos.x} y={n2(pos.y + 15)} textAnchor={pos.anchor} fontSize={12} fill="var(--color-muted)">
                  <tspan>/ {axis.scaleText}</tspan>
                  {clamp === 'high' && <tspan fill="var(--color-warn)" fontWeight={700}>{' '}超限</tspan>}
                  {clamp === 'negative' && <tspan fill="var(--color-bad)" fontWeight={700}>{' '}负甲</tspan>}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="ud-radar-legend ds-row-wrap ds-muted-xs" data-t="unit-radar-legend">
        {radar.hasComparison ? (
          <>
            <span className="ud-radar-legend-item ds-inline-sm"><svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true"><line x1="0" y1="4" x2="18" y2="4" stroke="var(--color-accent)" strokeWidth="2.2" /></svg><span>当前配置</span></span>
            <span className="ud-radar-legend-item ds-inline-sm"><svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true"><line x1="0" y1="4" x2="18" y2="4" stroke="var(--color-muted)" strokeWidth="1.6" strokeDasharray="4 3" /></svg><span>目录基础</span></span>
          </>
        ) : (
          <span className="ud-radar-legend-item ds-inline-sm"><svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true"><line x1="0" y1="4" x2="18" y2="4" stroke="var(--color-accent)" strokeWidth="2" /></svg><span>目录基础</span></span>
        )}
        <span className="ud-radar-legend-scale">固定全库标尺</span>
      </div>
    </div>
  );
}
