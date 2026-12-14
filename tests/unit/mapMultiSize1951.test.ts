import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import {
  getMapAvailableMatchSizes,
  getMapModelsForMap,
  getMapPhysicalModel,
  hasMultiSizeMapModels,
  MAP_MODEL_BY_ID,
  MAP_MODELS,
  MAP_MODELS_ALL,
  MAP_MODELS_DATA,
  parseMapModelsData,
} from '../../src/data/mapModels';
import { MODELED_BUILD_MAPS, SANDBOX_FULL_PLAN_MAP_IDS } from '../../src/domain/buildMapEnv';
import { resolveSandboxMapCapability } from '../../src/domain/sandboxMapCapability';
import { summarizeZoneResources } from '../../src/domain/mapModel';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { computeReplayMetricRange, generateRingTopologySlots, getSpatialRoute, getSpatialRoutes } from '../../src/domain/mapSpatial';

function independentMedianRange(tiles: readonly number[]): { min: number; typical: number; max: number } {
  const s = [...tiles].sort((a, b) => a - b);
  const n = s.length;
  const med = n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
  return { min: s[0]!, typical: Math.round(med * 100) / 100, max: s[n - 1]! };
}

function makeOpenArabia1v1Model(): MapPhysicalModel {
  const base = structuredClone(getMapPhysicalModel('arena', '1v1')!);
  const unkDist = (reason: string) => ({
    status: 'unknown' as const,
    range: null,
    unit: 'tiles' as const,
    reason,
    provenance: {
      kind: 'unknown' as const,
      version: 'DE Update 188329',
      sourceRef: 'unmeasured',
      unit: 'tiles',
      conditions: '开放图模拟占位',
      summary: '开放图未测字段保持未知占位。',
    },
  });
  const openModel: MapPhysicalModel = {
    ...base,
    mapId: 'open-test-map',
    name: '开放测试图',
    en: 'Open Test Map',
    teamLayout: {
      teamCount: 2,
      playersPerTeam: 1,
      flanksPerTeam: 0,
      pocketsPerTeam: 0,
      availableRoles: ['solo'],
      defaultRole: 'solo',
      mapScaleSideFactor: 1.2,
      provenance: base.teamLayout.provenance,
    },
    topology: {
      ...base.topology,
      enclosedKind: 'open',
      wallThicknessTiles: 0,
      scriptWallRadiusTiles: { value: 0, isWalkableDistance: false, provenance: base.topology.scriptWallRadiusTiles.provenance },
      backForestCuttable: false,
    },
    startingAssets: {
      ...base.startingAssets,
      initialPresetWall: false,
      presetWallBuildingId: null,
      initialPresetGate: false,
      presetGateBuildingId: null,
      freeEarlyEnclosure: false,
    },
    zones: {
      ...base.zones,
      inside: {
        ...base.zones.inside,
        naturalFood: {
          sheep: base.zones.inside.naturalFood.sheep,
          boar: base.zones.inside.naturalFood.boar,
          berries: base.zones.inside.naturalFood.berries,
          deer: base.zones.inside.naturalFood.deer,
        },
      },
      center: {
        relicCount: 5,
        relicMinDistanceFromPlayerTiles: 32,
        relicProvenance: base.zones.center.relicProvenance,
        relicPlacementNote: '开放图 5 件圣物占位说明。',
        hasNeutralExpansionMines: true,
        neutralMinesNote: '开放图中场公共矿占位说明。',
      },
    },
    distances: {
      mainGoldToWallTiles: unkDist('开放图无预置石墙。'),
      mainStoneToWallTiles: unkDist('开放图无预置石墙。'),
      tcToFrontWallTiles: unkDist('开放图无预置石墙。'),
      tcToOwnGateTiles: unkDist('开放图无预置城门。'),
      ownGateToEnemyGateTiles: unkDist('开放图无预置城门。'),
      ownGateToEnemyGateOnlyTiles: unkDist('开放图无预置城门。'),
      ownTcToEnemyWallTiles: unkDist('开放图无预置石墙。'),
      forwardWorkshopToEnemyWallTiles: unkDist('开放图未采样。'),
      ownGateToRelicNearestTiles: unkDist('开放图未采样。'),
      ownGateToRelicMedianTiles: unkDist('开放图未采样。'),
      ownGateToRelicFarthestTiles: unkDist('开放图未采样。'),
      siteGoldFromTcTiles: unkDist('开放图测试占位。'),
      siteStoneFromTcTiles: unkDist('开放图测试占位。'),
      siteWoodFromTcTiles: unkDist('开放图测试占位。'),
      siteBerriesFromTcTiles: unkDist('开放图测试占位。'),
      siteBoarFromTcTiles: unkDist('开放图测试占位。'),
    },
  };
  delete openModel.roleSiteDistances;
  delete openModel.spatialRoutes;
  delete openModel.goldPositionSamples;
  delete openModel.backGoldReference;
  delete openModel.goldExposureStats;
  delete openModel.elevationProfile;
  delete openModel.enclosureProfile;
  return openModel;
}

