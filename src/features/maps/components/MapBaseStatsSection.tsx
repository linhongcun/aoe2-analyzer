/**
 * 原语 3：四图共享主屏紧凑板块「基地资源距离、主金方位与地形实测」（Issue 1995）。
 * 零分叉承接 Issue 1995 竞技场 / Issue 1996 阿拉伯 / Issue 1997 黑森林 / Issue 1998 游牧扩展槽。
 */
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
import type { DistanceQuantileSummary, DistanceTier, MapBaseSiteDistanceKey, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';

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
  /** 可选板块主标题（默认「基地资源距离、主金方位与地形实测」，供下游四图按需微调） */
  readonly sectionTitle?: string;
  /** 地图专属特色物理指标扩展槽 */
  readonly renderSpecificSlot?: MapSpecificPhysicalSlotRenderer;
  /** 扩展槽相对基地采集距的位置：默认 'after'；'before' 供阿拉伯将开放度 KPI 置顶 */
  readonly specificSlotPosition?: 'after' | 'before';
  /** 隐藏顶置子块 A 主金方位条（默认 false；开放图内嵌主金方位至特色 KPI 时传 true 防重复） */
  readonly hideGoldExposure?: boolean;
  /** 挂载于子块 A 主金方位条下方的地图生态微卡槽（供黑森林挂载额外野猪/狼群与主空地池塘） */
  readonly renderGoldExposureExtra?: MapSpecificPhysicalSlotRenderer;
  /** 显式隐藏子块 B 基地核心资源采集距（默认按 townCenterCount > 0 自动判定，0-TC 游牧自动隐藏） */
  readonly hideBaseSiteDistances?: boolean;
}

function pickQ(q: DistanceQuantileSummary, seed: DistanceTier): number {
  return seed === 'min' ? q.p10 : seed === 'max' ? q.p90 : q.p50;
}

function axisHintFor(model: MapPhysicalModel, role: MapPlayerRole): string {
  if (model.matchSize === '1v1') return '判定轴：己 TC 至敌 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）';
  if (role === 'pocket') return '判定轴：己 TC 至对位敌内家 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）';
  return '判定轴：己 TC 至同侧最近敌边家 TC（夹角 cos θ > 0.5 为前向，< -0.5 为背向）';
}

