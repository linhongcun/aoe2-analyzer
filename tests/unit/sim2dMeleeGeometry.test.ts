import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { Fighter } from '../../src/domain/duelFighter';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_PHYSICS, SIM2D_TICK_DT, type Sim2dHook } from '../../src/domain/sim2d';
import { computeCombatRadius, effectiveCombatRadius } from '../../src/domain/sim2d/eligibility';
import { buildFormations, createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { combatEdgeDistance, createSteeringScratch, edgeDistance, isAboveMinRange, runPhase1Steering, type KiteSideState } from '../../src/domain/sim2d/steering';
import { simTechs } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { ctx } from './helpers';
import { mustOk, synthFighter } from './helpers/sim2dFixtures';
import { makeCivFighter, replayByteSize, row, runMatch, specItem, type BuildFighterOpts } from './sim2dFixtures';
import { runIssue2036MeleeRangedScenarios } from './sim2dWindupProbes';

const makeFighter = (uid: number, civ: string, age = 4, opts: BuildFighterOpts & { stripTrample?: boolean } = {}): Fighter => {
  const techMode = opts.techMode ?? simTechs(ctx, CORE.unitById[uid]!, civ).map((x) => x.t.id);
  const f = makeCivFighter(uid, civ, age, { ...opts, techMode });
  if (opts.stripTrample) delete f.trample;
  return f;
};
const runNR = (a: ReturnType<typeof row>[], b: ReturnType<typeof row>[], opts: Parameters<typeof runSim2d>[0]['options'] = {}, hooks?: readonly Sim2dHook[]) =>
  mustOk(runSim2d({ a, b, options: { recordReplay: false, ...opts } }, hooks ? { hooks } : undefined));

const formationWidth = (units: readonly { side: 'a' | 'b'; y: number }[], side: 'a' | 'b'): number => {
  const ys = units.filter((u) => u.side === side).map((u) => u.y);
  return Math.max(...ys) - Math.min(...ys);
};

describe('sim2d combatRadius formula, 248-unit census & minRange guard', () => {
  it.each([
    [0.2, 0.2, 0.2],
    [0.15, 0.2, 0.15 + (0.05 * 0.05) / 0.6],
    [0.25, 0.4, 0.2875],
    [0.25, 0.5, 0.25 + (0.25 * 0.25) / 0.6],
    [0.25, 0.6, 0.25 + (0.35 * 0.35) / 0.6],
    [0.45, 0.8, 0.45 + (0.35 * 0.35) / 0.6],
    [0.2, 1.0, 1.0],
    [0.4, 0.25, 0.4],
    [0.20000000298023224, 0.2, 0.20000000298023224],
  ] as const)('computeCombatRadius(%d, %d) == %d', (rColl, rOut, want) => {
    expect(computeCombatRadius(rColl, rOut)).toBeCloseTo(want, 9);
  });

  it('guards effectiveCombatRadius, minRange === 0 & 248-unit census bounds', () => {
    expect(effectiveCombatRadius(makeFighter(569, 'Franks', 4))).toBeCloseTo(0.2875, 9);
    expect([isAboveMinRange(0, -0.15), isAboveMinRange(0, -1e-3), isAboveMinRange(2, 1.5), isAboveMinRange(2, 2.0)]).toEqual([true, true, false, true]);
    expect(CORE.units.length).toBeGreaterThanOrEqual(248);
    let checked = 0;
    for (const base of CORE.units) {
      for (const u of base.form ? [base, projectSubformUnit(base, base.form)] : [base]) {
        const [rx, ry, ox, oy] = [u.collisionRadiusX, u.collisionRadiusY, u.outlineRadiusX, u.outlineRadiusY];
        if (typeof rx !== 'number' || typeof ry !== 'number' || !(rx > 0 && ry > 0)) continue;
        const rColl = Math.sqrt(rx * ry);
        const rOut = typeof ox === 'number' && typeof oy === 'number' && ox > 0 && oy > 0 ? Math.sqrt(ox * oy) : rColl;
        const combatR = computeCombatRadius(rColl, rOut);
        expect(Number.isFinite(combatR) && combatR >= rColl && combatR <= Math.max(rColl, rOut), `uid=${u.id}`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(248);
  });
});

describe('sim2d buildFormations width, mirror symmetry & mixed ordering', () => {
  it('enforces wider infantry frontlines, exact A/B mirror symmetry, 1v1 gap & mixed front/back order', () => {
    const [champ, pike, halb, pal, we, arb] = [
      makeFighter(567, 'Aztecs'), makeFighter(358, 'Poles'), makeFighter(359, 'Japanese'),
      makeFighter(569, 'Franks'), makeFighter(558, 'Persians'), makeFighter(492, 'Italians'),
    ];
    const f42 = buildFormations([row(567, 42, champ)], [row(569, 22, pal)], SIM2D_DEFAULT_SEED).units;
    const f60 = buildFormations([row(359, 60, halb)], [row(558, 13, we)], SIM2D_DEFAULT_SEED).units;
    const [w42Champ, w22Pal, w50Pike, w60Halb, w13We, w30Pal] = [
      formationWidth(f42, 'a'), formationWidth(f42, 'b'),
      formationWidth(buildFormations([row(358, 50, pike)], [row(569, 22, pal)], SIM2D_DEFAULT_SEED).units, 'a'),
      formationWidth(f60, 'a'), formationWidth(f60, 'b'),
      formationWidth(buildFormations([row(569, 30, pal)], [row(567, 60, champ)], SIM2D_DEFAULT_SEED).units, 'a'),
    ];
    for (const [actual, want] of [[w42Champ, 6.44], [w22Pal, 5.52], [w50Pike, 7.245], [w60Halb, 8.05], [w13We, 5.52], [w30Pal, 6.44]] as const) {
      expect(actual).toBeCloseTo(want, 6);
    }
    expect([w42Champ > w22Pal, w50Pike > w22Pal, w60Halb > w13We, w60Halb > w30Pal]).toEqual([true, true, true, true]);

    const f1v1 = buildFormations([row(569, 1, pal)], [row(492, 1, arb)], SIM2D_DEFAULT_SEED);
    expect([f1v1.initialGap, formationWidth(f1v1.units, 'a'), combatEdgeDistance(f1v1.units[0]!, f1v1.units[1]!) > edgeDistance(f1v1.units[0]!, f1v1.units[1]!)]).toEqual([1 + arb.rng, 0, true]);
    expect(edgeDistance(f1v1.units[0]!, f1v1.units[1]!)).toBeCloseTo(1 + arb.rng, 9);

    const sym = buildFormations([row(359, 60, halb)], [row(359, 60, halb)], SIM2D_DEFAULT_SEED);
    for (let i = 0; i < 60; i++) {
      expect(Math.abs(sym.units[i]!.x + sym.units[60 + i]!.x) < 1e-9 && Math.abs(sym.units[i]!.y - sym.units[60 + i]!.y) < 1e-9).toBe(true);
    }

    const [knt, xbow] = [makeFighter(38, 'Magyars', 3), makeFighter(24, 'Magyars', 3)];
    const mix = buildFormations([row(38, 10, knt), row(24, 20, xbow)], [row(38, 20, knt)], SIM2D_DEFAULT_SEED);
    expect(Math.min(...mix.units.filter((u) => u.side === 'a' && !u.fighter.ranged).map((u) => u.x))).toBeGreaterThan(
      Math.max(...mix.units.filter((u) => u.side === 'a' && u.fighter.ranged).map((u) => u.x)),
    );
    for (let i = 0; i < mix.units.length; i++) for (let j = i + 1; j < mix.units.length; j++) expect(combatEdgeDistance(mix.units[i]!, mix.units[j]!)).toBeGreaterThan(0);
  });
});

describe('sim2d AC-1 & AC-2: melee geometry fixes, trample contrast, 1v1 gates, monotonicity & budgets', () => {
  const [we, jpHalb, pal, sl, jpChamp, plPike, azChamp, jpSam, ww, kar, ea, eagle, khEle, spChamp, cataOn] = [
    makeFighter(558, 'Persians'), makeFighter(359, 'Japanese'), makeFighter(569, 'Franks'), makeFighter(1372, 'Mongols'),
    makeFighter(567, 'Japanese'), makeFighter(358, 'Poles'), makeFighter(567, 'Aztecs'), makeFighter(560, 'Japanese'),
    makeFighter(829, 'Koreans'), makeFighter(1125, 'Malay'), makeFighter(875, 'Bengalis'), makeFighter(752, 'Aztecs'),
    makeFighter(1134, 'Khmer'), makeFighter(567, 'Spanish'), makeFighter(553, 'Byzantines'),
  ];

  it.each([
    ['WE 13v60 JP Halb', row(558, 13, we), row(359, 60, jpHalb), 'b', 10],
    ['WE 10v40 JP Halb', row(558, 10, we), row(359, 40, jpHalb), 'b', 1],
    ['WE 11v52 JP Halb', row(558, 11, we), row(359, 52, jpHalb), 'b', 1],
    ['Pal 25v37 Steppe Lancer', row(569, 25, pal), row(1372, 37, sl), 'a', 5],
    ['Pal 30v60 JP Champ', row(569, 30, pal), row(567, 60, jpChamp), 'b', 15],
    ['Pl Pike 50v22 Pal', row(358, 50, plPike), row(569, 22, pal), 'a', 1],
    ['Az Champ 42v22 Pal', row(567, 42, azChamp), row(569, 22, pal), 'a', 1],
    ['JP Sam 40v22 Pal', row(560, 40, jpSam), row(569, 22, pal), 'a', 1],
    ['Cata 20v22 Pal', row(553, 20, cataOn), row(569, 22, pal), 'b', 10],
    ['WW 15v60 Karambit', row(829, 15, ww), row(1125, 60, kar), 'b', 20],
    ['EA 10v30 Karambit', row(875, 10, ea), row(1125, 30, kar), 'b', 1],
    ['WW 10v20 Eagle', row(829, 10, ww), row(752, 20, eagle), 'b', 1],
    ['Khmer Ele 17v42 JP Champ', row(1134, 17, khEle), row(567, 42, jpChamp), 'a', 5],
  ] as const)('matchup gate %s -> %s (minAlive>=%i)', (_label, ra, rb, winner, minAlive) => {
    const r = runNR([ra], [rb]);
    expect([r.summary.winner, (winner === 'a' ? r.summary.a.total.alive : r.summary.b.total.alive) >= minAlive]).toEqual([winner, true]);
  });

  it('calibrates Varangian/Cataphract/Khmer trample contrast, zero melee FF, rng=1 stacking & 10-run batches', () => {
    const [varang, varangNoUt] = [makeFighter(283, 'Varangians'), makeFighter(283, 'Varangians', 4, { excludeTechIds: [1473] })];
    const [cataOff, khEleNoTr] = [makeFighter(553, 'Byzantines', 4, { excludeTechIds: [61] }), makeFighter(1134, 'Khmer', 4, { stripTrample: true })];
    const [rVar, rVarOff] = [runNR([row(283, 22, varang)], [row(569, 22, pal)]), runNR([row(283, 22, varangNoUt)], [row(569, 22, pal)])];
    const [bWe, bWw] = [
      runSim2dBatch({ a: [row(558, 13, we)], b: [row(359, 60, jpHalb)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED }),
      runSim2dBatch({ a: [row(829, 15, ww)], b: [row(1125, 60, kar)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED }),
    ];
    let weSplashHits = 0;
    const rWeMirror = runNR([row(558, 10, we)], [row(558, 10, we)], {}, [{ id: 'count-melee-trample', onHit(_c, _a, _t, info) { if (info.isMelee && info.isSplash) weSplashHits++; } }]);
    const dummyAlly = synthFighter({ name: 'Ally', hp: 200, attack: { 近战: 1 }, rof: 100 });
    const rFf = runNR([row(553, 1, cataOn), row(901, 2, dummyAlly)], [row(902, 2, { ...dummyAlly, name: 'Enemy', hp: 500 })], { maxTime: 4, friendlyFireOnAllies: true });
    const [palC, bgHalbC] = [makeFighter(569, 'Franks', 4, { techMode: 'current' }), makeFighter(359, 'Bulgarians', 4, { techMode: 'current' })];
    const r20v27 = runNR([row(569, 20, palC)], [row(359, 27, bgHalbC)]);
    expect([
      Boolean(cataOn.trample), Boolean(varang.trample), varangNoUt.trample,
      rVar.summary.a.total.hp < 1000, rVarOff.summary.winner,
      rVar.summary.a.total.hp - rVar.summary.b.total.hp > rVarOff.summary.a.total.hp - rVarOff.summary.b.total.hp,
      bWe.status === 'ok' && [bWe.batch.aWins, bWe.batch.bWins, bWe.batch.runs, bWe.batch.requestedRuns, bWe.batch.deterministic],
      bWw.status === 'ok' && [bWw.batch.aWins, bWw.batch.bWins, bWw.batch.runs, bWw.batch.requestedRuns, bWw.batch.deterministic],
      r20v27.summary.winner, r20v27.summary.a.total.alive >= 8,
      runNR([row(553, 10, cataOn)], [row(567, 32, spChamp)]).summary.winner, runNR([row(553, 10, cataOff)], [row(567, 32, spChamp)]).summary.winner,
      runNR([row(1134, 10, khEle)], [row(567, 29, spChamp)]).summary.winner, runNR([row(1134, 10, khEleNoTr)], [row(567, 29, spChamp)]).summary.winner,
      rWeMirror.summary.status, weSplashHits > 0, rFf.summary.a.rows[1]!.hp,
      runNR([row(1372, 34, makeFighter(1372, 'Mongols', 4, { techMode: 'current' }))], [row(569, 20, palC)]).summary.winner,
      runNR([row(881, 30, makeFighter(881, 'Incas', 4, { techMode: 'current' }))], [row(569, 25, makeFighter(569, 'Spanish', 4, { techMode: 'current' }))]).summary.winner,
    ]).toEqual([
      true, true, undefined, true, 'b', true, [0, 1, 1, 10, true], [0, 1, 1, 10, true],
      'a', true, 'a', 'b', 'a', 'b', 'draw', true, 400, 'a', 'a',
    ]);
  });

  it('keeps 14..20 monotonic, 6 exact 1v1 gates, symmetric draws & performance/replay budgets', () => {
    const [palC, bgHalbC] = [makeFighter(569, 'Franks', 4, { techMode: 'current' }), makeFighter(359, 'Bulgarians', 4, { techMode: 'current' })];
    const results = [14, 15, 16, 17, 18, 19, 20].map((n) => runNR([row(569, n, palC)], [row(359, 27, bgHalbC)]));
    expect(results.map((r) => r.summary.winner)).toEqual(['b', 'b', 'b', 'a', 'a', 'a', 'a']);
    const netHps = results.map((r) => r.summary.a.total.hp - r.summary.b.total.hp);
    expect(results[3]!.summary.a.total.alive >= 3 && results[3]!.summary.a.total.alive <= 11).toBe(true);
    for (let i = 2; i < netHps.length; i++) expect(netHps[i]!).toBeGreaterThan(netHps[i - 2]!);
    expect(netHps[0]! < netHps[3]! && netHps[3]! < netHps[6]!).toBe(true);

    const itArb = makeFighter(492, 'Italians', 4, { techMode: 'current', ballistics: true });
    const r6e = runNR([row(569, 1, palC)], [row(492, 1, itArb)]);
    const draw22 = runNR([row(569, 22, palC)], [row(569, 22, palC)]);
    const [r30, r60] = [mustOk(runSim2d({ a: [row(569, 30, palC)], b: [row(359, 30, bgHalbC)] })), mustOk(runSim2d({ a: [row(569, 60, palC)], b: [row(359, 60, bgHalbC)] }))];
    expect([
      Math.round(runNR([row(569, 1, palC)], [row(359, 1, bgHalbC)]).summary.a.total.hp),
      Math.round(runNR([row(38, 1, makeFighter(38, 'Spanish', 3, { techMode: 'current' }))], [row(358, 1, makeFighter(358, 'Spanish', 3, { techMode: 'current' }))]).summary.a.total.hp),
      Math.round(runNR([row(569, 1, palC)], [row(567, 1, makeFighter(567, 'Spanish', 4, { techMode: 'current' }))]).summary.a.total.hp),
      Math.round(runNR([row(569, 1, palC)], [row(567, 1, makeFighter(567, 'Japanese', 4, { techMode: 'current' }))]).summary.a.total.hp),
      Math.round(runNR([row(492, 1, itArb)], [row(6, 1, makeFighter(6, 'Italians', 4, { techMode: 'current', ballistics: true }))]).summary.b.total.hp),
      Math.round(r6e.summary.a.total.hp), r6e.summary.b.rows[0]!.shotsFired >= 6,
      draw22.summary.status, draw22.summary.a.total.alive, draw22.summary.b.total.alive,
      r30.summary.computeMs <= 120, r60.summary.computeMs <= 300, replayByteSize(r60.replay!) <= 3.85 * 1024 * 1024,
    ]).toEqual([118, 24, 140, 114, 11, 174, true, 'draw', 0, 0, true, true, true]);
  });
});

describe('sim2d melee target switch, crowding retarget & M5-M7/R1/R5 recovery', () => {
  const mkIdleKite = (): KiteSideState => ({ enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false });
  const makeFixture = (enemyCoords: readonly [number, number][]) => {
    const [champ, baseArb] = [makeFighter(567, 'Japanese'), makeFighter(492, 'Britons')];
    const dummyEnemy: Fighter = { ...baseArb, contact: { ...baseArb.contact!, speed: 0 } };
    const mk = (id: number, side: 'a' | 'b', slot: number, fighter: Fighter, x: number, y: number) =>
      createRuntimeUnit({ id, side, rowIndex: 0, slotInRow: slot, uid: side === 'b' ? 567 : 492, fighter, x, y, facing: side === 'b' ? Math.PI : 0, battleSeed: 1, isDynamicSpawn: false });
    const u = mk(0, 'b', 0, champ, 0, 0);
    const enemies = enemyCoords.map(([x, y], idx) => mk(idx + 1, 'a', idx, dummyEnemy, x, y));
    const units = [u, ...enemies];
    const [grid, scratch] = [new SpatialGrid(SIM2D_PHYSICS.SPATIAL_CELL_SIZE, 16), createSteeringScratch(16)];
    const stepAt = (time: number) => {
      grid.rebuild(units);
      runPhase1Steering({ units, enemiesA: enemies, enemiesB: [u], grid, scratch, kiteA: mkIdleKite(), kiteB: mkIdleKite(), hasMeleeA: false, hasMeleeB: true, maxCombatR: 0.5, time, dt: SIM2D_TICK_DT, estimateRangedDamage: () => 0, onKiteStart: () => {} });
    };
    return { u, enemies, stepAt };
  };

  it('resets stuckTime & lastProgressDist on target switch, target loss & 2.0s crowding retarget without ping-pong', () => {
    const { u, enemies, stepAt } = makeFixture([[-0.4, 0], [-4.0, -2.0], [-4.4, 2.0]]);
    const [deadOld, e1, e2] = enemies as [typeof u, typeof u, typeof u];
    stepAt(0);
    expect([u.targetId, u.lastProgressDist < 0.1]).toEqual([deadOld.id, true]);
    deadOld.alive = false;
    u.stuckTime = 3.5;
    stepAt(SIM2D_TICK_DT);
    expect([u.targetId, u.stuckTime]).toEqual([e1.id, 0]);
    expect(u.lastProgressDist).toBeCloseTo(combatEdgeDistance(u, e1), 9);

    const startDist = combatEdgeDistance(u, e1);
    let switches = 0;
    for (let k = 2; k <= 60; k++) {
      u.x += u.vx * SIM2D_TICK_DT; u.y += u.vy * SIM2D_TICK_DT;
      const prev = u.targetId;
      stepAt(k * SIM2D_TICK_DT);
      if (u.targetId !== prev) switches++;
    }
    expect([switches, u.stuckTime, combatEdgeDistance(u, e1) < startDist - 2.0]).toEqual([0, 0, true]);

    e1.alive = false; e2.alive = false; u.stuckTime = 4.0; u.lastProgressDist = 0.05;
    stepAt(3.1);
    expect([u.targetId, u.stuckTime, u.lastProgressDist]).toEqual([-1, 0, Number.POSITIVE_INFINITY]);

    const crowd = makeFixture([[-5.0, 0], [-6.0, 0]]);
    const history: number[] = [];
    for (let tick = 0; tick < 55; tick++) {
      crowd.stepAt(tick * SIM2D_TICK_DT);
      if (tick === 41) expect([crowd.u.targetId, crowd.u.stuckTime]).toEqual([crowd.enemies[1]!.id, 0]);
      if (tick >= 41) history.push(crowd.u.targetId);
    }
    const altCount = history.slice(2).filter((v, i) => v !== history[i + 1] && v === history[i]).length;
    expect([altCount <= 1, crowd.u.stuckTime < SIM2D_PHYSICS.STUCK_RETARGET_SEC]).toEqual([true, true]);
  });

  it('recovers M5/M6/M7 melee & mixed wins, R1/R5 high-windup ranged retention & strict A<->B mirror symmetry', () => {
    const res = runIssue2036MeleeRangedScenarios();
    expect([res.m5Winner, res.m5BatchBWins, res.m6BatchBWins, res.m7Winner, res.m7BatchBWins, res.r1Winner, res.r1BatchBWins, res.r5Winner, res.r5BatchBWins]).toEqual([
      'b', 1, 1, 'b', 1, 'b', 1, 'b', 1,
    ]);
    expect(res.batchMeta).toEqual(Array.from({ length: 5 }, () => ({ runs: 1, requestedRuns: 10, deterministic: true })));
    expect([res.r1WarWagonShots >= 150, res.r5Shots >= 150, res.r5Duration < 32, res.maxMirrorErr < 1e-9]).toEqual([true, true, true, true]);
  }, 60_000);

  it('eliminates 20 Hz melee ping-pong across 20 seeds for G1/D5 Shrivamsha & G2 Frankish Paladin with mirror symmetry', () => {
    const seeds = [188329, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 42, 100, 2026, 9999] as const;
    const cases = [
      { id: 'G1/D5', a: [specItem(1753, 'Gurjaras', 18)], b: [specItem(492, 'Britons', 30)], maxDur: 35, minA: 10, checkShield: true },
      { id: 'G2', a: [specItem(569, 'Franks', 18)], b: [specItem(492, 'Britons', 30)], maxDur: 30, minA: 16, checkShield: false },
    ] as const;
    for (const c of cases) {
      let flip70Vol = 0;
      let maxMirrorErr = 0;
      for (const seed of seeds) {
        let prevTargets = new Map<number, number>();
        const spy: Sim2dHook = {
          id: 'flip70-spy',
          onBeforeTick(hCtx) {
            let aliveMeleeA = 0;
            let flips = 0;
            const nextTargets = new Map<number, number>();
            for (const u of hCtx.units) {
              if (!u.alive || u.side !== 'a' || u.fighter.ranged) continue;
              aliveMeleeA++;
              nextTargets.set(u.id, u.targetId);
              const prev = prevTargets.get(u.id);
              if (prev !== undefined && prev >= 0 && u.targetId !== prev && hCtx.units[prev]?.alive) flips++;
            }
            if (aliveMeleeA >= 2 && flips / aliveMeleeA >= 0.7) flip70Vol += flips;
            prevTargets = nextTargets;
          },
        };
        const r1 = mustOk(runMatch(c.a, c.b, { seed, recordReplay: false, runtimeHooks: [spy] }).res);
        expect([r1.summary.status, r1.summary.winner, r1.summary.duration <= c.maxDur, r1.summary.a.total.alive >= c.minA], `${c.id} seed=${seed}`).toEqual(['win', 'a', true, true]);
        if (seed === SIM2D_DEFAULT_SEED) {
          if (c.checkShield) expect((r1.summary.specialTelemetry?.a.shieldBlockedDamage ?? 0) > 0, `${c.id} shield`).toBe(true);
          const r2 = mustOk(runMatch(c.b, c.a, { seed, recordReplay: false }).res);
          maxMirrorErr = Math.max(
            maxMirrorErr,
            Math.abs(r1.summary.duration - r2.summary.duration),
            Math.abs(r1.summary.a.total.hp - r2.summary.b.total.hp),
            Math.abs(r1.summary.b.total.hp - r2.summary.a.total.hp),
          );
        }
      }
      expect([flip70Vol, maxMirrorErr < 1e-9], c.id).toEqual([0, true]);
    }
  }, 60_000);
});
