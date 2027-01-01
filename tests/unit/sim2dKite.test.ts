import { describe, expect, it } from 'vitest';
import { RETREAT_CAP } from '../../src/domain/contactKite';
import type { Fighter } from '../../src/domain/duelFighter';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_TICK_DT, type Sim2dRowInput, type Sim2dRuntimeUnit } from '../../src/domain/sim2d';
import { computeChaseFireStopDist, computeRetreatThreatDist, type ChaseEnemyKiteSnapshot } from '../../src/domain/sim2d/kitePolicy';
import { makeRtUnit, mustOk, resRow, synthFighter } from './helpers/sim2dFixtures';
import { runIssue2036KiteScenarios } from './sim2dWindupProbes';

const row = resRow;
const runKite = (a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[], kite?: { a?: boolean; b?: boolean }, seed = SIM2D_DEFAULT_SEED, recordReplay = false) =>
  mustOk(runSim2d({ a, b, options: { seed, recordReplay, ...(kite ? { kite } : {}) } }));

const makeUnit = (overrides: Partial<Fighter> = {}, side: 'a' | 'b' = 'a'): Sim2dRuntimeUnit => {
  const baseContact = { ...synthFighter().contact!, speed: 1.5, attackDelaySeconds: 0.9, projectileSpeed: 7.0, ballistics: true };
  return makeRtUnit(
    { name: 'SynthRanged', hp: 60, attack: { 穿刺: 10 }, rof: 2.0, acc: 1, ranged: true, rng: 7, cost: { Wood: 25, Gold: 45 }, ...overrides, contact: { ...baseContact, ...overrides.contact } },
    side,
    { battleSeed: SIM2D_DEFAULT_SEED },
  );
};

describe('kitePolicy pure boundary guards', () => {
  const activeSnap: ChaseEnemyKiteSnapshot = { enabled: true, prevTriggered: true, capHit: false, hasMeleeFront: false };
  const untriggeredSnap: ChaseEnemyKiteSnapshot = { enabled: true, prevTriggered: false, capHit: false, hasMeleeFront: false };
  const disabledSnap: ChaseEnemyKiteSnapshot = { enabled: false, prevTriggered: false, capHit: false, hasMeleeFront: false };

  it('returns raw rng when enemy kite is inactive, capHit, melee-screened, or zero speed', () => {
    const u = makeUnit();
    const target = makeUnit({ contact: { ...makeUnit().fighter.contact!, speed: 0.96 } }, 'b');
    expect([
      computeChaseFireStopDist(u, target, disabledSnap, SIM2D_TICK_DT),
      computeChaseFireStopDist(u, target, { ...activeSnap, capHit: true }, SIM2D_TICK_DT),
      computeChaseFireStopDist(u, target, { ...activeSnap, hasMeleeFront: true }, SIM2D_TICK_DT),
      computeChaseFireStopDist(u, makeUnit({ contact: { ...makeUnit().fighter.contact!, speed: 0 } }, 'b'), activeSnap, SIM2D_TICK_DT),
    ]).toEqual([7, 7, 7, 7]);
  });

  it('enforces early exit for long-range untriggered, splash/passThrough/minRange/speed-ratio guards & minRange>rng clamp', () => {
    const slowTarget = makeUnit({ rng: 8, contact: { ...makeUnit().fighter.contact!, speed: 0.96 } }, 'b');
    const c = makeUnit().fighter.contact!;
    const stopBlind = computeChaseFireStopDist(makeUnit({ rng: 8, contact: { ...c, speed: 1.5, minRange: 1, attackDelaySeconds: 0.9, ballistics: false } }), slowTarget, activeSnap, SIM2D_TICK_DT);
    const stopMalformed = computeChaseFireStopDist(makeUnit({ rng: 2, contact: { ...c, speed: 1.5, minRange: 3, attackDelaySeconds: 0.9 } }), slowTarget, activeSnap, SIM2D_TICK_DT);
    expect([
      computeChaseFireStopDist(makeUnit({ rng: 12, contact: { ...c, speed: 1.3, ballistics: false } }), slowTarget, untriggeredSnap, SIM2D_TICK_DT),
      computeChaseFireStopDist(makeUnit({ rng: 8, rangedSplash: { radius: 0.5, damage: 1 }, contact: { ...c, speed: 1.4, attackDelaySeconds: 0.2, ballistics: false } }), slowTarget, activeSnap, SIM2D_TICK_DT) > 7.5,
      computeChaseFireStopDist(makeUnit({ rng: 6, passThrough: { ratio: 0.5 }, contact: { ...c, speed: 1.3, attackDelaySeconds: 0.2, ballistics: false } }), slowTarget, activeSnap, SIM2D_TICK_DT) > 5.5,
      computeChaseFireStopDist(makeUnit({ rng: 7, contact: { ...c, speed: 1.056, attackDelaySeconds: 0.4, ballistics: false } }), slowTarget, activeSnap, SIM2D_TICK_DT) > 6.5,
      stopBlind >= 1.25 && stopBlind > 7.0,
      stopMalformed >= 0 && stopMalformed <= 2,
    ]).toEqual([12, true, true, true, true, true]);
  });

  it('keeps computeRetreatThreatDist bounded by u.fighter.rng and monotonic in melee speed ratio', () => {
    const c = makeUnit().fighter.contact!;
    const melee = makeUnit({ ranged: false, rng: 0, contact: { ...c, speed: 1.05 } }, 'b');
    const [tSlow, tMid, tFast] = [0.96, 1.12, 1.54].map((speed) => computeRetreatThreatDist(makeUnit({ rng: 11, rof: 2.0, contact: { ...c, speed } }), melee));
    expect([tSlow! <= 11, tSlow! > tMid!, tMid! > tFast!]).toEqual([true, true, true]);
  });
});