export function MapBaseStatsSection({
  model,
  role,
  seed,
  calibration,
  sectionTitle = '基地资源距离、主金方位与地形实测',
  renderSpecificSlot,
  specificSlotPosition = 'after',
  hideGoldExposure = false,
  renderGoldExposureExtra,
  hideBaseSiteDistances,
}: MapBaseStatsSectionProps) {
  const slotProps: MapSpecificPhysicalSlotProps = { model, role, seed, calibration };
  const tierLabels = getQuantileTierLabels(calibration.state);
  const isScatteredNomad = (model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad';
  const roleZh = isScatteredNomad
    ? `${model.matchSize} 全岛散民`
    : model.matchSize === '1v1'
      ? '1v1'
      : model.matchSize === '2v2'
        ? '2v2 双边家'
        : role === 'pocket'
          ? `${model.matchSize} 内家`
          : `${model.matchSize} 边家`;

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
    {
      key: 'secondaryGoldFromTcTiles',
      label: `次金（${model.zones.inside.gold.clusters[1]?.tiles ?? 4} 块）`,
      sub: relocDual.known && relocDual.primaryRange ? `主金至次金中位 ${formatMapTiles1(relocDual.primaryRange.typical)} 格` : undefined,
    },
    { key: 'siteStoneFromTcTiles', label: `主石（${model.zones.inside.stone.clusters[0]?.tiles ?? 5} 块）` },
    { key: 'siteBerriesFromTcTiles', label: '主浆果（6 丛）' },
    { key: 'siteBoarFromTcTiles', label: '大型引猎（2 野猪）' },
    {
      key: 'siteDeerFromTcTiles',
      label: '可推猎物（鹿群）',
      sub: huntSplit ? `出现率 ${formatMapPercent(huntSplit.deerRatio.ratio)}` : undefined,
      optional: true,
    },
    {
      key: 'siteChickenFromTcTiles',
      label: '不可推野鸡',
      sub: huntSplit ? `出现率 ${formatMapPercent(huntSplit.chickenRatio.ratio)}` : undefined,
      optional: true,
    },
  ];

  const siteRows = showBaseSites
    ? siteDefs
        .map((def) => {
          const metric = resolveRoleSiteMetric(model, role, def.key);
          const dual = resolveDualDistance(metric);
          if (def.optional && !dual.known) return null;
          const rowSpanPrefix =
            calibration.state === 'calibrated' && !isMetricMultiSeedCalibrated(metric) ? '最小–最大' : tierLabels.spanPrefix;
          return { def, dual, rowSpanPrefix };
        })
        .filter(
          (
            row,
          ): row is {
            readonly def: (typeof siteDefs)[number];
            readonly dual: ReturnType<typeof resolveDualDistance>;
            readonly rowSpanPrefix: string;
          } => row !== null,
        )
    : [];

  const specificSlotNode = renderSpecificSlot ? renderSpecificSlot(slotProps) : null;
  const hasTopBlock = showGoldExposure || siteRows.length > 0;
  if (!hasTopBlock && !specificSlotNode) return null;

  const topGridNode = hasTopBlock ? (
    <div className={`map-base-top-grid${showGoldExposure && siteRows.length > 0 ? '' : ' is-single'}`}>
      {showGoldExposure && activeGold && (
        <article className="map-wb-card map-gold-exp-card ds-card ds-stack-md" data-testid="map-gold-exposure-card">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="compass" className="ic map-wb-head-ic" />
              主金方位三分档{activeEnc ? '与外溢实测' : '实测'}
            </h5>
            <span className="map-wb-pill map-wb-pill-neutral nw">
              <span className="num nw">{formatMapInt(goldDenom)}</span> 出生位
            </span>
          </div>

          <div
            className="map-ratio-bar"
            role="img"
            aria-label={`前向 ${formatMapPercent(activeGold.sectorRatios.forward)}、侧向 ${formatMapPercent(activeGold.sectorRatios.side)}、背向 ${formatMapPercent(activeGold.sectorRatios.back)}`}
          >
            <span className="map-ratio-seg is-bad" style={{ width: `${(activeGold.sectorRatios.forward * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-accent" style={{ width: `${(activeGold.sectorRatios.side * 100).toFixed(2)}%` }} />
            <span className="map-ratio-seg is-good" style={{ width: `${(activeGold.sectorRatios.back * 100).toFixed(2)}%` }} />
          </div>

          <ul className="map-ratio-legend ds-list-reset">
            <li>
              <span className="map-ratio-dot is-bad" aria-hidden="true" />
              <span>前向暴露</span>
              <strong className="num nw">{formatMapPercent(activeGold.sectorRatios.forward)}</strong>
              <span className="map-stat-count num nw">
                {activeGold.sectorCounts.forward}/{goldDenom}
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-accent" aria-hidden="true" />
              <span>侧向居中</span>
              <strong className="num nw">{formatMapPercent(activeGold.sectorRatios.side)}</strong>
              <span className="map-stat-count num nw">
                {activeGold.sectorCounts.side}/{goldDenom}
              </span>
            </li>
            <li>
              <span className="map-ratio-dot is-good" aria-hidden="true" />
              <span>背向隐蔽</span>
              <strong className="num nw">{formatMapPercent(activeGold.sectorRatios.back)}</strong>
              <span className="map-stat-count num nw">
                {activeGold.sectorCounts.back}/{goldDenom}
              </span>
            </li>
          </ul>

          <p className="note map-stat-axis-note">{axisHintFor(model, role)}</p>

          {awayFromCenterBack && (
            <p className="map-pocket-axis-note ds-subcard" data-testid="map-pocket-center-axis-note">
              背向地图中心轴（朝地图外缘为背）占比 <strong className="num nw">{formatMapPercent(awayFromCenterBack.ratio)}</strong>（
              <span className="num nw">
                {awayFromCenterBack.count}/{awayFromCenterBack.total}
              </span>
              ）
            </p>
          )}

          {activeEnc && (
            <div className="map-spillover-block ds-stack-md" data-testid="map-spillover-ratios">
              <span className="map-wb-label">矿点外溢至石墙外发生率</span>
              <div className="map-spillover-grid">
                {(
                  [
                    ['主金外溢', activeEnc.mainGoldSpilloverRatio],
                    ['次金外溢', activeEnc.secondaryGoldSpilloverRatio],
                    ['主石外溢', activeEnc.mainStoneSpilloverRatio],
                  ] as const
                ).map(([label, r]) => (
                  <div key={label} className="map-spillover-item ds-subcard">
                    <span className="map-spillover-k">{label}</span>
                    <strong className="num nw">{formatMapPercent(r.ratio)}</strong>
                    <span className="map-stat-count num nw">
                      {r.count}/{r.total}
                    </span>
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
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              <Icon name="map" className="ic map-wb-head-ic" />
              基地核心资源采集距（距 TC 边缘）
            </h5>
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
                        {rowSpanPrefix}{' '}
                        <span className="num nw">
                          {formatMapTiles1(dual.primaryRange.min)}–{formatMapTiles1(dual.primaryRange.max)}
                        </span>
                        {dual.mode === 'walkable' && dual.straightRange && (
                          <>
                            {' '}
                            · 直线 <span className="num nw">{formatMapTiles1(dual.straightRange[seed])}</span>
                          </>
                        )}
                      </span>
                    </>
                  ) : (
                    <span className="map-stat-muted">未采样</span>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {activeEnc && enc && (
            <div className="map-site-mini-grid">
              <div className="map-site-mini-card ds-subcard">
                <span className="map-wb-label">墙内有效林带与树格</span>
                <strong className="num nw">
                  {formatMapTiles1(pickQ(activeEnc.insideWoodlineCount, seed))} 片 · {formatMapInt(pickQ(activeEnc.insideTreeTiles, seed))} 格
                </strong>
                <span className="map-stat-kv-sub">
                  树格 {tierLabels.spanPrefix}{' '}
                  <span className="num nw">
                    {formatMapInt(activeEnc.insideTreeTiles.p10)}–{formatMapInt(activeEnc.insideTreeTiles.p90)} 格
                  </span>
                </span>
              </div>
              <div className="map-site-mini-card ds-subcard">
                <span className="map-wb-label">墙外近点矿实测距（外墙 / 己门）</span>
                <span className="map-stat-kv-sub">
                  三金：
                  <span className="num nw">
                    {enc.outsideThirdGoldToWallExt ? `${formatMapTiles1(pickQ(enc.outsideThirdGoldToWallExt, seed))} 格` : '—'}
                  </span>{' '}
                  /{' '}
                  <span className="num nw">
                    {enc.outsideThirdGoldToOwnGate ? `${formatMapTiles1(pickQ(enc.outsideThirdGoldToOwnGate, seed))} 格` : '—'}
                  </span>
                </span>
                <span className="map-stat-kv-sub">
                  次石：
                  <span className="num nw">
                    {enc.outsideSecondaryStoneToWallExt ? `${formatMapTiles1(pickQ(enc.outsideSecondaryStoneToWallExt, seed))} 格` : '—'}
                  </span>{' '}
                  /{' '}
                  <span className="num nw">
                    {enc.outsideSecondaryStoneToOwnGate ? `${formatMapTiles1(pickQ(enc.outsideSecondaryStoneToOwnGate, seed))} 格` : '—'}
                  </span>
                </span>
              </div>
            </div>
          )}
        </article>
      )}
    </div>
  ) : null;

  const featureSlotNode = specificSlotNode ? (
    <div className="map-feature-slot" data-testid="map-specific-physical-slot">
      {specificSlotNode}
    </div>
  ) : null;

  return (
    <section className="map-wb-section map-base-stats-section" aria-labelledby="map-wb-base-stats-head" data-testid="map-base-stats-section">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-wb-base-stats-head" className="map-wb-section-title ds-row">
          <span className="ds-diamond" aria-hidden="true" />
          {sectionTitle}
        </h4>
        <span className="map-wb-pill map-wb-pill-neutral nw">
          {roleZh} · {tierLabels.tierCode[seed]} 档
        </span>
      </div>
      {specificSlotPosition === 'before' ? (
        <>
          {featureSlotNode}
          {topGridNode}
        </>
      ) : (
        <>
          {topGridNode}
          {featureSlotNode}
        </>
      )}
    </section>
  );
}
