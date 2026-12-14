import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { loadTrees } from '../../src/data';
import {
  buildUnitCatalog,
  readUnitCatalogQuery,
  unitBatchCostInfo,
  writeUnitCatalogQuery,
} from '../../src/features/units/logic/unitCatalog';
import { evaluateUnitPreviewTools } from '../../src/features/units/logic/unitPreviewTools';
import {
  buildBuildingCatalog,
  readBuildingCatalogQuery,
  writeBuildingCatalogQuery,
} from '../../src/features/buildings/logic/buildingCatalog';
import { evaluateBuildingPreviewTools } from '../../src/features/buildings/logic/buildingPreviewTools';
import {
  buildTechCatalog,
  readTechCatalogQuery,
  writeTechCatalogQuery,
} from '../../src/features/techs/logic/techCatalog';
import { evaluateTechPreviewTools } from '../../src/features/techs/logic/techPreviewTools';
import {
  captureEntityReturnSnapshot,
  consumeEntityReturnSnapshot,
  makeEntityReturnState,
  readEntityReturnSnapshots,
  readLiveEntityBreadcrumbReturn,
  resolveEntityReturnRequest,
} from '../../src/shared/utils/entityCatalogReturn';

const trees = await loadTrees();

describe('#2239 单位目录筛选、排序、兵阶与带参工具资格', () => {
  it('163 系列计数、骑士四项排序口径、帝王 25->554 切档、图皮 2579 与战车分列', () => {
    const full = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams()).query);
    expect(full.total).toBe(163);
    expect(full.items).toHaveLength(163);

    const defKnights = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士')).query);
    expect(defKnights.items.map((x) => x.u.id)).toEqual([38, 283, 569, 25]);

    const hpKnights = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&sort=hp')).query);
    expect(hpKnights.items.map((x) => x.u.id)).toEqual([569, 283, 38, 25]);

    const costKnights = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&sort=cost')).query);
    expect(costKnights.items.map((x) => x.u.id)).toEqual([25, 38, 283, 569]);

    const impKnights = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&age=4')).query);
    expect(impKnights.items.map((x) => x.u.id)).toEqual([283, 569, 554]);
    const tkImp = impKnights.items.find((x) => x.familyId === '25')!;
    expect(tkImp.u.id).toBe(554);
    expect(tkImp.tiers.find((t) => t.tierKey === 'normal')?.matched).toBe(false);
    expect(tkImp.tiers.find((t) => t.tierKey === 'normal')?.excludedReasons.join('、')).toContain('时代');

    const darkKnights = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&age=1')).query);
    expect(darkKnights.items).toHaveLength(0);

    const castleCost = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=骑士&age=3&sort=cost')).query);
    expect(castleCost.items.map((x) => x.u.id)).toEqual([25, 38]);

    const tupi = CORE.unitById[2579]!;
    expect(unitBatchCostInfo(tupi)).toEqual({ kind: 'value', total: 85 });

    const merc = CORE.unitById[1260]!;
    expect(unitBatchCostInfo(merc)).toEqual({ kind: 'free-summon', total: null });

    const chariots = buildUnitCatalog(CORE, readUnitCatalogQuery(new URLSearchParams('q=战车')).query);
    expect(chariots.items.map((x) => x.u.id)).toEqual(expect.arrayContaining([1759, 1962]));
  });

  it('骑士 38 试算、模拟器、PK 冲突与条顿骑士合法对战；1260 雇佣召唤禁发生产与等资源 PK', () => {
    const knight = CORE.unitById[38]!;
    const trialRes = evaluateUnitPreviewTools({
      unit: knight,
      core: CORE,
      trees,
      treesPending: false,
      treesError: false,
      filterCiv: '',
      filterAge: '',
      pickedCiv: '',
      pickedAge: '',
      pickedOppId: null,
      pickedOppCiv: '',
    });
    expect(trialRes.guidanceNote).toBe('生产和总价以法兰克试算。模拟器和单位 PK 需先选文明。');
    expect(trialRes.production.ready).toBe(true);
    expect(trialRes.production.productionHref).toBe('/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1');
    expect(trialRes.production.trainTotalHref).toBe('/production?mode=train-total&civ=Franks&age=3&units=38%3A1');
    expect(trialRes.simulator.ready).toBe(false);
    expect(trialRes.duel.ready).toBe(false);

    const conflictDuel = evaluateUnitPreviewTools({
      unit: knight,
      core: CORE,
      trees,
      treesPending: false,
      treesError: false,
      filterCiv: '',
      filterAge: '3',
      pickedCiv: 'Franks',
      pickedAge: '',
      pickedOppId: null,
      pickedOppCiv: '',
    });
    expect(conflictDuel.simulator.ready).toBe(true);
    expect(conflictDuel.simulator.href).toBe('/simulator?u=38&civ=Franks&age=3&techs=');
    expect(conflictDuel.duel.ready).toBe(false);
    expect(conflictDuel.duel.note).toContain('参照时代为帝王时代');

    const validDuel = evaluateUnitPreviewTools({
      unit: knight,
      core: CORE,
      trees,
      treesPending: false,
      treesError: false,
      filterCiv: '',
      filterAge: '3',
      pickedCiv: 'Franks',
      pickedAge: '',
      pickedOppId: 25,
      pickedOppCiv: 'Teutons',
    });
    expect(validDuel.duel.ready).toBe(true);
    expect(validDuel.duel.href).toBe('/duel?a=38.Franks.3.c&b=25.Teutons.3.c&m=r&bud=3000');

    const tupiTools = evaluateUnitPreviewTools({
      unit: CORE.unitById[2579]!,
      core: CORE,
      trees,
      treesPending: false,
      treesError: false,
      filterCiv: '',
      filterAge: '',
      pickedCiv: '',
      pickedAge: '',
      pickedOppId: null,
      pickedOppCiv: '',
    });
    expect(tupiTools.production.ready).toBe(true);
    expect(tupiTools.production.trainTotalHref).toContain('units=2579%3A2');

    const mercTools = evaluateUnitPreviewTools({
      unit: CORE.unitById[1260]!,
      core: CORE,
      trees,
      treesPending: false,
      treesError: false,
      filterCiv: '',
      filterAge: '',
      pickedCiv: '',
      pickedAge: '',
      pickedOppId: null,
      pickedOppCiv: '',
    });
    expect(mercTools.isFreeSummon).toBe(true);
    expect(mercTools.production.productionHref).toBeNull();
    expect(mercTools.duel.href).toBeNull();
  });

  it('单位 URL 校验：识别重复与无效参数，排序无效不阻断合法筛选', () => {
    const parsed = readUnitCatalogQuery(new URLSearchParams('age=3&age=2&civ=UnknownCiv&sort=bogus'));
    expect(parsed.hasInvalidFilters).toBe(true);
    expect(parsed.invalidParams.map((p) => p.label)).toEqual(['可用文明无效 · UnknownCiv', '时代重复 · 3、2']);
    expect(parsed.sortInvalid).toBe(true);
    expect(writeUnitCatalogQuery({ q: ' 骑士 ', civ: '', role: '', age: '3', type: '', dlc: '', sort: 'cost' }).toString()).toBe(
      'q=%E9%AA%91%E5%A3%AB&age=3&sort=cost',
    );
  });
});

