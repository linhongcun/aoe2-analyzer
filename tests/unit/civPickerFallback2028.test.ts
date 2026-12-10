/**
 * issue 2028：共享文明选择器双模式模型、五顺位确定性自动换兵与 #/duel / #/simulator 状态机单测。
 * 覆盖全目录 248 单位 × 56 文明（#/duel 与 #/simulator 双池）、AC2 全代表用例与 P2-1~P2-4 回归边界。
 */
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import treesJson from '../../data/game/trees.json';
import { buildCivPickerModel, enterTarget, formatCivSheetTitle } from '../../src/domain/civPickerModel';
import { resolveFallbackUnit } from '../../src/domain/civUnitFallback';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { makeSimContext } from '../../src/domain/simulator';
import {
  hasInvalidUnitCombatData,
  resolveSimWorkbenchState,
  transitionToCiv,
  type SimCatalogInput,
  type SimReadyState,
} from '../../src/domain/simWorkbench';
import type { Trees } from '../../src/domain/types';
import { switchSideCiv, switchSideCivWithFallback } from '../../src/features/duel/logic/duelSide';

const trees = treesJson as unknown as Trees;
const ctx = makeSimContext(CORE.techs, trees);
const catalog: SimCatalogInput = {
  units: CORE.units,
  unitById: CORE.unitById,
  techById: CORE.techById,
  fam: CORE.fam,
};

const EXCLUDED_NON_COMBAT_IDS = new Set([83, 440, 331, 42, 1260]);
const HERO_CLS = 36;

