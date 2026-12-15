/**
 * issue 2147：单侧全灭后的在途弹丸尾流收口、可友伤溅射门禁、下马/驻军动态受害者与 DoT 隔离。
 */
import { describe, expect, it } from 'vitest';
import treesRaw from '../../data/game/trees.json';
import { CORE } from '../../src/data/core';
import type { Fighter } from '../../src/domain/duelFighter';
import type { GeneralGarrisonContext } from '../../src/domain/garrison/types';
import {
  runSim2d,
  SIM2D_PROJ_KIND,
  type Sim2dHook,
  type Sim2dHookContext,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReplay,
  type Sim2dRowInput,
  type Sim2dRuntimeProjectile,
  type Sim2dRuntimeUnit,
} from '../../src/domain/sim2d';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { hasTailRelevantProjectile } from '../../src/domain/sim2d/projectiles';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import type { Trees } from '../../src/domain/types';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx as simCtx } from './helpers';
import { makeSynth, row } from './sim2dFixtures';

type Sim2dOk = Extract<Sim2dOutcome, { status: 'ok' }>;
type TailArrange = (ctx: Sim2dHookContext) => void;

function splashFighter(
  opts: { hp?: number; damage?: number; radius?: number; bal?: number; speed?: number; rng?: number; attackDelay?: number; splash?: boolean; ffd?: number } = {},
): Fighter {
  const base = makeSynth();
  return makeSynth({
    name: 'TailSplash',
    hp: opts.hp ?? 20,
    attack: { 近战: 1 },
    ranged: true,
    rng: opts.rng ?? 0,
    rof: 100,
    acc: 1,
    cost: { Wood: 100 },
    ...(opts.splash === false ? {} : { rangedSplash: { radius: opts.radius ?? 1.0, damage: opts.damage ?? -50 } }),
    contact: {
      ...base.contact!,
      speed: opts.speed ?? 1,
      projectileSpeed: 5,
      blastAttackLevel: opts.bal ?? 2,
      friendlyFireDamage: opts.ffd ?? 1,
      attackDelaySeconds: opts.attackDelay ?? 0,
      firstHitDelay: opts.attackDelay ?? 0,
      repeatableAttack: true,
    },
  });
}

function dummyFighter(): Fighter {
  const base = makeSynth();
  return makeSynth({ name: 'TailDummy', hp: 1, attack: { 近战: 1 }, rof: 100, cost: { Food: 10 }, contact: { ...base.contact!, speed: 0 } });
}

function spawnSplash(
  ctx: Sim2dHookContext,
  attacker: Sim2dRuntimeUnit,
  targetX: number,
  targetY: number,
  opts: { speed?: number; tier?: Sim2dRuntimeProjectile['tier']; maxTravelDist?: number } = {},
): void {
  ctx.spawnProjectile({
    attackerId: attacker.id,
    targetX,
    targetY,
    tier: opts.tier ?? 'ranged-splash',
    ...(opts.speed !== undefined ? { speed: opts.speed } : {}),
    ...(opts.maxTravelDist !== undefined ? { maxTravelDist: opts.maxTravelDist } : {}),
    kind: SIM2D_PROJ_KIND.Stone,
    isAccurate: true,
    isSecondary: false,
  });
}

function runTailScenario(
  a: readonly Sim2dRowInput[],
  onEnemyDeath: TailArrange,
  opts: {
    ff?: boolean;
    arrange?: TailArrange;
    maxTime?: number;
    enabledHookIds?: readonly string[];
    extraHooks?: readonly Sim2dHook[];
    buildings?: Sim2dInput['buildings'];
  } = {},
): Sim2dOk {
  let primed = false;
  let spawned = false;
  const script: Sim2dHook = {
    id: 'tail-script',
    onBeforeTick(ctx) {
      if (primed) return;
      primed = true;
      opts.arrange?.(ctx);
      const source = ctx.units.find((u) => u.side === 'a' && u.alive);
      if (!source || !ctx.queueReflectionDamage) throw new Error('missing reflection setup');
      for (const target of ctx.units.filter((u) => u.side === 'b' && u.alive)) {
        ctx.queueReflectionDamage({ source, target, damage: target.hp + 1000 });
      }
    },
    onDeath(ctx, victim) {
      if (victim.side === 'b' && !spawned) {
        spawned = true;
        onEnemyDeath(ctx);
      }
    },
  };
  const res = runSim2d(
    {
      a,
      b: [row(9199, 1, dummyFighter())],
      ...(opts.buildings ? { buildings: opts.buildings } : {}),
      options: {
        seed: 188329,
        recordReplay: true,
        friendlyFireOnAllies: opts.ff ?? true,
        maxTime: opts.maxTime ?? 30,
        ...(opts.enabledHookIds?.length ? { enabledHookIds: opts.enabledHookIds } : {}),
      },
    },
    { hooks: [...(opts.extraHooks ?? []), script] },
  );
  expect(res.status).toBe('ok');
  if (res.status !== 'ok') throw new Error(res.message);
  return res;
}

