import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { SIEGE_EVIDENCE } from '../../src/data/siege';
import {
  calculateSiege,
  decodeSiege,
  decodeSiegeWithTrim,
  encodeSiege,
  isSiegeCostOnlyTech,
  normalizeSiegeConfig,
  siegeArmorTechs,
  siegeAttackerTechs,
  SIEGE_MANGONEL_REASON,
  SIEGE_UNIT_IDS,
  solveSiegeVolleys,
} from '../../src/domain/siege';
import { siegeEvidenceDamage, verifiedSiegeInputs } from '../../src/domain/siegeEvidence';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { unitSiegeHref } from '../../src/features/units/siegeEntry';

let core: Core;
let trees: Trees;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
});

const catalog = () => ({ ...core, trees });

describe('Issue 1873: 攻守时代解耦、56 守方文明/6 防御科技、波斯/女真求解与波希米亚榴弹炮 1709', () => {
  it('AC-1：攻方时代 aage 与目标建筑时代 bage 解耦，瞿折罗 1744 与模拟器 0 误差且旧链零破坏', () => {
    const ctx = catalog();
    const u1744 = core.unitById[1744]!;
    const castle = core.buildingById[82]!;
    const simCtx = makeSimContext(core.techs, trees);

    // 攻方城堡（aage=3）不论 bage=3/4 均为 111.88 / 43 击 / 126s / 74.1s
    for (const bage of [3, 4] as const) {
      const r3 = calculateSiege(u1744, castle, 1, 'Gurjaras', [], [67, 68], ctx, bage, 3);
      expect(r3.verified).toBe(true);
      if (r3.verified) {
        expect(r3.damage).toBeCloseTo(111.88, 6);
        expect(r3.hits).toBe(43);
        expect(r3.gameSeconds).toBe(126);
        expect(r3.realSeconds.toFixed(1)).toBe('74.1');
      }
      // 攻方帝王（aage=4）不论 bage=3/4 均为 117.874 / 41 击 / 120s / 70.6s，与单位模拟器 0 误差
      const r4 = calculateSiege(u1744, castle, 1, 'Gurjaras', [], [67, 68], ctx, bage, 4);
      const simImp = simulate(simCtx, u1744, 'Gurjaras', 4, new Set([67, 68]), new Set());
      expect(r4.verified).toBe(true);
      if (r4.verified) {
        expect(simImp.bonus['所有建筑']).toBeCloseTo(125.874, 6);
        expect(r4.damage).toBeCloseTo(simImp.bonus['所有建筑']! - castle.barm, 6);
        expect(r4.hits).toBe(41);
        expect(r4.gameSeconds).toBe(120);
        expect(r4.realSeconds.toFixed(1)).toBe('70.6');
      }
    }

    // 旧链缺 aage：绝不随 bage=4 自动升攻方时代
    const oldGurjaras = decodeSiegeWithTrim('?unit=1744&n=1&bldg=82&civ=Gurjaras&techs=67%2C68&bage=4', ctx);
    expect(oldGurjaras.config).toMatchObject({ unit: 1744, aage: 3, bage: 4, techs: [67, 68] });
    expect(oldGurjaras.trimmedTechs).toEqual([]);

    // 旧 #1469 含帝王科技链缺 aage：自动推断 aage=4 且 0 裁剪
    const oldHind = decodeSiegeWithTrim('?unit=1744&n=4&bldg=82&civ=Hindustanis&techs=67%2C68%2C75%2C377', ctx);
    expect(oldHind.config).toMatchObject({ unit: 1744, aage: 4, bage: 3, techs: [67, 68, 75, 377] });
    expect(oldHind.trimmedTechs).toEqual([]);

    // 显式 aage=3 严格裁剪帝王科技 75/377
    const explicitCastle = decodeSiegeWithTrim('?unit=1744&civ=Hindustanis&aage=3&techs=67%2C68%2C75%2C377', ctx);
    expect(explicitCastle.config).toMatchObject({ aage: 3, techs: [67, 68] });
    expect(explicitCastle.trimmedTechs).toEqual([75, 377]);

    // 内存 normalizeSiegeConfig：丹麦 1258 从 aage=4 切回 aage=3 裁剪 [377, 1483] 绝不回弹
    const backToCastle = normalizeSiegeConfig(
      { unit: 1258, n: 4, bldg: 82, civ: 'Danes', dciv: '', armor: [], techs: [377, 1483], aage: 3, bage: 4, budget: 1600 },
      ctx,
    );
    expect(backToCastle.config.aage).toBe(3);
    expect(backToCastle.config.techs).toEqual([]);
    expect(backToCastle.trimmedTechs).toEqual([377, 1483]);

    // 帝王单位非法 aage=2/3 静默归一为 4 且 encodeSiege 省略 aage
    for (const uid of [36, 1709, 331, 1942, 548, 1746]) {
      for (const bad of ['2', '3', 'abc']) {
        const dec = decodeSiege(`?unit=${uid}&aage=${bad}`, ctx);
        expect(dec.aage, `unit=${uid} bad=${bad}`).toBe(4);
        expect(encodeSiege(dec)).not.toContain('aage=');
      }
    }

    // 女真 1258 攻城锤在 aage=3 保留城堡提前解锁的 377 攻城技师
    const jurchenRam = decodeSiegeWithTrim('?unit=1258&n=1&bldg=117&civ=Jurchens&aage=3&techs=377', ctx);
    expect(jurchenRam.config.techs).toEqual([377]);
    expect(jurchenRam.trimmedTechs).toEqual([]);
  });

  it('AC-2a：全 38 建筑 siegeArmorTechs 有/无 ctx 38/38 恒等、全 56 守方文明精确覆盖 6 项防御科技且石墙 117 绝不返回 379', () => {
    const ctx = catalog();
    for (const b of core.buildings) {
      expect(siegeArmorTechs(b, '', ctx), `bldg ${b.id}`).toEqual(siegeArmorTechs(b));
    }
    expect(siegeArmorTechs(core.buildingById[1665]!, '', ctx).map((t) => t.id)).toEqual([50, 51, 379]);
    expect(siegeArmorTechs(core.buildingById[1251]!, '', ctx).map((t) => t.id)).toEqual([50, 51, 379]);
    expect(siegeArmorTechs(core.buildingById[1734]!, '', ctx).map((t) => t.id)).toEqual([50, 51]);
    expect(siegeArmorTechs(core.buildingById[1189]!, '', ctx).map((t) => t.id)).toEqual([50, 51]);
    expect(siegeArmorTechs(core.buildingById[1665]!, 'Sicilians', ctx).map((t) => t.id)).toEqual([50, 379]);
    expect(siegeArmorTechs(core.buildingById[1734]!, 'Poles', ctx).map((t) => t.id)).toEqual([50]);
    expect(siegeArmorTechs(core.buildingById[1189]!, 'Malay', ctx).map((t) => t.id)).toEqual([50]);
    expect(siegeArmorTechs(core.buildingById[1251]!, 'Bulgarians', ctx).map((t) => t.id)).toEqual([50, 51]);

    const observed = new Set<number>();
    for (const c of civs) {
      for (const b of core.buildings) {
        const techs = siegeArmorTechs(b, c.en, ctx);
        for (const t of techs) observed.add(t.id);
        if (b.id === 117) {
          expect(
            techs.some((t) => t.id === 379),
            `stone wall ${c.en}`,
          ).toBe(false);
        }
      }
    }
    expect([...observed].sort((a, b) => a - b)).toEqual([7, 50, 51, 379, 462, 996]);

    // 关键守方文明血量与科技清单
    const castle = core.buildingById[82]!;
    const tc = core.buildingById[109]!;
    const wall = core.buildingById[117]!;
    const barracks = core.buildingById[12]!;
    const ram = core.unitById[548]!;

    expect(siegeArmorTechs(castle, 'Byzantines', ctx).map((t) => t.id)).toEqual([379]);
    expect(calculateSiege(ram, castle, 1, '', [379], [], ctx, 4, 4, 'Byzantines')).toMatchObject({ verified: true, targetHp: 8131 });

    expect(siegeArmorTechs(castle, 'Teutons', ctx).map((t) => t.id)).toEqual([50, 379]);
    expect(calculateSiege(ram, castle, 1, '', [50, 379], [], ctx, 4, 4, 'Teutons')).toMatchObject({ verified: true, targetHp: 6389 });

    expect(siegeArmorTechs(castle, 'Chinese', ctx).map((t) => t.id)).toEqual([50, 51]);
    expect(calculateSiege(ram, castle, 1, '', [50, 51], [], ctx, 4, 4, 'Chinese')).toMatchObject({ verified: true, targetHp: 5808 });

    expect(siegeArmorTechs(wall, 'Chinese', ctx).map((t) => t.id)).toEqual([462]);
    expect(calculateSiege(ram, wall, 1, '', [462], [], ctx, 4, 4, 'Chinese')).toMatchObject({ verified: true, targetHp: 2340 });
    // 中国 462 长城覆盖全 9 座建筑（含 236 炮塔）
    const cn462Bldgs = core.buildings
      .filter((b) => siegeArmorTechs(b, 'Chinese', ctx).some((t) => t.id === 462))
      .map((b) => b.id)
      .sort((a, b) => a - b);
    expect(cn462Bldgs).toEqual([72, 79, 117, 155, 234, 235, 236, 487, 792]);

    // 波斯 TC 不提供 7 堡垒且保留 2× HP；女真兵营不提供 996
    expect(siegeArmorTechs(tc, 'Persians', ctx).map((t) => t.id)).toEqual([50, 51]);
    expect(calculateSiege(ram, tc, 1, '', [50, 51], [], ctx, 4, 4, 'Persians')).toMatchObject({ verified: true, targetHp: 5808 });
    expect(siegeArmorTechs(barracks, 'Jurchens', ctx).map((t) => t.id)).toEqual([50, 51]);

    // 守方不可建造返回结构化 unbuildable
    expect(calculateSiege(ram, wall, 1, '', [], [], ctx, 4, 4, 'Cumans')).toMatchObject({ verified: false, code: 'unbuildable' });
    expect(calculateSiege(ram, core.buildingById[1665]!, 1, '', [], [], ctx, 4, 4, 'Franks')).toMatchObject({ verified: false, code: 'unbuildable' });
  });

  it('AC-2b：波斯堡垒 7（常规与证据双路径仅折减额外伤）与证据 defenderOverride 全链路及 fail-closed 护栏', () => {
    const ctx = catalog();
    const castle = core.buildingById[82]!;
    const wall = core.buildingById[117]!;
    const u36 = core.unitById[36]!;
    const u1709 = core.unitById[1709]!;
    const u331 = core.unitById[331]!;
    const u1746 = core.unitById[1746]!;

    // 4 组波斯堡垒城堡精确算例（7028 HP, ma=10, pa=13, barm=14, bdr=0.25）
    const p36 = calculateSiege(u36, castle, 1, '', [50, 51, 379, 7], [377], ctx, 4, 4, 'Persians');
    expect(p36).toMatchObject({ verified: true, damage: 199.5, hits: 36, gameSeconds: 227.5, targetHp: 7028 });
    if (p36.verified) {
      expect(p36.bdr).toEqual({ rate: 0.25, baseDamage: 30, rawBonusDamage: 226, reducedBonusDamage: 169.5 });
    }

    const p1709 = calculateSiege(u1709, castle, 1, 'Bohemians', [50, 51, 379, 7], [377], ctx, 4, 4, 'Persians');
    expect(p1709).toMatchObject({ verified: true, damage: 254.5, hits: 28, gameSeconds: 175.5, targetHp: 7028 });
    if (p1709.verified) {
      expect(p1709.bdr).toEqual({ rate: 0.25, baseDamage: 40, rawBonusDamage: 286, reducedBonusDamage: 214.5 });
    }

    const p331 = calculateSiege(u331, castle, 1, '', [50, 51, 379, 7], [47, 377], ctx, 4, 4, 'Persians');
    const p331No7 = calculateSiege(u331, castle, 1, '', [50, 51, 379], [47, 377], ctx, 4, 4, 'Persians');
    expect(p331).toMatchObject({ verified: true, damage: 402.5, hits: 18, gameSeconds: 170, targetHp: 7028 });
    expect(p331No7).toMatchObject({ verified: true, damage: 474 });

    const p1746 = calculateSiege(u1746, castle, 1, 'Gurjaras', [50, 51, 379, 7], [67, 68], ctx, 4, 4, 'Persians');
    expect(p1746.verified).toBe(true);
    if (p1746.verified) {
      expect(p1746.damage).toBeCloseTo(99.63975, 5);
      expect(p1746.hits).toBe(71);
      expect(p1746.gameSeconds).toBe(210);
    }

    // 证据路径：拜占庭 [379] / 通用 [50,51,379] / 女真 [50,51,379,996] / 中国长城石墙 [462]
    expect(calculateSiege(u36, castle, 1, '', [379], [377], ctx, 4, 4, 'Byzantines')).toMatchObject({
      verified: true,
      damage: 264,
      hits: 31,
      gameSeconds: 195,
      targetHp: 8131,
    });
    expect(calculateSiege(u36, castle, 1, '', [50, 51, 379], [377], ctx, 4, 4, '')).toMatchObject({
      verified: true,
      damage: 256,
      hits: 28,
      gameSeconds: 175.5,
      targetHp: 7028,
    });
    expect(calculateSiege(u1709, castle, 1, 'Bohemians', [50, 51, 379, 996], [377], ctx, 4, 4, 'Jurchens')).toMatchObject({
      verified: true,
      damage: 326,
      hits: 26,
      gameSeconds: 162.5,
      targetHp: 7028,
    });
    expect(calculateSiege(u1709, wall, 1, 'Bohemians', [462], [377], ctx, 4, 4, 'Chinese')).toMatchObject({
      verified: true,
      damage: 376,
      hits: 7,
      gameSeconds: 39,
      targetHp: 2340,
    });

    // 7 参旧调用对石墙带 [50]、defenderClass13Invariant=false 与 2 参 siegeEvidenceDamage 保护
    expect(verifiedSiegeInputs(u36, wall, 'Turks', [50])).toBeUndefined();
    expect(
      verifiedSiegeInputs(
        u36,
        castle,
        'Turks',
        [379],
        [],
        4,
        { ...SIEGE_EVIDENCE, defenderClass13Invariant: false },
        { hp: 5808, ma: 8, pa: 11, barm: 8, bdr: 0, regenPerMin: 0, dciv: '' },
      ),
    ).toBeUndefined();
    expect(siegeEvidenceDamage(SIEGE_EVIDENCE.attackers['36']!, SIEGE_EVIDENCE.buildings['82']!)).toBe(224);
    // 证据路径基础近战伤害绝不被 bdr 折减（40-8=32 基础近战全额，(200-8)*0.75=144 额外伤 -> 176）
    expect(siegeEvidenceDamage(SIEGE_EVIDENCE.attackers['36']!, SIEGE_EVIDENCE.buildings['82']!, SIEGE_EVIDENCE.classes, 0.25)).toBe(176);
  });

  it('AC-2c：女真强化堡垒 996 三态求解（有限轮 42/451s、首轮 0s、持续打不掉与等号边界）', () => {
    const ctx = catalog();
    const castle = core.buildingById[82]!;
    const palisade = core.buildingById[72]!;

    // 1 台魏牵引抛石机含化学 vs 女真满科城堡 = 42 轮 / 451s / 265.3 现实秒（关闭自愈 28 轮 / 297s）
    const weiRegen = calculateSiege(core.unitById[1942]!, castle, 1, 'Wei', [50, 51, 379, 996], [47], ctx, 4, 4, 'Jurchens');
    expect(weiRegen).toMatchObject({ verified: true, damage: 257, hits: 42, gameSeconds: 451, targetHp: 7028 });
    if (weiRegen.verified) {
      expect(weiRegen.realSeconds.toFixed(1)).toBe('265.3');
      expect(weiRegen.regen?.regenPerMin).toBe(500);
      expect(weiRegen.regen?.regenPerInterval).toBeCloseTo(91.666667, 5);
      expect(weiRegen.regen?.withoutRegenHits).toBe(28);
      expect(weiRegen.regen?.withoutRegenGameSeconds).toBe(297);
    }

    // 首轮击毁（t=0，不受自愈阻挡但保留 regen 透明假设字段）
    const oneShot = calculateSiege(core.unitById[331]!, palisade, 1, '', [996], [], ctx, 4, 4, 'Jurchens');
    expect(oneShot).toMatchObject({ verified: true, hits: 1, gameSeconds: 0, realSeconds: 0, targetHp: 250 });
    if (oneShot.verified) expect(oneShot.regen?.regenPerMin).toBe(500);

    // 持续打不掉（< 0 与 === 0 等号边界均返回结构化 unbreakable，绝不输出 Infinity/NaN）
    const lt = solveSiegeVolleys(5000, 80, 12, 1, 500); // 60*80=4800 < 500*12=6000
    expect(lt).toMatchObject({ verified: false, code: 'unbreakable' });
    const eq = solveSiegeVolleys(5000, 100, 12, 1, 500); // 60*100=6000 === 500*12=6000
    expect(eq).toMatchObject({ verified: false, code: 'unbreakable' });
    // 微量正净伤仍精确有限收敛
    const pos = solveSiegeVolleys(1000, 101, 12, 1, 500); // V=101, R=100 -> net=1 -> 1 + 899 = 900
    expect(pos).toMatchObject({ verified: true, hits: 900, gameSeconds: 899 * 12 });
  });

  it('AC-3 & AC-5：波希米亚榴弹炮 1709 完整审计覆盖、#/unit/1709 入口、440/280 保护与 835 刹帝利保留', () => {
    const ctx = catalog();
    const u1709 = core.unitById[1709]!;
    const u1746 = core.unitById[1746]!;
    const castle = core.buildingById[82]!;
    const wall = core.buildingById[117]!;

    expect(SIEGE_UNIT_IDS.indexOf(1709)).toBe(SIEGE_UNIT_IDS.indexOf(36) + 1);
    expect(unitSiegeHref(u1709, castle)).toBe('/siege?unit=1709');

    for (const civ of ['', 'Bohemians'] as const) {
      for (const techs of [[], [377]] as const) {
        for (const bid of [82, 235, 109, 79, 234, 236, 117, 155, 487]) {
          expect(calculateSiege(u1709, core.buildingById[bid]!, 1, civ, [], techs, ctx, 4, 4).verified, `${civ}:${bid}:${techs}`).toBe(true);
        }
      }
    }

    const bohCastle = calculateSiege(u1709, castle, 3, 'Bohemians', [50, 51], [377], ctx, 4, 4);
    expect(bohCastle).toMatchObject({ verified: true, damage: 326, hits: 6, gameSeconds: 32.5, targetHp: 5808 });
    if (bohCastle.verified) expect(bohCastle.realSeconds.toFixed(1)).toBe('19.1');

    const bohWall = calculateSiege(u1709, wall, 1, 'Bohemians', [], [377], ctx, 4, 4);
    expect(bohWall).toMatchObject({ verified: true, damage: 376, hits: 5, gameSeconds: 26, targetHp: 1800 });
    if (bohWall.verified) expect(bohWall.realSeconds.toFixed(1)).toBe('15.3');

    // 非波希米亚不可训练；未审计建筑 fail-closed
    for (const civ of ['Franks', 'Turks']) {
      expect(calculateSiege(u1709, castle, 1, civ, [], [], ctx, 4, 4)).toMatchObject({ verified: false, code: 'untrainable' });
    }
    for (const bid of [12, 276, 1251]) {
      expect(calculateSiege(u1709, core.buildingById[bid]!, 1, 'Bohemians', [], [], ctx, 4, 4).verified).toBe(false);
    }

    // 835 刹帝利纯造价科技识别与分享链往返
    const tech835 = core.techById[835]!;
    expect(siegeAttackerTechs(u1746, 'Gurjaras', ctx, 4).map((t) => t.id)).toContain(835);
    expect(isSiegeCostOnlyTech(u1746, tech835)).toBe(true);
    expect(isSiegeCostOnlyTech(u1746, core.techById[67]!)).toBe(false);
    const gurj = decodeSiegeWithTrim('?unit=1746&n=8&bldg=82&civ=Gurjaras&armor=50%2C51&techs=67%2C68%2C835', ctx);
    expect(gurj.config.techs).toEqual([67, 68, 835]);
    expect(gurj.trimmedTechs).toEqual([]);
    expect(encodeSiege(gurj.config)).toBe('unit=1746&n=8&bldg=82&civ=Gurjaras&armor=50%2C51&techs=67%2C68%2C835');

    // 440 / 280 既有契约保护
    expect(decodeSiege('?unit=440&n=1&bldg=117', ctx).unit).toBe(1258);
    expect(decodeSiege('?unit=280&n=1&bldg=117', ctx).unit).toBe(280);
    expect(calculateSiege(core.unitById[280]!, wall, 1)).toMatchObject({ verified: false, reason: SIEGE_MANGONEL_REASON });
  });
});
