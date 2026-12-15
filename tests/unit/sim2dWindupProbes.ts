/**
 * 2D 前摇全库普查与前摇取消状态机不变量确定性探针（供 sim2dEngine.test.ts 复用）。
 */
import { CORE } from '../../src/data/core';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { runSim2d, runSim2dBatch, SIM2D_DEFAULT_SEED, SIM2D_TICK_DT, SIM2D_UNIT_STATE, type Sim2dHook, type Sim2dRowInput } from '../../src/domain/sim2d';
import { runPhase2WindupAndFire, type CombatContext } from '../../src/domain/sim2d/combat';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSteeringScratch, runPhase1Steering } from '../../src/domain/sim2d/steering';
import { baseStats } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { makeCivFighter, makeSynth, row } from './sim2dFixtures';

/** 遍历全库顶层单位与 .form 子形态，核验近战运行时 attackDelay 全归零、远程严格保留。 */
export function runWindupCatalogCensus() {
  let topMelee = 0;
  let topMeleeNonZero = 0;
  let formMelee = 0;
  let formMeleeNonZero = 0;
  let topRanged = 0;
  let topRangedMismatch = 0;
  let formRanged = 0;
  let formRangedMismatch = 0;
  const delayByKey = new Map<string, { ranged: boolean; runtimeDelay: number; expected: number }>();

  const checkOne = (key: string, u: (typeof CORE.units)[number], isForm: boolean) => {
    const f = fighterFrom(u, baseStats(u), { ballistics: false, projectileGuidance: false });
    const rt = createRuntimeUnit({ id: 0, side: 'a', rowIndex: 0, slotInRow: 0, uid: u.id, fighter: f, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
    const expected = f.ranged ? Math.max(0, Math.min(f.contact?.attackDelaySeconds ?? f.contact?.firstHitDelay ?? 0, f.rof)) : 0;
    delayByKey.set(key, { ranged: f.ranged, runtimeDelay: rt.attackDelay, expected });
    if (!f.ranged) {
      if (isForm) {
        formMelee++;
        if (rt.attackDelay !== 0) formMeleeNonZero++;
      } else {
        topMelee++;
        if (rt.attackDelay !== 0) topMeleeNonZero++;
      }
    } else if (isForm) {
      formRanged++;
      if (Math.abs(rt.attackDelay - expected) > 1e-12) formRangedMismatch++;
    } else {
      topRanged++;
      if (Math.abs(rt.attackDelay - expected) > 1e-12) topRangedMismatch++;
    }
  };

  for (const base of CORE.units) {
    checkOne(String(base.id), base, false);
    if (base.form) {
      const sub = projectSubformUnit(base, base.form);
      checkOne(`${base.id}->${sub.id}`, sub, true);
    }
  }
  return { topMelee, topMeleeNonZero, formMelee, formMeleeNonZero, topRanged, topRangedMismatch, formRanged, formRangedMismatch, delayByKey };
}

/** 构造直接驱动 Phase 1 / Phase 2 的最小上下文，核验前摇取消状态机四大不变量。 */
export function runWindupCancelStateMachineProbes() {
  const mkRanged = (rof: number, delay: number, speed = 1.2) =>
    makeSynth({
      name: 'RangedProbe',
      hp: 100,
      attack: { 穿刺: 10 },
      rof,
      acc: 1,
      ranged: true,
      rng: 6,
      contact: { ...makeSynth().contact!, speed, attackDelaySeconds: delay, projectileSpeed: 10, ballistics: true },
    });
  const mkDummy = (hp = 2000) => makeSynth({ name: 'Dummy', hp, attack: { 近战: 1 }, rof: 100, contact: { ...makeSynth().contact!, speed: 0 } });
  const mkUnit = (id: number, side: 'a' | 'b', slotInRow: number, fighter: Fighter, x: number, y = 0) =>
    createRuntimeUnit({ id, side, rowIndex: 0, slotInRow, uid: id + 1, fighter, x, y, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });

  // 1) Phase 1 目标阵亡取消不吞 ROF，且取消当下 hasAttackedBefore 保持 false
  let firstFireAt = -1;
  let killedFirst = false;
  let hasAttackedAfterCancel: boolean | null = null;
  const p1Hook: Sim2dHook = {
    id: 'p1-death-cancel',
    onTick(hCtx, u) {
      if (u.side === 'a' && !killedFirst && u.windupEndAt !== null && u.windupTargetId >= 0) {
        const tgt = hCtx.units[u.windupTargetId]!;
        if (hCtx.time >= (u.windupStartAt ?? 0) + 0.35) {
          tgt.alive = false;
          tgt.hp = 0;
          killedFirst = true;
        }
      } else if (u.side === 'a' && killedFirst && hasAttackedAfterCancel === null) {
        hasAttackedAfterCancel = u.hasAttackedBefore;
      }
    },
    onProjectileSpawn(hCtx, atk) {
      if (atk.side === 'a' && firstFireAt < 0) firstFireAt = hCtx.time;
    },
  };
  runSim2d({ a: [row(1, 1, mkRanged(2.5, 0.8))], b: [row(2, 2, mkDummy(500))], options: { maxTime: 5, recordReplay: false } }, { hooks: [p1Hook] });

  // 2) Phase 2 直接单测：目标阵亡取消、脱距取消、闪帧内取消复位为 Attacking
  const runPhase2Case = (mode: 'dead' | 'outOfRange' | 'flash') => {
    const atk = mkUnit(0, 'a', 0, mkRanged(2.5, 0.8), 0, 0);
    const tgt = mkUnit(1, 'b', 0, mkDummy(500), mode === 'outOfRange' ? 9 : 4, 0);
    atk.windupStartAt = 1.0;
    atk.windupEndAt = 1.8;
    atk.windupTargetId = 1;
    atk.state = SIM2D_UNIT_STATE.Windup;
    if (mode === 'dead') tgt.alive = false;
    if (mode === 'flash') {
      tgt.alive = false;
      atk.attackFlashUntil = 2.0;
    }
    const units = [atk, tgt];
    const combatCtx: CombatContext = {
      units,
      projectiles: [],
      pending: [],
      grid: new SpatialGrid(1.5, 4),
      neighbors: [],
      statsA: [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }],
      statsB: [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }],
      hooks: [],
      hookCtx: { time: 1.8, dt: SIM2D_TICK_DT, units, spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined },
      friendlyFireOnAllies: false,
      maxOutlineR: 0.2,
      maxCombatR: 0.2,
      time: 1.8,
      dt: SIM2D_TICK_DT,
      nextProjId: () => 1,
      emitEffect: () => undefined,
      onRangedRelease: () => undefined,
      onMeleeContact: () => undefined,
      onRowDepleted: () => undefined,
      onDamageOccurred: () => undefined,
    };
    runPhase2WindupAndFire(combatCtx, false);
    return {
      windupStartAt: atk.windupStartAt,
      windupEndAt: atk.windupEndAt,
      windupTargetId: atk.windupTargetId,
      nextAttackStartAt: atk.nextAttackStartAt,
      hasAttackedBefore: atk.hasAttackedBefore,
      state: atk.state,
      projCount: combatCtx.projectiles.length,
    };
  };

  // 3) 正常连击周期精确等于 rof（非整数倍 dt、delay === rof、delay > rof 钳位、delay === 0）
  const measureMeanInterval = (rof: number, delay: number) => {
    const times: number[] = [];
    const spy: Sim2dHook = {
      id: 'cycle-spy',
      onProjectileSpawn(hCtx, atk) {
        if (atk.side === 'a') times.push(hCtx.time);
      },
    };
    runSim2d({ a: [row(1, 1, mkRanged(rof, delay))], b: [row(2, 1, mkDummy(5000))], options: { maxTime: 26, recordReplay: false } }, { hooks: [spy] });
    return { count: times.length, mean: times.length > 1 ? (times[times.length - 1]! - times[0]!) / (times.length - 1) : 0 };
  };

  // 4) 已攻单位 t=3.0 起手、t=3.05 取消重起手不偷减前摇
  const aSteal = mkUnit(0, 'a', 0, mkRanged(2.0, 0.8), 0, 0);
  const bDead = mkUnit(1, 'b', 0, mkDummy(500), 4, 0);
  const bLive = mkUnit(2, 'b', 1, mkDummy(500), 4, 1);
  aSteal.hasAttackedBefore = true;
  aSteal.nextAttackStartAt = 3.0;
  aSteal.windupStartAt = 3.0;
  aSteal.windupEndAt = 3.8;
  aSteal.windupTargetId = 1;
  aSteal.state = SIM2D_UNIT_STATE.Windup;
  bDead.alive = false;
  const stealUnits = [aSteal, bDead, bLive];
  const scratch = createSteeringScratch(4);
  const grid = new SpatialGrid(1.5, 4);
  grid.rebuild(stealUnits);
  const kiteOff = () => ({ enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false });
  runPhase1Steering({
    units: stealUnits,
    enemiesA: [aSteal],
    enemiesB: [bDead, bLive],
    grid,
    scratch,
    kiteA: kiteOff(),
    kiteB: kiteOff(),
    hasMeleeA: false,
    hasMeleeB: true,
    maxCombatR: 0.2,
    time: 3.05,
    dt: SIM2D_TICK_DT,
    estimateRangedDamage: () => 10,
    onKiteStart: () => undefined,
  });
  runPhase2WindupAndFire(
    {
      units: stealUnits,
      projectiles: [],
      pending: [],
      grid,
      neighbors: [],
      statsA: [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }],
      statsB: [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }],
      hooks: [],
      hookCtx: { time: 3.05, dt: SIM2D_TICK_DT, units: stealUnits, spawnUnit: () => null, spawnProjectile: () => undefined, emitEffect: () => undefined },
      friendlyFireOnAllies: false,
      maxOutlineR: 0.2,
      maxCombatR: 0.2,
      time: 3.05,
      dt: SIM2D_TICK_DT,
      nextProjId: () => 1,
      emitEffect: () => undefined,
      onRangedRelease: () => undefined,
      onMeleeContact: () => undefined,
      onRowDepleted: () => undefined,
      onDamageOccurred: () => undefined,
    },
    true,
  );

  // 5) 首次取消不触发冷却后撤且不触发 regen 交战百分比回血
  let kitedBeforeFirstFire = false;
  let hpBeforeFirstFire = 0;
  let firstFireSideEffectAt = -1;
  let killedForSideEffect = false;
  const seHook: Sim2dHook = {
    id: 'first-cancel-side-effects',
    onSpawn(_hCtx, u) {
      if (u.side === 'a') u.hp = 60;
    },
    onTick(hCtx, u) {
      if (u.side !== 'a') return;
      if (!killedForSideEffect && u.windupEndAt !== null && u.windupTargetId >= 0 && hCtx.time >= (u.windupStartAt ?? 0) + 0.35) {
        const tgt = hCtx.units[u.windupTargetId]!;
        tgt.alive = false;
        tgt.hp = 0;
        killedForSideEffect = true;
      }
      if (firstFireSideEffectAt < 0) {
        if (u.state === SIM2D_UNIT_STATE.Kiting) kitedBeforeFirstFire = true;
        hpBeforeFirstFire = u.hp;
      }
    },
    onProjectileSpawn(hCtx, atk) {
      if (atk.side === 'a' && firstFireSideEffectAt < 0) firstFireSideEffectAt = hCtx.time;
    },
  };
  const aRegenRow: Sim2dRowInput = { ...row(1, 1, mkRanged(2.5, 0.8, 1.5)), special: { regen: { flatRatePerSec: 0, combatPctPerSec: 0.1 } } };
  runSim2d(
    { a: [aRegenRow], b: [row(2, 2, mkDummy(500))], options: { maxTime: 4, kite: { a: true }, enabledHookIds: ['regen'], recordReplay: false } },
    { hooks: [seHook] },
  );

  return {
    phase1: { firstFireAt, hasAttackedAfterCancel },
    phase2Dead: runPhase2Case('dead'),
    phase2OutOfRange: runPhase2Case('outOfRange'),
    phase2Flash: runPhase2Case('flash'),
    cycles: {
      nonInt: measureMeanInterval(2.03, 0.77),
      equalDelay: measureMeanInterval(1.0, 1.0),
      clampedDelay: measureMeanInterval(1.0, 1.8),
      zeroDelay: measureMeanInterval(1.93, 0),
    },
    noSteal: { windupStartAt: aSteal.windupStartAt, windupEndAt: aSteal.windupEndAt },
    firstCancel: { kitedBeforeFirstFire, hpBeforeFirstFire, firstFireSideEffectAt },
  };
}

