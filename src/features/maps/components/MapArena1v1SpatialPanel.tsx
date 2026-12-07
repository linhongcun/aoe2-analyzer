/** 竞技场 1v1 纯格数空间几何距离面板（Issue 1988）。 */
import type { DistanceMeasurementBasis, DistanceMetric, DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatNumber, formatSeedLabel, getDistanceBasisMeta } from '../mapWorkbenchFormat';

export interface MapArena1v1SpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
}

type Basis = DistanceMeasurementBasis | 'mixed' | 'unknown';

interface SpatialItem {
  readonly id: string;
  readonly label: readonly string[];
  readonly metric?: DistanceMetric;
  readonly basis: Basis;
  readonly note?: string;
  readonly wallMetric?: boolean;
  readonly unknownText?: string;
}

function metricTriplet(metric: DistanceMetric, seed: DistanceTier, add = 0): { current: string; range: string } | null {
  if (metric.status !== 'known') return null;
  const f = (n: number) => formatNumber(n + add, n % 1 ? 1 : 0);
  return {
    current: `${f(metric.range[seed])} 格`,
    range: `${f(metric.range.min)} / ${f(metric.range.typical)} / ${f(metric.range.max)} 格`,
  };
}

function LabelParts({ parts }: { parts: readonly string[] }) {
  return (
    <span className="map-spatial1v1-label ds-inline-wrap">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="ds-inline-wrap">
          {index > 0 && <Icon name="arrow-right" className="ic map-wb-inline-ic" />}
          <span>{part}</span>
        </span>
      ))}
    </span>
  );
}

function ItemRow({ item, seed, wallThick }: { item: SpatialItem; seed: DistanceTier; wallThick: number }) {
  const badge = getDistanceBasisMeta(item.basis);
  const value = item.metric ? metricTriplet(item.metric, seed) : null;
  const across = item.metric && item.wallMetric ? metricTriplet(item.metric, seed, wallThick) : null;
  const unknown = item.metric?.status === 'unknown' || !item.metric;
  return (
    <li className="map-spatial1v1-item" data-spatial-item={item.id}>
      <div className="map-spatial1v1-item-head ds-row-wrap-between">
        <LabelParts parts={item.label} />
        {unknown ? (
          <span className="map-wb-pill map-wb-pill-warn nw">待校准</span>
        ) : (
          <span className="num nw map-spatial1v1-current">{value?.current ?? '待校准'}</span>
        )}
      </div>
      {!unknown && value && (
        <div className="map-spatial1v1-meta ds-row-wrap-between">
          <span className={`map-wb-pill map-wb-pill-${badge.tone === 'neutral' ? 'neutral' : badge.tone} nw`}>{badge.label}</span>
          <span className="num nw">{value.range}</span>
        </div>
      )}
      {across && (
        <p className="note map-spatial1v1-note">
          隔 <span className="num nw">{wallThick} 格</span>墙为 <span className="num nw">{across.range}</span>
        </p>
      )}
      {item.note && <p className="note map-spatial1v1-note">{item.note}</p>}
      {item.unknownText && <p className="note map-spatial1v1-note">{item.unknownText}</p>}
    </li>
  );
}