function activeProjectilesInFinalFrame(replay: Sim2dReplay | undefined): number {
  expect(replay).toBeDefined();
  if (!replay) throw new Error('missing replay');
  return replay.projFrameOffsets[replay.frameCount]! - replay.projFrameOffsets[replay.frameCount - 1]!;
}

function finalUnitPosition(replay: Sim2dReplay, unitId: number): readonly [number, number] {
  const idx = replay.units.findIndex((u) => u.id === unitId);
  expect(idx).toBeGreaterThanOrEqual(0);
  const base = (replay.frameCount - 1) * replay.unitCount * 5 + idx * 5;
  return [replay.unitFrames[base]!, replay.unitFrames[base + 1]!] as const;
}

function rtUnit(id: number, fighter: Fighter): Sim2dRuntimeUnit {
  return createRuntimeUnit({ id, side: 'a', rowIndex: 0, slotInRow: id, uid: 9100 + id, fighter, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
}

function rtProj(overrides: Partial<Sim2dRuntimeProjectile> = {}): Sim2dRuntimeProjectile {
  return {
    id: 1,
    attackerId: 0,
    attackerSide: 'a',
    attackerRowIndex: 0,
    attackerFighter: splashFighter(),
    attackerBlastLevel: 2,
    primaryTargetId: -1,
    startX: 0,
    startY: 0,
    landX: 5,
    landY: 0,
    dirX: 1,
    dirY: 0,
    flightDist: 5,
    maxTravelDist: 5,
    speed: 3,
    kind: SIM2D_PROJ_KIND.Stone,
    tier: 'ranged-splash',
    isAccurate: true,
    isSecondary: false,
    damageMultiplier: 1,
    x: 0,
    y: 0,
    traveled: 0,
    active: true,
    hitCount: 0,
    hitUnitIds: new Set<number>(),
    ...overrides,
  };
}

describe('issue 2147: tail friendly-fire splash projectiles after one side is wiped', () => {
  it('pure gate requires a valid standard ranged-splash survivor projectile and another friendly-fire-vulnerable victim', () => {
    const attacker = rtUnit(0, splashFighter());
    const victim = rtUnit(1, splashFighter());
    const pair = [attacker, victim];
    expect(hasTailRelevantProjectile([rtProj()], pair, 'a', 'b', true)).toBe(true);
    expect(hasTailRelevantProjectile([rtProj()], pair, 'a', 'b', false)).toBe(false);
    expect(
      hasTailRelevantProjectile([rtProj({ attackerSide: 'b', tier: 'single', attackerFighter: splashFighter({ splash: false }) })], pair, 'a', 'b', false),
    ).toBe(true);

    const negativeCases: ReadonlyArray<Partial<Sim2dRuntimeProjectile>> = [
      { active: false },
      { speed: 0 },
      { speed: -1 },
      { speed: Number.NaN },
      { speed: 1e-10 },
      { flightDist: Number.NaN },
      { maxTravelDist: Number.POSITIVE_INFINITY },
      { tier: 'single' },
      { tier: 'pass-through' },
      { attackerBlastLevel: 6 },
      { attackerBlastLevel: 11 },
      { attackerFighter: splashFighter({ splash: false }) },
    ];
    for (const overrides of negativeCases) {
      expect(hasTailRelevantProjectile([rtProj(overrides)], pair, 'a', 'b', true)).toBe(false);
    }
    expect(hasTailRelevantProjectile([rtProj()], [attacker], 'a', 'b', true)).toBe(false);
    expect(hasTailRelevantProjectile([rtProj()], [attacker, rtUnit(2, splashFighter({ ffd: 0 }))], 'a', 'b', true)).toBe(false);
    attacker.alive = false;
    expect(hasTailRelevantProjectile([rtProj()], [attacker, victim], 'a', 'b', true)).toBe(true);
  });

  it('zero-speed, ff-off, ordinary/pass-through and bal=6 survivor projectiles never extend the tail', () => {
    const cases: ReadonlyArray<{ ff?: boolean; tier?: Sim2dRuntimeProjectile['tier']; bal?: number; count?: number; speed?: number }> = [
      { ff: false },
      { tier: 'single' },
      { tier: 'pass-through' },
      { bal: 6 },
      { count: 1 },
      { speed: 0 },
      { speed: Number.NaN },
    ];
    for (const x of cases) {
      const fighter = splashFighter({ bal: x.bal ?? 2 });
      const res = runTailScenario(
        [row(9101, x.count ?? 2, fighter)],
        (ctx) => {
          const us = ctx.units.filter((u) => u.side === 'a');
          spawnSplash(ctx, us[0]!, us[0]!.x + 2, us[0]!.y, { speed: x.speed ?? 3, tier: x.tier ?? 'ranged-splash' });
        },
        { ff: x.ff ?? true },
      );
      expect(res.summary.duration).toBe(0.05);
      expect(res.summary.ticks).toBe(1);
      expect(res.summary.winner).toBe('a');
    }
  });

  it('real Fire Archer bal=6 and Greek Fire Bombard Tower bal=6 receive no survivor-side tail pursuit', () => {
    const fireRes = resolve(simCtx, CORE.unitById, { uid: 1970, civ: 'Wu', age: 4, techs: 'f' }, 1970);
    if (isUnavail(fireRes)) throw new Error('fire archer unavailable');
    expect(fireRes.F.contact?.blastAttackLevel).toBe(6);
    const fireRun = runTailScenario([row(1970, 2, fireRes.F)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 3 });
    });
    expect(fireRun.summary.duration).toBe(0.05);

    const gCtx: GeneralGarrisonContext = { core: CORE, trees: treesRaw as unknown as Trees };
    const compiled = compileSim2dBuildingSlot(gCtx, { civ: 'Byzantines', age: 4, buildingId: 236, placement: 'rear', selectedTechIds: [464] });
    if (!compiled.ok || !compiled.slot) throw new Error('greek fire compile failed');
    expect(compiled.slot.fighter.contact?.blastAttackLevel).toBe(6);
    expect(compiled.slot.fighter.rangedSplash).toBeDefined();
    const towerRun = runTailScenario(
      [row(9101, 1, splashFighter({ hp: 100 }))],
      (ctx) => {
        const tower = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!;
        const victim = ctx.units.find((u) => u.side === 'a' && u.entityKind !== 'building')!;
        spawnSplash(ctx, tower, victim.x, victim.y, { speed: 3 });
      },
      { buildings: { a: [compiled.slot] } },
    );
    expect(towerRun.summary.duration).toBe(0.05);
  });

  it('two fatal survivor-side splashes can draw the battle and both-sides-wiped battles stop immediately', () => {
    const fighter = splashFighter({ hp: 20, damage: -50, radius: 1 });
    const drawRun = runTailScenario([row(9101, 2, fighter)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 20 });
      spawnSplash(ctx, us[1]!, us[0]!.x, us[0]!.y, { speed: 20 });
    });
    expect(drawRun.summary).toMatchObject({ duration: 0.1, ticks: 2, status: 'draw', winner: 'draw' });
    expect(drawRun.summary.a.total).toMatchObject({ alive: 0, lost: 2, friendlyFireDamage: 40, friendlyFireKills: 2 });
    expect(drawRun.replay!.times[drawRun.replay!.frameCount - 1]).toBe(drawRun.summary.duration);
    expect(activeProjectilesInFinalFrame(drawRun.replay)).toBe(0);

    let primed = false;
    let spawned = false;
    const bothHook: Sim2dHook = {
      id: 'both-wipe-script',
      onBeforeTick(ctx) {
        if (primed) return;
        primed = true;
        const a = ctx.units.find((u) => u.side === 'a')!;
        const b = ctx.units.find((u) => u.side === 'b')!;
        ctx.queueReflectionDamage?.({ source: a, target: b, damage: 999 });
        ctx.queueReflectionDamage?.({ source: b, target: a, damage: 999 });
      },
      onDeath(ctx) {
        if (!spawned) {
          spawned = true;
          const a = ctx.units.find((u) => u.side === 'a')!;
          spawnSplash(ctx, a, a.x + 20, a.y, { speed: 0.01 });
        }
      },
    };
    const bothRes = runSim2d(
      { a: [row(9101, 1, fighter)], b: [row(9199, 1, dummyFighter())], options: { recordReplay: true, seed: 188329 } },
      { hooks: [bothHook] },
    );
    expect(bothRes.status).toBe('ok');
    if (bothRes.status !== 'ok') throw new Error(bothRes.message);
    expect(spawned).toBe(true);
    expect(bothRes.summary).toMatchObject({ duration: 0.05, ticks: 1, status: 'draw', winner: 'draw' });
  });

  it('an attacker death does not cancel its second in-flight splash, while a sole surviving attacker short-circuits', () => {
    const fighter = splashFighter({ hp: 20, damage: -50, radius: 0.2 });
    const chain = runTailScenario([row(9101, 3, fighter)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[1]!, us[0]!.x, us[0]!.y, { speed: 20 });
      spawnSplash(ctx, us[0]!, us[2]!.x, us[2]!.y, { speed: 1 });
    });
    expect(chain.summary).toMatchObject({ duration: 1, status: 'win', winner: 'a' });
    expect(chain.summary.a.total).toMatchObject({ alive: 1, hp: 20, lost: 2, friendlyFireDamage: 40, friendlyFireKills: 2 });
    expect(activeProjectilesInFinalFrame(chain.replay)).toBe(0);

    const sole = runTailScenario([row(9101, 2, fighter)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 20 });
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 });
    });
    expect(sole.summary).toMatchObject({ duration: 0.1, ticks: 2, status: 'win', winner: 'a' });
    expect(sole.summary.a.total).toMatchObject({ alive: 1, hp: 20, lost: 1, friendlyFireDamage: 20, friendlyFireKills: 1 });
  });

  it('tail phase freezes movement and natural attacks, and very slow projectiles are capped at ten seconds', () => {
    const fighter = splashFighter({ hp: 100, damage: -50, radius: 1, rng: 10, attackDelay: 0.2, speed: 1 });
    let seen = false;
    let naturalAfter = 0;
    const positions = new Map<number, readonly [number, number]>();
    const observer: Sim2dHook = {
      id: 'tail-freeze-observer',
      onBeforeTick(ctx) {
        const enemyAlive = ctx.units.some((u) => u.side === 'b' && u.alive);
        if (!seen && !enemyAlive) {
          seen = true;
          for (const u of ctx.units.filter((x) => x.side === 'a' && x.alive)) {
            u.vx = 0.4;
            u.vy = -0.3;
            positions.set(u.id, [u.x, u.y] as const);
          }
        }
      },
      onProjectileSpawn() {
        if (seen) naturalAfter++;
      },
    };
    const frozen = runTailScenario(
      [row(9101, 2, fighter)],
      (ctx) => {
        const us = ctx.units.filter((u) => u.side === 'a');
        spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 });
      },
      {
        extraHooks: [observer],
        arrange(ctx) {
          const a = ctx.units.filter((u) => u.side === 'a');
          const b = ctx.units.find((u) => u.side === 'b')!;
          a[0]!.x = 0;
          a[0]!.y = -1;
          a[1]!.x = 0;
          a[1]!.y = 1;
          b.x = 4;
          b.y = 0;
        },
      },
    );
    expect(seen).toBe(true);
    expect(naturalAfter).toBe(0);
    expect(frozen.summary).toMatchObject({ duration: 10.05, ticks: 201, status: 'win', winner: 'a' });
    expect(frozen.replay!.times[frozen.replay!.frameCount - 1]).toBe(frozen.summary.duration);
    for (const [id, xy] of positions) {
      expect(finalUnitPosition(frozen.replay!, id)).toEqual(xy);
    }
  });

  it('ten-second projectile cap does not truncate a separate fifteen-second poison DoT', () => {
    const fighter = splashFighter({ hp: 100, damage: -50, radius: 1 });
    const res = runTailScenario(
      [row(9101, 2, fighter)],
      (ctx) => {
        const us = ctx.units.filter((u) => u.side === 'a');
        spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 });
      },
      {
        enabledHookIds: ['on-hit-dot'],
        maxTime: 25,
        arrange(ctx) {
          const victim = ctx.units.filter((u) => u.side === 'a')[1]!;
          const enemy = ctx.units.find((u) => u.side === 'b')!;
          victim.special.dotInstances.push({
            attackerId: enemy.id,
            attackerSide: 'b',
            attackerRowIndex: enemy.rowIndex,
            kind: 'poison',
            dps: 1 / 3,
            expiresAt: 15,
          });
        },
      },
    );
    expect(res.summary).toMatchObject({ duration: 15, ticks: 300, status: 'win', winner: 'a' });
    expect(res.summary.a.total.hp).toBeCloseTo(195, 9);
  });

  it('Bulgarian Konnik dismounts during tail and the dismounted unit remains a valid victim without breaking conservation', () => {
    const resv = resolve(simCtx, CORE.unitById, { uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }, 1227);
    if (isUnavail(resv)) throw new Error('konnik unavailable');
    const bundle = buildSim2dSpecialBundle(simCtx, [{ resolved: resv, count: 1 }], []);
    const splasher = splashFighter({ hp: 100, damage: -500, radius: 0.2 });
    const res = runTailScenario(
      [...bundle.a, row(9101, 1, splasher)],
      (ctx) => {
        const konnik = ctx.units.find((u) => u.side === 'a' && u.uid === 1227)!;
        const sp = ctx.units.find((u) => u.side === 'a' && u.uid === 9101)!;
        spawnSplash(ctx, sp, konnik.x, konnik.y, { speed: 20 });
        spawnSplash(ctx, sp, konnik.x, konnik.y, { speed: 1 });
      },
      { enabledHookIds: bundle.enabledHookIds },
    );
    const konnikRow = res.summary.a.rows[0]!;
    expect(konnikRow).toMatchObject({ lost: 1, alive: 0, dismountedTotal: 1, dismountedAlive: 0 });
    expect(res.summary.a.total).toMatchObject({ friendlyFireDamage: 190, friendlyFireKills: 1, lost: 1 });
    expect(res.summary.a.total.friendlyFireKills).toBeLessThanOrEqual(res.summary.a.total.lost);
    expect(activeProjectilesInFinalFrame(res.replay)).toBe(0);
  });

  it('friendly building collapse ejects garrison during tail, and the second splash kills them with conserved accounting', () => {
    const splasher = splashFighter({ hp: 100, damage: -500, radius: 1.2 });
    const base = makeSynth();
    const tower = makeSynth({
      name: 'TailTower',
      hp: 50,
      attack: { 穿刺: 1 },
      ranged: true,
      rng: 1,
      rof: 100,
      cost: { Wood: 100 },
      contact: { ...base.contact!, speed: 0, projectileSpeed: 5, radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, friendlyFireDamage: 1 },
    });
    const garrison = makeSynth({
      name: 'TailGar',
      hp: 20,
      attack: { 近战: 1 },
      rof: 100,
      cost: { Food: 20 },
      contact: { ...base.contact!, speed: 0, friendlyFireDamage: 1 },
    });
    const slot = { bid: 79, placement: 'front' as const, fighter: tower, capacity: 5, primaryShots: 0, garrison: [{ uid: 4, count: 3, fighter: garrison }] };
    const res = runTailScenario(
      [row(9101, 1, splasher)],
      (ctx) => {
        const sp = ctx.units.find((u) => u.side === 'a' && u.uid === 9101)!;
        const building = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!;
        spawnSplash(ctx, sp, building.x, building.y, { speed: 20 });
        spawnSplash(ctx, sp, building.x, building.y, { speed: 1 });
      },
      { buildings: { a: [slot] } },
    );
    expect(res.summary.a.buildings![0]).toMatchObject({ alive: false, garrisonInitial: 3, garrisonEjected: 3 });
    expect(res.summary.a.garrison![0]).toMatchObject({ ejected: 3, ejectedAlive: 0, lost: 3 });
    expect(res.summary.a.total).toMatchObject({ lost: 4, friendlyFireDamage: 110, friendlyFireKills: 4 });
    expect(res.summary.a.total.friendlyFireKills).toBeLessThanOrEqual(res.summary.a.total.lost);
    expect(activeProjectilesInFinalFrame(res.replay)).toBe(0);
  });
});
