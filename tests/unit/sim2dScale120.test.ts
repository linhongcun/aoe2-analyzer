/**
 * issue 2044：SIM2D_MAX_PER_SIDE = 120 大规模仿真准入、四大 120v120 场景性能/内存/对称/确定性门禁、
 * 两层回放内存护栏压测与单局伤害缓存隔离单测（独立成文件，避免 sim2dEngine.test.ts 触及 600 行红线）。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  checkSim2dEligibility,
  runSim2d,
  runSim2dBatch,
  SIM2D_DEFAULT_SEED,
  SIM2D_MAX_PER_SIDE,
  SIM2D_MAX_RAW_BUFFER_BYTES,
  SIM2D_MAX_REPLAY_BYTES,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dRowInput,
} from '../../src/domain/sim2d';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { makeCivFighter, makeSynth, replayByteSize, row } from './sim2dFixtures';

function getResolved(uid: number, civ: string, techs: 'f' | 'c' | number[] = 'f', age = 4): Resolved {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

function buildSpecialInput(
  aSpecs: readonly { uid: number; civ: string; count: number; techs?: 'f' | 'c' | number[]; age?: number }[],
  bSpecs: readonly { uid: number; civ: string; count: number; techs?: 'f' | 'c' | number[]; age?: number }[],
  opts?: Sim2dInput['options'],
): Sim2dInput {
  const bundle = buildSim2dSpecialBundle(
    ctx,
    aSpecs.map((s) => ({ resolved: getResolved(s.uid, s.civ, s.techs ?? 'f', s.age ?? 4), count: s.count })),
    bSpecs.map((s) => ({ resolved: getResolved(s.uid, s.civ, s.techs ?? 'f', s.age ?? 4), count: s.count })),
  );
  return {
    a: bundle.a,
    b: bundle.b,
    options: {
      seed: SIM2D_DEFAULT_SEED,
      recordReplay: true,
      ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
      ...opts,
    },
  };
}

function assertReplayInvariants(res: Sim2dOutcome, maxBytes = SIM2D_MAX_REPLAY_BYTES): asserts res is Extract<Sim2dOutcome, { status: 'ok' }> {
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') return;
  const { summary, replay } = res;
  expect(replay).toBeDefined();
  const rep = replay!;
  expect(Number.isFinite(summary.duration)).toBe(true);
  expect(Number.isFinite(summary.a.total.hp)).toBe(true);
  expect(Number.isFinite(summary.b.total.hp)).toBe(true);
  expect(rep.frameCount).toBeGreaterThanOrEqual(2);
  expect(rep.times[0]).toBe(0);
  expect(rep.times[rep.frameCount - 1]).toBe(summary.duration);
  for (let i = 1; i < rep.frameCount; i++) {
    expect(rep.times[i]!).toBeGreaterThan(rep.times[i - 1]!);
  }
  const totalRows = rep.aRowCount + rep.bRowCount;
  const lastBase = (rep.frameCount - 1) * totalRows;
  for (let i = 0; i < rep.aRowCount; i++) {
    expect(rep.rowAlive[lastBase + i]).toBe(summary.a.rows[i]!.alive);
    expect(rep.rowHp[lastBase + i]).toBe(summary.a.rows[i]!.hp);
  }
  for (let i = 0; i < rep.bRowCount; i++) {
    expect(rep.rowAlive[lastBase + rep.aRowCount + i]).toBe(summary.b.rows[i]!.alive);
    expect(rep.rowHp[lastBase + rep.aRowCount + i]).toBe(summary.b.rows[i]!.hp);
  }
  expect(rep.events.some((e) => e.kind === 'battle_end')).toBe(true);
  expect(replayByteSize(rep)).toBeLessThanOrEqual(maxBytes);
}

function assertSwapSymmetry(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[], opts?: Sim2dInput['options']): void {
  const r1 = runSim2d({ a, b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...opts } });
  const r2 = runSim2d({ a: b, b: a, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, ...opts } });
  expect(r1.status).toBe('ok');
  expect(r2.status).toBe('ok');
  if (r1.status !== 'ok' || r2.status !== 'ok') return;
  const expectedWinner = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
  expect(r2.summary.winner).toBe(expectedWinner);
  expect(Math.abs(r1.summary.duration - r2.summary.duration)).toBeLessThan(1e-9);
  expect(r2.summary.a.total.alive).toBe(r1.summary.b.total.alive);
  expect(r2.summary.b.total.alive).toBe(r1.summary.a.total.alive);
  expect(Math.abs(r2.summary.a.total.hp - r1.summary.b.total.hp)).toBeLessThan(1e-9);
  expect(Math.abs(r2.summary.b.total.hp - r1.summary.a.total.hp)).toBeLessThan(1e-9);
}

describe('issue 2044: SIM2D_MAX_PER_SIDE = 120 eligibility, scale-120 performance/memory/symmetry guardrails', () => {
  it('enforces SIM2D_MAX_PER_SIDE = 120 and guardrail constants across representative 61..120 and >120 boundaries', () => {
    expect(SIM2D_MAX_PER_SIDE).toBe(120);
    expect(SIM2D_MAX_RAW_BUFFER_BYTES).toBe(6 * 1024 * 1024);
    expect(SIM2D_MAX_REPLAY_BYTES).toBe(5 * 1024 * 1024);

    const gothHalb = makeCivFighter(359, 'Goths', 4);
    const leitis = makeCivFighter(1236, 'Lithuanians', 4);
    const karambit = makeCivFighter(1125, 'Malay', 4);
    const twoHand = makeCivFighter(473, 'Malay', 4);
    const pal = makeCivFighter(569, 'Franks', 4);
    const hussar = makeCivFighter(441, 'Georgians', 4);
    const hca = makeCivFighter(474, 'Georgians', 4);

    // 61..120 all eligible
    expect(checkSim2dEligibility({ a: [row(569, 120, pal)], b: [row(359, 120, gothHalb)] })).toBeNull();
    expect(checkSim2dEligibility({ a: [row(441, 56, hussar), row(474, 56, hca)], b: [row(441, 45, hussar), row(474, 45, hca)] })).toBeNull();
    expect(checkSim2dEligibility({ a: [row(359, 71, gothHalb)], b: [row(1236, 25, leitis)] })).toBeNull();
    expect(checkSim2dEligibility({ a: [row(1125, 75, karambit)], b: [row(569, 22, pal)] })).toBeNull();
    expect(checkSim2dEligibility({ a: [row(473, 61, twoHand)], b: [row(569, 22, pal)] })).toBeNull();

    // >120 smooth over-unit-cap fallback with limit 120
    for (const [na, nb] of [
      [121, 1],
      [123, 90],
      [130, 130],
    ] as const) {
      const fb = checkSim2dEligibility({ a: [row(359, na, gothHalb)], b: [row(569, nb, pal)] });
      expect(fb).toMatchObject({ status: 'fallback', reason: 'over-unit-cap', limit: 120 });
    }
  });

  it('scenario 1 (melee): 120v120 Franks Paladin mirror & Goths Halberdier vs Franks Paladin meet perf, memory & symmetry budgets', () => {
    const pal = makeCivFighter(569, 'Franks', 4);
    const gothHalb = makeCivFighter(359, 'Goths', 4);

    // Mirror 120v120 Paladin
    const mirIn: Sim2dInput = { a: [row(569, 120, pal)], b: [row(569, 120, pal)], options: { seed: SIM2D_DEFAULT_SEED } };
    const rMir1 = runSim2d(mirIn);
    const rMir2 = runSim2d(mirIn);
    assertReplayInvariants(rMir1);
    assertReplayInvariants(rMir2);
    expect(rMir1.summary.winner).toBe('draw');
    expect(Math.abs(rMir1.summary.a.total.hp - rMir1.summary.b.total.hp)).toBeLessThan(1e-9);
    expect(rMir1.summary.duration).toBe(rMir2.summary.duration);
    expect(Math.min(rMir1.summary.computeMs, rMir2.summary.computeMs)).toBeLessThanOrEqual(1500);
    const bMir = runSim2dBatch({ a: mirIn.a, b: mirIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bMir.status === 'ok' && bMir.batch.computeMs <= 12_000).toBe(true);
    if (bMir.status === 'ok') expect([bMir.batch.runs, bMir.batch.requestedRuns, bMir.batch.deterministic]).toEqual([1, 10, true]);

    // Asymmetric 120v120 Goths Halberdier vs Franks Paladin
    const asymIn: Sim2dInput = { a: [row(359, 120, gothHalb)], b: [row(569, 120, pal)], options: { seed: SIM2D_DEFAULT_SEED } };
    const rAsym1 = runSim2d(asymIn);
    const rAsym2 = runSim2d(asymIn);
    assertReplayInvariants(rAsym1);
    assertReplayInvariants(rAsym2);
    expect(rAsym1.summary.duration).toBe(rAsym2.summary.duration);
    expect(Math.min(rAsym1.summary.computeMs, rAsym2.summary.computeMs)).toBeLessThanOrEqual(800);
    assertSwapSymmetry(asymIn.a, asymIn.b);
    const bAsym = runSim2dBatch({ a: asymIn.a, b: asymIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });
    expect(bAsym.status === 'ok' && bAsym.batch.computeMs <= 7000).toBe(true);
    if (bAsym.status === 'ok') expect([bAsym.batch.runs, bAsym.batch.requestedRuns, bAsym.batch.deterministic]).toEqual([1, 10, true]);
  }, 30_000);

  it('scenario 2 (high-projectile ranged): 120v120 Britons Arbalester vs Chinese Elite Chu Ko Nu meets budgets & symmetry', () => {
    const inp = buildSpecialInput([{ uid: 492, civ: 'Britons', count: 120 }], [{ uid: 559, civ: 'Chinese', count: 120 }]);
    const r1 = runSim2d(inp);
    const r2 = runSim2d(inp);
    assertReplayInvariants(r1);
    assertReplayInvariants(r2);
    expect(r1.summary.duration).toBe(r2.summary.duration);
    expect(r1.summary.a.total.hp).toBe(r2.summary.a.total.hp);
    expect(r1.summary.b.total.hp).toBe(r2.summary.b.total.hp);
    expect(Math.min(r1.summary.computeMs, r2.summary.computeMs)).toBeLessThanOrEqual(800);
    assertSwapSymmetry(inp.a, inp.b, { enabledHookIds: inp.options?.enabledHookIds });
    const batch = runSim2dBatch({ a: inp.a, b: inp.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: inp.options?.enabledHookIds } });
    expect(batch.status === 'ok' && batch.batch.computeMs <= 6500).toBe(true);
    if (batch.status === 'ok') expect([batch.batch.runs, batch.batch.requestedRuns, batch.batch.deterministic]).toEqual([10, 10, false]);
  }, 30_000);

  it('scenario 3 (3-row mixed with Hussite Cover & splash friendly fire): 120v120 mixed & heavy-projectile stress stay within budgets', () => {
    const mixIn = buildSpecialInput(
      [
        { uid: 359, civ: 'Bohemians', count: 40 },
        { uid: 1706, civ: 'Bohemians', count: 40 },
        { uid: 1709, civ: 'Bohemians', count: 40 },
      ],
      [
        { uid: 359, civ: 'Britons', count: 40 },
        { uid: 492, civ: 'Britons', count: 40 },
        { uid: 530, civ: 'Britons', count: 40 },
      ],
    );
    const rMix1 = runSim2d(mixIn);
    const rMix2 = runSim2d(mixIn);
    assertReplayInvariants(rMix1);
    assertReplayInvariants(rMix2);
    expect(rMix1.summary.duration).toBe(rMix2.summary.duration);
    expect(rMix1.summary.a.total.hp).toBe(rMix2.summary.a.total.hp);
    expect(Math.min(rMix1.summary.computeMs, rMix2.summary.computeMs)).toBeLessThanOrEqual(1000);
    assertSwapSymmetry(mixIn.a, mixIn.b, { enabledHookIds: mixIn.options?.enabledHookIds });
    const bMix = runSim2dBatch({ a: mixIn.a, b: mixIn.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: mixIn.options?.enabledHookIds } });
    expect(bMix.status === 'ok' && bMix.batch.computeMs <= 8500).toBe(true);
    if (bMix.status === 'ok') expect([bMix.batch.runs, bMix.batch.requestedRuns, bMix.batch.deterministic]).toEqual([10, 10, false]);

    // Heavy projectile cover stress: Bohemians 40+40+40 vs Chinese 120 Elite Chu Ko Nu
    const heavyIn = buildSpecialInput(
      [
        { uid: 359, civ: 'Bohemians', count: 40 },
        { uid: 1706, civ: 'Bohemians', count: 40 },
        { uid: 492, civ: 'Bohemians', count: 40 },
      ],
      [{ uid: 559, civ: 'Chinese', count: 120 }],
    );
    const rHeavy = runSim2d(heavyIn);
    assertReplayInvariants(rHeavy);
  }, 30_000);

  it('scenario 4 (480-slot dynamic dismount extreme): 120v120 Bulgarians Elite Konnik mirror obeys 5 MiB 10-buffer cap & symmetry', () => {
    const inp = buildSpecialInput([{ uid: 1227, civ: 'Bulgarians', count: 120 }], [{ uid: 1227, civ: 'Bulgarians', count: 120 }]);
    const r1 = runSim2d(inp);
    const r2 = runSim2d(inp);
    assertReplayInvariants(r1);
    assertReplayInvariants(r2);
    expect(r1.summary.winner).toBe('draw');
    expect(Math.abs(r1.summary.a.total.hp - r1.summary.b.total.hp)).toBeLessThan(1e-9);
    expect(r1.summary.duration).toBe(r2.summary.duration);
    expect(r1.replay!.unitCount).toBe(480);
    expect(Math.min(r1.summary.computeMs, r2.summary.computeMs)).toBeLessThanOrEqual(1500);
    const batch = runSim2dBatch({ a: inp.a, b: inp.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { enabledHookIds: inp.options?.enabledHookIds } });
    expect(batch.status === 'ok' && batch.batch.computeMs <= 12_000).toBe(true);
    if (batch.status === 'ok') expect([batch.batch.runs, batch.batch.requestedRuns, batch.batch.deterministic]).toEqual([1, 10, true]);
  }, 30_000);

  it('guards 300s long battle memory via Layer 1 + Layer 2 compaction and isolates per-run damage cache from Fighter mutations', () => {
    // Synthetic 300s 120v120 battle that pushes RawFrame[] past 6 MiB and final replay past 5 MiB without guardrails
    const tank = makeSynth({
      name: 'StressTank',
      hp: 5000,
      attack: { 近战: 1 },
      armor: { 近战: 0, 穿刺: 0 },
      rof: 1.0,
    });
    const rLong = runSim2d({ a: [row(1, 120, tank)], b: [row(2, 120, tank)], options: { seed: SIM2D_DEFAULT_SEED, maxTime: 300, recordReplay: true } });
    assertReplayInvariants(rLong);
    expect(rLong.summary.duration).toBe(300);

    // Per-run cache isolation: mutating Fighter.attack in-place between runs must immediately take effect
    const mutableAtk = { 近战: 5 };
    const attacker = makeSynth({ name: 'MutA', hp: 100, attack: mutableAtk, armor: { 近战: 0, 穿刺: 0 }, rof: 1.0 });
    const defender = makeSynth({ name: 'MutB', hp: 100, attack: { 近战: 5 }, armor: { 近战: 0, 穿刺: 0 }, rof: 1.0 });
    const first = runSim2d({ a: [row(1, 5, attacker)], b: [row(2, 5, defender)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(first.status === 'ok' && first.summary.winner === 'draw').toBe(true);
    mutableAtk['近战'] = 50;
    const second = runSim2d({ a: [row(1, 5, attacker)], b: [row(2, 5, defender)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(second.status === 'ok' && second.summary.winner === 'a').toBe(true);
  }, 30_000);
});