export function MapArena1v1SpatialPanel({ model, seed }: MapArena1v1SpatialPanelProps) {
  const seedLabel = formatSeedLabel(seed);
  const d = model.distances;
  const wallThick = model.topology.wallThicknessTiles;
  const wallRadius = formatNumber(model.topology.scriptWallRadiusTiles.value, 0);
  const relicMin = formatNumber(model.zones.center.relicMinDistanceFromPlayerTiles, 0);
  const groups: readonly { title: string; items: readonly SpatialItem[] }[] = [
    {
      title: '城门与跨场空间距离',
      items: [
        {
          id: 'gate-to-enemy-wall',
          label: ['己门', '最近敌墙或城门'],
          metric: d.ownGateToEnemyGateTiles,
          basis: 'straight_line_lower_bound',
          note: '2 局 4 方向',
        },
        {
          id: 'gate-to-enemy-gate',
          label: ['己门', '敌方城门（严格门对门）'],
          metric: d.ownGateToEnemyGateOnlyTiles,
          basis: 'straight_line_lower_bound',
          note: '2 局 4 方向',
        },
        {
          id: 'tc-to-own-gate',
          label: ['己方 TC', '己方城门'],
          metric: d.tcToOwnGateTiles,
          basis: 'scenario_estimate',
          note: `对应脚本墙半径 ${wallRadius} 格`,
        },
        { id: 'tc-to-enemy-wall', label: ['己方 TC', '最近敌墙或城门'], metric: d.ownTcToEnemyWallTiles, basis: 'mixed', note: '两段相加' },
      ],
    },
    {
      title: '中场 5 圣物空间距离',
      items: [
        {
          id: 'gate-to-relic-near',
          label: ['己门', '近侧圣物'],
          metric: d.ownGateToRelicNearestTiles,
          basis: 'scenario_estimate',
          note: `脚本距出生点 ≥ ${relicMin} 格`,
        },
        { id: 'gate-to-relic-med', label: ['己门', '中位圣物'], metric: d.ownGateToRelicMedianTiles, basis: 'scenario_estimate', note: '中场轴向中位区间' },
        {
          id: 'gate-to-relic-far',
          label: ['己门', '全图最远圣物'],
          metric: d.ownGateToRelicFarthestTiles,
          basis: 'straight_line_lower_bound',
          note: '2 局 4 方向',
        },
      ],
    },
    {
      title: '墙内对象与石墙净距',
      items: [
        {
          id: 'front-gold-to-wall',
          label: [`前向主金（${model.zones.inside.gold.clusters[0]?.tiles ?? 7} 块）`, '墙内缘 / 隔墙'],
          metric: d.mainGoldToWallTiles,
          basis: 'scenario_estimate',
          wallMetric: true,
        },
        {
          id: 'back-gold-to-wall',
          label: ['背向主金（单局参照样本）', '石墙'],
          basis: 'unknown',
          unknownText: model.backGoldReference
            ? `DE 188329 对局 ${model.backGoldReference.sample.matchId} ${model.backGoldReference.sample.playerLabelZh} 单局样本：距最近侧墙 ${model.backGoldReference.sample.nearestSideWallTiles.toFixed(2)} 格、距朝敌前门墙段 ${model.backGoldReference.sample.enemyFacingGateWallTiles.toFixed(2)} 格（隔 ${model.backGoldReference.wallThicknessTiles} 格墙为 ${model.backGoldReference.sample.nearestSideWallAcrossTiles.toFixed(2)} / ${model.backGoldReference.sample.enemyFacingGateWallAcrossTiles.toFixed(2)} 格）。`
            : '多局分布待校准。',
        },
        {
          id: 'main-stone-to-wall',
          label: [`主石（${model.zones.inside.stone.clusters[0]?.tiles ?? 5} 块）`, '墙内缘 / 隔墙'],
          metric: d.mainStoneToWallTiles,
          basis: 'scenario_estimate',
          wallMetric: true,
        },
        { id: 'tc-to-front-wall', label: ['城镇中心（TC）', '前墙内缘 / 隔墙'], metric: d.tcToFrontWallTiles, basis: 'scenario_estimate', wallMetric: true },
        {
          id: 'back-forest-depth',
          label: ['背靠树林厚度'],
          metric: model.topology.backForestCutDepthTiles,
          basis: 'unknown',
          unknownText: '外围可砍伐林带，实际厚度随随机种子挤压变化，尚未采样。',
        },
      ],
    },
  ];

  return (
    <section className="map-wb-card map-spatial1v1-card ds-card ds-stack-md" aria-labelledby="map-spatial1v1-head" data-testid="map-arena-1v1-spatial-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-spatial1v1-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="move-horizontal" className="ic map-wb-head-ic" />
          1v1 空间几何距离面板
        </h5>
        <span className="map-wb-pill map-wb-pill-link nw">{seedLabel}档 · 纯格数</span>
      </div>
      <p className="note map-spatial1v1-intro">
        100% 同源读取竞技场 1v1 物理模型（单位：格），不含兵种移速、行军秒数与射程判定；随顶部随机生成档位同步刷新主值。
      </p>
      <div className="map-spatial1v1-groups ds-stack-md">
        {groups.map((group) => (
          <section key={group.title} className="map-spatial1v1-group ds-stack-md" aria-label={group.title}>
            <h6 className="map-spatial1v1-group-title">
              {group.title}
              <span className="num nw">（{group.items.length} 项）</span>
            </h6>
            <ul className="map-spatial1v1-list ds-list-reset ds-stack-md">
              {group.items.map((item) => (
                <ItemRow key={item.id} item={item} seed={seed} wallThick={wallThick} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
