/**
 * Issue 1994 多局分位 Schema、6 类实测 Profile、角色分层、0-TC 游牧与 52 路线单测。
 */
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { getMapPhysicalModel, MAP_MODELS_DATA, MULTI_SEED_MIN_MATCHES, parseMapModelsData } from '../../src/data/mapModels';
import type { DistanceQuantileSummary, MapPhysicalModel, MapRatioSummary, Provenance } from '../../src/domain/mapModelTypes';

const q = (min: number, p10: number, p50: number, p90: number, max: number): DistanceQuantileSummary => ({ min, p10, p50, p90, max });
const ratio = (count: number, total: number): MapRatioSummary => ({ count, total, ratio: Math.round((count / total) * 1000) / 1000 });
const seedProv = (summary = 'DE 188329 30 局官方录像实测统计。'): Provenance => ({
  kind: 'seed_measured',
  version: 'DE Update 188329',
  sourceRef: 'official-replays-30',
  unit: 'tiles',
  conditions: '标准排位设置',
  summary,
});
const estProv = (summary = '未满 30 局实测样本。'): Provenance => ({
  kind: 'modeled_estimate',
  version: 'DE Update 188329',
  sourceRef: 'official-replays-sub30',
  unit: 'tiles',
  conditions: '标准排位设置',
  summary,
  assumptions: ['样本局数低于 30 局，不标多种子校准。'],
});

function makeCalibratedMetric(mapId: string, range = { min: 10, typical: 12, max: 14 }, quant = q(9, 10, 12, 14, 16)) {
  const detour = q(1.0, 1.04, 1.12, 1.24, 1.35);
  return {
    status: 'known' as const,
    range,
    unit: 'tiles' as const,
    measurementBasis: 'walkable_path_bfs' as const,
    detourRatio: detour,
    walkableCompanion: { range, quantiles: quant, detourRatio: detour, algorithm: 'weighted_8dir_no_squeeze' as const, provenance: seedProv() },
    samples: {
      version: 'DE Update 188329',
      matchIds: [] as string[],
      manifestMapId: mapId,
      sampleMatchCount: 30,
      observedCount: 60,
      isMultiSeedCalibrated: true,
      measurementNoteZh: '30 局 60 出生位可通行寻路分位。',
      directions: [],
      quantiles: quant,
      manifestSummary: {
        build: 188329,
        leaderboardSources: ['rm_1v1'],
        ratingBands: ['1200-1400', '1400-1600'],
        analyzedAt: '2026-12-07',
        revealMapModes: ['normal' as const],
        noteZh: '按图独立清单留痕。',
      },
    },
    provenance: seedProv(),
  };
}

