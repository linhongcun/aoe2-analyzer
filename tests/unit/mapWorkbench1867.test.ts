import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { decodeConstruction } from '../../src/domain/construction';
import { createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import type { DistanceTier, MapPhysicalModel } from '../../src/domain/mapModel';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { calculateSiege, decodeSiegeWithTrim } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';
import {
  buildMapAnalysisShareUrl,
  buildMapShareUrlFromSearch,
  defaultOverlayFor,
  MAP_ANALYSIS_CANONICAL_KEYS,
  parseMapAnalysisParams,
  RESERVED_DOWNSTREAM_KEYS,
  serializeMapAnalysisParams,
} from '../../src/features/maps/mapAnalysisParams';
import { computeTopologyLayout, detectLabelOverlaps, TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyLayout';
import type { MapAnalysisAge, MapOverlayBuilding, MapOverlayPosition, MapWorkbenchSlotContext } from '../../src/features/maps/mapWorkbenchContract';
import {
  buildCivSpecialNotes,
  buildMapWorkbenchViewModel,
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  dedupeDefenderCaveats,
  formatCostCompact,
  getProvenanceBadgeMeta,
  hasPendingCalibration,
  legalRangeTechsFor,
  normalizeStateWithCore,
  selectDisplayBreachRows,
  toggleRangeTech,
} from '../../src/features/maps/mapWorkbenchViewModel';
import MapPhysicalWorkbench from '../../src/features/maps/components/MapPhysicalWorkbench';
import { MapTopologySvg } from '../../src/features/maps/components/MapTopologySvg';

let core: Core;
let trees: Trees;
let ctx: Required<MapAnalysisContext>;
let arena: MapPhysicalModel;
let relicData: RelicIncomeData;

beforeAll(async () => {
  const [loadedCore, loadedTrees] = await Promise.all([loadCore(), loadTrees()]);
  core = loadedCore;
  trees = loadedTrees;
  ctx = createMapAnalysisContext(core, trees);
  const model = getMapPhysicalModel('arena');
  expect(model).toBeDefined();
  arena = model!;
  expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
  relicData = RELIC_INCOME_RAW as RelicIncomeData;
});

describe('地图工作台 10 键 Canonical URL 协议（issue 1867）', () => {
  it('默认态省略全部 10 键，非默认态 round-trip 幂等且逗号解码正确', () => {
    const def = parseMapAnalysisParams(new URLSearchParams('map=arena'));
    expect(def.notices).toEqual([]);
    expect(serializeMapAnalysisParams('arena', def.state).toString()).toBe('map=arena');

    const raw = new URLSearchParams('map=arena&seed=max&civ=Spanish&opp=Goths&age=4&overlay=79&pos=defense&rtech=200,199&builders=6&relics=4&rmin=20');
    const parsed = parseMapAnalysisParams(raw);
    expect(parsed.state).toEqual({
      size: '1v1',
      role: 'solo',
      route: null,
      seed: 'max',
      civ: 'Spanish',
      opp: 'Goths',
      age: 4,
      overlay: '79',
      pos: 'defense',
      rtech: [199, 200],
      builders: 6,
      relics: 4,
      rmin: 20,
      herd: 'sheep',
      goldpos: 'unknown',
    });
    const qs = serializeMapAnalysisParams('arena', parsed.state).toString();
    const reparsed = new URLSearchParams(qs);
    expect(reparsed.get('rtech')).toBe('199,200');
    expect(parseMapAnalysisParams(reparsed).state).toEqual(parsed.state);
  });

  it('兼容旧书签、清洗非法值并原样透传 issue 1868 预留键', () => {
    const legacy = parseMapAnalysisParams(new URLSearchParams('map=arena&civ=Muisca&role=self&tier=framework&age=castle'));
    expect(legacy.state.civ).toBe('Muisca');
    expect(legacy.state.age).toBe(3);
    expect(legacy.notices).toEqual([]);
    expect(parseMapAnalysisParams(new URLSearchParams('map=arena&age=feudal')).state.age).toBe(2);
    expect(parseMapAnalysisParams(new URLSearchParams('map=arena&age=imperial')).state.age).toBe(4);

    const dirty = parseMapAnalysisParams(new URLSearchParams('map=arena&civ=Generic&opp=Nope&age=1&builders=0&relics=6&rmin=15&overlay=999&rtech=abc,0,-1'));
    expect(dirty.state.civ).toBe('Franks');
    expect(dirty.state.opp).toBe('Franks');
    expect(dirty.state.age).toBe(3);
    expect(dirty.state.builders).toBe(8);
    expect(dirty.state.relics).toBe(3);
    expect(dirty.state.rmin).toBe(10);
    expect(dirty.state.overlay).toBe('82');
    expect(dirty.state.rtech).toEqual([]);

    const canonicalSet = new Set<string>(MAP_ANALYSIS_CANONICAL_KEYS);
    for (const key of RESERVED_DOWNSTREAM_KEYS) expect(canonicalSet.has(key)).toBe(false);

    const withReserved = new URLSearchParams('map=arena&tactic=fc&bo=arena-fc&mode=custom&role=self');
    const serialized = serializeMapAnalysisParams('arena', legacy.state, withReserved);
    expect(serialized.get('tactic')).toBe('fc');
    expect(serialized.get('bo')).toBe('arena-fc');
    expect(serialized.get('mode')).toBe('custom');
    expect(serialized.has('role')).toBe(false);

    const shareUrl = buildMapAnalysisShareUrl('https://example.com/aoe2-analyzer/?x=1#/old', 'arena', legacy.state, withReserved);
    expect(shareUrl).toContain('https://example.com/aoe2-analyzer/#/maps?');
    expect(shareUrl).not.toContain('?x=1');
    expect(buildMapShareUrlFromSearch('https://example.com/aoe2-analyzer/?foo=bar', 'map=arena&age=4')).toBe(
      'https://example.com/aoe2-analyzer/#/maps?map=arena&age=4',
    );
  });

  it('文明/时代冲突自动回落叠加建筑、清理非法科技并补齐前置链', () => {
    expect(defaultOverlayFor('Sicilians', 2)).toBe('1665');
    expect(defaultOverlayFor('Franks', 2)).toBe('79');
    expect(defaultOverlayFor('Franks', 3)).toBe('82');

    const feudalCastle = normalizeStateWithCore(
      { ...parseMapAnalysisParams(new URLSearchParams('map=arena')).state, civ: 'Sicilians', age: 2, overlay: '82', rtech: [199, 200] },
      core,
      trees,
      ctx.simCtx,
    );
    expect(feudalCastle.state.overlay).toBe('1665');
    expect(feudalCastle.state.rtech).toEqual([199]);
    expect(feudalCastle.statusNotice).toContain('城楼');
    expect(feudalCastle.statusNotice).toContain('锥子箭');

    const franksDirty = normalizeStateWithCore(
      { ...parseMapAnalysisParams(new URLSearchParams('map=arena')).state, civ: 'Franks', age: 4, overlay: '82', rtech: [199, 200, 201] },
      core,
      trees,
      ctx.simCtx,
    );
    expect(franksDirty.state.rtech).toEqual([199, 200]);
    const cleanQs = serializeMapAnalysisParams('arena', franksDirty.state).toString();
    expect(new URLSearchParams(cleanQs).get('rtech')).toBe('199,200');
    expect(new URLSearchParams(cleanQs).has('civ')).toBe(false);

    const legal = legalRangeTechsFor(ctx, 82, 'Spanish', 4);
    expect(toggleRangeTech(201, [], legal, core.techById)).toEqual([199, 200, 201]);
    expect(toggleRangeTech(200, [199, 200, 201], legal, core.techById)).toEqual([199]);
  });
});

describe('全 56 文明 × 3 时代深链安全与 AC-5 标杆对账（issue 1867）', () => {
  it('56 文明 × 3 时代全部深链零报错、零改写、零 440/280/1904/1907 攻城坏链', () => {
    const baseState = parseMapAnalysisParams(new URLSearchParams('map=arena')).state;
    const siegeCatalog = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    const ages: readonly MapAnalysisAge[] = [2, 3, 4];

    for (const c of civs) {
      for (const age of ages) {
        const norm = normalizeStateWithCore({ ...baseState, civ: c.en, opp: c.en, age, overlay: defaultOverlayFor(c.en, age) }, core, trees, ctx.simCtx);
        const derived = buildMapWorkbenchViewModel({ model: arena, state: norm.state, analysisCtx: ctx, relicData });

        const cLink = buildSafeConstructionLink(derived.forwardDrop);
        expect(cLink, `${c.en}@${age} construction`).toBeTruthy();
        const cQs = cLink!.split('?')[1]!;
        expect(new URLSearchParams(cQs).size).toBe(11);
        expect(decodeConstruction(cQs, { core, trees }).errors, `${c.en}@${age}`).toEqual([]);

        const rLink = buildSafeRelicLink(derived.relicControl);
        expect(rLink, `${c.en}@${age} relic`).toBeTruthy();
        const rQs = rLink!.split('?')[1]!;
        const rParams = new URLSearchParams(rQs);
        expect(rParams.size).toBe(7);
        expect(rParams.get('target')).toBe('0');
        if (c.en !== 'Hindustanis') expect(rParams.get('gtr')).toBe('0');
        expect(decodeRelicIncome(rQs).errors, `${c.en}@${age}`).toEqual([]);

        const displayBreach = selectDisplayBreachRows(derived.breachWall, derived.breachGate, age, core.unitById);
        for (const row of displayBreach) {
          for (const side of [row.wall, row.gate]) {
            const sLink = buildSafeSiegeLink(side);
            if (!sLink) continue;
            expect(sLink).not.toMatch(/unit=(440|280|1904|1907)(?:&|$)/);
            const sQs = sLink.split('?')[1]!;
            const decoded = decodeSiegeWithTrim(sQs, siegeCatalog);
            expect(decoded.config.unit).toBe(side!.unitId);
            const targetBldg = core.buildingById[decoded.config.bldg]!;
            const unitObj = core.unitById[decoded.config.unit]!;
            const res = calculateSiege(
              unitObj,
              targetBldg,
              decoded.config.n,
              decoded.config.civ,
              decoded.config.armor,
              decoded.config.techs,
              { techs: core.techs, trees },
              decoded.config.bage,
            );
            expect(res.verified, `${c.en}@${age} unit ${unitObj.id}`).toBe(true);
          }
        }
      }
    }
  });

  it('AC-5 四组标杆数值精确对账', () => {
    const base = parseMapAnalysisParams(new URLSearchParams('map=arena')).state;

    const spanish = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Spanish', age: 3, overlay: '82', builders: 8 },
      analysisCtx: ctx,
      relicData,
    });
    expect(spanish.forwardDrop.buildSeconds).toBeCloseTo(46.15, 2);
    expect(spanish.forwardDrop.buildForgone).toBeCloseTo(111.41, 2);

    const franks = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Franks', age: 3, overlay: '82' },
      analysisCtx: ctx,
      relicData,
    });
    expect(franks.forwardDrop.effectiveBuildingCost?.Stone).toBeCloseTo(552.5, 1);

    const cumansF = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Cumans', opp: 'Franks', age: 2, overlay: '79' },
      analysisCtx: ctx,
      relicData,
    });
    const cumanWallF = cumansF.breachWall.find((r) => r.unitId === 1258)!;
    const cumanGateF = cumansF.breachGate.find((r) => r.unitId === 1258)!;
    expect(cumanWallF.targetHp).toBe(1080);
    expect(cumanWallF.breachSeconds).toBeCloseTo(20, 1);
    expect(cumanGateF.targetHp).toBe(1650);
    expect(cumanGateF.breachSeconds).toBeCloseTo(30, 1);

    const cumansC = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Cumans', opp: 'Franks', age: 3, overlay: '82' },
      analysisCtx: ctx,
      relicData,
    });
    const cumanWallC = cumansC.breachWall.find((r) => r.unitId === 1258)!;
    expect(cumanWallC.targetHp).toBe(1800);
    expect(cumanWallC.breachSeconds).toBeCloseTo(30, 1);

    const burg10 = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Burgundians', opp: 'Huns', age: 4, relics: 3, rmin: 10 },
      analysisCtx: ctx,
      relicData,
    });
    expect(burg10.relicControl?.income.resources.Gold.total).toBe(900);
    expect(burg10.relicControl?.income.resources.Food.total).toBe(600);
    expect(burg10.relicControl?.civHighlights.opponentHunsAtheismWarning).toBeTruthy();

    const burg20 = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Burgundians', opp: 'Huns', age: 4, relics: 3, rmin: 20 },
      analysisCtx: ctx,
      relicData,
    });
    expect(burg20.relicControl?.income.resources.Gold.total).toBe(1800);
    expect(burg20.relicControl?.income.resources.Food.total).toBe(1200);
  });
});