describe('Issue 1951 AC1：Schema v2、四规模排位强约束与全量 fail-closed 拒收', () => {
  it('真实 mapModels.json 通过 Schema v2 与 data_sources 锚点对齐，竞技场四档参数逐项精确', () => {
    const validation = validateDocument('data/game/mapModels.json', MAP_MODELS_DATA);
    expect(validation.valid).toBe(true);
    expect(validation.problems).toEqual([]);
    expect(MAP_MODELS_DATA.meta.schemaVersion).toBe(2);

    const sources = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as {
      sources: { dat: { sha256: string; commit: string } };
    };
    expect(MAP_MODELS_DATA.meta.datAnchor.sha256).toBe(sources.sources.dat.sha256);
    expect(MAP_MODELS_DATA.meta.datAnchor.commit).toBe(sources.sources.dat.commit);
    expect(MAP_MODELS_ALL).toHaveLength(16);
    expect(getMapModelsForMap('arabia')).toHaveLength(4);
    expect(getMapModelsForMap('nomad')).toHaveLength(4);
    expect(getMapModelsForMap('black-forest')).toHaveLength(4);

    const expected = [
      ['1v1', 2, 'tiny', 120, 1.2, 45.6, 5, 14.4, 7.2, 2],
      ['2v2', 4, 'medium', 168, 1.68, 63.84, 7, 20.16, 10.08, 4],
      ['3v3', 6, 'normal', 200, 2, 76, 8, 24, 12, 6],
      ['4v4', 8, 'large', 220, 2.2, 83.6, 9, 26.4, 13.2, 8],
    ] as const;

    for (const [size, players, preset, side, factor, ringR, relics, rSpace, rEdge, neutralClusters] of expected) {
      const m = getMapPhysicalModel('arena', size)!;
      expect(m).toBeDefined();
      expect(m.playerCount).toBe(players);
      expect(m.sizePreset).toBe(preset);
      expect(m.topology.widthTiles).toBe(side);
      expect(m.topology.heightTiles).toBe(side);
      expect(m.teamLayout.mapScaleSideFactor).toBe(factor);
      expect(m.teamLayout.nominalSpawnRingRadiusTiles).toBe(ringR);
      expect(m.zones.center.relicCount).toBe(relics);
      expect(m.zones.center.relicTempMinSpacingTiles).toBe(rSpace);
      expect(m.zones.center.relicMinEdgeDistanceTiles).toBe(rEdge);
      expect(m.zones.center.neutralMinesClustersPerResource).toBe(neutralClusters);
    }
  });

  it('全部负向畸形输入均 fail-closed 拒收（重复键、尺寸失配、角色缺失、倒置区间、篡改中位数、早标多种子、泄露内参）', () => {
    const clone = () => structuredClone(MAP_MODELS_DATA) as unknown as Record<string, unknown>;

    // 1. 复合主键重复
    const dup = clone() as { maps: unknown[] };
    dup.maps.push(structuredClone(dup.maps[1]));
    expect(() => parseMapModelsData(dup)).toThrow(/重复/);

    // 2. 4v4 配 huge 或 240 边长
    const huge4v4 = clone() as { maps: { matchSize: string; sizePreset: string }[] };
    huge4v4.maps.find((m) => m.matchSize === '4v4')!.sizePreset = 'huge';
    expect(() => parseMapModelsData(huge4v4)).toThrow(/数据.*校验/);

    const side240 = clone() as { maps: { matchSize: string; topology: { widthTiles: number; heightTiles: number } }[] };
    const m4Side = side240.maps.find((m) => m.matchSize === '4v4')!;
    m4Side.topology.widthTiles = 240;
    m4Side.topology.heightTiles = 240;
    expect(() => parseMapModelsData(side240)).toThrow(/数据.*校验/);

    // 3. 2v2 配 playerCount 6
    const bad2v2Players = clone() as { maps: { matchSize: string; playerCount: number }[] };
    bad2v2Players.maps.find((m) => m.matchSize === '2v2')!.playerCount = 6;
    expect(() => parseMapModelsData(bad2v2Players)).toThrow(/数据.*校验/);

    // 4. 3v3 缺 pocket
    const missingPocket = clone() as { maps: { matchSize: string; teamLayout: { availableRoles: string[] } }[] };
    missingPocket.maps.find((m) => m.matchSize === '3v3')!.teamLayout.availableRoles = ['flank'];
    expect(() => parseMapModelsData(missingPocket)).toThrow(/数据.*校验/);

    // 5. schemaVersion 1 拒绝
    const v1 = clone() as { meta: { schemaVersion: number } };
    v1.meta.schemaVersion = 1;
    expect(() => parseMapModelsData(v1)).toThrow(/数据.*校验/);

    // 6. 1v1 spatialRoutes 区间倒置（P2-2 统一 assertDistanceMetric）
    const invRoute = clone() as { maps: { spatialRoutes: { metric: { range: { min: number; typical: number; max: number } } }[] }[] };
    invRoute.maps[0]!.spatialRoutes[0]!.metric.range = { min: 45, typical: 38, max: 42 };
    expect(() => parseMapModelsData(invRoute)).toThrow(/min <= typical <= max/);

    // 7. 非正样本值拒绝
    const nonPosSample = clone() as { maps: { distances: { ownGateToEnemyGateTiles: { samples: { directions: { labelZh: string; tiles: number }[] } } } }[] };
    nonPosSample.maps[0]!.distances.ownGateToEnemyGateTiles.samples.directions = [{ labelZh: 'P1 至 P2', tiles: 0 }];
    expect(() => parseMapModelsData(nonPosSample)).toThrow(/数据.*校验/);

    // 8. ownTcToEnemyWallTiles 无独立样本时合成求和失配
    const badSum = clone() as {
      maps: { matchSize: string; distances: { ownTcToEnemyWallTiles: { range: { typical: number }; samples?: unknown; provenance: { kind: string; assumptions?: string[] } } } }[];
    };
    const m4Sum = badSum.maps.find((m) => m.matchSize === '4v4')!.distances.ownTcToEnemyWallTiles;
    delete m4Sum.samples;
    m4Sum.provenance.kind = 'modeled_estimate';
    m4Sum.provenance.assumptions = ['合成两段直加回归夹具'];
    m4Sum.range.typical = 40;
    expect(() => parseMapModelsData(badSum)).toThrow(/ownTcToEnemyWallTiles/);

    // 9. backGoldReference 隔墙距失配（独立夹具保持校验器覆盖）
    const badBg = clone() as { maps: Record<string, unknown>[] };
    badBg.maps[2]!.backGoldReference = {
      status: 'unknown',
      range: null,
      unit: 'tiles',
      reason: '夹具测试',
      wallThicknessTiles: 1,
      sample: {
        version: 'DE Update 188329',
        matchId: '525588965',
        playerLabelZh: 'P5',
        nearestSideWallTiles: 8.06,
        enemyFacingGateWallTiles: 31.3,
        nearestSideWallAcrossTiles: 12,
        enemyFacingGateWallAcrossTiles: 32.3,
        noteZh: '夹具测试',
      },
      provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'fixture', unit: 'tiles', conditions: '夹具', summary: '夹具' },
    };
    expect(() => parseMapModelsData(badBg)).toThrow(/backGoldReference/);

    // 10. goldPositionSamples 符号冲突与隔墙距失配（独立夹具保持校验器覆盖）
    const makeClosedGoldFixture = (classification: string, across: number) => ({
      status: 'unknown',
      unit: 'tiles',
      wallThicknessTiles: 1,
      version: 'DE Update 188329',
      matchId: '525588965',
      sampleMatchCount: 1,
      isMultiSeedCalibrated: false,
      reason: '夹具测试',
      axisNoteZh: '夹具轴向说明',
      samples: [
        {
          slot: 'P1',
          role: 'flank',
          referenceOpponentSlot: 'P2',
          centroid: { x: 40, y: 40 },
          axialProjectionTiles: -5.2,
          classification,
          nearestOwnWallOrGateTiles: 10,
          enemyFacingGateWallTiles: 25,
          nearestOwnWallOrGateAcrossTiles: 11,
          enemyFacingGateWallAcrossTiles: across,
        },
      ],
      provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'fixture', unit: 'tiles', conditions: '夹具', summary: '夹具' },
    });
    const badGoldSign = clone() as { maps: Record<string, unknown>[] };
    badGoldSign.maps[1]!.goldPositionSamples = makeClosedGoldFixture('forward', 26);
    expect(() => parseMapModelsData(badGoldSign)).toThrow(/符号冲突/);

    const badGoldAcross = clone() as { maps: Record<string, unknown>[] };
    badGoldAcross.maps[3]!.goldPositionSamples = makeClosedGoldFixture('back', 99);
    expect(() => parseMapModelsData(badGoldAcross)).toThrow(/隔墙距离/);

    // 11. modeled_estimate 缺 assumptions（构建期 Schema 拒收）
    const noAssump = clone() as { maps: { distances: { forwardWorkshopToEnemyWallTiles: { provenance: Record<string, unknown> } } }[] };
    delete noAssump.maps[0]!.distances.forwardWorkshopToEnemyWallTiles.provenance.assumptions;
    expect(validateDocument('data/game/mapModels.json', noAssump).valid).toBe(false);

    // 12. 团战未校准单局路线 typical 偏离样本中位数（独立夹具保持 Tier A 守卫）
    const tamperedMedian = clone() as {
      maps: { matchSize: string; spatialRoutes: { metric: Record<string, unknown> }[] }[];
    };
    const r4Metric = tamperedMedian.maps.find((m) => m.matchSize === '4v4')!.spatialRoutes[0]!.metric;
    r4Metric.provenance = {
      kind: 'modeled_estimate',
      version: 'DE Update 188329',
      sourceRef: 'fixture',
      unit: 'tiles',
      conditions: '单局夹具',
      summary: '单局夹具',
      assumptions: ['单局夹具'],
    };
    r4Metric.range = { min: 20, typical: 21, max: 30 };
    r4Metric.samples = {
      version: 'DE Update 188329',
      matchIds: ['525588965'],
      sampleMatchCount: 1,
      isMultiSeedCalibrated: false,
      measurementNoteZh: '单局夹具',
      directions: [
        { matchId: '525588965', fromSlot: 'P1', toSlot: 'P2', labelZh: 'P1 至 P2', tiles: 20 },
        { matchId: '525588965', fromSlot: 'P2', toSlot: 'P1', labelZh: 'P2 至 P1', tiles: 30 },
      ],
    };
    delete r4Metric.walkableCompanion;
    expect(() => parseMapModelsData(tamperedMedian)).toThrow(/样本确定性推导值/);

    // 13. 未满 30 局标多种子校准
    const earlyCal = clone() as { maps: { matchSize: string; spatialRoutes: { metric: { samples: { sampleMatchCount: number; isMultiSeedCalibrated: boolean } } }[] }[] };
    const r3Samples = earlyCal.maps.find((m) => m.matchSize === '3v3')!.spatialRoutes[0]!.metric.samples;
    r3Samples.sampleMatchCount = 29;
    r3Samples.isMultiSeedCalibrated = true;
    expect(() => parseMapModelsData(earlyCal)).toThrow(/30/);

    // 14. publicText 泄露 SHA / 内部路径（构建期 Schema 拒收）
    const leakSha = clone() as { maps: { matchSize: string; zones: { center: { neutralMinesNote: string } } }[] };
    leakSha.maps.find((m) => m.matchSize === '2v2')!.zones.center.neutralMinesNote = '详见 SHA256: a128a11d75';
    expect(validateDocument('data/game/mapModels.json', leakSha).valid).toBe(false);

    const leakPath = clone() as { maps: { matchSize: string; zones: { center: { relicPlacementNote: string } } }[] };
    leakPath.maps.find((m) => m.matchSize === '4v4')!.zones.center.relicPlacementNote = '见 data/game/mapModels.json';
    expect(validateDocument('data/game/mapModels.json', leakPath).valid).toBe(false);
  });
});

