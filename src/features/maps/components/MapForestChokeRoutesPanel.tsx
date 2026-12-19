/** 黑森林 1v1-4v4 右侧「林间林道与绕行距离检视」面板。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { getSpatialRoleCaveat, type ForestChokeRouteCard } from '../mapSpatialUi';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { ForestChokeSecondaryKpi } from './MapTopologySvgBase';
import { MapRoutesPanelShell } from './MapWorkbenchPrimitives';

interface MapForestChokeRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly ForestChokeRouteCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

export function MapForestChokeRoutesPanel({ model, role, seed, calibration, cards, activeRouteId, onSelectRoute }: MapForestChokeRoutesPanelProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const reveal = model.chokepointProfile?.revealMapBreakdown;
  return (
    <MapRoutesPanelShell
      headId={`map-bf-routes-head-${model.mapId}`} testId="map-forest-choke-routes-panel" icon="git-branch"
      title="林间林道与绕行距离检视" matchSize={model.matchSize}
      rolePillZh={model.matchSize === '1v1' ? '1v1 单人' : model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家'}
      calibration={calibration} caveat={getSpatialRoleCaveat(model.matchSize, role)}
      intro={<>点击任意路段可在左侧树海拓扑图同步聚焦。左列为 8 邻接加权可通行林道步距（{tierLabels.minShort} / {tierLabels.typicalShort} / {tierLabels.maxShort}）并副注直线下界与绕行倍率，右列为对应隘口宽或连通口径。</>}
      beforeList={model.matchSize === '1v1' && calibration.state === 'small_sample' ? (
        <div className="map-wb-notice-bar is-warn map-spatial-caveat ds-row" data-testid="map-bf-1v1-small-sample-notice">
          <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
          <span>
            Black Forest 1v1 自 <span className="num nw">2026-09-16</span> 起未入 1v1 排位池，当前样本取自同版 <span className="nw">DE {calibration.dataBuild}</span> 标准 2 人局共 <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>（未满 <span className="num nw">30 局</span>校准门槛
            {reveal && <>，常规视野 <span className="num nw">{formatMapInt(reveal.normalMatchCount)} 局</span> / 探索视野 <span className="num nw">{formatMapInt(reveal.exploredMatchCount)} 局</span></>}），档位严格按实测最小 / 中位 / 最大展示，不标 P10 / P90。
          </span>
        </div>
      ) : null}
      listAriaLabel="黑森林林间路段列表" relicCount={model.zones.center.relicCount}
      cards={cards} activeRouteId={activeRouteId} onSelectRoute={onSelectRoute}
      renderMetrics={(card) => (
        <span className="map-spatial-route-metrics ds-grid-2">
          <span className="map-spatial-metric-col ds-stack-md">
            <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '最近圣物步距' : '实际林道步距'}</span>
            <MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
          </span>
          <ForestChokeSecondaryKpi model={model} card={card} seed={seed} calibration={calibration} variant="panel" />
        </span>
      )}
    />
  );
}
