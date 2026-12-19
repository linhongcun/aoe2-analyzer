/** 标准游牧板块一：散民汇合、双锚点落城、敌我 TC 步距与双阈值贴脸发生率实测卡。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { formatMapDurationMmSs, pickNomadQuantile } from '../mapNomadFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { MapKvGrid } from './MapWorkbenchPrimitives';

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
  const { closeDropRates: cd, villagerSpreadTiles: vs } = np;
  const q = (v: Parameters<typeof pickNomadQuantile>[0]) => pickNomadQuantile(v, seed);

  const closeCards = [
    { key: '18', cls: 'is-bad', title: <>贴脸极近（<span className="num nw">&lt; 18 格</span>）</>, p: cd.under18PlayerRatio, m: cd.under18MatchRatio },
    { key: '25', cls: 'is-warn', title: <>近距早遇（<span className="num nw">&lt; 25 格</span>）</>, p: cd.under25PlayerRatio, m: cd.under25MatchRatio },
  ];

  return (
    <section className="map-wb-card map-nomad-spatial-card ds-card ds-stack-md" aria-labelledby="map-nomad-spatial-head" data-testid="map-nomad-spatial-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-nomad-spatial-head" className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="footprints" className="ic map-wb-head-ic" />散民落城与贴脸邻近实测</h5>
        <span className="map-wb-pill map-wb-pill-link nw"><span className="num nw">{formatMapInt(np.sampleMatchCount)} 局</span> · <span className="num nw">{tierLabels.tierCode[seed]}</span> 档</span>
      </div>

      <div className="map-nomad-route-list ds-stack-md">
        <div className="map-spatial1v1-item map-dual-card is-walkable" data-testid="map-nomad-enemy-tc-card">
          <div className="map-spatial1v1-item-head ds-row-wrap-between"><span>落城 TC 至最近敌方 TC</span><span className="map-wb-pill map-wb-pill-bad nw">最近敌家</span></div>
          <MapDualMetricReadout kind="walkable" metric={enemyRoute?.metric} seed={seed} calibrationState={calibration.state} />
        </div>
        {!is1v1 && allyRoute && (
          <div className="map-spatial1v1-item map-dual-card is-walkable" data-testid="map-nomad-ally-tc-card">
            <div className="map-spatial1v1-item-head ds-row-wrap-between"><span>落城 TC 至最近己方队友 TC</span><span className="map-wb-pill map-wb-pill-good nw">最近队友</span></div>
            <MapDualMetricReadout kind="walkable" metric={allyRoute.metric} seed={seed} calibrationState={calibration.state} />
          </div>
        )}
      </div>

      <div className="map-nomad-subblock ds-stack-md" data-testid="map-nomad-close-drop-rates">
        <span className="map-wb-label">近距 / 贴脸落城实测发生率（纯几何格数阈值）</span>
        <div className="map-nomad-close-grid">
          {closeCards.map((c) => (
            <div key={c.key} className={`map-nomad-close-card ${c.cls} ds-subcard`}>
              <span className="map-nomad-close-title">{c.title}</span>
              <div className="map-nomad-close-main">
                <strong className="num nw">{formatMapPercent(c.p.ratio)}</strong>
                <span className="map-stat-count">玩家视角 <span className="num nw">{c.p.count}/{c.p.total}</span></span>
              </div>
              <span className="map-nomad-close-sub">
                {is1v1
                  ? <>1v1 玩家与整局同值（<span className="num nw">{c.m.count}/{c.m.total} 局</span>）</>
                  : <>整局至少一对发生率 <strong className="num nw">{formatMapPercent(c.m.ratio)}</strong>（<span className="num nw">{c.m.count}/{c.m.total} 局</span>）</>}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="map-nomad-subblock ds-stack-md" data-testid="map-nomad-villager-drop-grid">
        <span className="map-wb-label">3 散民空间跨度与双锚点 TC 落城实测</span>
        <MapKvGrid
          className="map-nomad-kv-grid"
          items={[
            { key: 'edges', label: '3 散民两两间距（短 / 中 / 长边）', value: `${formatMapTiles1(q(vs.minEdge))} / ${formatMapTiles1(q(vs.midEdge))} / ${formatMapTiles1(q(vs.maxEdge))} 格`, sub: <>质心距 <span className="num nw">{formatMapTiles1(q(vs.centroidDistance))} 格</span></> },
            { key: 'walk', label: '3 散民至落城 TC 步行距', value: `均值 ${formatMapTiles1(q(vs.walkToTcMean))} 格`, sub: <>最远 1 民 <span className="num nw">{formatMapTiles1(q(vs.walkToTcMax))} 格</span></> },
            { key: 'drop', label: '最终 TC 落基时刻（BUILD 109）', value: formatMapDurationMmSs(q(np.tcDropFoundationSec)), sub: <>P10–P90 <span className="num nw">{formatMapDurationMmSs(np.tcDropFoundationSec.p10)}–{formatMapDurationMmSs(np.tcDropFoundationSec.p90)}</span></> },
            { key: 'queue', label: '首名村民入列（建成投产上界）', value: formatMapDurationMmSs(q(np.tcFirstVillagerQueueSec)), sub: <>P10–P90 <span className="num nw">{formatMapDurationMmSs(np.tcFirstVillagerQueueSec.p10)}–{formatMapDurationMmSs(np.tcFirstVillagerQueueSec.p90)}</span></> },
            { key: 'abandon', label: '黑暗时代 TC 弃址重拍率', value: formatMapPercent(np.tcAbandonRebuildRatio.ratio), sub: <><span className="num nw">{np.tcAbandonRebuildRatio.count}/{np.tcAbandonRebuildRatio.total}</span> 有效落城位</> },
            { key: 'island', label: '主大陆连通与离岛刷民异常', value: formatMapPercent(q(np.mainIslandLandRatio)), sub: <>离岛刷民 <span className="num nw">{formatMapPercent(np.offIslandVillagerSpawnRatio.ratio)}</span>（<span className="num nw">{np.offIslandVillagerSpawnRatio.count}/{np.offIslandVillagerSpawnRatio.total}</span>）</> },
          ]}
        />
      </div>
      <p className="note map-nomad-caveat">{np.civBonusCaveatZh}</p>
    </section>
  );
}
