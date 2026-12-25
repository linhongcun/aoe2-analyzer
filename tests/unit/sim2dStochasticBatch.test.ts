import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  type Sim2dBatchOutcome,
  type Sim2dBuildingsBySide,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReplay,
  type Sim2dRowInput,
} from '../../src/domain/sim2d';
import { aggregateBatchSamples } from '../../src/domain/sim2d/summary';
import { buildDuelBattleEnvView, buildDuelEnvShareNote } from '../../src/features/duel/logic/duelEnvView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { expectOk, makeCivFighter, makeSynth, row, runCountedTargetMissSecondaryProbe, runMatch, specItem, specNoThumbItem } from './sim2dFixtures';

function simpleInput(aUid: number, aCiv: string, aCount: number, bUid: number, bCiv: string, bCount: number, excludeTechIds: readonly number[] = []): Sim2dInput {
  const fa = makeCivFighter(aUid, aCiv, 4, { techMode: 'full', excludeTechIds });
  const fb = makeCivFighter(bUid, bCiv, 4, { techMode: 'full' });
  return { a: [row(aUid, aCount, fa)], b: [row(bUid, bCount, fb)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } };
}

function batchRows(input: Sim2dInput, runs = 10): Sim2dBatchOutcome {
  return runSim2dBatch({ a: input.a, b: input.b, runs, baseSeed: SIM2D_DEFAULT_SEED });
}

function batchSpecial(bundle: { readonly a: readonly Sim2dRowInput[]; readonly b: readonly Sim2dRowInput[]; readonly enabledHookIds: readonly string[] }): Sim2dBatchOutcome {
  return runSim2dBatch({ a: bundle.a, b: bundle.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: bundle.enabledHookIds } });
}

function castleBuildings(inaccurate = false): Sim2dBuildingsBySide {
  const side = (s: 'a' | 'b') =>
    resolveMixedSide(
      ctx,
      CORE,
      { civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '24', qty: '5', entry: 'enter' as const }] }] },
      s,
    );
  const buildings = buildMixedSimBuildings(side('a'), side('b'));
  if (!buildings) throw new Error('expected castle buildings');
  if (!inaccurate) return buildings;
  const weaken = (slots: Sim2dBuildingsBySide['a']) => slots?.map((slot) => ({ ...slot, fighter: { ...slot.fighter, acc: 0.85 } }));
  return { a: weaken(buildings.a), b: weaken(buildings.b) };
}

