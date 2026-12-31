import { describe, expect, it } from 'vitest';
import { resolveCivElevationModifiers } from '../../src/domain/datEffects';
import { clampChokeY, createElevationContext, SIM2D_BATTLE_ENV_PHYSICS } from '../../src/domain/sim2d/battleEnv';
import { computeSingleHitDamage, estimateRangedExpectedDamage } from '../../src/domain/sim2d/combat';
import { buildFormations } from '../../src/domain/sim2d/formation';
import {
  runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE,
  type Sim2dElevationModifiers, type Sim2dOptions, type Sim2dRowInput,
} from '../../src/domain/sim2d/index';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSteeringScratch, runPhase5MoveAndSeparate } from '../../src/domain/sim2d/steering';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { getRes, makeRtUnit, mustOk, resRow, synthFighter } from './helpers/sim2dFixtures';

const civMods = (civ: string, age = 4): Sim2dElevationModifiers | undefined => {
  const m = resolveCivElevationModifiers(civ, age, []);
  return m.hasAny ? { highAttackBonus: m.highAttackBonus, lowAttackBonus: m.lowAttackBonus, highDefenseMod: m.highDefenseMod, lowDefenseMod: m.lowDefenseMod } : undefined;
};
const envFighter = (overrides: Parameters<typeof synthFighter>[0] = {}) =>
  synthFighter({ hp: 200, rof: 1.0, contact: { ...synthFighter().contact!, radiusX: 0.25, radiusY: 0.25, ...overrides.contact }, ...overrides });

describe('default flat + open bitwise zero-drift', () => {
  const konnikBundle = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1254, 'Bulgarians'), count: 6 }], [{ resolved: getRes(569, 'Franks'), count: 6 }]);
  it.each([
    ['1v1', [resRow(569, 'Franks', 1)], [resRow(359, 'Japanese', 1)], { seed: SIM2D_DEFAULT_SEED, recordReplay: true }],
    ['17v27', [resRow(569, 'Franks', 17, 'c')], [resRow(359, 'Bulgarians', 27, 'c')], { seed: SIM2D_DEFAULT_SEED, recordReplay: true }],
    ['splash-ff', [resRow(588, 'Celts', 4), resRow(359, 'Celts', 12)], [resRow(569, 'Franks', 14)], { seed: SIM2D_DEFAULT_SEED, recordReplay: true, friendlyFireOnAllies: true }],
    ['kite', [resRow(474, 'Magyars', 12)], [resRow(554, 'Teutons', 16)], { seed: SIM2D_DEFAULT_SEED, recordReplay: true, kite: { a: true } }],
    ['dismount', konnikBundle.a, konnikBundle.b, { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: konnikBundle.enabledHookIds }],
  ] as const)('omitted vs explicit flat/standard/open bitwise equal: %s', (name, a, b, opts) => {
    const [r0, r1] = [mustOk(runSim2d({ a, b, options: opts })), mustOk(runSim2d({ a, b, options: { ...opts, elevation: 'flat', formation: 'standard', terrain: 'open' } }))];
    expect({ ...r1.summary, computeMs: 0 }, name).toEqual({ ...r0.summary, computeMs: 0 });
    expect([Array.from(r1.replay!.times), Array.from(r1.replay!.unitFrames), Array.from(r1.replay!.rowHp), r1.replay!.bounds], name).toEqual([
      Array.from(r0.replay!.times), Array.from(r0.replay!.unitFrames), Array.from(r0.replay!.rowHp), r0.replay!.bounds,
    ]);
  });
});

