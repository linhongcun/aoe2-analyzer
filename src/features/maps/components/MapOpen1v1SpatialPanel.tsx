/** 开放图 1v1 右卡：1v1 开放空间路径（可通行主值，Issue 1996）。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';

export interface MapOpen1v1SpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly onJumpToProvenance?: () => void;
}

interface OpenSpatialItem {
  readonly id: string;
  readonly label: readonly string[];
  readonly metric?: DistanceMetric;
  readonly note?: string;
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

export function MapOpen1v1SpatialPanel({ model, seed, calibration, onJumpToProvenance }: MapOpen1v1SpatialPanelProps) {
  const seedLabel = formatSeedLabel(seed);
  const tierLabels = getQuantileTierLabels(calibration.state);
  const d = model.distances;
  const relicCount = model.zones.center.relicCount;
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);

  const groups: readonly { readonly title: string; readonly items: readonly OpenSpatialItem[] }[] = [
    {
      title: '双 TC 与转矿可通行路径',
      items: [
        {
          id: 'open-tc-to-enemy-tc',
          label: ['己方 TC 边缘', '敌方 TC 边缘'],
          metric: d.ownTcToEnemyTcTiles,
          note: '绕过散树、零散林团与崖壁的实际可通行路径',
        },
        {
          id: 'open-gold-relocate',
          label: ['主金', '较近备用金转场'],
          metric: d.mainGoldToSecondaryGoldTiles,
          note: '主金被压或耗尽后转采最近备用金的空间路径',
        },
      ],
    },
    {
      title: `中场 ${formatMapInt(relicCount)} 圣物可通行路径`,
      items: [
        {
          id: 'open-relic-nearest',
          label: ['己方 TC 边缘', '近侧圣物'],
          metric: d.ownGateToRelicNearestTiles,
          note: `脚本距出生点 ≥ ${relicMin} 格`,
        },
        {
          id: 'open-relic-median',
          label: ['己方 TC 边缘', '中位圣物'],
          metric: d.ownGateToRelicMedianTiles,
        },
        {
          id: 'open-relic-farthest',
          label: ['己方 TC 边缘', '最远圣物'],
          metric: d.ownGateToRelicFarthestTiles,
        },
      ],
    },
  ];

  return (
    <section
      className="map-wb-card map-spatial1v1-card ds-card ds-stack-md"
      aria-labelledby="map-open-spatial1v1-head"
      data-testid="map-open-1v1-spatial-panel"
    >
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id="map-open-spatial1v1-head" className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="move-horizontal" className="ic map-wb-head-ic" />
          1v1 开放空间路径（可通行主值）
        </h5>
        <span className="map-wb-pill map-wb-pill-link nw">
          {seedLabel} <span className="num nw">{tierLabels.tierCode[seed]}</span> · 纯格数
        </span>
      </div>
      <p className="note map-spatial1v1-intro">
        开局零预置围墙，默认展示 8 邻接加权（禁斜穿）实际可通行步行格数，并同卡对照 TC 边缘直线下界与绕行增量，不含移速秒数与策略判定。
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
                <li key={item.id} className="map-spatial1v1-item map-dual-card is-walkable" data-spatial-item={item.id}>
                  <div className="map-spatial1v1-item-head ds-row-wrap-between">
                    <LabelParts parts={item.label} />
                    <span className="map-wb-pill map-wb-pill-link nw">
                      <Icon name="footprints" className="ic map-wb-pill-ic" />
                      可通行路径
                    </span>
                  </div>
                  <MapDualMetricReadout
                    kind="walkable"
                    metric={item.metric}
                    seed={seed}
                    calibrationState={calibration.state}
                  />
                  {item.note && <p className="note map-spatial1v1-note">{item.note}</p>}
                </li>
              ))}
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
