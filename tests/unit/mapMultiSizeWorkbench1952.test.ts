import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { calculateSpatialRouteTravelTime, createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import type { DistanceTier, MapMatchSize, MapPhysicalModel, MapPlayerRole } from '../../src/domain/mapModelTypes';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import type { Trees } from '../../src/domain/types';
import { MapMultiTopologySvg } from '../../src/features/maps/components/MapMultiTopologySvg';
import MapPhysicalWorkbench from '../../src/features/maps/components/MapPhysicalWorkbench';
import { MapRangeOverlayPanel } from '../../src/features/maps/components/MapRangeOverlayPanel';
import {
  MAP_ANALYSIS_CANONICAL_KEYS,
  parseMapAnalysisParams,
  RESERVED_DOWNSTREAM_KEYS,
  serializeMapAnalysisParams,
} from '../../src/features/maps/mapAnalysisParams';
import { computeMultiTopologyLayout, detectLabelOverlaps } from '../../src/features/maps/mapMultiTopologyLayout';
import {
  allowedPrimaryRoutesFor,
  buildSpatialRouteCards,
  defaultEnemyAxisRouteFor,
  defaultPrimaryRouteFor,
  extractModelReplayMatchId,
  getSpatialRoleCaveat,
  isEnemySpatialRoute,
  normalizePrimaryRouteId,
  resolveEnemyAxisMeta,
} from '../../src/features/maps/mapSpatialUi';
import { TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildMapWorkbenchViewModel } from '../../src/features/maps/mapWorkbenchViewModel';

let core: Core;
let trees: Trees;
let ctx: Required<MapAnalysisContext>;
let relicData: RelicIncomeData;
let arena1v1: MapPhysicalModel;
let arena2v2: MapPhysicalModel;
let arena3v3: MapPhysicalModel;
let arena4v4: MapPhysicalModel;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = createMapAnalysisContext(core, trees);
  expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
  relicData = RELIC_INCOME_RAW as RelicIncomeData;
  arena1v1 = getMapPhysicalModel('arena', '1v1')!;
  arena2v2 = getMapPhysicalModel('arena', '2v2')!;
  arena3v3 = getMapPhysicalModel('arena', '3v3')!;
  arena4v4 = getMapPhysicalModel('arena', '4v4')!;
  expect(arena1v1).toBeDefined();
  expect(arena2v2).toBeDefined();
  expect(arena3v3).toBeDefined();
  expect(arena4v4).toBeDefined();
});

