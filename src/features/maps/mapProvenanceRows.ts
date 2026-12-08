/**
 * 页尾溯源区 Layer 1 纯数据行构造器（Issue 1995 / Issue 1997，零 React / 零 CORE / 零 ECO）。
 * 统一使用 formatMapTiles1 与短原子词数组，按 enclosureProfile / enclosedKind 条件分支围墙与林道口径行。
 */
import type { MapCalibrationSummary } from '../../domain/mapCalibrationSummary';
import {
  formatDetourDelta,
  formatDetourRatio,
  formatMapInt,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
  resolveRoleProfileSlice,
  resolveRoleSiteMetric,
  wallExtQuantilesToClearanceMetric,
} from '../../domain/mapMetricFormat';
import type {
  DistanceMeasurementBasis,
  DistanceMetric,
  DistanceQuantileSummary,
  MapBaseSiteDistanceKey,
  MapPhysicalModel,
  MapPlayerRole,
} from '../../domain/mapModelTypes';
import { getSpatialRoutes } from '../../domain/mapSpatial';
import { resolveQuantileBand } from './mapWorkbenchFormat';

export interface ProvenanceSummaryCard {
  readonly id: string;
  readonly label: string;
  readonly atoms: readonly string[];
  readonly note: string;
}

export interface ProvenanceBasisRow {
  readonly id: string;
  readonly label: string;
  readonly basis: DistanceMeasurementBasis | 'mixed' | 'unknown';
  readonly tierText: string;
  readonly extremeText: string;
  readonly note: string;
}

export function buildProvenanceSummaryCards(model: MapPhysicalModel, calibration: MapCalibrationSummary): readonly ProvenanceSummaryCard[] {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const reveal = model.chokepointProfile?.revealMapBreakdown;
  const hasRevealMix = Boolean(reveal && reveal.exploredMatchCount > 0);
  const sampleAtoms =
    calibration.sampleMatchCount > 0
      ? [
          `${formatMapInt(calibration.sampleMatchCount)} 局`,
          ...(calibration.observedCount !== null ? [`${formatMapInt(calibration.observedCount)} 观测位`] : []),
          ...(hasRevealMix && reveal ? [`常规 ${formatMapInt(reveal.normalMatchCount)} · 探索 ${formatMapInt(reveal.exploredMatchCount)}`] : []),
        ]
      : ['0 局实测'];
  const sampleNote =
    calibration.state === 'calibrated'
      ? `已达 30+ 局多局校准门槛（${model.matchSize}${hasRevealMix && reveal ? ` · 含 ${reveal.exploredMatchCount} 局探索视野` : ''}）`
      : calibration.state === 'small_sample'
        ? `未满 30 局校准门槛（${model.matchSize}${hasRevealMix && reveal ? ` · 常规 ${reveal.normalMatchCount} / 探索 ${reveal.exploredMatchCount}` : ''}）`
        : '仅脚本约束，当前规模无录像样本';

  const routingAtoms = isForestChoke
    ? calibration.hasWalkableMetrics
      ? ['8 邻接加权可走', '4 邻接最小割']
      : ['RMS 脚本约束']
    : calibration.hasWalkableMetrics
      ? ['8 邻接加权可走', '禁斜穿']
      : ['欧氏直线下界'];
  const routingNote = isForestChoke
    ? calibration.hasWalkableMetrics
      ? '建筑外缘起算可通行步距，4 邻接迭代最小节点割测隘口格宽'
      : '仅脚本生成参数，当前规模无录像样本'
    : calibration.hasWalkableMetrics
      ? '城门外缘起算，同步对照直线下界'
      : '不含地形与建筑障碍绕行';

  return [
    {
      id: 'version',
      label: '版本与脚本',
      atoms: [`DE ${calibration.dataBuild}`, `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion}`],
      note: '固定 .dat 与官方地图脚本参数',
    },
    {
      id: 'samples',
      label: '实测样本规模',
      atoms: sampleAtoms,
      note: sampleNote,
    },
    {
      id: 'routing',
      label: '空间测距口径',
      atoms: routingAtoms,
      note: routingNote,
    },
    {
      id: 'quantiles',
      label: '分位与精度',
      atoms: [`${tierLabels.minShort}/${tierLabels.typicalShort}/${tierLabels.maxShort}`, 'min–max', '1 位小数'],
      note: '主屏与口径表 1 位小数，单局明细 2 位小数',
    },
  ];
}

function formatMetricTriplet(min: number, typical: number, max: number): string {
  return `${formatMapTiles1(min)} / ${formatMapTiles1(typical)} / ${formatMapTiles1(max)} 格`;
}

