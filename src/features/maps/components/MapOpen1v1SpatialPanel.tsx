/** 开放图 1v1 右卡：1v1 开放空间路径（可通行主值）。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapSpatial1v1PanelShell, type Spatial1v1Item } from './MapWorkbenchPrimitives';

export interface MapOpen1v1SpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapOpen1v1SpatialPanel({ model, seed, calibration }: MapOpen1v1SpatialPanelProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const d = model.distances;
  const relicCount = model.zones.center.relicCount;
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);

  const groups: readonly { readonly title: string; readonly items: readonly Spatial1v1Item[] }[] = [
    {
      title: '双 TC 与转矿可通行路径',
      items: [
        { id: 'open-tc-to-enemy-tc', label: ['己方 TC 边缘', '敌方 TC 边缘'], metric: d.ownTcToEnemyTcTiles, note: '绕过散树、零散林团与崖壁的实际可通行路径' },
        { id: 'open-gold-relocate', label: ['主金', '较近备用金转场'], metric: d.mainGoldToSecondaryGoldTiles, note: '主金被压或耗尽后转采最近备用金的空间路径' },
      ],
    },
    {
      title: `中场 ${formatMapInt(relicCount)} 圣物可通行路径`,
      items: [
        { id: 'open-relic-nearest', label: ['己方 TC 边缘', '近侧圣物'], metric: d.ownGateToRelicNearestTiles, note: `脚本距出生点 ≥ ${relicMin} 格` },
        { id: 'open-relic-median', label: ['己方 TC 边缘', '中位圣物'], metric: d.ownGateToRelicMedianTiles },
        { id: 'open-relic-farthest', label: ['己方 TC 边缘', '最远圣物'], metric: d.ownGateToRelicFarthestTiles },
      ],
    },
  ];

  return (
    <MapSpatial1v1PanelShell
      headId="map-open-spatial1v1-head" testId="map-open-1v1-spatial-panel" title="1v1 开放空间路径（可通行主值）"
      pill={<>{formatSeedLabel(seed)} <span className="num nw">{tierLabels.tierCode[seed]}</span> · 纯格数</>}
      intro="开局零预置围墙，默认展示 8 邻接加权（禁斜穿）实际可通行步行格数，并同卡对照 TC 边缘直线下界与绕行增量，不含移速秒数与策略判定。"
      groups={groups} seed={seed} calibrationState={calibration.state}
    />
  );
}