describe('DE 188329 elevation additive formula, floor max(1,...) & special exemptions', () => {
  it('computes exact multipliers across all 6 civ/side scenarios, same-side FF = 1.0, outer max(1,...) & ranged estimate', () => {
    const [tatar, georg] = [civMods('Tatars'), civMods('Georgians')];
    const [reg, tHigh, gHigh, tHvGL, tLvGH] = [
      createElevationContext({ elevation: 'a' }),
      createElevationContext({ elevation: 'a', elevationModifiers: { a: tatar } }),
      createElevationContext({ elevation: 'a', elevationModifiers: { a: georg } }),
      createElevationContext({ elevation: 'a', elevationModifiers: { a: tatar, b: georg } }),
      createElevationContext({ elevation: 'b', elevationModifiers: { a: tatar, b: georg } }),
    ];
    expect([
      reg.mult('a', 'b'), reg.mult('b', 'a'), reg.mult('a', 'a'), reg.mult('b', 'b'),
      tHigh.mult('a', 'b'), tHigh.mult('b', 'a'), gHigh.mult('a', 'b'), gHigh.mult('b', 'a'),
      tHvGL.mult('a', 'b'), tHvGL.mult('b', 'a'), tLvGH.mult('a', 'b'), tLvGH.mult('b', 'a'),
    ]).toEqual([1.25, 0.75, 1, 1, 1.5, 0.75, 1.25, 0.6, 1.5, 0.75, 0.6, 1.25]);

    const defArm10 = makeRtUnit(envFighter({ armor: { 近战: 10 } }), 'b', { id: 1, x: 1 });
    const [atk10, atk11, atk12] = [10, 11, 12].map((v) => envFighter({ attack: { 近战: v } }));
    expect([
      computeSingleHitDamage(atk10!, defArm10, undefined, undefined, 1.25), computeSingleHitDamage(atk10!, defArm10, undefined, undefined, 1.5),
      computeSingleHitDamage(atk11!, defArm10, undefined, undefined, 1.25), computeSingleHitDamage(atk11!, defArm10, undefined, undefined, 1.5),
      computeSingleHitDamage(atk11!, defArm10, undefined, undefined, 0.75), computeSingleHitDamage(atk11!, defArm10, undefined, undefined, 0.6),
      computeSingleHitDamage(atk12!, defArm10, undefined, undefined, 0.75),
    ]).toEqual([1, 1, 1.25, 1.5, 1, 1, 1.5]);

    const rangedU = makeRtUnit(envFighter({ ranged: true, rng: 5, acc: 1, attack: { 穿刺: 10 } }), 'a', { id: 0, uid: 2, x: -1 });
    const rangedTarget = makeRtUnit(envFighter({ armor: { 穿刺: 0 } }), 'b', { id: 1, uid: 3, x: 1 });
    expect(estimateRangedExpectedDamage(rangedU, rangedTarget, 1.5)).toBeCloseTo(15, 6);
    expect(estimateRangedExpectedDamage(rangedU, rangedTarget, 0.6)).toBeCloseTo(6, 6);
  });

  it('applies elevation to charge/Urumi/pct-trample/Organ Gun while exempting fixed trample & secondary-entity + Tatars/Georgians benchmarks', () => {
    const ogB = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1003, 'Portuguese'), count: 3 }], [{ resolved: getRes(569, 'Franks'), count: 6 }]);
    const [rOgF, rOgH] = [
      mustOk(runSim2d({ a: ogB.a, b: ogB.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: ogB.enabledHookIds } })),
      mustOk(runSim2d({ a: ogB.a, b: ogB.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: ogB.enabledHookIds, elevation: 'a' } })),
    ];
    expect(rOgH.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(rOgF.summary.specialTelemetry!.a.secondaryDamage);

    const dummyRow: Sim2dRowInput = { uid: 9999, count: 1, fighter: envFighter({ hp: 1000, rof: 100, contact: { ...synthFighter().contact!, speed: 0 } }) };
    for (const [uid, civ] of [[559, 'Chinese'], [1231, 'Cumans']] as const) {
      const bnd = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(uid, civ), count: 1 }], [{ resolved: getRes(569, 'Franks'), count: 1 }]);
      const [rF, rH] = [
        mustOk(runSim2d({ a: bnd.a, b: [dummyRow], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 4, recordReplay: false, enabledHookIds: bnd.enabledHookIds } })),
        mustOk(runSim2d({ a: bnd.a, b: [dummyRow], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 4, recordReplay: false, enabledHookIds: bnd.enabledHookIds, elevation: 'a' } })),
      ];
      expect(rF.summary.specialTelemetry!.a.secondaryDamage).toBeGreaterThan(0);
      expect(rH.summary.specialTelemetry!.a.secondaryDamage).toBeCloseTo(rF.summary.specialTelemetry!.a.secondaryDamage, 6);
      expect(rH.summary.a.total.damageDealt).toBeGreaterThan(rF.summary.a.total.damageDealt);
    }

    const [rCataF, rCataH] = [false, true].map((hi) =>
      mustOk(runSim2d({ a: [resRow(553, 'Byzantines', 1)], b: [{ uid: 9998, count: 4, fighter: envFighter({ hp: 500, rof: 100, armor: { 近战: 50, 穿刺: 50 } }) }], options: { seed: 1, maxTime: 3, recordReplay: false, ...(hi ? { elevation: 'a' as const } : {}) } })),
    );
    expect(rCataH!.summary.a.total.damageDealt).toBeCloseTo(rCataF!.summary.a.total.damageDealt, 6);

    const [rEleF, rEleH] = [false, true].map((hi) =>
      mustOk(runSim2d({ a: [resRow(558, 'Persians', 1)], b: [{ uid: 9997, count: 4, fighter: envFighter({ hp: 500, rof: 100 }) }], options: { seed: 1, maxTime: 4, recordReplay: false, ...(hi ? { elevation: 'a' as const } : {}) } })),
    );
    expect(rEleH!.summary.a.total.damageDealt).toBeCloseTo(rEleF!.summary.a.total.damageDealt * 1.25, 3);

    const uruB = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1737, 'Dravidians'), count: 1 }], [{ resolved: getRes(359, 'Japanese'), count: 4 }]);
    const konB = buildSim2dSpecialBundle(ctx, [{ resolved: getRes(1254, 'Bulgarians'), count: 4 }], [{ resolved: getRes(569, 'Franks'), count: 8 }]);
    const [rUruF, rUruH] = [false, true].map((hi) => mustOk(runSim2d({ a: uruB.a, b: uruB.b, options: { seed: 1, maxTime: 3, recordReplay: false, enabledHookIds: uruB.enabledHookIds, ...(hi ? { elevation: 'a' as const } : {}) } })));
    const [rKonF, rKonH] = [false, true].map((hi) => mustOk(runSim2d({ a: konB.a, b: konB.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: konB.enabledHookIds, ...(hi ? { elevation: 'a' as const } : {}) } })));
    const [rTF, rTH] = [false, true].map((hi) => mustOk(runSim2d({ a: [resRow(474, 'Tatars', 20)], b: [resRow(492, 'Britons', 20)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...(hi ? { elevation: 'a' as const, elevationModifiers: { a: civMods('Tatars') } } : {}) } })));
    const [rGF, rGH] = [false, true].map((hi) => mustOk(runSim2d({ a: [resRow(1805, 'Georgians', 28)], b: [resRow(569, 'Franks', 22)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...(hi ? { elevation: 'a' as const, elevationModifiers: { a: civMods('Georgians') } } : {}) } })));
    expect([
      rUruH!.summary.a.total.damageDealt > rUruF!.summary.a.total.damageDealt,
      rKonH!.summary.specialTelemetry!.a.dismountDamage > rKonF!.summary.specialTelemetry!.a.dismountDamage,
      rTH!.summary.winner, rTH!.summary.a.total.alive > rTF!.summary.a.total.alive,
      rGH!.summary.winner, rGH!.summary.a.total.alive > rGF!.summary.a.total.alive,
    ]).toEqual([true, true, 'a', true, 'a', true]);
  });
});

