/**
 * Issue 1995 集中单测：三态校准摘要、双口径格式化、隔墙厚单次计数、4v4 双内家、
 * 溯源行构建、按图清单完整性与全 4 档全图/角色切片 observedCount 统计不变量。
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { getMapAvailableMatchSizes, getMapPhysicalModel, MAP_MODELS_ALL } from '../../src/data/mapModels';
import { parseMapReplayManifest } from '../../src/data/mapReplayManifests';
import {
  isMetricMultiSeedCalibrated,
  resolveBackGoldUnavailableReason,
  resolveMapCalibrationSummary,
} from '../../src/domain/mapCalibrationSummary';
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
import type { MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../../src/features/maps/mapProvenanceRows';
import { allowedPrimaryRoutesFor, buildSpatialRouteCards, getSpatialRoleCaveat, normalizePrimaryRouteId } from '../../src/features/maps/mapSpatialUi';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';

const ARENA_SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const PLAYERS_PER_MATCH: Readonly<Record<MapMatchSize, number>> = { '1v1': 2, '2v2': 4, '3v3': 6, '4v4': 8 };

describe('Issue 1995：resolveMapCalibrationSummary 四态分流、basename 与能力位一致性', () => {
  it('竞技场与阿拉伯 4 档全达 calibrated，全站 8 条模型与 hasMultiSeedCalibration 100% 一致，内联小样本夹具保留 small_sample 覆盖', () => {
    for (const model of MAP_MODELS_ALL) {
      const summary = resolveMapCalibrationSummary(model);
      const cap = resolveMapWorkbenchCapabilities(model, getMapAvailableMatchSizes(model.mapId));
      expect(cap.hasMultiSeedCalibration, `${model.mapId}:${model.matchSize}`).toBe(summary.isMultiSeedCalibrated);
    }

    for (const size of ARENA_SIZES) {
      const model = getMapPhysicalModel('arena', size)!;
      const summary = resolveMapCalibrationSummary(model);
      expect(summary.state, size).toBe('calibrated');
      expect(summary.isMultiSeedCalibrated, size).toBe(true);
      expect(summary.sampleMatchCount, size).toBeGreaterThanOrEqual(30);
      expect(summary.manifestMapId, size).toBe('arena');
      expect(summary.dataBuild, size).toBe(188329);
      expect(summary.hasWalkableMetrics, size).toBe(true);
      expect(summary.scriptFile, size).toBe('Arena.rms');
      expect(isMetricMultiSeedCalibrated(model.distances.ownGateToEnemyGateTiles)).toBe(true);
      expect(isMetricMultiSeedCalibrated(model.topology.backForestCutDepthTiles)).toBe(false);
    }

    for (const size of ARENA_SIZES) {
      const arabia = getMapPhysicalModel('arabia', size)!;
      const arSummary = resolveMapCalibrationSummary(arabia);
      expect(arSummary.state, `arabia:${size}`).toBe('calibrated');
      expect(arSummary.isMultiSeedCalibrated, `arabia:${size}`).toBe(true);
      expect(arSummary.sampleMatchCount, `arabia:${size}`).toBeGreaterThanOrEqual(30);
      expect(arSummary.manifestMapId, `arabia:${size}`).toBe('arabia');
      expect(arSummary.hasWalkableMetrics, `arabia:${size}`).toBe(true);
      expect(arSummary.scriptFile, `arabia:${size}`).toBe('Arabia.rms');
    }

    // 内联合成 3 局小样本夹具：保留 small_sample 分支完整覆盖
    const smallSampleFixture: MapPhysicalModel = structuredClone(getMapPhysicalModel('arabia', '1v1')!);
    delete smallSampleFixture.goldExposureStats;
    delete smallSampleFixture.elevationProfile;
    delete smallSampleFixture.opennessProfile;
    delete smallSampleFixture.spatialRoutes;
    for (const m of Object.values(smallSampleFixture.distances)) {
      if (m && m.status === 'known' && m.samples) {
        m.samples = {
          ...m.samples,
          matchIds: ['1001', '1002', '1003'],
          manifestMapId: undefined,
          sampleMatchCount: 3,
          observedCount: 6,
          isMultiSeedCalibrated: false,
        };
      }
    }
    const ssSummary = resolveMapCalibrationSummary(smallSampleFixture);
    expect(ssSummary.state).toBe('small_sample');
    expect(ssSummary.isMultiSeedCalibrated).toBe(false);
    expect(ssSummary.sampleMatchCount).toBe(3);
    expect(ssSummary.observedCount).toBeGreaterThanOrEqual(6);
    expect(ssSummary.manifestMapId).toBeNull();
    expect(ssSummary.scriptFile).toBe('Arabia.rms');
  });

  it('黑森林小样本与 0 局 rms_only 态正确截断 scriptFile basename，全未知退化为 unknown', () => {
    const base = structuredClone(getMapPhysicalModel('arena', '1v1')!);
    const unk = (reason: string) => ({
      status: 'unknown' as const,
      range: null,
      unit: 'tiles' as const,
      reason,
      provenance: { kind: 'unknown' as const, version: 'DE Update 188329', sourceRef: 'none', unit: 'tiles', conditions: '未测', summary: '未测' },
    });

    // 1. 黑森林 0 局 rms_only（含目录前缀，应提取 basename）
    const bf0: MapPhysicalModel = structuredClone(base);
    bf0.mapId = 'black-forest';
    bf0.rmsAnchor = { ...bf0.rmsAnchor, scriptFile: 'resources/_common/drs/gamedata_x2/Black Forest.rms' };
    delete bf0.goldExposureStats;
    delete bf0.elevationProfile;
    delete bf0.enclosureProfile;
    delete bf0.spatialRoutes;
    bf0.distances = {
      mainGoldToWallTiles: unk('无墙'),
      mainStoneToWallTiles: unk('无墙'),
      tcToFrontWallTiles: unk('无墙'),
      tcToOwnGateTiles: unk('无门'),
      ownGateToEnemyGateTiles: unk('无门'),
      ownGateToEnemyGateOnlyTiles: unk('无门'),
      ownTcToEnemyWallTiles: unk('无墙'),
      forwardWorkshopToEnemyWallTiles: unk('未测'),
      ownGateToRelicNearestTiles: unk('未测'),
      ownGateToRelicMedianTiles: unk('未测'),
      ownGateToRelicFarthestTiles: unk('未测'),
      siteGoldFromTcTiles: {
        status: 'known',
        range: { min: 10, typical: 12, max: 14 },
        unit: 'tiles',
        measurementBasis: 'rms_script_radius',
        provenance: { kind: 'rms_script_bound', version: 'DE Update 188329', sourceRef: 'Black Forest.rms', unit: 'tiles', conditions: '脚本', summary: '脚本' },
      },
      siteStoneFromTcTiles: unk('未测'),
      siteWoodFromTcTiles: unk('未测'),
      siteBerriesFromTcTiles: unk('未测'),
      siteBoarFromTcTiles: unk('未测'),
    };
    const s0 = resolveMapCalibrationSummary(bf0);
    expect(s0.state).toBe('rms_only');
    expect(s0.sampleMatchCount).toBe(0);
    expect(s0.scriptFile).toBe('Black Forest.rms');

    // 2. 黑森林 12 局小样本态
    const bf12: MapPhysicalModel = structuredClone(bf0);
    bf12.distances.ownGateToEnemyGateTiles = {
      status: 'known',
      range: { min: 40, typical: 48, max: 56 },
      unit: 'tiles',
      measurementBasis: 'straight_line_lower_bound',
      samples: {
        version: 'DE Update 188329',
        matchIds: [],
        manifestMapId: 'black-forest',
        sampleMatchCount: 12,
        observedCount: 24,
        isMultiSeedCalibrated: false,
        measurementNoteZh: '12 局小样本',
        directions: [],
        quantiles: { min: 38, p10: 40, p50: 48, p90: 56, max: 60 },
      },
      provenance: {
        kind: 'modeled_estimate',
        version: 'DE Update 188329',
        sourceRef: 'replays',
        unit: 'tiles',
        conditions: '小样本',
        summary: '小样本',
        assumptions: ['未满 30 局'],
      },
    };
    const s12 = resolveMapCalibrationSummary(bf12);
    expect(s12.state).toBe('small_sample');
    expect(s12.sampleMatchCount).toBe(12);
    expect(s12.manifestMapId).toBe('black-forest');
    expect(s12.scriptFile).toBe('Black Forest.rms');

    // 3. 空 scriptFile 回退到 ${model.en}.rms 且无样本保持 rms_only
    const emptyModel: MapPhysicalModel = structuredClone(bf0);
    emptyModel.rmsAnchor = { ...emptyModel.rmsAnchor, scriptFile: '' };
    const sFallback = resolveMapCalibrationSummary(emptyModel);
    expect(sFallback.state).toBe('rms_only');
    expect(sFallback.sampleMatchCount).toBe(0);
    expect(sFallback.scriptFile).toBe(`${emptyModel.en}.rms`);

    // 4. resolveBackGoldUnavailableReason 在校准态、旧单局态与未采样态的文案区分
    const arena1v1 = getMapPhysicalModel('arena', '1v1')!;
    expect(resolveBackGoldUnavailableReason(arena1v1)).toContain('非前向主金距墙多局实测分位');
    expect(resolveBackGoldUnavailableReason(arena1v1)).not.toContain('待校准');
    expect(resolveBackGoldUnavailableReason(bf0)).toContain('前金压金模型不适用');
    expect(resolveBackGoldUnavailableReason(bf0)).toContain('待校准');
  });
});

describe('Issue 1995：mapMetricFormat 格式化、双口径解析、隔墙厚单次计数与角色切片', () => {
  it('格式化辅助函数与三态分位标签输出严格合规', () => {
    expect(formatMapTiles1(46.39)).toBe('46.4');
    expect(formatMapTiles1(17)).toBe('17.0');
    expect(formatMapTiles1(-0)).toBe('0.0');
    expect(formatMapTiles2(46.394)).toBe('46.39');
    expect(formatMapInt(128.4)).toBe('128');
    expect(formatMapPercent(0.328)).toBe('32.8%');
    expect(formatMapPercent(0.5)).toBe('50.0%');
    expect(formatMapPercent(Number.NaN)).toBe('0.0%');
    expect(formatDetourDelta(46.4, 44.1)).toBe('+2.3 格');
    expect(formatDetourDelta(40, 42)).toBe('+0.0 格');
    expect(formatDetourRatio(46.4, 44.1)).toBe('×1.05');
    expect(formatDetourRatio(40, 42)).toBe('×1.00');
    expect(formatDetourRatio(40, 0)).toBeNull();

    expect(getQuantileTierLabels('calibrated')).toMatchObject({
      groupLabel: '多局分位档位',
      minShort: 'P10',
      typicalShort: 'P50',
      maxShort: 'P90',
      spanPrefix: 'P10–P90',
    });
    expect(getQuantileTierLabels('small_sample')).toMatchObject({
      groupLabel: '小样本实测档位（非 30+ 局分位）',
      minShort: '最小',
      typicalShort: '中位',
      maxShort: '最大',
    });
    expect(getQuantileTierLabels('rms_only')).toMatchObject({
      groupLabel: 'RMS 脚本区间档位（0 局实测）',
      minShort: '下限',
      typicalShort: '中位',
      maxShort: '上限',
    });
  });

  it('resolveDualDistance 三态分流、wallExtQuantilesToClearanceMetric 墙厚单次计数等式与角色切片切换', () => {
    for (const size of ARENA_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const wt = m.topology.wallThicknessTiles;
      expect(wt).toBe(1);

      const walkDual = resolveDualDistance(m.distances.ownGateToEnemyGateTiles);
      expect(walkDual.mode, size).toBe('walkable');
      expect(walkDual.primaryRange!.typical, size).toBeGreaterThanOrEqual(walkDual.straightRange!.typical);
      expect(walkDual.detourQuantiles?.p50 ?? 0, size).toBeGreaterThanOrEqual(1);

      const clearDual = resolveDualDistance(m.distances.mainGoldToWallTiles);
      expect(clearDual.mode, size).toBe('straight_only');

      const unkDual = resolveDualDistance(m.topology.backForestCutDepthTiles);
      expect(unkDual.mode, size).toBe('unknown');

      // 隔墙厚单次计数铁律（全 4 档）：WallExt - wallThicknessTiles === mainGoldToWallTiles / mainStoneToWallTiles
      const derivedFrontGold = wallExtQuantilesToClearanceMetric(
        m.enclosureProfile!.frontMainGoldNearestWallExt,
        wt,
        m.enclosureProfile!.provenance,
      );
      expect(derivedFrontGold.status).toBe('known');
      expect(
        Math.abs(
          derivedFrontGold.range.typical - (m.distances.mainGoldToWallTiles.status === 'known' ? m.distances.mainGoldToWallTiles.range.typical : -1),
        ),
      ).toBeLessThanOrEqual(0.01);
      expect(
        Math.abs(
          m.enclosureProfile!.mainStoneNearestWallExt.p50 -
            (m.distances.mainStoneToWallTiles.status === 'known' ? m.distances.mainStoneToWallTiles.range.typical : -1) -
            wt,
        ),
      ).toBeLessThanOrEqual(0.01);
    }

    // 3v3 / 4v4 边家与内家切片严格解析到各自角色
    const m4 = getMapPhysicalModel('arena', '4v4')!;
    expect(resolveRoleSiteMetric(m4, 'flank', 'siteGoldFromTcTiles')).toBe(m4.roleSiteDistances!.flank!.siteGoldFromTcTiles);
    expect(resolveRoleSiteMetric(m4, 'pocket', 'siteGoldFromTcTiles')).toBe(m4.roleSiteDistances!.pocket!.siteGoldFromTcTiles);
    expect(resolveRoleProfileSlice(m4.goldExposureStats, 'pocket')).toBe(m4.goldExposureStats!.roleBreakdown!.pocket);
    expect(resolveRoleProfileSlice(m4.enclosureProfile, 'flank')).toBe(m4.enclosureProfile!.roleBreakdown!.flank);
    // 1v1 无 roleSiteDistances 时回退顶层 distances
    const m1 = getMapPhysicalModel('arena', '1v1')!;
    expect(resolveRoleSiteMetric(m1, 'solo', 'siteWoodFromTcTiles')).toBe(m1.distances.siteWoodFromTcTiles);
  });
});

describe('Issue 1995：4v4 双内家 UI 隔离、溯源行零单局拼串、清单完整性与 observedCount 统计不变量', () => {
  it('mapSpatialUi 4v4 内家含双内家互援且 3v3 严格隔离；mapProvenanceRows 无单局 matchId 拼串', () => {
    expect(allowedPrimaryRoutesFor('4v4', 'pocket')).toHaveLength(7);
    expect(allowedPrimaryRoutesFor('4v4', 'pocket')).toContain('pocket_to_ally_pocket_wall');
    expect(allowedPrimaryRoutesFor('3v3', 'pocket')).toHaveLength(6);
    expect(allowedPrimaryRoutesFor('3v3', 'pocket')).not.toContain('pocket_to_ally_pocket_wall');
    expect(normalizePrimaryRouteId('4v4', 'pocket', 'pocket_to_ally_pocket_gate')).toBe('pocket_to_ally_pocket_wall');
    expect(getSpatialRoleCaveat('4v4', 'pocket')).toBeNull();
    expect(getSpatialRoleCaveat('3v3', 'pocket')).toBeTruthy();

    const m4 = getMapPhysicalModel('arena', '4v4')!;
    const p4Cards = buildSpatialRouteCards(m4, 'pocket');
    expect(p4Cards.some((c) => c.primaryRouteId === 'pocket_to_ally_pocket_wall' && c.secondaryRouteId === 'pocket_to_ally_pocket_gate')).toBe(true);

    for (const size of ARENA_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const cal = resolveMapCalibrationSummary(m);
      const cards = buildProvenanceSummaryCards(m, cal);
      expect(cards, size).toHaveLength(4);
      const rows = buildProvenanceBasisRows(m, m.teamLayout.defaultRole, cal);
      expect(rows.length, size).toBeGreaterThanOrEqual(8);
      for (const row of rows) {
        expect(row.note).not.toMatch(/\b\d{9}\b/);
        expect(row.basis).toBeTruthy();
      }
    }
  });

  it('data/game/map-replay-manifests/arena.json 通过 Schema 与运行期解析，全 4 档 ≥30 局且 SHA/去重完整', () => {
    const raw = JSON.parse(readFileSync('data/game/map-replay-manifests/arena.json', 'utf8')) as unknown;
    const schemaRes = validateDocument('data/game/map-replay-manifests/arena.json', raw);
    expect(schemaRes.valid).toBe(true);
    expect(schemaRes.problems).toEqual([]);

    const manifest = parseMapReplayManifest(raw, 'arena');
    expect(manifest.mapId).toBe('arena');
    expect(manifest.targetBuild).toBe(188329);

    for (const size of ARENA_SIZES) {
      const slice = manifest.sizes[size]!;
      expect(slice, size).toBeDefined();
      expect(slice.sampleMatchCount, size).toBeGreaterThanOrEqual(30);
      expect(slice.isMultiSeedCalibrated, size).toBe(true);
      expect(slice.entries).toHaveLength(slice.sampleMatchCount);
      const ids = new Set(slice.entries.map((e) => e.matchId));
      expect(ids.size, size).toBe(slice.sampleMatchCount);
      for (const entry of slice.entries) {
        expect(entry.build).toBe(188329);
        expect(entry.replaySha256).toMatch(/^[0-9a-f]{64}$/);
        expect(entry.summaryMetrics?.primaryRouteWalkableTiles ?? 0).toBeGreaterThan(0);
        expect(entry.summaryMetrics?.detourRatio ?? 0).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('全 4 档精确满足 observedCount 统计不变量（全图聚合 vs 角色切片严格区分）', () => {
    const rolePlayers = (size: MapMatchSize, role: MapPlayerRole): number => {
      if (size === '1v1') return 2;
      if (size === '2v2') return 4;
      if (size === '3v3') return role === 'flank' ? 4 : 2;
      return 4;
    };

    for (const size of ARENA_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const ppm = PLAYERS_PER_MATCH[size];

      // 1. 顶层全图聚合 distances.*（所有已校准指标 observedCount >= sampleMatchCount * playersPerMatch）
      for (const [k, metric] of Object.entries(m.distances)) {
        if (!metric || metric.status !== 'known' || !metric.samples?.isMultiSeedCalibrated) continue;
        const n = metric.samples.sampleMatchCount ?? 0;
        expect(n, `${size}.distances.${k}.n`).toBeGreaterThanOrEqual(30);
        expect(metric.samples.observedCount ?? 0, `${size}.distances.${k}.obs`).toBeGreaterThanOrEqual(n * ppm);
      }

      // 2. 父级三大 Profile 块
      for (const [name, prof] of [
        ['goldExposureStats', m.goldExposureStats!],
        ['elevationProfile', m.elevationProfile!],
        ['enclosureProfile', m.enclosureProfile!],
      ] as const) {
        expect(prof.sampleMatchCount, `${size}.${name}.n`).toBeGreaterThanOrEqual(30);
        expect(prof.observedCount, `${size}.${name}.obs`).toBeGreaterThanOrEqual(prof.sampleMatchCount * ppm);
      }

      // 3. 空间路线按 fromRole 角色切片核验
      for (const route of m.spatialRoutes ?? []) {
        expect(route.metric.status).toBe('known');
        if (route.metric.status !== 'known') continue;
        const n = route.metric.samples?.sampleMatchCount ?? 0;
        const rp = rolePlayers(size, route.fromRole);
        expect(route.metric.samples?.observedCount ?? 0, `${size}.route.${route.routeId}`).toBeGreaterThanOrEqual(n * rp);
      }

      // 4. 3v3 / 4v4 角色采集距与 Profile roleBreakdown 核验
      if (size === '3v3' || size === '4v4') {
        for (const role of ['flank', 'pocket'] as const) {
          const rp = rolePlayers(size, role);
          const rSites = m.roleSiteDistances?.[role];
          expect(rSites, `${size}.roleSiteDistances.${role}`).toBeDefined();
          for (const [k, metric] of Object.entries(rSites!)) {
            if (!metric || metric.status !== 'known') continue;
            const n = metric.samples?.sampleMatchCount ?? 0;
            expect(metric.samples?.observedCount ?? 0, `${size}.roleSite.${role}.${k}`).toBeGreaterThanOrEqual(n * rp);
          }
          expect(m.goldExposureStats!.roleBreakdown![role]!.observedCount).toBeGreaterThanOrEqual(
            m.goldExposureStats!.roleBreakdown![role]!.sampleMatchCount * rp,
          );
          expect(m.elevationProfile!.roleBreakdown![role]!.observedCount).toBeGreaterThanOrEqual(
            m.elevationProfile!.roleBreakdown![role]!.sampleMatchCount * rp,
          );
          expect(m.enclosureProfile!.roleBreakdown![role]!.observedCount).toBeGreaterThanOrEqual(
            m.enclosureProfile!.roleBreakdown![role]!.sampleMatchCount * rp,
          );
        }
      }
    }
  });
});
