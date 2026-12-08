/** 1v1 比例 2D 封闭拓扑图 SVG 渲染器与纯物理图例栏（Issue 1988 / Issue 1995）。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { TOPO_VIEWBOX_SIZE, type TopologyLayout } from '../mapTopologyLayout';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, topoPointsAttr, TopoScaleBar, TopoTcPair } from './MapTopologySvgBase';

export interface MapTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: TopologyLayout;
  readonly seed: DistanceTier;
  readonly seedLabel: string;
  readonly calibration: MapCalibrationSummary;
}

const FOREST_RING_POINTS: readonly (readonly [number, number, number])[] = [
  [38, 38, 30],
  [92, 26, 24],
  [26, 92, 24],
  [382, 382, 30],
  [328, 394, 24],
  [394, 328, 24],
  [38, 382, 28],
  [382, 38, 28],
];

export function MapTopologySvg({ model, layout, seed, seedLabel, calibration }: MapTopologySvgProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);

  return (
    <TopoCardShell
      headId={`map-topo-head-${model.mapId}`}
      title="2D 封闭空间比例拓扑示意"
      pill={
        <>
          {seedLabel}（<span className="num nw">{tierLabels.tierCode[seed]}</span>） ·{' '}
          <span className="num nw">
            {model.topology.widthTiles}×{model.topology.heightTiles}
          </span>
        </>
      }
      svgRole="img"
      titleId={`map-topo-title-${model.mapId}`}
      svgTitle={`${model.name} 1v1 比例 2D 拓扑图`}
      legendAriaLabel="拓扑图图例"
      legendItems={[
        { key: 'forest', swatchClass: 'map-topo-swatch-forest', label: '外围与背靠树林' },
        { key: 'wall', swatchClass: 'map-topo-swatch-wall', label: '预建石墙与城门' },
        { key: 'gold', swatchClass: 'map-topo-swatch-gold', label: '主金（前向示意）/ 外金' },
        {
          key: 'back-gold',
          swatchClass: 'map-topo-swatch-gold-ghost',
          label: calibration.state === 'calibrated' ? '主金（非前向实测）' : '主金（背向示意，距离待校准）',
        },
        { key: 'stone', swatchClass: 'map-topo-swatch-stone', label: '主石 / 外石' },
        { key: 'food', swatchClass: 'map-topo-swatch-food', label: '自然食物' },
        {
          key: 'relic',
          swatchClass: 'map-topo-swatch-relic',
          label: (
            <>
              中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
            </>
          ),
        },
      ]}
      afterFrame={
        <div className="map-topo-key-scale ds-grid-2" data-testid="map-topo-key-scale">
          <div className="map-topo-key-scale-head ds-row-wrap-between">
            <span className="ds-field-label">
              关键尺度速览（{seedLabel} <span className="num nw">{tierLabels.tierCode[seed]}</span>）
            </span>
            <span className="map-wb-pill map-wb-pill-neutral nw">
              墙半径 <span className="num nw">{formatMapInt(model.topology.scriptWallRadiusTiles.value)} 格</span> · 墙厚{' '}
              <span className="num nw">{formatMapInt(model.topology.wallThicknessTiles)} 格</span>
            </span>
          </div>
          <div className="map-topo-key-box ds-subcard">
            <span className="ds-muted-xs">己门至最近敌墙/门</span>
            <MapDualMetricReadout kind="walkable" metric={model.distances.ownGateToEnemyGateTiles} seed={seed} calibrationState={calibration.state} compact />
          </div>
          <div className="map-topo-key-box ds-subcard">
            <span className="ds-muted-xs">己方 TC 至最近敌墙/门</span>
            <MapDualMetricReadout kind="walkable" metric={model.distances.ownTcToEnemyWallTiles} seed={seed} calibrationState={calibration.state} compact />
          </div>
        </div>
      }
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
      {FOREST_RING_POINTS.map(([cx, cy, r], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={r} className="map-topo-canopy" />
      ))}
      <polygon points="54,282 146,366 366,146 282,54 206,54 54,206" className="map-topo-clearing" />
      {layout.outerGoldPoints.map((p, i) => (
        <circle key={`og-${i}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-gold" />
      ))}
      {layout.outerStonePoints.map((p, i) => (
        <circle key={`os-${i}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-stone" />
      ))}
      {layout.relics.map((p, i) => (
        <path key={`relic-${i}`} d={topoDiamondPath(p, 5.5)} className="map-topo-relic" />
      ))}
      <polyline points={topoPointsAttr(layout.ownWallPoints)} className="map-topo-wall" />
      <polyline points={topoPointsAttr(layout.enemyWallPoints)} className="map-topo-wall" />
      {[layout.ownGate, layout.enemyGate].map((g, i) => (
        <g key={`gate-${i}`} transform={`translate(${g.x.toFixed(1)}, ${g.y.toFixed(1)}) rotate(45)`}>
          <rect x="-8" y="-3.5" width="16" height="7" rx="1.5" className="map-topo-gate" />
        </g>
      ))}
      {[layout.ownMainGold, layout.ownSecondaryGold, layout.enemySecondaryGold, layout.enemyMainGold].map((p, i) => (
        <circle key={`ig-${i}`} cx={p.x} cy={p.y} r="6" className="map-topo-res-gold" data-topo-gold={i === 3 ? 'forward' : undefined} />
      ))}
      <circle cx={layout.enemyBackGold.x} cy={layout.enemyBackGold.y} r="6" className="map-topo-res-gold is-ghost" data-topo-gold="back" />
      {[layout.ownMainStone, layout.enemyMainStone].map((p, i) => (
        <circle key={`is-${i}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-stone" />
      ))}
      {[...layout.ownFoodPoints, ...layout.enemyFoodPoints].map((p, i) => (
        <circle key={`fd-${i}`} cx={p.x} cy={p.y} r="4" className="map-topo-res-food" />
      ))}
      <TopoTcPair ownTc={layout.ownTc} enemyTc={layout.enemyTc} />
      <line x1={layout.ownGate.x} y1={layout.ownGate.y} x2={layout.enemyGate.x} y2={layout.enemyGate.y} className="map-topo-ruler-line" />
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（墙半径）`} yOffset={22} />
      <TopoLabelLayer boxes={layout.labelBoxes} />
    </TopoCardShell>
  );
}