describe('多规模地图工作台 15 键 Canonical URL 与容错清洗（Issue 1952）', () => {
  it('15 键与预留键严格互斥；1v1 全默认省略；4v4 内家 round-trip 且省略 1v1 时间账键', () => {
    expect(MAP_ANALYSIS_CANONICAL_KEYS).toHaveLength(15);
    const canonicalSet = new Set<string>(MAP_ANALYSIS_CANONICAL_KEYS);
    for (const key of RESERVED_DOWNSTREAM_KEYS) {
      expect(canonicalSet.has(key)).toBe(false);
    }

    const def = parseMapAnalysisParams(new URLSearchParams('map=arena'));
    expect(def.state.size).toBe('1v1');
    expect(def.state.role).toBe('solo');
    expect(def.state.route).toBeNull();
    expect(def.notices).toEqual([]);
    expect(serializeMapAnalysisParams('arena', def.state).toString()).toBe('map=arena');

    const teamRaw = new URLSearchParams(
      'map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall&seed=max&civ=Spanish&builders=12&relics=5&rmin=20&herd=cow',
    );
    const parsed = parseMapAnalysisParams(teamRaw);
    expect(parsed.notices).toEqual([]);
    expect(parsed.state).toMatchObject({
      size: '4v4',
      role: 'pocket',
      route: 'pocket_to_ally_opposite_flank_wall',
      seed: 'max',
      civ: 'Spanish',
      herd: 'cow',
    });

    const serialized = serializeMapAnalysisParams('arena', parsed.state);
    expect(serialized.get('size')).toBe('4v4');
    expect(serialized.get('role')).toBe('pocket');
    expect(serialized.get('route')).toBe('pocket_to_ally_opposite_flank_wall');
    expect(serialized.has('builders')).toBe(false);
    expect(serialized.has('relics')).toBe(false);
    expect(serialized.has('rmin')).toBe(false);
    expect(parseMapAnalysisParams(serialized).state).toMatchObject({
      size: '4v4',
      role: 'pocket',
      route: 'pocket_to_ally_opposite_flank_wall',
      seed: 'max',
      civ: 'Spanish',
      herd: 'cow',
    });

    // 默认角色与默认路段自动省略
    const default4v4Flank = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=flank&route=flank_to_direct_enemy_wall'));
    expect(serializeMapAnalysisParams('arena', default4v4Flank.state).toString()).toBe('map=arena&size=4v4');
    const default4v4Pocket = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket&route=pocket_to_ally_same_flank_wall'));
    expect(serializeMapAnalysisParams('arena', default4v4Pocket.state).toString()).toBe('map=arena&size=4v4&role=pocket');
  });

  it('配对副路段静默归一、跨规模角色冲突精确提示、旧书签 role=self 与空白输入不误报、单规模降级诚实提示', () => {
    // 副路段 gate / farthest 无报错规范映射至主路段
    const gateMapped = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_gate'));
    expect(gateMapped.state.route).toBe('pocket_to_ally_opposite_flank_wall');
    expect(gateMapped.notices).toEqual([]);

    const farRelicMapped = parseMapAnalysisParams(new URLSearchParams('map=arena&size=2v2&route=flank_to_relic_farthest'));
    expect(farRelicMapped.state.route).toBe('flank_to_relic_nearest');
    expect(farRelicMapped.notices).toEqual([]);

    // 跨规模角色冲突
    const conflict2v2 = parseMapAnalysisParams(new URLSearchParams('map=arena&size=2v2&role=pocket'));
    expect(conflict2v2.state.role).toBe('flank');
    expect(conflict2v2.notices).toEqual(['2v2 仅含双边家（无内家），已自动切回「边家」。']);
    expect(serializeMapAnalysisParams('arena', conflict2v2.state).has('role')).toBe(false);

    const conflict1v1 = parseMapAnalysisParams(new URLSearchParams('map=arena&role=pocket'));
    expect(conflict1v1.state.role).toBe('solo');
    expect(conflict1v1.notices).toEqual(['1v1 不区分边家／内家，已自动按 1v1 单人模式展示。']);

    const conflict3v3Solo = parseMapAnalysisParams(new URLSearchParams('map=arena&size=3v3&role=solo'));
    expect(conflict3v3Solo.state.role).toBe('flank');
    expect(conflict3v3Solo.notices).toEqual(['3v3 请按边家或内家视角查看，已自动切回「边家」。']);

    // 旧书签 role=self 与非法值静默清洗零提示
    const legacySelf = parseMapAnalysisParams(new URLSearchParams('map=arena&role=self'));
    expect(legacySelf.state.role).toBe('solo');
    expect(legacySelf.notices).toEqual([]);

    const badParams = parseMapAnalysisParams(new URLSearchParams('map=arena&size=240&role=nope&route=invalid_route'));
    expect(badParams.state).toMatchObject({ size: '1v1', role: 'solo', route: null });
    expect(badParams.notices).toEqual([]);

    for (const badSize of ['huge', '240', '5v5', 'nope']) {
      const p = parseMapAnalysisParams(new URLSearchParams(`map=arena&size=${badSize}`));
      expect(p.state.size).toBe('1v1');
      expect(p.notices).toEqual([]);
    }

    // 带空白合法角色不误报冲突提示（TRD 防坑 1）
    const paddedPocket = parseMapAnalysisParams(new URLSearchParams('map=arena&size=3v3&role=%20pocket%20'));
    expect(paddedPocket.state.role).toBe('pocket');
    expect(paddedPocket.notices).toEqual([]);

    // 单规模降级（面向后续仅 1v1 地图如阿拉伯）
    const singleSizeDowngrade = parseMapAnalysisParams(new URLSearchParams('map=arabia&size=4v4&role=pocket'), {
      availableSizes: ['1v1'],
      mapName: '阿拉伯半岛',
    });
    expect(singleSizeDowngrade.state.size).toBe('1v1');
    expect(singleSizeDowngrade.state.role).toBe('solo');
    expect(singleSizeDowngrade.state.route).toBeNull();
    expect(singleSizeDowngrade.notices).toEqual(['「阿拉伯半岛」暂仅含 1v1 物理模型，4v4 尚未建模，已自动切回 1v1。']);
  });
});

