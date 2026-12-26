/** 页尾溯源区 Layer 1 纯数据行构造器（零 React / 零 CORE / 零 ECO），按 enclosedKind 分流三类地图。 */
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
import type { DistanceMetric, DistanceQuantileSummary, MapBaseSiteDistanceKey, MapPhysicalModel, MapPlayerRole } from '../../domain/mapModelTypes';
import { getSpatialRoutes } from '../../domain/mapSpatial';
import { resolveQuantileBand, type ProvenanceRowBasis } from './mapWorkbenchFormat';

export interface ProvenanceSummaryCard {
  readonly id: string;
  readonly label: string;
  readonly atoms: readonly string[];
  readonly note: string;
}

export interface ProvenanceBasisRow {
  readonly id: string;
  readonly label: string;
  readonly basis: ProvenanceRowBasis;
  readonly tierText: string;
  readonly extremeText: string;
  readonly note: string;
}

export function formatStraightDetourNote(walkVal: number, straightMin: number, straightMid: number, straightMax: number, ratioOverride?: string | null): string {
  const delta = formatDetourDelta(walkVal, straightMid);
  const ratioStr = ratioOverride ?? formatDetourRatio(walkVal, straightMid);
  return `直线下界中位 ${formatMapTiles1(straightMid)} 格（${formatMapTiles1(straightMin)}–${formatMapTiles1(straightMax)} 格），绕行 ${delta}${ratioStr ? ` / ${ratioStr}` : ''}。`;
}

export function buildProvenanceSummaryCards(model: MapPhysicalModel, calibration: MapCalibrationSummary): readonly ProvenanceSummaryCard[] {
  const isOpen = model.topology.enclosedKind === 'open';
  const isForestChoke = model.topology.enclosedKind === 'forest_choke';
  const tierLabels = getQuantileTierLabels(calibration.state);
  const reveal = model.chokepointProfile?.revealMapBreakdown;
  const isUnrankedBf = isForestChoke && calibration.evidenceIntegrity === 'unranked_standard_2p';
  const hasRevealMix = Boolean(reveal && (isUnrankedBf || reveal.exploredMatchCount > 0));
  const sampleAtoms =
    calibration.sampleMatchCount > 0
      ? [
          `${formatMapInt(calibration.sampleMatchCount)} 局`,
          ...(calibration.observedCount !== null ? [`${formatMapInt(calibration.observedCount)} 观测位`] : []),
          ...(hasRevealMix && reveal ? [`常规视野 ${formatMapInt(reveal.normalMatchCount)} 局`, `探索视野 ${formatMapInt(reveal.exploredMatchCount)} 局`] : []),
        ]
      : ['0 局实测'];
  const sampleNote = isUnrankedBf
    ? calibration.canUseMultiSeedTiers
      ? '非排位标准 2 人局，按独立对局计数。'
      : `非排位标准 2 人局，按独立对局计数。${calibration.isFlagOffWithEnoughSamples ? '尚未校准' : '未满 30 局校准门槛'}`
    : calibration.state === 'calibrated'
      ? `已达 30+ 局多局校准门槛（${model.matchSize}${hasRevealMix && reveal ? ` · 含 ${reveal.exploredMatchCount} 局探索视野` : ''}）`
      : calibration.state === 'small_sample'
        ? `未满 30 局校准门槛（${model.matchSize}${hasRevealMix && reveal ? ` · 常规 ${reveal.normalMatchCount} / 探索 ${reveal.exploredMatchCount}` : ''}）`
        : '仅脚本约束，当前规模无录像样本';

  return [
    {
      id: 'version',
      label: '版本与脚本',
      atoms: [`DE ${calibration.dataBuild}`, `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion}`],
      note: '固定 .dat 与官方地图脚本参数',
    },
    { id: 'samples', label: '实测样本规模', atoms: sampleAtoms, note: sampleNote },
    {
      id: 'routing',
      label: '空间测距口径',
      atoms: isForestChoke
        ? calibration.hasWalkableMetrics ? ['8 邻接加权可走', '4 邻接最小割'] : ['RMS 脚本约束']
        : calibration.hasWalkableMetrics ? ['8 邻接加权可走', '禁斜穿'] : ['欧氏直线下界'],
      note: isForestChoke
        ? calibration.hasWalkableMetrics ? '建筑外缘起算可通行步距，4 邻接迭代最小节点割测隘口格宽' : '仅脚本生成参数，当前规模无录像样本'
        : calibration.hasWalkableMetrics ? (isOpen ? '城镇中心边缘起算，同步对照直线下界' : '城门外缘起算，同步对照直线下界') : '不含地形与建筑障碍绕行',
    },
    {
      id: 'quantiles',
      label: '分位与精度',
      atoms: [`${tierLabels.minShort}/${tierLabels.typicalShort}/${tierLabels.maxShort}`, 'min–max', '1 位小数'],
      note: '主屏与口径表 1 位小数，单局明细 2 位小数',
    },
  ];
}

