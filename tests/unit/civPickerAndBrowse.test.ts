import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { bonusLevel } from '../../src/domain/bonusUsage';
import { allCivBonuses } from '../../src/domain/civBonus';
import { buildCivPickerModel, enterTarget, formatCivSheetTitle } from '../../src/domain/civPickerModel';
import { parseRequirements } from '../../src/domain/civRequirements';
import { resolveFallbackUnit } from '../../src/domain/civUnitFallback';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import {
  hasInvalidUnitCombatData,
  resolveSimWorkbenchState,
  transitionToCiv,
  type SimCatalogInput,
  type SimReadyState,
} from '../../src/domain/simWorkbench';
import { hasAppliedBonusIncomingKey, markAppliedBonusIncomingKey, matchesBonusListReturn, type BonusListReturnSnapshot } from '../../src/features/bonuses/components/useBonusListReturn';
import { matchesCivToolReturn, type CivToolSnapshot } from '../../src/features/civs/components/useCivToolReturn';
import {
  browseCivs,
  browseDetailPath,
  formatRequirementError,
  hasNonCanonicalSortParam,
  readBrowseReturn,
  readBrowseSort,
  sortCivs,
  writeBrowseQuery,
} from '../../src/features/civs/logic/browse';
import {
  captureEntityReturnSnapshot,
  findEntityReturnById,
  readEntityReturnSnapshots,
  validateEntityReturnSnapshot,
} from '../../src/shared/utils/entityCatalogReturn';
import { switchSideCiv, switchSideCivWithFallback } from '../../src/features/duel/logic/duelSide';
import { jumpScrollLeft } from '../../src/features/tree/logic/layout';
import { computeTreeAxisCorrection, matchesTreeNodeReturn, type TreeNodeReturnSnapshot } from '../../src/features/tree/logic/treeReturn';
import { BonusBodyContent } from '../../src/shared/ui/BonusBody';
import { resolveCatalogSelection, transitionCatalogViewport } from '../../src/shared/utils/catalogSelection';
import { SIM_CTX as ctx, TREES as trees } from './helpers/coreContext';

const catalog: SimCatalogInput = { units: CORE.units, unitById: CORE.unitById, techById: CORE.techById, fam: CORE.fam };
const browseCtx = { units: CORE.units, techs: CORE.techs, trees };
const EXCLUDED_NON_COMBAT_IDS = new Set([83, 440, 331, 42, 1260]);
const ALL_BONUSES = allCivBonuses(civs);
const bonusById = (id: string) => ALL_BONUSES.find((b) => b.id === id)!;

