/** 四图共享主屏紧凑板块「基地资源距离、主金方位与地形实测」。 */
import type { ReactNode } from 'react';
import { isMetricMultiSeedCalibrated, type MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import {
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
  resolveRoleProfileSlice,
  resolveRoleSiteMetric,
} from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapBaseSiteDistanceKey, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatMapRoleZh, MapRatioBar, pickQuantile } from './MapWorkbenchPrimitives';

export interface MapSpecificPhysicalSlotProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export type MapSpecificPhysicalSlotRenderer = (props: MapSpecificPhysicalSlotProps) => ReactNode;

export interface MapBaseStatsSectionProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly sectionTitle?: string;
  readonly renderSpecificSlot?: MapSpecificPhysicalSlotRenderer;
  readonly specificSlotPosition?: 'after' | 'before';
  readonly hideGoldExposure?: boolean;
  readonly renderGoldExposureExtra?: MapSpecificPhysicalSlotRenderer;
  readonly hideBaseSiteDistances?: boolean;
}

const axisHintFor = (model: MapPhysicalModel, role: MapPlayerRole) =>
  model.matchSize === '1v1'
    ? '判定轴：己 TC 至敌 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）'
    : role === 'pocket'
      ? '判定轴：己 TC 至对位敌内家 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）'
      : '判定轴：己 TC 至同侧最近敌边家 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）';