describe('Issue 1951 AC2：复合键查表语义与 1v1 全链路绝对隔离', () => {
  it('默认查 1v1、显式按规模精准查询、缺失与非法规模/原型链键不回退，MAP_MODELS 与 MODELED_BUILD_MAPS 严格仅含 1v1', () => {
    const arena1v1 = getMapPhysicalModel('arena');
    expect(arena1v1).toBe(getMapPhysicalModel('arena', '1v1'));
    expect(arena1v1?.matchSize).toBe('1v1');
    expect(getMapPhysicalModel('arena', '2v2')?.matchSize).toBe('2v2');
    expect(getMapPhysicalModel('arena', '3v3')?.matchSize).toBe('3v3');
    expect(getMapPhysicalModel('arena', '4v4')?.matchSize).toBe('4v4');

    expect(getMapPhysicalModel('arabia', '4v4')?.matchSize).toBe('4v4');
    expect(getMapPhysicalModel('black-forest', '4v4')?.matchSize).toBe('4v4');
    expect(getMapPhysicalModel('islands', '4v4')).toBeUndefined();
    expect(getMapPhysicalModel('arena', '5v5' as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('arena', '' as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('arena', null as unknown as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('toString')).toBeUndefined();
    expect(getMapPhysicalModel('__proto__')).toBeUndefined();
    expect(getMapPhysicalModel('constructor', '4v4')).toBeUndefined();

    expect(getMapAvailableMatchSizes('arena')).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(hasMultiSizeMapModels('arena')).toBe(true);
    expect(getMapModelsForMap('arena').map((m) => m.matchSize)).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(getMapAvailableMatchSizes('arabia')).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(hasMultiSizeMapModels('arabia')).toBe(true);
    expect(getMapModelsForMap('arabia')).toHaveLength(4);
    expect(getMapAvailableMatchSizes('black-forest')).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(hasMultiSizeMapModels('black-forest')).toBe(true);
    expect(getMapModelsForMap('black-forest')).toHaveLength(4);
    expect(getMapAvailableMatchSizes('islands')).toEqual([]);
    expect(getMapAvailableMatchSizes('__proto__')).toEqual([]);
    expect(getMapModelsForMap('islands')).toEqual([]);

    expect(MAP_MODELS).toHaveLength(4);
    expect(MAP_MODELS.map((m) => m.mapId)).toEqual(['arena', 'arabia', 'nomad', 'black-forest']);
    expect(MAP_MODELS.every((m) => m.matchSize === '1v1')).toBe(true);
    expect(MAP_MODELS[0]!.mapId).toBe('arena');
    expect(MAP_MODELS[0]!.matchSize).toBe('1v1');
    expect(MODELED_BUILD_MAPS).toHaveLength(2);
    expect(MODELED_BUILD_MAPS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
    expect([...SANDBOX_FULL_PLAN_MAP_IDS]).toEqual(['arena', 'arabia']);
    expect(MODELED_BUILD_MAPS[0]!.matchSize).toBe('1v1');
    expect(MAP_MODEL_BY_ID['arena']!.matchSize).toBe('1v1');
    expect([
      resolveSandboxMapCapability('arena', '1v1').kind,
      resolveSandboxMapCapability('arabia', '1v1').kind,
      resolveSandboxMapCapability('black-forest', '1v1').kind,
      resolveSandboxMapCapability('nomad', '1v1').kind,
    ]).toEqual(['full_plan', 'full_plan', 'single_match_trial', 'nomad_first_vil_trial']);

    // 1v1 升级为 ≥30 局官方排位实测分位 + 可通行伴随，旧单局字段清空
    const g2w = arena1v1!.distances.ownGateToEnemyGateTiles;
    expect(g2w.status === 'known' && g2w.samples?.isMultiSeedCalibrated).toBe(true);
    expect(g2w.status === 'known' && (g2w.samples?.sampleMatchCount ?? 0)).toBeGreaterThanOrEqual(30);
    expect(g2w.status === 'known' && g2w.walkableCompanion?.algorithm).toBe('weighted_8dir_no_squeeze');
    expect(arena1v1!.backGoldReference).toBeUndefined();
    expect(arena1v1!.goldPositionSamples).toBeUndefined();
    expect(arena1v1!.enclosureProfile?.isMultiSeedCalibrated).toBe(true);
    expect(arena1v1!.enclosureProfile?.relicSplit1v1).toBeDefined();
  });
});

describe('Issue 1951 / Issue 1995 AC3：46 条团战路段 30+ 局校准、资源守恒与未测项零编造', () => {
  it('全部 46 条团战路段（含 4v4 双内家互援）均达 ≥30 局多种子校准、严格对齐分位并配可通行伴随', () => {
    expect(computeReplayMetricRange([13.6, 20, 22.2])).toEqual(independentMedianRange([13.6, 20, 22.2]));
    let teamRouteCount = 0;
    for (const size of ['2v2', '3v3', '4v4'] as const) {
      const model = getMapPhysicalModel('arena', size)!;
      const routes = getSpatialRoutes(model);
      teamRouteCount += routes.length;
      for (const route of routes) {
        expect(route.metric.status).toBe('known');
        if (route.metric.status !== 'known') continue;
        expect(route.metric.measurementBasis).toBe('straight_line_lower_bound');
        expect(route.metric.provenance.kind).toBe('seed_measured');
        expect(route.metric.samples?.manifestMapId).toBe('arena');
        expect(route.metric.samples?.isMultiSeedCalibrated).toBe(true);
        expect(route.metric.samples?.sampleMatchCount ?? 0).toBeGreaterThanOrEqual(30);
        const q = route.metric.samples!.quantiles!;
        expect(route.metric.range).toEqual({ min: q.p10, typical: q.p50, max: q.p90 });
        expect(route.metric.walkableCompanion?.algorithm).toBe('weighted_8dir_no_squeeze');
        expect(route.metric.walkableCompanion?.range.typical ?? 0).toBeGreaterThanOrEqual(route.metric.range.typical);
        expect(route.metric.walkableCompanion?.detourRatio?.min ?? 0).toBeGreaterThanOrEqual(1);
      }
    }
    expect(teamRouteCount).toBe(46);
  });

  it('锁定 4v4 双内家互援路线、四档 Profile 块、3v3/4v4 角色分层采集距、墙内资源守恒与团战诚实未知边界', () => {
    const m1 = getMapPhysicalModel('arena', '1v1')!;
    const m2 = getMapPhysicalModel('arena', '2v2')!;
    const m3 = getMapPhysicalModel('arena', '3v3')!;
    const m4 = getMapPhysicalModel('arena', '4v4')!;

    // 4v4 新增双内家互援路线（墙/门 + 城门）且 3v3 不含
    expect(getSpatialRoute(m4, 'pocket_to_ally_pocket_wall', 'pocket')?.metric.status).toBe('known');
    expect(getSpatialRoute(m4, 'pocket_to_ally_pocket_gate', 'pocket')?.metric.status).toBe('known');
    expect(getSpatialRoute(m3, 'pocket_to_ally_pocket_wall', 'pocket')).toBeUndefined();

    // 4v4 内家至同侧己边典型距离显著短于至异侧己边
    const r4SameW = getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'pocket')!;
    const r4OppW = getSpatialRoute(m4, 'pocket_to_ally_opposite_flank_wall', 'pocket')!;
    expect(r4SameW.metric.status === 'known' && r4OppW.metric.status === 'known' && r4SameW.metric.range.typical < r4OppW.metric.range.typical).toBe(true);

    // 全 4 档完成三大 Profile 块校准并移除旧单局字段
    for (const model of [m1, m2, m3, m4]) {
      expect(model.backGoldReference).toBeUndefined();
      expect(model.goldPositionSamples).toBeUndefined();
      expect(model.goldExposureStats?.isMultiSeedCalibrated).toBe(true);
      expect(model.goldExposureStats?.provenance.kind).toBe('seed_measured');
      expect(model.elevationProfile?.isMultiSeedCalibrated).toBe(true);
      expect(model.elevationProfile?.provenance.kind).toBe('seed_measured');
      expect(model.enclosureProfile?.isMultiSeedCalibrated).toBe(true);
      expect(model.enclosureProfile?.provenance.kind).toBe('seed_measured');
    }
    for (const model of [m3, m4]) {
      expect(model.roleSiteDistances?.flank?.siteWoodFromTcTiles?.status).toBe('known');
      expect(model.roleSiteDistances?.pocket?.siteGoldFromTcTiles?.status).toBe('known');
      expect(model.goldExposureStats?.roleBreakdown?.pocket?.awayFromCenterBackRatio).toBeDefined();
      expect(model.enclosureProfile?.roleBreakdown?.flank).toBeDefined();
      expect(model.enclosureProfile?.roleBreakdown?.pocket).toBeDefined();
    }

    // 竞技场四档单家墙内资源完全守恒
    for (const model of getMapModelsForMap('arena')) {
      const sheepSum = summarizeZoneResources(model, { herd: 'sheep' });
      const cowSum = summarizeZoneResources(model, { herd: 'cow' });
      expect(sheepSum.inside.gold.nominalAmount).toBe(8800);
      expect(sheepSum.inside.stone.nominalAmount).toBe(1750);
      expect(sheepSum.herdPreset).toMatchObject({ count: 8, grossFood: 800, netFoodTypical: 720 });
      expect(cowSum.herdPreset).toMatchObject({ count: 7, grossFood: 1050, netFoodTypical: 945 });
    }

    // 团战全量基础距离已实测升级，未实测项继续诚实保持 unknown
    for (const model of [m2, m3, m4]) {
      expect(model.distances.ownGateToRelicMedianTiles.status).toBe('known');
      expect(model.distances.siteWoodFromTcTiles.status).toBe('known');
      expect(model.distances.siteBerriesFromTcTiles.status).toBe('known');
      expect(model.distances.siteBoarFromTcTiles.status).toBe('known');
      expect(model.distances.siteDeerFromTcTiles?.status).toBe('known');
      expect(model.distances.forwardWorkshopToEnemyWallTiles.status).toBe('unknown');
      expect(model.topology.backForestCutDepthTiles.status).toBe('unknown');
      expect(model.topology.wallForestClosureRatio.status).toBe('unknown');
      expect(model.topology.gatePlacement.status).toBe('unknown');
      expect(model.zones.inside.wood.woodTotal.status).toBe('unknown');
      expect(model.zones.inside.gold.spilloverRatio?.status).toBe('unknown');
      expect(model.zones.inside.stone.spilloverRatio?.status).toBe('unknown');
    }
  });
});

describe('Issue 1951 AC5：开放图前向兼容（面向 Issue 1955 阿拉伯 1v1）', () => {
  it('模拟开放图 arabia:1v1 通过 Schema v2、解析器及空间/拓扑/行军全部入口安全降级', () => {
    const openArabia = makeOpenArabia1v1Model();
    const doc = { meta: structuredClone(MAP_MODELS_DATA.meta), maps: [...structuredClone(MAP_MODELS_DATA.maps), openArabia] };

    const validation = validateDocument('data/game/mapModels.json', doc);
    expect(validation.valid).toBe(true);
    expect(validation.problems).toEqual([]);
    const parsed = parseMapModelsData(doc);
    const openParsed = parsed.maps.find((m) => m.mapId === 'open-test-map')!;
    expect(openParsed.topology.enclosedKind).toBe('open');

    const topo = generateRingTopologySlots(openParsed);
    expect(topo.ringRadiusTiles).toBe(45.6);
    expect(topo.slots).toHaveLength(2);
    expect(topo.edges).toEqual([]);
    expect(getSpatialRoutes(openParsed)).toEqual([]);
    expect(getSpatialRoute(openParsed, 'solo_to_enemy_wall', 'solo')).toBeUndefined();
  });
});
