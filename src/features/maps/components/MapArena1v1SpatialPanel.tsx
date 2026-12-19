/** 竞技场 1v1 纯格数空间几何距离面板。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, getQuantileTierLabels, wallExtQuantilesToClearanceMetric } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { formatSeedLabel } from '../mapWorkbenchFormat';
import { MapSpatial1v1PanelShell, type Spatial1v1Item } from './MapWorkbenchPrimitives';

export interface MapArena1v1SpatialPanelProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapArena1v1SpatialPanel({ model, seed, calibration }: MapArena1v1SpatialPanelProps) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const d = model.distances;
  const wallThick = model.topology.wallThicknessTiles;
  const wallRadius = formatMapInt(model.topology.scriptWallRadiusTiles.value);
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);
  const enc = model.enclosureProfile;
  const nonFrontGoldMetric = enc ? wallExtQuantilesToClearanceMetric(enc.nonFrontMainGoldNearestWallExt, wallThick, enc.provenance) : undefined;

  const groups: readonly { readonly title: string; readonly items: readonly Spatial1v1Item[] }[] = [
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
        { id: 'back-gold-to-wall', label: ['非前向主金（侧/背）', '石墙内缘'], kind: nonFrontGoldMetric ? 'wall_clearance' : 'unknown', metric: nonFrontGoldMetric, unknownText: '非前向主金多局分布待校准。' },
        { id: 'main-stone-to-wall', label: [`主石（${model.zones.inside.stone.clusters[0]?.tiles ?? 5} 块）`, '石墙内缘'], kind: 'wall_clearance', metric: d.mainStoneToWallTiles },
        { id: 'tc-to-front-wall', label: ['城镇中心（TC）', '前墙内缘'], kind: 'wall_clearance', metric: d.tcToFrontWallTiles },
        { id: 'back-forest-depth', label: ['背靠树林切树深度'], kind: 'unknown', metric: model.topology.backForestCutDepthTiles, unknownText: '外围可砍伐林带无唯一路径厚度，保持未采样边界。' },
      ],
    },
  ];

  return (
    <MapSpatial1v1PanelShell
      headId="map-spatial1v1-head" testId="map-arena-1v1-spatial-panel" title="1v1 空间几何距离面板"
      pill={<>{formatSeedLabel(seed)} <span className="num nw">{tierLabels.tierCode[seed]}</span> · 纯格数</>}
      intro="步行路段默认展示 8 邻接加权可通行格数与直线下界绕行对照；墙内对象诚实标纯直线隔墙净距，不含移速秒数与射程判定。"
      groups={groups} seed={seed} calibrationState={calibration.state} wallThicknessTiles={wallThick}
    />
  );
}