describe('Defect A (slow kite windup cancel) & counter-example regressions', () => {
  it('fixes 1v1 pure matchup and B1/B2/B3 high-delay chasing benchmarks', () => {
    const one = runKite([row(492, 'Ethiopians', 1)], [row(474, 'Japanese', 1)], { a: true });
    const b1 = runKite([row(492, 'Ethiopians', 42)], [row(474, 'Japanese', 30)], { a: true });
    const b2 = runKite([row(474, 'Japanese', 30)], [row(492, 'Britons', 42)], { b: true });
    const b3Batch = runSim2dBatch({ a: [row(1015, 'Malians', 33)], b: [row(6, 'Japanese', 50)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { b: true } } });
    expect([
      one.summary.winner, one.summary.b.rows[0]!.shotsFired >= 5, one.summary.b.total.hp > 0,
      b1.summary.b.rows[0]!.shotsFired >= 200, b1.summary.a.total.alive < 22,
      b2.summary.winner, b2.summary.a.rows[0]!.shotsFired >= 220, b2.summary.a.rows[0]!.shotsHit >= 180,
    ]).toEqual(['b', true, true, true, true, 'a', true, true]);
    expect(b3Batch.status).toBe('ok');
    if (b3Batch.status === 'ok') expect([b3Batch.batch.aWins, b3Batch.batch.runs, b3Batch.batch.requestedRuns, b3Batch.batch.deterministic]).toEqual([1, 1, 10, true]);
  });

  it('prevents counter-example regressions (BBC, Cannon Galleon, Chakram, Bohemian HC) and preserves Throwing Axeman & minRange', () => {
    const bbc = runKite([row(36, 'Teutons', 10)], [row(542, 'Bulgarians', 15)], { b: true });
    const cg = runKite([row(420, 'Turks', 10)], [row(492, 'Ethiopians', 30)], { b: true });
    const chk = runKite([row(1743, 'Gurjaras', 30)], [row(6, 'Japanese', 50)], { b: true });
    const bhc = runKite([row(5, 'Bohemians', 25)], [row(492, 'Ethiopians', 40)], { b: true });
    const tax45 = runKite([row(531, 'Franks', 30)], [row(6, 'Japanese', 45)], { b: true });
    const tax30 = runKite([row(531, 'Franks', 30)], [row(6, 'Japanese', 30)], { b: true });
    const skrChase = runKite([row(6, 'Japanese', 20)], [row(492, 'Ethiopians', 20)], { b: true });
    const slingKite = runKite([row(185, 'Incas', 20)], [row(567, 'Japanese', 20)], { a: true });
    expect([
      bbc.summary.winner, bbc.summary.a.total.alive >= 8, bbc.summary.a.rows[0]!.shotsFired >= 15,
      cg.summary.winner, cg.summary.a.total.alive >= 6,
      chk.summary.winner, chk.summary.a.rows[0]!.shotsFired >= 180, chk.summary.a.rows[0]!.shotsHit / chk.summary.a.rows[0]!.shotsFired >= 0.85,
      bhc.summary.a.rows[0]!.shotsFired >= 25,
      tax45.summary.a.rows[0]!.shotsFired >= 70, tax45.summary.a.rows[0]!.shotsHit / tax45.summary.a.rows[0]!.shotsFired >= 0.7,
      tax30.summary.winner, tax30.summary.a.rows[0]!.shotsHit >= 100,
      skrChase.summary.winner, skrChase.summary.a.rows[0]!.shotsFired >= 130,
      slingKite.summary.winner, slingKite.summary.a.kite.triggered,
    ]).toEqual(['a', true, true, 'a', true, 'b', true, true, true, true, true, 'a', true, 'a', true, 'a', true]);
  });
});

