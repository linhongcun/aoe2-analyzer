import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { BALLISTICS_TECH_ID, isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  checkSim2dEligibility, runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_EFFECT_KIND,
  SIM2D_MAX_PER_SIDE, SIM2D_PROJ_KIND, SIM2D_UNIT_STATE, type Sim2dHook, type Sim2dInput,
} from '../../src/domain/sim2d';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { mustOk } from './helpers/sim2dFixtures';
import {
  makeCivFighter, makeSynth, replayByteSize, row, runBatchTelemetry, runNoRep, runPassThroughSpy, runPhase4OverkillProbe,
} from './sim2dFixtures';
import { runWindupCancelStateMachineProbes, runWindupCatalogCensus } from './sim2dWindupProbes';

describe('sim2d AC-1: .dat passthrough, subform projection & melee multi-projectiles', () => {
  it('projects outlineRadiusX/Y & projectileSpeed on subforms and guards ballistics & firstHitDelay', () => {
    const konnik = CORE.unitById[1225]!;
    const chariot = CORE.unitById[1962]!;
    const withBal = new Set([BALLISTICS_TECH_ID]);
    const pal = makeCivFighter(569, 'Franks', 4);
    expect([
      konnik.outlineRadiusX, projectSubformUnit(konnik, konnik.form!).outlineRadiusX, projectSubformUnit(konnik, konnik.form!).projectileSpeed,
      chariot.projectileSpeed, projectSubformUnit(chariot, chariot.form!).projectileSpeed, projectSubformUnit(chariot, chariot.form!).outlineRadiusX,
      CORE.unitById[331]!.projectileSpeed,
      ...[492, 474, 542, 280, 588, 36].map((id) => isBallisticsActiveForUnit(id, withBal)),
      isBallisticsActiveForUnit(492, []), pal.contact?.firstHitDelay, pal.contact?.radiusX, pal.contact?.outlineRadiusX,
    ]).toEqual([0.4, 0.2, undefined, 8, 8, 0.8, 3.5, true, true, true, false, false, false, false, 0, 0.25, 0.4]);
    expect(pal.contact?.attackDelaySeconds).toBeCloseTo(0.671667, 5);

    const hulk = makeCivFighter(2626, 'Spanish', 2, { techMode: 'none' });
    const res = mustOk(runSim2d({ a: [row(2626, 1, hulk)], b: [row(999, 1, makeSynth({ name: 'Target', hp: 1000, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, rof: 100 }))], options: { maxTime: 3.0, recordReplay: false } }));
    expect([hulk.ranged, hulk.projectiles, res.summary.a.rows[0]!.shotsFired >= 3, res.summary.a.total.damageDealt >= 18]).toEqual([false, 3, true, true]);
  });
});