describe('civUnitFallback（issue 2028 五顺位确定性自动换兵）', () => {
  it('全目录 248 单位 × 56 文明双池遍历：全部不可训组合返回目标文明合法战斗单位，0 非法/排除/英雄命中', () => {
    const duelPool = CORE.units.filter((u) => u.civs.length > 0 && !isDuelExcludedUnit(u.id));
    const simPool = CORE.units.filter((u) => u.civs.length > 0 && !hasInvalidUnitCombatData(u));
    expect(duelPool.length).toBe(CORE.units.length - 1);
    expect(simPool.length).toBe(CORE.units.length);

    for (const [label, pool] of [
      ['duel', duelPool],
      ['simulator', simPool],
    ] as const) {
      const poolIds = new Set(pool.map((u) => u.id));
      let untrainablePairs = 0;
      for (const u of pool) {
        for (const c of civs) {
          if (u.civs.includes(c.en)) continue;
          untrainablePairs += 1;
          const res = resolveFallbackUnit(u, c.en, pool, CORE.unitById, { fam: CORE.fam });
          expect(res, `${label}: ${u.id}(${u.zh}) -> ${c.en}`).not.toBeNull();
          const target = res!.unit;
          expect(poolIds.has(target.id), `${label}: target ${target.id} must be in pool`).toBe(true);
          expect(target.civs.includes(c.en), `${label}: ${c.en} must train ${target.id}`).toBe(true);
          expect(EXCLUDED_NON_COMBAT_IDS.has(target.id), `${label}: excluded target ${target.id}`).toBe(false);
          expect(target.cls.includes(HERO_CLS), `${label}: hero target ${target.id}`).toBe(false);
          expect(target.atk, `${label}: non-combat atk<=0 target ${target.id}`).toBeGreaterThan(0);
          expect(res!.priority).toBeGreaterThanOrEqual(1);
          expect(res!.priority).toBeLessThanOrEqual(5);
        }
      }
      expect(untrainablePairs, label).toBeGreaterThan(10_000);
    }
  });

  it('锁定 PRD AC2 全部代表性转换、真实 unitRoles 骆驼马厩落点及关键边界', () => {
    const duelPool = CORE.units.filter((u) => u.civs.length > 0 && !isDuelExcludedUnit(u.id));
    const check = (fromId: number, civEn: string, expectedId: number, expectedPriority: number) => {
      const origin = CORE.unitById[fromId]!;
      const res = resolveFallbackUnit(origin, civEn, duelPool, CORE.unitById, { fam: CORE.fam });
      expect(res, `${origin.zh}(${fromId}) -> ${civEn}`).not.toBeNull();
      expect(res!.unit.id, `${origin.zh}(${fromId}) -> ${civEn}`).toBe(expectedId);
      expect(res!.priority, `${origin.zh}(${fromId}) -> ${civEn}`).toBe(expectedPriority);
    };

    // AC2 游侠（569）代表性转换
    check(569, 'Persians', 1813, 1); // 萨瓦尔
    check(569, 'Poles', 283, 1); // 重装骑士
    check(569, 'Chinese', 283, 1); // 重装骑士
    check(569, 'Britons', 283, 1); // 重装骑士
    check(569, 'Danes', 38, 1); // 骑士
    check(569, 'Shu', 1946, 4); // 重装黑光铠骑兵
    check(569, 'Aztecs', 726, 5); // 精锐豹勇士

    // AC2 补充代表转换
    check(474, 'Poles', 2701, 2); // 重装骑射手 -> 重装骑马弩兵
    check(474, 'Franks', 2701, 2); // 重装骑射手 -> 重装骑马弩兵
    check(359, 'Poles', 358, 1); // 长戟兵 -> 长枪兵
    check(359, 'Turks', 93, 1); // 长戟兵 -> 长矛兵
    check(8, 'Franks', 281, 3); // 长弓兵 -> 掷斧兵
    check(530, 'Franks', 531, 3); // 精锐长弓兵 -> 精锐掷斧兵

    // 关键边界：双向区域替代（含跨档位）、多叉升级分支、英雄隔离、骆驼用真实 unitRoles 命中马厩顺位 4
    check(2701, 'Huns', 474, 2);
    check(2701, 'Chinese', 39, 2);
    check(474, 'Bohemians', 2700, 2);
    check(441, 'Poles', 1707, 1); // 翼骑兵 -> 波兰翼骑兵
    check(1707, 'Franks', 546, 1); // 波兰翼骑兵 -> 轻型骑兵
    check(1954, 'Franks', 281, 3); // 曹操（英雄）-> 掷斧兵（绝不落英雄）
    check(1966, 'Wei', 1949, 3); // 刘备（英雄）-> 虎豹骑（绝不落曹操）
    check(1225, 'Poles', 1701, 3); // 保加利亚骑兵 -> 奥布奇战锤兵
    const camelToFranks = resolveFallbackUnit(CORE.unitById[329]!, 'Franks', duelPool, CORE.unitById, { fam: CORE.fam })!;
    expect(camelToFranks.priority).toBe(4);
    expect(camelToFranks.unit.b).toBe(101); // 走真实 unitRoles.ts（cls 30 属 mounted/cavalry）命中马厩骑兵

    // 顺位 6：极端裁剪池缺失城堡独特单位时按 sortUnitFamilies 稳定兜底
    const tinyPool = [CORE.unitById[93]!, CORE.unitById[4]!];
    const extreme = resolveFallbackUnit(CORE.unitById[569]!, 'Aztecs', tinyPool, CORE.unitById, { fam: CORE.fam })!;
    expect(extreme.priority).toBe(6);
    expect(extreme.unit.civs.includes('Aztecs')).toBe(true);
  });
});

