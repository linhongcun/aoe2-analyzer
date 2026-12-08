/**
 * 2v2 / 3v3 / 4v4 角色空间距离检视面板（Issue 1952 / Issue 1995）。
 * 100% 消费 mapSpatialUi 派生的主/副双终点配对卡片并复用 MapDualMetricReadout，移除旧逐槽平铺表。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { getSpatialRoleCaveat, type SpatialRoutePairCard } from '../mapSpatialUi';
import { MapDualMetricReadout } from './MapDualMetricReadout';

export interface MapSpatialRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly SpatialRoutePairCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
  readonly onJumpToProvenance?: () => void;
}

export function MapSpatialRoutesPanel({
  model,
  role,
  seed,
  calibration,
  cards,
  activeRouteId,
  onSelectRoute,
  onJumpToProvenance,
}: MapSpatialRoutesPanelProps) {
  const headId = `map-spatial-routes-head-${model.mapId}`;
  const rolePillZh = model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const caveat = getSpatialRoleCaveat(model.matchSize, role);
  const activeCard = cards.find((c) => c.primaryRouteId === activeRouteId) ?? cards[0] ?? null;
  const tierLabels = getQuantileTierLabels(calibration.state);

  return (
    <section className="map-wb-card map-spatial-card ds-card ds-stack-md" aria-labelledby={headId} data-testid="map-spatial-routes-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="move-horizontal" className="ic map-wb-head-ic" />
          角色空间距离检视
        </h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">
          <span className="num nw">{model.matchSize}</span> {rolePillZh}
          {calibration.sampleMatchCount > 0 && (
            <>
              {' '}
              · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>实测
            </>
          )}
        </span>
      </div>

      <p className="note map-spatial-intro">
        点击任意路段可在左侧拓扑图同步高亮。默认主读数为 8 邻接加权可通行路径（{tierLabels.minShort} / {tierLabels.typicalShort} / {tierLabels.maxShort}
        ），同卡副注直线下界与绕行增量。
      </p>

      {caveat && (
        <div className="map-wb-notice-bar is-info map-spatial-caveat ds-row" data-testid="map-spatial-role-caveat">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{caveat}</span>
        </div>
      )}

      <div className="map-spatial-route-list ds-stack-md" role="group" aria-label="角色空间路段列表">
        {cards.map((card) => {
          const active = activeCard?.primaryRouteId === card.primaryRouteId;
          const title = card.isRelic ? `中场圣物（${model.zones.center.relicCount} 件）` : card.shortLabelZh;
          return (
            <button
              key={card.primaryRouteId}
              type="button"
              className={`ds-subcard ds-stack-md map-spatial-route-btn map-dual-card is-walkable${active ? ' is-active' : ''}`}
              aria-pressed={active}
              data-spatial-route={card.primaryRouteId}
              onClick={() => onSelectRoute(card.primaryRouteId)}
            >
              <span className="map-spatial-route-top ds-row-wrap-between">
                <span className="map-spatial-route-name">{title}</span>
                <span className={`map-wb-pill map-wb-pill-${card.relationTone} nw`}>{card.relationBadgeZh}</span>
              </span>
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
            </button>
          );
        })}
      </div>

      {onJumpToProvenance && calibration.sampleMatchCount > 0 && (
        <button type="button" className="map-spatial-anchor-btn" data-testid="map-spatial-jump-provenance" onClick={onJumpToProvenance}>
          <span>
            查看本档 <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>极值{' '}
            <span className="num nw">min–max</span> 与官方录像溯源清单
          </span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
        </button>
      )}
    </section>
  );
}
