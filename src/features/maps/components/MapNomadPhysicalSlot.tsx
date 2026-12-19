/** 标准游牧板块二双扩展卡：左卡「靠海落城分层与 15 格可及资源」+ 右卡「外环海域与渔场物理实测」。 */
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, MapRatioSummary } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatMapDurationMmSs, pickNomadQuantile } from '../mapNomadFormat';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapKvGrid, MapRatioBar } from './MapWorkbenchPrimitives';

export function MapNomadPhysicalSlot({ model, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const np = model.nomadProfile;
  if (!np) return null;

  const tierLabels = getQuantileTierLabels(calibration.state);
  const { coastlineBandRatios: cb, tc15TileReachable: r15, fisheryPerPlayer: fp, dockToDeepFishWaterTiles: dfWater } = np;
  const ep = model.elevationProfile;
  const deepFishPerP = pickNomadQuantile(fp.deepFishPerPlayer, seed);
  const shoreFishPerP = pickNomadQuantile(fp.shoreFishPerPlayer, seed);

  const reachRows: readonly { readonly key: string; readonly label: string; readonly ratio: MapRatioSummary; readonly dist?: DistanceQuantileSummary }[] = [
    { key: 'wood', label: '有效林缘（去杂树 ≥8 棵）', ratio: r15.woodlinePresenceRatio, dist: r15.nearestWoodlineTiles },
    { key: 'gold', label: '金矿', ratio: r15.goldPresenceRatio, dist: r15.nearestGoldTiles },
    { key: 'stone', label: '石矿', ratio: r15.stonePresenceRatio, dist: r15.nearestStoneTiles },
    { key: 'sfish', label: '岸鱼（含箱龟）', ratio: r15.shoreFishPresenceRatio, dist: r15.nearestShoreFishTiles },
  ];

  const dockTargets: readonly (readonly [string, DistanceQuantileSummary | undefined])[] = [
    ['第 1 近', dfWater.nearest1],
    ['第 2 近', dfWater.nearest2],
    ['第 3 近', dfWater.nearest3],
  ];

  return (
    <>
      <article className="map-wb-card map-nomad-coast-card ds-card ds-stack-md" data-testid="map-nomad-coast-card">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="compass" className="ic map-wb-head-ic" />靠海落城分层与 15 格可及资源</h5>
          <span className="map-wb-pill map-wb-pill-neutral nw">距海岸 <span className="num nw">{formatMapTiles1(pickNomadQuantile(np.tcToCoastlineTiles, seed))} 格</span></span>
        </div>
        <MapRatioBar
          legendTestId="map-nomad-coast-legend"
          ariaLabel={`贴海 ${formatMapPercent(cb.coastalLe8.ratio)}、近海 ${formatMapPercent(cb.nearCoast8To15.ratio)}、内陆 ${formatMapPercent(cb.inlandGt15.ratio)}`}
          items={[
            { key: 'c', segClass: 'map-nomad-seg-coast', dotClass: 'map-nomad-dot-coast', label: <>贴海（<span className="num nw">≤8 格</span>）</>, ratio: cb.coastalLe8.ratio, count: cb.coastalLe8.count, total: cb.coastalLe8.total },
            { key: 'n', segClass: 'is-accent', label: <>近海（<span className="num nw">8–15 格</span>）</>, ratio: cb.nearCoast8To15.ratio, count: cb.nearCoast8To15.count, total: cb.nearCoast8To15.total },
            { key: 'i', segClass: 'is-good', label: <>内陆（<span className="num nw">&gt;15 格</span>）</>, ratio: cb.inlandGt15.ratio, count: cb.inlandGt15.count, total: cb.inlandGt15.total },
          ]}
        />
        <p className="note map-stat-axis-note">TC 至最近海岸线 {tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(np.tcToCoastlineTiles.p10)}–{formatMapTiles1(np.tcToCoastlineTiles.p90)} 格</span></p>
        <div className="map-nomad-subblock ds-stack-md">
          <span className="map-wb-label">落城 TC 半径 15 格内可及资源（可及率与最近距）</span>
          <ul className="map-site-list ds-list-reset" data-testid="map-nomad-r15-list">
            {reachRows.map((row) => (
              <li key={row.key} className="map-site-row">
                <div className="map-site-left">
                  <span className="map-site-name">{row.label}</span>
                  <span className="map-site-sub">15 格可及 <strong className="num nw">{formatMapPercent(row.ratio.ratio)}</strong>（<span className="num nw">{row.ratio.count}/{row.ratio.total}</span>）</span>
                </div>
                <div className="map-site-right">
                  {row.dist ? (
                    <>
                      <strong className="num nw">{formatMapTiles1(pickNomadQuantile(row.dist, seed))} 格</strong>
                      <span className="map-site-range">{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(row.dist.p10)}–{formatMapTiles1(row.dist.p90)} 格</span></span>
                    </>
                  ) : <span className="map-stat-muted">未命中</span>}
                </div>
              </li>
            ))}
          </ul>
        </div>
        {ep && (
          <p className="map-pocket-axis-note ds-subcard" data-testid="map-nomad-elevation-bar">
            落城 15 格不可建坡地 <strong className="num nw">{formatMapPercent(pickNomadQuantile(ep.base15TileSlopeRatio, seed))}</strong> · TC 周边最大高差 <strong className="num nw">{formatMapTiles1(pickNomadQuantile(ep.tcLocalMaxDeficitTiles, seed))} 级</strong> · 中场最大高差 <strong className="num nw">{formatMapTiles1(pickNomadQuantile(ep.midfieldMaxElevationRange, seed))} 级</strong>
          </p>
        )}
      </article>

      <article className="map-wb-card map-nomad-sea-card ds-card ds-stack-md" data-testid="map-nomad-fishery-card">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="map" className="ic map-wb-head-ic" />外环海域与渔场物理实测</h5>
          <span className="map-wb-pill map-wb-pill-link nw">环海陆岛</span>
        </div>
        <MapKvGrid
          className="map-nomad-kpi-3"
          items={[
            { key: 'sea', label: '海域面积占比', value: formatMapPercent(pickNomadQuantile(np.seaAreaRatio, seed)), sub: <>P10–P90 <span className="num nw">{formatMapPercent(np.seaAreaRatio.p10)}–{formatMapPercent(np.seaAreaRatio.p90)}</span></> },
            { key: 'land', label: '人均可用陆地', value: `${formatMapInt(pickNomadQuantile(fp.usableLandTilesPerPlayer, seed))} 格`, sub: `${model.playerCount} 人分摊主岛陆地` },
            { key: 'coast', label: '可建船坞海岸线', value: `${formatMapInt(pickNomadQuantile(np.coastlineTileCount, seed))} 格`, sub: <>P10–P90 <span className="num nw">{formatMapInt(np.coastlineTileCount.p10)}–{formatMapInt(np.coastlineTileCount.p90)}</span></> },
          ]}
        />
        <div className="map-nomad-fish-split">
          <div className="map-site-mini-card ds-subcard">
            <span className="map-wb-label">深海鱼（每处 <span className="num nw">200–350 食</span>）</span>
            <strong className="num nw">人均 {formatMapTiles1(deepFishPerP)} 处 · 全图约 {formatMapInt(Math.round(deepFishPerP * model.playerCount))} 处</strong>
            <span className="map-stat-kv-sub">DE {calibration.dataBuild} .dat：常规鱼 <span className="num nw">225</span> / 鲈鱼 <span className="num nw">200</span> / 马林与海豚 <span className="num nw">350 食</span></span>
          </div>
          <div className="map-site-mini-card ds-subcard">
            <span className="map-wb-label">岸鱼（含箱龟 · 每处 <span className="num nw">200 食</span>）</span>
            <strong className="num nw">人均 {formatMapTiles1(shoreFishPerP)} 处 · 全图约 {formatMapInt(Math.round(shoreFishPerP * model.playerCount))} 处</strong>
            <span className="map-stat-kv-sub">沿岸浅滩生成，村民与渔船均可采集</span>
          </div>
        </div>
        <div className="map-spatial1v1-item map-dual-card is-walkable map-nomad-dock-card" data-testid="map-nomad-dock-water-card">
          <div className="map-spatial1v1-item-head ds-row-wrap-between">
            <span className="map-nomad-inline-arrow ds-inline-wrap"><span>首个实际船坞</span><Icon name="arrow-right" className="ic map-wb-inline-ic" /><span>最近 1–3 处深海鱼水上距</span></span>
            <span className="map-wb-pill map-wb-pill-link nw">水上路径</span>
          </div>
          <div className="map-nomad-dock-triplet">
            {dockTargets.map(([label, q]) => (
              <div key={label} className="map-nomad-dock-cell ds-subcard">
                <span className="map-spillover-k">{label}</span>
                <strong className="num nw">{q ? `${formatMapTiles1(pickNomadQuantile(q, seed))} 格` : '—'}</strong>
                {q && <span className="map-stat-count num nw">{formatMapTiles1(q.p10)}–{formatMapTiles1(q.p90)}</span>}
              </div>
            ))}
          </div>
          <p className="map-spatial1v1-note">
            首船坞落位耗时 <strong className="num nw">{formatMapDurationMmSs(pickNomadQuantile(np.firstDockBuildSec, seed))}</strong>（P10–P90 <span className="num nw">{formatMapDurationMmSs(np.firstDockBuildSec.p10)}–{formatMapDurationMmSs(np.firstDockBuildSec.p90)}</span>
            {np.firstDockBuildRatio && <> · 建坞率 <strong className="num nw">{formatMapPercent(np.firstDockBuildRatio.ratio)}</strong>，<span className="num nw">{np.firstDockBuildRatio.count}/{np.firstDockBuildRatio.total}</span></>}） · 海岸线至最近深海鱼 <strong className="num nw">{formatMapTiles1(pickNomadQuantile(fp.coastlineToDeepFishTiles, seed))} 格</strong>
          </p>
        </div>
      </article>
    </>
  );
}
