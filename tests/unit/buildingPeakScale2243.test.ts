import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { buildBuildingCivRankBase } from '../../src/domain/buildingCivRank';
import {
  buildBuildingConditionPatch,
  defaultHasTownCenterForAge,
  resolveBuildingCondition,
  resolveBuildingConstructionPlan,
  summarizeBuildingResearch,
} from '../../src/domain/buildingConditionState';
import { buildBuildingPeakPortraitView, buildBuildingRingRadarSegments } from '../../src/domain/buildingPeakPortraitView';
import {
  BUILDING_PEAK_AXIS_ORDER,
  buildBuildingImperialPeakModel,
  getCachedBuildingImperialPeak,
  quantizeBuildingPeakAxis,
} from '../../src/domain/buildingPeakScale';
import { buildingBase } from '../../src/domain/buildingSim';
import { costSum } from '../../src/domain/duel';
import { calculateGeneralGarrison, retainLegalGarrisonConfig } from '../../src/domain/garrisonGeneral';
import { healingLink, resolveBuildingHealingHandoff } from '../../src/domain/garrisonHealing';
import type { Trees } from '../../src/domain/types';
import BuildingDetail from '../../src/features/buildings/components/BuildingDetail';
import ShareImage from '../../src/shared/ui/ShareImage';

let parseImportsFn: (absFile: string, text?: string) => { spec: string; to: string | null; typeOnly: boolean; dynamic: boolean }[];

let core: Core;
let trees: Trees;

beforeAll(async () => {
  core = await loadCore();
  trees = await loadTrees();
  const layersMod = (await import('../../scripts/' + 'check-layers.mjs')) as {
    parseImports: (absFile: string, text?: string) => { spec: string; to: string | null; typeOnly: boolean; dynamic: boolean }[];
  };
  parseImportsFn = layersMod.parseImports;
});

const getBuilding = (id: number) => {
  const b = core.buildingById[id];
  if (!b) throw new Error(`Missing building ${id}`);
  return b;
};

