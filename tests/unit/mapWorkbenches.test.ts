import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import catalog from '../../data/game/mapCatalog.json';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { getMapPhysicalModel, MAP_MODELS_DATA, parseMapModelsData } from '../../src/data/mapModels';
import {
  formatMapEnvLabel, getSandboxEconomyMapModel, getSandboxMapPhysicalModel, isSandboxEconomyMapModel,
  isSandboxFullPlanMapModel, isSandboxSupportedMapId, mapHasWater, MODELED_BUILD_MAPS, resolveBuildMapEnv,
} from '../../src/domain/buildMapEnv';
import { validateCustomBuildGoal } from '../../src/domain/customBuildPlanner';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { hasMapHerdChoice } from '../../src/domain/mapHerdPresets';
import { getQuantileTierLabels } from '../../src/domain/mapMetricFormat';
import { resolveMapStartingAssets, summarizeZoneResources } from '../../src/domain/mapModel';
import type { MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { getSpatialRoute } from '../../src/domain/mapSpatial';
import { resolveSandboxMapCapability, setNomadTrialPublicEnabledForTest } from '../../src/domain/sandboxMapCapability';
import { rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { decodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { MapArabiaOpennessSlot } from '../../src/features/maps/components/MapArabiaOpennessSlot';
import { MapBaseOpeningGrid } from '../../src/features/maps/components/MapDetailSummaryCards';
import { MapForestChokeWorkbenchBody } from '../../src/features/maps/components/MapForestChokeWorkbenchBody';
import { MapNomadWorkbenchBody } from '../../src/features/maps/components/MapNomadWorkbenchBody';
import MapPhysicalWorkbench from '../../src/features/maps/components/MapPhysicalWorkbench';
import { MapProvenanceDetails } from '../../src/features/maps/components/MapProvenanceDetails';
import { MapSandboxCard } from '../../src/features/maps/components/MapSandboxCard';
import { MapZoneLedger } from '../../src/features/maps/components/MapZoneLedger';
import {
  allocateMultiSegmentWidths,
  allocateSingleSegmentWidth,
  distributionStepFor,
  isValidRatioItems,
  MapRatioBar,
} from '../../src/features/maps/components/MapWorkbenchPrimitives';
import Maps from '../../src/features/maps/Maps';
import { computeForestChokeTopologyLayout } from '../../src/features/maps/mapForestChokeTopologyLayout';
import { formatMapDurationMmSs } from '../../src/features/maps/mapNomadFormat';
import { buildNomadProvenanceBasisRows } from '../../src/features/maps/mapNomadProvenanceRows';
import { buildNomadTopologyLayout } from '../../src/features/maps/mapNomadTopologyLayout';
import { computeOpenTeamTopologyLayout } from '../../src/features/maps/mapOpenTeamTopologyLayout';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import { buildProvenanceBasisRows, buildProvenanceSummaryCards } from '../../src/features/maps/mapProvenanceRows';
import { mapMatchesQuery, selectMap } from '../../src/features/maps/mapSelection';
import {
  allowedPrimaryRoutesFor, buildForestChokeRouteCards, buildSpatialRouteCards, getSpatialRoleCaveat,
  normalizePrimaryRouteId, resolveFlankPairedComparison, resolveRouteFamilyForModel,
} from '../../src/features/maps/mapSpatialUi';
import { MAPS_FROM_LIST_KEY, isMapsFromList, resolveMapSurface, withMapsFromList, withoutMapsFromList } from '../../src/features/maps/mapSurface';
import { detectLabelOverlaps, TOPO_VIEWBOX_SIZE, type TopoLabelBox } from '../../src/features/maps/mapTopologyShared';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildWorkbenchHeaderCopy, getDistanceBasisMeta, resolveQuantileBand } from '../../src/features/maps/mapWorkbenchFormat';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { CORE_CATALOG, renderInRouter, TREES } from './helpers/coreContext';
import { htmlText, makeBf1v1Fixture, MAP_SIZES, MAP_TIERS, PLAYERS_PER_MATCH, TEAM_SIZES } from './helpers/maps';

const SCALE_BAR_BOX = { x: 256, y: 390, width: 156, height: 24 } as const;
const WALL_UNKNOWN_KEYS = [
  'mainGoldToWallTiles', 'mainStoneToWallTiles', 'tcToFrontWallTiles', 'tcToOwnGateTiles',
  'ownGateToEnemyGateTiles', 'ownGateToEnemyGateOnlyTiles', 'ownTcToEnemyWallTiles', 'forwardWorkshopToEnemyWallTiles',
] as const;
const knownIds = catalog.maps.map((map) => map.id);
const selectView = (raw: string | null, ids: string[], implicitId = 'arabia') => selectMap({ raw, filteredIds: ids, knownIds, implicitId });
const renderMapsPage = (search = '') => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/maps${search}`] }, createElement(Maps)));
const renderPhysicalWorkbenchForOpening = (mapId: 'arabia' | 'arena' | 'black-forest' | 'nomad', size: MapMatchSize): string => {
  const model = getMapPhysicalModel(mapId, size)!;
  return renderInRouter(createElement(MapPhysicalWorkbench, {
    mapId, model, availableSizes: MAP_SIZES, params: new URLSearchParams(`size=${size}`), onUpdateParams: () => undefined,
  }));
};
const extractSectionText = (html: string, testId: string): string => {
  const start = html.indexOf(`data-testid="${testId}"`);
  if (start < 0) return '';
  const end = html.indexOf('</section>', start);
  return htmlText(html.slice(start, end >= 0 ? end + '</section>'.length : undefined));
};
const countText = (text: string, needle: string) => text.split(needle).length - 1;
const boxesOverlap = (a: TopoLabelBox, b: typeof SCALE_BAR_BOX) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const inBoundsAndClear = (boxes: readonly TopoLabelBox[]) =>
  boxes.every((b) => b.x >= 6 && b.x + b.width <= 414 && b.y >= 6 && b.y + b.height <= 414 && !boxesOverlap(b, SCALE_BAR_BOX));

describe('地图目录选择、标记、客观详情与 URL surface', () => {
  it.each([
    ['空地址显示目录首图', null, knownIds, 'arabia', { kind: 'map', id: 'arabia', replaceParam: false, implicitId: 'arabia' }],
    ['有效 map 原样选中', 'black-forest', knownIds, 'arabia', { kind: 'map', id: 'black-forest', replaceParam: false, implicitId: 'arabia' }],
    ['无效 map 保留 missing', 'not-a-map', knownIds, 'arabia', { kind: 'missing', implicitId: 'arabia' }],
    ['空串 map 保留 missing', '', knownIds, 'arabia', { kind: 'missing', implicitId: 'arabia' }],
    ['大小写错误保留 missing', 'Arabia', knownIds, 'arabia', { kind: 'missing', implicitId: 'arabia' }],
    ['筛选淘汰有效图改选首项', 'arabia', ['black-forest', 'arena'], 'arabia', { kind: 'map', id: 'black-forest', replaceParam: true, implicitId: 'arabia' }],
    ['空地址被筛选淘汰不写参数', null, ['black-forest', 'arena'], 'arabia', { kind: 'map', id: 'black-forest', replaceParam: false, implicitId: 'black-forest' }],
    ['无结果保留有效参数', 'arabia', [], 'arabia', { kind: 'none', implicitId: 'arabia' }],
    ['无结果保留无效参数', 'not-a-map', [], 'arabia', { kind: 'missing', implicitId: 'arabia' }],
    ['无结果空地址保留隐式图', null, [], 'arena', { kind: 'none', implicitId: 'arena' }],
  ] as const)('selectMap: %s', (_label, raw, ids, implicitId, expected) => {
    expect(knownIds[0]).toBe('arabia');
    expect(selectView(raw, [...ids], implicitId)).toEqual(expected);
  });

  it('搜索匹配、登记表与路由不变量、目录 SSR、统一客观详情与旧书签/无效 ID 处理', () => {
    const forest = catalog.maps.find((map) => map.id === 'black-forest')!;
    for (const q of ['黑森', 'Black Forest', 'blackforest', 'BLACK-FOREST', 'BF', 'rm_black-forest']) expect(mapMatchesQuery(forest, q)).toBe(true);
    expect(mapMatchesQuery(forest, 'Holy Hollow')).toBe(false);

    const maps = PAGES.find((item) => item.key === 'maps');
    expect(maps).toMatchObject({
      path: '/maps', lane: 'wiki', group: 'reference', label: '地图',
      desc: '83 张标准随机地图的预览、地形与特点', metaTitle: '标准随机地图',
      metaDescription: '按中英文名称、缩写或地形分类查找 83 张标准随机地图，查看预览图、地图特点、地形侦察与已建模地图物理空间模型。',
    });
    expect([maps?.hideNav, PAGES.filter((i) => i.lane === 'wiki' && !i.hideNav).map((i) => i.key)]).toEqual([
      undefined, ['civs', 'units', 'buildings', 'techs', 'maps'],
    ]);
    const [mapsSrc, routesSrc, searchHooksSrc] = [
      readFileSync('src/features/maps/Maps.tsx', 'utf8'),
      readFileSync('src/app/routes.tsx', 'utf8'),
      readFileSync('src/features/search/hooks.ts', 'utf8'),
    ];
    expect([
      /path=["']\/map\//.test(routesSrc), mapsSrc.includes('catalog.maps.length'),
      mapsSrc.includes('83 张'), mapsSrc.includes('PREVIEW_LIMIT'), searchHooksSrc.includes('loadMapCatalog'),
    ]).toEqual([false, true, false, false, true]);

    const listHtml = renderMapsPage();
    for (const has of [
      '<h1>地图</h1>', '按人数查地形、资源、路线和录像样本。', 'data-map-id="arabia"',
      `共 <span class="num nw">${catalog.maps.length}</span> 张地图`, '搜地图、中英文名或缩写',
      'data-coverage-card="all"', 'data-coverage-card="model"', 'data-coverage-card="basic"', 'data-coverage-card="featured"',
    ]) expect(listHtml).toContain(has);
    for (const no of [
      'cat-banner-metric', '收录 <span class="num nw">', `${catalog.maps.length} / ${catalog.maps.length}`,
      '无法打开地图资料', '赛事地图专题（SD3', 'map-sd3', 'map-tactics', 'map-positions', 'map-tag-guide', 'map-tag-topic', 'map-detail-jump',
    ]) expect(listHtml).not.toContain(no);

    for (const id of ['arabia', 'arena', 'nomad', 'black-forest', 'islands', 'four-lakes']) {
      const html = renderMapsPage(`?map=${id}`);
      for (const has of [`data-map-id="${id}"`, '地图特点', '地形与侦察']) expect(html, id).toContain(has);
      for (const no of ['开局参考', '资源特点', '码头与渔船经济', '入门示例文明', '推荐文明', '路位推荐暂缺', '边路推荐', '/builds?bo=', '/civ/Franks']) {
        expect(html, id).not.toContain(no);
      }
    }
    for (const [search, expectId] of [
      ['?map=arena&civ=Muisca&role=self&tier=framework&age=castle', 'arena'],
      ['?map=arabia&statsMode=1v1&statsElo=all&statsPeriod=90d', 'arabia'],
      ['?civ=Khmer', 'arabia'],
    ] as const) {
      const html = renderMapsPage(search);
      expect([html.includes(`data-map-id="${expectId}"`), html.includes('无法打开地图资料')], search).toEqual([true, false]);
    }
    for (const badId of ['not-a-map', 'sd3-thin-ice']) {
      const html = renderMapsPage(`?map=${badId}`);
      expect([html.includes('无法打开地图资料'), html.includes('未找到这张地图。'), html.includes('data-map-id='), html.includes('aria-pressed="true"')], badId).toEqual([
        true, true, false, false,
      ]);
    }

    // 基础地图默认态与合法多人档互斥渲染，不出现重复限制提示
    const islDefault = renderMapsPage('?map=islands');
    expect([
      islDefault.includes('尚未建模，暂无分人数的资源与距离资料。'),
      islDefault.includes('map-unmodeled-size-notice'),
      islDefault.includes('forSize='),
      islDefault.includes('has-unmodeled-size'),
    ]).toEqual([true, false, false, false]);
    for (const size of TEAM_SIZES) {
      const islTeam = renderMapsPage(`?map=islands&size=${size}`);
      expect([
        islTeam.includes('map-unmodeled-size-notice'),
        islTeam.includes('has-unmodeled-size'),
        islTeam.includes('map-basic-notice'),
        islTeam.includes(`forSize=${size}`),
        htmlText(islTeam).includes(`本图尚未建立 ${size} 物理模型，暂无该人数的资源与距离资料。可查看地形与侦察。`),
        htmlText(islTeam).includes(`查看有 ${size} 资料的地图`),
      ], size).toEqual([true, true, false, true, true, true]);
    }
    for (const badSize of ['1v1', '', '5v5']) {
      const islBad = renderMapsPage(`?map=islands&size=${badSize}`);
      expect([islBad.includes('map-basic-notice'), islBad.includes('map-unmodeled-size-notice')], badSize).toEqual([true, false]);
    }
  });

  it('resolveMapSurface、mapsFromList 标记读写安全与 SSR is-list/is-detail', () => {
    expect([
      resolveMapSurface({ raw: null, hasDetailTarget: true }), resolveMapSurface({ raw: 'arabia', hasDetailTarget: true }),
      resolveMapSurface({ raw: 'not-a-map', hasDetailTarget: true }), resolveMapSurface({ raw: '', hasDetailTarget: true }),
      resolveMapSurface({ raw: 'arabia', hasDetailTarget: false }), resolveMapSurface({ raw: null, hasDetailTarget: false }),
    ]).toEqual(['list', 'detail', 'detail', 'detail', 'list', 'list']);

    const base = { returnTo: '/civs', nested: { x: 1 } };
    const marked = withMapsFromList(base);
    const cleared = withoutMapsFromList(marked);
    const arr = ['a'];
    expect([
      isMapsFromList(marked), marked[MAPS_FROM_LIST_KEY], marked.returnTo, marked.nested, isMapsFromList(base),
      cleared, isMapsFromList(cleared),
      isMapsFromList(null), isMapsFromList(undefined), isMapsFromList(['mapsFromList']),
      isMapsFromList({ [MAPS_FROM_LIST_KEY]: 'true' }), isMapsFromList({ [MAPS_FROM_LIST_KEY]: 1 }),
      withMapsFromList(null), withMapsFromList(['a']), withoutMapsFromList(null), withoutMapsFromList(arr) === arr,
    ]).toEqual([
      true, true, '/civs', { x: 1 }, false, base, false,
      false, false, false, false, false,
      { [MAPS_FROM_LIST_KEY]: true }, { [MAPS_FROM_LIST_KEY]: true }, null, true,
    ]);

    for (const [search, cls] of [['', 'is-list'], ['?civ=Khmer', 'is-list'], ['?map=arabia', 'is-detail'], ['?map=not-a-map', 'is-detail'], ['?map=', 'is-detail']] as const) {
      expect(renderMapsPage(search), search).toContain(`map-guide ${cls}`);
    }
    const legacyHold = renderToStaticMarkup(createElement(
      MemoryRouter, { initialEntries: [{ pathname: '/maps', search: '?map=arabia', state: { mapsListHold: 'map:arabia' } }] }, createElement(Maps),
    ));
    expect(legacyHold).toContain('map-guide is-detail');
  });
});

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
      expect(`${m.zones.center.relicPlacementNote} ${m.zones.center.neutralMinesNote}`).not.toMatch(/3 场|3 局|待多种子校准/);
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
    expect([makePair(62, 50), makePair(48, 56), makePair(55.01, 55.0)]).toMatchObject([
      { tone: 'good', badgeText: '己内近 12.0 格' }, { tone: 'warn', badgeText: '敌边近 8.0 格' }, { tone: 'neutral', badgeText: '两路持平' },
    ]);

    const ar1 = getMapPhysicalModel('arabia', '1v1')!;
    for (const tier of MAP_TIERS) {
      const l1 = computeOpenTopologyLayout({ model: ar1, seed: tier });
      expect([detectLabelOverlaps(l1.labelBoxes), inBoundsAndClear(l1.labelBoxes)]).toEqual([[], true]);
    }
    let combos = 0;
    for (const size of TEAM_SIZES) {
      const m = getMapPhysicalModel('arabia', size)!;
      const fam = resolveRouteFamilyForModel(m);
      expect(fam).toBe('open_tc');
      for (const role of m.teamLayout.availableRoles) for (const routeId of allowedPrimaryRoutesFor(size, role, fam, m)) for (const seed of MAP_TIERS) {
        combos += 1;
        const layout = computeOpenTeamTopologyLayout({ model: m, role, activeRouteId: routeId, seed });
        const lines = (layout.primaryLine ? 1 : 0) + layout.referenceLines.length;
        expect([layout.scaleBarTiles, layout.slots.length, lines >= 1 && lines <= 3, detectLabelOverlaps(layout.labelBoxes), inBoundsAndClear(layout.labelBoxes)]).toEqual([
          20, PLAYERS_PER_MATCH[size], true, [], true,
        ]);
      }
    }
    expect(combos).toBeGreaterThanOrEqual(60);
  });

  it('竞技场 4v4 双内家 UI、溯源行零单局拼串与阿拉伯开放板块桌面/手机折叠及零石墙串味', () => {
    expect([
      allowedPrimaryRoutesFor('4v4', 'pocket').length, allowedPrimaryRoutesFor('3v3', 'pocket').length,
      normalizePrimaryRouteId('4v4', 'pocket', 'pocket_to_ally_pocket_gate'), getSpatialRoleCaveat('4v4', 'pocket'), Boolean(getSpatialRoleCaveat('3v3', 'pocket')),
    ]).toEqual([7, 6, 'pocket_to_ally_pocket_wall', null, true]);
    expect(buildSpatialRouteCards(getMapPhysicalModel('arena', '4v4')!, 'pocket').some((c) => c.primaryRouteId === 'pocket_to_ally_pocket_wall' && c.secondaryRouteId === 'pocket_to_ally_pocket_gate')).toBe(true);
    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arena', size)!;
      const cal = resolveMapCalibrationSummary(m);
      const rows = buildProvenanceBasisRows(m, m.teamLayout.defaultRole, cal);
      expect([buildProvenanceSummaryCards(m, cal).length, rows.length >= 8]).toEqual([4, true]);
      for (const r of rows) expect(r.note).not.toMatch(/\b\d{9}\b/);
    }

    const ar4 = getMapPhysicalModel('arabia', '4v4')!;
    const cal4 = resolveMapCalibrationSummary(ar4);
    const deskHtml = renderToStaticMarkup(createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal4 }));
    expect([deskHtml.includes('data-testid="map-arabia-openness-details-inline"'), deskHtml.includes('背向地图中心轴复核（朝地图外缘为背）'), /高差[^<]*格/.test(deskHtml), deskHtml.includes('map-arabia-detail-card ds-subcard'), deskHtml.includes('map-stat-kv-box ds-surface'), (deskHtml.match(/map-arabia-detail-card ds-card/g) ?? []).length]).toEqual([true, true, false, false, false, 4]);
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
    try {
      const mobHtml = renderToStaticMarkup(createElement(MapArabiaOpennessSlot, { model: ar4, role: 'pocket', seed: 'typical', calibration: cal4 }));
      expect([mobHtml.includes('data-testid="map-arabia-openness-details"'), mobHtml.includes('ds-card ds-disclosure'), mobHtml.includes('ds-disclosure-title'), mobHtml.includes('ds-disclosure-chevron'), mobHtml.includes('<span class="nw">TC/中场高差</span>'), mobHtml.includes('<span class="nw">1/2 近林缘</span>')]).toEqual([true, true, true, true, true, true]);
    } finally {
      if (prevWin === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWin;
    }

    for (const size of MAP_SIZES) {
      const m = getMapPhysicalModel('arabia', size)!;
      const zHtml = renderToStaticMarkup(createElement(MapZoneLedger, { model: m, zoneSummary: summarizeZoneResources(m) }));
      const pHtml = renderToStaticMarkup(createElement(MapProvenanceDetails, { id: 'p', model: m, role: m.teamLayout.defaultRole, calibration: resolveMapCalibrationSummary(m), open: true }));
      expect([zHtml.includes('map-open-deer-chicken-note'), zHtml.includes('map-open-axis-details'), pHtml.includes('零预置围墙'), /墙半径|城门|石墙/.test(pHtml)]).toEqual([true, false, true, false]);
    }
  });
});

describe('四张建模地图唯一开局条件与资源账本去重', () => {
  it('四图 16 档仅保留一份每家基础清单，账本保留物理边界且不含沙盘指路或旧复述节点', () => {
    const cases: readonly {
      readonly mapId: 'arabia' | 'arena' | 'black-forest' | 'nomad'; readonly resourceTitle: string; readonly villagerLabel: string; readonly physicalBoundary: string | null;
      readonly tc: string; readonly villagers: string; readonly scout: string; readonly wall: string; readonly qualifier: string | null; readonly scopeSuffix: string;
    }[] = [
      { mapId: 'arabia', resourceTitle: '三分区开放资源账本', villagerLabel: '村民', physicalBoundary: '开放地形的距离、高地与开阔度仅描述地图条件，不作策略推演。', tc: '1 座', villagers: '3 名', scout: '1 名', wall: '无预置墙门', qualifier: '开放地形', scopeSuffix: '支持完整开局方案，可结合文明看差异。' },
      { mapId: 'arena', resourceTitle: '三分区资源账本', villagerLabel: '村民', physicalBoundary: null, tc: '1 座', villagers: '3 名', scout: '1 名', wall: '预建石墙与城门', qualifier: '城门朝向中场', scopeSuffix: '支持完整开局方案，可结合文明看差异。' },
      { mapId: 'black-forest', resourceTitle: '黑森林三分区资源账本', villagerLabel: '村民', physicalBoundary: '林道、隘口与绕行距离仅描述地形，不含行军耗时，不作策略推演。', tc: '1 座', villagers: '3 名', scout: '1 名', wall: '无预建墙门', qualifier: '树海分隔，林间隘口需自行封堵', scopeSuffix: '仅用 1 局样本的林道中位值试算，无近远档。' },
      { mapId: 'nomad', resourceTitle: '全岛海陆离散资源账本', villagerLabel: '散民', physicalBoundary: '仅统计标准游牧环海陆岛的地形与资源，不含陆地游牧或水上游牧，不作策略推演。', tc: '0 座', villagers: '3 名', scout: '0 名', wall: '无预置墙门', qualifier: '随机分散', scopeSuffix: '从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。' },
    ];
    const relicCounts: Readonly<Record<MapMatchSize, number>> = { '1v1': 5, '2v2': 7, '3v3': 8, '4v4': 9 };
    for (const c of cases) {
      for (const size of MAP_SIZES) {
        const html = renderPhysicalWorkbenchForOpening(c.mapId, size);
        const text = htmlText(html);
        const zoneText = extractSectionText(html, c.mapId === 'nomad' ? 'map-nomad-zone-ledger' : 'map-zone-ledger');
        const openingText = extractSectionText(html, 'map-opening-section');
        expect(zoneText, `${c.mapId} ${size} 资源账本标题`).toContain(c.resourceTitle);
        expect(zoneText).not.toContain('开局规则');
        expect(zoneText).not.toMatch(/用沙盘继续研究|带入 1v1|改用 1v1|算至首名新训村民|开局实体/);
        if (c.physicalBoundary) expect(text, `${c.mapId} ${size} 账本下方物理边界`).toContain(c.physicalBoundary);
        else expect(text, `${c.mapId} ${size} 不添加物理说明栏`).not.toContain('不作策略推演');
        expect(countText(text, c.physicalBoundary ?? '不作策略推演'), `${c.mapId} ${size} 物理边界唯一`).toBe(c.physicalBoundary ? 1 : 0);
        expect((html.match(/data-testid="map-opening-section"/g) ?? []).length).toBe(1);
        expect(html).not.toMatch(/map-zone-summary-bar|map-nomad-zero-tc-declaration|不含单文明开局特例|文明差异见沙盘/);
        expect(openingText, `${c.mapId} ${size} 开局标题说明`).toMatch(/开局条件\s*每家基础开局 · 按地图脚本，未计文明特例。/);
        for (const needle of [c.tc, c.villagers, c.scout, c.wall]) expect(countText(openingText, needle), `${c.mapId} ${size} ${needle}`).toBe(1);
        expect(openingText).toContain(c.villagerLabel);
        if (c.qualifier) expect(openingText).toContain(c.qualifier);
        const prefix = size === '1v1' ? '1v1 沙盘' : `${size} 仅查资料，试算需改用 1v1，`;
        expect(openingText).toContain(`${prefix}${c.scopeSuffix}`);
        const order = [html.indexOf('data-testid="map-resource-core-summary"'), html.indexOf('data-testid="map-opening-section"'), html.indexOf('id="sec-provenance"')];
        expect(order.every((x) => x >= 0) && order[0]! < order[1]! && order[1]! < order[2]!, `${c.mapId} ${size} 摘要-开局-溯源顺序`).toBe(true);
        if (c.mapId === 'nomad') {
          expect(text).toContain('分母是有效落城观测数。全岛人均资源不能当作自家存量。');
          expect(text).not.toContain('主金名义储量');
        } else {
          expect(text).toContain('脚本请求不保证实际生成，储量按固定数据折算。');
          expect(text).toContain('5,600 金');
          expect(text).toContain('1,750 石');
          const model = getMapPhysicalModel(c.mapId, size)!;
          expect(text).toContain(`${model.zones.center.relicCount} 件`);
          if (c.mapId === 'arabia') expect(model.zones.center.relicCount).toBe(relicCounts[size]);
        }
      }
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
        const wb = cp.widthBucketRatios;
        expect([cp.sampleMatchCount >= 30 && cp.isMultiSeedCalibrated && cp.thinForestWallTiles.p50 > 0 && cp.mainChokeWidthTiles.p50 > 0, wb.narrowLe6.count + wb.medium7To12.count + wb.wideGt12.count, cp.revealMapBreakdown!.normalMatchCount + cp.revealMapBreakdown!.exploredMatchCount], size).toEqual([
          true, wb.narrowLe6.total, cp.sampleMatchCount,
        ]);
      }
    }

    const [mA, mB, mC] = (['stateA', 'stateB', 'stateC'] as const).map(makeBf1v1Fixture) as [MapPhysicalModel, MapPhysicalModel, MapPhysicalModel];
    for (const fx of [mA, mB, mC]) {
      expect(() => parseMapModelsData({ meta: structuredClone(MAP_MODELS_DATA.meta), maps: [...structuredClone(MAP_MODELS_DATA.maps.filter((x) => !(x.mapId === 'black-forest' && x.matchSize === '1v1'))), fx] })).not.toThrow();
    }
    const [calA, calB, calC] = [mA, mB, mC].map(resolveMapCalibrationSummary) as [ReturnType<typeof resolveMapCalibrationSummary>, ReturnType<typeof resolveMapCalibrationSummary>, ReturnType<typeof resolveMapCalibrationSummary>];
    const qs = { min: 0, p10: 1, p50: 2, p90: 2, max: 4 };
    expect([calA.state, calB.state, calC.state, calC.scriptFile, resolveQuantileBand(qs, 'min', 'calibrated'), resolveQuantileBand(qs, 'min', 'small_sample'), resolveQuantileBand(qs, 'max', 'small_sample'), getQuantileTierLabels('small_sample').spanPrefix]).toEqual([
      'calibrated', 'small_sample', 'rms_only', 'Black_Forest.rms', { value: 1, lo: 1, hi: 2 }, { value: 0, lo: 0, hi: 4 }, { value: 4, lo: 0, hi: 4 }, '最小–最大',
    ]);
    expect(buildProvenanceSummaryCards(mB, calB).map((c) => `${c.atoms.join(' ')} ${c.note}`).join(' ')).toContain('常规 5');
    for (const [fx, cal] of [[mA, calA], [mB, calB], [mC, calC]] as const) {
      expect(buildProvenanceBasisRows(fx, fx.teamLayout.defaultRole, cal).map((r) => `${r.label}:${r.basis}:${r.note}`).join('\n')).not.toMatch(/预置石墙|己方城门|隔墙净距/);
    }

    const renderBodyHtml = (model: MapPhysicalModel) => renderToStaticMarkup(createElement(MapForestChokeWorkbenchBody, {
      model, state: { size: model.matchSize, role: model.teamLayout.defaultRole, route: null, seed: 'typical', herd: 'sheep' },
      actions: { patchState: () => undefined, switchSize: () => undefined, switchRole: () => undefined, selectRoute: () => undefined },
      calibration: resolveMapCalibrationSummary(model), zoneSummary: summarizeZoneResources(model, { herd: 'sheep' }),
    }));
    const renderNote = (model: MapPhysicalModel) => htmlText(renderBodyHtml(model).match(/<div[^>]*data-testid="map-wb-forest-scope-note"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '');
    expect(renderNote(mA)).toBe('林道、隘口与绕行距离仅描述地形，不含行军耗时，不作策略推演。');
    expect(renderNote(getMapPhysicalModel('black-forest', '4v4')!)).toBe('林道、隘口与绕行距离仅描述地形，不含行军耗时，不作策略推演。');
    for (const model of [mA, getMapPhysicalModel('black-forest', '4v4')!]) expect(renderNote(model)).not.toMatch(/带入|改用|用沙盘继续研究/);
    expect(renderNote(mC)).toBe('黑森林 1v1 缺少同版实测录像，仅展示地图脚本约束，暂不提供沙盘试算入口。');
    const renderEntry = (size: MapMatchSize) => htmlText(renderInRouter(createElement(MapSandboxCard, {
      mapId: 'black-forest', mapName: '黑森林', size, seed: 'typical', herd: 'sheep', calibrationState: resolveMapCalibrationSummary(getMapPhysicalModel('black-forest', size)!).state,
    })));
    expect(renderEntry('1v1')).toContain('带入 1v1 单局试算');
    expect(renderEntry('4v4')).toContain('改用 1v1 单局试算');

    const bySize: Record<MapMatchSize, MapPhysicalModel> = { '1v1': mA, '2v2': getMapPhysicalModel('black-forest', '2v2')!, '3v3': getMapPhysicalModel('black-forest', '3v3')!, '4v4': getMapPhysicalModel('black-forest', '4v4')! };
    let totalCards = 0;
    for (const [size, role] of [['1v1', 'solo'], ['2v2', 'flank'], ['3v3', 'flank'], ['3v3', 'pocket'], ['4v4', 'flank'], ['4v4', 'pocket']] as readonly [MapMatchSize, MapPlayerRole][]) {
      const m = bySize[size];
      const cal = resolveMapCalibrationSummary(m);
      for (const card of buildForestChokeRouteCards(m, role)) {
        totalCards += 1;
        for (const seed of MAP_TIERS) {
          const l = computeForestChokeTopologyLayout({ model: m, role, activeRouteId: card.primaryRouteId, seed, calibrationState: cal.state });
          expect([detectLabelOverlaps(l.labelBoxes), l.slots.every((s) => Number.isFinite(s.tc.x) && s.tc.x >= 0 && s.tc.x <= 420 && Number.isFinite(s.tc.y) && s.tc.y >= 0 && s.tc.y <= 420)], `${size}:${role}:${card.primaryRouteId}:${seed}`).toEqual([[], true]);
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
      mapHasWater('black-forest'), supportsMapHerdChoice('black-forest'), MODELED_BUILD_MAPS.map((m) => m.mapId),
    ]).toEqual([false, null, false, true, 'black-forest', '黑森林 1v1 · 单局样本', true, true, ['arena', 'arabia']]);
    expect(resolveSandboxMapCapability('black-forest', '1v1')).toMatchObject({ kind: 'single_match_trial', trialKind: 'bf_1v1', canSolveDirectly: true, supportsTierChoice: false, supportsHerdChoice: true, supportsFullStrategy: false });
    expect(resolveBuildMapEnv('black-forest', 'max')).toMatchObject({ kind: 'unmodeled_known', mapId: null });
    const rulesFor = rulesForCustomBuild(CORE_CATALOG);
    const decAb = decodeCustomBuildQuery(new URLSearchParams('mode=ab&map=black-forest&b_map=black-forest&b_tier=max'), rulesFor);
    expect([decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=black-forest&tier=max'), rulesFor).mapRequestError?.kind, decAb.draft.mapId, decAb.unknown.some(([k]) => k === 'b_map' || k === 'b_tier')]).toEqual([
      'team_size_reference_only', null, false,
    ]);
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
  });
});

describe('游牧工作台：0-TC 物理不变量、12 组环海拓扑 0 叠字与试算总闸门控', () => {
  it('四档 0-TC/散民物理模型、12 组拓扑等比 0 重叠、溯源口径与总闸开关 SSR 一致', () => {
    const expectedGrid: Record<MapMatchSize, number> = { '1v1': 126, '2v2': 176, '3v3': 210, '4v4': 231 };
    const expectedRelics: Record<MapMatchSize, number> = { '1v1': 5, '2v2': 7, '3v3': 8, '4v4': 9 };
    const arrow = String.fromCharCode(0x2192);
    for (const sz of MAP_SIZES) {
      const m = getMapPhysicalModel('nomad', sz)!;
      expect([
        m.teamLayout.spawnLayoutKind, m.topology.enclosedKind, m.startingAssets.townCenterCount, m.startingAssets.scoutCount,
        hasMapHerdChoice(m), m.zones.center.relicCount, m.nomadProfile!.actualGridDimensionTiles,
        getSpatialRoute(m, 'solo_to_nearest_enemy_tc_drop', 'solo')?.metric.status,
        Boolean(getSpatialRoute(m, 'solo_to_nearest_ally_tc_drop', 'solo')),
      ], sz).toEqual(['scattered_nomad', 'water_separated', 0, 0, false, expectedRelics[sz], expectedGrid[sz], 'known', sz !== '1v1']);
      expect(resolveMapWorkbenchCapabilities(m, MAP_SIZES)).toMatchObject({ viewMode: 'nomad', isScatteredNomad: true, supportsSandbox: true, supportsRoleChoice: false });
      expect(resolveMapStartingAssets(m, 'Generic', CORE_CATALOG)).toMatchObject({ townCenterCount: 0, scoutCount: 0, startingScoutUnitId: null });
      for (const tier of MAP_TIERS) {
        const l = buildNomadTopologyLayout(m, tier)!;
        expect([detectLabelOverlaps(l.labelBoxes), Boolean(l.allyTc), l.labelBoxes.every((b) => !b.text.includes(arrow) && b.x >= 0 && b.y >= 0 && b.x + b.width <= TOPO_VIEWBOX_SIZE && b.y + b.height <= TOPO_VIEWBOX_SIZE)], `${sz}:${tier}`).toEqual([[], sz !== '1v1', true]);
        expect(l.close18RadiusPx / l.scaleBar20Px).toBeCloseTo(18 / 20, 6);
        expect(l.close25RadiusPx / l.scaleBar20Px).toBeCloseTo(25 / 20, 6);
      }
    }
    const m4 = getMapPhysicalModel('nomad', '4v4')!;
    const basisRows = buildNomadProvenanceBasisRows(m4, resolveMapCalibrationSummary(m4));
    expect([
      formatMapDurationMmSs(0), formatMapDurationMmSs(88), formatMapDurationMmSs(156.09),
      basisRows.find((r) => r.id === 'nomad-coast-df')?.basis, basisRows.find((r) => r.id === 'nomad-tc-drop-sec')?.basis,
      basisRows.find((r) => r.id === 'nomad-elevation')?.basis, getDistanceBasisMeta('replay_action_stream').label, getDistanceBasisMeta('terrain_measured').label,
    ]).toEqual(['00:00', '01:28', '02:36', 'walkable_path_bfs', 'replay_action_stream', 'terrain_measured', '动作流实测', '地形实测']);

    const renderNomad = (size: MapMatchSize) => {
      const model = getMapPhysicalModel('nomad', size)!;
      const calibration = resolveMapCalibrationSummary(model);
      return renderInRouter(createElement('div', null,
        createElement(MapSandboxCard, { mapId: 'nomad', mapName: '标准游牧', size, calibrationState: calibration.state }),
        createElement(MapNomadWorkbenchBody, { model, seed: 'typical', calibration }),
        createElement(MapBaseOpeningGrid, { model, role: 'solo', route: null, seed: 'typical', calibrationState: calibration.state }),
        createElement(MapProvenanceDetails, { model, role: 'solo', calibration, open: true }),
      ));
    };
    const openHtml4 = renderNomad('4v4');
    const openText4 = extractSectionText(openHtml4, 'map-opening-section');
    expect([openText4.includes('0 座'), openText4.includes('3 名'), openText4.includes('0 名'), openText4.includes('随机分散'), openText4.includes('无预置墙门'), openHtml4.includes('动作流实测'), openHtml4.includes('外环海域可建船坞捕鱼')]).toEqual([true, true, true, true, true, true, true]);
    expect([openHtml4.includes('map-nomad-zero-tc-declaration'), /石墙内缘|墙半径|2v2 双边家|推荐文明/.test(openHtml4)]).toEqual([false, false]);
    expect(openHtml4).toContain('仅统计标准游牧环海陆岛的地形与资源，不含陆地游牧或水上游牧，不作策略推演。');

    setNomadTrialPublicEnabledForTest(true);
    try {
      const opening1 = extractSectionText(renderNomad('1v1'), 'map-opening-section');
      const opening4 = extractSectionText(renderNomad('4v4'), 'map-opening-section');
      expect(opening1).toContain('1v1 沙盘从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。');
      expect(opening4).toContain('4v4 仅查资料，试算需改用 1v1，从散民汇合、建城算到首名新训村民，外环可捕鱼，但试算不含后续经济、船坞或渔船。');
      const entry1 = renderInRouter(createElement(MapSandboxCard, { mapId: 'nomad', mapName: '标准游牧', size: '1v1', calibrationState: 'calibrated' }));
      const entry4 = renderInRouter(createElement(MapSandboxCard, { mapId: 'nomad', mapName: '标准游牧', size: '4v4', calibrationState: 'calibrated' }));
      expect(htmlText(entry1.match(/<a[^>]*data-testid="map-sandbox-link"[\s\S]*?<\/a>/)?.[0] ?? '')).toContain('算至首名新训村民');
      expect(htmlText(entry4.match(/<a[^>]*data-testid="map-sandbox-link"[\s\S]*?<\/a>/)?.[0] ?? '')).toContain('改用 1v1 算至首民');
    } finally { setNomadTrialPublicEnabledForTest(null); }
    setNomadTrialPublicEnabledForTest(false);
    try {
      const closed1 = renderNomad('1v1');
      const closedOpening = extractSectionText(closed1, 'map-opening-section');
      expect([closedOpening.includes('无初始城镇中心，暂不提供首民试算。'), closedOpening.includes('从散民汇合、建城算到首名新训村民'), closed1.includes('data-testid="map-sandbox-link"')]).toEqual([true, false, false]);
    } finally { setNomadTrialPublicEnabledForTest(null); }
    expect([formatMapEnvLabel('nomad'), isSandboxSupportedMapId('nomad'), getSandboxMapPhysicalModel('nomad')]).toEqual(['标准游牧 1v1 · 中档', false, null]);
    expect(resolveSandboxMapCapability('nomad', '1v1', { nomadPublicEnabled: false })).toMatchObject({ kind: 'nomad_first_vil_trial', canSolveDirectly: false, gatedByReleaseHold: true });
  });
});

describe('MapRatioBar 分布阶梯、保底分配与无数据兜底', () => {
  it('阶位映射、零值过滤、极短段保底重分配与单段量表', () => {
    expect([distributionStepFor(0, 1), distributionStepFor(0, 2), distributionStepFor(1, 2)]).toEqual([1, 1, 3]);
    expect([distributionStepFor(0, 3), distributionStepFor(1, 3), distributionStepFor(2, 3)]).toEqual([1, 2, 3]);

    // 阿拉伯 1v1 主金高差：2.4% 短段保底 8px，其余按权重归一且总宽加缝隙精确等于容器宽 W
    const arabiaW = allocateMultiSegmentWidths([0.024, 0.635, 0.341], 300)!;
    expect(arabiaW[0]).toBe(8);
    expect(arabiaW[1]! + arabiaW[2]! + arabiaW[0]! + 4).toBeCloseTo(300, 6);
    expect(arabiaW.every((w) => w >= 8)).toBe(true);

    // 多个短段迭代扣除
    const multiShort = allocateMultiSegmentWidths([0.01, 0.015, 0.975], 200)!;
    expect([multiShort[0], multiShort[1]]).toEqual([8, 8]);
    expect(multiShort[0]! + multiShort[1]! + multiShort[2]! + 4).toBeCloseTo(200, 6);

    // 单正段无缝占满；极窄 D < 8k 返回 null（只展示图例）
    expect(allocateMultiSegmentWidths([1], 240)).toEqual([240]);
    expect(allocateMultiSegmentWidths([0.3, 0.3, 0.4], 27)).toBeNull();
    expect(allocateMultiSegmentWidths([0.3, 0.3, 0.4], 28)!.reduce((a, b) => a + b, 0) + 4).toBeCloseTo(28, 6);

    // 单段量表：0 留空槽、1 填满、极小正值保底 8px
    expect([
      allocateSingleSegmentWidth(0, 200),
      allocateSingleSegmentWidth(1, 200),
      allocateSingleSegmentWidth(0.005, 200),
      allocateSingleSegmentWidth(0.5, 200),
    ]).toEqual([0, 200, 8, 100]);
  });

  it('无效样本兜底、首中尾零值保阶位及黑森林自然连通双类图例 SSR', () => {
    expect(isValidRatioItems([])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 0.5, count: 1 }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 0.5, count: 1, total: 0 }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 0.5, count: 3, total: 2 }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: Number.NaN }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 1.2 }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 0 }, { key: 'b', label: 'B', ratio: 0 }])).toBe(false);
    expect(isValidRatioItems([{ key: 'a', label: 'A', ratio: 0 }])).toBe(true);

    const invalidHtml = renderToStaticMarkup(createElement(MapRatioBar, { ariaLabel: '无效', items: [] }));
    expect(invalidHtml).toContain('暂无可用样本。');
    expect(invalidHtml).not.toContain('role="img"');

    // 首/中/尾零项都不进条，但图例按原阶位保留 0.0% 与 0/N
    const midZero = renderToStaticMarkup(createElement(MapRatioBar, {
      ariaLabel: '中零',
      items: [
        { key: 'a', label: '首', ratio: 0.6, count: 6, total: 10 },
        { key: 'b', label: '中', ratio: 0, count: 0, total: 10 },
        { key: 'c', label: '尾', ratio: 0.4, count: 4, total: 10 },
      ],
    }));
    expect((midZero.match(/class="map-ratio-seg /g) ?? []).length).toBe(2);
    expect(midZero).toContain('is-dist-1');
    expect(midZero).toContain('is-dist-3');
    expect(midZero).toContain('data-dist-step="2"');
    expect(midZero).toContain('0/10');
    expect(midZero).toContain('0.0%');

    // 黑森林 4v4 边家自然连通率：双类图例含 连通 与 隔断 0/128
    const bf4 = getMapPhysicalModel('black-forest', '4v4')!;
    const bfHtml = renderToStaticMarkup(createElement(MapForestChokeWorkbenchBody, {
      model: bf4,
      state: { size: '4v4', role: 'flank', route: null, seed: 'typical', herd: 'sheep' },
      actions: { patchState: () => undefined, switchSize: () => undefined, switchRole: () => undefined, selectRoute: () => undefined },
      calibration: resolveMapCalibrationSummary(bf4),
      zoneSummary: summarizeZoneResources(bf4, { herd: 'sheep' }),
    }));
    expect(bfHtml).toContain('隔断');
    expect(bfHtml).toContain('0/128');
    expect(bfHtml).not.toMatch(/map-ratio-seg is-(?:bad|good|neutral|accent)|map-bf-ratio-legend-2|map-nomad-seg-coast/);
  });
});
