/**
 * issue 2017：基于固定 DE 188329 数据的首批 7 类高频特色战斗机制 2D 实算单测、正反对照、确定性与 A/B 镜像对称守卫。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { NON_MILITARY_UIDS, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_SPECIAL_STRIDE, SIM2D_UNIT_STATE, type Sim2dSummary } from '../../src/domain/sim2d/index';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import {
  createSecondarySpawnRecorder,
  expectOk,
  mustResolve,
  runMatch,
  runAccurateSecondaryProbe,
  runOrphanSecondaryProbe,
  runSecondaryDispersionProbe,
  runTargetMissSecondaryProbe,
  specItem,
  specNoThumbItem,
} from './sim2dFixtures';

const byId = CORE.unitById;

const expectSecondaryAccounting = (summary: Sim2dSummary, label: string) => {
  for (const side of ['a', 'b'] as const) {
    const enemy = side === 'a' ? 'b' : 'a';
    for (const row of summary[side].rows) {
      expect([row.strayHits >= 0, row.shotsHit >= row.strayHits, row.shotsFired >= row.shotsHit], `${label} ${side} shots`).toEqual([true, true, true]);
    }
    const secondaryDamage = summary.specialTelemetry?.[side].secondaryDamage ?? 0;
    expect([secondaryDamage >= 0, secondaryDamage <= summary[side].total.damageDealt + 1e-6], `${label} ${side} secondaryDamage`).toEqual([true, true]);
    expect(summary[side].total.damageDealt, `${label} ${side} hp`).toBe(summary[enemy].total.maxHpTotal - summary[enemy].total.hp);
  }
};

describe('issue 2017 sim2d 7 类高频特色战斗机制实算（DE 188329）', () => {
  it('① 蓄力攻击：勃艮第马上轻装兵受近战护甲约束、乌鲁米蓄力溅射、罗马 884 野战军生效、排除 532+909 虹吸管', () => {
    const withChg = runMatch(
      [{ spec: { uid: 1655, civ: 'Burgundians', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 554, civ: 'Teutons', age: 4, techs: 'f' }, count: 1 }],
    );
    const noChg = runMatch(
      [{ spec: { uid: 1655, civ: 'Burgundians', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 554, civ: 'Teutons', age: 4, techs: 'f' }, count: 1 }],
      { withHooks: false },
    );
    expect(withChg.bundle.enabledHookIds).toContain('charge-attack');
    const okW = expectOk(withChg.res);
    const okN = expectOk(noChg.res);
    expect(okW.summary.specialTelemetry!.a.chargeHits).toBeGreaterThanOrEqual(1);
    expect(okW.replay!.events.some((e) => e.kind === 'first_charge_hit' && e.side === 'a')).toBe(true);
    // 蓄力爆发显著提高对条顿骑士输出（但仍受近战护甲约束，不会打穿 100% 满增伤）
    expect(okW.summary.a.total.damageDealt).toBeGreaterThan(okN.summary.a.total.damageDealt);

    // 乌鲁米剑士（chargeType=3）蓄力近战溅射显著优于基线
    const urumiOn = runMatch(
      [{ spec: { uid: 1735, civ: 'Dravidians', age: 4, techs: 'f' }, count: 6 }],
      [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: 6 }],
    );
    const urumiOff = runMatch(
      [{ spec: { uid: 1735, civ: 'Dravidians', age: 4, techs: 'f' }, count: 6 }],
      [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: 6 }],
      { withHooks: false },
    );
    const okUOn = expectOk(urumiOn.res);
    const okUOff = expectOk(urumiOff.res);
    expect(okUOn.summary.specialTelemetry!.a.chargeHits).toBeGreaterThanOrEqual(1);
    expect(okUOn.summary.a.total.damageDealt).toBeGreaterThan(okUOff.summary.a.total.damageDealt);

    // 罗马科技 884 野战军赋予骑士近战蓄力（+5 / 0.25）
    const roman = runMatch(
      [{ spec: { uid: 38, civ: 'Romans', age: 4, techs: 'f' }, count: 5 }],
      [{ spec: { uid: 38, civ: 'Franks', age: 4, techs: 'f' }, count: 5 }],
    );
    expect(roman.bundle.a[0]!.special?.charge).toMatchObject({ type: 1, maxCharge: 5, rechargeRate: 0.25 });
    expect(expectOk(roman.res).summary.specialTelemetry!.a.chargeHits).toBeGreaterThanOrEqual(1);

    // 532 快速喷火船 + 909 虹吸管（chargeType=6）严禁启用 charge-attack
    const fireShip = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 532, civ: 'Byzantines', age: 4, techs: [909] }), count: 3 }],
      [{ resolved: mustResolve({ uid: 442, civ: 'Franks', age: 4, techs: 'f' }), count: 3 }],
    );
    expect(fireShip.enabledHookIds).not.toContain('charge-attack');
  });

  it('② 阵亡下马二阶段：科技继承、owner.pic 复用、t=0 Unborn 无幽灵叉、战损与 maxHp 不双算、单形态 1252 不触发', () => {
    const disOn = runMatch(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 8 }],
    );
    const disOff = runMatch(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 8 }],
      { withHooks: false },
    );
    const dCfg = disOn.bundle.a[0]!.special!.dismount!;
    expect(dCfg.uid).toBe(1252);
    expect(dCfg.pic).toBe(byId[1225]!.pic);
    expect(dCfg.fighter.cost).toEqual({});
    // 继承步兵甲 + 锻造/鼓风炉/护卫（基础 12 攻 2/2 甲 -> 帝王满科保加利亚 16 攻 5/6 甲，速度 > 0.9）
    expect(dCfg.fighter.attack['近战']).toBeGreaterThan(12);
    expect(dCfg.fighter.armor['近战']).toBeGreaterThan(2);
    expect(dCfg.fighter.contact!.speed).toBeGreaterThan(0.9);

    const okOn = expectOk(disOn.res);
    const okOff = expectOk(disOff.res);
    expect(okOn.summary.specialTelemetry!.a.dismountCount).toBeGreaterThan(0);
    expect(okOn.summary.specialTelemetry!.a.dismountDamage).toBeGreaterThan(0);
    expect(okOn.summary.a.total.damageDealt).toBeGreaterThan(okOff.summary.a.total.damageDealt);
    expect(okOn.replay!.events.some((e) => e.kind === 'first_dismount' && e.side === 'a')).toBe(true);

    // 战损与 maxHpTotal 严格不双算
    expect(okOn.summary.a.total.lost).toBeLessThanOrEqual(8);
    expect(okOn.summary.a.total.lost).toBe(Math.max(0, 8 - okOn.summary.a.total.alive));
    expect(okOn.summary.a.total.maxHpTotal).toBe(8 * disOn.bundle.a[0]!.fighter.hp);

    // t=0 首帧所有动态下马槽位必须是 Unborn（6），绝不可为 Dead（5）
    const replay = okOn.replay!;
    const dynamicIndices = replay.units.map((u, idx) => (u.isDynamicSpawn ? idx : -1)).filter((idx) => idx >= 0);
    expect(dynamicIndices.length).toBeGreaterThan(0);
    for (const idx of dynamicIndices) {
      expect(replay.unitFrames[idx * SIM2D_UNIT_FRAME_STRIDE + 4]).toBe(SIM2D_UNIT_STATE.Unborn);
    }

    // 手动选入单形态下马步兵（1252）绝不启用 dismount 钩子
    const standalone = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1252, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 5 }],
      [{ resolved: mustResolve({ uid: 567, civ: 'Japanese', age: 4, techs: 'f' }), count: 5 }],
    );
    expect(standalone.enabledHookIds).not.toContain('dismount');
  });

  it('③ 战斗回血：狂战士固有回血、格鲁吉亚骑兵文明回血、契丹 1007 斡鲁朵交战回血均生效且不超上限', () => {
    const berserk = runMatch(
      [{ spec: { uid: 692, civ: 'Vikings', age: 4, techs: 'f' }, count: 5 }],
      [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: 5 }],
    );
    expect(expectOk(berserk.res).summary.specialTelemetry!.a.regenHealed).toBeGreaterThan(0);

    const georgian = runMatch(
      [{ spec: { uid: 283, civ: 'Georgians', age: 4, techs: 'f' }, count: 3 }],
      [{ spec: { uid: 283, civ: 'Franks', age: 4, techs: 'f' }, count: 3 }],
    );
    expect(georgian.bundle.a[0]!.special?.regen?.flatRatePerSec).toBeCloseTo(14 / 60, 5);
    expect(expectOk(georgian.res).summary.specialTelemetry!.a.regenHealed).toBeGreaterThan(0);

    const ordo = runMatch(
      [{ spec: { uid: 1372, civ: 'Khitans', age: 4, techs: 'f' }, count: 5 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 5 }],
    );
    expect(ordo.bundle.a[0]!.special?.regen?.combatPctPerSec).toBeCloseTo(0.025, 5);
    expect(expectOk(ordo.res).summary.specialTelemetry!.a.regenHealed).toBeGreaterThan(0);
  });

  it('④ 撕裂护甲：奥布奇削减条顿骑士护甲提升输出，且绝不抬高冲车负近战护甲', () => {
    const stripOn = runMatch(
      [{ spec: { uid: 1701, civ: 'Poles', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 554, civ: 'Teutons', age: 4, techs: 'f' }, count: 4 }],
    );
    const stripOff = runMatch(
      [{ spec: { uid: 1701, civ: 'Poles', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 554, civ: 'Teutons', age: 4, techs: 'f' }, count: 4 }],
      { withHooks: false },
    );
    const okOn = expectOk(stripOn.res);
    const okOff = expectOk(stripOff.res);
    expect(okOn.summary.specialTelemetry!.a.maxArmorStrippedBySelf).toBeGreaterThan(0);
    expect(okOn.summary.specialTelemetry!.b.maxArmorStrippedReceived).toBeGreaterThan(0);
    expect(okOn.summary.a.total.damageDealt).toBeGreaterThan(okOff.summary.a.total.damageDealt);

    // 对攻城冲车（1258，近战护甲 -3）：负防绝不被抬高，不产生伪正剥甲收益
    const vsRamOn = runMatch(
      [{ spec: { uid: 1701, civ: 'Poles', age: 4, techs: 'f' }, count: 2 }],
      [{ spec: { uid: 1258, civ: 'Franks', age: 4, techs: [] }, count: 2 }],
    );
    const vsRamOff = runMatch(
      [{ spec: { uid: 1701, civ: 'Poles', age: 4, techs: 'f' }, count: 2 }],
      [{ spec: { uid: 1258, civ: 'Franks', age: 4, techs: [] }, count: 2 }],
      { withHooks: false },
    );
    const okRamOn = expectOk(vsRamOn.res);
    const okRamOff = expectOk(vsRamOff.res);
    expect(okRamOn.summary.duration).toBeLessThanOrEqual(okRamOff.summary.duration + 1e-6);
  });

  it('⑤ 击杀属性成长（P0-1 守卫）：豹勇士与虎豹骑叠满 4 层绝不腰斩，排除贸易船 17/村民 83 与骑乘下马，普通单位不泄露紫点', () => {
    expect(NON_MILITARY_UIDS.has(17)).toBe(true);
    expect(NON_MILITARY_UIDS.has(83)).toBe(true);

    // 1 名帝王精锐豹勇士击杀 8 名黑暗民兵 → 必须精确叠满 4 层（非腰斩为 2）
    const jag = runMatch(
      [{ spec: { uid: 726, civ: 'Aztecs', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 74, civ: 'Franks', age: 1, techs: [] }, count: 8 }],
    );
    const okJag = expectOk(jag.res);
    expect(okJag.summary.specialTelemetry!.a.maxKillStacks).toBe(4);
    expect(okJag.summary.specialTelemetry!.a.totalKillStacksGained).toBe(4);

    // 1 名精锐虎豹骑击杀 8 名民兵 → 叠满 4 层且 maxHpTotal 同步 +40
    const tiger = runMatch(
      [{ spec: { uid: 1951, civ: 'Wei', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 74, civ: 'Franks', age: 1, techs: [] }, count: 8 }],
    );
    const okTiger = expectOk(tiger.res);
    expect(okTiger.summary.specialTelemetry!.a.maxKillStacks).toBe(4);
    expect(okTiger.summary.a.total.maxHpTotal).toBe(tiger.bundle.a[0]!.fighter.hp + 40);

    // 击杀非军事单位（83 村民）不叠层
    const vsVil = runMatch(
      [{ spec: { uid: 726, civ: 'Aztecs', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 83, civ: 'Franks', age: 1, techs: [] }, count: 5 }],
    );
    expect(expectOk(vsVil.res).summary.specialTelemetry!.a.maxKillStacks).toBe(0);

    // 1 名精锐虎豹骑击杀 1 名保加利亚骑兵（骑乘 + 下马）：总计只获 1 层，不因下马获得 2 层
    const vsOneKonnik = runMatch(
      [{ spec: { uid: 1951, civ: 'Wei', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 3, techs: [] }, count: 1 }],
    );
    const okVsKonnik = expectOk(vsOneKonnik.res);
    expect(okVsKonnik.summary.specialTelemetry!.b.dismountCount).toBe(1);
    expect(okVsKonnik.summary.specialTelemetry!.a.maxKillStacks).toBe(1);

    // 普通单位（游侠）在启用特殊机制对局中击杀民兵：unitSpecialFrames 末帧 killStacks 恒为 0（无紫点泄露）
    const plainKills = runMatch(
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 692, civ: 'Vikings', age: 3, techs: [] }, count: 3 }],
    );
    const okPlain = expectOk(plainKills.res);
    const r = okPlain.replay!;
    const lastBase = (r.frameCount - 1) * r.unitCount;
    const paladinIdx = r.units.findIndex((u) => u.side === 'a');
    expect(r.unitSpecialFrames![(lastBase + paladinIdx) * SIM2D_UNIT_SPECIAL_STRIDE + 3]! & 0x0f).toBe(0);
  });

  it('⑥ 独立副弹丸与散射：诸葛弩/精锐胡斯派(穿刺5)/风琴炮全伤散射；玛雅 485 与亚美尼亚箭船严格仅 +1（禁 a:102 双计）', () => {
    const cknOn = runMatch(
      [{ spec: { uid: 73, civ: 'Chinese', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 4 }],
    );
    const cknOff = runMatch(
      [{ spec: { uid: 73, civ: 'Chinese', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 569, civ: 'Franks', age: 4, techs: 'f' }, count: 4 }],
      { withHooks: false },
    );
    const okCknOn = expectOk(cknOn.res);
    const okCknOff = expectOk(cknOff.res);
    expect(okCknOn.summary.specialTelemetry!.a.secondaryHits).toBeGreaterThan(0);
    expect(okCknOn.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
    expect(okCknOn.summary.a.total.damageDealt).toBeGreaterThan(okCknOff.summary.a.total.damageDealt);

    // 精锐胡斯派战车副弹丸穿刺=5（Effect 808 自动推导）
    const ehussite = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1706, civ: 'Bohemians', age: 4, techs: 'f' }), count: 3 }],
      [{ resolved: mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 10 }],
    );
    expect(ehussite.a[0]!.special?.secondaryProjectile).toMatchObject({ mode: 'secondary-entity', count: 5, speed: 7.5 });
    expect(ehussite.a[0]!.special?.secondaryProjectile?.attacks?.['穿刺']).toBe(5);

    // 风琴炮散射（mode: scatter-self, count: 4/5）：issue 2024 强制豁免 fullStrayDamage 防止 1v1 与群战被误杀归零
    const organ = runMatch(
      [{ spec: { uid: 1001, civ: 'Portuguese', age: 4, techs: 'f' }, count: 4 }],
      [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: 12 }],
    );
    expect(organ.bundle.a[0]!.special?.secondaryProjectile).toMatchObject({ mode: 'scatter-self', count: 4 });
    expect(expectOk(organ.res).summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);

    for (const [uid, na, nb] of [
      [1001, 1, 1],
      [1003, 1, 1],
      [1003, 4, 12],
    ] as const) {
      const og = runMatch(
        [{ spec: { uid, civ: 'Portuguese', age: 4, techs: 'f' }, count: na }],
        [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: nb }],
        { recordReplay: false },
      );
      expect(expectOk(og.res).summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
    }

    // issue 2024：secondary-entity 独立副弹丸（钦察/胡斯派/玛雅掷矛/亚美尼亚箭船）在脱靶防自击后仍保持正副伤输出
    for (const [aSpec, na, bSpec, nb] of [
      [{ uid: 1231, civ: 'Cumans', age: 4, techs: 'f' as const }, 10, { uid: 569, civ: 'Franks', age: 4, techs: 'f' as const }, 4],
      [{ uid: 1706, civ: 'Bohemians', age: 4, techs: 'f' as const }, 3, { uid: 492, civ: 'Britons', age: 4, techs: 'f' as const }, 10],
      [{ uid: 6, civ: 'Mayans', age: 4, techs: 'f' as const }, 10, { uid: 492, civ: 'Britons', age: 4, techs: 'f' as const }, 10],
      [{ uid: 539, civ: 'Armenians', age: 4, techs: 'f' as const }, 5, { uid: 539, civ: 'Franks', age: 4, techs: 'f' as const }, 5],
    ] as const) {
      const sec = runMatch([{ spec: aSpec, count: na }], [{ spec: bSpec, count: nb }], { recordReplay: false });
      expect(expectOk(sec.res).summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
    }

    // 玛雅 485 胡尔切标枪手 & 亚美尼亚箭船严格仅按 a===107 计 +1 副弹（绝不叠加 a===102 成 +2）
    const mayaSkirm = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 7, civ: 'Mayans', age: 4, techs: 'f' }), count: 5 }],
      [{ resolved: mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 5 }],
    );
    expect(mayaSkirm.a[0]!.special?.secondaryProjectile?.count).toBe(1);

    const armGalley = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 539, civ: 'Armenians', age: 4, techs: 'f' }), count: 5 }],
      [{ resolved: mustResolve({ uid: 539, civ: 'Franks', age: 4, techs: 'f' }), count: 5 }],
    );
    expect(armGalley.a[0]!.special?.secondaryProjectile?.count).toBe(1);
  });

  it('⑦ 躲箭盾与胡斯派后排 50% 远程减伤：施里瓦姆沙拦截单体弹道不拦溅射；混编胡斯派减免后排远程，1v1 不误触发', () => {
    const shrivOn = runMatch(
      [{ spec: { uid: 1753, civ: 'Gurjaras', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 492, civ: 'Britons', age: 4, techs: 'f' }, count: 12 }],
    );
    const shrivOff = runMatch(
      [{ spec: { uid: 1753, civ: 'Gurjaras', age: 4, techs: 'f' }, count: 8 }],
      [{ spec: { uid: 492, civ: 'Britons', age: 4, techs: 'f' }, count: 12 }],
      { withHooks: false },
    );
    const okSOn = expectOk(shrivOn.res);
    const okSOff = expectOk(shrivOff.res);
    expect(okSOn.summary.specialTelemetry!.a.shieldBlocks).toBeGreaterThan(0);
    expect(okSOn.replay!.events.some((e) => e.kind === 'first_shield_break' && e.side === 'a')).toBe(true);
    expect(okSOn.summary.a.total.hp).toBeGreaterThan(okSOff.summary.a.total.hp);

    // 不拦截投石车 ranged-splash
    const vsMango = runMatch(
      [{ spec: { uid: 1751, civ: 'Gurjaras', age: 4, techs: 'f' }, count: 3 }],
      [{ spec: { uid: 280, civ: 'Celts', age: 3, techs: [] }, count: 3 }],
    );
    expect(expectOk(vsMango.res).summary.specialTelemetry!.a.shieldBlocks).toBe(0);

    // 混编波希米亚：胡斯派战车 + 火枪手 vs 劲弩手 / 重型弩炮 → hussiteCover 激活并减免穿车远程伤害
    const mixedHussiteScorp = runMatch(
      [
        { spec: { uid: 1706, civ: 'Bohemians', age: 4, techs: 'f' }, count: 6 },
        { spec: { uid: 5, civ: 'Bohemians', age: 4, techs: 'f' }, count: 12 },
      ],
      [{ spec: { uid: 542, civ: 'Celts', age: 4, techs: 'f' }, count: 12 }],
    );
    expect(mixedHussiteScorp.bundle.enabledHookIds).toContain('hussite-cover');
    expect(expectOk(mixedHussiteScorp.res).summary.specialTelemetry!.a.hussiteMitigated).toBeGreaterThan(0);

    const mixedHussiteArb = runMatch(
      [
        { spec: { uid: 1704, civ: 'Bohemians', age: 4, techs: 'f' }, count: 3 },
        { spec: { uid: 5, civ: 'Bohemians', age: 4, techs: 'f' }, count: 16 },
      ],
      [{ spec: { uid: 492, civ: 'Britons', age: 4, techs: 'f' }, count: 24 }],
    );
    expect(mixedHussiteArb.bundle.enabledHookIds).toContain('hussite-cover');
    expect(expectOk(mixedHussiteArb.res).summary.specialTelemetry!.a.hussiteMitigated).toBeGreaterThan(0);

    // 1v1 或纯胡斯派战车不激活 hussite-cover
    const soloHussite = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1704, civ: 'Bohemians', age: 4, techs: 'f' }), count: 5 }],
      [{ resolved: mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 10 }],
    );
    expect(soloHussite.enabledHookIds).not.toContain('hussite-cover');
  });

  it('确定性与严格 A/B 镜像对称：10 保加利亚骑兵 vs 10 保加利亚骑兵同 tick 互杀下马严格镜像对称', () => {
    const r1 = runMatch(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      { seed: 77777 },
    );
    const r2 = runMatch(
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      [{ spec: { uid: 1225, civ: 'Bulgarians', age: 4, techs: 'f' }, count: 10 }],
      { seed: 77777 },
    );
    const ok1 = expectOk(r1.res);
    const ok2 = expectOk(r2.res);

    // 100% 比特一致确定性
    expect({ ...ok1.summary, computeMs: 0 }).toEqual({ ...ok2.summary, computeMs: 0 });
    expect(Array.from(ok1.replay!.unitFrames)).toEqual(Array.from(ok2.replay!.unitFrames));
    expect(Array.from(ok1.replay!.unitSpecialFrames!)).toEqual(Array.from(ok2.replay!.unitSpecialFrames!));

    // A/B 严格镜像对称（P1-1：slotInRow = 1000 + victim.slotInRow）
    expect(ok1.summary.winner).toBe('draw');
    expect(ok1.summary.a.total.alive).toBe(ok1.summary.b.total.alive);
    expect(ok1.summary.a.total.hp).toBeCloseTo(ok1.summary.b.total.hp, 6);
    expect(ok1.summary.specialTelemetry!.a.dismountCount).toBe(10);
    expect(ok1.summary.specialTelemetry!.b.dismountCount).toBe(10);
    expect(ok1.summary.specialTelemetry!.a.dismountDamage).toBeCloseTo(ok1.summary.specialTelemetry!.b.dismountDamage, 6);
  });
});

describe('secondary projectile dispersion boundary', () => {
  it('aligns large-outline miss geometry with the primary projectile, fallback, determinism and mirror symmetry', () => {
    for (const outlineRadius of [0.6, 0.8] as const) {
      const cap = outlineRadius + 0.35;
      const forward = runSecondaryDispersionProbe(outlineRadius, 0.33);
      expect(forward).toEqual(runSecondaryDispersionProbe(outlineRadius, 0.33));
      const swapped = runSecondaryDispersionProbe(outlineRadius, 0.33, { swapped: true });
      for (const key of ['primary', 'secondary'] as const) {
        expect(swapped[key].length).toBe(forward[key].length);
        for (let i = 0; i < forward[key].length; i++) {
          const a = forward[key][i]!;
          const b = swapped[key][i]!;
          expect([b.baseX, b.landX]).toEqual([-a.baseX, -a.landX]);
          expect([b.baseY, b.landY, b.radial]).toEqual([a.baseY, a.landY, a.radial]);
        }
      }
      for (const probe of [forward, runSecondaryDispersionProbe(outlineRadius, 0)]) {
        for (const shots of [probe.primary, probe.secondary]) {
          const maxRadial = Math.max(...shots.map((shot) => shot.radial));
          expect(shots.length > 0 && shots.every((shot) => !shot.isAccurate)).toBe(true);
          expect(maxRadial).toBeGreaterThan(0.35);
          expect(maxRadial).toBeGreaterThan(cap * 0.9);
          expect(maxRadial).toBeLessThanOrEqual(cap + 1e-9);
        }
      }
    }
    const withTarget = runTargetMissSecondaryProbe();
    const targetRadial = Math.hypot(withTarget.request!.targetX - withTarget.baseX, withTarget.request!.targetY - withTarget.baseY);
    for (const missingTargetId of [-1, 999] as const) {
      const probe = runOrphanSecondaryProbe(missingTargetId);
      const radial = Math.hypot(probe.request!.targetX - probe.baseX, probe.request!.targetY - probe.baseY);
      expect(probe.request).toBeDefined();
      expect(radial).toBeGreaterThan(0.3);
      expect(radial).toBeLessThanOrEqual(0.35 + 1e-9);
      expect(targetRadial / radial).toBeCloseTo(0.95 / 0.35, 9);
    }
  });

  it('covers the real DE trigger set with accounting invariants and zero 1v1 self-hits', () => {
    const groups = [
      ['hussite-elephant', specItem(1706, 'Bohemians', 15), specItem(558, 'Persians', 12)],
      ['hussite-ram', specItem(1706, 'Bohemians', 15), specItem(548, 'Celts', 12)],
      ['chu-ko-nu-elephant', specNoThumbItem(559, 'Chinese', 20), specItem(558, 'Persians', 10)],
      ['chu-ko-nu-war-wagon', specNoThumbItem(559, 'Chinese', 20), specItem(829, 'Koreans', 10)],
      ['kipchak-elephant', specNoThumbItem(1233, 'Cumans', 20), specItem(558, 'Persians', 10)],
      ['kipchak-war-wagon', specNoThumbItem(1233, 'Cumans', 20), specItem(829, 'Koreans', 10)],
      ['maya-elephant', specNoThumbItem(6, 'Mayans', 25), specItem(558, 'Persians', 10)],
      ['maya-war-wagon', specNoThumbItem(6, 'Mayans', 25), specItem(829, 'Koreans', 10)],
    ] as const;
    for (const [id, a, b] of groups) {
      const recorder = createSecondarySpawnRecorder();
      const ok = expectOk(runMatch([a], [b], { recordReplay: false, runtimeHooks: [recorder.hook] }).res);
      expect(
        recorder.shots.some((shot) => !shot.isAccurate),
        id,
      ).toBe(true);
      expect(ok.summary.a.rows[0]!.strayHits, id).toBeGreaterThan(0);
      expectSecondaryAccounting(ok.summary, id);
    }
    const attackers = [
      [specItem(1706, 'Bohemians', 1), 1],
      [specNoThumbItem(559, 'Chinese', 1), 1],
      [specNoThumbItem(1233, 'Cumans', 1), 1],
      [specNoThumbItem(6, 'Mayans', 1), 4],
    ] as const;
    for (const [a, seed] of attackers) {
      const recorder = createSecondarySpawnRecorder();
      const ok = expectOk(runMatch([a], [specItem(558, 'Persians', 1)], { seed, recordReplay: false, runtimeHooks: [recorder.hook] }).res);
      const row = ok.summary.a.rows[0]!;
      expect(
        recorder.shots.some((shot) => !shot.isAccurate),
        `1v1 miss ${a.spec.uid}`,
      ).toBe(true);
      expect([row.shotsFired > row.shotsHit, row.strayHits === 0], `1v1 ${a.spec.uid}`).toEqual([true, true]);
      expectSecondaryAccounting(ok.summary, `1v1 ${a.spec.uid}`);
    }
  });

  it('keeps full-accuracy multi-projectile families free of stray shots', () => {
    const accurate = runAccurateSecondaryProbe();
    expect([accurate.request?.targetX, accurate.request?.targetY, accurate.request?.isAccurate]).toEqual([1, 0, true]);
    const controls = [
      ['chu-ko-nu', specItem(559, 'Chinese', 20), specItem(558, 'Persians', 10)],
      ['kipchak', specItem(1233, 'Cumans', 20), specItem(558, 'Persians', 10)],
      ['maya', specItem(6, 'Mayans', 25), specItem(558, 'Persians', 10)],
      ['thirisadai', specItem(1750, 'Dravidians', 8), specItem(558, 'Persians', 10)],
      ['armenian-galley', specItem(539, 'Armenians', 10), specItem(442, 'Franks', 10)],
      ['armenian-war-galley', specItem(21, 'Armenians', 10), specItem(442, 'Franks', 10)],
      ['armenian-galleon', specItem(442, 'Armenians', 10), specItem(21, 'Franks', 10)],
    ] as const;
    for (const [id, a, b] of controls) {
      const recorder = createSecondarySpawnRecorder();
      const { bundle, res } = runMatch([a], [b], { recordReplay: false, runtimeHooks: [recorder.hook] });
      const row = expectOk(res).summary.a.rows[0]!;
      expect([bundle.a[0]!.fighter.acc, recorder.shots.length > 0, recorder.shots.every((shot) => shot.isAccurate), row.strayHits], id).toEqual([
        1,
        true,
        true,
        0,
      ]);
    }
  });
});
