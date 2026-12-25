/**
 * issue 2586：分侧散阵（sf=a/b/ab）正交 URL、旧 tf=s 兼容、互换翻转与窄口奇数排对称居中单测。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { canonDuelEnv, decodeDuelEnv, decodeDuelParams } from '../../src/domain/duelParams';
import { decodeMixedDuel, encodeMixedDuel, mixedRawEnvDirty } from '../../src/domain/mixedDuelParams';
import { runSim2d, SIM2D_BATTLE_ENV_PHYSICS, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE } from '../../src/domain/sim2d';
import { buildFormations } from '../../src/domain/sim2d/formation';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { swapMixedDuelInput, swapSingleDuelParams } from '../../src/features/duel/logic/duelSwap';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';

const q = (s: string) => new URLSearchParams(s);

describe('issue 2586 split stagger URL codec, priority & swap', () => {
  it('supports tf=c + sf=a/b/ab orthogonally and prioritizes valid single sf over legacy tf=s', () => {
    expect(decodeDuelEnv(q('tf=c&sf=a'))).toEqual({ elevation: 'flat', terrain: 'chokepoint', staggered: 'a' });
    expect(decodeDuelEnv(q('tf=c&sf=b'))).toEqual({ elevation: 'flat', terrain: 'chokepoint', staggered: 'b' });
    expect(decodeDuelEnv(q('el=a&tf=c&sf=ab'))).toEqual({ elevation: 'a', terrain: 'chokepoint', staggered: 'ab' });
    // 旧 tf=s 兜底映射为 open + sf=ab
    expect(decodeDuelEnv(q('tf=s'))).toEqual({ elevation: 'flat', terrain: 'open', staggered: 'ab' });
    // 有效单值 sf 优先于旧 tf=s
    expect(decodeDuelEnv(q('tf=s&sf=a'))).toEqual({ elevation: 'flat', terrain: 'open', staggered: 'a' });
    // 重复或非法 sf 时回退 tf=s
    expect(decodeDuelEnv(q('tf=s&sf=a&sf=b'))).toEqual({ elevation: 'flat', terrain: 'open', staggered: 'ab' });
    // 1v1 剥离 tf 与 sf
    expect(canonDuelEnv(q('m=1&el=a&tf=c&sf=a'), { elevation: 'a', terrain: 'chokepoint', staggered: 'a' }, false).toString()).toBe('m=1&el=a');
  });

  it('mixed decode accepts sf without duplicate error and marks dirty for legacy tf=s / invalid sf', () => {
    const base = encodeMixedDuel({
      rule: 'frontline-v3',
      data: 'test',
      a: { civ: 'Britons', age: '4', techs: [], rows: [{ uid: '492', qty: '40' }] },
      b: { civ: 'Celts', age: '4', techs: [], rows: [{ uid: '359', qty: '25' }, { uid: '550', qty: '6' }] },
      terrain: 'chokepoint',
      staggered: 'a',
    });
    expect([base.get('tf'), base.get('sf')]).toEqual(['c', 'a']);
    expect(decodeMixedDuel(base).errors).toEqual([]);
    expect(mixedRawEnvDirty(base)).toBe(false);

    const dupSf = new URLSearchParams(base);
    dupSf.append('sf', 'b');
    expect(decodeMixedDuel(dupSf).errors).toEqual([]);
    expect(mixedRawEnvDirty(dupSf)).toBe(true);
    expect(decodeMixedDuel(dupSf).input.staggered).toBeUndefined();

    const legacyTfS = new URLSearchParams(base);
    legacyTfS.set('tf', 's');
    legacyTfS.delete('sf');
    const legacyInput = decodeMixedDuel(legacyTfS).input;
    expect(legacyInput.terrain).toBeUndefined();
    expect(legacyInput.staggered).toBe('ab');
    expect(mixedRawEnvDirty(legacyTfS)).toBe(true);
  });

  it('swapSingleDuelParams and swapMixedDuelInput flip el and single-side sf while keeping ab', () => {
    const a = resolve(ctx, CORE.unitById, { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' }, 492);
    const b = resolve(ctx, CORE.unitById, { uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' }, 569);
    if (isUnavail(a) || isUnavail(b)) throw new Error('expected valid');
    const sw = swapSingleDuelParams(q('m=n&na=10&nb=20&el=a&tf=c&sf=a'), a, b, decodeDuelParams(q('m=n&na=10&nb=20')));
    expect([sw.get('el'), sw.get('tf'), sw.get('sf')]).toEqual(['b', 'c', 'b']);

    const mixA = { rule: 'frontline-v3', data: 'd', a: { civ: 'Britons', age: '4', techs: [], rows: [] }, b: { civ: 'Franks', age: '4', techs: [], rows: [] }, elevation: 'a' as const, terrain: 'chokepoint' as const, staggered: 'a' as const };
    expect(swapMixedDuelInput(mixA)).toMatchObject({ elevation: 'b', terrain: 'chokepoint', staggered: 'b' });
    expect(swapMixedDuelInput({ ...mixA, staggered: 'ab' }).staggered).toBe('ab');
  });
});

describe('issue 2586 narrow chokepoint odd-rank symmetric centering & single-side stagger', () => {
  it('centers every rank symmetrically (sumY === 0), mirrors A<->B, and stays inside walls for all frames', () => {
    const H = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH;
    for (const [uid, civ, cnt] of [[492, 'Britons', 20], [542, 'Romans', 18], [569, 'Franks', 16], [1805, 'Georgians', 18]] as const) {
      const r = resolve(ctx, CORE.unitById, { uid, civ, age: 4, ageSet: true, techs: 'f' }, uid);
      if (isUnavail(r)) throw new Error(`unavail ${uid}`);
      const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: r, count: cnt }], [{ resolved: r, count: cnt }]);
      const f = buildFormations(bundle.a, bundle.b, SIM2D_DEFAULT_SEED, { formationA: 'staggered', formationB: 'staggered', terrain: 'chokepoint' });
      const byRank = new Map<string, number[]>();
      for (const u of f.units) {
        expect(Math.abs(u.y) + u.collisionRadius).toBeLessThanOrEqual(H + 1e-6);
        const key = `${u.side}:${u.x.toFixed(6)}`;
        const arr = byRank.get(key) ?? [];
        arr.push(u.y);
        byRank.set(key, arr);
      }
      for (const ys of byRank.values()) {
        const sumY = ys.reduce((s, v) => s + v, 0);
        expect(Math.abs(sumY)).toBeLessThan(1e-6);
      }

      const sim = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, formationA: 'staggered', formationB: 'staggered', terrain: 'chokepoint', recordReplay: true } });
      expect(sim.status).toBe('ok');
      if (sim.status === 'ok' && sim.replay) {
        for (let fi = 0; fi < sim.replay.frameCount; fi++) {
          for (let ui = 0; ui < sim.replay.unitCount; ui++) {
            const off = (fi * sim.replay.unitCount + ui) * SIM2D_UNIT_FRAME_STRIDE;
            if (sim.replay.unitFrames[off + 4] === SIM2D_UNIT_STATE.Dead) continue;
            expect(Math.abs(sim.replay.unitFrames[off + 1]!) + sim.replay.units[ui]!.collisionRadius).toBeLessThanOrEqual(H + 1e-2);
          }
        }
      }
    }
  });

  it('staggering only side A leaves side B initial coordinates identical to standard formation', () => {
    const arb = resolve(ctx, CORE.unitById, { uid: 492, civ: 'Britons', age: 4, ageSet: true, techs: 'f' }, 492);
    const halb = resolve(ctx, CORE.unitById, { uid: 359, civ: 'Celts', age: 4, ageSet: true, techs: 'f' }, 359);
    const onag = resolve(ctx, CORE.unitById, { uid: 550, civ: 'Celts', age: 4, ageSet: true, techs: 'f' }, 550);
    if (isUnavail(arb) || isUnavail(halb) || isUnavail(onag)) throw new Error('expected valid');
    const bA = buildSim2dSpecialBundle(ctx, [{ resolved: arb, count: 40 }], [{ resolved: halb, count: 25 }, { resolved: onag, count: 6 }]);
    const std = buildFormations(bA.a, bA.b, SIM2D_DEFAULT_SEED, { formationA: 'standard', formationB: 'standard', terrain: 'open' });
    const sfA = buildFormations(bA.a, bA.b, SIM2D_DEFAULT_SEED, { formationA: 'staggered', formationB: 'standard', terrain: 'open' });
    const bStd = std.units.filter((u) => u.side === 'b').map((u) => [u.x, u.y]);
    const bSfA = sfA.units.filter((u) => u.side === 'b').map((u) => [u.x, u.y]);
    expect(bSfA).toEqual(bStd);
  });
});
