/**
 * 单位 PK 引擎测试。
 * 公式来源：Fandom「Armor class (Age of Empires II)」https://ageofempires.fandom.com/wiki/Armor_class_(Age_of_Empires_II)
 *           与 AoE2DE UGC Guide https://ugc.aoe2.rocks/general/damage_calculation/ ：dmg = max(1, Σ max(0, Atk_i − Arm_i))
 * 单位数值来源：aoe2techtree 数据 + 模拟器效果表（已与 Fandom 核对：法兰克满科技圣骑士 192 生命 / 18 攻 / 5/7 护甲）。
 */
import { describe, expect, it } from 'vitest';
import { countForBudget, damagePerHit, duel, fighterFrom, groupFight, oneVOneFight, oneWay, type Fighter } from '../../src/domain/duel';
import { allNumeric, simTechs, simulate } from '../../src/domain/simulator';
import { ctx, unit, units } from './helpers';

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
