/**
 * 标准游牧板块一：散民汇合、双锚点落城、敌我 TC 步距与双阈值贴脸发生率实测卡（Issue 1998）。
 * 100% 复用 MapDualMetricReadout（kind="walkable"）与 tokens.css 双主题语义色。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { formatMapDurationMmSs, pickNomadQuantile } from '../mapNomadFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';

export interface MapNomadSpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapNomadSpatialPanel({ model, seed, calibration }: MapNomadSpatialPanelProps) {
  const np = model.nomadProfile;
  if (!np) return null;

  const is1v1 = model.matchSize === '1v1';
  const tierLabels = getQuantileTierLabels(calibration.state);
  const enemyRoute = getSpatialRoute(model, 'solo_to_nearest_enemy_tc_drop', 'solo');
  const allyRoute = is1v1 ? undefined : getSpatialRoute(model, 'solo_to_nearest_ally_tc_drop', 'solo');
  const cd = np.closeDropRates;
  const vs = np.villagerSpreadTiles;

  const dropSec = pickNomadQuantile(np.tcDropFoundationSec, seed);
  const queueSec = pickNomadQuantile(np.tcFirstVillagerQueueSec, seed);
  const mainIslandPct = formatMapPercent(pickNomadQuantile(np.mainIslandLandRatio, seed));

  return (
    <section className="map-wb-card map-nomad-spatial-card ds-card ds-stack-md" aria-labelledby="map-nomad-spatial-head" data-testid="map-nomad-spatial-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-nomad-spatial-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="footprints" className="ic map-wb-head-ic" />
          散民落城与贴脸邻近实测
        </h5>
        <span className="map-wb-pill map-wb-pill-link nw">
          <span className="num nw">{formatMapInt(np.sampleMatchCount)} 局</span> · <span className="num nw">{tierLabels.tierCode[seed]}</span> 档
        </span>
      </div>

      {/* 1. 落城后邻近敌我 TC 距离 */}
      <div className="map-nomad-route-list ds-stack-md">
        <div className="map-spatial1v1-item map-dual-card is-walkable" data-testid="map-nomad-enemy-tc-card">
          <div className="map-spatial1v1-item-head ds-row-wrap-between">
            <span>落城 TC 至最近敌方 TC</span>
            <span className="map-wb-pill map-wb-pill-bad nw">最近敌家</span>
          </div>
          <MapDualMetricReadout kind="walkable" metric={enemyRoute?.metric} seed={seed} calibrationState={calibration.state} />
        </div>

        {!is1v1 && allyRoute && (
          <div className="map-spatial1v1-item map-dual-card is-walkable" data-testid="map-nomad-ally-tc-card">
            <div className="map-spatial1v1-item-head ds-row-wrap-between">
              <span>落城 TC 至最近己方队友 TC</span>
              <span className="map-wb-pill map-wb-pill-good nw">最近队友</span>
            </div>
            <MapDualMetricReadout kind="walkable" metric={allyRoute.metric} seed={seed} calibrationState={calibration.state} />
          </div>
        )}
      </div>

      {/* 2. 双阈值贴脸落城发生率（主玩家视角 / 副整局发生率，1v1 等价合并） */}
      <div className="map-nomad-subblock ds-stack-md" data-testid="map-nomad-close-drop-rates">
        <span className="map-wb-label">近距 / 贴脸落城实测发生率（纯几何格数阈值）</span>
        <div className="map-nomad-close-grid">
          <div className="map-nomad-close-card is-bad ds-subcard">
            <span className="map-nomad-close-title">
              贴脸极近（<span className="num nw">&lt; 18 格</span>）
            </span>
            <div className="map-nomad-close-main">
              <strong className="num nw">{formatMapPercent(cd.under18PlayerRatio.ratio)}</strong>
              <span className="map-stat-count">
                玩家视角 <span className="num nw">{cd.under18PlayerRatio.count}/{cd.under18PlayerRatio.total}</span>
              </span>
            </div>
            <span className="map-nomad-close-sub">
              {is1v1 ? (
                <>
                  1v1 玩家与整局同值（<span className="num nw">{cd.under18MatchRatio.count}/{cd.under18MatchRatio.total} 局</span>）
                </>
              ) : (
                <>
                  整局至少一对发生率 <strong className="num nw">{formatMapPercent(cd.under18MatchRatio.ratio)}</strong>（
                  <span className="num nw">{cd.under18MatchRatio.count}/{cd.under18MatchRatio.total} 局</span>）
                </>
              )}
            </span>
          </div>

          <div className="map-nomad-close-card is-warn ds-subcard">
            <span className="map-nomad-close-title">
              近距早遇（<span className="num nw">&lt; 25 格</span>）
            </span>
            <div className="map-nomad-close-main">
              <strong className="num nw">{formatMapPercent(cd.under25PlayerRatio.ratio)}</strong>
              <span className="map-stat-count">
                玩家视角 <span className="num nw">{cd.under25PlayerRatio.count}/{cd.under25PlayerRatio.total}</span>
              </span>
            </div>
            <span className="map-nomad-close-sub">
              {is1v1 ? (
                <>
                  1v1 玩家与整局同值（<span className="num nw">{cd.under25MatchRatio.count}/{cd.under25MatchRatio.total} 局</span>）
                </>
              ) : (
                <>
                  整局至少一对发生率 <strong className="num nw">{formatMapPercent(cd.under25MatchRatio.ratio)}</strong>（
                  <span className="num nw">{cd.under25MatchRatio.count}/{cd.under25MatchRatio.total} 局</span>）
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* 3. 3 散民汇合几何与双锚点 TC 落城实测 */}
      <div className="map-nomad-subblock ds-stack-md" data-testid="map-nomad-villager-drop-grid">
        <span className="map-wb-label">3 散民空间跨度与双锚点 TC 落城实测</span>
        <dl className="map-nomad-kv-grid">
          <div className="map-stat-kv-box ds-subcard">
            <dt>3 散民两两间距（短 / 中 / 长边）</dt>
            <dd className="num nw">
              {formatMapTiles1(pickNomadQuantile(vs.minEdge, seed))} / {formatMapTiles1(pickNomadQuantile(vs.midEdge, seed))} /{' '}
              {formatMapTiles1(pickNomadQuantile(vs.maxEdge, seed))} 格
            </dd>
            <dd className="map-stat-kv-sub">
              质心距 <span className="num nw">{formatMapTiles1(pickNomadQuantile(vs.centroidDistance, seed))} 格</span>
            </dd>
          </div>

          <div className="map-stat-kv-box ds-subcard">
            <dt>3 散民至落城 TC 步行距</dt>
            <dd className="num nw">
              均值 {formatMapTiles1(pickNomadQuantile(vs.walkToTcMean, seed))} 格
            </dd>
            <dd className="map-stat-kv-sub">
              最远 1 民 <span className="num nw">{formatMapTiles1(pickNomadQuantile(vs.walkToTcMax, seed))} 格</span>
            </dd>
          </div>

          <div className="map-stat-kv-box ds-subcard">
            <dt>最终 TC 落基时刻（BUILD 109）</dt>
            <dd className="num nw">{formatMapDurationMmSs(dropSec)}</dd>
            <dd className="map-stat-kv-sub">
              P10–P90{' '}
              <span className="num nw">
                {formatMapDurationMmSs(np.tcDropFoundationSec.p10)}–{formatMapDurationMmSs(np.tcDropFoundationSec.p90)}
              </span>
            </dd>
          </div>

          <div className="map-stat-kv-box ds-subcard">
            <dt>首名村民入列（建成投产上界）</dt>
            <dd className="num nw">{formatMapDurationMmSs(queueSec)}</dd>
            <dd className="map-stat-kv-sub">
              P10–P90{' '}
              <span className="num nw">
                {formatMapDurationMmSs(np.tcFirstVillagerQueueSec.p10)}–{formatMapDurationMmSs(np.tcFirstVillagerQueueSec.p90)}
              </span>
            </dd>
          </div>

          <div className="map-stat-kv-box ds-subcard">
            <dt>黑暗时代 TC 弃址重拍率</dt>
            <dd className="num nw">{formatMapPercent(np.tcAbandonRebuildRatio.ratio)}</dd>
            <dd className="map-stat-kv-sub">
              <span className="num nw">
                {np.tcAbandonRebuildRatio.count}/{np.tcAbandonRebuildRatio.total}
              </span>{' '}
              有效落城位
            </dd>
          </div>

          <div className="map-stat-kv-box ds-subcard">
            <dt>主大陆连通与离岛刷民异常</dt>
            <dd className="num nw">{mainIslandPct}</dd>
            <dd className="map-stat-kv-sub">
              离岛刷民 <span className="num nw">{formatMapPercent(np.offIslandVillagerSpawnRatio.ratio)}</span>（
              <span className="num nw">
                {np.offIslandVillagerSpawnRatio.count}/{np.offIslandVillagerSpawnRatio.total}
              </span>
              ）
            </dd>
          </div>
        </dl>
      </div>

      <p className="note map-nomad-caveat">{np.civBonusCaveatZh}</p>
    </section>
  );
}
