import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { loadCore, loadTrees } from '../../src/data';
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
import { MODELED_BUILD_MAPS } from '../../src/domain/buildMapEnv';
import { calculateSpatialRouteTravelTime, createMapAnalysisContext } from '../../src/domain/mapAnalysis';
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
      ...base.distances,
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
    },
  };
  delete openModel.spatialRoutes;
  delete openModel.goldPositionSamples;
  delete openModel.backGoldReference;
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
    expect(MAP_MODELS_ALL).toHaveLength(5);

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
    const nonPosSample = clone() as { maps: { distances: { ownGateToEnemyGateTiles: { samples: { directions: { tiles: number }[] } } } }[] };
    nonPosSample.maps[0]!.distances.ownGateToEnemyGateTiles.samples.directions[0]!.tiles = 0;
    expect(() => parseMapModelsData(nonPosSample)).toThrow(/数据.*校验/);

    // 8. ownTcToEnemyWallTiles 求和失配
    const badSum = clone() as { maps: { matchSize: string; distances: { ownTcToEnemyWallTiles: { range: { typical: number } } } }[] };
    badSum.maps.find((m) => m.matchSize === '4v4')!.distances.ownTcToEnemyWallTiles.range.typical = 40;
    expect(() => parseMapModelsData(badSum)).toThrow(/ownTcToEnemyWallTiles/);

    // 9. backGoldReference 隔墙距失配
    const badBg = clone() as { maps: { matchSize: string; backGoldReference: { sample: { nearestSideWallAcrossTiles: number } } }[] };
    badBg.maps.find((m) => m.matchSize === '3v3')!.backGoldReference.sample.nearestSideWallAcrossTiles = 12;
    expect(() => parseMapModelsData(badBg)).toThrow(/backGoldReference/);

    // 10. goldPositionSamples 符号冲突与隔墙距失配
    const badGoldSign = clone() as {
      maps: { matchSize: string; goldPositionSamples?: { samples: { classification: string; axialProjectionTiles: number }[] } }[];
    };
    badGoldSign.maps.find((m) => m.matchSize === '2v2')!.goldPositionSamples!.samples[0]!.classification = 'forward';
    expect(() => parseMapModelsData(badGoldSign)).toThrow(/符号冲突/);

    const badGoldAcross = clone() as {
      maps: { matchSize: string; goldPositionSamples?: { samples: { enemyFacingGateWallAcrossTiles: number }[] } }[];
    };
    badGoldAcross.maps.find((m) => m.matchSize === '4v4')!.goldPositionSamples!.samples[1]!.enemyFacingGateWallAcrossTiles = 99;
    expect(() => parseMapModelsData(badGoldAcross)).toThrow(/隔墙距离/);

    // 11. modeled_estimate 缺 assumptions（构建期 Schema 拒收）
    const noAssump = clone() as { maps: { matchSize: string; spatialRoutes: { metric: { provenance: Record<string, unknown> } }[] }[] };
    delete noAssump.maps.find((m) => m.matchSize === '2v2')!.spatialRoutes[0]!.metric.provenance.assumptions;
    expect(validateDocument('data/game/mapModels.json', noAssump).valid).toBe(false);

    // 12. 团战路线 typical 偏离样本中位数
    const tamperedMedian = clone() as { maps: { matchSize: string; spatialRoutes: { metric: { range: { typical: number } } }[] }[] };
    tamperedMedian.maps.find((m) => m.matchSize === '4v4')!.spatialRoutes[0]!.metric.range.typical = 20;
    expect(() => parseMapModelsData(tamperedMedian)).toThrow(/样本确定性推导值/);

    // 13. 未满 30 局标多种子校准
    const earlyCal = clone() as { maps: { matchSize: string; spatialRoutes: { metric: { samples: { isMultiSeedCalibrated: boolean } } }[] }[] };
    earlyCal.maps.find((m) => m.matchSize === '3v3')!.spatialRoutes[0]!.metric.samples.isMultiSeedCalibrated = true;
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

    expect(getMapPhysicalModel('arabia', '4v4')).toBeUndefined();
    expect(getMapPhysicalModel('arena', '5v5' as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('arena', '' as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('arena', null as unknown as MapMatchSize)).toBeUndefined();
    expect(getMapPhysicalModel('toString')).toBeUndefined();
    expect(getMapPhysicalModel('__proto__')).toBeUndefined();
    expect(getMapPhysicalModel('constructor', '4v4')).toBeUndefined();

    expect(getMapAvailableMatchSizes('arena')).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(hasMultiSizeMapModels('arena')).toBe(true);
    expect(getMapModelsForMap('arena').map((m) => m.matchSize)).toEqual(['1v1', '2v2', '3v3', '4v4']);
    expect(getMapAvailableMatchSizes('arabia')).toEqual(['1v1']);
    expect(getMapAvailableMatchSizes('black-forest')).toEqual([]);
    expect(getMapAvailableMatchSizes('__proto__')).toEqual([]);
    expect(hasMultiSizeMapModels('arabia')).toBe(false);
    expect(getMapModelsForMap('arabia')).toHaveLength(1);
    expect(getMapModelsForMap('black-forest')).toEqual([]);

    expect(MAP_MODELS).toHaveLength(2);
    expect(MAP_MODELS[0]!.mapId).toBe('arena');
    expect(MAP_MODELS[0]!.matchSize).toBe('1v1');
    expect(MODELED_BUILD_MAPS).toHaveLength(2);
    expect(MODELED_BUILD_MAPS[0]!.matchSize).toBe('1v1');
    expect(MAP_MODEL_BY_ID['arena']!.matchSize).toBe('1v1');

    // 1v1 既有校准数值零漂移
    expect(arena1v1!.distances.ownGateToEnemyGateTiles.status === 'known' && arena1v1!.distances.ownGateToEnemyGateTiles.range).toEqual({
      min: 34,
      typical: 38,
      max: 42,
    });
    expect(arena1v1!.distances.ownGateToEnemyGateOnlyTiles.status === 'known' && arena1v1!.distances.ownGateToEnemyGateOnlyTiles.range).toEqual({
      min: 34,
      typical: 40,
      max: 45,
    });
    expect(arena1v1!.distances.ownGateToRelicFarthestTiles.status === 'known' && arena1v1!.distances.ownGateToRelicFarthestTiles.range).toEqual({
      min: 39,
      typical: 49,
      max: 62,
    });
    expect(arena1v1!.backGoldReference?.sample.nearestSideWallTiles).toBe(17.46);
    expect(arena1v1!.backGoldReference?.sample.enemyFacingGateWallTiles).toBe(27);
  });
});

