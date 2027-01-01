import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import { resolveFriendlyFireDamage } from '../../src/domain/datEffects';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { isStandardRangedBlastLevel, passesStaticRangedSplashGate } from '../../src/domain/rangedAoe';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, type Sim2dReplay } from '../../src/domain/sim2d';
import type { Resolved } from '../../src/features/duel/logic/duelSide';
import {
  buildMixedFriendlyFireResultView, buildSingleFriendlyFireResultView, collectModeledSplashNames,
  hasJurchenFriendlyFireReduction, isModeledFriendlyFireSplashUnit,
} from '../../src/features/duel/logic/friendlyFireView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { getRes, mustOk, synthFighter } from './helpers/sim2dFixtures';
import { row, runPhase4OverkillProbe } from './sim2dFixtures';

const mustResolve = (uid: number, civ: string, age: number, techs: 'f' | 'c' | number[] = 'f') => getRes(uid, civ, techs, age);
const prepBundle = (aList: readonly { r: Resolved; count: number }[], bList: readonly { r: Resolved; count: number }[]) =>
  buildSim2dSpecialBundle(ctx, aList.map(({ r, count }) => ({ resolved: r, count })), bList.map(({ r, count }) => ({ resolved: r, count })));

const runResolved = (aList: readonly { r: Resolved; count: number }[], bList: readonly { r: Resolved; count: number }[], opts?: { friendlyFireOnAllies?: boolean; seed?: number }) => {
  const bundle = prepBundle(aList, bList);
  const res = mustOk(runSim2d({
    a: bundle.a, b: bundle.b,
    options: {
      seed: opts?.seed ?? SIM2D_DEFAULT_SEED, recordReplay: false,
      ...(opts?.friendlyFireOnAllies !== undefined ? { friendlyFireOnAllies: opts.friendlyFireOnAllies } : {}),
      ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
    },
  }));
  return { summary: res.summary, bundle };
};

const runAcceptedBundle = (bundle: ReturnType<typeof prepBundle>, friendlyFireOnAllies: boolean) =>
  mustOk(runSim2d({
    a: bundle.a, b: bundle.b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, friendlyFireOnAllies, ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}) },
  }));

const finalRowState = (replay: Sim2dReplay) => {
  const rowCount = replay.aRowCount + replay.bRowCount;
  const base = (replay.frameCount - 1) * rowCount;
  return {
    alive: Array.from(replay.rowAlive.slice(base, base + rowCount)),
    hp: Array.from(replay.rowHp.slice(base, base + rowCount)),
    time: replay.times[replay.frameCount - 1]!,
    activeProjectiles: replay.projFrameOffsets[replay.frameCount]! - replay.projFrameOffsets[replay.frameCount - 1]!,
  };
};