describe('sim2d AC-2: determinism, strict mirror symmetry & Float64 end-frame invariants', () => {
  it('produces bit-identical replays, exact A<->B mirror symmetry, 30v30 draw & coincident separation symmetry', () => {
    const [pal, halb] = [makeCivFighter(569, 'Franks', 4), makeCivFighter(359, 'Bulgarians', 4)];
    const [r1, r2, swapped] = [
      mustOk(runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)], options: { seed: SIM2D_DEFAULT_SEED } })),
      mustOk(runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)], options: { seed: SIM2D_DEFAULT_SEED } })),
      mustOk(runSim2d({ a: [row(359, 27, halb)], b: [row(569, 17, pal)], options: { seed: SIM2D_DEFAULT_SEED } })),
    ];
    const rep = r1.replay!;
    const last = rep.frameCount - 1;
    expect([
      r1.summary.winner, r1.summary.duration, r1.summary.a.total.hp, swapped.summary.winner, swapped.summary.b.total.alive,
      rep.times[0], rep.times[last], rep.rowAlive[last * 2], rep.rowAlive[last * 2 + 1], rep.rowHp[last * 2], rep.rowHp[last * 2 + 1],
    ]).toEqual([
      r2.summary.winner, r2.summary.duration, r2.summary.a.total.hp, 'b', r1.summary.a.total.alive,
      0, r1.summary.duration, r1.summary.a.rows[0]!.alive, r1.summary.b.rows[0]!.alive, r1.summary.a.rows[0]!.hp, r1.summary.b.rows[0]!.hp,
    ]);
    expect([Array.from(rep.times), Array.from(rep.unitFrames), Array.from(rep.rowHp)]).toEqual([
      Array.from(r2.replay!.times), Array.from(r2.replay!.unitFrames), Array.from(r2.replay!.rowHp),
    ]);
    expect([Math.abs(r1.summary.duration - swapped.summary.duration) < 1e-9, Math.abs(r1.summary.a.total.hp - swapped.summary.b.total.hp) < 1e-9]).toEqual([true, true]);

    const knt = makeCivFighter(38, 'Spanish', 3);
    const draw30 = mustOk(runNoRep([row(38, 30, knt)], [row(38, 30, knt)]));
    const lan = mustOk(runNoRep([row(38, 20, knt)], [row(38, 10, knt)]));
    const effSurvivors = lan.summary.a.total.hp / knt.hp;
    const spawner: Sim2dHook = {
      id: 'coincident-spawn',
      onSpawn(hCtx, u) { if (!u.isDynamicSpawn && u.slotInRow === 0) hCtx.spawnUnit({ side: u.side, rowIndex: 0, uid: u.uid, fighter: u.fighter, x: u.x, y: u.y }); },
    };
    const co = mustOk(runSim2d({ a: [row(38, 1, knt)], b: [row(38, 1, knt)], options: { recordReplay: false } }, { hooks: [spawner] }));
    expect([draw30.summary.status, draw30.summary.winner, draw30.summary.a.total.alive, draw30.summary.b.total.alive, lan.summary.winner, effSurvivors >= 13.0 && effSurvivors <= 17.5, co.summary.status]).toEqual([
      'draw', 'draw', 0, 0, 'a', true, 'draw',
    ]);
  });
});