describe('文明选择器双模式、五顺位自动换兵与 PK/模拟器切换', () => {
  it('248 单位 × 56 文明双池五顺位换兵遍历与代表性转换锚点', () => {
    const duelPool = CORE.units.filter((u) => u.civs.length > 0 && !isDuelExcludedUnit(u.id));
    const simPool = CORE.units.filter((u) => u.civs.length > 0 && !hasInvalidUnitCombatData(u));
    expect([duelPool.length, simPool.length]).toEqual([CORE.units.length - 1, CORE.units.length]);

    for (const [label, pool] of [['duel', duelPool], ['simulator', simPool]] as const) {
      const poolIds = new Set(pool.map((u) => u.id));
      let untrainable = 0;
      for (const u of pool) {
        for (const c of civs) {
          if (u.civs.includes(c.en)) continue;
          untrainable++;
          const res = resolveFallbackUnit(u, c.en, pool, CORE.unitById, { fam: CORE.fam })!;
          expect([poolIds.has(res.unit.id), res.unit.civs.includes(c.en), EXCLUDED_NON_COMBAT_IDS.has(res.unit.id), res.unit.cls.includes(36), res.unit.atk > 0, res.priority >= 1 && res.priority <= 5], `${label}:${u.id}->${c.en}`).toEqual([
            true, true, false, false, true, true,
          ]);
        }
      }
      expect(untrainable, label).toBeGreaterThan(10_000);
    }

    const anchors: readonly [number, string, number, number][] = [
      [569, 'Persians', 1813, 1], [569, 'Poles', 283, 1], [569, 'Chinese', 283, 1], [569, 'Britons', 283, 1], [569, 'Danes', 38, 1],
      [569, 'Shu', 1946, 4], [569, 'Aztecs', 726, 5], [474, 'Poles', 2701, 2], [474, 'Franks', 2701, 2], [359, 'Poles', 358, 1],
      [359, 'Turks', 93, 1], [8, 'Franks', 281, 3], [530, 'Franks', 531, 3], [2701, 'Huns', 474, 2], [2701, 'Chinese', 39, 2],
      [474, 'Bohemians', 2700, 2], [441, 'Poles', 1707, 1], [1707, 'Franks', 546, 1], [1954, 'Franks', 281, 3], [1966, 'Wei', 1949, 3], [1225, 'Poles', 1701, 3],
    ];
    for (const [fromId, civEn, expId, expP] of anchors) {
      const r = resolveFallbackUnit(CORE.unitById[fromId]!, civEn, duelPool, CORE.unitById, { fam: CORE.fam })!;
      expect([r.unit.id, r.priority], `${fromId}->${civEn}`).toEqual([expId, expP]);
    }
    const camel = resolveFallbackUnit(CORE.unitById[329]!, 'Franks', duelPool, CORE.unitById, { fam: CORE.fam })!;
    expect([camel.priority, camel.unit.b]).toEqual([4, 101]);
    const tiny = resolveFallbackUnit(CORE.unitById[569]!, 'Aztecs', [CORE.unitById[93]!, CORE.unitById[4]!], CORE.unitById, { fam: CORE.fam })!;
    expect([tiny.priority, tiny.unit.civs.includes('Aztecs')]).toEqual([6, true]);
  });

  it('civPickerModel 双模式、空态文案、禁用组、标题去重与 PK/模拟器切换换兵', () => {
    const pal = CORE.unitById[569]!;
    const m1 = buildCivPickerModel({ allowed: pal.civs, query: '', scope: { kind: 'unit', name: pal.zh }, allowUnavailable: true, onlyAvailable: false });
    expect([m1.mode, m1.totalCivs, m1.availCount, m1.shownCivCount, enterTarget('波兰', '', m1.opts, 0, m1.activePool, false)]).toEqual(['mode1', civs.length, pal.civs.length, civs.length, 'Poles']);

    const filt = buildCivPickerModel({ allowed: pal.civs, query: '波兰', scope: { kind: 'unit', name: pal.zh }, allowUnavailable: true, onlyAvailable: true });
    expect([filt.hasVisibleItem, enterTarget('波兰', '波兰', filt.opts, 0, filt.activePool, false), filt.empty?.kind]).toEqual([false, undefined, 'mode1-filtered']);
    expect(buildCivPickerModel({ allowed: pal.civs, query: 'zzzz', scope: { kind: 'unit', name: pal.zh }, allowUnavailable: true, onlyAvailable: true }).empty).toEqual({
      kind: 'not-found', main: '没有找到“zzzz”', hint: '可以试试英文名或拼音',
    });
    expect(buildCivPickerModel({ allowed: CORE.unitById[4]!.civs, query: '', scope: { kind: 'unit', name: '步弓手' }, allowUnavailable: true }).mode).toBe('plain');

    const cmpMain = buildCivPickerModel({ allowed: pal.civs.filter((en) => en !== 'Franks'), query: '法兰克', scope: { kind: 'unit', name: pal.zh }, excludeCiv: 'Franks', none: '不对比' });
    expect([cmpMain.mode, cmpMain.empty?.main]).toEqual(['mode2', '法兰克已是当前文明，无法作为对照']);
    expect(buildCivPickerModel({ allowed: [], query: '', scope: { kind: 'unit', name: '长弓兵' }, excludeCiv: 'Britons', none: '不对比' }).scopeBanner).toBe('仅不列颠可训练「长弓兵」，暂无其他可对照文明');
    expect(buildCivPickerModel({ allowed: CORE.buildingById[1665]!.civs, query: '波兰', scope: { kind: 'building', name: CORE.buildingById[1665]!.zh } }).empty?.main).toBe('波兰没有「城楼」');
    expect(buildCivPickerModel({ allowed: ['Franks', 'Britons'], query: '波兰', scope: { kind: 'bonuses' } }).empty?.main).toBe('波兰未命中当前加成筛选');
    expect(buildCivPickerModel({ query: '波兰', isEnabled: (en) => en !== 'Poles', disabledGroup: '缺少本方案已成军兵种' })).toMatchObject({ opts: [], hasVisibleItem: true, empty: null });
    expect(['选择文明', '跳到文明', '切换文明', 'A 方文明', '对照文明', '文明'].map(formatCivSheetTitle)).toEqual(['选择文明', '跳到文明', '切换文明', '选择 A 方文明', '选择对照文明', '选择文明']);

    // PK & 模拟器自动换兵
    const data = { units: CORE.units, byId: CORE.unitById, techById: CORE.techById, trees, fam: CORE.fam };
    const baseSpec = { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: [67, 68, 493] as number[] };
    const tr = switchSideCivWithFallback(ctx, data, baseSpec, pal, false, 'Teutons');
    expect([tr.switched, tr.spec]).toEqual([null, switchSideCiv(data, baseSpec, pal, 'Teutons')]);
    const toAzt = switchSideCivWithFallback(ctx, data, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: [67, 68, 493, 93] }, pal, false, 'Aztecs');
    expect([toAzt.spec.uid, toAzt.spec.civ, toAzt.spec.techs, toAzt.switched?.exitedSubform]).toEqual([726, 'Aztecs', [67, 68], false]);
    const fromSub = switchSideCivWithFallback(ctx, data, { uid: 1252, civ: 'Bulgarians', age: 4, ageSet: true, techs: 'f' }, CORE.unitById[1225]!, true, 'Poles');
    expect([fromSub.spec.uid, fromSub.switched?.exitedSubform]).toEqual([1701, true]);

    const lith = resolveSimWorkbenchState('?u=569&civ=Lithuanians&age=4&techs=67,435&cmp=Franks&relics=3', null, catalog, ctx) as SimReadyState;
    const simAzt = transitionToCiv(lith, 'Aztecs', catalog, ctx)!;
    expect(simAzt.next).toMatchObject({ mode: 'ready', civ: 'Aztecs', cmp: '', relics: 0, resolved: { unit: { id: 726 } } });
    expect(simAzt.notice).toContain('阿兹特克无法训练游侠，已自动切换为精锐豹勇士');
    const dism = resolveSimWorkbenchState('?u=1252&civ=Bulgarians&age=4&techs=', null, catalog, ctx) as SimReadyState;
    expect(transitionToCiv(dism, 'Poles', catalog, ctx)).toMatchObject({
      next: { mode: 'ready', resolved: { unit: { id: 1701 }, isSubform: false } },
      notice: '波兰无法训练保加利亚骑兵，已退出子形态并自动切换为奥布奇战锤兵（可在单位选择器改选其他兵种）。',
    });
    const stPal = resolveSimWorkbenchState('?u=569&civ=Aztecs', null, catalog, ctx);
    const stKni = resolveSimWorkbenchState('?u=38&civ=Aztecs', null, catalog, ctx);
    expect(stPal.mode).not.toBe('not-found');
    expect(stKni.mode).not.toBe('not-found');
    expect(transitionToCiv(stPal as SimReadyState, 'Poles', catalog, ctx)?.next).toMatchObject({ mode: 'ready', civ: 'Poles', resolved: { unit: { id: 283 } } });
    expect(transitionToCiv(stKni as SimReadyState, 'Shu', catalog, ctx)?.next).toMatchObject({ mode: 'ready', civ: 'Shu', resolved: { unit: { id: 546 } } });
  });
});

