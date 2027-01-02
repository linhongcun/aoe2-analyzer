import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { trainingUnitAge } from '../../src/domain/availabilityAge';
import { collapse } from '../../src/domain/family';
import { buildBuildingConditionPatch, resolveBuildingCondition } from '../../src/domain/buildingConditionState';
import { buildSimEffectiveCost, presetCostTechIds } from '../../src/domain/simEffectiveCost';
import { buildSimPresetTargets, resolveActiveSimPreset } from '../../src/domain/simPresetState';
import { summarizeSimResearch, type SimResearchSummary } from '../../src/domain/simResearchCost';
import { parseUnitPath, unitPath } from '../../src/domain/simRoute';
import { computeSecondaryProjectileExtraCount } from '../../src/domain/secondaryProjectileModel';
import { allNumeric, baseStats, presetUpTo, simulate } from '../../src/domain/simulator';
import {
  activeSwitchCivForUnit,
  applyWorkbenchPreset,
  clearLastSimMemory,
  DEFAULT_SIM_AGE,
  DEFAULT_SIM_CIV,
  DEFAULT_SIM_UNIT_ID,
  encodeReadyStateQuery,
  encodeSimWorkbenchQuery,
  fallbackCivForUnit,
  formatSimAdjustNotice,
  hasInvalidUnitCombatData,
  minUnitSimAge,
  parseSimWorkbenchQuery,
  pruneTechsForTarget,
  readLastSimMemory,
  resolveFormSwitchTarget,
  resolveSimWorkbenchState,
  resolveSimulatorLandingTab,
  resolveTierSwitchTarget,
  SIM_LAST_STORAGE_KEY,
  SIM_RESET_NOTICE,
  toggleWorkbenchTech,
  transitionToAge,
  transitionToCiv,
  transitionToUnit,
  writeLastSimMemory,
  type SimCatalogInput,
  type SimReadyState,
  type StorageLike,
} from '../../src/domain/simWorkbench';
import type { Unit } from '../../src/domain/types';
import { buildUnitPortraitDps } from '../../src/domain/unitPortrait';
import { SimResearchBlock } from '../../src/features/simulator/components/SimCostAtoms';
import { SimLiveSummaryBar } from '../../src/features/simulator/components/SimLiveSummaryBar';
import { SimResultColumn } from '../../src/features/simulator/components/SimResultColumn';
import { buildSimStepDiff, type SimComparableSnapshot } from '../../src/features/simulator/components/simWorkbenchDiff';
import { buildSelectedTechReceipt, buildSimTechGroups } from '../../src/features/simulator/components/simWorkbenchTechView';
import { buildSimulatorDuelHref, explainUrlAdjustments, formatActiveTransitionNotice } from '../../src/features/simulator/components/simWorkbenchUrlAudit';
import { StatIcon } from '../../src/shared/ui/art';
import { RelicCountSelector } from '../../src/shared/ui/RelicCountSelector';
import { StatRows, type StatRow } from '../../src/shared/ui/sim/SimPanelStats';
import { SIM_ROWS } from '../../src/shared/utils/simFormat';
import { SIM_CTX as ctx } from './helpers/coreContext';

const catalog: SimCatalogInput = { units: CORE.units, unitById: CORE.unitById, techById: CORE.techById, fam: CORE.fam };

