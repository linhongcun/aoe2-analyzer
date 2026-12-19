import { describe, expect, it } from 'vitest';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  runSim2d, SIM2D_PROJ_KIND, type Sim2dHook, type Sim2dHookContext, type Sim2dInput,
  type Sim2dReplay, type Sim2dRowInput, type Sim2dRuntimeProjectile, type Sim2dRuntimeUnit,
} from '../../src/domain/sim2d';
import { hasTailRelevantProjectile } from '../../src/domain/sim2d/projectiles';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx as simCtx } from './helpers';
import { gCtx, makeRtUnit, mustOk, mustRes, synthFighter, type Sim2dOk } from './helpers/sim2dFixtures';
import { row } from './sim2dFixtures';

type TailArrange = (ctx: Sim2dHookContext) => void;

const splashFighter = (opts: { hp?: number; damage?: number; radius?: number; bal?: number; speed?: number; rng?: number; attackDelay?: number; splash?: boolean; ffd?: number } = {}): Fighter =>
  synthFighter({
    name: 'TailSplash', hp: opts.hp ?? 20, attack: { 近战: 1 }, ranged: true, rng: opts.rng ?? 0, rof: 100, acc: 1, cost: { Wood: 100 },
    ...(opts.splash === false ? {} : { rangedSplash: { radius: opts.radius ?? 1.0, damage: opts.damage ?? -50 } }),
    contact: { ...synthFighter().contact!, speed: opts.speed ?? 1, projectileSpeed: 5, blastAttackLevel: opts.bal ?? 2, friendlyFireDamage: opts.ffd ?? 1, attackDelaySeconds: opts.attackDelay ?? 0, firstHitDelay: opts.attackDelay ?? 0 },
  });

const dummyFighter = (): Fighter => synthFighter({ name: 'TailDummy', hp: 1, attack: { 近战: 1 }, rof: 100, cost: { Food: 10 }, contact: { ...synthFighter().contact!, speed: 0 } });

const spawnSplash = (ctx: Sim2dHookContext, attacker: Sim2dRuntimeUnit, targetX: number, targetY: number, opts: { speed?: number; tier?: Sim2dRuntimeProjectile['tier']; maxTravelDist?: number } = {}) =>
  ctx.spawnProjectile({ attackerId: attacker.id, targetX, targetY, tier: opts.tier ?? 'ranged-splash', ...(opts.speed !== undefined ? { speed: opts.speed } : {}), ...(opts.maxTravelDist !== undefined ? { maxTravelDist: opts.maxTravelDist } : {}), kind: SIM2D_PROJ_KIND.Stone, isAccurate: true, isSecondary: false });

function runTailScenario(
  a: readonly Sim2dRowInput[],
  onEnemyDeath: TailArrange,
  opts: { ff?: boolean; arrange?: TailArrange; maxTime?: number; enabledHookIds?: readonly string[]; extraHooks?: readonly Sim2dHook[]; buildings?: Sim2dInput['buildings'] } = {},
): Sim2dOk {
  let [primed, spawned] = [false, false];
  const script: Sim2dHook = {
    id: 'tail-script',
    onBeforeTick(ctx) {
      if (primed) return;
      primed = true;
      opts.arrange?.(ctx);
      const source = ctx.units.find((u) => u.side === 'a' && u.alive);
      if (!source || !ctx.queueReflectionDamage) throw new Error('missing reflection setup');
      for (const target of ctx.units.filter((u) => u.side === 'b' && u.alive)) ctx.queueReflectionDamage({ source, target, damage: target.hp + 1000 });
    },
    onDeath(ctx, victim) { if (victim.side === 'b' && !spawned) { spawned = true; onEnemyDeath(ctx); } },
  };
  return mustOk(runSim2d(
    { a, b: [row(9199, 1, dummyFighter())], ...(opts.buildings ? { buildings: opts.buildings } : {}), options: { seed: 188329, recordReplay: true, friendlyFireOnAllies: opts.ff ?? true, maxTime: opts.maxTime ?? 30, ...(opts.enabledHookIds?.length ? { enabledHookIds: opts.enabledHookIds } : {}) } },
    { hooks: [...(opts.extraHooks ?? []), script] },
  ));
}

