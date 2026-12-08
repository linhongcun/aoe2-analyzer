/**
 * 标准游牧（Nomad · 环海陆岛）单幅 2D 统计拓扑渲染器（Issue 1998）。
 * 无图内图层切换；100% 消费 tokens.css 双主题令牌，图外配双 KPI 摘要与溯源锚点按钮。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { buildNomadTopologyLayout } from '../mapNomadTopologyLayout';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, TopoLabelLayer, TopoScaleBar } from './MapTopologySvgBase';

export interface MapNomadTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly onJumpToProvenance?: () => void;
}

export function MapNomadTopologySvg({ model, seed, calibration, onJumpToProvenance }: MapNomadTopologySvgProps) {
  const layout = buildNomadTopologyLayout(model, seed);
  if (!layout) return null;

  const tierLabels = getQuantileTierLabels(calibration.state);
  const enemyRoute = getSpatialRoute(model, 'solo_to_nearest_enemy_tc_drop', 'solo');
  const isTeam = model.matchSize !== '1v1';
  const [v1, v2, v3] = layout.villagers;

  const legendItems = [
    { key: 'sea', swatchClass: 'map-nomad-swatch-sea', label: '外环海域与深海鱼' },
    { key: 'coast', swatchClass: 'map-nomad-swatch-coast', label: '主岛岸线与岸鱼' },
    { key: 'vil', swatchClass: 'map-nomad-swatch-vil', label: '3 散民汇合' },
    { key: 'own', swatchClass: 'map-nomad-swatch-own', label: '己方落城 TC' },
    { key: 'enemy', swatchClass: 'map-nomad-swatch-enemy', label: '最近敌 TC' },
    ...(isTeam ? [{ key: 'ally', swatchClass: 'map-nomad-swatch-ally', label: '最近队友 TC' }] : []),
    { key: 'close', swatchClass: 'map-nomad-swatch-close', label: '<18 / <25 格贴脸圈' },
    { key: 'dock', swatchClass: 'map-nomad-swatch-dock', label: '首船坞与水上距' },
  ];

  const afterFrame = (
    <div className="map-nomad-topo-foot ds-stack-md">
      <div className="map-nomad-topo-kpi-grid" data-testid="map-nomad-topo-kpis">
        <div className="map-dual-card is-walkable map-nomad-topo-kpi ds-subcard">
          <span className="map-wb-label">落城 TC 至最近敌方 TC（8 邻接可走）</span>
          <MapDualMetricReadout
            kind="walkable"
            metric={enemyRoute?.metric}
            seed={seed}
            calibrationState={calibration.state}
            compact
          />
        </div>
        <div className="map-dual-card is-walkable map-nomad-topo-kpi ds-subcard">
          <span className="map-wb-label">首船坞至最近深海鱼（水上路径）</span>
          <strong className="map-dual-primary num nw">{formatMapTiles1(layout.dockNearest1Tiles)} 格</strong>
          <span className="map-dual-sub-row">
            实测网格 <span className="num nw">{layout.actualGridDim}×{layout.actualGridDim} 格</span> · 多局统计拓扑（非单局地图快照）
          </span>
        </div>
      </div>
      {onJumpToProvenance && (
        <button
          type="button"
          className="map-spatial-anchor-btn"
          data-testid="map-nomad-topo-provenance-btn"
          onClick={onJumpToProvenance}
        >
          <span>查看全部 min–max 极值口径与 {calibration.sampleMatchCount} 局官方录像溯源清单</span>
          <Icon name="chevron-down" className="ic map-wb-inline-ic" />
        </button>
      )}
    </div>
  );

  return (
    <TopoCardShell
      headId="map-nomad-topo-head"
      title={`标准游牧 ${model.matchSize} 环海陆岛统计拓扑`}
      pill={
        <>
          <span className="num nw">{tierLabels.tierCode[seed]}</span> 档 · <span className="num nw">{layout.actualGridDim}×{layout.actualGridDim}</span>
        </>
      }
      svgRole="img"
      titleId="map-nomad-topo-svg-title"
      svgTitle={`标准游牧 ${model.matchSize} 环海陆岛多局统计拓扑示意（${tierLabels.tierCode[seed]} 档）`}
      mode="nomad"
      legendAriaLabel="游牧环海陆岛拓扑图例"
      legendItems={legendItems}
      afterFrame={afterFrame}
    >
      {/* 1. 外环海面与深海鱼环带 */}
      <rect x="0" y="0" width={layout.viewBoxSize} height={layout.viewBoxSize} rx="10" className="map-nomad-sea-bg" />
      <g data-topo-layer="deep-fish">
        {layout.deepFishRing.map((pt, i) => (
          <circle key={`df-${i}`} cx={pt.x} cy={pt.y} r="3.4" className="map-nomad-deep-fish" />
        ))}
      </g>

      {/* 2. 主岛陆地与可建船坞海岸线 + 岸鱼 */}
      <ellipse
        cx={layout.islandCenter.x}
        cy={layout.islandCenter.y}
        rx={layout.islandRx}
        ry={layout.islandRy}
        className="map-nomad-island"
      />
      <g data-topo-layer="shore-fish">
        {layout.shoreFishPoints.map((pt, i) => (
          <circle key={`sf-${i}`} cx={pt.x} cy={pt.y} r="2.4" className="map-nomad-shore-fish" />
        ))}
      </g>

      {/* 3. 三环靠海带（<=8 / 8-15 / >15 格）与零散林团 */}
      <ellipse
        cx={layout.islandCenter.x}
        cy={layout.islandCenter.y}
        rx={layout.coastalBandRx}
        ry={layout.coastalBandRy}
        className="map-nomad-band-ring"
      />
      <ellipse
        cx={layout.islandCenter.x}
        cy={layout.islandCenter.y}
        rx={layout.nearCoastBandRx}
        ry={layout.nearCoastBandRy}
        className="map-nomad-band-ring is-inner"
      />
      <g data-topo-layer="forests">
        {layout.forestGroves.map((g, i) => (
          <circle key={`for-${i}`} cx={g.x} cy={g.y} r={g.r} className="map-topo-canopy" />
        ))}
      </g>

      {/* 4. 3 散民三角形与汇合路径 */}
      <g data-topo-layer="villagers">
        <polygon
          points={`${v1.x.toFixed(1)},${v1.y.toFixed(1)} ${v2.x.toFixed(1)},${v2.y.toFixed(1)} ${v3.x.toFixed(1)},${v3.y.toFixed(1)}`}
          className="map-nomad-vil-tri"
        />
        {layout.villagers.map((v, i) => (
          <g key={`vil-${i}`}>
            <line x1={v.x} y1={v.y} x2={layout.ownTc.x} y2={layout.ownTc.y} className="map-nomad-vil-walk" />
            <circle cx={v.x} cy={v.y} r="4.5" className="map-nomad-vil-dot" />
          </g>
        ))}
      </g>

      {/* 5. 贴脸风险圈（严格按 20 格比例尺等比缩放） */}
      <g data-topo-layer="close-drop-rings">
        <circle cx={layout.ownTc.x} cy={layout.ownTc.y} r={layout.close25RadiusPx} className="map-nomad-ring-25" />
        <circle cx={layout.ownTc.x} cy={layout.ownTc.y} r={layout.close18RadiusPx} className="map-nomad-ring-18" />
      </g>

      {/* 6. 敌我可通行主路径与直线下界虚线 + 离散次级落城点 */}
      <g data-topo-layer="tc-paths">
        <line x1={layout.ownTc.x} y1={layout.ownTc.y} x2={layout.enemyTc.x} y2={layout.enemyTc.y} className="map-nomad-straight-line" />
        <path d={layout.enemyWalkablePathD} className="map-nomad-walk-enemy" />
        {layout.allyTc && layout.allyWalkablePathD && (
          <>
            <line x1={layout.ownTc.x} y1={layout.ownTc.y} x2={layout.allyTc.x} y2={layout.allyTc.y} className="map-nomad-straight-line is-ally" />
            <path d={layout.allyWalkablePathD} className="map-nomad-walk-ally" />
          </>
        )}
        {layout.secondaryTcs.map((tc, i) => (
          <rect
            key={`sec-${i}`}
            x={tc.x - 5}
            y={tc.y - 5}
            width="10"
            height="10"
            rx="2"
            className={tc.team === 'ally' ? 'map-nomad-sec-ally' : 'map-nomad-sec-enemy'}
          />
        ))}
      </g>

      {/* 7. 西南岸首船坞至最近 1-3 处深海鱼水上虚线 */}
      <g data-topo-layer="dock-water-paths">
        {layout.dockFishTargets.map((df, i) => (
          <line key={`dw-${i}`} x1={layout.dockPoint.x} y1={layout.dockPoint.y} x2={df.x} y2={df.y} className="map-nomad-water-path" />
        ))}
        <rect x={layout.dockPoint.x - 9} y={layout.dockPoint.y - 9} width="18" height="18" rx="3" className="map-nomad-dock-box" />
        <text x={layout.dockPoint.x} y={layout.dockPoint.y + 4} textAnchor="middle" className="map-nomad-dock-text">
          坞
        </text>
      </g>

      {/* TC 实体层（置路径上方防遮挡） */}
      <g data-topo-entity="own-tc">
        <rect x={layout.ownTc.x - 9} y={layout.ownTc.y - 9} width="18" height="18" rx="3" className="map-topo-tc-own" />
        <text x={layout.ownTc.x} y={layout.ownTc.y + 4} textAnchor="middle" className="map-topo-tc-own-text">
          TC
        </text>
      </g>
      <g data-topo-entity="enemy-tc">
        <rect x={layout.enemyTc.x - 9} y={layout.enemyTc.y - 9} width="18" height="18" rx="3" className="map-topo-tc-enemy" />
        <text x={layout.enemyTc.x} y={layout.enemyTc.y + 4} textAnchor="middle" className="map-topo-tc-enemy-text">
          敌
        </text>
      </g>
      {layout.allyTc && (
        <g data-topo-entity="ally-tc">
          <rect x={layout.allyTc.x - 9} y={layout.allyTc.y - 9} width="18" height="18" rx="3" className="map-nomad-tc-ally" />
          <text x={layout.allyTc.x} y={layout.allyTc.y + 4} textAnchor="middle" className="map-nomad-tc-ally-text">
            友
          </text>
        </g>
      )}

      <TopoScaleBar scaleBarPx={layout.scaleBar20Px} label="20 格" />
      <TopoLabelLayer boxes={layout.labelBoxes} />
    </TopoCardShell>
  );
}
