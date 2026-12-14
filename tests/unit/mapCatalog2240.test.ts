/** Issue 2240 地图目录分级浏览、严格编解码、同图切档、16 档沙盘边界与回程快照单测。 */
import { describe, expect, it } from 'vitest';
import { MAP_CATALOG as catalog } from '../../src/data/mapCatalog';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import type { MapMatchSize } from '../../src/domain/mapModelTypes';
import { computeSwitchSizeTransition, parseMapAnalysisParams, resolveMapDetailTarget } from '../../src/features/maps/mapAnalysisParams';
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
  captureMapReturnSnapshot,
  consumeMapReturnSnapshot,
  makeMapReturnState,
  readMapReturnSnapshots,
  resolveMapReturnRequest,
} from '../../src/features/maps/mapCatalogReturn';
import { resolveMapSandboxGuidance } from '../../src/features/maps/mapSandboxMeta';

const KNOWN_IDS = catalog.maps.map((m) => m.id);

describe('地图目录资料覆盖分级与交集筛选（#2240）', () => {
  it('83 图精确分级为 4 建模 / 79 基础 / 30 精选（基础精选 26、建模精选 4），地中海在精选内、高地在精选外', () => {
    const counts = computeCoverageCounts(catalog.maps, DEFAULT_MAP_CATALOG_STATE);
    expect(counts).toEqual({ all: 83, model: 4, basic: 79, featured: 30 });

    const basicFeaturedCounts = computeCoverageCounts(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', featured: true });
    expect(basicFeaturedCounts).toEqual({ all: 30, model: 4, basic: 26, featured: 26 });

    const basicFeaturedEntries = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', featured: true });
    expect(basicFeaturedEntries).toHaveLength(26);
    expect(basicFeaturedEntries.some((e) => e.item.id === 'mediterranean')).toBe(true);
    expect(basicFeaturedEntries.some((e) => e.item.id === 'highland')).toBe(false);

    // 基础资料叠加人数档必为空集
    const basicAnd3v3 = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, coverage: 'basic', forSize: '3v3' });
    expect(basicAnd3v3).toHaveLength(0);

    // 四个建模人数档各命中 4 张图
    for (const sz of ['1v1', '2v2', '3v3', '4v4'] as const) {
      expect(filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, forSize: sz })).toHaveLength(4);
    }
  });

  it('搜索 forest 得黑森林与沿海森林，按英文名排序并限定 1v1 仅余黑森林且直达 1v1 详情', () => {
    const forestTwo = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, q: 'forest', sort: 'name' });
    expect(forestTwo.map((e) => e.item.id)).toEqual(['black-forest', 'coastal_forest']);

    const forest1v1 = filterAndSortMaps(catalog.maps, { ...DEFAULT_MAP_CATALOG_STATE, q: 'forest', forSize: '1v1', sort: 'name' });
    expect(forest1v1.map((e) => e.item.id)).toEqual(['black-forest']);
    expect(forest1v1[0]!.activeSize).toBe('1v1');
    expect(buildMapDetailHref('black-forest', '1v1')).toBe('/maps?map=black-forest&size=1v1');
    expect(buildMapDetailHref('black-forest', '4v4')).toBe('/maps?map=black-forest');
    expect(buildMapDetailHref('arabia', '1v1')).toBe('/maps?map=arabia');
    expect(buildMapDetailHref('arabia', '2v2')).toBe('/maps?map=arabia&size=2v2');
  });

  it('目录 URL 严格校验：非法/重复单值筛选不擅自放宽，非法/重复排序回默认，孤立详情键静默清理', () => {
    const bad = parseMapCatalogParams(new URLSearchParams('coverage=foo&group=open&group=closed&forSize=5v5&featured=yes&sort=bad&size=2v2&civ=Franks'));
    expect(bad.invalidParams.map((p) => p.key)).toEqual(['coverage', 'featured', 'group', 'forSize']);
    expect(bad.state.sort).toBe('default');
    expect(bad.canonicalSearch).not.toContain('civ=');
    expect(bad.canonicalSearch).not.toContain('size=2v2');
    expect(bad.canonicalSearch).not.toContain('sort=bad');

    const afterRemove = removeInvalidCatalogParam(new URLSearchParams('coverage=foo&forSize=1v1'), 'coverage');
    expect(parseMapCatalogParams(afterRemove).invalidParams).toEqual([]);
    expect(parseMapCatalogParams(afterRemove).state.forSize).toBe('1v1');

    const canonical = serializeMapCatalogParams({
      q: 'forest',
      coverage: 'model',
      featured: true,
      group: 'closed',
      forSize: '1v1',
      sort: 'name',
    }).toString();
    expect(canonical).toBe('q=forest&coverage=model&featured=1&group=closed&forSize=1v1&sort=name');
    expect(stripMapNamePrefix('阿拉伯半岛：干旱沙漠', '阿拉伯半岛')).toBe('干旱沙漠');
  });
});

