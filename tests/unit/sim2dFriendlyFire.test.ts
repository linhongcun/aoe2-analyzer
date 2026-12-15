/**
 * issue 2022：2D 引擎远程溅射友军误伤、bal∈{0,1,2}（含战狼号巨投 331）、女真 -50% .dat 实算、
 * 友伤伤害/误杀遥测守恒（含保加利亚骑兵下马防过计）及 Web Worker 零 effects.json 依赖隔离单测。
 */
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import { resolveFriendlyFireDamage } from '../../src/domain/datEffects';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { isStandardRangedBlastLevel, passesStaticRangedSplashGate } from '../../src/domain/rangedAoe';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED } from '../../src/domain/sim2d';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import {
  buildMixedFriendlyFireResultView,
  buildSingleFriendlyFireResultView,
  collectModeledSplashNames,
  hasJurchenFriendlyFireReduction,
  isModeledFriendlyFireSplashUnit,
} from '../../src/features/duel/logic/friendlyFireView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { makeSynth, row, runPhase4OverkillProbe } from './sim2dFixtures';

function mustResolve(uid: number, civ: string, age: number, techs: 'f' | 'c' | number[] = 'f'): Resolved {
  const res = resolve(ctx, CORE.unitById, { uid, civ, age, techs }, uid);
  if (isUnavail(res)) throw new Error(`unexpected unavail ${uid} ${civ}`);
  return res;
}

function prepBundle(aList: readonly { r: Resolved; count: number }[], bList: readonly { r: Resolved; count: number }[]) {
  return buildSim2dSpecialBundle(
    ctx,
    aList.map(({ r, count }) => ({ resolved: r, count })),
    bList.map(({ r, count }) => ({ resolved: r, count })),
  );
}

function runResolved(
  aList: readonly { r: Resolved; count: number }[],
  bList: readonly { r: Resolved; count: number }[],
  opts?: { friendlyFireOnAllies?: boolean; seed?: number },
) {
  const bundle = prepBundle(aList, bList);
  const res = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: opts?.seed ?? SIM2D_DEFAULT_SEED,
      recordReplay: false,
      ...(opts?.friendlyFireOnAllies !== undefined ? { friendlyFireOnAllies: opts.friendlyFireOnAllies } : {}),
      ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
    },
  });
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.message);
  return { summary: res.summary, bundle };
}

function runAcceptedBundle(bundle: ReturnType<typeof prepBundle>, friendlyFireOnAllies: boolean) {
  const res = runSim2d({
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: SIM2D_DEFAULT_SEED,
      recordReplay: true,
      friendlyFireOnAllies,
      ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
    },
  });
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.message);
  return res;
}

function finalRowState(replay: ReturnType<typeof runAcceptedBundle>['replay']) {
  expect(replay).toBeDefined();
  if (!replay) throw new Error('missing replay');
  const rowCount = replay.aRowCount + replay.bRowCount;
  const base = (replay.frameCount - 1) * rowCount;
  return {
    alive: Array.from(replay.rowAlive.slice(base, base + rowCount)),
    hp: Array.from(replay.rowHp.slice(base, base + rowCount)),
    time: replay.times[replay.frameCount - 1]!,
    activeProjectiles: replay.projFrameOffsets[replay.frameCount]! - replay.projFrameOffsets[replay.frameCount - 1]!,
  };
}