describe('sim2d AC-3: 1v1 exact hard gates, 3-tier projectiles, AOE, FF & hooks', () => {
  const pal = makeCivFighter(569, 'Franks', 4);
  const itArb = makeCivFighter(492, 'Italians', 4, { ballistics: true });

  it.each([
    ['6a Franks Pal vs Bulg Halb', 569, pal, 359, makeCivFighter(359, 'Bulgarians', 4), 'a', 118],
    ['6b Spanish Knt vs Pike', 38, makeCivFighter(38, 'Spanish', 3), 358, makeCivFighter(358, 'Spanish', 3), 'a', 24],
    ['6c-gen Franks Pal vs Sp Champ', 569, pal, 567, makeCivFighter(567, 'Spanish', 4), 'a', 140],
    ['6c-jp Franks Pal vs JP Champ', 569, pal, 567, makeCivFighter(567, 'Japanese', 4), 'a', 114],
    ['6d-it Italian Arb vs Skirm', 492, itArb, 6, makeCivFighter(6, 'Italians', 4, { ballistics: true }), 'b', 11],
    ['6e Franks Pal vs It Arb', 569, pal, 492, itArb, 'a', 174],
  ] as const)('1v1 hard gate %s', (_label, ua, fa, ub, fb, winner, hp) => {
    const r = mustOk(runNoRep([row(ua, 1, fa)], [row(ub, 1, fb)]));
    expect([r.summary.winner, Math.round(winner === 'a' ? r.summary.a.total.hp : r.summary.b.total.hp)]).toEqual([winner, hp]);
  });

  it('prevents mid-windup ghost attacks and enforces 3-tier projectile collision (5c-1c, anti-tunnel, 2c-CA stray, 5b-1 passThrough)', () => {
    const slowWindup = makeSynth({ name: 'SlowRanged', hp: 10, attack: { 穿刺: 50 }, ranged: true, rng: 4, rof: 2, contact: { ...makeSynth().contact!, attackDelaySeconds: 0.8, projectileSpeed: 10 } });
    const instant = makeSynth({ name: 'FastRanged', hp: 100, attack: { 穿刺: 20 }, ranged: true, rng: 4, rof: 2, contact: { ...makeSynth().contact!, attackDelaySeconds: 0, projectileSpeed: 20 } });
    const ghost = mustOk(runNoRep([row(1, 1, slowWindup)], [row(2, 1, instant)]));
    expect([ghost.summary.winner, ghost.summary.b.total.hp, ghost.summary.a.rows[0]!.shotsFired]).toEqual(['b', 100, 0]);

    const r5c1c = mustOk(runNoRep([row(588, 3, makeCivFighter(588, 'Bulgarians', 4, { ballistics: false }))], [row(569, 6, pal)]));
    const fastSniper = makeSynth({ name: 'FastProj', hp: 50, attack: { 穿刺: 20 }, rof: 2, acc: 1, ranged: true, rng: 6, contact: { ...makeSynth().contact!, projectileSpeed: 8.0 } });
    const smallInf = makeSynth({ name: 'Inf', hp: 40, attack: { 近战: 1 }, rof: 5, contact: { ...makeSynth().contact!, speed: 0 } });
    const tunnel = mustOk(runNoRep([row(1, 1, fastSniper)], [row(2, 1, smallInf)]));
    const knt = makeCivFighter(38, 'Spanish', 3);
    const r2cTr = mustOk(runNoRep([row(39, 30, makeCivFighter(39, 'Huns', 3, { ballistics: true }))], [row(38, 15, knt)]));
    const r2cNoTr = mustOk(runNoRep([row(39, 30, makeCivFighter(39, 'Huns', 3, { ballistics: true, excludeTechIds: [437] }))], [row(38, 15, knt)]));
    const rowA = r2cNoTr.summary.a.rows[0]!;
    const r5b1 = mustOk(runNoRep([row(542, 8, makeCivFighter(542, 'Bulgarians', 4, { ballistics: true }))], [row(492, 30, itArb)]));
    expect([
      r5c1c.summary.winner, r5c1c.summary.b.total.alive >= 5, tunnel.summary.winner, tunnel.summary.a.rows[0]!.shotsHit,
      r2cTr.summary.winner, rowA.strayHits >= 40, rowA.shotsHit / Math.max(1, rowA.shotsFired) >= 0.63,
      r2cNoTr.summary.b.total.hp / knt.hp < 8.5, r5b1.summary.a.total.damageDealt > 500,
    ]).toEqual(['b', true, 'a', 2, 'a', true, true, true, true]);
  });

  it('enforces victim friendlyFireDamage, zero melee FF, stacking, mixed flank, kite & 8-hook lifecycle', () => {
    const trFf = mustOk(runSim2d({
      a: [row(553, 1, makeCivFighter(553, 'Byzantines', 4)), row(901, 2, makeSynth({ name: 'Ally', hp: 200, attack: { 近战: 1 }, rof: 100 }))],
      b: [row(902, 2, makeSynth({ name: 'Enemy', hp: 500, attack: { 近战: 1 }, rof: 100 }))],
      options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false },
    }));
    const splasherA = makeSynth({
      name: 'OnagerFF1', hp: 200, attack: { 近战: 60 }, ranged: true, rng: 8, rof: 10, rangedSplash: { radius: 3.0, damage: -20 },
      contact: { radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, speed: 4.0, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0.8, projectileSpeed: 10, blastAttackLevel: 1, friendlyFireDamage: 0.5, repeatableAttack: true },
    });
    const allyNormal = makeSynth({ name: 'Ally1', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 20.0, friendlyFireDamage: 1.0 } });
    const allyHalf = makeSynth({ name: 'AllyHalf', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 20.0, friendlyFireDamage: 0.5 } });
    const wall = makeSynth({ name: 'Wall', hp: 500, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 0 } });
    const ffFull = mustOk(runSim2d({ a: [row(1, 1, allyNormal), row(2, 1, splasherA)], b: [row(3, 1, wall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } }));
    const ffHalf = mustOk(runSim2d({ a: [row(1, 1, allyHalf), row(2, 1, { ...splasherA, contact: { ...splasherA.contact!, friendlyFireDamage: 1.0 } })], b: [row(3, 1, wall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } }));
    expect([trFf.summary.a.rows[1]!.hp, 200 - ffFull.summary.a.rows[0]!.hp, 200 - ffHalf.summary.a.rows[0]!.hp, makeCivFighter(1911, 'Jurchens', 4).contact?.friendlyFireDamage]).toEqual([400, 21, 11, 0.5]);

    const knt = makeCivFighter(38, 'Magyars', 3);
    const stand = mustOk(runNoRep([row(492, 40, itArb)], [row(569, 20, pal)]));
    const kited = mustOk(runSim2d({ a: [row(492, 40, itArb)], b: [row(569, 20, pal)], options: { kite: { a: true }, recordReplay: false } }));
    const capRes = mustOk(runSim2d({
      a: [row(1, 1, makeSynth({ name: 'Kiter', hp: 50, attack: { 穿刺: 1 }, ranged: true, rng: 6, rof: 2, contact: { ...makeSynth().contact!, speed: 2.0, projectileSpeed: 7 } }))],
      b: [row(2, 1, makeSynth({ name: 'Tank', hp: 5000, attack: { 近战: 5 }, rof: 2, contact: { ...makeSynth().contact!, speed: 1.5 } }))],
      options: { kite: { a: true }, maxTime: 80, recordReplay: false },
    }));
    const dual = mustOk(runSim2d({ a: [row(492, 5, itArb)], b: [row(492, 5, itArb)], options: { kite: { a: true, b: true }, recordReplay: false } }));
    expect([
      mustOk(runNoRep([row(1372, 34, makeCivFighter(1372, 'Mongols', 4))], [row(569, 20, pal)])).summary.winner,
      mustOk(runNoRep([row(881, 30, makeCivFighter(881, 'Incas', 4))], [row(569, 25, makeCivFighter(569, 'Spanish', 4))])).summary.winner,
      mustOk(runNoRep([row(38, 10, knt), row(24, 20, makeCivFighter(24, 'Magyars', 3, { ballistics: true }))], [row(38, 20, knt)])).summary.a.rows[1]!.alive < 17,
      kited.summary.a.kite.triggered, kited.summary.a.total.damageDealt > stand.summary.a.total.damageDealt,
      capRes.summary.a.kite.capHit, capRes.summary.a.kite.retreated, dual.summary.status,
    ]).toEqual(['a', 'a', true, true, true, true, 40, 'disengaged']);

    const fired = new Set<string>();
    let blockedOnce = false;
    const hook: Sim2dHook = {
      id: 'all-8-hooks',
      onSpawn: () => fired.add('onSpawn'), onTick: () => fired.add('onTick'),
      onPreAttack: () => { fired.add('onPreAttack'); return { flatBonusDamage: 2 }; },
      onProjectileSpawn: (hCtx, atk, proj) => {
        fired.add('onProjectileSpawn');
        if (!proj.isSecondary && atk.side === 'a') hCtx.spawnProjectile({ attackerId: atk.id, targetX: proj.landX, targetY: proj.landY, primaryTargetId: proj.primaryTargetId, flatDamage: 3, kind: SIM2D_PROJ_KIND.Secondary });
      },
      onProjectileIntercept: () => { fired.add('onProjectileIntercept'); if (!blockedOnce) { blockedOnce = true; return { action: 'block' }; } return { action: 'mitigate', multiplier: 0.5 }; },
      onHit: () => fired.add('onHit'), onDamaged: () => fired.add('onDamaged'),
      onDeath: (hCtx, victim) => {
        fired.add('onDeath');
        if (!victim.isDynamicSpawn && victim.side === 'b') {
          hCtx.spawnUnit({ side: 'b', rowIndex: 0, uid: victim.uid, fighter: makeSynth({ name: 'Dismount', hp: 20, attack: { 近战: 2 } }), x: victim.x, y: victim.y });
          hCtx.emitEffect({ kind: SIM2D_EFFECT_KIND.Dismount, x: victim.x, y: victim.y, radius: 0.4 });
        }
      },
    };
    const hk = mustOk(runSim2d({ a: [row(492, 3, itArb)], b: [row(359, 1, makeCivFighter(359, 'Bulgarians', 4))], options: { maxTime: 20 } }, { hooks: [hook] }));
    expect([hk.summary.b.rows[0]!.spawned, Array.from(fired).sort()]).toEqual([
      1, ['onDamaged', 'onDeath', 'onHit', 'onPreAttack', 'onProjectileIntercept', 'onProjectileSpawn', 'onSpawn', 'onTick'],
    ]);
  });
});

