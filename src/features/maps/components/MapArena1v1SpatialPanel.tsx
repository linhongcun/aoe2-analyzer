/** 竞技场 1v1 纯格数空间几何距离面板（Issue 1988 / Issue 1995）。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels, wallExtQuantilesToClearanceMetric } from '../../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapDualMetricReadout, type MapDualReadoutKind } from './MapDualMetricReadout';

export interface MapArena1v1SpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly onJumpToProvenance?: () => void;
}

interface SpatialItem {
  readonly id: string;
  readonly label: readonly string[];
  readonly kind: MapDualReadoutKind;
  readonly metric?: DistanceMetric;
  readonly note?: string;
  readonly unknownText?: string;
}

function LabelParts({ parts }: { readonly parts: readonly string[] }) {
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

function kindMeta(kind: MapDualReadoutKind): { readonly cls: string; readonly pillCls: string; readonly icon: 'footprints' | 'shield' | 'info'; readonly text: string } {
  if (kind === 'walkable') return { cls: 'is-walkable', pillCls: 'map-wb-pill-link', icon: 'footprints', text: '可通行路径' };
  if (kind === 'wall_clearance') return { cls: 'is-clearance', pillCls: 'map-wb-pill-neutral', icon: 'shield', text: '隔墙净距' };
  if (kind === 'straight_only') return { cls: 'is-clearance', pillCls: 'map-wb-pill-warn', icon: 'info', text: '直线下界' };
  return { cls: 'is-unknown', pillCls: 'map-wb-pill-neutral', icon: 'info', text: '未采样' };
}

export function MapArena1v1SpatialPanel({ model, seed, calibration, onJumpToProvenance }: MapArena1v1SpatialPanelProps) {
  const seedLabel = formatSeedLabel(seed);
  const tierLabels = getQuantileTierLabels(calibration.state);
  const d = model.distances;
  const wallThick = model.topology.wallThicknessTiles;
  const wallRadius = formatMapInt(model.topology.scriptWallRadiusTiles.value);
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);
  const enc = model.enclosureProfile;
  const nonFrontGoldMetric = enc
    ? wallExtQuantilesToClearanceMetric(enc.nonFrontMainGoldNearestWallExt, wallThick, enc.provenance)
    : undefined;

  const groups: readonly { readonly title: string; readonly items: readonly SpatialItem[] }[] = [
    {
      title: '城门与跨场步行路径',
      items: [
        { id: 'gate-to-enemy-wall', label: ['己门', '最近敌墙或城门'], kind: 'walkable', metric: d.ownGateToEnemyGateTiles },
        { id: 'gate-to-enemy-gate', label: ['己门', '敌方城门（门对门）'], kind: 'walkable', metric: d.ownGateToEnemyGateOnlyTiles },
        { id: 'tc-to-own-gate', label: ['己方 TC', '己方城门'], kind: 'walkable', metric: d.tcToOwnGateTiles, note: `脚本墙半径 ${wallRadius} 格` },
        { id: 'tc-to-enemy-wall', label: ['己方 TC', '最近敌墙或城门'], kind: 'walkable', metric: d.ownTcToEnemyWallTiles, note: '多局独立实测（非分段直加）' },
      ],
    },
    {
      title: '中场 5 圣物步行路径',
      items: [
        { id: 'gate-to-relic-near', label: ['己门', '近侧圣物'], kind: 'walkable', metric: d.ownGateToRelicNearestTiles, note: `脚本距出生点 ≥ ${relicMin} 格` },
        { id: 'gate-to-relic-med', label: ['己门', '中位圣物'], kind: 'walkable', metric: d.ownGateToRelicMedianTiles },
        { id: 'gate-to-relic-far', label: ['己门', '全图最远圣物'], kind: 'walkable', metric: d.ownGateToRelicFarthestTiles },
      ],
    },
    {
      title: '墙内对象与石墙净距',
      items: [
        { id: 'front-gold-to-wall', label: [`前向主金（${model.zones.inside.gold.clusters[0]?.tiles ?? 7} 块）`, '石墙内缘'], kind: 'wall_clearance', metric: d.mainGoldToWallTiles },
        {
          id: 'back-gold-to-wall',
          label: ['非前向主金（侧/背）', '石墙内缘'],
          kind: nonFrontGoldMetric ? 'wall_clearance' : 'unknown',
          metric: nonFrontGoldMetric,
          unknownText: '非前向主金多局分布待校准。',
        },
        { id: 'main-stone-to-wall', label: [`主石（${model.zones.inside.stone.clusters[0]?.tiles ?? 5} 块）`, '石墙内缘'], kind: 'wall_clearance', metric: d.mainStoneToWallTiles },
        { id: 'tc-to-front-wall', label: ['城镇中心（TC）', '前墙内缘'], kind: 'wall_clearance', metric: d.tcToFrontWallTiles },
        {
          id: 'back-forest-depth',
          label: ['背靠树林切树深度'],
          kind: 'unknown',
          metric: model.topology.backForestCutDepthTiles,
          unknownText: '外围可砍伐林带无唯一路径厚度，保持未采样边界。',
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
        <span className="map-wb-pill map-wb-pill-link nw">
          {seedLabel} <span className="num nw">{tierLabels.tierCode[seed]}</span> · 纯格数
        </span>
      </div>
      <p className="note map-spatial1v1-intro">
        步行路段默认展示 8 邻接加权可通行格数与直线下界绕行对照；墙内对象诚实标纯直线隔墙净距，不含移速秒数与射程判定。
      </p>
      <div className="map-spatial1v1-groups ds-stack-md">
        {groups.map((group) => (
          <section key={group.title} className="map-spatial1v1-group ds-stack-md" aria-label={group.title}>
            <h6 className="map-spatial1v1-group-title">
              {group.title}
              <span className="num nw">（{group.items.length} 项）</span>
            </h6>
            <ul className="map-spatial1v1-list ds-list-reset ds-stack-md">
              {group.items.map((item) => {
                const km = kindMeta(item.kind);
                return (
                  <li key={item.id} className={`map-spatial1v1-item map-dual-card ${km.cls}`} data-spatial-item={item.id}>
                    <div className="map-spatial1v1-item-head ds-row-wrap-between">
                      <LabelParts parts={item.label} />
                      <span className={`map-wb-pill ${km.pillCls} nw`}>
                        <Icon name={km.icon} className="ic map-wb-pill-ic" />
                        {km.text}
                      </span>
                    </div>
                    <MapDualMetricReadout
                      kind={item.kind}
                      metric={item.metric}
                      seed={seed}
                      calibrationState={calibration.state}
                      wallThicknessTiles={item.kind === 'wall_clearance' ? wallThick : 0}
                      unknownText={item.unknownText}
                    />
                    {item.note && <p className="note map-spatial1v1-note">{item.note}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {onJumpToProvenance && calibration.sampleMatchCount > 0 && (
        <button type="button" className="map-spatial-anchor-btn" data-testid="map-spatial-jump-provenance" onClick={onJumpToProvenance}>
          <span>
            查看本档 <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>极值{' '}
            <span className="num nw">min–max</span> 与官方录像溯源清单
          </span>
          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
        </button>
      )}
    </section>
  );
}