function runBuildings(buildings: Sim2dBuildingsBySide, batch = false) {
  if (batch) return runSim2dBatch({ a: [], b: [], buildings, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
  return runSim2d({ a: [], b: [], buildings, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
}

function collapsedTowerOutcome(): Sim2dOutcome {
  const inputA = { civ: 'Franks', age: '4', techs: [], rows: [{ uid: '1258', qty: '2' }] };
  const inputB = { civ: 'Britons', age: '3', techs: [], rows: [], buildings: [{ bid: '79', pos: 'front' as const, garrison: [{ uid: '24', qty: '5', entry: 'enter' as const }] }] };
  const va = resolveMixedSide(ctx, CORE, inputA, 'a');
  const vb = resolveMixedSide(ctx, CORE, inputB, 'b');
  const bundle = buildSim2dSpecialBundle(
    ctx,
    va.rows.map((r, i) => ({ resolved: r.resolved!, count: +inputA.rows[i]!.qty })),
    vb.rows.map((r) => ({ resolved: r.resolved!, count: 0 })),
  );
  const buildings = buildMixedSimBuildings(va, vb);
  return runSim2d({
    a: bundle.a,
    b: bundle.b,
    ...(buildings ? { buildings } : {}),
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, maxTime: 120, enabledHookIds: bundle.enabledHookIds },
  });
}

function replayBytesEqual(a: Sim2dReplay, b: Sim2dReplay) {
  for (const key of ['times', 'unitFrames', 'rowAlive', 'rowHp', 'projFrameOffsets', 'projectiles', 'effectFrameOffsets', 'effects'] as const) {
    expect(Buffer.from(a[key].buffer).equals(Buffer.from(b[key].buffer))).toBe(true);
  }
  expect(Boolean(a.unitSpecialFrames)).toBe(Boolean(b.unitSpecialFrames));
  if (a.unitSpecialFrames && b.unitSpecialFrames) expect(Buffer.from(a.unitSpecialFrames.buffer).equals(Buffer.from(b.unitSpecialFrames.buffer))).toBe(true);
}

function expectSeedInvariant(runAtSeed: (seed: number) => Sim2dOutcome) {
  const outcomes = [SIM2D_DEFAULT_SEED, 42, 987654].map((seed) => expectOk(runAtSeed(seed)));
  for (const res of outcomes) expect(res.summary.stochasticRolls).toBe(0);
  const base = outcomes[0]!;
  for (const res of outcomes.slice(1)) {
    const stripVolatile = (summary: typeof base.summary) => {
      const { seed, computeMs, ...stable } = summary;
      void seed;
      void computeMs;
      return stable;
    };
    expect(stripVolatile(res.summary)).toEqual(stripVolatile(base.summary));
    expect(res.replay!.events).toEqual(base.replay!.events);
    replayBytesEqual(base.replay!, res.replay!);
  }
}

function accProbeFighter(acc: number): Fighter {
  const base = makeSynth().contact!;
  return makeSynth({
    name: `AccProbe${acc}`,
    hp: 500,
    attack: { 穿刺: 1 },
    rof: 0.5,
    acc,
    ranged: true,
    rng: 8,
    cost: {},
    contact: { ...base, speed: 0.6, projectileSpeed: 20, attackDelaySeconds: 0, firstHitDelay: 0, repeatableAttack: true },
  });
}

function accProbeTarget(): Fighter {
  const base = makeSynth().contact!;
  return makeSynth({ name: 'AccProbeTarget', hp: 100000, attack: { 近战: 1 }, rof: 100, rng: 0, cost: {}, contact: { ...base, speed: 0 } });
}

function expectDeterministicBatch(out: Sim2dBatchOutcome, requestedRuns = 10) {
  expect(out.status).toBe('ok');
  if (out.status !== 'ok') return;
  expect(out.batch.deterministic).toBe(true);
  expect(out.batch.requestedRuns).toBe(requestedRuns);
  expect(out.batch.runs).toBe(1);
  expect(out.batch.samples).toHaveLength(1);
  for (const v of [out.batch.aWinRate, out.batch.bWinRate, out.batch.duration.mean, out.batch.aHpMean, out.batch.bHpMean]) expect(Number.isFinite(v)).toBe(true);
}

describe('issue 2152: stochastic roll accounting and deterministic batch short-circuit', () => {
  it('counts all four real ballistic consumption areas without counting full-accuracy or assume-hit shots', () => {
    const regular = expectOk(runSim2d(simpleInput(492, 'Britons', 3, 569, 'Franks', 6, [437])));
    expect(regular.summary.stochasticRolls).toBeGreaterThan(0);

    const fireArcher = runMatch([specItem(1968, 'Wu', 3)], [specItem(569, 'Franks', 6)], { recordReplay: false });
    const fireRes = expectOk(fireArcher.res);
    expect(fireArcher.bundle.enabledHookIds).toContain('ranged-charge');
    expect(fireRes.summary.stochasticRolls).toBeGreaterThan(0);
    const fireBatch = batchSpecial(fireArcher.bundle);
    expect(fireBatch.status).toBe('ok');
    if (fireBatch.status === 'ok') expect([fireBatch.batch.runs, fireBatch.batch.deterministic]).toEqual([10, false]);

    const accurateCastle = expectOk(runBuildings(castleBuildings()) as ReturnType<typeof runSim2d>);
    expect(accurateCastle.summary.stochasticRolls).toBe(0);
    const inaccurateCastle = expectOk(runBuildings(castleBuildings(true)) as ReturnType<typeof runSim2d>);
    expect(inaccurateCastle.summary.stochasticRolls).toBeGreaterThan(0);

    const organ = runMatch([specItem(1001, 'Portuguese', 4)], [specItem(567, 'Japanese', 8)], { recordReplay: false });
    expect(organ.bundle.a[0]!.special?.secondaryProjectile?.mode).toBe('scatter-self');
    expect(expectOk(organ.res).summary.stochasticRolls).toBeGreaterThan(0);
    const counter = { value: 0 };
    runCountedTargetMissSecondaryProbe(counter);
    expect(counter.value).toBe(1);

    const ckn = runMatch([specNoThumbItem(559, 'Chinese', 5)], [specItem(569, 'Franks', 6)], { recordReplay: false });
    expect(ckn.bundle.a[0]!.special?.secondaryProjectile?.mode).toBe('secondary-entity');
    expect(expectOk(ckn.res).summary.stochasticRolls).toBeGreaterThan(0);
    const cknBatch = batchSpecial(ckn.bundle);
    expect(cknBatch.status).toBe('ok');
    if (cknBatch.status === 'ok') expect([cknBatch.batch.runs, cknBatch.batch.deterministic]).toEqual([10, false]);

    const collapsed = expectOk(collapsedTowerOutcome());
    expect(collapsed.summary.b.buildings![0]!.alive).toBe(false);
    expect(collapsed.summary.b.garrison![0]!.shotsFired).toBeGreaterThan(0);
    expect(collapsed.summary.stochasticRolls).toBeGreaterThan(0);
  }, 60_000);

  it('keeps every deterministic scenario byte-identical across three arbitrary seeds', () => {
    const runSimpleAt = (input: Sim2dInput) => (seed: number) => runSim2d({ ...input, options: { ...input.options, seed, recordReplay: true } });
    expectSeedInvariant(runSimpleAt(simpleInput(569, 'Franks', 17, 359, 'Bulgarians', 27)));
    expectSeedInvariant(runSimpleAt(simpleInput(492, 'Italians', 20, 492, 'Japanese', 20)));
    const grenadier = makeCivFighter(1911, 'Jurchens', 4, { techMode: 'full' });
    expectSeedInvariant(
      runSimpleAt({ a: [row(1911, 3, grenadier)], b: simpleInput(569, 'Franks', 4, 359, 'Franks', 4).a, options: { seed: SIM2D_DEFAULT_SEED } }),
    );
    expectSeedInvariant((seed) => runMatch([specItem(1901, 'Chinese', 5)], [specItem(569, 'Franks', 6)], { seed, recordReplay: true }).res);
    const castles = castleBuildings();
    expectSeedInvariant((seed) => runSim2d({ a: [], b: [], buildings: castles, options: { seed, recordReplay: true } }));
  }, 60_000);

  it('short-circuits pure melee, full-accuracy ranged, assume-hit ranged and uncollapsed castle batches after one run', () => {
    expectDeterministicBatch(batchRows(simpleInput(569, 'Franks', 17, 359, 'Bulgarians', 27)));
    expectDeterministicBatch(batchRows(simpleInput(492, 'Italians', 5, 492, 'Japanese', 5)));

    const grenadier = makeCivFighter(1911, 'Jurchens', 4, { techMode: 'full' });
    expect(grenadier.accuracyMode).toBe('assume-hit');
    const grenadierInput: Sim2dInput = { a: [row(1911, 3, grenadier)], b: simpleInput(569, 'Franks', 4, 359, 'Franks', 4).a, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } };
    expectDeterministicBatch(batchRows(grenadierInput));
    expectDeterministicBatch(runBuildings(castleBuildings(), true) as Sim2dBatchOutcome);
  }, 60_000);

  it('keeps truly stochastic batches at ten cloned mirror-symmetric samples with finite aggregate statistics', () => {
    const handCannons = batchRows(simpleInput(5, 'Turks', 20, 569, 'Franks', 10));
    expect(handCannons.status).toBe('ok');
    if (handCannons.status === 'ok') expect([handCannons.batch.runs, handCannons.batch.deterministic]).toEqual([10, false]);
    const input = simpleInput(492, 'Britons', 3, 569, 'Franks', 6, [437]);
    const single = expectOk(runSim2d(input));
    const singleMirror = expectOk(runSim2d({ a: input.b, b: input.a, options: input.options }));
    expect(singleMirror.summary.stochasticRolls).toBe(single.summary.stochasticRolls);
    expect(structuredClone(single.summary)).toEqual(single.summary);
    const out = batchRows(input);
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    expect(out.batch.deterministic).toBe(false);
    expect(out.batch.requestedRuns).toBe(10);
    expect(out.batch.runs).toBe(10);
    expect(out.batch.samples).toHaveLength(10);
    expect(new Set(out.batch.samples.map((s) => s.seed)).size).toBe(10);
    expect(structuredClone(out.batch)).toEqual(out.batch);
    for (const s of out.batch.samples) {
      expect(Number.isFinite(s.duration)).toBe(true);
      expect(Number.isFinite(s.aHp)).toBe(true);
      expect(Number.isFinite(s.bHp)).toBe(true);
    }

    const mirrored = batchRows({ a: input.b, b: input.a, options: input.options });
    expect(mirrored.status).toBe('ok');
    if (mirrored.status !== 'ok') return;
    expect(mirrored.batch.aWins).toBe(out.batch.bWins);
    expect(mirrored.batch.bWins).toBe(out.batch.aWins);
    expect(mirrored.batch.draws).toBe(out.batch.draws);
    expect(mirrored.batch.incomplete).toBe(out.batch.incomplete);
    for (let i = 0; i < out.batch.samples.length; i++) {
      expect(mirrored.batch.samples[i]!.aAlive).toBe(out.batch.samples[i]!.bAlive);
      expect(mirrored.batch.samples[i]!.bAlive).toBe(out.batch.samples[i]!.aAlive);
      expect(mirrored.batch.samples[i]!.duration).toBe(out.batch.samples[i]!.duration);
    }
  }, 60_000);

  it('treats accuracy exactly one as deterministic and just below one as stochastic at the critical boundary', () => {
    const target = accProbeTarget();
    for (const [acc, expectedPositive] of [
      [1, false],
      [1 - 5e-10, true],
    ] as const) {
      const res = expectOk(
        runSim2d({
          a: [{ uid: 9201, count: 1, fighter: accProbeFighter(acc) }],
          b: [{ uid: 9202, count: 1, fighter: target }],
          options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, maxTime: 4 },
        }),
      );
      expect(res.summary.stochasticRolls > 0).toBe(expectedPositive);
    }

    const empty = aggregateBatchSamples(SIM2D_DEFAULT_SEED, [], 0, { deterministic: false, requestedRuns: 10 });
    expect(empty.runs).toBe(0);
    expect(empty.requestedRuns).toBe(10);
    for (const v of [empty.aWinRate, empty.bWinRate, empty.duration.mean, empty.duration.median, empty.aAlive.mean, empty.aHpMean, empty.aLostTotalMean]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('issue 2152: share-note four seed states stay within 62 characters', () => {
  it('covers the four-state matrix without formation copy and pins all five exact templates', () => {
    const env = buildDuelBattleEnvView({
      env: { elevation: 'a', terrain: 'open', staggered: 'ab' },
      isOneVOne: false,
      sideA: { civ: 'Franks', age: 4 },
      sideB: { civ: 'Japanese', age: 4 },
    });
    const states = [
      { custom: false, stochastic: false, phrase: '固定种子·结果确定' },
      { custom: true, stochastic: false, phrase: '种子#2147483647无影响' },
      { custom: false, stochastic: true, phrase: '默认弹道种子' },
      { custom: true, stochastic: true, phrase: '弹道种子#2147483647' },
    ] as const;
    const tag = 'A3建筑60驻·B3建筑60驻';
    for (const state of states) {
      for (const useTag of [false, true]) {
        for (const useEnv of [false, true]) {
          for (const ff of [false, true]) {
            const note = buildDuelEnvShareNote('sim2d', state.custom, 2147483647, ff, true, useEnv ? env : null, undefined, useTag ? tag : undefined, state.stochastic);
            expect(note.length).toBeLessThanOrEqual(62);
            expect(note).not.toContain('布阵');
            expect(note).toContain(state.phrase);
          }
        }
      }
    }

    expect(buildDuelEnvShareNote('sim2d', false, 188329, false, false, null, undefined, undefined, false)).toBe(
      '2D 平地开阔（固定种子·结果确定）。含逐单位碰撞、前摇、弹道与目标分散，不含建筑、治疗与微操躲箭。',
    );
    expect(buildDuelEnvShareNote('sim2d', true, 1234567890, true, true, null, undefined, undefined, false)).toBe(
      '2D 平地开阔逐单位仿真（种子#1234567890无影响·友伤开）。不含建筑、治疗与微操躲箭。',
    );
    expect(buildDuelEnvShareNote('sim2d', true, 1234567890, true, true, env, undefined, undefined, false)).toBe(
      '2D A高地(×1.25/×0.75)·散阵·种子#1234567890无影响·友伤开。不含建筑、治疗与微操躲箭。',
    );
    expect(buildDuelEnvShareNote('sim2d', true, 1234567890, true, true, null, undefined, tag, false)).toBe(
      '2D 混编含阵地（A3建60驻·B3建60驻；种子#1234567890无影响·友伤开）。不含维修/进出/回血。',
    );
    expect(buildDuelEnvShareNote('sim2d', true, 1234567890, true, true, env, undefined, tag, false)).toBe(
      '2D A高地×1.25/×0.75·散阵·A3建60驻·B3建60驻·种子#1234567890无影响·友伤开。无维修/回血',
    );
    expect(buildDuelEnvShareNote('sim2d', false, 2147483647, true, true, env)).toContain('默认弹道种子');
  });
});
