import { describe, expect, it } from 'vitest';
import { MAP_CATALOG as catalog } from '../../src/data/mapCatalog';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { getDefaultMatchSizeForMap } from '../../src/domain/mapMatchSizeSpecs';
import type { MapPlayerRole } from '../../src/domain/mapModelTypes';
import {
  canonicalizeMapSearchParams,
  computeSwitchSizeTransition,
  parseMapAnalysisParams,
  resolveMapDetailTarget,
  serializeMapAnalysisParams,
} from '../../src/features/maps/mapAnalysisParams';
import {
  buildMapDetailHref,
  computeCoverageCounts,
  DEFAULT_MAP_CATALOG_STATE,
  filterAndSortMaps,
  getModeledSizeCounts,
  parseMapCatalogParams,
  removeInvalidCatalogParam,
  serializeMapCatalogParams,
  stripMapNamePrefix,
} from '../../src/features/maps/mapCatalogParams';
import {
  captureEntityReturnSnapshot,
  consumeEntityReturnSnapshot,
  makeEntityReturnState,
  readEntityReturnSnapshots,
  resolveEntityReturnRequest,
} from '../../src/shared/utils/entityCatalogReturn';
import { resolveMapSandboxGuidance } from '../../src/features/maps/mapSandboxMeta';
import { allowedPrimaryRoutesFor, defaultPrimaryRouteFor, normalizePrimaryRouteId } from '../../src/features/maps/mapSpatialUi';
import { MAP_SIZES } from './helpers/maps';

const KNOWN_IDS = catalog.maps.map((m) => m.id);