export function MapBaseStatsSection({
  model, role, seed, calibration,
  sectionTitle = '基地资源距离、主金方位与地形实测',
  renderSpecificSlot, specificSlotPosition = 'after', hideGoldExposure = false, renderGoldExposureExtra, hideBaseSiteDistances,
}: MapBaseStatsSectionProps) {
  const slotProps: MapSpecificPhysicalSlotProps = { model, role, seed, calibration };
  const tierLabels = getQuantileTierLabels(calibration.state);
  const roleZh = formatMapRoleZh(model, role);

  const goldStats = model.goldExposureStats;
  const showGoldExposure = !hideGoldExposure && Boolean(goldStats);
  const goldRoleSlice = resolveRoleProfileSlice(goldStats, role);
  const activeGold = goldRoleSlice ?? goldStats;
  const goldDenom = activeGold?.observedCount ?? 0;
  const awayFromCenterBack = goldRoleSlice?.awayFromCenterBackRatio;
  const enc = model.enclosureProfile;
  const activeEnc = resolveRoleProfileSlice(enc, role) ?? enc;

  const showBaseSites = !(hideBaseSiteDistances ?? model.startingAssets.townCenterCount <= 0);
  const relocDual = resolveDualDistance(resolveRoleSiteMetric(model, role, 'mainGoldToSecondaryGoldTiles'));
  const huntSplit = model.opennessProfile?.huntBranchSplit;

  const siteDefs: readonly { readonly key: MapBaseSiteDistanceKey; readonly label: string; readonly sub?: string; readonly optional?: boolean }[] = [
    { key: 'siteWoodFromTcTiles', label: '有效林缘（去杂树）', sub: '森林地形或 8 邻接 ≥ 6 棵树' },
    { key: 'secondWoodFromTcTiles', label: '第 2 近有效林缘', optional: true },
    { key: 'siteGoldFromTcTiles', label: `主金（${model.zones.inside.gold.clusters[0]?.tiles ?? 7} 块）` },
    { key: 'secondaryGoldFromTcTiles', label: `次金（${model.zones.inside.gold.clusters[1]?.tiles ?? 4} 块）`, sub: relocDual.known && relocDual.primaryRange ? `主金至次金中位 ${formatMapTiles1(relocDual.primaryRange.typical)} 格` : undefined },
    { key: 'siteStoneFromTcTiles', label: `主石（${model.zones.inside.stone.clusters[0]?.tiles ?? 5} 块）` },
    { key: 'siteBerriesFromTcTiles', label: '主浆果（6 丛）' },
    { key: 'siteBoarFromTcTiles', label: '大型引猎（2 野猪）' },
    { key: 'siteDeerFromTcTiles', label: '可推猎物（鹿群）', sub: huntSplit ? `出现率 ${formatMapPercent(huntSplit.deerRatio.ratio)}` : undefined, optional: true },
    { key: 'siteChickenFromTcTiles', label: '不可推野鸡', sub: huntSplit ? `出现率 ${formatMapPercent(huntSplit.chickenRatio.ratio)}` : undefined, optional: true },
  ];

  const siteRows = showBaseSites
    ? siteDefs.flatMap((def) => {
        const metric = resolveRoleSiteMetric(model, role, def.key);
        const dual = resolveDualDistance(metric);
        if (def.optional && !dual.known) return [];
        const rowSpanPrefix = calibration.state === 'calibrated' && !isMetricMultiSeedCalibrated(metric) ? '最小–最大' : tierLabels.spanPrefix;
        return [{ def, dual, rowSpanPrefix }];
      })
    : [];

  const specificSlotNode = renderSpecificSlot?.(slotProps) ?? null;
  const hasTopBlock = showGoldExposure || siteRows.length > 0;
  if (!hasTopBlock && !specificSlotNode) return null;

  const topGridNode = hasTopBlock ? (
    <div className={`map-base-top-grid${showGoldExposure && siteRows.length > 0 ? '' : ' is-single'}`}>
      {showGoldExposure && activeGold && (
        <article className="map-wb-card map-gold-exp-card ds-card ds-stack-md" data-testid="map-gold-exposure-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="compass" className="ic map-wb-head-ic" />主金方位三分档{activeEnc ? '与外溢实测' : '实测'}</h5>
            <span className="map-wb-pill map-wb-pill-neutral nw"><span className="num nw">{formatMapInt(goldDenom)}</span> 出生位</span>
          </div>
          <MapRatioBar
            ariaLabel={`前向 ${formatMapPercent(activeGold.sectorRatios.forward)}、侧向 ${formatMapPercent(activeGold.sectorRatios.side)}、背向 ${formatMapPercent(activeGold.sectorRatios.back)}`}
            items={[
              { key: 'fwd', segClass: 'is-bad', label: '前向暴露', ratio: activeGold.sectorRatios.forward, count: activeGold.sectorCounts.forward, total: goldDenom },
              { key: 'side', segClass: 'is-accent', label: '侧向居中', ratio: activeGold.sectorRatios.side, count: activeGold.sectorCounts.side, total: goldDenom },
              { key: 'back', segClass: 'is-good', label: '背向隐蔽', ratio: activeGold.sectorRatios.back, count: activeGold.sectorCounts.back, total: goldDenom },
            ]}
          />
          <p className="note map-stat-axis-note">{axisHintFor(model, role)}</p>
          {awayFromCenterBack && (
            <p className="map-pocket-axis-note ds-subcard" data-testid="map-pocket-center-axis-note">
              背向地图中心轴（朝地图外缘为背）占比 <strong className="num nw">{formatMapPercent(awayFromCenterBack.ratio)}</strong>（<span className="num nw">{awayFromCenterBack.count}/{awayFromCenterBack.total}</span>）
            </p>
          )}
          {activeEnc && (
            <div className="map-spillover-block ds-stack-md" data-testid="map-spillover-ratios">
              <span className="map-wb-label">矿点外溢至石墙外发生率</span>
              <div className="map-spillover-grid">
                {([['主金外溢', activeEnc.mainGoldSpilloverRatio], ['次金外溢', activeEnc.secondaryGoldSpilloverRatio], ['主石外溢', activeEnc.mainStoneSpilloverRatio]] as const).map(([label, r]) => (
                  <div key={label} className="map-spillover-item ds-subcard">
                    <span className="map-spillover-k">{label}</span>
                    <strong className="num nw">{formatMapPercent(r.ratio)}</strong>
                    <span className="map-stat-count num nw">{r.count}/{r.total}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {renderGoldExposureExtra?.(slotProps)}
        </article>
      )}

      {siteRows.length > 0 && (
        <article className="map-wb-card map-base-sites-card ds-card ds-stack-md" data-testid="map-base-site-distances-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="map" className="ic map-wb-head-ic" />基地核心资源采集距（距 TC 边缘）</h5>
            <span className="map-wb-pill map-wb-pill-link nw">{tierLabels.tierCode[seed]} 档 · 1 位小数</span>
          </div>
          <ul className="map-site-list ds-list-reset">
            {siteRows.map(({ def, dual, rowSpanPrefix }) => (
              <li key={def.key} className="map-site-row" data-site-key={def.key}>
                <div className="map-site-left">
                  <span className="map-site-name">{def.label}</span>
                  {def.sub && <span className="map-site-sub">{def.sub}</span>}
                </div>
                <div className="map-site-right">
                  {dual.known && dual.primaryRange ? (
                    <>
                      <strong className="num nw">{formatMapTiles1(dual.primaryRange[seed])} 格</strong>
                      <span className="map-site-range">
                        {rowSpanPrefix} <span className="num nw">{formatMapTiles1(dual.primaryRange.min)}–{formatMapTiles1(dual.primaryRange.max)}</span>
                        {dual.mode === 'walkable' && dual.straightRange && <> · 直线 <span className="num nw">{formatMapTiles1(dual.straightRange[seed])}</span></>}
                      </span>
                    </>
                  ) : <span className="map-stat-muted">未采样</span>}
                </div>
              </li>
            ))}
          </ul>
          {activeEnc && enc && (
            <div className="map-site-mini-grid">
              <div className="map-site-mini-card ds-subcard">
                <span className="map-wb-label">墙内有效林带与树格</span>
                <strong className="num nw">{formatMapTiles1(pickQuantile(activeEnc.insideWoodlineCount, seed))} 片 · {formatMapInt(pickQuantile(activeEnc.insideTreeTiles, seed))} 格</strong>
                <span className="map-stat-kv-sub">树格 {tierLabels.spanPrefix} <span className="num nw">{formatMapInt(activeEnc.insideTreeTiles.p10)}–{formatMapInt(activeEnc.insideTreeTiles.p90)} 格</span></span>
              </div>
              <div className="map-site-mini-card ds-subcard">
                <span className="map-wb-label">墙外近点矿实测距（外墙 / 己门）</span>
                {([['三金', enc.outsideThirdGoldToWallExt, enc.outsideThirdGoldToOwnGate], ['次石', enc.outsideSecondaryStoneToWallExt, enc.outsideSecondaryStoneToOwnGate]] as const).map(([lab, ext, gate]) => (
                  <span key={lab} className="map-stat-kv-sub">
                    {lab}：<span className="num nw">{ext ? `${formatMapTiles1(pickQuantile(ext, seed))} 格` : '—'}</span> / <span className="num nw">{gate ? `${formatMapTiles1(pickQuantile(gate, seed))} 格` : '—'}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </article>
      )}
    </div>
  ) : null;

  const featureSlotNode = specificSlotNode ? <div className="map-feature-slot" data-testid="map-specific-physical-slot">{specificSlotNode}</div> : null;

  return (
    <section className="map-wb-section map-base-stats-section" aria-labelledby="map-wb-base-stats-head" data-testid="map-base-stats-section">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-wb-base-stats-head" className="map-wb-section-title ds-row"><span className="ds-diamond" aria-hidden="true" />{sectionTitle}</h4>
        <span className="map-wb-pill map-wb-pill-neutral nw">{roleZh} · {tierLabels.tierCode[seed]} 档</span>
      </div>
      {specificSlotPosition === 'before' ? <>{featureSlotNode}{topGridNode}</> : <>{topGridNode}{featureSlotNode}</>}
    </section>
  );
}
