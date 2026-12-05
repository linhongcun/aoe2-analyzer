import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { SIEGE_EVIDENCE } from '../../src/data/siege';
import { buildingBase, simulateBuilding } from '../../src/domain/buildingSim';
import { ageAutoGenericFx } from '../../src/domain/genericEffects';
import {
  calculateSiege,
  decideSiegeCanonical,
  decodeSiege,
  defaultSiegeTargetAge,
  encodeSiege,
  siegeArmorTechs,
  siegeAttackerTechs,
  SIEGE_TARGET_AGES,
  SIEGE_UNIT_IDS,
  type SiegeTargetAge,
} from '../../src/domain/siege';
import { verifiedSiegeInputs } from '../../src/domain/siegeEvidence';
import { applyEffects, makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { siegeConditionSummary, siegeTargetAgeNote } from '../../src/features/siege/siegeDisplay';

const CANNON_SE_CIVS = [
  'Berbers',
  'Bohemians',
  'Burmese',
  'Ethiopians',
  'Franks',
  'Hindustanis',
  'Jurchens',
  'Koreans',
  'Malay',
  'Poles',
  'Portuguese',
  'Saracens',
  'Teutons',
  'Vietnamese',
] as const;

const CANNON_NO_SE_CIVS = [
  'Burgundians',
  'Byzantines',
  'Dravidians',
  'Goths',
  'Gurjaras',
  'Italians',
  'Lithuanians',
  'Malians',
  'Persians',
  'Spanish',
  'Turks',
] as const;

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

const catalog = () => ({ ...core, trees });

describe('Issue 1629: 手推炮攻城技师（377）与目标建筑四时代自动成长双引擎', () => {
  it('全目录 38 建筑 × 4 时代与建筑模拟器（simulateBuilding）0 差异，精确命中 7 座通用成长建筑', () => {
    const ctx = catalog();
    const simCtx = makeSimContext(core.techs, trees);
    const ram = core.unitById[1258]!;
    const cannon = core.unitById[36]!;
    const growingIds: number[] = [];

    for (const b of core.buildings) {
      const snaps: { hp: number; ma: number; pa: number }[] = [];
      for (const age of SIEGE_TARGET_AGES) {
        const sim = simulateBuilding(simCtx, b, 'Franks', age, new Set(), new Set());
        const st = buildingBase(b);
        for (let a = 1; a <= age; a++) applyEffects(st, ageAutoGenericFx(b, true, a));
        expect(Math.round(st.hp), `${b.id} A${age} hp`).toBe(Math.round(sim.hp));
        expect(st.ma, `${b.id} A${age} ma`).toBe(sim.ma);
        expect(st.pa, `${b.id} A${age} pa`).toBe(sim.pa);

        const regular = calculateSiege(ram, b, 1, '', [], [], ctx, age);
        expect(regular.verified, `ram vs ${b.id} A${age}`).toBe(true);
        if (regular.verified) expect(regular.targetHp, `ram targetHp ${b.id} A${age}`).toBe(Math.round(sim.hp));
        snaps.push({ hp: Math.round(st.hp), ma: st.ma, pa: st.pa });
      }
      const base = snaps[0]!;
      if (snaps.some((s) => s.hp !== base.hp || s.ma !== base.ma || s.pa !== base.pa)) growingIds.push(b.id);
    }

    expect(growingIds.sort((a, b) => a - b)).toEqual([49, 72, 79, 117, 487, 792, 1665]);

    // 双引擎一致性：117 / 487 / 79 × 4 时代 × 合法护甲组合下与 simulateBuilding 有效生命 0 误差
    const armorCombosByBldg: readonly [number, readonly (readonly number[])[]][] = [
      [79, [[], [50], [51], [50, 51]]],
      [117, [[]]],
      [487, [[]]],
    ];
    for (const [bid, combos] of armorCombosByBldg) {
      const b = core.buildingById[bid]!;
      for (const age of SIEGE_TARGET_AGES) {
        for (const armor of combos) {
          const sim = simulateBuilding(simCtx, b, 'Franks', age, new Set(armor), new Set());
          const ev = calculateSiege(cannon, b, 1, 'Portuguese', armor, [377], ctx, age);
          expect(ev.verified, `cannon ${bid} A${age} armor=${armor.join(',')}`).toBe(true);
          if (ev.verified) expect(ev.targetHp).toBe(Math.round(sim.hp));
        }
      }
    }
  });

  it('全 10 攻城单位默认目标时代与目录 unit.age 一致且单参 encodeSiege 省略默认 bage', () => {
    for (const uid of SIEGE_UNIT_IDS) {
      const u = core.unitById[uid]!;
      const expectedAge = defaultSiegeTargetAge(u);
      expect(expectedAge).toBe(u.age);
      const encoded = encodeSiege({ unit: uid, n: 4, bldg: 82, civ: '', armor: [], techs: [], bage: expectedAge });
      expect(encoded, `unit ${uid}`).not.toContain('bage=');
    }
  });

  it('25 个手推炮文明精确分为 14 国有 377 与 11 国无 377，且 31 个不可训练文明返回空集', () => {
    const ctx = catalog();
    const cannon = core.unitById[36]!;
    expect(siegeAttackerTechs(cannon, '', ctx).map((t) => t.id)).toEqual([377]);
    expect(siegeAttackerTechs(cannon, '', { techs: core.techs }).map((t) => t.id)).toEqual([377]);

    const withSe: string[] = [];
    const withoutSe: string[] = [];
    for (const c of civs) {
      const ids = siegeAttackerTechs(cannon, c.en, ctx).map((t) => t.id);
      if (!cannon.civs.includes(c.en)) {
        expect(ids, `non-cannon ${c.en}`).toEqual([]);
      } else if (ids.length > 0) {
        expect(ids, `cannon with SE ${c.en}`).toEqual([377]);
        withSe.push(c.en);
      } else {
        withoutSe.push(c.en);
      }
    }
    expect(withSe.sort()).toEqual([...CANNON_SE_CIVS]);
    expect(withoutSe.sort()).toEqual([...CANNON_NO_SE_CIVS]);
  });

  it('全部 34 条 PRD 验收算例精确通过（手推炮+377、无 377 反例、勃艮第、冲车/巨投/重冲与 7 座成长建筑）', () => {
    const ctx = catalog();
    type CaseTuple = readonly [
      string,
      number,
      number,
      string,
      readonly number[],
      number,
      readonly number[],
      SiegeTargetAge,
      number,
      number,
      number,
      number,
      string,
    ];
    const cases: readonly CaseTuple[] = [
      ['手推炮×1 葡[377] vs 城堡', 36, 1, 'Portuguese', [377], 82, [], 4, 4800, 264, 19, 117, '68.8'],
      ['手推炮×1 不限[377] vs 城堡', 36, 1, '', [377], 82, [], 4, 4800, 264, 19, 117, '68.8'],
      ['手推炮×4 葡[377] vs 城堡', 36, 4, 'Portuguese', [377], 82, [], 4, 4800, 264, 5, 26, '15.3'],
      ['手推炮×1 葡[377] vs 全甲城堡', 36, 1, 'Portuguese', [377], 82, [50, 51], 4, 5808, 256, 23, 143, '84.1'],
      ['手推炮×4 葡[377] vs 全甲城堡', 36, 4, 'Portuguese', [377], 82, [50, 51], 4, 5808, 256, 6, 32.5, '19.1'],
      ['手推炮×1 葡[377] vs 帝王石墙', 36, 1, 'Portuguese', [377], 117, [], 4, 1800, 296, 7, 39, '22.9'],
      ['手推炮×1 葡[377] vs 帝王城门', 36, 1, 'Portuguese', [377], 487, [], 4, 2750, 300, 10, 58.5, '34.4'],
      ['手推炮×1 葡[377] vs 全甲瞭望箭塔', 36, 1, 'Portuguese', [377], 79, [50, 51], 4, 1234, 311, 4, 19.5, '11.5'],
      ['勃艮第手推炮×1 vs 帝王石墙', 36, 1, 'Burgundians', [], 117, [], 4, 1800, 326, 6, 32.5, '19.1'],
      ['勃艮第手推炮×4 vs 帝王石墙', 36, 4, 'Burgundians', [], 117, [], 4, 1800, 326, 2, 6.5, '3.8'],
      ['手推炮×1 无科技 vs 封建石墙', 36, 1, '', [], 117, [], 2, 1080, 256, 5, 26, '15.3'],
      ['手推炮×1 无科技 vs 帝王石墙', 36, 1, '', [], 117, [], 4, 1800, 256, 8, 45.5, '26.8'],
      ['手推炮×1 无科技 vs 帝王城门', 36, 1, '', [], 487, [], 4, 2750, 260, 11, 65, '38.2'],
      ['手推炮×4 无科技 vs 帝王城门', 36, 4, '', [], 487, [], 4, 2750, 260, 3, 13, '7.6'],
      ['攻城锤×1 vs 封建石墙', 1258, 1, '', [], 117, [], 2, 1080, 134, 9, 40, '23.5'],
      ['攻城锤×1 vs 城堡石墙', 1258, 1, '', [], 117, [], 3, 1800, 134, 14, 65, '38.2'],
      ['攻城锤×1 vs 封建城门', 1258, 1, '', [], 487, [], 2, 1650, 132, 13, 60, '35.3'],
      ['攻城锤×1 vs 城堡城门', 1258, 1, '', [], 487, [], 3, 2750, 132, 21, 100, '58.8'],
      ['攻城锤×1 vs 封建瞭望箭塔', 1258, 1, '', [], 79, [], 2, 850, 151, 6, 25, '14.7'],
      ['攻城锤×1 vs 城堡瞭望箭塔', 1258, 1, '', [], 79, [], 3, 1020, 151, 7, 30, '17.6'],
      ['巨投×1 无科技 vs 帝王石墙', 331, 1, '', [], 117, [], 4, 1800, 424, 5, 40, '23.5'],
      ['巨投×1 [377] vs 帝王石墙', 331, 1, '', [377], 117, [], 4, 1800, 474, 4, 30, '17.6'],
      ['重冲×1 无科技 vs 帝王石墙', 548, 1, '', [], 117, [], 4, 1800, 184, 10, 45, '26.5'],
      ['重冲×1 [377] vs 帝王石墙', 548, 1, '', [377], 117, [], 4, 1800, 224, 9, 40, '23.5'],
      ['重冲×1 凯尔特[377] vs 帝王石墙', 548, 1, 'Celts', [377], 117, [], 4, 1800, 224, 9, 32, '18.8'],
      ['攻城锤×1 vs 黑暗木栅栏', 1258, 1, '', [], 72, [], 1, 150, 150, 1, 0, '0.0'],
      ['攻城锤×1 vs 封建木栅栏', 1258, 1, '', [], 72, [], 2, 250, 150, 2, 5, '2.9'],
      ['攻城锤×1 vs 黑暗木城门', 1258, 1, '', [], 792, [], 1, 240, 152, 2, 5, '2.9'],
      ['攻城锤×1 vs 封建木城门', 1258, 1, '', [], 792, [], 2, 400, 152, 3, 10, '5.9'],
      ['攻城锤×1 vs 黑暗城楼', 1258, 1, '', [], 1665, [], 1, 625, 152, 5, 20, '11.8'],
      ['攻城锤×1 vs 封建城楼', 1258, 1, '', [], 1665, [], 2, 1250, 151, 9, 40, '23.5'],
      ['攻城锤×1 vs 城堡城楼', 1258, 1, '', [], 1665, [], 3, 1500, 150, 10, 45, '26.5'],
      ['攻城锤×1 vs 帝王城楼', 1258, 1, '', [], 1665, [], 4, 2250, 150, 15, 70, '41.2'],
      ['攻城锤×1 vs 城堡攻城武器厂', 1258, 1, '', [], 49, [], 3, 1500, 151, 10, 45, '26.5'],
      ['攻城锤×1 vs 帝王攻城武器厂', 1258, 1, '', [], 49, [], 4, 1750, 150, 12, 55, '32.4'],
    ];

    for (const [label, unit, n, civ, techs, bldg, armor, bage, targetHp, damage, hits, gameSeconds, realText] of cases) {
      const res = calculateSiege(core.unitById[unit]!, core.buildingById[bldg]!, n, civ, armor, techs, ctx, bage);
      expect(res, label).toMatchObject({ verified: true, targetHp, damage, hits, gameSeconds });
      if (res.verified) expect(res.realSeconds.toFixed(1), label).toBe(realText);
    }

    // 无 377 的 11 国直调 calculateSiege（无论有无 techCtx）均 fail-closed
    const cannon = core.unitById[36]!;
    const castle = core.buildingById[82]!;
    for (const civ of CANNON_NO_SE_CIVS) {
      expect(calculateSiege(cannon, castle, 4, civ, [], [377], ctx).verified, `${civ} with ctx`).toBe(false);
      expect(calculateSiege(cannon, castle, 4, civ, [], [377]).verified, `${civ} without ctx`).toBe(false);
    }
    // 有 377 文明缺 trees 且传 techCtx 时 fail-closed
    expect(calculateSiege(cannon, castle, 4, 'Portuguese', [], [377], { techs: core.techs }).verified).toBe(false);
  });

  it('bage URL 编解码、默认省略、非法值回落与 decideSiegeCanonical 一次收敛', () => {
    const ctx = catalog();
    const ram = core.unitById[1258]!;
    const castle = core.buildingById[82]!;

    const feudalWall = decodeSiege('?unit=1258&n=1&bldg=117&bage=2', ctx);
    expect(feudalWall).toEqual({ unit: 1258, n: 1, bldg: 117, civ: '', dciv: '', armor: [], techs: [], aage: 3, bage: 2, budget: 1600 });
    const encodedFeudal = encodeSiege(feudalWall, defaultSiegeTargetAge(ram));
    expect(encodedFeudal).toBe('unit=1258&n=1&bldg=117&bage=2');
    expect(decodeSiege('?' + encodedFeudal, ctx)).toEqual(feudalWall);

    // 默认时代省略 bage；多余的 bage=3 一次 replace 收敛
    const defaultWall = decodeSiege('?unit=1258&n=1&bldg=117&bage=3', ctx);
    expect(defaultWall.bage).toBe(3);
    const canonicalDefault = '?' + encodeSiege(defaultWall, 3);
    expect(canonicalDefault).toBe('?unit=1258&n=1&bldg=117');
    expect(decideSiegeCanonical('#/siege?unit=1258&n=1&bldg=117&bage=3', canonicalDefault)).toEqual({ kind: 'replace' });
    expect(decideSiegeCanonical(`#/siege${canonicalDefault}`, canonicalDefault)).toEqual({ kind: 'keep' });

    // 非法 bage 静默回落单位默认时代
    for (const bad of ['', '0', '5', '2.5', 'abc', '-1']) {
      expect(decodeSiege(`?unit=1258&n=1&bldg=117&bage=${bad}`, ctx).bage, `ram bad=${bad}`).toBe(3);
      expect(decodeSiege(`?unit=36&n=1&bldg=82&bage=${bad}`, ctx).bage, `cannon bad=${bad}`).toBe(4);
    }

    // 非法 targetAge 直调 calculateSiege 返回 verified: false
    for (const badAge of [0, 5, 2.5, NaN]) {
      expect(calculateSiege(ram, castle, 1, '', [], [], ctx, badAge as SiegeTargetAge).verified).toBe(false);
    }
  });

  it('siegeTargetAgeNote 覆盖全 7 座成长建筑与 31 座非成长建筑逐字精确一致，且摘要段序目标在守方之前', () => {
    const expectedGrowing: Readonly<Record<number, string>> = {
      117: '石墙基础生命随时代成长：黑暗/封建 1080 HP，城堡/帝王 1800 HP。',
      487: '城门基础生命随时代成长：黑暗/封建 1650 HP，城堡/帝王 2750 HP。',
      79: '瞭望箭塔基础生命随时代成长：黑暗/封建 850 HP，城堡/帝王 1020 HP。',
      72: '木栅栏基础生命随时代成长：黑暗 150 HP，封建起 250 HP。',
      792: '木城门基础生命随时代成长：黑暗 240 HP，封建起 400 HP。',
      1665: '城楼基础生命随时代成长：黑暗 625 HP，封建 1250 HP，城堡 1500 HP，帝王 2250 HP（近/远甲随时代提升）。',
      49: '攻城武器厂基础生命随时代成长：黑暗至城堡 1500 HP，帝王 1750 HP（帝王近/远甲 +1/+1）。',
    };
    const nonGrowingNote = '当前建筑基础生命不随时代变化；此项仅影响跨时代成长建筑、守方文明跨时代加成与下方对照表。';

    let nonGrowingCount = 0;
    for (const b of core.buildings) {
      const note = siegeTargetAgeNote(b);
      if (b.id in expectedGrowing) {
        expect(note, `building ${b.id}`).toBe(expectedGrowing[b.id]);
      } else {
        expect(note, `building ${b.id}`).toBe(nonGrowingNote);
        nonGrowingCount++;
      }
    }
    expect(nonGrowingCount).toBe(core.buildings.length - 7);

    // 目标时代自定义高亮与段序锁定
    const cannon = core.unitById[36]!;
    const tower = core.buildingById[79]!;
    const summary = siegeConditionSummary(
      cannon,
      'Portuguese',
      siegeAttackerTechs(cannon, 'Portuguese', catalog()),
      [377],
      siegeArmorTechs(tower),
      [50, 51],
      core.techById,
      2,
    );
    expect(summary).toEqual({
      civText: '攻方：葡萄牙',
      attackerAgeCustom: false,
      techText: '含攻方科技：攻城技师',
      techActive: true,
      targetAgeText: '守方：通用 · 封建时代',
      targetAgeCustom: true,
      armorText: '守方科技：石工术、建筑学',
      compareSegments: ['攻方：葡萄牙；', '含攻方科技：攻城技师；', '守方：通用 · 封建时代；', '守方科技：石工术、建筑学'],
      compareLine: '攻方：葡萄牙；含攻方科技：攻城技师；守方：通用 · 封建时代；守方科技：石工术、建筑学',
    });
  });

  it('verifiedSiegeInputs v3 对 attackerTechs 与 ageAutoBuildings 篡改（含数组/空值表）全部 fail-closed', () => {
    const cannon = core.unitById[36]!;
    const wall = core.buildingById[117]!;
    const castle = core.buildingById[82]!;

    expect(verifiedSiegeInputs(cannon, wall, 'Portuguese', [], [377], 2)?.hp).toBe(1080);
    expect(Math.round(verifiedSiegeInputs(cannon, wall, 'Portuguese', [], [377], 3)?.hp ?? 0)).toBe(1800);

    expect(
      verifiedSiegeInputs(cannon, castle, 'Portuguese', [], [377], 4, {
        ...SIEGE_EVIDENCE,
        attackerTechs: [] as unknown as typeof SIEGE_EVIDENCE.attackerTechs,
      }),
    ).toBeUndefined();
    expect(
      verifiedSiegeInputs(cannon, castle, 'Portuguese', [], [377], 4, {
        ...SIEGE_EVIDENCE,
        attackerTechs: { '377': { ...SIEGE_EVIDENCE.attackerTechs['377']!, attackMul: [[999, 1.2]] } },
      }),
    ).toBeUndefined();
    expect(
      verifiedSiegeInputs(cannon, wall, 'Portuguese', [], [], 4, {
        ...SIEGE_EVIDENCE,
        ageAutoBuildings: [] as unknown as typeof SIEGE_EVIDENCE.ageAutoBuildings,
      }),
    ).toBeUndefined();
    expect(
      verifiedSiegeInputs(cannon, wall, 'Portuguese', [], [], 4, {
        ...SIEGE_EVIDENCE,
        ageAutoBuildings: { ...SIEGE_EVIDENCE.ageAutoBuildings, '117': { ...SIEGE_EVIDENCE.ageAutoBuildings['117']!, hpMul: 0 } },
      }),
    ).toBeUndefined();
    expect(
      verifiedSiegeInputs(cannon, wall, 'Portuguese', [], [], 4, {
        ...SIEGE_EVIDENCE,
        ageAutoBuildings: { ...SIEGE_EVIDENCE.ageAutoBuildings, '117': { ...SIEGE_EVIDENCE.ageAutoBuildings['117']!, age: 5 } },
      }),
    ).toBeUndefined();
  });
});
