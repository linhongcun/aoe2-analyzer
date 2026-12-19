/** 黑森林专属生态微卡与林道隘口扩展槽。 */
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveDualDistance } from '../../../domain/mapMetricFormat';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapElevationContrastCard } from './MapElevationContrastCard';
import { MapKvGrid, MapRatioBar } from './MapWorkbenchPrimitives';

export function MapForestChokeEcoMiniCards({ model, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const cp = model.chokepointProfile;
  if (!cp) return null;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const regBoar = resolveQuantileBand(cp.regularBoarCount, seed, calibration.state);
  const extraBoar = resolveQuantileBand(cp.extraBoarCount, seed, calibration.state);
  const wolf = resolveQuantileBand(cp.corridorWolfCount, seed, calibration.state);
  const fish = cp.shoreFishPerPond ? resolveQuantileBand(cp.shoreFishPerPond, seed, calibration.state) : null;
  const pond = cp.homePondPresenceRatio;

  return (
    <div className="map-bf-eco-grid" data-testid="map-bf-eco-mini-cards">
      <div className="map-bf-eco-card ds-subcard ds-stack-md" data-testid="map-bf-eco-boar-wolf">
        <span className="map-wb-label">外圈额外野猪与通道狼群</span>
        <div className="map-bf-eco-rows">
          <div className="map-bf-eco-row"><span>常规引猎</span><strong className="num nw">{formatMapTiles1(regBoar.value)} 头</strong></div>
          <div className="map-bf-eco-row">
            <span>外圈额外野猪</span>
            <span><strong className="num nw">{formatMapTiles1(extraBoar.value)} 头</strong> <span className="map-stat-kv-sub">（{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(extraBoar.lo)}–{formatMapTiles1(extraBoar.hi)} 头</span>）</span></span>
          </div>
          <div className="map-bf-eco-row">
            <span>主通道 6 格带狼群</span>
            <span><strong className="num nw">{formatMapTiles1(wolf.value)} 只</strong> <span className="map-stat-kv-sub">（{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(wolf.lo)}–{formatMapTiles1(wolf.hi)} 只</span>）</span></span>
          </div>
        </div>
        <span className="map-stat-kv-sub">常规野猪距 TC 实测见基地采集距行</span>
      </div>
      <div className="map-bf-eco-card ds-subcard ds-stack-md" data-testid="map-bf-eco-pond">
        <span className="map-wb-label">主空地内陆小池塘（岸鱼）</span>
        <div className="map-bf-eco-rows">
          <div className="map-bf-eco-row"><span>主空地有鱼塘占比</span><span><strong className="num nw">{formatMapPercent(pond.ratio)}</strong> <span className="map-stat-count num nw">{pond.count}/{pond.total}</span></span></div>
          <div className="map-bf-eco-row">
            <span>单塘岸鱼存量</span>
            {fish ? <span><strong className="num nw">{formatMapTiles1(fish.value)} 条</strong> <span className="map-stat-kv-sub">（{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(fish.lo)}–{formatMapTiles1(fish.hi)} 条</span>）</span></span> : <span className="map-stat-muted">当前样本未检出主空地鱼塘</span>}
          </div>
        </div>
        <span className="map-stat-kv-sub">内陆概率岸鱼小池塘，非海战水域</span>
      </div>
    </div>
  );
}

export function MapForestChokePhysicalSlot({ model, role, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const cp = model.chokepointProfile;
  if (!cp) return <MapElevationContrastCard model={model} role={role} seed={seed} calibration={calibration} />;

  const tierLabels = getQuantileTierLabels(calibration.state);
  const extra = cp.extraChannelOccurrenceRatio;
  const singleCount = Math.max(0, extra.total - extra.count);
  const singleRatio = Math.max(0, 1 - extra.ratio);
  const chanBand = resolveQuantileBand(cp.channelCount, seed, calibration.state);
  const mainWidthBand = resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state);
  const sideWidthBand = cp.sideChokeWidthTiles ? resolveQuantileBand(cp.sideChokeWidthTiles, seed, calibration.state) : null;
  const biasBand = resolveQuantileBand(cp.chokePositionBias, seed, calibration.state);
  const thinBand = resolveQuantileBand(cp.thinForestWallTiles, seed, calibration.state);
  const detourBand = resolveQuantileBand(cp.detourRatio, seed, calibration.state);
  const buckets = cp.widthBucketRatios;
  const isTeam = model.matchSize !== '1v1';
  const soloRelicNear = !isTeam ? resolveDualDistance(getSpatialRoute(model, 'solo_to_relic_nearest', 'solo')?.metric) : null;
  const soloRelicFar = !isTeam ? resolveDualDistance(getSpatialRoute(model, 'solo_to_relic_farthest', 'solo')?.metric) : null;

  return (
    <>
      <article className="map-wb-card map-bf-choke-card ds-card ds-stack-md" data-testid="map-bf-choke-stats-card">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="tree-deciduous" className="ic map-wb-head-ic" />林道隘口与多通道结构实测</h5>
          <span className="map-wb-pill map-wb-pill-neutral nw">4 邻接最小节点割</span>
        </div>
        <div className="map-stat-bar-block ds-stack-md">
          <div className="map-stat-bar-head ds-row-wrap-between">
            <span className="map-wb-label">独立通道数分布（1 条单口 vs 含侧道）</span>
            <span className="map-wb-pill map-wb-pill-warn nw">额外侧道率 <strong className="num nw">{formatMapPercent(extra.ratio)}</strong></span>
          </div>
          <MapRatioBar
            legendClass="map-bf-ratio-legend-2"
            ariaLabel={`1 条单口 ${formatMapPercent(singleRatio)}，2 条及以上含侧道 ${formatMapPercent(extra.ratio)}`}
            items={[
              { key: 'single', segClass: 'is-good', label: '1 条单口', ratio: singleRatio, count: singleCount, total: extra.total },
              { key: 'extra', segClass: 'is-accent', label: '≥ 2 条含侧道', ratio: extra.ratio, count: extra.count, total: extra.total },
            ]}
          />
          <p className="note map-stat-axis-note">
            独立通道数 {tierLabels.tierCode[seed]} <strong className="num nw">{formatMapTiles1(chanBand.value)} 条</strong>（{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(chanBand.lo)}–{formatMapTiles1(chanBand.hi)} 条</span>
            {sideWidthBand && <>；含侧道局副道最窄 <span className="num nw">{formatMapTiles1(sideWidthBand.value)} 格</span></>}）
          </p>
        </div>
        <div className="map-stat-bar-block ds-stack-md">
          <div className="map-stat-bar-head ds-row-wrap-between">
            <span className="map-wb-label">主隘口最窄格宽分档（理论最少封堵格数）</span>
            <span className="map-stat-denom"><strong className="num nw">{formatMapTiles1(mainWidthBand.value)} 格</strong>（{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(mainWidthBand.lo)}–{formatMapTiles1(mainWidthBand.hi)} 格</span>）</span>
          </div>
          <MapRatioBar
            ariaLabel={`6 格及以下窄口 ${formatMapPercent(buckets.narrowLe6.ratio)}，7 至 12 格中口 ${formatMapPercent(buckets.medium7To12.ratio)}，大于 12 格宽口 ${formatMapPercent(buckets.wideGt12.ratio)}`}
            items={[
              { key: 'n', segClass: 'is-good', label: <span className="num nw">≤ 6 格窄口</span>, ratio: buckets.narrowLe6.ratio, count: buckets.narrowLe6.count, total: buckets.narrowLe6.total },
              { key: 'm', segClass: 'is-accent', label: <span className="num nw">7–12 格中口</span>, ratio: buckets.medium7To12.ratio, count: buckets.medium7To12.count, total: buckets.medium7To12.total },
              { key: 'w', segClass: 'is-bad', label: <span className="num nw">&gt; 12 格宽口</span>, ratio: buckets.wideGt12.ratio, count: buckets.wideGt12.count, total: buckets.wideGt12.total },
            ]}
          />
        </div>
        <MapKvGrid
          className="map-bf-dual-kv"
          items={[
            { key: 'bias', label: '隘口路径位置偏置', value: biasBand.value.toFixed(2), sub: <>{tierLabels.spanPrefix} <span className="num nw">{biasBand.lo.toFixed(2)}–{biasBand.hi.toFixed(2)}</span> · 0.50 = 两家正中</> },
            { key: 'thin', label: '相邻空地薄林壁厚度', value: `${formatMapTiles1(thinBand.value)} 格`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(thinBand.lo)}–{formatMapTiles1(thinBand.hi)} 格</span> · 最短穿林欧氏距</> },
          ]}
        />
      </article>

      <div className="map-bf-right-slot-stack ds-stack-md">
        <article className="map-wb-card map-bf-conn-card ds-card ds-stack-md" data-testid="map-bf-connectivity-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name={isTeam ? 'users' : 'scale'} className="ic map-wb-head-ic" />{isTeam ? '团战边内自然连通与隘口对照' : '1v1 林道绕行倍率与中场圣物步距'}</h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">{tierLabels.tierCode[seed]} 档实测</span>
          </div>
          {isTeam ? (
            <>
              {cp.allyFlankPocketConnectedRatio ? (
                <div className="map-stat-bar-block ds-stack-md">
                  <div className="map-stat-bar-head ds-row-wrap-between">
                    <span className="map-wb-label">{model.matchSize === '2v2' ? '己方双边家开局自然连通率' : '己方边家与内家开局自然连通率'}</span>
                    <span className="map-stat-denom"><strong className="num nw">{formatMapPercent(cp.allyFlankPocketConnectedRatio.ratio)}</strong>（<span className="num nw">{cp.allyFlankPocketConnectedRatio.count}/{cp.allyFlankPocketConnectedRatio.total}</span>）</span>
                  </div>
                  <MapRatioBar showLegend={false} ariaLabel={`己方开局自然连通率 ${formatMapPercent(cp.allyFlankPocketConnectedRatio.ratio)}`} items={[{ key: 'y', segClass: 'is-good', label: '连通', ratio: cp.allyFlankPocketConnectedRatio.ratio }, { key: 'n', segClass: 'is-neutral', label: '隔断', ratio: 1 - cp.allyFlankPocketConnectedRatio.ratio }]} />
                </div>
              ) : <p className="note map-stat-axis-note">当前样本未采集边内连通率。</p>}
              <MapKvGrid
                items={[
                  { key: 'mw', label: '前线主隘口宽', value: `${formatMapTiles1(mainWidthBand.value)} 格`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(mainWidthBand.lo)}–{formatMapTiles1(mainWidthBand.hi)} 格</span></> },
                  { key: 'sw', label: '侧道最窄宽', value: sideWidthBand ? `${formatMapTiles1(sideWidthBand.value)} 格` : '—', sub: sideWidthBand ? <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(sideWidthBand.lo)}–{formatMapTiles1(sideWidthBand.hi)} 格</span></> : '当前样本零侧道' },
                  { key: 'tw', label: '相邻空地薄林壁', value: `${formatMapTiles1(thinBand.value)} 格`, sub: '最短穿林欧氏距' },
                ]}
              />
            </>
          ) : (
            <>
              <MapKvGrid
                items={[
                  { key: 'det', label: '林道绕行倍率', value: `×${detourBand.value.toFixed(2)}`, sub: <>{tierLabels.spanPrefix} <span className="num nw">×{detourBand.lo.toFixed(2)}–×{detourBand.hi.toFixed(2)}</span></> },
                  { key: 'rn', label: '最近圣物步距', value: soloRelicNear?.known && soloRelicNear.primaryRange ? `${formatMapTiles1(soloRelicNear.primaryRange[seed])} 格` : '—', sub: '8 邻接加权可走' },
                  { key: 'rf', label: '最远圣物步距', value: soloRelicFar?.known && soloRelicFar.primaryRange ? `${formatMapTiles1(soloRelicFar.primaryRange[seed])} 格` : '—', sub: `全图 ${formatMapInt(model.zones.center.relicCount)} 件圣物` },
                ]}
              />
              {cp.revealMapBreakdown && (
                <p className="note map-stat-axis-note" data-testid="map-bf-1v1-reveal-breakdown">
                  视野构成：常规视野（Normal）<strong className="num nw">{formatMapInt(cp.revealMapBreakdown.normalMatchCount)} 局</strong> · 探索视野（Explored）<strong className="num nw">{formatMapInt(cp.revealMapBreakdown.exploredMatchCount)} 局</strong>。
                </p>
              )}
            </>
          )}
        </article>
        <MapElevationContrastCard model={model} role={role} seed={seed} calibration={calibration} />
      </div>
    </>
  );
}