function buildWalkableRow(id: string, label: string, metric: DistanceMetric | undefined, fallbackNote: string): ProvenanceBasisRow {
  const dual = resolveDualDistance(metric);
  if (!dual.known || !dual.primaryRange || !dual.metric) {
    return { id, label, basis: 'unknown', tierText: '未采样', extremeText: '—', note: fallbackNote };
  }
  const p = dual.primaryRange;
  const tierText = formatMetricTriplet(p.min, p.typical, p.max);
  const extremeText = dual.extremeMinMax ? `${formatMapTiles1(dual.extremeMinMax[0])}–${formatMapTiles1(dual.extremeMinMax[1])} 格` : '—';

  if (dual.mode === 'walkable' && dual.straightRange) {
    const s = dual.straightRange;
    const delta = formatDetourDelta(p.typical, s.typical);
    const ratioStr = dual.detourQuantiles ? `×${dual.detourQuantiles.p50.toFixed(2)}` : formatDetourRatio(p.typical, s.typical);
    const straightStr = `直线下界中位 ${formatMapTiles1(s.typical)} 格（${formatMapTiles1(s.min)}–${formatMapTiles1(s.max)} 格），绕行 ${delta}${ratioStr ? ` / ${ratioStr}` : ''}。`;
    return { id, label, basis: 'walkable_path_bfs', tierText, extremeText, note: straightStr };
  }

  return {
    id,
    label,
    basis: dual.metric.measurementBasis ?? 'straight_line_lower_bound',
    tierText,
    extremeText,
    note: fallbackNote,
  };
}

function buildWallClearanceRow(id: string, label: string, metric: DistanceMetric | undefined, wallThick: number, extraNote: string): ProvenanceBasisRow {
  const dual = resolveDualDistance(metric);
  if (!dual.known || !dual.primaryRange || !dual.metric) {
    return { id, label, basis: 'unknown', tierText: '未采样', extremeText: '—', note: extraNote };
  }
  const r = dual.primaryRange;
  const tierText = formatMetricTriplet(r.min, r.typical, r.max);
  const extremeText = dual.extremeMinMax ? `${formatMapTiles1(dual.extremeMinMax[0])}–${formatMapTiles1(dual.extremeMinMax[1])} 格` : '—';
  const extText = formatMetricTriplet(r.min + wallThick, r.typical + wallThick, r.max + wallThick);
  return {
    id,
    label,
    basis: dual.metric.measurementBasis ?? 'straight_line_lower_bound',
    tierText,
    extremeText,
    note: `隔 ${formatMapInt(wallThick)} 格石墙外缘净距 ${extText}（纯直线净距，不含穿墙步行）。${extraNote}`,
  };
}

function buildQuantileBandRow(
  id: string,
  label: string,
  basis: DistanceMeasurementBasis | 'mixed' | 'unknown',
  q: DistanceQuantileSummary,
  calibration: MapCalibrationSummary,
  unitSuffix: string,
  note: string,
): ProvenanceBasisRow {
  const band = resolveQuantileBand(q, 'typical', calibration.state);
  return {
    id,
    label,
    basis,
    tierText: `${formatMapTiles1(band.lo)} / ${formatMapTiles1(band.value)} / ${formatMapTiles1(band.hi)}${unitSuffix}`,
    extremeText: `${formatMapTiles1(q.min)}–${formatMapTiles1(q.max)}${unitSuffix}`,
    note,
  };
}

const FOREST_SITE_PROVENANCE_ITEMS: readonly (readonly [MapBaseSiteDistanceKey, string, string])[] = [
  ['siteWoodFromTcTiles', 'TC 边缘至有效林缘（去杂树）', '森林地形或 8 邻接 ≥ 8 棵树最近林缘实测距。'],
  ['siteGoldFromTcTiles', 'TC 边缘至主金', '己方主空地主金簇距 TC 边缘实测距。'],
  ['secondaryGoldFromTcTiles', 'TC 边缘至次金', '己方主空地次金簇距 TC 边缘实测距。'],
  ['siteStoneFromTcTiles', 'TC 边缘至主石', '己方主空地主石簇距 TC 边缘实测距。'],
  ['siteBerriesFromTcTiles', 'TC 边缘至主浆果', '主空地浆果丛距 TC 边缘实测距。'],
  ['siteBoarFromTcTiles', 'TC 边缘至常规引猎野猪', '主空地常规 2 头野猪距 TC 边缘实测距。'],
];