function makeNomad4v4Model(): MapPhysicalModel {
  const base = structuredClone(getMapPhysicalModel('arena', '4v4')!);
  const unk = (reason: string) => ({
    status: 'unknown' as const,
    range: null,
    unit: 'tiles' as const,
    reason,
    provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'nomad', unit: 'tiles', conditions: '游牧 0-TC', summary: reason },
  });
  const m: MapPhysicalModel = {
    ...base,
    mapId: 'nomad',
    matchSize: '4v4',
    name: '游牧',
    en: 'Nomad',
    teamLayout: {
      teamCount: 2,
      playersPerTeam: 4,
      flanksPerTeam: 0,
      pocketsPerTeam: 0,
      availableRoles: ['solo'],
      defaultRole: 'solo',
      spawnLayoutKind: 'scattered_nomad',
      mapScaleSideFactor: 2.2,
      provenance: base.teamLayout.provenance,
    },
    topology: { ...base.topology, hasWater: true, enclosedKind: 'water_separated', wallThicknessTiles: 0 },
    startingAssets: {
      ...base.startingAssets,
      townCenterCount: 0,
      scoutCount: 0,
      initialPresetWall: false,
      presetWallBuildingId: null,
      initialPresetGate: false,
      presetGateBuildingId: null,
      freeEarlyEnclosure: false,
    },
    zones: {
      ...base.zones,
      inside: { ...base.zones.inside, gold: { ...base.zones.inside.gold, clusters: [] }, stone: { ...base.zones.inside.stone, clusters: [] } },
      outsideNear: {
        ...base.zones.outsideNear,
        gold: { ...base.zones.outsideNear.gold, clusters: [] },
        stone: { ...base.zones.outsideNear.stone, clusters: [] },
      },
    },
    distances: {
      mainGoldToWallTiles: unk('无预置石墙'),
      mainStoneToWallTiles: unk('无预置石墙'),
      tcToFrontWallTiles: unk('无预置石墙'),
      tcToOwnGateTiles: unk('无预置城门'),
      ownGateToEnemyGateTiles: unk('无预置城门'),
      ownGateToEnemyGateOnlyTiles: unk('无预置城门'),
      ownTcToEnemyWallTiles: unk('无预置石墙'),
      forwardWorkshopToEnemyWallTiles: unk('无预置石墙'),
      ownGateToRelicNearestTiles: unk('无预置城门'),
      ownGateToRelicMedianTiles: unk('无预置城门'),
      ownGateToRelicFarthestTiles: unk('无预置城门'),
      siteGoldFromTcTiles: unk('无初始TC'),
      siteStoneFromTcTiles: unk('无初始TC'),
      siteWoodFromTcTiles: unk('无初始TC'),
      siteBerriesFromTcTiles: unk('无初始TC'),
      siteBoarFromTcTiles: unk('无初始TC'),
    },
    spatialRoutes: (
      [
        ['solo_to_nearest_enemy_tc_drop', 'direct_enemy', '最近敌落城 TC'],
        ['solo_to_nearest_ally_tc_drop', 'ally_adjacent', '最近友落城 TC'],
      ] as const
    ).map(([routeId, relationKind, labelZh]) => ({
      routeId,
      fromRole: 'solo' as const,
      toRole: 'solo' as const,
      relationKind,
      endpointKind: 'tc_drop' as const,
      labelZh,
      metric: makeCalibratedMetric('nomad'),
    })),
    nomadProfile: {
      sampleMatchCount: 30,
      observedCount: 240,
      isMultiSeedCalibrated: true,
      actualGridDimensionTiles: 231,
      actionWindowSec: 360,
      earlyDropoutCutoffSec: 300,
      excludedEarlyDropoutSpawns: 2,
      excludedNonThreeVilSpawns: 4,
      villagerSpreadTiles: {
        minEdge: q(8, 12, 18, 28, 40),
        midEdge: q(16, 24, 36, 48, 65),
        maxEdge: q(25, 35, 50, 68, 90),
        centroidDistance: q(10, 14, 22, 32, 48),
        walkToTcMean: q(6, 10, 16, 26, 40),
        walkToTcMax: q(10, 18, 28, 44, 65),
      },
      mainIslandLandRatio: q(0.92, 0.96, 0.99, 1.0, 1.0),
      offIslandVillagerSpawnRatio: ratio(3, 720),
      tcDropFoundationSec: q(15, 22, 31, 45, 72),
      tcFirstVillagerQueueSec: q(110, 128, 146, 175, 220),
      tcAbandonRebuildRatio: ratio(12, 240),
      tcToCoastlineTiles: q(2, 5, 11, 20, 36),
      coastlineBandRatios: { coastalLe8: ratio(80, 240), nearCoast8To15: ratio(90, 240), inlandGt15: ratio(70, 240) },
      firstDockBuildSec: q(40, 58, 76, 105, 160),
      dockToDeepFishWaterTiles: { nearest1: q(2, 3, 5, 9, 14), nearest2: q(4, 6, 8, 12, 18), nearest3: q(6, 8, 11, 16, 24) },
      nearestEnemyTcTiles: q(14, 22, 36, 54, 72),
      nearestEnemyTcWalkableTiles: q(16, 26, 42, 62, 84),
      nearestAllyTcTiles: q(18, 26, 40, 58, 78),
      nearestAllyTcWalkableTiles: q(20, 30, 46, 66, 88),
      closeDropRates: {
        under18PlayerRatio: ratio(12, 240),
        under18MatchRatio: ratio(6, 30),
        under25PlayerRatio: ratio(48, 240),
        under25MatchRatio: ratio(18, 30),
      },
      seaAreaRatio: q(0.28, 0.32, 0.38, 0.44, 0.5),
      coastlineTileCount: q(420, 480, 540, 620, 710),
      fisheryPerPlayer: {
        deepFishPerPlayer: q(12, 16, 22, 28, 34),
        shoreFishPerPlayer: q(6, 8, 11, 15, 20),
        usableLandTilesPerPlayer: q(2800, 3100, 3500, 3900, 4300),
        coastlineToDeepFishTiles: q(2, 4, 7, 12, 20),
      },
      islandResourcesPerPlayer: {
        goldTilesPerPlayer: q(18, 22, 26, 30, 36),
        stoneTilesPerPlayer: q(12, 14, 18, 22, 26),
        relicCount: q(5, 7, 9, 9, 11),
        livestockPerPlayer: q(6, 7, 8, 9, 11),
        boarPerPlayer: q(1.5, 2.0, 2.5, 3.0, 3.5),
        deerPerPlayer: q(4, 6, 8, 12, 16),
        berriesPerPlayer: q(6, 8, 10, 12, 16),
        chickenPerPlayer: q(0, 0, 2, 4, 8),
      },
      tc15TileReachable: {
        goldPresenceRatio: ratio(210, 240),
        stonePresenceRatio: ratio(180, 240),
        woodlinePresenceRatio: ratio(236, 240),
        shoreFishPresenceRatio: ratio(150, 240),
        nearestGoldTiles: q(4, 6, 9, 13, 15),
        nearestStoneTiles: q(4, 7, 10, 14, 15),
        nearestWoodlineTiles: q(2, 4, 6, 10, 14),
        nearestShoreFishTiles: q(3, 5, 8, 12, 15),
      },
      civBonusCaveatZh: '自然排位样本包含西班牙造速等文明差异。',
      provenance: seedProv(),
    },
  };
  delete m.roleSiteDistances;
  delete m.goldExposureStats;
  delete m.elevationProfile;
  delete m.enclosureProfile;
  delete m.goldPositionSamples;
  delete m.backGoldReference;
  return m;
}

