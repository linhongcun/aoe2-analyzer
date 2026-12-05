import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { breakEven } from '../../src/domain/breakEven';
import { contactFight, contactFighterError } from '../../src/domain/contactFight';
import { countForBudget, duel, groupFight, oneVOneFight, type Fighter } from '../../src/domain/duel';
import { collectDuelUnmodeled, detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import {
  estimateMixedTrampleExtraTargets,
  estimateTrampleExtraTargets,
  formatTrampleFixed,
  formatTramplePercent,
  formatTrampleRadius,
  isModeledMeleeTrampleTech,
  resolveMeleeTrample,
  trampleExtraTargetCap,
  type MeleeTrampleSourceKind,
} from '../../src/domain/meleeTrample';
import { mixedFight } from '../../src/domain/mixedFight';
import { simTechs } from '../../src/domain/simulator';
import type { Unit } from '../../src/domain/types';
import { resolveUnitAoeProfile } from '../../src/domain/unitAoeProfile';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { ctx } from './helpers';

function resolveSide(uid: number, civ: string, age = 4, techs: 'f' | 'c' | number[] = 'f'): Resolved {
  const s = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(s)) throw new Error(`${civ} cannot train ${uid}`);
  return s;
}

function makeFighter(partial: Partial<Fighter> & { hp: number; attack: Record<string, number> }): Fighter {
  return {
    name: 'Test',
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2,
    acc: 1,
    ranged: false,
    rng: 0,
    cost: { Food: 50 },
    contact: { radiusX: 0.2, radiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
    ...partial,
  };
}

function allCatalogUnitsWithSubforms(): { owner: Unit; unit: Unit }[] {
  const list: { owner: Unit; unit: Unit }[] = [];
  for (const u of CORE.units) {
    list.push({ owner: u, unit: u });
    if (u.form) {
      list.push({ owner: u, unit: projectSubformUnit(u, u.form) });
    }
  }
  return list;
}

describe('近战践踏（Trample）全目录准入、一维分散扣血引擎、回放同源与跨模块隔离', () => {
  it('1. 全库 56 文明 × 全单位/子形态 × 199 科技精准遍历：精确 32 组命中 / 23 唯一 ID、34 个排除与 8 个抵消单位', () => {
    const entries = allCatalogUnitsWithSubforms();
    const matchedPairs: string[] = [];
    const matchedIds = new Set<number>();
    const excludedPositiveBlastIds = new Set<number>();

    for (const civObj of civs) {
      const civ = civObj.en;
      for (const { owner, unit } of entries) {
        if (!owner.civs.includes(civ)) continue;
        const availTechs = simTechs(ctx, unit, civ).map((x) => x.t);
        const info = resolveMeleeTrample(unit, civ, 4, availTechs);
        const profile = resolveUnitAoeProfile(unit, civ, 4, availTechs);
        if (info) {
          matchedPairs.push(
            `${civ}:${unit.id}:${formatTrampleRadius(info.radius)}:${info.isFixedTrueDamage ? -Number(formatTrampleFixed(info.damage)) : formatTramplePercent(info.damage)}:${info.sourceKind}:${info.sourceLabel}:${info.sourceShortLabel}`,
          );
          matchedIds.add(unit.id);
        } else if (profile.effBlast > 1e-9) {
          excludedPositiveBlastIds.add(unit.id);
        }
      }
    }

    expect(matchedPairs).toHaveLength(32);
    expect([...matchedIds].sort((a, b) => a - b)).toEqual([
      38, 40, 74, 75, 77, 93, 239, 283, 358, 359, 448, 473, 546, 553, 558, 567, 1132, 1134, 1707, 1738, 1740, 2703, 2704,
    ]);
    // 验证孟加拉战车近战、波斯战象、东南亚象兵、四大特科来源短语与简名
    expect(matchedPairs).toContain('Bengalis:1738:0.5:20:subform:近战形态:近战形态');
    expect(matchedPairs).toContain('Bengalis:1740:0.5:20:subform:近战形态:近战形态');
    expect(matchedPairs).toContain('Persians:558:0.5:50:intrinsic:固有:固有');
    expect(matchedPairs).toContain('Khmer:1134:0.4:25:intrinsic:固有:固有');
    expect(matchedPairs).toContain('Poles:1707:0.5:33:tech:来自列克提克遗产:列克提克遗产');
    expect(matchedPairs).toContain('Byzantines:553:0.5:-5:tech:来自后勤学:后勤学');
    expect(matchedPairs).toContain('Byzantines:2704:0.5:-5:tech:来自后勤学:后勤学');
    expect(matchedPairs).toContain('Slavs:567:0.5:-5:tech:来自皇家卫队:皇家卫队');
    expect(matchedPairs).toContain('Varangians:38:0.5:-5:tech:来自文德尔传承:文德尔传承');
    expect(matchedPairs).toContain('Varangians:283:0.5:-5:tech:来自文德尔传承:文德尔传承');

    // 显式排除攻城战象、冲车/扭绞机、乌鲁米、古拉姆、伊比拉贝玛、自爆与远程（共 34 个唯一 effBlast > 0 单位）
    expect(excludedPositiveBlastIds.size).toBe(34);
    for (const excludedId of [1746, 422, 548, 1258, 1735, 1737, 1747, 1749, 2582, 2584, 440, 1104, 527, 528, 1263, 36, 588, 1970]) {
      expect(excludedPositiveBlastIds.has(excludedId)).toBe(true);
      expect(matchedIds.has(excludedId)).toBe(false);
    }

    // 皇家卫队 8 个 -0.5 抵消单位：净 effBlast=0，不触发且 isModeledMeleeTrampleTech 为 false
    const druzhina = CORE.techById[513]!;
    for (const offsetId of [281, 531, 879, 881, 1013, 1015, 1741, 1743]) {
      const u = CORE.unitById[offsetId]!;
      expect(resolveMeleeTrample(u, 'Slavs', 4, [druzhina])).toBeNull();
      expect(isModeledMeleeTrampleTech(u, druzhina)).toBe(false);
    }

    // isModeledMeleeTrampleTech 遍历全库 199 科 × 255 单位/子形态精确仅命中 4 科
    const hitTechIds = new Set<number>();
    for (const t of CORE.techs) {
      for (const { unit } of entries) {
        if (isModeledMeleeTrampleTech(unit, t)) hitTechIds.add(t.id);
      }
    }
    expect([...hitTechIds].sort((a, b) => a - b)).toEqual([61, 513, 783, 1473]);

    // 格式化辅助去 float32 尾数 & 合成「数值 + 践踏」科技检验
    expect(formatTrampleRadius(0.4000000059604645)).toBe('0.4');
    expect(formatTramplePercent(0.20000000298023224)).toBe('20');
    expect(formatTramplePercent(0.33000001311302185)).toBe('33');
    expect(formatTramplePercent(0.125)).toBe('12.5');
    expect(formatTrampleFixed(-5)).toBe('5');
    const champ = CORE.unitById[567]!;
    const synthDat = {
      civs: {},
      techs: { SynthHybrid: { id: 9999, combat: true, eco: [{ a: 22, op: 'add' as const, v: 0.5, t: [567] }], rules: [] } },
    };
    expect(isModeledMeleeTrampleTech(champ, { en: 'SynthHybrid' }, synthDat)).toBe(true);
    const synthInfo = resolveMeleeTrample(champ, 'Slavs', 4, [{ id: 9999, en: 'SynthHybrid', zh: '合成践踏' }], champ.rof, synthDat);
    const expectedKind: MeleeTrampleSourceKind = 'tech';
    expect(synthInfo).toMatchObject({
      radius: 0.5,
      damage: -5,
      isFixedTrueDamage: true,
      sourceKind: expectedKind,
      sourceLabel: '来自合成践踏',
      sourceShortLabel: '合成践踏',
    });
  });

  it('2. 单刀几何波及上限单调性、float32 边界、上限 6、空数组防御与非法输入拦截', () => {
    // DE 188329 真实 7 种碰撞半径对照
    const capCases: [number, number, number][] = [
      [0.4, 0.15, 2],
      [0.5, 0.15, 4],
      [0.4, 0.20000000298023224, 1],
      [0.5, 0.20000000298023224, 2],
      [0.4, 0.25, 1],
      [0.5, 0.25, 1],
      [0.75, 0.2, 5],
      [0.75, 0.25, 3],
      [1.0, 0.25, 6],
      [1.0, 0.3, 4],
      [1.0, 0.4, 2],
      [1.0, 0.5, 1],
      [5.0, 0.1, 6],
      [0, 0.2, 0],
    ];
    for (const [R, r, expected] of capCases) expect(trampleExtraTargetCap(R, r, r)).toBe(expected);

    // 敌方 <= 1 归零与空数组防御
    expect([
      estimateTrampleExtraTargets(0.5, 0.2, 0.2, 1),
      estimateTrampleExtraTargets(0.5, 0.2, 0.2, 2),
      estimateTrampleExtraTargets(0.5, 0.2, 0.2, 30),
    ]).toEqual([0, 1, 2]);
    expect(estimateMixedTrampleExtraTargets(0.5, [], 30)).toBe(0);
    expect(estimateMixedTrampleExtraTargets(0.5, [{ rx: 0.2, ry: 0.2 }], 1)).toBe(0);
    const mixedRadii = [
      { rx: 0.25, ry: 0.25 },
      { rx: 0.2, ry: 0.2 },
    ];
    expect(estimateMixedTrampleExtraTargets(0.5, mixedRadii, 10)).toBe(2);

    // contactFighterError 拦截非法 trample
    const base = makeFighter({ hp: 100, attack: { 近战: 10 } });
    expect(contactFighterError({ ...base, trample: { radius: -0.5, damage: 0.5 } })).toBe('战斗属性无效');
    expect(contactFighterError({ ...base, trample: { radius: Number.NaN, damage: -5 } })).toBe('战斗属性无效');
    expect(contactFighterError({ ...base, trample: { radius: 0.5, damage: Number.POSITIVE_INFINITY } })).toBe('战斗属性无效');
  });

  it('3. 运营对照 1 & 2：斯拉夫皇家卫队开关（30v30、等资源、等采集时间、1v1、BreakEven 与 BRD 混编+首击回放同源）', () => {
    const slavOn = resolveSide(567, 'Slavs', 4, 'f');
    const slavOff = resolveSide(567, 'Slavs', 4, [602, 215, 875, 67, 74, 68, 76, 75, 77]);
    const ita = resolveSide(567, 'Italians', 4, 'f');
    expect(slavOn.trample).toMatchObject({ radius: 0.5, damage: -5, isFixedTrueDamage: true, sourceLabel: '来自皇家卫队' });
    expect(slavOff.trample).toBeUndefined();

    // 30v30
    const g30Off = groupFight(slavOff.F, 30, ita.F, 30);
    const g30On = groupFight(slavOn.F, 30, ita.F, 30);
    expect(g30Off.status).toBe('draw');
    if (g30Off.status !== 'error') expect(g30Off.duration).toBeCloseTo(110.47, 1);
    expect(g30On.status).toBe('win');
    if (g30On.status === 'win') {
      expect([g30On.winner, g30On.aAlive, g30On.bAlive]).toEqual(['a', 7, 0]);
      expect(g30On.hpLeft).toBeCloseTo(434, 1);
      expect(g30On.duration).toBeCloseTo(66.47, 1);
    }

    // 等资源 3000（42 vs 42）
    const gROff = groupFight(slavOff.F, countForBudget(slavOff.F.cost, 3000)!, ita.F, countForBudget(ita.F.cost, 3000)!);
    const gROn = groupFight(slavOn.F, countForBudget(slavOn.F.cost, 3000)!, ita.F, countForBudget(ita.F.cost, 3000)!);
    expect(gROff.status).toBe('draw');
    expect(gROn.status).toBe('win');
    if (gROn.status === 'win') {
      expect([gROn.winner, gROn.aAlive, gROn.bAlive]).toEqual(['a', 10, 0]);
      expect(gROn.hpLeft).toBeCloseTo(672, 1);
      expect(gROn.duration).toBeCloseTo(76.47, 1);
    }

    // 等采集时间（35 vs 30）
    const gTOff = groupFight(slavOff.F, 35, ita.F, 30);
    const gTOn = groupFight(slavOn.F, 35, ita.F, 30);
    expect(gTOff.status === 'win' && gTOff.aAlive).toBe(1);
    expect(gTOn.status === 'win' && gTOn.aAlive).toBe(10);
    if (gTOn.status === 'win') expect(gTOn.hpLeft).toBeCloseTo(644, 1);

    // 1v1 严格零副伤（静态 duel 与 oneVOneFight 均无差异）
    const oneOff = oneVOneFight(slavOff.F, ita.F);
    const oneOn = oneVOneFight(slavOn.F, ita.F);
    expect(oneOff.winner).toBe('draw');
    expect(oneOn.winner).toBe('draw');
    expect(oneOn.duration).toBeCloseTo(oneOff.duration, 6);
    expect(oneOn.duration).toBeCloseTo(8.47, 1);
    expect(duel(slavOn.F, ita.F)).toEqual(duel(slavOff.F, ita.F));

    // BreakEven 同步受益
    expect(breakEven(slavOff.F, ita.F, 10).n).toBe(11);
    expect(breakEven(slavOn.F, ita.F, 10).n).toBe(5);
    expect(breakEven(slavOn.F, ita.F, 30).n).toBe(13);

    // BRD 混编对照：30 斯拉夫冠军 vs 20 意大利冠军 + 10 意大利弩手
    const slavBaseTechs = ['602', '215', '875', '67', '74', '68', '76', '75', '77'];
    const mixOffA = resolveMixedSide(ctx, CORE, { civ: 'Slavs', age: '4', techs: slavBaseTechs, rows: [{ uid: '567', qty: '30' }] }, 'a');
    const mixOnA = resolveMixedSide(ctx, CORE, { civ: 'Slavs', age: '4', techs: [...slavBaseTechs, '513'], rows: [{ uid: '567', qty: '30' }] }, 'a');
    const itaRows = [
      { uid: '567', qty: '20' },
      { uid: '24', qty: '10' },
    ];
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Italians', age: '4', techs: ['602', '215', '67', '74', '68', '76', '75', '77'], rows: itaRows }, 'b');
    expect(mixOnA.techs.find((t) => t.t.id === 513)?.trample).toBe(true);
    const rMixOff = mixedFight(mixOffA.army!, mixB.army!, { recordReplay: true });
    const rMixOn = mixedFight(mixOnA.army!, mixB.army!, { recordReplay: true });
    expect(rMixOff.status).toBe('win');
    if (rMixOff.status === 'win') {
      expect([rMixOff.winner, Number(rMixOff.duration.toFixed(2))]).toEqual(['b', 97.01]);
      expect(rMixOff.b.rows.map((r) => [r.alive, Math.round(r.hp)])).toEqual([
        [0, 0],
        [9, 315],
      ]);
    }
    expect(rMixOn.status).toBe('win');
    if (rMixOn.status === 'win') {
      expect(rMixOn.winner).toBe('a');
      expect(rMixOn.duration).toBeCloseTo(70.84, 2);
      expect(rMixOn.a.total.alive).toBe(10);
      expect(rMixOn.a.total.hp).toBeCloseTo(662.6, 1);
      expect(rMixOn.b.total.alive).toBe(0);
      // 首击回放帧（t≈2.84s）保留 B1 副伤扣血 1304 HP，且末帧与 ArmyResult 严格一致
      const firstMeleeHitFrame = rMixOn.replay!.frames.find((f) => f.aFired > 0 && f.t > 0)!;
      expect(firstMeleeHitFrame.bRows[0]!.alive).toBe(20);
      expect(firstMeleeHitFrame.bRows[0]!.hp).toBeCloseTo(1304, 1);
      const lastFrame = rMixOn.replay!.frames.at(-1)!;
      expect(lastFrame.aRows.map((r) => [r.alive, r.hp])).toEqual(rMixOn.a.rows.map((r) => [r.alive, r.hp]));
      expect(lastFrame.bRows.map((r) => [r.alive, r.hp])).toEqual(rMixOn.b.rows.map((r) => [r.alive, r.hp]));
    }
  });

  it('4. 比例践踏、固定真伤、瓦兰吉 a=115=-5 覆写与孟加拉战车近战/远程切换联动', () => {
    // 战象（0.5/50%）vs 象兵（0.4/25%）对 40 西班牙长戟
    const persEle = resolveSide(558, 'Persians', 4, 'f');
    const khmEle = resolveSide(1134, 'Khmer', 4, 'f');
    const spaHalb = resolveSide(359, 'Spanish', 4, 'f');
    const gPers = groupFight(persEle.F, 15, spaHalb.F, 40);
    const gKhm = groupFight(khmEle.F, 15, spaHalb.F, 40);
    expect(gPers.status === 'win' && gPers.winner === 'a' && gPers.aAlive).toBe(9);
    expect(gKhm.status === 'win' && gKhm.winner === 'b' && gKhm.bAlive).toBe(3);

    // 拜占庭精锐甲胄骑兵后勤学 -5 真伤 vs 高甲条顿骑士（20v20）显著强于低比例 20% 践踏
    const byzCat = resolveSide(553, 'Byzantines', 4, 'f');
    const teuTk = resolveSide(554, 'Teutons', 4, 'f');
    const gTrue = groupFight(byzCat.F, 20, teuTk.F, 20);
    const gLowPct = groupFight({ ...byzCat.F, trample: { radius: 0.5, damage: 0.2 } }, 20, teuTk.F, 20);
    expect(gTrue.status === 'win' && gLowPct.status === 'win' && gTrue.hpLeft > gLowPct.hpLeft).toBe(true);

    // 波兰列克提克遗产（0.5/33%）对匈奴翼骑兵（30v30）
    const polWh = resolveSide(1707, 'Poles', 4, 'f');
    const hunHus = resolveSide(441, 'Huns', 4, 'f');
    const gPolOn = groupFight(polWh.F, 30, hunHus.F, 30);
    const gPolOff = groupFight({ ...polWh.F, trample: undefined }, 30, hunHus.F, 30);
    expect(gPolOn.status === 'win' && gPolOff.status === 'win' && gPolOn.aAlive > gPolOff.aAlive).toBe(true);

    // 瓦兰吉文德尔传承（1473）：城堡骑士 38 & 帝王重骑 283 严格按 -5 真伤而非 +1.0 比例
    const varKnt = resolveSide(38, 'Varangians', 3, 'c');
    const fraKnt = resolveSide(38, 'Franks', 3, 'c');
    expect(varKnt.trample).toMatchObject({ radius: 0.5, damage: -5, isFixedTrueDamage: true, sourceLabel: '来自文德尔传承' });
    const gVar38 = groupFight(varKnt.F, 20, fraKnt.F, 20);
    const gVar38Wrong = groupFight({ ...varKnt.F, trample: { radius: 0.5, damage: 1 } }, 20, fraKnt.F, 20);
    expect(gVar38.status === 'win' && gVar38.aAlive).toBe(6);
    expect(gVar38Wrong.status === 'win' && gVar38Wrong.aAlive).toBe(9);

    const varCav = resolveSide(283, 'Varangians', 4, 'f');
    const spaPal = resolveSide(569, 'Spanish', 4, 'f');
    expect(varCav.trample).toMatchObject({ radius: 0.5, damage: -5, isFixedTrueDamage: true });
    const gVar283 = groupFight(varCav.F, 20, spaPal.F, 20);
    const gVar283Wrong = groupFight({ ...varCav.F, trample: { radius: 0.5, damage: 1 } }, 20, spaPal.F, 20);
    expect(gVar283.status === 'win' && gVar283.winner === 'a' && gVar283.aAlive).toBe(1);
    expect(gVar283Wrong.status === 'win' && gVar283Wrong.aAlive).toBe(4);
    expect(resolveSide(283, 'Varangians', 4, []).trample).toBeUndefined();

    // 孟加拉精锐战车：近战子形态 1740 启用 0.5/20% 比例践踏，切回远程 1761 归零
    const rathaMelee = resolveSide(1740, 'Bengalis', 4, 'f');
    const rathaRanged = resolveSide(1761, 'Bengalis', 4, 'f');
    const itaChamp = resolveSide(567, 'Italians', 4, 'f');
    expect(rathaMelee.trample).toMatchObject({ radius: 0.5, isFixedTrueDamage: false, sourceKind: 'subform', sourceLabel: '近战形态' });
    expect(rathaRanged.trample).toBeUndefined();
    const gRathaOn = groupFight(rathaMelee.F, 20, itaChamp.F, 20);
    const gRathaOff = groupFight({ ...rathaMelee.F, trample: undefined }, 20, itaChamp.F, 20);
    expect(gRathaOn.status === 'win' && gRathaOff.status === 'win' && gRathaOn.aAlive > gRathaOff.aAlive).toBe(true);
  });

  it('5. 双行跨甲首击防叠砸、float32 跨排纵深、极端阵亡边界、混编混合攻击者 unitHps 同步与 200v200 确定性', () => {
    // A. 首击无人阵亡双行跨甲夹具（Row 0 近甲 2 → 正常 12；Row 1 近甲 10 → 正常 4，setback=0.4 <= 0.5；Row 2 setback=0.8 > 0.5）
    const makeDef = (name: string, ma: number, rx = 0.2, ry = 0.2) =>
      makeFighter({
        name,
        hp: 100,
        attack: { 近战: 1 },
        armor: { 近战: ma, 穿刺: 0 },
        rof: 100,
        contact: { radiusX: rx, radiusY: ry, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
      });
    const defArmy = [
      { uid: 1, count: 2, fighter: makeDef('前排', 2) },
      { uid: 2, count: 2, fighter: makeDef('中排', 10) },
      { uid: 3, count: 2, fighter: makeDef('后排', 0) },
    ];
    const atkPct = makeFighter({ hp: 500, attack: { 近战: 14 }, rof: 10, trample: { radius: 0.5, damage: 0.5 } });
    const atkTrue = makeFighter({ hp: 500, attack: { 近战: 14 }, rof: 10, trample: { radius: 0.5, damage: -5 } });

    const rPct = contactFight([{ uid: 10, count: 1, fighter: atkPct }], defArmy, { maxTime: 1.5, recordReplay: true });
    const rTrue = contactFight([{ uid: 10, count: 1, fighter: atkTrue }], defArmy, { maxTime: 1.5, recordReplay: true });
    expect([rPct.status, rTrue.status]).toEqual(['timeout', 'timeout']);
    if (rPct.status !== 'error' && rTrue.status !== 'error') {
      const pctExp = [
        [2, 182],
        [2, 198],
        [2, 200],
      ];
      const trueExp = [
        [2, 183],
        [2, 195],
        [2, 200],
      ];
      expect(rPct.b.rows.map((r) => [r.alive, r.hp])).toEqual(pctExp);
      expect(rTrue.b.rows.map((r) => [r.alive, r.hp])).toEqual(trueExp);
      expect(rPct.replay!.frames.at(-1)!.bRows.map((r) => [r.alive, r.hp])).toEqual(pctExp);
      expect(rTrue.replay!.frames.at(-1)!.bRows.map((r) => [r.alive, r.hp])).toEqual(trueExp);
    }

    // B. 真实 float32 步兵前排（2*0.20000000298）对象兵 R=0.4 跨排可达；真实骑兵前排（2*0.25=0.5）对 R=0.4 不可达
    const realInf = CORE.unitById[567]!;
    const realCav = CORE.unitById[38]!;
    const eleAtk = makeFighter({ hp: 500, attack: { 近战: 14 }, rof: 10, trample: { radius: 0.4, damage: -5 } });
    const backRow = makeDef('后排', 0);
    const infFront = makeDef('步兵', 0, realInf.collisionRadiusX, realInf.collisionRadiusY);
    const cavFront = makeDef('骑兵', 0, realCav.collisionRadiusX, realCav.collisionRadiusY);
    const rInfReach = contactFight(
      [{ uid: 1, count: 1, fighter: eleAtk }],
      [
        { uid: 2, count: 1, fighter: infFront },
        { uid: 3, count: 2, fighter: backRow },
      ],
      { maxTime: 1.5 },
    );
    const rCavBlock = contactFight(
      [{ uid: 1, count: 1, fighter: eleAtk }],
      [
        { uid: 2, count: 1, fighter: cavFront },
        { uid: 3, count: 2, fighter: backRow },
      ],
      { maxTime: 1.5 },
    );
    if (rInfReach.status !== 'error' && rCavBlock.status !== 'error') {
      expect([rInfReach.b.rows[1]!.hp, rCavBlock.b.rows[1]!.hp]).toEqual([195, 200]);
    }

    // C. 极端边界：副目标早于高甲主目标阵亡 & 同刀排头死同时波及副目标
    const lowMainTrue = makeFighter({ hp: 500, attack: { 近战: 1 }, rof: 2, trample: { radius: 0.5, damage: -5 } });
    const highArmorDef = makeFighter({ hp: 20, attack: { 近战: 1 }, armor: { 近战: 10, 穿刺: 0 }, rof: 100 });
    const rSubDieFirst = contactFight([{ uid: 1, count: 1, fighter: lowMainTrue }], [{ uid: 2, count: 3, fighter: highArmorDef }], { maxTime: 7.5 });
    if (rSubDieFirst.status !== 'error') {
      expect(rSubDieFirst.b.rows[0]!.alive).toBe(1);
      expect(rSubDieFirst.b.rows[0]!.hp).toBe(16);
    }
    const lethalMain = makeFighter({ hp: 500, attack: { 近战: 15 }, rof: 10, trample: { radius: 0.5, damage: -5 } });
    const fragileDef = makeFighter({ hp: 10, attack: { 近战: 1 }, rof: 100 });
    const rSameSwing = contactFight([{ uid: 1, count: 1, fighter: lethalMain }], [{ uid: 2, count: 2, fighter: fragileDef }], { maxTime: 1.5 });
    if (rSameSwing.status !== 'error') {
      expect(rSameSwing.b.rows[0]!.alive).toBe(1);
      expect(rSameSwing.b.rows[0]!.hp).toBe(5);
    }

    // D. R1 P2-1：混编混合攻击者（A1 践踏近战 + A2 常规远程 vs B），确保非践踏行命中 unitHps !== null 目标行时同步扣血与击杀
    const trampleFront = makeFighter({ name: 'A1践踏', hp: 200, attack: { 近战: 10 }, rof: 2, trample: { radius: 0.5, damage: -5 } });
    const rangedBack = makeFighter({
      name: 'A2远程',
      hp: 40,
      attack: { 穿刺: 12 },
      rof: 2,
      ranged: true,
      rng: 6,
      contact: { radiusX: 0.2, radiusY: 0.2, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
    });
    const enemyTarget = makeFighter({ name: 'B目标', hp: 30, attack: { 近战: 1 }, rof: 100 });
    const rHybrid = contactFight(
      [
        { uid: 1, count: 1, fighter: trampleFront },
        { uid: 2, count: 3, fighter: rangedBack },
      ],
      [{ uid: 3, count: 5, fighter: enemyTarget }],
      { recordReplay: true },
    );
    expect(rHybrid.status).toBe('win');
    if (rHybrid.status === 'win') {
      // 远程在近战接敌前就会先手击杀 B 目标（3 × 12 = 36 > 30），若误落旧 headHp 快路径会导致 unitHps 仍满血且回放/终局失步
      expect(rHybrid.b.total.alive).toBe(0);
      expect(rHybrid.b.total.hp).toBe(0);
      const openingFrame = rHybrid.replay!.frames.find((f) => f.aFired > 0 && f.t < (rHybrid.contact.meleeAt ?? 99))!;
      expect(openingFrame.bRows[0]!.alive).toBeLessThan(5);
      expect(openingFrame.bRows[0]!.hp).toBeLessThan(150);
      const last = rHybrid.replay!.frames.at(-1)!;
      expect(last.bRows[0]!.alive).toBe(0);
      expect(last.bRows[0]!.hp).toBe(0);
    }

    // E. 200v200 确定性与 A/B 对称性
    const slavOn = resolveSide(567, 'Slavs', 4, 'f');
    const ita = resolveSide(567, 'Italians', 4, 'f');
    const r200a = groupFight(slavOn.F, 200, ita.F, 200);
    const r200b = groupFight(slavOn.F, 200, ita.F, 200);
    expect(r200a).toEqual(r200b);
    const symA = groupFight(slavOn.F, 30, ita.F, 25);
    const symB = groupFight(ita.F, 25, slavOn.F, 30);
    expect(symA.status === 'win' && symB.status === 'win').toBe(true);
    if (symA.status === 'win' && symB.status === 'win') {
      expect(symA.duration).toBe(symB.duration);
      expect(symA.aAlive).toBe(symB.bAlive);
      expect(symA.hpLeft).toBe(symB.hpLeft);
    }
  });

  it('6. 未建模告警精准收敛与非 #/duel 消费者默认隔离（乌鲁米/攻城战象/古拉姆/伊比拉贝玛/扭绞机/孟加拉战车）', () => {
    const slav567 = CORE.unitById[567]!;
    const druz = CORE.techById[513]!;
    // 默认 omitModeledMeleeTrample=false 保护 unitCivRank / unitCorePreview / dashboard / civEvaluation 零变动
    expect(detectUnitUnmodeled({ unit: slav567, civ: 'Slavs', age: 4, selectedTechs: [druz] }).map((m) => m.pill)).toEqual(['践踏 / 溅射伤害 · 皇家卫队']);
    expect(detectUnitUnmodeled({ unit: slav567, civ: 'Slavs', age: 4, selectedTechs: [druz], omitModeledMeleeTrample: true })).toEqual([]);

    // 孟加拉近战战车 1740：收敛「固有溅射伤害」，精准保留「可切换形态」
    const rathaOwner = CORE.unitById[1761]!;
    const ratha1740 = projectSubformUnit(rathaOwner, rathaOwner.form!);
    expect(detectUnitUnmodeled({ unit: ratha1740, civ: 'Bengalis', age: 4, selectedTechs: [] }).map((m) => m.pill)).toEqual(['固有溅射伤害', '可切换形态']);
    expect(detectUnitUnmodeled({ unit: ratha1740, civ: 'Bengalis', age: 4, selectedTechs: [], omitModeledMeleeTrample: true }).map((m) => m.pill)).toEqual([
      '可切换形态',
    ]);

    // 延后与非目标机制：显式 omitModeledMeleeTrample=true 下依然保留未建模黄卡且 resolveSide 无 trample
    const isolatedCases: [number, string, number[], string[]][] = [
      [1737, 'Dravidians', [], ['蓄力增伤攻击', '固有溅射伤害']],
      [1746, 'Gurjaras', [], ['固有溅射伤害']],
      [1749, 'Hindustanis', [], ['固有溅射伤害']],
      [2584, 'Tupi', [], ['固有溅射伤害']],
      [1258, 'Ethiopians', [575], ['践踏 / 溅射伤害 · 扭绞机']],
      [588, 'Slavs', [], ['固有溅射伤害']],
    ];
    for (const [uid, civ, techIds, expectedPills] of isolatedCases) {
      const side = resolveSide(uid, civ, 4, techIds);
      expect(side.trample).toBeUndefined();
      const selTechs = techIds.map((id) => CORE.techById[id]!);
      const collected = collectDuelUnmodeled([{ side: 'a', badge: 'A', unit: side.u, civ, age: 4, selectedTechs: selTechs }], {
        omitModeledMeleeTrample: true,
      });
      expect(collected).toHaveLength(1);
      expect(collected[0]!.mechanisms.map((m) => m.pill)).toEqual(expectedPills);
    }
  });
});