describe('多规模 UI 适配器：敌方参照轴、双终点卡片与角色口径（Issue 1952）', () => {
  it('敌方目标路段与队友/圣物路段严格区分，22 组双终点卡片与逐槽样本顺序一致', () => {
    expect(isEnemySpatialRoute('flank_to_direct_enemy_wall')).toBe(true);
    expect(isEnemySpatialRoute('flank_to_cross_enemy_wall')).toBe(true);
    expect(isEnemySpatialRoute('pocket_to_direct_enemy_pocket_wall')).toBe(true);
    expect(isEnemySpatialRoute('pocket_to_same_enemy_flank_wall')).toBe(true);
    expect(isEnemySpatialRoute('pocket_to_opposite_enemy_flank_wall')).toBe(true);
    expect(isEnemySpatialRoute('flank_to_ally_flank_wall')).toBe(false);
    expect(isEnemySpatialRoute('pocket_to_ally_same_flank_wall')).toBe(false);
    expect(isEnemySpatialRoute('pocket_to_relic_nearest')).toBe(false);

    expect(defaultPrimaryRouteFor('1v1', 'solo')).toBeNull();
    expect(defaultPrimaryRouteFor('2v2', 'flank')).toBe('flank_to_direct_enemy_wall');
    expect(defaultPrimaryRouteFor('4v4', 'pocket')).toBe('pocket_to_ally_same_flank_wall');
    expect(defaultEnemyAxisRouteFor('4v4', 'pocket')).toBe('pocket_to_direct_enemy_pocket_wall');

    expect(resolveEnemyAxisMeta('3v3', 'flank', 'flank_to_direct_enemy_wall')).toEqual({
      routeId: 'flank_to_direct_enemy_wall',
      fromLabelZh: '3v3 边家',
      targetAxisZh: '对位敌边轴',
    });
    expect(resolveEnemyAxisMeta('4v4', 'pocket', 'pocket_to_same_enemy_flank_wall')).toEqual({
      routeId: 'pocket_to_same_enemy_flank_wall',
      fromLabelZh: '4v4 内家',
      targetAxisZh: '同侧敌边轴',
    });
    expect(resolveEnemyAxisMeta('4v4', 'pocket', 'pocket_to_ally_same_flank_wall').routeId).toBe('pocket_to_direct_enemy_pocket_wall');

    expect(normalizePrimaryRouteId('4v4', 'flank', 'flank_to_ally_flank_wall')).toBe('flank_to_direct_enemy_wall');
    expect(normalizePrimaryRouteId('4v4', 'flank', 'pocket_to_ally_same_flank_wall')).toBe('flank_to_direct_enemy_wall');

    expect(buildSpatialRouteCards(arena2v2, 'flank')).toHaveLength(4);
    expect(buildSpatialRouteCards(arena3v3, 'flank')).toHaveLength(3);
    expect(buildSpatialRouteCards(arena3v3, 'pocket')).toHaveLength(6);
    expect(buildSpatialRouteCards(arena4v4, 'flank')).toHaveLength(3);
    expect(buildSpatialRouteCards(arena4v4, 'pocket')).toHaveLength(6);

    const cards4v4Pocket = buildSpatialRouteCards(arena4v4, 'pocket');
    const sameFlank = cards4v4Pocket.find((c) => c.primaryRouteId === 'pocket_to_ally_same_flank_wall')!;
    const p3p1 = sameFlank.samples.find((s) => s.fromSlot === 'P3' && s.toSlot === 'P1')!;
    expect(p3p1.primaryTiles).toBeCloseTo(23, 2);
    expect(p3p1.secondaryTiles).toBeCloseTo(23.77, 2);

    const oppFlank = cards4v4Pocket.find((c) => c.primaryRouteId === 'pocket_to_ally_opposite_flank_wall')!;
    const p3p7 = oppFlank.samples.find((s) => s.fromSlot === 'P3' && s.toSlot === 'P7')!;
    expect(p3p7.primaryTiles).toBeCloseTo(64.47, 2);
    expect(p3p7.secondaryTiles).toBeCloseTo(67.12, 2);

    const cards3v3Pocket = buildSpatialRouteCards(arena3v3, 'pocket');
    const same3v3 = cards3v3Pocket.find((c) => c.primaryRouteId === 'pocket_to_ally_same_flank_wall')!;
    expect(same3v3.samples[0]?.toSuffixZh).toBe('（较近）');
    expect(getSpatialRoleCaveat('3v3', 'pocket')).toContain('较近');
    expect(getSpatialRoleCaveat('4v4', 'pocket')).toContain('未单独采样');
    expect(getSpatialRoleCaveat('2v2', 'flank')).toBeNull();

    expect(extractModelReplayMatchId(arena2v2)).toBe('525821470');
    expect(extractModelReplayMatchId(arena3v3)).toBe('525819020');
    expect(extractModelReplayMatchId(arena4v4)).toBe('525820884');
  });
});

