import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel, MAP_MODELS_DATA, parseMapModelsData } from '../../src/data/mapModels';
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
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { hasMapHerdChoice } from '../../src/domain/mapHerdPresets';
import { resolveMapStartingAssets, summarizeZoneResources } from '../../src/domain/mapModel';
import { getQuantileTierLabels } from '../../src/domain/mapMetricFormat';
import type { MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { getSpatialRoute } from '../../src/domain/mapSpatial';
import { resolveSandboxMapCapability, setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { MapArabiaOpennessSlot } from '../../src/features/maps/components/MapArabiaOpennessSlot';
import { MapForestChokeWorkbenchBody } from '../../src/features/maps/components/MapForestChokeWorkbenchBody';
import { MapNomadWorkbenchBody } from '../../src/features/maps/components/MapNomadWorkbenchBody';
import { MapProvenanceDetails } from '../../src/features/maps/components/MapProvenanceDetails';
import { MapSandboxCard } from '../../src/features/maps/components/MapSandboxCard';
import { MapZoneLedger } from '../../src/features/maps/components/MapZoneLedger';
import { computeForestChokeTopologyLayout } from '../../src/features/maps/mapForestChokeTopologyLayout';
import { formatMapDurationMmSs } from '../../src/features/maps/mapNomadFormat';
import { buildNomadProvenanceBasisRows } from '../../src/features/maps/mapNomadProvenanceRows';
import { buildNomadTopologyLayout } from '../../src/features/maps/mapNomadTopologyLayout';
import { computeOpenTeamTopologyLayout } from '../../src/features/maps/mapOpenTeamTopologyLayout';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../../src/features/maps/mapProvenanceRows';
import {
  allowedPrimaryRoutesFor,
  buildForestChokeRouteCards,
  buildSpatialRouteCards,
  getSpatialRoleCaveat,
  normalizePrimaryRouteId,
  resolveFlankPairedComparison,
  resolveRouteFamilyForModel,
} from '../../src/features/maps/mapSpatialUi';
import { detectLabelOverlaps, TOPO_VIEWBOX_SIZE, type TopoLabelBox } from '../../src/features/maps/mapTopologyShared';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildWorkbenchHeaderCopy, getDistanceBasisMeta, resolveQuantileBand } from '../../src/features/maps/mapWorkbenchFormat';
import { CORE_CATALOG, renderInRouter, TREES } from './helpers/coreContext';
import { htmlText, makeBf1v1Fixture, MAP_SIZES, MAP_TIERS, PLAYERS_PER_MATCH, TEAM_SIZES } from './helpers/maps';

const SCALE_BAR_BOX = { x: 256, y: 390, width: 156, height: 24 } as const;
const WALL_UNKNOWN_KEYS = [
  'mainGoldToWallTiles', 'mainStoneToWallTiles', 'tcToFrontWallTiles', 'tcToOwnGateTiles',
  'ownGateToEnemyGateTiles', 'ownGateToEnemyGateOnlyTiles', 'ownTcToEnemyWallTiles', 'forwardWorkshopToEnemyWallTiles',
] as const;

const boxesOverlap = (a: TopoLabelBox, b: typeof SCALE_BAR_BOX) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

describe('阿拉伯与竞技场工作台：开放数据契约、2D 开放拓扑 0 碰撞与溯源隔离', () => {
  it('阿拉伯 4 档校准、8 项围墙 unknown、边家对照三态与开放拓扑全组合 0 重叠', () => {
    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arabia', size)!;
      const cal = resolveMapCalibrationSummary(m);
      const cap = resolveMapWorkbenchCapabilities(m, MAP_SIZES);
      expect([m.topology.enclosedKind, m.goldPositionSamples, cal.state, cap.viewMode, cap.isSupportedViewMode], size).toEqual([
        'open', undefined, 'calibrated', size === '1v1' ? 'open_1v1' : 'open_team', true,
      ]);
      for (const wk of WALL_UNKNOWN_KEYS) expect(m.distances[wk].status, `${size}.${wk}`).toBe('unknown');
      expect(m.distances.ownTcToEnemyTcTiles?.status).toBe('known');
      for (const rk of ['ownGateToRelicNearestTiles', 'ownGateToRelicMedianTiles', 'ownGateToRelicFarthestTiles'] as const) {
        const rm = m.distances[rk];
        expect(rm.status === 'known' && rm.fromZh === '己方城镇中心边缘' && Boolean(rm.walkableCompanion), `${size}.${rk}`).toBe(true);
      }
      expect([m.goldExposureStats?.isMultiSeedCalibrated, m.elevationProfile?.isMultiSeedCalibrated, m.opennessProfile?.isMultiSeedCalibrated]).toEqual([true, true, true]);
      expect(`${m.rmsAnchor.publicNotes} ${m.zones.center.relicPlacementNote} ${m.zones.center.neutralMinesNote}`).not.toMatch(/3 场|3 局|待多种子校准/);
      const header = buildWorkbenchHeaderCopy(m, { isOpenMap: true, isTeamSize: size !== '1v1', sizePresetZh: m.sizePreset, calibration: cal });
      expect(`${header.title} ${header.metaSuffix} ${header.intro}`).not.toMatch(/3 场|3 局|7 行|6 出生位/);
    }

    const ar4 = getMapPhysicalModel('arabia', '4v4')!;
    expect(ar4.spatialRoutes?.find((r) => r.routeId === 'pocket_to_ally_pocket_tc')).toMatchObject({ fromRole: 'pocket', toRole: 'pocket', relationKind: 'ally_adjacent' });
    const makePair = (directVal: number, allyVal: number) => {
      const m = structuredClone(ar4);
      for (const r of m.spatialRoutes ?? []) {
        if (r.routeId === 'flank_to_direct_enemy_tc' && r.metric.status === 'known' && r.metric.walkableCompanion) Object.assign(r.metric.walkableCompanion, { range: { min: directVal, typical: directVal, max: directVal } });
        if (r.routeId === 'flank_to_ally_pocket_tc' && r.metric.status === 'known' && r.metric.walkableCompanion) Object.assign(r.metric.walkableCompanion, { range: { min: allyVal, typical: allyVal, max: allyVal } });
      }
      return resolveFlankPairedComparison(m, 'typical')!;
    };
    expect(makePair(62, 50)).toMatchObject({ tone: 'good', badgeText: '己内近 12.0 格' });
    expect(makePair(48, 56)).toMatchObject({ tone: 'warn', badgeText: '敌边近 8.0 格' });
    expect(makePair(55.01, 55.0)).toMatchObject({ tone: 'neutral', badgeText: '两路持平' });

    // 1v1 + 2v2..4v4 开放拓扑全组合 0 重叠 & 比例尺避让
    const ar1 = getMapPhysicalModel('arabia', '1v1')!;
    for (const tier of MAP_TIERS) {
      const l1 = computeOpenTopologyLayout({ model: ar1, seed: tier });
      expect(detectLabelOverlaps(l1.labelBoxes)).toEqual([]);
      for (const b of l1.labelBoxes) expect(b.x >= 6 && b.x + b.width <= 414 && b.y >= 6 && b.y + b.height <= 414 && !boxesOverlap(b, SCALE_BAR_BOX)).toBe(true);
    }
    let combos = 0;
    for (const size of TEAM_SIZES) {
      const m = getMapPhysicalModel('arabia', size)!;
      const fam = resolveRouteFamilyForModel(m);
      expect(fam).toBe('open_tc');
      for (const role of m.teamLayout.availableRoles) {
        for (const routeId of allowedPrimaryRoutesFor(size, role, fam, m)) {
          for (const seed of MAP_TIERS) {
            combos += 1;
            const layout = computeOpenTeamTopologyLayout({ model: m, role, activeRouteId: routeId, seed });
            const lines = (layout.primaryLine ? 1 : 0) + layout.referenceLines.length;
            expect([layout.scaleBarTiles, layout.slots.length, lines >= 1 && lines <= 3, detectLabelOverlaps(layout.labelBoxes)]).toEqual([20, PLAYERS_PER_MATCH[size], true, []]);
            for (const b of layout.labelBoxes) expect(b.x >= 6 && b.x + b.width <= 414 && b.y >= 6 && b.y + b.height <= 414 && !boxesOverlap(b, SCALE_BAR_BOX)).toBe(true);
          }
        }
      }
    }
    expect(combos).toBeGreaterThanOrEqual(60);
  });

  it('竞技场 4v4 双内家 UI、溯源行零单局拼串与阿拉伯开放板块桌面/手机折叠及零石墙串味', () => {
    expect([allowedPrimaryRoutesFor('4v4', 'pocket').length, allowedPrimaryRoutesFor('3v3', 'pocket').length, normalizePrimaryRouteId('4v4', 'pocket', 'pocket_to_ally_pocket_gate'), getSpatialRoleCaveat('4v4', 'pocket')]).toEqual([
      7, 6, 'pocket_to_ally_pocket_wall', null,
    ]);
    expect(getSpatialRoleCaveat('3v3', 'pocket')).toBeTruthy();
    expect(buildSpatialRouteCards(getMapPhysicalModel('arena', '4v4')!, 'pocket').some((c) => c.primaryRouteId === 'pocket_to_ally_pocket_wall' && c.secondaryRouteId === 'pocket_to_ally_pocket_gate')).toBe(true);
    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const cal = resolveMapCalibrationSummary(m);
      expect(buildProvenanceSummaryCards(m, cal)).toHaveLength(4);
      const rows = buildProvenanceBasisRows(m, m.teamLayout.defaultRole, cal);
      expect(rows.length).toBeGreaterThanOrEqual(8);
      for (const r of rows) expect(r.note).not.toMatch(/\b\d{9}\b/);
    }

    const ar4 = getMapPhysicalModel('arabia', '4v4')!;
    const cal4 = resolveMapCalibrationSummary(ar4);
    const deskHtml = renderToStaticMarkup(createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal4 }));
    expect(deskHtml).toContain('data-testid="map-arabia-openness-details-inline"');
    expect(deskHtml).toContain('背向地图中心轴复核（朝地图外缘为背）');
    expect(deskHtml).not.toMatch(/高差[^<]*格/);
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
    try {
      const mobHtml = renderToStaticMarkup(createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal4 }));
      expect(mobHtml).toContain('data-testid="map-arabia-openness-details"');
    } finally {
      if (prevWin === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWin;
    }

    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arabia', size)!;
      const cal = resolveMapCalibrationSummary(m);
      const zHtml = renderToStaticMarkup(createElement(MapZoneLedger, { model: m, zoneSummary: summarizeZoneResources(m) }));
      expect(zHtml).toContain('map-open-deer-chicken-note');
      expect(zHtml).not.toContain('map-open-axis-details');
      const pHtml = renderToStaticMarkup(createElement(MapProvenanceDetails, { id: 'p', model: m, role: m.teamLayout.defaultRole, calibration: cal, open: true }));
      expect(pHtml).toContain('零预置围墙');
      expect(pHtml).not.toMatch(/墙半径|城门|石墙/);
    }
  });
});