describe('civPickerModel（issue 2028 双模式分组、空态逐字文案、标题去重与 enterTarget 竞态保护）', () => {
  const paladin = CORE.unitById[569]!;
  const archer = CORE.unitById[4]!;

  it('模式 1：受限单位分组全量可选、56 国单位自动退 plain、开关两态 enterTarget 竞态保护与真实空态', () => {
    const defaultModel = buildCivPickerModel({
      allowed: paladin.civs,
      query: '',
      scope: { kind: 'unit', name: paladin.zh },
      allowUnavailable: true,
      onlyAvailable: false,
    });
    expect(defaultModel.mode).toBe('mode1');
    expect(defaultModel.totalCivs).toBe(civs.length);
    expect(defaultModel.availCount).toBe(paladin.civs.length);
    expect(defaultModel.shownCivCount).toBe(civs.length);
    expect(defaultModel.rows.some((r) => r.kind === 'section' && r.group === 'available')).toBe(true);
    expect(defaultModel.rows.some((r) => r.kind === 'section' && r.group === 'unavailable')).toBe(true);

    // 默认关开关：搜「波兰」同 tick 按 Enter 立即选中 Poles
    expect(enterTarget('波兰', '', defaultModel.opts, 0, defaultModel.activePool, false)).toBe('Poles');

    // 开开关：列表仅保留可训练文明，搜「波兰」同 tick 按 Enter 绝不误选隐藏文明
    const filteredModel = buildCivPickerModel({
      allowed: paladin.civs,
      query: '波兰',
      scope: { kind: 'unit', name: paladin.zh },
      allowUnavailable: true,
      onlyAvailable: true,
    });
    expect(filteredModel.hasVisibleItem).toBe(false);
    expect(enterTarget('波兰', '波兰', filteredModel.opts, 0, filteredModel.activePool, false)).toBeUndefined();
    expect(filteredModel.empty).toEqual({
      kind: 'mode1-filtered',
      main: `当前仅显示可训练「游侠」的 ${paladin.civs.length} 个文明，波兰无法训练「游侠」`,
      sub: `查看全部 ${civs.length} 个文明后可直接点选并自动切换为该文明可用单位`,
      actionLabel: `查看全部 ${civs.length} 个文明`,
    });

    // 真正无匹配（zzzz）保留原拼音提示
    const zzzzModel = buildCivPickerModel({
      allowed: paladin.civs,
      query: 'zzzz',
      scope: { kind: 'unit', name: paladin.zh },
      allowUnavailable: true,
      onlyAvailable: true,
    });
    expect(zzzzModel.empty).toEqual({ kind: 'not-found', main: '没有找到“zzzz”', hint: '可以试试英文名或拼音' });

    // 56 国全可训单位（步弓手）自动退 plain，无冗余开关与分组
    const fullModel = buildCivPickerModel({
      allowed: archer.civs,
      query: '',
      scope: { kind: 'unit', name: archer.zh },
      allowUnavailable: true,
    });
    expect(fullModel.mode).toBe('plain');
    expect(fullModel.rows.some((r) => r.kind === 'section')).toBe(false);
  });

  it('模式 2：范围说明、对照主文明空态、不可选实体空态、禁用组 hasVisibleItem 与抽屉标题去重', () => {
    // 游侠对照文明（主文明 Franks）搜法兰克 -> 主文明不可作对照
    const cmpMain = buildCivPickerModel({
      allowed: paladin.civs.filter((en) => en !== 'Franks'),
      query: '法兰克',
      scope: { kind: 'unit', name: paladin.zh },
      excludeCiv: 'Franks',
      none: '不对比',
    });
    expect(cmpMain.mode).toBe('mode2');
    expect(cmpMain.scopeBanner).toBe(`仅显示可训练「游侠」的其他 ${paladin.civs.length - 1} 个对照文明（不含当前文明法兰克）`);
    expect(cmpMain.empty).toEqual({
      kind: 'mode2-excluded',
      main: '法兰克已是当前文明，无法作为对照',
      sub: '请选择其他可训练「游侠」的文明进行对照',
      actionLabel: '清空搜索',
    });

    // 独有单位（长弓兵 8）对照文明：0 可对照
    const longbow = CORE.unitById[8]!;
    const uniqueCmp = buildCivPickerModel({
      allowed: longbow.civs.filter((en) => en !== 'Britons'),
      query: '',
      scope: { kind: 'unit', name: longbow.zh },
      excludeCiv: 'Britons',
      none: '不对比',
    });
    expect(uniqueCmp.scopeBanner).toBe('仅不列颠可训练「长弓兵」，暂无其他可对照文明');

    // 城楼（1665，仅西西里）搜波兰 -> 建筑动词「没有」
    const donjon = CORE.buildingById[1665]!;
    const bldEmpty = buildCivPickerModel({
      allowed: donjon.civs,
      query: '波兰',
      scope: { kind: 'building', name: donjon.zh },
    });
    expect(bldEmpty.scopeBanner).toBe(`仅显示拥有「${donjon.zh}」的 1 / ${civs.length} 个文明`);
    expect(bldEmpty.empty?.kind).toBe('mode2-excluded');
    expect(bldEmpty.empty?.main).toBe(`波兰没有「${donjon.zh}」`);

    // 加成筛选收窄搜未命中文明
    const bonusEmpty = buildCivPickerModel({
      allowed: ['Franks', 'Britons'],
      query: '波兰',
      scope: { kind: 'bonuses' },
    });
    expect(bonusEmpty.scopeBanner).toBe(`仅显示命中当前加成筛选的 2 / ${civs.length} 个文明`);
    expect(bonusEmpty.empty?.main).toBe('波兰未命中当前加成筛选');

    // P2-3：isEnabled 禁用组搜索仅命中禁用项时 hasVisibleItem 为 true，不误显无结果空态
    const disabledHit = buildCivPickerModel({
      query: '波兰',
      isEnabled: (en) => en !== 'Poles',
      disabledGroup: '缺少本方案已成军兵种',
    });
    expect(disabledHit.opts.length).toBe(0);
    expect(disabledHit.hasVisibleItem).toBe(true);
    expect(disabledHit.empty).toBeNull();

    // 标题前缀去重
    expect(formatCivSheetTitle('选择文明')).toBe('选择文明');
    expect(formatCivSheetTitle('跳到文明')).toBe('跳到文明');
    expect(formatCivSheetTitle('切换文明')).toBe('切换文明');
    expect(formatCivSheetTitle('A 方文明')).toBe('选择 A 方文明');
    expect(formatCivSheetTitle('对照文明')).toBe('选择对照文明');
    expect(formatCivSheetTitle('文明')).toBe('选择文明');
  });
});