describe('sim2d AC-4: fallback eligibility matrix, batch summary & performance budget', () => {
  const pal = makeCivFighter(569, 'Franks', 4);
  const zeroSpd = makeSynth({ contact: { ...makeSynth().contact!, speed: 0 } });

  it.each([
    ['over-unit-cap', { a: [row(569, SIM2D_MAX_PER_SIDE + 1, pal)], b: [row(569, 1, pal)] }, 'over-unit-cap'],
    ['petard non-repeatable', { a: [row(440, 1, makeCivFighter(440, 'Franks', 3))], b: [row(569, 1, pal)] }, 'non-repeatable-attack'],
    ['monk non-repeatable', { a: [row(125, 1, makeCivFighter(125, 'Franks', 3))], b: [row(569, 1, pal)] }, 'non-repeatable-attack'],
    ['zero-attack', { a: [row(1, 1, makeSynth({ attack: { 近战: 0 } }))], b: [row(569, 1, pal)] }, 'non-repeatable-attack'],
    ['missing-collision', { a: [row(569, 1, { ...pal, contact: { ...pal.contact!, radiusX: undefined, radiusY: undefined } } as Fighter)], b: [row(569, 1, pal)] }, 'missing-collision'],
    ['negative attackDelay', { a: [row(569, 1, { ...pal, contact: { ...pal.contact!, attackDelaySeconds: -0.1 } } as Fighter)], b: [row(569, 1, pal)] }, 'invalid-stats'],
    ['zero projectileSpeed', { a: [row(569, 1, { ...pal, contact: { ...pal.contact!, projectileSpeed: 0 } } as Fighter)], b: [row(569, 1, pal)] }, 'invalid-stats'],
    ['all zero-speed', { a: [row(1, 1, zeroSpd)], b: [row(2, 1, zeroSpd)] }, 'zero-speed-unreachable'],
    ['mixed zero-speed eligible', { a: [row(1, 1, zeroSpd), row(2, 1, makeSynth())], b: [row(3, 1, zeroSpd)] }, undefined],
  ] as const)('eligibility: %s', (_label, input, wantReason) => {
    expect(checkSim2dEligibility(input as Sim2dInput)?.reason).toBe(wantReason);
  });

  it('meets performance budgets (30v30 <= 120ms, 60v60 <= 300ms) and aggregates runSim2dBatch', () => {
    const halb = makeCivFighter(359, 'Bulgarians', 4);
    const r1a = mustOk(runSim2d({ a: [row(569, 17, pal)], b: [row(359, 27, halb)] }));
    const sweepWins = [14, 15, 16, 17, 18, 20].map((n) => mustOk(runNoRep([row(569, n, pal)], [row(359, 27, halb)])).summary.winner);
    const r5a1 = mustOk(runNoRep([row(588, 3, makeCivFighter(588, 'Bulgarians', 4, { ballistics: false }))], [row(492, 30, makeCivFighter(492, 'Italians', 4, { ballistics: true }))]));
    const r5c2 = mustOk(runNoRep([row(542, 8, makeCivFighter(542, 'Bulgarians', 4, { ballistics: true }))], [row(569, 12, pal)]));
    const [r30, r60] = [mustOk(runSim2d({ a: [row(569, 30, pal)], b: [row(359, 30, halb)] })), mustOk(runSim2d({ a: [row(569, 60, pal)], b: [row(359, 60, halb)] }))];
    const batch = runSim2dBatch({ a: [row(569, 10, pal)], b: [row(359, 16, halb)], runs: 5, baseSeed: SIM2D_DEFAULT_SEED });
    expect([
      r1a.summary.winner, r1a.summary.a.total.alive >= 3 && r1a.summary.a.total.alive <= 11, sweepWins,
      r5a1.summary.winner, r5a1.summary.a.total.hp < 210 && r5a1.summary.duration >= 3,
      r5c2.summary.winner, r5c2.summary.b.total.alive >= 11,
      r30.summary.computeMs <= 120, r60.summary.computeMs <= 300, replayByteSize(r60.replay!) <= 3.85 * 1024 * 1024,
    ]).toEqual(['a', true, ['b', 'b', 'b', 'a', 'a', 'a'], 'a', true, 'b', true, true, true, true]);
    expect(batch.status).toBe('ok');
    if (batch.status === 'ok') {
      expect([batch.batch.deterministic, batch.batch.requestedRuns, batch.batch.runs, batch.batch.samples.length, batch.batch.aWins + batch.batch.bWins + batch.batch.draws + batch.batch.incomplete, batch.batch.aWinRate + batch.batch.bWinRate <= 1]).toEqual([
        true, 5, 1, 1, 1, true,
      ]);
    }
  });
});