describe('建筑详情七轴文明峰值引擎全量守恒', () => {
  it('覆盖全库 38 座建筑、32 座多文明 1,471 行、6 座单文明、224 轴槽位与 5 种环形拓扑', () => {
    expect(core.buildings).toHaveLength(38);

    let ownershipTotal = 0;
    let multiCivRows = 0;
    const singleCivIds: number[] = [];
    let applicableSlots = 0;
    let notApplicableSlots = 0;
    let plottableSlots = 0;
    let unplottableApplicableSlots = 0;
    let uniquePeakAxes = 0;
    let multiTieAxes = 0;
    let allTiedAxes = 0;
    const underThreePlottable: number[] = [];

    const sevenAxisIds: number[] = [];
    const fiveAxisIds: number[] = [];
    const fourAxisContinuousIds: number[] = [];
    const houseTopoIds: number[] = [];

    for (const b of core.buildings) {
      const uniqueCivs = [...new Set(b.civs)];
      ownershipTotal += uniqueCivs.length;
      if (uniqueCivs.length === 1) {
        singleCivIds.push(b.id);
        const { peakModel } = getCachedBuildingImperialPeak({ core, trees }, b);
        expect(peakModel.mode).toBe('single-civ');
        continue;
      }

      const { imperialBase, peakModel } = getCachedBuildingImperialPeak({ core, trees }, b);
      expect(imperialBase.totalCivCount).toBe(uniqueCivs.length);
      expect(peakModel.mode).toBe('multi-civ');
      multiCivRows += imperialBase.entries.length;

      const baseStats = buildingBase(b);
      const portrait = buildBuildingPeakPortraitView({
        building: b,
        baseStats,
        currentStats: baseStats,
        singleOwnerZh: null,
        peakModel,
        treesPending: false,
        treesError: false,
      });

      for (const key of BUILDING_PEAK_AXIS_ORDER) {
        const ref = peakModel.axes[key];
        const cell = portrait.cells.find((c) => c.key === key)!;
        if (!ref.applicable) {
          notApplicableSlots++;
          continue;
        }
        applicableSlots++;
        if (cell.ratio !== null) plottableSlots++;
        else unplottableApplicableSlots++;
        if (ref.allTied) allTiedAxes++;
        else if (ref.holders.length === 1) uniquePeakAxes++;
        else multiTieAxes++;
      }

      if (portrait.geometry.plottableCount < 3) {
        underThreePlottable.push(b.id);
        expect(portrait.geometry.canRenderPolygon).toBe(false);
        expect(portrait.geometry.currentSegments).toEqual([]);
      } else if (portrait.geometry.plottableCount === 7) {
        sevenAxisIds.push(b.id);
        expect(portrait.geometry.currentSegments).toHaveLength(1);
        expect(portrait.geometry.currentSegments[0]!.closed).toBe(true);
        expect(portrait.geometry.currentSegments[0]!.axisIndices).toEqual([0, 1, 2, 3, 4, 5, 6]);
      } else if (b.id === 70) {
        houseTopoIds.push(b.id);
        expect(portrait.geometry.currentSegments).toHaveLength(1);
        expect(portrait.geometry.currentSegments[0]!.closed).toBe(false);
        expect(portrait.geometry.currentSegments[0]!.axisIndices).toEqual([5, 6, 0]);
        expect(portrait.geometry.vertices[2]!.key).toBe('pa');
        expect(portrait.geometry.vertices[2]!.plottable).toBe(true);
      } else if (portrait.geometry.plottableCount === 5) {
        fiveAxisIds.push(b.id);
        expect(portrait.geometry.currentSegments).toHaveLength(1);
        expect(portrait.geometry.currentSegments[0]!.closed).toBe(false);
        expect(portrait.geometry.currentSegments[0]!.axisIndices).toEqual([5, 6, 0, 1, 2]);
      } else if (portrait.geometry.plottableCount === 4) {
        fourAxisContinuousIds.push(b.id);
        expect(portrait.geometry.currentSegments).toHaveLength(1);
        expect(portrait.geometry.currentSegments[0]!.closed).toBe(false);
        expect(portrait.geometry.currentSegments[0]!.axisIndices).toEqual([6, 0, 1, 2]);
      }
    }

    expect(ownershipTotal).toBe(1477);
    expect(multiCivRows).toBe(1471);
    expect(singleCivIds.sort((a, b) => a - b)).toEqual([1021, 1189, 1251, 1665, 1734, 1889]);
    expect(applicableSlots).toBe(159);
    expect(notApplicableSlots).toBe(65);
    expect(plottableSlots).toBe(152);
    expect(unplottableApplicableSlots).toBe(7);
    expect(uniquePeakAxes).toBe(65);
    expect(multiTieAxes).toBe(46);
    expect(allTiedAxes).toBe(48);
    expect(underThreePlottable.sort((a, b) => a - b)).toEqual([50, 487, 792]);
    expect(sevenAxisIds.sort((a, b) => a - b)).toEqual([79, 82, 109, 234, 235, 236, 1806]);
    expect(fiveAxisIds).toHaveLength(9);
    expect(fourAxisContinuousIds).toHaveLength(12);
    expect(houseTopoIds).toEqual([70]);
  });

  it('校验城镇中心 109 七轴峰值、不列颠造价/施工/首座与驻军红线', () => {
    const tc = getBuilding(109);
    const { peakModel } = getCachedBuildingImperialPeak({ core, trees }, tc);
    expect(peakModel.expectedCount).toBe(56);
    expect(peakModel.axes.hp.peak).toBe(5808);
    expect(peakModel.axes.hp.holders.map((h) => h.civ)).toEqual(['Persians']);
    expect(peakModel.axes.ma.peak).toBe(5);
    expect(peakModel.axes.ma.holders).toHaveLength(30);
    expect(peakModel.axes.pa.peak).toBe(7);
    expect(peakModel.axes.pa.holders).toHaveLength(30);
    expect(peakModel.axes.atk.peak).toBe(11);
    expect(peakModel.axes.atk.holders.map((h) => h.civ)).toEqual(['Georgians']);
    expect(peakModel.axes.rng.peak).toBe(9);
    expect(peakModel.axes.rng.holders.map((h) => h.civ)).toEqual(['Lithuanians']);
    expect(peakModel.axes.gar.peak).toBe(25);
    expect(peakModel.axes.gar.holders.map((h) => h.civ)).toEqual(['Teutons']);
    expect(peakModel.axes.los.peak).toBe(26);
    expect(peakModel.axes.los.holders.map((h) => h.civ)).toEqual(['Chinese']);

    const chineseFull = resolveBuildingCondition({ core, trees, building: tc, search: '?civ=Chinese&age=4&profile=full', surface: 'overview' });
    const chinesePortrait = buildBuildingPeakPortraitView({
      building: tc,
      baseStats: buildingBase(tc),
      currentStats: chineseFull.currentStats!,
      singleOwnerZh: null,
      peakModel,
      treesPending: false,
      treesError: false,
    });
    expect(chinesePortrait.cells.find((c) => c.key === 'los')!.deltaText).toBe('+18');

    const britDark = resolveBuildingCondition({ core, trees, building: tc, search: '?civ=Britons&age=1', surface: 'overview' });
    expect(costSum(britDark.effectiveCost!.cost)).toBe(375);
    const britDarkPlan = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: tc,
      civ: 'Britons',
      age: 1,
      selectedTechIds: [],
    });
    expect(britDarkPlan.status).toBe('ready');
    expect(britDarkPlan.isStartTownCenter).toBe(true);
    expect(britDarkPlan.href).toContain('tc=0');
    expect(britDarkPlan.singleSeconds).toBe(150);
    expect(britDarkPlan.fourBuilderSeconds).toBe(75);

    const darkRank = buildBuildingCivRankBase({ core, trees }, tc, 1);
    expect(darkRank.entries).toHaveLength(56);
    expect(darkRank.entries.every((e) => e.row.bt !== null)).toBe(true);

    const feudalRank = buildBuildingCivRankBase({ core, trees }, tc, 2);
    const validFeudal = feudalRank.entries.filter((e) => e.row.bt !== null);
    expect(validFeudal).toHaveLength(1);
    expect(validFeudal[0]!.row.civ).toBe('Cumans');
    expect(validFeudal[0]!.row.bt!).toBeCloseTo(270, 2);

    const britFeudalBlocked = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: tc,
      civ: 'Britons',
      age: 2,
      selectedTechIds: [],
    });
    expect(britFeudalBlocked.status).toBe('tc-feudal-blocked');

    const britCastle = resolveBuildingCondition({ core, trees, building: tc, search: '?civ=Britons&age=3', surface: 'overview' });
    expect(britCastle.effectiveCost!.cost.Wood).toBe(137.5);
    expect(britCastle.effectiveCost!.cost.Stone).toBe(100);
    expect(costSum(britCastle.effectiveCost!.cost)).toBe(237.5);
    const britCastlePlan = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: tc,
      civ: 'Britons',
      age: 3,
      selectedTechIds: [],
    });
    expect(britCastlePlan.status).toBe('ready');
    expect(britCastlePlan.fourBuilderSeconds).toBe(75);
    expect(britCastlePlan.fourBuilderVillagerSeconds).toBe(300);
    expect(britCastlePlan.href).toContain('building=109&civ=Britons&age=3&techs=&builders=4&baseline=1&tc=1');

    const britCastleCrane = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: tc,
      civ: 'Britons',
      age: 3,
      selectedTechIds: [54],
    });
    expect(britCastleCrane.status).toBe('ready');
    expect(britCastleCrane.singleSeconds!).toBeCloseTo(125, 2);
    expect(britCastleCrane.fourBuilderSeconds!).toBeCloseTo(62.5, 2);
    expect(britCastleCrane.fourBuilderVillagerSeconds!).toBeCloseTo(250, 1);

    const gar0 = calculateGeneralGarrison({ core, trees }, tc, { civ: 'Britons', age: 3, techs: [], rows: [{ unitId: 83, count: '0', entry: 'enter' }] });
    const gar1 = calculateGeneralGarrison({ core, trees }, tc, { civ: 'Britons', age: 3, techs: [], rows: [{ unitId: 83, count: '1', entry: 'enter' }] });
    expect(gar0.totalProjectiles).toBe(0);
    expect(gar1.totalProjectiles).toBe(1);
    expect(britCastle.currentStats!.atk).toBe(5);
  });

  it('校验城堡 82、房屋 70、船坞 45、城楼 1665、磨坊 68、聚落 2556、强化教堂 1806、养鱼场 199 与攻城武器厂 49', () => {
    const castle = getBuilding(82);
    const { peakModel: castlePeak } = getCachedBuildingImperialPeak({ core, trees }, castle);
    expect(castlePeak.axes.hp.peak).toBe(8130.71);
    expect(castlePeak.axes.hp.holders.map((h) => h.civ)).toEqual(['Byzantines']);
    expect(castlePeak.axes.gar.peak).toBe(20);
    expect(castlePeak.axes.gar.allTied).toBe(true);
    expect(castlePeak.axes.gar.holders).toHaveLength(56);
    expect(castlePeak.axes.los.peak).toBe(24);
    expect(castlePeak.axes.los.holders.map((h) => h.civ)).toEqual(['Teutons']);

    const slavCastle = resolveBuildingCondition({ core, trees, building: castle, search: '?civ=Slavs&age=4&profile=custom&techs=455', surface: 'overview' });
    expect(slavCastle.effectiveCost!.cost.Wood).toBe(260);
    expect(slavCastle.effectiveCost!.cost.Stone).toBe(390);

    const house = getBuilding(70);
    const { peakModel: housePeak } = getCachedBuildingImperialPeak({ core, trees }, house);
    expect(housePeak.expectedCount).toBe(55);
    expect(housePeak.axes.ma.status).toBe('signed-only');
    expect(housePeak.axes.ma.peak).toBe(0);
    expect(housePeak.axes.ma.holders).toHaveLength(30);
    expect(housePeak.axes.gar.peak).toBe(5);
    expect(housePeak.axes.gar.holders.map((h) => h.civ)).toEqual(['Khmer']);
    const housePortrait = buildBuildingPeakPortraitView({
      building: house,
      baseStats: buildingBase(house),
      currentStats: buildingBase(house),
      singleOwnerZh: null,
      peakModel: housePeak,
      treesPending: false,
      treesError: false,
    });
    const houseGarVertex = housePortrait.geometry.vertices.find((v) => v.key === 'gar')!;
    expect(houseGarVertex.ratio).toBe(0);
    expect(houseGarVertex.x).toBe(130);
    expect(houseGarVertex.y).toBe(120);

    const dock = getBuilding(45);
    expect(dock.atk).toBe(3);
    expect(dock.rng).toBe(6);
    expect(dock.minr).toBe(1);
    expect(dock.rof).toBe(3);
    const { peakModel: dockPeak } = getCachedBuildingImperialPeak({ core, trees }, dock);
    expect(dockPeak.axes.atk.applicable).toBe(false);
    expect(dockPeak.axes.rng.applicable).toBe(false);

    const donjon = getBuilding(1665);
    const donjonFull = resolveBuildingCondition({ core, trees, building: donjon, search: '?civ=Sicilians&age=4&profile=full', surface: 'overview' });
    expect(donjon.atk).toBe(0);
    expect(donjonFull.currentStats!.atk).toBe(12);

    expect(getCachedBuildingImperialPeak({ core, trees }, getBuilding(68)).peakModel.axes.gar.holders.map((h) => h.civ)).toEqual(['Gurjaras']);
    expect(getCachedBuildingImperialPeak({ core, trees }, getBuilding(2556)).peakModel.axes.gar.holders.map((h) => h.civ)).toEqual(['Tupi']);

    const church = getBuilding(1806);
    const churchGar = calculateGeneralGarrison({ core, trees }, church, {
      civ: 'Georgians',
      age: 3,
      techs: [],
      rows: [
        { unitId: 83, count: '1', entry: 'enter' },
        { unitId: 285, count: '1', entry: 'deposit' },
      ],
    });
    expect(churchGar.capacity).toBe(10);
    expect(churchGar.maxProjectiles).toBe(5);
    expect(churchGar.totalProjectiles).toBe(2);

    const fishTrapPlan = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: getBuilding(199),
      civ: 'Britons',
      age: 2,
      selectedTechIds: [],
    });
    expect(fishTrapPlan.status).toBe('unsupported-building');
    expect(fishTrapPlan.reason).toContain('养鱼场由渔船建造');

    const swFeudal = buildBuildingCivRankBase({ core, trees }, getBuilding(49), 2);
    expect(swFeudal.entries).toHaveLength(1);
    expect(swFeudal.entries[0]!.row.civ).toBe('Cumans');

    const stableOld = resolveBuildingHealingHandoff('?from=building&b=101&civ=Franks', { core, trees });
    expect(stableOld.kind).toBe('resolved');
    if (stableOld.kind === 'resolved') {
      expect(stableOld.config.age).toBe(3);
      expect(stableOld.config.unitId).toBe(38);
      expect(stableOld.config.targetHp).toBe('120');
    }
    const stableNew = healingLink({ core, trees }, { buildingId: 101, civ: 'Franks', age: 2 });
    expect(stableNew).toBe('/garrison-healing?hv=1&b=101&civ=Franks&age=2&u=448&entry=created&techs=&current=1&target=54');
  });

  it('校验炮塔 236 解锁前置闭包级联清洗、空满科技集往返与驻军配置保留', () => {
    const bbt = getBuilding(236);
    const spanishNeed = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: bbt,
      civ: 'Spanish',
      age: 4,
      selectedTechIds: [],
    });
    expect(spanishNeed.status).toBe('needs-shape-unlock');
    expect(spanishNeed.missingUnlockTechs.map((t) => t.id)).toEqual([47, 64]);

    const turksNeed = resolveBuildingConstructionPlan({
      core,
      trees,
      treesPending: false,
      treesError: false,
      building: bbt,
      civ: 'Turks',
      age: 4,
      selectedTechIds: [],
    });
    expect(turksNeed.status).toBe('needs-shape-unlock');
    expect(turksNeed.missingUnlockTechs.map((t) => t.id)).toEqual([64]);

    const spanishWithBoth = resolveBuildingCondition({ core, trees, building: bbt, search: '?civ=Spanish&age=4&profile=custom&techs=47,64', surface: 'sim' });
    expect(spanishWithBoth.selectedTechIds).toEqual([47, 64]);
    expect(spanishWithBoth.shapeUnlockSelectedIds).toEqual([64]);
    const research = summarizeBuildingResearch({
      core,
      simAvail: spanishWithBoth.simAvail,
      selectedTechIds: spanishWithBoth.selectedTechIds,
      shapeUnlockSelectedIds: spanishWithBoth.shapeUnlockSelectedIds,
      civ: 'Spanish',
      age: 4,
    });
    expect(research.extraUnlockQuotes.map((q) => q.id)).toEqual([64]);

    const spanishAfterDropChem = resolveBuildingCondition({ core, trees, building: bbt, search: '?civ=Spanish&age=4&profile=custom&techs=64', surface: 'sim' });
    expect(spanishAfterDropChem.selectedTechIds).toEqual([]);
    expect(spanishAfterDropChem.removedTechs.some((r) => r.id === 64)).toBe(true);

    const turksWithOnly64 = resolveBuildingCondition({ core, trees, building: bbt, search: '?civ=Turks&age=4&profile=custom&techs=64', surface: 'sim' });
    expect(turksWithOnly64.selectedTechIds).toEqual([64]);

    const farmChinese = resolveBuildingCondition({ core, trees, building: getBuilding(50), search: '?civ=Chinese&age=4&profile=full', surface: 'overview' });
    expect(farmChinese.profile).toBe('full');
    expect(farmChinese.fullTechIds).toEqual([]);
    expect(buildBuildingConditionPatch({ civ: 'Chinese', age: 4, profile: 'full' }).profile).toBe('full');

    const retained = retainLegalGarrisonConfig(
      { core, trees },
      getBuilding(109),
      { civ: 'Britons', age: 4, techs: [199, 200, 201], rows: [{ unitId: 83, count: '5', entry: 'enter' }] },
      'Britons',
      2,
    );
    expect(retained.removedAny).toBe(true);
    expect(retained.config.techs).toEqual([199]);
    expect(retained.config.rows).toHaveLength(1);
  });

  it('校验合成视野缺项、超界、-0 消除、环形扫描、静态隔离 BFS 与 Node SSR', () => {
    const tc = getBuilding(109);
    const { imperialBase } = getCachedBuildingImperialPeak({ core, trees }, tc);

    const partial = buildBuildingImperialPeakModel(tc, imperialBase, { los: new Map([['Chinese', null]]) });
    expect(partial.axes.los.status).toBe('partial');
    expect(partial.axes.los.validCount).toBe(55);
    expect(partial.axes.los.peak).toBe(22);
    expect(partial.axes.los.holders.map((h) => h.civ)).toEqual(['Lithuanians']);

    const onlyChineseMap = new Map<string, number | null>(imperialBase.entries.map((e) => [e.row.civ, e.row.civ === 'Chinese' ? 26 : null]));
    const singleSample = buildBuildingImperialPeakModel(tc, imperialBase, { los: onlyChineseMap });
    expect(singleSample.axes.los.status).toBe('single-sample');
    expect(singleSample.axes.los.validCount).toBe(1);

    const allMissingMap = new Map<string, number | null>(imperialBase.entries.map((e) => [e.row.civ, null]));
    const missing = buildBuildingImperialPeakModel(tc, imperialBase, { los: allMissingMap });
    expect(missing.axes.los.status).toBe('missing-data');
    expect(missing.axes.los.validCount).toBe(0);

    expect(Object.is(quantizeBuildingPeakAxis('ma', -0), 0)).toBe(true);
    expect(defaultHasTownCenterForAge(109, 1)).toBe(false);
    expect(defaultHasTownCenterForAge(109, 2)).toBe(true);

    const overStats = { ...buildingBase(tc), hp: 99999 };
    const overPortrait = buildBuildingPeakPortraitView({
      building: tc,
      baseStats: buildingBase(tc),
      currentStats: overStats,
      singleOwnerZh: null,
      peakModel: buildBuildingImperialPeakModel(tc, imperialBase),
      treesPending: false,
      treesError: false,
    });
    expect(overPortrait.cells.find((c) => c.key === 'hp')!.exceedsPeak).toBe(true);
    expect(overPortrait.cells.find((c) => c.key === 'hp')!.ratio).toBeNull();

    const segs = buildBuildingRingRadarSegments([[1, 1], null, [2, 2], null, null, [3, 3], [4, 4]]);
    expect(segs).toHaveLength(1);
    expect(segs[0]!.axisIndices).toEqual([5, 6, 0]);
    expect(segs[0]!.closed).toBe(false);

    // 静态依赖 BFS：概览同步模块禁止静态可达 garrisonGeneral / garrisonHealing / garrison_general.json
    const rootDir = process.cwd();
    const forbidden = new Set([
      path.resolve(rootDir, 'src/domain/garrisonGeneral.ts'),
      path.resolve(rootDir, 'src/domain/garrisonHealing.ts'),
      path.resolve(rootDir, 'data/game/garrison_general.json'),
    ]);
    const seeds = [
      'src/features/buildings/components/BuildingDetail.tsx',
      'src/features/buildings/components/BuildingCostSidebarCard.tsx',
      'src/features/buildings/components/BuildingPeakPortrait.tsx',
      'src/features/buildings/useBuildingDetailController.ts',
      'src/domain/buildingConditionState.ts',
      'src/domain/buildingPeakScale.ts',
      'src/domain/buildingPeakPortraitView.ts',
    ].map((p) => path.resolve(rootDir, p));
    const visited = new Set<string>();
    const queue = [...seeds];
    while (queue.length) {
      const file = queue.shift()!;
      if (visited.has(file)) continue;
      visited.add(file);
      expect(forbidden.has(file), `forbidden static edge reached ${file}`).toBe(false);
      let source: string;
      try {
        source = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      for (const imp of parseImportsFn(file, source)) {
        if (imp.typeOnly || imp.dynamic || !imp.spec.startsWith('.')) continue;
        const base = path.resolve(path.dirname(file), imp.spec);
        for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
          const candidate = base + ext;
          try {
            readFileSync(candidate, 'utf8');
            if (!visited.has(candidate)) queue.push(candidate);
            break;
          } catch {
            // try next
          }
        }
      }
    }

    // Node SSR 零异常与 #pop 锚点守卫
    const shareHtml = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/building/109'] },
        createElement(ShareImage, { title: '城镇中心', stats: [['生命值', '2400']], note: '基础属性' }),
      ),
    );
    expect(shareHtml).toContain('生成分享图');

    const renderRoute = (route: string) =>
      renderToStaticMarkup(
        createElement(
          MemoryRouter,
          { initialEntries: [route] },
          createElement(Routes, null, createElement(Route, { path: '/building/:id', element: createElement(BuildingDetail) })),
        ),
      );
    const tcHtml = renderRoute('/building/109');
    expect(tcHtml).toContain('id="pop"');
    const houseHtml = renderRoute('/building/70');
    expect(houseHtml).toContain('id="pop"');
    const barracksHtml = renderRoute('/building/12');
    expect(barracksHtml).not.toContain('id="pop"');
  });
});
