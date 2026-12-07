/** 1v1 比例 2D 封闭拓扑图 SVG 渲染器与图例栏（issue 1867）。 */
import type { RangeCoverageStatus } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { TOPO_VIEWBOX_SIZE, type TopologyLayout } from '../mapTopologyLayout';
import type { MapOverlayPosition } from '../mapWorkbenchContract';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, topoPointsAttr, TopoScaleBar, TopoTcPair } from './MapTopologySvgBase';

export interface MapTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: TopologyLayout;
  readonly seedLabel: string;
  readonly posLabel: string;
  readonly pos?: MapOverlayPosition;
}

const statusStrokeVar = (s: RangeCoverageStatus) =>
  s === 'covered' ? 'var(--color-good)' : s === 'seedDependent' ? 'var(--color-warn)' : s === 'outOfRange' ? 'var(--color-bad)' : 'var(--color-muted)';

const FOREST_RING_POINTS: readonly (readonly [number, number, number])[] = [
  [38, 38, 30], [92, 26, 24], [26, 92, 24], [382, 382, 30], [328, 394, 24], [394, 328, 24], [38, 382, 28], [382, 38, 28],
];

export function MapTopologySvg({ model, layout, seedLabel, posLabel, pos }: MapTopologySvgProps) {
  const isOffense = (pos ?? (posLabel === '我方防守位' ? 'defense' : 'offense')) === 'offense';
  const conditionalRange = isOffense && layout.goldpos === 'unknown';
  const rangeBox = layout.labelBoxes.find((box) => box.id === 'range-badge');

  return (
    <TopoCardShell
      headId={`map-topo-head-${model.mapId}`}
      title="交互式 2D 比例拓扑图"
      pill={`${seedLabel}档位 · ${posLabel}`}
      svgRole="img"
      titleId={`map-topo-title-${model.mapId}`}
      svgTitle={`${model.name} 1v1 比例 2D 拓扑图`}
      legendAriaLabel="拓扑图图例"
      legendItems={[
        { key: 'forest', swatchClass: 'map-topo-swatch-forest', label: '外围与背靠树林' },
        { key: 'wall', swatchClass: 'map-topo-swatch-wall', label: '预建石墙与城门' },
        { key: 'gold', swatchClass: 'map-topo-swatch-gold', label: '主金 / 外金' },
        { key: 'stone', swatchClass: 'map-topo-swatch-stone', label: '主石 / 外石' },
        { key: 'food', swatchClass: 'map-topo-swatch-food', label: '自然食物' },
        { key: 'relic', swatchClass: 'map-topo-swatch-relic', label: <>中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物</> },
        { key: 'range', swatchClass: 'map-topo-swatch-range', label: '建筑射程圈' },
        ...(layout.goldpos === 'unknown' ? [{ key: 'ghost', swatchClass: 'map-topo-swatch-gold-ghost', label: '敌主金未侦察：前金或背金（虚线）' }] : []),
        ...(layout.goldpos === 'back' ? [{ key: 'back', swatchClass: 'map-topo-swatch-gold-back', label: '背金示意位置，距离待校准' }] : []),
      ]}
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
      {FOREST_RING_POINTS.map(([cx, cy, r], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={r} className="map-topo-canopy" />
      ))}
      <polygon points="54,282 146,366 366,146 282,54 206,54 54,206" className="map-topo-clearing" />
      {layout.outerGoldPoints.map((p, i) => <circle key={`og-${i}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-gold" />)}
      {layout.outerStonePoints.map((p, i) => <circle key={`os-${i}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-stone" />)}
      <rect x={layout.forwardWorkshop.x - 4.5} y={layout.forwardWorkshop.y - 4.5} width="9" height="9" rx="1.5" className="map-topo-workshop" />
      {layout.relics.map((p, i) => <path key={`relic-${i}`} d={topoDiamondPath(p, 5.5)} className="map-topo-relic" />)}
      <polyline points={topoPointsAttr(layout.ownWallPoints)} className="map-topo-wall" />
      <polyline points={topoPointsAttr(layout.enemyWallPoints)} className="map-topo-wall" />
      {[layout.ownGate, layout.enemyGate].map((g, i) => (
        <g key={`gate-${i}`} transform={`translate(${g.x.toFixed(1)}, ${g.y.toFixed(1)}) rotate(45)`}>
          <rect x="-8" y="-3.5" width="16" height="7" rx="1.5" className="map-topo-gate" />
        </g>
      ))}
      {[layout.ownMainGold, layout.ownSecondaryGold, layout.enemySecondaryGold].map((p, i) => <circle key={`ig-${i}`} cx={p.x} cy={p.y} r="6" className="map-topo-res-gold" />)}
      {layout.goldpos === 'forward' && <circle cx={layout.enemyMainGold.x} cy={layout.enemyMainGold.y} r="6" className="map-topo-res-gold" data-topo-gold="forward" />}
      {layout.goldpos === 'unknown' && (
        <>
          <circle cx={layout.enemyMainGold.x} cy={layout.enemyMainGold.y} r="6" className="map-topo-res-gold is-ghost" data-topo-gold="unknown-front" />
          <circle cx={layout.enemyBackGold.x} cy={layout.enemyBackGold.y} r="6" className="map-topo-res-gold is-ghost" data-topo-gold="unknown-back" />
        </>
      )}
      {layout.goldpos === 'back' && <circle cx={layout.enemyBackGold.x} cy={layout.enemyBackGold.y} r="6" className="map-topo-res-gold is-back-sample" data-topo-gold="back" />}
      {[layout.ownMainStone, layout.enemyMainStone].map((p, i) => <circle key={`is-${i}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-stone" />)}
      {[...layout.ownFoodPoints, ...layout.enemyFoodPoints].map((p, i) => <circle key={`fd-${i}`} cx={p.x} cy={p.y} r="4" className="map-topo-res-food" />)}
      <TopoTcPair ownTc={layout.ownTc} enemyTc={layout.enemyTc} />
      {layout.activeAnchor && layout.rangeRadiusPx !== null && (
        <g data-testid="map-topo-range-overlay">
          <circle cx={layout.activeAnchor.x} cy={layout.activeAnchor.y} r={layout.rangeRadiusPx} className={conditionalRange ? 'map-topo-range-circle is-conditional' : 'map-topo-range-circle'} />
          {layout.targetMarkers.map((m) => (
            <circle
              key={m.id}
              cx={m.point.x}
              cy={m.point.y}
              r={m.radiusPx}
              fill="none"
              stroke={m.conditional ? 'var(--color-warn)' : statusStrokeVar(m.status)}
              strokeWidth="2.5"
              strokeDasharray={m.conditional ? '4 2' : undefined}
              data-topo-target={m.id}
            />
          ))}
          <circle cx={layout.activeAnchor.x} cy={layout.activeAnchor.y} r="4.5" className="map-topo-anchor-dot" />
        </g>
      )}
      <line x1={layout.ownGate.x} y1={layout.ownGate.y} x2={layout.enemyGate.x} y2={layout.enemyGate.y} className="map-topo-ruler-line" />
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（墙半径）`} yOffset={22} />
      {layout.rangeLeaderTarget && rangeBox && (
        <line x1={layout.rangeLeaderTarget.x} y1={layout.rangeLeaderTarget.y} x2={rangeBox.x + rangeBox.width / 2} y2={rangeBox.y + rangeBox.height / 2} className="map-topo-leader" />
      )}
      <TopoLabelLayer boxes={layout.labelBoxes} />
    </TopoCardShell>
  );
}