function buildForestChokeBasisRows(
  model: MapPhysicalModel,
  role: MapPlayerRole,
  calibration: MapCalibrationSummary,
): readonly ProvenanceBasisRow[] {
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);
  const ring = model.teamLayout.nominalSpawnRingRadiusTiles;
  const c = model.zones.center;
  const rows: ProvenanceBasisRow[] = [
    {
      id: 'script-forest-size',
      label: model.matchSize === '1v1' ? '图幅与树海结构（脚本）' : '图幅与名义出生环（脚本）',
      basis: 'rms_script_radius',
      tierText:
        ring !== undefined && model.matchSize !== '1v1'
          ? `${model.topology.widthTiles}×${model.topology.heightTiles} 格 / 环 ${formatMapTiles1(ring)} 格`
          : `${model.topology.widthTiles}×${model.topology.heightTiles} 格`,
      extremeText: '—',
      note: `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion} 脚本生成参数，无预建石墙与城门，树海分隔玩家空地。`,
    },
    {
      id: 'script-relic-min',
      label: '出生点至中场圣物（脚本约束）',
      basis: 'rms_script_radius',
      tierText: `≥ ${relicMin} 格`,
      extremeText: '—',
      note: `全图 ${formatMapInt(c.relicCount)} 件圣物距出生点 ≥ ${relicMin} 格${c.relicTempMinSpacingTiles !== undefined ? `，同批临时间距 ${formatMapTiles1(c.relicTempMinSpacingTiles)} 格` : ''}。`,
    },
  ];

  for (const route of getSpatialRoutes(model, { role })) {
    rows.push(buildWalkableRow(`spatial-${route.routeId}`, route.labelZh, route.metric, route.metric.provenance.summary));
  }

  const cp = model.chokepointProfile;
  if (cp) {
    rows.push(
      buildQuantileBandRow(
        'choke-main-width',
        '前线主隘口最窄格宽（最小节点割）',
        'walkable_path_bfs',
        cp.mainChokeWidthTiles,
        calibration,
        ' 格',
        `剔除面积 < ${formatMapInt(cp.noiseTreeIslandMinKeepTiles)} 格噪点树岛后 4 邻接迭代最小节点割，等价理论最少封堵格数。`,
      ),
    );
    if (cp.sideChokeWidthTiles) {
      rows.push(
        buildQuantileBandRow(
          'choke-side-width',
          '额外侧道最窄格宽',
          'walkable_path_bfs',
          cp.sideChokeWidthTiles,
          calibration,
          ' 格',
          '仅统计存在 ≥ 2 条独立林间通道对局中的副道最窄格宽。',
        ),
      );
    }
    rows.push(
      buildQuantileBandRow(
        'choke-thin-wall',
        '相邻空地薄林壁厚度（最短穿林距）',
        'straight_line_lower_bound',
        cp.thinForestWallTiles,
        calibration,
        ' 格',
        '两家相邻空地间穿越森林带的最短欧氏厚度（纯直线下界）。',
      ),
    );
  }

  if (calibration.state !== 'rms_only') {
    for (const [key, label, note] of FOREST_SITE_PROVENANCE_ITEMS) {
      const metric = resolveRoleSiteMetric(model, role, key);
      if (metric?.status === 'known') {
        rows.push(buildWalkableRow(`site-${key}`, label, metric, note));
      }
    }
  }

  return rows;
}

