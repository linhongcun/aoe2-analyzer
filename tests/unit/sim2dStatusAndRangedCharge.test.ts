import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BALLISTICS_TECH_ID, isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { collectDuelUnmodeled } from '../../src/domain/duelUnmodeled';
import { partitionDuelSpecialMechanisms } from '../../src/domain/duelUnmodeledPartition';
import {
  runSim2d, SIM2D_DEFAULT_SEED, SIM2D_PROJ_STRIDE, SIM2D_SIDE_SPECIAL_STRIDE,
  SIM2D_SPECIAL_MECH_ORDER, SIM2D_UNIT_SPECIAL_STRIDE, type Sim2dRowInput, type Sim2dRuntimeProjectile,
} from '../../src/domain/sim2d';
import { releaseMeleeOpenerChargeShot, solveInterceptForSpeed, type RangedChargeFireHost } from '../../src/domain/sim2d/combatRangedCharge';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { createSpecialMechTelemetry } from '../../src/domain/sim2d/specialMechs';
import { createOnHitDotHook, createOnHitSlowHook } from '../../src/domain/sim2d/specialMechs/onHitEffects';
import { createRangedChargeHook } from '../../src/domain/sim2d/specialMechs/rangedCharge';
import type { Sim2dHookContext, Sim2dInput } from '../../src/domain/sim2d';
import { buildModeledMechanismView, resolveRowSpecialTelemetry } from '../../src/features/duel/logic/duelModeledCopy';
import { selectedTechsOf } from '../../src/features/duel/logic/duelSide';
import { computeSim2dEngagedSeconds } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { byId, mustOk, mustRes, synthFighter } from './helpers/sim2dFixtures';
import { runMatch, specItem } from './sim2dFixtures';

type SpecArg = { uid: number; civ: string; techs: 'f' | 'c' | number[]; count: number; age?: number };
function runTechMatch(aSpec: SpecArg, bSpec: SpecArg, opts?: { recordReplay?: boolean; disableHooks?: boolean }) {
  const [resA, resB] = [mustRes({ uid: aSpec.uid, civ: aSpec.civ, age: aSpec.age ?? 4, techs: aSpec.techs }), mustRes({ uid: bSpec.uid, civ: bSpec.civ, age: bSpec.age ?? 4, techs: bSpec.techs })];
  const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: resA, count: aSpec.count }], [{ resolved: resB, count: bSpec.count }]);
  const ok = mustOk(runSim2d({
    a: bundle.a, b: bundle.b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: opts?.recordReplay ?? true, enabledHookIds: opts?.disableHooks ? [] : [...bundle.activeMechs] },
  }));
  return { resA, resB, bundle, ok };
}

