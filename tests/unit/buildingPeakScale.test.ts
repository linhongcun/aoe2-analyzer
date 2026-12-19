import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildBuildingCivRankBase } from '../../src/domain/buildingCivRank';
import {
  buildBuildingConditionPatch,
  defaultHasTownCenterForAge,
  resolveBuildingCondition,
  resolveBuildingConstructionPlan,
  summarizeBuildingResearch,
} from '../../src/domain/buildingConditionState';
import { buildBuildingPeakPortraitView, buildBuildingRingRadarSegments } from '../../src/domain/buildingPeakPortraitView';
import { BUILDING_PEAK_AXIS_ORDER, buildBuildingImperialPeakModel, getCachedBuildingImperialPeak, quantizeBuildingPeakAxis } from '../../src/domain/buildingPeakScale';
import { buildingBase } from '../../src/domain/buildingSim';
import { costSum } from '../../src/domain/duel';
import { calculateGeneralGarrison, retainLegalGarrisonConfig } from '../../src/domain/garrisonGeneral';
import { healingLink, resolveBuildingHealingHandoff } from '../../src/domain/garrisonHealing';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import ShareImage from '../../src/shared/ui/ShareImage';
import { buildStaticImportGraph, CORE_CATALOG, reachableFrom, TREES } from './helpers/coreContext';

beforeAll(async () => {
  await loadCore();
  await loadTrees();
});

const getB = (id: number) => CORE.buildingById[id]!;

