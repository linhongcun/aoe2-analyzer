/**
 * Issue 1996 集中单测：阿拉伯半岛 1v1–4v4 录像实测落库契约、开放图 6 键 Canonical URL、
 * 无围墙 2D 开放拓扑 0 碰撞（127+ 组合）、开放地形板块 / 动态账本 / 完整溯源 SSR 与跨层边界守卫。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { getMapAvailableMatchSizes, getMapPhysicalModel, MAP_MODELS_ALL } from '../../src/data/mapModels';
import { parseMapReplayManifest } from '../../src/data/mapReplayManifests';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { summarizeZoneResources } from '../../src/domain/mapModel';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { MapArabiaOpennessSlot } from '../../src/features/maps/components/MapArabiaOpennessSlot';
import { MapProvenanceDetails } from '../../src/features/maps/components/MapProvenanceDetails';
import { MapZoneLedger } from '../../src/features/maps/components/MapZoneLedger';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { computeOpenTeamTopologyLayout } from '../../src/features/maps/mapOpenTeamTopologyLayout';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import {
  allowedPrimaryRoutesFor,
  defaultPrimaryRouteFor,
  resolveFlankPairedComparison,
  resolveRouteFamilyForModel,
} from '../../src/features/maps/mapSpatialUi';
import { detectLabelOverlaps, type TopoLabelBox } from '../../src/features/maps/mapTopologyShared';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildWorkbenchHeaderCopy } from '../../src/features/maps/mapWorkbenchFormat';

const SIZES: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const PLAYERS: Readonly<Record<MapMatchSize, number>> = { '1v1': 2, '2v2': 4, '3v3': 6, '4v4': 8 };
const SCALE_BAR_BOX = { x: 256, y: 390, width: 156, height: 24 } as const;
const WALL_UNKNOWN_KEYS = [
  'mainGoldToWallTiles',
  'mainStoneToWallTiles',
  'tcToFrontWallTiles',
  'tcToOwnGateTiles',
  'ownGateToEnemyGateTiles',
  'ownGateToEnemyGateOnlyTiles',
  'ownTcToEnemyWallTiles',
  'forwardWorkshopToEnemyWallTiles',
] as const;

function boxesOverlap(a: TopoLabelBox, b: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) collectFiles(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

describe('Issue 1996：阿拉伯半岛 1v1–4v4 数据落库与按图懒加载清单契约', () => {
  it('阿拉伯 4 档全满校准、8 项围墙距离保持 unknown、角色切片与 3 大 Profile 完备且清零旧 3 局文案', () => {
    expect(MAP_MODELS_ALL.length).toBeGreaterThanOrEqual(12);
    expect(getMapAvailableMatchSizes('arabia')).toEqual(['1v1', '2v2', '3v3', '4v4']);

    for (const size of SIZES) {
      const model = getMapPhysicalModel('arabia', size)!;
      expect(model, size).toBeDefined();
      expect(model.topology.enclosedKind, size).toBe('open');
      expect(model.goldPositionSamples, `${size} removed legacy goldPositionSamples`).toBeUndefined();

      const cal = resolveMapCalibrationSummary(model);
      expect(cal.state, size).toBe('calibrated');
      expect(cal.isMultiSeedCalibrated, size).toBe(true);
      expect(cal.sampleMatchCount, size).toBeGreaterThanOrEqual(30);
      expect(cal.dataBuild, size).toBe(188329);
      expect(cal.manifestMapId, size).toBe('arabia');

      const cap = resolveMapWorkbenchCapabilities(model, getMapAvailableMatchSizes('arabia'));
      expect(cap.viewMode, size).toBe(size === '1v1' ? 'open_1v1' : 'open_team');
      expect(cap.isSupportedViewMode, size).toBe(true);

      for (const wk of WALL_UNKNOWN_KEYS) {
        expect(model.distances[wk].status, `${size}.${wk}`).toBe('unknown');
      }

      expect(model.distances.ownTcToEnemyTcTiles?.status, size).toBe('known');
      for (const rk of ['ownGateToRelicNearestTiles', 'ownGateToRelicMedianTiles', 'ownGateToRelicFarthestTiles'] as const) {
        const rm = model.distances[rk];
        expect(rm.status, `${size}.${rk}`).toBe('known');
        if (rm.status === 'known') {
          expect(rm.fromZh, `${size}.${rk}`).toBe('己方城镇中心边缘');
          expect(rm.fromZh, `${size}.${rk}`).not.toMatch(/己门|城门/);
          expect(rm.walkableCompanion, `${size}.${rk}`).toBeDefined();
          expect(rm.samples?.observedCount ?? 0, `${size}.${rk}`).toBeGreaterThanOrEqual((rm.samples?.sampleMatchCount ?? 0) * PLAYERS[size]);
        }
      }

      // 3 大实测 Profile 块
      expect(model.goldExposureStats?.isMultiSeedCalibrated, size).toBe(true);
      expect(model.goldExposureStats?.dualForwardGoldRatio, size).toBeDefined();
      expect(model.goldExposureStats?.mainStoneExposure, size).toBeDefined();
      expect(model.elevationProfile?.isMultiSeedCalibrated, size).toBe(true);
      expect(model.opennessProfile?.isMultiSeedCalibrated, size).toBe(true);
      expect(model.opennessProfile?.huntBranchSplit, size).toBeDefined();

      // zones.center 与 rmsAnchor 清零旧 3 局硬编码文案
      const centerText = `${model.rmsAnchor.publicNotes} ${model.zones.center.relicPlacementNote} ${model.zones.center.neutralMinesNote}`;
      expect(centerText, size).not.toMatch(/3 场|3 局|待多种子校准/);

      if (size === '3v3' || size === '4v4') {
        expect(Object.keys(model.roleSiteDistances?.flank ?? {}).length, `${size} flank sites`).toBe(10);
        expect(Object.keys(model.roleSiteDistances?.pocket ?? {}).length, `${size} pocket sites`).toBe(10);
        expect(model.goldExposureStats?.roleBreakdown?.pocket?.awayFromCenterBackRatio, `${size} pocket center axis`).toBeDefined();
      }
      if (size === '4v4') {
        const allyPocket = model.spatialRoutes?.find((r) => r.routeId === 'pocket_to_ally_pocket_tc');
        expect(allyPocket).toBeDefined();
        expect(allyPocket?.fromRole).toBe('pocket');
        expect(allyPocket?.toRole).toBe('pocket');
        expect(allyPocket?.relationKind).toBe('ally_adjacent');
      }
    }
  });

  it('data/game/map-replay-manifests/arabia.json 通过 Schema 与运行时校验且 4 档均满 30 局', () => {
    const raw = JSON.parse(readFileSync('data/game/map-replay-manifests/arabia.json', 'utf8')) as unknown;
    const schemaRes = validateDocument('data/game/map-replay-manifests/arabia.json', raw);
    expect(schemaRes.valid).toBe(true);
    expect(schemaRes.problems).toEqual([]);
    const parsed = parseMapReplayManifest(raw, 'arabia');
    expect(parsed.targetBuild).toBe(188329);
    for (const size of SIZES) {
      const slice = parsed.sizes[size]!;
      expect(slice.sampleMatchCount, size).toBeGreaterThanOrEqual(30);
      expect(slice.isMultiSeedCalibrated, size).toBe(true);
      expect(slice.entries).toHaveLength(slice.sampleMatchCount);
      const uniqueIds = new Set(slice.entries.map((e) => e.matchId));
      expect(uniqueIds.size, size).toBe(slice.sampleMatchCount);
    }
  });
});

describe('Issue 1996：开放图 Canonical URL、抬头文案与边家成对路径对照', () => {
  it('覆盖 7 组边界用例、serialize(parse(url)) 严格幂等且 solo 恒返 null', () => {
    const arSizes = getMapAvailableMatchSizes('arabia');

    // solo 在任何规模下默认路由均返回 null（前向兼容游牧）
    for (const sz of SIZES) {
      expect(defaultPrimaryRouteFor(sz, 'solo', 'open_tc')).toBeNull();
      expect(defaultPrimaryRouteFor(sz, 'solo', 'closed_wall')).toBeNull();
    }

    const cases: readonly { readonly raw: string; readonly expectedCanonical: string; readonly expectedRole: MapPlayerRole; readonly fallback?: boolean }[] = [
      { raw: 'map=arabia', expectedCanonical: 'map=arabia', expectedRole: 'solo' },
      { raw: 'map=arabia&size=2v2&role=pocket', expectedCanonical: 'map=arabia&size=2v2', expectedRole: 'flank', fallback: true },
      { raw: 'map=arabia&size=3v3', expectedCanonical: 'map=arabia&size=3v3', expectedRole: 'flank' },
      { raw: 'map=arabia&size=3v3&role=flank&route=flank_to_direct_enemy_tc', expectedCanonical: 'map=arabia&size=3v3', expectedRole: 'flank' },
      { raw: 'map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc', expectedCanonical: 'map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc', expectedRole: 'pocket' },
      // 跨族闭图 *_wall 路由拼接在阿拉伯 URL 上自动清洗回默认开放路由
      { raw: 'map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_wall', expectedCanonical: 'map=arabia&size=4v4&role=pocket', expectedRole: 'pocket' },
      // 圣物最远副路线规范回最近圣物主路线
      { raw: 'map=arabia&size=2v2&route=flank_to_relic_farthest', expectedCanonical: 'map=arabia&size=2v2&route=flank_to_relic_nearest', expectedRole: 'flank' },
    ];

    for (const tc of cases) {
      const sp = new URLSearchParams(tc.raw);
      const parsed = parseMapAnalysisParams(sp, {
        isOpenMap: true,
        availableSizes: arSizes,
        mapName: '阿拉伯半岛',
      });
      expect(parsed.state.role, tc.raw).toBe(tc.expectedRole);
      if (tc.fallback) expect(parsed.notices.length, tc.raw).toBeGreaterThan(0);

      const canonical = serializeMapAnalysisParams('arabia', parsed.state, {
        isOpenMap: true,
      }).toString();
      expect(canonical, tc.raw).toBe(tc.expectedCanonical);

      // 二次解析再序列化严格幂等
      const reparsed = parseMapAnalysisParams(new URLSearchParams(canonical), {
        isOpenMap: true,
        availableSizes: arSizes,
        mapName: '阿拉伯半岛',
      });
      const recanonical = serializeMapAnalysisParams('arabia', reparsed.state, {
        isOpenMap: true,
      }).toString();
      expect(recanonical, `${tc.raw} idempotent`).toBe(canonical);
    }
  });

  it('buildWorkbenchHeaderCopy 开放图 1v1 与团战零旧 3 局/7 行表残留；resolveFlankPairedComparison 三态无负号', () => {
    for (const size of SIZES) {
      const model = getMapPhysicalModel('arabia', size)!;
      const copy = buildWorkbenchHeaderCopy(model, {
        isOpenMap: true,
        isTeamSize: size !== '1v1',
        sizePresetZh: model.sizePreset,
        calibration: resolveMapCalibrationSummary(model),
      });
      expect(`${copy.title} ${copy.metaSuffix} ${copy.intro}`, size).not.toMatch(/3 场|3 局|7 行|6 出生位/);
    }

    const base4v4 = getMapPhysicalModel('arabia', '4v4')!;
    const realPaired = resolveFlankPairedComparison(base4v4, 'typical');
    expect(realPaired).not.toBeNull();
    expect(realPaired?.badgeText).not.toContain('-');

    // 合成三态：己内更近 / 敌边更近 / 两路持平
    const makePairModel = (directVal: number, allyVal: number): MapPhysicalModel => {
      const m = structuredClone(base4v4);
      for (const r of m.spatialRoutes ?? []) {
        if (r.routeId === 'flank_to_direct_enemy_tc' && r.metric.status === 'known' && r.metric.walkableCompanion) {
          Object.assign(r.metric.walkableCompanion, { range: { min: directVal, typical: directVal, max: directVal } });
        }
        if (r.routeId === 'flank_to_ally_pocket_tc' && r.metric.status === 'known' && r.metric.walkableCompanion) {
          Object.assign(r.metric.walkableCompanion, { range: { min: allyVal, typical: allyVal, max: allyVal } });
        }
      }
      return m;
    };
    const closerAlly = resolveFlankPairedComparison(makePairModel(62, 50), 'typical')!;
    expect(closerAlly.tone).toBe('good');
    expect(closerAlly.badgeText).toBe('己内近 12.0 格');

    const closerEnemy = resolveFlankPairedComparison(makePairModel(48, 56), 'typical')!;
    expect(closerEnemy.tone).toBe('warn');
    expect(closerEnemy.badgeText).toBe('敌边近 8.0 格');
    expect(closerEnemy.badgeText).not.toContain('-');

    const tied = resolveFlankPairedComparison(makePairModel(55.01, 55.0), 'typical')!;
    expect(tied.tone).toBe('neutral');
    expect(tied.badgeText).toBe('两路持平');
  });
});

describe('Issue 1996：无围墙开放拓扑 1v1 与 2v2–4v4 全组合 0 碰撞与比例尺避让', () => {
  it('1v1 全 3 档与 2v2–4v4 全角色×全合法路线×全 3 档零重叠、严格钳位 [6,414]、避让右下角比例尺且连线 <= 3', () => {
    const ar1 = getMapPhysicalModel('arabia', '1v1')!;
    for (const tier of TIERS) {
      const layout1 = computeOpenTopologyLayout({ model: ar1, seed: tier });
      expect(detectLabelOverlaps(layout1.labelBoxes), `1v1:${tier}`).toEqual([]);
      for (const box of layout1.labelBoxes) {
        expect(box.x, `1v1:${tier}:${box.id} left`).toBeGreaterThanOrEqual(6);
        expect(box.x + box.width, `1v1:${tier}:${box.id} right`).toBeLessThanOrEqual(414);
        expect(box.y, `1v1:${tier}:${box.id} top`).toBeGreaterThanOrEqual(6);
        expect(box.y + box.height, `1v1:${tier}:${box.id} bottom`).toBeLessThanOrEqual(414);
        expect(boxesOverlap(box, SCALE_BAR_BOX), `1v1:${tier}:${box.id} scaleBar`).toBe(false);
      }
    }

    let teamCombos = 0;
    for (const size of ['2v2', '3v3', '4v4'] as const) {
      const model = getMapPhysicalModel('arabia', size)!;
      const family = resolveRouteFamilyForModel(model);
      expect(family).toBe('open_tc');
      for (const role of model.teamLayout.availableRoles) {
        const routes = allowedPrimaryRoutesFor(size, role, family, model);
        expect(routes.length, `${size}:${role}`).toBeGreaterThan(0);
        for (const routeId of routes) {
          for (const tier of TIERS) {
            teamCombos += 1;
            const layout = computeOpenTeamTopologyLayout({ model, role, activeRouteId: routeId, seed: tier });
            expect(layout.scaleBarTiles, `${size}:${role}:${routeId}:${tier}`).toBe(20);
            expect(layout.slots).toHaveLength(PLAYERS[size]);
            const totalLines = (layout.primaryLine ? 1 : 0) + layout.referenceLines.length;
            expect(totalLines, `${size}:${role}:${routeId}:${tier} lines`).toBeGreaterThanOrEqual(1);
            expect(totalLines, `${size}:${role}:${routeId}:${tier} lines`).toBeLessThanOrEqual(3);
            expect(detectLabelOverlaps(layout.labelBoxes), `${size}:${role}:${routeId}:${tier} overlaps`).toEqual([]);
            for (const box of layout.labelBoxes) {
              expect(box.x, `${size}:${role}:${routeId}:${tier}:${box.id} x`).toBeGreaterThanOrEqual(6);
              expect(box.x + box.width, `${size}:${role}:${routeId}:${tier}:${box.id} right`).toBeLessThanOrEqual(414);
              expect(box.y, `${size}:${role}:${routeId}:${tier}:${box.id} y`).toBeGreaterThanOrEqual(6);
              expect(box.y + box.height, `${size}:${role}:${routeId}:${tier}:${box.id} bottom`).toBeLessThanOrEqual(414);
              expect(boxesOverlap(box, SCALE_BAR_BOX), `${size}:${role}:${routeId}:${tier}:${box.id} scaleBar`).toBe(false);
            }
          }
        }
      }
    }
    expect(teamCombos).toBeGreaterThanOrEqual(60);
  });
});

describe('Issue 1996：开放地形板块、动态账本、完整溯源 SSR 与跨层边界守卫', () => {
  it('MapArabiaOpennessSlot 桌面直显/手机折叠、4v4 内家轴向与高程单位「级」均准确', () => {
    const ar4 = getMapPhysicalModel('arabia', '4v4')!;
    const cal = resolveMapCalibrationSummary(ar4);

    // 桌面默认直显（Node 环境 defaultValue=true）
    const desktopHtml = renderToStaticMarkup(
      createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal }),
    );
    expect(desktopHtml).toContain('data-testid="map-arabia-openness-details-inline"');
    expect(desktopHtml).not.toContain('data-testid="map-arabia-openness-details"');
    expect(desktopHtml).toContain('以「己 TC 至对位敌内 TC」为正向');
    expect(desktopHtml).toContain('背向地图中心轴复核（朝地图外缘为背）');
    expect(desktopHtml).toContain('级');
    expect(desktopHtml).not.toMatch(/高差[^<]*格/);

    // 模拟手机 <900px（matchMedia 返回 false）默认折叠
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    };
    try {
      const mobileHtml = renderToStaticMarkup(
        createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal }),
      );
      expect(mobileHtml).toContain('data-testid="map-arabia-openness-details"');
      expect(mobileHtml).toContain('展开查看开放地形细分实测（TC/中场高差 · 1/2 近林缘 · 悬崖率 · 主石方位）');
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('MapZoneLedger 按 4 档动态总数且零旧轴向展开器；完整 MapProvenanceDetails 对阿拉伯全 4 档零「墙半径/城门/石墙」', () => {
    for (const size of SIZES) {
      const model = getMapPhysicalModel('arabia', size)!;
      const cal = resolveMapCalibrationSummary(model);
      const zoneHtml = renderToStaticMarkup(
        createElement(MapZoneLedger, { model, zoneSummary: summarizeZoneResources(model) }),
      );
      expect(zoneHtml, size).not.toContain('map-open-axis-details');
      expect(zoneHtml, size).toContain('map-open-deer-chicken-note');
      if (size !== '1v1') {
        expect(zoneHtml, `${size} dynamic mines`).not.toContain('36 块金');
      }

      for (const role of model.teamLayout.availableRoles) {
        const provHtml = renderToStaticMarkup(
          createElement(MapProvenanceDetails, {
            id: 'map-wb-provenance-details',
            model,
            role,
            calibration: cal,
            open: true,
          }),
        );
        expect(provHtml, `${size}:${role} no closed-map wall/gate leak`).not.toMatch(/墙半径|城门|石墙/);
        expect(provHtml, `${size}:${role} open provenance`).toContain('零预置围墙');
      }
    }
  });

  it('静态守卫：src/features/builds 零引用 features/maps，且 tests 目录零静态导入发版变更片段', () => {
    for (const file of collectFiles('src/features/builds')) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/from\s+['"][^'"]*features\/maps|from\s+['"]\.\.\/maps/);
    }
    const rnPattern = new RegExp(['release-notes', '1996\\.json'].join('/'));
    for (const file of collectFiles('tests')) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(rnPattern);
    }
  });
});
