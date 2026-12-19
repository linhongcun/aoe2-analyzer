/** 标准游牧（Nomad）页尾溯源区 Layer 1 纯数据行构造器（零 React / 零 CORE / 零 ECO）。 */
import type { MapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels } from '../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, MapPhysicalModel } from '../../domain/mapModelTypes';
import { formatDurationExtreme, formatDurationTriplet, formatQuantileExtreme1, formatQuantileTriplet1 } from './mapNomadFormat';
import { formatStraightDetourNote, type ProvenanceBasisRow, type ProvenanceSummaryCard } from './mapProvenanceRows';

export function buildNomadProvenanceSummaryCards(model: MapPhysicalModel, calibration: MapCalibrationSummary): readonly ProvenanceSummaryCard[] {
  const np = model.nomadProfile;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const gridDim = np?.actualGridDimensionTiles ?? Math.floor(model.topology.widthTiles * 1.05);
  const exclTotal = (np?.excludedEarlyDropoutSpawns ?? 0) + (np?.excludedNonThreeVilSpawns ?? 0);
  const windowSec = np?.actionWindowSec ?? 360;

  return [
    {
      id: 'version',
      label: '版本与实测网格',
      atoms: [`DE ${calibration.dataBuild}`, `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion}`, `${gridDim}×${gridDim} 格`],
      note: `名义 ${model.topology.widthTiles}×${model.topology.heightTiles} 格 × 1.05 实测网格`,
    },
    {
      id: 'samples',
      label: '实测样本与剔除',
      atoms: [`${formatMapInt(calibration.sampleMatchCount)} 局`, ...(np ? [`${formatMapInt(np.observedCount)} 有效落城`] : [])],
      note: exclTotal > 0 ? `已剔除 ${formatMapInt(exclTotal)} 例早退或非 3 散民异常样本` : `30+ 局满校准 · 前 ${np?.earlyDropoutCutoffSec ?? 300} 秒零早退剔除`,
    },
    {
      id: 'routing',
      label: '寻路与双锚点窗口',
      atoms: ['8 邻接无穿角', `前 ${formatMapInt(windowSec)} 秒动作流`],
      note: '过滤废弃地基，取最终落基与首民投产双锚点',
    },
    {
      id: 'quantiles',
      label: '分位与精度口径',
      atoms: [`${tierLabels.minShort}/${tierLabels.typicalShort}/${tierLabels.maxShort}`, 'min–max', '1 位小数'],
      note: '主屏与口径表 1 位小数，二层逐局明细 2 位小数',
    },
  ];
}

const tileRow = (id: string, label: string, basis: ProvenanceBasisRow['basis'], q: DistanceQuantileSummary, note: string): ProvenanceBasisRow => ({
  id,
  label,
  basis,
  tierText: formatQuantileTriplet1(q, '格'),
  extremeText: formatQuantileExtreme1(q, '格'),
  note,
});

const durRow = (id: string, label: string, q: DistanceQuantileSummary, note: string): ProvenanceBasisRow => ({
  id,
  label,
  basis: 'replay_action_stream',
  tierText: formatDurationTriplet(q),
  extremeText: formatDurationExtreme(q),
  note,
});

