/** 开放图团战（2v2 / 3v3 / 4v4）右卡：开放图角色空间路径检视。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { getSpatialRoleCaveat, resolveFlankPairedComparison, type SpatialRoutePairCard } from '../mapSpatialUi';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { MapRoutesPanelShell } from './MapWorkbenchPrimitives';

export interface MapOpenTeamRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly SpatialRoutePairCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

export function MapOpenTeamRoutesPanel({ model, role, seed, calibration, cards, activeRouteId, onSelectRoute }: MapOpenTeamRoutesPanelProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const paired = role === 'flank' ? resolveFlankPairedComparison(model, seed) : null;
  return (
    <MapRoutesPanelShell
      headId={`map-open-routes-head-${model.mapId}`} testId="map-open-team-routes-panel" icon="move-horizontal"
      title="开放图角色空间路径检视" matchSize={model.matchSize} rolePillZh={model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家'}
      calibration={calibration} caveat={getSpatialRoleCaveat(model.matchSize, role)}
      intro={<>点击任意路径可在左侧开放拓扑图同步高亮推进轴。主读数为 8 邻接加权可通行路径（{tierLabels.minShort} / {tierLabels.typicalShort} / {tierLabels.maxShort}），副注 TC 边缘直线下界与绕行增量。</>}
      beforeList={paired ? (
        <div className="map-arabia-paired-card ds-subcard ds-stack-md" data-testid="map-open-flank-paired-card">
          <div className="map-arabia-paired-head ds-row-wrap-between">
            <span className="map-arabia-paired-title">边家核心成对路径对照（{formatSeedLabel(seed)} <span className="num nw">{tierLabels.tierCode[seed]}</span>）</span>
            <span className={`map-wb-pill map-wb-pill-${paired.tone} nw`} data-testid="map-open-flank-paired-badge">{paired.badgeText}</span>
          </div>
          <div className="map-arabia-paired-grid ds-grid-2">
            <div className="map-arabia-paired-cell ds-surface"><span className="ds-muted-xs">至对位敌边（推进）</span><strong className="num nw">{formatMapTiles1(paired.directEnemyTiles)} 格</strong></div>
            <div className="map-arabia-paired-cell ds-surface"><span className="ds-muted-xs">至同侧己内（协防）</span><strong className="num nw">{formatMapTiles1(paired.allyPocketTiles)} 格</strong></div>
          </div>
        </div>
      ) : null}
      listAriaLabel="开放图角色空间路径列表" relicCount={model.zones.center.relicCount}
      cards={cards} activeRouteId={activeRouteId} onSelectRoute={onSelectRoute}
      renderMetrics={(card) => card.isRelic && card.secondaryRoute ? (
        <span className="map-spatial-route-metrics ds-grid-2">
          <span className="map-spatial-metric-col ds-stack-md"><span className="map-spatial-metric-label ds-muted-xs">最近圣物</span><MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact /></span>
          <span className="map-spatial-metric-col ds-stack-md"><span className="map-spatial-metric-label ds-muted-xs">全图最远圣物</span><MapDualMetricReadout kind="walkable" metric={card.secondaryRoute.metric} seed={seed} calibrationState={calibration.state} compact /></span>
        </span>
      ) : <MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} />}
    />
  );
}