describe('#/duel 与 #/simulator 自动换兵与伴随清理（issue 2028）', () => {
  it('#/duel switchSideCivWithFallback：可训文明等价 switchSideCiv，不可训文明自动换兵、退子形态并裁剪科技', () => {
    const data = { units: CORE.units, byId: CORE.unitById, techById: CORE.techById, trees, fam: CORE.fam };
    const paladin = CORE.unitById[569]!;

    // 可训文明（Franks -> Teutons）：与 switchSideCiv 完全等价
    const baseSpec = { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: [67, 68, 493] as number[] };
    const trainable = switchSideCivWithFallback(ctx, data, baseSpec, paladin, false, 'Teutons');
    expect(trainable.switched).toBeNull();
    expect(trainable.spec).toEqual(switchSideCiv(data, baseSpec, paladin, 'Teutons'));

    // 不可训文明（Franks 游侠含骑士精神 493 + 锻造 67 + 铸铁 68 + 弹道学 93 -> Aztecs 精锐豹勇士 726）：裁剪 493 与 93，保留 67/68
    const toAztecs = switchSideCivWithFallback(
      ctx,
      data,
      { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: [67, 68, 493, 93] },
      paladin,
      false,
      'Aztecs',
    );
    expect(toAztecs.spec.uid).toBe(726);
    expect(toAztecs.spec.civ).toBe('Aztecs');
    expect(toAztecs.spec.techs).toEqual([67, 68]);
    expect(toAztecs.switched).toMatchObject({ civEn: 'Aztecs', fromUnitZh: '游侠', toUnitZh: '精锐豹勇士', exitedSubform: false });

    // 下马子形态（1252，父单位 1225 保加利亚骑兵）切波兰 -> 退出子形态落 1701 奥布奇战锤兵
    const konnik = CORE.unitById[1225]!;
    const fromSubform = switchSideCivWithFallback(
      ctx,
      data,
      { uid: 1252, civ: 'Bulgarians', age: 4, ageSet: true, techs: 'f' },
      konnik,
      true,
      'Poles',
    );
    expect(fromSubform.spec.uid).toBe(1701);
    expect(fromSubform.switched).toMatchObject({ civEn: 'Poles', fromUnitZh: '保加利亚骑兵', toUnitZh: '奥布奇战锤兵', exitedSubform: true });
  });

  it('#/simulator transitionToCiv：自动换兵、子形态退出、对照与圣物清理及合并通知', () => {
    const lith = resolveSimWorkbenchState('?u=569&civ=Lithuanians&age=4&techs=67,435&cmp=Franks&relics=3', null, catalog, ctx) as SimReadyState;
    expect(lith.mode).toBe('ready');
    const toAztecs = transitionToCiv(lith, 'Aztecs', catalog, ctx)!;
    expect(toAztecs.next.mode).toBe('ready');
    if (toAztecs.next.mode === 'ready') {
      expect(toAztecs.next.resolved.unit.id).toBe(726);
      expect(toAztecs.next.civ).toBe('Aztecs');
      expect(toAztecs.next.cmp).toBe('');
      expect(toAztecs.next.relics).toBe(0);
      expect(toAztecs.next.sel.has(67)).toBe(true);
      expect(toAztecs.next.sel.has(435)).toBe(false);
    }
    expect(toAztecs.notice).toContain('阿兹特克无法训练游侠，已自动切换为精锐豹勇士（可在单位选择器改选其他兵种）');
    expect(toAztecs.notice).toContain('已取消 1 项不适用的科技：血统');
    expect(toAztecs.notice).toContain('对照文明已恢复为“不对比”');
    expect(toAztecs.notice).toContain('圣物数已清零');

    // 下马保加利亚骑兵（1252）切波兰 -> 退出子形态并换奥布奇战锤兵
    const dismounted = resolveSimWorkbenchState('?u=1252&civ=Bulgarians&age=4&techs=', null, catalog, ctx) as SimReadyState;
    expect(dismounted.resolved.isSubform).toBe(true);
    const toPoles = transitionToCiv(dismounted, 'Poles', catalog, ctx)!;
    expect(toPoles.next.mode).toBe('ready');
    if (toPoles.next.mode === 'ready') {
      expect(toPoles.next.resolved.unit.id).toBe(1701);
      expect(toPoles.next.resolved.isSubform).toBe(false);
    }
    expect(toPoles.notice).toBe('波兰无法训练保加利亚骑兵，已退出子形态并自动切换为奥布奇战锤兵（可在单位选择器改选其他兵种）。');

    // 外部不可用深链保留 untrainable 态，主动选不可训文明后自动换兵恢复 ready
    const unavail = resolveSimWorkbenchState('?u=569&civ=Aztecs', null, catalog, ctx);
    expect(unavail.mode).toBe('untrainable');
    if (unavail.mode === 'untrainable') {
      const recoverPoles = transitionToCiv(unavail, 'Poles', catalog, ctx)!;
      expect(recoverPoles.next.mode).toBe('ready');
      if (recoverPoles.next.mode === 'ready') {
        expect(recoverPoles.next.civ).toBe('Poles');
        expect(recoverPoles.next.resolved.unit.id).toBe(283);
      }
      expect(recoverPoles.notice).toContain('波兰无法训练游侠，已自动切换为重装骑士');
    }
    const unavailKnight = resolveSimWorkbenchState('?u=38&civ=Aztecs', null, catalog, ctx);
    expect(unavailKnight.mode).toBe('untrainable');
    if (unavailKnight.mode === 'untrainable') {
      const recoverShu = transitionToCiv(unavailKnight, 'Shu', catalog, ctx)!;
      expect(recoverShu.next.mode).toBe('ready');
      if (recoverShu.next.mode === 'ready') {
        expect(recoverShu.next.civ).toBe('Shu');
        expect(recoverShu.next.resolved.unit.id).toBe(546);
      }
      expect(recoverShu.notice).toContain('蜀无法训练骑士，已自动切换为轻型骑兵');
    }
  });
});
