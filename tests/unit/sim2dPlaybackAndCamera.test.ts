/**
 * 阶段 1 纯领域与纯函数底座单测：
 * 弹道 7 分支回填、有符号距离零过冲、终局残弹、预算舍弃、AC-5 零漂移、单位插值、确定性镜头 V4 Fast（含 106v106 平局镜像回归）与 client.ts 依赖守卫。
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyCameraPan,
  applyCameraZoomAt,
  buildSim2dCameraTrajectory,
  clampManualOverride,
  sampleSim2dCamera,
  type Sim2dCameraRect,
  type Sim2dCameraReplayInput,
} from '../../src/domain/sim2d/camera';
import type { CombatContext } from '../../src/domain/sim2d/combat';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { locateSim2dSample, sampleSim2dProjectile, sampleSim2dUnitsInto, type Sim2dSampledProjectile } from '../../src/domain/sim2d/interpolation';
import { runPhase3Projectiles } from '../../src/domain/sim2d/projectiles';
import { Sim2dRecorder } from '../../src/domain/sim2d/recorder';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createEmptyRowCombatStats } from '../../src/domain/sim2d/summary';
import { SIM2D_PROJ_END_STRIDE } from '../../src/domain/sim2d/types';
import { collectReplayTransferables } from '../../src/domain/sim2d/worker';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_MAX_REPLAY_BYTES,
  SIM2D_PROJ_KIND,
  SIM2D_PROJ_STRIDE,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dHook,
  type Sim2dReplay,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
  type Sim2dUnitMeta,
} from '../../src/domain/sim2d';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT } from '../../scripts/check-layers.mjs';
import { makeCivFighter, makeSynth, row } from './sim2dFixtures';

const isAlive = (st: number) => st !== SIM2D_UNIT_STATE.Dead && st !== SIM2D_UNIT_STATE.Unborn;
const isEng = (st: number) => st === SIM2D_UNIT_STATE.Windup || st === SIM2D_UNIT_STATE.Attacking || st === SIM2D_UNIT_STATE.Kiting;

function makeCombatUnit(id: number, side: 'a' | 'b', x: number, y: number, r = 0.25, extra: Partial<Parameters<typeof makeSynth>[0]> = {}): Sim2dRuntimeUnit {
  const f = makeSynth({
    hp: 200, attack: { 穿刺: 10 }, armor: { 近战: 0, 穿刺: 0 }, ranged: true, rng: 8,
    contact: { radiusX: r, radiusY: r, outlineRadiusX: r, outlineRadiusY: r, speed: 1, minRange: 0, firstHitDelay: 0, attackDelaySeconds: 0, repeatableAttack: true, projectileSpeed: 10 },
    ...extra,
  });
  return createRuntimeUnit({ id, side, rowIndex: 0, slotInRow: id, uid: 1, fighter: f, x, y, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false });
}

function makeTestProjectile(id: number, atk: Sim2dRuntimeUnit, over: Partial<Sim2dRuntimeProjectile> = {}): Sim2dRuntimeProjectile {
  const landX = over.landX ?? 6, landY = over.landY ?? 0, startX = over.startX ?? atk.x, startY = over.startY ?? atk.y;
  const dist = Math.max(1e-6, Math.hypot(landX - startX, landY - startY));
  return {
    id, attackerId: atk.id, attackerSide: atk.side, attackerRowIndex: 0, attackerFighter: atk.fighter, attackerBlastLevel: 2,
    primaryTargetId: -1, startX, startY, landX, landY, dirX: (landX - startX) / dist, dirY: (landY - startY) / dist,
    flightDist: dist, maxTravelDist: over.maxTravelDist ?? dist, speed: over.speed ?? 10, kind: SIM2D_PROJ_KIND.Arrow,
    tier: 'single', isAccurate: true, isSecondary: false, damageMultiplier: 1, x: startX, y: startY, traveled: 0,
    active: true, hitCount: 0, hitUnitIds: new Set<number>(), ...over,
  };
}

function makeDirectCombatCtx(units: Sim2dRuntimeUnit[], projectiles: Sim2dRuntimeProjectile[], onProjectileEnd: (id: number, x: number, y: number) => void, hooks: Sim2dHook[] = []): CombatContext {
  const grid = new SpatialGrid(1.5, 64);
  grid.rebuild(units);
  const noop = () => undefined;
  return {
    units, projectiles, pending: [], grid, neighbors: [], statsA: [createEmptyRowCombatStats()], statsB: [createEmptyRowCombatStats()], hooks,
    hookCtx: { time: 0, dt: 0.2, units, spawnUnit: () => null, spawnProjectile: noop, emitEffect: noop, recordEvent: noop, recordStochasticRoll: noop, requestForceCapture: noop, queueReflectionDamage: noop, queueDotDamage: noop, notifyUnitHealed: noop },
    friendlyFireOnAllies: false, maxOutlineR: 0.5, maxCombatR: 0.5, time: 0, dt: 0.2, nextProjId: () => 999,
    emitEffect: noop, onRangedRelease: noop, onMeleeContact: noop, onRowDepleted: noop, onDamageOccurred: noop, onProjectileEnd,
  };
}

function checkProjSampling(replay: Sim2dReplay, dts: readonly number[]) {
  expect(replay.projEndPos).toBeDefined();
  const totalProj = replay.projectiles.length / SIM2D_PROJ_STRIDE;
  expect(replay.projEndPos!.length).toBe(totalProj * SIM2D_PROJ_END_STRIDE);
  const out: Sim2dSampledProjectile = { x: 0, y: 0, vx: 0, vy: 0, sideCode: 0, kindCode: 0, progress: 0, visible: true };
  let strays = 0, maxOvershoot = 0;
  for (let i = 0; i < totalProj; i++) {
    const o = i * SIM2D_PROJ_STRIDE, eo = i * SIM2D_PROJ_END_STRIDE;
    const x0 = replay.projectiles[o]!, y0 = replay.projectiles[o + 1]!, vx = replay.projectiles[o + 2]!, vy = replay.projectiles[o + 3]!;
    const ex = replay.projEndPos![eo]!, ey = replay.projEndPos![eo + 1]!;
    expect(Number.isFinite(ex) && Number.isFinite(ey)).toBe(true);
    const speed = Math.hypot(vx, vy);
    if (speed <= 1e-6) continue;
    const signedRem = ((ex - x0) * vx + (ey - y0) * vy) / speed;
    for (const dt of dts) {
      sampleSim2dProjectile(replay, i, dt, dt > 0, out);
      if (signedRem < -1e-4) {
        if (out.visible) strays++;
      } else if (out.visible) {
        const sAfter = ((ex - out.x) * vx + (ey - out.y) * vy) / speed;
        if (sAfter < -1e-4) maxOvershoot = Math.max(maxOvershoot, -sAfter);
      }
    }
  }
  return { strays, maxOvershoot };
}

function mirrorCameraReplay(r: Sim2dCameraReplayInput): Sim2dCameraReplayInput {
  const uf = new Float32Array(r.unitFrames.length);
  for (let k = 0; k < r.unitFrames.length; k++) uf[k] = k % SIM2D_UNIT_FRAME_STRIDE === 0 ? -r.unitFrames[k]! : r.unitFrames[k]!;
  return { ...r, bounds: { ...r.bounds, minX: -r.bounds.maxX, maxX: -r.bounds.minX }, unitFrames: uf, units: r.units.map((u) => ({ ...u, side: u.side === 'a' ? 'b' : 'a' })) };
}

function auditCamera(r: Sim2dCameraReplayInput, w: number, h: number) {
  const ar = w / h, traj = buildSim2dCameraTrajectory(r, ar), ov = traj.overview;
  let overBound = 0, totallyOut = 0, hiddenSide = 0, maxPan = 0;
  for (let f = 0; f < r.frameCount; f++) {
    const cx = traj.cx[f]!, cy = traj.cy[f]!, hw = traj.halfW[f]!, hh = hw / ar;
    if (cx - hw < ov.cx - ov.halfW - 1e-4 || cx + hw > ov.cx + ov.halfW + 1e-4 || cy - hh < ov.cy - ov.halfH - 1e-4 || cy + hh > ov.cy + ov.halfH + 1e-4) overBound++;
    if (f > 0) maxPan = Math.max(maxPan, Math.hypot(cx - traj.cx[f - 1]!, cy - traj.cy[f - 1]!) / Math.max(0.05, r.times[f]! - r.times[f - 1]!));
    let aA = 0, aB = 0, vA = 0, vB = 0, eT = 0, eV = 0;
    for (let i = 0; i < r.unitCount; i++) {
      const o = (f * r.unitCount + i) * SIM2D_UNIT_FRAME_STRIDE, st = r.unitFrames[o + 4]!;
      if (!isAlive(st)) continue;
      const x = r.unitFrames[o]!, y = r.unitFrames[o + 1]!;
      const inV = x >= cx - hw - 1e-4 && x <= cx + hw + 1e-4 && y >= cy - hh - 1e-4 && y <= cy + hh + 1e-4;
      if (r.units[i]!.side === 'a') { aA++; if (inV) vA++; } else { aB++; if (inV) vB++; }
      if (isEng(st)) { eT++; if (inV) eV++; }
    }
    if (eT > 0 && eV === 0) totallyOut++;
    if (aA > 0 && aB > 0 && (vA === 0 || vB === 0)) hiddenSide++;
  }
  return { traj, overBound, totallyOut, hiddenSide, maxPan };
}

function makeSyntheticReplay(frameCount: number, pointsPerFrame: number[][][]): Sim2dCameraReplayInput {
  const unitCount = pointsPerFrame[0]!.length;
  const uf = new Float32Array(frameCount * unitCount * SIM2D_UNIT_FRAME_STRIDE);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let f = 0; f < frameCount; f++) {
    for (let i = 0; i < unitCount; i++) {
      const p = pointsPerFrame[f]![i]!, o = (f * unitCount + i) * SIM2D_UNIT_FRAME_STRIDE;
      uf[o] = p[0]!; uf[o + 1] = p[1]!; uf[o + 2] = p[2]!; uf[o + 3] = p[3]!; uf[o + 4] = p[4]!;
      if (p[0]! < minX) minX = p[0]!; if (p[0]! > maxX) maxX = p[0]!;
      if (p[1]! < minY) minY = p[1]!; if (p[1]! > maxY) maxY = p[1]!;
    }
  }
  return {
    frameCount, unitCount,
    units: pointsPerFrame[0]!.map((_, i) => ({ side: i % 2 === 0 ? 'a' : 'b', outlineRadius: 0.2 })) as Sim2dUnitMeta[],
    times: Float64Array.from({ length: frameCount }, (_, i) => i * 0.1),
    unitFrames: uf,
    bounds: { minX, maxX, minY, maxY },
  };
}

describe('sim2d Stage 1: projectile end backfill, budget, transferables & zero drift', () => {
  it('reports real sweep termination coordinates across all 7 projectile exit branches in projectiles.ts', () => {
    const ends = new Map<number, [number, number]>();
    const onEnd = (id: number, x: number, y: number) => ends.set(id, [x, y]);
    const atk = makeCombatUnit(0, 'a', 0, 0);
    const enemy = makeCombatUnit(1, 'b', 1.0, 0, 0.25);
    const stray = makeCombatUnit(2, 'b', 4.5, 0, 0.25);

    const splashAtk = makeCombatUnit(0, 'a', 0, 0, 0.25, { rangedSplash: { radius: 1.5, damage: 0.5 } });
    runPhase3Projectiles(makeDirectCombatCtx([splashAtk, enemy], [makeTestProjectile(1, splashAtk, { tier: 'ranged-splash', landX: 1.5, flightDist: 1.5, maxTravelDist: 1.5 })], onEnd));
    runPhase3Projectiles(makeDirectCombatCtx([atk, enemy], [makeTestProjectile(2, atk, { tier: 'pass-through', landX: 4, flightDist: 4, maxTravelDist: 6 })], onEnd, [{ id: 'blk', onProjectileIntercept: () => ({ action: 'block' }) }]));
    runPhase3Projectiles(makeDirectCombatCtx([atk], [makeTestProjectile(3, atk, { tier: 'pass-through', landX: 1.2, maxTravelDist: 1.5 })], onEnd));
    runPhase3Projectiles(makeDirectCombatCtx([atk, enemy], [makeTestProjectile(4, atk, { primaryTargetId: enemy.id, isAccurate: true, landX: 6 })], onEnd));
    runPhase3Projectiles(makeDirectCombatCtx([atk, stray], [makeTestProjectile(5, atk, { primaryTargetId: 99, isAccurate: true, landX: 5.0, x: 4.8, traveled: 4.8, flightDist: 5.0, maxTravelDist: 5.0 })], onEnd));
    runPhase3Projectiles(makeDirectCombatCtx([atk, stray], [makeTestProjectile(6, atk, { primaryTargetId: 99, isAccurate: false, landX: 5.0, x: 4.2, traveled: 4.2, flightDist: 5.0, maxTravelDist: 5.0 })], onEnd));
    runPhase3Projectiles(makeDirectCombatCtx([atk], [makeTestProjectile(7, atk, { primaryTargetId: 99, isAccurate: false, landX: 5.0, x: 4.2, traveled: 4.2, flightDist: 5.0, maxTravelDist: 5.0 })], onEnd));

    expect([1, 2, 3, 4, 5, 6, 7].map((id) => ends.get(id)?.[0])).toSatisfy((xs: number[]) =>
      [1.5, 1.0, 1.5, 1.0, 4.5, 4.5, 5.0].every((exp, i) => Math.abs(xs[i]! - exp) < 1e-4),
    );
  });

  it('produces zero overshoot and zero strays across 10Hz/5Hz/3.3Hz replays and handles residual in-flight projectiles', () => {
    const arb = makeCivFighter(492, 'Britons', 4, { techMode: 'full' });
    const pal = makeCivFighter(569, 'Franks', 4, { techMode: 'full' });
    const ona = makeCivFighter(550, 'Mongols', 4, { techMode: 'full' });
    const scorp = makeCivFighter(542, 'Khmer', 4, { techMode: 'full' });
    const dts = [0, 0.016, 0.025, 0.05, 0.08];

    const mixed = runSim2d({ a: [row(492, 16, arb), row(542, 4, scorp)], b: [row(569, 12, pal), row(550, 4, ona)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, snapshotFps: 10 } });
    expect(mixed.status === 'ok' && mixed.replay !== undefined).toBe(true);
    if (mixed.status === 'ok' && mixed.replay) expect(checkProjSampling(mixed.replay, dts)).toEqual({ strays: 0, maxOvershoot: 0 });

    for (const fps of [5, 10 / 3]) {
      const r = runSim2d({ a: [row(492, 24, arb)], b: [row(569, 20, pal)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, snapshotFps: fps } });
      expect(r.status === 'ok' && r.replay !== undefined).toBe(true);
      if (r.status === 'ok' && r.replay) expect(checkProjSampling(r.replay, dts)).toEqual({ strays: 0, maxOvershoot: 0 });
    }

    const cut = runSim2d({ a: [row(492, 10, arb)], b: [row(492, 10, arb)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, maxTime: 1.5 } });
    expect(cut.status === 'ok' && cut.replay !== undefined).toBe(true);
    if (cut.status === 'ok' && cut.replay) expect(checkProjSampling(cut.replay, dts)).toEqual({ strays: 0, maxOvershoot: 0 });
  });

  it('omits projEndPos when zero projectiles (8 transferables) or over 5 MiB budget, and skips recording when false', () => {
    const pal = makeCivFighter(569, 'Franks', 4, { techMode: 'full' });
    const halb = makeCivFighter(359, 'Bulgarians', 4, { techMode: 'full' });
    const melee = runSim2d({ a: [row(569, 4, pal)], b: [row(359, 6, halb)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    const noRep = runSim2d({ a: [row(569, 4, pal)], b: [row(359, 6, halb)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(melee.status === 'ok' && noRep.status === 'ok').toBe(true);
    if (melee.status === 'ok' && noRep.status === 'ok') {
      expect(melee.replay?.projEndPos).toBeUndefined();
      expect(noRep.replay).toBeUndefined();
      const transfers = collectReplayTransferables(melee.replay);
      expect(transfers).toHaveLength(8);
      expect(new Set(transfers).size).toBe(8);
      expect({ ...melee.summary, computeMs: 0 }).toEqual({ ...noRep.summary, computeMs: 0 });
    }

    const rec = new Sim2dRecorder(true, 1, 1, 10);
    const uA = makeCombatUnit(0, 'a', 0, 0), uB = makeCombatUnit(1, 'b', 4, 0);
    const projs = Array.from({ length: 240 }, (_, i) => makeTestProjectile(i + 1, uA));
    for (let f = 0; f < 660; f++) rec.capture(f * 0.1, [uA, uB], projs, f === 0);
    for (const p of projs) rec.recordProjectileEnd(p.id, p.landX, p.landY);
    const overRep = rec.finalize([
      { id: 0, side: 'a', rowIndex: 0, uid: 1, name: 'A', maxHp: 100, collisionRadius: 0.2, outlineRadius: 0.2, ranged: true, rng: 8, cost: {}, costTotal: 0 },
      { id: 1, side: 'b', rowIndex: 0, uid: 2, name: 'B', maxHp: 100, collisionRadius: 0.2, outlineRadius: 0.2, ranged: true, rng: 8, cost: {}, costTotal: 0 },
    ])!;
    expect(overRep.frameCount).toBe(660);
    expect(overRep.projEndPos).toBeUndefined();
    const baseBytes = overRep.times.byteLength + overRep.unitFrames.byteLength + overRep.rowAlive.byteLength + overRep.rowHp.byteLength + overRep.projFrameOffsets.byteLength + overRep.projectiles.byteLength + overRep.effectFrameOffsets.byteLength + overRep.effects.byteLength;
    expect(baseBytes).toBeLessThanOrEqual(SIM2D_MAX_REPLAY_BYTES);
    expect(baseBytes + (overRep.projectiles.length / SIM2D_PROJ_STRIDE) * SIM2D_PROJ_END_STRIDE * 4).toBeGreaterThan(SIM2D_MAX_REPLAY_BYTES);
  });

  it('keeps fixed-seed summary, times and base channels identical and populates unit.speed', () => {
    const arb = makeCivFighter(492, 'Britons', 4, { techMode: 'full' });
    const pal = makeCivFighter(569, 'Franks', 4, { techMode: 'full' });
    const r1 = runSim2d({ a: [row(492, 10, arb)], b: [row(569, 10, pal)], options: { seed: 4242, recordReplay: true } });
    const r2 = runSim2d({ a: [row(492, 10, arb)], b: [row(569, 10, pal)], options: { seed: 4242, recordReplay: true } });
    const rNo = runSim2d({ a: [row(492, 10, arb)], b: [row(569, 10, pal)], options: { seed: 4242, recordReplay: false } });
    expect(r1.status === 'ok' && r2.status === 'ok' && rNo.status === 'ok').toBe(true);
    if (r1.status === 'ok' && r2.status === 'ok' && rNo.status === 'ok') {
      expect({ ...r1.summary, computeMs: 0 }).toEqual({ ...rNo.summary, computeMs: 0 });
      expect(r1.replay!.units.every((u) => typeof u.speed === 'number' && u.speed > 0)).toBe(true);
      expect(r1.replay!.frameCount).toBe(r2.replay!.frameCount);
      expect(r1.replay!.times).toEqual(r2.replay!.times);
      expect(r1.replay!.unitFrames).toEqual(r2.replay!.unitFrames);
      expect(r1.replay!.projectiles).toEqual(r2.replay!.projectiles);
      expect(r1.replay!.projEndPos).toEqual(r2.replay!.projEndPos);
    }
  });
});

describe('sim2d Stage 1: interpolation contract', () => {
  it('interpolates alive/Kiting units with shortest-angle wrap, keeps Dead/Unborn/building/overspeed discrete, and freezes missing projEndPos', () => {
    const times = new Float64Array([0, 0.1]);
    const c = locateSim2dSample(times, 0.05, true);
    expect(c).toEqual({ f0: 0, f1: 1, alpha: 0.5, dt: 0.05, dtSpan: 0.1 });
    expect(locateSim2dSample(times, 0.05, false)).toMatchObject({ f0: 0, alpha: 0, dt: 0 });

    const units: Sim2dUnitMeta[] = [
      { id: 0, side: 'a', rowIndex: 0, uid: 1, name: 'Kiter', maxHp: 10, speed: 1.5, collisionRadius: 0.2, outlineRadius: 0.2, ranged: true, rng: 5, cost: {}, costTotal: 0 },
      { id: 1, side: 'a', rowIndex: 0, uid: 2, name: 'Dying', maxHp: 10, speed: 1.5, collisionRadius: 0.2, outlineRadius: 0.2, ranged: false, rng: 0, cost: {}, costTotal: 0 },
      { id: 2, side: 'a', rowIndex: 0, uid: 3, name: 'Spawning', maxHp: 10, speed: 1.5, collisionRadius: 0.2, outlineRadius: 0.2, ranged: false, rng: 0, cost: {}, costTotal: 0 },
      { id: 3, side: 'a', rowIndex: 0, uid: 4, name: 'Tower', entityKind: 'building', maxHp: 100, speed: 0, collisionRadius: 1, outlineRadius: 1, ranged: true, rng: 8, cost: {}, costTotal: 0 },
      { id: 4, side: 'b', rowIndex: 0, uid: 5, name: 'Teleport', maxHp: 10, speed: 1.0, collisionRadius: 0.2, outlineRadius: 0.2, ranged: false, rng: 0, cost: {}, costTotal: 0 },
    ];
    const uf = new Float32Array([
      0, 0, Math.PI - 0.1, 0.8, SIM2D_UNIT_STATE.Kiting,
      1, 0, 0, 0.5, SIM2D_UNIT_STATE.Attacking,
      2, 0, 0, 0, SIM2D_UNIT_STATE.Unborn,
      3, 0, 0, 1.0, SIM2D_UNIT_STATE.Idle,
      4, 0, 0, 1.0, SIM2D_UNIT_STATE.Moving,
      0.2, 0, -Math.PI + 0.1, 0.4, SIM2D_UNIT_STATE.Idle,
      1.2, 0, 0, 0, SIM2D_UNIT_STATE.Dead,
      2.2, 0, 0, 1, SIM2D_UNIT_STATE.Idle,
      3.1, 0, 0, 0.9, SIM2D_UNIT_STATE.Attacking,
      9.0, 0, 0, 0.5, SIM2D_UNIT_STATE.Moving,
    ]);
    const out = new Float32Array(uf.length / 2);
    sampleSim2dUnitsInto({ unitCount: 5, units, unitFrames: uf }, c, out);
    expect(out[0]).toBeCloseTo(0.1, 5);
    expect(Math.abs(out[2]!)).toBeCloseTo(Math.PI, 4);
    expect(out[3]).toBeCloseTo(0.8, 5);
    expect(out[4]).toBe(SIM2D_UNIT_STATE.Kiting);
    expect([out[5], out[8], out[10], out[15], out[20]]).toEqual([1, 0.5, 2, 3, 4]);

    const proj = new Float32Array([1, 2, 10, 0, 0, 0, 0.25]);
    const pOut: Sim2dSampledProjectile = { x: 0, y: 0, vx: 0, vy: 0, sideCode: 0, kindCode: 0, progress: 0, visible: false };
    sampleSim2dProjectile({ projectiles: proj }, 0, 0.08, true, pOut);
    expect(pOut).toMatchObject({ x: 1, y: 2, progress: 0.25, visible: true });
    sampleSim2dProjectile({ projectiles: proj, projEndPos: new Float32Array([0.5, 2]) }, 0, 0, false, pOut);
    expect(pOut.visible).toBe(false);
    sampleSim2dProjectile({ projectiles: proj, projEndPos: new Float32Array([0.5, 2]) }, 0, 0.05, true, pOut);
    expect(pOut.visible).toBe(false);
  });
});

describe('sim2d Stage 1: deterministic V4 Fast camera & exact tie-break mirror regression', () => {
  it('stays bounded, keeps both sides visible, round-trips exact aspect ratios, and clamps gestures', () => {
    const arb = makeCivFighter(492, 'Britons', 4, { techMode: 'full' });
    const pal = makeCivFighter(569, 'Franks', 4, { techMode: 'full' });
    const choke = runSim2d({ a: [row(492, 40, arb)], b: [row(569, 40, pal)], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, terrain: 'chokepoint', elevation: 'a' } });
    expect(choke.status === 'ok' && choke.replay !== undefined).toBe(true);
    if (choke.status === 'ok' && choke.replay) {
      const a332 = auditCamera(choke.replay, 332, 200);
      expect(a332.overBound).toBe(0);
      expect(a332.totallyOut).toBe(0);
      expect(a332.hiddenSide).toBe(0);
      expect(a332.maxPan).toBeLessThanOrEqual(5.0);

      const tMid = choke.replay.times[Math.floor(choke.replay.frameCount / 2)]!;
      const s1 = sampleSim2dCamera(choke.replay.times, a332.traj, tMid, 'focus');
      sampleSim2dCamera(choke.replay.times, a332.traj, 0, 'overview');
      expect(sampleSim2dCamera(choke.replay.times, a332.traj, tMid, 'focus')).toEqual(s1);

      const a326 = auditCamera(choke.replay, 326, 200);
      const a332Again = auditCamera(choke.replay, 332, 200);
      expect(a326.overBound).toBe(0);
      expect(a332Again.traj.cx).toEqual(a332.traj.cx);
      expect(a332Again.traj.halfW).toEqual(a332.traj.halfW);

      const ov = a332.traj.overview;
      const zoomed = applyCameraZoomAt(ov, ov, 2.5, 0.25, 0.75);
      expect(zoomed.halfW).toBeLessThan(ov.halfW);
      expect(zoomed.cx - zoomed.halfW).toBeGreaterThanOrEqual(ov.cx - ov.halfW - 1e-6);
      const panned = applyCameraPan(zoomed, ov, 999, -999);
      expect(panned.cx + panned.halfW).toBeCloseTo(ov.cx + ov.halfW, 5);
      expect(panned.cy - panned.halfH).toBeCloseTo(ov.cy - ov.halfH, 5);
      expect(clampManualOverride({ cx: 0, cy: 0, halfW: 0.1, halfH: 0.1 }, ov).halfW).toBeGreaterThanOrEqual(Math.min(5.0, ov.halfW) - 1e-6);
    }
    const tinyOv: Sim2dCameraRect = { cx: 0, cy: 0, halfW: 4, halfH: 2.5 };
    expect(applyCameraZoomAt(tinyOv, tinyOv, 3, 0.5, 0.5).halfW).toBeCloseTo(4, 5);
  });

  it('passes 20 dual-cluster switches, bipolar y=±9 splits, and 106v106 exact tie-break mirror regression across 4 sizes', () => {
    const sizes = [[332, 180], [332, 200], [802, 300], [802, 338]] as const;
    for (const yOff of [8, 9, 10, 11, 12]) {
      const frames = Array.from({ length: 120 }, (_, f) => {
        const cx = f >= 60 ? 33 : -33;
        return [[cx - 1, yOff, 0, 1, SIM2D_UNIT_STATE.Attacking], [cx + 1, yOff, 0, 1, SIM2D_UNIT_STATE.Attacking], [-33, -yOff, 0, 1, SIM2D_UNIT_STATE.Idle], [33, -yOff, 0, 1, SIM2D_UNIT_STATE.Idle]];
      });
      const r = makeSyntheticReplay(120, frames);
      for (const [w, h] of sizes) {
        const res = auditCamera(r, w, h);
        expect(res.overBound).toBe(0);
        expect(res.totallyOut).toBe(0);
        expect(res.hiddenSide).toBe(0);
        expect(res.maxPan).toBeLessThanOrEqual(5.0);
      }
    }

    const splitBoth = makeSyntheticReplay(61, Array(61).fill([[-10, 9, 0, 1, 2], [10, 9, 0, 1, 2], [-10, -9, 0, 1, 0], [10, -9, 0, 1, 0]]));
    const splitSideB = makeSyntheticReplay(61, Array(61).fill([[0, 0, 0, 1, 0], [0, 9, 0, 1, 0], [0, 0, 0, 1, 0], [0, -9, 0, 1, 0]]));
    for (const r of [splitBoth, splitSideB]) {
      const res = auditCamera(r, 332, 200);
      expect(res.overBound).toBe(0);
      expect(res.totallyOut).toBe(0);
      expect(res.hiddenSide).toBe(0);
    }

    const points: number[][] = [];
    for (let i = 0; i < 200; i++) points.push([2 + 0.5 * ((i % 20) - 9.5), 0.5 * (Math.floor(i / 20) - 4.5), 0, 1, 0]);
    for (let i = 0; i < 8; i++) points.push([-50, i - 3.5, 0, 1, 0]);
    for (const x of [-28, 28, 30, -30]) points.push([x, 0, 0, 1, SIM2D_UNIT_STATE.Windup]);
    const baseTie: Sim2dCameraReplayInput = {
      frameCount: 61, unitCount: points.length,
      units: points.map((_, i) => ({ side: i % 2 ? 'b' : 'a', outlineRadius: 0.2 })) as Sim2dUnitMeta[],
      times: Float64Array.from({ length: 61 }, (_, i) => i / 10),
      unitFrames: new Float32Array(Array(61).fill(points).flat(2)),
      bounds: { minX: -50, maxX: 50, minY: -4, maxY: 4 },
    };
    const orders = [[0, 1, 2, 3], [1, 0, 3, 2], [3, 2, 1, 0], [2, 3, 0, 1]];
    for (const [w, h] of sizes) {
      const ar = w / h, orig = buildSim2dCameraTrajectory(baseTie, ar);
      for (const order of orders) {
        const idx = [...Array.from({ length: 208 }, (_, i) => i), ...order.map((v) => v + 208)];
        const perm: Sim2dCameraReplayInput = { ...baseTie, units: idx.map((i) => baseTie.units[i]!), unitFrames: new Float32Array(Array(61).fill(idx.map((i) => points[i]!)).flat(2)) };
        const mir = mirrorCameraReplay(perm), ca = buildSim2dCameraTrajectory(perm, ar), cb = buildSim2dCameraTrajectory(mir, ar);
        for (let f = 0; f < 61; f++) {
          expect(ca.cx[f]).toBeCloseTo(-cb.cx[f]!, 6);
          expect(ca.cy[f]).toBeCloseTo(cb.cy[f]!, 6);
          expect(ca.halfW[f]).toBeCloseTo(cb.halfW[f]!, 6);
          expect(ca.halfW[f]).toBeCloseTo(orig.halfW[f]!, 6);
          const vis = (rep: Sim2dCameraReplayInput, traj: typeof ca) => {
            const cx = traj.cx[f]!, cy = traj.cy[f]!, hw = traj.halfW[f]!, hh = hw / ar;
            return Array.from({ length: rep.unitCount }, (_, i) => {
              const o = (f * rep.unitCount + i) * SIM2D_UNIT_FRAME_STRIDE;
              if (!isEng(rep.unitFrames[o + 4]!)) return 0;
              const x = rep.unitFrames[o]!, y = rep.unitFrames[o + 1]!;
              return x >= cx - hw - 1e-4 && x <= cx + hw + 1e-4 && y >= cy - hh - 1e-4 && y <= cy + hh + 1e-4 ? 1 : 0;
            });
          };
          expect(vis(perm, ca)).toEqual(vis(mir, cb));
        }
      }
    }
  });
});

describe('sim2d Stage 1: static dependency guard for client.ts', () => {
  it('ensures src/domain/sim2d/client.ts never statically reaches engine, worker, recorder, combat, or specialMechs', () => {
    const banned = /^src\/domain\/sim2d\/(engine|worker|recorder|combat.*|specialMechs(\/.*)?)\.ts$/;
    const entry = 'src/domain/sim2d/client.ts';
    const seen = new Set<string>([entry]), queue = [entry];
    let hit: string | null = null;
    for (let head = 0; head < queue.length && !hit; head++) {
      const cur = queue[head]!;
      for (const edge of parseImports(join(ROOT, cur))) {
        if (edge.typeOnly || edge.dynamic || !edge.to) continue;
        if (banned.test(edge.to)) { hit = `${cur} -> ${edge.to}`; break; }
        if (!seen.has(edge.to) && edge.to.startsWith('src/')) { seen.add(edge.to); queue.push(edge.to); }
      }
    }
    expect(hit).toBeNull();
  });
});
