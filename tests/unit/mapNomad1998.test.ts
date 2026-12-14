// 标准游牧（Nomad）1v1-4v4 物理模型、2D 环海拓扑、URL 清洗、组件 SSR 与 0-TC 沙盘隔离集中单测（Issue 1998）。
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapAvailableMatchSizes, getMapPhysicalModel, MAP_MODELS, MAP_MODELS_ALL } from '../../src/data/mapModels';
import { hasMapReplayManifest, parseMapReplayManifest } from '../../src/data/mapReplayManifests';
import {
  formatMapEnvLabel,
  getSandboxMapPhysicalModel,
  isSandboxSupportedMapId,
  MODELED_BUILD_MAPS,
  resolveBuildMapEnv,
} from '../../src/domain/buildMapEnv';
import { resolveSandboxMapCapability } from '../../src/domain/sandboxMapCapability';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { hasMapHerdChoice } from '../../src/domain/mapHerdPresets';
import { resolveMapStartingAssets } from '../../src/domain/mapModel';
import type { DistanceTier, MapMatchSize } from '../../src/domain/mapModelTypes';
import { getSpatialRoute } from '../../src/domain/mapSpatial';
import { MapNomadWorkbenchBody } from '../../src/features/maps/components/MapNomadWorkbenchBody';
import { MapProvenanceDetails } from '../../src/features/maps/components/MapProvenanceDetails';
import { canonicalizeMapSearchParams, parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { formatMapDurationMmSs } from '../../src/features/maps/mapNomadFormat';
import { buildNomadProvenanceBasisRows } from '../../src/features/maps/mapNomadProvenanceRows';
import { buildNomadTopologyLayout } from '../../src/features/maps/mapNomadTopologyLayout';
import { defaultPrimaryRouteFor } from '../../src/features/maps/mapSpatialUi';
import { detectLabelOverlaps, TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyShared';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { getDistanceBasisMeta } from '../../src/features/maps/mapWorkbenchFormat';
import { trees } from './helpers';

const NOMAD_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const EXPECTED_GRID: Readonly<Record<MapMatchSize, number>> = { '1v1': 126, '2v2': 176, '3v3': 210, '4v4': 231 };
const EXPECTED_RELICS: Readonly<Record<MapMatchSize, number>> = { '1v1': 5, '2v2': 7, '3v3': 8, '4v4': 9 };

describe('Issue 1998：标准游牧 1v1-4v4 物理模型与按图懒加载溯源清单不变量', () => {
  it('四档均满校准（>=30 局 DE 188329）、0-TC/scattered_nomad、同源路由、圣物口径与 nomad.json 清单一致', () => {
    expect(getMapAvailableMatchSizes('nomad')).toEqual(NOMAD_SIZES);
    expect(hasMapReplayManifest('nomad')).toBe(true);
    expect(MAP_MODELS.some((m) => m.mapId === 'nomad')).toBe(true);
    expect(MAP_MODELS_ALL.filter((m) => m.mapId === 'nomad')).toHaveLength(4);

    const rawManifest = JSON.parse(readFileSync('data/game/map-replay-manifests/nomad.json', 'utf8')) as unknown;
    const manifest = parseMapReplayManifest(rawManifest, 'nomad');
    expect(manifest.targetBuild).toBe(188329);

    for (const sz of NOMAD_SIZES) {
      const m = getMapPhysicalModel('nomad', sz)!;
      expect(m, sz).toBeDefined();
      expect(m.teamLayout.spawnLayoutKind).toBe('scattered_nomad');
      expect(m.teamLayout.availableRoles).toEqual(['solo']);
      expect(m.teamLayout.defaultRole).toBe('solo');
      expect(m.teamLayout.flanksPerTeam).toBe(0);
      expect(m.teamLayout.pocketsPerTeam).toBe(0);
      expect(m.topology.enclosedKind).toBe('water_separated');
      expect(m.topology.hasWater).toBe(true);
      expect(m.topology.wallThicknessTiles).toBe(0);
      expect(m.startingAssets.townCenterCount).toBe(0);
      expect(m.startingAssets.baseVillagerCount).toBe(3);
      expect(m.startingAssets.scoutCount).toBe(0);
      expect(hasMapHerdChoice(m)).toBe(false);
      expect(m.zones.center.relicCount).toBe(EXPECTED_RELICS[sz]);

      const np = m.nomadProfile!;
      expect(np, `${sz} nomadProfile`).toBeDefined();
      expect(np.isMultiSeedCalibrated).toBe(true);
      expect(np.sampleMatchCount).toBeGreaterThanOrEqual(30);
      expect(np.actualGridDimensionTiles).toBe(EXPECTED_GRID[sz]);
      expect(np.firstDockBuildRatio).toBeDefined();

      const slice = manifest.sizes[sz]!;
      expect(slice.sampleMatchCount).toBe(np.sampleMatchCount);
      expect(slice.entries).toHaveLength(np.sampleMatchCount);
      expect(slice.isMultiSeedCalibrated).toBe(true);

      const enemyRoute = getSpatialRoute(m, 'solo_to_nearest_enemy_tc_drop', 'solo')!;
      expect(enemyRoute.metric.status).toBe('known');
      if (enemyRoute.metric.status === 'known') {
        expect(enemyRoute.metric.samples?.quantiles).toEqual(np.nearestEnemyTcTiles);
        expect(enemyRoute.metric.walkableCompanion?.quantiles).toEqual(np.nearestEnemyTcWalkableTiles);
      }

      const allyRoute = getSpatialRoute(m, 'solo_to_nearest_ally_tc_drop', 'solo');
      if (sz === '1v1') {
        expect(allyRoute).toBeUndefined();
        expect(np.nearestAllyTcTiles).toBeUndefined();
        expect(np.nearestAllyTcWalkableTiles).toBeUndefined();
      } else {
        expect(allyRoute?.metric.status).toBe('known');
        if (allyRoute?.metric.status === 'known') {
          expect(allyRoute.metric.samples?.quantiles).toEqual(np.nearestAllyTcTiles);
          expect(allyRoute.metric.walkableCompanion?.quantiles).toEqual(np.nearestAllyTcWalkableTiles);
        }
      }

      expect(m.elevationProfile?.isMultiSeedCalibrated).toBe(true);
      const cal = resolveMapCalibrationSummary(m);
      expect(cal.state).toBe('calibrated');
      expect(cal.manifestMapId).toBe('nomad');
      expect(cal.scriptFile).toBe('Nomad.rms');
      expect(cal.hasWalkableMetrics).toBe(true);

      const caps = resolveMapWorkbenchCapabilities(m, NOMAD_SIZES);
      expect(caps).toMatchObject({
        viewMode: 'nomad',
        isSupportedViewMode: true,
        isScatteredNomad: true,
        supportsSandbox: true,
        supportsRoleChoice: false,
        hasMultiSeedCalibration: true,
      });

      const assets = resolveMapStartingAssets(m, 'Generic', { core: CORE, trees });
      expect(assets.townCenterCount).toBe(0);
      expect(assets.scoutCount).toBe(0);
      expect(assets.startingScoutUnitId).toBeNull();
    }
  });
});

describe('Issue 1998：2D 环海陆岛拓扑（12 组 0 叠字等比）、URL 清洗与组件渲染守卫', () => {
  it('4 规模 × 3 分位 = 12 组拓扑全部 0 叠字、0 出界、0 箭头符号且贴脸圈与 20 格比例尺严格等比', () => {
    for (const sz of NOMAD_SIZES) {
      const m = getMapPhysicalModel('nomad', sz)!;
      for (const tier of TIERS) {
        const layout = buildNomadTopologyLayout(m, tier)!;
        expect(layout, `${sz}:${tier}`).not.toBeNull();
        expect(detectLabelOverlaps(layout.labelBoxes), `${sz}:${tier} overlaps`).toEqual([]);
        expect(layout.labelBoxes.length).toBeGreaterThanOrEqual(4);
        expect(layout.labelBoxes.length).toBeLessThanOrEqual(5);
        for (const box of layout.labelBoxes) {
          expect(box.text, `${sz}:${tier} no arrow`).not.toContain(String.fromCharCode(0x2192));
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
          expect(box.y + box.height).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
        }
        expect(layout.close18RadiusPx / layout.scaleBar20Px).toBeCloseTo(18 / 20, 6);
        expect(layout.close25RadiusPx / layout.scaleBar20Px).toBeCloseTo(25 / 20, 6);
        if (sz === '1v1') expect(layout.allyTc).toBeNull();
        else expect(layout.allyTc).not.toBeNull();
      }
    }
    expect([formatMapDurationMmSs(0), formatMapDurationMmSs(88), formatMapDurationMmSs(156.09)]).toEqual(['00:00', '01:28', '02:36']);
  });

  it('scattered_nomad URL 规范化：默认 1v1 省参、&role 清洗给逐字提示、&size=5v5 静默回落、零 role/route/herd 输出', () => {
    expect(defaultPrimaryRouteFor('4v4', 'solo')).toBeNull();

    const cleanDefault = canonicalizeMapSearchParams({
      params: new URLSearchParams('map=nomad'),
      rawMap: 'nomad',
      missing: false,
      selectedId: 'nomad',
      selectedName: '游牧',
      availableSizes: NOMAD_SIZES,
      isOpenMap: false,
      hasHerdChoice: false,
    });
    expect(cleanDefault.needsClean).toBe(false);
    expect(cleanDefault.canonicalSearch).toBe('map=nomad');
    expect(cleanDefault.parsed?.notices).toEqual([]);

    const dirtyRole = canonicalizeMapSearchParams({
      params: new URLSearchParams('map=nomad&size=4v4&role=pocket'),
      rawMap: 'nomad',
      missing: false,
      selectedId: 'nomad',
      selectedName: '游牧',
      availableSizes: NOMAD_SIZES,
      isOpenMap: false,
      hasHerdChoice: false,
    });
    expect(dirtyRole.needsClean).toBe(true);
    expect(dirtyRole.canonicalSearch).toBe('map=nomad&size=4v4');
    expect(dirtyRole.parsed?.notices).toEqual(['游牧为 3 散民随机分布开局（无固定边家/内家），已忽略链接中的站位参数并按当前规模全岛实测展示。']);

    const silentSolo = parseMapAnalysisParams(new URLSearchParams('size=4v4&role=solo&herd=cow'), {
      availableSizes: NOMAD_SIZES,
      mapId: 'nomad',
      mapName: '游牧',
    });
    expect(silentSolo.state).toEqual({ size: '4v4', role: 'solo', route: null, seed: 'typical', herd: 'cow' });
    expect(silentSolo.notices).toEqual([]);

    const badSize = parseMapAnalysisParams(new URLSearchParams('map=nomad&size=5v5'), {
      availableSizes: NOMAD_SIZES,
      mapId: 'nomad',
      mapName: '游牧',
    });
    expect(badSize.state.size).toBe('1v1');
    expect(badSize.notices).toEqual([]);

    const ser = serializeMapAnalysisParams('nomad', {
      size: '4v4',
      role: 'pocket',
      route: 'flank_to_direct_enemy_wall',
      seed: 'min',
      herd: 'cow',
    });
    expect(ser.toString()).toBe('map=nomad&size=4v4&seed=min');
  });

  it('游牧主工作台与溯源区 SSR 零石墙/城门串味、零双边家误显、零 maps935 禁词且 0-TC 沙盘全链拦截', () => {
    const m4 = getMapPhysicalModel('nomad', '4v4')!;
    const cal4 = resolveMapCalibrationSummary(m4);
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(MapNomadWorkbenchBody, { model: m4, seed: 'typical', calibration: cal4 }),
        createElement(MapProvenanceDetails, { model: m4, role: 'solo', calibration: cal4, open: true }),
      ),
    );
    expect(html).toContain('0 座城镇中心');
    expect(html).toContain('3 名随机分散村民');
    expect(html).toContain('有效林缘（去杂树 ≥8 棵）');
    expect(html).toContain('200–350 食');
    expect(html).toContain('4v4 全岛散民');
    expect(html).not.toContain('2v2 双边家');
    expect(html).not.toContain('4v4 边家');
    expect(html).not.toContain('石墙内缘');
    expect(html).not.toContain('墙半径');
    expect(html).not.toContain('资源特点');
    expect(html).not.toContain('码头与渔船经济');
    expect(html).not.toContain('推荐文明');
    expect(html).not.toContain('边路推荐');

    const nomadBasisRows = buildNomadProvenanceBasisRows(m4, cal4);
    expect(nomadBasisRows.find((r) => r.id === 'nomad-coast-df')?.basis).toBe('walkable_path_bfs');
    expect(nomadBasisRows.find((r) => r.id === 'nomad-tc-drop-sec')?.basis).toBe('replay_action_stream');
    expect(nomadBasisRows.find((r) => r.id === 'nomad-tc-vil-sec')?.basis).toBe('replay_action_stream');
    expect(nomadBasisRows.find((r) => r.id === 'nomad-first-dock-sec')?.basis).toBe('replay_action_stream');
    expect(nomadBasisRows.find((r) => r.id === 'nomad-elevation')?.basis).toBe('terrain_measured');
    expect(getDistanceBasisMeta('replay_action_stream').label).toBe('动作流实测');
    expect(getDistanceBasisMeta('terrain_measured').label).toBe('地形实测');
    expect(html).toContain('动作流实测');
    expect(html).toContain('地形实测');

    expect(MODELED_BUILD_MAPS.some((m) => m.mapId === 'nomad')).toBe(false);
    expect(isSandboxSupportedMapId('nomad')).toBe(false);
    expect(getSandboxMapPhysicalModel('nomad')).toBeNull();
    expect(formatMapEnvLabel('nomad')).toBe('标准游牧 1v1 · 中档');
    expect(resolveSandboxMapCapability('nomad', '1v1', { nomadPublicEnabled: true })).toMatchObject({
      kind: 'nomad_first_vil_trial',
      trialKind: 'nomad_1v1',
      canSolveDirectly: true,
      gatedByReleaseHold: false,
    });
    expect(resolveSandboxMapCapability('nomad', '1v1', { nomadPublicEnabled: false })).toMatchObject({
      kind: 'nomad_first_vil_trial',
      trialKind: 'nomad_1v1',
      canSolveDirectly: false,
      gatedByReleaseHold: true,
    });
    for (const sz of ['2v2', '3v3', '4v4'] as const) {
      expect(resolveSandboxMapCapability('nomad', sz).kind).toBe('reference_only');
    }
    expect(resolveBuildMapEnv('nomad').unmodeledCatalogMap?.hasPhysicalModel).toBe(true);
    const goalCheck = validateCustomBuildGoal(
      { core: CORE, trees, eco: ECO },
      {
        schemaVersion: 1,
        civ: 'Generic',
        targetAge: 2,
        milestoneBuildings: [{ buildingId: 12, count: 1 }],
        steadyProduction: [{ unitId: 83, buildingId: 109, count: 1 }],
        mapContext: { mapId: 'nomad', tier: 'typical' },
      },
    );
    expect(goalCheck.ok).toBe(false);
    if (!goalCheck.ok) {
      expect(goalCheck.errors.some((e) => e.code === 'invalid_sim_params' && e.field === 'mapContext.mapId')).toBe(true);
    }
  });
});