describe('黑森林工作台：1v1 三诚实态、全 25 路段 0 叠字与沙盘单局试算边界', () => {
  it('黑森林四档实测属性、1v1 三态夹具、非石墙溯源行与 75 态树海拓扑 0 叠字', () => {
    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('black-forest', size)!;
      expect([m.topology.enclosedKind, m.topology.wallThicknessTiles, m.topology.hasWater, m.zones.center.relicCount]).toEqual(['forest_choke', 0, true, m.playerCount * 2]);
      if (size !== '1v1') {
        const cp = m.chokepointProfile!;
        expect(cp.sampleMatchCount >= 30 && cp.isMultiSeedCalibrated && cp.thinForestWallTiles.p50 > 0 && cp.mainChokeWidthTiles.p50 > 0, size).toBe(true);
        const wb = cp.widthBucketRatios;
        expect(wb.narrowLe6.count + wb.medium7To12.count + wb.wideGt12.count).toBe(wb.narrowLe6.total);
        expect(cp.revealMapBreakdown!.normalMatchCount + cp.revealMapBreakdown!.exploredMatchCount).toBe(cp.sampleMatchCount);
      }
    }

    const [mA, mB, mC] = (['stateA', 'stateB', 'stateC'] as const).map(makeBf1v1Fixture) as [MapPhysicalModel, MapPhysicalModel, MapPhysicalModel];
    for (const fx of [mA, mB, mC]) {
      expect(() => parseMapModelsData({ meta: structuredClone(MAP_MODELS_DATA.meta), maps: [...structuredClone(MAP_MODELS_DATA.maps.filter((x) => !(x.mapId === 'black-forest' && x.matchSize === '1v1'))), fx] })).not.toThrow();
    }
    const [calA, calB, calC] = [mA, mB, mC].map(resolveMapCalibrationSummary) as [ReturnType<typeof resolveMapCalibrationSummary>, ReturnType<typeof resolveMapCalibrationSummary>, ReturnType<typeof resolveMapCalibrationSummary>];
    expect([calA.state, calB.state, calC.state, calC.scriptFile]).toEqual(['calibrated', 'small_sample', 'rms_only', 'Black_Forest.rms']);
    const qs = { min: 0, p10: 1, p50: 2, p90: 2, max: 4 };
    expect([resolveQuantileBand(qs, 'min', 'calibrated'), resolveQuantileBand(qs, 'min', 'small_sample'), resolveQuantileBand(qs, 'max', 'small_sample'), getQuantileTierLabels('small_sample').spanPrefix]).toEqual([
      { value: 1, lo: 1, hi: 2 }, { value: 0, lo: 0, hi: 4 }, { value: 4, lo: 0, hi: 4 }, '最小–最大',
    ]);
    expect(buildProvenanceSummaryCards(mB, calB).map((c) => `${c.atoms.join(' ')} ${c.note}`).join(' ')).toContain('常规 5');
    for (const [fx, cal] of [[mA, calA], [mB, calB], [mC, calC]] as const) {
      const rows = buildProvenanceBasisRows(fx, fx.teamLayout.defaultRole, cal);
      expect(rows.map((r) => `${r.label}:${r.basis}:${r.note}`).join('\n')).not.toMatch(/预置石墙|己方城门|隔墙净距/);
    }

    const renderNote = (model: MapPhysicalModel) => {
      const html = renderToStaticMarkup(createElement(MapForestChokeWorkbenchBody, {
        model, state: { size: model.matchSize, role: model.teamLayout.defaultRole, route: null, seed: 'typical', herd: 'sheep' },
        actions: { patchState: () => undefined, switchSize: () => undefined, switchRole: () => undefined, selectRoute: () => undefined },
        calibration: resolveMapCalibrationSummary(model), zoneSummary: summarizeZoneResources(model, { herd: 'sheep' }),
      }));
      return htmlText(html.match(/<div[^>]*data-testid="map-wb-forest-scope-note"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '');
    };
    expect(renderNote(mA)).toContain('带入 1v1 单局试算');
    expect(renderNote(getMapPhysicalModel('black-forest', '4v4')!)).toContain('改用 1v1 单局试算');
    expect(renderNote(mC)).toBe('黑森林 1v1 缺少同版实测录像，仅展示地图脚本约束，暂不提供沙盘试算入口。');

    const bySize: Record<MapMatchSize, MapPhysicalModel> = { '1v1': mA, '2v2': getMapPhysicalModel('black-forest', '2v2')!, '3v3': getMapPhysicalModel('black-forest', '3v3')!, '4v4': getMapPhysicalModel('black-forest', '4v4')! };
    let totalCards = 0;
    for (const [size, role] of [['1v1', 'solo'], ['2v2', 'flank'], ['3v3', 'flank'], ['3v3', 'pocket'], ['4v4', 'flank'], ['4v4', 'pocket']] as readonly [MapMatchSize, MapPlayerRole][]) {
      const m = bySize[size];
      const cal = resolveMapCalibrationSummary(m);
      for (const card of buildForestChokeRouteCards(m, role)) {
        totalCards += 1;
        for (const seed of MAP_TIERS) {
          const l = computeForestChokeTopologyLayout({ model: m, role, activeRouteId: card.primaryRouteId, seed, calibrationState: cal.state });
          expect(detectLabelOverlaps(l.labelBoxes), `${size}:${role}:${card.primaryRouteId}:${seed}`).toEqual([]);
          expect(l.slots.every((s) => Number.isFinite(s.tc.x) && s.tc.x >= 0 && s.tc.x <= 420 && Number.isFinite(s.tc.y) && s.tc.y >= 0 && s.tc.y <= 420)).toBe(true);
          if (size === '1v1') {
            expect([l.slots[0]!.roleChar, l.slots[1]!.roleChar]).toEqual(['我', '敌']);
            expect(l.slots[0]!.tc.x).toBeCloseTo(65.6, 1);
            expect(l.slots[1]!.tc.x).toBeCloseTo(354.4, 1);
          }
        }
      }
    }
    expect(totalCards).toBe(25);
  });

  it('黑森林与游牧沙盘能力隔离与 CustomBuildGoal 校验边界', () => {
    const bf1 = getMapPhysicalModel('black-forest', '1v1')!;
    expect([
      isSandboxSupportedMapId('black-forest'), getSandboxMapPhysicalModel('black-forest'), isSandboxFullPlanMapModel(bf1),
      isSandboxEconomyMapModel(bf1), getSandboxEconomyMapModel('black-forest')?.mapId ?? null, formatMapEnvLabel('black-forest'),
      mapHasWater('black-forest'), supportsMapHerdChoice('black-forest'),
    ]).toEqual([false, null, false, true, 'black-forest', '黑森林 1v1 · 单局样本', true, true]);
    expect(resolveSandboxMapCapability('black-forest', '1v1')).toMatchObject({ kind: 'single_match_trial', trialKind: 'bf_1v1', canSolveDirectly: true, supportsTierChoice: false, supportsHerdChoice: true, supportsFullStrategy: false });
    expect(resolveBuildMapEnv('black-forest', 'max')).toMatchObject({ kind: 'unmodeled_known', mapId: null });
    const rulesFor = rulesForCustomBuild(CORE_CATALOG);
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=black-forest&tier=max'), rulesFor).mapRequestError?.kind).toBe('team_size_reference_only');
    const decAb = decodeCustomBuildQuery(new URLSearchParams('mode=ab&map=black-forest&b_map=black-forest&b_tier=max'), rulesFor);
    expect([decAb.draft.mapId, decAb.unknown.some(([k]) => k === 'b_map' || k === 'b_tier')]).toEqual([null, false]);
    expect(validateCustomBuildGoal({ core: CORE, trees: TREES, eco: ECO }, {
      schemaVersion: 1, civ: 'Generic', targetAge: 2, milestoneBuildings: [], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      techs: { loom: 'none', ecoTechs: [] }, mapFood: { sheep: 8, boar: 2, berries: 6, deerCount: 0 }, simParams: { walkTiles: 4, nearTiles: 2, autoHouses: true },
      overrides: {}, mapContext: { mapId: 'black-forest', tier: 'typical', hasWater: true },
    }).ok).toBe(true);
    const nomadGoal = validateCustomBuildGoal({ core: CORE, trees: TREES, eco: ECO }, {
      schemaVersion: 1, civ: 'Generic', targetAge: 2, milestoneBuildings: [{ buildingId: 12, count: 1 }], steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
      mapContext: { mapId: 'nomad', tier: 'typical' },
    });
    expect(nomadGoal.ok === false && nomadGoal.errors.some((e) => e.code === 'invalid_sim_params' && e.field === 'mapContext.mapId')).toBe(true);
    expect(MODELED_BUILD_MAPS.map((m) => m.mapId)).toEqual(['arena', 'arabia']);
  });
});

