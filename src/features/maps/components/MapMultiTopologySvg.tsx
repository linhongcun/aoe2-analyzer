/** 多人数（2v2 / 3v3 / 4v4）交互式 2D 比例拓扑图 SVG 渲染器、图外双终点摘要条与 6 项图例（Issue 1952 / Issue 1995）。 */
import type { KeyboardEvent } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MultiTopologyLayout } from '../mapMultiTopologyLayout';
import type { SpatialRoutePairCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE } from '../mapTopologyLayout';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, topoPointsAttr, TopoScaleBar } from './MapTopologySvgBase';

export interface MapMultiTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly layout: MultiTopologyLayout;
  readonly activeCard: SpatialRoutePairCard | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

const onActivateKey = (event: KeyboardEvent<SVGGElement>, action: () => void) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
};

export function MapMultiTopologySvg({ model, role, seed, calibration, layout, activeCard, onSelectRoute }: MapMultiTopologySvgProps) {
  const roleZh = role === 'pocket' ? '内家' : '边家';
  const tierLabels = getQuantileTierLabels(calibration.state);

  return (
    <TopoCardShell
      headId={`map-multi-topo-head-${model.mapId}`}
      title="交互式 2D 比例拓扑图"
      pill={
        <>
          <span className="num nw">{model.matchSize}</span> ·{' '}
          <span className="num nw">
            {model.topology.widthTiles}×{model.topology.heightTiles}
          </span>{' '}
          · {roleZh}
        </>
      }
      svgRole="group"
      titleId={`map-multi-topo-title-${model.mapId}-${model.matchSize}`}
      svgTitle={`${model.name} ${model.matchSize} 比例 2D 拓扑图`}
      mode="multi"
      legendAriaLabel="拓扑图图例"
      legendItems={[
        { key: 'self', swatchClass: 'map-multi-swatch-self', label: '我方基地（双环）' },
        { key: 'ally', swatchClass: 'map-multi-swatch-ally', label: '己方队友（方=边家 / 圆=内家）' },
        { key: 'enemy', swatchClass: 'map-multi-swatch-enemy', label: '敌方基地（虚框 / 高亮为当前目标）' },
        {
          key: 'relic',
          swatchClass: 'map-topo-swatch-relic',
          label: (
            <>
              中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
            </>
          ),
        },
        { key: 'route', swatchClass: 'map-multi-swatch-route', label: '选中路段（点击图上基地或右侧列表切换）' },
        {
          key: 'ring',
          swatchClass: 'map-multi-swatch-ring',
          label: (
            <>
              名义出生环半径 <span className="num nw">{formatMapTiles1(layout.ringRadiusTiles)} 格</span>
            </>
          ),
        },
      ]}
      afterFrame={
        activeCard ? (
          <div className="map-multi-summary ds-stack-md" data-testid="map-multi-summary">
            <div className="map-multi-summary-head ds-row-wrap-between">
              <span className="map-multi-summary-route ds-inline-wrap">
                当前路段：我方{roleZh}
                <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                <strong>{activeCard.shortLabelZh}</strong>
              </span>
              {calibration.state === 'calibrated' ? (
                <span className="map-wb-pill map-wb-pill-link nw">
                  可通行路径 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>{' '}
                  <span className="num nw">{tierLabels.tierCode[seed]}</span>
                </span>
              ) : (
                <span className="map-wb-pill map-wb-pill-warn nw">
                  直线下界 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>样本
                </span>
              )}
            </div>
            <div className="map-multi-kpi-grid ds-grid-2">
              <div className="map-multi-kpi-box ds-surface ds-stack-md">
                <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物' : '至任意墙/门'}</span>
                <MapDualMetricReadout
                  kind="walkable"
                  metric={activeCard.primaryRoute.metric}
                  seed={seed}
                  calibrationState={calibration.state}
                  compact
                />
              </div>
              <div className="map-multi-kpi-box ds-surface ds-stack-md">
                <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '全图最远圣物' : '至城门（门对门）'}</span>
                <MapDualMetricReadout
                  kind="walkable"
                  metric={activeCard.secondaryRoute?.metric}
                  seed={seed}
                  calibrationState={calibration.state}
                  compact
                />
              </div>
            </div>
          </div>
        ) : null
      }
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={192} className="map-topo-clearing" />
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={layout.ringRadiusPx} className="map-multi-ring" />
      <line x1="24" y1={TOPO_VIEWBOX_SIZE / 2} x2={TOPO_VIEWBOX_SIZE - 24} y2={TOPO_VIEWBOX_SIZE / 2} className="map-multi-midline" />
      {layout.slots.map((node) => (
        <g key={`wall-${node.slotIndex}`}>
          <polyline points={topoPointsAttr(node.wallPoints)} className="map-multi-wall" />
          <circle cx={node.gate.x} cy={node.gate.y} r="3.6" className="map-multi-gate" />
        </g>
      ))}
      {layout.farthestRelicLine && (
        <line
          x1={layout.farthestRelicLine.from.x}
          y1={layout.farthestRelicLine.from.y}
          x2={layout.farthestRelicLine.to.x}
          y2={layout.farthestRelicLine.to.y}
          className="map-multi-route-far"
        />
      )}
      {layout.routeLine && (
        <line
          x1={layout.routeLine.from.x}
          y1={layout.routeLine.from.y}
          x2={layout.routeLine.to.x}
          y2={layout.routeLine.to.y}
          className={`map-multi-route-line${layout.activeIsRelic ? ' is-relic' : layout.activeIsAlly ? ' is-ally' : ' is-enemy'}`}
          data-testid="map-multi-active-line"
        />
      )}
      {layout.relicPrimaryRouteId ? (
        <g
          role="button"
          tabIndex={0}
          aria-pressed={layout.activeIsRelic}
          aria-label={`选择中场 ${model.zones.center.relicCount} 件圣物路段`}
          className="map-multi-interactive"
          data-topo-relics="center"
          data-topo-route={layout.relicPrimaryRouteId}
          onClick={() => onSelectRoute(layout.relicPrimaryRouteId!)}
          onKeyDown={(e) => onActivateKey(e, () => onSelectRoute(layout.relicPrimaryRouteId!))}
        >
          <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r="34" fill="transparent" />
          {layout.relics.map((pt, i) => (
            <path
              key={`relic-${i}`}
              d={topoDiamondPath(pt, layout.activeIsRelic ? 6.2 : 5.4)}
              className={`map-topo-relic${layout.activeIsRelic ? ' is-selected' : ''}`}
            />
          ))}
        </g>
      ) : (
        <g data-topo-relics="center">
          {layout.relics.map((pt, i) => (
            <path key={`relic-${i}`} d={topoDiamondPath(pt, 5.4)} className="map-topo-relic" />
          ))}
        </g>
      )}
      {layout.slots.map((node) => {
        const isPocket = node.role === 'pocket';
        const suffix = node.isSelf ? 'self' : `${node.team === 'self' ? 'ally' : 'enemy'}${node.isSelectedTarget ? ' is-selected' : ''}`;
        const inner = (
          <>
            {node.boundRouteId && <circle cx={node.tc.x} cy={node.tc.y} r="24" fill="transparent" />}
            {node.isSelf &&
              (isPocket ? (
                <circle cx={node.tc.x} cy={node.tc.y} r="15.5" className="map-multi-self-ring" />
              ) : (
                <rect x={node.tc.x - 14.5} y={node.tc.y - 14.5} width="29" height="29" rx="6" className="map-multi-self-ring" />
              ))}
            {isPocket ? (
              <circle cx={node.tc.x} cy={node.tc.y} r="12" className={`map-multi-node-${suffix}`} />
            ) : (
              <rect x={node.tc.x - 11} y={node.tc.y - 11} width="22" height="22" rx="4" className={`map-multi-node-${suffix}`} />
            )}
            <text x={node.tc.x} y={node.tc.y + 4} textAnchor="middle" className={`map-multi-node-text-${suffix}`}>
              {node.roleChar}
            </text>
          </>
        );
        return node.boundRouteId ? (
          <g
            key={`slot-${node.slotIndex}`}
            role="button"
            tabIndex={0}
            aria-pressed={node.isSelectedTarget}
            aria-label={`查看至${node.shortLabel}路段`}
            className="map-multi-interactive"
            data-topo-slot={node.slotIndex}
            data-topo-route={node.boundRouteId}
            onClick={() => onSelectRoute(node.boundRouteId!)}
            onKeyDown={(e) => onActivateKey(e, () => onSelectRoute(node.boundRouteId!))}
          >
            {inner}
          </g>
        ) : (
          <g key={`slot-${node.slotIndex}`} data-topo-slot={node.slotIndex}>
            {inner}
          </g>
        );
      })}
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（墙半径）`} />
      <TopoLabelLayer boxes={layout.labelBoxes} groupClassName="map-multi-label-group" />
    </TopoCardShell>
  );
}