describe('地图目录筛选、编解码、详页靶向与同图换人数切换', () => {
  it('83 图覆盖分级、forest 搜索排序、详情链接与目录 URL 严格校验', () => {
    expect(computeCoverageCounts(catalog.maps, DEFAULT_MAP_CATALOG_STATE)).toEqual({ all: 83, model: 4, basic: 79, featured: 30 });
    const fortress = catalog.maps.find((m) => m.id === 'fortress')!;
    expect(fortress.description).toContain('带城门的围墙环绕');
    expect(catalog.maps.some((m) => m.description.includes('城们'))).toBe(false);
    expect(computeCoverageCounts(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', featured: true })).toEqual({ all: 30, model: 4, basic: 26, featured: 26 });
    const bf = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', featured: true });
    expect([bf.length, bf.some((e) => e.item.id === 'mediterranean'), bf.some((e) => e.item.id === 'highland')]).toEqual([26, true, false]);
    expect(filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', forSize: '3v3' })).toHaveLength(0);
    for (const sz of MAP_SIZES) expect(filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, forSize: sz })).toHaveLength(4);

    expect(filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, q: 'forest', sort: 'name' }).map((e) => e.item.id)).toEqual(['black-forest', 'coastal_forest']);
    const f1 = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, q: 'forest', forSize: '1v1', sort: 'name' });
    expect([f1.map((e) => e.item.id), f1[0]!.activeSize]).toEqual([['black-forest'], '1v1']);
    expect([buildMapDetailHref('black-forest', '1v1'), buildMapDetailHref('black-forest', '4v4'), buildMapDetailHref('arabia', '1v1'), buildMapDetailHref('arabia', '2v2')]).toEqual([
      '/maps?map=black-forest&size=1v1', '/maps?map=black-forest', '/maps?map=arabia', '/maps?map=arabia&size=2v2',
    ]);

    const bad = parseMapCatalogParams(new URLSearchParams('coverage=foo&group=open&group=closed&forSize=5v5&featured=yes&sort=bad&size=2v2&civ=Franks'));
    expect([bad.invalidParams.map((p) => p.key), bad.state.sort]).toEqual([['coverage', 'featured', 'group', 'forSize'], 'default']);
    expect(bad.canonicalSearch).not.toMatch(/civ=|size=2v2|sort=bad/);
    const afterRemove = removeInvalidCatalogParam(new URLSearchParams('coverage=foo&forSize=1v1'), 'coverage');
    expect([parseMapCatalogParams(afterRemove).invalidParams, parseMapCatalogParams(afterRemove).state.forSize]).toEqual([[], '1v1']);
    expect(serializeMapCatalogParams({ q: 'forest', coverage: 'model', featured: true, group: 'closed', forSize: '1v1', sort: 'name' }).toString()).toBe('q=forest&coverage=model&featured=1&group=closed&forSize=1v1&sort=name');
    expect(stripMapNamePrefix('阿拉伯半岛：干旱沙漠', '阿拉伯半岛')).toBe('干旱沙漠');
  });

  it('详情靶向解析、四类地形 Canonical URL 幂等性与竞技场 4v4->3v3->2v2->1v1 切换状态机', () => {
    expect(resolveMapDetailTarget(new URLSearchParams('q=forest'), KNOWN_IDS)).toEqual({ kind: 'catalog' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=arabia'), KNOWN_IDS)).toEqual({ kind: 'valid', id: 'arabia' });
    expect(resolveMapDetailTarget(new URLSearchParams('map='), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'missing' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=nope'), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'unknown' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=arabia&map=arena'), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'conflict' });
    expect([getDefaultMatchSizeForMap('black-forest'), getDefaultMatchSizeForMap('arena')]).toEqual(['4v4', '1v1']);

    // 阿拉伯开放图 7 组 Canonical URL 幂等
    const arSizes = getMapAvailableMatchSizes('arabia');
    for (const sz of MAP_SIZES) expect([defaultPrimaryRouteFor(sz, 'solo', 'open_tc'), defaultPrimaryRouteFor(sz, 'solo', 'closed_wall')]).toEqual([null, null]);
    for (const [raw, expectedCanonical, expectedRole, expectNotice] of [
      ['map=arabia', 'map=arabia', 'solo', false],
      ['map=arabia&size=2v2&role=pocket', 'map=arabia&size=2v2', 'flank', true],
      ['map=arabia&size=3v3', 'map=arabia&size=3v3', 'flank', false],
      ['map=arabia&size=3v3&role=flank&route=flank_to_direct_enemy_tc', 'map=arabia&size=3v3', 'flank', false],
      ['map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc', 'map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc', 'pocket', false],
      ['map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_wall', 'map=arabia&size=4v4&role=pocket', 'pocket', false],
      ['map=arabia&size=2v2&route=flank_to_relic_farthest', 'map=arabia&size=2v2&route=flank_to_relic_nearest', 'flank', false],
    ] as readonly [string, string, MapPlayerRole, boolean][]) {
      const p = parseMapAnalysisParams(new URLSearchParams(raw), { isOpenMap: true, availableSizes: arSizes, mapName: '阿拉伯半岛' });
      expect(p.state.role, raw).toBe(expectedRole);
      if (expectNotice) expect(p.notices.length, raw).toBeGreaterThan(0);
      const ser = serializeMapAnalysisParams('arabia', p.state, { isOpenMap: true }).toString();
      expect(ser, raw).toBe(expectedCanonical);
      const rep = parseMapAnalysisParams(new URLSearchParams(ser), { isOpenMap: true, availableSizes: arSizes, mapName: '阿拉伯半岛' });
      expect(serializeMapAnalysisParams('arabia', rep.state, { isOpenMap: true }).toString()).toBe(ser);
    }

    // 黑森林 defaultSize=4v4 & 1v1 圣物归并
    const bfBase = { rawMap: 'black-forest', missing: false, selectedId: 'black-forest', selectedName: '黑森林', availableSizes: MAP_SIZES, defaultSize: '4v4' as const, enclosedKind: 'forest_choke' as const, isOpenMap: false, hasHerdChoice: true };
    expect(canonicalizeMapSearchParams({ ...bfBase, params: new URLSearchParams('map=black-forest&size=4v4') }).canonicalSearch).toBe('map=black-forest');
    const bf1 = canonicalizeMapSearchParams({ ...bfBase, params: new URLSearchParams('map=black-forest&size=1v1&route=solo_to_relic_farthest') });
    expect([bf1.parsed!.state.route, bf1.canonicalSearch]).toEqual(['solo_to_relic_nearest', 'map=black-forest&size=1v1&route=solo_to_relic_nearest']);
    expect([normalizePrimaryRouteId('1v1', 'solo', 'solo_to_relic_farthest', 'forest_choke'), allowedPrimaryRoutesFor('1v1', 'solo', 'mixed_wall_forest')]).toEqual(['solo_to_relic_nearest', []]);
    expect(canonicalizeMapSearchParams({ ...bfBase, params: new URLSearchParams('map=black-forest&size=2v2&role=pocket') }).parsed!.notices.join(' ')).toContain('站位与当前地图或人数不符');

    // 游牧 scattered_nomad URL 清洗
    const nomDirty = canonicalizeMapSearchParams({ params: new URLSearchParams('map=nomad&size=4v4&role=pocket'), rawMap: 'nomad', missing: false, selectedId: 'nomad', selectedName: '游牧', availableSizes: MAP_SIZES, isOpenMap: false, hasHerdChoice: false });
    expect([nomDirty.needsClean, nomDirty.canonicalSearch, nomDirty.parsed?.notices]).toEqual([true, 'map=nomad&size=4v4', ['站位与当前地图或人数不符，已按有效条件显示。']]);
    expect(parseMapAnalysisParams(new URLSearchParams('size=4v4&role=solo'), { availableSizes: MAP_SIZES, mapId: 'nomad', mapName: '游牧' }).notices).toEqual([]);
    expect(parseMapAnalysisParams(new URLSearchParams('map=nomad&size=5v5'), { availableSizes: MAP_SIZES, mapId: 'nomad', mapName: '游牧' }).notices).toEqual(['人数与当前地图或人数不符，已按有效条件显示。']);
    expect(serializeMapAnalysisParams('nomad', { size: '4v4', role: 'pocket', route: 'flank_to_direct_enemy_wall', seed: 'min', herd: 'cow' }).toString()).toBe('map=nomad&size=4v4&seed=min');

    // 基础未建模图（岛屿）size 规范化与异常值清洗
    const islBase = { rawMap: 'islands', missing: false, selectedId: 'islands', selectedName: '岛屿', availableSizes: [] as const, isOpenMap: false, hasHerdChoice: false };
    for (const [query, expectedSearch, expectedClean] of [
      ['map=islands', 'map=islands', false],
      ['map=islands&size=2v2', 'map=islands&size=2v2', false],
      ['map=islands&size=3v3', 'map=islands&size=3v3', false],
      ['map=islands&size=4v4', 'map=islands&size=4v4', false],
      ['map=islands&size=%204v4%20', 'map=islands&size=4v4', true],
      ['map=islands&size=1v1', 'map=islands', true],
      ['map=islands&size=', 'map=islands', true],
      ['map=islands&size=5v5', 'map=islands', true],
      ['map=islands&size=4v4&size=4v4', 'map=islands', true],
      ['map=islands&size=2v2&size=4v4', 'map=islands', true],
      ['map=islands&size=4v4&q=foo&coverage=basic', 'map=islands&size=4v4', true],
    ] as const) {
      const res = canonicalizeMapSearchParams({ ...islBase, params: new URLSearchParams(query) });
      expect([res.canonicalSearch, res.needsClean, res.parsed], query).toEqual([expectedSearch, expectedClean, null]);
    }

    // 竞技场 4v4 -> 3v3 -> 2v2 -> 1v1 切换
    const t43 = computeSwitchSizeTransition({ mapId: 'arena', current: { size: '4v4', role: 'pocket', route: 'pocket_to_ally_pocket_wall', seed: 'max', herd: 'cow' }, nextSize: '3v3', isOpenMap: false, isScatteredNomad: false });
    expect([t43.nextState.role, t43.nextState.route, t43.notice]).toEqual(['pocket', 'pocket_to_ally_same_flank_wall', '原路线在此人数下不可用，已改看默认路线。']);
    const t32 = computeSwitchSizeTransition({ mapId: 'arena', current: t43.nextState, nextSize: '2v2', isOpenMap: false, isScatteredNomad: false });
    expect([t32.nextState.role, t32.nextState.herd, t32.notice]).toEqual(['flank', 'cow', '2v2 每队都是边家，已改看边家路线。']);
    const t21 = computeSwitchSizeTransition({ mapId: 'arena', current: t32.nextState, nextSize: '1v1', isOpenMap: false, isScatteredNomad: false });
    expect([t21.nextState.role, t21.notice]).toEqual(['solo', '1v1 不分站位，已改看单人路线。']);
  });
});

