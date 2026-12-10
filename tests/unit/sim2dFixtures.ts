/**
 * issue 2024：sim2d 单测共用构造器（供 sim2dEngine.test.ts 复用，控制单测文件行数在 ESLint 500 行阈值以内）。
 */
import { CORE } from '../../src/data/core';
import { isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { resolveMeleeTrample } from '../../src/domain/meleeTrample';
import { resolvePassThrough, resolveRangedSplash } from '../../src/domain/rangedAoe';
import { runSim2d, SIM2D_DEFAULT_SEED, type Sim2dHitInfo, type Sim2dHook, type Sim2dRowInput } from '../../src/domain/sim2d';
import { batchRunSeed } from '../../src/domain/sim2d/rng';
import { allNumeric, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { ctx } from './helpers';

export interface BuildFighterOpts {
  techMode?: 'none' | 'current' | 'full' | number[];
  ballistics?: boolean;
  projectileGuidance?: boolean;
  excludeTechIds?: readonly number[];
}

export function makeCivFighter(uid: number, civ: string, age: number, opts: BuildFighterOpts = {}): Fighter {
  const u = CORE.unitById[uid]!;
  const av = simTechs(ctx, u, civ);
  const mode = opts.techMode ?? 'current';
  const sel = mode === 'none' ? new Set<number>() : mode === 'full' ? allNumeric(av) : mode === 'current' ? presetUpTo(av, age, civ) : new Set(mode);
  if (opts.excludeTechIds) for (const id of opts.excludeTechIds) sel.delete(id);
  const stats = simulate(ctx, u, civ, age, sel, new Set());
  const selTechs = av.filter((x) => sel.has(x.t.id)).map((x) => x.t);
  const ballistics = opts.ballistics ?? isBallisticsActiveForUnit(uid, sel);
  const f = fighterFrom(u, stats, { ballistics, projectileGuidance: opts.projectileGuidance ?? false });
  const trample = resolveMeleeTrample(u, civ, age, selTechs);
  if (trample) f.trample = { radius: trample.radius, damage: trample.damage };
  const splash = resolveRangedSplash(u, civ, age, selTechs, stats.rof);
  if (splash) f.rangedSplash = { radius: splash.radius, damage: splash.damage };
  const pt = resolvePassThrough(u, civ, selTechs, stats.rof);
  if (pt) f.passThrough = { ratio: pt.ratio };
  return f;
}

export function row(uid: number, count: number, fighter: Fighter): Sim2dRowInput {
  return { uid, count, fighter, pic: CORE.unitById[uid]?.pic };
}

export function makeSynth(overrides: Partial<Fighter> = {}): Fighter {
  return {
    name: 'Synth',
    hp: 100,
    attack: { 近战: 10 },
    armor: { 近战: 0, 穿刺: 0 },
    rof: 2,
    acc: 1,
    ranged: false,
    rng: 0,
    cost: { Food: 50 },
    contact: {
      radiusX: 0.2,
      radiusY: 0.2,
      outlineRadiusX: 0.2,
      outlineRadiusY: 0.2,
      speed: 1.0,
      minRange: 0,
      firstHitDelay: 0,
      attackDelaySeconds: 0,
      repeatableAttack: true,
    },
    ...overrides,
  };
}

/** 无回放快捷单局仿真（供 issue 2024 断言复用）。 */
export function runNoRep(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[]) {
  return runSim2d({ a, b, options: { recordReplay: false } });
}

/** 单遍批跑并汇总双方胜场、胜率及 A 侧射出/命中/流弹（零重复仿真，供 issue 2024 断言复用）。 */
export function runBatchTelemetry(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[], runs: number, baseSeed = SIM2D_DEFAULT_SEED) {
  let aWins = 0;
  let bWins = 0;
  let aFired = 0;
  let aHit = 0;
  let aStray = 0;
  for (let k = 0; k < runs; k++) {
    const r = runSim2d({ a, b, options: { seed: batchRunSeed(baseSeed, k), recordReplay: false } });
    if (r.status !== 'ok') throw new Error(r.message);
    if (r.summary.winner === 'a') aWins++;
    else if (r.summary.winner === 'b') bWins++;
    aFired += r.summary.a.rows[0]!.shotsFired;
    aHit += r.summary.a.rows[0]!.shotsHit;
    aStray += r.summary.a.rows[0]!.strayHits;
  }
  return {
    aWins,
    bWins,
    aWinRate: aWins / runs,
    bWinRate: bWins / runs,
    aFired,
    aHit,
    aStray,
    aEffHitRate: aFired > 0 ? aHit / aFired : 0,
  };
}

/** 构造合成穿透射手与静止靶标（供 issue 2024 AC-3 精确单测复用）。 */
export function makePassThroughPair(acc: number, targetPa: number) {
  const shooter = makeSynth({
    name: 'PtShooter',
    hp: 200,
    attack: { 穿刺: 20 },
    rof: 1,
    acc,
    ranged: true,
    rng: 6,
    passThrough: { ratio: 0.15 },
    contact: { ...makeSynth().contact!, speed: 1.0, projectileSpeed: 8, accuracyDispersion: 0.5 },
  });
  const dummy = makeSynth({
    name: 'Dummy',
    hp: 500,
    attack: { 近战: 1 },
    armor: { 近战: 0, 穿刺: targetPa },
    rof: 100,
    contact: { ...makeSynth().contact!, speed: 0 },
  });
  return { shooter, dummy };
}

/** 运行合成穿透弹道并收集 A 侧逐次命中事件（供 issue 2024 AC-3 精确单测复用）。 */
export function runPassThroughSpy(acc: number, targetPa: number, targetCount: number, maxTime = 8) {
  const { shooter, dummy } = makePassThroughPair(acc, targetPa);
  const hits: Sim2dHitInfo[] = [];
  const hook: Sim2dHook = { id: 'pt-spy', onHit: (_c, atk, _t, info) => atk.side === 'a' && hits.push(info) };
  const r = runSim2d({ a: [row(1, 1, shooter)], b: [row(2, targetCount, dummy)], options: { maxTime, recordReplay: false } }, { hooks: [hook] });
  if (r.status !== 'ok') throw new Error(r.message);
  return { hits, rowA: r.summary.a.rows[0]!, bHp: r.summary.b.total.hp };
}
