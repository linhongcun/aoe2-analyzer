/**
 * 黑森林专属生态微卡（挂子块 A）与林道隘口扩展槽（挂 renderSpecificSlot）（Issue 1997）。
 * 100% 消费 Issue 1994 冻结 MapChokepointProfile 字段并经 resolveQuantileBand 严格区分态 A / 态 B，零编造字段。
 */
import {
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
} from '../../../domain/mapMetricFormat';
import { getSpatialRoute } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapElevationContrastCard } from './MapElevationContrastCard';

/** 挂于 MapBaseStatsSection 子块 A 主金方位条下方的黑森林双生态微卡。 */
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
          <div className="map-bf-eco-row">
            <span>常规引猎</span>
            <strong className="num nw">{formatMapTiles1(regBoar.value)} 头</strong>
          </div>
          <div className="map-bf-eco-row">
            <span>外圈额外野猪</span>
            <span>
              <strong className="num nw">{formatMapTiles1(extraBoar.value)} 头</strong>{' '}
              <span className="map-stat-kv-sub">
                （{tierLabels.spanPrefix}{' '}
                <span className="num nw">
                  {formatMapTiles1(extraBoar.lo)}–{formatMapTiles1(extraBoar.hi)} 头
                </span>
                ）
              </span>
            </span>
          </div>
          <div className="map-bf-eco-row">
            <span>主通道 6 格带狼群</span>
            <span>
              <strong className="num nw">{formatMapTiles1(wolf.value)} 只</strong>{' '}
              <span className="map-stat-kv-sub">
                （{tierLabels.spanPrefix}{' '}
                <span className="num nw">
                  {formatMapTiles1(wolf.lo)}–{formatMapTiles1(wolf.hi)} 只
                </span>
                ）
              </span>
            </span>
          </div>
        </div>
        <span className="map-stat-kv-sub">常规野猪距 TC 实测见右侧基地采集距行</span>
      </div>

      <div className="map-bf-eco-card ds-subcard ds-stack-md" data-testid="map-bf-eco-pond">
        <span className="map-wb-label">主空地内陆小池塘（岸鱼）</span>
        <div className="map-bf-eco-rows">
          <div className="map-bf-eco-row">
            <span>主空地有鱼塘占比</span>
            <span>
              <strong className="num nw">{formatMapPercent(pond.ratio)}</strong>{' '}
              <span className="map-stat-count num nw">
                {pond.count}/{pond.total}
              </span>
            </span>
          </div>
          <div className="map-bf-eco-row">
            <span>单塘岸鱼存量</span>
            {fish ? (
              <span>
                <strong className="num nw">{formatMapTiles1(fish.value)} 条</strong>{' '}
                <span className="map-stat-kv-sub">
                  （{tierLabels.spanPrefix}{' '}
                  <span className="num nw">
                    {formatMapTiles1(fish.lo)}–{formatMapTiles1(fish.hi)} 条
                  </span>
                  ）
                </span>
              </span>
            ) : (
              <span className="map-stat-muted">当前样本未检出主空地鱼塘</span>
            )}
          </div>
        </div>
        <span className="map-stat-kv-sub">内陆概率岸鱼小池塘，非海战水域</span>
      </div>
    </div>
  );
}