function resolveFull(uid: number, civ: string) {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
}

function kiteRow(uid: number, civ: string, count: number): Sim2dRowInput {
  return buildSim2dRowInput(resolveFull(uid, civ), count);
}

function mirrorMetrics(a: readonly Sim2dRowInput[], b: readonly Sim2dRowInput[], opts: { kiteA?: boolean; kiteB?: boolean; enabledHookIds?: readonly string[] } = {}) {
  const r1 = runSim2d({
    a,
    b,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: opts.kiteA, b: opts.kiteB }, ...(opts.enabledHookIds?.length ? { enabledHookIds: opts.enabledHookIds } : {}) },
  });
  const r2 = runSim2d({
    a: b,
    b: a,
    options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: opts.kiteB, b: opts.kiteA }, ...(opts.enabledHookIds?.length ? { enabledHookIds: opts.enabledHookIds } : {}) },
  });
  if (r1.status !== 'ok' || r2.status !== 'ok') throw new Error('expected ok in mirrorMetrics');
  return {
    r1,
    dDur: Math.abs(r1.summary.duration - r2.summary.duration),
    dHpA: Math.abs(r1.summary.a.total.hp - r2.summary.b.total.hp),
    dHpB: Math.abs(r1.summary.b.total.hp - r2.summary.a.total.hp),
  };
}