describe('staggered 2.0x formation, chokepoint 4.0-tile corridor, mirror symmetry & batch passthrough', () => {
  it('doubles pitch on staggered & improves Celts 10 SO vs Britons 41 Arbalester survival', () => {
    const [so, arb] = [[resRow(588, 'Celts', 10)], [resRow(492, 'Britons', 41)]];
    const spreadY = (us: ReturnType<typeof buildFormations>['units']) => {
      const ys = us.filter((u) => u.side === 'b').map((u) => u.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(spreadY(buildFormations(so, arb, SIM2D_DEFAULT_SEED, { formation: 'staggered' }).units)).toBeGreaterThan(
      spreadY(buildFormations(so, arb, SIM2D_DEFAULT_SEED, { formation: 'standard' }).units) * 1.9,
    );
    const [rStd, rStg] = (['standard', 'staggered'] as const).map((formation) => mustOk(runSim2d({ a: so, b: arb, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, formation } })));
    expect([rStg!.summary.b.total.damageDealt > rStd!.summary.b.total.damageDealt, rStg!.summary.a.total.hp < rStd!.summary.a.total.hp]).toEqual([true, true]);
  });

  it('enforces |y| <= max(0, 2.0 - rColl) on every frame with zero NaN/timeout & improves chokepoint defense', () => {
    const hw = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH;
    for (const n of [30, 60] as const) {
      const res = mustOk(runSim2d({ a: [resRow(359, 'Celts', n)], b: [resRow(569, 'Franks', n)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, terrain: 'chokepoint' } }));
      expect(res.summary.status, `${n}v${n}`).not.toBe('timeout');
      const rep = res.replay!;
      expect([rep.bounds.minY <= -(hw + SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_BOUNDS_PAD_Y), rep.bounds.maxY >= hw + SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_BOUNDS_PAD_Y]).toEqual([true, true]);
      for (let f = 0; f < rep.frameCount; f++) for (let i = 0; i < rep.unitCount; i++) {
        const off = (f * rep.unitCount + i) * SIM2D_UNIT_FRAME_STRIDE;
        expect(Number.isFinite(rep.unitFrames[off]!) && Number.isFinite(rep.unitFrames[off + 1]!)).toBe(true);
        if (rep.unitFrames[off + 4] !== SIM2D_UNIT_STATE.Unborn) expect(Math.abs(rep.unitFrames[off + 1]!)).toBeLessThanOrEqual(Math.max(0, hw - rep.units[i]!.collisionRadius) + 1e-5);
      }
    }

    const [aMix, bMix] = [[resRow(359, 'Celts', 18), resRow(542, 'Celts', 12)], [resRow(569, 'Franks', 18)]];
    const [rOpen, rChoke] = (['open', 'chokepoint'] as const).map((terrain) => mustOk(runSim2d({ a: aMix, b: bMix, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, terrain } })));
    expect([rChoke!.summary.status !== 'timeout', rChoke!.summary.a.total.hp - rChoke!.summary.b.total.hp > rOpen!.summary.a.total.hp - rOpen!.summary.b.total.hp]).toEqual([true, true]);

    const form120 = buildFormations([resRow(359, 'Celts', 120)], [resRow(569, 'Franks', 120)], SIM2D_DEFAULT_SEED, { terrain: 'chokepoint' });
    expect(form120.units).toHaveLength(240);
    for (const u of form120.units) expect(Number.isFinite(u.x) && Number.isFinite(u.y) && Math.abs(u.y) <= Math.max(0, hw - u.collisionRadius) + 1e-6).toBe(true);
    expect([clampChokeY(5, 2.5, hw), clampChokeY(Number.NaN, 0.25, hw)]).toEqual([0, 0]);

    const fWall = envFighter({ contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true } });
    const [u0, u1] = [makeRtUnit(fWall, 'a', { id: 0, uid: 1, x: -2, y: 1.75 }), makeRtUnit(fWall, 'a', { id: 1, uid: 2, rowIndex: 1, x: -2, y: 1.75 })];
    const kiteIdle = { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false };
    runPhase5MoveAndSeparate([u0, u1], new SpatialGrid(1.5, 16), createSteeringScratch(16), kiteIdle, { ...kiteIdle }, 0.25, 0.05, 0.05, () => undefined, hw);
    expect([u0.x !== u1.x, Math.abs(u0.y) <= 1.75 + 1e-6, Math.abs(u1.y) <= 1.75 + 1e-6]).toEqual([true, true, true]);
  });

  const tatarHca = [resRow(474, 'Tatars', 10)];
  const georgMon = [resRow(1805, 'Georgians', 10)];
  const [mTatar, mGeorg] = [civMods('Tatars'), civMods('Georgians')];

  it.each([
    ['standard/open', 'standard', 'open', false],
    ['staggered/open', 'staggered', 'open', false],
    ['standard/chokepoint', 'standard', 'chokepoint', false],
    ['standard/chokepoint+kite', 'standard', 'chokepoint', true],
  ] as const)('A<->B mirror symmetry %s', (_label, formation, terrain, kite) => {
    const r1 = mustOk(runSim2d({ a: tatarHca, b: georgMon, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, elevation: 'a', elevationModifiers: { a: mTatar, b: mGeorg }, formation, terrain, ...(kite ? { kite: { a: true } } : {}) } }));
    const r2 = mustOk(runSim2d({ a: georgMon, b: tatarHca, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, elevation: 'b', elevationModifiers: { a: mGeorg, b: mTatar }, formation, terrain, ...(kite ? { kite: { b: true } } : {}) } }));
    const mirrorWinner = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
    expect([r2.summary.winner, r2.summary.duration, r2.summary.a.total.alive, r2.summary.b.total.alive]).toEqual([mirrorWinner, r1.summary.duration, r1.summary.b.total.alive, r1.summary.a.total.alive]);
    expect(r2.summary.a.total.hp).toBeCloseTo(r1.summary.b.total.hp, 6);
    expect(r2.summary.b.total.hp).toBeCloseTo(r1.summary.a.total.hp, 6);
    expect(r2.summary.a.total.damageDealt).toBeCloseTo(r1.summary.b.total.damageDealt, 6);
    expect(r2.summary.b.total.damageDealt).toBeCloseTo(r1.summary.a.total.damageDealt, 6);
  });

  it('forwards elevation, modifiers, formation & terrain in runSim2dBatch identically to single runSim2d', () => {
    const [a, b] = [[resRow(474, 'Tatars', 8)], [resRow(492, 'Britons', 8)]];
    const envOpts: Omit<Sim2dOptions, 'seed' | 'recordReplay'> = { elevation: 'a', elevationModifiers: { a: mTatar }, terrain: 'chokepoint' };
    const batch = runSim2dBatch({ a, b, baseSeed: SIM2D_DEFAULT_SEED, runs: 3, options: envOpts });
    expect(batch.status).toBe('ok');
    if (batch.status !== 'ok') return;
    const s0 = batch.batch.samples[0]!;
    const single = mustOk(runSim2d({ a, b, options: { ...envOpts, seed: s0.seed, recordReplay: false } }));
    expect([s0.winner, s0.duration, s0.aAlive, s0.bAlive, s0.aHp]).toEqual([single.summary.winner, single.summary.duration, single.summary.a.total.alive, single.summary.b.total.alive, single.summary.a.total.hp]);
  });
});
