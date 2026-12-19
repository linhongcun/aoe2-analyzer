/** 开放图团战（2v2 / 3v3 / 4v4）无围墙 4/6/8 家交互式 2D 比例拓扑图 SVG 渲染器与图外双口径摘要条。 */
import type { KeyboardEvent } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatDetourDelta, formatDetourRatio, formatMapInt, formatMapTiles1, getQuantileTierLabels, resolveDualDistance } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { OpenTeamTopologyLayout } from '../mapOpenTeamTopologyLayout';
import type { SpatialRoutePairCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE, type TopoPoint } from '../mapTopologyShared';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, TopoCenterRelics, TopoLabelLayer, TopoScaleBar, TopoSlotNodes } from './MapTopologySvgBase';

export interface MapOpenTeamTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly layout: OpenTeamTopologyLayout;
  readonly activeCard: SpatialRoutePairCard | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

function arrowHeadPoints(tip: TopoPoint, from: TopoPoint, size = 7.5): string {
  const dx = tip.x - from.x, dy = tip.y - from.y, len = Math.hypot(dx, dy) || 1;
  const bx = tip.x - (dx / len) * size, by = tip.y - (dy / len) * size;
  const px = -(dy / len) * (size * 0.52), py = (dx / len) * (size * 0.52);
  return `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

export function MapOpenTeamTopologySvg({ model, role, seed, calibration, layout, activeCard, onSelectRoute }: MapOpenTeamTopologySvgProps) {
  const roleZh = role === 'pocket' ? '内家' : '边家';
  const tierLabels = getQuantileTierLabels(calibration.state);
  const activeDual = activeCard ? resolveDualDistance(activeCard.primaryRoute.metric) : null;

  const handleKeyDown = (event: KeyboardEvent<SVGGElement>, routeId: MapSpatialRouteId) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectRoute(routeId); return; }
    const targets = layout.interactiveTargets;
    if (targets.length <= 1) return;
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const curIdx = targets.findIndex((t) => t.routeId === routeId);
    const next = targets[(Math.max(0, curIdx) + step + targets.length) % targets.length];
    if (next) onSelectRoute(next.routeId);
  };

  return (
    <TopoCardShell
      headId={`map-open-team-topo-head-${model.mapId}`} title="无围墙 2D 开放空间拓扑" pill={<>{roleZh}</>}
      svgRole="group" titleId={`map-open-team-topo-title-${model.mapId}-${model.matchSize}`}
      svgTitle={`${model.name} ${model.matchSize} 无围墙开放空间比例拓扑图`} mode="open-team"
      legendAriaLabel="开放图团战拓扑图图例"
      legendItems={[
        { key: 'self', swatchClass: 'map-multi-swatch-self', label: '我方基地（双环 · 无围墙）' },
        { key: 'ally', swatchClass: 'map-multi-swatch-ally', label: '己方队友（方=边家 / 圆=内家）' },
        { key: 'enemy', swatchClass: 'map-multi-swatch-enemy', label: '敌方基地（虚框 / 高亮目标）' },
        { key: 'elev', swatchClass: 'map-open-swatch-elev', label: '高地起伏等高晕圈示意' },
        { key: 'forest', swatchClass: 'map-topo-swatch-forest', label: '零散林团（非封闭）' },
        { key: 'route', swatchClass: 'map-multi-swatch-route', label: '主推进轴（弱虚线为参考轴）' },
      ]}
      afterFrame={activeCard ? (
        <div className="map-multi-summary ds-stack-md" data-testid="map-open-team-summary">
          <div className="map-multi-summary-head ds-row-wrap-between">
            <span className="map-multi-summary-route ds-inline-wrap">当前推进轴：我方{roleZh}<Icon name="arrow-right" className="ic map-wb-inline-ic" /><strong>{activeCard.shortLabelZh}</strong></span>
            <span className="map-wb-pill map-wb-pill-link nw">可通行路径 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span> <span className="num nw">{tierLabels.tierCode[seed]}</span></span>
          </div>
          <div className="map-multi-kpi-grid ds-grid-2">
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物' : '8 邻接可通行路径'}</span>
              <MapDualMetricReadout kind="walkable" metric={activeCard.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
            </div>
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '全图最远圣物' : 'TC 边缘直线下界'}</span>
              {activeCard.isRelic ? (
                <MapDualMetricReadout kind="walkable" metric={activeCard.secondaryRoute?.metric} seed={seed} calibrationState={calibration.state} compact />
              ) : activeDual?.known && activeDual.straightRange && activeDual.primaryRange ? (
                <div className="map-dual-readout is-straight is-compact">
                  <div className="map-dual-main-row">
                    <strong className="map-dual-primary num nw">{formatMapTiles1(activeDual.straightRange[seed])} 格</strong>
                    <span className="map-dual-span">{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(activeDual.straightRange.min)}–{formatMapTiles1(activeDual.straightRange.max)} 格</span></span>
                  </div>
                  <div className="map-dual-sub-row">
                    绕行增量 <span className="num nw">{formatDetourDelta(activeDual.primaryRange[seed], activeDual.straightRange[seed])}</span>
                    {formatDetourRatio(activeDual.primaryRange[seed], activeDual.straightRange[seed]) && <> / <span className="num nw">{formatDetourRatio(activeDual.primaryRange[seed], activeDual.straightRange[seed])}</span></>}
                  </div>
                </div>
              ) : <div className="map-dual-readout is-unknown is-compact"><span className="map-dual-unknown">未采样</span></div>}
            </div>
          </div>
        </div>
      ) : null}
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-open-terrain-bg" />
      <rect x="20" y="20" width={TOPO_VIEWBOX_SIZE - 40} height={TOPO_VIEWBOX_SIZE - 40} rx="6" className="map-open-bounds-frame" />
      {layout.elevationHalos.map((h) => (
        <g key={h.id} transform={`rotate(${h.rotateDeg} ${h.cx.toFixed(1)} ${h.cy.toFixed(1)})`}>
          <ellipse cx={h.cx} cy={h.cy} rx={h.rx} ry={h.ry} className="map-open-elev-halo" />
          <ellipse cx={h.cx} cy={h.cy} rx={h.rx * 0.62} ry={h.ry * 0.62} className="map-open-elev-ring" />
        </g>
      ))}
      {layout.forestPatches.map((p) => <ellipse key={p.id} cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} transform={`rotate(${p.rotateDeg} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)})`} className="map-open-forest-patch" />)}
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={layout.ringRadiusPx} className="map-multi-ring" />
      <line x1="28" y1={TOPO_VIEWBOX_SIZE / 2} x2={TOPO_VIEWBOX_SIZE - 28} y2={TOPO_VIEWBOX_SIZE / 2} className="map-multi-midline" />
      {layout.referenceLines.map((l) => <line key={`ref-${l.routeId}`} x1={l.from.x} y1={l.from.y} x2={l.to.x} y2={l.to.y} className={`map-open-ref-line is-${l.tone}`} data-topo-ref-route={l.routeId} />)}
      {layout.primaryLine && (
        <g data-testid="map-open-team-active-line">
          <line x1={layout.primaryLine.from.x} y1={layout.primaryLine.from.y} x2={layout.primaryLine.to.x} y2={layout.primaryLine.to.y} className={`map-multi-route-line is-${layout.primaryLine.tone}`} />
          <polygon points={arrowHeadPoints(layout.primaryLine.to, layout.primaryLine.from)} className={`map-open-route-arrow is-${layout.primaryLine.tone}`} />
        </g>
      )}
      <TopoCenterRelics relics={layout.relics} relicCount={model.zones.center.relicCount} routeId={layout.relicPrimaryRouteId} active={layout.activeIsRelic} interactiveClass="map-open-node-btn" onSelectRoute={onSelectRoute} onKeyDown={handleKeyDown} />
      <TopoSlotNodes slots={layout.slots} interactiveClass="map-open-node-btn" ariaSuffix="开放推进轴" onSelectRoute={onSelectRoute} onKeyDown={handleKeyDown} />
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格`} />
      <TopoLabelLayer boxes={layout.labelBoxes} groupClassName="map-multi-label-group" />
    </TopoCardShell>
  );
}
