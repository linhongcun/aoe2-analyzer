/**
 * 竞技场专属特色物理指标扩展槽（Issue 1995）。
 * 严格对齐 Issue 1994 冻结字段：卡 1 墙内对象距石墙净距与阈值、卡 2 共享坡地高差卡、卡 3 1v1 圣物归属不对称度。
 */
import {
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
  resolveRoleProfileSlice,
} from '../../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, DistanceTier } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapElevationContrastCard } from './MapElevationContrastCard';

function pickQ(q: DistanceQuantileSummary, seed: DistanceTier): number {
  return seed === 'min' ? q.p10 : seed === 'max' ? q.p90 : q.p50;
}

function QuantileCell({ q, seed, spanPrefix }: { readonly q: DistanceQuantileSummary | undefined; readonly seed: DistanceTier; readonly spanPrefix: string }) {
  if (!q) return <span className="map-stat-muted">—</span>;
  return (
    <span className="map-wall-cell">
      <strong className="num nw">{formatMapTiles1(pickQ(q, seed))} 格</strong>
      <span className="map-stat-kv-sub">
        {spanPrefix}{' '}
        <span className="num nw">
          {formatMapTiles1(q.p10)}–{formatMapTiles1(q.p90)}
        </span>
      </span>
    </span>
  );
}