describe('多人数 2D 环列拓扑几何、零重叠 66 态全矩阵与 SSR 渲染（Issue 1952）', () => {
  it('全部 22 组 (size × role × primaryRoute) × 3 档 66 态满足几何不变量、零碰撞与边界约束', () => {
    const configs: readonly { model: MapPhysicalModel; role: MapPlayerRole; expectedSlots: number }[] = [
      { model: arena2v2, role: 'flank', expectedSlots: 4 },
      { model: arena3v3, role: 'flank', expectedSlots: 6 },
      { model: arena3v3, role: 'pocket', expectedSlots: 6 },
      { model: arena4v4, role: 'flank', expectedSlots: 8 },
      { model: arena4v4, role: 'pocket', expectedSlots: 8 },
    ];
    const tiers: readonly DistanceTier[] = ['min', 'typical', 'max'];
    const scaleObstacle = { x: 230, y: 392, width: 184, height: 24 };
    let checkedCombos = 0;

    for (const cfg of configs) {
      const routes = allowedPrimaryRoutesFor(cfg.model.matchSize, cfg.role);
      for (const routeId of routes) {
        for (const seed of tiers) {
          checkedCombos += 1;
          const layout = computeMultiTopologyLayout({ model: cfg.model, role: cfg.role, activeRouteId: routeId, seed });
          expect(layout.slots).toHaveLength(cfg.expectedSlots);
          expect(layout.relics).toHaveLength(cfg.model.zones.center.relicCount);

          // 下己上敌不变量
          for (const slot of layout.slots) {
            if (slot.team === 'self') expect(slot.tc.y).toBeGreaterThan(210);
            else expect(slot.tc.y).toBeLessThan(210);
          }

          // 2v2 防错：slot 2 为斜对敌边，slot 3 为对位敌边
          if (cfg.model.matchSize === '2v2') {
            expect(layout.slots[0]!.shortLabel).toBe('我·边');
            expect(layout.slots[1]!.shortLabel).toBe('友·边');
            expect(layout.slots[2]!.shortLabel).toBe('敌·斜');
            expect(layout.slots[3]!.shortLabel).toBe('敌·边');
          }

          // 4v4 内家短标核验
          if (cfg.model.matchSize === '4v4' && cfg.role === 'pocket') {
            expect(layout.slots.map((s) => s.shortLabel)).toEqual(['友·同', '我·内', '友·内', '友·异', '敌·异', '敌·另', '敌·内', '敌·同']);
          }

          // 相邻基地石墙弧绝不交叠
          for (let i = 0; i < layout.slots.length; i += 1) {
            const a = layout.slots[i]!;
            const b = layout.slots[(i + 1) % layout.slots.length]!;
            const chord = Math.hypot(a.tc.x - b.tc.x, a.tc.y - b.tc.y);
            expect(chord).toBeGreaterThan(layout.scaleBarPx * 2);
          }

          // 标牌零重叠、零压标尺、零越界
          const tag = `${cfg.model.matchSize}-${cfg.role}-${routeId}-${seed}`;
          expect(detectLabelOverlaps(layout.labelBoxes), tag).toEqual([]);
          for (const box of layout.labelBoxes) {
            expect(box.x, `${tag}:${box.id}`).toBeGreaterThanOrEqual(0);
            expect(box.y, `${tag}:${box.id}`).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, `${tag}:${box.id}`).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
            expect(box.y + box.height, `${tag}:${box.id}`).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
            const hitsScale = !(
              box.x + box.width <= scaleObstacle.x ||
              scaleObstacle.x + scaleObstacle.width <= box.x ||
              box.y + box.height <= scaleObstacle.y ||
              scaleObstacle.y + scaleObstacle.height <= box.y
            );
            expect(hitsScale, `${tag}:${box.id} must not overlap scale bar`).toBe(false);
          }
        }
      }
    }
    expect(checkedCombos).toBe(66);
  });

  it('MapMultiTopologySvg SSR 使用 role="group" 且标题不含「地图预览」', () => {
    const cards = buildSpatialRouteCards(arena4v4, 'pocket');
    const activeCard = cards.find((c) => c.primaryRouteId === 'pocket_to_ally_opposite_flank_wall')!;
    const layout = computeMultiTopologyLayout({
      model: arena4v4,
      role: 'pocket',
      activeRouteId: activeCard.primaryRouteId,
      seed: 'typical',
    });
    const html = renderToStaticMarkup(
      createElement(MapMultiTopologySvg, {
        model: arena4v4,
        role: 'pocket',
        seed: 'typical',
        layout,
        activeCard,
        spatialRouteTravel: null,
        scoutName: '斥候骑兵',
        onSelectRoute: () => undefined,
      }),
    );
    expect(html).toContain('role="group"');
    expect(html).not.toContain('role="img"');
    expect(html).toContain('竞技场 4v4 比例 2D 拓扑图');
    expect(html).not.toContain('地图预览');
    expect(html).toContain('data-topo-mode="multi"');
  });
});