describe('2D ranged splash friendly fire, bal∈{0,1,2} & telemetry conservation', () => {
  it('defaults friendlyFireOnAllies to true and reverses core mixed & group siege matchups vs ff=false', () => {
    const slavTechs = [47, 67, 68, 74, 75, 76, 77, 215, 377, 513, 602, 875];
    const frankTechs = [39, 67, 68, 75, 80, 81, 82];
    const slavA = [{ r: mustResolve(567, 'Slavs', 4, slavTechs), count: 30 }, { r: mustResolve(588, 'Slavs', 4, slavTechs), count: 3 }];
    const frankB = [{ r: mustResolve(569, 'Franks', 4, frankTechs), count: 30 }];

    const [defRun, onRun, offRun] = [runResolved(slavA, frankB), runResolved(slavA, frankB, { friendlyFireOnAllies: true }), runResolved(slavA, frankB, { friendlyFireOnAllies: false })];
    const [aTot, soRow] = [defRun.summary.a.total, defRun.summary.a.rows[1]!];
    const batchOn = runSim2dBatch({ a: defRun.bundle.a, b: defRun.bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { friendlyFireOnAllies: true, enabledHookIds: defRun.bundle.enabledHookIds } });
    const batchOff = runSim2dBatch({ a: defRun.bundle.a, b: defRun.bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { friendlyFireOnAllies: false, enabledHookIds: defRun.bundle.enabledHookIds } });
    expect([
      defRun.summary.winner, defRun.summary.a.total, offRun.summary.winner, offRun.summary.a.total.friendlyFireDamage, offRun.summary.a.total.friendlyFireKills,
      aTot.friendlyFireDamage > 200, aTot.friendlyFireKills >= 5, aTot.friendlyFireKills <= aTot.lost,
      soRow.friendlyFireDamage, soRow.friendlyFireKills, defRun.summary.a.rows[0]!.friendlyFireDamage,
    ]).toEqual(['b', onRun.summary.a.total, 'a', 0, 0, true, true, true, aTot.friendlyFireDamage, aTot.friendlyFireKills, 0]);
    expect(batchOn.status === 'ok' && batchOff.status === 'ok').toBe(true);
    if (batchOn.status === 'ok' && batchOff.status === 'ok') {
      expect([
        batchOn.batch.bWins, batchOff.batch.aWins,
        [batchOn.batch.runs, batchOn.batch.requestedRuns, batchOn.batch.deterministic],
        [batchOff.batch.runs, batchOff.batch.requestedRuns, batchOff.batch.deterministic],
        batchOn.batch.samples[0]!.bAlive,
      ]).toEqual([1, 1, [1, 10, true], [1, 10, true], defRun.summary.b.total.alive]);
    }

    const celtTechs = [5, 47, 67, 68, 74, 75, 76, 77, 377, 602];
    const celtA = [{ r: mustResolve(359, 'Celts', 4, celtTechs), count: 30 }, { r: mustResolve(588, 'Celts', 4, celtTechs), count: 4 }];
    const [celtOn, celtOff] = [runResolved(celtA, frankB), runResolved(celtA, frankB, { friendlyFireOnAllies: false })];
    const celt3A = [{ r: mustResolve(358, 'Celts', 3, [67, 68, 74, 76, 602]), count: 18 }, { r: mustResolve(280, 'Celts', 3, [67, 68, 74, 76, 602]), count: 4 }];
    const frank3B = [{ r: mustResolve(38, 'Franks', 3, [39, 67, 68, 81, 82]), count: 16 }];
    const [celtCastleOn, celtCastleOff] = [runResolved(celt3A, frank3B), runResolved(celt3A, frank3B, { friendlyFireOnAllies: false })];
    const grpA = [{ r: mustResolve(588, 'Slavs', 4, 'f'), count: 12 }];
    const grpB = [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 16 }];
    const [grpOn, grpOff] = [runResolved(grpA, grpB), runResolved(grpA, grpB, { friendlyFireOnAllies: false })];
    expect([
      celtOff.summary.winner, celtOn.summary.winner, celtOn.summary.a.total.friendlyFireDamage > 200,
      celtCastleOff.summary.a.total.alive > celtCastleOn.summary.a.total.alive, celtCastleOn.summary.a.total.friendlyFireDamage > 100,
      grpOff.summary.winner, grpOn.summary.winner, grpOn.summary.a.total.friendlyFireDamage > 200, grpOn.summary.a.total.friendlyFireKills > 0,
    ]).toEqual(['a', 'b', true, true, true, 'a', 'b', true, true]);
  });

  it('covers Warwolf Trebuchet (331, bal=0) FF while keeping bal=6, pass-through, melee trample & pure ranged at 0 FF', () => {
    const warwolf = mustResolve(331, 'Britons', 4, 'f');
    const wwRun = runResolved([{ r: mustResolve(359, 'Britons', 4, 'f'), count: 20 }, { r: warwolf, count: 6 }], [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 20 }]);
    const pureRanged = runResolved([{ r: mustResolve(588, 'Celts', 4, 'f'), count: 5 }], [{ r: mustResolve(492, 'Britons', 4, 'f'), count: 30 }]);
    const scorp = runResolved([{ r: mustResolve(359, 'Romans', 4, 'f'), count: 20 }, { r: mustResolve(542, 'Romans', 4, 'f'), count: 6 }], [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 20 }]);
    const cata = runResolved([{ r: mustResolve(553, 'Byzantines', 4, 'f'), count: 10 }, { r: mustResolve(359, 'Byzantines', 4, 'f'), count: 10 }], [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 15 }]);
    expect([
      [0, 1, 2, 3, 6, 11].map(isStandardRangedBlastLevel),
      warwolf.u.blastAttackLevel, isModeledFriendlyFireSplashUnit(warwolf), wwRun.summary.a.rows[1]!.friendlyFireDamage > 0,
      pureRanged.summary.winner, scorp.summary.a.total.friendlyFireDamage, cata.summary.a.total.friendlyFireDamage,
      isModeledFriendlyFireSplashUnit(mustResolve(1970, 'Wu', 4, 'f')),
    ]).toEqual([[true, true, true, false, false, false], 0, true, true, 'a', 0, 0, false]);
    expect(pureRanged.summary.a.total).toMatchObject({ alive: 5, hp: 344, friendlyFireDamage: 0, friendlyFireKills: 0 });
  });

  it('applies Jurchens -50% military FF reduction, keeps non-military at 100%, isolates 1911 Grenadier, guards Konnik & worker isolation', () => {
    const [jHalb, jIron, jBbc, jVil, jMonk, jGren, bHalb] = [
      mustResolve(359, 'Jurchens', 4), mustResolve(1908, 'Jurchens', 4), mustResolve(36, 'Jurchens', 4),
      mustResolve(83, 'Jurchens', 4), mustResolve(125, 'Jurchens', 4), mustResolve(1911, 'Jurchens', 4), mustResolve(359, 'Bohemians', 4),
    ];
    expect([
      [jHalb.friendlyFire.effective, jHalb.friendlyFire.civReduced, jHalb.F.contact?.friendlyFireDamage],
      [jIron.friendlyFire.effective, jIron.friendlyFire.civReduced], [jBbc.friendlyFire.effective, jBbc.friendlyFire.civReduced],
      [jVil.friendlyFire.effective, jVil.friendlyFire.civReduced], [jMonk.friendlyFire.effective, jMonk.friendlyFire.civReduced],
      [bHalb.friendlyFire.effective, bHalb.friendlyFire.civReduced],
      passesStaticRangedSplashGate(jGren.u, jGren.S.rof), isModeledFriendlyFireSplashUnit(jGren),
      detectUnitUnmodeled({ unit: jGren.u, civ: 'Jurchens', age: 4, selectedTechs: [] }).some((m) => m.kind === 'splash'),
    ]).toEqual([[0.5, true, 0.5], [0.5, true], [0.5, true], [1, false], [1, false], [1, false], false, false, true]);
    expect(resolveFriendlyFireDamage(CORE.unitById[1911]!, 'Jurchens', 4, [])).toMatchObject({ base: 0.5, effective: 0.25, civReduced: true, civFactor: 0.5 });

    const splasher = synthFighter({ name: 'BbcTest', hp: 200, attack: { 近战: 60 }, ranged: true, rng: 8, rof: 10, rangedSplash: { radius: 3.0, damage: -20 }, contact: { ...synthFighter().contact!, radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, speed: 4, attackDelaySeconds: 0.5, projectileSpeed: 10, blastAttackLevel: 2, friendlyFireDamage: 1 } });
    const dummyWall = synthFighter({ name: 'Wall', hp: 500, attack: { 近战: 1 }, rof: 100, contact: { ...synthFighter().contact!, speed: 0 } });
    const ffShot = (uid: number, ffd: number) => mustOk(runSim2d({ a: [row(uid, 1, synthFighter({ name: 'Ally', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...synthFighter().contact!, speed: 20, friendlyFireDamage: ffd } })), row(36, 1, splasher)], b: [row(99, 1, dummyWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } })).summary.a.total.friendlyFireDamage;
    expect([ffShot(359, jHalb.F.contact!.friendlyFireDamage!), ffShot(359, bHalb.F.contact!.friendlyFireDamage!), ffShot(83, jVil.F.contact!.friendlyFireDamage!)]).toEqual([10, 20, 20]);

    const probe = runPhase4OverkillProbe();
    const bulgRun = runResolved([{ r: mustResolve(1227, 'Bulgarians', 4), count: 20 }, { r: mustResolve(588, 'Bulgarians', 4), count: 4 }], [{ r: mustResolve(569, 'Franks', 4), count: 25 }]);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '359', qty: '20' }, { uid: '36', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] }, 'b');
    const mixRun = runResolved(mixA.rows.map((r, i) => ({ r: r.resolved!, count: i === 0 ? 20 : 4 })), [{ r: mixB.rows[0]!.resolved!, count: 20 }]);
    const mixView = buildMixedFriendlyFireResultView(mixRun.summary, mixA, mixB);
    expect([
      probe.statsA[0]!.damageDealt, probe.statsA[0]!.friendlyFireDamage, probe.statsA[0]!.friendlyFireKills,
      bulgRun.summary.a.total.friendlyFireDamage > 0, bulgRun.summary.a.total.friendlyFireKills <= bulgRun.summary.a.total.lost,
      collectModeledSplashNames([jHalb, jBbc, jGren]), hasJurchenFriendlyFireReduction([jHalb]),
      buildSingleFriendlyFireResultView(bulgRun.summary, mustResolve(588, 'Bulgarians', 4), mustResolve(569, 'Franks', 4)).anyFriendlyFire,
      mixView.anyFriendlyFire, mixView.sides[0]?.civReduced,
    ]).toEqual([30, 5, 0, true, true, ['手推炮'], true, true, true, true]);

    const seen = new Set<string>();
    const queue = ['src/domain/sim2d/worker.ts'];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur) || !/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
      seen.add(cur);
      for (const edge of parseImports(resolvePath(cur)) as { typeOnly?: boolean; dynamic?: boolean; to?: string }[]) {
        if (!edge.typeOnly && !edge.dynamic && edge.to && !seen.has(edge.to)) queue.push(edge.to);
      }
    }
    expect([...seen].some((p) => p.includes('effects.json') || p.includes('datEffects'))).toBe(false);
  });

  it('exact mixed & Ethiopian Siege Onager tail timelines, replay row consistency & A<->B mirror symmetry', () => {
    const celtTechs = [67, 74, 602, 68, 76, 5, 47, 75, 77, 377];
    const frankPalTechs = [67, 81, 39, 68, 82, 75, 80];
    const mixA = [{ r: mustResolve(359, 'Celts', 4, celtTechs), count: 4 }, { r: mustResolve(588, 'Celts', 4, celtTechs), count: 1 }];
    const mixB = [{ r: mustResolve(569, 'Franks', 4, frankPalTechs), count: 1 }];
    const mixBundle = prepBundle(mixA, mixB);
    const [mixOn, mixOff] = [runAcceptedBundle(mixBundle, true), runAcceptedBundle(mixBundle, false)];
    const mixOnFinal = finalRowState(mixOn.replay!);
    expect(mixOn.summary).toMatchObject({ duration: 8, ticks: 160, status: 'win', winner: 'a' });
    expect(mixOn.summary.a.total).toMatchObject({ alive: 1, hp: 98, lost: 4, friendlyFireDamage: 210, friendlyFireKills: 4 });
    expect(mixOn.summary.a.total.lostCost).toMatchObject({ Food: 140, Wood: 100, total: 240 });
    expect([mixOnFinal.time, mixOnFinal.activeProjectiles, mixOnFinal.alive, mixOnFinal.hp]).toEqual([
      mixOn.summary.duration, 0,
      [...mixOn.summary.a.rows.map((r) => r.alive), ...mixOn.summary.b.rows.map((r) => r.alive)],
      [...mixOn.summary.a.rows.map((r) => r.hp), ...mixOn.summary.b.rows.map((r) => r.hp)],
    ]);
    expect(mixOff.summary).toMatchObject({ duration: 7.2, ticks: 144, status: 'win', winner: 'a' });
    expect(mixOff.summary.a.total).toMatchObject({ alive: 5, hp: 308, lost: 0, friendlyFireDamage: 0, friendlyFireKills: 0 });
    expect(mixOff.summary.a.total.lostCost.total).toBe(0);

    const batch = runSim2dBatch({ a: mixBundle.a, b: mixBundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { friendlyFireOnAllies: true, ...(mixBundle.enabledHookIds.length ? { enabledHookIds: mixBundle.enabledHookIds } : {}) } });
    expect(batch.status === 'ok' && batch.batch.samples[0]).toMatchObject({ status: 'win', winner: 'a', duration: 8, aAlive: 1, aHp: 98, aLostTotal: 240 });

    const ethA = [{ r: mustResolve(588, 'Ethiopians', 4), count: 6 }];
    for (const sc of [
      { b: [{ r: mustResolve(567, 'Franks', 4), count: 10 }], onDuration: 8.6, onTicks: 172, offDuration: 7.8, offTicks: 156 },
      { b: [{ r: mustResolve(567, 'Franks', 4), count: 25 }], onDuration: 8.55, onTicks: 171, offDuration: 7.75, offTicks: 155 },
    ] as const) {
      const bundle = prepBundle(ethA, sc.b);
      const [on, off] = [runAcceptedBundle(bundle, true), runAcceptedBundle(bundle, false)];
      const final = finalRowState(on.replay!);
      expect(on.summary).toMatchObject({ duration: sc.onDuration, ticks: sc.onTicks, status: 'win', winner: 'a' });
      expect(on.summary.a.total).toMatchObject({ alive: 4, hp: 280, lost: 2, friendlyFireDamage: 140, friendlyFireKills: 2 });
      expect(on.summary.a.total.lostCost).toMatchObject({ Wood: 320, Gold: 270, total: 590 });
      expect([final.time, final.activeProjectiles, final.alive, final.hp]).toEqual([
        on.summary.duration, 0,
        [...on.summary.a.rows.map((r) => r.alive), ...on.summary.b.rows.map((r) => r.alive)],
        [...on.summary.a.rows.map((r) => r.hp), ...on.summary.b.rows.map((r) => r.hp)],
      ]);
      expect(off.summary).toMatchObject({ duration: sc.offDuration, ticks: sc.offTicks, status: 'win', winner: 'a' });
      expect(off.summary.a.total).toMatchObject({ alive: 6, hp: 420, lost: 0, friendlyFireDamage: 0, friendlyFireKills: 0 });
    }
    const bulg = runResolved([{ r: mustResolve(588, 'Bulgarians', 4), count: 3 }], [{ r: mustResolve(492, 'Italians', 4), count: 30 }]);
    expect(bulg.summary).toMatchObject({ duration: 10.1, status: 'win', winner: 'a' });
    expect(bulg.summary.a.total).toMatchObject({ alive: 3, hp: 132, friendlyFireDamage: 0, friendlyFireKills: 0 });

    for (const [a, b] of [[mixA, mixB], [ethA, [{ r: mustResolve(567, 'Franks', 4), count: 10 }]]] as const) {
      const [fwd, mir] = [runAcceptedBundle(prepBundle(a, b), true), runAcceptedBundle(prepBundle(b, a), true)];
      expect([
        fwd.summary.winner, mir.summary.winner, fwd.summary.a.total.friendlyFireKills,
        Math.abs(fwd.summary.duration - mir.summary.duration) < 1e-9,
        Math.abs(fwd.summary.a.total.hp - mir.summary.b.total.hp) < 1e-9,
        Math.abs(fwd.summary.a.total.friendlyFireDamage - mir.summary.b.total.friendlyFireDamage) < 1e-9,
      ]).toEqual(['a', 'b', mir.summary.b.total.friendlyFireKills, true, true, true]);
    }
  });
});
