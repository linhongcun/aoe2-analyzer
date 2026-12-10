/**
 * issue 2047：2D 战场环境（高地坡度含鞑靼/格鲁吉亚被动、散阵 2.0x 错排、窄口 4.0 格通道与防假死锁）完整单测矩阵。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { resolveCivElevationModifiers } from '../../src/domain/datEffects';
import type { Fighter } from '../../src/domain/duelFighter';
import { clampChokeY, createElevationContext, SIM2D_BATTLE_ENV_PHYSICS } from '../../src/domain/sim2d/battleEnv';
import { computeSingleHitDamage, estimateRangedExpectedDamage } from '../../src/domain/sim2d/combat';
import { buildFormations, createRuntimeUnit } from '../../src/domain/sim2d/formation';
import {
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dElevationModifiers,
  type Sim2dOptions,
  type Sim2dRowInput,
} from '../../src/domain/sim2d/index';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSteeringScratch, runPhase5MoveAndSeparate } from '../../src/domain/sim2d/steering';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';

const byId = CORE.unitById;

function getRes(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4): Resolved {
  const r = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

function civMods(civ: string, age = 4): Sim2dElevationModifiers | undefined {
  const m = resolveCivElevationModifiers(civ, age, []);
  return m.hasAny
    ? {
        highAttackBonus: m.highAttackBonus,
        lowAttackBonus: m.lowAttackBonus,
        highDefenseMod: m.highDefenseMod,
        lowDefenseMod: m.lowDefenseMod,
      }
    : undefined;
}

function synthFighter(overrides: Partial<Fighter> = {}): Fighter {
  return {
    name: 'Synth',
    hp: 200,
    rof: 1.0,
    acc: 1.0,
    rng: 0,
    ranged: false,
    attack: { 近战: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    cost: { Food: 50 },
    contact: { radiusX: 0.25, radiusY: 0.25, speed: 1.0, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0, repeatableAttack: true },
    ...overrides,
  };
}

describe('issue 2047: default flat + open bitwise zero-drift', () => {
  it('matches omitted vs explicit flat/standard/open bit-for-bit across 1v1, 17v27, splash FF, kite & dismount', () => {
    const cases: { name: string; a: readonly Sim2dRowInput[]; b: readonly Sim2dRowInput[]; opts: Sim2dOptions }[] = [
      {
        name: '1v1',
        a: [buildSim2dRowInput(getRes(569, 'Franks'), 1)],
        b: [buildSim2dRowInput(getRes(359, 'Japanese'), 1)],
        opts: { seed: SIM2D_DEFAULT_SEED, recordReplay: true },
      },
      {
        name: '17v27',
        a: [buildSim2dRowInput(getRes(569, 'Franks', 'c'), 17)],
        b: [buildSim2dRowInput(getRes(359, 'Bulgarians', 'c'), 27)],
        opts: { seed: SIM2D_DEFAULT_SEED, recordReplay: true },
      },
      {
        name: 'splash-ff',
        a: [buildSim2dRowInput(getRes(588, 'Celts'), 4), buildSim2dRowInput(getRes(359, 'Celts'), 12)],
        b: [buildSim2dRowInput(getRes(569, 'Franks'), 14)],
        opts: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, friendlyFireOnAllies: true },
      },
      {
        name: 'kite',
        a: [buildSim2dRowInput(getRes(474, 'Magyars'), 12)],
        b: [buildSim2dRowInput(getRes(554, 'Teutons'), 16)],
        opts: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } },
      },
    ];
    const konnikBundle = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1254, 'Bulgarians'), count: 6 }], [{ resolved: getRes(569, 'Franks'), count: 6 }]);
    cases.push({
      name: 'dismount',
      a: konnikBundle.a,
      b: konnikBundle.b,
      opts: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: konnikBundle.enabledHookIds },
    });

    for (const tc of cases) {
      const r0 = runSim2d({ a: tc.a, b: tc.b, options: tc.opts });
      const r1 = runSim2d({
        a: tc.a,
        b: tc.b,
        options: { ...tc.opts, elevation: 'flat', formation: 'standard', terrain: 'open' },
      });
      expect(r0.status, tc.name).toBe('ok');
      expect(r1.status, tc.name).toBe('ok');
      if (r0.status !== 'ok' || r1.status !== 'ok') continue;
      expect({ ...r1.summary, computeMs: 0 }, tc.name).toEqual({ ...r0.summary, computeMs: 0 });
      expect(Array.from(r1.replay!.times), tc.name).toEqual(Array.from(r0.replay!.times));
      expect(Array.from(r1.replay!.unitFrames), tc.name).toEqual(Array.from(r0.replay!.unitFrames));
      expect(Array.from(r1.replay!.rowHp), tc.name).toEqual(Array.from(r0.replay!.rowHp));
      expect(r1.replay!.bounds, tc.name).toEqual(r0.replay!.bounds);
    }
  });
});

describe('issue 2047: DE 188329 elevation additive formula, floor max(1,...) & special exemptions', () => {
  it('computes exact multipliers across all 6 civ/side scenarios, same-side FF = 1.0, and outer max(1, ...)', () => {
    const tatar = civMods('Tatars');
    const georg = civMods('Georgians');

    const reg = createElevationContext({ elevation: 'a' });
    expect([reg.mult('a', 'b'), reg.mult('b', 'a'), reg.mult('a', 'a'), reg.mult('b', 'b')]).toEqual([1.25, 0.75, 1, 1]);

    const tatarHigh = createElevationContext({ elevation: 'a', elevationModifiers: { a: tatar } });
    expect([tatarHigh.mult('a', 'b'), tatarHigh.mult('b', 'a')]).toEqual([1.5, 0.75]);

    const georgHigh = createElevationContext({ elevation: 'a', elevationModifiers: { a: georg } });
    expect([georgHigh.mult('a', 'b'), georgHigh.mult('b', 'a')]).toEqual([1.25, 0.6]);

    // High Tatars vs Low Georgians -> 1.50 (Georgians res 273 only applies when Georgians is on high ground)
    const tatarHighVsGeorgLow = createElevationContext({ elevation: 'a', elevationModifiers: { a: tatar, b: georg } });
    expect([tatarHighVsGeorgLow.mult('a', 'b'), tatarHighVsGeorgLow.mult('b', 'a')]).toEqual([1.5, 0.75]);

    // Low Tatars vs High Georgians -> 0.60 (Tatars res 211 only applies when Tatars is on high ground)
    const tatarLowVsGeorgHigh = createElevationContext({ elevation: 'b', elevationModifiers: { a: tatar, b: georg } });
    expect([tatarLowVsGeorgHigh.mult('a', 'b'), tatarLowVsGeorgHigh.mult('b', 'a')]).toEqual([0.6, 1.25]);

    // Outer max(1, ...) boundary checks
    const defArm10 = createRuntimeUnit({ id: 1, side: 'b', rowIndex: 0, slotInRow: 0, uid: 1, fighter: synthFighter({ armor: { 近战: 10 } }), x: 1, y: 0, facing: Math.PI, battleSeed: 1, isDynamicSpawn: false });
    const atk10 = synthFighter({ attack: { 近战: 10 } }); // rawBase = 0
    const atk11 = synthFighter({ attack: { 近战: 11 } }); // rawBase = 1
    const atk12 = synthFighter({ attack: { 近战: 12 } }); // rawBase = 2
    expect(computeSingleHitDamage(atk10, defArm10, undefined, undefined, 1.25)).toBe(1);
    expect(computeSingleHitDamage(atk10, defArm10, undefined, undefined, 1.5)).toBe(1);
    expect(computeSingleHitDamage(atk11, defArm10, undefined, undefined, 1.25)).toBe(1.25);
    expect(computeSingleHitDamage(atk11, defArm10, undefined, undefined, 1.5)).toBe(1.5);
    expect(computeSingleHitDamage(atk11, defArm10, undefined, undefined, 0.75)).toBe(1);
    expect(computeSingleHitDamage(atk11, defArm10, undefined, undefined, 0.6)).toBe(1);
    expect(computeSingleHitDamage(atk12, defArm10, undefined, undefined, 0.75)).toBe(1.5);

    // estimateRangedExpectedDamage scales with elevationMult
    const rangedU = createRuntimeUnit({
      id: 0,
      side: 'a',
      rowIndex: 0,
      slotInRow: 0,
      uid: 2,
      fighter: synthFighter({ ranged: true, rng: 5, acc: 1, attack: { 穿刺: 10 } }),
      x: -1,
      y: 0,
      facing: 0,
      battleSeed: 1,
      isDynamicSpawn: false,
    });
    const rangedTarget = createRuntimeUnit({
      id: 1,
      side: 'b',
      rowIndex: 0,
      slotInRow: 0,
      uid: 3,
      fighter: synthFighter({ armor: { 穿刺: 0 } }),
      x: 1,
      y: 0,
      facing: Math.PI,
      battleSeed: 1,
      isDynamicSpawn: false,
    });
    expect(estimateRangedExpectedDamage(rangedU, rangedTarget, 1.5)).toBeCloseTo(15, 6);
    expect(estimateRangedExpectedDamage(rangedU, rangedTarget, 0.6)).toBeCloseTo(6, 6);
  });

  it('applies elevation to charge/Urumi/pct-trample/splash/pass-through/Organ Gun while exempting fixed trample & secondary-entity', () => {
    // 1. Organ Gun (scatter-self, 1003) scales with high ground
    const ogFlat = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1003, 'Portuguese'), count: 3 }], [{ resolved: getRes(569, 'Franks'), count: 6 }]);
    const rOgFlat = runSim2d({ a: ogFlat.a, b: ogFlat.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: ogFlat.enabledHookIds } });
    const rOgHigh = runSim2d({ a: ogFlat.a, b: ogFlat.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: ogFlat.enabledHookIds, elevation: 'a' } });
    expect(rOgFlat.status === 'ok' && rOgHigh.status === 'ok').toBe(true);
    if (rOgFlat.status === 'ok' && rOgHigh.status === 'ok') {
      expect(rOgHigh.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(rOgFlat.summary.specialTelemetry!.a.secondaryDamage);
    }

    // 2. Chu Ko Nu (559) & Kipchak (1231) secondary-entity projectiles are strictly exempt from elevation
    for (const [uid, civ] of [[559, 'Chinese'], [1231, 'Cumans']] as const) {
      const dummy = synthFighter({ hp: 1000, rof: 100, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, contact: { radiusX: 0.25, radiusY: 0.25, speed: 0, minRange: 0, firstHitDelay: 0, repeatableAttack: true } });
      const bnd = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(uid, civ), count: 1 }], [{ resolved: getRes(569, 'Franks'), count: 1 }]);
      const dummyRow: Sim2dRowInput = { uid: 9999, count: 1, fighter: dummy };
      const rF = runSim2d({ a: bnd.a, b: [dummyRow], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 4, recordReplay: false, enabledHookIds: bnd.enabledHookIds } });
      const rH = runSim2d({ a: bnd.a, b: [dummyRow], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 4, recordReplay: false, enabledHookIds: bnd.enabledHookIds, elevation: 'a' } });
      expect(rF.status === 'ok' && rH.status === 'ok').toBe(true);
      if (rF.status === 'ok' && rH.status === 'ok') {
        expect(rH.summary.specialTelemetry!.a.secondaryDamage).toBeCloseTo(rF.summary.specialTelemetry!.a.secondaryDamage, 6);
        expect(rH.summary.a.total.damageDealt).toBeGreaterThan(rF.summary.a.total.damageDealt);
      }
    }

    // 3. Fixed true-damage trample (-5 Cataphract 553) exempt vs pct trample (War Elephant 558) scales
    const cata = getRes(553, 'Byzantines');
    const dummyMelee = synthFighter({ hp: 500, rof: 100, attack: { 近战: 1 }, armor: { 近战: 50, 穿刺: 50 } });
    const rCataF = runSim2d({ a: [buildSim2dRowInput(cata, 1)], b: [{ uid: 9998, count: 4, fighter: dummyMelee }], options: { seed: 1, maxTime: 3, recordReplay: false } });
    const rCataH = runSim2d({ a: [buildSim2dRowInput(cata, 1)], b: [{ uid: 9998, count: 4, fighter: dummyMelee }], options: { seed: 1, maxTime: 3, recordReplay: false, elevation: 'a' } });
    expect(rCataF.status === 'ok' && rCataH.status === 'ok').toBe(true);
    if (rCataF.status === 'ok' && rCataH.status === 'ok') {
      // Main target hits 0 net damage -> 1 both flat & high; secondary targets take fixed 5 true damage regardless of elevation!
      expect(rCataH.summary.a.total.damageDealt).toBeCloseTo(rCataF.summary.a.total.damageDealt, 6);
    }

    // Percentage trample (War Elephant 558): damage scales on high ground
    const ele = getRes(558, 'Persians');
    const targetLowArm = synthFighter({ hp: 500, rof: 100, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 } });
    const rEleF = runSim2d({ a: [buildSim2dRowInput(ele, 1)], b: [{ uid: 9997, count: 4, fighter: targetLowArm }], options: { seed: 1, maxTime: 4, recordReplay: false } });
    const rEleH = runSim2d({ a: [buildSim2dRowInput(ele, 1)], b: [{ uid: 9997, count: 4, fighter: targetLowArm }], options: { seed: 1, maxTime: 4, recordReplay: false, elevation: 'a' } });
    expect(rEleF.status === 'ok' && rEleH.status === 'ok').toBe(true);
    if (rEleF.status === 'ok' && rEleH.status === 'ok') {
      expect(rEleH.summary.a.total.damageDealt).toBeCloseTo(rEleF.summary.a.total.damageDealt * 1.25, 3);
    }

    // 4. Urumi charge blast (1737) & Coustillier charge (1657) & Bulgarian dismount (1254) inherit elevation
    const urumiB = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1737, 'Dravidians'), count: 1 }], [{ resolved: getRes(359, 'Japanese'), count: 4 }]);
    const rUruF = runSim2d({ a: urumiB.a, b: urumiB.b, options: { seed: 1, maxTime: 3, recordReplay: false, enabledHookIds: urumiB.enabledHookIds } });
    const rUruH = runSim2d({ a: urumiB.a, b: urumiB.b, options: { seed: 1, maxTime: 3, recordReplay: false, enabledHookIds: urumiB.enabledHookIds, elevation: 'a' } });
    expect(rUruF.status === 'ok' && rUruH.status === 'ok').toBe(true);
    if (rUruF.status === 'ok' && rUruH.status === 'ok') {
      expect(rUruH.summary.a.total.damageDealt).toBeGreaterThan(rUruF.summary.a.total.damageDealt);
    }

    const konB = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1254, 'Bulgarians'), count: 4 }], [{ resolved: getRes(569, 'Franks'), count: 8 }]);
    const rKonF = runSim2d({ a: konB.a, b: konB.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: konB.enabledHookIds } });
    const rKonH = runSim2d({ a: konB.a, b: konB.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: konB.enabledHookIds, elevation: 'a' } });
    expect(rKonF.status === 'ok' && rKonH.status === 'ok').toBe(true);
    if (rKonF.status === 'ok' && rKonH.status === 'ok') {
      expect(rKonH.summary.specialTelemetry!.a.dismountDamage).toBeGreaterThan(rKonF.summary.specialTelemetry!.a.dismountDamage);
    }
  });

  it('matches Tatars +50% and Georgians -40% benchmark elevation matchups', () => {
    const tatarHca = getRes(474, 'Tatars');
    const britArb = getRes(492, 'Britons');
    const rTFlat = runSim2d({ a: [buildSim2dRowInput(tatarHca, 20)], b: [buildSim2dRowInput(britArb, 20)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    const rTHigh = runSim2d({
      a: [buildSim2dRowInput(tatarHca, 20)],
      b: [buildSim2dRowInput(britArb, 20)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, elevation: 'a', elevationModifiers: { a: civMods('Tatars') } },
    });
    expect(rTFlat.status === 'ok' && rTHigh.status === 'ok').toBe(true);
    if (rTFlat.status === 'ok' && rTHigh.status === 'ok') {
      expect(rTHigh.summary.winner).toBe('a');
      expect(rTHigh.summary.a.total.alive).toBeGreaterThan(rTFlat.summary.a.total.alive);
    }

    const georgMon = getRes(1805, 'Georgians');
    const frankPal = getRes(569, 'Franks');
    const rGFlat = runSim2d({ a: [buildSim2dRowInput(georgMon, 28)], b: [buildSim2dRowInput(frankPal, 22)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    const rGHigh = runSim2d({
      a: [buildSim2dRowInput(georgMon, 28)],
      b: [buildSim2dRowInput(frankPal, 22)],
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, elevation: 'a', elevationModifiers: { a: civMods('Georgians') } },
    });
    expect(rGFlat.status === 'ok' && rGHigh.status === 'ok').toBe(true);
    if (rGFlat.status === 'ok' && rGHigh.status === 'ok') {
      expect(rGHigh.summary.winner).toBe('a');
      expect(rGHigh.summary.a.total.alive).toBeGreaterThan(rGFlat.summary.a.total.alive);
    }
  });
});

describe('issue 2047: staggered 2.0x formation & chokepoint 4.0-tile corridor physics', () => {
  it('doubles pitch & applies odd-rank +0.5*pitch stagger, improving Celts 10 SO vs Britons 41 Arbalester survival', () => {
    const so = [buildSim2dRowInput(getRes(588, 'Celts'), 10)];
    const arb = [buildSim2dRowInput(getRes(492, 'Britons'), 41)];
    const stdForm = buildFormations(so, arb, SIM2D_DEFAULT_SEED, { formation: 'standard' });
    const stgForm = buildFormations(so, arb, SIM2D_DEFAULT_SEED, { formation: 'staggered' });
    const spreadY = (us: typeof stdForm.units) => {
      const ys = us.filter((u) => u.side === 'b').map((u) => u.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(spreadY(stgForm.units)).toBeGreaterThan(spreadY(stdForm.units) * 1.9);

    const rStd = runSim2d({ a: so, b: arb, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, formation: 'standard' } });
    const rStg = runSim2d({ a: so, b: arb, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, formation: 'staggered' } });
    expect(rStd.status === 'ok' && rStg.status === 'ok').toBe(true);
    if (rStd.status === 'ok' && rStg.status === 'ok') {
      // Staggered significantly improves Arbalester performance against Siege Onagers (fewer SO survivors or more damage dealt)
      expect(rStg.summary.b.total.damageDealt).toBeGreaterThan(rStd.summary.b.total.damageDealt);
      expect(rStg.summary.a.total.hp).toBeLessThan(rStd.summary.a.total.hp);
    }
  });

  it('enforces |y| <= max(0, 2.0 - rColl) on every frame with zero NaN, zero timeout deadlock, and improves chokepoint defense', () => {
    const hw = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH;
    const halb = getRes(359, 'Celts');
    const scorp = getRes(542, 'Celts');
    const pal = getRes(569, 'Franks');

    // 1. 30v30 & 60v60 corridor stress test: zero out-of-bounds, zero NaN, no timeout deadlock, stable bounds
    for (const n of [30, 60] as const) {
      const res = runSim2d({
        a: [buildSim2dRowInput(halb, n)],
        b: [buildSim2dRowInput(pal, n)],
        options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, terrain: 'chokepoint' },
      });
      expect(res.status, `${n}v${n}`).toBe('ok');
      if (res.status !== 'ok') continue;
      expect(res.summary.status, `${n}v${n}`).not.toBe('timeout');
      const rep = res.replay!;
      expect(rep.bounds.minY).toBeLessThanOrEqual(-(hw + SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_BOUNDS_PAD_Y));
      expect(rep.bounds.maxY).toBeGreaterThanOrEqual(hw + SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_BOUNDS_PAD_Y);
      for (let f = 0; f < rep.frameCount; f++) {
        for (let i = 0; i < rep.unitCount; i++) {
          const off = (f * rep.unitCount + i) * SIM2D_UNIT_FRAME_STRIDE;
          const x = rep.unitFrames[off]!;
          const y = rep.unitFrames[off + 1]!;
          const st = rep.unitFrames[off + 4]!;
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          if (st !== SIM2D_UNIT_STATE.Unborn) {
            const maxY = Math.max(0, hw - rep.units[i]!.collisionRadius);
            expect(Math.abs(y)).toBeLessThanOrEqual(maxY + 1e-5);
          }
        }
      }
    }

    // 2. Black Forest chokepoint benchmark: 18 Halberdiers + 12 Heavy Scorpions vs 18 Paladins
    const aMix = [buildSim2dRowInput(halb, 18), buildSim2dRowInput(scorp, 12)];
    const bMix = [buildSim2dRowInput(pal, 18)];
    const rOpen = runSim2d({ a: aMix, b: bMix, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, terrain: 'open' } });
    const rChoke = runSim2d({ a: aMix, b: bMix, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, terrain: 'chokepoint' } });
    expect(rOpen.status === 'ok' && rChoke.status === 'ok').toBe(true);
    if (rOpen.status === 'ok' && rChoke.status === 'ok') {
      expect(rChoke.summary.status).not.toBe('timeout');
      expect(rChoke.summary.a.total.hp - rChoke.summary.b.total.hp).toBeGreaterThan(rOpen.summary.a.total.hp - rOpen.summary.b.total.hp);
    }

    // 3. 120-per-side chokepoint formation layout (future #2044 readiness) + extreme rColl = 2.5 + P2-1 wall-corner tie-break
    const form120 = buildFormations([buildSim2dRowInput(halb, 120)], [buildSim2dRowInput(pal, 120)], SIM2D_DEFAULT_SEED, { terrain: 'chokepoint' });
    expect(form120.units).toHaveLength(240);
    for (const u of form120.units) {
      expect(Number.isFinite(u.x) && Number.isFinite(u.y)).toBe(true);
      expect(Math.abs(u.y)).toBeLessThanOrEqual(Math.max(0, hw - u.collisionRadius) + 1e-6);
    }
    expect(clampChokeY(5, 2.5, hw)).toBe(0);
    expect(clampChokeY(Number.NaN, 0.25, hw)).toBe(0);
    const fWall = synthFighter({ contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true } });
    const u0 = createRuntimeUnit({ id: 0, side: 'a', rowIndex: 0, slotInRow: 0, uid: 1, fighter: fWall, x: -2, y: 1.75, facing: 0, battleSeed: 1, isDynamicSpawn: false });
    const u1 = createRuntimeUnit({ id: 1, side: 'a', rowIndex: 1, slotInRow: 0, uid: 2, fighter: fWall, x: -2, y: 1.75, facing: 0, battleSeed: 1, isDynamicSpawn: false });
    const grid = new SpatialGrid(1.5, 16);
    const scratch = createSteeringScratch(16);
    const kiteIdle = { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false };
    runPhase5MoveAndSeparate([u0, u1], grid, scratch, kiteIdle, { ...kiteIdle }, 0.25, 0.05, 0.05, () => undefined, hw);
    expect(u0.x).not.toBe(u1.x);
    expect(Math.abs(u0.y)).toBeLessThanOrEqual(1.75 + 1e-6);
    expect(Math.abs(u1.y)).toBeLessThanOrEqual(1.75 + 1e-6);
  });
});

describe('issue 2047: strict A<->B mirror symmetry & runSim2dBatch environment passthrough', () => {
  it('maintains strict mirror symmetry across el=a/b x open/staggered/chokepoint with Tatars, Georgians & kite', () => {
    const tatarHca = [buildSim2dRowInput(getRes(474, 'Tatars'), 10)];
    const georgMon = [buildSim2dRowInput(getRes(1805, 'Georgians'), 10)];
    const mTatar = civMods('Tatars');
    const mGeorg = civMods('Georgians');

    const envPairs: readonly { formation?: 'standard' | 'staggered'; terrain?: 'open' | 'chokepoint'; kite?: boolean }[] = [
      { formation: 'standard', terrain: 'open' },
      { formation: 'staggered', terrain: 'open' },
      { formation: 'standard', terrain: 'chokepoint' },
      { formation: 'standard', terrain: 'chokepoint', kite: true },
    ];
    for (const ep of envPairs) {
      const r1 = runSim2d({
        a: tatarHca,
        b: georgMon,
        options: {
          seed: SIM2D_DEFAULT_SEED,
          recordReplay: false,
          elevation: 'a',
          elevationModifiers: { a: mTatar, b: mGeorg },
          formation: ep.formation,
          terrain: ep.terrain,
          ...(ep.kite ? { kite: { a: true } } : {}),
        },
      });
      const r2 = runSim2d({
        a: georgMon,
        b: tatarHca,
        options: {
          seed: SIM2D_DEFAULT_SEED,
          recordReplay: false,
          elevation: 'b',
          elevationModifiers: { a: mGeorg, b: mTatar },
          formation: ep.formation,
          terrain: ep.terrain,
          ...(ep.kite ? { kite: { b: true } } : {}),
        },
      });
      expect(r1.status === 'ok' && r2.status === 'ok').toBe(true);
      if (r1.status !== 'ok' || r2.status !== 'ok') continue;
      const mirrorWinner = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
      expect(r2.summary.winner).toBe(mirrorWinner);
      expect(r2.summary.duration).toBe(r1.summary.duration);
      expect(r2.summary.a.total.alive).toBe(r1.summary.b.total.alive);
      expect(r2.summary.b.total.alive).toBe(r1.summary.a.total.alive);
      expect(r2.summary.a.total.hp).toBeCloseTo(r1.summary.b.total.hp, 6);
      expect(r2.summary.b.total.hp).toBeCloseTo(r1.summary.a.total.hp, 6);
      expect(r2.summary.a.total.damageDealt).toBeCloseTo(r1.summary.b.total.damageDealt, 6);
      expect(r2.summary.b.total.damageDealt).toBeCloseTo(r1.summary.a.total.damageDealt, 6);
    }
  });

  it('forwards elevation, modifiers, formation & terrain in runSim2dBatch identically to single runSim2d on sample 0', () => {
    const a = [buildSim2dRowInput(getRes(474, 'Tatars'), 8)];
    const b = [buildSim2dRowInput(getRes(492, 'Britons'), 8)];
    const envOpts: Omit<Sim2dOptions, 'seed' | 'recordReplay'> = {
      elevation: 'a',
      elevationModifiers: { a: civMods('Tatars') },
      terrain: 'chokepoint',
    };
    const batch = runSim2dBatch({ a, b, baseSeed: SIM2D_DEFAULT_SEED, runs: 3, options: envOpts });
    expect(batch.status).toBe('ok');
    if (batch.status !== 'ok') return;
    const s0 = batch.batch.samples[0]!;
    const single = runSim2d({ a, b, options: { ...envOpts, seed: s0.seed, recordReplay: false } });
    expect(single.status).toBe('ok');
    if (single.status !== 'ok') return;
    expect(s0.winner).toBe(single.summary.winner);
    expect(s0.duration).toBe(single.summary.duration);
    expect(s0.aAlive).toBe(single.summary.a.total.alive);
    expect(s0.bAlive).toBe(single.summary.b.total.alive);
    expect(s0.aHp).toBe(single.summary.a.total.hp);
  });
});
