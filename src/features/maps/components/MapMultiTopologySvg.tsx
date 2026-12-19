/** 多人数（2v2 / 3v3 / 4v4）交互式 2D 比例拓扑图 SVG 渲染器与图外双终点摘要条。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MultiTopologyLayout } from '../mapMultiTopologyLayout';
import type { SpatialRoutePairCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE } from '../mapTopologyLayout';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, TopoCenterRelics, TopoLabelLayer, topoPointsAttr, TopoScaleBar, TopoSlotNodes } from './MapTopologySvgBase';

export interface MapMultiTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly layout: MultiTopologyLayout;
  readonly activeCard: SpatialRoutePairCard | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

export function MapMultiTopologySvg({ model, role, seed, calibration, layout, activeCard, onSelectRoute }: MapMultiTopologySvgProps) {
  const roleZh = role === 'pocket' ? '内家' : '边家';
  const tierLabels = getQuantileTierLabels(calibration.state);

  return (
    <TopoCardShell
      headId={`map-multi-topo-head-${model.mapId}`} title="交互式 2D 比例拓扑图" pill={<>{roleZh}</>}
      svgRole="group" titleId={`map-multi-topo-title-${model.mapId}-${model.matchSize}`}
      svgTitle={`${model.name} ${model.matchSize} 比例 2D 拓扑图`} mode="multi"
      legendAriaLabel="拓扑图图例"
      legendItems={[
        { key: 'self', swatchClass: 'map-multi-swatch-self', label: '我方基地（双环）' },
        { key: 'ally', swatchClass: 'map-multi-swatch-ally', label: '己方队友（方=边家 / 圆=内家）' },
        { key: 'enemy', swatchClass: 'map-multi-swatch-enemy', label: '敌方基地（虚框 / 高亮为当前目标）' },
        { key: 'relic', swatchClass: 'map-topo-swatch-relic', label: <>中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物</> },
        { key: 'route', swatchClass: 'map-multi-swatch-route', label: '选中路段（点击图上基地或右侧列表切换）' },
        { key: 'ring', swatchClass: 'map-multi-swatch-ring', label: <>名义出生环半径 <span className="num nw">{formatMapTiles1(layout.ringRadiusTiles)} 格</span></> },
      ]}
      afterFrame={activeCard ? (
        <div className="map-multi-summary ds-stack-md" data-testid="map-multi-summary">
          <div className="map-multi-summary-head ds-row-wrap-between">
            <span className="map-multi-summary-route ds-inline-wrap">当前路段：我方{roleZh}<Icon name="arrow-right" className="ic map-wb-inline-ic" /><strong>{activeCard.shortLabelZh}</strong></span>
            {calibration.state === 'calibrated' ? (
              <span className="map-wb-pill map-wb-pill-link nw">可通行路径 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span> <span className="num nw">{tierLabels.tierCode[seed]}</span></span>
            ) : (
              <span className="map-wb-pill map-wb-pill-warn nw">直线下界 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>样本</span>
            )}
          </div>
          <div className="map-multi-kpi-grid ds-grid-2">
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物' : '至任意墙/门'}</span>
              <MapDualMetricReadout kind="walkable" metric={activeCard.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
            </div>
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '全图最远圣物' : '至城门（门对门）'}</span>
              <MapDualMetricReadout kind="walkable" metric={activeCard.secondaryRoute?.metric} seed={seed} calibrationState={calibration.state} compact />
            </div>
          </div>
        </div>
      ) : null}
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={192} className="map-topo-clearing" />
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={layout.ringRadiusPx} className="map-multi-ring" />
      <line x1="24" y1={TOPO_VIEWBOX_SIZE / 2} x2={TOPO_VIEWBOX_SIZE - 24} y2={TOPO_VIEWBOX_SIZE / 2} className="map-multi-midline" />
      {layout.slots.map((n) => (
        <g key={`wall-${n.slotIndex}`}>
          <polyline points={topoPointsAttr(n.wallPoints)} className="map-multi-wall" />
          <circle cx={n.gate.x} cy={n.gate.y} r="3.6" className="map-multi-gate" />
        </g>
      ))}
      {layout.farthestRelicLine && <line x1={layout.farthestRelicLine.from.x} y1={layout.farthestRelicLine.from.y} x2={layout.farthestRelicLine.to.x} y2={layout.farthestRelicLine.to.y} className="map-multi-route-far" />}
      {layout.routeLine && (
        <line x1={layout.routeLine.from.x} y1={layout.routeLine.from.y} x2={layout.routeLine.to.x} y2={layout.routeLine.to.y} className={`map-multi-route-line${layout.activeIsRelic ? ' is-relic' : layout.activeIsAlly ? ' is-ally' : ' is-enemy'}`} data-testid="map-multi-active-line" />
      )}
      <TopoCenterRelics relics={layout.relics} relicCount={model.zones.center.relicCount} routeId={layout.relicPrimaryRouteId} active={layout.activeIsRelic} onSelectRoute={onSelectRoute} />
      <TopoSlotNodes slots={layout.slots} onSelectRoute={onSelectRoute} />
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（墙半径）`} />
      <TopoLabelLayer boxes={layout.labelBoxes} groupClassName="map-multi-label-group" />
    </TopoCardShell>
  );
}