/** 供 sim2dKite.test.ts 复用：M1-M4 重骑追击拉扯远程、零前摇鹰排他对照与严格镜像核验。 */
export function runIssue2036KiteScenarios() {
  const bundlePair = (a: { uid: number; civ: string; n: number }[], b: { uid: number; civ: string; n: number }[]) =>
    buildSim2dSpecialBundle(
      ctx,
      a.map((x) => ({ resolved: resolveFull(x.uid, x.civ), count: x.n })),
      b.map((x) => ({ resolved: resolveFull(x.uid, x.civ), count: x.n })),
    );

  // M1 (bud=3000 49v22): 49 葡劲弩[ka=1] vs 22 法游侠
  const m1a = [kiteRow(492, 'Portuguese', 49)];
  const m1b = [kiteRow(569, 'Franks', 22)];
  const m1Mir = mirrorMetrics(m1a, m1b, { kiteA: true });
  const m1Batch = runSim2dBatch({ a: m1a, b: m1b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });

  // M2: 30 埃塞劲弩[ka=1] vs 20 保加利亚精锐骑兵（启用下马钩子）
  const m2b = bundlePair([{ uid: 492, civ: 'Ethiopians', n: 30 }], [{ uid: 1227, civ: 'Bulgarians', n: 20 }]);
  const m2Opts = { kite: { a: true }, enabledHookIds: m2b.enabledHookIds };
  const m2 = runSim2d({ a: m2b.a, b: m2b.b, options: { ...m2Opts, seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
  const m2Batch = runSim2dBatch({ a: m2b.a, b: m2b.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: m2Opts });

  // M3: 25 孟加拉精锐象弓[ka=1] vs 20 法游侠
  const m3a = [kiteRow(875, 'Bengalis', 25)];
  const m3b = [kiteRow(569, 'Franks', 20)];
  const m3 = runSim2d({ a: m3a, b: m3b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, kite: { a: true } } });
  const m3Batch = runSim2dBatch({ a: m3a, b: m3b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { a: true } } });

  // M4: 23 保加利亚精锐骑兵 vs 42 不列颠劲弩[kb=1]（启用下马钩子 + 镜像）
  const m4b = bundlePair([{ uid: 1227, civ: 'Bulgarians', n: 23 }], [{ uid: 492, civ: 'Britons', n: 42 }]);
  const m4Mir = mirrorMetrics(m4b.a, m4b.b, { kiteB: true, enabledHookIds: m4b.enabledHookIds });
  const m4Batch = runSim2dBatch({ a: m4b.a, b: m4b.b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED, options: { kite: { b: true }, enabledHookIds: m4b.enabledHookIds } });

  // 零前摇排他对照：25 孟加拉象弓[ka=1] vs 35 玛雅精锐鹰 (752)
  const eagleCtrl = runSim2dBatch({
    a: [kiteRow(875, 'Bengalis', 25)],
    b: [kiteRow(752, 'Mayans', 35)],
    runs: 10,
    baseSeed: SIM2D_DEFAULT_SEED,
    options: { kite: { a: true } },
  });

  const meta = (out: ReturnType<typeof runSim2dBatch>) =>
    out.status === 'ok' ? { runs: out.batch.runs, requestedRuns: out.batch.requestedRuns, deterministic: out.batch.deterministic } : null;
  return {
    m1Winner: m1Mir.r1.summary.winner,
    m1BatchBWins: m1Batch.status === 'ok' ? m1Batch.batch.bWins : -1,
    m1MaxErr: Math.max(m1Mir.dDur, m1Mir.dHpA, m1Mir.dHpB),
    m2Winner: m2.status === 'ok' ? m2.summary.winner : null,
    m2BatchBWins: m2Batch.status === 'ok' ? m2Batch.batch.bWins : -1,
    m3Winner: m3.status === 'ok' ? m3.summary.winner : null,
    m3BatchBWins: m3Batch.status === 'ok' ? m3Batch.batch.bWins : -1,
    m4Winner: m4Mir.r1.summary.winner,
    m4BatchAWins: m4Batch.status === 'ok' ? m4Batch.batch.aWins : -1,
    m4MaxErr: Math.max(m4Mir.dDur, m4Mir.dHpA, m4Mir.dHpB),
    eagleCtrlBWins: eagleCtrl.status === 'ok' ? eagleCtrl.batch.bWins : -1,
    batchMeta: [m1Batch, m2Batch, m3Batch, m4Batch, eagleCtrl].map(meta),
  };
}

/** 供 sim2dMeleeGeometry.test.ts 复用：M5-M7 近战/混编、R1/R5 高前摇远程与镜像对称核验。 */
export function runIssue2036MeleeRangedScenarios() {
  const f = (uid: number, civ: string) => makeCivFighter(uid, civ, 4, { techMode: 'full' });
  const pal = f(569, 'Franks');
  const frHalb = f(359, 'Franks');
  const m5a = [row(1372, 27, f(1372, 'Jurchens'))];
  const m5b = [row(569, 22, pal)];
  const m5Mir = mirrorMetrics(m5a, m5b);
  const bM5 = runSim2dBatch({ a: m5a, b: m5b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });

  const bM6 = runSim2dBatch({ a: [row(1018, 37, f(1018, 'Ethiopians'))], b: [row(569, 22, pal)], runs: 10, baseSeed: SIM2D_DEFAULT_SEED });

  const m7a = [row(567, 16, f(567, 'Dravidians')), row(875, 19, f(875, 'Dravidians'))];
  const m7b = [row(569, 15, pal), row(359, 33, frHalb)];
  const m7Mir = mirrorMetrics(m7a, m7b);
  const bM7 = runSim2dBatch({ a: m7a, b: m7b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });

  const r1a = [row(359, 25, f(359, 'Koreans')), row(829, 15, f(829, 'Koreans'))];
  const r1b = [row(1125, 60, f(1125, 'Malay'))];
  const r1Mir = mirrorMetrics(r1a, r1b);
  const bR1 = runSim2dBatch({ a: r1a, b: r1b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });

  const r5a = [row(1015, 30, f(1015, 'Malians'))];
  const r5b = [row(1125, 60, f(1125, 'Malay'))];
  const r5Mir = mirrorMetrics(r5a, r5b);
  const bR5 = runSim2dBatch({ a: r5a, b: r5b, runs: 10, baseSeed: SIM2D_DEFAULT_SEED });

  const meta = (out: ReturnType<typeof runSim2dBatch>) =>
    out.status === 'ok' ? { runs: out.batch.runs, requestedRuns: out.batch.requestedRuns, deterministic: out.batch.deterministic } : null;
  return {
    m5Winner: m5Mir.r1.summary.winner,
    m5BatchBWins: bM5.status === 'ok' ? bM5.batch.bWins : -1,
    m6BatchBWins: bM6.status === 'ok' ? bM6.batch.bWins : -1,
    m7Winner: m7Mir.r1.summary.winner,
    m7BatchBWins: bM7.status === 'ok' ? bM7.batch.bWins : -1,
    r1Winner: r1Mir.r1.summary.winner,
    r1WarWagonAlive: r1Mir.r1.summary.a.rows[1]!.alive,
    r1BatchAWins: bR1.status === 'ok' ? bR1.batch.aWins : -1,
    r5Winner: r5Mir.r1.summary.winner,
    r5Alive: r5Mir.r1.summary.a.total.alive,
    r5Duration: r5Mir.r1.summary.duration,
    r5BatchAWins: bR5.status === 'ok' ? bR5.batch.aWins : -1,
    batchMeta: [bM5, bM6, bM7, bR1, bR5].map(meta),
    maxMirrorErr: Math.max(m5Mir.dDur, m5Mir.dHpA, m5Mir.dHpB, m7Mir.dDur, m7Mir.dHpA, m7Mir.dHpB, r1Mir.dDur, r1Mir.dHpA, r1Mir.dHpB, r5Mir.dDur, r5Mir.dHpA, r5Mir.dHpB),
  };
}
