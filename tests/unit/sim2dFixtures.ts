/**
 * issue 2024：sim2d 单测共用构造器（供 sim2dEngine.test.ts 复用，控制单测文件行数在 ESLint 500 行阈值以内）。
 */
import { CORE } from '../../src/data/core';
import { isBallisticsActiveForUnit } from '../../src/domain/ballistics';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import type { SideSpec } from '../../src/domain/duelState';
import { resolveMeleeTrample } from '../../src/domain/meleeTrample';
import { resolvePassThrough, resolveRangedSplash } from '../../src/domain/rangedAoe';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_PROJ_KIND,
  type Sim2dDynamicProjectileRequest,
  type Sim2dHitInfo,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dRuntimeProjectile,
  type Sim2dSide,
} from '../../src/domain/sim2d';
import { runPhase4CommitDamage, type CombatContext } from '../../src/domain/sim2d/combat';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { createSpecialMechTelemetry } from '../../src/domain/sim2d/specialMechs';
import { createSecondaryProjectileHook } from '../../src/domain/sim2d/specialMechs/secondaryProjectile';
import { batchRunSeed } from '../../src/domain/sim2d/rng';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { allNumeric, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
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

/** 计算 2D 回放全部 10 个 TypedArray 总字节数（供性能/体积预算断言复用）。 */
export function replayByteSize(rep: Sim2dReplay): number {
  return (
    rep.times.byteLength +
    rep.unitFrames.byteLength +
    (rep.unitSpecialFrames?.byteLength ?? 0) +
    (rep.sideSpecialFrames?.byteLength ?? 0) +
    rep.rowAlive.byteLength +
    rep.rowHp.byteLength +
    rep.projFrameOffsets.byteLength +
    rep.projectiles.byteLength +
    rep.effectFrameOffsets.byteLength +
    rep.effects.byteLength
  );
}

/** 构造并执行 issue 2026 同 tick 过杀伤害夹紧探针（供 sim2dEngine.test.ts 复用）。 */
export function runPhase4OverkillProbe() {
  const unit = (id: number, side: 'a' | 'b', slotInRow: number, uid: number, fighter: Fighter, x: number, y: number) =>
    createRuntimeUnit({ id, side, rowIndex: 0, slotInRow, uid, fighter, x, y, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });
  const attacker = unit(0, 'a', 0, 1, makeSynth({ name: 'Attacker' }), -1, 0);
  const victim = unit(1, 'b', 0, 2, makeSynth({ name: 'Victim', hp: 30 }), 1, 0);
  const ally = unit(2, 'a', 1, 3, makeSynth({ name: 'Ally', hp: 20 }), -1, 1);
  const units = [attacker, victim, ally];
  const statsA = [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }];
  const statsB = [{ damageDealt: 0, friendlyFireDamage: 0, friendlyFireKills: 0, shotsFired: 0, shotsHit: 0, strayHits: 0 }];
  const hits: Sim2dHitInfo[] = [];
  const damaged: number[] = [];
  let deaths = 0;
  const hook: Sim2dHook = {
    id: 'effective-damage-probe',
    onHit: (_ctx, _attacker, _target, hit) => hits.push(hit),
    onDamaged: (_ctx, _victim, _attacker, damage) => damaged.push(damage),
    onDeath: () => deaths++,
  };
  const hookCtx: Sim2dHookContext = {
    time: 0,
    dt: 0.05,
    units,
    spawnUnit: () => null,
    spawnProjectile: () => undefined,
    emitEffect: () => undefined,
  };
  const damage = (victimId: number, amount: number, isSplash = false) => ({
    attackerId: 0,
    attackerSide: 'a' as const,
    attackerRowIndex: 0,
    victimId,
    damage: amount,
    isStray: false,
    isSplash,
    isPassThrough: false,
    isMelee: true,
  });
  const pending = [damage(1, 20), damage(1, 20), damage(1, 20), damage(2, 5, true)];
  const combatCtx: CombatContext = {
    units,
    projectiles: [],
    pending,
    grid: new SpatialGrid(1.5, 8),
    neighbors: [],
    statsA,
    statsB,
    hooks: [hook],
    hookCtx,
    friendlyFireOnAllies: true,
    maxOutlineR: 0.2,
    maxCombatR: 0.2,
    time: 0,
    dt: 0.05,
    nextProjId: () => 1,
    emitEffect: () => undefined,
    onRangedRelease: () => undefined,
    onMeleeContact: () => undefined,
    onRowDepleted: () => undefined,
    onDamageOccurred: () => undefined,
  };
  runPhase4CommitDamage(combatCtx);
  return { statsA, hits, damaged, deaths, victim, ally, pending };
}

