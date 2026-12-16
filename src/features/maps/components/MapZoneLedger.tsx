/**
 * 板块二：三分区资源账本与开局规则（Issue 1867 / Issue 1995 / Issue 1996 / Issue 1997）。
 * 100% 动态消费 summarizeZoneResources 与实测 Profile 输出，零硬编码全图矿数。
 */
import type { ReactNode } from 'react';
import { resolveMapCalibrationSummary, type MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveDualDistance } from '../../../domain/mapMetricFormat';
import type { MapPhysicalModel, MapZoneResourceSummary } from '../../../domain/mapModel';
import { Icon } from '../../../shared/ui/Icon';
import { formatNumber, resolveQuantileBand } from '../mapWorkbenchFormat';

export interface MapZoneLedgerProps {
  readonly model: MapPhysicalModel;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly calibration?: MapCalibrationSummary;
  readonly herdChoice?: ReactNode;
}

const FOOD_LABELS: Readonly<Record<'sheep' | 'boar' | 'berries' | 'deer', { readonly name: string; readonly unit: string }>> = {
  sheep: { name: '羊', unit: '只' },
  boar: { name: '猪', unit: '头' },
  berries: { name: '浆果', unit: '丛' },
  deer: { name: '鹿', unit: '头' },
};

function formatRangeInt(min: number, max: number): string {
  const a = Math.round(min);
  const b = Math.round(max);
  return a === b ? formatNumber(a, 0) : `${formatNumber(a, 0)}–${formatNumber(b, 0)}`;
}

