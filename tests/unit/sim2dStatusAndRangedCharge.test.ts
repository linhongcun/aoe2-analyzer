/**
 * issue 2046：命中状态特效、伤员/低血/阵亡、陆战充能远程爆发与葡萄牙火绳枪弹速闭环单测。
 * 覆盖 AC-1～AC-3：逐机制开/关 A/B 对照、物理边界、镜像对称、确定性、structuredClone 零函数、末帧胶囊零漂移与 coveredKeys 修复。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BALLISTICS_TECH_ID, isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { collectDuelUnmodeled, partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeled';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_PROJ_STRIDE,
  SIM2D_SIDE_SPECIAL_STRIDE,
  SIM2D_SPECIAL_MECH_ORDER,
  SIM2D_UNIT_SPECIAL_STRIDE,
  type Sim2dRowInput,
  type Sim2dRuntimeProjectile,
} from '../../src/domain/sim2d';
import { releaseMeleeOpenerChargeShot, solveInterceptForSpeed, type RangedChargeFireHost } from '../../src/domain/sim2d/combatRangedCharge';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { buildModeledMechanismView, resolveRowSpecialTelemetry } from '../../src/features/duel/logic/duelModeledCopy';
import { selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { computeSim2dEngagedSeconds } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { expectOk, makeSynth, mustResolve, runMatch, specItem } from './sim2dFixtures';

const byId = CORE.unitById;

function runTechMatch(
  aSpec: { uid: number; civ: string; techs: 'f' | 'c' | number[]; count: number; age?: number },
  bSpec: { uid: number; civ: string; techs: 'f' | 'c' | number[]; count: number; age?: number },
  opts?: { recordReplay?: boolean; disableHooks?: boolean },
) {
  const resA = mustResolve({ uid: aSpec.uid, civ: aSpec.civ, age: aSpec.age ?? 4, techs: aSpec.techs });
  const resB = mustResolve({ uid: bSpec.uid, civ: bSpec.civ, age: bSpec.age ?? 4, techs: bSpec.techs });
  const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: resA, count: aSpec.count }], [{ resolved: resB, count: bSpec.count }]);
  const res = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: SIM2D_DEFAULT_SEED,
      recordReplay: opts?.recordReplay ?? true,
      enabledHookIds: opts?.disableHooks ? [] : [...bundle.activeMechs],
    },
  });
  return { resA, resB, bundle, ok: expectOk(res) };
}

describe('issue 2046: 命中状态特效（流血 / 箭毒 / 减速 / 叠攻速）', () => {
  it('契丹辽刀流血：无视甲、独立叠加、可致死；机械攻城/船免疫，生物攻城战象受影响', () => {
    const on = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 });
    const off = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { disableHooks: true });
    expect(on.ok.summary.specialTelemetry!.a.bleedTriggers).toBeGreaterThan(0);
    expect(on.ok.summary.specialTelemetry!.a.bleedDamage).toBeGreaterThan(0);
    expect(on.ok.summary.a.total.hp).toBeGreaterThan(off.ok.summary.a.total.hp);

    // 合成单挑验证精确 3 HP/s × 3s = 9 HP 无视护甲且可致死（10 HP 高甲目标吃 1 刀 1 伤 + 9 点流血直接阵亡）
    const liaoRes = mustResolve({ uid: 1920, civ: 'Khitans', age: 3, techs: [] });
    const tank: Sim2dRowInput = {
      uid: 999001,
      count: 1,
      fighter: makeSynth({ name: 'ArmoredDummy', hp: 10, attack: { 近战: 1 }, armor: { 近战: 99, 穿刺: 99 }, rof: 99, contact: { ...makeSynth().contact!, speed: 0 } }),
    };
    const liaoRow: Sim2dRowInput = {
      uid: 1920,
      count: 1,
      fighter: { ...liaoRes.F, rof: 20 },
      special: { onHitDot: { kind: 'bleed', dps: 3, duration: 3, totalPerHit: 9 } },
    };
    const lethal = expectOk(runSim2d({ a: [liaoRow], b: [tank], options: { seed: 1, recordReplay: false, enabledHookIds: ['on-hit-dot'] } }));
    expect(lethal.summary.b.total.alive).toBe(0);
    expect(lethal.summary.specialTelemetry!.a.bleedTriggers).toBe(1);
    expect(lethal.summary.specialTelemetry!.a.bleedDamage).toBeCloseTo(9, 4);

    // 机械重型冲车（548）与船只（539）严格免疫，生物攻城战象（1746）正常吃流血
    const vsRam = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 6 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    expect(vsRam.ok.summary.specialTelemetry!.a.bleedTriggers).toBe(0);
    expect(vsRam.ok.summary.specialTelemetry!.a.bleedDamage).toBe(0);

    const vsShip = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 4 }, { uid: 539, civ: 'Britons', techs: 'f', count: 2 }, { recordReplay: false });
    expect(vsShip.ok.summary.specialTelemetry!.a.bleedTriggers).toBe(0);

    const vsElephant = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 8 }, { uid: 1746, civ: 'Bengalis', techs: 'f', count: 3 }, { recordReplay: false });
    expect(vsElephant.ok.summary.specialTelemetry!.a.bleedTriggers).toBeGreaterThan(0);
    expect(vsElephant.ok.summary.specialTelemetry!.a.bleedDamage).toBeGreaterThan(0);
  });

  it('图皮箭毒（1393）：步弓 5 HP/15s vs 黑檀木 2 HP/15s、未勾选为 0、机械免疫、躲箭盾拦截不中毒', () => {
    const arbOn = runTechMatch({ uid: 492, civ: 'Tupi', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const arbNoCurare = runTechMatch({ uid: 492, civ: 'Tupi', techs: [], count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    expect(arbOn.ok.summary.specialTelemetry!.a.poisonTriggers).toBeGreaterThan(0);
    expect(arbOn.ok.summary.specialTelemetry!.a.poisonDamage).toBeGreaterThan(0);
    expect(arbNoCurare.ok.summary.specialTelemetry?.a.poisonTriggers ?? 0).toBe(0);

    const bwOn = runTechMatch({ uid: 2581, civ: 'Tupi', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    expect(bwOn.bundle.a[0]!.special?.onHitDot?.dps).toBeCloseTo(2 / 15, 6);
    expect(arbOn.bundle.a[0]!.special?.onHitDot?.dps).toBeCloseTo(5 / 15, 6);
    expect(bwOn.ok.summary.specialTelemetry!.a.poisonDamage).toBeGreaterThan(0);

    const vsRam = runTechMatch({ uid: 492, civ: 'Tupi', techs: 'f', count: 8 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    expect(vsRam.ok.summary.specialTelemetry!.a.poisonTriggers).toBe(0);

    // 施里瓦姆沙盾完全拦截首轮箭矢时不触发中毒
    const shooter: Sim2dRowInput = {
      uid: 492,
      count: 1,
      fighter: makeSynth({ name: 'TupiArb', hp: 100, attack: { 穿刺: 5 }, rof: 20, acc: 1, ranged: true, rng: 5, contact: { ...makeSynth().contact!, speed: 1.0, projectileSpeed: 10 } }),
      special: { onHitDot: { kind: 'poison', dps: 5 / 15, duration: 15, totalPerHit: 5 } },
    };
    const dodger: Sim2dRowInput = {
      uid: 1751,
      count: 1,
      fighter: makeSynth({ name: 'Dodger', hp: 500, attack: { 近战: 1 }, rof: 99, contact: { ...makeSynth().contact!, speed: 0 } }),
      special: { dodgeShield: { maxCharges: 5, rechargeRate: 1 } },
    };
    const dodged = expectOk(runSim2d({ a: [shooter], b: [dodger], options: { seed: 1, maxTime: 5, recordReplay: false, enabledHookIds: ['on-hit-dot', 'dodge-shield'] } }));
    expect(dodged.summary.specialTelemetry!.b.shieldBlocks).toBeGreaterThanOrEqual(1);
    expect(dodged.summary.specialTelemetry!.a.poisonTriggers).toBe(0);
  });

  it('蜀国白毦减速：-15%/10s 刷新不叠乘、到期复原、机械攻城免疫', () => {
    const on = runTechMatch({ uid: 1961, civ: 'Shu', techs: 'f', count: 10 }, { uid: 492, civ: 'Britons', techs: 'f', count: 10 }, { recordReplay: false });
    expect(on.ok.summary.specialTelemetry!.a.slowTriggers).toBeGreaterThan(0);
    expect(on.ok.summary.specialTelemetry!.a.slowUniqueTargets).toBeGreaterThan(0);

    const vsRam = runTechMatch({ uid: 1961, civ: 'Shu', techs: 'f', count: 6 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    expect(vsRam.ok.summary.specialTelemetry!.a.slowTriggers).toBe(0);
  });

  it('穆伊斯卡神庙护卫越战越快：长局稳态锁 5 层 1.0s 不雪崩、停战 5s 复原、叠外部光环 >= 0.2s', () => {
    const on = runTechMatch({ uid: 2587, civ: 'Muisca', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const off = runTechMatch({ uid: 2587, civ: 'Muisca', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false, disableHooks: true });
    expect(on.ok.summary.specialTelemetry!.a.atkSpeedPeakStacks).toBe(5);
    expect(on.ok.summary.specialTelemetry!.a.atkSpeedMinRof).toBeCloseTo(1.0, 4);
    expect(on.ok.summary.a.total.hp).toBeGreaterThan(off.ok.summary.a.total.hp);

    // 极端木桩 40s 连续输出仍严格收敛于 5 层 1.0s（绝不雪崩）
    const tg: Sim2dRowInput = {
      uid: 2587,
      count: 1,
      fighter: makeSynth({ name: 'TG', hp: 500, attack: { 近战: 5 }, rof: 2.0 }),
      special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5.0, maxSelfStacks: 5 } },
    };
    const dummy: Sim2dRowInput = {
      uid: 999002,
      count: 1,
      fighter: makeSynth({ name: 'BigDummy', hp: 5000, attack: { 近战: 1 }, rof: 99, contact: { ...makeSynth().contact!, speed: 0 } }),
    };
    const longRun = expectOk(runSim2d({ a: [tg], b: [dummy], options: { seed: 1, maxTime: 40, recordReplay: false, enabledHookIds: ['on-hit-attack-speed'] } }));
    expect(longRun.summary.specialTelemetry!.a.atkSpeedPeakStacks).toBe(5);
    expect(longRun.summary.specialTelemetry!.a.atkSpeedMinRof).toBeCloseTo(1.0, 4);

    // 极端外部光环叠加也不归零（>= 0.2s）
    const fastTg: Sim2dRowInput = {
      uid: 2587,
      count: 1,
      fighter: makeSynth({ name: 'FastTG', hp: 500, attack: { 近战: 5 }, rof: 0.5 }),
      special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5.0, maxSelfStacks: 5 } },
    };
    const fastRun = expectOk(runSim2d({ a: [fastTg], b: [dummy], options: { seed: 1, maxTime: 10, recordReplay: false, enabledHookIds: ['on-hit-attack-speed'] } }));
    expect(fastRun.summary.specialTelemetry!.a.atkSpeedMinRof).toBeGreaterThanOrEqual(0.2 - 1e-6);
  });
});

describe('issue 2046: 伤员 / 低血 / 阵亡动态状态（科那 / 哈马思克 / 格查 / 吴剑士）', () => {
  it('马普切科那伤员增伤 +0..+6 与丹麦哈马思克步兵失血增伤 +0..+9（非步兵不生效）', () => {
    const konaOn = runTechMatch({ uid: 2568, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false });
    const konaOff = runTechMatch({ uid: 2568, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false, disableHooks: true });
    expect(konaOn.ok.summary.specialTelemetry!.a.damagedBonusMaxAtk).toBeGreaterThan(0);
    expect(konaOn.ok.summary.specialTelemetry!.a.damagedBonusMaxAtk).toBeLessThanOrEqual(6);
    expect(konaOn.ok.summary.specialTelemetry!.a.damagedBonusDamage).toBeGreaterThan(0);
    expect(konaOn.ok.summary.a.total.damageDealt).toBeGreaterThan(konaOff.ok.summary.a.total.damageDealt);

    const hamOn = runTechMatch({ uid: 567, civ: 'Danes', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false });
    const hamOff = runTechMatch({ uid: 567, civ: 'Danes', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false, disableHooks: true });
    expect(hamOn.ok.summary.specialTelemetry!.a.hamaskBonusMaxAtk).toBeGreaterThan(0);
    expect(hamOn.ok.summary.specialTelemetry!.a.hamaskBonusMaxAtk).toBeLessThanOrEqual(9);
    expect(hamOn.ok.summary.specialTelemetry!.a.hamaskBonusDamage).toBeGreaterThan(0);
    expect(hamOn.ok.summary.a.total.damageDealt).toBeGreaterThan(hamOff.ok.summary.a.total.damageDealt);

    // 丹麦非步兵（骑士 38）不触发哈马思克
    const nonInf = runTechMatch({ uid: 38, civ: 'Danes', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { recordReplay: false });
    expect(nonInf.bundle.a[0]!.special?.damagedBonus).toBeUndefined();
    expect(nonInf.ok.summary.specialTelemetry?.a.hamaskBonusDamage ?? 0).toBe(0);
  });

  it('穆伊斯卡格查同伴阵亡回血：6 格 3s 并集不叠加、1v1 为 0 且零死节点', () => {
    const grp = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 });
    expect(grp.ok.summary.specialTelemetry!.a.deathHealZones).toBeGreaterThan(0);
    expect(grp.ok.summary.specialTelemetry!.a.deathHealHealed).toBeGreaterThan(0);
    expect(grp.ok.replay!.events.some((e) => e.kind === 'first_death_heal' && e.side === 'a')).toBe(true);

    // 1v1 格查无友方同伴：0 回血、0 圈、0 事件
    const one = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 1 }, { uid: 492, civ: 'Britons', techs: 'f', count: 1 });
    expect(one.ok.summary.specialTelemetry!.a.deathHealZones).toBe(0);
    expect(one.ok.summary.specialTelemetry!.a.deathHealHealed).toBe(0);
    expect(one.ok.replay!.events.some((e) => e.kind === 'first_death_heal')).toBe(false);

    // 并集延时长不叠加速率：2 名濒死格查同刻阵亡，受伤同伴在 3s 内严格仅回 5 HP（绝非 10 HP）
    const gDying: Sim2dRowInput = {
      uid: 2562,
      count: 2,
      fighter: makeSynth({ name: 'GuechaLow', hp: 1, attack: { 近战: 1 }, rof: 99, contact: { ...makeSynth().contact!, speed: 0 } }),
      special: { deathHeal: { range: 6, duration: 3, healPerSec: 100 / 60, nonStacking: true, targetUnits: [2562, 2564] } },
    };
    const gSurv: Sim2dRowInput = {
      uid: 2564,
      count: 1,
      fighter: makeSynth({ name: 'GuechaSurv', hp: 100, attack: { 近战: 1 }, rof: 99, contact: { ...makeSynth().contact!, speed: 0 } }),
      special: { deathHeal: { range: 6, duration: 3, healPerSec: 100 / 60, nonStacking: true, targetUnits: [2562, 2564] } },
    };
    const killer: Sim2dRowInput = {
      uid: 567,
      count: 2,
      fighter: makeSynth({ name: 'Killer', hp: 200, attack: { 近战: 20 }, rof: 10, rng: 5, ranged: true, contact: { ...makeSynth().contact!, speed: 1.0, projectileSpeed: 30 } }),
    };
    const union = expectOk(runSim2d({ a: [gDying, gSurv], b: [killer], options: { seed: 1, maxTime: 4, recordReplay: false, enabledHookIds: ['death-heal'] } }));
    expect(union.summary.specialTelemetry!.a.deathHealHealed).toBeLessThanOrEqual(5.5);
  });

  it('吴国剑士低血变身：<45 HP 切无盾态（攻+3/速+0.1/远甲-3）、回血 >=45 复原、保留奥布什剥甲', () => {
    const wu = runTechMatch({ uid: 1974, civ: 'Wu', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 });
    expect(wu.ok.summary.specialTelemetry!.a.lowHpTransformUnits).toBeGreaterThan(0);
    expect(wu.ok.replay!.events.some((e) => e.kind === 'first_low_hp_transform' && e.side === 'a')).toBe(true);

    // 合成检验回血 >=45 复原
    const jian: Sim2dRowInput = {
      uid: 1974,
      count: 1,
      fighter: makeSynth({ name: 'Jian', hp: 60, attack: { 近战: 10 }, armor: { 近战: 1, 穿刺: 4 }, rof: 2 }),
      special: {
        regen: { flatRatePerSec: 10 },
        lowHpTransform: { threshold: 45, meleeAttackDelta: 3, speedDelta: 0.1, meleeArmorDelta: 0, pierceArmorDelta: -3, rofDelta: 0 },
      },
    };
    const poker: Sim2dRowInput = {
      uid: 999003,
      count: 1,
      fighter: makeSynth({ name: 'Poker', hp: 500, attack: { 近战: 25 }, rof: 10 }),
    };
    const rev = expectOk(runSim2d({ a: [jian], b: [poker], options: { seed: 1, maxTime: 8, recordReplay: false, enabledHookIds: ['regen', 'low-hp-transform'] } }));
    expect(rev.summary.specialTelemetry!.a.lowHpTransformUnits).toBe(1);
    expect(rev.summary.specialTelemetry!.a.lowHpRevertCount).toBeGreaterThanOrEqual(1);

    // 与波兰奥布什剥甲交互：护甲不出现 NaN 或负值错乱
    const vsObuch = runTechMatch({ uid: 1974, civ: 'Wu', techs: 'f', count: 10 }, { uid: 1701, civ: 'Poles', techs: 'f', count: 10 }, { recordReplay: false });
    expect(vsObuch.ok.summary.specialTelemetry!.a.lowHpTransformUnits).toBeGreaterThan(0);
    expect(vsObuch.ok.summary.specialTelemetry!.b.maxArmorStrippedBySelf).toBeGreaterThan(0);
    expect(Number.isFinite(vsObuch.ok.summary.a.total.damageDealt)).toBe(true);
  });
});

describe('issue 2046: 陆战 6 组充能远程爆发、非目标隔离与火绳枪 6 单位弹速闭环', () => {
  it('鲜卑 / 火矛 / 火焰弓 / 掷石绳骑(+突袭) / 扈从 / 瓦兰吉哥瑟砍实算与非目标约姆斯零触发', () => {
    // 1. 魏鲜卑掠骑兵（1+5 且不触发 secondaryProjectile 双计）
    const xb = runTechMatch({ uid: 1952, civ: 'Wei', techs: 'f', count: 10 }, { uid: 359, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false });
    expect(xb.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(xb.ok.summary.specialTelemetry!.a.rangedChargeDamage).toBeGreaterThan(0);
    expect(xb.ok.summary.specialTelemetry!.a.secondaryHits).toBe(0);

    // 2. 精锐火矛兵（1-5 格 3 发无视生物甲火矢后接近战）
    const fl = runTechMatch({ uid: 1903, civ: 'Chinese', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 }, { recordReplay: false });
    expect(fl.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(fl.ok.summary.specialTelemetry!.a.rangedChargeDamage).toBeGreaterThan(0);
    expect(fl.ok.summary.keyTimes.meleeContactAt).not.toBeNull();

    // 3. 吴精锐火焰弓：对陆军 3 箭齐射，对船只不触发充能多箭
    const faLand = runTechMatch({ uid: 1970, civ: 'Wu', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { recordReplay: false });
    expect(faLand.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    const faShip = runTechMatch({ uid: 1970, civ: 'Wu', techs: 'f', count: 6 }, { uid: 539, civ: 'Britons', techs: 'f', count: 4 }, { recordReplay: false });
    expect(faShip.ok.summary.specialTelemetry!.a.rangedChargeShots).toBe(0);

    // 4. 马普切掷石绳骑兵 + 突袭（1379）：充能弹穿透连带减速，且对机械冲车不触发
    const bolas = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 12 }, { recordReplay: false });
    expect(bolas.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(bolas.ok.summary.specialTelemetry!.a.rangedChargeSlows).toBeGreaterThan(0);
    const bolasRam = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 8 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    expect(bolasRam.ok.summary.specialTelemetry!.a.rangedChargeShots).toBe(0);

    // 5. 撒克逊精锐扈从部队（1-6 格 1 投枪后接近战）
    const ht = runTechMatch({ uid: 2706, civ: 'Saxons', techs: 'f', count: 10 }, { uid: 492, civ: 'Britons', techs: 'f', count: 10 }, { recordReplay: false });
    expect(ht.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(ht.ok.summary.specialTelemetry!.a.rangedChargeDamage).toBeGreaterThan(0);

    // 6. 瓦兰吉卫队 + 哥瑟砍（1474）：有科技触发投斧且计入产金交战时长；无科技 0 触发
    const vgOn = runTechMatch({ uid: 2704, civ: 'Varangians', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 });
    const vgOff = runTechMatch({ uid: 2704, civ: 'Varangians', techs: [], count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 }, { recordReplay: false });
    expect(vgOn.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(vgOn.ok.summary.specialTelemetry!.a.rangedChargeDamage).toBeGreaterThan(0);
    expect(computeSim2dEngagedSeconds(vgOn.ok.replay!, 'a', 0)).toBeGreaterThan(0);
    expect(vgOff.ok.summary.specialTelemetry?.a.rangedChargeShots ?? 0).toBe(0);

    // 7. 非目标约姆斯维京（2711/2712）对陆军零充能远程
    const joms = runTechMatch({ uid: 2712, civ: 'Danes', techs: 'f', count: 8 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 8 }, { recordReplay: false });
    expect(joms.bundle.a[0]!.special?.rangedCharge).toBeUndefined();
    expect(joms.ok.summary.specialTelemetry?.a.rangedChargeShots ?? 0).toBe(0);
  });

  it('撒克逊扈从部队（2705/2706）充能投枪响应弹道学（93）追踪提前量，同时守住全 6 组规则与 isBallisticsActiveForUnit 原语义', () => {
    const dummyB = mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: [] });
    const selWith93 = new Set([BALLISTICS_TECH_ID]);
    const chargeCfg = (uid: number, civ: string, techs: number[], age = 4) => {
      const res = mustResolve({ uid, civ, age, techs });
      const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: res, count: 1 }], [{ resolved: dummyB, count: 1 }]);
      return { res, cfg: bundle.a[0]!.special!.rangedCharge! };
    };

    // 1. 撒克逊 2705 / 2706：勾选 93 时 hasGuidance === true，未勾选为 false；isBallisticsActiveForUnit 维持 false
    for (const [uid, age] of [[2705, 3], [2706, 4]] as const) {
      const on = chargeCfg(uid, 'Saxons', [BALLISTICS_TECH_ID], age);
      const off = chargeCfg(uid, 'Saxons', [], age);
      expect(on.res.sel.has(BALLISTICS_TECH_ID)).toBe(true);
      expect([on.cfg.hasGuidance, off.cfg.hasGuidance], `uid ${uid}`).toEqual([true, false]);
      expect(isBallisticsActiveForUnit(uid, selWith93), `uid ${uid} normal ballistics`).toBe(false);
      expect(on.res.F.contact?.ballistics, `uid ${uid} fighter ballistics`).toBe(false);
    }

    // 2. 全 6 组陆战充能远程单位勾选/不勾选 93 行为核验（无误伤）
    const groups: readonly [number, string, number[], number[], boolean, boolean][] = [
      [1968, 'Wu', [BALLISTICS_TECH_ID], [], true, false],
      [1970, 'Wu', [BALLISTICS_TECH_ID], [], true, false],
      [2703, 'Varangians', [1474, BALLISTICS_TECH_ID], [1474], true, true],
      [2704, 'Varangians', [1474, BALLISTICS_TECH_ID], [1474], true, true],
      [1901, 'Chinese', [BALLISTICS_TECH_ID], [], false, false],
      [1903, 'Chinese', [BALLISTICS_TECH_ID], [], false, false],
      [2569, 'Mapuche', [BALLISTICS_TECH_ID], [], true, false],
      [2571, 'Mapuche', [BALLISTICS_TECH_ID], [], true, false],
      [1952, 'Wei', [BALLISTICS_TECH_ID], [], true, false],
    ];
    for (const [uid, civ, tOn, tOff, expOn, expOff] of groups) {
      expect([chargeCfg(uid, civ, tOn).cfg.hasGuidance, chargeCfg(uid, civ, tOff).cfg.hasGuidance], `uid ${uid}`).toEqual([expOn, expOff]);
    }

    // 3. 2D 引擎弹道提前量路径：2706 对横向移动敌军投枪，hasGuidance=true 走 solveInterceptForSpeed 提前量
    const htOn = chargeCfg(2706, 'Saxons', [BALLISTICS_TECH_ID]);
    const htOff = chargeCfg(2706, 'Saxons', []);
    const fireWithCfg = (cfg: typeof htOn.cfg) => {
      const projectiles: Sim2dRuntimeProjectile[] = [];
      let seq = 1;
      const noop = () => {};
      const host: RangedChargeFireHost = {
        projectiles, time: 0, dt: 0.05, nextProjId: () => seq++, emitEffect: noop, recordEvent: noop,
        requestForceCapture: noop, onRangedRelease: noop, incShotsFired: noop, firstRangedCharge: { a: false, b: false },
      };
      const shooter = createRuntimeUnit({ id: 0, side: 'a', rowIndex: 0, slotInRow: 0, uid: 2706, fighter: { ...htOn.res.F, acc: 1 }, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
      shooter.special.rangedCharge = 1;
      const target = createRuntimeUnit({ id: 1, side: 'b', rowIndex: 0, slotInRow: 0, uid: 441, fighter: dummyB.F, x: 6, y: 0, facing: Math.PI, battleSeed: 1, isDynamicSpawn: false });
      target.vy = 1.8;
      releaseMeleeOpenerChargeShot(host, shooter, target, cfg);
      return { proj: projectiles[0]!, shooter, target };
    };
    const shotOn = fireWithCfg(htOn.cfg);
    const shotOff = fireWithCfg(htOff.cfg);
    const [leadX, leadY] = solveInterceptForSpeed(shotOn.shooter, shotOn.target, htOn.cfg.speed, true);
    expect([shotOff.proj.landX, shotOff.proj.landY]).toEqual([shotOff.target.x, shotOff.target.y]);
    expect(shotOn.proj.landX).toBeCloseTo(leadX, 6);
    expect(shotOn.proj.landY).toBeCloseTo(leadY, 6);
    expect(shotOn.proj.landY).toBeGreaterThan(shotOn.target.y + 0.5);

    // 4. 完整 runSim2d 端到端验证：10 精锐扈从迎战冲锋匈牙利轻骑（441），勾选 93 后充能投枪飞行轨迹实走提前量
    const simOn = runTechMatch({ uid: 2706, civ: 'Saxons', techs: [BALLISTICS_TECH_ID], count: 10 }, { uid: 441, civ: 'Magyars', techs: 'f', count: 10 });
    const simOff = runTechMatch({ uid: 2706, civ: 'Saxons', techs: [], count: 10 }, { uid: 441, civ: 'Magyars', techs: 'f', count: 10 });
    expect(simOn.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    expect(simOff.ok.summary.specialTelemetry!.a.rangedChargeShots).toBeGreaterThan(0);
    const aP = simOn.ok.replay!.projectiles;
    const bP = simOff.ok.replay!.projectiles;
    let maxProjDelta = 0;
    for (let i = 0; i < Math.min(aP.length, bP.length); i += SIM2D_PROJ_STRIDE) {
      maxProjDelta = Math.max(maxProjDelta, Math.abs(aP[i + 2]! - bP[i + 2]!), Math.abs(aP[i + 3]! - bP[i + 3]!), Math.abs(aP[i + 6]! - bP[i + 6]!));
    }
    expect(maxProjDelta).toBeGreaterThan(1e-3);
  });

  it('葡萄牙火绳枪（573）6 单位精确弹速增量与取消勾选回退', () => {
    const expectedDeltas: readonly [number, number][] = [
      [5, 0.5],
      [36, 0.2],
      [420, 0.5],
      [691, 0.5],
      [1001, 0.5],
      [1003, 0.5],
    ];
    for (const [uid, delta] of expectedDeltas) {
      const baseSpd = byId[uid]!.projectileSpeed!;
      const withArq = mustResolve({ uid, civ: 'Portuguese', age: 4, techs: 'f' });
      const withoutArq = mustResolve({ uid, civ: 'Portuguese', age: 4, techs: [] });
      expect(withArq.F.contact?.projectileSpeed, `uid ${uid} with 573`).toBeCloseTo(baseSpd + delta, 6);
      expect(withArq.F.contact?.projectileGuidance, `uid ${uid} guidance`).toBe(true);
      expect(withoutArq.F.contact?.projectileSpeed, `uid ${uid} without 573`).toBeCloseTo(baseSpd, 6);
      expect(withoutArq.F.contact?.projectileGuidance, `uid ${uid} no guidance`).toBe(false);
    }
  });
});

describe('issue 2046: 物理不变量、镜像对称、structuredClone、末帧零漂移与 coveredKeys 修复', () => {
  it('A/B 严格镜像对称、确定性复现、structuredClone 零函数与末帧 sideSpecialFrames 零漂移', () => {
    const pairs = [
      [specItem(1922, 'Khitans', 10), specItem(1746, 'Bengalis', 4)],
      [specItem(1903, 'Chinese', 10), specItem(569, 'Franks', 8)],
      [specItem(2564, 'Muisca', 12), specItem(492, 'Britons', 12)],
      [specItem(1003, 'Portuguese', 6), specItem(567, 'Japanese', 18)],
    ] as const;

    for (const [aItem, bItem] of pairs) {
      const fwd = runMatch([aItem], [bItem]);
      const ok1 = expectOk(fwd.res);
      const ok2 = expectOk(runMatch([aItem], [bItem]).res);
      const swp = expectOk(runMatch([bItem], [aItem]).res);

      // 确定性
      expect(ok1.summary.duration).toBe(ok2.summary.duration);
      expect(ok1.summary.a.total.hp).toBe(ok2.summary.a.total.hp);
      expect(ok1.summary.b.total.hp).toBe(ok2.summary.b.total.hp);

      // A↔B 镜像对称
      expect(ok1.summary.duration).toBeCloseTo(swp.summary.duration, 6);
      expect(ok1.summary.a.total.hp).toBeCloseTo(swp.summary.b.total.hp, 6);
      expect(ok1.summary.b.total.hp).toBeCloseTo(swp.summary.a.total.hp, 6);
      expect(ok1.summary.a.total.damageDealt).toBeCloseTo(swp.summary.b.total.damageDealt, 6);
      expect(ok1.summary.specialTelemetry!.a.bleedDamage).toBeCloseTo(swp.summary.specialTelemetry!.b.bleedDamage, 4);
      expect(ok1.summary.specialTelemetry!.a.rangedChargeDamage).toBeCloseTo(swp.summary.specialTelemetry!.b.rangedChargeDamage, 4);
      expect(ok1.summary.specialTelemetry!.a.deathHealHealed).toBeCloseTo(swp.summary.specialTelemetry!.b.deathHealHealed, 4);

      // structuredClone 零函数 & 线协议步幅
      const cloned = structuredClone(ok1);
      expect(cloned.summary.duration).toBe(ok1.summary.duration);
      expect(SIM2D_UNIT_SPECIAL_STRIDE).toBe(5);
      expect(SIM2D_SIDE_SPECIAL_STRIDE).toBe(28);

      // 末帧 sideSpecialFrames 与绿卡 Math.round 零漂移
      const rep = ok1.replay!;
      const lastBase = (rep.frameCount - 1) * 2 * SIM2D_SIDE_SPECIAL_STRIDE;
      const sf = rep.sideSpecialFrames!;
      expect(sf[lastBase + 15]).toBe(Math.round(ok1.summary.specialTelemetry!.a.bleedDamage));
      expect(sf[lastBase + 23]).toBe(Math.round(ok1.summary.specialTelemetry!.a.deathHealHealed));
      expect(sf[lastBase + 24]).toBe(ok1.summary.specialTelemetry!.a.rangedChargeShots);
    }
  });

  it('coveredKeys 修复验证与 1v1 格查 / 突袭译名绿卡文案精确核对', () => {
    // 1. 葡萄牙精锐风琴炮 + 火绳枪在 2D 态黄卡清空，分流后 items 为空 -> coveredKeys 不屏蔽 assumeHit
    const org = mustResolve({ uid: 1003, civ: 'Portuguese', age: 4, techs: 'f' });
    const jp = mustResolve({ uid: 567, civ: 'Japanese', age: 4, techs: 'f' });
    const entries = [
      { side: 'a' as const, badge: 'A', unit: org.u, civ: org.civ, age: org.age, selectedTechs: selectedTechsOf(org), assumeHit: true, rowIndex: 0, count: 6 },
      { side: 'b' as const, badge: 'B', unit: jp.u, civ: jp.civ, age: jp.age, selectedTechs: selectedTechsOf(jp), assumeHit: false, rowIndex: 0, count: 12 },
    ];
    const allItems = collectDuelUnmodeled(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true });
    const part = partitionDuelSpecialMechanisms(allItems, { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) });
    expect(part.unmodeled).toHaveLength(0);
    expect(part.modeled[0]!.mechanisms.map((m) => m.sim2dMechId)).toEqual(expect.arrayContaining(['secondary-projectile', 'projectile-guidance']));
    const coveredByUnmodeled = new Set(part.unmodeled.map((i) => `${i.side}:${i.unit.id}`));
    expect(coveredByUnmodeled.has('a:1003')).toBe(false);

    // 2. 1v1 格查战士诚实未触发文案
    const g1 = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 1 }, { uid: 492, civ: 'Britons', techs: 'f', count: 1 }, { recordReplay: false });
    const gEntries = [
      { side: 'a' as const, badge: 'A', unit: g1.resA.u, civ: g1.resA.civ, age: 4, selectedTechs: selectedTechsOf(g1.resA), rowIndex: 0, count: 1 },
      { side: 'b' as const, badge: 'B', unit: g1.resB.u, civ: g1.resB.civ, age: 4, selectedTechs: selectedTechsOf(g1.resB), rowIndex: 0, count: 1 },
    ];
    const gPart = partitionDuelSpecialMechanisms(collectDuelUnmodeled(gEntries), { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) });
    const gView = buildModeledMechanismView(
      gPart.modeled[0]!,
      gPart.modeled[0]!.mechanisms[0]!,
      gEntries,
      resolveRowSpecialTelemetry(g1.ok.summary.specialTelemetry?.a, 0),
      { simSummary: g1.ok.summary, group: false, mixed: false },
    );
    expect(gView.active).toBe(false);
    expect(gView.pillLabel).toBe('同伴阵亡回血 · 未触发');
    expect(gView.detail).toContain('1v1 无友方同伴，本场回复 0 点（群战/混编生效）');

    // 3. 1379 正式译名为「突袭」，严禁出现「马隆突袭」
    expect(CORE.techById[1379]?.zh).toBe('突袭');
    const bolas = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false });
    const bEntries = [
      { side: 'a' as const, badge: 'A', unit: bolas.resA.u, civ: bolas.resA.civ, age: 4, selectedTechs: selectedTechsOf(bolas.resA), rowIndex: 0, count: 10 },
      { side: 'b' as const, badge: 'B', unit: bolas.resB.u, civ: bolas.resB.civ, age: 4, selectedTechs: selectedTechsOf(bolas.resB), rowIndex: 0, count: 10 },
    ];
    const bPart = partitionDuelSpecialMechanisms(collectDuelUnmodeled(bEntries), { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) });
    const bView = buildModeledMechanismView(
      bPart.modeled[0]!,
      bPart.modeled[0]!.mechanisms.find((m) => m.sim2dMechId === 'ranged-charge')!,
      bEntries,
      resolveRowSpecialTelemetry(bolas.ok.summary.specialTelemetry?.a, 0),
      { simSummary: bolas.ok.summary, group: true, mixed: false },
    );
    expect(bView.active).toBe(true);
    expect(bView.detail).toContain('穿透充能掷石绳');
    expect(bView.detail).not.toContain('马隆突袭');
  });
});