export function buildProvenanceBasisRows(
  model: MapPhysicalModel,
  role: MapPlayerRole,
  calibration: MapCalibrationSummary,
): readonly ProvenanceBasisRow[] {
  if (model.topology.enclosedKind === 'forest_choke') {
    return buildForestChokeBasisRows(model, role, calibration);
  }

  const d = model.distances;
  const wallR = formatMapInt(model.topology.scriptWallRadiusTiles.value);
  const wallThick = model.topology.wallThicknessTiles;
  const relicMin = formatMapInt(model.zones.center.relicMinDistanceFromPlayerTiles);
  const ring = model.teamLayout.nominalSpawnRingRadiusTiles;
  const c = model.zones.center;
  const hasPresetWall = Boolean(model.enclosureProfile || wallThick > 0);
  const rows: ProvenanceBasisRow[] = [
    ...(hasPresetWall
      ? [
          {
            id: 'script-wall-radius',
            label: model.matchSize === '1v1' ? '出生点至预建石墙（脚本）' : '出生点至预建石墙 / 名义出生环',
            basis: 'rms_script_radius' as const,
            tierText: ring !== undefined && model.matchSize !== '1v1' ? `${wallR} 格 / 环 ${formatMapTiles1(ring)} 格` : `${wallR} 格`,
            extremeText: '—',
            note: `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion} 脚本生成参数，不等同于实际可通行步距。`,
          },
        ]
      : []),
    {
      id: 'script-relic-min',
      label: '出生点至中场圣物（脚本约束）',
      basis: 'rms_script_radius',
      tierText: `≥ ${relicMin} 格`,
      extremeText: '—',
      note: `全图 ${formatMapInt(c.relicCount)} 件圣物距出生点 ≥ ${relicMin} 格${c.relicTempMinSpacingTiles !== undefined ? `，同批临时间距 ${formatMapTiles1(c.relicTempMinSpacingTiles)} 格` : ''}。`,
    },
  ];

  const enc = model.enclosureProfile;
  const activeEnc = resolveRoleProfileSlice(enc, role) ?? enc;

  if (model.matchSize === '1v1' && hasPresetWall) {
    rows.push(
      buildWalkableRow('gate-to-enemy-wall', '己门至最近敌墙或城门', d.ownGateToEnemyGateTiles, '城门外缘至敌方最近石墙或城门。'),
      buildWalkableRow('gate-to-enemy-gate-only', '己门至敌方城门（门对门）', d.ownGateToEnemyGateOnlyTiles, '严格城门对城门距离。'),
      buildWalkableRow('tc-to-own-gate', '己方 TC 至己方城门', d.tcToOwnGateTiles, `对应脚本墙半径 ${wallR} 格实测距。`),
      buildWalkableRow('tc-to-enemy-wall', '己方 TC 至最近敌墙或城门', d.ownTcToEnemyWallTiles, '独立多局实测，非分段分位机械直加。'),
      buildWalkableRow('gate-to-nearest-relic', '己门至近侧圣物', d.ownGateToRelicNearestTiles, `全图 ${formatMapInt(c.relicCount)} 件圣物中最近 1 件。`),
      buildWalkableRow('gate-to-median-relic', '己门至中位圣物', d.ownGateToRelicMedianTiles, '全图 5 件圣物排序中位 1 件。'),
      buildWalkableRow('gate-to-farthest-relic', '己门至全图最远圣物', d.ownGateToRelicFarthestTiles, '全图 5 件圣物中最远 1 件。'),
    );
  } else {
    for (const route of getSpatialRoutes(model, { role })) {
      rows.push(buildWalkableRow(`spatial-${route.routeId}`, route.labelZh, route.metric, route.metric.provenance.summary));
    }
    if (hasPresetWall) {
      rows.push(
        buildWalkableRow('tc-to-own-gate', '己方 TC 至己方城门', d.tcToOwnGateTiles, `全图聚合实测，对应脚本墙半径 ${wallR} 格。`),
        buildWalkableRow('tc-to-enemy-wall', '己方 TC 至最近敌墙或城门', d.ownTcToEnemyWallTiles, '独立多局实测，非分段分位机械直加。'),
      );
    }
  }

  if (hasPresetWall) {
    const nonFrontMetric = activeEnc && enc ? wallExtQuantilesToClearanceMetric(activeEnc.nonFrontMainGoldNearestWallExt, wallThick, enc.provenance) : undefined;
    rows.push(
      buildWallClearanceRow('front-gold-to-wall', '前向主金至石墙内缘', d.mainGoldToWallTiles, wallThick, '仅统计前向扇区主金。'),
      nonFrontMetric
        ? buildWallClearanceRow('nonfront-gold-to-wall', '非前向主金（侧/背）至石墙内缘', nonFrontMetric, wallThick, '汇总侧向与背向主金。')
        : { id: 'nonfront-gold-to-wall', label: '非前向主金（侧/背）至石墙内缘', basis: 'unknown', tierText: '未采样', extremeText: '—', note: '多局分布待校准。' },
      buildWallClearanceRow('main-stone-to-wall', '主石至石墙内缘', d.mainStoneToWallTiles, wallThick, '统计全部有效主石。'),
      buildWallClearanceRow('tc-to-front-wall', '己方 TC 至前墙内缘', d.tcToFrontWallTiles, wallThick, '4×4 城镇中心至最近石墙内缘。'),
      {
        id: 'back-forest-depth',
        label: '背靠树林切树深度',
        basis: 'unknown',
        tierText: '未采样',
        extremeText: '—',
        note: '外围可砍伐林带无唯一固定路径厚度，保持未采样诚实边界。',
      },
    );
  }

  return rows;
}