function makeRichArena4v4AndBfModel() {
  const arena4 = structuredClone(getMapPhysicalModel('arena', '4v4')!);
  arena4.distances = {
    ...arena4.distances,
    ownTcToEnemyWallTiles: makeCalibratedMetric('arena', { min: 70, typical: 82, max: 96 }, q(65, 70, 82, 96, 108)),
    siteDeerFromTcTiles: makeCalibratedMetric('arena', { min: 12, typical: 16, max: 20 }, q(10, 12, 16, 20, 24)),
    secondWoodFromTcTiles: makeCalibratedMetric('arena', { min: 10, typical: 13, max: 17 }, q(8, 10, 13, 17, 21)),
    siteChickenFromTcTiles: {
      status: 'known',
      range: { min: 9, typical: 13, max: 18 },
      unit: 'tiles',
      measurementBasis: 'straight_line_lower_bound',
      samples: {
        version: 'DE Update 188329',
        matchIds: [],
        manifestMapId: 'arena',
        sampleMatchCount: 14,
        observedCount: 28,
        isMultiSeedCalibrated: false,
        measurementNoteZh: '仅 14 局刷新野鸡。',
        directions: [],
        quantiles: q(8, 9, 13, 18, 22),
      },
      provenance: estProv(),
    },
  };
  arena4.roleSiteDistances = {
    flank: { siteWoodFromTcTiles: makeCalibratedMetric('arena'), siteGoldFromTcTiles: makeCalibratedMetric('arena') },
    pocket: { siteWoodFromTcTiles: makeCalibratedMetric('arena'), siteStoneFromTcTiles: makeCalibratedMetric('arena') },
  };
  const baseRoutes = (arena4.spatialRoutes ?? []).filter(
    (r) => r.routeId !== 'pocket_to_ally_pocket_wall' && r.routeId !== 'pocket_to_ally_pocket_gate',
  );
  arena4.spatialRoutes = [
    ...baseRoutes,
    ...(
      [
        ['pocket_to_ally_pocket_wall', 'wall_or_gate', '己内家至友内家墙'],
        ['pocket_to_ally_pocket_gate', 'gate_only', '己内家至友内家门'],
      ] as const
    ).map(([routeId, endpointKind, labelZh]) => ({
      routeId,
      fromRole: 'pocket' as const,
      toRole: 'pocket' as const,
      relationKind: 'ally_adjacent' as const,
      endpointKind,
      labelZh,
      metric: makeCalibratedMetric('arena'),
    })),
  ];
  const secSlice = {
    sampleMatchCount: 30,
    observedCount: 120,
    sectorCounts: { forward: 36, side: 48, back: 36 },
    sectorRatios: { forward: 0.3, side: 0.4, back: 0.3 },
    axialProjectionQuantiles: { min: -15, p10: -9, p50: 0, p90: 9, max: 15 },
  };
  arena4.goldExposureStats = {
    sampleMatchCount: 30,
    observedCount: 240,
    isMultiSeedCalibrated: true,
    forwardCount: 110,
    backCount: 130,
    totalSpawns: 240,
    forwardRatio: 0.458,
    sectorCounts: { forward: 72, side: 96, back: 72 },
    sectorRatios: { forward: 0.3, side: 0.4, back: 0.3 },
    axialProjectionQuantiles: { min: -16, p10: -10, p50: -1, p90: 10, max: 16 },
    dualForwardGoldRatio: ratio(36, 240),
    mainStoneExposure: { sectorCounts: { forward: 60, side: 100, back: 80 }, totalSpawns: 240, forwardRatio: 0.25 },
    roleBreakdown: { flank: secSlice, pocket: { ...secSlice, awayFromCenterBackRatio: ratio(42, 120) } },
    axisDefinitionZh: '边家朝同侧敌边家轴，内家同步记背向地图中心轴。',
    provenance: seedProv(),
  };
  const elevContrast = { higherCount: 20, flatCount: 80, lowerCount: 20, totalSpawns: 120, higherRatio: 0.167, flatRatio: 0.667, lowerRatio: 0.167 };
  arena4.elevationProfile = {
    sampleMatchCount: 30,
    observedCount: 240,
    isMultiSeedCalibrated: true,
    base15TileSlopeRatio: q(0, 0.02, 0.08, 0.16, 0.25),
    mainGoldElevationContrast: { higherCount: 40, flatCount: 160, lowerCount: 40, totalSpawns: 240, higherRatio: 0.167, flatRatio: 0.667, lowerRatio: 0.167 },
    tcLocalMaxDeficitTiles: q(0, 0, 1, 2, 3),
    midfieldMaxElevationRange: q(0, 1, 2, 3, 4),
    roleBreakdown: {
      flank: {
        sampleMatchCount: 30,
        observedCount: 120,
        base15TileSlopeRatio: q(0, 0.02, 0.08, 0.16, 0.25),
        mainGoldElevationContrast: elevContrast,
        tcLocalMaxDeficitTiles: q(0, 0, 1, 2, 3),
      },
    },
    provenance: seedProv(),
  };
  const encBase = {
    frontMainGoldNearestWallExt: q(5, 6, 8, 11, 14),
    nonFrontMainGoldNearestWallExt: q(8, 10, 15, 22, 26),
    frontMainGoldEnemyGateWallExt: q(6, 7, 9, 13, 17),
    mainStoneNearestWallExt: q(5, 7, 10, 15, 20),
    frontGoldWithin8Ratio: ratio(40, 100),
    frontGoldWithin10Ratio: ratio(75, 100),
    mainGoldSpilloverRatio: ratio(0, 240),
    secondaryGoldSpilloverRatio: ratio(6, 240),
    mainStoneSpilloverRatio: ratio(3, 240),
    insideWoodlineCount: q(2, 3, 4, 6, 8),
    insideTreeTiles: q(40, 60, 95, 130, 170),
  };
  arena4.enclosureProfile = {
    sampleMatchCount: 30,
    observedCount: 240,
    isMultiSeedCalibrated: true,
    ...encBase,
    outsideThirdGoldToWallExt: q(3, 4, 6, 10, 14),
    outsideThirdGoldToOwnGate: q(4, 6, 10, 16, 22),
    relicSplit1v1: { split32Ratio: ratio(18, 30), split41Ratio: ratio(10, 30), split50Ratio: ratio(2, 30) },
    roleBreakdown: { pocket: { sampleMatchCount: 30, observedCount: 120, ...encBase } },
    provenance: seedProv(),
  };
  const openBase = {
    blockedSectorRatio: q(0.1, 0.2, 0.35, 0.5, 0.65),
    maxContiguousOpenArcDeg: q(45, 75, 120, 180, 240),
    firstWoodlineTiles: q(6, 8, 11, 15, 19),
    secondWoodlineTiles: q(10, 13, 17, 22, 28),
    backWoodlinePresenceRatio: ratio(190, 240),
    baseCliffPresenceRatio: ratio(60, 240),
  };
  arena4.opennessProfile = {
    sampleMatchCount: 30,
    observedCount: 240,
    isMultiSeedCalibrated: true,
    ringInnerTiles: 10,
    ringOuterTiles: 20,
    sectorCount: 72,
    ...openBase,
    huntBranchSplit: {
      deerRatio: ratio(120, 240),
      chickenRatio: ratio(120, 240),
      deerDistanceTiles: q(10, 12, 16, 20, 24),
      chickenDistanceTiles: q(8, 10, 13, 17, 20),
    },
    roleBreakdown: { flank: { sampleMatchCount: 30, observedCount: 120, ...openBase } },
    provenance: seedProv(),
  };
  arena4.chokepointProfile = {
    sampleMatchCount: 30,
    observedCount: 60,
    isMultiSeedCalibrated: true,
    noiseTreeIslandMinKeepTiles: 16,
    channelCount: q(1, 1, 1, 2, 3),
    extraChannelOccurrenceRatio: ratio(12, 60),
    mainChokeWidthTiles: q(4, 5, 7, 11, 16),
    sideChokeWidthTiles: q(3, 3, 5, 8, 10),
    widthBucketRatios: { narrowLe6: ratio(25, 72), medium7To12: ratio(37, 72), wideGt12: ratio(10, 72) },
    chokePositionBias: q(0.2, 0.32, 0.45, 0.49, 0.5),
    detourRatio: q(1.05, 1.12, 1.24, 1.45, 1.72),
    thinForestWallTiles: q(4, 6, 10, 15, 22),
    homePondPresenceRatio: ratio(168, 240),
    shoreFishPerPond: q(3, 4, 6, 8, 10),
    regularBoarCount: q(2, 2, 2, 2, 2),
    extraBoarCount: q(0, 0, 1, 3, 5),
    corridorWolfCount: q(0, 1, 2, 4, 6),
    allyFlankPocketConnectedRatio: ratio(114, 120),
    revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 30 },
    provenance: seedProv(),
  };

  const bf4 = structuredClone(getMapPhysicalModel('arena', '4v4')!);
  bf4.mapId = 'black-forest';
  bf4.name = '黑森林';
  bf4.en = 'Black Forest';
  bf4.topology.enclosedKind = 'forest_choke';
  for (const metric of Object.values(bf4.distances)) {
    if (metric?.status === 'known' && metric.samples?.manifestMapId) {
      metric.samples = { ...metric.samples, manifestMapId: 'black-forest' };
    }
  }
  delete bf4.roleSiteDistances;
  const bfRoutes = [
    ['flank_to_direct_enemy_choke', 'flank', 'flank', 'direct_enemy'],
    ['flank_to_cross_enemy_choke', 'flank', 'flank', 'cross_enemy'],
    ['flank_to_ally_flank_choke', 'flank', 'flank', 'ally_opposite_side'],
    ['flank_to_ally_pocket_choke', 'flank', 'pocket', 'ally_adjacent'],
    ['pocket_to_ally_same_flank_choke', 'pocket', 'flank', 'ally_same_side'],
    ['pocket_to_ally_opposite_flank_choke', 'pocket', 'flank', 'ally_opposite_side'],
    ['pocket_to_ally_pocket_choke', 'pocket', 'pocket', 'ally_adjacent'],
    ['pocket_to_direct_enemy_pocket_choke', 'pocket', 'pocket', 'direct_enemy'],
    ['pocket_to_same_enemy_flank_choke', 'pocket', 'flank', 'direct_enemy'],
    ['pocket_to_opposite_enemy_flank_choke', 'pocket', 'flank', 'cross_enemy'],
  ] as const;
  bf4.spatialRoutes = bfRoutes.map(([routeId, fromRole, toRole, relationKind]) => ({
    routeId,
    fromRole,
    toRole,
    relationKind,
    endpointKind: 'choke_corridor' as const,
    labelZh: routeId,
    metric: makeCalibratedMetric('black-forest'),
  }));
  return { arena4, bf4 };
}