describe('#2239 建筑目录筛选、排序、清单与工具资格', () => {
  it('38 座建筑、produces=1/0（13/25）、生命同值 82 在 276 前、时代晚到早 235/236/276', () => {
    const all = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams()).query);
    expect(all.total).toBe(38);
    expect(all.items).toHaveLength(38);

    const prod1 = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('produces=1&sort=hp')).query);
    expect(prod1.items).toHaveLength(13);
    expect(prod1.items[0]?.b.id).toBe(82);

    const prod0 = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('produces=0')).query);
    expect(prod0.items).toHaveLength(25);

    const byHp = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('sort=hp')).query);
    expect(byHp.items.slice(0, 2).map((x) => x.b.id)).toEqual([82, 276]);

    const byAge = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams('sort=age')).query);
    expect(byAge.items.slice(0, 3).map((x) => x.b.id)).toEqual([235, 236, 276]);
    expect(writeBuildingCatalogQuery({ q: '', type: '', age: '', produces: '1', dlc: '', sort: 'hp' }).toString()).toBe('produces=1&sort=hp');
  });

  it('马厩 18/2 与法兰克 5/1、施工与驻军回血；养鱼场 199 限制；城镇中心 109 首座 150 秒', () => {
    const stableEntry = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams()).query).items.find((x) => x.b.id === 101)!;
    const stableNoCiv = evaluateBuildingPreviewTools({
      entry: stableEntry,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      tcChoice: null,
    });
    expect(stableNoCiv.productionRoster.title).toBe('生产 · 全文明 18');
    expect(stableNoCiv.researchRoster.title).toBe('研究 · 全文明 2');
    expect(stableNoCiv.construction.ready).toBe(false);

    const stableFranks = evaluateBuildingPreviewTools({
      entry: stableEntry,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: 'Franks',
      pickedAge: '',
      tcChoice: null,
    });
    expect(stableFranks.productionRoster.title).toBe('生产 · 法兰克 5 / 全文明 18');
    expect(stableFranks.researchRoster.title).toBe('研究 · 法兰克 1 / 全文明 2');
    expect(stableFranks.construction.ready).toBe(true);
    expect(stableFranks.construction.href).toContain('building=101');
    expect(stableFranks.construction.href).toContain('civ=Franks');
    expect(stableFranks.construction.href).toContain('age=2');
    expect(stableFranks.healing.ready).toBe(true);
    expect(stableFranks.healing.href).toBe('/garrison-healing?from=building&b=101&civ=Franks');
    expect(stableFranks.healing.summary).toContain('城堡时代');

    const fishEntry = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams()).query).items.find((x) => x.b.id === 199)!;
    const fishTools = evaluateBuildingPreviewTools({
      entry: fishEntry,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: 'Franks',
      pickedAge: '',
      tcChoice: null,
    });
    expect(fishTools.construction.isFishTrap).toBe(true);
    expect(fishTools.construction.href).toBeNull();
    expect(fishTools.construction.note).toBe('养鱼场由渔船建造，不支持村民施工。');

    const tcEntry = buildBuildingCatalog(CORE, readBuildingCatalogQuery(new URLSearchParams()).query).items.find((x) => x.b.id === 109)!;
    const tcUnpicked = evaluateBuildingPreviewTools({
      entry: tcEntry,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: 'Franks',
      pickedAge: '1',
      tcChoice: null,
    });
    expect(tcUnpicked.construction.ready).toBe(false);
    expect(tcUnpicked.construction.note).toBe('请确认这是首座城镇中心，还是额外一座。');

    const tcFirst = evaluateBuildingPreviewTools({
      entry: tcEntry,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: 'Franks',
      pickedAge: '1',
      tcChoice: 'first',
    });
    expect(tcFirst.construction.ready).toBe(true);
    expect(tcFirst.construction.summary).toBe('首座 · 基准 150 秒');
    expect(tcFirst.construction.href).toContain('tc=0');
  });
});