describe('ranged volley focus-fire, close-range anti-self-hit & pass-through stray damage', () => {
  it('fixes synchronized volley overkill, keeps mirror symmetry & saturation firing', () => {
    const [vikArb, briArb, ethArb] = ['Vikings', 'Britons', 'Ethiopians'].map((c) => makeCivFighter(492, c, 4, { techMode: 'full' }));
    const [briLbC, ethArbC] = [makeCivFighter(530, 'Britons', 4, { techMode: 'current' }), makeCivFighter(492, 'Ethiopians', 4, { techMode: 'current' })];
    for (const n of [42, 41, 39]) expect(mustOk(runNoRep([row(492, n, vikArb!)], [row(492, n, briArb!)])).summary.winner).toBe('b');
    const lb = runBatchTelemetry([row(530, 45, briLbC)], [row(492, 49, ethArbC)], 10);
    const mir = mustOk(runNoRep([row(492, 30, briArb!)], [row(492, 30, briArb!)]));
    const [sw1, sw2] = [mustOk(runNoRep([row(492, 42, vikArb!)], [row(492, 42, briArb!)])), mustOk(runNoRep([row(492, 42, briArb!)], [row(492, 42, vikArb!)]))];
    const sat = mustOk(runNoRep([row(492, 42, briArb!)], [row(569, 1, makeCivFighter(569, 'Franks', 4))]));
    const [ra, rb] = [mir.summary.a.rows[0]!, mir.summary.b.rows[0]!];
    expect([
      runBatchTelemetry([row(492, 42, vikArb!)], [row(492, 42, briArb!)], 10).bWinRate >= 0.8,
      runBatchTelemetry([row(492, 42, ethArb!)], [row(492, 42, briArb!)], 10).bWinRate >= 0.5,
      lb.aWinRate >= 0.8 && lb.aEffHitRate >= 0.72,
      mir.summary.status, mir.summary.winner, Math.abs(mir.summary.a.total.hp - mir.summary.b.total.hp) < 1e-9,
      [ra.shotsFired, ra.shotsHit, ra.strayHits],
      Math.max(Math.abs(sw1.summary.duration - sw2.summary.duration), Math.abs(sw1.summary.b.total.hp - sw2.summary.a.total.hp)) < 1e-9,
      sw1.summary.b.rows[0]!.shotsFired, sat.summary.winner, sat.summary.a.rows[0]!.shotsFired >= 42,
    ]).toEqual([true, true, true, 'draw', 'draw', true, [rb.shotsFired, rb.shotsHit, rb.strayHits], true, sw2.summary.a.rows[0]!.shotsFired, 'a', true]);
  }, 60_000);

  it('guards close-range anti-self-hit, dense stray hits & pass-through stray ratio', () => {
    const [arambai, conq, knight] = [makeCivFighter(1126, 'Burmese', 3, { techMode: 'current' }), makeCivFighter(771, 'Spanish', 3, { techMode: 'current' }), makeCivFighter(38, 'Franks', 3, { techMode: 'current' })];
    const [bAram, bConq] = [runBatchTelemetry([row(1126, 1, arambai)], [row(38, 1, knight)], 20), runBatchTelemetry([row(771, 1, conq)], [row(38, 1, knight)], 20)];
    const grp = mustOk(runNoRep([row(1126, 30, arambai)], [row(24, 30, makeCivFighter(24, 'Vietnamese', 3, { techMode: 'current' }))]));
    const [solo, mNorm, mFloor, accPt] = [runPassThroughSpy(0, 0, 1, 6), runPassThroughSpy(0, 0, 12, 8), runPassThroughSpy(0, 18, 12, 8), runPassThroughSpy(1, 0, 12, 8)];
    const [itHc, briArb] = [makeCivFighter(5, 'Italians', 4, { techMode: 'full' }), makeCivFighter(492, 'Britons', 4, { techMode: 'full' })];
    const [rIt, rMapS, rMapB, rScorp] = [
      mustOk(runNoRep([row(5, 39, itHc)], [row(6, 50, makeCivFighter(6, 'Spanish', 4, { techMode: 'full' }))])),
      mustOk(runNoRep([row(6, 30, makeCivFighter(6, 'Mapuche', 4, { techMode: 'full' }))], [row(492, 30, briArb)])),
      mustOk(runNoRep([row(2569, 20, makeCivFighter(2569, 'Mapuche', 4, { techMode: 'full' }))], [row(492, 20, briArb)])),
      mustOk(runNoRep([row(542, 8, makeCivFighter(542, 'Bulgarians', 4, { techMode: 'full' }))], [row(492, 30, briArb)])),
    ];
    expect([
      bAram.aStray, bAram.bWins, bAram.aEffHitRate >= 0.12 && bAram.aEffHitRate <= 0.28,
      bConq.aStray, bConq.bWins >= 18, bConq.aEffHitRate >= 0.55 && bConq.aEffHitRate <= 0.75,
      grp.summary.a.rows[0]!.strayHits / grp.summary.a.rows[0]!.shotsFired >= 0.2,
      grp.summary.a.rows[0]!.shotsHit / grp.summary.a.rows[0]!.shotsFired >= 0.38,
      solo.rowA.shotsFired >= 4, solo.rowA.shotsHit, solo.rowA.strayHits, solo.bHp,
      mNorm.hits.length >= 2 && mNorm.hits.every((h) => h.isStray && Math.abs(h.damage - 3) < 1e-9),
      mNorm.rowA.strayHits === mNorm.rowA.shotsHit && mNorm.rowA.shotsHit <= mNorm.rowA.shotsFired,
      mFloor.hits.length >= 1 && mFloor.hits.every((h) => h.isStray && h.damage === 1),
      accPt.rowA.strayHits === 0 && accPt.hits.some((h) => !h.isStray && !h.isPassThrough && h.damage === 20) && accPt.hits.some((h) => !h.isStray && h.isPassThrough && Math.abs(h.damage - 3) < 1e-9),
      [rIt, rMapS, rMapB].every((r) => r.summary.a.rows[0]!.strayHits > 0), rScorp.summary.a.rows[0]!.strayHits,
      runBatchTelemetry([row(5, 1, itHc)], [row(569, 1, makeCivFighter(569, 'Franks', 4))], 20).aStray,
    ]).toEqual([0, 20, true, 0, true, true, true, true, true, 0, 0, 500, true, true, true, true, true, 0, 0]);
  });
});