/** 挂于 MapBaseStatsSection renderSpecificSlot 的黑森林林道隘口、边内自然连通与共享坡地高差扩展槽。 */
export function MapForestChokePhysicalSlot({ model, role, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const cp = model.chokepointProfile;
  if (!cp) {
    return <MapElevationContrastCard model={model} role={role} seed={seed} calibration={calibration} />;
  }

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
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="tree-deciduous" className="ic map-wb-head-ic" />
            林道隘口与多通道结构实测
          </h5>
          <span className="map-wb-pill map-wb-pill-neutral nw">4 邻接最小节点割</span>
        </div>

        <div className="map-stat-bar-block ds-stack-md">
          <div className="map-stat-bar-head ds-row-wrap-between">
            <span className="map-wb-label">独立通道数分布（1 条单口 vs 含侧道）</span>
            <span className="map-wb-pill map-wb-pill-warn nw">
              额外侧道率 <strong className="num nw">{formatMapPercent(extra.ratio)}</strong>
            </span>
          </div>
          <div
            className="map-ratio-bar"
            role="img"
            aria-label={`1 条单口 ${formatMapPercent(singleRatio)}，2 条及以上含侧道 ${formatMapPercent(extra.ratio)}`}
          >
            <span className="map-ratio-seg is-good" style={{ width: `${(singleRatio * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-accent" style={{ width: `${(extra.ratio * 100).toFixed(2)}%` }} />
          </div>
          <ul className="map-bf-ratio-legend-2 ds-list-reset">
            <li>
              <span className="map-ratio-dot is-good" aria-hidden="true" />
              <span>1 条单口</span>
              <strong className="num nw">{formatMapPercent(singleRatio)}</strong>
              <span className="map-stat-count num nw">
                {singleCount}/{extra.total}
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-accent" aria-hidden="true" />
              <span>≥ 2 条含侧道</span>
              <strong className="num nw">{formatMapPercent(extra.ratio)}</strong>
              <span className="map-stat-count num nw">
                {extra.count}/{extra.total}
              </span>
            </li>
          </ul>
          <p className="note map-stat-axis-note">
            独立通道数 {tierLabels.tierCode[seed]} <strong className="num nw">{formatMapTiles1(chanBand.value)} 条</strong>（
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapTiles1(chanBand.lo)}–{formatMapTiles1(chanBand.hi)} 条
            </span>
            {sideWidthBand ? (
              <>
                ；含侧道局副道最窄 <span className="num nw">{formatMapTiles1(sideWidthBand.value)} 格</span>
              </>
            ) : null}
            ）
          </p>
        </div>

        <div className="map-stat-bar-block ds-stack-md">
          <div className="map-stat-bar-head ds-row-wrap-between">
            <span className="map-wb-label">主隘口最窄格宽分档（理论最少封堵格数）</span>
            <span className="map-stat-denom">
              <strong className="num nw">{formatMapTiles1(mainWidthBand.value)} 格</strong>（{tierLabels.spanPrefix}{' '}
              <span className="num nw">
                {formatMapTiles1(mainWidthBand.lo)}–{formatMapTiles1(mainWidthBand.hi)} 格
              </span>
              ）
            </span>
          </div>
          <div
            className="map-ratio-bar"
            role="img"
            aria-label={`6 格及以下窄口 ${formatMapPercent(buckets.narrowLe6.ratio)}，7 至 12 格中口 ${formatMapPercent(buckets.medium7To12.ratio)}，大于 12 格宽口 ${formatMapPercent(buckets.wideGt12.ratio)}`}
          >
            <span className="map-ratio-seg is-good" style={{ width: `${(buckets.narrowLe6.ratio * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-accent" style={{ width: `${(buckets.medium7To12.ratio * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-bad" style={{ width: `${(buckets.wideGt12.ratio * 100).toFixed(2)}%` }} />
          </div>
          <ul className="map-ratio-legend ds-list-reset">
            <li>
              <span className="map-ratio-dot is-good" aria-hidden="true" />
              <span className="num nw">≤ 6 格窄口</span>
              <strong className="num nw">{formatMapPercent(buckets.narrowLe6.ratio)}</strong>
              <span className="map-stat-count num nw">
                {buckets.narrowLe6.count}/{buckets.narrowLe6.total}
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-accent" aria-hidden="true" />
              <span className="num nw">7–12 格中口</span>
              <strong className="num nw">{formatMapPercent(buckets.medium7To12.ratio)}</strong>
              <span className="map-stat-count num nw">
                {buckets.medium7To12.count}/{buckets.medium7To12.total}
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-bad" aria-hidden="true" />
              <span className="num nw">&gt; 12 格宽口</span>
              <strong className="num nw">{formatMapPercent(buckets.wideGt12.ratio)}</strong>
              <span className="map-stat-count num nw">
                {buckets.wideGt12.count}/{buckets.wideGt12.total}
              </span>
            </li>
          </ul>
        </div>

        <dl className="map-bf-dual-kv">
          <div className="map-stat-kv-box ds-subcard">
            <dt>隘口路径位置偏置</dt>
            <dd className="num nw">{biasBand.value.toFixed(2)}</dd>
            <dd className="map-stat-kv-sub">
              {tierLabels.spanPrefix}{' '}
              <span className="num nw">
                {biasBand.lo.toFixed(2)}–{biasBand.hi.toFixed(2)}
              </span>{' '}
              · 0.50 = 两家正中
            </dd>
          </div>
          <div className="map-stat-kv-box ds-subcard">
            <dt>相邻空地薄林壁厚度</dt>
            <dd className="num nw">{formatMapTiles1(thinBand.value)} 格</dd>
            <dd className="map-stat-kv-sub">
              {tierLabels.spanPrefix}{' '}
              <span className="num nw">
                {formatMapTiles1(thinBand.lo)}–{formatMapTiles1(thinBand.hi)} 格
              </span>{' '}
              · 最短穿林欧氏距
            </dd>
          </div>
        </dl>
      </article>

      <div className="map-bf-right-slot-stack ds-stack-md">
        <article className="map-wb-card map-bf-conn-card ds-card ds-stack-md" data-testid="map-bf-connectivity-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name={isTeam ? 'users' : 'scale'} className="ic map-wb-head-ic" />
              {isTeam ? '团战边内自然连通与隘口对照' : '1v1 林道绕行倍率与中场圣物步距'}
            </h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">{tierLabels.tierCode[seed]} 档实测</span>
          </div>

          {isTeam ? (
            <>
              {cp.allyFlankPocketConnectedRatio ? (
                <div className="map-stat-bar-block ds-stack-md">
                  <div className="map-stat-bar-head ds-row-wrap-between">
                    <span className="map-wb-label">
                      {model.matchSize === '2v2' ? '己方双边家开局自然连通率' : '己方边家与内家开局自然连通率'}
                    </span>
                    <span className="map-stat-denom">
                      <strong className="num nw">{formatMapPercent(cp.allyFlankPocketConnectedRatio.ratio)}</strong>（
                      <span className="num nw">
                        {cp.allyFlankPocketConnectedRatio.count}/{cp.allyFlankPocketConnectedRatio.total}
                      </span>
                      ）
                    </span>
                  </div>
                  <div
                    className="map-ratio-bar"
                    role="img"
                    aria-label={`己方开局自然连通率 ${formatMapPercent(cp.allyFlankPocketConnectedRatio.ratio)}`}
                  >
                    <span
                      className="map-ratio-seg is-good"
                      style={{ width: `${(cp.allyFlankPocketConnectedRatio.ratio * 100).toFixed(2)}%` }}
                    />
                    <span
                      className="map-ratio-seg is-neutral"
                      style={{ width: `${((1 - cp.allyFlankPocketConnectedRatio.ratio) * 100).toFixed(2)}%` }}
                    />
                  </div>
                </div>
              ) : (
                <p className="note map-stat-axis-note">当前样本未采集边内连通率。</p>
              )}

              <dl className="map-stat-kv-grid">
                <div className="map-stat-kv-box ds-subcard">
                  <dt>前线主隘口宽</dt>
                  <dd className="num nw">{formatMapTiles1(mainWidthBand.value)} 格</dd>
                  <dd className="map-stat-kv-sub">
                    {tierLabels.spanPrefix}{' '}
                    <span className="num nw">
                      {formatMapTiles1(mainWidthBand.lo)}–{formatMapTiles1(mainWidthBand.hi)} 格
                    </span>
                  </dd>
                </div>
                <div className="map-stat-kv-box ds-subcard">
                  <dt>侧道最窄宽</dt>
                  <dd className="num nw">{sideWidthBand ? `${formatMapTiles1(sideWidthBand.value)} 格` : '—'}</dd>
                  <dd className="map-stat-kv-sub">
                    {sideWidthBand ? (
                      <>
                        {tierLabels.spanPrefix}{' '}
                        <span className="num nw">
                          {formatMapTiles1(sideWidthBand.lo)}–{formatMapTiles1(sideWidthBand.hi)} 格
                        </span>
                      </>
                    ) : (
                      '当前样本零侧道'
                    )}
                  </dd>
                </div>
                <div className="map-stat-kv-box ds-subcard">
                  <dt>相邻空地薄林壁</dt>
                  <dd className="num nw">{formatMapTiles1(thinBand.value)} 格</dd>
                  <dd className="map-stat-kv-sub">最短穿林欧氏距</dd>
                </div>
              </dl>
            </>
          ) : (
            <>
              <dl className="map-stat-kv-grid">
                <div className="map-stat-kv-box ds-subcard">
                  <dt>林道绕行倍率</dt>
                  <dd className="num nw">×{detourBand.value.toFixed(2)}</dd>
                  <dd className="map-stat-kv-sub">
                    {tierLabels.spanPrefix}{' '}
                    <span className="num nw">
                      ×{detourBand.lo.toFixed(2)}–×{detourBand.hi.toFixed(2)}
                    </span>
                  </dd>
                </div>
                <div className="map-stat-kv-box ds-subcard">
                  <dt>最近圣物步距</dt>
                  <dd className="num nw">
                    {soloRelicNear?.known && soloRelicNear.primaryRange ? `${formatMapTiles1(soloRelicNear.primaryRange[seed])} 格` : '—'}
                  </dd>
                  <dd className="map-stat-kv-sub">8 邻接加权可走</dd>
                </div>
                <div className="map-stat-kv-box ds-subcard">
                  <dt>最远圣物步距</dt>
                  <dd className="num nw">
                    {soloRelicFar?.known && soloRelicFar.primaryRange ? `${formatMapTiles1(soloRelicFar.primaryRange[seed])} 格` : '—'}
                  </dd>
                  <dd className="map-stat-kv-sub">全图 {formatMapInt(model.zones.center.relicCount)} 件圣物</dd>
                </div>
              </dl>
              {cp.revealMapBreakdown && (
                <p className="note map-stat-axis-note" data-testid="map-bf-1v1-reveal-breakdown">
                  视野构成：常规视野（Normal）<strong className="num nw">{formatMapInt(cp.revealMapBreakdown.normalMatchCount)} 局</strong> · 探索视野（Explored）
                  <strong className="num nw">{formatMapInt(cp.revealMapBreakdown.exploredMatchCount)} 局</strong>。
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