describe('地图详情靶向解析、非法物理值提示与同图换人数保留（#2240）', () => {
  it('resolveMapDetailTarget 区分目录、合法图与缺图/未知/冲突三类错误', () => {
    expect(resolveMapDetailTarget(new URLSearchParams('q=forest'), KNOWN_IDS)).toEqual({ kind: 'catalog' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=arabia'), KNOWN_IDS)).toEqual({ kind: 'valid', id: 'arabia' });
    expect(resolveMapDetailTarget(new URLSearchParams('map='), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'missing' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=nope'), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'unknown' });
    expect(resolveMapDetailTarget(new URLSearchParams('map=arabia&map=arena'), KNOWN_IDS)).toMatchObject({ kind: 'error', reason: 'conflict' });
  });

  it('非法物理值逐项点名纠正，等价副路线静默归并', () => {
    const badSize = parseMapAnalysisParams(new URLSearchParams('map=arabia&size=5v5&seed=wrong'), {
      mapId: 'arabia',
      availableSizes: ['1v1', '2v2', '3v3', '4v4'],
    });
    expect(badSize.state.size).toBe('1v1');
    expect(badSize.state.seed).toBe('typical');
    expect(badSize.notices).toEqual(['人数、距离档位与当前地图或人数不符，已按有效条件显示。']);

    const gateAlias = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket&route=pocket_to_ally_pocket_gate'), {
      mapId: 'arena',
      availableSizes: ['1v1', '2v2', '3v3', '4v4'],
    });
    expect(gateAlias.state.route).toBe('pocket_to_ally_pocket_wall');
    expect(gateAlias.notices).toEqual([]);
  });

  it('竞技场 4v4 内家双内路线转 3v3 保留内家并提示路线重置，再转 2v2 切边家仅播报一次', () => {
    const t4to3 = computeSwitchSizeTransition({
      mapId: 'arena',
      current: { size: '4v4', role: 'pocket', route: 'pocket_to_ally_pocket_wall', seed: 'max', herd: 'cow' },
      nextSize: '3v3',
      isOpenMap: false,
      isScatteredNomad: false,
    });
    expect(t4to3.nextState).toEqual({
      size: '3v3',
      role: 'pocket',
      route: 'pocket_to_ally_same_flank_wall',
      seed: 'max',
      herd: 'cow',
    });
    expect(t4to3.notice).toBe('原路线在此人数下不可用，已改看默认路线。');

    const t3to2 = computeSwitchSizeTransition({
      mapId: 'arena',
      current: t4to3.nextState,
      nextSize: '2v2',
      isOpenMap: false,
      isScatteredNomad: false,
    });
    expect(t3to2.nextState.role).toBe('flank');
    expect(t3to2.nextState.seed).toBe('max');
    expect(t3to2.nextState.herd).toBe('cow');
    expect(t3to2.notice).toBe('2v2 每队都是边家，已改看边家路线。');

    const t2to1 = computeSwitchSizeTransition({
      mapId: 'arena',
      current: t3to2.nextState,
      nextSize: '1v1',
      isOpenMap: false,
      isScatteredNomad: false,
    });
    expect(t2to1.nextState.role).toBe('solo');
    expect(t2to1.notice).toBe('1v1 不分站位，已改看单人路线。');
  });
});

describe('16 档沙盘能力边界与同标签页回程快照（#2240 × #2234 联调）', () => {
  it('12 个多人档不假装本档求解，四图按纯领域能力矩阵输出 1v1 直入与多人显式改用 1v1（含游牧开关回退与 rms_only）', () => {
    const sizes: readonly MapMatchSize[] = ['1v1', '2v2', '3v3', '4v4'];
    for (const mapId of ['arabia', 'arena', 'black-forest', 'nomad'] as const) {
      const counts = getModeledSizeCounts(mapId);
      expect(counts).toHaveLength(4);
      for (const size of sizes) {
        const model = getMapPhysicalModel(mapId, size)!;
        const cal = resolveMapCalibrationSummary(model);
        const guide = resolveMapSandboxGuidance({
          mapId,
          mapName: model.name,
          size,
          seed: 'max',
          herd: 'cow',
          calibrationState: cal.state,
        });
        if (mapId === 'arabia' || mapId === 'arena') {
          if (size === '1v1') {
            expect(guide.actionLabel).toBe('带入 1v1 开局方案');
            expect(guide.href).toBe(`/sandbox?map=${mapId}&tier=max&herd=cow`);
            expect(guide.isCrossSizeSwitch).toBe(false);
            expect(guide.capabilityKind).toBe('full_plan');
          } else {
            expect(guide.actionLabel).toBe('改用 1v1 生成开局方案');
            expect(guide.href).toBe(`/sandbox?map=${mapId}&tier=max&herd=cow&src_map=${mapId}&src_size=${size}&src_seed=max&src_herd=cow`);
            expect(guide.description).toContain(`${size} 仅有物理资料。转入沙盘后按 1v1 生成开局方案`);
            expect(guide.isCrossSizeSwitch).toBe(true);
            expect(guide.capabilityKind).toBe('reference_only');
          }
        } else if (mapId === 'black-forest') {
          if (size === '1v1') {
            expect(guide.actionLabel).toBe('带入 1v1 单局试算');
            expect(guide.href).toBe('/sandbox?map=black-forest&size=1v1&herd=cow&src_map=black-forest&src_size=1v1&src_seed=max');
            expect(guide.cardLabel).toBe('1v1 单局试算');
            expect(guide.isCrossSizeSwitch).toBe(false);
            expect(guide.capabilityKind).toBe('single_match_trial');
          } else {
            expect(guide.actionLabel).toBe('改用 1v1 单局试算');
            expect(guide.href).toBe(`/sandbox?map=black-forest&size=1v1&herd=cow&src_map=black-forest&src_size=${size}&src_seed=max&src_herd=cow`);
            expect(guide.cardLabel).toBe('本档仅查资料 · 可改用 1v1');
            expect(guide.isCrossSizeSwitch).toBe(true);
            expect(guide.capabilityKind).toBe('reference_only');
          }
        } else {
          if (size === '1v1') {
            expect(guide.actionLabel).toBe('算至首名新训村民');
            expect(guide.href).toBe('/sandbox?map=nomad&size=1v1&tier=max');
            expect(guide.cardLabel).toBe('1v1 首民试算');
            expect(guide.isCrossSizeSwitch).toBe(false);
            expect(guide.capabilityKind).toBe('nomad_first_vil_trial');
          } else {
            expect(guide.actionLabel).toBe('改用 1v1 算至首民');
            expect(guide.href).toBe(`/sandbox?map=nomad&size=1v1&tier=max&src_map=nomad&src_size=${size}&src_seed=max`);
            expect(guide.cardLabel).toBe('本档仅查资料 · 可改用 1v1');
            expect(guide.isCrossSizeSwitch).toBe(true);
            expect(guide.capabilityKind).toBe('reference_only');
          }
          const gated = resolveMapSandboxGuidance({
            mapId: 'nomad',
            mapName: model.name,
            size,
            seed: 'max',
            calibrationState: cal.state,
            nomadPublicEnabled: false,
          });
          expect(gated.actionLabel, `nomad:${size} gated`).toBeNull();
          expect(gated.href, `nomad:${size} gated`).toBeNull();
        }
      }
    }

    const rmsOnly = resolveMapSandboxGuidance({
      mapId: 'black-forest',
      mapName: '黑森林',
      size: '1v1',
      calibrationState: 'rms_only',
    });
    expect(rmsOnly.actionLabel).toBeNull();
    expect(rmsOnly.href).toBeNull();
    expect(rmsOnly.cardLabel).toBe('仅脚本资料');
  });

  it('回程快照支持站内返回（PUSH state）与浏览器后退（POP）匹配并在消费后失效', () => {
    const snap = captureMapReturnSnapshot({
      id: 'ret-2240-1',
      sourceKey: 'ret-2240-1',
      sourceIdx: 3,
      search: 'q=forest&sort=name',
      mapId: 'coastal',
      listView: 'grid',
      scrollY: 1420,
      cardTop: 387,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    const list = readMapReturnSnapshots();
    const pushReq = resolveMapReturnRequest({
      state: makeMapReturnState({ originId: snap.id, mapId: 'coastal' }),
      navigationType: 'PUSH',
      locationKey: 'loc-2',
      locationSearch: '?q=forest&sort=name',
      sourceKey: null,
      sourceIdx: -1,
      snapshots: list,
    });
    expect(pushReq?.mapId).toBe('coastal');
    expect(pushReq?.snapshot.cardTop).toBe(387);

    const popReq = resolveMapReturnRequest({
      state: null,
      navigationType: 'POP',
      locationKey: 'loc-1',
      locationSearch: '?q=forest&sort=name',
      sourceKey: 'ret-2240-1',
      sourceIdx: 3,
      snapshots: list,
    });
    expect(popReq?.mapId).toBe('coastal');

    consumeMapReturnSnapshot(snap.id);
    const afterConsume = resolveMapReturnRequest({
      state: null,
      navigationType: 'POP',
      locationKey: 'loc-1',
      locationSearch: '?q=forest&sort=name',
      sourceKey: 'ret-2240-1',
      sourceIdx: 3,
      snapshots: readMapReturnSnapshots(),
    });
    expect(afterConsume).toBeNull();
  });
});