describe('命中状态特效（流血 / 箭毒 / 减速 / 叠攻速）', () => {
  it('契丹辽刀流血：无视甲、独立叠加、可致死；机械攻城/船免疫，生物攻城战象受影响', () => {
    const on = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 });
    const off = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { disableHooks: true });
    const liaoRes = mustRes({ uid: 1920, civ: 'Khitans', age: 3, techs: [] });
    const lethal = mustOk(runSim2d({
      a: [{ uid: 1920, count: 1, fighter: { ...liaoRes.F, rof: 20 }, special: { onHitDot: { kind: 'bleed', dps: 3, duration: 3, totalPerHit: 9 } } }],
      b: [{ uid: 999001, count: 1, fighter: synthFighter({ name: 'ArmoredDummy', hp: 10, attack: { 近战: 1 }, armor: { 近战: 99, 穿刺: 99 }, rof: 99, contact: { ...synthFighter().contact!, speed: 0 } }) }],
      options: { seed: 1, recordReplay: false, enabledHookIds: ['on-hit-dot'] },
    }));
    const vsRam = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 6 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    const vsShip = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 4 }, { uid: 539, civ: 'Britons', techs: 'f', count: 2 }, { recordReplay: false });
    const vsEle = runTechMatch({ uid: 1922, civ: 'Khitans', techs: 'f', count: 8 }, { uid: 1746, civ: 'Bengalis', techs: 'f', count: 3 }, { recordReplay: false });
    expect([
      on.ok.summary.specialTelemetry!.a.bleedTriggers > 0, on.ok.summary.specialTelemetry!.a.bleedDamage > 0,
      on.ok.summary.a.total.hp > off.ok.summary.a.total.hp,
      lethal.summary.b.total.alive, lethal.summary.specialTelemetry!.a.bleedTriggers,
      vsRam.ok.summary.specialTelemetry!.a.bleedTriggers, vsRam.ok.summary.specialTelemetry!.a.bleedDamage,
      vsShip.ok.summary.specialTelemetry!.a.bleedTriggers,
      vsEle.ok.summary.specialTelemetry!.a.bleedTriggers > 0, vsEle.ok.summary.specialTelemetry!.a.bleedDamage > 0,
    ]).toEqual([true, true, true, 0, 1, 0, 0, 0, true, true]);
    expect(lethal.summary.specialTelemetry!.a.bleedDamage).toBeCloseTo(9, 4);
  });

  it('图皮箭毒（1393）、蜀国白毦减速与穆伊斯卡神庙护卫叠攻速', () => {
    const arbOn = runTechMatch({ uid: 492, civ: 'Tupi', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const arbNoCurare = runTechMatch({ uid: 492, civ: 'Tupi', techs: [], count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const bwOn = runTechMatch({ uid: 2581, civ: 'Tupi', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const vsRamPoison = runTechMatch({ uid: 492, civ: 'Tupi', techs: 'f', count: 8 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    const dodged = mustOk(runSim2d({
      a: [{ uid: 492, count: 1, fighter: synthFighter({ name: 'TupiArb', hp: 100, attack: { 穿刺: 5 }, rof: 20, acc: 1, ranged: true, rng: 5, contact: { ...synthFighter().contact!, projectileSpeed: 10 } }), special: { onHitDot: { kind: 'poison', dps: 5 / 15, duration: 15, totalPerHit: 5 } } }],
      b: [{ uid: 1751, count: 1, fighter: synthFighter({ name: 'Dodger', hp: 500, attack: { 近战: 1 }, rof: 99, contact: { ...synthFighter().contact!, speed: 0 } }), special: { dodgeShield: { maxCharges: 5, rechargeRate: 1 } } }],
      options: { seed: 1, maxTime: 5, recordReplay: false, enabledHookIds: ['on-hit-dot', 'dodge-shield'] },
    }));
    const slowOn = runTechMatch({ uid: 1961, civ: 'Shu', techs: 'f', count: 10 }, { uid: 492, civ: 'Britons', techs: 'f', count: 10 }, { recordReplay: false });
    const slowRam = runTechMatch({ uid: 1961, civ: 'Shu', techs: 'f', count: 6 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    const tgOn = runTechMatch({ uid: 2587, civ: 'Muisca', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false });
    const tgOff = runTechMatch({ uid: 2587, civ: 'Muisca', techs: 'f', count: 12 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 }, { recordReplay: false, disableHooks: true });
    const dummy: Sim2dRowInput = { uid: 999002, count: 1, fighter: synthFighter({ name: 'BigDummy', hp: 5000, attack: { 近战: 1 }, rof: 99, contact: { ...synthFighter().contact!, speed: 0 } }) };
    const longRun = mustOk(runSim2d({ a: [{ uid: 2587, count: 1, fighter: synthFighter({ name: 'TG', hp: 500, attack: { 近战: 5 }, rof: 2.0 }), special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5.0, maxSelfStacks: 5 } } }], b: [dummy], options: { seed: 1, maxTime: 40, recordReplay: false, enabledHookIds: ['on-hit-attack-speed'] } }));
    const fastRun = mustOk(runSim2d({ a: [{ uid: 2587, count: 1, fighter: synthFighter({ name: 'FastTG', hp: 500, attack: { 近战: 5 }, rof: 0.5 }), special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5.0, maxSelfStacks: 5 } } }], b: [dummy], options: { seed: 1, maxTime: 10, recordReplay: false, enabledHookIds: ['on-hit-attack-speed'] } }));
    expect([
      arbOn.ok.summary.specialTelemetry!.a.poisonTriggers > 0, arbOn.ok.summary.specialTelemetry!.a.poisonDamage > 0,
      arbNoCurare.ok.summary.specialTelemetry?.a.poisonTriggers ?? 0, bwOn.ok.summary.specialTelemetry!.a.poisonDamage > 0,
      vsRamPoison.ok.summary.specialTelemetry!.a.poisonTriggers, dodged.summary.specialTelemetry!.b.shieldBlocks >= 1, dodged.summary.specialTelemetry!.a.poisonTriggers,
      slowOn.ok.summary.specialTelemetry!.a.slowTriggers > 0, slowOn.ok.summary.specialTelemetry!.a.slowUniqueTargets > 0, slowRam.ok.summary.specialTelemetry!.a.slowTriggers,
      tgOn.ok.summary.specialTelemetry!.a.atkSpeedPeakStacks, tgOn.ok.summary.a.total.hp > tgOff.ok.summary.a.total.hp,
      longRun.summary.specialTelemetry!.a.atkSpeedPeakStacks, fastRun.summary.specialTelemetry!.a.atkSpeedMinRof >= 0.2 - 1e-6,
    ]).toEqual([true, true, 0, true, 0, true, 0, true, true, 0, 5, true, 5, true]);
    expect(bwOn.bundle.a[0]!.special?.onHitDot?.dps).toBeCloseTo(2 / 15, 6);
    expect(arbOn.bundle.a[0]!.special?.onHitDot?.dps).toBeCloseTo(5 / 15, 6);
    expect(tgOn.ok.summary.specialTelemetry!.a.atkSpeedMinRof).toBeCloseTo(1.0, 4);
    expect(longRun.summary.specialTelemetry!.a.atkSpeedMinRof).toBeCloseTo(1.0, 4);
  });
});

describe('伤员 / 低血 / 阵亡动态状态（科那 / 哈马思克 / 格查 / 吴剑士）', () => {
  it('马普切科那与丹麦哈马思克伤员增伤（非步兵不生效）', () => {
    const konaOn = runTechMatch({ uid: 2568, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false });
    const konaOff = runTechMatch({ uid: 2568, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false, disableHooks: true });
    const hamOn = runTechMatch({ uid: 567, civ: 'Danes', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false });
    const hamOff = runTechMatch({ uid: 567, civ: 'Danes', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false, disableHooks: true });
    const nonInf = runTechMatch({ uid: 38, civ: 'Danes', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { recordReplay: false });
    expect([
      konaOn.ok.summary.specialTelemetry!.a.damagedBonusMaxAtk > 0 && konaOn.ok.summary.specialTelemetry!.a.damagedBonusMaxAtk <= 6,
      konaOn.ok.summary.specialTelemetry!.a.damagedBonusDamage > 0, konaOn.ok.summary.a.total.damageDealt > konaOff.ok.summary.a.total.damageDealt,
      hamOn.ok.summary.specialTelemetry!.a.hamaskBonusMaxAtk > 0 && hamOn.ok.summary.specialTelemetry!.a.hamaskBonusMaxAtk <= 9,
      hamOn.ok.summary.specialTelemetry!.a.hamaskBonusDamage > 0, hamOn.ok.summary.a.total.damageDealt > hamOff.ok.summary.a.total.damageDealt,
      nonInf.bundle.a[0]!.special?.damagedBonus, nonInf.ok.summary.specialTelemetry?.a.hamaskBonusDamage ?? 0,
    ]).toEqual([true, true, true, true, true, true, undefined, 0]);
  });

  it('穆伊斯卡格查同伴阵亡回血与吴国剑士低血变身/复原/奥布什剥甲交互', () => {
    const grp = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 12 });
    const one = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 1 }, { uid: 492, civ: 'Britons', techs: 'f', count: 1 });
    const dhSpec = { deathHeal: { range: 6, duration: 3, healPerSec: 100 / 60, nonStacking: true, targetUnits: [2562, 2564] } };
    const union = mustOk(runSim2d({
      a: [
        { uid: 2562, count: 2, fighter: synthFighter({ name: 'GuechaLow', hp: 1, attack: { 近战: 1 }, rof: 99, contact: { ...synthFighter().contact!, speed: 0 } }), special: dhSpec },
        { uid: 2564, count: 1, fighter: synthFighter({ name: 'GuechaSurv', hp: 100, attack: { 近战: 1 }, rof: 99, contact: { ...synthFighter().contact!, speed: 0 } }), special: dhSpec },
      ],
      b: [{ uid: 567, count: 2, fighter: synthFighter({ name: 'Killer', hp: 200, attack: { 近战: 20 }, rof: 10, rng: 5, ranged: true, contact: { ...synthFighter().contact!, projectileSpeed: 30 } }) }],
      options: { seed: 1, maxTime: 4, recordReplay: false, enabledHookIds: ['death-heal'] },
    }));
    const wu = runTechMatch({ uid: 1974, civ: 'Wu', techs: 'f', count: 15 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 15 });
    const rev = mustOk(runSim2d({
      a: [{ uid: 1974, count: 1, fighter: synthFighter({ name: 'Jian', hp: 60, attack: { 近战: 10 }, armor: { 近战: 1, 穿刺: 4 }, rof: 2 }), special: { regen: { flatRatePerSec: 10 }, lowHpTransform: { threshold: 45, meleeAttackDelta: 3, speedDelta: 0.1, meleeArmorDelta: 0, pierceArmorDelta: -3, rofDelta: 0 } } }],
      b: [{ uid: 999003, count: 1, fighter: synthFighter({ name: 'Poker', hp: 500, attack: { 近战: 25 }, rof: 10 }) }],
      options: { seed: 1, maxTime: 8, recordReplay: false, enabledHookIds: ['regen', 'low-hp-transform'] },
    }));
    const vsObuch = runTechMatch({ uid: 1974, civ: 'Wu', techs: 'f', count: 10 }, { uid: 1701, civ: 'Poles', techs: 'f', count: 10 }, { recordReplay: false });
    expect([
      grp.ok.summary.specialTelemetry!.a.deathHealZones > 0, grp.ok.summary.specialTelemetry!.a.deathHealHealed > 0,
      grp.ok.replay!.events.some((e) => e.kind === 'first_death_heal' && e.side === 'a'),
      one.ok.summary.specialTelemetry!.a.deathHealZones, one.ok.summary.specialTelemetry!.a.deathHealHealed,
      one.ok.replay!.events.some((e) => e.kind === 'first_death_heal'), union.summary.specialTelemetry!.a.deathHealHealed <= 5.5,
      wu.ok.summary.specialTelemetry!.a.lowHpTransformUnits > 0, wu.ok.replay!.events.some((e) => e.kind === 'first_low_hp_transform' && e.side === 'a'),
      rev.summary.specialTelemetry!.a.lowHpTransformUnits, rev.summary.specialTelemetry!.a.lowHpRevertCount >= 1,
      vsObuch.ok.summary.specialTelemetry!.a.lowHpTransformUnits > 0, vsObuch.ok.summary.specialTelemetry!.b.maxArmorStrippedBySelf > 0,
      Number.isFinite(vsObuch.ok.summary.a.total.damageDealt),
    ]).toEqual([true, true, true, 0, 0, false, true, true, true, 1, true, true, true, true]);
  });
});

describe('陆战 6 组充能远程爆发、弹道学提前量、火绳枪弹速、镜像对称与 coveredKeys', () => {
  it('鲜卑/火矛/火焰弓/掷石绳骑/扈从/瓦兰吉哥瑟砍实算与约姆斯零触发', () => {
    const xb = runTechMatch({ uid: 1952, civ: 'Wei', techs: 'f', count: 10 }, { uid: 359, civ: 'Japanese', techs: 'f', count: 15 }, { recordReplay: false });
    const fl = runTechMatch({ uid: 1903, civ: 'Chinese', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 }, { recordReplay: false });
    const faLand = runTechMatch({ uid: 1970, civ: 'Wu', techs: 'f', count: 10 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 10 }, { recordReplay: false });
    const faShip = runTechMatch({ uid: 1970, civ: 'Wu', techs: 'f', count: 6 }, { uid: 539, civ: 'Britons', techs: 'f', count: 4 }, { recordReplay: false });
    const bolas = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 12 }, { uid: 569, civ: 'Franks', techs: 'f', count: 12 }, { recordReplay: false });
    const bolasRam = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 8 }, { uid: 548, civ: 'Celts', techs: 'f', count: 2 }, { recordReplay: false });
    const ht = runTechMatch({ uid: 2706, civ: 'Saxons', techs: 'f', count: 10 }, { uid: 492, civ: 'Britons', techs: 'f', count: 10 }, { recordReplay: false });
    const vgOn = runTechMatch({ uid: 2704, civ: 'Varangians', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 });
    const vgOff = runTechMatch({ uid: 2704, civ: 'Varangians', techs: [], count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 8 }, { recordReplay: false });
    const joms = runTechMatch({ uid: 2712, civ: 'Danes', techs: 'f', count: 8 }, { uid: 567, civ: 'Japanese', techs: 'f', count: 8 }, { recordReplay: false });
    expect([
      xb.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, xb.ok.summary.specialTelemetry!.a.rangedChargeDamage > 0, xb.ok.summary.specialTelemetry!.a.secondaryHits,
      fl.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, fl.ok.summary.specialTelemetry!.a.rangedChargeDamage > 0, fl.ok.summary.keyTimes.meleeContactAt !== null,
      faLand.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, faShip.ok.summary.specialTelemetry!.a.rangedChargeShots,
      bolas.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, bolas.ok.summary.specialTelemetry!.a.rangedChargeSlows > 0, bolasRam.ok.summary.specialTelemetry!.a.rangedChargeShots,
      ht.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, ht.ok.summary.specialTelemetry!.a.rangedChargeDamage > 0,
      vgOn.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, vgOn.ok.summary.specialTelemetry!.a.rangedChargeDamage > 0,
      computeSim2dEngagedSeconds(vgOn.ok.replay!, 'a', 0) > 0, vgOff.ok.summary.specialTelemetry?.a.rangedChargeShots ?? 0,
      joms.bundle.a[0]!.special?.rangedCharge, joms.ok.summary.specialTelemetry?.a.rangedChargeShots ?? 0,
    ]).toEqual([true, true, 0, true, true, true, true, 0, true, true, 0, true, true, true, true, true, 0, undefined, 0]);
  });

  it('撒克逊扈从弹道学提前量、全 6 组规则与 runSim2d 轨迹实测', () => {
    const dummyB = mustRes({ uid: 492, civ: 'Britons', age: 4, techs: [] });
    const selWith93 = new Set([BALLISTICS_TECH_ID]);
    const chargeCfg = (uid: number, civ: string, techs: number[], age = 4) => {
      const res = mustRes({ uid, civ, age, techs });
      return { res, cfg: buildSim2dSpecialBundle(ctx, [{ resolved: res, count: 1 }], [{ resolved: dummyB, count: 1 }]).a[0]!.special!.rangedCharge! };
    };
    for (const [uid, age] of [[2705, 3], [2706, 4]] as const) {
      const [on, off] = [chargeCfg(uid, 'Saxons', [BALLISTICS_TECH_ID], age), chargeCfg(uid, 'Saxons', [], age)];
      expect([on.res.sel.has(BALLISTICS_TECH_ID), on.cfg.hasGuidance, off.cfg.hasGuidance, isBallisticsActiveForUnit(uid, selWith93), on.res.F.contact?.ballistics], `uid ${uid}`).toEqual([true, true, false, false, false]);
    }
    for (const [uid, civ, tOn, tOff, expOn, expOff] of [
      [1968, 'Wu', [BALLISTICS_TECH_ID], [], true, false], [1970, 'Wu', [BALLISTICS_TECH_ID], [], true, false],
      [2703, 'Varangians', [1474, BALLISTICS_TECH_ID], [1474], true, true], [2704, 'Varangians', [1474, BALLISTICS_TECH_ID], [1474], true, true],
      [1901, 'Chinese', [BALLISTICS_TECH_ID], [], false, false], [1903, 'Chinese', [BALLISTICS_TECH_ID], [], false, false],
      [2569, 'Mapuche', [BALLISTICS_TECH_ID], [], true, false], [2571, 'Mapuche', [BALLISTICS_TECH_ID], [], true, false],
      [1952, 'Wei', [BALLISTICS_TECH_ID], [], true, false],
    ] as readonly [number, string, number[], number[], boolean, boolean][]) {
      expect([chargeCfg(uid, civ, tOn).cfg.hasGuidance, chargeCfg(uid, civ, tOff).cfg.hasGuidance], `uid ${uid}`).toEqual([expOn, expOff]);
    }

    const [htOn, htOff] = [chargeCfg(2706, 'Saxons', [BALLISTICS_TECH_ID]), chargeCfg(2706, 'Saxons', [])];
    const fireWithCfg = (cfg: typeof htOn.cfg) => {
      const projectiles: Sim2dRuntimeProjectile[] = [];
      let seq = 1;
      const noop = () => {};
      const host: RangedChargeFireHost = { projectiles, time: 0, dt: 0.05, nextProjId: () => seq++, emitEffect: noop, recordEvent: noop, requestForceCapture: noop, onRangedRelease: noop, incShotsFired: noop, firstRangedCharge: { a: false, b: false } };
      const shooter = createRuntimeUnit({ id: 0, side: 'a', rowIndex: 0, slotInRow: 0, uid: 2706, fighter: { ...htOn.res.F, acc: 1 }, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
      shooter.special.rangedCharge = 1;
      const target = createRuntimeUnit({ id: 1, side: 'b', rowIndex: 0, slotInRow: 0, uid: 441, fighter: dummyB.F, x: 6, y: 0, facing: Math.PI, battleSeed: 1, isDynamicSpawn: false });
      target.vy = 1.8;
      releaseMeleeOpenerChargeShot(host, shooter, target, cfg);
      return { proj: projectiles[0]!, shooter, target };
    };
    const [shotOn, shotOff] = [fireWithCfg(htOn.cfg), fireWithCfg(htOff.cfg)];
    const [leadX, leadY] = solveInterceptForSpeed(shotOn.shooter, shotOn.target, htOn.cfg.speed, true);
    expect([shotOff.proj.landX, shotOff.proj.landY, shotOn.proj.landY > shotOn.target.y + 0.5]).toEqual([shotOff.target.x, shotOff.target.y, true]);
    expect(shotOn.proj.landX).toBeCloseTo(leadX, 6);
    expect(shotOn.proj.landY).toBeCloseTo(leadY, 6);

    const [simOn, simOff] = [
      runTechMatch({ uid: 2706, civ: 'Saxons', techs: [BALLISTICS_TECH_ID], count: 10 }, { uid: 441, civ: 'Magyars', techs: 'f', count: 10 }),
      runTechMatch({ uid: 2706, civ: 'Saxons', techs: [], count: 10 }, { uid: 441, civ: 'Magyars', techs: 'f', count: 10 }),
    ];
    const [aP, bP] = [simOn.ok.replay!.projectiles, simOff.ok.replay!.projectiles];
    let maxProjDelta = 0;
    for (let i = 0; i < Math.min(aP.length, bP.length); i += SIM2D_PROJ_STRIDE) {
      maxProjDelta = Math.max(maxProjDelta, Math.abs(aP[i + 2]! - bP[i + 2]!), Math.abs(aP[i + 3]! - bP[i + 3]!), Math.abs(aP[i + 6]! - bP[i + 6]!));
    }
    expect([simOn.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, simOff.ok.summary.specialTelemetry!.a.rangedChargeShots > 0, maxProjDelta > 1e-3]).toEqual([true, true, true]);
  });

  it.each([[5, 0.5], [36, 0.2], [420, 0.5], [691, 0.5], [1001, 0.5], [1003, 0.5]] as const)('葡萄牙火绳枪（573）uid=%i 弹速 +%d', (uid, delta) => {
    const baseSpd = byId[uid]!.projectileSpeed!;
    const [withArq, withoutArq] = [mustRes({ uid, civ: 'Portuguese', age: 4, techs: 'f' }), mustRes({ uid, civ: 'Portuguese', age: 4, techs: [] })];
    expect(withArq.F.contact?.projectileSpeed).toBeCloseTo(baseSpd + delta, 6);
    expect(withoutArq.F.contact?.projectileSpeed).toBeCloseTo(baseSpd, 6);
    expect([withArq.F.contact?.projectileGuidance, withoutArq.F.contact?.projectileGuidance]).toEqual([true, false]);
  });

  it.each([420, 691] as const)('西班牙科技树炮舰 uid=%i 常驻弹速 +3.5 与追踪', (uid) => {
    const baseSpd = byId[uid]!.projectileSpeed!;
    const [withFull, withoutTechs] = [mustRes({ uid, civ: 'Spanish', age: 4, techs: 'f' }), mustRes({ uid, civ: 'Spanish', age: 4, techs: [] })];
    for (const res of [withFull, withoutTechs]) {
      expect(res.F.contact?.projectileSpeed).toBeCloseTo(baseSpd + 3.5, 6);
      expect(res.F.contact?.projectileGuidance).toBe(true);
      const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: res, count: 1 }], [{ resolved: mustRes({ uid: 691, civ: 'Turks', age: 4, techs: 'f' }), count: 1 }]);
      expect(bundle.a[0]!.special?.projectileGuidance).toEqual({ baseSpeed: baseSpd, boostedSpeed: baseSpd + 3.5, delta: 3.5, isScatter: false });
      expect(bundle.activeMechs.has('projectile-guidance')).toBe(true);
    }
  });

  it.each([
    ['Khitans vs Bengalis', specItem(1922, 'Khitans', 10), specItem(1746, 'Bengalis', 4)],
    ['Chinese vs Franks', specItem(1903, 'Chinese', 10), specItem(569, 'Franks', 8)],
    ['Muisca vs Britons', specItem(2564, 'Muisca', 12), specItem(492, 'Britons', 12)],
    ['Portuguese vs Japanese', specItem(1003, 'Portuguese', 6), specItem(567, 'Japanese', 18)],
  ] as const)('镜像对称、确定性、structuredClone 与末帧零漂移: %s', (_label, aItem, bItem) => {
    const [ok1, ok2, swp] = [mustOk(runMatch([aItem], [bItem]).res), mustOk(runMatch([aItem], [bItem]).res), mustOk(runMatch([bItem], [aItem]).res)];
    const rep = ok1.replay!;
    const lastBase = (rep.frameCount - 1) * 2 * SIM2D_SIDE_SPECIAL_STRIDE;
    const sf = rep.sideSpecialFrames!;
    expect([
      ok1.summary.duration, ok1.summary.a.total.hp, ok1.summary.b.total.hp,
      structuredClone(ok1).summary.duration, SIM2D_UNIT_SPECIAL_STRIDE, SIM2D_SIDE_SPECIAL_STRIDE,
      sf[lastBase + 15], sf[lastBase + 23], sf[lastBase + 24],
    ]).toEqual([
      ok2.summary.duration, ok2.summary.a.total.hp, ok2.summary.b.total.hp,
      ok1.summary.duration, 5, 28,
      Math.round(ok1.summary.specialTelemetry!.a.bleedDamage), Math.round(ok1.summary.specialTelemetry!.a.deathHealHealed), ok1.summary.specialTelemetry!.a.rangedChargeShots,
    ]);
    expect(ok1.summary.duration).toBeCloseTo(swp.summary.duration, 6);
    expect(ok1.summary.a.total.hp).toBeCloseTo(swp.summary.b.total.hp, 6);
    expect(ok1.summary.b.total.hp).toBeCloseTo(swp.summary.a.total.hp, 6);
    expect(ok1.summary.a.total.damageDealt).toBeCloseTo(swp.summary.b.total.damageDealt, 6);
    expect(ok1.summary.specialTelemetry!.a.bleedDamage).toBeCloseTo(swp.summary.specialTelemetry!.b.bleedDamage, 4);
    expect(ok1.summary.specialTelemetry!.a.rangedChargeDamage).toBeCloseTo(swp.summary.specialTelemetry!.b.rangedChargeDamage, 4);
    expect(ok1.summary.specialTelemetry!.a.deathHealHealed).toBeCloseTo(swp.summary.specialTelemetry!.b.deathHealHealed, 4);
  });

  it('coveredKeys 修复验证与 1v1 格查 / 突袭译名绿卡文案精确核对', () => {
    const [org, jp] = [mustRes({ uid: 1003, civ: 'Portuguese', age: 4, techs: 'f' }), mustRes({ uid: 567, civ: 'Japanese', age: 4, techs: 'f' })];
    const entries = [
      { side: 'a' as const, badge: 'A', unit: org.u, civ: org.civ, age: org.age, selectedTechs: selectedTechsOf(org), assumeHit: true, rowIndex: 0, count: 6 },
      { side: 'b' as const, badge: 'B', unit: jp.u, civ: jp.civ, age: jp.age, selectedTechs: selectedTechsOf(jp), assumeHit: false, rowIndex: 0, count: 12 },
    ];
    const part = partitionDuelSpecialMechanisms(
      collectDuelUnmodeled(entries, { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true }),
      { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) },
    );
    expect(part.unmodeled).toHaveLength(0);
    expect(part.modeled[0]!.mechanisms.map((m) => m.sim2dMechId)).toEqual(expect.arrayContaining(['secondary-projectile', 'projectile-guidance']));
    expect(new Set(part.unmodeled.map((i) => `${i.side}:${i.unit.id}`)).has('a:1003')).toBe(false);

    const g1 = runTechMatch({ uid: 2564, civ: 'Muisca', techs: 'f', count: 1 }, { uid: 492, civ: 'Britons', techs: 'f', count: 1 }, { recordReplay: false });
    const gEntries = [
      { side: 'a' as const, badge: 'A', unit: g1.resA.u, civ: g1.resA.civ, age: 4, selectedTechs: selectedTechsOf(g1.resA), rowIndex: 0, count: 1 },
      { side: 'b' as const, badge: 'B', unit: g1.resB.u, civ: g1.resB.civ, age: 4, selectedTechs: selectedTechsOf(g1.resB), rowIndex: 0, count: 1 },
    ];
    const gPart = partitionDuelSpecialMechanisms(collectDuelUnmodeled(gEntries), { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) });
    const gView = buildModeledMechanismView(gPart.modeled[0]!, gPart.modeled[0]!.mechanisms[0]!, gEntries, resolveRowSpecialTelemetry(g1.ok.summary.specialTelemetry?.a, 0), { simSummary: g1.ok.summary, group: false, mixed: false });
    expect([gView.active, gView.pillLabel, gView.detail.includes('1v1 无友方同伴，本场回复 0 点（群战/混编生效）')]).toEqual([false, '同伴阵亡回血 · 未触发', true]);

    const bolas = runTechMatch({ uid: 2571, civ: 'Mapuche', techs: 'f', count: 10 }, { uid: 569, civ: 'Franks', techs: 'f', count: 10 }, { recordReplay: false });
    const bEntries = [
      { side: 'a' as const, badge: 'A', unit: bolas.resA.u, civ: bolas.resA.civ, age: 4, selectedTechs: selectedTechsOf(bolas.resA), rowIndex: 0, count: 10 },
      { side: 'b' as const, badge: 'B', unit: bolas.resB.u, civ: bolas.resB.civ, age: 4, selectedTechs: selectedTechsOf(bolas.resB), rowIndex: 0, count: 10 },
    ];
    const bPart = partitionDuelSpecialMechanisms(collectDuelUnmodeled(bEntries), { engineMode: 'sim2d', activeSim2dMechs: new Set(SIM2D_SPECIAL_MECH_ORDER) });
    const bView = buildModeledMechanismView(bPart.modeled[0]!, bPart.modeled[0]!.mechanisms.find((m) => m.sim2dMechId === 'ranged-charge')!, bEntries, resolveRowSpecialTelemetry(bolas.ok.summary.specialTelemetry?.a, 0), { simSummary: bolas.ok.summary, group: true, mixed: false });
    expect([CORE.techById[1379]?.zh, bView.active, bView.detail.includes('穿透充能掷石绳'), bView.detail.includes('马隆突袭')]).toEqual(['突袭', true, true, false]);
  });
});