describe('多规模 ViewModel、SSR 架构边界、背金防御与开放图扩展能力（Issue 1952 / Issue 1958）', () => {
  it('4v4 内家 ViewModel 精确对账 calculateSpatialRouteTravelTime、内家防守圣物与跳过 1v1 圣物时间账', () => {
    const state = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall&pos=defense')).state;
    const derived = buildMapWorkbenchViewModel({ model: arena4v4, state, analysisCtx: ctx, relicData });

    const directTravel = calculateSpatialRouteTravelTime(ctx, arena4v4, {
      routeId: 'pocket_to_ally_opposite_flank_wall',
      role: 'pocket',
      unitId: derived.startingAssetsSelf.startingScoutUnitId!,
      civ: state.civ,
      age: state.age,
      mode: 'one_way',
    });
    expect(derived.spatialRouteTravel).toEqual(directTravel);
    expect(derived.spatialRouteTravel?.status).toBe('known');
    expect(derived.spatialRouteTravel?.travel?.outbound.effectiveSpeed).toBeCloseTo(1.55, 2);

    // P2-4：团战跳过 1v1 calculateRelicControlLedger
    expect(derived.relicControl).toBeNull();
    expect(derived.relicEscortNearest).toBeNull();
    expect(derived.relicEscortFarthest).toBeNull();

    // P2-4：内家防守位最近圣物同源读取 pocket_to_relic_nearest（8.06 / 15.73 / 19.31）+ 1 格墙厚
    const relicRow = derived.rangeTargets.find((r) => r.id === 'nearestRelic')!;
    expect(relicRow.result.effectiveShotDistance?.min).toBeCloseTo(9.06, 2);
    expect(relicRow.result.effectiveShotDistance?.typical).toBeCloseTo(16.73, 2);
  });

  it('SSR 渲染 MapPhysicalWorkbench：4v4 零时间账/零战术卡/零开局沙盘链接；1v1 与 2v2 零站位选择器；3v3/4v4 渲染站位选择器', () => {
    const renderMode = (model: MapPhysicalModel, qs: string) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: [`/maps?${qs}`] },
          createElement(MapPhysicalWorkbench, {
            mapId: 'arena',
            model,
            availableSizes: getMapAvailableMatchSizes('arena'),
            params: new URLSearchParams(qs),
            onUpdateParams: () => undefined,
            renderAfterLedgers: () => createElement('section', { 'data-testid': 'map-arena-tactics' }, 'tactics'),
          }),
        ),
      );

    const html1v1 = renderMode(arena1v1, 'map=arena');
    expect(html1v1).not.toContain('aria-label="己方站位"');
    expect(html1v1).toContain('data-testid="map-time-ledgers"');
    expect(html1v1).toContain('data-testid="map-arena-tactics"');

    const html2v2 = renderMode(arena2v2, 'map=arena&size=2v2');
    expect(html2v2).not.toContain('aria-label="己方站位"');
    expect(html2v2).toContain('双边家 · 每队 2 边家，无内家');
    expect(html2v2).not.toContain('data-testid="map-time-ledgers"');
    expect(html2v2).not.toContain('data-testid="map-arena-tactics"');

    const html4v4 = renderMode(arena4v4, 'map=arena&size=4v4&role=pocket');
    expect(html4v4).not.toContain('<article');
    expect(html4v4).toContain('aria-label="己方站位"');
    expect(html4v4).not.toContain('data-testid="map-time-ledgers"');
    expect(html4v4).not.toContain('data-testid="map-arena-tactics"');
    expect(html4v4).not.toContain('#/builds');
    expect(html4v4).not.toContain('#/sandbox');
    expect(html4v4).toContain('data-testid="map-wb-team-scope-note"');
  });

  it('P2-5：MapRangeOverlayPanel 在 backGoldReference 缺失时不泄露 1v1 数值（覆盖 back 与 unknown 双态）', () => {
    const modelNoBackRef: MapPhysicalModel = { ...arena3v3, backGoldReference: undefined };
    const noopActions = {
      patchState: () => undefined,
      switchSize: () => undefined,
      switchRole: () => undefined,
      selectRoute: () => undefined,
      switchAge: () => undefined,
      switchOverlay: () => undefined,
      retryRelic: () => undefined,
    };

    for (const goldpos of ['back', 'unknown'] as const) {
      const state = parseMapAnalysisParams(new URLSearchParams(`map=arena&size=3v3&goldpos=${goldpos}`)).state;
      const derived = buildMapWorkbenchViewModel({ model: modelNoBackRef, state, analysisCtx: ctx, relicData: null });
      const html = renderToStaticMarkup(
        createElement(MapRangeOverlayPanel, {
          model: modelNoBackRef,
          core,
          trees,
          state,
          activeOverlayRange: derived.activeOverlayRange,
          legalRangeTechs: [],
          rangeTargets: derived.rangeTargets,
          actions: noopActions,
          onToggleTech: () => undefined,
          wide: true,
        }),
      );
      expect(html, goldpos).toContain('暂无录像样本');
      expect(html, goldpos).not.toContain('17.46');
      expect(html, goldpos).not.toContain('18.46');
      expect(html, goldpos).not.toContain('27.00');
    }
  });

  it('面向 Issue 1958 开放图能力边界：arabia 1v1 自动返回 open_1v1 并屏蔽墙/金/时间账/战术卡', () => {
    const mockOpenArabia: MapPhysicalModel = {
      ...arena1v1,
      mapId: 'arabia',
      name: '阿拉伯半岛',
      en: 'Arabia',
      topology: {
        ...arena1v1.topology,
        enclosedKind: 'open',
        wallThicknessTiles: 0,
      },
      startingAssets: {
        ...arena1v1.startingAssets,
        initialPresetWall: false,
        initialPresetGate: false,
      },
    };
    const openCap = resolveMapWorkbenchCapabilities(mockOpenArabia, ['1v1']);
    expect(openCap).toEqual({
      viewMode: 'open_1v1',
      isOpenMap: true,
      hasPerimeterWall: false,
      isTeamSize: false,
      availableSizes: ['1v1'],
      supportsMultiSize: false,
      supportsRoleChoice: false,
      supportsGoldposScout: false,
      supportsWallRangeOverlay: false,
      supports1v1WallLedgers: false,
      supportsArenaTactics: false,
    });

    const sizesArena: readonly MapMatchSize[] = getMapAvailableMatchSizes('arena');
    expect(resolveMapWorkbenchCapabilities(arena1v1, sizesArena)).toMatchObject({
      viewMode: 'closed_1v1',
      supportsMultiSize: true,
      supportsRoleChoice: false,
      supports1v1WallLedgers: true,
      supportsArenaTactics: true,
    });
    expect(resolveMapWorkbenchCapabilities(arena4v4, sizesArena)).toMatchObject({
      viewMode: 'closed_team',
      supportsMultiSize: true,
      supportsRoleChoice: true,
      supports1v1WallLedgers: false,
      supportsArenaTactics: false,
    });
  });
});
