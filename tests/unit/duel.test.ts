/**
 * 单位 PK 引擎测试。
 * 公式来源：Fandom「Armor class (Age of Empires II)」https://ageofempires.fandom.com/wiki/Armor_class_(Age_of_Empires_II)
 *           与 AoE2DE UGC Guide https://ugc.aoe2.rocks/general/damage_calculation/ ：dmg = max(1, Σ max(0, Atk_i − Arm_i))
 * 单位数值来源：aoe2techtree 数据 + 模拟器效果表（已与 Fandom 核对：法兰克满科技圣骑士 192 生命 / 18 攻 / 5/7 护甲）。
 */
import { describe, expect, it } from 'vitest';
import { totalDamage } from '../../src/domain/damageCore';
import {
  countForBudget,
  damageByClass,
  damagePerHit,
  duel,
  expectedHit,
  fighterCycleRof,
  fighterFrom,
  groupFight,
  modeledFullProjectiles,
  oneVOneFight,
  oneWay,
  type Fighter,
} from '../../src/domain/duel';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { allNumeric, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { resolve } from '../../src/features/duel/logic/duelSide';
import { ctx, techById, unit, units } from './helpers';

const F = (en: string, civ: string, full = true) => {
  const u = unit(en);
  return fighterFrom(u, simulate(ctx, u, civ, 4, full ? allNumeric(simTechs(ctx, u, civ)) : new Set(), new Set()));
};
const testFighter = (overrides: Partial<Fighter> = {}): Fighter => ({
  name: '边界测试兵',
  hp: 10,
  attack: { 近战: 1 },
  armor: { 近战: 0, 穿刺: 0 },
  rof: 1,
  acc: 1,
  ranged: false,
  rng: 0,
  cost: {},
  contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
  ...overrides,
});

describe('伤害公式', () => {
  it('仅计入防守方拥有的护甲类别；最低 1 点', () => {
    expect(damagePerHit({ attack: { 近战: 5, 骑兵: 10 } }, { armor: { 近战: 2, 穿刺: 0, 步兵: 0 } })).toBe(3);
    expect(damagePerHit({ attack: { 近战: 5, 骑兵: 10 } }, { armor: { 近战: 2, 穿刺: 0, 骑兵: 0 } })).toBe(13);
    expect(damagePerHit({ attack: { 穿刺: 3 } }, { armor: { 近战: 0, 穿刺: 10 } })).toBe(1);
  });
  it('负攻击类别会扣减（Fandom 第 2 步 max(min(0,Atk),Atk−Arm)）', () => {
    expect(damagePerHit({ attack: { 近战: 14, 村民: -3 } }, { armor: { 近战: 0, 穿刺: 0, 村民: 0 } })).toBe(11);
  });
});

describe('已知对局（满科技）', () => {
  it('圣骑士（法兰克）vs 长戟兵：长戟兵每击 (10−5)+32 = 37，圣骑士每击 18−3 = 15；圣骑士 1v1 获胜', () => {
    // Fandom Halberdier：+32 对骑兵；Paladin：160 HP、2/3 护甲；法兰克骑士系 +20% HP
    const r = duel(F('Paladin', 'Franks'), F('Halberdier', 'Japanese'));
    expect(r.ba.dmg).toBe(37);
    expect(r.ab.dmg).toBe(15);
    expect(r.ab.hits).toBe(4);
    expect(r.ba.hits).toBe(6); // 192 / 37
    expect(r.winner).toBe('a');
  });
  it('等资源比较使用预算数量和近战容量', () => {
    const p = F('Paladin', 'Franks'),
      h = F('Halberdier', 'Japanese');
    const na = countForBudget(p.cost, 3000)!,
      nb = countForBudget(h.cost, 3000)!;
    const g = groupFight(p, na, h, nb);
    expect(g.status).not.toBe('error');
    if (g.status === 'error') throw Error(g.reason);
    expect(g.timeline[0]).toEqual([0, na, nb]);
    expect(g.contact.b[0]!.maxMelee).toBeLessThan(nb);
  });
  it('劲弩手 vs 精锐掷矛手：掷矛手几乎免疫（劲弩手每击 10−8 = 2），掷矛手获胜', () => {
    // Fandom Skirmisher：+4 对弓手（精锐），高穿刺护甲，弓兵的克制
    const r = duel(F('Arbalester', 'Mayans'), F('Elite Skirmisher', 'Mayans'));
    expect(r.ab.dmg).toBe(2);
    expect(r.ba.dmg).toBe(7); // (7−4) + 4
    expect(r.winner).toBe('b');
  });
  it('命中率按期望值计入（不列颠劲弩手无扳指，90%）', () => {
    const a = F('Arbalester', 'Britons');
    expect(a.acc).toBeCloseTo(0.9);
    expect(oneWay(a, F('Elite Skirmisher', 'Britons')).expDmg).toBeCloseTo(1.8);
  });
  it('冠军剑士 vs 轻骑兵（匈牙利）：冠军剑士每击 18−3 = 15，7 击；冠军剑士获胜', () => {
    const r = duel(F('Champion', 'Japanese'), F('Hussar', 'Magyars'));
    expect(r.ab.dmg).toBe(15);
    expect(r.ab.hits).toBe(7);
    expect(r.ba.dmg).toBe(7);
    expect(r.winner).toBe('a');
  });
  it('同单位同科技镜像为平局', () => {
    expect(duel(F('Champion', 'Japanese'), F('Champion', 'Japanese')).winner).toBe('draw');
  });
});

describe('N vs M', () => {
  it('一人群战仍按接敌和前摇计时，单挑首击口径保持独立', () => {
    const a = testFighter({ attack: { 近战: 10 } });
    const b = testFighter({ attack: { 近战: 10 } });
    expect(duel(a, b)).toMatchObject({ winner: 'draw', duration: 0 });
    expect(groupFight(a, 1, b, 1)).toMatchObject({ winner: 'draw', duration: 0.5 });
  });
  it('等资源数量', () => {
    expect(countForBudget({ Food: 60, Gold: 75 }, 1000)).toBe(7);
  });
  it('真实爆破兵与僧侣没有群战可重复普攻，给出明确错误', () => {
    for (const f of [F('Petard', 'Franks', false), F('Monk', 'Franks', false)]) {
      expect(groupFight(f, 1, testFighter(), 1)).toEqual({
        status: 'error',
        winner: null,
        reason: `A 方的${f.name}没有可重复的普通攻击。请更换该单位后重算。`,
      });
    }
  });
  it('接敌后的分数攻击间隔按数学时限结算，时间线不越界', () => {
    const a = testFighter({ rof: 0.1 });
    const b = testFighter({ hp: 4, rof: 1000 });
    const result = groupFight(a, 1, b, 1, 0.8);
    expect(result).toMatchObject({ winner: 'a', duration: 0.8, aAlive: 1, bAlive: 0 });
    if (result.status === 'error') throw Error(result.reason);
    expect(result.timeline.at(-1)).toEqual([0.8, 1, 0]);
    expect(result.timeline.every(([time]) => time <= 0.8)).toBe(true);
  });
  it('超过时限及未接敌时不结算，双方保留存活状态', () => {
    const a = testFighter({ rof: 0.500001 });
    const b = testFighter({ rof: 1000, hp: 2 });
    expect(groupFight(a, 1, b, 1, 1)).toMatchObject({ status: 'timeout', winner: null, duration: 1, aAlive: 1, bAlive: 1 });
    expect(groupFight(a, 1, b, 1, 0)).toMatchObject({ status: 'timeout', winner: null, duration: 0, aAlive: 1, bAlive: 1 });
  });
});

describe('Issue 1653 攻速精确平局、近战首击前摇对称与同刻死亡口径', () => {
  const byId = (id: number, civ: string) => {
    const u = units.find((x) => x.id === id)!;
    return fighterFrom(u, simulate(ctx, u, civ, 4, allNumeric(simTechs(ctx, u, civ)), new Set()));
  };

  it('日本冠军剑士 vs 阿兹特克 / 达罗毗荼乌兹钢冠军剑士 1v1 均结算为平局（6s vs 6s）', () => {
    const jp = byId(567, 'Japanese');
    for (const foeCiv of ['Aztecs', 'Dravidians'] as const) {
      const foe = byId(567, foeCiv);
      const stat = duel(jp, foe);
      expect(stat.outcome, foeCiv).toBe('draw');
      expect(stat.winner, foeCiv).toBe('draw');
      expect(stat.ab.time, foeCiv).toBe(6);
      expect(stat.ba.time, foeCiv).toBe(6);

      const contact = oneVOneFight(jp, foe);
      expect(contact.mode, foeCiv).toBe('contact');
      if (contact.mode === 'contact') {
        expect(contact.status, foeCiv).toBe('draw');
        expect(contact.winner, foeCiv).toBe('draw');
        expect(contact.remaining, foeCiv).toBe(0);
      }
    }
  });

  it('全目录遍历：rng <= 1 近战全部 firstHitDelay === 0，rng > 1 远程及投掷近战伤害全保留', () => {
    let meleeAll = 0;
    let meleeWithRawDelayTop = 0;
    let meleeWithRawDelayAll = 0;
    const byUnitId = new Map<number, (typeof units)[number]>();

    for (const u of units) {
      byUnitId.set(u.id, u);
      if (u.rng <= 1 && (u.attackDelaySeconds ?? 0) > 0) meleeWithRawDelayTop++;
      const forms = u.form ? [u, { ...u, ...u.form, form: undefined }] : [u];
      for (const item of forms) {
        if (item.id !== u.id) byUnitId.set(item.id, item);
        const civ = u.civs[0] ?? 'Franks';
        const fighter = fighterFrom(item, simulate(ctx, item, civ, 4, new Set(), new Set()));
        if (item.rng <= 1) {
          meleeAll++;
          if ((item.attackDelaySeconds ?? 0) > 0) meleeWithRawDelayAll++;
          expect(fighter.contact?.firstHitDelay, `${item.id} ${item.en}`).toBe(0);
        } else {
          expect(fighter.contact?.firstHitDelay, `${item.id} ${item.en}`).toBe(item.attackDelaySeconds ?? 0);
        }
      }
    }

    expect(meleeAll).toBe(149);
    expect(meleeWithRawDelayTop).toBe(30);
    expect(meleeWithRawDelayAll).toBe(34);

    // 显式核对 rng = 1 近战归零（枪兵长、草原枪兵、趸船系）
    for (const id of [879, 881, 1370, 1372, 2626, 2627, 2628]) {
      const u = byUnitId.get(id)!;
      expect(u.rng, `melee rng=1 ${id}`).toBe(1);
      expect(fighterFrom(u, simulate(ctx, u, u.civs[0]!, 4, new Set(), new Set())).contact?.firstHitDelay).toBe(0);
    }

    // 显式核对远程与投掷近战伤害远程单位完整保留 attackDelaySeconds
    for (const [id, minDelay] of [
      [561, 0.49], // 精锐蒙古突骑
      [474, 0.89], // 重装骑射手
      [281, 0.99], // 掷斧兵
      [531, 0.81], // 精锐掷斧兵
      [282, 0.39], // 马穆鲁克
      [556, 0.19], // 精锐马穆鲁克
      [1013, 0.99], // 飞刀女兵
      [1015, 0.99], // 精锐飞刀女兵
      [1741, 0.79], // 飞轮刃投掷手
      [1743, 0.79], // 精锐飞轮刃投掷手
      [2708, 0.73], // 首领
      [2709, 0.73], // 精锐首领
    ] as const) {
      const u = byUnitId.get(id)!;
      expect(u.rng, `ranged ${id}`).toBeGreaterThan(1);
      const fighter = fighterFrom(u, simulate(ctx, u, u.civs[0]!, 4, new Set(), new Set()));
      expect(fighter.contact?.firstHitDelay, `ranged delay ${id}`).toBe(u.attackDelaySeconds);
      expect(fighter.contact?.firstHitDelay ?? 0, `ranged min delay ${id}`).toBeGreaterThan(minDelay);
    }
  });

  it('经典近战 1v1 恢复对称准确，游侠与保加利亚骑兵对长戟兵不再多掉 37 HP', () => {
    const fraPal = byId(569, 'Franks');
    const spaHalb = byId(359, 'Spanish');
    const fraHalb = byId(359, 'Franks');
    const jpHalb = byId(359, 'Japanese');
    const bulKonnik = byId(1255, 'Bulgarians');

    const palVsSpaHalb = oneVOneFight(fraPal, spaHalb);
    expect(palVsSpaHalb.mode).toBe('contact');
    if (palVsSpaHalb.mode === 'contact') expect([palVsSpaHalb.winner, palVsSpaHalb.remaining]).toEqual(['a', 118]);

    const palVsFraHalb = oneVOneFight(fraPal, fraHalb);
    expect(palVsFraHalb.mode).toBe('contact');
    if (palVsFraHalb.mode === 'contact') expect([palVsFraHalb.winner, palVsFraHalb.remaining]).toEqual(['a', 118]);

    // 日本长戟兵 2.25s 攻速在 5.7s 内可出 3 刀（0 / 2.25 / 4.5s），游侠剩 192 - 111 = 81 HP
    const palVsJpHalb = oneVOneFight(fraPal, jpHalb);
    expect(palVsJpHalb.mode).toBe('contact');
    if (palVsJpHalb.mode === 'contact') expect([palVsJpHalb.winner, palVsJpHalb.remaining]).toEqual(['a', 81]);

    const konnikVsSpaHalb = oneVOneFight(bulKonnik, spaHalb);
    expect(konnikVsSpaHalb.mode).toBe('contact');
    if (konnikVsSpaHalb.mode === 'contact') expect([konnikVsSpaHalb.winner, konnikVsSpaHalb.remaining]).toEqual(['a', 66]);

    // 经典受影响对称对阵
    const teuPalVsCen = oneVOneFight(byId(569, 'Teutons'), byId(1792, 'Romans'));
    expect(teuPalVsCen.mode).toBe('contact');
    if (teuPalVsCen.mode === 'contact') expect(teuPalVsCen.winner).toBe('draw');

    const bulCavVsTemple = oneVOneFight(byId(283, 'Bulgarians'), byId(2587, 'Muisca'));
    expect(bulCavVsTemple.mode).toBe('contact');
    if (bulCavVsTemple.mode === 'contact') expect([bulCavVsTemple.winner, bulCavVsTemple.remaining]).toEqual(['a', 7]);

    const impCamelVsArmChamp = oneVOneFight(byId(207, 'Hindustanis'), byId(567, 'Armenians'));
    expect(impCamelVsArmChamp.mode).toBe('contact');
    if (impCamelVsArmChamp.mode === 'contact') expect(impCamelVsArmChamp.winner).toBe('a');

    const mongSteppeVsKona = oneVOneFight(byId(1372, 'Mongols'), byId(2568, 'Mapuche'));
    expect(mongSteppeVsKona.mode).toBe('contact');
    if (mongSteppeVsKona.mode === 'contact') expect(mongSteppeVsKona.winner).toBe('a');
  });

  it('法兰克游侠 vs 条顿游侠：静态 duel() 与 contact 1v1 同刻死亡口径统一剩 15 HP，非同刻不误算败方致死击', () => {
    const fraPal = byId(569, 'Franks');
    const teuPal = byId(569, 'Teutons');
    const stat = duel(fraPal, teuPal);
    expect(stat.outcome).toBe('win');
    expect(stat.winner).toBe('b');
    expect(stat.remaining).toBe(15);

    const contact = oneVOneFight(fraPal, teuPal);
    expect(contact.mode).toBe('contact');
    if (contact.mode === 'contact') {
      expect(contact.status).toBe('win');
      expect(contact.winner).toBe('b');
      expect(contact.remaining).toBe(15);
    }

    // tA < tB 且 tB - tA >= 1e-9 时（含 float64 ULP 紧贴 1e-9 边界），败方不得误计致死一击
    const fast = testFighter({ hp: 10, attack: { 近战: 5 }, rof: 1 });
    const slightlySlower = testFighter({ hp: 10, attack: { 近战: 5 }, rof: 1 + 1e-8 });
    const edge = duel(fast, slightlySlower);
    expect(edge.outcome).toBe('win');
    expect(edge.winner).toBe('a');
    expect(edge.remaining).toBe(5);

    const ulpFast = testFighter({ hp: 25, attack: { 近战: 5 }, rof: (4 - 1e-9) / 4 });
    const ulpSlow = testFighter({ hp: 25, attack: { 近战: 5 }, rof: 1 });
    const ulpEdge = duel(ulpFast, ulpSlow);
    expect(ulpEdge.outcome).toBe('win');
    expect(ulpEdge.winner).toBe('a');
    expect(ulpEdge.remaining).toBe(5);
  });
});

describe('海战同型满额多弹丸建模、保底与未建模精准豁免', () => {
  const uById = new Map(units.map((u) => [u.id, u]));
  const uRecord = Object.fromEntries(units.map((u) => [u.id, u]));
  const fullAt = (id: number, civ: string, age: number) => {
    const u = uById.get(id)!;
    const sel = presetUpTo(simTechs(ctx, u, civ), age, civ);
    return fighterFrom(u, simulate(ctx, u, civ, age, sel, new Set()));
  };
  const budgetCount = (id: number, civ: string, age: number, budget: number) => {
    const res = resolve(ctx, uRecord, { uid: id, civ, age, ageSet: true, techs: age === 4 ? 'f' : 'c' }, id);
    if ('unavail' in res) throw new Error(`unavailable ${id} ${civ}`);
    return countForBudget(res.training.price.cost, budget)!;
  };

  it('全目录 248 单位 + 7 子形态遍历：modeledFullProjectiles 精确且仅命中 5 艘船，且子形态无父字段泄漏', () => {
    expect(units).toHaveLength(248);
    const modeled: [number, number][] = [];
    let subformCount = 0;
    for (const u of units) {
      const n = modeledFullProjectiles(u);
      if (n > 1) modeled.push([u.id, n]);
      if (u.form) {
        subformCount++;
        const sub = projectSubformUnit(u, u.form);
        expect(sub.hasSecondaryProjectile).toBeUndefined();
        expect(modeledFullProjectiles(sub), `subform ${sub.id}`).toBe(1);
      }
    }
    expect(subformCount).toBe(7);
    expect(modeled.sort((a, b) => a[0] - b[0])).toEqual([
      [250, 4],
      [533, 4],
      [2626, 3],
      [2627, 3],
      [2628, 3],
    ]);

    // 9 条 P1 === -1 散射/溅射/充能/穿透/0% 准确度条目与 8 个 P1 >= 0 独立副弹丸单位均保持 1 发
    for (const id of [831, 832, 1001, 1003, 1795, 1904, 1907, 1962]) {
      expect(uById.get(id)!.hasSecondaryProjectile).toBeUndefined();
      expect(modeledFullProjectiles(uById.get(id)!), `excluded P1=-1 ${id}`).toBe(1);
    }
    for (const id of [73, 559, 1231, 1233, 1260, 1704, 1706, 1750]) {
      expect(uById.get(id)!.hasSecondaryProjectile, `secondary ${id}`).toBe(true);
      expect(modeledFullProjectiles(uById.get(id)!), `excluded P1>=0 ${id}`).toBe(1);
    }
    // 合成父单位带 hasSecondaryProjectile: true 时，投影到无该字段的子形态不得泄漏
    const owner1962 = uById.get(1962)!;
    const projectedNoLeak = projectSubformUnit({ ...owner1962, hasSecondaryProjectile: true }, owner1962.form!);
    expect(projectedNoLeak.hasSecondaryProjectile).toBeUndefined();
  });

  it('每发独立保底再乘发数（1×3 / 1×4）、手构无 projectiles 兼容与远程期望伤害一致', () => {
    const gal = fullAt(2628, 'Spanish', 4);
    const longboat = fullAt(533, 'Vikings', 4);
    const highArmor = testFighter({ armor: { 近战: 99, 穿刺: 99 } });
    expect(gal.projectiles).toBe(3);
    expect(longboat.projectiles).toBe(4);
    expect(damagePerHit(gal, highArmor)).toBe(3);
    expect(expectedHit(gal, highArmor)).toBe(3);
    expect(damagePerHit(longboat, highArmor)).toBe(4);
    expect(expectedHit(longboat, highArmor)).toBe(4);

    // 手构无 projectiles 字段保持 1× 行为；合成 acc < 1 多弹丸按每发独立期望合计
    const plain = testFighter({ attack: { 穿刺: 5 }, ranged: true, acc: 0.8 });
    expect(damagePerHit(plain, testFighter())).toBe(5);
    expect(expectedHit(plain, testFighter())).toBeCloseTo(4, 6);
    const synthMulti = testFighter({ attack: { 穿刺: 5 }, ranged: true, acc: 0.8, projectiles: 3 });
    expect(damagePerHit(synthMulti, testFighter())).toBe(15);
    expect(expectedHit(synthMulti, testFighter())).toBeCloseTo(12, 6);
  });

  it('169123 海战三角（全时代）与维京长船线回归成立，且 7 组未建模多弹丸严格维持 1× 与告警', () => {
    // 1) 西班牙满科：大帆船线 > 喷火船线
    const impGal = fullAt(2628, 'Spanish', 4);
    const impFire = fullAt(532, 'Spanish', 4);
    expect(damagePerHit(impGal, impFire)).toBe(18);
    expect(oneVOneFight(impGal, impFire).winner).toBe('a');
    expect(groupFight(impGal, 10, impFire, 10).winner).toBe('a');
    expect(groupFight(impGal, budgetCount(2628, 'Spanish', 4, 3000), impFire, budgetCount(532, 'Spanish', 4, 3000)).winner).toBe('a');

    const casHulk = fullAt(2627, 'Spanish', 3);
    const casFire = fullAt(529, 'Spanish', 3);
    expect(damagePerHit(casHulk, casFire)).toBe(15);
    expect(oneVOneFight(casHulk, casFire).winner).toBe('a');
    expect(groupFight(casHulk, 10, casFire, 10).winner).toBe('a');
    expect(groupFight(casHulk, budgetCount(2627, 'Spanish', 3, 3000), casFire, budgetCount(529, 'Spanish', 3, 3000)).winner).toBe('a');

    const feuHulk = fullAt(2626, 'Spanish', 2);
    const feuFire = fullAt(1103, 'Spanish', 2);
    expect(damagePerHit(feuHulk, feuFire)).toBe(15);
    expect(oneVOneFight(feuHulk, feuFire).winner).toBe('a');
    expect(groupFight(feuHulk, 10, feuFire, 10).winner).toBe('a');

    // 2) 战舰线风筝 10v10 克制大帆船线（封建/城堡/帝王），快速喷火船 10v10 克制大型战舰
    for (const [galleyId, hulkId, age] of [
      [539, 2626, 2],
      [21, 2627, 3],
      [442, 2628, 4],
    ] as const) {
      expect(groupFight(fullAt(galleyId, 'Spanish', age), 10, fullAt(hulkId, 'Spanish', age), 10, { kite: { a: true } }).winner).toBe('a');
    }
    expect(groupFight(impFire, 10, fullAt(442, 'Spanish', 4), 10).winner).toBe('a');

    // 3) 维京长船线 vs 西班牙战舰线（含 1v1、10v10 与同价 25 vs 25；不含造船匠时均为 120 资源/艘）
    const eliteLong = fullAt(533, 'Vikings', 4);
    const spaGalleon = fullAt(442, 'Spanish', 4);
    expect(damagePerHit(eliteLong, spaGalleon)).toBe(20);
    expect(oneVOneFight(eliteLong, spaGalleon).winner).toBe('a');
    expect(groupFight(eliteLong, 10, spaGalleon, 10).winner).toBe('a');
    expect(budgetCount(533, 'Vikings', 4, 3000)).toBe(25);
    expect(countForBudget(spaGalleon.cost, 3000)).toBe(25);
    expect(groupFight(eliteLong, 25, spaGalleon, 25).winner).toBe('a');

    const casLong = fullAt(250, 'Vikings', 3);
    const spaWarGal = fullAt(21, 'Spanish', 3);
    expect(oneVOneFight(casLong, spaWarGal).winner).toBe('a');
    expect(groupFight(casLong, 10, spaWarGal, 10).winner).toBe('a');

    // 4) 5 艘已建模船豁免 multi-projectile；7 组未建模反向守卫严格维持单发主攻击 + multi-projectile 告警
    for (const [uid, civ] of [
      [2626, 'Spanish'],
      [2627, 'Spanish'],
      [2628, 'Spanish'],
      [250, 'Vikings'],
      [533, 'Vikings'],
    ] as const) {
      expect(
        detectUnitUnmodeled({ unit: uById.get(uid)!, civ, age: 4, selectedTechs: [] }).map((m) => m.kind),
        `exempt ${uid}`,
      ).not.toContain('multi-projectile');
    }
    const target = fullAt(567, 'Spanish', 4);
    // 手构/未注入 secondaryVolley 的 fighterFrom 保持 1× 向后兼容
    const uninjected559 = fullAt(559, 'Chinese', 4);
    expect(uninjected559.projectiles).toBe(1);
    expect(uninjected559.secondaryVolley).toBeUndefined();
    expect(damagePerHit(uninjected559, target)).toBe(totalDamage(damageByClass(uninjected559, target)));
    // 5 条非独立多弹反向守卫严格维持单发主攻击 + multi-projectile 告警
    for (const [uid, civ] of [
      [1001, 'Portuguese'],
      [1904, 'Jurchens'],
      [1795, 'Byzantines'],
      [831, 'Koreans'],
      [1962, 'Shu'],
    ] as const) {
      const f = fullAt(uid, civ, 4);
      expect(f.projectiles, `guard projectiles ${uid}`).toBe(1);
      expect(damagePerHit(f, target), `guard 1x dmg ${uid}`).toBe(totalDamage(damageByClass(f, target)));
      expect(
        detectUnitUnmodeled({ unit: uById.get(uid)!, civ, age: 4, selectedTechs: [] }).map((m) => m.kind),
        `guard unmodeled ${uid}`,
      ).toContain('multi-projectile');
    }
    // issue 2726：经真实 resolve 入口，559（中国）与 1750（达罗毗荼）走独立副弹丸（projectiles=1 + secondaryVolley.count=4）
    for (const [uid, civ, expectedCycle] of [
      [559, 'Chinese', 3.286668],
      [1750, 'Dravidians', 3.45],
    ] as const) {
      const r = resolve(ctx, uRecord, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
      if ('unavail' in r) throw new Error(`unavailable ${uid} ${civ}`);
      expect(r.F.projectiles, `resolved projectiles ${uid}`).toBe(1);
      expect(r.F.secondaryVolley?.count, `resolved secondary count ${uid}`).toBe(4);
      expect(damagePerHit(r.F, target), `resolved secondary dmg ${uid}`).toBeGreaterThan(totalDamage(damageByClass(r.F, target)));
      expect(fighterCycleRof(r.F), `resolved cycle ${uid}`).toBeCloseTo(expectedCycle, 5);
    }
    // 文明与科技额外弹矢提示维持不变
    expect(detectUnitUnmodeled({ unit: uById.get(539)!, civ: 'Armenians', age: 2, selectedTechs: [] }).map((m) => m.kind)).toContain('multi-projectile');
    expect(detectUnitUnmodeled({ unit: uById.get(1122)!, civ: 'Khmer', age: 4, selectedTechs: [techById[623]!] }).map((m) => m.kind)).toContain(
      'multi-projectile',
    );
    expect(detectUnitUnmodeled({ unit: uById.get(6)!, civ: 'Mayans', age: 4, selectedTechs: [techById[485]!] }).map((m) => m.kind)).toContain(
      'multi-projectile',
    );
    expect(detectUnitUnmodeled({ unit: uById.get(1962)!, civ: 'Shu', age: 4, selectedTechs: [techById[1069]!] }).map((m) => m.kind)).toContain(
      'multi-projectile',
    );
  });
});