export function MapZoneLedger({ model, zoneSummary, calibration, herdChoice }: MapZoneLedgerProps) {
  const { inside, outsideNear, center } = zoneSummary;
  const isOpen = model.topology.enclosedKind === 'open';
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const isTeamSize = model.matchSize !== '1v1';
  const effectiveCalibration = calibration ?? resolveMapCalibrationSummary(model);
  const tierLabels = getQuantileTierLabels(effectiveCalibration.state);
  const cp = isForestChoke ? model.chokepointProfile : undefined;
  const extraBoarBand = cp ? resolveQuantileBand(cp.extraBoarCount, 'typical', effectiveCalibration.state) : null;
  const wolfBand = cp ? resolveQuantileBand(cp.corridorWolfCount, 'typical', effectiveCalibration.state) : null;
  const fishBand = cp?.shoreFishPerPond ? resolveQuantileBand(cp.shoreFishPerPond, 'typical', effectiveCalibration.state) : null;
  const goldTilesExpr = inside.gold.clusters.map((c) => c.tiles).join(' + ');
  const outerGoldTilesExpr = outsideNear.gold.clusters.map((c) => c.tiles).join(' + ');
  const livestockUnitZh = zoneSummary.herdPreset?.unitZh ?? '羊';
  const foodBreakdown = inside.naturalFoodItems.map((item) => {
    const labelName = item.kind === 'sheep' ? livestockUnitZh : FOOD_LABELS[item.kind].name;
    const countText = item.count.min === item.count.max ? `${item.count.typical}` : `${item.count.min}–${item.count.max}`;
    return `${countText} ${labelName}`;
  });
  const outerRadius = outsideNear.gold.clusters[0]?.requestedRadiusFromPlayer;
  const secGoldDual = resolveDualDistance(model.distances.secondaryGoldFromTcTiles);
  const relocGoldDual = resolveDualDistance(model.distances.mainGoldToSecondaryGoldTiles);
  const openness = model.opennessProfile;
  const huntSplit = openness?.huntBranchSplit;

  const berriesPerPlayer = inside.naturalFoodItems.find((item) => item.kind === 'berries')?.count.typical ?? 6;
  const playerGoldQuotaTotal = model.playerCount * (inside.gold.totalTiles + outsideNear.gold.totalTiles);
  const playerStoneQuotaTotal = model.playerCount * (inside.stone.totalTiles + outsideNear.stone.totalTiles);
  const neutralPerResTiles =
    center.neutralMinesClustersPerResource !== undefined && center.neutralMinesTilesPerCluster !== undefined
      ? center.neutralMinesClustersPerResource * center.neutralMinesTilesPerCluster
      : 0;
  const totalGoldTiles = playerGoldQuotaTotal + neutralPerResTiles;
  const totalStoneTiles = playerStoneQuotaTotal + neutralPerResTiles;
  const totalBerryBushes = model.playerCount * berriesPerPlayer;

  return (
    <section id="sec-resources" className="map-wb-section map-wb-anchor-block" aria-labelledby="map-wb-zones-head" data-testid="map-zone-ledger">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-wb-zones-head" className="map-wb-section-title ds-row" tabIndex={-1}>
          <span className="ds-diamond" aria-hidden="true" />
          {isOpen ? '三分区开放资源账本与开局规则' : isForestChoke ? '黑森林三分区资源账本与开局规则' : '三分区资源账本与开局规则'}
        </h4>
        {isForestChoke ? (
          <span className="map-wb-pill map-wb-pill-link nw" data-testid="map-bf-water-pill">
            <Icon name="info" className="ic map-wb-pill-ic" />
            内陆概率小池塘（岸鱼）· 非海战水域
          </span>
        ) : !model.topology.hasWater ? (
          <span className="map-wb-pill map-wb-pill-neutral nw">
            <Icon name="info" className="ic map-wb-pill-ic" />
            无水体 · 海战与渔船不适用
          </span>
        ) : null}
      </div>

      {herdChoice}

      <div className="map-zone-grid ds-grid-2">
        <div className="map-wb-card map-zone-card ds-card ds-stack-md">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
              {isOpen
                ? '主基地周边资源（开放暴露）'
                : isForestChoke
                  ? isTeamSize
                    ? '单家主空地安全区'
                    : '己方主空地安全区'
                  : isTeamSize
                    ? '单家墙内安全区'
                    : '墙内安全区'}
            </h5>
            <span className={`map-wb-pill ${isOpen ? 'map-wb-pill-warn' : 'map-wb-pill-good'} nw`}>
              {isOpen ? '无围墙保护' : isForestChoke ? '树海林道分隔' : '受墙林封闭'}
            </span>
          </div>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>{isOpen ? '主金' : '主金 + 次金'}</dt>
              <dd>
                <span className="num nw">{goldTilesExpr} 块</span>（名义 <span className="num nw">{formatNumber(inside.gold.nominalAmount, 0)} 金</span>）
              </dd>
            </div>
            <div>
              <dt>主石</dt>
              <dd>
                <span className="num nw">{inside.stone.totalTiles} 块</span>（名义{' '}
                <span className="num nw">{formatNumber(inside.stone.nominalAmount, 0)} 石</span>）
              </dd>
            </div>
            {zoneSummary.herdPreset && (
              <div>
                <dt>起始牲畜</dt>
                <dd>
                  <span className="num nw">
                    {zoneSummary.herdPreset.count} {zoneSummary.herdPreset.unitZh} × {zoneSummary.herdPreset.unitFood} ={' '}
                    {formatNumber(zoneSummary.herdPreset.grossFood, 0)} 食物
                  </span>
                </dd>
              </div>
            )}
            <div>
              <dt>自然食物毛量</dt>
              <dd>
                <span className="num nw">{formatRangeInt(inside.grossFood.min, inside.grossFood.max)} 食物</span>
              </dd>
            </div>
            <div>
              <dt>食物明细</dt>
              <dd>
                {foodBreakdown.map((part, idx) => (
                  <span key={part}>
                    {idx > 0 ? ' · ' : ''}
                    <span className="num nw">{part}</span>
                  </span>
                ))}
                （未扣腐败）
              </dd>
            </div>
            <div>
              <dt>参考可采净食物</dt>
              <dd>
                <span className="num nw">{formatRangeInt(inside.estimatedGatherableFood.min, inside.estimatedGatherableFood.max)} 食物</span>
              </dd>
            </div>
            {isOpen && (
              <div className="map-zone-dl-block map-zone-open-callout" data-testid="map-open-deer-chicken-note">
                <dt>鹿群 vs 不可推野鸡（实测互斥分流）</dt>
                <dd className="map-zone-dl-note">
                  Arabia.rms 生态分支：鹿群（近群 <span className="num nw">20–28</span> / 远群 <span className="num nw">36–40 格</span>，各{' '}
                  <span className="num nw">2–4 只</span>）与不可推野鸡（近群 <span className="num nw">18</span> / 远群 <span className="num nw">36–40 格</span>
                  ，各 <span className="num nw">6–8 只</span>）脚本按 <span className="num nw">50%</span> 互斥，不会同时作为默认保底存量。
                  {huntSplit && (
                    <>
                      {' '}
                      本档实测分流：鹿群 <strong className="num nw">{formatMapPercent(huntSplit.deerRatio.ratio)}</strong>（
                      <span className="num nw">
                        {huntSplit.deerRatio.count}/{huntSplit.deerRatio.total}
                      </span>
                      ） · 野鸡 <strong className="num nw">{formatMapPercent(huntSplit.chickenRatio.ratio)}</strong>（
                      <span className="num nw">
                        {huntSplit.chickenRatio.count}/{huntSplit.chickenRatio.total}
                      </span>
                      ）。
                    </>
                  )}
                </dd>
              </div>
            )}
            <div className="map-zone-dl-block">
              <dt>腐损假设</dt>
              <dd className="map-zone-dl-note">
                {livestockUnitZh}按 <span className="num nw">{Math.round(zoneSummary.decayRates.sheep * 100)}%</span>、猪和鹿按{' '}
                <span className="num nw">{Math.round(zoneSummary.decayRates.boar * 100)}%</span>、浆果不腐损。这是模型假设，不是实测净采量。
              </dd>
            </div>
            <div className="map-zone-dl-block">
              <dt>木材</dt>
              <dd className="map-zone-dl-note">
                {isOpen ? (
                  openness ? (
                    <>
                      基地散树 + 零散林团（非封闭背林）；第 1 / 2 近有效林缘中位{' '}
                      <span className="num nw">
                        {formatMapTiles1(openness.firstWoodlineTiles.p50)} / {formatMapTiles1(openness.secondWoodlineTiles.p50)} 格
                      </span>
                      ，背向有效林带出现率 <span className="num nw">{formatMapPercent(openness.backWoodlinePresenceRatio.ratio)}</span>。
                    </>
                  ) : (
                    '基地散树 + 零散林团（非封闭背林）；可采总量待采样'
                  )
                ) : isForestChoke ? (
                  '主空地内圈散树 + 外围厚树海林带（支持重型投石车开林）；有效林缘距见上方实测'
                ) : model.enclosureProfile ? (
                  <>
                    墙内有效林带 <span className="num nw">{formatMapTiles1(model.enclosureProfile.insideWoodlineCount.p50)} 片</span> · 总树格{' '}
                    <span className="num nw">{formatMapInt(model.enclosureProfile.insideTreeTiles.p50)} 格</span>（
                    <span className="num nw">
                      P10–P90 {formatMapInt(model.enclosureProfile.insideTreeTiles.p10)}–{formatMapInt(model.enclosureProfile.insideTreeTiles.p90)} 格
                    </span>
                    ）；{inside.wood.hasBackForest ? '外围背靠封闭树林可砍伐' : '内圈散树'}
                  </>
                ) : (
                  <>
                    {inside.wood.hasStragglerTrees ? '内圈散树' : ''}
                    {inside.wood.hasStragglerTrees && inside.wood.hasBackForest ? ' + ' : ''}
                    {inside.wood.hasBackForest ? '背靠封闭树林（外围可砍伐林带）' : ''}
                    ；总量待采样
                  </>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div className="map-wb-card map-zone-card ds-card ds-stack-md">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">{isOpen ? '次级与外围矿区' : isForestChoke ? '林间通道与外围资源' : '墙外近点矿区'}</h5>
            <span className="map-wb-pill map-wb-pill-link nw">{isOpen ? '副金与外围矿簇' : isForestChoke ? '多猪 · 狼群 · 外围矿' : '墙外近点矿区'}</span>
          </div>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>{isOpen ? '副金 + 三金' : isForestChoke ? '外围三金' : '墙外三金'}</dt>
              <dd>
                <span className="num nw">{isOpen ? outerGoldTilesExpr : outsideNear.gold.totalTiles} 块</span>（名义{' '}
                <span className="num nw">{formatNumber(outsideNear.gold.nominalAmount, 0)} 金</span>）
              </dd>
            </div>
            <div>
              <dt>{isOpen ? '副石' : isForestChoke ? '外围次石' : '墙外次石'}</dt>
              <dd>
                <span className="num nw">{outsideNear.stone.totalTiles} 块</span>（名义{' '}
                <span className="num nw">{formatNumber(outsideNear.stone.nominalAmount, 0)} 石</span>）
              </dd>
            </div>
            {isForestChoke && extraBoarBand && (
              <div>
                <dt>外圈额外野猪</dt>
                <dd>
                  中位 <span className="num nw">{formatMapTiles1(extraBoarBand.value)} 头</span>（{tierLabels.spanPrefix}{' '}
                  <span className="num nw">
                    {formatMapTiles1(extraBoarBand.lo)}–{formatMapTiles1(extraBoarBand.hi)} 头
                  </span>
                  ）
                </dd>
              </div>
            )}
            {isForestChoke && wolfBand && (
              <div>
                <dt>主通道 6 格带狼群</dt>
                <dd>
                  中位 <span className="num nw">{formatMapTiles1(wolfBand.value)} 只</span>（{tierLabels.spanPrefix}{' '}
                  <span className="num nw">
                    {formatMapTiles1(wolfBand.lo)}–{formatMapTiles1(wolfBand.hi)} 只
                  </span>
                  ）
                </dd>
              </div>
            )}
            {isOpen ? (
              <>
                <div>
                  <dt>脚本最小生成距</dt>
                  <dd>
                    副金/副石 <span className="num nw">≥ 22 格</span> · 三金 <span className="num nw">≥ 28 格</span>
                  </dd>
                </div>
                {secGoldDual.known && secGoldDual.primaryRange && (
                  <div>
                    <dt>TC 至较近备用金</dt>
                    <dd>
                      <span className="num nw">
                        {formatMapTiles1(secGoldDual.primaryRange.min)} / {formatMapTiles1(secGoldDual.primaryRange.typical)} /{' '}
                        {formatMapTiles1(secGoldDual.primaryRange.max)} 格
                      </span>
                      {secGoldDual.mode === 'walkable' && secGoldDual.straightRange && (
                        <span className="map-stat-muted">
                          {' '}
                          （直线 <span className="num nw">{formatMapTiles1(secGoldDual.straightRange.typical)}</span>）
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {relocGoldDual.known && relocGoldDual.primaryRange && (
                  <div>
                    <dt className="map-open-inline-label ds-inline-wrap">
                      <span>主金</span>
                      <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                      <span>备用金间距</span>
                    </dt>
                    <dd>
                      <span className="num nw">
                        {formatMapTiles1(relocGoldDual.primaryRange.min)} / {formatMapTiles1(relocGoldDual.primaryRange.typical)} /{' '}
                        {formatMapTiles1(relocGoldDual.primaryRange.max)} 格
                      </span>
                      {relocGoldDual.mode === 'walkable' && relocGoldDual.straightRange && (
                        <span className="map-stat-muted">
                          {' '}
                          （直线 <span className="num nw">{formatMapTiles1(relocGoldDual.straightRange.typical)}</span>）
                        </span>
                      )}
                    </dd>
                  </div>
                )}
              </>
            ) : (
              outerRadius && (
                <div>
                  <dt>距 TC 请求半径</dt>
                  <dd>
                    约{' '}
                    <span className="num nw">
                      {formatNumber(outerRadius.min, 0)}–{formatNumber(outerRadius.max, 0)} 格
                    </span>
                  </dd>
                </div>
              )
            )}
            {isTeamSize && (
              <div>
                <dt>全图按人数请求</dt>
                <dd>
                  <span className="num nw">
                    {model.playerCount} × {outsideNear.gold.totalTiles} 金
                  </span>{' '}
                  /{' '}
                  <span className="num nw">
                    {model.playerCount} × {outsideNear.stone.totalTiles} 石
                  </span>
                  （Gaia 公共归属）
                </dd>
              </div>
            )}
            <div className="map-zone-dl-block">
              <dt>空间约束说明</dt>
              <dd className="map-zone-dl-note">{outsideNear.gold.boundaryNote}</dd>
            </div>
          </dl>
        </div>

        <div className="map-wb-card map-zone-card ds-card ds-stack-md">
          <div className="map-wb-card-head ds-row-wrap-between">
            <h5 className="map-wb-card-title ds-row-sm ds-title-sm">{isForestChoke ? '中场圣物与内陆小池塘' : '中场公共与圣物区'}</h5>
            <span className="map-wb-pill map-wb-pill-warn nw">
              {isOpen && center.neutralMinesMinDistanceFromPlayerTiles !== undefined ? (
                <>
                  中立矿 ≥ <span className="num nw">{center.neutralMinesMinDistanceFromPlayerTiles} 格</span>
                </>
              ) : isForestChoke ? (
                <>
                  圣物距 TC ≥ <span className="num nw">{center.relicMinDistanceFromPlayerTiles} 格</span>
                </>
              ) : (
                <>
                  距 TC ≥<span className="num nw">{center.relicMinDistanceFromPlayerTiles} 格</span>
                </>
              )}
            </span>
          </div>
          <dl className="map-zone-dl ds-stack-md">
            <div>
              <dt>中场圣物</dt>
              <dd>
                全图 <span className="num nw">{center.relicCount} 件</span>
              </dd>
            </div>
            {isForestChoke && cp && (
              <>
                <div>
                  <dt>主空地内陆小池塘</dt>
                  <dd>
                    <span className="num nw">{formatMapPercent(cp.homePondPresenceRatio.ratio)}</span>（
                    <span className="num nw">
                      {cp.homePondPresenceRatio.count}/{cp.homePondPresenceRatio.total}
                    </span>{' '}
                    出生位）
                  </dd>
                </div>
                <div>
                  <dt>单塘岸鱼</dt>
                  <dd>
                    {fishBand ? (
                      <>
                        中位 <span className="num nw">{formatMapTiles1(fishBand.value)} 条</span>（{tierLabels.spanPrefix}{' '}
                        <span className="num nw">
                          {formatMapTiles1(fishBand.lo)}–{formatMapTiles1(fishBand.hi)} 条
                        </span>
                        ）
                      </>
                    ) : (
                      '当前样本未检出主空地鱼塘'
                    )}
                  </dd>
                </div>
              </>
            )}
            {isOpen && (
              <div data-testid="map-open-total-mines">
                <dt>全图按规模资源请求（{model.matchSize}）</dt>
                <dd>
                  <span className="num nw">
                    {formatMapInt(totalGoldTiles)} 金 · {formatMapInt(totalStoneTiles)} 石 · {formatMapInt(totalBerryBushes)} 浆果
                  </span>
                </dd>
              </div>
            )}
            {isTeamSize && center.relicTempMinSpacingTiles !== undefined && (
              <div>
                <dt>同批临时间距</dt>
                <dd>
                  <span className="num nw">{formatNumber(center.relicTempMinSpacingTiles, 2)} 格</span>
                </dd>
              </div>
            )}
            {isTeamSize && center.relicMinEdgeDistanceTiles !== undefined && (
              <div>
                <dt>圣物最小距图边</dt>
                <dd>
                  <span className="num nw">{formatNumber(center.relicMinEdgeDistanceTiles, 2)} 格</span>
                </dd>
              </div>
            )}
            {isTeamSize && center.neutralMinesClustersPerResource !== undefined && center.neutralMinesTilesPerCluster !== undefined && (
              <div>
                <dt>中场额外公共矿</dt>
                <dd>
                  <span className="num nw">
                    {center.neutralMinesClustersPerResource} × {center.neutralMinesTilesPerCluster}
                  </span>{' '}
                  金/石
                  {center.neutralMinesMinDistanceFromPlayerTiles !== undefined ? (
                    <>
                      （距玩家 <span className="num nw">≥ {center.neutralMinesMinDistanceFromPlayerTiles} 格</span>）
                    </>
                  ) : null}
                </dd>
              </div>
            )}
            <div className="map-zone-dl-block">
              <dt>空间分布</dt>
              <dd className="map-zone-dl-note">{center.relicPlacementNote}</dd>
            </div>
            <div className="map-zone-dl-block">
              <dt>{isOpen ? '中立矿簇' : '中立矿与通道'}</dt>
              <dd className="map-zone-dl-note">{center.neutralMinesNote}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="map-zone-summary-bar ds-subcard">
        <p>
          {isForestChoke ? (
            <>
              <strong>标准 {model.matchSize} 单家开局实体：</strong>
              <span className="num nw">{model.startingAssets.townCenterCount} 座</span>城镇中心 ·{' '}
              <span className="num nw">{model.startingAssets.baseVillagerCount} 名</span>村民 ·{' '}
              <span className="num nw">{model.startingAssets.scoutCount} 名</span>
              初始斥候 · 无预建石墙与城门（树海分隔、需自行封堵林间隘口）（不含单文明开局特例）。
            </>
          ) : (
            <>
              <strong>{isTeamSize ? `标准 ${model.matchSize} 单家开局实体：` : '标准 1v1 开局实体：'}</strong>
              <span className="num nw">{model.startingAssets.townCenterCount} 座</span>城镇中心 ·{' '}
              <span className="num nw">{model.startingAssets.baseVillagerCount} 名</span>村民 ·{' '}
              <span className="num nw">{model.startingAssets.scoutCount} 名</span>
              初始斥候 · {isOpen ? '无预置石墙与城门（开放地形）' : '朝向中场预建石墙与城门'}（不含单文明开局特例，文明差异见沙盘）。
            </>
          )}
        </p>
      </div>
    </section>
  );
}