describe('目录预览选中、文明浏览排序/回程、科技树双轴定位与加成证据', () => {
  it('catalogSelection 桌面/窄屏选中与 1024px 越界、civ browse 排序与白名单快照', () => {
    const sample = [{ id: 'Armenians' }, { id: 'Berbers' }, { id: 'Chinese' }];
    const getId = (x: { id: string }) => x.id;
    expect(resolveCatalogSelection(sample, getId, { selectedId: null, previewOpen: true, userClosed: false, isDesktop: true, blockedOrLoading: false })).toEqual({ selectedId: 'Armenians', previewOpen: true });
    expect(resolveCatalogSelection(sample, getId, { selectedId: null, previewOpen: false, userClosed: false, isDesktop: false, blockedOrLoading: false })).toEqual({ selectedId: null, previewOpen: false });
    expect(resolveCatalogSelection([{ id: 'Chinese' }], getId, { selectedId: 'Berbers', previewOpen: true, userClosed: false, isDesktop: true, blockedOrLoading: false })).toEqual({ selectedId: 'Chinese', previewOpen: true });
    expect(resolveCatalogSelection([{ id: 'Chinese' }], getId, { selectedId: 'Berbers', previewOpen: true, userClosed: true, isDesktop: true, blockedOrLoading: false })).toEqual({ selectedId: 'Chinese', previewOpen: false });
    expect(resolveCatalogSelection([{ id: 'Chinese' }], getId, { selectedId: 'Berbers', previewOpen: true, userClosed: false, isDesktop: false, blockedOrLoading: false })).toEqual({ selectedId: null, previewOpen: false });
    expect(resolveCatalogSelection([], getId, { selectedId: 'Berbers', previewOpen: true, userClosed: false, isDesktop: true, blockedOrLoading: false })).toEqual({ selectedId: null, previewOpen: false });
    expect(resolveCatalogSelection(sample, getId, { selectedId: 'Berbers', previewOpen: true, userClosed: false, isDesktop: true, blockedOrLoading: true })).toEqual({ selectedId: null, previewOpen: false });
    expect(transitionCatalogViewport(true, false, { selectedId: 'Berbers', previewOpen: true, userClosed: false })).toEqual({ selectedId: 'Berbers', previewOpen: false, userClosed: false });
    expect(transitionCatalogViewport(false, true, { selectedId: 'Berbers', previewOpen: false, userClosed: false })).toEqual({ selectedId: 'Berbers', previewOpen: true, userClosed: false });
    expect(transitionCatalogViewport(false, true, { selectedId: 'Berbers', previewOpen: false, userClosed: true })).toEqual({ selectedId: 'Berbers', previewOpen: false, userClosed: true });

    expect([sortCivs(civs, 'az')[0]?.en, sortCivs(civs, 'type')[0]?.en, sortCivs(civs, 'dlc')[0]?.en]).toEqual(['Armenians', 'Bengalis', 'Britons']);
    expect(browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'az' }, parseRequirements(['u:38']), browseCtx).civs).toHaveLength(41);
    const kb = browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'az' }, parseRequirements(['u:38', 't:435']), browseCtx).civs.map((c) => c.en);
    expect([kb.length, kb[0], kb.includes('Magyars'), kb.includes('Franks')]).toEqual([31, 'Armenians', true, false]);
    expect([
      browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'type' }, parseRequirements(['u:38', 't:435']), browseCtx).civs[0]?.en,
      browseCivs(civs, { q: '', ty: '', dlc: '', sort: 'dlc' }, parseRequirements(['u:38', 't:435']), browseCtx).civs[0]?.en,
    ]).toEqual(['Berbers', 'Chinese']);

    expect([
      readBrowseSort(new URLSearchParams('')), readBrowseSort(new URLSearchParams('sort=type')), readBrowseSort(new URLSearchParams('sort=dlc')),
      readBrowseSort(new URLSearchParams('sort=unknown')), readBrowseSort(new URLSearchParams('sort=type&sort=dlc')),
      hasNonCanonicalSortParam(new URLSearchParams('sort=az')), hasNonCanonicalSortParam(new URLSearchParams('sort=dlc')),
    ]).toEqual(['az', 'type', 'dlc', 'az', 'az', true, false]);
    expect(writeBrowseQuery(new URLSearchParams('view=compact&pos=fl'), { q: '', ty: '', dlc: '', sort: 'az' }, []).toString()).toBe('');
    const detailUrl = browseDetailPath('Magyars', { q: '', ty: '', dlc: '', sort: 'dlc' }, parseRequirements(['u:38', 't:435']));
    expect(readBrowseReturn(new URLSearchParams(detailUrl.split('?')[1]), browseCtx, false)).toEqual({
      kind: 'filtered', to: '/civs?req=u%3A38%2Ct%3A435&sort=dlc', listQuery: 'req=u%3A38%2Ct%3A435&sort=dlc',
    });
    for (const bad of ['sort=az', 'sort=bad', 'sort=type&sort=dlc', 'sort=', 'req=u:999999']) {
      expect(readBrowseReturn(new URLSearchParams({ civList: bad }), browseCtx, false)).toEqual({ kind: 'invalid' });
    }
    expect([
      formatRequirementError({ token: 'bad', ref: null }),
      formatRequirementError({ token: 'u:999999', ref: { kind: 'unit', id: 999999 } }),
      formatRequirementError({ token: 't:999999', ref: { kind: 'tech', id: 999999 } }),
    ]).toEqual(['条件格式无效，请移除后重新添加。', '找不到该单位，请重新选择。', '找不到该科技，请重新选择。']);

    expect(validateEntityReturnSnapshot({ version: 1, id: 'r1', sourceKey: 'k1', sourceIdx: 3, catalog: 'civs', search: 'sort=dlc', entityId: 'Magyars', createdAt: 1000, listView: 'compact', scrollY: 640, cardTop: 446.5, viewportWidth: 390, viewportHeight: 844 })).toMatchObject({ listView: 'compact', scrollY: 640 });
    captureEntityReturnSnapshot({ id: 'ret-switch', sourceKey: 'k2', sourceIdx: 4, catalog: 'civs', search: 'ty=cav', entityId: 'Berbers', listView: 'grid', cardTop: 320, viewportWidth: 1280, viewportHeight: 900 });
    const prevSwitch = findEntityReturnById(readEntityReturnSnapshots(), 'ret-switch', 'civs');
    if (prevSwitch) captureEntityReturnSnapshot({ ...prevSwitch, entityId: 'Chinese' });
    expect(readEntityReturnSnapshots().find((s) => s.id === 'ret-switch')).toMatchObject({ entityId: 'Chinese' });
  });

  it('科技树双轴定位、三类回程匹配与 56 文明 281 条 BonusBody 证据口径', () => {
    expect([jumpScrollLeft(496, 2000), jumpScrollLeft(880, 2000), jumpScrollLeft(496, 2954, 156, 314), jumpScrollLeft(880, 2954, 260, 314), jumpScrollLeft(880, 2152, 260, 1116)]).toEqual([
      440, 824, 440, 828, 824,
    ]);
    expect(computeTreeAxisCorrection({ targetRect: { left: 90, right: 350, top: 200, bottom: 270, width: 260, height: 70 }, scrollerRect: { left: 38, right: 352 }, viewport: { width: 390, height: 844 }, safeTop: 112, ageBandWidth: 50, isHeader: true })).toEqual({ dx: 0, dy: 0 });
    expect(computeTreeAxisCorrection({ targetRect: { left: 94, right: 356, top: 200, bottom: 270, width: 262, height: 70 }, scrollerRect: { left: 38, right: 352 }, viewport: { width: 390, height: 844 }, safeTop: 112, ageBandWidth: 50, isHeader: true })).toEqual({ dx: 4, dy: 0 });
    expect(computeTreeAxisCorrection({ targetRect: { left: 138, right: 294, top: 80, bottom: 150, width: 156, height: 70 }, scrollerRect: { left: 82, right: 1198 }, viewport: { width: 1280, height: 900 }, safeTop: 116, ageBandWidth: 50, isHeader: true })).toEqual({ dx: 0, dy: -36 });

    const treeSnap: TreeNodeReturnSnapshot = { sourceKey: 'k-t', sourcePath: '/civ/Franks', sourceSearch: '?civList=q%3DFranks', sourceHash: '#techtree', sourceIdx: 2, civ: 'Franks', cmp: 'Britons', nodeKey: 'header:101', triggerKind: 'header', bid: 101, row: null, col: null, entityKind: 'b', entityId: 101, destinationPath: '/building/101', scrollY: 1370, scrollLeft: 440, viewportWidth: 1280, viewportHeight: 900 };
    const curTree = { civ: 'Franks', key: 'k-t', pathname: '/civ/Franks', search: '?civList=q%3DFranks', hash: '#techtree' };
    expect([
      matchesTreeNodeReturn(treeSnap, curTree, { idx: 3, pathname: '/building/101' }, { key: 'k-t', idx: 2 }),
      matchesTreeNodeReturn(treeSnap, curTree, { idx: 4, pathname: '/building/101' }, { key: 'k-t', idx: 2 }),
      matchesTreeNodeReturn(treeSnap, { ...curTree, civ: 'Britons' }, { idx: 3, pathname: '/building/101' }, { key: 'k-t', idx: 2 }),
    ]).toEqual([true, false, false]);

    const bonSnap: BonusListReturnSnapshot = { sourceKey: 'k-b', sourcePath: '/bonuses', sourceSearch: '?q=%E5%9F%8E%E5%A0%A1', sourceIdx: 5, q: '城堡', cat: '', lv: 'none', targetKind: 'bonus', targetCiv: 'Franks', targetIdx: '3', destinationPath: '/civ/Franks/bonus/3', scrollY: 856, rowTop: 388, viewportWidth: 390 };
    expect([
      matchesBonusListReturn(bonSnap, { key: 'k-b', pathname: '/bonuses', search: '?q=%E5%9F%8E%E5%A0%A1' }, { idx: 6, pathname: '/civ/Franks/bonus/3' }, { key: 'k-b', idx: 5 }),
      matchesBonusListReturn(bonSnap, { key: 'k-b', pathname: '/bonuses', search: '?q=%E5%9F%8E%E5%A0%A1' }, { idx: 6, pathname: '/civ/Franks/bonus/0' }, { key: 'k-b', idx: 5 }),
    ]).toEqual([true, false]);
    expect(hasAppliedBonusIncomingKey('inc-test:Franks')).toBe(false);
    markAppliedBonusIncomingKey('inc-test:Franks');
    expect(hasAppliedBonusIncomingKey('inc-test:Franks')).toBe(true);

    const toolSnap: CivToolSnapshot = { sourceKey: 'k-o', sourcePath: '/civ/Franks', sourceSearch: '', sourceHash: '', sourceIdx: 1, civ: 'Franks', targetTestId: 'civ-head-techtree', destinationPath: '/civ/Franks', destinationHash: '#techtree', scrollY: 0 };
    expect([
      matchesCivToolReturn(toolSnap, { civ: 'Franks', key: 'k-o', pathname: '/civ/Franks', search: '', hash: '' }, { idx: 2, pathname: '/civ/Franks', hash: '#techtree' }, { key: 'k-o', idx: 1 }),
      matchesCivToolReturn(toolSnap, { civ: 'Franks', key: 'k-o', pathname: '/civ/Franks', search: '', hash: '' }, { idx: 2, pathname: '/civ/Franks', hash: '#more' }, { key: 'k-o', idx: 1 }),
    ]).toEqual([true, false]);

    expect([
      civs.length, ALL_BONUSES.length,
      ALL_BONUSES.filter((b) => bonusLevel(b) !== 'none').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'all').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'part').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'none').length,
      ALL_BONUSES.filter((b) => b.zh.includes('城堡')).length,
      ALL_BONUSES.filter((b) => b.zh.includes('城堡') && bonusLevel(b) === 'none').length,
    ]).toEqual([56, 281, 198, 180, 18, 83, 47, 17]);

    const palHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks/bonus/2' }, createElement(BonusBodyContent, { b: bonusById('Franks-2'), core: CORE, head: false })));
    expect(palHtml).toContain('data-usage="simulator" data-on="true"');
    expect(palHtml).toContain('href="/simulator?civ=Franks"');
    expect(palHtml).toContain('192');
    const forHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks/bonus/0' }, createElement(BonusBodyContent, { b: bonusById('Franks-0'), core: CORE, head: false })));
    expect(forHtml).toContain('这条加成在游戏内生效，本站计算工具目前未计入。');
    expect(forHtml).not.toContain('暂无结构化对象明细');
    const aztHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Aztecs/bonus/team' }, createElement(BonusBodyContent, { b: bonusById('Aztecs-team'), core: CORE, head: false })));
    expect(aztHtml.indexOf('data-usage="relic" data-on="true"')).toBeLessThan(aztHtml.indexOf('data-usage="sim" data-on="false"'));
  });
});