describe('#2239 科技目录筛选、排序、主研究建筑与经济科技收益', () => {
  it('199 项科技、时长首项 408、文明数首项 315、伐木场 562 时长序 202/203/221、building=50 无效', () => {
    const validIds = new Set(buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams(), null).query).buildingIds);
    expect([...validIds]).toEqual([82, 12, 45, 68, 84, 87, 101, 103, 104, 109, 209, 562, 584]);

    const invalid50 = readTechCatalogQuery(new URLSearchParams('building=50'), validIds);
    expect(invalid50.hasInvalidFilters).toBe(true);
    expect(invalid50.invalidParams[0]?.label).toBe('主研究建筑无效 · 50');

    const byTime = buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('sort=time'), validIds).query);
    expect(byTime.total).toBe(199);
    expect(byTime.items[0]?.id).toBe(408);

    const byCivs = buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('sort=civs'), validIds).query);
    expect(byCivs.items[0]?.id).toBe(315);

    const lumber = buildTechCatalog(CORE, readTechCatalogQuery(new URLSearchParams('building=562&sort=time'), validIds).query);
    expect(lumber.items.map((t) => [t.id, t.rt])).toEqual([
      [202, 25],
      [203, 50],
      [221, 100],
    ]);
    expect(writeTechCatalogQuery({ q: '', type: '', age: '', building: '562', release: '', sort: 'time' }).toString()).toBe(
      'building=562&sort=time',
    );
  });

  it('双刃斧 202 拜占庭试算与缅甸免费拦截、弓锯 203 前置勾选、血统 435 作用对象 45 组、756 无收益入口', () => {
    const axe = evaluateTechPreviewTools({
      tech: CORE.techById[202]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      checkedPrereqs: new Set(),
    });
    expect(axe.payoff.ready).toBe(true);
    expect(axe.payoff.href).toBe('/eco-payoff?civ=Byzantines&target=202&age=2');

    const burmeseAxe = evaluateTechPreviewTools({
      tech: CORE.techById[202]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: 'Burmese',
      pickedAge: '',
      checkedPrereqs: new Set(),
    });
    expect(burmeseAxe.payoff.ready).toBe(false);
    expect(burmeseAxe.payoff.note).toBe('该文明免费获得这项科技，无需计算回本。');

    const bowSawUnchecked = evaluateTechPreviewTools({
      tech: CORE.techById[203]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      checkedPrereqs: new Set(),
    });
    expect(bowSawUnchecked.payoff.ready).toBe(false);
    expect(bowSawUnchecked.payoff.href).toBeNull();
    expect(bowSawUnchecked.payoff.note).toBe('请先确认已研究前置科技。');

    const bowSawChecked = evaluateTechPreviewTools({
      tech: CORE.techById[203]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      checkedPrereqs: new Set([202]),
    });
    expect(bowSawChecked.payoff.ready).toBe(true);
    expect(bowSawChecked.payoff.href).toBe('/eco-payoff?civ=Byzantines&target=203&age=3&known=202');

    const crusade = evaluateTechPreviewTools({
      tech: CORE.techById[756]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      checkedPrereqs: new Set(),
    });
    expect(crusade.payoff.supported).toBe(false);
    expect(crusade.payoff.href).toBeNull();

    const bloodlines = evaluateTechPreviewTools({
      tech: CORE.techById[435]!,
      core: CORE,
      trees,
      treesError: false,
      pickedCiv: '',
      pickedAge: '',
      checkedPrereqs: new Set(),
    });
    expect(bloodlines.affectedGroupCount).toBe(45);
    expect(bloodlines.affectsHref).toBe('/tech/435?tab=affects');
  });
});

