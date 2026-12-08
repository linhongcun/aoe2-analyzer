/**
 * 开放图团战（2v2 / 3v3 / 4v4）右卡：开放图角色空间路径检视（Issue 1996）。
 * 3v3/4v4 边家置顶「对位敌边 vs 同侧己内」成对路径对照卡（三态无负号），复用 MapDualMetricReadout 与单点溯源锚点。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { getSpatialRoleCaveat, resolveFlankPairedComparison, type SpatialRoutePairCard } from '../mapSpatialUi';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';

export interface MapOpenTeamRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly SpatialRoutePairCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
  readonly onJumpToProvenance?: () => void;
}

export function MapOpenTeamRoutesPanel({
  model,
  role,
  seed,
  calibration,
  cards,
  activeRouteId,
  onSelectRoute,
  onJumpToProvenance,
}: MapOpenTeamRoutesPanelProps) {
  const headId = `map-open-routes-head-${model.mapId}`;
  const rolePillZh = model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const seedLabel = formatSeedLabel(seed);
  const tierLabels = getQuantileTierLabels(calibration.state);
  const caveat = getSpatialRoleCaveat(model.matchSize, role);
  const paired = role === 'flank' ? resolveFlankPairedComparison(model, seed) : null;
  const activeCard = cards.find((c) => c.primaryRouteId === activeRouteId) ?? cards[0] ?? null;

  return (
    <section
      className="map-wb-card map-spatial-card ds-card ds-stack-md"
      aria-labelledby={headId}
      data-testid="map-open-team-routes-panel"
    >
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="move-horizontal" className="ic map-wb-head-ic" />
          开放图角色空间路径检视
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
        点击任意路径可在左侧开放拓扑图同步高亮推进轴。主读数为 8 邻接加权可通行路径（{tierLabels.minShort} / {tierLabels.typicalShort} /{' '}
        {tierLabels.maxShort}），副注 TC 边缘直线下界与绕行增量。
      </p>

      {paired && (
        <div className="map-arabia-paired-card ds-subcard ds-stack-md" data-testid="map-open-flank-paired-card">
          <div className="map-arabia-paired-head ds-row-wrap-between">
            <span className="map-arabia-paired-title">
              边家核心成对路径对照（{seedLabel} <span className="num nw">{tierLabels.tierCode[seed]}</span>）
            </span>
            <span className={`map-wb-pill map-wb-pill-${paired.tone} nw`} data-testid="map-open-flank-paired-badge">
              {paired.badgeText}
            </span>
          </div>
          <div className="map-arabia-paired-grid ds-grid-2">
            <div className="map-arabia-paired-cell ds-surface">
              <span className="ds-muted-xs">至对位敌边（推进）</span>
              <strong className="num nw">{formatMapTiles1(paired.directEnemyTiles)} 格</strong>
            </div>
            <div className="map-arabia-paired-cell ds-surface">
              <span className="ds-muted-xs">至同侧己内（协防）</span>
              <strong className="num nw">{formatMapTiles1(paired.allyPocketTiles)} 格</strong>
            </div>
          </div>
        </div>
      )}

      {caveat && (
        <div className="map-wb-notice-bar is-info map-spatial-caveat ds-row" data-testid="map-spatial-role-caveat">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{caveat}</span>
        </div>
      )}

      <div className="map-spatial-route-list ds-stack-md" role="group" aria-label="开放图角色空间路径列表">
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
              {card.isRelic && card.secondaryRoute ? (
                <span className="map-spatial-route-metrics ds-grid-2">
                  <span className="map-spatial-metric-col ds-stack-md">
                    <span className="map-spatial-metric-label ds-muted-xs">最近圣物</span>
                    <MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
                  </span>
                  <span className="map-spatial-metric-col ds-stack-md">
                    <span className="map-spatial-metric-label ds-muted-xs">全图最远圣物</span>
                    <MapDualMetricReadout kind="walkable" metric={card.secondaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
                  </span>
                </span>
              ) : (
                <MapDualMetricReadout kind="walkable" metric={card.primaryRoute.metric} seed={seed} calibrationState={calibration.state} />
              )}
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
