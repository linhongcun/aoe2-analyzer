import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { MAP_CATALOG } from '../../src/data/mapCatalog';
import {
  getMapAvailableMatchSizes,
  getMapModelsForMap,
  getMapPhysicalModel,
  hasMultiSizeMapModels,
  MAP_MODEL_BY_ID,
  MAP_MODELS,
  MAP_MODELS_ALL,
  MAP_MODELS_DATA,
  MULTI_SEED_MIN_MATCHES,
  parseMapModelsData,
} from '../../src/data/mapModels';
import {
  clearMapReplayManifestCache,
  createMapReplayManifestStore,
  getMapReplayManifestUrl,
  hasMapReplayManifest,
  loadMapReplayManifest,
  parseMapReplayManifest,
  peekMapReplayManifest,
} from '../../src/data/mapReplayManifests';
import { MODELED_BUILD_MAPS, SANDBOX_FULL_PLAN_MAP_IDS } from '../../src/domain/buildMapEnv';
import { summarizeZoneResources } from '../../src/domain/mapModel';
import type { MapMatchSize, MapPhysicalModel, MapReplayManifest } from '../../src/domain/mapModelTypes';
import { computeReplayMetricRange, generateRingTopologySlots, getSpatialRoute, getSpatialRoutes } from '../../src/domain/mapSpatial';
import { resolveSandboxMapCapability } from '../../src/domain/sandboxMapCapability';
import { clearAllDistances, makeCalibratedMetric, MAP_SIZES, qSummary, ratioSummary, TEAM_SIZES } from './helpers/maps';

const cloneData = () => structuredClone(MAP_MODELS_DATA) as unknown as Record<string, unknown>;
const wrapMap = (m: MapPhysicalModel) => ({ meta: MAP_MODELS_DATA.meta, maps: [m] });

