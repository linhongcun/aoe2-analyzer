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
import {
  predictStickyLayerRect,
  solveMinimumVisibleScrollDelta,
} from '../../src/features/bonuses/components/bonusReturnGeometry';
import {
  attachBonusReturnCancelListeners,
  BONUS_RETURN_CANCEL_EVENTS,
  bonusReturnFiltersMatch,
  bonusTargetInRows,
  chooseBonusVisibilityDelta,
  consumeBonusReturnSnapshot,
  focusBonusReturnCountOrInput,
  hasAppliedBonusIncomingKey,
  isBonusReturnSnapshotConsumed,
  markAppliedBonusIncomingKey,
  matchesBonusListReturn,
  type BonusListReturnSnapshot,
} from '../../src/features/bonuses/components/useBonusListReturn';
import { matchesCivToolReturn, type CivToolSnapshot } from '../../src/features/civs/components/useCivToolReturn';
import {
  BROWSE_SORT_OPTIONS,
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
import { AgePicker, buildAgeOptions } from '../../src/shared/ui/AgePicker';
import { CivPicker } from '../../src/shared/ui/CivPicker';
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
    expect(BROWSE_SORT_OPTIONS.map((opt) => [opt.value, opt.label, opt.title])).toEqual([
      ['az', 'A–Z', 'A–Z：按英文名排序'],
      ['type', '按定位', '按定位：按首个类型排序'],
      ['dlc', '按资料片', '按资料片：按首发顺序，从早到晚'],
    ]);
    for (const opt of BROWSE_SORT_OPTIONS) expect(opt.title.startsWith(`${opt.label}：`), opt.value).toBe(true);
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
      matchesCivToolReturn(toolSnap, { civ: 'Franks', key: 'k-o', pathname: '/civ/Franks', search: '', hash: '' }, { idx: 2, pathname: '/civ/Franks', hash: '#kit' }, { key: 'k-o', idx: 1 }),
    ]).toEqual([true, false]);

    expect([
      civs.length, ALL_BONUSES.length,
      ALL_BONUSES.filter((b) => bonusLevel(b) !== 'none').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'all').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'part').length,
      ALL_BONUSES.filter((b) => bonusLevel(b) === 'none').length,
      ALL_BONUSES.filter((b) => b.zh.includes('城堡')).length,
      ALL_BONUSES.filter((b) => b.zh.includes('城堡') && bonusLevel(b) === 'none').length,
    ]).toEqual([56, 281, 242, 201, 41, 39, 47, 6]);

    const palHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks/bonus/2' }, createElement(BonusBodyContent, { b: bonusById('Franks-2'), core: CORE, head: false })));
    expect(palHtml).toContain('data-usage="simulator" data-on="true"');
    expect(palHtml).toContain('href="/simulator?civ=Franks"');
    expect(palHtml).toContain('192');
    const lithHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Lithuanians/bonus/0' }, createElement(BonusBodyContent, { b: bonusById('Lithuanians-0'), core: CORE, head: false })));
    expect(lithHtml).toContain('这条加成在游戏内生效，本站计算工具目前未计入。');
    expect(lithHtml).not.toContain('暂无结构化对象明细');
    const forHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks/bonus/0' }, createElement(BonusBodyContent, { b: bonusById('Franks-0'), core: CORE, head: false })));
    expect(forHtml).toContain('data-usage="supply" data-on="true"');
    const aztHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Aztecs/bonus/team' }, createElement(BonusBodyContent, { b: bonusById('Aztecs-team'), core: CORE, head: false })));
    expect(aztHtml.indexOf('data-usage="relic" data-on="true"')).toBeLessThan(aztHtml.indexOf('data-usage="sim" data-on="false"'));
  });

  it('加成缺行回程身份、两态全集、焦点回退、可见性增量与取消监听', () => {
    const teamSnap: BonusListReturnSnapshot = { sourceKey: 'k-miss', sourcePath: '/bonuses', sourceSearch: '', sourceIdx: 8, q: '法兰克', cat: '', lv: '', targetKind: 'bonus', targetCiv: 'Gurjaras', targetIdx: 'team', destinationPath: '/civ/Gurjaras/bonus/team', scrollY: 7000, rowTop: 380, viewportWidth: 390 };
    const current = { key: 'k-miss', pathname: '/bonuses', search: '' };
    const previous = { idx: 9, pathname: '/civ/Gurjaras/bonus/team' };
    expect([
      matchesBonusListReturn(teamSnap, current, previous, { key: 'k-miss', idx: 8 }),
      matchesBonusListReturn(teamSnap, { ...current, key: 'other' }, previous, { key: 'k-miss', idx: 8 }),
      matchesBonusListReturn(teamSnap, current, { ...previous, pathname: '/civ/Gurjaras/bonus/0' }, { key: 'k-miss', idx: 8 }),
      matchesBonusListReturn(teamSnap, current, previous, { key: 'k-miss', idx: 7 }),
    ]).toEqual([true, false, false, false]);
    expect([
      bonusReturnFiltersMatch(teamSnap, { q: '法兰克', cat: '', lv: '' }),
      bonusReturnFiltersMatch(teamSnap, { q: '', cat: '', lv: '' }),
      bonusReturnFiltersMatch(teamSnap, { q: '法兰克', cat: '经济', lv: '' }),
    ]).toEqual([true, false, false]);

    const franksRows = ALL_BONUSES.filter((b) => b.civ === 'Franks');
    expect(bonusTargetInRows({ kind: 'bonus', civ: 'Franks', idx: 'team' }, franksRows)).toBe(true);
    expect(bonusTargetInRows({ kind: 'civ', civ: 'Franks', idx: 'head' }, franksRows)).toBe(true);
    expect(bonusTargetInRows({ kind: 'bonus', civ: 'Gurjaras', idx: 'team' }, franksRows)).toBe(false);
    expect(bonusTargetInRows({ kind: 'bonus', civ: 'Gurjaras', idx: 'team' }, [])).toBe(false);
    expect(bonusTargetInRows({ kind: 'bonus', civ: 'Franks', idx: '2' }, franksRows.filter((b) => String(b.idx) !== '2'))).toBe(false);

    const activeCount = { focused: false, focus() { this.focused = true; } };
    const passiveCount = { focused: false, focus() { this.focused = false; } };
    const input = {
      focused: false,
      selectionStart: 3,
      selectionEnd: 3,
      selectionDirection: 'forward' as const,
      restored: [] as unknown[],
      focus() { this.focused = true; },
      setSelectionRange(start: number, end: number, direction?: 'forward' | 'backward' | 'none') {
        this.restored = [start, end, direction];
        this.selectionStart = start;
        this.selectionEnd = end;
      },
    };
    const isActive = (element: unknown) => Boolean((element as { focused?: boolean }).focused);
    expect(focusBonusReturnCountOrInput(activeCount, input, isActive)).toBe(activeCount);
    expect(input.focused).toBe(false);
    input.focused = false;
    expect(focusBonusReturnCountOrInput(passiveCount, input, isActive)).toBe(input);
    expect(input.restored).toEqual([3, 3, 'forward']);
    input.focused = false;
    expect(focusBonusReturnCountOrInput(passiveCount, { ...input, focus() { this.focused = false; } }, isActive)).toBeNull();
    expect(focusBonusReturnCountOrInput(null, null, isActive)).toBeNull();

    const visible = { top: 130, bottom: 152, safeTop: 129, safeBottom: 470 };
    expect(chooseBonusVisibilityDelta([visible])).toBe(0);
    expect(chooseBonusVisibilityDelta([{ ...visible, top: 60, bottom: 82 }])).toBe(-69);
    expect(chooseBonusVisibilityDelta([{ ...visible, top: 500, bottom: 522 }])).toBe(52);
    expect(chooseBonusVisibilityDelta([visible, { top: 100, bottom: 500, safeTop: 129, safeBottom: 470 }])).toBeNull();

    const makeTarget = () => {
      const listeners = new Map<string, Set<EventListener>>();
      return {
        addEventListener(type: string, listener: EventListener) {
          listeners.set(type, listeners.get(type) ?? new Set());
          listeners.get(type)!.add(listener);
        },
        removeEventListener(type: string, listener: EventListener) {
          listeners.get(type)?.delete(listener);
        },
        fire(type: string) {
          for (const listener of [...(listeners.get(type) ?? [])]) listener({ type } as Event);
        },
      };
    };
    for (const type of BONUS_RETURN_CANCEL_EVENTS) {
      const target = makeTarget();
      let calls = 0;
      attachBonusReturnCancelListeners(target, () => calls++);
      target.fire(type);
      target.fire(type);
      expect(calls, type).toBe(1);
    }
    for (const point of ['before-focus', 'after-focus'] as const) {
      const target = makeTarget();
      let calls = 0;
      const detach = attachBonusReturnCancelListeners(target, () => calls++);
      if (point === 'after-focus') focusBonusReturnCountOrInput(activeCount, null, isActive);
      target.fire('wheel');
      expect(calls, point).toBe(1);
      detach();
      target.fire('touchstart');
      expect(calls, `${point} detached`).toBe(1);
    }

    expect(isBonusReturnSnapshotConsumed(teamSnap)).toBe(false);
    consumeBonusReturnSnapshot(teamSnap);
    consumeBonusReturnSnapshot(teamSnap);
    expect(isBonusReturnSnapshotConsumed(teamSnap)).toBe(true);
  });

  it('吸顶层预测与最小必要滚位求解覆盖重吸顶、入吸顶、栏内目标与已满足零移动', () => {
    const viewport = { top: 0, bottom: 480, left: 0, right: 360 };
    const topbar = { kind: 'sticky' as const, top: 0, bottom: 60, left: 0, right: 360, height: 60, stuckTop: 0, naturalTop: -400, containerBottom: 1600 };
    const filter = { kind: 'sticky' as const, top: 10, bottom: 70, left: 0, right: 360, height: 60, stuckTop: 60, naturalTop: -200, containerBottom: 70 };
    // Scrolling up from pushed-out state re-sticks the filter bar at stuckTop = 60.
    expect(predictStickyLayerRect(filter, -120)).toMatchObject({ top: 60, bottom: 120, stuck: true });
    // Target already visible keeps delta = 0.
    expect(
      solveMinimumVisibleScrollDelta(
        [{ top: 140, bottom: 164, left: 12, right: 200, focusFrame: true, carrierIndex: null, occluderIndices: [0, 1] }],
        [topbar, { ...filter, top: 60, bottom: 120, containerBottom: 1200 }],
        viewport,
        -400,
        400,
        8,
      ),
    ).toBe(0);
    // Scrolling down into stuck state predicts exact clearance below stuckTop + height + safeGap.
    const entering = { kind: 'sticky' as const, top: 120, bottom: 180, left: 0, right: 360, height: 60, stuckTop: 60, naturalTop: 120, containerBottom: 1500 };
    expect(
      solveMinimumVisibleScrollDelta(
        [{ top: 470, bottom: 510, left: 12, right: 200, focusFrame: false, carrierIndex: null, occluderIndices: [0, 1] }],
        [topbar, entering],
        viewport,
        0,
        400,
        8,
      ),
    ).toBeCloseTo(30, 3);
    // Target carried inside sticky bar (>= 721) only avoids outer topbar, not its own parent filter bar.
    const desktopFilter = { kind: 'sticky' as const, top: 60, bottom: 250, left: 0, right: 721, height: 190, stuckTop: 60, naturalTop: -100, containerBottom: 1500 };
    expect(
      solveMinimumVisibleScrollDelta(
        [
          { top: 216, bottom: 240, left: 16, right: 180, focusFrame: true, carrierIndex: 1, occluderIndices: [0] },
          { top: 258, bottom: 300, left: 16, right: 700, focusFrame: false, carrierIndex: null, occluderIndices: [0, 1] },
        ],
        [{ ...topbar, right: 721 }, desktopFilter],
        { top: 0, bottom: 844, left: 0, right: 721 },
        -400,
        400,
        8,
      ),
    ).toBe(0);
  });

  it('CivPicker 与 AgePicker(popover) 未选态不渲染空占位圆圈，已选态渲染真实图标', () => {
    const emptyCivHtml = renderToStaticMarkup(
      createElement(CivPicker, { id: 'test-civ', label: '文明', none: '全部文明', value: '', onChange: () => {} }),
    );
    expect(emptyCivHtml).not.toContain('cp-noico');
    expect(emptyCivHtml).toContain('全部文明');
    expect(emptyCivHtml).not.toContain('class="ico"');

    const selectedCivHtml = renderToStaticMarkup(
      createElement(CivPicker, { id: 'test-civ', label: '文明', none: '全部文明', value: 'Franks', onChange: () => {} }),
    );
    expect(selectedCivHtml).not.toContain('cp-noico');
    expect(selectedCivHtml).toContain('法兰克');
    expect(selectedCivHtml).toContain('class="ico"');

    const emptyAgeHtml = renderToStaticMarkup(
      createElement(AgePicker, {
        variant: 'popover',
        id: 'test-age',
        label: '时代',
        value: '',
        options: [{ value: '', label: '不指定' }, ...buildAgeOptions()],
        onChange: () => {},
      }),
    );
    expect(emptyAgeHtml).not.toContain('cp-noico');
    expect(emptyAgeHtml).not.toContain('agep-noico');
    expect(emptyAgeHtml).not.toContain('agep-ico');
    expect(emptyAgeHtml).toContain('不指定');

    const selectedAgeHtml = renderToStaticMarkup(
      createElement(AgePicker, {
        variant: 'popover',
        id: 'test-age',
        label: '时代',
        value: '3',
        options: [{ value: '', label: '不指定' }, ...buildAgeOptions()],
        onChange: () => {},
      }),
    );
    expect(selectedAgeHtml).not.toContain('cp-noico');
    expect(selectedAgeHtml).toContain('agep-ico is-trigger');
  });

});

