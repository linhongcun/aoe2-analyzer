/**
 * Issue 1997 集中单测：黑森林 1v1-4v4 实测数据与按图清单、assertGoldPositionSamples 双向校验、
 * defaultSize='4v4' URL 往返、1v1 三段诚实态离线全覆盖、非石墙溯源行、全 29 主路段 SVG 0 叠字与全链路沙盘隔离。
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapAvailableMatchSizes, getMapPhysicalModel, MAP_MODELS_DATA, parseMapModelsData } from '../../src/data/mapModels';
import { parseMapReplayManifest } from '../../src/data/mapReplayManifests';
import {
  formatMapEnvLabel,
  getSandboxEconomyMapModel,
  getSandboxMapPhysicalModel,
  isSandboxEconomyMapModel,
  isSandboxFullPlanMapModel,
  isSandboxSupportedMapId,
  mapHasWater,
  MODELED_BUILD_MAPS,
  resolveBuildMapEnv,
} from '../../src/domain/buildMapEnv';
import { resolveSandboxMapCapability } from '../../src/domain/sandboxMapCapability';
import { validateCustomBuildGoal, type CustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { summarizeZoneResources } from '../../src/domain/mapModel';
import { getDefaultMatchSizeForMap } from '../../src/domain/mapMatchSizeSpecs';
import { getQuantileTierLabels } from '../../src/domain/mapMetricFormat';
import type { DistanceQuantileSummary, DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { canonicalizeMapSearchParams, parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { MapForestChokeWorkbenchBody } from '../../src/features/maps/components/MapForestChokeWorkbenchBody';
import { computeForestChokeTopologyLayout, detectLabelOverlaps } from '../../src/features/maps/mapForestChokeTopologyLayout';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../../src/features/maps/mapProvenanceRows';
import { allowedPrimaryRoutesFor, buildForestChokeRouteCards, normalizePrimaryRouteId } from '../../src/features/maps/mapSpatialUi';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { resolveQuantileBand } from '../../src/features/maps/mapWorkbenchFormat';
import { trees } from './helpers';

const BF_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const BF_TEAM_SIZES: readonly MapMatchSize[] = ['2v2', '3v3', '4v4'];
const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const ctx = { core: CORE, trees, eco: ECO };
const rulesFor = rulesForCustomBuild({ core: CORE, trees });

function makeUnkDist(reason: string) {
  return {
    status: 'unknown' as const,
    range: null,
    unit: 'tiles' as const,
    reason,
    provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'unmeasured', unit: 'tiles', conditions: '夹具', summary: reason },
  };
}

function makeBf1v1Fixture(mode: 'stateA' | 'stateB' | 'stateC'): MapPhysicalModel {
  const base = structuredClone(getMapPhysicalModel('black-forest', '1v1')!);
  if (mode === 'stateC') {
    delete base.spatialRoutes;
    delete base.roleSiteDistances;
    delete base.goldExposureStats;
    delete base.elevationProfile;
    delete base.chokepointProfile;
    delete base.goldPositionSamples;
    const unk = makeUnkDist('0 局实测静态占位');
    base.distances = {
      mainGoldToWallTiles: unk,
      mainStoneToWallTiles: unk,
      tcToFrontWallTiles: unk,
      tcToOwnGateTiles: unk,
      ownGateToEnemyGateTiles: unk,
      ownGateToEnemyGateOnlyTiles: unk,
      ownTcToEnemyWallTiles: unk,
      forwardWorkshopToEnemyWallTiles: unk,
      ownGateToRelicNearestTiles: unk,
      ownGateToRelicMedianTiles: unk,
      ownGateToRelicFarthestTiles: unk,
      siteGoldFromTcTiles: unk,
      siteStoneFromTcTiles: unk,
      siteWoodFromTcTiles: unk,
      siteBerriesFromTcTiles: unk,
      siteBoarFromTcTiles: unk,
    };
    return base;
  }

  const bf4 = structuredClone(getMapPhysicalModel('black-forest', '4v4')!);
  const isCal = mode === 'stateA';
  const n = isCal ? 32 : 14;
  const obs = n * 2;
  const reveal = isCal ? { normalMatchCount: 10, exploredMatchCount: 22 } : { normalMatchCount: 5, exploredMatchCount: 9 };
  const prov = (unit: string) =>
    isCal
      ? {
          kind: 'seed_measured' as const,
          version: 'DE Update 188329',
          sourceRef: `DE 188329 bf 1v1 N=${n}`,
          unit,
          conditions: '1v1 校准夹具',
          summary: '1v1 校准夹具。',
        }
      : {
          kind: 'modeled_estimate' as const,
          version: 'DE Update 188329',
          sourceRef: `DE 188329 bf 1v1 N=${n}`,
          unit,
          conditions: '1v1 小样本夹具',
          summary: '1v1 小样本夹具。',
          assumptions: ['同版标准 2 人局未满 30 局，区间按最小 / 中位 / 最大呈现。'],
        };
  const qBand = (q: DistanceQuantileSummary) => (isCal ? { min: q.p10, typical: q.p50, max: q.p90 } : { min: q.min, typical: q.p50, max: q.max });
  const mkMetric = (stQ: DistanceQuantileSummary, wkQ: DistanceQuantileSummary, fromZh: string, toZh: string) => ({
    status: 'known' as const,
    range: qBand(stQ),
    unit: 'tiles' as const,
    fromZh,
    toZh,
    measurementBasis: 'straight_line_lower_bound' as const,
    samples: {
      version: 'DE Update 188329',
      matchIds: [] as string[],
      manifestMapId: 'black-forest',
      sampleMatchCount: n,
      observedCount: obs,
      isMultiSeedCalibrated: isCal,
      measurementNoteZh: `黑森林 1v1 ${n} 局夹具`,
      directions: [] as never[],
      quantiles: stQ,
      manifestSummary: {
        build: 188329,
        leaderboardSources: ['unranked'],
        analyzedAt: '2026-12-08',
        revealMapModes: ['normal', 'explored'] as ('normal' | 'explored')[],
      },
    },
    provenance: prov('tiles'),
    walkableCompanion: {
      range: qBand(wkQ),
      quantiles: wkQ,
      algorithm: 'weighted_8dir_no_squeeze' as const,
      detourRatio: { min: 1.02, p10: 1.05, p50: 1.12, p90: 1.24, max: 1.35 },
      provenance: prov('tiles'),
    },
  });

  base.spatialRoutes = [
    {
      routeId: 'solo_to_enemy_choke',
      fromRole: 'solo',
      toRole: 'solo',
      relationKind: 'direct_enemy',
      endpointKind: 'choke_corridor',
      labelZh: '单人位至敌方城镇中心（林道隘口）',
      metric: mkMetric(
        { min: 52, p10: 58, p50: 66, p90: 74, max: 82 },
        { min: 58, p10: 65, p50: 76, p90: 88, max: 98 },
        '己方城镇中心边缘',
        '敌方城镇中心边缘',
      ),
    },
    {
      routeId: 'solo_to_relic_nearest',
      fromRole: 'solo',
      toRole: 'relic',
      relationKind: 'relic',
      endpointKind: 'relic',
      labelZh: '单人位至最近圣物',
      metric: mkMetric({ min: 18, p10: 21, p50: 26, p90: 31, max: 35 }, { min: 19, p10: 22, p50: 28, p90: 34, max: 39 }, '己方城镇中心边缘', '最近圣物'),
    },
    {
      routeId: 'solo_to_relic_farthest',
      fromRole: 'solo',
      toRole: 'relic',
      relationKind: 'relic',
      endpointKind: 'relic',
      labelZh: '单人位至最远圣物',
      metric: mkMetric({ min: 60, p10: 68, p50: 78, p90: 88, max: 96 }, { min: 66, p10: 76, p50: 90, p90: 104, max: 118 }, '己方城镇中心边缘', '最远圣物'),
    },
  ];
  base.distances.siteGoldFromTcTiles = mkMetric(
    { min: 6, p10: 7, p50: 8, p90: 9, max: 11 },
    { min: 6.2, p10: 7.2, p50: 8.3, p90: 9.4, max: 11.5 },
    '己方城镇中心边缘',
    '主金矿簇边缘',
  );
  const { allyFlankPocketConnectedRatio: _dropConn, ...cpBase } = structuredClone(bf4.chokepointProfile!);
  void _dropConn;
  base.chokepointProfile = {
    ...cpBase,
    sampleMatchCount: n,
    observedCount: n,
    isMultiSeedCalibrated: isCal,
    revealMapBreakdown: reveal,
    provenance: prov('tiles'),
  };

  const { roleBreakdown: _dropGeRole, ...geBase } = structuredClone(bf4.goldExposureStats!);
  void _dropGeRole;
  const sideCnt = Math.floor(n / 2);
  base.goldExposureStats = {
    ...geBase,
    sampleMatchCount: n,
    observedCount: obs,
    totalSpawns: obs,
    forwardCount: n,
    backCount: n,
    forwardRatio: 0.5,
    sectorCounts: { forward: n, side: sideCnt, back: n - sideCnt },
    sectorRatios: { forward: Number((n / obs).toFixed(3)), side: Number((sideCnt / obs).toFixed(3)), back: Number(((n - sideCnt) / obs).toFixed(3)) },
    isMultiSeedCalibrated: isCal,
    provenance: prov('ratio'),
  };

  const { roleBreakdown: _dropElRole, ...elBase } = structuredClone(bf4.elevationProfile!);
  void _dropElRole;
  base.elevationProfile = {
    ...elBase,
    sampleMatchCount: n,
    observedCount: obs,
    isMultiSeedCalibrated: isCal,
    provenance: prov('tiles'),
    mainGoldElevationContrast: {
      higherCount: 2,
      flatCount: obs - 4,
      lowerCount: 2,
      totalSpawns: obs,
      higherRatio: Number((2 / obs).toFixed(3)),
      flatRatio: Number(((obs - 4) / obs).toFixed(3)),
      lowerRatio: Number((2 / obs).toFixed(3)),
    },
  };
  return base;
}

function htmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderForestScopeNote(model: MapPhysicalModel): string {
  const calibration = resolveMapCalibrationSummary(model);
  const html = renderToStaticMarkup(
    createElement(MapForestChokeWorkbenchBody, {
      model,
      state: { size: model.matchSize, role: model.teamLayout.defaultRole, route: null, seed: 'typical', herd: 'sheep' },
      actions: { patchState: () => undefined, switchSize: () => undefined, switchRole: () => undefined, selectRoute: () => undefined },
      calibration,
      zoneSummary: summarizeZoneResources(model, { herd: 'sheep' }),
    }),
  );
  return htmlText(html.match(/<div[^>]*data-testid="map-wb-forest-scope-note"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '');
}

describe('Issue 1997：黑森林 1v1–4v4 实测数据、按图清单与 assertGoldPositionSamples 双向校验', () => {
  it('真实 mapModels.json 与 black-forest.json 清单通过严格校验，团战三档 ≥30 局且 thinForestWallTiles 非空', () => {
    const schemaRes = validateDocument('data/game/mapModels.json', MAP_MODELS_DATA);
    expect([schemaRes.valid, schemaRes.problems]).toEqual([true, []]);
    expect(() => parseMapModelsData(MAP_MODELS_DATA)).not.toThrow();

    const rawManifest = JSON.parse(readFileSync('data/game/map-replay-manifests/black-forest.json', 'utf8')) as unknown;
    const manRes = validateDocument('data/game/map-replay-manifests/black-forest.json', rawManifest);
    expect([manRes.valid, manRes.problems]).toEqual([true, []]);
    const manifest = parseMapReplayManifest(rawManifest, 'black-forest');
    expect(manifest.targetBuild).toBe(188329);

    for (const size of BF_SIZES) {
      const m = getMapPhysicalModel('black-forest', size)!;
      expect([m.topology.enclosedKind, m.topology.wallThicknessTiles, m.topology.hasWater], size).toEqual(['forest_choke', 0, true]);
      expect([m.startingAssets.initialPresetWall, m.startingAssets.initialPresetGate, m.zones.center.relicCount], size).toEqual([
        false,
        false,
        m.playerCount * 2,
      ]);
      const slice = manifest.sizes[size]!;
      expect(slice.entries, size).toHaveLength(slice.sampleMatchCount);
      const cal = resolveMapCalibrationSummary(m);
      expect([cal.sampleMatchCount, cal.isMultiSeedCalibrated, cal.scriptFile], size).toEqual([
        slice.sampleMatchCount,
        slice.isMultiSeedCalibrated,
        'Black_Forest.rms',
      ]);
    }

    for (const size of BF_TEAM_SIZES) {
      const cp = getMapPhysicalModel('black-forest', size)!.chokepointProfile!;
      expect(cp.sampleMatchCount, size).toBeGreaterThanOrEqual(30);
      expect(cp.isMultiSeedCalibrated, size).toBe(true);
      expect(cp.thinForestWallTiles.p50, `${size}.thinForestWallTiles`).toBeGreaterThan(0);
      expect(cp.mainChokeWidthTiles.p50, `${size}.mainChokeWidthTiles`).toBeGreaterThan(0);
      const wb = cp.widthBucketRatios;
      expect(wb.narrowLe6.count + wb.medium7To12.count + wb.wideGt12.count, size).toBe(wb.narrowLe6.total);
      expect(cp.revealMapBreakdown!.normalMatchCount + cp.revealMapBreakdown!.exploredMatchCount, size).toBe(cp.sampleMatchCount);
      expect(cp.allyFlankPocketConnectedRatio, size).toBeDefined();
    }
  });

  it('assertGoldPositionSamples 放行 forest_choke 零墙厚，同时对竞技场零墙厚保持 fail-closed 拒收', () => {
    const mkWalllessGold = () => ({
      status: 'unknown' as const,
      unit: 'tiles' as const,
      wallThicknessTiles: 0 as const,
      version: 'DE Update 188329',
      matchIds: ['526296704'],
      sampleMatchCount: 1,
      isMultiSeedCalibrated: false,
      reason: '夹具',
      axisNoteZh: '夹具主轴',
      samples: [
        {
          matchId: '526296704',
          slot: 'P1',
          role: 'flank' as const,
          referenceOpponentSlot: 'P2',
          centroid: { x: 40, y: 40 },
          axialProjectionTiles: 4.5,
          classification: 'forward' as const,
        },
      ],
      provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'fixture', unit: 'tiles', conditions: '夹具', summary: '夹具' },
    });

    const bfDoc = structuredClone(MAP_MODELS_DATA);
    bfDoc.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '4v4')!.goldPositionSamples = mkWalllessGold();
    expect(() => parseMapModelsData(bfDoc)).not.toThrow();

    const arenaDoc = structuredClone(MAP_MODELS_DATA);
    const ar4 = arenaDoc.maps.find((m) => m.mapId === 'arena' && m.matchSize === '4v4')!;
    ar4.topology = { ...ar4.topology, wallThicknessTiles: 0 };
    ar4.goldPositionSamples = mkWalllessGold();
    expect(() => parseMapModelsData(arenaDoc)).toThrow(/墙厚为正/);
  });
});

describe('Issue 1997：defaultSize=4v4 URL 规范化、1v1 三段诚实态与非石墙溯源行', () => {
  it('黑森林默认 4v4 省略 size、1v1 圣物路由可往返并归一副路由、2v2 非法 pocket 给出提示', () => {
    expect([getDefaultMatchSizeForMap('black-forest'), getDefaultMatchSizeForMap('arena')]).toEqual(['4v4', '1v1']);
    const bfAvail = getMapAvailableMatchSizes('black-forest');
    const baseInput = {
      rawMap: 'black-forest',
      missing: false,
      selectedId: 'black-forest',
      selectedName: '黑森林',
      availableSizes: bfAvail,
      defaultSize: '4v4' as const,
      enclosedKind: 'forest_choke' as const,
      isOpenMap: false,
      hasHerdChoice: true,
    };

    const cDef = canonicalizeMapSearchParams({ ...baseInput, params: new URLSearchParams('map=black-forest&size=4v4') });
    expect([cDef.parsed!.state.size, cDef.parsed!.state.role, cDef.canonicalSearch]).toEqual(['4v4', 'flank', 'map=black-forest']);

    const c1v1 = canonicalizeMapSearchParams({ ...baseInput, params: new URLSearchParams('map=black-forest&size=1v1&route=solo_to_relic_farthest') });
    expect([c1v1.parsed!.state.size, c1v1.parsed!.state.route, c1v1.canonicalSearch]).toEqual([
      '1v1',
      'solo_to_relic_nearest',
      'map=black-forest&size=1v1&route=solo_to_relic_nearest',
    ]);
    expect([
      normalizePrimaryRouteId('1v1', 'solo', 'solo_to_relic_farthest', 'forest_choke'),
      allowedPrimaryRoutesFor('1v1', 'solo', 'mixed_wall_forest'),
    ]).toEqual(['solo_to_relic_nearest', []]);

    const ser = serializeMapAnalysisParams('black-forest', c1v1.parsed!.state, { defaultSize: '4v4', enclosedKind: 'forest_choke', hasHerdChoice: true });
    expect(parseMapAnalysisParams(ser, { availableSizes: bfAvail, defaultSize: '4v4', enclosedKind: 'forest_choke', hasHerdChoice: true }).state).toEqual(
      c1v1.parsed!.state,
    );

    const c2v2 = canonicalizeMapSearchParams({ ...baseInput, params: new URLSearchParams('map=black-forest&size=2v2&role=pocket') });
    expect(c2v2.parsed!.state.role).toBe('flank');
    expect(c2v2.parsed!.notices.join(' ')).toContain('站位与当前地图或人数不符');
  });

  it('离线夹具完整覆盖 1v1 态 A / 态 B / 态 C，且 resolveQuantileBand 与非石墙溯源行零回归', () => {
    const [mA, mB, mC] = (['stateA', 'stateB', 'stateC'] as const).map(makeBf1v1Fixture) as [MapPhysicalModel, MapPhysicalModel, MapPhysicalModel];
    for (const fx of [mA, mB, mC]) {
      const doc = {
        meta: structuredClone(MAP_MODELS_DATA.meta),
        maps: [...structuredClone(MAP_MODELS_DATA.maps.filter((x) => !(x.mapId === 'black-forest' && x.matchSize === '1v1'))), fx],
      };
      expect(() => parseMapModelsData(doc)).not.toThrow();
    }

    const [calA, calB, calC] = [mA, mB, mC].map(resolveMapCalibrationSummary) as [
      ReturnType<typeof resolveMapCalibrationSummary>,
      ReturnType<typeof resolveMapCalibrationSummary>,
      ReturnType<typeof resolveMapCalibrationSummary>,
    ];
    expect([calA.state, calB.state, calC.state, calC.scriptFile]).toEqual(['calibrated', 'small_sample', 'rms_only', 'Black_Forest.rms']);

    const qSample = { min: 0, p10: 1, p50: 2, p90: 2, max: 4 };
    expect(resolveQuantileBand(qSample, 'min', 'calibrated')).toEqual({ value: 1, lo: 1, hi: 2 });
    expect(resolveQuantileBand(qSample, 'min', 'small_sample')).toEqual({ value: 0, lo: 0, hi: 4 });
    expect(resolveQuantileBand(qSample, 'max', 'small_sample')).toEqual({ value: 4, lo: 0, hi: 4 });
    expect(getQuantileTierLabels('small_sample').spanPrefix).toBe('最小–最大');
    expect(
      buildProvenanceSummaryCards(mB, calB)
        .map((c) => `${c.atoms.join(' ')} ${c.note}`)
        .join(' '),
    ).toContain('常规 5');

    const bf4 = getMapPhysicalModel('black-forest', '4v4')!;
    for (const [fx, cal] of [
      [mA, calA],
      [mB, calB],
      [mC, calC],
      [bf4, resolveMapCalibrationSummary(bf4)],
    ] as const) {
      const rows = buildProvenanceBasisRows(fx, fx.teamLayout.defaultRole, cal);
      expect(rows.length).toBeGreaterThanOrEqual(cal.state === 'rms_only' ? 2 : 6);
      expect(rows.map((r) => `${r.label}:${r.basis}:${r.note}`).join('\n')).not.toMatch(/预置石墙|己方城门|隔墙净距/);
    }
    const arena4 = getMapPhysicalModel('arena', '4v4')!;
    expect(
      buildProvenanceBasisRows(arena4, 'flank', resolveMapCalibrationSummary(arena4)).some((r) => r.label.includes('城门') || r.label.includes('石墙')),
    ).toBe(true);

    const scopePrefix =
      '本页展示黑森林的林道拓扑、最窄隘口格宽、可通行绕行距离（8 邻接加权）和自然资源分布，不含围口教学、兵种移速与行军耗时、文明加成或后期商路。';
    const sampleBoundary = '沙盘仅根据 1 局实测样本估算开局经济，不支持近远档切换、完整地图策略或单位 PK。';
    const note1v1 = renderForestScopeNote(mA);
    expect(note1v1).toBe(`${scopePrefix}在「用沙盘继续研究」卡片中选「带入 1v1 单局试算」。${sampleBoundary}`);
    for (const size of BF_TEAM_SIZES) {
      const note = renderForestScopeNote(getMapPhysicalModel('black-forest', size)!);
      expect(note, size).toBe(`${scopePrefix}${size} 仅提供物理资料。在「用沙盘继续研究」卡片中选「改用 1v1 单局试算」。${sampleBoundary}`);
      expect(note, size).not.toContain('黑森林暂未接入沙盘');
    }
    expect(note1v1).not.toContain('黑森林暂未接入沙盘');

    const rmsNote = renderForestScopeNote(mC);
    expect(rmsNote).toBe('黑森林 1v1 缺少同版实测录像，仅展示地图脚本约束，暂不提供沙盘试算入口。');
    expect(rmsNote).not.toContain(scopePrefix);
    expect(rmsNote).not.toContain('用沙盘继续研究');
    expect(rmsNote).not.toContain('单局试算');
  });
});

describe('Issue 1997：黑森林全路段 2D 树海拓扑 0 叠字与全链路沙盘隔离', () => {
  it('1v1-4v4 全 25 主路段卡片 × 3 档位（75 态）均 0 叠字、坐标有限且 1v1 精确水平投影', () => {
    const modelsBySize: Record<MapMatchSize, MapPhysicalModel> = {
      '1v1': makeBf1v1Fixture('stateA'),
      '2v2': getMapPhysicalModel('black-forest', '2v2')!,
      '3v3': getMapPhysicalModel('black-forest', '3v3')!,
      '4v4': getMapPhysicalModel('black-forest', '4v4')!,
    };
    const roleCombos: readonly [MapMatchSize, MapPlayerRole][] = [
      ['1v1', 'solo'],
      ['2v2', 'flank'],
      ['3v3', 'flank'],
      ['3v3', 'pocket'],
      ['4v4', 'flank'],
      ['4v4', 'pocket'],
    ];

    let totalCards = 0;
    for (const [size, role] of roleCombos) {
      const m = modelsBySize[size];
      const cal = resolveMapCalibrationSummary(m);
      const cards = buildForestChokeRouteCards(m, role);
      totalCards += cards.length;
      for (const card of cards) {
        for (const seed of TIERS) {
          const layout = computeForestChokeTopologyLayout({ model: m, role, activeRouteId: card.primaryRouteId, seed, calibrationState: cal.state });
          expect(detectLabelOverlaps(layout.labelBoxes), `${size}:${role}:${card.primaryRouteId}:${seed}`).toEqual([]);
          expect(
            layout.slots.every((s) => Number.isFinite(s.tc.x) && s.tc.x >= 0 && s.tc.x <= 420 && Number.isFinite(s.tc.y) && s.tc.y >= 0 && s.tc.y <= 420),
          ).toBe(true);
          if (size === '1v1') {
            expect([layout.slots[0]!.roleChar, layout.slots[1]!.roleChar]).toEqual(['我', '敌']);
            expect(layout.slots[0]!.tc.x).toBeCloseTo(65.6, 1);
            expect(layout.slots[1]!.tc.x).toBeCloseTo(354.4, 1);
            expect(layout.slots[0]!.tc.y).toBeCloseTo(210, 1);
          }
        }
      }
    }
    expect(totalCards).toBe(25);
  });

  it('#/sandbox 对 black-forest 按分档能力矩阵开放 1v1 单局试算、2v2-4v4 仅资料，且保留 b_map 退役隔离', () => {
    const bf1v1 = getMapPhysicalModel('black-forest', '1v1')!;
    expect(MODELED_BUILD_MAPS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
    expect([
      isSandboxSupportedMapId('black-forest'),
      getSandboxMapPhysicalModel('black-forest'),
      isSandboxFullPlanMapModel(bf1v1),
      isSandboxEconomyMapModel(bf1v1),
      getSandboxEconomyMapModel('black-forest')?.mapId ?? null,
      formatMapEnvLabel('black-forest'),
      mapHasWater('black-forest'),
      supportsMapHerdChoice('black-forest'),
    ]).toEqual([false, null, false, true, 'black-forest', '黑森林 1v1 · 单局样本', true, true]);
    expect(resolveSandboxMapCapability('black-forest', '1v1')).toMatchObject({
      kind: 'single_match_trial',
      trialKind: 'bf_1v1',
      canSolveDirectly: true,
      supportsTierChoice: false,
      supportsHerdChoice: true,
      supportsFullStrategy: false,
      supportsUnitDuelPk: false,
    });
    for (const sz of ['2v2', '3v3', '4v4'] as const) {
      expect(resolveSandboxMapCapability('black-forest', sz).kind).toBe('reference_only');
    }
    expect(resolveBuildMapEnv('black-forest', 'max')).toMatchObject({
      kind: 'unmodeled_known',
      mapId: null,
    });
    expect(resolveMapWorkbenchCapabilities(getMapPhysicalModel('black-forest', '4v4')!, BF_SIZES)).toMatchObject({
      viewMode: 'forest_choke',
      isForestChoke: true,
      supportsSandbox: true,
    });

    const decNoSize = decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=black-forest&tier=max'), rulesFor);
    expect(decNoSize.draft.mapId).toBeNull();
    expect(decNoSize.mapRequestError?.kind).toBe('team_size_reference_only');
    const decLegacyAb = decodeCustomBuildQuery(new URLSearchParams('mode=ab&map=black-forest&b_map=black-forest&b_tier=max'), rulesFor);
    expect(decLegacyAb.draft.mapId).toBeNull();
    expect(decLegacyAb.unknown.some(([k]) => k === 'b_map' || k === 'b_tier')).toBe(false);

    const bfGoal: CustomBuildGoal = {
      schemaVersion: 1,
      civ: 'Generic',
      targetAge: 2,
      milestoneBuildings: [],
      steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'none', ecoTechs: [] },
      mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0 },
      simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
      overrides: {},
      mapContext: { mapId: 'black-forest', tier: 'typical', hasWater: true },
    };
    const valRes = validateCustomBuildGoal(ctx, bfGoal);
    expect(valRes.ok).toBe(true);
  });
});