const fmtTriplet = (min: number, typical: number, max: number) => `${formatMapTiles1(min)} / ${formatMapTiles1(typical)} / ${formatMapTiles1(max)} 格`;

const makeScriptRelicRow = (model: MapPhysicalModel): ProvenanceBasisRow => {
  const c = model.zones.center;
  const relicMin = formatMapInt(c.relicMinDistanceFromPlayerTiles);
  return {
    id: 'script-relic-min',
    label: '出生点至中场圣物（脚本约束）',
    basis: 'rms_script_radius',
    tierText: `≥ ${relicMin} 格`,
    extremeText: '—',
    note: `全图 ${formatMapInt(c.relicCount)} 件圣物距出生点 ≥ ${relicMin} 格${c.relicTempMinSpacingTiles !== undefined ? `，同批临时间距 ${formatMapTiles1(c.relicTempMinSpacingTiles)} 格` : ''}。`,
  };
};

function buildWalkableRow(id: string, label: string, metric: DistanceMetric | undefined, fallbackNote: string): ProvenanceBasisRow {
  const dual = resolveDualDistance(metric);
  if (!dual.known || !dual.primaryRange || !dual.metric) {
    return { id, label, basis: 'unknown', tierText: '未采样', extremeText: '—', note: fallbackNote };
  }
  const p = dual.primaryRange;
  const extremeText = dual.extremeMinMax ? `${formatMapTiles1(dual.extremeMinMax[0])}–${formatMapTiles1(dual.extremeMinMax[1])} 格` : '—';
  if (dual.mode === 'walkable' && dual.straightRange) {
    const s = dual.straightRange;
    const ratioOverride = dual.detourQuantiles ? `×${dual.detourQuantiles.p50.toFixed(2)}` : undefined;
    return { id, label, basis: 'walkable_path_bfs', tierText: fmtTriplet(p.min, p.typical, p.max), extremeText, note: formatStraightDetourNote(p.typical, s.min, s.typical, s.max, ratioOverride) };
  }
  return { id, label, basis: dual.metric.measurementBasis ?? 'straight_line_lower_bound', tierText: fmtTriplet(p.min, p.typical, p.max), extremeText, note: fallbackNote };
}

function buildWallClearanceRow(id: string, label: string, metric: DistanceMetric | undefined, wallThick: number, extraNote: string): ProvenanceBasisRow {
  const dual = resolveDualDistance(metric);
  if (!dual.known || !dual.primaryRange || !dual.metric) {
    return { id, label, basis: 'unknown', tierText: '未采样', extremeText: '—', note: extraNote };
  }
  const r = dual.primaryRange;
  return {
    id,
    label,
    basis: dual.metric.measurementBasis ?? 'straight_line_lower_bound',
    tierText: fmtTriplet(r.min, r.typical, r.max),
    extremeText: dual.extremeMinMax ? `${formatMapTiles1(dual.extremeMinMax[0])}–${formatMapTiles1(dual.extremeMinMax[1])} 格` : '—',
    note: `隔 ${formatMapInt(wallThick)} 格石墙外缘净距 ${fmtTriplet(r.min + wallThick, r.typical + wallThick, r.max + wallThick)}（纯直线净距，不含穿墙步行）。${extraNote}`,
  };
}