const activeProjInFinal = (rp: Sim2dReplay | undefined) => rp!.projFrameOffsets[rp!.frameCount]! - rp!.projFrameOffsets[rp!.frameCount - 1]!;
const finalUnitPos = (rp: Sim2dReplay, unitId: number): readonly [number, number] => {
  const idx = rp.units.findIndex((u) => u.id === unitId);
  const base = (rp.frameCount - 1) * rp.unitCount * 5 + idx * 5;
  return [rp.unitFrames[base]!, rp.unitFrames[base + 1]!];
};
const rtUnit = (id: number, fighter: Fighter) => makeRtUnit(fighter, 'a', { id, uid: 9100 + id, slotInRow: id, x: 0, y: 0 });
const rtProj = (overrides: Partial<Sim2dRuntimeProjectile> = {}): Sim2dRuntimeProjectile => ({
  id: 1, attackerId: 0, attackerSide: 'a', attackerRowIndex: 0, attackerFighter: splashFighter(), attackerBlastLevel: 2, primaryTargetId: -1,
  startX: 0, startY: 0, landX: 5, landY: 0, dirX: 1, dirY: 0, flightDist: 5, maxTravelDist: 5, speed: 3,
  kind: SIM2D_PROJ_KIND.Stone, tier: 'ranged-splash', isAccurate: true, isSecondary: false, damageMultiplier: 1,
  x: 0, y: 0, traveled: 0, active: true, hitCount: 0, hitUnitIds: new Set<number>(), ...overrides,
});

