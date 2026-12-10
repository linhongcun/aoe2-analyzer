/**
 * issue 2017：基于固定 DE 188329 数据的首批 7 类高频特色战斗机制 2D 实算单测、正反对照、确定性与 A/B 镜像对称守卫。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { SideSpec } from '../../src/domain/duelState';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  NON_MILITARY_UIDS,
  runSim2d,
  SIM2D_SIDE_SPECIAL_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_SPECIAL_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dOutcome,
} from '../../src/domain/sim2d/index';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';

const byId = CORE.unitById;

function mustResolve(spec: SideSpec): Resolved {
  const s = resolve(ctx, byId, spec, spec.uid);
  if (isUnavail(s)) throw new Error(`Expected available side: ${spec.uid}@${spec.civ}`);
  return s;
}

function runMatch(
  aList: readonly { spec: SideSpec; count: number }[],
  bList: readonly { spec: SideSpec; count: number }[],
  opts: { seed?: number; withHooks?: boolean; recordReplay?: boolean } = {},
) {
  const aItems = aList.map((x) => ({ resolved: mustResolve(x.spec), count: x.count }));
  const bItems = bList.map((x) => ({ resolved: mustResolve(x.spec), count: x.count }));
  const bundle = buildSim2dSpecialBundle(ctx, aItems, bItems);
  const res = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: opts.seed ?? 188329,
      recordReplay: opts.recordReplay ?? true,
      ...(opts.withHooks !== false && bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
    },
  });
  return { bundle, res };
}

function expectOk(outcome: Sim2dOutcome) {
  expect(outcome.status).toBe('ok');
  if (outcome.status !== 'ok') throw new Error(outcome.message);
  return outcome;
}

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
    expect((r.unitSpecialFrames![(lastBase + paladinIdx) * SIM2D_UNIT_SPECIAL_STRIDE + 3]! & 0x0f)).toBe(0);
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

    // 风琴炮散射（mode: scatter-self, count: 4）
    const organ = runMatch(
      [{ spec: { uid: 1001, civ: 'Portuguese', age: 4, techs: 'f' }, count: 4 }],
      [{ spec: { uid: 567, civ: 'Japanese', age: 4, techs: 'f' }, count: 12 }],
    );
    expect(organ.bundle.a[0]!.special?.secondaryProjectile).toMatchObject({ mode: 'scatter-self', count: 4 });
    expect(expectOk(organ.res).summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);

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


describe('sim2d statistics accounting regression', () => {
  const sp = (uid: number, civ: string): SideSpec => ({ uid, civ, age: 4, techs: 'f' });
  const item = (uid: number, civ: string, count: number) => ({ spec: sp(uid, civ), count });
  const expectShotInvariant = (rows: readonly { shotsFired: number; shotsHit: number; strayHits: number }[]) => {
    for (const row of rows) {
      expect(row.strayHits).toBeGreaterThanOrEqual(0);
      expect(row.shotsHit).toBeGreaterThanOrEqual(row.strayHits);
      expect(row.shotsFired).toBeGreaterThanOrEqual(row.shotsHit);
    }
  };

  it('keeps benchmark effective damage non-negative, hp-conserved and telemetry bounded', () => {
    const scenarios = [
      { id: 'eth10', a: [item(588, 'Ethiopians', 10)], b: [item(6, 'Spanish', 50)], damageA: 1750 },
      { id: 'eth9', a: [item(588, 'Ethiopians', 9)], b: [item(6, 'Spanish', 52)], damageA: 1820 },
      { id: 'celts10', a: [item(588, 'Celts', 10)], b: [item(6, 'Spanish', 50)], damageA: 1750 },
      { id: 'danes10', a: [item(588, 'Danes', 10)], b: [item(6, 'Spanish', 50)], damageA: 1750 },
      { id: 'organ-aztec', a: [item(1003, 'Portuguese', 22)], b: [item(492, 'Aztecs', 41)], damageA: 1640 },
      { id: 'organ-goth', a: [item(1003, 'Portuguese', 22)], b: [item(567, 'Goths', 59)] },
      { id: 'organ-briton', a: [item(1003, 'Portuguese', 22)], b: [item(492, 'Britons', 41)] },
      { id: 'hussite-briton', a: [item(1706, 'Bohemians', 15)], b: [item(492, 'Britons', 42)], damageA: 1680 },
      { id: 'ckn-briton', a: [item(559, 'Chinese', 40)], b: [item(492, 'Britons', 42)], damageA: 1680 },
      { id: 'kipchak-briton', a: [item(1233, 'Cumans', 31)], b: [item(492, 'Britons', 42)], damageA: 1680 },
      { id: 'maya-briton', a: [item(6, 'Mayans', 50)], b: [item(492, 'Britons', 42)], damageA: 1680 },
    ] as const;
    const byIdResult = new Map<string, ReturnType<typeof expectOk>>();
    for (const scenario of scenarios) {
      const ok = expectOk(runMatch(scenario.a, scenario.b).res);
      byIdResult.set(scenario.id, ok);
      const summary = ok.summary;
      for (const side of ['a', 'b'] as const) {
        expect(summary[side].total.damageDealt, `${scenario.id} ${side} total`).toBeGreaterThanOrEqual(0);
        for (const row of summary[side].rows) expect(row.damageDealt, `${scenario.id} ${side} row`).toBeGreaterThanOrEqual(0);
        expectShotInvariant(summary[side].rows);
        const telemetry = summary.specialTelemetry;
        if (telemetry) {
          expect(telemetry[side].secondaryDamage).toBeGreaterThanOrEqual(0);
          expect(telemetry[side].secondaryDamage).toBeLessThanOrEqual(summary[side].total.damageDealt + 1e-6);
          expect(telemetry[side].dismountDamage).toBeGreaterThanOrEqual(0);
          expect(telemetry[side].dismountDamage).toBeLessThanOrEqual(summary[side].total.damageDealt + 1e-6);
        }
      }
      expect(Math.abs(summary.a.total.damageDealt - (summary.b.total.maxHpTotal - summary.b.total.hp)), scenario.id).toBeLessThan(1e-6);
      if ('damageA' in scenario) expect(summary.a.total.damageDealt, scenario.id).toBe(scenario.damageA);

      const telemetry = summary.specialTelemetry;
      const frames = ok.replay?.sideSpecialFrames;
      if (telemetry && frames) {
        const stride = SIM2D_SIDE_SPECIAL_STRIDE;
        const base = (ok.replay!.frameCount - 1) * 2 * stride;
        expect(Math.abs(frames[base + 7]! - telemetry.a.secondaryDamage), scenario.id).toBeLessThan(1e-4);
        expect(Math.abs(frames[base + stride + 7]! - telemetry.b.secondaryDamage), scenario.id).toBeLessThan(1e-4);
      }
    }

    const organ = byIdResult.get('organ-briton')!.summary.a.rows[0]!;
    expect([organ.shotsFired, organ.shotsHit, organ.strayHits]).toEqual([456, 182, 120]);
    const hussite = byIdResult.get('hussite-briton')!.summary.a.rows[0]!;
    expect([hussite.shotsFired, hussite.shotsHit]).toEqual([1650, 821]);
  });

  it('covers every dynamic secondary projectile family plus pass-through and ranged splash rows', () => {
    const cases = [
      { id: 'ckn', a: item(73, 'Chinese', 5), b: item(569, 'Franks', 6), secondary: true },
      { id: 'elite-ckn', a: item(559, 'Chinese', 5), b: item(569, 'Franks', 6), secondary: true },
      { id: 'kipchak', a: item(1231, 'Cumans', 5), b: item(569, 'Franks', 6), secondary: true },
      { id: 'elite-kipchak', a: item(1233, 'Cumans', 5), b: item(569, 'Franks', 6), secondary: true },
      { id: 'merc-kipchak', a: item(1260, 'Cumans', 5), b: item(569, 'Franks', 6), secondary: true },
      { id: 'organ', a: item(1001, 'Portuguese', 5), b: item(567, 'Japanese', 10), secondary: true },
      { id: 'elite-organ', a: item(1003, 'Portuguese', 5), b: item(567, 'Japanese', 10), secondary: true },
      { id: 'hussite', a: item(1704, 'Bohemians', 4), b: item(492, 'Britons', 10), secondary: true },
      { id: 'elite-hussite', a: item(1706, 'Bohemians', 4), b: item(492, 'Britons', 10), secondary: true },
      { id: 'thirisadai', a: item(1750, 'Dravidians', 3), b: item(442, 'Franks', 5), secondary: true },
      { id: 'maya-elite-skirm', a: item(6, 'Mayans', 10), b: item(492, 'Britons', 10), secondary: true },
      { id: 'maya-skirm', a: item(7, 'Mayans', 10), b: item(492, 'Britons', 10), secondary: true },
      { id: 'armenian-galley', a: item(539, 'Armenians', 4), b: item(442, 'Franks', 4), secondary: true },
      { id: 'armenian-war-galley', a: item(21, 'Armenians', 4), b: item(442, 'Franks', 4), secondary: true },
      { id: 'armenian-galleon', a: item(442, 'Armenians', 4), b: item(21, 'Franks', 4), secondary: true },
      { id: 'heavy-scorpion', a: item(542, 'Bulgarians', 4), b: item(492, 'Italians', 12), secondary: false },
      { id: 'siege-onager', a: item(588, 'Bulgarians', 2), b: item(492, 'Italians', 12), secondary: false },
    ] as const;
    for (const testCase of cases) {
      const { bundle, res } = runMatch([testCase.a], [testCase.b], { recordReplay: false });
      const ok = expectOk(res);
      if (testCase.secondary) expect(bundle.a[0]!.special?.secondaryProjectile, testCase.id).toBeDefined();
      expectShotInvariant(ok.summary.a.rows);
      expectShotInvariant(ok.summary.b.rows);
    }
  });

  it('keeps imperial skirmisher secondary projectile rows inside the same accounting invariant', () => {
    const base = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1155, civ: 'Vietnamese', age: 4, techs: 'f' }), count: 8 }],
      [{ resolved: mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 8 }],
    );
    const secondary = byId[1155]!.secondaryProjectile!;
    const attacks: Record<string, number> = {};
    for (const [name, amount] of secondary.atks) attacks[name] = amount;
    const row = {
      ...base.a[0]!,
      special: {
        ...base.a[0]!.special,
        secondaryProjectile: { mode: 'secondary-entity' as const, count: 1, speed: secondary.speed, attacks },
      },
    };
    const res = runSim2d({ a: [row], b: base.b, options: { seed: 188329, recordReplay: false, enabledHookIds: ['secondary-projectile'] } });
    const ok = expectOk(res);
    expectShotInvariant(ok.summary.a.rows);
    expect(ok.summary.specialTelemetry!.a.secondaryHits).toBeGreaterThan(0);
    expect(ok.summary.specialTelemetry!.a.secondaryDamage).toBeLessThanOrEqual(ok.summary.a.total.damageDealt + 1e-6);
  });

  it('keeps statistical mirror symmetry for damage, shots and secondary telemetry', () => {
    const forward = expectOk(runMatch([item(1003, 'Portuguese', 8)], [item(492, 'Britons', 12)], { recordReplay: false }).res);
    const swapped = expectOk(runMatch([item(492, 'Britons', 12)], [item(1003, 'Portuguese', 8)], { recordReplay: false }).res);
    for (const key of ['damageDealt', 'shotsFired', 'shotsHit', 'strayHits'] as const) {
      expect(forward.summary.a.rows[0]![key]).toBeCloseTo(swapped.summary.b.rows[0]![key], 6);
      expect(forward.summary.b.rows[0]![key]).toBeCloseTo(swapped.summary.a.rows[0]![key], 6);
    }
    expect(forward.summary.specialTelemetry!.a.secondaryDamage).toBeCloseTo(swapped.summary.specialTelemetry!.b.secondaryDamage, 6);
    expect(forward.summary.specialTelemetry!.b.secondaryDamage).toBeCloseTo(swapped.summary.specialTelemetry!.a.secondaryDamage, 6);
  });

  it('aligns dismount damage with clamped effective enemy damage on overkill hits', () => {
    const melee = (name: string, hp: number, attack: number, rof: number): Fighter => ({
      name,
      hp,
      attack: { 近战: attack },
      armor: { 近战: 0, 穿刺: 0 },
      rof,
      acc: 1,
      ranged: false,
      rng: 0,
      cost: {},
      contact: {
        radiusX: 0.2,
        radiusY: 0.2,
        outlineRadiusX: 0.2,
        outlineRadiusY: 0.2,
        speed: 1,
        minRange: 0,
        firstHitDelay: 0,
        attackDelaySeconds: 0,
        repeatableAttack: true,
      },
    });
    const hits: { damage: number; appliedDamage: number }[] = [];
    const res = runSim2d(
      {
        a: [
          {
            uid: 1225,
            count: 1,
            fighter: melee('Mounted', 20, 1, 2),
            special: {
              dismount: { uid: 1252, fighter: melee('Dismounted', 200, 50, 2), collisionRadius: 0.2, outlineRadius: 0.2 },
            },
          },
        ],
        b: [{ uid: 567, count: 1, fighter: melee('Target', 30, 20, 100) }],
        options: { seed: 188329, recordReplay: false, enabledHookIds: ['dismount'] },
      },
      {
        hooks: [
          {
            id: 'dismount-overkill-probe',
            onHit: (_ctx, attacker, _target, hit) => {
              if (attacker.spawnKind === 'dismount') hits.push({ damage: hit.damage, appliedDamage: hit.appliedDamage });
            },
          },
        ],
      },
    );
    const ok = expectOk(res);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((hit) => hit.damage > hit.appliedDamage)).toBe(true);
    expect(hits.every((hit) => hit.appliedDamage >= 0)).toBe(true);
    const telemetry = ok.summary.specialTelemetry!.a;
    expect(telemetry.dismountDamage).toBeGreaterThan(0);
    expect(telemetry.dismountDamage).toBeLessThanOrEqual(ok.summary.a.total.damageDealt + 1e-6);
  });
});
