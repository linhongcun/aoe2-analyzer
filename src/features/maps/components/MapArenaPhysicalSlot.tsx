/** 竞技场专属特色物理指标扩展槽：墙内对象距石墙净距、共享坡地高差卡、1v1 圣物归属不对称度。 */
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveDualDistance, resolveRoleProfileSlice } from '../../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, DistanceTier } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapElevationContrastCard } from './MapElevationContrastCard';
import { MapRatioBar, pickQuantile } from './MapWorkbenchPrimitives';

function QuantileCell({ q, seed, spanPrefix }: { readonly q: DistanceQuantileSummary | undefined; readonly seed: DistanceTier; readonly spanPrefix: string }) {
  if (!q) return <span className="map-stat-muted">—</span>;
  return (
    <span className="map-wall-cell">
      <strong className="num nw">{formatMapTiles1(pickQuantile(q, seed))} 格</strong>
      <span className="map-stat-kv-sub">{spanPrefix} <span className="num nw">{formatMapTiles1(q.p10)}–{formatMapTiles1(q.p90)}</span></span>
    </span>
  );
}

export function MapArenaPhysicalSlot({ model, role, seed, calibration }: MapSpecificPhysicalSlotProps) {
  const enc = model.enclosureProfile;
  const activeEnc = resolveRoleProfileSlice(enc, role) ?? enc;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const wallThick = model.topology.wallThicknessTiles;
  const tcFront = model.distances.tcToFrontWallTiles;
  const tcFrontExt: DistanceQuantileSummary | undefined = tcFront.status === 'known' ? {
    min: (tcFront.samples?.quantiles?.min ?? tcFront.range.min) + wallThick,
    p10: tcFront.range.min + wallThick, p50: tcFront.range.typical + wallThick, p90: tcFront.range.max + wallThick,
    max: (tcFront.samples?.quantiles?.max ?? tcFront.range.max) + wallThick,
  } : undefined;
  const tcOwnGateDual = resolveDualDistance(model.distances.tcToOwnGateTiles);
  const tcOwnGateRange = tcOwnGateDual.primaryRange;
  const relicSplit = model.matchSize === '1v1' ? enc?.relicSplit1v1 : undefined;

  return (
    <>
      {activeEnc && (
        <article className="map-wb-card map-arena-wall-card ds-card ds-stack-md" data-testid="map-arena-wall-clearance-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="shield" className="ic map-wb-head-ic" />墙内对象距石墙净距与物理阈值占比</h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">纯物理格数 · 不含射程判定</span>
          </div>
          <div className="map-wall-matrix" role="table" aria-label="墙内对象距石墙外缘与前门实测对照">
            <div className="map-wall-row is-head" role="row">
              <span role="columnheader">墙内对象</span>
              <span role="columnheader">最近石墙外缘（含 {formatMapInt(wallThick)} 格墙厚）</span>
              <span role="columnheader">朝敌前门墙段外缘 / 己门</span>
            </div>
            {(
              [
                ['前向主金', <QuantileCell key="a1" q={activeEnc.frontMainGoldNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />, <QuantileCell key="a2" q={activeEnc.frontMainGoldEnemyGateWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />],
                ['非前向主金（侧/背）', <QuantileCell key="b1" q={activeEnc.nonFrontMainGoldNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />, <QuantileCell key="b2" q={activeEnc.nonFrontMainGoldEnemyGateWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />],
                ['主石', <QuantileCell key="c1" q={activeEnc.mainStoneNearestWallExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />, <span key="c2" className="map-wall-cell"><span className="map-stat-muted">—</span><span className="map-stat-kv-sub">仅采最近石墙外缘</span></span>],
                ['己方 TC', <QuantileCell key="d1" q={tcFrontExt} seed={seed} spanPrefix={tierLabels.spanPrefix} />, (
                  <span key="d2" className="map-wall-cell">
                    {tcOwnGateRange ? (
                      <>
                        <strong className="num nw">{formatMapTiles1(tcOwnGateRange[seed])} 格</strong>
                        <span className="map-stat-kv-sub">至己方前门（{tcOwnGateDual.mode === 'walkable' ? '可走' : '直距'} · <span className="num nw">{formatMapTiles1(tcOwnGateRange.min)}–{formatMapTiles1(tcOwnGateRange.max)}</span>）</span>
                      </>
                    ) : <span className="map-stat-muted">—</span>}
                  </span>
                )],
              ] as const
            ).map(([label, col1, col2]) => (
              <div key={label} className="map-wall-row" role="row">
                <span className="map-wall-obj" role="cell">{label}</span>
                <span role="cell">{col1}</span>
                <span role="cell">{col2}</span>
              </div>
            ))}
          </div>
          <div className="map-threshold-pills ds-wrap">
            {([['map-wb-pill-warn', '≤ 8 格', activeEnc.frontGoldWithin8Ratio], ['map-wb-pill-neutral', '≤ 10 格', activeEnc.frontGoldWithin10Ratio]] as const).map(([cls, thr, r]) => (
              <span key={thr} className={`map-wb-pill ${cls}`}>
                前向主金 <span className="num nw">{thr}</span>：<strong className="num nw">{formatMapPercent(r.ratio)}</strong>（<span className="num nw">{r.count}/{r.total}</span>）
              </span>
            ))}
          </div>
        </article>
      )}
      <MapElevationContrastCard model={model} role={role} seed={seed} calibration={calibration} />
      {relicSplit && (
        <article className="map-wb-card map-relic-split-card ds-card ds-stack-md" data-testid="map-arena-relic-split-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="scale" className="ic map-wb-head-ic" />1v1 圣物归属不对称度（5 件）</h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">按己门可通行路径更近划分</span>
          </div>
          <MapRatioBar
            ariaLabel={`3:2 占 ${formatMapPercent(relicSplit.split32Ratio.ratio)}、4:1 占 ${formatMapPercent(relicSplit.split41Ratio.ratio)}、5:0 占 ${formatMapPercent(relicSplit.split50Ratio.ratio)}`}
            countUnit="局"
            items={[
              { key: '32', segClass: 'is-good', label: <span className="num nw">3:2 均衡</span>, ratio: relicSplit.split32Ratio.ratio, count: relicSplit.split32Ratio.count, total: relicSplit.split32Ratio.total },
              { key: '41', segClass: 'is-accent', label: <span className="num nw">4:1 偏置</span>, ratio: relicSplit.split41Ratio.ratio, count: relicSplit.split41Ratio.count, total: relicSplit.split41Ratio.total },
              { key: '50', segClass: 'is-bad', label: <span className="num nw">5:0 极端</span>, ratio: relicSplit.split50Ratio.ratio, count: relicSplit.split50Ratio.count, total: relicSplit.split50Ratio.total },
            ]}
          />
        </article>
      )}
    </>
  );
}
