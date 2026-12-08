/**
 * 黑森林 1v1-4v4 右侧「林间林道与绕行距离检视」面板（Issue 1997）。
 * 100% 消费 buildForestChokeRouteCards（25 条 UI 路段）、MapDualMetricReadout 与 resolveQuantileBand。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import {
  formatDetourDelta,
  formatDetourRatio,
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
} from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { getSpatialRoleCaveat, type ForestChokeRouteCard } from '../mapSpatialUi';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';

interface MapForestChokeRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly cards: readonly ForestChokeRouteCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
  readonly onJumpToProvenance?: () => void;
}

export function MapForestChokeRoutesPanel({
  model,
  role,
  seed,
  calibration,
  cards,
  activeRouteId,
  onSelectRoute,
  onJumpToProvenance,
}: MapForestChokeRoutesPanelProps) {
  const headId = `map-bf-routes-head-${model.mapId}`;
  const rolePillZh = model.matchSize === '1v1' ? '1v1 单人' : model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const caveat = getSpatialRoleCaveat(model.matchSize, role);
  const activeCard = cards.find((c) => c.primaryRouteId === activeRouteId) ?? cards[0] ?? null;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const cp = model.chokepointProfile;
  const reveal = cp?.revealMapBreakdown;

  const renderRightMetricColumn = (card: ForestChokeRouteCard) => {
    if (card.isRelic) {
      return (
        <span className="map-spatial-metric-col ds-stack-md">
          <span className="map-spatial-metric-label ds-muted-xs">全图最远圣物步距</span>
          <MapDualMetricReadout
            kind="walkable"
            metric={card.companionRelicRoute?.metric}
            seed={seed}
            calibrationState={calibration.state}
            compact
          />
        </span>
      );
    }

    if (card.isDirectFrontChoke && cp) {
      const band = resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state);
      return (
        <span className="map-spatial-metric-col map-bf-metric-secondary ds-stack-md">
          <span className="map-spatial-metric-label ds-muted-xs">前线主隘口最窄格宽</span>
          <span className="map-dual-readout is-compact">
            <span className="map-dual-main-row">
              <strong className="map-dual-primary num nw">{formatMapTiles1(band.value)} 格</strong>
              <span className="map-dual-span">
                {tierLabels.spanPrefix}{' '}
                <span className="num nw">
                  {formatMapTiles1(band.lo)}–{formatMapTiles1(band.hi)} 格
                </span>
              </span>
            </span>
            <span className="map-dual-sub-row">
              额外侧道率 <span className="num nw">{formatMapPercent(cp.extraChannelOccurrenceRatio.ratio)}</span>
            </span>
          </span>
        </span>
      );
    }

    if (card.isAlly && cp?.allyFlankPocketConnectedRatio) {
      const conn = cp.allyFlankPocketConnectedRatio;
      return (
        <span className="map-spatial-metric-col map-bf-metric-secondary ds-stack-md">
          <span className="map-spatial-metric-label ds-muted-xs">
            {model.matchSize === '2v2' ? '双边家自然连通率' : '边内开局自然连通率'}
          </span>
          <span className="map-dual-readout is-compact">
            <span className="map-dual-main-row">
              <strong className="map-dual-primary num nw">{formatMapPercent(conn.ratio)}</strong>
              <span className="map-dual-span num nw">
                {conn.count}/{conn.total} 对
              </span>
            </span>
            <span className="map-dual-sub-row">开局天然连通己方空地</span>
          </span>
        </span>
      );
    }

    const dual = resolveDualDistance(card.primaryRoute.metric);
    const pVal = dual.primaryRange?.[seed];
    const sVal = dual.straightRange?.[seed];
    const ratioStr = pVal !== undefined && sVal !== undefined ? formatDetourRatio(pVal, sVal) : null;
    const deltaStr = pVal !== undefined && sVal !== undefined ? formatDetourDelta(pVal, sVal) : null;
    const mainChokeBand = cp ? resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state) : null;

    return (
      <span className="map-spatial-metric-col map-bf-metric-secondary ds-stack-md">
        <span className="map-spatial-metric-label ds-muted-xs">本路段绕行倍率与增量</span>
        <span className="map-dual-readout is-compact">
          <span className="map-dual-main-row">
            <strong className="map-dual-primary num nw">{ratioStr ?? '—'}</strong>
            {deltaStr && <span className="map-dual-span num nw">{deltaStr}</span>}
          </span>
          <span className="map-dual-sub-row">
            {mainChokeBand ? (
              <>
                前线主隘口参考 <span className="num nw">{formatMapTiles1(mainChokeBand.value)} 格</span>
              </>
            ) : (
              '相对直线下界实际绕行'
            )}
          </span>
        </span>
      </span>
    );
  };

  return (
    <section className="map-wb-card map-spatial-card ds-card ds-stack-md" aria-labelledby={headId} data-testid="map-forest-choke-routes-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="git-branch" className="ic map-wb-head-ic" />
          林间林道与绕行距离检视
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
        点击任意路段可在左侧树海拓扑图同步聚焦。左列为 8 邻接加权可通行林道步距（{tierLabels.minShort} / {tierLabels.typicalShort} /{' '}
        {tierLabels.maxShort}）并副注直线下界与绕行倍率，右列为对应隘口宽或连通口径。
      </p>

      {model.matchSize === '1v1' && calibration.state === 'small_sample' && (
        <div className="map-wb-notice-bar is-warn map-spatial-caveat ds-row" data-testid="map-bf-1v1-small-sample-notice">
          <Icon name="triangle-alert" className="ic map-wb-inline-ic" />
          <span>
            Black Forest 1v1 自 <span className="num nw">2026-09-16</span> 起未入 1v1 排位池，当前样本取自同版{' '}
            <span className="nw">DE {calibration.dataBuild}</span> 标准 2 人局共{' '}
            <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>（未满 <span className="num nw">30 局</span>校准门槛
            {reveal ? (
              <>
                ，常规视野 <span className="num nw">{formatMapInt(reveal.normalMatchCount)} 局</span> / 探索视野{' '}
                <span className="num nw">{formatMapInt(reveal.exploredMatchCount)} 局</span>
              </>
            ) : null}
            ），档位严格按实测最小 / 中位 / 最大展示，不标 P10 / P90。
          </span>
        </div>
      )}

      {caveat && (
        <div className="map-wb-notice-bar is-info map-spatial-caveat ds-row" data-testid="map-spatial-role-caveat">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{caveat}</span>
        </div>
      )}

      <div className="map-spatial-route-list ds-stack-md" role="group" aria-label="黑森林林间路段列表">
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
                  <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '最近圣物步距' : '实际林道步距'}</span>
                  <MapDualMetricReadout
                    kind="walkable"
                    metric={card.primaryRoute.metric}
                    seed={seed}
                    calibrationState={calibration.state}
                    compact
                  />
                </span>
                {renderRightMetricColumn(card)}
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