export function MapArenaPhysicalSlot({ model, role, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const enc = model.enclosureProfile;
  const activeEnc = resolveRoleProfileSlice(enc, role) ?? enc;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const wallThick = model.topology.wallThicknessTiles;

  const tcFront = model.distances.tcToFrontWallTiles;
  const tcFrontExt: DistanceQuantileSummary | undefined =
    tcFront.status === 'known'
      ? {
          min: (tcFront.samples?.quantiles?.min ?? tcFront.range.min) + wallThick,
          p10: tcFront.range.min + wallThick,
          p50: tcFront.range.typical + wallThick,
          p90: tcFront.range.max + wallThick,
          max: (tcFront.samples?.quantiles?.max ?? tcFront.range.max) + wallThick,
        }
      : undefined;

  const tcOwnGateDual = resolveDualDistance(model.distances.tcToOwnGateTiles);
  const tcOwnGateRange = tcOwnGateDual.primaryRange;
  const relicSplit = model.matchSize === '1v1' ? enc?.relicSplit1v1 : undefined;

  return (
    <>
      {activeEnc && (
        <article className="map-wb-card map-arena-wall-card ds-card ds-stack-md" data-testid="map-arena-wall-clearance-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="shield" className="ic map-wb-head-ic" />
              墙内对象距石墙净距与物理阈值占比
            </h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">纯物理格数 · 不含射程判定</span>
          </div>

          <div className="map-wall-matrix" role="table" aria-label="墙内对象距石墙外缘与前门实测对照">
            <div className="map-wall-row is-head" role="row">
              <span role="columnheader">墙内对象</span>
              <span role="columnheader">最近石墙外缘（含 {formatMapInt(wallThick)} 格墙厚）</span>
              <span role="columnheader">朝敌前门墙段外缘 / 己门</span>
            </div>

            <div className="map-wall-row" role="row">
              <span className="map-wall-obj" role="cell">
                前向主金
              </span>
              <span role="cell">
                <QuantileCell q={activeEnc.frontMainGoldNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
              <span role="cell">
                <QuantileCell q={activeEnc.frontMainGoldEnemyGateWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
            </div>

            <div className="map-wall-row" role="row">
              <span className="map-wall-obj" role="cell">
                非前向主金（侧/背）
              </span>
              <span role="cell">
                <QuantileCell q={activeEnc.nonFrontMainGoldNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
              <span role="cell">
                <QuantileCell q={activeEnc.nonFrontMainGoldEnemyGateWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
            </div>

            <div className="map-wall-row" role="row">
              <span className="map-wall-obj" role="cell">
                主石
              </span>
              <span role="cell">
                <QuantileCell q={activeEnc.mainStoneNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
              <span className="map-wall-cell" role="cell">
                <span className="map-stat-muted">—</span>
                <span className="map-stat-kv-sub">仅采最近石墙外缘</span>
              </span>
            </div>

            <div className="map-wall-row" role="row">
              <span className="map-wall-obj" role="cell">
                己方 TC
              </span>
              <span role="cell">
                <QuantileCell q={tcFrontExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />
              </span>
              <span className="map-wall-cell" role="cell">
                {tcOwnGateRange ? (
                  <>
                    <strong className="num nw">{formatMapTiles1(tcOwnGateRange[seed])} 格</strong>
                    <span className="map-stat-kv-sub">
                      至己方前门（{tcOwnGateDual.mode === 'walkable' ? '可走' : '直距'} ·{' '}
                      <span className="num nw">
                        {formatMapTiles1(tcOwnGateRange.min)}–{formatMapTiles1(tcOwnGateRange.max)}
                      </span>
                      ）
                    </span>
                  </>
                ) : (
                  <span className="map-stat-muted">—</span>
                )}
              </span>
            </div>
          </div>

          <div className="map-threshold-pills ds-wrap">
            <span className="map-wb-pill map-wb-pill-warn">
              前向主金 <span className="num nw">≤ 8 格</span>：
              <strong className="num nw">{formatMapPercent(activeEnc.frontGoldWithin8Ratio.ratio)}</strong>（
              <span className="num nw">
                {activeEnc.frontGoldWithin8Ratio.count}/{activeEnc.frontGoldWithin8Ratio.total}
              </span>
              ）
            </span>
            <span className="map-wb-pill map-wb-pill-neutral">
              前向主金 <span className="num nw">≤ 10 格</span>：
              <strong className="num nw">{formatMapPercent(activeEnc.frontGoldWithin10Ratio.ratio)}</strong>（
              <span className="num nw">
                {activeEnc.frontGoldWithin10Ratio.count}/{activeEnc.frontGoldWithin10Ratio.total}
              </span>
              ）
            </span>
          </div>
        </article>
      )}

      <MapElevationContrastCard model={model} role={role} seed={seed} calibration={calibration} />

      {relicSplit && (
        <article className="map-wb-card map-relic-split-card ds-card ds-stack-md" data-testid="map-arena-relic-split-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="scale" className="ic map-wb-head-ic" />
              1v1 圣物归属不对称度（5 件）
            </h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">按己门可通行路径更近划分</span>
          </div>
          <div
            className="map-ratio-bar"
            role="img"
            aria-label={`3:2 占 ${formatMapPercent(relicSplit.split32Ratio.ratio)}、4:1 占 ${formatMapPercent(relicSplit.split41Ratio.ratio)}、5:0 占 ${formatMapPercent(relicSplit.split50Ratio.ratio)}`}
          >
            <span className="map-ratio-seg is-good" style={{ width: `${(relicSplit.split32Ratio.ratio * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-accent" style={{ width: `${(relicSplit.split41Ratio.ratio * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-bad" style={{ width: `${(relicSplit.split50Ratio.ratio * 100).toFixed(2)}%` }} />
          </div>
          <ul className="map-ratio-legend ds-list-reset">
            <li>
              <span className="map-ratio-dot is-good" aria-hidden="true" />
              <span className="num nw">3:2 均衡</span>
              <strong className="num nw">{formatMapPercent(relicSplit.split32Ratio.ratio)}</strong>
              <span className="map-stat-count num nw">
                {relicSplit.split32Ratio.count}/{relicSplit.split32Ratio.total} 局
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-accent" aria-hidden="true" />
              <span className="num nw">4:1 偏置</span>
              <strong className="num nw">{formatMapPercent(relicSplit.split41Ratio.ratio)}</strong>
              <span className="map-stat-count num nw">
                {relicSplit.split41Ratio.count}/{relicSplit.split41Ratio.total} 局
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-bad" aria-hidden="true" />
              <span className="num nw">5:0 极端</span>
              <strong className="num nw">{formatMapPercent(relicSplit.split50Ratio.ratio)}</strong>
              <span className="map-stat-count num nw">
                {relicSplit.split50Ratio.count}/{relicSplit.split50Ratio.total} 局
              </span>
            </li>
          </ul>
        </article>
      )}
    </>
  );
}
