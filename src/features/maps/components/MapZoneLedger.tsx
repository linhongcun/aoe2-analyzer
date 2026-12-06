/**
 * 板块二：三分区资源账本与开局规则（issue 1867）。
 * 100% 动态消费 issue 1866 summarizeZoneResources 与 resolveMapStartingAssets 输出，零硬编码。
 */
import { civByEn } from '../../../data';
import type { MapPhysicalModel, MapStartingAssetSummary, MapZoneResourceSummary } from '../../../domain/mapModel';
import { Icon } from '../../../shared/ui/Icon';
import { formatNumber, type CivSpecialNotice } from '../mapWorkbenchViewModel';

export interface MapZoneLedgerProps {
  readonly model: MapPhysicalModel;
  readonly zoneSummary: MapZoneResourceSummary;
  readonly startingAssetsSelf: MapStartingAssetSummary;
  readonly startingAssetsOpp: MapStartingAssetSummary;
  readonly civNotices: readonly CivSpecialNotice[];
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

export function MapZoneLedger({ model, zoneSummary, startingAssetsSelf, startingAssetsOpp, civNotices }: MapZoneLedgerProps) {
  const { inside, outsideNear, center } = zoneSummary;
  const isTeamSize = model.matchSize !== '1v1';
  const selfZh = civByEn(startingAssetsSelf.civ)?.zh ?? startingAssetsSelf.civ;
  const oppZh = civByEn(startingAssetsOpp.civ)?.zh ?? startingAssetsOpp.civ;
  const goldTilesExpr = inside.gold.clusters.map((c) => c.tiles).join(' + ');
  const livestockUnitZh = zoneSummary.herdPreset?.unitZh ?? '羊';
  const foodBreakdown = inside.naturalFoodItems.map((item) => {
    const labelName = item.kind === 'sheep' ? livestockUnitZh : FOOD_LABELS[item.kind].name;
    const countText = item.count.min === item.count.max ? `${item.count.typical}` : `${item.count.min}–${item.count.max}`;
    return `${countText} ${labelName}`;
  });
  const hasCivFoodDiff = inside.civAdjustedNetFood !== null && Math.abs(inside.civAdjustedNetFood.typical - inside.estimatedGatherableFood.typical) > 1;
  const outerRadius = outsideNear.gold.clusters[0]?.requestedRadiusFromPlayer;

  return (
    <section className="map-wb-section" aria-labelledby="map-wb-zones-head" data-testid="map-zone-ledger">
      <div className="map-wb-section-head">
        <h4 id="map-wb-zones-head" className="map-wb-section-title">
          <span className="ds-diamond" aria-hidden="true" />
          三分区资源账本与开局规则
        </h4>
        {!model.topology.hasWater && (
          <span className="map-wb-pill map-wb-pill-neutral nw">
            <Icon name="info" className="ic map-wb-pill-ic" />
            无水体 · 海战与渔船不适用
          </span>
        )}
      </div>

      <div className="map-zone-grid">
        <div className="map-wb-card map-zone-card">
          <div className="map-wb-card-head">
            <h5 className="map-wb-card-title">{isTeamSize ? '单家墙内安全区' : '墙内安全区'}</h5>
            <span className="map-wb-pill map-wb-pill-good nw">受墙林封闭</span>
          </div>
          <dl className="map-zone-dl">
            <div>
              <dt>主金 + 次金</dt>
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
                {hasCivFoodDiff && inside.civAdjustedNetFood && (
                  <span className="map-zone-civ-food">
                    {' '}
                    · {selfZh}修正 <span className="num nw">{formatRangeInt(inside.civAdjustedNetFood.min, inside.civAdjustedNetFood.max)} 食物</span>
                  </span>
                )}
              </dd>
            </div>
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
                {inside.wood.hasStragglerTrees ? '内圈散树' : ''}
                {inside.wood.hasStragglerTrees && inside.wood.hasBackForest ? ' + ' : ''}
                {inside.wood.hasBackForest ? '背靠大树林（帝王可切树）' : ''}
                ；总量待采样
              </dd>
            </div>
          </dl>
        </div>

        <div className="map-wb-card map-zone-card">
          <div className="map-wb-card-head">
            <h5 className="map-wb-card-title">墙外近点扩张区</h5>
            <span className="map-wb-pill map-wb-pill-link nw">内矿枯竭首跳</span>
          </div>
          <dl className="map-zone-dl">
            <div>
              <dt>墙外三金</dt>
              <dd>
                <span className="num nw">{outsideNear.gold.totalTiles} 块</span>（名义{' '}
                <span className="num nw">{formatNumber(outsideNear.gold.nominalAmount, 0)} 金</span>）
              </dd>
            </div>
            <div>
              <dt>墙外次石</dt>
              <dd>
                <span className="num nw">{outsideNear.stone.totalTiles} 块</span>（名义{' '}
                <span className="num nw">{formatNumber(outsideNear.stone.nominalAmount, 0)} 石</span>）
              </dd>
            </div>
            {outerRadius && (
              <div>
                <dt>距 TC 请求半径</dt>
                <dd>
                  约{' '}
                  <span className="num nw">
                    {formatNumber(outerRadius.min, 0)}–{formatNumber(outerRadius.max, 0)} 格
                  </span>
                </dd>
              </div>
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
              <dt>防御前提</dt>
              <dd className="map-zone-dl-note">{outsideNear.gold.boundaryNote}</dd>
            </div>
          </dl>
        </div>

        <div className="map-wb-card map-zone-card">
          <div className="map-wb-card-head">
            <h5 className="map-wb-card-title">中场公共争夺区</h5>
            <span className="map-wb-pill map-wb-pill-warn nw">
              距 TC ≥<span className="num nw">{center.relicMinDistanceFromPlayerTiles} 格</span>
            </span>
          </div>
          <dl className="map-zone-dl">
            <div>
              <dt>中场圣物</dt>
              <dd>
                全图 <span className="num nw">{center.relicCount} 件</span>
              </dd>
            </div>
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
              <dt>中立矿与通道</dt>
              <dd className="map-zone-dl-note">{center.neutralMinesNote}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="map-zone-summary-bar">
        <p>
          <strong>{isTeamSize ? `标准 ${model.matchSize} 单家开局实体：` : '标准 1v1 开局实体：'}</strong>
          <span className="num nw">{model.startingAssets.townCenterCount} 座</span>城镇中心 ·{' '}
          <span className="num nw">{model.startingAssets.baseVillagerCount} 名</span>村民 · <span className="num nw">{model.startingAssets.scoutCount} 名</span>
          初始斥候 · 朝向中场预建石墙与城门。
        </p>
        <p>
          <strong>当前双方文明特例：</strong>
          {civNotices.length > 0
            ? civNotices.map((n) => n.text).join(' ')
            : `当前双方（${selfZh} vs ${oppZh}）均为标准 ${model.startingAssets.baseVillagerCount} 农开局且可补建石墙（若任一方选择哥特/库曼，系统将自动提示开局自带石墙但不可补建）。`}
        </p>
      </div>
    </section>
  );
}