describe('sim2d effective damage accounting, melee zero windup catalog & windup-cancel state machine', () => {
  it('clamps same-tick overkill without skipping hit/damaged hooks and excludes allied damage', () => {
    const { statsA, hits, damaged, deaths, victim, ally, pending } = runPhase4OverkillProbe();
    expect([statsA[0]!.damageDealt, deaths, victim.alive, victim.hp, ally.hp, pending.length]).toEqual([30, 1, false, 0, 15, 0]);
    expect([hits.map((h) => h.damage), hits.map((h) => h.appliedDamage), damaged]).toEqual([[20, 20, 20, 5], [20, 10, 0, 5], [20, 20, 20, 5]]);
  });

  it('zeroes runtime attackDelay across all 143 top-level & 6 subform melee units while preserving all ranged delays', () => {
    const c = runWindupCatalogCensus();
    expect([c.topMelee, c.topMeleeNonZero, c.formMelee, c.formMeleeNonZero, c.topRanged, c.topRangedMismatch, c.formRanged, c.formRangedMismatch]).toEqual([143, 0, 6, 0, 105, 0, 1, 0]);
    for (const key of ['879', '881', '1370', '1372', '2626', '2627', '2628', '1225->1252', '1227->1253', '1254->1252', '1255->1253']) {
      expect(c.delayByKey.get(key), key).toMatchObject({ ranged: false, runtimeDelay: 0 });
    }
    for (const key of ['1155', '829', '1015', '281', '531', '282', '556', '1741', '1743', '2708', '2709', '1962->1980']) {
      const entry = c.delayByKey.get(key);
      expect(entry && entry.ranged && entry.runtimeDelay > 0 && Math.abs(entry.runtimeDelay - entry.expected) < 1e-12, key).toBe(true);
    }
    const pal = makeCivFighter(569, 'Franks', 4);
    expect(pal.contact?.firstHitDelay).toBe(0);
    expect(pal.contact?.attackDelaySeconds).toBeCloseTo(0.671667, 5);
  });

  it('enforces windup cancel state machine invariants without ROF swallow, cycle drift, sub-tick steal or false retreat/regen', () => {
    const p = runWindupCancelStateMachineProbes();
    const idleCancel = { windupStartAt: null, windupEndAt: null, windupTargetId: -1, nextAttackStartAt: Number.NEGATIVE_INFINITY, hasAttackedBefore: false, state: SIM2D_UNIT_STATE.Idle, projCount: 0 };
    expect([
      p.phase1.firstFireAt > 1.1 && p.phase1.firstFireAt < 2.5, p.phase1.hasAttackedAfterCancel,
      p.phase2Dead, p.phase2OutOfRange, p.phase2Flash.state,
      p.cycles.nonInt.count >= 11 && Math.abs(p.cycles.nonInt.mean - 2.03) < 0.01,
      p.cycles.equalDelay.count >= 20 && Math.abs(p.cycles.equalDelay.mean - 1.0) < 1e-6,
      p.cycles.clampedDelay.count >= 20 && Math.abs(p.cycles.clampedDelay.mean - 1.0) < 1e-6,
      p.cycles.zeroDelay.count >= 12 && Math.abs(p.cycles.zeroDelay.mean - 1.93) < 0.01,
      p.firstCancel.firstFireSideEffectAt > 0, p.firstCancel.kitedBeforeFirstFire, p.firstCancel.hpBeforeFirstFire,
    ]).toEqual([true, false, idleCancel, idleCancel, SIM2D_UNIT_STATE.Attacking, true, true, true, true, true, false, 60]);
    expect(p.noSteal.windupStartAt).toBeCloseTo(3.05, 9);
    expect(p.noSteal.windupEndAt).toBeCloseTo(3.85, 9);
  });
});
