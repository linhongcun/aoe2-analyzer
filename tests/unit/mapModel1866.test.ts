import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { civs, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { MAP_CATALOG } from '../../src/data/mapCatalog';
import { getMapPhysicalModel, MAP_MODELS, MAP_MODELS_DATA, parseMapModelsData } from '../../src/data/mapModels';
import { createNaturalFoodRuntime } from '../../src/domain/customBuildPlanner/naturalFoodRuntime';
import {
  getBuildingFootprint,
  knownDistanceFromTiles,
  projectMapToBuildConstraints,
  projectMapToNaturalFoodConfig,
  resolveMapBarrierPermissions,
  resolveMapStartingAssets,
  resolveNaturalFoodUnitAmount,
  resolveRelicEscortUnit,
  resolveStartingScoutUnitId,
  summarizeZoneResources,
} from '../../src/domain/mapModel';

const arena = getMapPhysicalModel('arena')!;

describe('Issue 1866 地图物理模型数据与 Schema 校验', () => {
  it('真实 mapModels.json 通过 Schema 与语义解析，并与 mapCatalog 和 data_sources 锚点一致', () => {
    expect(MAP_MODELS.length).toBeGreaterThanOrEqual(1);
    expect(arena).toBeDefined();
    expect(getMapPhysicalModel('nonexistent')).toBeUndefined();
    expect(getMapPhysicalModel('toString')).toBeUndefined();
    const validation = validateDocument('data/game/mapModels.json', MAP_MODELS_DATA);
    expect(validation.valid).toBe(true);
    expect(validation.problems).toEqual([]);
    expect(parseMapModelsData(structuredClone(MAP_MODELS_DATA)).maps[0]!.mapId).toBe('arena');

    const catalogIds = new Set(MAP_CATALOG.maps.map((m) => m.id));
    expect(catalogIds.has(arena.mapId)).toBe(true);

    const sources = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as {
      sources: { dat: { sha256: string; commit: string } };
    };
    expect(MAP_MODELS_DATA.meta.datAnchor.sha256).toBe(sources.sources.dat.sha256);
    expect(MAP_MODELS_DATA.meta.datAnchor.commit).toBe(sources.sources.dat.commit);
  });

  it('拒绝缺 provenance、非法枚举、无 assumptions、status/kind 冲突、非法日期、泄露内参、未知字段与倒置区间', () => {
    const clone = () => structuredClone(MAP_MODELS_DATA) as unknown as Record<string, unknown>;

    const noProv = clone() as { maps: { topology: Record<string, unknown> }[] };
    delete noProv.maps[0]!.topology.dimensionsProvenance;
    expect(validateDocument('data/game/mapModels.json', noProv).valid).toBe(false);

    const badKind = clone() as { maps: { topology: { dimensionsProvenance: { kind: string } } }[] };
    badKind.maps[0]!.topology.dimensionsProvenance.kind = 'guess';
    expect(validateDocument('data/game/mapModels.json', badKind).valid).toBe(false);

    const noAssumptions = clone() as { maps: { distances: { forwardWorkshopToEnemyWallTiles: { provenance: Record<string, unknown> } } }[] };
    delete noAssumptions.maps[0]!.distances.forwardWorkshopToEnemyWallTiles.provenance.assumptions;
    expect(validateDocument('data/game/mapModels.json', noAssumptions).valid).toBe(false);

    const knownWithUnknownKind = clone() as { maps: { distances: { mainGoldToWallTiles: { provenance: { kind: string } } } }[] };
    knownWithUnknownKind.maps[0]!.distances.mainGoldToWallTiles.provenance.kind = 'unknown';
    expect(validateDocument('data/game/mapModels.json', knownWithUnknownKind).valid).toBe(false);

    const unknownWithRange = clone() as { maps: { topology: { backForestCutDepthTiles: { range: unknown } } }[] };
    unknownWithRange.maps[0]!.topology.backForestCutDepthTiles.range = { min: 1, typical: 2, max: 3 };
    expect(validateDocument('data/game/mapModels.json', unknownWithRange).valid).toBe(false);

    const futureDate = clone() as { meta: { checkedAt: string } };
    futureDate.meta.checkedAt = '2099-01-01';
    expect(validateDocument('data/game/mapModels.json', futureDate).valid).toBe(false);

    const invalidDate = clone() as { meta: { checkedAt: string } };
    invalidDate.meta.checkedAt = '2026-13-40';
    expect(validateDocument('data/game/mapModels.json', invalidDate).valid).toBe(false);

    const leakSha = clone() as { maps: { rmsAnchor: { publicNotes: string } }[] };
    leakSha.maps[0]!.rmsAnchor.publicNotes = '详见 SHA256: abcdef123456';
    expect(validateDocument('data/game/mapModels.json', leakSha).valid).toBe(false);

    const leakPath = clone() as { maps: { zones: { center: { relicPlacementNote: string } } }[] };
    leakPath.maps[0]!.zones.center.relicPlacementNote = '见 data/game/mapModels.json';
    expect(validateDocument('data/game/mapModels.json', leakPath).valid).toBe(false);

    const extraTop = { ...clone(), extra: 1 };
    expect(validateDocument('data/game/mapModels.json', extraTop).valid).toBe(false);

    const inverted = clone() as { maps: { distances: { mainGoldToWallTiles: { range: { min: number; typical: number; max: number } } } }[] };
    inverted.maps[0]!.distances.mainGoldToWallTiles.range = { min: 12, typical: 9, max: 10 };
    expect(() => parseMapModelsData(inverted)).toThrow();

    const dup = clone() as { maps: unknown[] };
    dup.maps.push(structuredClone(dup.maps[0]));
    expect(() => parseMapModelsData(dup)).toThrow(/重复/);

    const badSum = clone() as {
      maps: { distances: { ownTcToEnemyWallTiles: { range: { min: number; typical: number; max: number }; samples?: unknown; provenance: { kind: string; assumptions?: string[] } } } }[];
    };
    const teMetric = badSum.maps[0]!.distances.ownTcToEnemyWallTiles;
    delete teMetric.samples;
    teMetric.provenance.kind = 'modeled_estimate';
    teMetric.provenance.assumptions = ['合成两段直加校验夹具'];
    teMetric.range = { min: 52, typical: 59, max: 64 };
    expect(() => parseMapModelsData(badSum)).toThrow(/ownTcToEnemyWallTiles/);

    const badBackGold = clone() as { maps: Record<string, unknown>[] };
    badBackGold.maps[0]!.backGoldReference = {
      status: 'unknown',
      range: null,
      unit: 'tiles',
      reason: '夹具',
      wallThicknessTiles: 1,
      sample: {
        version: 'DE Update 188329',
        matchId: '525588965',
        playerLabelZh: 'P1',
        nearestSideWallTiles: 17.46,
        enemyFacingGateWallTiles: 27,
        nearestSideWallAcrossTiles: 99,
        enemyFacingGateWallAcrossTiles: 28,
        noteZh: '夹具',
      },
      provenance: { kind: 'unknown', version: 'DE Update 188329', sourceRef: 'fixture', unit: 'tiles', conditions: '夹具', summary: '夹具' },
    };
    expect(() => parseMapModelsData(badBackGold)).toThrow(/backGoldReference/);

    const noSheepPreset = clone() as { maps: { zones: { inside: { naturalFood: { herdPresets: unknown[] } } } }[] };
    noSheepPreset.maps[0]!.zones.inside.naturalFood.herdPresets = [noSheepPreset.maps[0]!.zones.inside.naturalFood.herdPresets[1]];
    expect(() => parseMapModelsData(noSheepPreset)).toThrow(/sheep/);
  });
});

describe('Issue 1866 算例 A：56 文明壁垒权限、开局斥候全量对账与护送解析', () => {
  it('全 56 文明初始预置石墙/城门与补建权限精确分离（仅哥特、库曼不可补建）', async () => {
    const trees = await loadTrees();
    const cannotBuild: string[] = [];
    for (const c of civs) {
      const perm = resolveMapBarrierPermissions(arena, c.en, { core: CORE, trees });
      expect(perm.initialPresetWall).toBe(true);
      expect(perm.initialPresetGate).toBe(true);
      expect(perm.canWallRelicsWithStone).toBe(perm.canBuildAdditionalWall);
      if (!perm.canBuildAdditionalWall || !perm.canBuildAdditionalGate) {
        cannotBuild.push(c.en);
        expect(perm.canBuildAdditionalWall).toBe(false);
        expect(perm.canBuildAdditionalGate).toBe(false);
        expect(perm.presetVsBuildCaveat).toBeTruthy();
      } else {
        expect(perm.presetVsBuildCaveat).toBeNull();
      }
    }
    expect(cannotBuild.sort()).toEqual(['Cumans', 'Goths']);
  });

  it('全 56 文明初始斥候与 garrison_general.json startingScoutId 56/56 逐一全等', () => {
    const gg = JSON.parse(readFileSync('data/game/garrison_general.json', 'utf8')) as {
      civs: Record<string, { startingScoutId: number }>;
    };
    expect(civs).toHaveLength(56);
    for (const c of civs) {
      expect(resolveStartingScoutUnitId(c.en, CORE)).toBe(gg.civs[c.en]!.startingScoutId);
    }
    for (const andean of ['Incas', 'Mapuche', 'Muisca', 'Tupi']) {
      expect(resolveStartingScoutUnitId(andean, CORE)).toBe(2550);
    }
    expect(resolveStartingScoutUnitId('Gurjaras', CORE)).toBe(1755);
    expect(resolveStartingScoutUnitId('Aztecs', CORE)).toBe(751);
    expect(resolveStartingScoutUnitId('Mayans', CORE)).toBe(751);
    expect(resolveStartingScoutUnitId('Franks', CORE)).toBe(448);
    expect(resolveStartingScoutUnitId('Franks', CORE, 751)).toBe(751);
    expect(resolveStartingScoutUnitId('Generic', CORE)).toBe(448);
    expect(resolveStartingScoutUnitId('', CORE)).toBe(448);
    expect(resolveStartingScoutUnitId('UnknownCiv', CORE)).toBeNull();
  });

  it('resolveRelicEscortUnit 按时代正确解析城堡、封建与黑暗护送回退', async () => {
    const trees = await loadTrees();
    let lightCavCount = 0;
    for (const c of civs) {
      const res = resolveRelicEscortUnit(c.en, 3, CORE, trees);
      if (res.unitId === 546) lightCavCount++;
    }
    expect(lightCavCount).toBe(49);
    expect(resolveRelicEscortUnit('Franks', 3, CORE, trees)).toEqual({ unitId: 546, isFallback: false, note: null });
    expect(resolveRelicEscortUnit('Teutons', 3, CORE, trees).unitId).toBe(448);
    expect(resolveRelicEscortUnit('Teutons', 3, CORE, trees).isFallback).toBe(true);
    expect(resolveRelicEscortUnit('Aztecs', 3, CORE, trees).unitId).toBe(753);
    expect(resolveRelicEscortUnit('Mayans', 3, CORE, trees).unitId).toBe(753);
    for (const andean of ['Incas', 'Mapuche', 'Muisca', 'Tupi']) {
      expect(resolveRelicEscortUnit(andean, 3, CORE, trees).unitId).toBe(2552);
    }

    // 封建时代：瞿折罗命中 1755（非 448），安第斯 4 国 2550，阿兹特克/玛雅 751，其余 448
    expect(resolveRelicEscortUnit('Gurjaras', 2, CORE, trees).unitId).toBe(1755);
    expect(resolveRelicEscortUnit('Aztecs', 2, CORE, trees).unitId).toBe(751);
    expect(resolveRelicEscortUnit('Incas', 2, CORE, trees).unitId).toBe(2550);
    expect(resolveRelicEscortUnit('Franks', 2, CORE, trees).unitId).toBe(448);

    // 黑暗时代：仅安第斯 4 国 2550 可训练，其余 52 国返回 null
    const darkAvailable: string[] = [];
    for (const c of civs) {
      const darkRes = resolveRelicEscortUnit(c.en, 1, CORE, trees);
      if (darkRes.unitId !== null) {
        darkAvailable.push(c.en);
        expect(darkRes.unitId).toBe(2550);
      }
    }
    expect(darkAvailable.sort()).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

    // Generic 通用文明护送：城堡+ 546、封建 448 回退、黑暗 null；屏障权限允许补石墙围圣物
    expect(resolveRelicEscortUnit('Generic', 3, CORE, trees)).toEqual({ unitId: 546, isFallback: false, note: null });
    expect(resolveRelicEscortUnit('Generic', 2, CORE, trees)).toMatchObject({ unitId: 448, isFallback: true });
    expect(resolveRelicEscortUnit('Generic', 1, CORE, trees)).toMatchObject({ unitId: null, isFallback: false });
    const genericBarriers = resolveMapBarrierPermissions(arena, 'Generic', { core: CORE, trees });
    expect(genericBarriers.canWallRelicsWithStone).toBe(true);
    expect(genericBarriers.presetVsBuildCaveat).toBeNull();
  });

  it('resolveMapStartingAssets 与 getBuildingFootprint 返回准确开局差异与建筑占地', async () => {
    const trees = await loadTrees();
    const chinese = resolveMapStartingAssets(arena, 'Chinese', { core: CORE, trees });
    expect(chinese.startingVillagers).toBe(6);
    expect(chinese.startingResourceDeltas).toEqual({ food: -200, wood: -50, gold: 0, stone: 0 });

    const mayans = resolveMapStartingAssets(arena, 'Mayans', { core: CORE, trees });
    expect(mayans.startingVillagers).toBe(4);
    expect(mayans.startingResourceDeltas.food).toBe(-50);

    const huns = resolveMapStartingAssets(arena, 'Huns', { core: CORE, trees });
    expect(huns.noHousesRequired).toBe(true);
    expect(huns.startingResourceDeltas.wood).toBe(-100);

    const sicilians = resolveMapStartingAssets(arena, 'Sicilians', { core: CORE, trees });
    expect(sicilians.startingResourceDeltas.stone).toBe(100);

    const franks = resolveMapStartingAssets(arena, 'Franks', { core: CORE, trees });
    expect(franks.startingVillagers).toBe(3);
    expect(franks.noHousesRequired).toBe(false);
    expect(franks.startingResourceDeltas).toEqual({ food: 0, wood: 0, gold: 0, stone: 0 });

    expect(getBuildingFootprint(arena, 82)).toMatchObject({ widthTiles: 4, heightTiles: 4, rangeMeasuredFrom: 'edge' });
    expect(getBuildingFootprint(arena, 79)).toMatchObject({ widthTiles: 1, heightTiles: 1, rangeMeasuredFrom: 'edge' });
    expect(getBuildingFootprint(arena, 1665)).toMatchObject({ widthTiles: 2, heightTiles: 2, rangeMeasuredFrom: 'edge' });
    expect(getBuildingFootprint(arena, 487)).toMatchObject({ widthTiles: 4, heightTiles: 1, rangeMeasuredFrom: 'edge' });
    expect(getBuildingFootprint(arena, 99999)).toBeNull();
  });
});

describe('Issue 1866 算例 E（资源侧）：三分区账本、5 国黑暗修正、零双扣与约束投影', () => {
  it('墙内自然食物毛量 2650/2790、估算可采 2438/2561.2，以及全 56 国黑暗食物修正精确匹配', () => {
    expect(resolveNaturalFoodUnitAmount('eco.animals.sheep.food')).toBe(100);
    expect(resolveNaturalFoodUnitAmount('eco.civSupply.gurjaraMill.livestock.cow.food')).toBe(150);
    expect(resolveNaturalFoodUnitAmount('eco.animals.boar.food')).toBe(340);
    expect(resolveNaturalFoodUnitAmount('eco.animals.deer.food')).toBe(140);
    expect(resolveNaturalFoodUnitAmount('FORAGE_BUSH_FOOD')).toBe(125);

    for (const metric of [
      arena.distances.ownGateToEnemyGateTiles,
      arena.distances.ownGateToEnemyGateOnlyTiles,
      arena.distances.ownTcToEnemyWallTiles,
      arena.distances.ownGateToRelicFarthestTiles,
    ]) {
      expect(metric.status).toBe('known');
      if (metric.status !== 'known') continue;
      expect(metric.provenance.kind).toBe('seed_measured');
      expect(metric.samples?.isMultiSeedCalibrated).toBe(true);
      expect(metric.samples?.sampleMatchCount ?? 0).toBeGreaterThanOrEqual(30);
      expect(metric.walkableCompanion?.algorithm).toBe('weighted_8dir_no_squeeze');
      expect(metric.walkableCompanion?.range.typical ?? 0).toBeGreaterThanOrEqual(metric.range.typical);
    }
    expect(arena.backGoldReference).toBeUndefined();
    expect(arena.enclosureProfile?.isMultiSeedCalibrated).toBe(true);
    // 隔墙厚单次计数铁律：WallExt - wallThicknessTiles === mainGoldToWallTiles / mainStoneToWallTiles
    const wt = arena.topology.wallThicknessTiles;
    expect(
      arena.distances.mainGoldToWallTiles.status === 'known' &&
        Math.abs(arena.enclosureProfile!.frontMainGoldNearestWallExt.p50 - arena.distances.mainGoldToWallTiles.range.typical - wt),
    ).toBeLessThanOrEqual(0.05);
    expect(
      arena.distances.mainStoneToWallTiles.status === 'known' &&
        Math.abs(arena.enclosureProfile!.mainStoneNearestWallExt.p50 - arena.distances.mainStoneToWallTiles.range.typical - wt),
    ).toBeLessThanOrEqual(0.05);

    const base = summarizeZoneResources(arena);
    expect(base.civ).toBeNull();
    expect(base.inside.civAdjustedNetFood).toBeNull();
    expect(base.inside.grossFood).toEqual({ min: 2650, typical: 2650, max: 2790 });
    expect(base.inside.estimatedGatherableFood.min).toBeCloseTo(2438, 4);
    expect(base.inside.estimatedGatherableFood.max).toBeCloseTo(2561.2, 4);
    expect(base.inside.gold.totalTiles).toBe(11);
    expect(base.inside.gold.nominalAmount).toBe(8800);
    expect(base.inside.stone.totalTiles).toBe(5);
    expect(base.inside.stone.nominalAmount).toBe(1750);
    expect(base.outsideNear.gold.nominalAmount).toBe(3200);
    expect(base.outsideNear.stone.nominalAmount).toBe(1400);
    expect(base.center.relicCount).toBe(5);

    const expectedAdjusted: Record<string, [number, number]> = {
      Mayans: [2803.7, 2945.38],
      Tatars: [2848.4, 2971.6],
      Goths: [2660.64, 2812.176],
      Mapuche: [2625.5, 2748.7],
      Danes: [2560.1438, 2689.5161],
    };
    const modifiedCivs: string[] = [];
    for (const c of civs) {
      const sum = summarizeZoneResources(arena, { civ: c.en });
      const net = sum.inside.civAdjustedNetFood!;
      const target = expectedAdjusted[c.en];
      if (target) {
        modifiedCivs.push(c.en);
        expect(net.min).toBeCloseTo(target[0], 4);
        expect(net.max).toBeCloseTo(target[1], 4);
      } else {
        expect(net.min).toBeCloseTo(2438, 4);
        expect(net.max).toBeCloseTo(2561.2, 4);
      }
    }
    expect(modifiedCivs.sort()).toEqual(['Danes', 'Goths', 'Mapuche', 'Mayans', 'Tatars']);
  });

  it('projectMapToNaturalFoodConfig 传入 createNaturalFoodRuntime 零双扣且默认 deerCount 为 0', () => {
    const defaultCfg = projectMapToNaturalFoodConfig(arena);
    expect(defaultCfg.deerCount).toBe(0);

    const dummyFarm = { baseCapacity: 175, woodCost: 60, buildTime: 15, techAdds: {}, upgradeMultiplier: 1, pendingReason: null };
    const rt3 = createNaturalFoodRuntime(projectMapToNaturalFoodConfig(arena, { deerCount: 3 }), dummyFarm);
    const pools3 = rt3.naturalFoodState();
    const total3 = pools3.sheep.total + pools3.boar.total + pools3.berries.total + pools3.deer.total;
    expect(total3).toBeCloseTo(2438, 4);

    const rt4 = createNaturalFoodRuntime(projectMapToNaturalFoodConfig(arena, { deerCount: 4 }), dummyFarm);
    const pools4 = rt4.naturalFoodState();
    const total4 = pools4.sheep.total + pools4.boar.total + pools4.berries.total + pools4.deer.total;
    expect(total4).toBeCloseTo(2561.2, 4);
  });

  it('projectMapToBuildConstraints 对齐下游约束与 5 键 siteDistanceTiles', async () => {
    const trees = await loadTrees();
    const constraints = projectMapToBuildConstraints(arena, 'Goths', { core: CORE, trees }, { deerCount: 3 });
    expect(constraints.mapId).toBe('arena');
    expect(constraints.hasWater).toBe(false);
    expect(constraints.enclosedKind).toBe('mixed_wall_forest');
    expect(constraints.freeEarlyEnclosure).toBe(true);
    expect(constraints.backForestCuttable).toBe(true);
    expect(constraints.barriers.canWallRelicsWithStone).toBe(false);
    expect(constraints.insideGoldCap.nominalAmount).toBe(8800);
    expect(constraints.insideStoneCap.nominalAmount).toBe(1750);
    expect(constraints.naturalFood.deerCount).toBe(3);

    const sites = constraints.siteDistanceTiles!;
    expect(Object.keys(sites).sort()).toEqual(['berries', 'boar', 'gold', 'stone', 'wood']);
    for (const key of ['berries', 'boar', 'gold', 'stone', 'wood'] as const) {
      expect(sites[key]?.status, key).toBe('known');
      expect(sites[key]?.provenance.kind, key).toBe('seed_measured');
    }

    const d = knownDistanceFromTiles(24);
    expect(d.status).toBe('known');
    expect(d.range).toEqual({ min: 24, typical: 24, max: 24 });
  });
});
