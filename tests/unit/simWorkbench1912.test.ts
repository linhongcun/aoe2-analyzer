import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { collapse } from '../../src/domain/family';
import { presetCostTechIds } from '../../src/domain/simEffectiveCost';
import { allNumeric, presetUpTo } from '../../src/domain/simulator';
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
import { ctx } from './helpers';

const catalog: SimCatalogInput = {
  units: CORE.units,
  unitById: CORE.unitById,
  techById: CORE.techById,
  fam: CORE.fam,
};

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
}

function throwingStorage(): StorageLike {
  const fail = () => {
    throw new Error('SecurityError');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

function mustReady(search: string, memory: ReturnType<typeof readLastSimMemory> = null): SimReadyState {
  const s = resolveSimWorkbenchState(search, memory, catalog, ctx);
  expect(s.mode).toBe('ready');
  if (s.mode !== 'ready') throw new Error(`Expected ready, got ${s.mode}`);
  return s;
}

describe('Issue 1912 科技模拟器独立工作台领域状态机', () => {
  it('默认态、回访记忆优先级与无 u 显式 civ=Aztecs 不可训练态', () => {
    const def = mustReady('');
    expect(def.resolved.unit.id).toBe(DEFAULT_SIM_UNIT_ID);
    expect(def.civ).toBe(DEFAULT_SIM_CIV);
    expect(def.age).toBe(DEFAULT_SIM_AGE);
    expect([...def.sel]).toEqual([]);
    expect(def.explicitUrl).toBe(false);

    const mem = { v: 1 as const, unitId: 4, civ: 'Britons' };
    const revisited = mustReady('', mem);
    expect(revisited.resolved.unit.id).toBe(4);
    expect(revisited.civ).toBe('Britons');
    expect(revisited.age).toBe(4);
    expect([...revisited.sel]).toEqual([]);
    expect(revisited.explicitUrl).toBe(false);

    // 清空记忆后同无参路径立刻回默认骑士 + 法兰克（对应工作台 memoryRev 重置路径）
    const afterClear = mustReady('', null);
    expect(afterClear.resolved.unit.id).toBe(DEFAULT_SIM_UNIT_ID);
    expect(afterClear.civ).toBe(DEFAULT_SIM_CIV);

    // 显式 URL 优先于本地记忆
    const explicit = mustReady('?u=38&civ=Franks&age=4&techs=67', mem);
    expect(explicit.resolved.unit.id).toBe(38);
    expect(explicit.civ).toBe('Franks');
    expect([...explicit.sel]).toEqual([67]);
    expect(explicit.explicitUrl).toBe(true);

    // 无 u 但带 civ=Aztecs：按默认骑士进入不可训练态
    const noUnitAztecs = resolveSimWorkbenchState('?civ=Aztecs', mem, catalog, ctx);
    expect(noUnitAztecs.mode).toBe('untrainable');
    if (noUnitAztecs.mode === 'untrainable') {
      expect(noUnitAztecs.resolved.unit.id).toBe(38);
      expect(noUnitAztecs.civ).toBe('Aztecs');
      expect(noUnitAztecs.suggestedCiv).toBe('Franks');
    }
  });

  it('localStorage 容错、坏记忆回退与半坏记忆保留合法单位', () => {
    const bad = throwingStorage();
    expect(readLastSimMemory(bad)).toBeNull();
    expect(() => writeLastSimMemory(bad, 4, 'Britons')).not.toThrow();
    expect(() => clearLastSimMemory(bad)).not.toThrow();

    const store = memoryStorage();
    writeLastSimMemory(store, 4, 'Britons');
    expect(readLastSimMemory(store)).toEqual({ v: 1, unitId: 4, civ: 'Britons' });
    clearLastSimMemory(store);
    expect(readLastSimMemory(store)).toBeNull();

    for (const raw of ['{bad', 'null', '[]', '{"v":2,"unitId":4,"civ":"Britons"}', '{"v":1,"unitId":0,"civ":"Britons"}', '{"v":1,"unitId":4,"civ":""}']) {
      expect(readLastSimMemory(memoryStorage({ [SIM_LAST_STORAGE_KEY]: raw }))).toBeNull();
    }

    // 未知 unitId 回退默认示例
    const unknownMem = mustReady('', { v: 1, unitId: 999999, civ: 'Franks' });
    expect(unknownMem.resolved.unit.id).toBe(38);
    expect(unknownMem.civ).toBe('Franks');

    // 合法单位 + 不可训练/未知文明：保留单位并走 fallbackCivForUnit
    const badCivKnight = mustReady('', { v: 1, unitId: 38, civ: 'Aztecs' });
    expect(badCivKnight.resolved.unit.id).toBe(38);
    expect(badCivKnight.civ).toBe('Franks');

    const badCivPlumed = mustReady('', { v: 1, unitId: 763, civ: 'NoSuchCiv' });
    expect(badCivPlumed.resolved.unit.id).toBe(763);
    expect(badCivPlumed.civ).toBe('Mayans');

    // 资料异常单位或空 civs 单位在记忆中静默回退默认示例
    const brokenUnit: Unit = { ...CORE.unitById[4]!, atks: [['类别99', 1]] };
    const emptyCivUnit: Unit = { ...CORE.unitById[4]!, id: 999001, civs: [] };
    const customCat: SimCatalogInput = {
      ...catalog,
      units: [...catalog.units, emptyCivUnit],
      unitById: { ...catalog.unitById, 4: brokenUnit, 999001: emptyCivUnit },
    };
    const brokenFallback = resolveSimWorkbenchState('', { v: 1, unitId: 4, civ: 'Britons' }, customCat, ctx);
    expect(brokenFallback.mode).toBe('ready');
    if (brokenFallback.mode === 'ready') expect(brokenFallback.resolved.unit.id).toBe(38);

    const emptyFallback = resolveSimWorkbenchState('', { v: 1, unitId: 999001, civ: 'Britons' }, customCat, ctx);
    expect(emptyFallback.mode).toBe('ready');
    if (emptyFallback.mode === 'ready') expect(emptyFallback.resolved.unit.id).toBe(38);
  });

  it('查询参数编解码往返、%2C 解码与脏值净化', () => {
    const encoded = encodeSimWorkbenchQuery({ unitId: 38, civ: 'Lithuanians', age: 4, techIds: [68, 67, 67], cmp: 'Teutons', relics: 3 });
    expect(encoded).toBe('?u=38&civ=Lithuanians&age=4&techs=67,68&cmp=Teutons&relics=3');

    const parsed = parseSimWorkbenchQuery(encoded);
    expect(parsed).toMatchObject({ hasExplicitParams: true, unitId: 38, rawCiv: 'Lithuanians', age: 4, techIds: [67, 68], cmp: 'Teutons', dirty: false });

    const percentComma = parseSimWorkbenchQuery('?u=38&civ=Franks&age=4&techs=67%2C68&relics=2');
    expect(percentComma.techIds).toEqual([67, 68]);
    expect(percentComma.dirty).toBe(true);

    // 非圣物文明法兰克自动剥离 relics
    const franksState = mustReady('?u=38&civ=franks&age=4&techs=67%2C68&relics=2&cmp=Franks');
    expect(encodeReadyStateQuery(franksState)).toBe('?u=38&civ=Franks&age=4&techs=67,68');

    // 重复键与脏值标记 dirty
    expect(parseSimWorkbenchQuery('?u=38&u=4&age=9&techs=67,abc,67').dirty).toBe(true);
  });

  it('换单位状态裁剪、固定点传递前置裁剪与超 3 项提示截断', () => {
    const knightForging = mustReady('?u=38&civ=Franks&age=4&techs=67');
    const toArcher = transitionToUnit(knightForging, 4, catalog, ctx)!;
    expect(toArcher.next.mode).toBe('ready');
    if (toArcher.next.mode === 'ready') {
      expect(toArcher.next.civ).toBe('Franks');
      expect(toArcher.next.age).toBe(4);
      expect([...toArcher.next.sel]).toEqual([]);
    }
    expect(toArcher.notice).toBe('已取消 1 项不适用的科技：锻造。');

    // 法兰克骑士（锻造 67 + 畜牧 39）-> 游侠（569）：全部保留，无提示
    const knightTwo = mustReady('?u=38&civ=Franks&age=4&techs=39,67');
    const toPaladin = transitionToUnit(knightTwo, 569, catalog, ctx)!;
    expect(toPaladin.notice).toBeNull();
    if (toPaladin.next.mode === 'ready') expect([...toPaladin.next.sel].sort((a, b) => a - b)).toEqual([39, 67]);

    // 固定点传递前置裁剪：68 铸铁 + 75 鼓风炉缺 67 锻造时全数剔除
    const pruned = pruneTechsForTarget(ctx, CORE.unitById[38]!, 'Franks', 4, [68, 75], CORE.techById);
    expect([...pruned.kept]).toEqual([]);
    expect(pruned.removedTechIds).toEqual([68, 75]);

    // 超过 3 项取消时截断前 3 项 + " 等"
    const notice4 = formatSimAdjustNotice({ removedTechIds: [67, 68, 75, 39] }, CORE.techById);
    expect(notice4).toBe('已取消 4 项不适用的科技：锻造、铸铁、鼓风炉 等。');
    expect(SIM_RESET_NOTICE).toBe('已重置为默认示例：骑士 · 法兰克 · 帝王时代。');
  });

  it('两类文明回退与全库 3 对普通/精锐文明范围差异、.form 子形态切换', () => {
    expect(fallbackCivForUnit(CORE.unitById[38]!)).toBe('Franks');
    expect(fallbackCivForUnit(CORE.unitById[763]!)).toBe('Mayans');
    expect(activeSwitchCivForUnit(CORE.unitById[6]!, 'Turks')).toEqual({ civ: 'Armenians', switched: true });

    // 3 对普通/精锐文明范围缩小
    const cases: readonly [number, string, number, string][] = [
      [7, 'Turks', 6, 'Armenians'],
      [420, 'Franks', 691, 'Bengalis'],
      [1132, 'Dravidians', 1134, 'Bengalis'],
    ];
    for (const [baseId, startCiv, eliteId, expectedCiv] of cases) {
      const start = mustReady(`?u=${baseId}&civ=${startCiv}&age=4&techs=`);
      expect(resolveTierSwitchTarget(start.resolved, CORE.fam, 'elite')).toBe(eliteId);
      const switched = transitionToUnit(start, eliteId, catalog, ctx)!;
      expect(switched.next.mode).toBe('ready');
      if (switched.next.mode === 'ready') expect(switched.next.civ).toBe(expectedCiv);
      expect(switched.notice).toContain(`已自动切换为`);
    }

    // 3 组 .form 子形态切换与切档保留子形态
    const konnik = mustReady('?u=1225&civ=Bulgarians&age=4&techs=');
    expect(resolveFormSwitchTarget(konnik.resolved, 'sub')).toBe(1252);
    const dismounted = transitionToUnit(konnik, 1252, catalog, ctx)!;
    expect(dismounted.next.mode).toBe('ready');
    if (dismounted.next.mode === 'ready') {
      expect(dismounted.next.resolved.isSubform).toBe(true);
      expect(dismounted.next.costTechs).toEqual([]);
      expect(resolveTierSwitchTarget(dismounted.next.resolved, CORE.fam, 'elite')).toBe(1253);
    }

    const ratha = mustReady('?u=1759&civ=Bengalis&age=4&techs=');
    expect(resolveFormSwitchTarget(ratha.resolved, 'sub')).toBe(1738);
    const shuChariot = mustReady('?u=1962&civ=Shu&age=4&techs=');
    expect(resolveFormSwitchTarget(shuChariot.resolved, 'sub')).toBe(1980);
  });

  it('EARLY_UNIT_AGES 真实登记条目、时代抬升/降时代、圣物与对照清理、勾选抬时代与预设同源', () => {
    // P2-1：使用 EARLY_UNIT_AGES 真实登记条目（358 长枪兵、283 重装骑士、1258 轻型冲车）
    expect(minUnitSimAge(CORE.unitById[358]!, 'Armenians')).toBe(2);
    expect(minUnitSimAge(CORE.unitById[358]!, 'Franks')).toBe(3);
    expect(minUnitSimAge(CORE.unitById[283]!, 'Burgundians')).toBe(3);
    expect(minUnitSimAge(CORE.unitById[283]!, 'Franks')).toBe(4);
    expect(minUnitSimAge(CORE.unitById[1258]!, 'Cumans')).toBe(2);
    expect(minUnitSimAge(CORE.unitById[1258]!, 'Franks')).toBe(3);

    // 封建步弓手 -> 城堡骑士：时代自动抬升到城堡时代
    const feudalArcher = mustReady('?u=4&civ=Franks&age=2&techs=');
    const toKnight = transitionToUnit(feudalArcher, 38, catalog, ctx)!;
    expect(toKnight.next.mode).toBe('ready');
    if (toKnight.next.mode === 'ready') expect(toKnight.next.age).toBe(3);
    expect(toKnight.notice).toContain('时代已调整为城堡时代');

    // 手动降时代剔除超龄科技与衍生科技
    const impKnight = mustReady('?u=38&civ=Franks&age=4&techs=67,68,80,81,82');
    const toCastle = transitionToAge(impKnight, 3, catalog, ctx);
    expect(toCastle.next.mode).toBe('ready');
    if (toCastle.next.mode === 'ready') {
      expect(toCastle.next.age).toBe(3);
      expect(toCastle.next.sel.has(80)).toBe(false);
    }
    expect(toCastle.notice).toContain('已取消');

    // 立陶宛骑士（3 圣物 + 对照法兰克）切至法兰克：清对照 + 清圣物
    const lith = mustReady('?u=38&civ=Lithuanians&age=4&techs=&cmp=Franks&relics=3');
    expect(lith.relics).toBe(3);
    const toFranks = transitionToCiv(lith, 'Franks', catalog, ctx)!;
    expect(toFranks.next.mode).toBe('ready');
    if (toFranks.next.mode === 'ready') {
      expect(toFranks.next.cmp).toBe('');
      expect(toFranks.next.relics).toBe(0);
    }
    expect(toFranks.notice).toBe('对照文明已恢复为“不对比”；圣物数已清零。');

    // P2-3：勾选高时代科技自动抬升时代；预设与 allNumeric / presetUpTo + presetCostTechIds 同源
    const castleKnight = mustReady('?u=38&civ=Franks&age=3&techs=');
    const withPlateBarding = toggleWorkbenchTech(castleKnight, 80, catalog, ctx);
    expect(withPlateBarding.age).toBe(4);
    expect(withPlateBarding.sel.has(80)).toBe(true);
    expect(withPlateBarding.sel.has(82)).toBe(true);
    expect(withPlateBarding.sel.has(81)).toBe(true);

    // 带费用科技的单位（例如哥特步兵/骑士或马莱象兵或拜占庭/法兰克等带造价折扣科技的单位）
    const gothChamp = mustReady('?u=74&civ=Goths&age=4&techs=');
    const fullGoth = applyWorkbenchPreset(gothChamp, 'all', catalog, ctx);
    const impGoth = applyWorkbenchPreset(gothChamp, 4, catalog, ctx);
    const expectedAll = new Set([...allNumeric(gothChamp.avail), ...presetCostTechIds(gothChamp.costTechs, 'all')]);
    expect([...fullGoth.sel].sort((a, b) => a - b)).toEqual([...expectedAll].sort((a, b) => a - b));
    expect(fullGoth.age).toBe(4);
    expect(impGoth.age).toBe(fullGoth.age);
    expect([...impGoth.sel].sort((a, b) => a - b)).toEqual([...fullGoth.sel].sort((a, b) => a - b));
    const castlePreset = applyWorkbenchPreset(gothChamp, 3, catalog, ctx);
    const expectedCastle = new Set([...presetUpTo(gothChamp.avail, 3, 'Goths'), ...presetCostTechIds(gothChamp.costTechs, 3)]);
    expect([...castlePreset.sel].sort((a, b) => a - b)).toEqual([...expectedCastle].sort((a, b) => a - b));
  });

  it('三种不可算态与经 UnitPicker 直接恢复行为（含 P2-5）', () => {
    // 1. untrainable
    const unavail = resolveSimWorkbenchState('?u=38&civ=Aztecs', null, catalog, ctx);
    expect(unavail.mode).toBe('untrainable');
    if (unavail.mode === 'untrainable') {
      expect(unavail.civ).toBe('Aztecs');
      expect(unavail.suggestedCiv).toBe('Franks');
      // 选当前文明可训练单位（步弓手 4）：保留阿兹特克且不出切换提示
      const pickValid = transitionToUnit(unavail, 4, catalog, ctx)!;
      expect(pickValid.next.mode).toBe('ready');
      if (pickValid.next.mode === 'ready') expect(pickValid.next.civ).toBe('Aztecs');
      expect(pickValid.notice).toBeNull();
      // 选当前文明不可训练单位（羽箭手 763）：自动切玛雅并出提示
      const pickOther = transitionToUnit(unavail, 763, catalog, ctx)!;
      expect(pickOther.next.mode).toBe('ready');
      if (pickOther.next.mode === 'ready') expect(pickOther.next.civ).toBe('Mayans');
      expect(pickOther.notice).toContain('阿兹特克无法训练羽箭手，已自动切换为玛雅');
    }

    // 2. not-found
    const notFound = resolveSimWorkbenchState('?u=999999', null, catalog, ctx);
    expect(notFound.mode).toBe('not-found');
    expect(resolveSimWorkbenchState('?u=abc', null, catalog, ctx).mode).toBe('not-found');
    // 经 UnitPicker 选新单位走 fallbackCivForUnit 且不出切换提示
    const recoverKnight = transitionToUnit(notFound, 38, catalog, ctx)!;
    expect(recoverKnight.next.mode).toBe('ready');
    if (recoverKnight.next.mode === 'ready') expect(recoverKnight.next.civ).toBe('Franks');
    expect(recoverKnight.notice).toBeNull();

    // 3. invalid-data
    for (const u of CORE.units) expect(hasInvalidUnitCombatData(u), `unit ${u.id}`).toBe(false);
    const badDup: Unit = {
      ...CORE.unitById[38]!,
      atks: [
        ['近战', 10],
        ['近战', 10],
      ],
    };
    expect(hasInvalidUnitCombatData(badDup)).toBe(true);
    const badCat: SimCatalogInput = { ...catalog, unitById: { ...catalog.unitById, 38: badDup } };
    const invalidState = resolveSimWorkbenchState('?u=38&civ=Franks', null, badCat, ctx);
    expect(invalidState.mode).toBe('invalid-data');
    const recoverFromInvalid = transitionToUnit(invalidState, 4, badCat, ctx)!;
    expect(recoverFromInvalid.next.mode).toBe('ready');
    if (recoverFromInvalid.next.mode === 'ready') expect(recoverFromInvalid.next.civ).toBe('Franks');
    expect(recoverFromInvalid.notice).toBeNull();
  });

  it('运行时候选池与源码静态守卫（零硬编码计数、零 displayAge、零 SimPanel、零 features/units、零 embedded）', () => {
    const pool = collapse(CORE.units, CORE.fam).filter((entry) => entry.u.civs.length > 0);
    expect(pool.length).toBeGreaterThan(100);
    expect(pool.every((entry) => entry.u.civs.length > 0)).toBe(true);

    const simFiles: string[] = ['src/domain/simWorkbench.ts', 'src/domain/simWorkbenchCodec.ts'];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(?:ts|tsx|css)$/.test(entry.name)) simFiles.push(full);
      }
    };
    walk('src/features/simulator');

    for (const file of simFiles) {
      const text = readFileSync(file, 'utf8');
      expect(text, `${file} 禁止写死目录计数`).not.toMatch(/\b(?:163|49|82|39)\b/);
      expect(text, `${file} 禁止导入 displayAge`).not.toContain('displayAge');
      expect(text, `${file} 禁止导入 SimPanel`).not.toMatch(/\bSimPanel\b/);
      expect(text, `${file} 禁止跨 feature 导入 units`).not.toContain('features/units');
      expect(text, `${file} 禁止使用 embedded 模式`).not.toContain('embedded');
    }
  });
});