describe('16 档沙盘能力引导矩阵与同标签页回程快照', () => {
  it('四图 × 四档沙盘引导与游牧门控/rms_only 回退精确一致', () => {
    for (const mapId of ['arabia', 'arena', 'black-forest', 'nomad'] as const) {
      expect(getModeledSizeCounts(mapId)).toHaveLength(4);
      for (const size of MAP_SIZES) {
        const model = getMapPhysicalModel(mapId, size)!;
        const cal = resolveMapCalibrationSummary(model);
        const g = resolveMapSandboxGuidance({ mapId, mapName: model.name, size, seed: 'max', herd: 'cow', calibrationState: cal.state });
        if (mapId === 'arabia' || mapId === 'arena') {
          expect(g.isCrossSizeSwitch).toBe(size !== '1v1');
          expect(g.capabilityKind).toBe(size === '1v1' ? 'full_plan' : 'reference_only');
          expect(g.href).toBe(size === '1v1' ? `/sandbox?map=${mapId}&tier=max&herd=cow` : `/sandbox?map=${mapId}&tier=max&herd=cow&src_map=${mapId}&src_size=${size}&src_seed=max&src_herd=cow`);
        } else if (mapId === 'black-forest') {
          expect(g.capabilityKind).toBe(size === '1v1' ? 'forest_choke_trial' : 'reference_only');
          expect(g.href).toContain('map=black-forest&size=1v1');
          expect(g.href).toContain('herd=cow');
        } else {
          expect(g.capabilityKind).toBe(size === '1v1' ? 'nomad_first_vil_trial' : 'reference_only');
          expect(g.href).toContain('map=nomad&size=1v1&tier=max');
          const gated = resolveMapSandboxGuidance({ mapId: 'nomad', mapName: model.name, size, seed: 'max', calibrationState: cal.state, nomadPublicEnabled: false });
          expect([gated.actionLabel, gated.href]).toEqual([null, null]);
        }
      }
    }
    expect(resolveMapSandboxGuidance({ mapId: 'black-forest', mapName: '黑森林', size: '1v1', calibrationState: 'rms_only' })).toMatchObject({ actionLabel: null, href: null, cardLabel: '仅脚本资料' });
  });

  it('回程快照支持 PUSH/POP 恢复并在消费后失效', () => {
    const snap = captureEntityReturnSnapshot({ id: 'ret-1', sourceKey: 'ret-1', sourceIdx: 3, catalog: 'maps', search: 'q=forest&sort=name', entityId: 'coastal', listView: 'grid', scrollY: 1420, cardTop: 387, viewportWidth: 390, viewportHeight: 844 });
    const list = readEntityReturnSnapshots();
    expect(resolveEntityReturnRequest({ catalog: 'maps', state: makeEntityReturnState({ originId: snap.id, catalog: 'maps', entityId: 'coastal' }), navigationType: 'PUSH', locationKey: 'loc-2', locationSearch: '?q=forest&sort=name', sourceKey: null, sourceIdx: -1, snapshots: list })?.snapshot.cardTop).toBe(387);
    expect(resolveEntityReturnRequest({ catalog: 'maps', state: null, navigationType: 'POP', locationKey: 'loc-1', locationSearch: '?q=forest&sort=name', sourceKey: 'ret-1', sourceIdx: 3, snapshots: list })?.entityId).toBe('coastal');
    consumeEntityReturnSnapshot(snap.id);
    expect(resolveEntityReturnRequest({ catalog: 'maps', state: null, navigationType: 'POP', locationKey: 'loc-1', locationSearch: '?q=forest&sort=name', sourceKey: 'ret-1', sourceIdx: 3, snapshots: readEntityReturnSnapshots() })).toBeNull();
  });
});