describe('地图物理模型 Schema v2、四规模查表隔离与 46 团战路段校准', () => {
  it('真实 mapModels.json 通过 Schema v2 与 data_sources 对齐，四图四规模查表与 1v1 沙盘边界精确', () => {
    expect(MULTI_SEED_MIN_MATCHES).toBe(30);
    expect(validateDocument('data/game/mapModels.json', MAP_MODELS_DATA)).toMatchObject({ valid: true, problems: [] });
    expect(parseMapModelsData(structuredClone(MAP_MODELS_DATA)).maps[0]!.mapId).toBe('arena');
    expect(MAP_MODELS_DATA.meta.schemaVersion).toBe(2);

    const sources = JSON.parse(readFileSync('data/sources/data_sources.json', 'utf8')) as { sources: { dat: { sha256: string; commit: string } } };
    expect([MAP_MODELS_DATA.meta.datAnchor.sha256, MAP_MODELS_DATA.meta.datAnchor.commit]).toEqual([sources.sources.dat.sha256, sources.sources.dat.commit]);
    expect(MAP_MODELS_ALL).toHaveLength(16);

    for (const [size, players, preset, side, factor, ringR, relics, rSpace, rEdge, neutralClusters] of [
      ['1v1', 2, 'tiny', 120, 1.2, 45.6, 5, 14.4, 7.2, 2],
      ['2v2', 4, 'medium', 168, 1.68, 63.84, 7, 20.16, 10.08, 4],
      ['3v3', 6, 'normal', 200, 2, 76, 8, 24, 12, 6],
      ['4v4', 8, 'large', 220, 2.2, 83.6, 9, 26.4, 13.2, 8],
    ] as const) {
      const m = getMapPhysicalModel('arena', size)!;
      expect([m.playerCount, m.sizePreset, m.topology.widthTiles, m.topology.heightTiles, m.teamLayout.mapScaleSideFactor, m.teamLayout.nominalSpawnRingRadiusTiles, m.zones.center.relicCount, m.zones.center.relicTempMinSpacingTiles, m.zones.center.relicMinEdgeDistanceTiles, m.zones.center.neutralMinesClustersPerResource], size).toEqual([
        players, preset, side, side, factor, ringR, relics, rSpace, rEdge, neutralClusters,
      ]);
    }

    expect(getMapPhysicalModel('arena')).toBe(getMapPhysicalModel('arena', '1v1'));
    for (const bad of [['nonexistent'], ['toString'], ['__proto__'], ['constructor', '4v4'], ['islands', '4v4'], ['arena', '5v5'], ['arena', '']] as const) {
      expect(getMapPhysicalModel(bad[0], bad[1] as MapMatchSize)).toBeUndefined();
    }
    for (const id of ['arena', 'arabia', 'nomad', 'black-forest'] as const) {
      expect([getMapAvailableMatchSizes(id), hasMultiSizeMapModels(id), getMapModelsForMap(id).length]).toEqual([MAP_SIZES, true, 4]);
    }
    expect([getMapAvailableMatchSizes('islands'), getMapAvailableMatchSizes('__proto__'), getMapModelsForMap('islands')]).toEqual([[], [], []]);
    expect(MAP_MODELS.map((m) => [m.mapId, m.matchSize])).toEqual([['arena', '1v1'], ['arabia', '1v1'], ['nomad', '1v1'], ['black-forest', '1v1']]);
    expect(MODELED_BUILD_MAPS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
    expect([...SANDBOX_FULL_PLAN_MAP_IDS]).toEqual(['arena', 'arabia']);
    expect(MAP_MODEL_BY_ID['arena']!.matchSize).toBe('1v1');
    expect([
      resolveSandboxMapCapability('arena', '1v1').kind,
      resolveSandboxMapCapability('arabia', '1v1').kind,
      resolveSandboxMapCapability('black-forest', '1v1').kind,
      resolveSandboxMapCapability('nomad', '1v1').kind,
    ]).toEqual(['full_plan', 'full_plan', 'forest_choke_trial', 'nomad_first_vil_trial']);
    expect(new Set(MAP_CATALOG.maps.map((m) => m.id)).has('arena')).toBe(true);
  });

  it('竞技场 46 条团战路段、4v4 双内家、四档资源守恒与开放图前向降级', () => {
    expect(computeReplayMetricRange([13.6, 20, 22.2])).toEqual({ min: 13.6, typical: 20, max: 22.2 });
    let teamRoutes = 0;
    for (const size of TEAM_SIZES) {
      const routes = getSpatialRoutes(getMapPhysicalModel('arena', size)!);
      teamRoutes += routes.length;
      for (const r of routes) {
        expect(r.metric.status === 'known' && r.metric.measurementBasis === 'straight_line_lower_bound' && r.metric.provenance.kind === 'seed_measured', r.routeId).toBe(true);
        if (r.metric.status !== 'known') continue;
        const q = r.metric.samples!.quantiles!;
        expect(r.metric.range).toEqual({ min: q.p10, typical: q.p50, max: q.p90 });
        expect(r.metric.walkableCompanion?.algorithm).toBe('weighted_8dir_no_squeeze');
        expect((r.metric.walkableCompanion?.range.typical ?? 0) >= r.metric.range.typical && (r.metric.walkableCompanion?.detourRatio?.min ?? 0) >= 1).toBe(true);
      }
    }
    expect(teamRoutes).toBe(46);

    const m3 = getMapPhysicalModel('arena', '3v3')!;
    const m4 = getMapPhysicalModel('arena', '4v4')!;
    expect([getSpatialRoute(m4, 'pocket_to_ally_pocket_wall', 'pocket')?.metric.status, getSpatialRoute(m4, 'pocket_to_ally_pocket_gate', 'pocket')?.metric.status, getSpatialRoute(m3, 'pocket_to_ally_pocket_wall', 'pocket')]).toEqual(['known', 'known', undefined]);
    const sameW = getSpatialRoute(m4, 'pocket_to_ally_same_flank_wall', 'pocket')!.metric;
    const oppW = getSpatialRoute(m4, 'pocket_to_ally_opposite_flank_wall', 'pocket')!.metric;
    expect(sameW.status === 'known' && oppW.status === 'known' && sameW.range.typical < oppW.range.typical).toBe(true);

    for (const m of getMapModelsForMap('arena')) {
      expect([m.backGoldReference, m.goldPositionSamples, m.goldExposureStats?.isMultiSeedCalibrated, m.elevationProfile?.isMultiSeedCalibrated, m.enclosureProfile?.isMultiSeedCalibrated]).toEqual([undefined, undefined, true, true, true]);
      const sheep = summarizeZoneResources(m, { herd: 'sheep' });
      const cow = summarizeZoneResources(m, { herd: 'cow' });
      expect([sheep.inside.gold.nominalAmount, sheep.inside.stone.nominalAmount, sheep.herdPreset?.netFoodTypical, cow.herdPreset?.netFoodTypical]).toEqual([8800, 1750, 720, 945]);
      if (m.matchSize !== '1v1') {
        expect([m.distances.ownGateToRelicMedianTiles.status, m.distances.forwardWorkshopToEnemyWallTiles.status, m.topology.backForestCutDepthTiles.status]).toEqual(['known', 'unknown', 'unknown']);
      }
    }

    // 模拟无路线开放图安全降级
    const open = structuredClone(getMapPhysicalModel('arena', '1v1')!);
    open.mapId = 'open-test-map';
    open.topology = { ...open.topology, enclosedKind: 'open', wallThicknessTiles: 0, backForestCuttable: false };
    open.startingAssets = { ...open.startingAssets, initialPresetWall: false, presetWallBuildingId: null, initialPresetGate: false, presetGateBuildingId: null, freeEarlyEnclosure: false };
    open.distances = clearAllDistances('开放图未测占位');
    delete open.spatialRoutes;
    delete open.roleSiteDistances;
    delete open.goldExposureStats;
    delete open.elevationProfile;
    delete open.enclosureProfile;
    expect(validateDocument('data/game/mapModels.json', wrapMap(open)).valid).toBe(true);
    const parsedOpen = parseMapModelsData(wrapMap(open)).maps[0]!;
    expect([generateRingTopologySlots(parsedOpen).slots.length, generateRingTopologySlots(parsedOpen).edges, getSpatialRoutes(parsedOpen)]).toEqual([2, [], []]);
  });

  it('Schema 与运行期解析全量 fail-closed 拒收畸形输入及 0-TC/Profile/goldPositionSamples 边界', () => {
    const firstMap = (d: Record<string, unknown>) => (d.maps as Record<string, Record<string, Record<string, unknown>>>[])[0]!;
    const schemaInvalid: Array<[string, (doc: Record<string, unknown>) => unknown]> = [
      ['缺 provenance', (d) => { delete firstMap(d).teamLayout!.provenance; return d; }],
      ['非法 kind', (d) => { (firstMap(d).teamLayout!.provenance as Record<string, unknown>).kind = 'guess'; return d; }],
      ['缺 assumptions', (d) => { delete ((firstMap(d).distances!.forwardWorkshopToEnemyWallTiles as Record<string, Record<string, unknown>>).provenance!).assumptions; return d; }],
      ['known 配 unknown kind', (d) => { ((firstMap(d).distances!.mainGoldToWallTiles as Record<string, Record<string, unknown>>).provenance!).kind = 'unknown'; return d; }],
      ['unknown 带 range', (d) => { (firstMap(d).topology!.backForestCutDepthTiles as Record<string, unknown>).range = { min: 1, typical: 2, max: 3 }; return d; }],
      ['未来日期', (d) => { (d.meta as Record<string, string>).checkedAt = '2099-01-01'; return d; }],
      ['非法日期', (d) => { (d.meta as Record<string, string>).checkedAt = '2026-13-40'; return d; }],
      ['泄露 SHA', (d) => { ((firstMap(d).zones!.center) as Record<string, unknown>).neutralMinesNote = 'SHA256: abcdef123456'; return d; }],
      ['泄露路径', (d) => { ((firstMap(d).zones!.center) as Record<string, unknown>).relicPlacementNote = '见 data/game/mapModels.json'; return d; }],
      ['顶层未知字段', (d) => ({ ...d, extra: 1 })],
    ];
    for (const [label, mutate] of schemaInvalid) {
      expect(validateDocument('data/game/mapModels.json', mutate(cloneData())).valid, label).toBe(false);
    }

    const parseInvalid: Array<[string, () => unknown, RegExp]> = [
      ['重复复合键', () => { const d = cloneData() as { maps: unknown[] }; d.maps.push(structuredClone(d.maps[0])); return d; }, /重复/],
      ['4v4 huge', () => { const d = cloneData() as { maps: { matchSize: string; sizePreset: string }[] }; d.maps.find((m) => m.matchSize === '4v4')!.sizePreset = 'huge'; return d; }, /数据.*校验/],
      ['4v4 side 240', () => { const d = cloneData() as { maps: { matchSize: string; topology: { widthTiles: number; heightTiles: number } }[] }; const m = d.maps.find((x) => x.matchSize === '4v4')!; m.topology.widthTiles = 240; m.topology.heightTiles = 240; return d; }, /数据.*校验/],
      ['2v2 6 players', () => { const d = cloneData() as { maps: { matchSize: string; playerCount: number }[] }; d.maps.find((m) => m.matchSize === '2v2')!.playerCount = 6; return d; }, /数据.*校验/],
      ['3v3 缺 pocket', () => { const d = cloneData() as { maps: { matchSize: string; teamLayout: { availableRoles: string[] } }[] }; d.maps.find((m) => m.matchSize === '3v3')!.teamLayout.availableRoles = ['flank']; return d; }, /数据.*校验/],
      ['schemaVersion=1', () => { const d = cloneData() as { meta: { schemaVersion: number } }; d.meta.schemaVersion = 1; return d; }, /数据.*校验/],
      ['spatialRoutes 倒置', () => { const d = cloneData() as { maps: { spatialRoutes: { metric: { range: { min: number; typical: number; max: number } } }[] }[] }; d.maps[0]!.spatialRoutes[0]!.metric.range = { min: 45, typical: 38, max: 42 }; return d; }, /min <= typical <= max/],
      ['非正样本值', () => { const d = cloneData() as { maps: { distances: { ownGateToEnemyGateTiles: { samples: { directions: { labelZh: string; tiles: number }[] } } } }[] }; d.maps[0]!.distances.ownGateToEnemyGateTiles.samples.directions = [{ labelZh: 'P1', tiles: 0 }]; return d; }, /数据.*校验/],
      ['ownTcToEnemyWall 合成求和失配', () => { const d = cloneData() as { maps: { distances: { ownTcToEnemyWallTiles: { range: { min: number; typical: number; max: number }; samples?: unknown; provenance: { kind: string; assumptions?: string[] } } } }[] }; const m = d.maps[0]!.distances.ownTcToEnemyWallTiles; delete m.samples; m.provenance.kind = 'modeled_estimate'; m.provenance.assumptions = ['夹具']; m.range = { min: 52, typical: 59, max: 64 }; return d; }, /ownTcToEnemyWallTiles/],
      ['无 sheep 预设', () => { const d = cloneData() as { maps: { zones: { inside: { naturalFood: { herdPresets: unknown[] } } } }[] }; d.maps[0]!.zones.inside.naturalFood.herdPresets = [d.maps[0]!.zones.inside.naturalFood.herdPresets[1]]; return d; }, /sheep/],
      ['29 局标多种子', () => { const d = cloneData() as { maps: { matchSize: string; spatialRoutes: { metric: { samples: { sampleMatchCount: number; isMultiSeedCalibrated: boolean } } }[] }[] }; const s = d.maps.find((m) => m.matchSize === '3v3')!.spatialRoutes[0]!.metric.samples; s.sampleMatchCount = 29; s.isMultiSeedCalibrated = true; return d; }, /30/],
      ['29 局 seed_measured', () => { const m = structuredClone(getMapPhysicalModel('arena', '4v4')!); m.enclosureProfile = { ...m.enclosureProfile!, sampleMatchCount: 29, isMultiSeedCalibrated: false }; return wrapMap(m); }, /seed_measured/],
      ['非法 roleSiteDistances', () => { const m = structuredClone(getMapPhysicalModel('arena', '4v4')!); m.roleSiteDistances = { solo: { siteWoodFromTcTiles: makeCalibratedMetric('arena') } }; return wrapMap(m); }, /可用角色/],
      ['绕行倍率 < 1', () => { const m = structuredClone(getMapPhysicalModel('arena', '4v4')!); m.roleSiteDistances = { flank: { siteWoodFromTcTiles: { ...makeCalibratedMetric('arena'), detourRatio: qSummary(0.95, 1, 1.1, 1.2, 1.3) } } }; return wrapMap(m); }, /绕行倍率/],
      ['3v3 非法双内家路线', () => { const m3 = structuredClone(getMapPhysicalModel('arena', '3v3')!); const r4 = getMapPhysicalModel('arena', '4v4')!.spatialRoutes!.find((r) => r.routeId === 'pocket_to_ally_pocket_wall')!; m3.spatialRoutes = [...(m3.spatialRoutes ?? []), r4]; return wrapMap(m3); }, /4v4/],
      ['游牧 1v1 带友方路线', () => { const n = structuredClone(getMapPhysicalModel('nomad', '4v4')!); n.matchSize = '1v1'; n.playerCount = 2; n.sizePreset = 'tiny'; n.topology.widthTiles = 120; n.topology.heightTiles = 120; n.teamLayout = { ...n.teamLayout, playersPerTeam: 1, mapScaleSideFactor: 1.2 }; n.nomadProfile = { ...n.nomadProfile!, actualGridDimensionTiles: 126 }; return wrapMap(n); }, /1v1 禁止/],
      ['游牧 TC != 0', () => { const n = structuredClone(getMapPhysicalModel('nomad', '4v4')!); n.startingAssets.townCenterCount = 1; return wrapMap(n); }, /townCenterCount/],
      ['游牧网格边长错配', () => { const n = structuredClone(getMapPhysicalModel('nomad', '4v4')!); n.nomadProfile = { ...n.nomadProfile!, actualGridDimensionTiles: 220 }; return wrapMap(n); }, /actualGridDimensionTiles/],
      ['游牧贴脸倒置', () => { const n = structuredClone(getMapPhysicalModel('nomad', '4v4')!); n.nomadProfile = { ...n.nomadProfile!, closeDropRates: { ...n.nomadProfile!.closeDropRates, under18PlayerRatio: ratioSummary(60, 240), under25PlayerRatio: ratioSummary(40, 240) } }; return wrapMap(n); }, /<18/],
      ['竞技场 TC=0', () => { const a = structuredClone(getMapPhysicalModel('arena', '1v1')!); a.startingAssets.townCenterCount = 0; return wrapMap(a); }, /townCenterCount/],
      ['竞技场空矿簇', () => { const a = structuredClone(getMapPhysicalModel('arena', '1v1')!); a.zones.inside.gold = { ...a.zones.inside.gold, clusters: [] }; return wrapMap(a); }, /clusters/],
    ];
    for (const [label, build, re] of parseInvalid) expect(() => parseMapModelsData(build()), label).toThrow(re);

    // assertGoldPositionSamples 放行 forest_choke 零墙厚，拒收竞技场零墙厚与符号/隔墙失配
    const mkWalllessGold = () => ({
      status: 'unknown' as const, unit: 'tiles' as const, wallThicknessTiles: 0 as const, version: 'DE Update 188329', matchIds: ['526296704'],
      sampleMatchCount: 1, isMultiSeedCalibrated: false, reason: '夹具', axisNoteZh: '夹具主轴',
      samples: [{ matchId: '526296704', slot: 'P1', role: 'flank' as const, referenceOpponentSlot: 'P2', centroid: { x: 40, y: 40 }, axialProjectionTiles: 4.5, classification: 'forward' as const }],
      provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'fixture', unit: 'tiles', conditions: '夹具', summary: '夹具' },
    });
    const bfDoc = structuredClone(MAP_MODELS_DATA);
    bfDoc.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === '4v4')!.goldPositionSamples = mkWalllessGold();
    expect(() => parseMapModelsData(bfDoc)).not.toThrow();
    const arDoc = structuredClone(MAP_MODELS_DATA);
    const ar4 = arDoc.maps.find((m) => m.mapId === 'arena' && m.matchSize === '4v4')!;
    ar4.topology = { ...ar4.topology, wallThicknessTiles: 0 };
    ar4.goldPositionSamples = mkWalllessGold();
    expect(() => parseMapModelsData(arDoc)).toThrow(/墙厚为正/);
  });
});

