import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { getMapAvailableMatchSizes, getMapPhysicalModel, MAP_MODELS_ALL } from '../../src/data/mapModels';
import { createNaturalFoodRuntime } from '../../src/domain/customBuildPlanner/naturalFoodRuntime';
import { isMetricMultiSeedCalibrated, resolveBackGoldUnavailableReason, resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import {
  formatDetourDelta,
  formatDetourRatio,
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  formatMapTiles2,
  getQuantileTierLabels,
  resolveDualDistance,
  resolveRoleProfileSlice,
  resolveRoleSiteMetric,
  wallExtQuantilesToClearanceMetric,
} from '../../src/domain/mapMetricFormat';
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
import type { MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { CORE_CATALOG, TREES } from './helpers/coreContext';
import { clearAllDistances, MAP_SIZES, PLAYERS_PER_MATCH } from './helpers/maps';

const arena = getMapPhysicalModel('arena')!;

describe('地图物理领域模型：56 文明权限/斥候/护送、三分区资源与约束投影', () => {
  it('56 文明石墙补建权限、开局斥候 56/56 对账、护送分时代解析与开局资产/建筑占地', () => {
    const cannotBuild: string[] = [];
    for (const c of civs) {
      const perm = resolveMapBarrierPermissions(arena, c.en, CORE_CATALOG);
      expect([perm.initialPresetWall, perm.initialPresetGate, perm.canWallRelicsWithStone]).toEqual([true, true, perm.canBuildAdditionalWall]);
      if (!perm.canBuildAdditionalWall || !perm.canBuildAdditionalGate) {
        cannotBuild.push(c.en);
        expect(perm.presetVsBuildCaveat).toBeTruthy();
      } else expect(perm.presetVsBuildCaveat).toBeNull();
    }
    expect(cannotBuild.sort()).toEqual(['Cumans', 'Goths']);

    const gg = JSON.parse(readFileSync('data/game/garrison_general.json', 'utf8')) as { civs: Record<string, { startingScoutId: number }> };
    expect(civs).toHaveLength(56);
    for (const c of civs) expect(resolveStartingScoutUnitId(c.en, CORE)).toBe(gg.civs[c.en]!.startingScoutId);
    expect([
      resolveStartingScoutUnitId('Incas', CORE), resolveStartingScoutUnitId('Gurjaras', CORE), resolveStartingScoutUnitId('Aztecs', CORE),
      resolveStartingScoutUnitId('Franks', CORE, 751), resolveStartingScoutUnitId('Generic', CORE), resolveStartingScoutUnitId('UnknownCiv', CORE),
    ]).toEqual([2550, 1755, 751, 751, 448, null]);

    expect(civs.filter((c) => resolveRelicEscortUnit(c.en, 3, CORE, TREES).unitId === 546)).toHaveLength(49);
    expect([
      resolveRelicEscortUnit('Franks', 3, CORE, TREES),
      resolveRelicEscortUnit('Teutons', 3, CORE, TREES).unitId,
      resolveRelicEscortUnit('Aztecs', 3, CORE, TREES).unitId,
      resolveRelicEscortUnit('Incas', 3, CORE, TREES).unitId,
      resolveRelicEscortUnit('Gurjaras', 2, CORE, TREES).unitId,
      resolveRelicEscortUnit('Generic', 3, CORE, TREES).unitId,
      resolveRelicEscortUnit('Generic', 2, CORE, TREES).unitId,
      resolveRelicEscortUnit('Generic', 1, CORE, TREES).unitId,
    ]).toEqual([{ unitId: 546, isFallback: false, note: null }, 448, 753, 2552, 1755, 546, 448, null]);
    expect(civs.filter((c) => resolveRelicEscortUnit(c.en, 1, CORE, TREES).unitId === 2550).map((c) => c.en).sort()).toEqual(['Incas', 'Mapuche', 'Muisca', 'Tupi']);

    expect(resolveMapStartingAssets(arena, 'Chinese', CORE_CATALOG)).toMatchObject({ startingVillagers: 6, startingResourceDeltas: { food: -200, wood: -50, gold: 0, stone: 0 } });
    expect(resolveMapStartingAssets(arena, 'Mayans', CORE_CATALOG)).toMatchObject({ startingVillagers: 4, startingResourceDeltas: { food: -50 } });
    expect(resolveMapStartingAssets(arena, 'Huns', CORE_CATALOG)).toMatchObject({ noHousesRequired: true, startingResourceDeltas: { wood: -100 } });
    expect(resolveMapStartingAssets(arena, 'Sicilians', CORE_CATALOG).startingResourceDeltas.stone).toBe(100);
    expect(getBuildingFootprint(arena, 82)).toMatchObject({ widthTiles: 4, heightTiles: 4, rangeMeasuredFrom: 'edge' });
    expect(getBuildingFootprint(arena, 487)).toMatchObject({ widthTiles: 4, heightTiles: 1 });
    expect(getBuildingFootprint(arena, 99999)).toBeNull();
  });

  it('墙内自然食物毛/净量、5 国黑暗修正、零双扣自然食物运行时与下游约束投影', () => {
    expect([
      resolveNaturalFoodUnitAmount('eco.animals.sheep.food'),
      resolveNaturalFoodUnitAmount('eco.civSupply.gurjaraMill.livestock.cow.food'),
      resolveNaturalFoodUnitAmount('eco.animals.boar.food'),
      resolveNaturalFoodUnitAmount('eco.animals.deer.food'),
      resolveNaturalFoodUnitAmount('FORAGE_BUSH_FOOD'),
    ]).toEqual([100, 150, 340, 140, 125]);

    const base = summarizeZoneResources(arena);
    expect([base.civ, base.inside.civAdjustedNetFood, base.inside.grossFood, base.inside.gold.nominalAmount, base.inside.stone.nominalAmount, base.outsideNear.gold.nominalAmount, base.outsideNear.stone.nominalAmount, base.center.relicCount]).toEqual([
      null, null, { min: 2650, typical: 2650, max: 2790 }, 8800, 1750, 3200, 1400, 5,
    ]);
    expect(base.inside.estimatedGatherableFood.min).toBeCloseTo(2438, 4);
    expect(base.inside.estimatedGatherableFood.max).toBeCloseTo(2561.2, 4);

    const expectedAdj: Record<string, [number, number]> = {
      Mayans: [2803.7, 2945.38], Tatars: [2848.4, 2971.6], Goths: [2660.64, 2812.176], Mapuche: [2625.5, 2748.7], Danes: [2560.1438, 2689.5161],
    };
    const modified: string[] = [];
    for (const c of civs) {
      const net = summarizeZoneResources(arena, { civ: c.en }).inside.civAdjustedNetFood!;
      const target = expectedAdj[c.en];
      if (target) {
        modified.push(c.en);
        expect(net.min).toBeCloseTo(target[0], 4);
        expect(net.max).toBeCloseTo(target[1], 4);
      } else {
        expect(net.min).toBeCloseTo(2438, 4);
        expect(net.max).toBeCloseTo(2561.2, 4);
      }
    }
    expect(modified.sort()).toEqual(['Danes', 'Goths', 'Mapuche', 'Mayans', 'Tatars']);

    expect(projectMapToNaturalFoodConfig(arena).deerCount).toBe(0);
    const dummyFarm = { baseCapacity: 175, woodCost: 60, buildTime: 15, techAdds: {}, upgradeMultiplier: 1, pendingReason: null };
    const sumPools = (deerCount: number) => {
      const p = createNaturalFoodRuntime(projectMapToNaturalFoodConfig(arena, { deerCount }), dummyFarm).naturalFoodState();
      return p.sheep.total + p.boar.total + p.berries.total + p.deer.total;
    };
    expect(sumPools(3)).toBeCloseTo(2438, 4);
    expect(sumPools(4)).toBeCloseTo(2561.2, 4);

    const c = projectMapToBuildConstraints(arena, 'Goths', CORE_CATALOG, { deerCount: 3 });
    expect([c.mapId, c.hasWater, c.enclosedKind, c.barriers.canWallRelicsWithStone, c.insideGoldCap.nominalAmount, Object.keys(c.siteDistanceTiles!).sort()]).toEqual([
      'arena', false, 'mixed_wall_forest', false, 8800, ['berries', 'boar', 'gold', 'stone', 'wood'],
    ]);
    expect(knownDistanceFromTiles(24)).toMatchObject({ status: 'known', range: { min: 24, typical: 24, max: 24 } });
  });
});

describe('校准摘要四态、双口径格式化、隔墙厚等式与 observedCount 统计不变量', () => {
  it('resolveMapCalibrationSummary 四态分流与 basename/回退文案', () => {
    for (const model of MAP_MODELS_ALL) {
      const sum = resolveMapCalibrationSummary(model);
      const cap = resolveMapWorkbenchCapabilities(model, getMapAvailableMatchSizes(model.mapId));
      expect(cap.hasMultiSeedCalibration, `${model.mapId}:${model.matchSize}`).toBe(sum.isMultiSeedCalibrated);
    }
    for (const size of MAP_SIZES) {
      const ar = resolveMapCalibrationSummary(getMapPhysicalModel('arena', size)!);
      const ab = resolveMapCalibrationSummary(getMapPhysicalModel('arabia', size)!);
      expect([ar.state, ar.manifestMapId, ar.scriptFile, ab.state, ab.manifestMapId, ab.scriptFile]).toEqual([
        'calibrated', 'arena', 'Arena.rms', 'calibrated', 'arabia', 'Arabia.rms',
      ]);
    }
    expect([isMetricMultiSeedCalibrated(arena.distances.ownGateToEnemyGateTiles), isMetricMultiSeedCalibrated(arena.topology.backForestCutDepthTiles)]).toEqual([true, false]);

    const small: MapPhysicalModel = structuredClone(getMapPhysicalModel('arabia', '1v1')!);
    delete small.goldExposureStats;
    delete small.elevationProfile;
    delete small.opennessProfile;
    delete small.spatialRoutes;
    for (const m of Object.values(small.distances)) {
      if (m?.status === 'known' && m.samples) m.samples = { ...m.samples, matchIds: ['1', '2', '3'], manifestMapId: undefined, sampleMatchCount: 3, observedCount: 6, isMultiSeedCalibrated: false };
    }
    expect(resolveMapCalibrationSummary(small)).toMatchObject({ state: 'small_sample', isMultiSeedCalibrated: false, sampleMatchCount: 3, manifestMapId: null, scriptFile: 'Arabia.rms' });

    const rmsOnly = structuredClone(arena);
    rmsOnly.rmsAnchor = { ...rmsOnly.rmsAnchor, scriptFile: 'resources/_common/drs/Black Forest.rms' };
    delete rmsOnly.goldExposureStats;
    delete rmsOnly.elevationProfile;
    delete rmsOnly.enclosureProfile;
    delete rmsOnly.spatialRoutes;
    rmsOnly.distances = clearAllDistances('未测');
    rmsOnly.distances.siteGoldFromTcTiles = { status: 'known', range: { min: 10, typical: 12, max: 14 }, unit: 'tiles', measurementBasis: 'rms_script_radius', provenance: { kind: 'rms_script_bound', version: 'DE Update 188329', sourceRef: 'Black Forest.rms', unit: 'tiles', conditions: '脚本', summary: '脚本' } };
    expect(resolveMapCalibrationSummary(rmsOnly)).toMatchObject({ state: 'rms_only', sampleMatchCount: 0, scriptFile: 'Black Forest.rms' });
    rmsOnly.rmsAnchor = { ...rmsOnly.rmsAnchor, scriptFile: '' };
    expect(resolveMapCalibrationSummary(rmsOnly).scriptFile).toBe(`${rmsOnly.en}.rms`);
    expect(resolveBackGoldUnavailableReason(arena)).toContain('非前向主金距墙多局实测分位');
    expect(resolveBackGoldUnavailableReason(rmsOnly)).toContain('待校准');
  });

  it('mapMetricFormat、隔墙厚单次计数铁律与竞技场全 4 档 observedCount 统计不变量', () => {
    expect([formatMapTiles1(46.39), formatMapTiles1(-0), formatMapTiles2(46.394), formatMapInt(128.4), formatMapPercent(0.328), formatMapPercent(Number.NaN)]).toEqual(['46.4', '0.0', '46.39', '128', '32.8%', '0.0%']);
    expect([formatDetourDelta(46.4, 44.1), formatDetourDelta(40, 42), formatDetourRatio(46.4, 44.1), formatDetourRatio(40, 42), formatDetourRatio(40, 0)]).toEqual(['+2.3 格', '+0.0 格', '×1.05', '×1.00', null]);
    expect([getQuantileTierLabels('calibrated').spanPrefix, getQuantileTierLabels('small_sample').typicalShort, getQuantileTierLabels('rms_only').minShort]).toEqual(['P10–P90', '中位', '下限']);

    const rolePlayers = (sz: MapMatchSize, role: MapPlayerRole) => (sz === '1v1' ? 2 : sz === '2v2' ? 4 : sz === '3v3' ? (role === 'flank' ? 4 : 2) : 4);
    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const wt = m.topology.wallThicknessTiles;
      expect(resolveDualDistance(m.distances.ownGateToEnemyGateTiles).mode).toBe('walkable');
      expect(resolveDualDistance(m.distances.mainGoldToWallTiles).mode).toBe('straight_only');
      expect(resolveDualDistance(m.topology.backForestCutDepthTiles).mode).toBe('unknown');
      const derived = wallExtQuantilesToClearanceMetric(m.enclosureProfile!.frontMainGoldNearestWallExt, wt, m.enclosureProfile!.provenance);
      expect(Math.abs(derived.range.typical - (m.distances.mainGoldToWallTiles.status === 'known' ? m.distances.mainGoldToWallTiles.range.typical : -1))).toBeLessThanOrEqual(0.01);
      expect(Math.abs(m.enclosureProfile!.mainStoneNearestWallExt.p50 - (m.distances.mainStoneToWallTiles.status === 'known' ? m.distances.mainStoneToWallTiles.range.typical : -1) - wt)).toBeLessThanOrEqual(0.01);

      const ppm = PLAYERS_PER_MATCH[size];
      for (const metric of Object.values(m.distances)) {
        if (metric?.status === 'known' && metric.samples?.isMultiSeedCalibrated) {
          expect(metric.samples.observedCount ?? 0).toBeGreaterThanOrEqual((metric.samples.sampleMatchCount ?? 0) * ppm);
        }
      }
      for (const prof of [m.goldExposureStats!, m.elevationProfile!, m.enclosureProfile!]) {
        expect(prof.sampleMatchCount >= 30 && prof.observedCount >= prof.sampleMatchCount * ppm).toBe(true);
      }
      for (const route of m.spatialRoutes ?? []) {
        if (route.metric.status === 'known') {
          expect(route.metric.samples?.observedCount ?? 0).toBeGreaterThanOrEqual((route.metric.samples?.sampleMatchCount ?? 0) * rolePlayers(size, route.fromRole));
        }
      }
      if (size === '3v3' || size === '4v4') {
        for (const role of ['flank', 'pocket'] as const) {
          const rp = rolePlayers(size, role);
          expect(resolveRoleSiteMetric(m, role, 'siteGoldFromTcTiles')).toBe(m.roleSiteDistances![role]!.siteGoldFromTcTiles);
          expect(resolveRoleProfileSlice(m.goldExposureStats, role)!.observedCount).toBeGreaterThanOrEqual(m.goldExposureStats!.roleBreakdown![role]!.sampleMatchCount * rp);
        }
      }
    }
    expect(resolveRoleSiteMetric(arena, 'solo', 'siteWoodFromTcTiles')).toBe(arena.distances.siteWoodFromTcTiles);
  });
});