describe('Issue 1994：新 Schema v2 扩展、6 类 Profile、0-TC 游牧与分位校验分级', () => {
  it('正向全通：既有 5 条记录零回归 + 新 6 类 Profile、52 路线、角色分层与 0-TC 游牧全过 Ajv strict 与解析校验', () => {
    expect(MULTI_SEED_MIN_MATCHES).toBe(30);
    expect(validateDocument('data/game/mapModels.json', MAP_MODELS_DATA).valid).toBe(true);
    const { arena4, bf4 } = makeRichArena4v4AndBfModel();
    const doc = { meta: MAP_MODELS_DATA.meta, maps: [getMapPhysicalModel('arena', '1v1')!, arena4, bf4, makeNomad4v4Model()] };
    const res = validateDocument('data/game/mapModels.json', doc);
    expect(res.valid, res.problems.map((p) => `${p.path}: ${p.message}`).join('\n')).toBe(true);
    expect(parseMapModelsData(doc).maps).toHaveLength(4);
  });

  it('负向 fail-closed：29 局 seed_measured、非法角色、绕行<1、路线越界、0-TC 错配与贴脸倒置全拒收', () => {
    const { arena4 } = makeRichArena4v4AndBfModel();
    const nomad4 = makeNomad4v4Model();
    const wrap = (m: MapPhysicalModel) => ({ meta: MAP_MODELS_DATA.meta, maps: [m] });

    const m29 = structuredClone(arena4);
    m29.distances.ownTcToEnemyWallTiles = {
      ...makeCalibratedMetric('arena'),
      samples: { ...makeCalibratedMetric('arena').samples, sampleMatchCount: 29, isMultiSeedCalibrated: false },
    };
    expect(() => parseMapModelsData(wrap(m29))).toThrow(/seed_measured/);

    const p29 = structuredClone(arena4);
    p29.enclosureProfile = { ...arena4.enclosureProfile!, sampleMatchCount: 29, isMultiSeedCalibrated: false };
    expect(() => parseMapModelsData(wrap(p29))).toThrow(/seed_measured/);

    const badRole = structuredClone(arena4);
    badRole.roleSiteDistances = { solo: { siteWoodFromTcTiles: makeCalibratedMetric('arena') } };
    expect(() => parseMapModelsData(wrap(badRole))).toThrow(/可用角色/);

    const badRoleMetric = structuredClone(arena4);
    badRoleMetric.roleSiteDistances = { flank: { siteWoodFromTcTiles: { ...makeCalibratedMetric('arena'), detourRatio: q(0.95, 1.0, 1.1, 1.2, 1.3) } } };
    expect(() => parseMapModelsData(wrap(badRoleMetric))).toThrow(/绕行倍率/);

    const bad3v3 = structuredClone(getMapPhysicalModel('arena', '3v3')!);
    bad3v3.spatialRoutes = [...(bad3v3.spatialRoutes ?? []), { ...arena4.spatialRoutes![arena4.spatialRoutes!.length - 2]!, labelZh: '非法3v3' }];
    expect(() => parseMapModelsData(wrap(bad3v3))).toThrow(/4v4/);

    const nomad1 = structuredClone(nomad4);
    nomad1.matchSize = '1v1';
    nomad1.playerCount = 2;
    nomad1.sizePreset = 'tiny';
    nomad1.topology.widthTiles = 120;
    nomad1.topology.heightTiles = 120;
    nomad1.teamLayout = { ...nomad1.teamLayout, playersPerTeam: 1, mapScaleSideFactor: 1.2 };
    nomad1.nomadProfile = { ...nomad1.nomadProfile!, actualGridDimensionTiles: 126 };
    expect(() => parseMapModelsData(wrap(nomad1))).toThrow(/1v1 禁止/);

    const badNomadTc = structuredClone(nomad4);
    badNomadTc.startingAssets.townCenterCount = 1;
    expect(validateDocument('data/game/mapModels.json', wrap(badNomadTc)).valid).toBe(false);
    expect(() => parseMapModelsData(wrap(badNomadTc))).toThrow(/townCenterCount/);

    const badNomadGrid = structuredClone(nomad4);
    badNomadGrid.nomadProfile = { ...badNomadGrid.nomadProfile!, actualGridDimensionTiles: 220 };
    expect(() => parseMapModelsData(wrap(badNomadGrid))).toThrow(/actualGridDimensionTiles/);

    const badCloseDrop = structuredClone(nomad4);
    badCloseDrop.nomadProfile = {
      ...badCloseDrop.nomadProfile!,
      closeDropRates: { ...badCloseDrop.nomadProfile!.closeDropRates, under18PlayerRatio: ratio(60, 240), under25PlayerRatio: ratio(40, 240) },
    };
    expect(() => parseMapModelsData(wrap(badCloseDrop))).toThrow(/<18/);

    const badArenaTc0 = structuredClone(getMapPhysicalModel('arena', '1v1')!);
    badArenaTc0.startingAssets.townCenterCount = 0;
    expect(validateDocument('data/game/mapModels.json', wrap(badArenaTc0)).valid).toBe(false);
    expect(() => parseMapModelsData(wrap(badArenaTc0))).toThrow(/townCenterCount/);

    const badClusters = structuredClone(getMapPhysicalModel('arena', '1v1')!);
    badClusters.zones.inside.gold = { ...badClusters.zones.inside.gold, clusters: [] };
    expect(() => parseMapModelsData(wrap(badClusters))).toThrow(/clusters/);
  });
});
