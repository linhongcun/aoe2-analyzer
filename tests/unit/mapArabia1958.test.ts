import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { civs, loadCore, loadTrees } from '../../src/data';
import { ECO } from '../../src/data/eco';
import {
  getMapAvailableMatchSizes,
  getMapModelsForMap,
  getMapPhysicalModel,
  hasMultiSizeMapModels,
  MAP_MODELS,
  MAP_MODELS_ALL,
  MAP_MODELS_DATA,
  parseMapModelsData,
} from '../../src/data/mapModels';
import {
  extractMapGoldRelocateDistances,
  extractMapSiteDistances,
  formatMapEnvLabel,
  mapHasWater,
  mapNominalMineCaps,
  MODELED_BUILD_MAPS,
  resolveBuildMapEnv,
} from '../../src/domain/buildMapEnv';
import { evaluateBuildMineDepletion } from '../../src/domain/buildMineDepletion';
import type { EcoData } from '../../src/domain/buildSim';
import { createMapAnalysisContext } from '../../src/domain/mapAnalysis';
import { resolveMapBarrierPermissions, resolveMapStartingAssets, summarizeZoneResources } from '../../src/domain/mapModel';
import type { MapMatchSize, MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { computeReplayMetricRange } from '../../src/domain/mapSpatial';
import { formatTimelineMapAssumptions } from '../../src/features/builds/buildMapCopy';
import { BuildMineDepletionCard } from '../../src/features/builds/BuildMineDepletionCard';
import { compareBuilds, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { DEFAULT_CUSTOM_BUILD_DRAFT } from '../../src/features/builds/custom/customBuildCodec';
import { decodeCustomBuildHerd, encodeCustomBuildHerd, supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { buildMapAnalysisShareUrl, parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import { detectLabelOverlaps, TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildCivSpecialNotes, buildOpenMapBaseDerived, hasPendingCalibration, normalizeStateWithCore } from '../../src/features/maps/mapWorkbenchViewModel';
import { MapOpenLedgers } from '../../src/features/maps/components/MapOpenLedgers';
import { MapOpenTopologySvg } from '../../src/features/maps/components/MapOpenTopologySvg';
import { MapProvenanceDetails } from '../../src/features/maps/components/MapProvenanceDetails';
import { MapZoneLedger } from '../../src/features/maps/components/MapZoneLedger';

const arabia = getMapPhysicalModel('arabia', '1v1')!;
const arena = getMapPhysicalModel('arena', '1v1')!;

describe('Issue 1958 AC1：阿拉伯半岛 1v1 Schema v2、1v1 守卫、3 局 6 位反算验等与 fail-closed', () => {
  it('arabia:1v1 位于 maps[4]（保 arena 居 maps[0]），通过 Schema v2 且严格锁死仅 1v1', () => {
    const validation = validateDocument('data/game/mapModels.json', MAP_MODELS_DATA);
    expect(validation.valid).toBe(true);
    expect(validation.problems).toEqual([]);
    expect(MAP_MODELS_ALL).toHaveLength(5);
    expect(MAP_MODELS_ALL[0]!.mapId).toBe('arena');
    expect(MAP_MODELS_ALL[4]!.mapId).toBe('arabia');
    expect(MAP_MODELS_ALL[4]!.matchSize).toBe('1v1');

    expect(getMapPhysicalModel('arabia')).toBe(arabia);
    expect(arabia.name).toBe('阿拉伯半岛');
    expect(arabia.en).toBe('Arabia');
    expect(arabia.playerCount).toBe(2);
    expect(arabia.sizePreset).toBe('tiny');
    expect(arabia.topology).toMatchObject({
      widthTiles: 120,
      heightTiles: 120,
      hasWater: false,
      enclosedKind: 'open',
      wallThicknessTiles: 0,
      backForestCuttable: false,
    });
    expect(arabia.startingAssets).toMatchObject({
      initialPresetWall: false,
      presetWallBuildingId: null,
      initialPresetGate: false,
      presetGateBuildingId: null,
      freeEarlyEnclosure: false,
    });
    expect(getMapAvailableMatchSizes('arabia')).toEqual(['1v1']);
    expect(hasMultiSizeMapModels('arabia')).toBe(false);
    expect(getMapModelsForMap('arabia')).toEqual([arabia]);
    for (const sz of ['2v2', '3v3', '4v4'] as readonly MapMatchSize[]) {
      expect(getMapPhysicalModel('arabia', sz)).toBeUndefined();
    }
    expect(MAP_MODELS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
    expect(MODELED_BUILD_MAPS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
    expect(hasPendingCalibration(arabia)).toBe(true);
  });

  it('8 项实测直线下界严格等于 3 局 6 出生位确定性推导值，11 项闭图/圣物距与 6 位主金轴向均保持 unknown', () => {
    const expectedMeasured = [
      ['ownTcToEnemyTcTiles', [73.0, 66.22, 68.07], { min: 66.22, typical: 68.07, max: 73.0 }],
      ['siteGoldFromTcTiles', [9.0, 9.0, 8.06, 9.22, 7.07, 9.0], { min: 7.07, typical: 9.0, max: 9.22 }],
      ['secondaryGoldFromTcTiles', [18.97, 19.0, 19.0, 17.03, 19.42, 17.03], { min: 17.03, typical: 18.99, max: 19.42 }],
      ['mainGoldToSecondaryGoldTiles', [20.1, 32.14, 25.96, 31.83, 30.87, 27.86], { min: 20.1, typical: 29.37, max: 32.14 }],
      ['siteStoneFromTcTiles', [15.81, 12.73, 16.28, 12.73, 11.4, 20.12], { min: 11.4, typical: 14.27, max: 20.12 }],
      ['siteBerriesFromTcTiles', [7.07, 7.81, 9.0, 8.06, 8.6, 8.25], { min: 7.07, typical: 8.16, max: 9.0 }],
      ['siteWoodFromTcTiles', [12.81, 10.05, 8.06, 11.0, 9.43, 9.0], { min: 8.06, typical: 9.74, max: 12.81 }],
      ['siteBoarFromTcTiles', [15.57, 15.89, 14.92, 15.12, 14.58, 15.5], { min: 14.58, typical: 15.31, max: 15.89 }],
    ] as const;

    for (const [key, rawSamples, expectedRange] of expectedMeasured) {
      const metric = arabia.distances[key];
      expect(metric, key).toBeDefined();
      expect(metric!.status, key).toBe('known');
      if (metric!.status !== 'known') continue;
      expect(metric!.measurementBasis, key).toBe('straight_line_lower_bound');
      expect(metric!.provenance.kind, key).toBe('modeled_estimate');
      expect(metric!.samples?.sampleMatchCount, key).toBe(3);
      expect(metric!.samples?.isMultiSeedCalibrated, key).toBe(false);
      expect(
        metric!.samples?.directions.map((d) => d.tiles),
        key,
      ).toEqual([...rawSamples]);
      expect(metric!.range, key).toEqual(expectedRange);
      expect(metric!.range, key).toEqual(computeReplayMetricRange(rawSamples));
    }

    const unknownKeys = [
      'mainGoldToWallTiles',
      'mainStoneToWallTiles',
      'tcToFrontWallTiles',
      'tcToOwnGateTiles',
      'ownGateToEnemyGateTiles',
      'ownGateToEnemyGateOnlyTiles',
      'ownTcToEnemyWallTiles',
      'forwardWorkshopToEnemyWallTiles',
      'ownGateToRelicNearestTiles',
      'ownGateToRelicMedianTiles',
      'ownGateToRelicFarthestTiles',
    ] as const;
    for (const key of unknownKeys) {
      expect(arabia.distances[key].status, key).toBe('unknown');
      expect(arabia.distances[key].range, key).toBeNull();
    }

    const goldGroup = arabia.goldPositionSamples;
    expect(goldGroup).toBeDefined();
    expect(goldGroup?.status).toBe('unknown');
    expect(goldGroup?.wallThicknessTiles).toBe(0);
    expect(goldGroup?.matchIds).toEqual(['525844883', '525842864', '525822903']);
    expect(goldGroup?.sampleMatchCount).toBe(3);
    expect(goldGroup?.isMultiSeedCalibrated).toBe(false);
    expect(goldGroup?.samples.map((s) => s.axialProjectionTiles)).toEqual([12.56, -2.99, 11.15, -2.97, 5.7, 12.25]);
    expect(arabia.backGoldReference).toBeUndefined();
  });

  it('开放图与闭图 goldPositionSamples 及中位一致性反例均 fail-closed 拒收', () => {
    const clone = () => structuredClone(MAP_MODELS_DATA) as unknown as { maps: Record<string, unknown>[] };

    // 1. 开放图样本携带围墙距字段 -> Schema 拒收
    const openWallField = clone();
    (openWallField.maps[4]!.goldPositionSamples as { samples: Record<string, unknown>[] }).samples[0]!.nearestOwnWallOrGateTiles = 8;
    expect(() => parseMapModelsData(openWallField)).toThrow(/数据.*校验/);

    // 2. 开放图组 wallThicknessTiles > 0 -> 拒收
    const openWallThick = clone();
    (openWallThick.maps[4]!.goldPositionSamples as { wallThicknessTiles: number }).wallThicknessTiles = 1;
    expect(() => parseMapModelsData(openWallThick)).toThrow(/数据.*校验|wallThicknessTiles/);

    // 3. 开放图样本缺 matchId -> 拒收
    const openNoMatch = clone();
    delete (openNoMatch.maps[4]!.goldPositionSamples as { samples: Record<string, unknown>[] }).samples[0]!.matchId;
    expect(() => parseMapModelsData(openNoMatch)).toThrow(/数据.*校验/);

    // 4. 开放图同局重复 slot -> 拒收
    const openDupSlot = clone();
    const samples = (openDupSlot.maps[4]!.goldPositionSamples as { samples: { slot: string }[] }).samples;
    samples[1]!.slot = 'P1';
    expect(() => parseMapModelsData(openDupSlot)).toThrow(/同对局槽位重复/);

    // 5. 开放图 classification 与轴向符号冲突 -> 拒收
    const openSignConflict = clone();
    (openSignConflict.maps[4]!.goldPositionSamples as { samples: { classification: string }[] }).samples[0]!.classification = 'back';
    expect(() => parseMapModelsData(openSignConflict)).toThrow(/符号冲突/);

    // 6. 开放图实测中位数被篡改 -> 拒收
    const openTamperedMed = clone();
    (openTamperedMed.maps[4]!.distances as { ownTcToEnemyTcTiles: { range: { typical: number } } }).ownTcToEnemyTcTiles.range.typical = 70;
    expect(() => parseMapModelsData(openTamperedMed)).toThrow(/样本确定性推导值/);

    // 7. 闭图样本缺 centroid 仍被严格拒收
    const closedNoCentroid = clone();
    delete (closedNoCentroid.maps[1]!.goldPositionSamples as { samples: Record<string, unknown>[] }).samples[0]!.centroid;
    expect(() => parseMapModelsData(closedNoCentroid)).toThrow(/数据.*校验/);
  });

  it('8 羊 / 7 牛毛净食物与全 56 文明开局壁垒零误报', async () => {
    const sheep = summarizeZoneResources(arabia, { herd: 'sheep' });
    expect(sheep.inside.gold.nominalAmount).toBe(5600);
    expect(sheep.inside.stone.nominalAmount).toBe(1750);
    expect(sheep.outsideNear.gold.nominalAmount).toBe(6400);
    expect(sheep.outsideNear.stone.nominalAmount).toBe(1400);
    expect(sheep.inside.grossFood).toEqual({ min: 2510, typical: 2650, max: 2790 });
    expect(Math.round(sheep.inside.estimatedGatherableFood.min)).toBe(2315);
    expect(Math.round(sheep.inside.estimatedGatherableFood.max)).toBe(2561);

    const cow = summarizeZoneResources(arabia, { herd: 'cow' });
    expect(cow.inside.grossFood).toEqual({ min: 2760, typical: 2900, max: 3040 });
    expect(Math.round(cow.inside.estimatedGatherableFood.min)).toBe(2540);
    expect(Math.round(cow.inside.estimatedGatherableFood.max)).toBe(2786);

    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    for (const c of civs) {
      const barrier = resolveMapBarrierPermissions(arabia, c.en, { core, trees });
      expect(barrier.initialPresetWall, c.en).toBe(false);
      expect(barrier.presetVsBuildCaveat, c.en).toBeNull();
      const assets = resolveMapStartingAssets(arabia, c.en, { core, trees });
      expect(assets.startingScoutUnitId, c.en).not.toBeNull();
    }
  });
});

describe('Issue 1958 冻结契约：extractMapGoldRelocateDistances 与沙盘站距/牲畜接入', () => {
  it('阿拉伯 1v1 / 竞技场 1v1 三档、null 与缺簇模型全矩阵精确输出', () => {
    expect(extractMapGoldRelocateDistances(null)).toBeNull();

    expect(extractMapGoldRelocateDistances(arabia, 'min')).toEqual({
      mapId: 'arabia',
      mapName: '阿拉伯半岛',
      enclosedKind: 'open',
      tier: 'min',
      secondaryGoldFromTcTiles: 17.03,
      secondarySourceBasis: 'straight_line_lower_bound',
      secondarySourceLabelZh: '阿拉伯半岛 1v1 录像实测直线下界',
      mainGoldToSecondaryGoldTiles: 20.1,
      relocateSourceBasis: 'straight_line_lower_bound',
      relocateSourceLabelZh: '阿拉伯半岛 1v1 主金至备用金实测下界',
      thirdGoldFromTcTiles: 28,
      thirdSourceBasis: 'rms_script_radius',
      thirdGoldIsOutsideWall: false,
      thirdSourceLabelZh: 'Arabia.rms 三金脚本最小半径',
    });
    expect(extractMapGoldRelocateDistances(arabia, 'typical')).toMatchObject({
      secondaryGoldFromTcTiles: 18.99,
      mainGoldToSecondaryGoldTiles: 29.37,
      thirdGoldFromTcTiles: 28,
      thirdGoldIsOutsideWall: false,
    });
    expect(extractMapGoldRelocateDistances(arabia, 'max')).toMatchObject({
      secondaryGoldFromTcTiles: 19.42,
      mainGoldToSecondaryGoldTiles: 32.14,
      thirdGoldFromTcTiles: 28,
      thirdGoldIsOutsideWall: false,
    });

    expect(extractMapGoldRelocateDistances(arena, 'min')).toMatchObject({
      mapId: 'arena',
      enclosedKind: 'mixed_wall_forest',
      secondaryGoldFromTcTiles: 12,
      secondarySourceBasis: 'rms_script_radius',
      mainGoldToSecondaryGoldTiles: null,
      relocateSourceBasis: null,
      thirdGoldFromTcTiles: 26,
      thirdGoldIsOutsideWall: true,
      thirdSourceLabelZh: 'Arena.rms 墙外三金脚本最小半径',
    });
    expect(extractMapGoldRelocateDistances(arena, 'typical')).toMatchObject({
      secondaryGoldFromTcTiles: 12.5,
      mainGoldToSecondaryGoldTiles: null,
      thirdGoldFromTcTiles: 26.5,
      thirdGoldIsOutsideWall: true,
    });
    expect(extractMapGoldRelocateDistances(arena, 'max')).toMatchObject({
      secondaryGoldFromTcTiles: 13,
      mainGoldToSecondaryGoldTiles: null,
      thirdGoldFromTcTiles: 27,
      thirdGoldIsOutsideWall: true,
    });

    const sparse: MapPhysicalModel = structuredClone(arabia);
    sparse.distances = { ...sparse.distances, secondaryGoldFromTcTiles: undefined, mainGoldToSecondaryGoldTiles: undefined };
    sparse.zones.inside.gold.clusters = [];
    sparse.zones.outsideNear.gold.clusters = [];
    expect(extractMapGoldRelocateDistances(sparse, 'typical')).toMatchObject({
      secondaryGoldFromTcTiles: null,
      secondarySourceBasis: null,
      mainGoldToSecondaryGoldTiles: null,
      thirdGoldFromTcTiles: null,
      thirdGoldIsOutsideWall: false,
    });
  });

  it('沙盘解析阿拉伯 1v1 注入全部 5 项实测站距、支持 8 羊 / 7 牛且无水体守卫生效', () => {
    expect(resolveBuildMapEnv('arabia', 'min')).toMatchObject({ kind: 'modeled', mapId: 'arabia', tier: 'min', notice: null, shouldCleanUrl: false });
    expect(extractMapSiteDistances(arabia, 'typical')).toEqual({
      wood: 9.74,
      berries: 8.16,
      gold: 9,
      stone: 14.27,
      boar: 15.31,
    });
    expect(mapNominalMineCaps(arabia)).toEqual({ gold: 5600, stone: 1750 });
    expect(mapHasWater('arabia')).toBe(false);
    expect(formatMapEnvLabel('arabia', 'max')).toBe('阿拉伯半岛 1v1 · 偏远');
    expect(supportsMapHerdChoice('arabia')).toBe(true);
    expect(decodeCustomBuildHerd('cow', 'arabia')).toEqual({ herd: 'cow', notice: null, shouldCleanHerd: false });
    expect(encodeCustomBuildHerd({ mapId: 'arabia', herd: 'cow' })).toBe('cow');
    expect(decodeCustomBuildHerd('cow', null)).toEqual({
      herd: 'sheep',
      notice: '起始牲畜仅在支持牲畜变体的已建模地图下可选，已按 8 羊计算',
      shouldCleanHerd: true,
    });
  });
});

describe('Issue 1958 AC2/AC3：开放图工作台参数/几何/渲染与沙盘主矿口径/三态对照', () => {
  it('URL 编解码与 normalizeStateWithCore 开放图零闭图提示、零闭图参数泄露；拓扑三档零碰撞零越界', async () => {
    const cap = resolveMapWorkbenchCapabilities(arabia, getMapAvailableMatchSizes('arabia'));
    expect(cap).toMatchObject({
      viewMode: 'open_1v1',
      isOpenMap: true,
      hasPerimeterWall: false,
      supportsMultiSize: false,
      supportsGoldposScout: false,
      supportsWallRangeOverlay: false,
      supports1v1WallLedgers: false,
      supportsArenaTactics: false,
    });

    const dirty = parseMapAnalysisParams(new URLSearchParams('map=arabia&age=2&overlay=82&goldpos=forward&rtech=199&builders=12'), {
      availableSizes: ['1v1'],
      mapName: '阿拉伯半岛',
      isOpenMap: true,
    });
    expect(dirty.state).toMatchObject({ age: 2, overlay: 'none', rtech: [], goldpos: 'unknown' });
    expect(dirty.notices).toEqual([]);

    const downgraded = parseMapAnalysisParams(new URLSearchParams('map=arabia&size=4v4&role=pocket'), {
      availableSizes: ['1v1'],
      mapName: '阿拉伯半岛',
      isOpenMap: true,
    });
    expect(downgraded.state.size).toBe('1v1');
    expect(downgraded.notices).toEqual(['「阿拉伯半岛」暂仅含 1v1 物理模型，4v4 尚未建模，已自动切回 1v1。']);

    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const analysisCtx = createMapAnalysisContext(core, trees);
    const normSic = normalizeStateWithCore({ ...dirty.state, civ: 'Sicilians', age: 2, overlay: '82' }, core, trees, analysisCtx.simCtx, { isOpenMap: true });
    expect(normSic.notices).toEqual([]);
    expect(normSic.statusNotice).toBe('');
    expect(normSic.state.overlay).toBe('none');

    const openBase = buildOpenMapBaseDerived({ model: arabia, state: normSic.state, analysisCtx });
    const sicNotes = buildCivSpecialNotes(arabia, normSic.state, openBase, core);
    expect(sicNotes.some((n) => n.id === 'self-donjon')).toBe(false);

    // 即使省略 options，arabia 分享链也绝不泄露闭图键
    const shareUrl = buildMapAnalysisShareUrl(
      'https://example.test/aoe2-analyzer/',
      'arabia',
      { ...dirty.state, civ: 'Mayans', age: 2, seed: 'min', herd: 'cow', overlay: '82', pos: 'defense', goldpos: 'forward', builders: 12 },
      new URLSearchParams('map=arabia&overlay=82&goldpos=forward'),
    );
    const qs = new URLSearchParams(shareUrl.split('?')[1] ?? '');
    expect(qs.get('map')).toBe('arabia');
    expect(qs.get('civ')).toBe('Mayans');
    expect(qs.get('age')).toBe('2');
    expect(qs.get('seed')).toBe('min');
    expect(qs.get('herd')).toBe('cow');
    for (const closedKey of ['overlay', 'pos', 'rtech', 'builders', 'relics', 'rmin', 'goldpos', 'size', 'role', 'route']) {
      expect(qs.has(closedKey), closedKey).toBe(false);
    }
    expect(serializeMapAnalysisParams('arabia', dirty.state).toString()).toBe('map=arabia&age=2');

    // 三档开放图拓扑零重叠且严落 [6, 414]
    for (const seed of ['min', 'typical', 'max'] as const) {
      const layout = computeOpenTopologyLayout({
        model: arabia,
        seed,
        selfStartSummary: '1 TC · 6 农 · 1 蔷琵斥候',
        oppStartSummary: '1 TC · 4 农 · 1 鹰斥候',
      });
      expect(detectLabelOverlaps(layout.labelBoxes)).toEqual([]);
      for (const box of layout.labelBoxes) {
        expect(box.x, `${seed}:${box.id}`).toBeGreaterThanOrEqual(6);
        expect(box.y, `${seed}:${box.id}`).toBeGreaterThanOrEqual(6);
        expect(box.x + box.width, `${seed}:${box.id}`).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE - 6);
        expect(box.y + box.height, `${seed}:${box.id}`).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE - 6);
      }
    }
  });

  it('开放图核心组件渲染零闭图文案、全 56 文明行军账无报错、玛雅过滤骑士且法兰克封建隐藏骑士', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const analysisCtx = createMapAnalysisContext(core, trees);
    const parsedMayan = parseMapAnalysisParams(new URLSearchParams('map=arabia&civ=Mayans&age=2&seed=min&herd=cow'), {
      availableSizes: ['1v1'],
      mapName: '阿拉伯半岛',
      isOpenMap: true,
    }).state;
    const baseMayan = buildOpenMapBaseDerived({ model: arabia, state: parsedMayan, analysisCtx });
    const topoMayan = computeOpenTopologyLayout({
      model: arabia,
      seed: 'min',
      selfStartSummary: '1 TC · 4 农 · 1 鹰斥候',
      oppStartSummary: '1 TC · 3 农 · 1 斥候',
    });

    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(MapOpenTopologySvg, { model: arabia, layout: topoMayan, seed: 'min', seedLabel: '偏近' }),
        createElement(MapZoneLedger, {
          model: arabia,
          zoneSummary: baseMayan.zoneSummary,
          startingAssetsSelf: baseMayan.startingAssetsSelf,
          startingAssetsOpp: baseMayan.startingAssetsOpp,
          civNotices: [],
        }),
        createElement(MapOpenLedgers, { model: arabia, analysisCtx, state: parsedMayan }),
        createElement(MapProvenanceDetails, { model: arabia }),
      ),
    );
    expect(html).toContain('开放空间比例拓扑图');
    expect(html).not.toContain('地图预览');
    expect(html).not.toContain('墙内安全区');
    expect(html).not.toContain('破石墙');
    expect(html).not.toContain('敌墙外贴墙位');
    expect(html).not.toContain('墙半径');
    expect(html).toContain('主基地周边资源（开放暴露）');
    expect(html).toContain('鹿类 vs 野鸡（50% 互斥分支）');
    expect(html).toContain('当前文明科技树无骑士，已自动过滤骑士行');
    expect(html).toContain('href="/unit/751"');
    expect(html).not.toContain('/builds');
    expect(html).not.toContain('/sandbox');
    expect(html).toContain('525844883 / P1');

    // 法兰克封建隐藏骑士；城堡显示骑士
    const franksFeudal = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(MapOpenLedgers, { model: arabia, analysisCtx, state: { ...parsedMayan, civ: 'Franks', age: 2 } })),
    );
    expect(franksFeudal).toContain('骑士于城堡时代解锁，当前封建时代已隐藏');
    expect(franksFeudal).not.toContain('data-travel-unit="38"');

    const franksCastle = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(MapOpenLedgers, { model: arabia, analysisCtx, state: { ...parsedMayan, civ: 'Franks', age: 3 } })),
    );
    expect(franksCastle).toContain('data-travel-unit="38"');

    // 全 56 文明行军账均能渲染至少 2 条有效行（初始侦察 + 村民）
    for (const c of civs) {
      const h = renderToStaticMarkup(
        createElement(MemoryRouter, null, createElement(MapOpenLedgers, { model: arabia, analysisCtx, state: { ...parsedMayan, civ: c.en, age: 3 } })),
      );
      expect(h, c.en).toContain('data-travel-unit="83"');
    }
  });

  it('沙盘主矿卡、时间线假设与 buildCompare 纯开放 / 纯封闭 / 开放 vs 封闭三态口径精确', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };

    const draftArabia = { ...DEFAULT_CUSTOM_BUILD_DRAFT, civ: 'Franks', mapId: 'arabia' };
    const draftArena = { ...DEFAULT_CUSTOM_BUILD_DRAFT, civ: 'Franks', mapId: 'arena' };
    const draftGeneric = { ...DEFAULT_CUSTOM_BUILD_DRAFT, civ: 'Franks', mapId: null };

    const resArabia = planDraft(plannerCtx, draftArabia);
    const resArena = planDraft(plannerCtx, draftArena);
    const resGeneric = planDraft(plannerCtx, draftGeneric);

    const arabiaMine = evaluateBuildMineDepletion({
      mapId: 'arabia',
      mapName: '阿拉伯半岛',
      extraction: resArabia.timeline!.mineralExtraction!,
      allowExtrapolation: true,
    });
    const arenaMine = evaluateBuildMineDepletion({
      mapId: 'arena',
      mapName: '竞技场',
      extraction: resArena.timeline!.mineralExtraction!,
      allowExtrapolation: true,
    });

    const openCardHtml = renderToStaticMarkup(createElement(BuildMineDepletionCard, { report: arabiaMine, tier: 'typical', allowExtrapolation: true }));
    expect(openCardHtml).toContain('主矿名义容量参照（开放图无围墙）');
    expect(openCardHtml).toContain('Arabia.rms');
    expect(openCardHtml).toContain('开放暴露');
    expect(openCardHtml).not.toContain('墙内安全矿');
    expect(openCardHtml).not.toContain('Arena.rms');

    const closedCardHtml = renderToStaticMarkup(createElement(BuildMineDepletionCard, { report: arenaMine, tier: 'typical', allowExtrapolation: true }));
    expect(closedCardHtml).toContain('墙内安全矿消耗与扩张拐点');
    expect(closedCardHtml).toContain('Arena.rms');

    expect(formatTimelineMapAssumptions(arabia, 'typical').join(' ')).toContain('开放地形无预置围墙');
    expect(formatTimelineMapAssumptions(arabia, 'typical').join(' ')).toContain('Arabia.rms');
    expect(formatTimelineMapAssumptions(arena, 'typical').join(' ')).toContain('墙内封闭免早期木栅栏围家');

    const slotArabia = resolveCompareSlot({
      ctx: plannerCtx,
      source: { kind: 'current' },
      currentResult: resArabia,
      currentLabel: 'A',
      savedItems: [],
    })!;
    const slotArena = resolveCompareSlot({
      ctx: plannerCtx,
      source: { kind: 'current' },
      currentResult: resArena,
      currentLabel: 'B',
      savedItems: [],
    })!;
    const slotGeneric = resolveCompareSlot({
      ctx: plannerCtx,
      source: { kind: 'current' },
      currentResult: resGeneric,
      currentLabel: 'G',
      savedItems: [],
    })!;

    const cmpPureOpen = compareBuilds(slotArabia, slotGeneric);
    const openGroup = cmpPureOpen.groups.find((g) => g.id === 'mineCap')!;
    expect(openGroup.title).toBe('主矿名义容量核对（开放图无围墙）');
    expect(openGroup.rows[0]!.label).toBe('主金实采（开放暴露）');
    expect(openGroup.rows[0]!.valueB).toBe('不适用（无地图主矿上限）');

    const cmpPureClosed = compareBuilds(slotArena, slotGeneric);
    const closedGroup = cmpPureClosed.groups.find((g) => g.id === 'mineCap')!;
    expect(closedGroup.title).toBe('墙内安全矿上限核对');
    expect(closedGroup.rows[0]!.label).toBe('墙内黄金实采');

    const cmpMixed = compareBuilds(slotArabia, slotArena);
    const mixedGroup = cmpMixed.groups.find((g) => g.id === 'mineCap')!;
    expect(mixedGroup.title).toBe('主矿 / 墙内矿名义容量核对（开放图 vs 封闭图）');
    expect(mixedGroup.summaryDiff).toBe('双侧口径分列（开放图 vs 封闭图）');
    expect(mixedGroup.basisNote).toContain('5,600 金');
    expect(mixedGroup.basisNote).toContain('8,800 金');
  });
});