describe('2D 比例拓扑几何、射程覆盖与视图模型防坑（issue 1867）', () => {
  it('24 组状态组合标签零碰撞且全 7 目标与射程圆欧氏零偏差', () => {
    const seeds: readonly DistanceTier[] = ['min', 'typical', 'max'];
    const positions: readonly MapOverlayPosition[] = ['offense', 'defense'];
    const overlays: readonly MapOverlayBuilding[] = ['none', '82', '79', '1665'];
    const hypot = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

    for (const seed of seeds) {
      for (const pos of positions) {
        for (const overlay of overlays) {
          for (const goldpos of ['unknown', 'forward', 'back'] as const) {
            const activeRangeTiles = overlay === 'none' ? null : 10;
            const layout = computeTopologyLayout({
              model: arena,
              seed,
              overlay,
              pos,
              goldpos,
              activeRangeTiles,
              overlayLabel: activeRangeTiles ? `城堡 · 射程 ${activeRangeTiles} 格` : null,
              selfStartSummary: '1 TC · 6 农 · 1 斥候',
              oppStartSummary: '1 TC · 3 农 · 免房',
            });
            expect(detectLabelOverlaps(layout.labelBoxes), `${seed}-${pos}-${overlay}-${goldpos}`).toEqual([]);
            for (const box of layout.labelBoxes) {
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.y).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
              expect(box.y + box.height).toBeLessThanOrEqual(TOPO_VIEWBOX_SIZE);
            }
            const gateDist = arena.distances.ownGateToEnemyGateTiles.status === 'known' ? arena.distances.ownGateToEnemyGateTiles.range[seed] : 38;
            expect(hypot(layout.ownGate, layout.enemyGate)).toBeCloseTo(gateDist * 3.5, 4);
            if (activeRangeTiles !== null) {
              expect(layout.rangeRadiusPx).toBeCloseTo(activeRangeTiles * 3.5, 4);
            }

            const mg = arena.distances.mainGoldToWallTiles.status === 'known' ? arena.distances.mainGoldToWallTiles.range[seed] : 9;
            const ms = arena.distances.mainStoneToWallTiles.status === 'known' ? arena.distances.mainStoneToWallTiles.range[seed] : 9.5;
            const tc = arena.distances.tcToFrontWallTiles.status === 'known' ? arena.distances.tcToFrontWallTiles.range[seed] : 18;
            const nr = arena.distances.ownGateToRelicNearestTiles.status === 'known' ? arena.distances.ownGateToRelicNearestTiles.range[seed] : 15;
            const fw = arena.distances.forwardWorkshopToEnemyWallTiles.status === 'known' ? arena.distances.forwardWorkshopToEnemyWallTiles.range[seed] : 18;

            expect(hypot(layout.enemyMainGold, layout.offenseAnchor)).toBeCloseTo((mg + 1) * 3.5, 4);
            expect(hypot(layout.enemyMainStone, layout.offenseAnchor)).toBeCloseTo((ms + 1) * 3.5, 4);
            expect(hypot(layout.enemyTc, layout.offenseAnchor)).toBeCloseTo((tc + 1) * 3.5, 4);
            expect(hypot(layout.ownMainGold, layout.defenseAnchor)).toBeCloseTo(mg * 3.5, 4);
            expect(hypot(layout.ownMainStone, layout.defenseAnchor)).toBeCloseTo(ms * 3.5, 4);
            expect(hypot(layout.relics[0]!, layout.defenseAnchor)).toBeCloseTo((nr + 1) * 3.5, 4);
            expect(hypot(layout.forwardWorkshop, layout.defenseAnchor)).toBeCloseTo((fw + 1) * 3.5, 4);
            if (layout.rangeRadiusPx !== null) {
              const checkCov = (dTiles: number, pt: { x: number; y: number }, anchor: { x: number; y: number }) =>
                expect(hypot(pt, anchor) <= layout.rangeRadiusPx! + 1e-6).toBe(activeRangeTiles! >= dTiles);
              checkCov(mg + 1, layout.enemyMainGold, layout.offenseAnchor);
              checkCov(ms + 1, layout.enemyMainStone, layout.offenseAnchor);
              checkCov(tc + 1, layout.enemyTc, layout.offenseAnchor);
              checkCov(mg, layout.ownMainGold, layout.defenseAnchor);
              checkCov(ms, layout.ownMainStone, layout.defenseAnchor);
              checkCov(nr + 1, layout.relics[0]!, layout.defenseAnchor);
              checkCov(fw + 1, layout.forwardWorkshop, layout.defenseAnchor);
            }
          }
        }
      }
    }

    const svgHtml = renderToStaticMarkup(
      createElement(MapTopologySvg, {
        model: arena,
        layout: computeTopologyLayout({
          model: arena,
          seed: 'typical',
          overlay: '82',
          pos: 'offense',
          activeRangeTiles: 10,
          overlayLabel: '城堡 · 射程 10 格',
          selfStartSummary: '1 TC · 3 农 · 1 斥候',
          oppStartSummary: '1 TC · 3 农 · 1 斥候',
        }),
        seedLabel: '典型',
        posLabel: '敌墙外贴墙位',
      }),
    );
    expect(svgHtml).toContain('竞技场 1v1 比例 2D 拓扑图');
    expect(svgHtml).not.toContain('地图预览');
  });

  it('marginByDistanceTier 防反演、动态移速/折扣、科技排序、告警去重与未知项守卫', () => {
    const base = parseMapAnalysisParams(new URLSearchParams('map=arena')).state;

    // 1. 进攻城堡 10 格 vs 主金 (净距 9/10/11) -> +1 / 0 / -1
    const off10 = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Spanish', age: 3, overlay: '82', pos: 'offense', rtech: [199, 200] },
      analysisCtx: ctx,
      relicData,
    });
    const offGold = off10.rangeTargets.find((t) => t.id === 'mainGold')!;
    expect(offGold.result.marginByDistanceTier).toEqual({ min: 1, typical: 0, max: -1 });
    const offBack = off10.rangeTargets.find((t) => t.id === 'backForest')!;
    expect(offBack.result.status).toBe('unknown');
    expect(offBack.result.marginByDistanceTier).toBeNull();

    // 2. 防守封建箭塔+箭羽 9 格向内无隔墙 (8/9/10) -> +1 / 0 / -1，向外隔墙武器厂 (13/19/25)
    const def9 = buildMapWorkbenchViewModel({
      model: arena,
      state: { ...base, civ: 'Franks', age: 2, overlay: '79', pos: 'defense', rtech: [199] },
      analysisCtx: ctx,
      relicData,
    });
    expect(def9.rangeTargets.find((t) => t.id === 'ownGoldDef')?.result.marginByDistanceTier).toEqual({ min: 1, typical: 0, max: -1 });
    expect(def9.rangeTargets.find((t) => t.id === 'forwardWorkshop')?.result.effectiveShotDistance).toEqual({ min: 13, typical: 19, max: 25 });
    expect(def9.relicControl?.collection.monkAvailableAtAge).toBe(false);

    // 3. 动态移速与折扣防硬编码（R2 P2-1）
    const slavs = buildMapWorkbenchViewModel({ model: arena, state: { ...base, civ: 'Slavs', age: 3 }, analysisCtx: ctx, relicData });
    expect(slavs.relicControl?.collection.monkRoundTrip.outbound.effectiveSpeed).toBeCloseTo(0.84, 2);
    const shu = buildMapWorkbenchViewModel({ model: arena, state: { ...base, civ: 'Shu', age: 3 }, analysisCtx: ctx, relicData });
    const shu280 = shu.breachWall.find((r) => r.unitId === 280)!;
    expect(shu280.effectiveSpeed!).toBeGreaterThan(0.6);
    const port = buildMapWorkbenchViewModel({ model: arena, state: { ...base, civ: 'Portuguese', age: 3 }, analysisCtx: ctx, relicData });
    expect(formatCostCompact(port.breachWall.find((r) => r.unitId === 440)?.unitCost?.cost)).toContain('16 金');

    // 4. 科技排序（通用在前、独科在后）与守方墙血去重加前缀（R2 P2-3）
    expect(legalRangeTechsFor(ctx, 82, 'Teutons', 4).map((x) => x.tech.id)).toEqual([199, 200, 11]);
    expect(legalRangeTechsFor(ctx, 79, 'Koreans', 3).map((x) => x.tech.id)).toEqual([199, 200, 486]);
    const vsByz = buildMapWorkbenchViewModel({ model: arena, state: { ...base, civ: 'Franks', opp: 'Byzantines', age: 4 }, analysisCtx: ctx, relicData });
    const caveats = dedupeDefenderCaveats([...vsByz.breachWall, ...vsByz.breachGate], core.buildingById);
    expect(caveats.length).toBe(2);
    expect(caveats.map((c) => c.targetLabel)).toEqual(['石墙', '城门']);

    // 5. Provenance 查找表前向兼容 seed_measured 与特例条
    expect(hasPendingCalibration(arena)).toBe(true);
    expect(getProvenanceBadgeMeta('seed_measured').tone).toBe('good');
    const gothsView = buildMapWorkbenchViewModel({ model: arena, state: { ...base, civ: 'Chinese', opp: 'Goths', age: 3 }, analysisCtx: ctx, relicData });
    const notes = buildCivSpecialNotes(arena, { ...base, civ: 'Chinese', opp: 'Goths', age: 3 }, gothsView, core);
    expect(notes.some((n) => n.text.includes('哥特') && n.text.includes('不可补建'))).toBe(true);
    expect(notes.some((n) => n.text.includes('中国') && n.text.includes('6 名村民'))).toBe(true);
    const chinaBreach = selectDisplayBreachRows(gothsView.breachWall, gothsView.breachGate, 3, core.unitById);
    expect(chinaBreach.some((r) => r.unitId === 280 && r.kind === 'mangonel_unavailable')).toBe(true);
    expect(chinaBreach.some((r) => r.unitId === 1904 && r.kind === 'rocket_cart')).toBe(true);
  });

  it('零空壳 issue 1868 挂载槽与 SSR 渲染零 <article> / 零 onUpdateParams 副作用', () => {
    let called = false;
    const shareRef = createRef<string | null>();
    const params = new URLSearchParams('map=arena&civ=Franks&age=4&rtech=199,200,201');
    const htmlNoSlot = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/maps?map=arena'] },
        createElement(MapPhysicalWorkbench, {
          mapId: 'arena',
          model: arena,
          params,
          onUpdateParams: () => {
            called = true;
          },
          shareSearchRef: shareRef,
        }),
      ),
    );
    expect(called).toBe(false);
    expect(htmlNoSlot).not.toContain('<article');
    expect(htmlNoSlot).toContain('data-testid="map-physical-workbench"');
    expect(htmlNoSlot).toContain('含待客户端校准项（部分距离区间）');
    expect(htmlNoSlot).not.toContain('custom-1868-slot');

    let capturedCtx: MapWorkbenchSlotContext | null = null;
    const htmlWithSlot = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/maps?map=arena'] },
        createElement(MapPhysicalWorkbench, {
          mapId: 'arena',
          model: arena,
          params: new URLSearchParams('map=arena'),
          onUpdateParams: () => {},
          renderAfterLedgers: (slotCtx) => {
            capturedCtx = slotCtx;
            return createElement('section', { 'data-testid': 'custom-1868-slot' }, 'slot-ok');
          },
        }),
      ),
    );
    expect(capturedCtx).not.toBeNull();
    expect(typeof capturedCtx!.actions.retryRelic).toBe('function');
    expect(capturedCtx!.relicStatus).toBe('loading');
    const idxLedgers = htmlWithSlot.indexOf('data-testid="map-time-ledgers"');
    const idxSlot = htmlWithSlot.indexOf('data-testid="custom-1868-slot"');
    const idxProv = htmlWithSlot.indexOf('data-testid="map-wb-provenance-details"');
    expect(idxLedgers).toBeGreaterThan(-1);
    expect(idxSlot).toBeGreaterThan(idxLedgers);
    expect(idxProv).toBeGreaterThan(idxSlot);
  });
});
