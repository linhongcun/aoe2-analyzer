/** 2v2 / 3v3 / 4v4 角色空间距离检视面板。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { getSpatialRoleCaveat, type SpatialRoutePairCard } from '../mapSpatialUi';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { MapRoutesPanelShell } from './MapWorkbenchPrimitives';

export interface MapSpatialRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly SpatialRoutePairCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

export function MapSpatialRoutesPanel({ model, role, seed, calibration, cards, activeRouteId, onSelectRoute }: MapSpatialRoutesPanelProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  return (
    <MapRoutesPanelShell
      headId={`map-spatial-routes-head-${model.mapId}`} testId="map-spatial-routes-panel" icon="move-horizontal"
      title="角色空间距离检视" matchSize={model.matchSize} rolePillZh={model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家'}
      calibration={calibration} caveat={getSpatialRoleCaveat(model.matchSize, role)}
      intro={<>点击任意路段可在左侧拓扑图同步高亮。默认主读数为 8 邻接加权可通行路径（{tierLabels.minShort} / {tierLabels.typicalShort} / {tierLabels.maxShort}），同卡副注直线下界与绕行增量。</>}
      listAriaLabel="角色空间路段列表" relicCount={model.zones.center.relicCount}
      cards={cards} activeRouteId={activeRouteId} onSelectRoute={onSelectRoute}
      renderMetrics={(card) => (
        <span className="map-spatial-route-metrics ds-grid-2">
          <span className="map-spatial-metric-col ds-stack-md">
            <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '最近圣物' : '至任意墙/门'}</span>
            <MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
          </span>
          <span className="map-spatial-metric-col ds-stack-md">
            <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '全图最远圣物' : '至城门（门对门）'}</span>
            <MapDualMetricReadout kind="walkable" metric={card.secondaryRoute?.metric} seed={seed} calibrationState={calibration.state} compact />
          </span>
        </span>
      )}
    />
  );
}