describe('#2239 共享回程快照匹配与一次性消费', () => {
  it('支持站内面包屑 PUSH 返回与浏览器 POP 后退，且消费后不重复触发', () => {
    const snap = captureEntityReturnSnapshot({
      id: 'tok-2239-u',
      sourceKey: 'tok-2239-u',
      sourceIdx: 3,
      catalog: 'units',
      search: 'q=%E9%AA%91%E5%A3%AB&age=3',
      entityId: '25',
      actualUnitId: 554,
      listView: 'compact',
      scrollY: 120,
      cardTop: 280,
      viewportWidth: 1280,
      viewportHeight: 900,
    });
    const state = makeEntityReturnState({ originId: snap.id, catalog: 'units', entityId: '25', actualUnitId: 554 });
    const crumb = readLiveEntityBreadcrumbReturn(state, '/units');
    expect(crumb?.to).toBe('/units?q=%E9%AA%91%E5%A3%AB&age=3');

    const pushReq = resolveEntityReturnRequest({
      catalog: 'units',
      state,
      navigationType: 'PUSH',
      locationKey: 'k1',
      locationSearch: '?q=%E9%AA%91%E5%A3%AB&age=3',
      sourceKey: null,
      sourceIdx: -1,
      snapshots: readEntityReturnSnapshots(),
    });
    expect(pushReq?.entityId).toBe('25');
    expect(pushReq?.actualUnitId).toBe(554);

    const popReq = resolveEntityReturnRequest({
      catalog: 'units',
      state: null,
      navigationType: 'POP',
      locationKey: 'k2',
      locationSearch: '?q=%E9%AA%91%E5%A3%AB&age=3',
      sourceKey: 'tok-2239-u',
      sourceIdx: 3,
      snapshots: readEntityReturnSnapshots(),
    });
    expect(popReq?.source).toBe('pop');

    consumeEntityReturnSnapshot(snap.id);
    expect(readLiveEntityBreadcrumbReturn(state, '/units')).toBeNull();
  });
});
