import { describe, expect, it } from 'vitest';
import { runSim2d, SIM2D_PHYSICS, type Sim2dHook, type Sim2dSide } from '../../src/domain/sim2d';
import { edgeDistance } from '../../src/domain/sim2d/targeting';
import { BURST_STEP_SECONDS } from '../../src/domain/secondaryProjectileModel';
import type { SideSpec } from '../../src/domain/duelState';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { expectOk, mustResolve, runMatch } from './sim2dFixtures';

interface PrimaryShot {
  readonly time: number;
  readonly attackerId: number;
  readonly attackerUid: number;
  readonly side: Sim2dSide;
  readonly targetId: number;
}

interface SecondaryShot {
  readonly time: number;
  readonly attackerId: number;
  readonly attackerUid: number;
  readonly side: Sim2dSide;
  readonly targetId: number;
  readonly targetUid: number;
  readonly distance: number;
  readonly attackerX: number;
}

function createBurstRecorder() {
  const primary: PrimaryShot[] = [];
  const secondary: SecondaryShot[] = [];
  const deaths: { time: number; id: number; uid: number }[] = [];
  let wrapped = false;
  const hook: Sim2dHook = {
    id: 'burst-cycle-spawn-recorder',
    onSpawn(ctx) {
      if (wrapped) return;
      wrapped = true;
      const original = ctx.spawnProjectile;
      ctx.spawnProjectile = (req) => {
        const attacker = req.attackerId >= 0 ? ctx.units[req.attackerId] : undefined;
        const target = req.primaryTargetId !== undefined && req.primaryTargetId >= 0 ? ctx.units[req.primaryTargetId] : undefined;
        if (attacker && target) {
          secondary.push({
            time: ctx.time,
            attackerId: attacker.id,
            attackerUid: attacker.uid,
            side: attacker.side,
            targetId: target.id,
            targetUid: target.uid,
            distance: edgeDistance(attacker, target),
            attackerX: attacker.x,
          });
        }
        original(req);
      };
    },
    onProjectileSpawn(ctx, attacker, projectile) {
      if (projectile.isSecondary) return;
      primary.push({ time: ctx.time, attackerId: attacker.id, attackerUid: attacker.uid, side: attacker.side, targetId: projectile.primaryTargetId });
    },
    onDeath(ctx, victim) {
      deaths.push({ time: ctx.time, id: victim.id, uid: victim.uid });
    },
  };
  return { hook, primary, secondary, deaths };
}

function burstGroups(primary: readonly PrimaryShot[], secondary: readonly SecondaryShot[], attackerId: number) {
  const attacks = primary.filter((p) => p.attackerId === attackerId).map((p) => p.time);
  return attacks.map((start, i) => {
    const end = attacks[i + 1] ?? Infinity;
    return secondary.filter((s) => s.attackerId === attackerId && s.time > start && s.time < end);
  });
}

function expectCycleTiming(args: {
  readonly uid: number;
  readonly civ: string;
  readonly techs: 'f' | number[];
  readonly expectedCount: number;
}) {
  const spec: SideSpec = { uid: args.uid, civ: args.civ, age: 4, ageSet: true, techs: args.techs };
  const resolved = mustResolve(spec);
  const rec = createBurstRecorder();
  const target: SideSpec = { uid: 548, civ: 'Chinese', age: 4, ageSet: true, techs: [] };
  const { res, bundle } = runMatch([{ spec, count: 1 }], [{ spec: target, count: 1 }], { recordReplay: false, runtimeHooks: [rec.hook] });
  const ok = expectOk(res);
  expect(bundle.a[0]!.special?.secondaryProjectile?.burstStepSeconds).toBe(BURST_STEP_SECONDS);

  const attackerId = 0;
  const attacks = rec.primary.filter((p) => p.attackerId === attackerId).map((p) => p.time);
  expect(attacks.length).toBeGreaterThanOrEqual(5);
  const diffs = attacks.slice(1).map((t, i) => t - attacks[i]!).slice(0, 5);
  const average = diffs.reduce((sum, v) => sum + v, 0) / diffs.length;
  const expectedCycle = resolved.F.rof + args.expectedCount * BURST_STEP_SECONDS;
  expect(Math.abs(average - expectedCycle)).toBeLessThanOrEqual(0.055);

  const groups = burstGroups(rec.primary, rec.secondary, attackerId).filter((g) => g.length > 0);
  for (const group of groups.slice(0, 3)) {
    expect(group).toHaveLength(args.expectedCount);
    expect(Math.max(...group.map((s) => s.attackerX)) - Math.min(...group.map((s) => s.attackerX))).toBeLessThanOrEqual(1e-9);
    for (let i = 1; i < group.length; i++) {
      const dt = group[i]!.time - group[i - 1]!.time;
      expect(dt).toBeGreaterThanOrEqual(0.2 - 1e-9);
      expect(dt).toBeLessThanOrEqual(0.25 + 1e-9);
    }
  }
  const intervals = groups.slice(0, 3).flatMap((group) => group.slice(1).map((s, i) => s.time - group[i]!.time));
  const meanInterval = intervals.reduce((sum, v) => sum + v, 0) / intervals.length;
  expect(Math.abs(meanInterval - BURST_STEP_SECONDS)).toBeLessThanOrEqual(0.03);
  expect(ok.summary.a.rows[0]!.combatBreakdown.secondaryFired).toBe(rec.secondary.filter((s) => s.side === 'a').length);
}