describe('建筑详情七轴文明峰值引擎全量守恒与标杆', () => {
  it('全库 38 座建筑、32 多文明 1,471 行、6 单文明、224 轴槽位与 5 种环形拓扑精确守恒', () => {
    expect(CORE.buildings).toHaveLength(38);
    let ownership = 0, multiRows = 0, appSlots = 0, naSlots = 0, plotSlots = 0, unplotApp = 0, uniqPeak = 0, multiTie = 0, allTied = 0;
    const singleIds: number[] = [], under3: number[] = [], sevenIds: number[] = [], fiveIds: number[] = [], fourIds: number[] = [], houseIds: number[] = [];

    for (const b of CORE.buildings) {
      const uniqueCivs = [...new Set(b.civs)];
      ownership += uniqueCivs.length;
      if (uniqueCivs.length === 1) {
        singleIds.push(b.id);
        expect(getCachedBuildingImperialPeak(CORE_CATALOG, b).peakModel.mode).toBe('single-civ');
        continue;
      }
      const { imperialBase, peakModel } = getCachedBuildingImperialPeak(CORE_CATALOG, b);
      expect([imperialBase.totalCivCount, peakModel.mode]).toEqual([uniqueCivs.length, 'multi-civ']);
      multiRows += imperialBase.entries.length;
      const base = buildingBase(b);
      const portrait = buildBuildingPeakPortraitView({ building: b, baseStats: base, currentStats: base, singleOwnerZh: null, peakModel, treesPending: false, treesError: false });
      for (const key of BUILDING_PEAK_AXIS_ORDER) {
        const ref = peakModel.axes[key];
        const cell = portrait.cells.find((c) => c.key === key)!;
        if (!ref.applicable) { naSlots++; continue; }
        appSlots++;
        if (cell.ratio !== null) plotSlots++; else unplotApp++;
        if (ref.allTied) allTied++; else if (ref.holders.length === 1) uniqPeak++; else multiTie++;
      }
      const g = portrait.geometry;
      if (g.plottableCount < 3) { under3.push(b.id); expect([g.canRenderPolygon, g.currentSegments]).toEqual([false, []]); }
      else if (g.plottableCount === 7) { sevenIds.push(b.id); expect([g.currentSegments[0]!.closed, g.currentSegments[0]!.axisIndices]).toEqual([true, [0, 1, 2, 3, 4, 5, 6]]); }
      else if (b.id === 70) { houseIds.push(b.id); expect([g.currentSegments[0]!.closed, g.currentSegments[0]!.axisIndices, g.vertices[2]!.key, g.vertices[2]!.plottable]).toEqual([false, [5, 6, 0], 'pa', true]); }
      else if (g.plottableCount === 5) { fiveIds.push(b.id); expect(g.currentSegments[0]!.axisIndices).toEqual([5, 6, 0, 1, 2]); }
      else if (g.plottableCount === 4) { fourIds.push(b.id); expect(g.currentSegments[0]!.axisIndices).toEqual([6, 0, 1, 2]); }
    }
    expect([ownership, multiRows, appSlots, naSlots, plotSlots, unplotApp, uniqPeak, multiTie, allTied]).toEqual([1477, 1471, 159, 65, 152, 7, 65, 46, 48]);
    expect(singleIds.sort((a, b) => a - b)).toEqual([1021, 1189, 1251, 1665, 1734, 1889]);
    expect(under3.sort((a, b) => a - b)).toEqual([50, 487, 792]);
    expect([sevenIds.sort((a, b) => a - b), fiveIds.length, fourIds.length, houseIds]).toEqual([[79, 82, 109, 234, 235, 236, 1806], 9, 12, [70]]);
  });

  it('城镇中心 109、城堡 82、房屋 70、船坞 45、城楼 1665、教堂 1806、养鱼场 199 与攻城厂 49 标杆校验', () => {
    const tc = getB(109);
    const { peakModel: tcPeak } = getCachedBuildingImperialPeak(CORE_CATALOG, tc);
    expect([tcPeak.expectedCount, tcPeak.axes.hp.peak, tcPeak.axes.hp.holders.map((h) => h.civ), tcPeak.axes.ma.peak, tcPeak.axes.ma.holders.length, tcPeak.axes.pa.peak, tcPeak.axes.atk.peak, tcPeak.axes.atk.holders[0]?.civ, tcPeak.axes.rng.peak, tcPeak.axes.rng.holders[0]?.civ, tcPeak.axes.gar.peak, tcPeak.axes.gar.holders[0]?.civ, tcPeak.axes.los.peak, tcPeak.axes.los.holders[0]?.civ]).toEqual([
      56, 5808, ['Persians'], 5, 30, 7, 11, 'Georgians', 9, 'Lithuanians', 25, 'Teutons', 26, 'Chinese',
    ]);
    const cnFull = resolveBuildingCondition({ core: CORE, trees: TREES, building: tc, search: '?civ=Chinese&age=4&profile=full', surface: 'overview' });
    expect(buildBuildingPeakPortraitView({ building: tc, baseStats: buildingBase(tc), currentStats: cnFull.currentStats!, singleOwnerZh: null, peakModel: tcPeak, treesPending: false, treesError: false }).cells.find((c) => c.key === 'los')!.deltaText).toBe('+18');

    const plan = (bId: number, civ: string, age: number, selectedTechIds: number[] = []) =>
      resolveBuildingConstructionPlan({ core: CORE, trees: TREES, treesPending: false, treesError: false, building: getB(bId), civ, age, selectedTechIds });
    expect(costSum(resolveBuildingCondition({ core: CORE, trees: TREES, building: tc, search: '?civ=Britons&age=1', surface: 'overview' }).effectiveCost!.cost)).toBe(375);
    expect(plan(109, 'Britons', 1)).toMatchObject({ status: 'ready', isStartTownCenter: true, singleSeconds: 150, fourBuilderSeconds: 75 });
    expect(plan(109, 'Britons', 2).status).toBe('tc-feudal-blocked');
    expect(buildBuildingCivRankBase(CORE_CATALOG, tc, 2).entries.filter((e) => e.row.bt !== null).map((e) => e.row.civ)).toEqual(['Cumans']);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: tc, search: '?civ=Britons&age=3', surface: 'overview' }).effectiveCost!.cost).toMatchObject({ Wood: 137.5, Stone: 100 });
    expect(plan(109, 'Britons', 3)).toMatchObject({ status: 'ready', fourBuilderSeconds: 75, fourBuilderVillagerSeconds: 300 });
    expect(plan(109, 'Britons', 3, [54]).fourBuilderSeconds).toBeCloseTo(62.5, 2);
    expect([
      calculateGeneralGarrison(CORE_CATALOG, tc, { civ: 'Britons', age: 3, techs: [], rows: [{ unitId: 83, count: '0', entry: 'enter' }] }).totalProjectiles,
      calculateGeneralGarrison(CORE_CATALOG, tc, { civ: 'Britons', age: 3, techs: [], rows: [{ unitId: 83, count: '1', entry: 'enter' }] }).totalProjectiles,
    ]).toEqual([0, 1]);

    const { peakModel: castlePeak } = getCachedBuildingImperialPeak(CORE_CATALOG, getB(82));
    expect([castlePeak.axes.hp.peak, castlePeak.axes.hp.holders[0]?.civ, castlePeak.axes.gar.allTied, castlePeak.axes.los.peak, castlePeak.axes.los.holders[0]?.civ]).toEqual([8130.71, 'Byzantines', true, 24, 'Teutons']);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: getB(82), search: '?civ=Slavs&age=4&profile=custom&techs=455', surface: 'overview' }).effectiveCost!.cost).toMatchObject({ Wood: 260, Stone: 390 });

    const house = getB(70);
    const { peakModel: housePeak } = getCachedBuildingImperialPeak(CORE_CATALOG, house);
    expect([housePeak.expectedCount, housePeak.axes.ma.status, housePeak.axes.gar.peak, housePeak.axes.gar.holders[0]?.civ]).toEqual([55, 'signed-only', 5, 'Khmer']);
    expect(buildBuildingPeakPortraitView({ building: house, baseStats: buildingBase(house), currentStats: buildingBase(house), singleOwnerZh: null, peakModel: housePeak, treesPending: false, treesError: false }).geometry.vertices.find((v) => v.key === 'gar')).toMatchObject({ ratio: 0, x: 130, y: 120 });

    const { peakModel: dockPeak } = getCachedBuildingImperialPeak(CORE_CATALOG, getB(45));
    expect([dockPeak.axes.atk.applicable, dockPeak.axes.rng.applicable]).toEqual([false, false]);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: getB(1665), search: '?civ=Sicilians&age=4&profile=full', surface: 'overview' }).currentStats!.atk).toBe(12);
    expect([getCachedBuildingImperialPeak(CORE_CATALOG, getB(68)).peakModel.axes.gar.holders[0]?.civ, getCachedBuildingImperialPeak(CORE_CATALOG, getB(2556)).peakModel.axes.gar.holders[0]?.civ]).toEqual(['Gurjaras', 'Tupi']);
    expect(calculateGeneralGarrison(CORE_CATALOG, getB(1806), { civ: 'Georgians', age: 3, techs: [], rows: [{ unitId: 83, count: '1', entry: 'enter' }, { unitId: 285, count: '1', entry: 'deposit' }] })).toMatchObject({ capacity: 10, maxProjectiles: 5, totalProjectiles: 2 });
    expect(plan(199, 'Britons', 2)).toMatchObject({ status: 'unsupported-building' });
    expect(buildBuildingCivRankBase(CORE_CATALOG, getB(49), 2).entries.map((e) => e.row.civ)).toEqual(['Cumans']);
    expect(resolveBuildingHealingHandoff('?from=building&b=101&civ=Franks', CORE_CATALOG)).toMatchObject({ kind: 'resolved', config: { age: 3, unitId: 38, targetHp: '120' } });
    expect(healingLink(CORE_CATALOG, { buildingId: 101, civ: 'Franks', age: 2 })).toBe('/garrison-healing?hv=1&b=101&civ=Franks&age=2&u=448&entry=created&techs=&current=1&target=54');
  });

  it('炮塔 236 解锁闭包、合成视野缺项/超界/-0、静态依赖隔离与 SSR #pop 锚点', () => {
    const bbt = getB(236);
    expect(resolveBuildingConstructionPlan({ core: CORE, trees: TREES, treesPending: false, treesError: false, building: bbt, civ: 'Spanish', age: 4, selectedTechIds: [] }).missingUnlockTechs.map((t) => t.id)).toEqual([47, 64]);
    expect(resolveBuildingConstructionPlan({ core: CORE, trees: TREES, treesPending: false, treesError: false, building: bbt, civ: 'Turks', age: 4, selectedTechIds: [] }).missingUnlockTechs.map((t) => t.id)).toEqual([64]);
    const spBoth = resolveBuildingCondition({ core: CORE, trees: TREES, building: bbt, search: '?civ=Spanish&age=4&profile=custom&techs=47,64', surface: 'sim' });
    expect(summarizeBuildingResearch({ core: CORE, simAvail: spBoth.simAvail, selectedTechIds: spBoth.selectedTechIds, shapeUnlockSelectedIds: spBoth.shapeUnlockSelectedIds, civ: 'Spanish', age: 4 }).extraUnlockQuotes.map((q) => q.id)).toEqual([64]);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: bbt, search: '?civ=Spanish&age=4&profile=custom&techs=64', surface: 'sim' }).selectedTechIds).toEqual([]);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: bbt, search: '?civ=Turks&age=4&profile=custom&techs=64', surface: 'sim' }).selectedTechIds).toEqual([64]);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: getB(50), search: '?civ=Chinese&age=4&profile=full', surface: 'overview' })).toMatchObject({ profile: 'full', fullTechIds: [] });
    expect(buildBuildingConditionPatch({ civ: 'Chinese', age: 4, profile: 'full' }).profile).toBe('full');
    expect(retainLegalGarrisonConfig(CORE_CATALOG, getB(109), { civ: 'Britons', age: 4, techs: [199, 200, 201], rows: [{ unitId: 83, count: '5', entry: 'enter' }] }, 'Britons', 2)).toMatchObject({ removedAny: true, config: { techs: [199] } });

    const tc = getB(109);
    const { imperialBase } = getCachedBuildingImperialPeak(CORE_CATALOG, tc);
    expect(buildBuildingImperialPeakModel(tc, imperialBase, { los: new Map([['Chinese', null]]) }).axes.los).toMatchObject({ status: 'partial', validCount: 55, peak: 22 });
    expect(buildBuildingImperialPeakModel(tc, imperialBase, { los: new Map(imperialBase.entries.map((e) => [e.row.civ, e.row.civ === 'Chinese' ? 26 : null])) }).axes.los.status).toBe('single-sample');
    expect(buildBuildingImperialPeakModel(tc, imperialBase, { los: new Map(imperialBase.entries.map((e) => [e.row.civ, null])) }).axes.los.status).toBe('missing-data');
    expect([Object.is(quantizeBuildingPeakAxis('ma', -0), 0), defaultHasTownCenterForAge(109, 1), defaultHasTownCenterForAge(109, 2)]).toEqual([true, false, true]);
    expect(buildBuildingPeakPortraitView({ building: tc, baseStats: buildingBase(tc), currentStats: { ...buildingBase(tc), hp: 99999 }, singleOwnerZh: null, peakModel: buildBuildingImperialPeakModel(tc, imperialBase), treesPending: false, treesError: false }).cells.find((c) => c.key === 'hp')).toMatchObject({ exceedsPeak: true, ratio: null });
    expect(buildBuildingRingRadarSegments([[1, 1], null, [2, 2], null, null, [3, 3], [4, 4]])[0]).toMatchObject({ axisIndices: [5, 6, 0], closed: false });

    const adj = buildStaticImportGraph();
    const forbidden = ['src/domain/garrisonGeneral.ts', 'src/domain/garrisonHealing.ts', 'data/game/garrison_general.json'];
    for (const seed of ['src/features/buildings/components/BuildingDetail.tsx', 'src/features/buildings/components/BuildingCostSidebarCard.tsx', 'src/features/buildings/components/BuildingPeakPortrait.tsx', 'src/domain/buildingConditionState.ts', 'src/domain/buildingPeakScale.ts']) {
      const reach = reachableFrom(seed, adj);
      for (const bad of forbidden) expect(reach.has(bad), `${seed} -> ${bad}`).toBe(false);
    }

    expect(renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/building/109'] }, createElement(ShareImage, { title: '城镇中心', stats: [['生命值', '2400']], note: '基础属性' })))).toContain('生成分享图');
    const renderB = (route: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [route] }, createElement(Routes, null, createElement(Route, { path: '/building/:id', element: createElement(BuildingDetail) }))));
    expect([renderB('/building/109').includes('id="pop"'), renderB('/building/70').includes('id="pop"'), renderB('/building/12').includes('id="pop"')]).toEqual([true, true, false]);
  });
});