describe('issue 2022: 2D ranged splash friendly fire, bal∈{0,1,2} & telemetry conservation', () => {
  it('defaults friendlyFireOnAllies to true and reverses core mixed & group siege matchups vs ff=false', () => {
    const slavTechs = [47, 67, 68, 74, 75, 76, 77, 215, 377, 513, 602, 875];
    const frankTechs = [39, 67, 68, 75, 80, 81, 82];
    const slavA = [
      { r: mustResolve(567, 'Slavs', 4, slavTechs), count: 30 },
      { r: mustResolve(588, 'Slavs', 4, slavTechs), count: 3 },
    ];
    const frankB = [{ r: mustResolve(569, 'Franks', 4, frankTechs), count: 30 }];

    // Default (omitted friendlyFireOnAllies) equals explicit true and reverses win to B
    const defRun = runResolved(slavA, frankB);
    const onRun = runResolved(slavA, frankB, { friendlyFireOnAllies: true });
    const offRun = runResolved(slavA, frankB, { friendlyFireOnAllies: false });
    expect(defRun.summary.winner).toBe('b');
    expect(defRun.summary.a.total).toEqual(onRun.summary.a.total);
    expect(offRun.summary.winner).toBe('a');
    expect(offRun.summary.a.total.friendlyFireDamage).toBe(0);
    expect(offRun.summary.a.total.friendlyFireKills).toBe(0);

    // Friendly fire telemetry conservation & strict separation from enemy damageDealt
    const aTot = defRun.summary.a.total;
    const soRow = defRun.summary.a.rows[1]!;
    expect(aTot.friendlyFireDamage).toBeGreaterThan(200);
    expect(aTot.friendlyFireKills).toBeGreaterThanOrEqual(5);
    expect(aTot.friendlyFireKills).toBeLessThanOrEqual(aTot.lost);
    expect(soRow.friendlyFireDamage).toBe(aTot.friendlyFireDamage);
    expect(soRow.friendlyFireKills).toBe(aTot.friendlyFireKills);
    expect(defRun.summary.a.rows[0]!.friendlyFireDamage).toBe(0);

    // 10-run batch parity with default ff=true vs explicit ff=false
    const batchOn = runSim2dBatch({ a: defRun.bundle.a, b: defRun.bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { friendlyFireOnAllies: true, enabledHookIds: defRun.bundle.enabledHookIds } });
    const batchOff = runSim2dBatch({ a: defRun.bundle.a, b: defRun.bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 10, options: { friendlyFireOnAllies: false, enabledHookIds: defRun.bundle.enabledHookIds } });
    expect(batchOn.status === 'ok' && batchOff.status === 'ok').toBe(true);
    if (batchOn.status === 'ok' && batchOff.status === 'ok') {
      expect(batchOn.batch.bWins).toBe(1);
      expect(batchOff.batch.aWins).toBe(1);
      expect([batchOn.batch.runs, batchOn.batch.requestedRuns, batchOn.batch.deterministic]).toEqual([1, 10, true]);
      expect([batchOff.batch.runs, batchOff.batch.requestedRuns, batchOff.batch.deterministic]).toEqual([1, 10, true]);
      expect(batchOn.batch.samples[0]!.bAlive).toBe(defRun.summary.b.total.alive);
    }

    // Celts 30 Halb + 4 SO vs 30 Paladins & Castle 18 Pike + 4 Mangonel vs 16 Knights
    const celtTechs = [5, 47, 67, 68, 74, 75, 76, 77, 377, 602];
    const celtOn = runResolved(
      [{ r: mustResolve(359, 'Celts', 4, celtTechs), count: 30 }, { r: mustResolve(588, 'Celts', 4, celtTechs), count: 4 }],
      frankB,
    );
    const celtOff = runResolved(
      [{ r: mustResolve(359, 'Celts', 4, celtTechs), count: 30 }, { r: mustResolve(588, 'Celts', 4, celtTechs), count: 4 }],
      frankB,
      { friendlyFireOnAllies: false },
    );
    expect(celtOff.summary.winner).toBe('a');
    expect(celtOn.summary.winner).toBe('b');
    expect(celtOn.summary.a.total.friendlyFireDamage).toBeGreaterThan(200);

    const celtCastleOn = runResolved(
      [{ r: mustResolve(358, 'Celts', 3, [67, 68, 74, 76, 602]), count: 18 }, { r: mustResolve(280, 'Celts', 3, [67, 68, 74, 76, 602]), count: 4 }],
      [{ r: mustResolve(38, 'Franks', 3, [39, 67, 68, 81, 82]), count: 16 }],
    );
    const celtCastleOff = runResolved(
      [{ r: mustResolve(358, 'Celts', 3, [67, 68, 74, 76, 602]), count: 18 }, { r: mustResolve(280, 'Celts', 3, [67, 68, 74, 76, 602]), count: 4 }],
      [{ r: mustResolve(38, 'Franks', 3, [39, 67, 68, 81, 82]), count: 16 }],
      { friendlyFireOnAllies: false },
    );
    expect(celtCastleOff.summary.a.total.alive).toBeGreaterThan(celtCastleOn.summary.a.total.alive);
    expect(celtCastleOn.summary.a.total.friendlyFireDamage).toBeGreaterThan(100);

    // Single-unit group reversal: 16 Slavs SO vs 16 Franks Paladins
    const grpOn = runResolved([{ r: mustResolve(588, 'Slavs', 4, 'f'), count: 16 }], [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 16 }]);
    const grpOff = runResolved([{ r: mustResolve(588, 'Slavs', 4, 'f'), count: 16 }], [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 16 }], { friendlyFireOnAllies: false });
    expect(grpOff.summary.winner).toBe('a');
    expect(grpOn.summary.winner).toBe('b');
    expect(grpOn.summary.a.total.friendlyFireDamage).toBeGreaterThan(200);
    expect(grpOn.summary.a.total.friendlyFireKills).toBeGreaterThan(0);
  });

  it('covers Warwolf Trebuchet (331, bal=0) friendly fire while keeping bal=6, pass-through, melee trample & pure ranged at 0 FF', () => {
    expect([isStandardRangedBlastLevel(0), isStandardRangedBlastLevel(1), isStandardRangedBlastLevel(2), isStandardRangedBlastLevel(3), isStandardRangedBlastLevel(6), isStandardRangedBlastLevel(11)]).toEqual([true, true, true, false, false, false]);

    // Britons Warwolf Trebuchet (331, bal=0) deals real friendly fire when enemies rush allies
    const warwolf = mustResolve(331, 'Britons', 4, 'f');
    expect(warwolf.u.blastAttackLevel).toBe(0);
    expect(isModeledFriendlyFireSplashUnit(warwolf)).toBe(true);
    const wwRun = runResolved(
      [{ r: mustResolve(359, 'Britons', 4, 'f'), count: 20 }, { r: warwolf, count: 6 }],
      [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 20 }],
    );
    expect(wwRun.summary.a.rows[1]!.friendlyFireDamage).toBeGreaterThan(0);

    // Pure ranged vs ranged (5 Celts SO vs 30 Britons Arbalester): 0 FF
    const pureRanged = runResolved(
      [{ r: mustResolve(588, 'Celts', 4, 'f'), count: 5 }],
      [{ r: mustResolve(492, 'Britons', 4, 'f'), count: 30 }],
    );
    expect(pureRanged.summary.winner).toBe('a');
    expect(pureRanged.summary.a.total).toMatchObject({ alive: 5, hp: 344, friendlyFireDamage: 0, friendlyFireKills: 0 });

    // Pass-through Heavy Scorpion (542), melee trample Cataphract (553), and Fire Archer (1970, bal=6): 0 FF
    const scorp = runResolved(
      [{ r: mustResolve(359, 'Romans', 4, 'f'), count: 20 }, { r: mustResolve(542, 'Romans', 4, 'f'), count: 6 }],
      [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 20 }],
    );
    expect(scorp.summary.a.total.friendlyFireDamage).toBe(0);
    const cata = runResolved(
      [{ r: mustResolve(553, 'Byzantines', 4, 'f'), count: 10 }, { r: mustResolve(359, 'Byzantines', 4, 'f'), count: 10 }],
      [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 15 }],
    );
    expect(cata.summary.a.total.friendlyFireDamage).toBe(0);
    const fireArcher = mustResolve(1970, 'Wu', 4, 'f');
    expect(isModeledFriendlyFireSplashUnit(fireArcher)).toBe(false);
  });

  it('applies Jurchens -50% military friendly fire reduction from .dat, keeps non-military at 100% & isolates 1911 Grenadier', () => {
    const jHalb = mustResolve(359, 'Jurchens', 4, 'f');
    const jIron = mustResolve(1908, 'Jurchens', 4, 'f');
    const jBbc = mustResolve(36, 'Jurchens', 4, 'f');
    const jVil = mustResolve(83, 'Jurchens', 4, 'f');
    const jMonk = mustResolve(125, 'Jurchens', 4, 'f');
    const jGren = mustResolve(1911, 'Jurchens', 4, 'f');
    const bHalb = mustResolve(359, 'Bohemians', 4, 'f');

    expect([jHalb.friendlyFire.effective, jHalb.friendlyFire.civReduced, jHalb.F.contact?.friendlyFireDamage]).toEqual([0.5, true, 0.5]);
    expect([jIron.friendlyFire.effective, jIron.friendlyFire.civReduced]).toEqual([0.5, true]);
    expect([jBbc.friendlyFire.effective, jBbc.friendlyFire.civReduced]).toEqual([0.5, true]);
    expect([jVil.friendlyFire.effective, jVil.friendlyFire.civReduced]).toEqual([1, false]);
    expect([jMonk.friendlyFire.effective, jMonk.friendlyFire.civReduced]).toEqual([1, false]);
    expect([bHalb.friendlyFire.effective, bHalb.friendlyFire.civReduced]).toEqual([1, false]);
    // 1911 Grenadier pure .dat fold (0.5 base * 0.5 Tech[1009] = 0.25) while staying unmodeled for splash
    expect(resolveFriendlyFireDamage(CORE.unitById[1911]!, 'Jurchens', 4, [])).toMatchObject({ base: 0.5, effective: 0.25, civReduced: true, civFactor: 0.5 });
    expect(passesStaticRangedSplashGate(jGren.u, jGren.S.rof)).toBe(false);
    expect(isModeledFriendlyFireSplashUnit(jGren)).toBe(false);
    expect(detectUnitUnmodeled({ unit: jGren.u, civ: 'Jurchens', age: 4, selectedTechs: [] }).some((m) => m.kind === 'splash')).toBe(true);

    // Controlled 2D single-shot splash damage comparison: Jurchens military 359 takes exactly 50% of generic 359, while Jurchens Villager 83 takes 100%
    const splasher = makeSynth({
      name: 'BbcTest',
      hp: 200,
      attack: { 近战: 60 },
      ranged: true,
      rng: 8,
      rof: 10,
      rangedSplash: { radius: 3.0, damage: -20 },
      contact: { radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, speed: 4, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0.5, projectileSpeed: 10, blastAttackLevel: 2, friendlyFireDamage: 1, repeatableAttack: true },
    });
    const dummyWall = makeSynth({ name: 'Wall', hp: 500, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 0 } });
    const makeAlly = (ffd: number) => makeSynth({ name: 'Ally', hp: 200, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 20, friendlyFireDamage: ffd } });

    const rJurMil = runSim2d({ a: [row(359, 1, makeAlly(jHalb.F.contact!.friendlyFireDamage!)), row(36, 1, splasher)], b: [row(99, 1, dummyWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } });
    const rGenMil = runSim2d({ a: [row(359, 1, makeAlly(bHalb.F.contact!.friendlyFireDamage!)), row(36, 1, splasher)], b: [row(99, 1, dummyWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } });
    const rJurVil = runSim2d({ a: [row(83, 1, makeAlly(jVil.F.contact!.friendlyFireDamage!)), row(36, 1, splasher)], b: [row(99, 1, dummyWall)], options: { maxTime: 4, friendlyFireOnAllies: true, recordReplay: false } });
    expect(rJurMil.status === 'ok' && rGenMil.status === 'ok' && rJurVil.status === 'ok').toBe(true);
    if (rJurMil.status === 'ok' && rGenMil.status === 'ok' && rJurVil.status === 'ok') {
      expect(rJurMil.summary.a.total.friendlyFireDamage).toBe(10);
      expect(rGenMil.summary.a.total.friendlyFireDamage).toBe(20);
      expect(rJurVil.summary.a.total.friendlyFireDamage).toBe(20);
    }
  });

  it('guards Phase 4 overkill probe, kill counter separation, Konnik dismount friendlyFireKills<=lost & worker zero-effects.json isolation', () => {
    const probe = runPhase4OverkillProbe();
    expect(probe.statsA[0]!.damageDealt).toBe(30);
    expect(probe.statsA[0]!.friendlyFireDamage).toBe(5);
    expect(probe.statsA[0]!.friendlyFireKills).toBe(0);

    // Bulgarian Konnik (1227) + Siege Onager (588): dismounting by friendly splash never causes friendlyFireKills > lost
    const bulgRun = runResolved(
      [{ r: mustResolve(1227, 'Bulgarians', 4, 'f'), count: 20 }, { r: mustResolve(588, 'Bulgarians', 4, 'f'), count: 4 }],
      [{ r: mustResolve(569, 'Franks', 4, 'f'), count: 25 }],
    );
    expect(bulgRun.summary.a.total.friendlyFireDamage).toBeGreaterThan(0);
    expect(bulgRun.summary.a.total.friendlyFireKills).toBeLessThanOrEqual(bulgRun.summary.a.total.lost);

    // View helpers & worker static import closure (zero effects.json in worker.ts)
    const jHalb = mustResolve(359, 'Jurchens', 4, 'f');
    const jBbc = mustResolve(36, 'Jurchens', 4, 'f');
    expect(collectModeledSplashNames([jHalb, jBbc, mustResolve(1911, 'Jurchens', 4, 'f')])).toEqual(['手推炮']);
    expect(hasJurchenFriendlyFireReduction([jHalb])).toBe(true);
    const singleView = buildSingleFriendlyFireResultView(bulgRun.summary, mustResolve(588, 'Bulgarians', 4, 'f'), mustResolve(569, 'Franks', 4, 'f'));
    expect(singleView.anyFriendlyFire).toBe(true);
    const mixA = resolveMixedSide(ctx, CORE, { civ: 'Jurchens', age: '4', techs: [], rows: [{ uid: '359', qty: '20' }, { uid: '36', qty: '4' }] }, 'a');
    const mixB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '20' }] }, 'b');
    const mixRun = runResolved(
      mixA.rows.map((r, i) => ({ r: r.resolved!, count: i === 0 ? 20 : 4 })),
      [{ r: mixB.rows[0]!.resolved!, count: 20 }],
    );
    const mixView = buildMixedFriendlyFireResultView(mixRun.summary, mixA, mixB);
    expect(mixView.anyFriendlyFire).toBe(true);
    expect(mixView.sides[0]?.civReduced).toBe(true);

    // Web Worker static closure must never pull effects.json / datEffects.ts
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

  it('issue 2147 AC1/AC2: exact mixed and Ethiopian Siege Onager tail timelines with replay row consistency', () => {
    const celtTechs = [67, 74, 602, 68, 76, 5, 47, 75, 77, 377];
    const frankPaladinTechs = [67, 81, 39, 68, 82, 75, 80];
    const mixA = [
      { r: mustResolve(359, 'Celts', 4, celtTechs), count: 4 },
      { r: mustResolve(588, 'Celts', 4, celtTechs), count: 1 },
    ];
    const mixB = [{ r: mustResolve(569, 'Franks', 4, frankPaladinTechs), count: 1 }];
    const mixBundle = prepBundle(mixA, mixB);
    const mixOn = runAcceptedBundle(mixBundle, true);
    const mixOff = runAcceptedBundle(mixBundle, false);

    expect(mixOn.summary).toMatchObject({ duration: 8, ticks: 160, status: 'win', winner: 'a' });
    expect(mixOn.summary.a.total).toMatchObject({ alive: 1, hp: 98, lost: 4, friendlyFireDamage: 210, friendlyFireKills: 4 });
    expect(mixOn.summary.a.total.lostCost).toMatchObject({ Food: 140, Wood: 100, total: 240 });
    const mixOnFinal = finalRowState(mixOn.replay);
    expect(mixOnFinal.time).toBe(mixOn.summary.duration);
    expect(mixOnFinal.activeProjectiles).toBe(0);
    expect(mixOnFinal.alive).toEqual([...mixOn.summary.a.rows.map((r) => r.alive), ...mixOn.summary.b.rows.map((r) => r.alive)]);
    expect(mixOnFinal.hp).toEqual([...mixOn.summary.a.rows.map((r) => r.hp), ...mixOn.summary.b.rows.map((r) => r.hp)]);

    expect(mixOff.summary).toMatchObject({ duration: 7, ticks: 140, status: 'win', winner: 'a' });
    expect(mixOff.summary.a.total).toMatchObject({ alive: 5, hp: 308, lost: 0, friendlyFireDamage: 0, friendlyFireKills: 0 });
    expect(mixOff.summary.a.total.lostCost.total).toBe(0);

    const batch = runSim2dBatch({
      a: mixBundle.a,
      b: mixBundle.b,
      baseSeed: SIM2D_DEFAULT_SEED,
      runs: 10,
      options: { friendlyFireOnAllies: true, ...(mixBundle.enabledHookIds.length ? { enabledHookIds: mixBundle.enabledHookIds } : {}) },
    });
    expect(batch.status).toBe('ok');
    if (batch.status !== 'ok') throw new Error(batch.message);
    expect(batch.batch.samples[0]).toMatchObject({ status: 'win', winner: 'a', duration: 8, aAlive: 1, aHp: 98, aLostTotal: 240 });

    const ethiopianA = [{ r: mustResolve(588, 'Ethiopians', 4, 'f'), count: 6 }];
    const champion10 = [{ r: mustResolve(567, 'Franks', 4, 'f'), count: 10 }];
    const champion25 = [{ r: mustResolve(567, 'Franks', 4, 'f'), count: 25 }];
    const scenarios = [
      { b: champion10, onDuration: 8.65, onTicks: 173, offDuration: 7.8, offTicks: 156 },
      { b: champion25, onDuration: 8.55, onTicks: 171, offDuration: 7.75, offTicks: 155 },
    ] as const;
    for (const scenario of scenarios) {
      const bundle = prepBundle(ethiopianA, scenario.b);
      const on = runAcceptedBundle(bundle, true);
      const off = runAcceptedBundle(bundle, false);
      expect(on.summary).toMatchObject({ duration: scenario.onDuration, ticks: scenario.onTicks, status: 'win', winner: 'a' });
      expect(on.summary.a.total).toMatchObject({ alive: 5, hp: 350, lost: 1, friendlyFireDamage: 70, friendlyFireKills: 1 });
      expect(on.summary.a.total.lostCost).toMatchObject({ Wood: 160, Gold: 135, total: 295 });
      const final = finalRowState(on.replay);
      expect(final.time).toBe(on.summary.duration);
      expect(final.activeProjectiles).toBe(0);
      expect(final.alive).toEqual([...on.summary.a.rows.map((r) => r.alive), ...on.summary.b.rows.map((r) => r.alive)]);
      expect(final.hp).toEqual([...on.summary.a.rows.map((r) => r.hp), ...on.summary.b.rows.map((r) => r.hp)]);
      expect(off.summary).toMatchObject({ duration: scenario.offDuration, ticks: scenario.offTicks, status: 'win', winner: 'a' });
      expect(off.summary.a.total).toMatchObject({ alive: 6, hp: 420, lost: 0, friendlyFireDamage: 0, friendlyFireKills: 0 });
    }
    const bulgarianBoundary = runResolved([{ r: mustResolve(588, 'Bulgarians', 4, 'f'), count: 3 }], [{ r: mustResolve(492, 'Italians', 4, 'f'), count: 30 }]);
    expect(bulgarianBoundary.summary).toMatchObject({ duration: 10.1, status: 'win', winner: 'a' });
    expect(bulgarianBoundary.summary.a.total).toMatchObject({ alive: 3, hp: 132, friendlyFireDamage: 0, friendlyFireKills: 0 });

  });

  it('issue 2147 AC3: mixed timeline is strictly mirror-symmetric when A and B are swapped', () => {
    const celtTechs = [67, 74, 602, 68, 76, 5, 47, 75, 77, 377];
    const frankPaladinTechs = [67, 81, 39, 68, 82, 75, 80];
    const mixA = [
      { r: mustResolve(359, 'Celts', 4, celtTechs), count: 4 },
      { r: mustResolve(588, 'Celts', 4, celtTechs), count: 1 },
    ];
    const mixB = [{ r: mustResolve(569, 'Franks', 4, frankPaladinTechs), count: 1 }];
    const forward = runAcceptedBundle(prepBundle(mixA, mixB), true);
    const mirrored = runAcceptedBundle(prepBundle(mixB, mixA), true);
    expect(forward.summary.winner).toBe('a');
    expect(mirrored.summary.winner).toBe('b');
    expect(Math.abs(forward.summary.duration - mirrored.summary.duration)).toBeLessThan(1e-9);
    expect(Math.abs(forward.summary.a.total.hp - mirrored.summary.b.total.hp)).toBeLessThan(1e-9);
    expect(Math.abs(forward.summary.a.total.friendlyFireDamage - mirrored.summary.b.total.friendlyFireDamage)).toBeLessThan(1e-9);
    expect(forward.summary.a.total.friendlyFireKills).toBe(mirrored.summary.b.total.friendlyFireKills);

    const groupA = [{ r: mustResolve(588, 'Ethiopians', 4, 'f'), count: 6 }];
    const groupB = [{ r: mustResolve(567, 'Franks', 4, 'f'), count: 10 }];
    const groupForward = runAcceptedBundle(prepBundle(groupA, groupB), true);
    const groupMirrored = runAcceptedBundle(prepBundle(groupB, groupA), true);
    expect(groupForward.summary.winner).toBe('a');
    expect(groupMirrored.summary.winner).toBe('b');
    expect(Math.abs(groupForward.summary.duration - groupMirrored.summary.duration)).toBeLessThan(1e-9);
    expect(Math.abs(groupForward.summary.a.total.hp - groupMirrored.summary.b.total.hp)).toBeLessThan(1e-9);
    expect(Math.abs(groupForward.summary.a.total.friendlyFireDamage - groupMirrored.summary.b.total.friendlyFireDamage)).toBeLessThan(1e-9);
    expect(groupForward.summary.a.total.friendlyFireKills).toBe(groupMirrored.summary.b.total.friendlyFireKills);
  });
});
