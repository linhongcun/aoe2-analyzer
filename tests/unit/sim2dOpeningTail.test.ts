/**
 * issue 2151/2147：胜方在途尾流不得拉长远程先手窗口的跨 issue 联测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import {
  runSim2d,
  SIM2D_DEFAULT_SEED,
  SIM2D_PROJ_KIND,
  type Sim2dHook,
} from '../../src/domain/sim2d';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { makeSynth, row } from './sim2dFixtures';

function resolved(uid: number, civ: string) {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
  if (isUnavail(r)) throw new Error(`unit ${uid} unavailable`);
  return r;
}

function tailSplashFighter() {
  const base = makeSynth();
  return makeSynth({
    name: 'OpeningTailSplash',
    hp: 100,
    attack: { 近战: 1 },
    ranged: true,
    rng: 0,
    rof: 100,
    acc: 1,
    cost: { Wood: 100 },
    rangedSplash: { radius: 0.5, damage: -50 },
    contact: {
      ...base.contact!,
      speed: 0,
      projectileSpeed: 5,
      blastAttackLevel: 2,
      friendlyFireDamage: 1,
      attackDelaySeconds: 0,
      firstHitDelay: 0,
      repeatableAttack: true,
    },
  });
}

describe('issue 2151+2147: opening cutoff stays isolated from winner-side projectile tail', () => {
  it('20 劲弩全灭 1 民兵后，胜方在途溅射尾流拉长终局但不拉长 active combat 先手窗口', () => {
    const bundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: resolved(492, 'Britons'), count: 20 }],
      [{ resolved: resolved(74, 'Franks'), count: 1 }],
    );
    let spawned = false;
    const tailHook: Sim2dHook = {
      id: 'opening-tail-script',
      onDeath(hookCtx, victim) {
        if (victim.side !== 'b' || spawned) return;
        spawned = true;
        const splashUnits = hookCtx.units.filter((u) => u.side === 'a' && u.uid === 9101 && u.alive);
        if (splashUnits.length < 2) throw new Error('missing tail splash pair');
        hookCtx.spawnProjectile({
          attackerId: splashUnits[0]!.id,
          targetX: splashUnits[1]!.x,
          targetY: splashUnits[1]!.y,
          speed: 0.01,
          tier: 'ranged-splash',
          kind: SIM2D_PROJ_KIND.Stone,
          isAccurate: true,
          isSecondary: false,
        });
      },
    };
    const out = runSim2d(
      {
        a: [...bundle.a, row(9101, 2, tailSplashFighter())],
        b: bundle.b,
        options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bundle.enabledHookIds, maxTime: 30 },
      },
      { hooks: [tailHook] },
    );
    if (out.status !== 'ok') throw new Error(`expected sim2d ok: ${out.message}`);

    expect(spawned).toBe(true);
    expect(out.summary.winner).toBe('a');
    expect(out.summary.opening).toMatchObject({
      side: 'a',
      startAt: 0.9,
      endAt: 2.75,
      duration: 1.85,
      endReason: 'enemy-annihilated',
      volleys: 1,
      volleyTimes: [0.9],
      releaseCount: 20,
      isMixedRof: false,
    });
    expect(out.summary.duration).toBeGreaterThan(out.summary.opening!.endAt + 5);
    expect(out.summary.duration).toBeLessThanOrEqual(out.summary.opening!.endAt + 10.05);
  });
});
