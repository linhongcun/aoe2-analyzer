/** 阿拉伯半岛专属主屏板块「开放地形与高地起伏实测」。 */
import { useState } from 'react';
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveRoleProfileSlice } from '../../../domain/mapMetricFormat';
import type { MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { useMediaQuery } from '../../../shared/ui/ToolShell';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { formatMapRoleZh, MapKvGrid, MapRatioBar, pickQuantile } from './MapWorkbenchPrimitives';

const goldAxisLabelFor = (model: MapPhysicalModel, role: MapPlayerRole) =>
  model.matchSize === '1v1' ? '以「己 TC 至敌 TC」为正向' : role === 'pocket' ? '以「己 TC 至对位敌内 TC」为正向' : '以「己 TC 至同侧最近敌边 TC」为正向';

export function MapArabiaOpennessSlot({ model, role, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const isDesktop = useMediaQuery('(min-width: 900px)', true);
  const scopeKey = `${model.mapId}:${model.matchSize}:${role}`;
  const [subState, setSubState] = useState<{ readonly scopeKey: string; readonly open: boolean }>({ scopeKey, open: false });
  const subOpen = subState.scopeKey === scopeKey ? subState.open : false;

  const { goldExposureStats: goldStats, elevationProfile: elev, opennessProfile: open } = model;
  if (!goldStats && !elev && !open) return null;

  const tierLabels = getQuantileTierLabels(calibration.state);
  const roleZh = formatMapRoleZh(model, role);
  const goldRoleSlice = resolveRoleProfileSlice(goldStats, role);
  const activeGold = goldRoleSlice ?? goldStats;
  const goldDenom = activeGold?.observedCount ?? 0;
  const dualForward = goldStats?.dualForwardGoldRatio;
  const awayFromCenterBack = goldRoleSlice?.awayFromCenterBackRatio;
  const mainStone = goldStats?.mainStoneExposure;
  const stoneSideRatio = mainStone && mainStone.totalSpawns > 0 ? mainStone.sectorCounts.side / mainStone.totalSpawns : 0;
  const stoneBackRatio = mainStone && mainStone.totalSpawns > 0 ? mainStone.sectorCounts.back / mainStone.totalSpawns : 0;
  const activeElev = resolveRoleProfileSlice(elev, role) ?? elev;
  const activeOpen = resolveRoleProfileSlice(open, role) ?? open;
  const obsCount = activeOpen?.observedCount ?? activeElev?.observedCount ?? goldDenom;

  const detailCardsNode = (
    <div className="map-arabia-detail-grid" data-testid={isDesktop ? 'map-arabia-openness-details-inline' : 'map-arabia-openness-details-grid'}>
      {activeElev && elev && (
        <article className="map-wb-card map-arabia-detail-card ds-subcard ds-stack-md" data-testid="map-arabia-detail-elev">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h6 className="map-arabia-detail-title">TC 与中场相对高差</h6>
            <span className="map-wb-pill map-wb-pill-neutral nw">高程级差 · 单位级</span>
          </div>
          <MapKvGrid
            boxClass="ds-surface"
            items={[
              { key: 'tc', label: 'TC 距 15 格最高点高差', value: `${formatMapTiles1(pickQuantile(activeElev.tcLocalMaxDeficitTiles, seed))} 级`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(activeElev.tcLocalMaxDeficitTiles.p10)}–{formatMapTiles1(activeElev.tcLocalMaxDeficitTiles.p90)} 级</span></> },
              { key: 'mid', label: '全图中场最大高差', value: `${formatMapTiles1(pickQuantile(elev.midfieldMaxElevationRange, seed))} 级`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(elev.midfieldMaxElevationRange.p10)}–{formatMapTiles1(elev.midfieldMaxElevationRange.p90)} 级</span></> },
            ]}
          />
        </article>
      )}
      {activeOpen && (
        <article className="map-wb-card map-arabia-detail-card ds-subcard ds-stack-md" data-testid="map-arabia-detail-wood">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h6 className="map-arabia-detail-title">第 1 / 2 近有效林缘与背向林带</h6>
            <span className="map-wb-pill map-wb-pill-good nw">背向林带 <span className="num nw">{formatMapPercent(activeOpen.backWoodlinePresenceRatio.ratio)}</span></span>
          </div>
          <MapKvGrid
            boxClass="ds-surface"
            items={[
              { key: 'w1', label: '第 1 近有效林缘', value: `${formatMapTiles1(pickQuantile(activeOpen.firstWoodlineTiles, seed))} 格`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(activeOpen.firstWoodlineTiles.p10)}–{formatMapTiles1(activeOpen.firstWoodlineTiles.p90)} 格</span></> },
              { key: 'w2', label: '第 2 近有效林缘', value: `${formatMapTiles1(pickQuantile(activeOpen.secondWoodlineTiles, seed))} 格`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(activeOpen.secondWoodlineTiles.p10)}–{formatMapTiles1(activeOpen.secondWoodlineTiles.p90)} 格</span></> },
            ]}
          />
          <p className="note map-stat-axis-note">
            背向有效林带出现率 <strong className="num nw">{formatMapPercent(activeOpen.backWoodlinePresenceRatio.ratio)}</strong>（<span className="num nw">{activeOpen.backWoodlinePresenceRatio.count}/{activeOpen.backWoodlinePresenceRatio.total}</span>）。
          </p>
        </article>
      )}
      {activeOpen && (
        <article className="map-wb-card map-arabia-detail-card ds-subcard ds-stack-md" data-testid="map-arabia-detail-cliff">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h6 className="map-arabia-detail-title">基地周边悬崖出现率</h6>
            <span className="map-wb-pill map-wb-pill-neutral nw">距 TC 25 格内</span>
          </div>
          <div className="map-arabia-single-metric">
            <strong className="map-arabia-big-num num nw">{formatMapPercent(activeOpen.baseCliffPresenceRatio.ratio)}</strong>
            <span className="map-stat-count num nw">{activeOpen.baseCliffPresenceRatio.count}/{activeOpen.baseCliffPresenceRatio.total} 观测位</span>
          </div>
          <MapRatioBar showLegend={false} ariaLabel={`基地周边悬崖出现率 ${formatMapPercent(activeOpen.baseCliffPresenceRatio.ratio)}`} items={[{ key: 'cliff', segClass: 'is-accent', label: '悬崖', ratio: activeOpen.baseCliffPresenceRatio.ratio }]} />
          <p className="note map-stat-axis-note">统计距 TC 25 格内存在原生悬崖实体（阻碍通行与建墙）的出生位占比。</p>
        </article>
      )}
      {mainStone && (
        <article className="map-wb-card map-arabia-detail-card ds-subcard ds-stack-md" data-testid="map-arabia-detail-stone">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h6 className="map-arabia-detail-title">主石前 / 侧 / 背方位占比</h6>
            <span className="map-wb-pill map-wb-pill-neutral nw">全图 <span className="num nw">{formatMapInt(mainStone.totalSpawns)}</span> 位</span>
          </div>
          <MapRatioBar
            ariaLabel={`主石前向 ${formatMapPercent(mainStone.forwardRatio)}、侧向 ${formatMapPercent(stoneSideRatio)}、背向 ${formatMapPercent(stoneBackRatio)}`}
            items={[
              { key: 'fwd', segClass: 'is-bad', label: '前向', ratio: mainStone.forwardRatio, count: mainStone.sectorCounts.forward, total: mainStone.totalSpawns },
              { key: 'side', segClass: 'is-accent', label: '侧向', ratio: stoneSideRatio, count: mainStone.sectorCounts.side, total: mainStone.totalSpawns },
              { key: 'back', segClass: 'is-good', label: '背向', ratio: stoneBackRatio, count: mainStone.sectorCounts.back, total: mainStone.totalSpawns },
            ]}
          />
          <p className="note map-stat-axis-note">全图实测主石方位（沿同角色主参照轴定义）。</p>
        </article>
      )}
    </div>
  );

  return (
    <div className="map-arabia-openness-panel ds-stack-md" data-testid="map-arabia-openness-panel">
      <div className="map-arabia-panel-head ds-row-wrap-between">
        <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="compass" className="ic map-wb-head-ic" />开放地形与高地起伏实测</h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">{roleZh} · <span className="num nw">{formatMapInt(obsCount)}</span> 观测位</span>
      </div>
      <div className="map-arabia-kpi-grid">
        {activeGold && (
          <article className="map-wb-card ds-card ds-stack-md" data-testid="map-arabia-kpi-gold">
            <div className="map-wb-card-head ds-row-wrap-between">
              <h6 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="crosshair" className="ic map-wb-head-ic" />主金前 / 侧 / 背暴露占比</h6>
              {dualForward && <span className="map-wb-pill map-wb-pill-warn nw" data-testid="map-arabia-dual-forward-pill">双金同前 <span className="num nw">{formatMapPercent(dualForward.ratio)}</span></span>}
            </div>
            <MapRatioBar
              ariaLabel={`主金前向 ${formatMapPercent(activeGold.sectorRatios.forward)}、侧向 ${formatMapPercent(activeGold.sectorRatios.side)}、背向 ${formatMapPercent(activeGold.sectorRatios.back)}`}
              items={[
                { key: 'fwd', segClass: 'is-bad', label: '前向暴露', ratio: activeGold.sectorRatios.forward, count: activeGold.sectorCounts.forward, total: goldDenom },
                { key: 'side', segClass: 'is-accent', label: '侧向居中', ratio: activeGold.sectorRatios.side, count: activeGold.sectorCounts.side, total: goldDenom },
                { key: 'back', segClass: 'is-good', label: '背向隐蔽', ratio: activeGold.sectorRatios.back, count: activeGold.sectorCounts.back, total: goldDenom },
              ]}
            />
            <p className="note map-stat-axis-note" data-testid="map-arabia-gold-axis-note">
              {goldAxisLabelFor(model, role)}（cos θ &gt; 0.5 为前、cos θ &lt; -0.5 为背，其余为侧）
              {dualForward && <>；全图双金同前 <span className="num nw">{dualForward.count}/{dualForward.total}</span></>}。
            </p>
            {awayFromCenterBack && (
              <p className="map-pocket-axis-note ds-subcard" data-testid="map-arabia-pocket-center-axis-note">
                背向地图中心轴复核（朝地图外缘为背）实测占比 <strong className="num nw">{formatMapPercent(awayFromCenterBack.ratio)}</strong>（<span className="num nw">{awayFromCenterBack.count}/{awayFromCenterBack.total}</span>）
              </p>
            )}
          </article>
        )}
        {activeElev && (
          <article className="map-wb-card ds-card ds-stack-md" data-testid="map-arabia-kpi-elevation">
            <div className="map-wb-card-head ds-row-wrap-between">
              <h6 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="trending-up" className="ic map-wb-head-ic" />主金相对高差三分类</h6>
              <span className="map-wb-pill map-wb-pill-neutral nw"><span className="num nw">{formatMapInt(activeElev.mainGoldElevationContrast.totalSpawns)}</span> 位</span>
            </div>
            <MapRatioBar
              ariaLabel={`主金高于周边 ${formatMapPercent(activeElev.mainGoldElevationContrast.higherRatio)}、平地 ${formatMapPercent(activeElev.mainGoldElevationContrast.flatRatio)}、低于周边 ${formatMapPercent(activeElev.mainGoldElevationContrast.lowerRatio)}`}
              items={[
                { key: 'hi', segClass: 'is-good', label: '高于周边', ratio: activeElev.mainGoldElevationContrast.higherRatio, count: activeElev.mainGoldElevationContrast.higherCount, total: activeElev.mainGoldElevationContrast.totalSpawns },
                { key: 'fl', segClass: 'is-accent', label: '平地持平', ratio: activeElev.mainGoldElevationContrast.flatRatio, count: activeElev.mainGoldElevationContrast.flatCount, total: activeElev.mainGoldElevationContrast.totalSpawns },
                { key: 'lo', segClass: 'is-bad', label: '低于周边', ratio: activeElev.mainGoldElevationContrast.lowerRatio, count: activeElev.mainGoldElevationContrast.lowerCount, total: activeElev.mainGoldElevationContrast.totalSpawns },
              ]}
            />
            <p className="note map-stat-axis-note">按主金相对周边与朝敌 6 格带高程差实测（不以绝对高程计高地）；低于周边表示受高地俯瞰。</p>
          </article>
        )}
        {activeOpen && open && (
          <article className="map-wb-card ds-card ds-stack-md" data-testid="map-arabia-kpi-openness">
            <div className="map-wb-card-head ds-row-wrap-between">
              <h6 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="tree-deciduous" className="ic map-wb-head-ic" /><span className="num nw">{formatMapInt(open.sectorCount)}</span> 扇区开放度实测</h6>
              <span className="map-wb-pill map-wb-pill-link nw">{tierLabels.tierCode[seed]} 档</span>
            </div>
            <div className="map-arabia-openness-split">
              <div className="map-stat-kv-box ds-subcard">
                <span className="map-wb-label">有效林带/悬崖遮挡角</span>
                <strong className="map-arabia-big-num num nw">{formatMapPercent(pickQuantile(activeOpen.blockedSectorRatio, seed))}</strong>
                <span className="map-stat-kv-sub">{tierLabels.spanPrefix} <span className="num nw">{formatMapPercent(activeOpen.blockedSectorRatio.p10)}–{formatMapPercent(activeOpen.blockedSectorRatio.p90)}</span></span>
              </div>
              <div className="map-stat-kv-box ds-subcard">
                <span className="map-wb-label">最大连续无遮挡开阔角</span>
                <strong className="map-arabia-big-num num nw">{formatMapInt(pickQuantile(activeOpen.maxContiguousOpenArcDeg, seed))}°</strong>
                <span className="map-stat-kv-sub">{tierLabels.spanPrefix} <span className="num nw">{formatMapInt(activeOpen.maxContiguousOpenArcDeg.p10)}°–{formatMapInt(activeOpen.maxContiguousOpenArcDeg.p90)}°</span></span>
              </div>
            </div>
            <p className="note map-stat-axis-note">以 TC 为圆心 <span className="num nw">{formatMapInt(open.ringInnerTiles)}–{formatMapInt(open.ringOuterTiles)} 格</span>环带按 <span className="num nw">5°</span> 均分 <span className="num nw">{formatMapInt(open.sectorCount)}</span> 扇区，统计林带与悬崖实测遮挡。</p>
          </article>
        )}
        {activeElev && (
          <article className="map-wb-card ds-card ds-stack-md" data-testid="map-arabia-kpi-slope">
            <div className="map-wb-card-head ds-row-wrap-between">
              <h6 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="map" className="ic map-wb-head-ic" />基地 15 格不可建坡地占比</h6>
              <span className="map-wb-pill map-wb-pill-link nw">{tierLabels.tierCode[seed]} 档</span>
            </div>
            <div className="map-arabia-single-metric">
              <strong className="map-arabia-big-num num nw">{formatMapPercent(pickQuantile(activeElev.base15TileSlopeRatio, seed))}</strong>
              <span className="map-stat-kv-sub">{tierLabels.spanPrefix} <span className="num nw">{formatMapPercent(activeElev.base15TileSlopeRatio.p10)}–{formatMapPercent(activeElev.base15TileSlopeRatio.p90)}</span></span>
            </div>
            <MapRatioBar showLegend={false} ariaLabel={`基地 15 格不可建坡地占比 ${formatMapPercent(pickQuantile(activeElev.base15TileSlopeRatio, seed))}`} items={[{ key: 'slope', segClass: 'is-accent', label: '坡地', ratio: pickQuantile(activeElev.base15TileSlopeRatio, seed) }]} />
            <p className="note map-stat-axis-note">TC 半径 <span className="num nw">15 格</span>内邻接存在高程差的坡地格占比（影响建筑可摆位置与围家平滑度）。</p>
          </article>
        )}
      </div>
      {isDesktop ? detailCardsNode : (
        <details className="map-arabia-subdetails ds-surface" data-testid="map-arabia-openness-details" open={subOpen} onToggle={(e) => setSubState({ scopeKey, open: e.currentTarget.open })}>
          <summary>展开查看开放地形细分实测（TC/中场高差 · 1/2 近林缘 · 悬崖率 · 主石方位）</summary>
          <div className="map-arabia-subdetails-body">{detailCardsNode}</div>
        </details>
      )}
    </div>
  );
}