describe('按图懒加载录像清单与 83 图编辑 provenance 契约', () => {
  it.each(['arena', 'arabia', 'black-forest', 'nomad'] as const)('真实清单 %s.json 通过 Schema 与运行期解析且去重完整', (mapId) => {
    const file = `data/game/map-replay-manifests/${mapId}.json`;
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    expect(validateDocument(file, raw)).toMatchObject({ valid: true, problems: [] });
    const manifest = parseMapReplayManifest(raw, mapId);
    expect([manifest.mapId, manifest.targetBuild, hasMapReplayManifest(mapId)]).toEqual([mapId, 188329, true]);
    for (const size of MAP_SIZES) {
      const slice = manifest.sizes[size]!;
      expect(slice.entries, `${mapId}:${size}`).toHaveLength(slice.sampleMatchCount);
      expect(new Set(slice.entries.map((e) => e.matchId)).size, `${mapId}:${size}`).toBe(slice.sampleMatchCount);
      expect(slice.sampleMatchCount >= 30 && slice.isMultiSeedCalibrated, `${mapId}:${size}`).toBe(true);
      if (mapId === 'black-forest' && size === '1v1') {
        expect(slice.sampleMatchCount >= 32, 'black-forest:1v1').toBe(true);
      }
      for (const e of slice.entries) expect([e.build, /^[0-9a-f]{64}$/.test(e.replaySha256)]).toEqual([188329, true]);
    }
  });

  it('清单 store 并发去重、失败清缓存重试、非法拒收与 83 图 mapCatalog provenance 一致', async () => {
    const sample: MapReplayManifest = {
      schemaVersion: 1, mapId: 'black-forest', generatedAt: '2026-12-08', targetBuild: 188329,
      sizes: {
        '1v1': { sampleMatchCount: 0, isMultiSeedCalibrated: false, leaderboardSources: [], ratingBands: [], revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 0 }, noteZh: '无样本', entries: [] },
        '4v4': {
          sampleMatchCount: 1, isMultiSeedCalibrated: false, leaderboardSources: ['rm_team'], ratingBands: ['1200-1400'], revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 1 }, noteZh: '代表样本',
          entries: [{ matchId: '526082928', profileId: '123456', guid: '00029e6a-2a86-4d48-b97b-cd7381c883c2', leaderboard: 'rm_team', ratingBand: '1200-1400', revealMap: 'explored', playedAt: '2026-12-07', build: 188329, replaySha256: 'a'.repeat(64), actualGridDim: 220, summaryMetrics: { chokeCount: 1, mainChokeWidthTiles: 6, detourRatio: 1.21 } }],
        },
      },
    };
    expect(validateDocument('data/game/map-replay-manifests/black-forest.json', sample).valid).toBe(true);
    const s4 = sample.sizes['4v4']!;
    const badSha = { ...sample, sizes: { ...sample.sizes, '4v4': { ...s4, entries: [{ ...s4.entries[0]!, replaySha256: 'not-a-sha' }] } } };
    expect(() => parseMapReplayManifest(badSha, 'black-forest')).toThrow(/replaySha256/);
    const badReveal = { ...sample, sizes: { ...sample.sizes, '4v4': { ...s4, revealMapBreakdown: { normalMatchCount: 1, exploredMatchCount: 1 } } } };
    expect(() => parseMapReplayManifest(badReveal, 'black-forest')).toThrow(/revealMapBreakdown/);
    const earlyCal = { ...sample, sizes: { ...sample.sizes, '4v4': { ...s4, isMultiSeedCalibrated: true } } };
    expect(() => parseMapReplayManifest(earlyCal, 'black-forest')).toThrow(/30/);

    let calls = 0;
    const store = createMapReplayManifestStore({ 'black-forest': '/assets/bf.json' });
    expect([store.has('black-forest'), store.has('unknown'), store.getUrl('black-forest'), store.peek('black-forest'), await store.load('unknown')]).toEqual([true, false, '/assets/bf.json', null, null]);
    await expect(store.load('black-forest', { fetcher: vi.fn(async () => ({ ok: false, status: 503 }) as Response) })).rejects.toThrow(/503/);
    expect(store.peek('black-forest')).toBeNull();
    const okFetch = vi.fn(async () => (++calls, { ok: true, status: 200, json: async () => sample } as Response));
    const [r1, r2] = await Promise.all([store.load('black-forest', { fetcher: okFetch }), store.load('black-forest', { fetcher: okFetch })]);
    expect([calls, r1?.mapId, r2?.mapId, store.peek('black-forest')?.mapId]).toEqual([1, 'black-forest', 'black-forest', 'black-forest']);
    store.clear('black-forest');
    expect([hasMapReplayManifest('islands'), getMapReplayManifestUrl('islands'), peekMapReplayManifest('islands'), await loadMapReplayManifest('islands')]).toEqual([false, null, null, null]);
    clearMapReplayManifestCache();

    // 83 图 provenance
    const meta = JSON.parse(readFileSync('data/sources/map_catalog_meta.json', 'utf8')) as Record<string, { source?: string; checkedAt?: string }>;
    const cat = JSON.parse(readFileSync('data/game/mapCatalog.json', 'utf8')) as { maps: { id: string; source: string; checkedAt: string }[] };
    expect([Object.keys(meta).length, cat.maps.length]).toEqual([83, 83]);
    for (const m of cat.maps) expect([m.source, /^\d{4}-\d{2}-\d{2}$/.test(m.checkedAt), m.checkedAt]).toEqual(['editorial', true, meta[m.id]?.checkedAt]);
    expect(validateDocument('data/game/mapCatalog.json', cat).valid).toBe(true);
    const badCat = structuredClone(cat) as { maps: Record<string, unknown>[] };
    badCat.maps[0]!.checkedAt = '2099-01-01';
    expect(validateDocument('data/game/mapCatalog.json', badCat).valid).toBe(false);
    badCat.maps[0]!.checkedAt = '2026-01-01';
    badCat.maps[0]!.source = 'http://example.com';
    expect(validateDocument('data/game/mapCatalog.json', badCat).valid).toBe(false);
  });
});