describe('Issue 1951 AC3：18 出生位实证反算验等、资源守恒与未测项零编造', () => {
  it('全部 44 条团战路段 range 严格等于样本确定性推导，且强标单局未多种子校准口径', () => {
    let teamRouteCount = 0;
    for (const size of ['2v2', '3v3', '4v4'] as const) {
      const model = getMapPhysicalModel('arena', size)!;
      const routes = getSpatialRoutes(model);
      teamRouteCount += routes.length;
      for (const route of routes) {
        expect(route.metric.status).toBe('known');
        if (route.metric.status !== 'known') continue;
        expect(route.metric.measurementBasis).toBe('straight_line_lower_bound');
        expect(route.metric.provenance.kind).toBe('modeled_estimate');
        expect(route.metric.samples?.sampleMatchCount).toBe(1);
        expect(route.metric.samples?.isMultiSeedCalibrated).toBe(false);
        const tiles = route.metric.samples!.directions.map((d) => d.tiles);
        expect(route.metric.range).toEqual(computeReplayMetricRange(tiles));
        expect(route.metric.range).toEqual(independentMedianRange(tiles));
      }
    }
    expect(teamRouteCount).toBe(44);
  });

  it('锁定关键边/内区分例、全 18 出生位前背金样本、四档墙内资源守恒与团战未知字段', () => {
    const m2 = getMapPhysicalModel('arena', '2v2')!;
    const m3 = getMapPhysicalModel('arena', '3v3')!;
    const m4 = getMapPhysicalModel('arena', '4v4')!;

    // 4v4 边家 P2→P1：墙/门 13.60 vs 纯门 22.20
    const r4FlankWall = getSpatialRoute(m4, 'flank_to_direct_enemy_wall', 'flank')!;
    const r4FlankGate = getSpatialRoute(m4, 'flank_to_direct_enemy_gate', 'flank')!;
    expect(r4FlankWall.metric.status === 'known' && r4FlankWall.metric.samples!.directions.find((d) => d.fromSlot === 'P2' && d.toSlot === 'P1')?.tiles).toBe(
      13.6,
    );
    expect(r4FlankGate.metric.status === 'known' && r4FlankGate.metric.samples!.directions.find((d) => d.fromSlot === 'P2' && d.toSlot === 'P1')?.tiles).toBe(
      22.2,
    );

    // 4v4 内家 P3→同侧 P1 (23.00 / 23.77) vs 异侧 P7 (64.47 / 67.12)
    const r4SameW = getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'pocket')!;
    const r4SameG = getSpatialRoute(m4, 'pocket_to_ally_same_flank_gate', 'pocket')!;
    const r4OppW = getSpatialRoute(m4, 'pocket_to_ally_opposite_flank_wall', 'pocket')!;
    const r4OppG = getSpatialRoute(m4, 'pocket_to_ally_opposite_flank_gate', 'pocket')!;
    expect(r4SameW.metric.status === 'known' && r4SameW.metric.samples!.directions.find((d) => d.fromSlot === 'P3' && d.toSlot === 'P1')?.tiles).toBe(23);
    expect(r4SameG.metric.status === 'known' && r4SameG.metric.samples!.directions.find((d) => d.fromSlot === 'P3' && d.toSlot === 'P1')?.tiles).toBe(23.77);
    expect(r4OppW.metric.status === 'known' && r4OppW.metric.samples!.directions.find((d) => d.fromSlot === 'P3' && d.toSlot === 'P7')?.tiles).toBe(64.47);
    expect(r4OppG.metric.status === 'known' && r4OppG.metric.samples!.directions.find((d) => d.fromSlot === 'P3' && d.toSlot === 'P7')?.tiles).toBe(67.12);

    // 3v3 独内 P1/P2 同侧与异侧可追溯
    const r3SameW = getSpatialRoute(m3, 'pocket_to_ally_same_flank_wall', 'pocket')!;
    const r3SameG = getSpatialRoute(m3, 'pocket_to_ally_same_flank_gate', 'pocket')!;
    const r3OppW = getSpatialRoute(m3, 'pocket_to_ally_opposite_flank_wall', 'pocket')!;
    const r3OppG = getSpatialRoute(m3, 'pocket_to_ally_opposite_flank_gate', 'pocket')!;
    expect(r3SameW.metric.status === 'known' && r3SameW.metric.samples!.directions.map((d) => [d.fromSlot, d.toSlot, d.tiles])).toEqual([
      ['P1', 'P3', 24.04],
      ['P2', 'P4', 31],
    ]);
    expect(r3SameG.metric.status === 'known' && r3SameG.metric.samples!.directions.map((d) => [d.fromSlot, d.toSlot, d.tiles])).toEqual([
      ['P1', 'P3', 26.42],
      ['P2', 'P4', 31.26],
    ]);
    expect(r3OppW.metric.status === 'known' && r3OppW.metric.samples!.directions.map((d) => [d.fromSlot, d.toSlot, d.tiles])).toEqual([
      ['P1', 'P5', 32],
      ['P2', 'P6', 34.48],
    ]);
    expect(r3OppG.metric.status === 'known' && r3OppG.metric.samples!.directions.map((d) => [d.fromSlot, d.toSlot, d.tiles])).toEqual([
      ['P1', 'P5', 32.98],
      ['P2', 'P6', 36.67],
    ]);

    // 18 个出生位主金前背样本 + 3 档背金参照均为 unknown
    const totalGoldSamples = m2.goldPositionSamples!.samples.length + m3.goldPositionSamples!.samples.length + m4.goldPositionSamples!.samples.length;
    expect(totalGoldSamples).toBe(18);
    expect(m2.goldPositionSamples!.status).toBe('unknown');
    expect(m3.goldPositionSamples!.status).toBe('unknown');
    expect(m4.goldPositionSamples!.status).toBe('unknown');
    expect(m3.goldPositionSamples!.samples.find((s) => s.slot === 'P5')).toMatchObject({
      classification: 'back',
      nearestOwnWallOrGateTiles: 8.06,
      enemyFacingGateWallTiles: 31.3,
    });
    expect(m4.goldPositionSamples!.samples.find((s) => s.slot === 'P2')).toMatchObject({
      classification: 'back',
      nearestOwnWallOrGateTiles: 14.42,
      enemyFacingGateWallTiles: 35.61,
    });
    expect(m2.backGoldReference).toMatchObject({ status: 'unknown', sample: { nearestSideWallTiles: 10, enemyFacingGateWallTiles: 28 } });
    expect(m3.backGoldReference).toMatchObject({ status: 'unknown', sample: { nearestSideWallTiles: 8.06, enemyFacingGateWallTiles: 31.3 } });
    expect(m4.backGoldReference).toMatchObject({ status: 'unknown', sample: { nearestSideWallTiles: 14.42, enemyFacingGateWallTiles: 35.61 } });

    // 竞技场四档单家墙内资源完全守恒
    for (const model of getMapModelsForMap('arena')) {
      const sheepSum = summarizeZoneResources(model, { herd: 'sheep' });
      const cowSum = summarizeZoneResources(model, { herd: 'cow' });
      expect(sheepSum.inside.gold.nominalAmount).toBe(8800);
      expect(sheepSum.inside.stone.nominalAmount).toBe(1750);
      expect(sheepSum.herdPreset).toMatchObject({ count: 8, grossFood: 800, netFoodTypical: 720 });
      expect(cowSum.herdPreset).toMatchObject({ count: 7, grossFood: 1050, netFoodTypical: 945 });
    }

    // 团战全部未实测项严格为 unknown
    for (const model of [m2, m3, m4]) {
      expect(model.distances.ownGateToRelicMedianTiles.status).toBe('unknown');
      expect(model.distances.forwardWorkshopToEnemyWallTiles.status).toBe('unknown');
      expect(model.distances.siteWoodFromTcTiles.status).toBe('unknown');
      expect(model.distances.siteBerriesFromTcTiles.status).toBe('unknown');
      expect(model.distances.siteBoarFromTcTiles.status).toBe('unknown');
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
  it('模拟开放图 arabia:1v1 通过 Schema v2、解析器及空间/拓扑/行军全部入口安全降级', async () => {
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

    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const ctx = createMapAnalysisContext(core, trees);
    const travel = calculateSpatialRouteTravelTime(ctx, openParsed, {
      role: 'solo',
      routeId: 'solo_to_enemy_wall',
      unitId: 38,
      civ: 'Franks',
      age: 3,
    });
    expect(travel.status).toBe('unknown');
    expect(travel.route).toBeNull();
  });
});
