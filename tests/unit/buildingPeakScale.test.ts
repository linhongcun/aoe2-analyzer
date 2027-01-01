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
import { BuildingPeakHoldersModal } from '../../src/features/buildings/components/BuildingPeakHoldersModal';
import { BuildingPeakPortrait, resolvePeakCellDisplay, resolvePortraitCoverageDisplay } from '../../src/features/buildings/components/BuildingPeakPortrait';
import { BuildingDetailShareCard } from '../../src/features/buildings/components/BuildingDetailShareCard';
import { civByEn } from '../../src/data';
import CivDetailShareCard from '../../src/features/civs/components/CivDetailShareCard';
import DuelShareImage from '../../src/features/duel/components/DuelShareImage';
import { TechDetailShareCard } from '../../src/features/techs/components/TechDetailShareCard';
import { TechHeroCard } from '../../src/features/techs/components/TechHeroCard';
import { UnitDetailShareCard } from '../../src/features/units/components/UnitDetailShareCard';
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
    expect([ownership, multiRows, appSlots, naSlots, plotSlots, unplotApp, uniqPeak, multiTie, allTied]).toEqual([1477, 1471, 161, 63, 154, 7, 65, 47, 49]);
    expect(singleIds.sort((a, b) => a - b)).toEqual([1021, 1189, 1251, 1665, 1734, 1889]);
    expect(under3.sort((a, b) => a - b)).toEqual([50, 487, 792]);
    expect([sevenIds.sort((a, b) => a - b), fiveIds.length, fourIds.length, houseIds]).toEqual([[45, 79, 82, 109, 234, 235, 236, 1806], 8, 12, [70]]);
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

    const dock = getB(45), dockBase = buildingBase(dock);
    const { peakModel: dockPeak } = getCachedBuildingImperialPeak(CORE_CATALOG, dock);
    expect([dockPeak.axes.atk.applicable, dockPeak.axes.atk.peak, dockPeak.axes.atk.holders.length, dockPeak.axes.rng.applicable, dockPeak.axes.rng.peak, dockPeak.axes.rng.allTied, dockPeak.axes.hp.peak, dockPeak.axes.los.peak]).toEqual([true, 7, 47, true, 6, true, 4356, 22]);
    const dockLoad = buildBuildingPeakPortraitView({ building: dock, baseStats: dockBase, currentStats: dockBase, singleOwnerZh: null, peakModel: null, treesPending: true, treesError: false });
    expect([dockLoad.cells.find((c) => c.key === 'atk')!.refStatus, dockLoad.cells.find((c) => c.key === 'rng')!.refStatus]).toEqual(['loading', 'loading']);
    const britDock = resolveBuildingCondition({ core: CORE, trees: TREES, building: dock, search: '?civ=Britons&age=4&profile=full', surface: 'overview' });
    const dockView = buildBuildingPeakPortraitView({ building: dock, baseStats: dockBase, currentStats: britDock.currentStats!, singleOwnerZh: null, peakModel: dockPeak, treesPending: false, treesError: false });
    expect([dockView.geometry.plottableCount, dockView.geometry.shouldFillArea, dockView.hasGap]).toEqual([7, true, false]);
    expect(dockView.extraStats.map((s) => [s.label, s.valueText])).toEqual([['攻击间隔 · 当前', '3 秒'], ['最小射程 · 当前', '0']]);
    expect(dockView.dockNote).toBe('普通船坞在黑暗时代或未驻扎渔船时不开火。每驻扎 1 艘渔船多射 1 箭，封建时代最多 3 箭，城堡时代最多 4 箭，帝王时代最多 5 箭。铁匠铺科技可提高攻击力，射程固定为 6。马来升级后请查看巨港页。');
    expect(dockView.dockNote).not.toContain('不代表能够开火');
    const dockHtml = renderToStaticMarkup(createElement(BuildingPeakPortrait, {
      b: dock, civ: 'Britons', invalidCivKind: null, unavailableCivZh: null, singleOwnerEn: null, singleOwnerZh: null, age: 4, minAge: 1, ageAdjustedTo: null, profile: 'full', selectedTechCount: 3, removedTechs: [], portrait: dockView, treesPending: false, treesError: false, armourOpen: false,
      onArmourOpenChange: () => {}, onSelectBase: () => {}, onSelectFull: () => {}, onSelectAge: () => {}, onClearCiv: () => {}, onRequestChangeCiv: () => {}, onRetryTrees: () => {}, onOpenHolders: () => {},
    }));
    const dockNoteMatch = dockHtml.match(/data-t="dock-note"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '';
    expect([...dockNoteMatch.matchAll(/class="num nw">([^<]+)</g)].map((m) => m[1])).toEqual(['1 艘渔船', '1 箭', '3 箭', '4 箭', '5 箭', '6']);
    for (const [age, maxP] of [[1, 0], [2, 3], [3, 4], [4, 5]] as const) {
      const rank = buildBuildingCivRankBase(CORE_CATALOG, dock, age);
      expect(rank.visibleCols).toHaveLength(11);
      expect(rank.entries).toHaveLength(56);
      for (const e of rank.entries) {
        const gar = calculateGeneralGarrison(CORE_CATALOG, dock, { civ: e.row.civ, age, techs: [], rows: [] });
        expect([gar.baseProjectiles, gar.maxProjectiles, e.row.rng]).toEqual([0, maxP, 6]);
      }
      if (age === 3) expect(rank.entries.filter((e) => e.row.atk === 6).map((e) => e.row.civ)).toEqual(['Bohemians']);
      if (age === 4) {
        expect([rank.entries.filter((e) => e.row.atk === 7).length, rank.entries.filter((e) => e.row.atk === 6).length]).toEqual([47, 9]);
        const malay = rank.entries.find((e) => e.row.civ === 'Malay')!.row;
        expect(malay.hp).toBeCloseTo(1980, 6);
        expect([malay.atk, malay.rng]).toEqual([7, 6]);
      }
    }
    expect(getB(1189).id).toBe(1189);
    expect(resolveBuildingCondition({ core: CORE, trees: TREES, building: getB(1665), search: '?civ=Sicilians&age=4&profile=full', surface: 'overview' }).currentStats!.atk).toBe(12);
    expect([getCachedBuildingImperialPeak(CORE_CATALOG, getB(68)).peakModel.axes.gar.holders[0]?.civ, getCachedBuildingImperialPeak(CORE_CATALOG, getB(2556)).peakModel.axes.gar.holders[0]?.civ]).toEqual(['Gurjaras', 'Tupi']);
    expect(calculateGeneralGarrison(CORE_CATALOG, getB(1806), { civ: 'Georgians', age: 3, techs: [], rows: [{ unitId: 83, count: '1', entry: 'enter' }, { unitId: 285, count: '1', entry: 'deposit' }] })).toMatchObject({ capacity: 10, maxProjectiles: 5, totalProjectiles: 2 });
    expect(plan(199, 'Britons', 2)).toMatchObject({ status: 'unsupported-building' });
    expect(buildBuildingCivRankBase(CORE_CATALOG, getB(49), 2).entries.map((e) => e.row.civ)).toEqual(['Cumans']);
    expect(resolveBuildingHealingHandoff('?from=building&b=101&civ=Franks', CORE_CATALOG)).toMatchObject({ kind: 'resolved', config: { age: 3, unitId: 38, targetHp: '120' } });
    expect(healingLink(CORE_CATALOG, { buildingId: 101, civ: 'Franks', age: 2 })).toBe('/building/101?tab=garrison&gmode=heal&hv=1&civ=Franks&age=2&u=448&entry=created&htechs=&current=1&target=54');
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

  it('展示层分数合并边界（55-1-0-56、2/3/4/5 家与异分母）、部分并列、峰值 0/-1 与缺基础差额', () => {
    const castle = getB(82);
    const { imperialBase } = getCachedBuildingImperialPeak(CORE_CATALOG, castle);
    const baseStats = buildingBase(castle);
    const franksFull = resolveBuildingCondition({ core: CORE, trees: TREES, building: castle, search: '?civ=Franks&age=4&profile=full', surface: 'overview' }).currentStats!;
    const makePortrait = (
      overrides?: Parameters<typeof buildBuildingImperialPeakModel>[2],
      opts?: { base?: typeof baseStats; current?: typeof baseStats; treesPending?: boolean; treesError?: boolean },
    ) =>
      buildBuildingPeakPortraitView({
        building: castle,
        baseStats: opts?.base ?? baseStats,
        currentStats: opts?.current ?? franksFull,
        singleOwnerZh: null,
        peakModel: opts?.treesPending || opts?.treesError ? null : buildBuildingImperialPeakModel(castle, imperialBase, overrides),
        treesPending: opts?.treesPending ?? false,
        treesError: opts?.treesError ?? false,
      });
    const renderPortrait = (portrait: ReturnType<typeof buildBuildingPeakPortraitView>) =>
      renderToStaticMarkup(
        createElement(BuildingPeakPortrait, {
          b: castle,
          civ: 'Franks',
          invalidCivKind: null,
          unavailableCivZh: null,
          singleOwnerEn: null,
          singleOwnerZh: null,
          age: 4,
          minAge: 3,
          ageAdjustedTo: null,
          profile: 'full',
          selectedTechCount: 10,
          removedTechs: [],
          portrait,
          treesPending: false,
          treesError: false,
          armourOpen: false,
          onArmourOpenChange: () => {},
          onSelectBase: () => {},
          onSelectFull: () => {},
          onSelectAge: () => {},
          onClearCiv: () => {},
          onRequestChangeCiv: () => {},
          onRetryTrees: () => {},
          onOpenHolders: () => {},
        }),
      );

    // 1. 生命值合成缺样本恢复：55 -> 1 -> 0 -> 56 家，逐项分数恢复集中，入口 有 -> 无 -> 无 -> 有
    const p55 = makePortrait({ hp: new Map([['Franks', null]]) });
    const hp55 = p55.cells.find((c) => c.key === 'hp')!;
    expect(resolvePortraitCoverageDisplay(p55)).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePeakCellDisplay(hp55)).toMatchObject({
      kind: 'trigger',
      metricLabel: '已知最高',
      valueText: '8130.71',
      sourceText: '拜占庭',
      modalHeadingPrefix: '生命值 · 已知最高',
      modalTieText: '已知唯一',
      ariaLabel: '生命值 已知最高 8130.71 拜占庭 查看名单',
      descriptionText: '有效样本 55 / 帝王可建 56',
    });
    const html55 = renderPortrait(p55);
    expect([html55.includes('各适用项样本'), html55.includes('55/56'), html55.includes('data-peak-axis="hp"')]).toEqual([false, true, true]);
    const modal55 = renderToStaticMarkup(createElement(BuildingPeakHoldersModal, { buildingZh: castle.zh, cell: hp55, currentCiv: 'Franks', onPickCiv: () => {}, onVerifyAxis: () => {}, onClose: () => {} }));
    expect([modal55.includes('生命值 · 已知最高'), modal55.includes('已知唯一')]).toEqual([true, true]);

    const p1 = makePortrait({ hp: new Map(imperialBase.entries.map((e) => [e.row.civ, e.row.civ === 'Byzantines' ? 8130.71 : null])) });
    const hp1 = p1.cells.find((c) => c.key === 'hp')!;
    expect(resolvePortraitCoverageDisplay(p1)).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePeakCellDisplay(hp1)).toEqual({ kind: 'single-sample', civZh: '拜占庭', valueText: '8130.71', secondaryText: '不排名' });
    const html1 = renderPortrait(p1);
    expect([html1.includes('1/56'), html1.includes('仅 拜占庭'), html1.includes('不排名'), html1.includes('data-peak-axis="hp"')]).toEqual([true, true, true, false]);

    const p0 = makePortrait({ hp: new Map(imperialBase.entries.map((e) => [e.row.civ, null])) });
    const hp0 = p0.cells.find((c) => c.key === 'hp')!;
    expect(resolvePortraitCoverageDisplay(p0)).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePeakCellDisplay(hp0)).toEqual({ kind: 'meta', text: '数据待核' });
    const html0 = renderPortrait(p0);
    expect([html0.includes('0/56'), html0.includes('数据待核'), html0.includes('data-peak-axis="hp"')]).toEqual([true, true, false]);

    const p56 = makePortrait();
    expect(resolvePortraitCoverageDisplay(p56)).toEqual({
      consolidated: { validCount: 56, expectedCount: 56, text: '各适用项样本 56/56' },
      showPerCell: false,
    });
    const html56 = renderPortrait(p56);
    expect([html56.includes('各适用项样本'), html56.includes('data-t="peak-cell-cov"'), html56.includes('data-peak-axis="hp"')]).toEqual([true, false, true]);

    // 2. 真实建筑与合成 3/4/5 家及不同分母合并边界（仅同分母完整 >=5 家集中）
    for (const [id, expected] of [[79, 55], [236, 18], [68, 51], [117, 54], [70, 55]] as const) {
      const b = getB(id);
      const { peakModel } = getCachedBuildingImperialPeak(CORE_CATALOG, b);
      const base = buildingBase(b);
      const view = buildBuildingPeakPortraitView({ building: b, baseStats: base, currentStats: base, singleOwnerZh: null, peakModel, treesPending: false, treesError: false });
      expect(resolvePortraitCoverageDisplay(view)).toEqual({
        consolidated: { validCount: expected, expectedCount: expected, text: `各适用项样本 ${expected}/${expected}` },
        showPerCell: false,
      });
    }
    const church = getB(1806);
    const churchView = buildBuildingPeakPortraitView({
      building: church,
      baseStats: buildingBase(church),
      currentStats: buildingBase(church),
      singleOwnerZh: null,
      peakModel: getCachedBuildingImperialPeak(CORE_CATALOG, church).peakModel,
      treesPending: false,
      treesError: false,
    });
    expect(resolvePortraitCoverageDisplay(churchView)).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePortraitCoverageDisplay(makePortrait(undefined, { treesPending: true }))).toEqual({ consolidated: null, showPerCell: false });
    expect(resolvePortraitCoverageDisplay(makePortrait(undefined, { treesError: true }))).toEqual({ consolidated: null, showPerCell: false });

    const withCount = (n: number, mutate?: (cells: typeof p56.cells) => typeof p56.cells) => {
      const baseCells = p56.cells.map((cell) => ({ ...cell, validCount: n, expectedCount: n }));
      return { mode: 'multi-civ' as const, cells: mutate ? mutate(baseCells) : baseCells };
    };
    expect(resolvePortraitCoverageDisplay(withCount(3))).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePortraitCoverageDisplay(withCount(4))).toEqual({ consolidated: null, showPerCell: true });
    expect(resolvePortraitCoverageDisplay(withCount(5))).toEqual({
      consolidated: { validCount: 5, expectedCount: 5, text: '各适用项样本 5/5' },
      showPerCell: false,
    });
    expect(
      resolvePortraitCoverageDisplay(
        withCount(5, (cells) => cells.map((c, idx) => (idx === 0 ? { ...c, validCount: 6, expectedCount: 6 } : c))),
      ),
    ).toEqual({ consolidated: null, showPerCell: true });
    expect(
      resolvePortraitCoverageDisplay(
        withCount(5, (cells) =>
          cells.map((c, idx) => (idx === 3 ? { ...c, applicable: false, refStatus: 'not-applicable', validCount: 0, expectedCount: 9 } : c)),
        ),
      ),
    ).toEqual({
      consolidated: { validCount: 5, expectedCount: 5, text: '各适用项样本 5/5' },
      showPerCell: false,
    });

    // 3. 部分有效并列：有效样本全部同值只写实际并列家数，不写「全部并列」
    const partialGar = makePortrait({ gar: new Map([['Franks', null]]) }).cells.find((c) => c.key === 'gar')!;
    expect([partialGar.refStatus, partialGar.allTied, partialGar.holders.length]).toEqual(['partial', true, 55]);
    expect(resolvePeakCellDisplay(partialGar)).toMatchObject({
      kind: 'trigger',
      metricLabel: '已知最高',
      sourceText: '55 家并列',
      modalTieText: '55 家并列',
    });
    const partialMa = makePortrait({ ma: new Map([['Aztecs', null]]) }).cells.find((c) => c.key === 'ma')!;
    expect(resolvePeakCellDisplay(partialMa)).toMatchObject({
      kind: 'trigger',
      metricLabel: '已知最高',
      sourceText: '30 家并列',
      modalTieText: '30 家并列',
    });

    // 4. 峰值 0 与 -1：可查名单、无雷达比例、完整样本仍可集中
    const zeroMaPortrait = makePortrait({ ma: new Map(imperialBase.entries.map((e) => [e.row.civ, 0])) });
    const zeroMa = zeroMaPortrait.cells.find((c) => c.key === 'ma')!;
    expect([zeroMa.refStatus, zeroMa.canOpenHolders, zeroMa.ratio]).toEqual(['zero-peak', true, null]);
    expect(resolvePeakCellDisplay(zeroMa)).toMatchObject({ kind: 'trigger', metricLabel: '峰值', valueText: '0', sourceText: '全部并列' });
    expect(resolvePortraitCoverageDisplay(zeroMaPortrait).consolidated?.text).toBe('各适用项样本 56/56');

    const negMaPortrait = makePortrait({ ma: new Map(imperialBase.entries.map((e) => [e.row.civ, -1])) });
    const negMa = negMaPortrait.cells.find((c) => c.key === 'ma')!;
    expect([negMa.refStatus, negMa.canOpenHolders, negMa.ratio]).toEqual(['signed-only', true, null]);
    expect(resolvePeakCellDisplay(negMa)).toMatchObject({ kind: 'trigger', metricLabel: '峰值', valueText: '−1', sourceText: '全部并列' });
    expect(resolvePortraitCoverageDisplay(negMaPortrait).consolidated?.text).toBe('各适用项样本 56/56');

    // 5. 缺基础/缺当前差额断言
    const missingBase = makePortrait(undefined, { base: { ...baseStats, hp: Number.NaN } }).cells.find((c) => c.key === 'hp')!;
    expect([missingBase.currentText, missingBase.deltaValue, missingBase.deltaText]).toEqual(['7027.68', null, null]);
    const missingCurrent = makePortrait(undefined, { current: { ...franksFull, hp: Number.NaN } }).cells.find((c) => c.key === 'hp')!;
    expect([missingCurrent.currentText, missingCurrent.deltaValue, missingCurrent.deltaText]).toEqual(['数据待核', null, null]);
    const lowerCurrent = makePortrait(undefined, { current: { ...franksFull, hp: 4200 } }).cells.find((c) => c.key === 'hp')!;
    expect([lowerCurrent.deltaValue, lowerCurrent.deltaText]).toEqual([-600, '−600']);
  });

  it('统一分享卡语义、按钮主次类与科技页头去重契约', () => {
    const shareHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/building/82'] },
        createElement(ShareImage, { title: '城堡', stats: [['生命值', '4800']], note: '基础属性', embedded: true, describedBy: 'b-desc' }),
      ),
    );
    expect(shareHtml).toContain('class="share-image"');
    expect(shareHtml.startsWith('<div class="share-image">')).toBe(true);
    expect(shareHtml).toContain('class="btn btn-primary"');
    expect(shareHtml).toContain('class="btn btn-secondary"');
    expect(shareHtml).toContain('aria-describedby="b-desc"');

    const duelHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/duel'] }, createElement(DuelShareImage, { title: '游侠 vs 戟兵', stats: [['胜者', '游侠']], note: '战报', mode: 'sim2d' })),
    );
    expect(duelHtml).toContain('class="btn btn-primary"');
    expect(duelHtml).toContain('class="btn btn-secondary"');
    expect(duelHtml).toContain('图片记录本局终局');

    const castle = getB(82);
    const castleBase = buildingBase(castle);
    const castlePortrait = buildBuildingPeakPortraitView({ building: castle, baseStats: castleBase, currentStats: castleBase, singleOwnerZh: null, peakModel: null, treesPending: false, treesError: false });
    const bShareHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/building/82'] }, createElement(BuildingDetailShareCard, { b: castle, civZh: null, age: 3, profile: 'base', selectedTechCount: 0, surface: 'overview', portrait: castlePortrait })),
    );
    expect(bShareHtml).toContain('role="region"');
    expect(bShareHtml).toContain('aria-labelledby="building-share-title"');
    expect(bShareHtml).toContain('分享城堡资料');
    expect(bShareHtml).toContain('复制页面链接');
    expect(bShareHtml).toContain('不保存临时搜索词');
    expect(bShareHtml).toContain('aria-describedby="building-share-desc"');

    const paladin = CORE.unitById[569]!;
    const uShareHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/unit/569'] }, createElement(UnitDetailShareCard, { u: paladin, civZh: null, mode: 'base', activeAge: 4, selectedTechCount: 0, archetypeZh: null, portraitView: null })),
    );
    expect(uShareHtml).toContain('aria-labelledby="unit-share-title"');
    expect(uShareHtml).toContain('分享游侠资料');
    expect(uShareHtml).toContain('复制页面链接');
    expect(uShareHtml).toContain('详情链接不保存 PK 对手。分享对局请前往单位 PK。');
    expect(uShareHtml).toContain('aria-describedby="unit-share-desc"');

    const loom = CORE.techById[22]!;
    const tHeroHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/tech/22'] },
        createElement(TechHeroCard, { tech: loom, building: CORE.buildingById[loom.b], aliases: [], entries: [], validCivCount: 55, totalCivCount: 56, originTreeCiv: undefined, selectedCiv: '' }),
      ),
    );
    expect(tHeroHtml).not.toContain('复制链接');
    expect(tHeroHtml).toContain('目录费用与基础时长');

    const tShareClean = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/tech/22'] },
        createElement(TechDetailShareCard, { tech: loom, entries: [], validCivCount: 55, totalCivCount: 56, hasQueryError: false, cleanShareSearch: '', simResult: null }),
      ),
    );
    expect(tShareClean).toContain('分享织布机资料');
    expect(tShareClean).toContain('data-share-mode="catalog"');
    expect(tShareClean).not.toContain('链接已排除无效条件。');

    const tShareErr = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/tech/22?age=9&civ=Franks'] },
        createElement(TechDetailShareCard, { tech: loom, entries: [], validCivCount: 55, totalCivCount: 56, hasQueryError: true, cleanShareSearch: '?civ=Franks', simResult: null }),
      ),
    );
    expect(tShareErr).toContain('链接已排除无效条件。');
    expect(tShareErr).toContain('aria-describedby="tech-share-desc"');

    const franks = civByEn('Franks')!;
    const cShareHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/civ/Franks'] }, createElement(CivDetailShareCard, { civ: franks })),
    );
    expect(cShareHtml).toContain('data-testid="civ-share-card"');
    expect(cShareHtml).toContain('role="region"');
    expect(cShareHtml).toContain('aria-labelledby="civ-share-title"');
    expect(cShareHtml).toContain('分享法兰克资料');
  });
});