describe('tail friendly-fire splash projectiles after one side is wiped', () => {
  it('pure gate requires a valid standard ranged-splash survivor projectile and another friendly-fire-vulnerable victim', () => {
    const [attacker, victim] = [rtUnit(0, splashFighter()), rtUnit(1, splashFighter())];
    const pair = [attacker, victim];
    expect([
      hasTailRelevantProjectile([rtProj()], pair, 'a', 'b', true),
      hasTailRelevantProjectile([rtProj()], pair, 'a', 'b', false),
      hasTailRelevantProjectile([rtProj({ attackerSide: 'b', tier: 'single', attackerFighter: splashFighter({ splash: false }) })], pair, 'a', 'b', false),
      hasTailRelevantProjectile([rtProj()], [attacker], 'a', 'b', true),
      hasTailRelevantProjectile([rtProj()], [attacker, rtUnit(2, splashFighter({ ffd: 0 }))], 'a', 'b', true),
    ]).toEqual([true, false, true, false, false]);
    for (const overrides of [
      { active: false }, { speed: 0 }, { speed: -1 }, { speed: Number.NaN }, { speed: 1e-10 },
      { flightDist: Number.NaN }, { maxTravelDist: Number.POSITIVE_INFINITY },
      { tier: 'single' as const }, { tier: 'pass-through' as const }, { attackerBlastLevel: 6 }, { attackerBlastLevel: 11 },
      { attackerFighter: splashFighter({ splash: false }) },
    ]) expect(hasTailRelevantProjectile([rtProj(overrides)], pair, 'a', 'b', true)).toBe(false);
    attacker.alive = false;
    expect(hasTailRelevantProjectile([rtProj()], pair, 'a', 'b', true)).toBe(true);
  });

  it.each([
    ['ff=false', { ff: false }],
    ['tier=single', { tier: 'single' as const }],
    ['tier=pass-through', { tier: 'pass-through' as const }],
    ['bal=6', { bal: 6 }],
    ['single survivor', { count: 1 }],
    ['speed=0', { speed: 0 }],
    ['speed=NaN', { speed: Number.NaN }],
  ] as const)('never extends tail for %s', (_label, x: { ff?: boolean; tier?: Sim2dRuntimeProjectile['tier']; bal?: number; count?: number; speed?: number }) => {
    const res = runTailScenario(
      [row(9101, x.count ?? 2, splashFighter({ bal: x.bal ?? 2 }))],
      (ctx) => { const us = ctx.units.filter((u) => u.side === 'a'); spawnSplash(ctx, us[0]!, us[0]!.x + 2, us[0]!.y, { speed: x.speed ?? 3, tier: x.tier ?? 'ranged-splash' }); },
      { ff: x.ff ?? true },
    );
    expect([res.summary.duration, res.summary.ticks, res.summary.winner]).toEqual([0.05, 1, 'a']);
  });

  it('real Fire Archer bal=6 & Greek Fire BBT bal=6 get no tail pursuit; dual fatal splashes draw & both-wiped stops immediately', () => {
    const fireRes = mustRes({ uid: 1970, civ: 'Wu', age: 4, techs: 'f' });
    const fireRun = runTailScenario([row(1970, 2, fireRes.F)], (ctx) => { const us = ctx.units.filter((u) => u.side === 'a'); spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 3 }); });
    const compiled = compileSim2dBuildingSlot(gCtx, { civ: 'Byzantines', age: 4, buildingId: 236, placement: 'rear', selectedTechIds: [464] });
    const towerRun = runTailScenario(
      [row(9101, 1, splashFighter({ hp: 100 }))],
      (ctx) => spawnSplash(ctx, ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!, ctx.units.find((u) => u.side === 'a' && u.entityKind !== 'building')!.x, ctx.units.find((u) => u.side === 'a' && u.entityKind !== 'building')!.y, { speed: 3 }),
      { buildings: { a: [compiled.slot!] } },
    );
    expect([fireRes.F.contact?.blastAttackLevel, fireRun.summary.duration, compiled.slot!.fighter.contact?.blastAttackLevel, Boolean(compiled.slot!.fighter.rangedSplash), towerRun.summary.duration]).toEqual([6, 0.05, 6, true, 0.05]);

    const fighter = splashFighter({ hp: 20, damage: -50, radius: 1 });
    const drawRun = runTailScenario([row(9101, 2, fighter)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 20 });
      spawnSplash(ctx, us[1]!, us[0]!.x, us[0]!.y, { speed: 20 });
    });
    expect(drawRun.summary).toMatchObject({ duration: 0.1, ticks: 2, status: 'draw', winner: 'draw' });
    expect(drawRun.summary.a.total).toMatchObject({ alive: 0, lost: 2, friendlyFireDamage: 40, friendlyFireKills: 2 });
    expect([drawRun.replay!.times[drawRun.replay!.frameCount - 1], activeProjInFinal(drawRun.replay)]).toEqual([drawRun.summary.duration, 0]);

    let [primed, spawned] = [false, false];
    const bothRes = mustOk(runSim2d({ a: [row(9101, 1, fighter)], b: [row(9199, 1, dummyFighter())], options: { recordReplay: true, seed: 188329 } }, {
      hooks: [{
        id: 'both-wipe-script',
        onBeforeTick(ctx) {
          if (primed) return;
          primed = true;
          const [a, b] = [ctx.units.find((u) => u.side === 'a')!, ctx.units.find((u) => u.side === 'b')!];
          ctx.queueReflectionDamage?.({ source: a, target: b, damage: 999 });
          ctx.queueReflectionDamage?.({ source: b, target: a, damage: 999 });
        },
        onDeath(ctx) { if (!spawned) { spawned = true; const a = ctx.units.find((u) => u.side === 'a')!; spawnSplash(ctx, a, a.x + 20, a.y, { speed: 0.01 }); } },
      }],
    }));
    expect(spawned).toBe(true);
    expect(bothRes.summary).toMatchObject({ duration: 0.05, ticks: 1, status: 'draw', winner: 'draw' });
  });

  it('attacker death keeps in-flight splash, sole survivor short-circuits, tail freezes movement/attacks & respects 10s cap / 15s DoT', () => {
    const fChain = splashFighter({ hp: 20, damage: -50, radius: 0.2 });
    const chain = runTailScenario([row(9101, 3, fChain)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[1]!, us[0]!.x, us[0]!.y, { speed: 20 });
      spawnSplash(ctx, us[0]!, us[2]!.x, us[2]!.y, { speed: 1 });
    });
    const sole = runTailScenario([row(9101, 2, fChain)], (ctx) => {
      const us = ctx.units.filter((u) => u.side === 'a');
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 20 });
      spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 });
    });
    expect(chain.summary).toMatchObject({ duration: 1, status: 'win', winner: 'a' });
    expect(chain.summary.a.total).toMatchObject({ alive: 1, hp: 20, lost: 2, friendlyFireDamage: 40, friendlyFireKills: 2 });
    expect(activeProjInFinal(chain.replay)).toBe(0);
    expect(sole.summary).toMatchObject({ duration: 0.1, ticks: 2, status: 'win', winner: 'a' });
    expect(sole.summary.a.total).toMatchObject({ alive: 1, hp: 20, lost: 1, friendlyFireDamage: 20, friendlyFireKills: 1 });

    let [seen, naturalAfter] = [false, 0];
    const positions = new Map<number, readonly [number, number]>();
    const frozen = runTailScenario(
      [row(9101, 2, splashFighter({ hp: 100, damage: -50, radius: 1, rng: 10, attackDelay: 0.2, speed: 1 }))],
      (ctx) => { const us = ctx.units.filter((u) => u.side === 'a'); spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 }); },
      {
        extraHooks: [{
          id: 'tail-freeze-observer',
          onBeforeTick(ctx) {
            if (!seen && !ctx.units.some((u) => u.side === 'b' && u.alive)) {
              seen = true;
              for (const u of ctx.units.filter((x) => x.side === 'a' && x.alive)) { u.vx = 0.4; u.vy = -0.3; positions.set(u.id, [u.x, u.y]); }
            }
          },
          onProjectileSpawn() { if (seen) naturalAfter++; },
        }],
        arrange(ctx) {
          const a = ctx.units.filter((u) => u.side === 'a');
          const b = ctx.units.find((u) => u.side === 'b')!;
          a[0]!.x = 0; a[0]!.y = -1; a[1]!.x = 0; a[1]!.y = 1; b.x = 4; b.y = 0;
        },
      },
    );
    expect([seen, naturalAfter, frozen.replay!.times[frozen.replay!.frameCount - 1]]).toEqual([true, 0, frozen.summary.duration]);
    expect(frozen.summary).toMatchObject({ duration: 10.05, ticks: 201, status: 'win', winner: 'a' });
    for (const [id, pos] of positions) expect(finalUnitPos(frozen.replay!, id)).toEqual(pos);

    const dotRes = runTailScenario(
      [row(9101, 2, splashFighter({ hp: 100, damage: -50, radius: 1 }))],
      (ctx) => { const us = ctx.units.filter((u) => u.side === 'a'); spawnSplash(ctx, us[0]!, us[1]!.x, us[1]!.y, { speed: 0.01 }); },
      {
        enabledHookIds: ['on-hit-dot'], maxTime: 25,
        arrange(ctx) {
          const victim = ctx.units.filter((u) => u.side === 'a')[1]!;
          const enemy = ctx.units.find((u) => u.side === 'b')!;
          victim.special.dotInstances.push({ attackerId: enemy.id, attackerSide: 'b', attackerRowIndex: enemy.rowIndex, kind: 'poison', dps: 1 / 3, expiresAt: 15 });
        },
      },
    );
    expect(dotRes.summary).toMatchObject({ duration: 15, ticks: 300, status: 'win', winner: 'a' });
    expect(dotRes.summary.a.total.hp).toBeCloseTo(195, 9);
  });

  it('Konnik dismounts & friendly building collapse ejects garrison during tail with conserved accounting', () => {
    const bundle = buildSim2dSpecialBundle(simCtx, [{ resolved: mustRes({ uid: 1227, civ: 'Bulgarians', age: 4, techs: 'f' }), count: 1 }], []);
    const konRes = runTailScenario(
      [...bundle.a, row(9101, 1, splashFighter({ hp: 100, damage: -500, radius: 0.2 }))],
      (ctx) => {
        const [konnik, sp] = [ctx.units.find((u) => u.side === 'a' && u.uid === 1227)!, ctx.units.find((u) => u.side === 'a' && u.uid === 9101)!];
        spawnSplash(ctx, sp, konnik.x, konnik.y, { speed: 20 });
        spawnSplash(ctx, sp, konnik.x, konnik.y, { speed: 1 });
      },
      { enabledHookIds: bundle.enabledHookIds },
    );
    expect(konRes.summary.a.rows[0]!).toMatchObject({ lost: 1, alive: 0, dismountedTotal: 1, dismountedAlive: 0 });
    expect(konRes.summary.a.total).toMatchObject({ friendlyFireDamage: 190, friendlyFireKills: 1, lost: 1 });
    expect([konRes.summary.a.total.friendlyFireKills <= konRes.summary.a.total.lost, activeProjInFinal(konRes.replay)]).toEqual([true, 0]);

    const tower = synthFighter({ name: 'TailTower', hp: 50, attack: { 穿刺: 1 }, ranged: true, rng: 1, rof: 100, cost: { Wood: 100 }, contact: { ...synthFighter().contact!, speed: 0, projectileSpeed: 5, radiusX: 0.5, radiusY: 0.5, outlineRadiusX: 0.5, outlineRadiusY: 0.5, friendlyFireDamage: 1 } });
    const garrison = synthFighter({ name: 'TailGar', hp: 20, attack: { 近战: 1 }, rof: 100, cost: { Food: 20 }, contact: { ...synthFighter().contact!, speed: 0, friendlyFireDamage: 1 } });
    const bldRes = runTailScenario(
      [row(9101, 1, splashFighter({ hp: 100, damage: -500, radius: 1.2 }))],
      (ctx) => {
        const [sp, bld] = [ctx.units.find((u) => u.side === 'a' && u.uid === 9101)!, ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!];
        spawnSplash(ctx, sp, bld.x, bld.y, { speed: 20 });
        spawnSplash(ctx, sp, bld.x, bld.y, { speed: 1 });
      },
      { buildings: { a: [{ bid: 79, placement: 'front', fighter: tower, capacity: 5, primaryShots: 0, garrison: [{ uid: 4, count: 3, fighter: garrison }] }] } },
    );
    expect(bldRes.summary.a.buildings![0]).toMatchObject({ alive: false, garrisonInitial: 3, garrisonEjected: 3 });
    expect(bldRes.summary.a.garrison![0]).toMatchObject({ ejected: 3, ejectedAlive: 0, lost: 3 });
    expect(bldRes.summary.a.total).toMatchObject({ lost: 4, friendlyFireDamage: 110, friendlyFireKills: 4 });
    expect([bldRes.summary.a.total.friendlyFireKills <= bldRes.summary.a.total.lost, activeProjInFinal(bldRes.replay)]).toEqual([true, 0]);
  });
});