/** 供 sim2dSpecialMechs.test.ts 复用的特色机制对局解析与执行辅助。 */
export function mustResolve(spec: SideSpec): Resolved {
  const s = resolve(ctx, CORE.unitById, spec, spec.uid);
  if (isUnavail(s)) throw new Error(`Expected available side: ${spec.uid}@${spec.civ}`);
  return s;
}

export function runMatch(
  aList: readonly { spec: SideSpec; count: number }[],
  bList: readonly { spec: SideSpec; count: number }[],
  opts: { seed?: number; withHooks?: boolean; recordReplay?: boolean; runtimeHooks?: readonly Sim2dHook[] } = {},
) {
  const aItems = aList.map((x) => ({ resolved: mustResolve(x.spec), count: x.count }));
  const bItems = bList.map((x) => ({ resolved: mustResolve(x.spec), count: x.count }));
  const bundle = buildSim2dSpecialBundle(ctx, aItems, bItems);
  const res = runSim2d(
    {
      a: bundle.a,
      b: bundle.b,
      options: {
        seed: opts.seed ?? 188329,
        recordReplay: opts.recordReplay ?? true,
        ...(opts.withHooks !== false && bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
      },
    },
    opts.runtimeHooks?.length ? { hooks: opts.runtimeHooks } : undefined,
  );
  return { bundle, res };
}

export function expectOk(outcome: Sim2dOutcome) {
  if (outcome.status !== 'ok') throw new Error(outcome.message);
  return outcome;
}

const sp = (uid: number, civ: string): SideSpec => ({ uid, civ, age: 4, techs: 'f' });
export const specItem = (uid: number, civ: string, count: number) => ({ spec: sp(uid, civ), count });

export const SIM2D_STATS_SCENARIOS = [
  { id: 'eth10', a: [specItem(588, 'Ethiopians', 10)], b: [specItem(6, 'Spanish', 50)], damageA: 1750 },
  { id: 'eth9', a: [specItem(588, 'Ethiopians', 9)], b: [specItem(6, 'Spanish', 52)], damageA: 1820 },
  { id: 'celts10', a: [specItem(588, 'Celts', 10)], b: [specItem(6, 'Spanish', 50)], damageA: 1750 },
  { id: 'danes10', a: [specItem(588, 'Danes', 10)], b: [specItem(6, 'Spanish', 50)], damageA: 1750 },
  { id: 'organ-aztec', a: [specItem(1003, 'Portuguese', 22)], b: [specItem(492, 'Aztecs', 41)], damageA: 1640 },
  { id: 'organ-goth', a: [specItem(1003, 'Portuguese', 22)], b: [specItem(567, 'Goths', 59)] },
  { id: 'organ-briton', a: [specItem(1003, 'Portuguese', 22)], b: [specItem(492, 'Britons', 41)] },
  { id: 'hussite-briton', a: [specItem(1706, 'Bohemians', 15)], b: [specItem(492, 'Britons', 42)], damageA: 1680 },
  { id: 'ckn-briton', a: [specItem(559, 'Chinese', 40)], b: [specItem(492, 'Britons', 42)], damageA: 1680 },
  { id: 'kipchak-briton', a: [specItem(1233, 'Cumans', 31)], b: [specItem(492, 'Britons', 42)], damageA: 1680 },
  { id: 'maya-briton', a: [specItem(6, 'Mayans', 50)], b: [specItem(492, 'Britons', 42)], damageA: 1680 },
] as const;

export const SIM2D_SECONDARY_CASES = [
  { id: 'ckn', a: specItem(73, 'Chinese', 5), b: specItem(569, 'Franks', 6), secondary: true },
  { id: 'elite-ckn', a: specItem(559, 'Chinese', 5), b: specItem(569, 'Franks', 6), secondary: true },
  { id: 'kipchak', a: specItem(1231, 'Cumans', 5), b: specItem(569, 'Franks', 6), secondary: true },
  { id: 'elite-kipchak', a: specItem(1233, 'Cumans', 5), b: specItem(569, 'Franks', 6), secondary: true },
  { id: 'merc-kipchak', a: specItem(1260, 'Cumans', 5), b: specItem(569, 'Franks', 6), secondary: true },
  { id: 'organ', a: specItem(1001, 'Portuguese', 5), b: specItem(567, 'Japanese', 10), secondary: true },
  { id: 'elite-organ', a: specItem(1003, 'Portuguese', 5), b: specItem(567, 'Japanese', 10), secondary: true },
  { id: 'hussite', a: specItem(1704, 'Bohemians', 4), b: specItem(492, 'Britons', 10), secondary: true },
  { id: 'elite-hussite', a: specItem(1706, 'Bohemians', 4), b: specItem(492, 'Britons', 10), secondary: true },
  { id: 'thirisadai', a: specItem(1750, 'Dravidians', 3), b: specItem(442, 'Franks', 5), secondary: true },
  { id: 'maya-elite-skirm', a: specItem(6, 'Mayans', 10), b: specItem(492, 'Britons', 10), secondary: true },
  { id: 'maya-skirm', a: specItem(7, 'Mayans', 10), b: specItem(492, 'Britons', 10), secondary: true },
  { id: 'armenian-galley', a: specItem(539, 'Armenians', 4), b: specItem(442, 'Franks', 4), secondary: true },
  { id: 'armenian-war-galley', a: specItem(21, 'Armenians', 4), b: specItem(442, 'Franks', 4), secondary: true },
  { id: 'armenian-galleon', a: specItem(442, 'Armenians', 4), b: specItem(21, 'Franks', 4), secondary: true },
  { id: 'heavy-scorpion', a: specItem(542, 'Bulgarians', 4), b: specItem(492, 'Italians', 12), secondary: false },
  { id: 'siege-onager', a: specItem(588, 'Bulgarians', 2), b: specItem(492, 'Italians', 12), secondary: false },
] as const;

export interface SecondaryRadialShot {
  readonly side: Sim2dSide;
  readonly primaryTargetId: number;
  readonly baseX: number;
  readonly baseY: number;
  readonly landX: number;
  readonly landY: number;
  readonly radial: number;
  readonly isAccurate: boolean;
}

function dispersionShooter(accuracyDispersion: number): Fighter {
  return makeSynth({
    name: 'DispersionShooter',
    hp: 10000,
    attack: { 穿刺: 1 },
    rof: 0.5,
    acc: 0,
    ranged: true,
    rng: 2,
    cost: {},
    contact: { ...makeSynth().contact!, speed: 0.6, projectileSpeed: 20, accuracyDispersion, attackDelaySeconds: 0, firstHitDelay: 0, repeatableAttack: true },
  });
}

function dispersionTarget(outlineRadius: number): Fighter {
  return makeSynth({
    name: 'DispersionTarget',
    hp: 10000,
    attack: { 近战: 1 },
    rof: 100,
    rng: 0,
    cost: {},
    contact: {
      ...makeSynth().contact!,
      radiusX: outlineRadius,
      radiusY: outlineRadius,
      outlineRadiusX: outlineRadius,
      outlineRadiusY: outlineRadius,
      speed: 0,
    },
  });
}

export function createSecondarySpawnRecorder() {
  const shots: SecondaryRadialShot[] = [];
  let wrapped = false;
  const hook: Sim2dHook = {
    id: 'secondary-spawn-recorder',
    onSpawn(ctx) {
      if (wrapped) return;
      wrapped = true;
      const original = ctx.spawnProjectile;
      ctx.spawnProjectile = (req) => {
        const attacker = req.attackerId >= 0 ? ctx.units[req.attackerId] : undefined;
        const target = req.primaryTargetId !== undefined && req.primaryTargetId >= 0 ? ctx.units[req.primaryTargetId] : undefined;
        const baseX = target?.x ?? req.targetX;
        const baseY = target?.y ?? req.targetY;
        shots.push({
          side: attacker?.side ?? 'a',
          primaryTargetId: req.primaryTargetId ?? -1,
          baseX,
          baseY,
          landX: req.targetX,
          landY: req.targetY,
          radial: Math.hypot(req.targetX - baseX, req.targetY - baseY),
          isAccurate: req.isAccurate ?? true,
        });
        original(req);
      };
    },
  };
  return { hook, shots };
}

export function runSecondaryDispersionProbe(outlineRadius: number, accuracyDispersion: number, opts: { swapped?: boolean; seed?: number } = {}) {
  const shooter: Sim2dRowInput = {
    uid: 9101,
    count: 1,
    fighter: dispersionShooter(accuracyDispersion),
    special: { secondaryProjectile: { mode: 'secondary-entity', count: 1, attacks: { 穿刺: 1 } } },
  };
  const target: Sim2dRowInput = { uid: 9102, count: 1, fighter: dispersionTarget(outlineRadius) };
  const recorder = createSecondarySpawnRecorder();
  const primary: SecondaryRadialShot[] = [];
  const primaryProbe: Sim2dHook = {
    id: 'secondary-primary-probe',
    onProjectileSpawn(ctx, attacker, p) {
      const t = p.primaryTargetId >= 0 ? ctx.units[p.primaryTargetId] : undefined;
      const baseX = t?.x ?? p.landX;
      const baseY = t?.y ?? p.landY;
      primary.push({
        side: attacker.side,
        primaryTargetId: p.primaryTargetId,
        baseX,
        baseY,
        landX: p.landX,
        landY: p.landY,
        radial: Math.hypot(p.landX - baseX, p.landY - baseY),
        isAccurate: p.isAccurate,
      });
    },
  };
  const rows = opts.swapped ? { a: [target], b: [shooter] } : { a: [shooter], b: [target] };
  const res = runSim2d(
    { ...rows, options: { seed: opts.seed ?? 188329, maxTime: 8, recordReplay: false, enabledHookIds: ['secondary-projectile'] } },
    { hooks: [recorder.hook, primaryProbe] },
  );
  expectOk(res);
  return { primary, secondary: recorder.shots };
}

function makeProbeUnit(id: number, side: Sim2dSide, uid: number, fighter: Fighter, x: number, y = 0, slotInRow = 0) {
  const facing = side === 'a' ? 0 : Math.PI;
  return createRuntimeUnit({ id, side, rowIndex: 0, slotInRow, uid, fighter, x, y, facing, battleSeed: 1, isDynamicSpawn: false });
}

function directSecondaryProbe(opts: { primaryTargetId: number; accurate?: boolean; withTarget?: boolean; rollCounter?: { value: number } }) {
  const fighter = { ...dispersionShooter(0.33), acc: opts.accurate ? 1 : 0 };
  const targetFighter = dispersionTarget(0.6);
  const attacker = makeProbeUnit(0, 'a', 9101, fighter, -1);
  const target = makeProbeUnit(1, 'b', 9102, targetFighter, 1);
  attacker.rngState = 37;
  const input: Sim2dInput = {
    a: [{ uid: 9101, count: 1, fighter, special: { secondaryProjectile: { mode: 'secondary-entity', count: 1, attacks: { 穿刺: 1 } } } }],
    b: [{ uid: 9102, count: 1, fighter: targetFighter }],
  };
  const spawned: Sim2dDynamicProjectileRequest[] = [];
  const primary: Sim2dRuntimeProjectile = {
    id: 1,
    attackerId: 0,
    attackerSide: 'a',
    attackerRowIndex: 0,
    attackerFighter: fighter,
    attackerBlastLevel: 0,
    primaryTargetId: opts.primaryTargetId,
    startX: -1,
    startY: 0,
    landX: 1,
    landY: 0,
    dirX: 1,
    dirY: 0,
    flightDist: 2,
    maxTravelDist: 2,
    speed: 7,
    kind: SIM2D_PROJ_KIND.Arrow,
    tier: 'single',
    isAccurate: opts.accurate === true,
    isSecondary: false,
    damageMultiplier: 1,
    x: -1,
    y: 0,
    traveled: 0,
    active: true,
    hitCount: 0,
    hitUnitIds: new Set<number>(),
  };
  createSecondaryProjectileHook(input, createSpecialMechTelemetry()).onProjectileSpawn?.(
    {
      time: 0,
      dt: 0.05,
      units: opts.withTarget ? [attacker, target] : [attacker],
      spawnUnit: () => null,
      spawnProjectile: (req) => spawned.push(req),
      emitEffect: () => undefined,
      ...(opts.rollCounter ? { recordStochasticRoll: () => opts.rollCounter!.value++ } : {}),
    },
    attacker,
    primary,
  );
  return { request: spawned[0], baseX: 1, baseY: 0 };
}

export const runOrphanSecondaryProbe = (primaryTargetId: number) => directSecondaryProbe({ primaryTargetId });
export const runTargetMissSecondaryProbe = () => directSecondaryProbe({ primaryTargetId: 1, withTarget: true });
export const runAccurateSecondaryProbe = () => directSecondaryProbe({ primaryTargetId: 1, accurate: true, withTarget: true });
export const runCountedTargetMissSecondaryProbe = (rollCounter: { value: number }) => directSecondaryProbe({ primaryTargetId: 1, withTarget: true, rollCounter });

export function specWithoutThumb(uid: number, civ: string): SideSpec {
  const full = mustResolve({ uid, civ, age: 4, techs: 'f' });
  return { uid, civ, age: 4, techs: [...full.sel].filter((id) => id !== 437).sort((a, b) => a - b) };
}

export const specNoThumbItem = (uid: number, civ: string, count: number) => ({ spec: specWithoutThumb(uid, civ), count });