describe('游牧工作台：0-TC 物理不变量、12 组环海拓扑 0 叠字与试算总闸门控', () => {
  it('四档 0-TC/散民物理模型、12 组拓扑等比 0 重叠、溯源口径与总闸开关 SSR 一致', () => {
    const expectedGrid: Record<MapMatchSize, number> = { '1v1': 126, '2v2': 176, '3v3': 210, '4v4': 231 };
    const expectedRelics: Record<MapMatchSize, number> = { '1v1': 5, '2v2': 7, '3v3': 8, '4v4': 9 };
    for (const sz of MAP_SIZES) {
      const m = getMapPhysicalModel('nomad', sz)!;
      const np = m.nomadProfile!;
      expect([m.teamLayout.spawnLayoutKind, m.topology.enclosedKind, m.startingAssets.townCenterCount, m.startingAssets.scoutCount, hasMapHerdChoice(m), m.zones.center.relicCount, np.actualGridDimensionTiles], sz).toEqual([
        'scattered_nomad', 'water_separated', 0, 0, false, expectedRelics[sz], expectedGrid[sz],
      ]);
      expect(getSpatialRoute(m, 'solo_to_nearest_enemy_tc_drop', 'solo')?.metric.status).toBe('known');
      expect(Boolean(getSpatialRoute(m, 'solo_to_nearest_ally_tc_drop', 'solo'))).toBe(sz !== '1v1');
      expect(resolveMapWorkbenchCapabilities(m, MAP_SIZES)).toMatchObject({ viewMode: 'nomad', isScatteredNomad: true, supportsSandbox: true, supportsRoleChoice: false });
      expect(resolveMapStartingAssets(m, 'Generic', CORE_CATALOG)).toMatchObject({ townCenterCount: 0, scoutCount: 0, startingScoutUnitId: null });
      for (const tier of MAP_TIERS) {
        const l = buildNomadTopologyLayout(m, tier)!;
        expect(detectLabelOverlaps(l.labelBoxes), `${sz}:${tier}`).toEqual([]);
        expect(l.close18RadiusPx / l.scaleBar20Px).toBeCloseTo(18 / 20, 6);
        expect(l.close25RadiusPx / l.scaleBar20Px).toBeCloseTo(25 / 20, 6);
        const arrow = String.fromCharCode(0x2192);
        expect(l.labelBoxes.every((b) => !b.text.includes(arrow) && b.x >= 0 && b.y >= 0 && b.x + b.width <= TOPO_VIEWBOX_SIZE && b.y + b.height <= TOPO_VIEWBOX_SIZE)).toBe(true);
        expect(Boolean(l.allyTc)).toBe(sz !== '1v1');
      }
    }
    expect([formatMapDurationMmSs(0), formatMapDurationMmSs(88), formatMapDurationMmSs(156.09)]).toEqual(['00:00', '01:28', '02:36']);

    const m4 = getMapPhysicalModel('nomad', '4v4')!;
    const cal4 = resolveMapCalibrationSummary(m4);
    const basisRows = buildNomadProvenanceBasisRows(m4, cal4);
    expect([
      basisRows.find((r) => r.id === 'nomad-coast-df')?.basis,
      basisRows.find((r) => r.id === 'nomad-tc-drop-sec')?.basis,
      basisRows.find((r) => r.id === 'nomad-elevation')?.basis,
      getDistanceBasisMeta('replay_action_stream').label,
      getDistanceBasisMeta('terrain_measured').label,
    ]).toEqual(['walkable_path_bfs', 'replay_action_stream', 'terrain_measured', '动作流实测', '地形实测']);

    const renderNomad = (size: MapMatchSize) => {
      const model = getMapPhysicalModel('nomad', size)!;
      const calibration = resolveMapCalibrationSummary(model);
      return renderInRouter(createElement('div', null,
        createElement(MapSandboxCard, { mapId: 'nomad', mapName: '标准游牧', size, calibrationState: calibration.state }),
        createElement(MapNomadWorkbenchBody, { model, seed: 'typical', calibration }),
        createElement(MapProvenanceDetails, { model, role: 'solo', calibration, open: true }),
      ));
    };
    const openHtml4 = renderNomad('4v4');
    expect(openHtml4).toContain('0 座城镇中心');
    expect(openHtml4).toContain('动作流实测');
    expect(openHtml4).not.toMatch(/石墙内缘|墙半径|2v2 双边家|推荐文明/);

    setNomadTrialPublicEnabledForTest(true);
    try {
      expect(renderNomad('1v1')).toContain('算至首名新训村民');
      expect(renderNomad('4v4')).toContain('改用 1v1 算至首民');
      expect(renderNomad('4v4')).toContain('data-testid="map-sandbox-link"');
    } finally {
      setNomadTrialPublicEnabledForTest(null);
    }
    setNomadTrialPublicEnabledForTest(false);
    try {
      const closed1 = renderNomad('1v1');
      expect(closed1).toContain('当前仅提供物理资料，暂未开放游牧首民试算。');
      expect(closed1).not.toContain('data-testid="map-sandbox-link"');
    } finally {
      setNomadTrialPublicEnabledForTest(null);
    }
    expect([formatMapEnvLabel('nomad'), isSandboxSupportedMapId('nomad'), getSandboxMapPhysicalModel('nomad')]).toEqual(['标准游牧 1v1 · 中档', false, null]);
    expect(resolveSandboxMapCapability('nomad', '1v1', { nomadPublicEnabled: false })).toMatchObject({ kind: 'nomad_first_vil_trial', canSolveDirectly: false, gatedByReleaseHold: true });
  });
});