const memoryStorage = (initial: Record<string, string> = {}): StorageLike => {
  const store = new Map<string, string>(Object.entries(initial));
  return { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
};

const throwingStorage: StorageLike = {
  getItem: () => { throw new Error('SecurityError'); },
  setItem: () => { throw new Error('SecurityError'); },
  removeItem: () => { throw new Error('SecurityError'); },
};

function mustReady(search: string, memory: ReturnType<typeof readLastSimMemory> = null): SimReadyState {
  const s = resolveSimWorkbenchState(search, memory, catalog, ctx);
  expect(s.mode).toBe('ready');
  if (s.mode !== 'ready') throw new Error(`Expected ready, got ${s.mode}`);
  return s;
}

function makeSnapshot(state: SimReadyState, overrideSummary?: SimResearchSummary): SimComparableSnapshot {
  const unit = state.resolved.unit;
  const base = baseStats(unit);
  const cur = simulate(ctx, unit, state.civ, state.age, state.sel, new Set(), undefined, state.relics);
  const dps = buildUnitPortraitDps(unit, base, cur, undefined, false);
  const effectiveCost = unit.formOrigin ? undefined : buildSimEffectiveCost(unit, 'unit', state.civ, state.age, state.sel, state.costTechs, cur.bt);
  const researchSummary = overrideSummary ?? summarizeSimResearch(state.avail, state.sel, state.civ, state.age);
  return { unit, civ: state.civ, age: state.age, sel: state.sel, base, cur, dps, effectiveCost, researchSummary };
}

describe('科技模拟器独立工作台领域状态机与路由', () => {
  it('simRoute 往返、默认态、回访记忆优先级、localStorage 容错与坏记忆回退', () => {
    const path = unitPath(38, 'Franks', 4, []);
    expect([path, parseUnitPath(path)]).toEqual(['/unit/38/Franks/4/', { id: 38, civ: 'Franks', age: 4, ids: [] }]);

    const def = mustReady('');
    expect([def.resolved.unit.id, def.civ, def.age, [...def.sel], def.explicitUrl]).toEqual([DEFAULT_SIM_UNIT_ID, DEFAULT_SIM_CIV, DEFAULT_SIM_AGE, [], false]);
    const mem = { v: 1 as const, unitId: 4, civ: 'Britons' };
    const rev = mustReady('', mem);
    expect([rev.resolved.unit.id, rev.civ, rev.age, rev.explicitUrl]).toEqual([4, 'Britons', 4, false]);
    const exp = mustReady('?u=38&civ=Franks&age=4&techs=67', mem);
    expect([exp.resolved.unit.id, exp.civ, [...exp.sel], exp.explicitUrl]).toEqual([38, 'Franks', [67], true]);
    expect(resolveSimWorkbenchState('?civ=Aztecs', mem, catalog, ctx)).toMatchObject({ mode: 'untrainable', civ: 'Aztecs', suggestedCiv: 'Franks' });

    expect(readLastSimMemory(throwingStorage)).toBeNull();
    expect(() => writeLastSimMemory(throwingStorage, 4, 'Britons')).not.toThrow();
    expect(() => clearLastSimMemory(throwingStorage)).not.toThrow();
    const store = memoryStorage();
    writeLastSimMemory(store, 4, 'Britons');
    expect(readLastSimMemory(store)).toEqual({ v: 1, unitId: 4, civ: 'Britons' });
    clearLastSimMemory(store);
    expect(readLastSimMemory(store)).toBeNull();
    for (const raw of ['{bad', 'null', '[]', '{"v":2,"unitId":4,"civ":"Britons"}', '{"v":1,"unitId":0,"civ":"Britons"}', '{"v":1,"unitId":4,"civ":""}']) {
      expect(readLastSimMemory(memoryStorage({ [SIM_LAST_STORAGE_KEY]: raw }))).toBeNull();
    }

    expect([mustReady('', { v: 1, unitId: 999999, civ: 'Franks' }).resolved.unit.id, mustReady('', { v: 1, unitId: 38, civ: 'Aztecs' }).civ]).toEqual([38, 'Franks']);
    expect(mustReady('', { v: 1, unitId: 763, civ: 'NoSuchCiv' })).toMatchObject({ resolved: { unit: { id: 763 } }, civ: 'Mayans' });

    const brokenUnit: Unit = { ...CORE.unitById[4]!, atks: [['类别99', 1]] };
    const emptyCivUnit: Unit = { ...CORE.unitById[4]!, id: 999001, civs: [] };
    const customCat: SimCatalogInput = { ...catalog, units: [...catalog.units, emptyCivUnit], unitById: { ...catalog.unitById, 4: brokenUnit, 999001: emptyCivUnit } };
    expect(resolveSimWorkbenchState('', { v: 1, unitId: 4, civ: 'Britons' }, customCat, ctx)).toMatchObject({ mode: 'ready', resolved: { unit: { id: 38 } } });
    expect(resolveSimWorkbenchState('', { v: 1, unitId: 999001, civ: 'Britons' }, customCat, ctx)).toMatchObject({ mode: 'ready', resolved: { unit: { id: 38 } } });
  });

  it('查询参数编解码、状态裁剪、文明/精锐/子形态切换、早期解锁时代与三种不可算态恢复', () => {
    const encoded = encodeSimWorkbenchQuery({ unitId: 38, civ: 'Lithuanians', age: 4, techIds: [68, 67, 67], cmp: 'Teutons', relics: 3 });
    expect(encoded).toBe('?u=38&civ=Lithuanians&age=4&techs=67,68&cmp=Teutons&relics=3');
    expect(parseSimWorkbenchQuery(encoded)).toMatchObject({ hasExplicitParams: true, unitId: 38, rawCiv: 'Lithuanians', age: 4, techIds: [67, 68], cmp: 'Teutons', dirty: false });
    expect(parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=67%2C68&relics=2')).toMatchObject({ techIds: [67, 68], dirty: true });
    expect(encodeReadyStateQuery(mustReady('?u=38&civ=franks&age=4&techs=67%2C68&relics=2&cmp=Franks'))).toBe('?u=38&civ=Franks&age=4&techs=67,68');
    expect(parseSimWorkbenchQuery('?u=38&u=4&age=9&techs=67,abc,67').dirty).toBe(true);
    expect(parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=&opp=569.Franks.4.f')).toMatchObject({ oppRaw: '569.Franks.4.f', oppDuplicate: false, dirty: false });
    expect(parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=&opp=38.Franks.3.')).toMatchObject({ oppRaw: '38.Franks.3.', oppDuplicate: false, dirty: false });
    expect(parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=&opp=38.Franks.3.&opp=4.Britons.2.c')).toMatchObject({ oppDuplicate: true, dirty: true });
    expect(parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=&opp=38.Franks.3.68-67-67').dirty).toBe(true);
    expect(encodeReadyStateQuery(mustReady('?u=38&civ=Franks&age=4&techs=67'), '569.Franks.4.f')).toBe('?u=38&civ=Franks&age=4&techs=67&opp=569.Franks.4.f');

    const toArcher = transitionToUnit(mustReady('?u=38&civ=Franks&age=4&techs=67'), 4, catalog, ctx)!;
    expect(toArcher).toMatchObject({ notice: '已取消 1 项不适用的科技：锻造。', next: { mode: 'ready', civ: 'Franks', age: 4 } });
    expect(transitionToUnit(mustReady('?u=38&civ=Franks&age=4&techs=39,67'), 569, catalog, ctx)!.notice).toBeNull();
    const pruned = pruneTechsForTarget(ctx, CORE.unitById[38]!, 'Franks', 4, [68, 75], CORE.techById);
    expect([[...pruned.kept], pruned.removedTechIds]).toEqual([[], [68, 75]]);
    expect([formatSimAdjustNotice({ removedTechIds: [67, 68, 75, 39] }, CORE.techById), SIM_RESET_NOTICE]).toEqual([
      '已取消 4 项不适用的科技：锻造、铸铁、鼓风炉 等。',
      '已重置为默认示例：骑士 · 法兰克 · 帝王时代。',
    ]);

    expect([fallbackCivForUnit(CORE.unitById[38]!), fallbackCivForUnit(CORE.unitById[763]!), activeSwitchCivForUnit(CORE.unitById[6]!, 'Turks')]).toEqual([
      'Franks', 'Mayans', { civ: 'Armenians', switched: true },
    ]);
    for (const [baseId, startCiv, eliteId, expectedCiv] of [[7, 'Turks', 6, 'Armenians'], [420, 'Franks', 691, 'Bengalis'], [1132, 'Dravidians', 1134, 'Bengalis']] as const) {
      const start = mustReady(`?u=${baseId}&civ=${startCiv}&age=4&techs=`);
      expect(resolveTierSwitchTarget(start.resolved, CORE.fam, 'elite')).toBe(eliteId);
      const sw = transitionToUnit(start, eliteId, catalog, ctx)!;
      expect(sw.next).toMatchObject({ mode: 'ready', civ: expectedCiv });
      expect(sw.notice).toContain('已自动切换为');
    }

    const konnik = mustReady('?u=1225&civ=Bulgarians&age=4&techs=');
    expect([resolveFormSwitchTarget(konnik.resolved, 'sub'), resolveFormSwitchTarget(mustReady('?u=1759&civ=Bengalis&age=4&techs=').resolved, 'sub'), resolveFormSwitchTarget(mustReady('?u=1962&civ=Shu&age=4&techs=').resolved, 'sub')]).toEqual([
      1252, 1738, 1980,
    ]);
    const dismounted = transitionToUnit(konnik, 1252, catalog, ctx)!;
    expect(dismounted.next.mode === 'ready' && [dismounted.next.resolved.isSubform, dismounted.next.costTechs, resolveTierSwitchTarget(dismounted.next.resolved, CORE.fam, 'elite')]).toEqual([
      true, [], 1253,
    ]);

    for (const [id, civ, wantAge] of [[93, 'Armenians', 1], [93, 'Franks', 2], [93, 'Britons', 2], [358, 'Armenians', 2], [358, 'Franks', 3], [283, 'Burgundians', 3], [283, 'Franks', 4], [1258, 'Cumans', 2], [1258, 'Franks', 3]] as const) {
      expect(minUnitSimAge(CORE.unitById[id]!, civ)).toBe(wantAge);
    }
    expect([mustReady('?u=93&civ=Armenians&age=1').age, explainUrlAdjustments('?u=93&civ=Armenians&age=1', mustReady('?u=93&civ=Armenians&age=1'), catalog)]).toEqual([1, null]);
    for (const civ of ['Franks', 'Britons']) {
      const q = `?u=93&civ=${civ}&age=1`, s = mustReady(q);
      expect([s.age, s.minAge, explainUrlAdjustments(q, s, catalog)]).toEqual([2, 2, '单位最低为封建时代，已调整时代。']);
    }
    for (const c of civs) {
      for (const u of CORE.units) expect(minUnitSimAge(u, c.en), `${c.en}:u${u.id}`).toBe(trainingUnitAge(c.en, u.formOrigin?.ownerId ?? u.id, u.age));
    }
    expect(transitionToUnit(mustReady('?u=4&civ=Franks&age=2&techs='), 38, catalog, ctx)).toMatchObject({ next: { mode: 'ready', age: 3 }, notice: expect.stringContaining('时代已调整为城堡时代') });
    const toCastle = transitionToAge(mustReady('?u=38&civ=Franks&age=4&techs=67,68,80,81,82'), 3, catalog, ctx);
    expect(toCastle.next.mode === 'ready' && [toCastle.next.age, toCastle.next.sel.has(80)]).toEqual([3, false]);
    const toFranks = transitionToCiv(mustReady('?u=38&civ=Lithuanians&age=4&techs=&cmp=Franks&relics=3'), 'Franks', catalog, ctx)!;
    expect(toFranks).toMatchObject({ next: { mode: 'ready', cmp: '', relics: 0 }, notice: '对照文明已恢复为“不对比”；圣物数已清零。' });

    const withPlate = toggleWorkbenchTech(mustReady('?u=38&civ=Franks&age=3&techs='), 80, catalog, ctx);
    expect([withPlate.age, withPlate.sel.has(80), withPlate.sel.has(82), withPlate.sel.has(81)]).toEqual([4, true, true, true]);
    const goth = mustReady('?u=74&civ=Goths&age=4&techs=');
    const fullGoth = applyWorkbenchPreset(goth, 'all', catalog, ctx);
    expect([...fullGoth.sel].sort((a, b) => a - b)).toEqual([...new Set([...allNumeric(goth.avail), ...presetCostTechIds(goth.costTechs, 'all')])].sort((a, b) => a - b));
    expect([...applyWorkbenchPreset(goth, 3, catalog, ctx).sel].sort((a, b) => a - b)).toEqual(
      [...new Set([...presetUpTo(goth.avail, 3, 'Goths'), ...presetCostTechIds(goth.costTechs, 3)])].sort((a, b) => a - b),
    );

    const unavail = resolveSimWorkbenchState('?u=38&civ=Aztecs', null, catalog, ctx);
    expect(unavail).toMatchObject({ mode: 'untrainable', civ: 'Aztecs', suggestedCiv: 'Franks' });
    expect(transitionToUnit(unavail, 4, catalog, ctx)).toMatchObject({ next: { mode: 'ready', civ: 'Aztecs' }, notice: null });
    expect(transitionToUnit(unavail, 763, catalog, ctx)).toMatchObject({ next: { mode: 'ready', civ: 'Mayans' }, notice: expect.stringContaining('阿兹特克无法训练羽箭手，已自动切换为玛雅') });
    const notFound = resolveSimWorkbenchState('?u=999999', null, catalog, ctx);
    expect([notFound.mode, resolveSimWorkbenchState('?u=abc', null, catalog, ctx).mode]).toEqual(['not-found', 'not-found']);
    expect(transitionToUnit(notFound, 38, catalog, ctx)).toMatchObject({ next: { mode: 'ready', civ: 'Franks' }, notice: null });

    for (const u of CORE.units) expect(hasInvalidUnitCombatData(u), `u${u.id}`).toBe(false);
    const badDup: Unit = { ...CORE.unitById[38]!, atks: [['近战', 10], ['近战', 10]] };
    const badCat: SimCatalogInput = { ...catalog, unitById: { ...catalog.unitById, 38: badDup } };
    const invalid = resolveSimWorkbenchState('?u=38&civ=Franks', null, badCat, ctx);
    expect([hasInvalidUnitCombatData(badDup), invalid.mode]).toEqual([true, 'invalid-data']);
    expect(transitionToUnit(invalid, 4, badCat, ctx)).toMatchObject({ next: { mode: 'ready', civ: 'Franks' }, notice: null });
    expect(collapse(CORE.units, CORE.fam).filter((e) => e.u.civs.length > 0).length).toBeGreaterThan(100);
  });
});

describe('科技模拟器并排工作台视图、差额模型、账单与 PK 导出', () => {
  it('跨时代预演报价、勾选与撤回差额、仅文本/仅改造价/无可选/未核全与帝王满科技播报', () => {
    const feudal = mustReady('?u=448&civ=Chinese&age=2&techs=435');
    const gm = buildSimTechGroups(feudal, catalog, ctx);
    expect(gm.groups[0]?.building).toBe('铁匠铺');
    const rows = gm.groups.flatMap((g) => g.rows);
    expect(rows.find((r) => r.tech.id === 435)).toMatchObject({ status: 'selected', quote: { cost: { Food: 142.5, Gold: 95 } } });
    expect(rows.find((r) => r.tech.id === 68)).toMatchObject({
      status: 'upgrade-preview', upgradeToAge: 3, quoteAge: 3, quote: { cost: { Food: 198, Gold: 108 } }, hintText: '升至城堡 · 同选锻造',
    });

    const afterCheck = toggleWorkbenchTech(feudal, 68, catalog, ctx);
    expect([afterCheck.age, [...afterCheck.sel].sort((a, b) => a - b)]).toEqual([3, [67, 68, 435]]);
    expect(summarizeSimResearch(afterCheck.avail, afterCheck.sel, afterCheck.civ, afterCheck.age)).toMatchObject({ cost: { Food: 468, Gold: 198 }, time: 175 });
    expect(buildSimStepDiff(makeSnapshot(feudal), makeSnapshot(afterCheck), { kind: 'toggle', techId: 68 }, CORE.techById)).toMatchObject({
      actionLabel: '勾选铸铁，同选锻造', ageTransitionLabel: '封建 至 城堡，整套重算', headline: '攻击 5 至 7 点（本次 +2，较基础 +4）',
      costDiffText: '实付 +325.5 食 · +103 金', timeDiffText: '目录时长 +125 秒', extraCount: 2,
    });
    const afterUncheck = toggleWorkbenchTech(afterCheck, 68, catalog, ctx);
    expect([afterUncheck.age, [...afterUncheck.sel].sort((a, b) => a - b)]).toEqual([3, [67, 435]]);
    expect(summarizeSimResearch(afterUncheck.avail, afterUncheck.sel, afterUncheck.civ, afterUncheck.age)).toMatchObject({ cost: { Food: 270, Gold: 90 }, time: 100 });

    const emptyCastle = mustReady('?u=38&civ=Franks&age=3&techs=');
    const castlePreset = applyWorkbenchPreset(emptyCastle, 3, catalog, ctx);
    expect(buildSimStepDiff(makeSnapshot(castlePreset), makeSnapshot(toggleWorkbenchTech(castlePreset, 68, catalog, ctx)), { kind: 'toggle', techId: 68 }, CORE.techById)).toMatchObject({
      actionLabel: '撤掉铸铁', headline: '攻击 12 至 11 点（本次 \u22121，较基础 +1）', costDiffText: '实付 \u2212220 食 · \u2212120 金', timeDiffText: '目录时长 \u221275 秒',
    });
    expect(buildSimStepDiff(makeSnapshot(castlePreset), makeSnapshot(toggleWorkbenchTech(castlePreset, 67, catalog, ctx)), { kind: 'toggle', techId: 67 }, CORE.techById)).toMatchObject({
      actionLabel: '撤掉锻造，联撤铸铁', costDiffText: '实付 \u2212370 食 · \u2212120 金', timeDiffText: '目录时长 \u2212125 秒',
    });
    expect(buildSimStepDiff(makeSnapshot(emptyCastle), makeSnapshot(toggleWorkbenchTech(emptyCastle, 39, catalog, ctx)), { kind: 'toggle', techId: 39 }, CORE.techById)).toMatchObject({
      headline: '移速 1.35 至 1.49 格/秒（本次 +0.14，较基础 +0.14）', costDiffText: '实付 +150 食', timeDiffText: '目录时长 +40 秒',
    });
    expect(buildSimStepDiff(makeSnapshot(emptyCastle), makeSnapshot(applyWorkbenchPreset(emptyCastle, 'clear', catalog, ctx)), { kind: 'preset', scope: 'clear' }, CORE.techById)).toMatchObject({
      hasChanges: false, headline: '已模拟属性与训练价未变', primaryJumpLabel: '核对账单', costDiffText: '实付不变', timeDiffText: '目录时长不变',
    });

    const knightRows = buildSimTechGroups(emptyCastle, catalog, ctx).groups.flatMap((g) => g.rows);
    expect(knightRows.some((r) => r.tech.id === 435)).toBe(false);
    expect(knightRows.find((r) => r.tech.id === 1496)).toMatchObject({ status: 'text-only', checkable: false, descText: expect.stringContaining('仅供查阅，不计入方案。') });
    const mountedXbow = mustReady('?u=2700&civ=Franks&age=3&techs=');
    expect(buildSimTechGroups(mountedXbow, catalog, ctx).groups.flatMap((g) => g.rows).find((r) => r.tech.id === 1496)).toMatchObject({
      checkable: true, effectTag: 'cost-only', effectTagLabel: '仅改造价',
    });
    expect(buildSimStepDiff(makeSnapshot(mountedXbow), makeSnapshot(toggleWorkbenchTech(mountedXbow, 1496, catalog, ctx)), { kind: 'toggle', techId: 1496 }, CORE.techById)).toMatchObject({
      hasChanges: true, headline: '单兵训练价 40 木 · 65 金 至 40 木 · 39 金', costDiffText: '实付 +400 食 · +250 金',
    });
    expect(buildSimTechGroups(mustReady('?u=1105&civ=Armenians&age=4&techs='), catalog, ctx).hasSelectableTechs).toBe(false);

    const forging = toggleWorkbenchTech(emptyCastle, 67, catalog, ctx);
    const unverifiedSum: SimResearchSummary = {
      ...summarizeSimResearch(forging.avail, forging.sel, forging.civ, forging.age),
      state: 'unverified-only', cost: {}, verifiedCount: 0, unverifiedCount: 1,
    };
    expect(buildSimStepDiff(makeSnapshot(emptyCastle), makeSnapshot(forging, unverifiedSum), { kind: 'toggle', techId: 67 }, CORE.techById)).toMatchObject({
      costDiffText: '费用未核全，不比较总额', timeDiffText: '目录时长 +50 秒',
    });

    const emptyImp = mustReady('?u=38&civ=Franks&age=4&techs=');
    const fullImp = applyWorkbenchPreset(emptyImp, 'all', catalog, ctx);
    const sameDiff = buildSimStepDiff(makeSnapshot(emptyImp), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)!;
    const sameDiff4 = buildSimStepDiff(makeSnapshot(emptyImp), makeSnapshot(applyWorkbenchPreset(emptyImp, 4, catalog, ctx)), { kind: 'preset', scope: 4 }, CORE.techById)!;
    expect([sameDiff.actionLabel, sameDiff.ageTransitionLabel, sameDiff.announceText]).toEqual([
      '帝王满科技', null, '本次差额：帝王满科技，攻击 10 至 14 点（本次 +4，较基础 +4），另有 4 项变化，实付 +1545 食 · +695 金，目录时长 +445 秒。',
    ]);
    expect(sameDiff4.announceText).toBe(sameDiff.announceText);
    expect(buildSimStepDiff(makeSnapshot(applyWorkbenchPreset(emptyImp, 3, catalog, ctx)), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)).toMatchObject({
      actionLabel: '帝王满科技', ageTransitionLabel: '城堡 至 帝王，整套重算', costDiffText: '实付 +625 食 · +425 金', timeDiffText: '目录时长 +175 秒',
    });
    expect(buildSimStepDiff(makeSnapshot(fullImp), makeSnapshot(fullImp), { kind: 'preset', scope: 'all' }, CORE.techById)).toMatchObject({ hasChanges: false });
    const darkVil = mustReady('?u=83&civ=Franks&age=1&techs=');
    expect(buildSimStepDiff(makeSnapshot(darkVil), makeSnapshot(applyWorkbenchPreset(darkVil, 'all', catalog, ctx)), { kind: 'preset', scope: 'all' }, CORE.techById)?.ageTransitionLabel).toBe(
      '黑暗 至 帝王，整套重算',
    );
  });

  it('免费账单、URL 纠正提示、无损 PK 导出、partial 小计 SSR 与圣物提示变体', () => {
    const mag5 = mustReady('?u=38&civ=Magyars&age=3&techs=39,67,68,81,82&cmp=Mongols');
    const receipt = buildSelectedTechReceipt(mag5);
    expect([receipt.length, receipt.filter((r) => r.quote.state === 'free').map((r) => r.tech.id).sort((a, b) => a - b)]).toEqual([5, [67, 68]]);
    const notice = formatActiveTransitionNotice(mag5, transitionToCiv(mag5, 'Aztecs', catalog, ctx)!, CORE.techById)!;
    expect(notice).toContain('阿兹特克无法训练骑士，已自动切换为豹勇士');
    expect(notice).toContain('保留锻造、铸铁。');

    const urlAudits: readonly [string, string][] = [
      ['?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Aztecs', '阿兹特克无法训练骑士，已清除对照，可重新选择。'],
      ['?u=38&civ=Chinese&age=2', '单位最低为城堡时代，已调整时代。'],
      ['?u=38&civ=Magyars&age=3&techs=68', '铸铁缺少前置，已移除。'],
      ['?u=38&civ=Franks&age=3&techs=1496', '王家敕令骑兵不适用于当前方案，未计入。'],
      ['?u=38&civ=Franks&age=3&techs=67,68,75,435,99999', '鼓风炉未到可研究时代，已移除。血统不适用于当前方案，未计入。已忽略未知科技。'],
    ];
    for (const [q, expected] of urlAudits) expect(explainUrlAdjustments(q, mustReady(q), catalog)).toBe(expected);

    const duelExports: readonly [string, { supported: boolean; href?: string }][] = [
      ['?u=38&civ=Franks&age=3&techs=39,67,81,82&cmp=Mongols', { supported: true, href: '/duel?a=38.Franks.3.39-67-81-82&m=1' }],
      ['?u=38&civ=Franks&age=3&techs=', { supported: true, href: '/duel?a=38.Franks.3.&m=1' }],
      ['?u=38&civ=Lithuanians&age=3&techs=67&relics=4', { supported: true, href: '/duel?a=38.Lithuanians.3.67&m=1&ra=4' }],
      ['?u=1738&civ=Bengalis&age=3&techs=67,68', { supported: true, href: '/duel?a=1738.Bengalis.3.67-68&m=1' }],
      ['?u=1260&civ=Cumans&age=4&techs=', { supported: false }],
    ];
    for (const [q, expected] of duelExports) expect(buildSimulatorDuelHref(mustReady(q), ctx)).toMatchObject(expected);
    // tab 编解码、4 级落点矩阵、?tab=audit 不抹记忆、P1-3 错误 oppValues 全链路保键、pair/opp-degraded 三态
    expect(parseSimWorkbenchQuery('?tab=audit')).toMatchObject({ hasExplicitParams: false, explicitTab: 'audit', hasTabParam: true, tabDirty: false });
    expect(mustReady('?tab=audit', { v: 1, unitId: 4, civ: 'Britons' })).toMatchObject({ resolved: { unit: { id: 4 } }, civ: 'Britons', explicitUrl: false });
    expect(resolveSimulatorLandingTab(parseSimWorkbenchQuery('?opp=569.Franks.4.f&tab=stats'), { focusAudit: true })).toMatchObject({ tab: 'stats', source: 'explicit-tab', canonicalTab: 'stats', consumedFocusAudit: true });
    expect(resolveSimulatorLandingTab(parseSimWorkbenchQuery(''), { focusAudit: true })).toMatchObject({ tab: 'audit', source: 'focus-audit', canonicalTab: 'audit', consumedFocusAudit: true });
    expect(resolveSimulatorLandingTab(parseSimWorkbenchQuery('?opp=569.Franks.4.f'), null)).toMatchObject({ tab: 'audit', source: 'opp-param', canonicalTab: undefined });
    const parsedEmptyOpp = parseSimWorkbenchQuery('?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=&tab=stats');
    expect(parsedEmptyOpp.oppValues).toEqual(['']);
    expect(encodeReadyStateQuery(mustReady('?u=359&civ=Britons&age=4&techs=67,68,74,75,76,215&opp=&tab=stats'), undefined, 'stats', parsedEmptyOpp.oppValues)).toBe('?u=359&civ=Britons&age=4&techs=67,68,74,75,76,215&opp=&tab=stats');
    const parsedDupOpp = parseSimWorkbenchQuery('?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f&opp=38.Franks.3.c&tab=stats');
    expect(parsedDupOpp.oppValues).toEqual(['569.Franks.4.f', '38.Franks.3.c']);
    expect(encodeReadyStateQuery(mustReady('?u=359&civ=Britons&age=4&techs=67,68,74,75,76,215&opp=569.Franks.4.f&opp=38.Franks.3.c&tab=stats'), undefined, 'stats', parsedDupOpp.oppValues)).toBe('?u=359&civ=Britons&age=4&techs=67,68,74,75,76,215&opp=569.Franks.4.f&opp=38.Franks.3.c&tab=stats');
    const halbReady = mustReady('?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f');
    expect(buildSimulatorDuelHref(halbReady, ctx, CORE.unitById, CORE.techById, { status: 'ready', spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, selectedTechIds: [39, 67, 68, 75, 80, 81, 82], resolved: { unit: CORE.unitById[569]!, owner: CORE.unitById[569]!, isSubform: false } } as never)).toMatchObject({ supported: true, mode: 'pair', href: expect.stringContaining('b=569.Franks.4.39-67-68-75-80-81-82') });
    expect(buildSimulatorDuelHref(halbReady, ctx, CORE.unitById, CORE.techById, { status: 'ready', spec: { uid: 1260, civ: 'Cumans', age: 4, techs: [] }, selectedTechIds: [], resolved: { unit: CORE.unitById[1260]!, owner: CORE.unitById[1260]!, isSubform: false } } as never)).toMatchObject({ supported: true, mode: 'opp-degraded', reason: expect.stringContaining('免费召唤单位') });

    const unit = CORE.unitById[38]!;
    const base = baseStats(unit);
    const partialFree: SimResearchSummary = {
      state: 'partial', cost: {}, baseCost: { Food: 150 }, time: 125, selectedCount: 2, verifiedCount: 1, unverifiedCount: 1,
      discountedCount: 1, freeCount: 1, decimalCount: 0, discounted: true, allFree: false, allVerifiedFree: true, costDiffersFromBase: true, orderConflict: null,
    };
    const partialPaid: SimResearchSummary = {
      ...partialFree, cost: { Food: 220, Gold: 120 }, baseCost: { Food: 220, Gold: 120 }, discountedCount: 0, freeCount: 0,
      discounted: false, allVerifiedFree: false, costDiffersFromBase: false,
    };
    for (const [summary, civ, token] of [[partialFree, 'Magyars', '0 资源'], [partialPaid, 'Franks', '220 食']] as const) {
      const block = renderToStaticMarkup(createElement(SimResearchBlock, { selectedCount: 2, summary, asLedger: true }));
      const bar = renderToStaticMarkup(createElement(SimLiveSummaryBar, {
        unit, civ, age: 3, base, cur: base, selectedCount: 2, summary, stepDiff: null, onJumpResult: () => {}, onJumpTarget: () => {},
      }));
      expect(block).toContain('已核小计');
      expect(block).toContain(token);
      expect(bar).toContain('已核小计');
      expect(bar).toContain(token);
    }

    const common = { value: 4, maxRelics: 4, perRelicAtk: 1, maxAtk: 4, ageLocked: false, onChange: () => {} };
    expect(renderToStaticMarkup(createElement(RelicCountSelector, { ...common, variant: 'sim' }))).toContain('（城堡时代起）。帝王满科技、时代预设和清空都不改这里。');
    expect(renderToStaticMarkup(createElement(RelicCountSelector, { ...common, variant: 'duel', side: 'a' }))).toContain('（城堡时代起）。满科技和时代预设不改这里。');
    expect(renderToStaticMarkup(createElement(RelicCountSelector, { ...common, variant: 'mixed', side: 'a', matchedUnits: ['游侠'] }))).toContain('；满科技不改这里。');
  });

  it('resolveActiveSimPreset 覆盖冷开、预设命中、同数异项、同集跨时代、零科技守卫、手动凑齐、池外投影与不可训练', () => {
    const derive = (s: SimReadyState) =>
      resolveActiveSimPreset({
        age: s.age,
        minAge: s.minAge,
        sel: s.sel,
        selectablePool: s.selectableAll,
        targets: buildSimPresetTargets(s.avail, s.civ, s.minAge, (scope) => presetCostTechIds(s.costTechs, scope)),
      });

    // 冷开 0 项、帝王 7 项、城堡 5 项、清空保留城堡
    const cold = mustReady('?u=38&civ=Franks&age=4&techs=');
    expect(derive(cold)).toMatchObject({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' });
    const imp = applyWorkbenchPreset(cold, 'all', catalog, ctx);
    expect(derive(imp)).toMatchObject({ activePreset: 4, kind: 'preset', selectedCount: 7, label: '帝王满科技' });
    const castle = applyWorkbenchPreset(imp, 3, catalog, ctx);
    expect(derive(castle)).toMatchObject({ activePreset: 3, kind: 'preset', selectedCount: 5, label: '城堡预设' });
    const cleared = applyWorkbenchPreset(castle, 'clear', catalog, ctx);
    expect([cleared.age, derive(cleared)]).toEqual([3, expect.objectContaining({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' })]);

    // 同项数不同项：城堡 5 项预设 vs 帝王 5 项自选
    const castleLink = mustReady('?u=38&civ=Franks&age=3&techs=39,67,68,81,82');
    const impCustom5 = mustReady('?u=38&civ=Franks&age=4&techs=67,68,80,81,82');
    expect([castleLink.sel.size, impCustom5.sel.size]).toEqual([5, 5]);
    expect(derive(castleLink)).toMatchObject({ activePreset: 3, kind: 'preset', label: '城堡预设' });
    expect(derive(impCustom5)).toMatchObject({ activePreset: null, kind: 'custom', selectedCount: 5, label: '自选 5 项', compactLabel: '自选科技' });

    // 手动逐项勾回后恢复高亮
    const reAdded75 = toggleWorkbenchTech(impCustom5, 75, catalog, ctx);
    expect(derive(reAdded75)).toMatchObject({ activePreset: null, kind: 'custom', selectedCount: 6, label: '自选 6 项' });
    const reAdded39 = toggleWorkbenchTech(reAdded75, 39, catalog, ctx);
    expect(derive(reAdded39)).toMatchObject({ activePreset: 4, kind: 'preset', selectedCount: 7, label: '帝王满科技' });

    // 同科技集不同时代：印度斯坦村民 [22,213,249] 城堡选满切帝王
    const vilCastle = mustReady('?u=83&civ=Hindustanis&age=3&techs=22,213,249');
    const vilImp = mustReady('?u=83&civ=Hindustanis&age=4&techs=22,213,249');
    expect(derive(vilCastle)).toMatchObject({ activePreset: 3, kind: 'preset', label: '城堡预设' });
    expect(derive(vilImp)).toMatchObject({ activePreset: 4, kind: 'preset', label: '帝王满科技' });
    const vilFeudal = applyWorkbenchPreset(vilCastle, 2, catalog, ctx);
    expect(derive(vilFeudal)).toMatchObject({ activePreset: 2, kind: 'preset', label: '封建预设' });

    // 零科技守卫：库曼中型冲车无可选科技、封建渔船/城堡弩炮目标为空
    const ram = mustReady('?u=422&civ=Cumans&age=4&techs=');
    expect(derive(ram)).toMatchObject({ activePreset: null, kind: 'no-techs', poolCount: 0, label: '无可选科技' });
    const shipFeudal = mustReady('?u=13&civ=Franks&age=2&techs=');
    expect(derive(shipFeudal)).toMatchObject({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' });
    const scorpionCastle = mustReady('?u=279&civ=Franks&age=3&techs=');
    expect(derive(scorpionCastle)).toMatchObject({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' });

    // 不可训练态直接返回禁用状态
    expect(
      resolveActiveSimPreset({ age: 4, minAge: 3, sel: new Set([67]), selectablePool: new Set([67]), targets: { 4: new Set([67]) }, isUntrainable: true }),
    ).toEqual({ activePreset: null, kind: 'untrainable', selectedCount: 0, poolCount: 0, label: '该文明无法训练', compactLabel: '该文明无法训练' });

    // 费用科技纳入目标集：哥特近卫军
    const goth = mustReady('?u=74&civ=Goths&age=4&techs=');
    expect(derive(applyWorkbenchPreset(goth, 'all', catalog, ctx))).toMatchObject({ activePreset: 4, kind: 'preset', label: '帝王满科技' });
    expect(derive(applyWorkbenchPreset(goth, 3, catalog, ctx))).toMatchObject({ activePreset: 3, kind: 'preset', label: '城堡预设' });

    // 建筑池外解锁科技过滤：土耳其炮塔 64、不列颠大型箭塔 63/140
    const deriveBuilding = (buildingId: number, civ: string, extraUnlockIds: readonly number[], full: boolean) => {
      const building = CORE.buildingById[buildingId]!;
      const trees = ctx.trees;
      const baseCond = resolveBuildingCondition({
        core: CORE,
        trees,
        building,
        search: `?${new URLSearchParams({ tab: 'sim', ...buildBuildingConditionPatch({ civ, age: 4, profile: full ? 'full' : 'base', techs: [] }) }).toString()}`,
        surface: 'sim',
      });
      const selWithUnlock = new Set([...(full ? baseCond.fullTechIds : []), ...extraUnlockIds]);
      const cond = resolveBuildingCondition({
        core: CORE,
        trees,
        building,
        search: `?${new URLSearchParams({ tab: 'sim', ...buildBuildingConditionPatch({ civ, age: 4, profile: 'custom', techs: [...selWithUnlock] }) }).toString()}`,
        surface: 'sim',
      });
      const costIds = new Set(cond.costTechs.map((i) => i.tech.id));
      const pool = new Set(cond.simAvail.filter((row) => Boolean(row.ef) || costIds.has(row.t.id)).map((row) => row.t.id));
      return {
        selectedCountRaw: cond.selectedTechIds.length,
        shapeUnlockIds: [...cond.shapeUnlockSelectedIds].sort((a, b) => a - b),
        state: resolveActiveSimPreset({
          age: cond.age,
          minAge: cond.minAge,
          sel: new Set(cond.selectedTechIds),
          selectablePool: pool,
          targets: buildSimPresetTargets(cond.simAvail, civ, cond.minAge, (scope) => presetCostTechIds(cond.costTechs, scope)),
        }),
      };
    };

    const turkFull = deriveBuilding(236, 'Turks', [64], true);
    expect(turkFull.shapeUnlockIds).toEqual([64]);
    expect(turkFull.selectedCountRaw).toBe(turkFull.state.selectedCount + 1);
    expect(turkFull.state).toMatchObject({ activePreset: 4, kind: 'preset', label: '帝王满科技' });
    expect(deriveBuilding(236, 'Turks', [64], false).state).toMatchObject({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' });

    const britFull = deriveBuilding(235, 'Britons', [63, 140], true);
    expect(britFull.shapeUnlockIds).toEqual([63, 140]);
    expect(britFull.selectedCountRaw).toBe(britFull.state.selectedCount + 2);
    expect(britFull.state).toMatchObject({ activePreset: 4, kind: 'preset', label: '帝王满科技' });
    expect(deriveBuilding(235, 'Britons', [63, 140], false).state).toMatchObject({ activePreset: null, kind: 'empty', selectedCount: 0, label: '未选科技' });

    // 中国农田零科技守卫
    const farm = CORE.buildingById[50]!;
    const farmCond = resolveBuildingCondition({ core: CORE, trees: ctx.trees, building: farm, search: '?tab=sim&civ=Chinese&age=4&profile=base', surface: 'sim' });
    const farmPool = new Set(farmCond.simAvail.filter((r) => Boolean(r.ef)).map((r) => r.t.id));
    expect(
      resolveActiveSimPreset({
        age: farmCond.age,
        minAge: farmCond.minAge,
        sel: new Set(farmCond.selectedTechIds),
        selectablePool: farmPool,
        targets: buildSimPresetTargets(farmCond.simAvail, 'Chinese', farmCond.minAge),
      }),
    ).toMatchObject({ activePreset: null, kind: 'no-techs', poolCount: 0, label: '无可选科技' });
  });

  it('StatIcon 双源渲染、空键返回 null 与隔离单位回复展示试样', () => {
    expect(renderToStaticMarkup(createElement(StatIcon, { k: '', t: '空' }))).toBe('');
    expect(renderToStaticMarkup(createElement(StatIcon, { k: 'gar', t: '驻扎容量' }))).toContain('stats/garrison.webp');
    expect(renderToStaticMarkup(createElement(StatIcon, { k: 'regenPerMin', t: '生命回复' }))).toContain('stats/regen.webp');
    expect(renderToStaticMarkup(createElement(StatIcon, { k: 'regen', t: '生命回复' }))).toContain('stats/regen.webp');
    for (const key of ['los', 'acc', 'dps', 'bdr', 'minr', 'barm', 'ignore-armor']) {
      const html = renderToStaticMarkup(createElement(StatIcon, { k: key, t: key }));
      expect(html, key).toMatch(/<svg[^>]*class="[^"]*si si-line[^"]*"[^>]*aria-hidden="true"/);
      expect(html, key).toMatch(/<(?:path|circle|line|rect|polygon|polyline)\b/);
      expect(html, key).not.toContain('.webp');
    }
    for (const [stat, , ic] of SIM_ROWS) {
      if (ic !== null) expect(ic.length, `SIM_ROWS[${stat}]`).toBeGreaterThan(0);
    }

    // 隔离组件试样：使用现有 15 HP/分回复数值校验共享 StatRows 与独立 SimResultColumn（不改默认单位数据或计算）。
    const ready = mustReady('?u=38&civ=Franks&age=4&techs=');
    const base = baseStats(ready.resolved.unit);
    const cur = { ...base, bdr: 0.25, regenPerMin: 15, ca: (base.ca ?? 0) | 1 };
    const panelRows: StatRow[] = SIM_ROWS.map(([k, n, ic]) => [k, n, ic === null ? 'atk' : ic]);
    const panelHtml = renderToStaticMarkup(createElement('table', null, createElement('tbody', null, createElement(StatRows, { rows: panelRows, B: base, S: cur, C: null }))));
    expect(panelHtml).not.toMatch(/<span class="si"\s*(?:\/|>)/);
    expect(panelHtml).toContain('stats/regen.webp');
    expect(panelHtml).toContain('15 HP/分');
    expect(panelHtml).toMatch(/data-t="sim-ignore-armor"[^>]*><td><svg[^>]*si si-line/);
    expect(panelHtml).toMatch(/data-t="sim-bdr"[^>]*><td><svg[^>]*si si-line/);

    const dps = buildUnitPortraitDps(ready.resolved.unit, base, cur, undefined, false);
    const summary = summarizeSimResearch(ready.avail, ready.sel, ready.civ, ready.age);
    const resultHtml = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/simulator' },
        createElement(SimResultColumn, {
          state: ready,
          presetState: resolveActiveSimPreset({
            age: ready.age,
            minAge: ready.minAge,
            sel: ready.sel,
            selectablePool: new Set(ready.avail.filter((r) => Boolean(r.ef)).map((r) => r.t.id)),
            targets: buildSimPresetTargets(ready.avail, ready.civ, ready.minAge),
          }),
          base,
          cur,
          dps,
          cmpStats: null,
          cmpDps: null,
          cmpRelic: null,
          effectiveCost: buildSimEffectiveCost(ready.resolved.unit, 'unit', ready.civ, ready.age, ready.sel, ready.costTechs, cur.bt),
          researchSummary: summary,
          selectedReceipt: [],
          civNotes: [],
          teamBonuses: [],
          stepDiff: null,
          highlightTargetId: null,
          resultHeadingRef: { current: null },
          onJumpTarget: () => {},
          onReturnToSelection: () => {},
        }),
      ),
    );
    expect(resultHtml).not.toMatch(/<span class="si"\s*(?:\/|>)/);
    expect(resultHtml).toContain('stats/regen.webp');
    expect(resultHtml).toContain('15 HP/分');
    for (const id of ['sim-row-los', 'sim-row-acc', 'sim-row-ignore-armor', 'sim-row-bdr', 'sim-row-dps']) {
      expect(resultHtml, id).toMatch(new RegExp(`id="${id}"[^>]*><td><svg[^>]*si si-line`));
    }
  });

  it('issue 2821: 15 组多弹丸裸 DPS 脚注正反例与模拟器亚美尼亚被动/裁剪负例', () => {
    const multiNote = '按单发主攻击 ÷ 间隔，不含额外弹道';
    const singleNote = '单次主攻击 ÷ 攻击间隔';
    const groups: readonly (readonly [string, number, number | null])[] = [
      ['Armenians', 539, null], ['Armenians', 21, null], ['Armenians', 442, null],
      ['Shu', 4, 1069], ['Shu', 24, 1069], ['Shu', 492, 1069], ['Shu', 1948, 1069],
      ['Mayans', 7, 485], ['Mayans', 6, 485],
      ['Khmer', 279, 623], ['Khmer', 542, 623], ['Khmer', 1120, 623], ['Khmer', 1122, 623],
      ['Jurchens', 1948, 997], ['Wu', 1942, 1081],
    ];
    for (const [civ, uid, tid] of groups) {
      const u = CORE.unitById[uid]!;
      const b = baseStats(u);
      const techs = tid ? [CORE.techById[tid]!] : [];
      const extra = computeSecondaryProjectileExtraCount(civ, 4, u, techs) > 0;
      expect(extra, `${civ}:${uid}`).toBe(true);
      expect(buildUnitPortraitDps(u, b, b, undefined, false, true)).toMatchObject({ isMultiProjectile: true, footnote: multiNote });
      expect(buildUnitPortraitDps(u, b, b, undefined, false, false)).toMatchObject({ isMultiProjectile: false, footnote: singleNote });
    }
    const checkSim = (query: string) => {
      const s = mustReady(query);
      const u = s.resolved.unit, b = baseStats(u);
      const cur = simulate(ctx, u, s.civ, s.age, s.sel, new Set(), undefined, s.relics);
      const techs = [...s.sel].map((id) => CORE.techById[id]!).filter(Boolean);
      const extra = computeSecondaryProjectileExtraCount(s.civ, s.age, u, techs) > 0;
      return { s, extra, dps: buildUnitPortraitDps(u, b, cur, undefined, false, extra) };
    };
    for (const uid of [539, 21, 442]) {
      const arm = checkSim(`?u=${uid}&civ=Armenians&age=4&techs=`);
      expect([arm.extra, arm.dps.isMultiProjectile, arm.dps.footnote], `arm:${uid}`).toEqual([true, true, multiNote]);
    }
    const fr = checkSim('?u=442&civ=Franks&age=4&techs=');
    expect([fr.extra, fr.dps.isMultiProjectile, fr.dps.footnote]).toEqual([false, false, singleNote]);
    const shu = checkSim('?u=492&civ=Shu&age=4&techs=1069');
    expect([[...shu.s.sel], shu.extra, shu.dps.isMultiProjectile, shu.dps.footnote]).toEqual([[], false, false, singleNote]);
  });
});
