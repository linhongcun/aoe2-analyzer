/** 标准游牧（Nomad · 环海陆岛）单幅 2D 统计拓扑渲染器。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { buildNomadTopologyLayout } from '../mapNomadTopologyLayout';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, TopoLabelLayer, TopoScaleBar } from './MapTopologySvgBase';

export interface MapNomadTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapNomadTopologySvg({ model, seed, calibration }: MapNomadTopologySvgProps) {
  const layout = buildNomadTopologyLayout(model, seed);
  if (!layout) return null;

  const tierLabels = getQuantileTierLabels(calibration.state);
  const enemyRoute = getSpatialRoute(model, 'solo_to_nearest_enemy_tc_drop', 'solo');
  const isTeam = model.matchSize !== '1v1';
  const [v1, v2, v3] = layout.villagers;

  const tcBadges = [
    { key: 'own-tc', pt: layout.ownTc, box: 'map-topo-tc-own', txt: 'map-topo-tc-own-text', label: 'TC' },
    { key: 'enemy-tc', pt: layout.enemyTc, box: 'map-topo-tc-enemy', txt: 'map-topo-tc-enemy-text', label: '敌' },
    ...(layout.allyTc ? [{ key: 'ally-tc', pt: layout.allyTc, box: 'map-nomad-tc-ally', txt: 'map-nomad-tc-ally-text', label: '友' }] : []),
  ];

  return (
    <TopoCardShell
      headId="map-nomad-topo-head" title="环海陆岛统计拓扑"
      pill={<><span className="num nw">{tierLabels.tierCode[seed]}</span> 档</>}
      svgRole="img" titleId="map-nomad-topo-svg-title"
      svgTitle={`标准游牧 ${model.matchSize} 环海陆岛多局统计拓扑示意（${tierLabels.tierCode[seed]} 档）`} mode="nomad"
      legendAriaLabel="游牧环海陆岛拓扑图例"
      legendItems={[
        { key: 'sea', swatchClass: 'map-nomad-swatch-sea', label: '外环海域与深海鱼' },
        { key: 'coast', swatchClass: 'map-nomad-swatch-coast', label: '主岛岸线与岸鱼' },
        { key: 'vil', swatchClass: 'map-nomad-swatch-vil', label: '3 散民汇合' },
        { key: 'own', swatchClass: 'map-nomad-swatch-own', label: '己方落城 TC' },
        { key: 'enemy', swatchClass: 'map-nomad-swatch-enemy', label: '最近敌 TC' },
        ...(isTeam ? [{ key: 'ally', swatchClass: 'map-nomad-swatch-ally', label: '最近队友 TC' }] : []),
        { key: 'close', swatchClass: 'map-nomad-swatch-close', label: '<18 / <25 格贴脸圈' },
        { key: 'dock', swatchClass: 'map-nomad-swatch-dock', label: '首船坞与水上距' },
      ]}
      afterFrame={
        <div className="map-nomad-topo-foot ds-stack-md">
          <div className="map-nomad-topo-kpi-grid" data-testid="map-nomad-topo-kpis">
            <div className="map-dual-card is-walkable map-nomad-topo-kpi ds-subcard">
              <span className="map-wb-label">落城 TC 至最近敌方 TC（8 邻接可走）</span>
              <MapDualMetricReadout kind="walkable" metric={enemyRoute?.metric} seed={seed} calibrationState={calibration.state} compact />
            </div>
            <div className="map-dual-card is-walkable map-nomad-topo-kpi ds-subcard">
              <span className="map-wb-label">首船坞至最近深海鱼（水上路径）</span>
              <strong className="map-dual-primary num nw">{formatMapTiles1(layout.dockNearest1Tiles)} 格</strong>
              <span className="map-dual-sub-row">实测网格 <span className="num nw">{layout.actualGridDim}×{layout.actualGridDim} 格</span> · 多局统计拓扑（非单局地图快照）</span>
            </div>
          </div>
        </div>
      }
    >
      <rect x="0" y="0" width={layout.viewBoxSize} height={layout.viewBoxSize} rx="10" className="map-nomad-sea-bg" />
      <g data-topo-layer="deep-fish">{layout.deepFishRing.map((pt, i) => <circle key={`df-${i}`} cx={pt.x} cy={pt.y} r="3.4" className="map-nomad-deep-fish" />)}</g>
      <ellipse cx={layout.islandCenter.x} cy={layout.islandCenter.y} rx={layout.islandRx} ry={layout.islandRy} className="map-nomad-island" />
      <g data-topo-layer="shore-fish">{layout.shoreFishPoints.map((pt, i) => <circle key={`sf-${i}`} cx={pt.x} cy={pt.y} r="2.4" className="map-nomad-shore-fish" />)}</g>
      <ellipse cx={layout.islandCenter.x} cy={layout.islandCenter.y} rx={layout.coastalBandRx} ry={layout.coastalBandRy} className="map-nomad-band-ring" />
      <ellipse cx={layout.islandCenter.x} cy={layout.islandCenter.y} rx={layout.nearCoastBandRx} ry={layout.nearCoastBandRy} className="map-nomad-band-ring is-inner" />
      <g data-topo-layer="forests">{layout.forestGroves.map((g, i) => <circle key={`for-${i}`} cx={g.x} cy={g.y} r={g.r} className="map-topo-canopy" />)}</g>
      <g data-topo-layer="villagers">
        <polygon points={`${v1.x.toFixed(1)},${v1.y.toFixed(1)} ${v2.x.toFixed(1)},${v2.y.toFixed(1)} ${v3.x.toFixed(1)},${v3.y.toFixed(1)}`} className="map-nomad-vil-tri" />
        {layout.villagers.map((v, i) => (
          <g key={`vil-${i}`}><line x1={v.x} y1={v.y} x2={layout.ownTc.x} y2={layout.ownTc.y} className="map-nomad-vil-walk" /><circle cx={v.x} cy={v.y} r="4.5" className="map-nomad-vil-dot" /></g>
        ))}
      </g>
      <g data-topo-layer="close-drop-rings">
        <circle cx={layout.ownTc.x} cy={layout.ownTc.y} r={layout.close25RadiusPx} className="map-nomad-ring-25" />
        <circle cx={layout.ownTc.x} cy={layout.ownTc.y} r={layout.close18RadiusPx} className="map-nomad-ring-18" />
      </g>
      <g data-topo-layer="tc-paths">
        <line x1={layout.ownTc.x} y1={layout.ownTc.y} x2={layout.enemyTc.x} y2={layout.enemyTc.y} className="map-nomad-straight-line" />
        <path d={layout.enemyWalkablePathD} className="map-nomad-walk-enemy" />
        {layout.allyTc && layout.allyWalkablePathD && (
          <><line x1={layout.ownTc.x} y1={layout.ownTc.y} x2={layout.allyTc.x} y2={layout.allyTc.y} className="map-nomad-straight-line is-ally" /><path d={layout.allyWalkablePathD} className="map-nomad-walk-ally" /></>
        )}
        {layout.secondaryTcs.map((tc, i) => <rect key={`sec-${i}`} x={tc.x - 5} y={tc.y - 5} width="10" height="10" rx="2" className={tc.team === 'ally' ? 'map-nomad-sec-ally' : 'map-nomad-sec-enemy'} />)}
      </g>
      <g data-topo-layer="dock-water-paths">
        {layout.dockFishTargets.map((df, i) => <line key={`dw-${i}`} x1={layout.dockPoint.x} y1={layout.dockPoint.y} x2={df.x} y2={df.y} className="map-nomad-water-path" />)}
        <rect x={layout.dockPoint.x - 9} y={layout.dockPoint.y - 9} width="18" height="18" rx="3" className="map-nomad-dock-box" />
        <text x={layout.dockPoint.x} y={layout.dockPoint.y + 4} textAnchor="middle" className="map-nomad-dock-text">坞</text>
      </g>
      {tcBadges.map((b) => (
        <g key={b.key} data-topo-entity={b.key}>
          <rect x={b.pt.x - 9} y={b.pt.y - 9} width="18" height="18" rx="3" className={b.box} />
          <text x={b.pt.x} y={b.pt.y + 4} textAnchor="middle" className={b.txt}>{b.label}</text>
        </g>
      ))}
      <TopoScaleBar scaleBarPx={layout.scaleBar20Px} label="20 格" />
      <TopoLabelLayer boxes={layout.labelBoxes} />
    </TopoCardShell>
  );
}