describe('issue 2795: AC2 overkill status guards, HP_EPS=1e-9 & AC4 Muisca mirror symmetry', () => {
  it('AC2: blocks overkill Tupi poison across tiers 1-2 and preserves tier-3 live stacking to 9 decimals', () => {
    const tupiAcc1 = (n: number) => {
      const b = buildSim2dSpecialBundle(ctx, [{ resolved: mustRes({ uid: 492, civ: 'Tupi', age: 4, techs: 'f' }), count: n }], [{ resolved: mustRes({ uid: 4, civ: 'Franks', age: 4, techs: [] }), count: 1 }]);
      return {
        bundle: b,
        ok: mustOk(runSim2d({
          a: [{ ...b.a[0]!, fighter: { ...b.a[0]!.fighter, acc: 1 } }],
          b: [{ ...b.b[0]!, fighter: { ...b.b[0]!.fighter, hp: 8 } }],
          options: { seed: SIM2D_DEFAULT_SEED, maxTime: 5, recordReplay: false, enabledHookIds: b.enabledHookIds },
        })),
      };
    };
    const [t1, t5] = [tupiAcc1(1), tupiAcc1(5)];
    const [s1, s5] = [t1.ok, t5.ok];
    const [n30, nVil, nPal] = [
      mustOk(runMatch([specItem(492, 'Tupi', 30)], [specItem(4, 'Franks', 1)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(492, 'Tupi', 10)], [specItem(83, 'Franks', 1)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(492, 'Tupi', 2)], [specItem(569, 'Franks', 1)], { recordReplay: false }).res),
    ];
    expect([
      t1.bundle.a[0]!.special?.onHitDot?.kind,
      s1.summary.a.rows[0]!.combatBreakdown.primaryDirect.hits, s1.summary.specialTelemetry!.a.poisonTriggers,
      s5.summary.a.rows[0]!.shotsHit, s5.summary.a.rows[0]!.combatBreakdown.primaryDirect.hits, s5.summary.specialTelemetry!.a.poisonTriggers, s5.summary.specialTelemetry!.a.poisonDamage,
      n30.summary.specialTelemetry!.a.poisonTriggers, n30.summary.specialTelemetry!.a.poisonDamage, n30.summary.a.rows[0]!.combatBreakdown.primaryDirect.hits,
      nVil.summary.specialTelemetry!.a.poisonTriggers, nPal.summary.specialTelemetry!.a.poisonTriggers,
    ]).toEqual(['poison', 1, 0, 3, 1, 0, 0, 3, 0, 4, 4, 12]);
    expect(nPal.summary.specialTelemetry!.a.poisonDamage).toBeCloseTo(60, 9);
    expect(nPal.summary.duration).toBeCloseTo(29.85, 9);
    expect(nPal.summary.b.total.hp).toBeCloseTo(96, 9);
  });

  it('AC2: blocks overkill bleed/slow/bolas-slow, keeps rangedChargeDamage and isolates HP_EPS=1e-9 from time EPS=1e-6', () => {
    const [liao, shu, bolas] = [
      mustOk(runMatch([specItem(1922, 'Khitans', 10)], [specItem(4, 'Franks', 1)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(1961, 'Shu', 10)], [specItem(4, 'Franks', 1)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(2571, 'Mapuche', 10)], [specItem(4, 'Franks', 1)], { recordReplay: false }).res),
    ];
    expect([
      liao.summary.specialTelemetry!.a.bleedTriggers, shu.summary.specialTelemetry!.a.slowTriggers,
      bolas.summary.specialTelemetry!.a.rangedChargeSlows, bolas.summary.specialTelemetry!.a.rangedChargeDamage,
    ]).toEqual([1, 4, 2, 30]);

    for (const [hp, want] of [[-1, 0], [0, 0], [1e-9, 0], [1.01e-9, 1], [5e-7, 1], [1e-6, 1]] as const) {
      const f = synthFighter({ hp: 100 });
      const atk = createRuntimeUnit({ id: 0, side: 'a', rowIndex: 0, slotInRow: 0, uid: 1, fighter: f, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
      const tgt = createRuntimeUnit({ id: 1, side: 'b', rowIndex: 0, slotInRow: 0, uid: 2, fighter: f, x: 1, y: 0, facing: Math.PI, battleSeed: 1, isDynamicSpawn: false });
      tgt.alive = true;
      tgt.hp = hp;
      const input: Sim2dInput = {
        a: [{ uid: 1, count: 1, fighter: f, special: { onHitDot: { kind: 'poison', dps: 1, duration: 5, totalPerHit: 5 }, onHitSlow: { speedMult: 0.85, duration: 3 }, rangedCharge: { mode: 'ranged-burst', variant: 'bolas', maxCharge: 1, rechargeRate: 0.1, range: 6, minRange: 0, targetMask: 0, count: 1, speed: 7, dispersion: 0, hasGuidance: false, attacks: { 穿刺: 5 }, onHitSlow: { speedMult: 0.85, duration: 3 } } } }],
        b: [{ uid: 2, count: 1, fighter: f }],
      };
      const tel = createSpecialMechTelemetry();
      const hCtx: Sim2dHookContext = { time: 0, dt: 0.05, units: [atk, tgt], spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined };
      createOnHitDotHook(input, tel).onHit?.(hCtx, atk, tgt, { damage: 35, appliedDamage: 35, isStray: false, isSplash: false, isPassThrough: false, isMelee: false });
      createOnHitSlowHook(input, tel).onHit?.(hCtx, atk, tgt, { damage: 35, appliedDamage: 35, isStray: false, isSplash: false, isPassThrough: false, isMelee: true });
      createRangedChargeHook(input, tel).onHit?.(hCtx, atk, tgt, { damage: 35, appliedDamage: 35, isStray: false, isSplash: false, isPassThrough: false, isMelee: false, rangedChargeRole: 'primary', appliesSlowOnHit: { speedMult: 0.85, duration: 3 } });
      expect([tel.a.poisonTriggers, tel.a.slowTriggers, tel.a.rangedChargeSlows, tel.a.rangedChargeDamage], `hp=${hp}`).toEqual([want, want, want, 35]);
    }
  });

  it('AC4: keeps Muisca temple guard (2587) mirror symmetry A<->B exact without attacker HP guard and 4-pair side-swap symmetry', () => {
    const [m1, m10, mOverkill] = [
      mustOk(runMatch([specItem(2587, 'Muisca', 1)], [specItem(2587, 'Muisca', 1)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(2587, 'Muisca', 10)], [specItem(2587, 'Muisca', 10)], { recordReplay: false }).res),
      mustOk(runMatch([specItem(2587, 'Muisca', 10)], [specItem(4, 'Franks', 1)], { recordReplay: false }).res),
    ];
    const tg1 = synthFighter({ hp: 1, attack: { 近战: 10 }, rof: 1 });
    const mSynth = mustOk(runSim2d({
      a: [{ uid: 2587, count: 1, fighter: tg1, special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5, maxSelfStacks: 5 } } }],
      b: [{ uid: 2587, count: 1, fighter: tg1, special: { onHitAttackSpeed: { rofDelta: -0.2, duration: 5, maxSelfStacks: 5 } } }],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: ['on-hit-attack-speed'] },
    }));
    expect([
      m1.summary.duration, m1.summary.specialTelemetry!.a.atkSpeedTriggers, m1.summary.specialTelemetry!.b.atkSpeedTriggers,
      mSynth.summary.duration, mSynth.summary.specialTelemetry!.a.atkSpeedTriggers, mSynth.summary.specialTelemetry!.b.atkSpeedTriggers,
      m10.summary.duration, m10.summary.specialTelemetry!.a.atkSpeedTriggers, m10.summary.specialTelemetry!.b.atkSpeedTriggers,
      mOverkill.summary.specialTelemetry!.a.atkSpeedTriggers, mOverkill.summary.a.rows[0]!.combatBreakdown.primaryDirect.hits,
    ]).toEqual([12.95, 11, 11, 0.55, 1, 1, 16.85, 110, 110, 3, 3]);

    for (const [a, b, pick] of [
      [specItem(1657, 'Burgundians', 10), specItem(6, 'Khitans', 1), (t: NonNullable<typeof m1.summary.specialTelemetry>['a']) => t.meleeReflectionDamage],
      [specItem(492, 'Tupi', 30), specItem(4, 'Franks', 1), (t: NonNullable<typeof m1.summary.specialTelemetry>['a']) => t.poisonTriggers],
      [specItem(1003, 'Portuguese', 5), specItem(569, 'Franks', 10), (t: NonNullable<typeof m1.summary.specialTelemetry>['a']) => t.secondaryFired + t.secondaryDamage],
      [specItem(2571, 'Mapuche', 10), specItem(4, 'Franks', 1), (t: NonNullable<typeof m1.summary.specialTelemetry>['a']) => t.rangedChargeSlows + t.rangedChargeDamage],
    ] as const) {
      const [fwd, swp] = [mustOk(runMatch([a], [b], { recordReplay: false }).res).summary, mustOk(runMatch([b], [a], { recordReplay: false }).res).summary];
      expect([
        Number.isFinite(fwd.duration) && Number.isFinite(fwd.a.total.hp) && Number.isFinite(fwd.b.total.hp),
        fwd.a.total.hp >= 0 && fwd.b.total.hp >= 0 && fwd.duration === swp.duration,
        Math.abs(fwd.a.total.hp - swp.b.total.hp) === 0 && Math.abs(fwd.b.total.hp - swp.a.total.hp) === 0,
        Math.abs(fwd.a.total.damageDealt - swp.b.total.damageDealt) === 0 && Math.abs(fwd.b.total.damageDealt - swp.a.total.damageDealt) === 0,
        pick(fwd.specialTelemetry!.a) === pick(swp.specialTelemetry!.b) && pick(fwd.specialTelemetry!.b) === pick(swp.specialTelemetry!.a),
      ], `${a.spec.uid}v${b.spec.uid}`).toEqual([true, true, true, true, true]);
    }
  });
});