function buildQuantileBandRow(id: string, label: string, basis: ProvenanceRowBasis, q: DistanceQuantileSummary, calibration: MapCalibrationSummary, unitSuffix: string, note: string): ProvenanceBasisRow {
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

const spatialRouteRows = (model: MapPhysicalModel, role: MapPlayerRole): ProvenanceBasisRow[] =>
  getSpatialRoutes(model, { role }).map((r) => buildWalkableRow(`spatial-${r.routeId}`, r.labelZh, r.metric, r.metric.provenance.summary));

const FOREST_SITE_ITEMS: readonly (readonly [MapBaseSiteDistanceKey, string, string])[] = [
  ['siteWoodFromTcTiles', 'TC 边缘至有效林缘（去杂树）', '森林地形或 8 邻接 ≥ 8 棵树最近林缘实测距。'],
  ['siteGoldFromTcTiles', 'TC 边缘至主金', '己方主空地主金簇距 TC 边缘实测距。'],
  ['secondaryGoldFromTcTiles', 'TC 边缘至次金', '己方主空地次金簇距 TC 边缘实测距。'],
  ['siteStoneFromTcTiles', 'TC 边缘至主石', '己方主空地主石簇距 TC 边缘实测距。'],
  ['siteBerriesFromTcTiles', 'TC 边缘至主浆果', '主空地浆果丛距 TC 边缘实测距。'],
  ['siteBoarFromTcTiles', 'TC 边缘至常规引猎野猪', '主空地常规 2 头野猪距 TC 边缘实测距。'],
];

const OPEN_SITE_ROWS: readonly (readonly [string, MapBaseSiteDistanceKey, string, string, boolean?])[] = [
  ['open-site-wood-1', 'siteWoodFromTcTiles', '己方 TC 边缘至第 1 近有效林缘', '剔除散树，按森林地形或 8 邻接有效林带实测。'],
  ['open-site-wood-2', 'secondWoodFromTcTiles', '己方 TC 边缘至第 2 近有效林缘', '按第 2 近独立有效林带实测。', true],
  ['open-site-gold-1', 'siteGoldFromTcTiles', '己方 TC 边缘至主金（7 块）', '脚本最小距 12 格，开放地形无围护。'],
  ['open-site-gold-2', 'secondaryGoldFromTcTiles', '己方 TC 边缘至次金（4 块）', '脚本最小距 22 格，作为主要备金矿点。'],
  ['open-site-stone-1', 'siteStoneFromTcTiles', '己方 TC 边缘至主石（5 块）', '脚本最小距 16 格。'],
  ['open-site-berries', 'siteBerriesFromTcTiles', '己方 TC 边缘至主浆果（6 丛）', '脚本最小距 12 格。'],
  ['open-site-boar', 'siteBoarFromTcTiles', '己方 TC 边缘至大型引猎（2 野猪）', '脚本最小距 18 格。'],
  ['open-site-deer', 'siteDeerFromTcTiles', '己方 TC 边缘至可推猎物（鹿群）', '50% 鹿群分支按实际出现局数分流实测。', true],
  ['open-site-chicken', 'siteChickenFromTcTiles', '己方 TC 边缘至不可推野鸡', '50% 野鸡分支按实际出现局数分流实测。', true],
];

function buildForestChokeBasisRows(model: MapPhysicalModel, role: MapPlayerRole, calibration: MapCalibrationSummary): readonly ProvenanceBasisRow[] {
  const ring = model.teamLayout.nominalSpawnRingRadiusTiles;
  const rows: ProvenanceBasisRow[] = [
    {
      id: 'script-forest-size',
      label: model.matchSize === '1v1' ? '图幅与树海结构（脚本）' : '图幅与名义出生环（脚本）',
      basis: 'rms_script_radius',
      tierText: ring !== undefined && model.matchSize !== '1v1' ? `${model.topology.widthTiles}×${model.topology.heightTiles} 格 / 环 ${formatMapTiles1(ring)} 格` : `${model.topology.widthTiles}×${model.topology.heightTiles} 格`,
      extremeText: '—',
      note: `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion} 脚本生成参数，无预建石墙与城门，树海分隔玩家空地。`,
    },
    makeScriptRelicRow(model),
    ...spatialRouteRows(model, role),
  ];
  const cp = model.chokepointProfile;
  if (cp) {
    rows.push(buildQuantileBandRow('choke-main-width', '前线主隘口最窄格宽（最小节点割）', 'walkable_path_bfs', cp.mainChokeWidthTiles, calibration, ' 格', `剔除面积 < ${formatMapInt(cp.noiseTreeIslandMinKeepTiles)} 格噪点树岛后 4 邻接迭代最小节点割，等价理论最少封堵格数。`));
    if (cp.sideChokeWidthTiles) rows.push(buildQuantileBandRow('choke-side-width', '额外侧道最窄格宽', 'walkable_path_bfs', cp.sideChokeWidthTiles, calibration, ' 格', '仅统计存在 ≥ 2 条独立林间通道对局中的副道最窄格宽。'));
    rows.push(buildQuantileBandRow('choke-thin-wall', '相邻空地薄林壁厚度（最短穿林距）', 'straight_line_lower_bound', cp.thinForestWallTiles, calibration, ' 格', '两家相邻空地间穿越森林带的最短欧氏厚度（纯直线下界）。'));
  }
  if (calibration.state !== 'rms_only') {
    for (const [key, label, note] of FOREST_SITE_ITEMS) {
      const metric = resolveRoleSiteMetric(model, role, key);
      if (metric?.status === 'known') rows.push(buildWalkableRow(`site-${key}`, label, metric, note));
    }
  }
  return rows;
}

function buildOpenProvenanceBasisRows(model: MapPhysicalModel, role: MapPlayerRole): readonly ProvenanceBasisRow[] {
  const d = model.distances;
  const relicCountStr = formatMapInt(model.zones.center.relicCount);
  const rows: ProvenanceBasisRow[] = [makeScriptRelicRow(model)];
  if (model.matchSize === '1v1') {
    rows.push(
      buildWalkableRow('open-tc-to-enemy-tc', '己方 TC 边缘至敌方 TC 边缘', d.ownTcToEnemyTcTiles, '1v1 双方城镇中心占地边缘实测间距。'),
      buildWalkableRow('open-gold-relocate', '主金至较近备用金转场', d.mainGoldToSecondaryGoldTiles, '主金被压或采空后的备金转场实测距离。'),
      buildWalkableRow('open-tc-to-relic-near', '己方 TC 边缘至近侧圣物', d.ownGateToRelicNearestTiles, `全图 ${relicCountStr} 件圣物中最近 1 件。`),
      buildWalkableRow('open-tc-to-relic-med', '己方 TC 边缘至中位圣物', d.ownGateToRelicMedianTiles, `全图 ${relicCountStr} 件圣物排序中位 1 件。`),
      buildWalkableRow('open-tc-to-relic-far', '己方 TC 边缘至最远圣物', d.ownGateToRelicFarthestTiles, `全图 ${relicCountStr} 件圣物中最远 1 件。`),
    );
  } else {
    rows.push(...spatialRouteRows(model, role), buildWalkableRow('open-gold-relocate', '主金至较近备用金转场', resolveRoleSiteMetric(model, role, 'mainGoldToSecondaryGoldTiles'), '按当前角色分层统计的主金至备金转场实测距离。'));
  }
  for (const [id, key, label, fallback, optional] of OPEN_SITE_ROWS) {
    const metric = resolveRoleSiteMetric(model, role, key);
    if (optional && metric?.status !== 'known') continue;
    rows.push(buildWalkableRow(id, label, metric, fallback));
  }
  return rows;
}

export function buildProvenanceBasisRows(model: MapPhysicalModel, role: MapPlayerRole, calibration: MapCalibrationSummary): readonly ProvenanceBasisRow[] {
  if (model.topology.enclosedKind === 'forest_choke') return buildForestChokeBasisRows(model, role, calibration);
  if (model.topology.enclosedKind === 'open') return buildOpenProvenanceBasisRows(model, role);

  const d = model.distances;
  const wallR = formatMapInt(model.topology.scriptWallRadiusTiles.value);
  const wallThick = model.topology.wallThicknessTiles;
  const ring = model.teamLayout.nominalSpawnRingRadiusTiles;
  const enc = model.enclosureProfile;
  const activeEnc = resolveRoleProfileSlice(enc, role) ?? enc;
  const hasWall = Boolean(enc) || model.startingAssets.initialPresetWall || wallThick > 0;
  const rows: ProvenanceBasisRow[] = [];
  if (hasWall) {
    rows.push({
      id: 'script-wall-radius',
      label: model.matchSize === '1v1' ? '出生点至预建石墙（脚本）' : '出生点至预建石墙 / 名义出生环',
      basis: 'rms_script_radius',
      tierText: ring !== undefined && model.matchSize !== '1v1' ? `${wallR} 格 / 环 ${formatMapTiles1(ring)} 格` : `${wallR} 格`,
      extremeText: '—',
      note: `${calibration.scriptFile} ${model.rmsAnchor.scriptVersion} 脚本生成参数，不等同于实际可通行步距。`,
    });
  }
  rows.push(makeScriptRelicRow(model));

  if (model.matchSize === '1v1' && hasWall) {
    rows.push(
      buildWalkableRow('gate-to-enemy-wall', '己门至最近敌墙或城门', d.ownGateToEnemyGateTiles, '城门外缘至敌方最近石墙或城门。'),
      buildWalkableRow('gate-to-enemy-gate-only', '己门至敌方城门（门对门）', d.ownGateToEnemyGateOnlyTiles, '严格城门对城门距离。'),
      buildWalkableRow('tc-to-own-gate', '己方 TC 至己方城门', d.tcToOwnGateTiles, `对应脚本墙半径 ${wallR} 格实测距。`),
      buildWalkableRow('tc-to-enemy-wall', '己方 TC 至最近敌墙或城门', d.ownTcToEnemyWallTiles, '独立多局实测，非分段分位机械直加。'),
      buildWalkableRow('gate-to-nearest-relic', '己门至近侧圣物', d.ownGateToRelicNearestTiles, `全图 ${formatMapInt(model.zones.center.relicCount)} 件圣物中最近 1 件。`),
      buildWalkableRow('gate-to-median-relic', '己门至中位圣物', d.ownGateToRelicMedianTiles, '全图 5 件圣物排序中位 1 件。'),
      buildWalkableRow('gate-to-farthest-relic', '己门至全图最远圣物', d.ownGateToRelicFarthestTiles, '全图 5 件圣物中最远 1 件。'),
    );
  } else {
    rows.push(...spatialRouteRows(model, role));
    if (model.matchSize !== '1v1' && hasWall) {
      rows.push(
        buildWalkableRow('tc-to-own-gate', '己方 TC 至己方城门', d.tcToOwnGateTiles, `全图聚合实测，对应脚本墙半径 ${wallR} 格。`),
        buildWalkableRow('tc-to-enemy-wall', '己方 TC 至最近敌墙或城门', d.ownTcToEnemyWallTiles, '独立多局实测，非分段分位机械直加。'),
      );
    }
  }

  if (hasWall) {
    const nonFrontMetric = activeEnc && enc ? wallExtQuantilesToClearanceMetric(activeEnc.nonFrontMainGoldNearestWallExt, wallThick, enc.provenance) : undefined;
    rows.push(
      buildWallClearanceRow('front-gold-to-wall', '前向主金至石墙内缘', d.mainGoldToWallTiles, wallThick, '仅统计前向扇区主金。'),
      nonFrontMetric
        ? buildWallClearanceRow('nonfront-gold-to-wall', '非前向主金（侧/背）至石墙内缘', nonFrontMetric, wallThick, '汇总侧向与背向主金。')
        : { id: 'nonfront-gold-to-wall', label: '非前向主金（侧/背）至石墙内缘', basis: 'unknown', tierText: '未采样', extremeText: '—', note: '多局分布待校准。' },
      buildWallClearanceRow('main-stone-to-wall', '主石至石墙内缘', d.mainStoneToWallTiles, wallThick, '统计全部有效主石。'),
      buildWallClearanceRow('tc-to-front-wall', '己方 TC 至前墙内缘', d.tcToFrontWallTiles, wallThick, '4×4 城镇中心至最近石墙内缘。'),
      { id: 'back-forest-depth', label: '背靠树林切树深度', basis: 'unknown', tierText: '未采样', extremeText: '—', note: '外围可砍伐林带无唯一固定路径厚度，保持未采样诚实边界。' },
    );
  }
  return rows;
}