describe('Defect B (rational retreat), anti-regression, contracts, symmetry & perf', () => {
  it.each([
    ['B4n Huns HCA 30v40', [row(474, 'Huns', 30, 'c')], [row(567, 'Japanese', 40, 'c')], 'a', false, null],
    ['B4w Huns HCA 36v41', [row(474, 'Huns', 36, 'c')], [row(567, 'Japanese', 41, 'c')], 'a', false, null],
    ['B4t Huns HCA 34v42', [row(474, 'Huns', 34, 'c')], [row(567, 'Japanese', 42, 'c')], 'a', false, null],
    ['B5 Poles HCC 28v45', [row(2701, 'Poles', 28)], [row(359, 'Franks', 45)], 'a', null, null],
    ['E1 42v42 Brit Arb', [row(492, 'Britons', 42)], [row(567, 'Japanese', 42)], 'a', false, null],
    ['E1 35v38 Brit Arb', [row(492, 'Britons', 35)], [row(567, 'Japanese', 38)], 'a', false, null],
    ['Mix 5 Hussar+15 HCA vs 20 Champ', [row(441, 'Huns', 5), row(474, 'Huns', 15)], [row(567, 'Japanese', 20)], 'a', false, true],
    ['Vietnamese Rattan 30v35', [row(1131, 'Vietnamese', 30)], [row(567, 'Japanese', 35)], 'a', null, null],
  ] as const)('flips %s without premature cap burn', (_label, a, b, winner, expectCapHit, expectTriggered) => {
    const stand = runKite(a, b);
    const r = runKite(a, b, { a: true });
    expect(r.summary.winner).toBe(winner);
    expect(r.summary.a.total.damageDealt).toBeGreaterThan(stand.summary.a.total.damageDealt);
    expect(r.summary.b.total.lost).toBeGreaterThan(stand.summary.b.total.lost);
    if (expectCapHit !== null) expect(r.summary.a.kite.capHit).toBe(expectCapHit);
    if (expectTriggered !== null) expect(r.summary.a.kite.triggered).toBe(expectTriggered);
  });

  it.each([
    ['B4n Huns HCA 30v45', [row(474, 'Huns', 30, 'c')], [row(567, 'Japanese', 45, 'c')]],
    ['B4w Huns HCA 36v41', [row(474, 'Huns', 36, 'c')], [row(567, 'Japanese', 41, 'c')]],
    ['B4t Huns HCA 34v42', [row(474, 'Huns', 34, 'c')], [row(567, 'Japanese', 42, 'c')]],
    ['B5 Poles HCC 28v50', [row(2701, 'Poles', 28)], [row(359, 'Franks', 50)]],
    ['E1 42v42 Brit Arb', [row(492, 'Britons', 42)], [row(567, 'Japanese', 42)]],
    ['E1 35v40 Brit Arb', [row(492, 'Britons', 35)], [row(567, 'Japanese', 40)]],
    ['Mix 5 Hussar+15 HCA vs 22 Champ', [row(441, 'Huns', 5), row(474, 'Huns', 15)], [row(567, 'Japanese', 22)]],
    ['Vietnamese Rattan 30v40', [row(1131, 'Vietnamese', 30)], [row(567, 'Japanese', 40)]],
  ] as const)('keeps strong net kite gain on historical matchup %s (>=600 dmg, >=10 kills)', (_label, a, b) => {
    const stand = runKite(a, b);
    const kite = runKite(a, b, { a: true });
    expect(kite.summary.a.total.damageDealt - stand.summary.a.total.damageDealt).toBeGreaterThanOrEqual(600);
    expect(kite.summary.b.total.lost - stand.summary.b.total.lost).toBeGreaterThanOrEqual(10);
  });

  it('keeps E1 30v40 cap-hit decisive & batch zero incomplete, heavy-cav anti-regression, cap/uncap & dual-kite disengaged', () => {
    const e1 = runKite([row(492, 'Britons', 30)], [row(567, 'Japanese', 40)], { a: true });
    const e1Batch = runSim2dBatch({ a: [row(492, 'Britons', 30)], b: [row(567, 'Japanese', 40)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });
    const reg1 = runKite([row(474, 'Huns', 30)], [row(569, 'Franks', 22)], { a: true });
    const stand2a = runKite([row(492, 'Italians', 40)], [row(569, 'Franks', 20)]);
    const kite2a = runKite([row(492, 'Italians', 40)], [row(569, 'Franks', 20)], { a: true });
    const kite2a25 = runKite([row(492, 'Italians', 40)], [row(569, 'Franks', 25)], { a: true });
    const cap = runKite([row(474, 'Magyars', 15)], [row(554, 'Teutons', 30)], { a: true });
    const uncap = runKite([row(2701, 'Franks', 12)], [row(359, 'Franks', 16)], { a: true });
    expect([
      e1.summary.status, e1.summary.a.kite.capHit, e1Batch.status === 'ok' && e1Batch.batch.incomplete === 0,
      reg1.summary.winner, (reg1.summary.keyTimes.meleeContactAt ?? 99) < 20,
      kite2a.summary.winner, kite2a.summary.a.kite.triggered, kite2a.summary.a.total.damageDealt > stand2a.summary.a.total.damageDealt,
      kite2a25.summary.winner, kite2a25.summary.a.kite.triggered, kite2a25.summary.b.total.alive >= 10,
      cap.summary.a.kite.capHit, cap.summary.a.kite.retreated,
      uncap.summary.a.kite.triggered, uncap.summary.a.kite.capHit,
    ]).toEqual(['win', true, true, 'b', true, 'b', true, true, 'b', true, true, true, RETREAT_CAP, true, false]);

    for (const [a, b] of [
      [[row(492, 'Italians', 5)], [row(492, 'Italians', 5)]],
      [[row(474, 'Magyars', 20)], [row(492, 'Britons', 30)]],
      [[row(1015, 'Malians', 10)], [row(492, 'Britons', 10)]],
    ] as const) {
      expect(runKite(a, b, { a: true, b: true }).summary.status).toBe('disengaged');
    }
  });

  it.each([
    ['Eth Arb 1v1 JP HCA', [row(492, 'Ethiopians', 1)], [row(474, 'Japanese', 1)], true, false],
    ['Eth Arb 42v30 JP HCA', [row(492, 'Ethiopians', 42)], [row(474, 'Japanese', 30)], true, false],
    ['Gbeto 33v50 Skirm', [row(1015, 'Malians', 33)], [row(6, 'Japanese', 50)], false, true],
    ['Huns HCA 30v45 Champ', [row(474, 'Huns', 30, 'c')], [row(567, 'Japanese', 45, 'c')], true, false],
    ['Teuton BBC 10v15 Scorp', [row(36, 'Teutons', 10)], [row(542, 'Bulgarians', 15)], false, true],
    ['Turk CG 10v30 Arb', [row(420, 'Turks', 10)], [row(492, 'Ethiopians', 30)], false, true],
    ['Dual-kite HCA 20v30 Arb', [row(474, 'Magyars', 20)], [row(492, 'Britons', 30)], true, true],
  ] as const)('A<->B mirror symmetry: %s', (_label, a, b, ka, kb) => {
    const r1 = runKite(a, b, { a: ka, b: kb });
    const r2 = runKite(b, a, { a: kb, b: ka });
    expect(Math.max(
      Math.abs(r1.summary.duration - r2.summary.duration), Math.abs(r1.summary.a.total.hp - r2.summary.b.total.hp),
      Math.abs(r1.summary.b.total.hp - r2.summary.a.total.hp), Math.abs(r1.summary.a.kite.retreated - r2.summary.b.kite.retreated),
    )).toBeLessThan(1e-9);
  });

  it('keeps 60v60 kite deterministic & within compute/replay byte budget', () => {
    const [r60a, r60b] = [
      runKite([row(474, 'Huns', 60, 'c')], [row(567, 'Japanese', 60, 'c')], { a: true }, SIM2D_DEFAULT_SEED, true),
      runKite([row(474, 'Huns', 60, 'c')], [row(567, 'Japanese', 60, 'c')], { a: true }, SIM2D_DEFAULT_SEED, true),
    ];
    const rep = r60a.replay!;
    const bytes = rep.times.byteLength + rep.unitFrames.byteLength + rep.rowAlive.byteLength + rep.rowHp.byteLength +
      rep.projFrameOffsets.byteLength + rep.projectiles.byteLength + rep.effectFrameOffsets.byteLength + rep.effects.byteLength;
    expect([r60a.summary.duration, Array.from(rep.unitFrames), Math.min(r60a.summary.computeMs, r60b.summary.computeMs) <= 1500, bytes <= 3.85 * 1024 * 1024]).toEqual([
      r60b.summary.duration, Array.from(r60b.replay!.unitFrames), true, true,
    ]);
  });
});

describe('zero disengaged deadlock on seed=1205738673, 10-run batch & M1-M4 melee-vs-kite recovery', () => {
  it('eliminates 163.55s disengaged deadlock, restores 10-run batches, controls & mirror symmetry', () => {
    const [tupi40, jpChamp42] = [[row(185, 'Tupi', 40)], [row(567, 'Japanese', 42)]];
    const repro = runKite(tupi40, jpChamp42, { a: true }, 1205738673);
    const batch = runSim2dBatch({ a: tupi40, b: jpChamp42, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });
    const palBatch = runSim2dBatch({ a: tupi40, b: [row(569, 'Franks', 22)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });
    const mixBatch = runSim2dBatch({ a: [row(359, 'Tupi', 10), row(185, 'Tupi', 30)], b: jpChamp42, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });
    const [ka0, oneVOne, r2] = [
      runKite(tupi40, jpChamp42), runKite([row(185, 'Tupi', 1)], [row(567, 'Japanese', 1)], { a: true }),
      runKite(jpChamp42, tupi40, { b: true }, 1205738673),
    ];
    expect([
      repro.summary.status, repro.summary.winner, repro.summary.duration < 90,
      batch.status === 'ok' && batch.batch.incomplete === 0 && batch.batch.duration.max < 90,
      palBatch.status === 'ok' && palBatch.batch.bWins === 10 && palBatch.batch.incomplete === 0 && palBatch.batch.duration.max < 60,
      mixBatch.status === 'ok' && mixBatch.batch.incomplete === 0 && mixBatch.batch.duration.max < 90,
      ka0.summary.winner, oneVOne.summary.winner,
      Math.max(Math.abs(repro.summary.duration - r2.summary.duration), Math.abs(repro.summary.a.total.hp - r2.summary.b.total.hp), Math.abs(repro.summary.b.total.hp - r2.summary.a.total.hp), Math.abs(repro.summary.a.kite.retreated - r2.summary.b.kite.retreated)) < 1e-9,
    ]).toEqual(['win', 'b', true, true, true, true, 'b', 'b', true]);
  });

  it('recovers M1-M4 heavy cavalry vs kiting ranged (default seed & 10-run batch), Eagle control & M1/M4 symmetry', () => {
    const res = runIssue2036KiteScenarios();
    const det = { runs: 1, requestedRuns: 10, deterministic: true };
    const stoch = { runs: 10, requestedRuns: 10, deterministic: false };
    expect([res.m1Winner, res.m1BatchBWins, res.m2Winner, res.m2BatchBWins, res.m3Winner, res.m3BatchBWins, res.m4Winner, res.m4BatchAWins, res.eagleCtrlBWins]).toEqual([
      'b', 1, 'b', 1, 'b', 10, 'a', 10, 10,
    ]);
    expect(res.batchMeta).toEqual([det, det, stoch, stoch, stoch]);
    expect(Math.max(res.m1MaxErr, res.m4MaxErr)).toBeLessThan(1e-9);
  }, 60_000);
});