function runOutOfRangeMirror(swap: boolean) {
  const attackers = [{ spec: { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 4 }];
  const defenders = [
    { spec: { uid: 93, civ: 'Britons', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 1 },
    { spec: { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 1 },
  ];
  const rec = createBurstRecorder();
  const { res } = runMatch(swap ? defenders : attackers, swap ? attackers : defenders, { recordReplay: false, runtimeHooks: [rec.hook] });
  return { ok: expectOk(res), rec };
}

describe('sim2d sequential secondary burst cycle', () => {
  it('matches the effective-cycle timeline for all seven regular burst configurations', () => {
    const cases = [
      { uid: 73, civ: 'Chinese', techs: [] as number[], expectedCount: 2 },
      { uid: 73, civ: 'Chinese', techs: 'f' as const, expectedCount: 2 },
      { uid: 559, civ: 'Chinese', techs: [] as number[], expectedCount: 4 },
      { uid: 559, civ: 'Chinese', techs: 'f' as const, expectedCount: 4 },
      { uid: 1231, civ: 'Cumans', techs: 'f' as const, expectedCount: 2 },
      { uid: 1233, civ: 'Cumans', techs: 'f' as const, expectedCount: 3 },
      { uid: 492, civ: 'Shu', techs: 'f' as const, expectedCount: 2 },
    ];
    for (const testCase of cases) expectCycleTiming(testCase);
  });

  it('keeps simultaneous secondary families on the same frame and never adds burst cooldown', () => {
    const cases = [
      { uid: 1704, civ: 'Bohemians', techs: 'f' as const, targetUid: 1258, targetCiv: 'Britons' },
      { uid: 6, civ: 'Mayans', techs: 'f' as const, targetUid: 1258, targetCiv: 'Britons' },
      { uid: 542, civ: 'Khmer', techs: 'f' as const, targetUid: 1258, targetCiv: 'Britons' },
      { uid: 1750, civ: 'Dravidians', techs: 'f' as const, targetUid: 1258, targetCiv: 'Britons' },
      { uid: 21, civ: 'Armenians', techs: 'f' as const, targetUid: 1258, targetCiv: 'Britons' },
    ];
    for (const testCase of cases) {
      const spec: SideSpec = { uid: testCase.uid, civ: testCase.civ, age: 4, ageSet: true, techs: testCase.techs };
      const resolved = mustResolve(spec);
      const rec = createBurstRecorder();
      const target: SideSpec = { uid: testCase.targetUid, civ: testCase.targetCiv, age: 4, ageSet: true, techs: [] };
      const { res, bundle } = runMatch([{ spec, count: 1 }], [{ spec: target, count: 1 }], { recordReplay: false, runtimeHooks: [rec.hook] });
      expectOk(res);
      expect(bundle.a[0]!.special?.secondaryProjectile?.burstStepSeconds, `${testCase.uid}`).toBeUndefined();
      const attacks = rec.primary.filter((p) => p.attackerId === 0).map((p) => p.time);
      expect(attacks.length, `${testCase.uid}`).toBeGreaterThanOrEqual(3);
      const shots = rec.secondary.filter((s) => s.attackerId === 0).slice(0, 8);
      expect(shots.length, `${testCase.uid}`).toBeGreaterThan(0);
      for (const shot of shots) expect(Math.abs(attacks.reduce((best, t) => Math.min(best, Math.abs(t - shot.time)), Infinity))).toBeLessThanOrEqual(1e-9);
      const diffs = attacks.slice(1).map((t, i) => t - attacks[i]!).slice(0, 3);
      const average = diffs.reduce((sum, v) => sum + v, 0) / diffs.length;
      expect(Math.abs(average - resolved.F.rof), `${testCase.uid}`).toBeLessThanOrEqual(0.055);
    }
  });

  it('kills the firing unit mid-burst without ghost arrows and keeps row damage accounting conserved', () => {
    const spec: SideSpec = { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' };
    const target: SideSpec = { uid: 548, civ: 'Chinese', age: 4, ageSet: true, techs: [] };
    const rec = createBurstRecorder();
    let firstPrimary: number | null = null;
    let queued = false;
    const killer: Sim2dHook = {
      id: 'burst-midflight-killer',
      onProjectileSpawn(ctx, attacker, projectile) {
        if (attacker.side === 'a' && !projectile.isSecondary && firstPrimary === null) firstPrimary = ctx.time;
      },
      onTick(ctx) {
        if (queued || firstPrimary === null || ctx.time < firstPrimary + 0.3) return;
        const victim = ctx.units.find((u) => u.side === 'a' && u.alive);
        const source = ctx.units.find((u) => u.side === 'b' && u.alive);
        if (!victim || !source) return;
        queued = true;
        ctx.queueReflectionDamage?.({ source, target: victim, damage: 999 });
      },
    };
    const { res } = runMatch([{ spec, count: 1 }], [{ spec: target, count: 1 }], { recordReplay: false, runtimeHooks: [rec.hook, killer] });
    const ok = expectOk(res);
    expect(rec.deaths.some((d) => d.uid === 559)).toBe(true);
    const deathTime = rec.deaths.find((d) => d.uid === 559)!.time;
    const secondary = rec.secondary.filter((s) => s.attackerUid === 559);
    expect(secondary).toHaveLength(1);
    expect(secondary.every((s) => s.time < deathTime)).toBe(true);
    const row = ok.summary.a.rows[0]!;
    expect(row.combatBreakdown.secondaryFired).toBe(1);
    const bd = row.combatBreakdown;
    const sum = bd.primaryDirect.damage + bd.primaryStray.damage + bd.meleeSplash.damage + bd.meleePassThrough.damage +
      bd.chargePrimary.damage + bd.chargeBlast.damage + bd.primaryPassThrough.damage + bd.secondaryDirect.damage + bd.secondaryPassThrough.damage + bd.otherEnemyDamage;
    expect(Math.abs(sum - row.damageDealt)).toBeLessThan(1e-9);
  });

  it('retargets to the nearest eligible enemy after the original target dies inside a burst', () => {
    const attacker = { spec: { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 4 };
    const front = { spec: { uid: 93, civ: 'Britons', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 1 };
    const rear = { spec: { uid: 358, civ: 'Britons', age: 4, ageSet: true, techs: 'f' } as SideSpec, count: 1 };
    const rec = createBurstRecorder();
    const { res } = runMatch([attacker], [front, rear], { recordReplay: false, runtimeHooks: [rec.hook] });
    expectOk(res);
    const firstDeath = rec.deaths.find((d) => d.uid === 93)!;
    expect(firstDeath).toBeDefined();
    expect(rec.secondary.some((s) => s.targetId === firstDeath.id && s.time > firstDeath.time)).toBe(false);
    const replacement = rec.secondary.find((s) => s.targetUid === 358 && s.time > firstDeath.time && s.time <= firstDeath.time + 0.3);
    expect(replacement).toBeDefined();
    expect(replacement!.distance).toBeLessThanOrEqual(7 + SIM2D_PHYSICS.WINDUP_LENIENCY + 1e-9);
  });

  it('never fires at an out-of-range back-row target, resumes after closing, and remains mirror symmetric', () => {
    const forward = runOutOfRangeMirror(false);
    const firstDeath = forward.rec.deaths.find((d) => d.uid === 93)!;
    expect(firstDeath).toBeDefined();
    const attackerShots = forward.rec.secondary.filter((s) => s.attackerUid === 559);
    expect(attackerShots.length).toBeGreaterThan(0);
    for (const shot of attackerShots) expect(shot.distance).toBeLessThanOrEqual(7 + SIM2D_PHYSICS.WINDUP_LENIENCY + 1e-9);
    expect(attackerShots.some((s) => s.targetId === firstDeath.id && s.time > firstDeath.time)).toBe(false);
    const firstBack = attackerShots.find((s) => s.targetUid === 492)!;
    expect(firstBack).toBeDefined();
    expect(firstBack.time - firstDeath.time).toBeGreaterThan(1.5);
    const row = forward.ok.summary.a.rows[0]!;
    const primaryCount = forward.rec.primary.filter((p) => p.attackerUid === 559).length;
    expect(row.shotsFired).toBe(primaryCount + attackerShots.length);
    expect(row.combatBreakdown.secondaryFired).toBe(attackerShots.length);

    const swapped = runOutOfRangeMirror(true);
    const forwardTimes = forward.rec.secondary.map((s) => s.time);
    const swappedTimes = swapped.rec.secondary.map((s) => s.time);
    expect(swappedTimes.length).toBe(forwardTimes.length);
    for (let i = 0; i < forwardTimes.length; i++) expect(swappedTimes[i]).toBeCloseTo(forwardTimes[i]!, 9);
  });

  it('aborts the burst immediately when the primary arrow kills a lone target, and locks position during kite bursts', () => {
    const chu = mustResolve({ uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' });
    const fragile = mustResolve({ uid: 93, civ: 'Britons', age: 4, ageSet: true, techs: [] });
    const recOneShot = createBurstRecorder();
    const { res: oneShotRes } = runMatch(
      [{ spec: { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' }, count: 1 }],
      [{ spec: { uid: 93, civ: 'Britons', age: 4, ageSet: true, techs: [] }, count: 1 }],
      {
        recordReplay: false,
        runtimeHooks: [
          recOneShot.hook,
          {
            id: 'fragile-target-clamp',
            onSpawn(ctx) {
              const attacker = ctx.units.find((u) => u.side === 'a');
              const target = ctx.units.find((u) => u.side === 'b');
              if (attacker && target) {
                target.x = attacker.x + 1.2;
                target.y = attacker.y;
                target.hp = 1;
              }
            },
          },
        ],
      },
    );
    const okOneShot = expectOk(oneShotRes);
    expect(chu.F.secondaryVolley?.count).toBe(4);
    expect(fragile.F.hp).toBeGreaterThan(1);
    expect(recOneShot.secondary).toEqual([]);
    expect(okOneShot.summary.a.rows[0]!.combatBreakdown.secondaryFired).toBe(0);

    const recKite = createBurstRecorder();
    const kiteBundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' }), count: 1 }],
      [{ resolved: mustResolve({ uid: 359, civ: 'Japanese', age: 4, ageSet: true, techs: 'f' }), count: 1 }],
    );
    const kiteRes = runSim2d(
      {
        a: kiteBundle.a,
        b: kiteBundle.b,
        options: { seed: 188329, recordReplay: false, kite: { a: true }, enabledHookIds: kiteBundle.enabledHookIds },
      },
      { hooks: [recKite.hook] },
    );
    expectOk(kiteRes);
    const kiteGroups = burstGroups(recKite.primary, recKite.secondary, 0).filter((g) => g.length > 1);
    expect(kiteGroups.length).toBeGreaterThanOrEqual(1);
    for (const g of kiteGroups) {
      expect(Math.max(...g.map((s) => s.attackerX)) - Math.min(...g.map((s) => s.attackerX))).toBeLessThanOrEqual(1e-9);
    }
  });

  it('does not spawn secondary entities when the special hook is disabled', () => {
    const spec: SideSpec = { uid: 559, civ: 'Chinese', age: 4, ageSet: true, techs: 'f' };
    const target: SideSpec = { uid: 548, civ: 'Chinese', age: 4, ageSet: true, techs: [] };
    const rec = createBurstRecorder();
    const { res, bundle } = runMatch([{ spec, count: 1 }], [{ spec: target, count: 1 }], {
      recordReplay: false,
      withHooks: false,
      runtimeHooks: [rec.hook],
    });
    const ok = expectOk(res);
    expect(bundle.a[0]!.special?.secondaryProjectile).toBeDefined();
    expect(rec.secondary).toEqual([]);
    expect(ok.summary.a.rows[0]!.combatBreakdown.secondaryFired).toBe(0);
    expect(ok.summary.specialTelemetry?.a.secondaryFired ?? 0).toBe(0);
  });
});