export function buildNomadProvenanceBasisRows(model: MapPhysicalModel, calibration: MapCalibrationSummary): readonly ProvenanceBasisRow[] {
  const np = model.nomadProfile;
  if (!np) return [];
  const { villagerSpreadTiles: vs, dockToDeepFishWaterTiles: df, tc15TileReachable: r15 } = np;
  const rows: ProvenanceBasisRow[] = [
    tileRow('nomad-enemy-tc', '落城 TC 至最近敌方 TC', 'walkable_path_bfs', np.nearestEnemyTcWalkableTiles, formatStraightDetourNote(np.nearestEnemyTcWalkableTiles.p50, np.nearestEnemyTcTiles.p10, np.nearestEnemyTcTiles.p50, np.nearestEnemyTcTiles.p90)),
  ];
  if (model.matchSize !== '1v1' && np.nearestAllyTcWalkableTiles && np.nearestAllyTcTiles) {
    rows.push(
      tileRow('nomad-ally-tc', '落城 TC 至最近己方队友 TC', 'walkable_path_bfs', np.nearestAllyTcWalkableTiles, formatStraightDetourNote(np.nearestAllyTcWalkableTiles.p50, np.nearestAllyTcTiles.p10, np.nearestAllyTcTiles.p50, np.nearestAllyTcTiles.p90)),
    );
  }
  rows.push(
    tileRow('nomad-vil-min', '3 散民两两间距（最短边）', 'straight_line_lower_bound', vs.minEdge, '开局 3 名初始村民两两欧氏距最小值分位。'),
    tileRow('nomad-vil-mid', '3 散民两两间距（中边）', 'straight_line_lower_bound', vs.midEdge, '开局 3 名初始村民两两欧氏距中位边分位。'),
    tileRow('nomad-vil-max', '3 散民两两间距（最长边）', 'straight_line_lower_bound', vs.maxEdge, '开局 3 名初始村民两两欧氏距最大值分位。'),
    tileRow('nomad-vil-walk-mean', '3 散民至落城 TC 步行距（均值）', 'walkable_path_bfs', vs.walkToTcMean, '3 名初始村民分别步行至最终落城 TC 边缘的 8 邻接加权平均步距。'),
    tileRow('nomad-vil-walk-max', '3 散民至落城 TC 步行距（最远）', 'walkable_path_bfs', vs.walkToTcMax, '3 名初始村民中最远 1 人步行至最终落城 TC 边缘的步距。'),
    durRow('nomad-tc-drop-sec', '最终 TC 落基时刻（BUILD 109/621）', np.tcDropFoundationSec, `已过滤黑暗时代被删除或替换的废弃地基；弃址重拍率 ${formatMapPercent(np.tcAbandonRebuildRatio.ratio)}（${np.tcAbandonRebuildRatio.count}/${np.tcAbandonRebuildRatio.total}）。`),
    durRow('nomad-tc-vil-sec', '首名村民入列时刻（投产上界）', np.tcFirstVillagerQueueSec, np.civBonusCaveatZh),
    tileRow('nomad-tc-coast', '落城 TC 至最近海岸线', 'straight_line_lower_bound', np.tcToCoastlineTiles, `贴海 ≤8 格 ${formatMapPercent(np.coastlineBandRatios.coastalLe8.ratio)} · 近海 8–15 格 ${formatMapPercent(np.coastlineBandRatios.nearCoast8To15.ratio)} · 内陆 >15 格 ${formatMapPercent(np.coastlineBandRatios.inlandGt15.ratio)}。`),
    durRow(
      'nomad-first-dock-sec',
      '首个实际船坞落位耗时',
      np.firstDockBuildSec,
      np.firstDockBuildRatio
        ? `前 ${formatMapInt(np.actionWindowSec)} 秒窗口内建坞率 ${formatMapPercent(np.firstDockBuildRatio.ratio)}（${np.firstDockBuildRatio.count}/${np.firstDockBuildRatio.total}），仅对实建船坞样本统计耗时。`
        : `基于前 ${formatMapInt(np.actionWindowSec)} 秒窗口内实建船坞样本统计。`,
    ),
    tileRow('nomad-dock-df1', '首船坞至最近第 1 处深海鱼（水上）', 'walkable_path_bfs', df.nearest1, '3×3 船坞边缘沿可通航水域至最近深海鱼 8 邻接无穿角步距。'),
    ...(df.nearest2 ? [tileRow('nomad-dock-df2', '首船坞至第 2 近深海鱼（水上）', 'walkable_path_bfs', df.nearest2, '同上水上可通航路径，对应第 2 近深海鱼。')] : []),
    ...(df.nearest3 ? [tileRow('nomad-dock-df3', '首船坞至第 3 近深海鱼（水上）', 'walkable_path_bfs', df.nearest3, '同上水上可通航路径，对应第 3 近深海鱼。')] : []),
    tileRow('nomad-coast-df', '海岸线至最近深海鱼', 'walkable_path_bfs', np.fisheryPerPlayer.coastlineToDeepFishTiles, '可建船坞海岸线沿可通航水域至深海鱼的 8 邻接加权水上步距分布。'),
  );
  const r15Specs: readonly [string, string, DistanceQuantileSummary | undefined, { ratio: number; count: number; total: number }][] = [
    ['nomad-r15-wood', '落城 15 格内有效林缘（去杂树 ≥8 棵）', r15.nearestWoodlineTiles, r15.woodlinePresenceRatio],
    ['nomad-r15-gold', '落城 15 格内金矿', r15.nearestGoldTiles, r15.goldPresenceRatio],
    ['nomad-r15-stone', '落城 15 格内石矿', r15.nearestStoneTiles, r15.stonePresenceRatio],
    ['nomad-r15-sfish', '落城 15 格内岸鱼（含箱龟）', r15.nearestShoreFishTiles, r15.shoreFishPresenceRatio],
  ];
  for (const [id, label, q, pr] of r15Specs) {
    if (q) rows.push(tileRow(id, label, 'straight_line_lower_bound', q, `15 格内可及占比 ${formatMapPercent(pr.ratio)}（${pr.count}/${pr.total}）。`));
  }
  if (model.elevationProfile) {
    const ep = model.elevationProfile;
    rows.push({
      id: 'nomad-elevation',
      label: '落城 15 格不可建坡地与高差',
      basis: 'terrain_measured',
      tierText: `${formatMapPercent(ep.base15TileSlopeRatio.p10)} / ${formatMapPercent(ep.base15TileSlopeRatio.p50)} / ${formatMapPercent(ep.base15TileSlopeRatio.p90)}`,
      extremeText: `${formatMapPercent(ep.base15TileSlopeRatio.min)}–${formatMapPercent(ep.base15TileSlopeRatio.max)}`,
      note: `TC 周边最大高差中位 ${formatMapTiles1(ep.tcLocalMaxDeficitTiles.p50)} 级，中场最大高差中位 ${formatMapTiles1(ep.midfieldMaxElevationRange.p50)} 级。`,
    });
  }
  rows.push({
    id: 'nomad-script-relics',
    label: '全岛圣物（脚本目标 vs 实刷）',
    basis: 'rms_script_radius',
    tierText: `脚本 ${formatMapInt(model.zones.center.relicCount)} 件 · 实刷中位 ${formatMapTiles1(np.islandResourcesPerPlayer.relicCount.p50)} 件`,
    extremeText: `${formatMapInt(np.islandResourcesPerPlayer.relicCount.min)}–${formatMapInt(np.islandResourcesPerPlayer.relicCount.max)} 件`,
    note: `${calibration.scriptFile} 启用无约束圣物规则（距出生点下限 0 格），实际数量随陆岛拓扑略有浮动。`,
  });
  return rows;
}
