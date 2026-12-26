import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { isOrganGunScatter } from '../../src/domain/duelUnmodeledMeta';
import { checkSim2dEligibility } from '../../src/domain/sim2d/eligibility';
import { runSim2d, runSim2dBatch } from '../../src/domain/sim2d/engine';
import { augmentBatchSampleWithBuildings, augmentBatchSummaryWithBuildings } from '../../src/domain/sim2d/buildingSummary';
import { SIM2D_DEFAULT_SEED, type Sim2dCombatBreakdown, type Sim2dSummary } from '../../src/domain/sim2d/types';
import { makeSimContext } from '../../src/domain/simulator';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel, getSim2dFrameMetrics } from '../../src/features/duel/logic/sim2dViewModel';

const trees = treesRaw as unknown as Trees;
const ctx = makeSimContext(CORE.techs, trees);
const mustResolve = (uid: number, civ: string, age: number, techs: 'f' | number[]) => {
  const r = resolve(ctx, CORE.unitById, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`unavailable ${uid} ${civ}`);
  return r;
};
const breakdownSum = (bd: Sim2dCombatBreakdown) =>
  bd.primaryDirect.damage + bd.primaryStray.damage + bd.meleeSplash.damage + bd.meleePassThrough.damage +
  bd.chargeBlast.damage + bd.primaryPassThrough.damage + bd.secondaryDirect.damage + bd.secondaryPassThrough.damage + bd.otherEnemyDamage;

describe('issue 2628: sim2d land mechanics, combatBreakdown, ram garrison & symmetry', () => {
  it('excludes war chariot barrage 1980 from isOrganGunScatter while keeping 1001/1003', () => {
    const scatterIds: number[] = [];
    for (const u of CORE.units) {
      if (isOrganGunScatter(u)) scatterIds.push(u.id);
      if (u.form) {
        const sub = projectSubformUnit(u, u.form);
        if (isOrganGunScatter(sub)) scatterIds.push(sub.id);
      }
    }
    expect(scatterIds.sort((a, b) => a - b)).toEqual([1001, 1003]);
  });

  it('conserves combatBreakdown across Celts ram splash, Khmer double crossbow & Shu archer stray hits', () => {
    // Celts 5x548 vs Japanese 15x359 (no techs, no special hooks)
    const ram = mustResolve(548, 'Celts', 4, []);
    const halb = mustResolve(359, 'Japanese', 4, []);
    const bRam = buildSim2dSpecialBundle(ctx, [{ resolved: ram, count: 5 }], [{ resolved: halb, count: 15 }]);
    const rRam = runSim2d({ a: bRam.a, b: bRam.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bRam.enabledHookIds } });
    expect(rRam.status).toBe('ok');
    if (rRam.status === 'ok') {
      const row = rRam.summary.a.rows[0]!;
      expect(row.combatBreakdown.primaryDirect).toEqual({ hits: 30, damage: 120 });
      expect(row.combatBreakdown.meleeSplash).toEqual({ hits: 195, damage: 780 });
      expect(breakdownSum(row.combatBreakdown)).toBeCloseTo(row.damageDealt, 9);
    }

    // Khmer 5x542 (T47/T93/T623) vs Japanese 15x359
    const scorp = mustResolve(542, 'Khmer', 4, [47, 93, 623]);
    const bKh = buildSim2dSpecialBundle(ctx, [{ resolved: scorp, count: 5 }], [{ resolved: halb, count: 15 }]);
    const rKh = runSim2d({ a: bKh.a, b: bKh.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bKh.enabledHookIds } });
    expect(rKh.status).toBe('ok');
    if (rKh.status === 'ok') {
      const bd = rKh.summary.a.rows[0]!.combatBreakdown;
      expect(bd.primaryDirect).toEqual({ hits: 19, damage: 230.5 });
      expect(bd.primaryPassThrough).toEqual({ hits: 29, damage: 233.5 });
      expect(bd.secondaryDirect).toEqual({ hits: 17, damage: 146 });
      expect(bd.secondaryPassThrough).toEqual({ hits: 25, damage: 149.5 });
      expect(breakdownSum(bd)).toBeCloseTo(rKh.summary.a.rows[0]!.damageDealt, 9);
    }

    // Shu 5x492 (T47/T437/T1069) vs Japanese 15x359 — primaryStray separated and conserved
    const arb = mustResolve(492, 'Shu', 4, [47, 437, 1069]);
    const bShu = buildSim2dSpecialBundle(ctx, [{ resolved: arb, count: 5 }], [{ resolved: halb, count: 15 }]);
    for (const recordReplay of [false, true] as const) {
      const rShu = runSim2d({ a: bShu.a, b: bShu.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bShu.enabledHookIds } });
      expect(rShu.status).toBe('ok');
      if (rShu.status === 'ok') {
        const row = rShu.summary.a.rows[0]!;
        const bd = row.combatBreakdown;
        expect(bd.primaryDirect.hits + bd.primaryStray.hits + bd.secondaryDirect.hits).toBe(row.shotsHit);
        expect(breakdownSum(bd)).toBeCloseTo(row.damageDealt, 9);
        expect(bd.secondaryFired).toBeGreaterThan(0);
      }
    }
  });

  it('intercepts Ghulam pass-through targets with melee shield (5x1749 vs 15x1910)', () => {
    const ghulam = mustResolve(1749, 'Hindustanis', 4, 'f');
    const pagoda = mustResolve(1910, 'Jurchens', 4, []);
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: ghulam, count: 5 }], [{ resolved: pagoda, count: 15 }]);
    const res = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false, enabledHookIds: bundle.enabledHookIds } });
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.summary.specialTelemetry!.b.meleeShieldBlocks).toBe(14);
      expect(res.summary.a.rows[0]!.damageDealt).toBeCloseTo(312, 6);
      expect(breakdownSum(res.summary.a.rows[0]!.combatBreakdown)).toBeCloseTo(312, 6);
    }
  });

  it('maintains strict mirror symmetry & side-swap symmetry for ram garrison ejection seeds', () => {
    const ram = mustResolve(548, 'Celts', 4, []);
    const u4 = mustResolve(4, 'Celts', 4, []);
    const u24 = mustResolve(24, 'Celts', 4, []);

    const runCase = (aOcc: typeof u4, bOcc: typeof u4, recordReplay: boolean) => {
      const bundle = buildSim2dSpecialBundle(
        ctx,
        [{ resolved: ram, count: 1, ramGarrison: { resolved: aOcc, countPerRam: 1 } }],
        [{ resolved: ram, count: 1, ramGarrison: { resolved: bOcc, countPerRam: 1 } }],
      );
      const out = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay, enabledHookIds: bundle.enabledHookIds } });
      if (out.status !== 'ok') throw new Error(out.message);
      return out.summary;
    };

    for (const rec of [false, true]) {
      const m4 = runCase(u4, u4, rec);
      expect([m4.winner, m4.duration, m4.a.total.lostCost.total, m4.b.total.lostCost.total]).toEqual(['draw', 29.55, 305, 305]);

      const m24 = runCase(u24, u24, rec);
      expect([m24.winner, m24.duration, m24.a.total.lostCost.total, m24.b.total.lostCost.total]).toEqual(['draw', 29.55, 305, 305]);

      const a4b24 = runCase(u4, u24, rec);
      const a24b4 = runCase(u24, u4, rec);
      expect([a4b24.winner, a4b24.duration, Math.round(a4b24.b.total.hp)]).toEqual(['b', 23.55, 15]);
      expect([a24b4.winner, a24b4.duration, Math.round(a24b4.a.total.hp)]).toEqual(['a', 23.55, 15]);
    }
  });

  it('tracks building-free ram garrison frame conservation (120 / 11390), batch summary & eligibility guards', () => {
    const ram = mustResolve(548, 'Celts', 4, []);
    const halb = mustResolve(359, 'Celts', 4, []);
    const archer = mustResolve(4, 'Celts', 4, []);
    const bundle = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: ram, count: 20, ramGarrison: { resolved: halb, countPerRam: 5 } }],
      [{ resolved: archer, count: 1 }],
    );
    const out = runSim2d({ a: bundle.a, b: bundle.b, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true, enabledHookIds: bundle.enabledHookIds } });
    expect(out.status).toBe('ok');
    if (out.status === 'ok' && out.replay) {
      const vm = buildSim2dReplayViewModel({
        kind: 'mixed', summary: out.summary, replay: out.replay, aRows: bundle.a, bRows: bundle.b, aCivZh: '凯尔特', bCivZh: '凯尔特',
      });
      for (const f of [0, Math.floor(out.replay.frameCount / 2), out.replay.frameCount - 1]) {
        const m = getSim2dFrameMetrics(vm, f);
        expect(m.a.initial).toBe(120);
        expect(m.a.alive).toBe(120);
        expect(m.a.garrisonSheltered).toBe(100);
        expect(m.a.hp).toBeCloseTo(m.a.rows[0]!.hp + 6000, 6);
      }
      expect(Math.round(getSim2dFrameMetrics(vm, out.replay.frameCount - 1).a.hp)).toBe(11390);
    }

    const batch = runSim2dBatch({ a: bundle.a, b: bundle.b, baseSeed: SIM2D_DEFAULT_SEED, runs: 2, options: { enabledHookIds: bundle.enabledHookIds } });
    expect(batch.status).toBe('ok');
    if (batch.status === 'ok') {
      expect(batch.batch.aGarrisonAliveMean).toBe(100);
      expect(batch.batch.aGarrisonLostTotalMean).toBe(0);
    }
    const stubSample = augmentBatchSampleWithBuildings({} as Parameters<typeof augmentBatchSampleWithBuildings>[0], out.status === 'ok' ? out.summary : ({} as Sim2dSummary));
    expect(stubSample.aGarrisonAlive).toBe(100);
    const stubBatch = augmentBatchSummaryWithBuildings({} as Parameters<typeof augmentBatchSummaryWithBuildings>[0], [{ aGarrisonAlive: 100 } as Parameters<typeof augmentBatchSampleWithBuildings>[0]]);
    expect(stubBatch.aGarrisonAliveMean).toBe(100);

    // Eligibility fail-closed checks
    const knight = mustResolve(38, 'Franks', 4, []);
    expect(checkSim2dEligibility({ a: [{ uid: 38, count: 1, fighter: knight.F, ramGarrison: { uid: 359, countPerRam: 1, fighter: halb.F, datClass: 6 } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 1, fighter: ram.F, ramGarrison: { uid: 38, countPerRam: 1, fighter: knight.F, datClass: 12 } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 1, fighter: ram.F, ramGarrison: { uid: 359, countPerRam: 1, fighter: halb.F, datClass: undefined as unknown as number } }], b: bundle.b })?.reason).toBe('invalid-stats');
    expect(checkSim2dEligibility({ a: [{ uid: 548, count: 20, fighter: ram.F, ramGarrison: { uid: 359, countPerRam: 6, fighter: halb.F, datClass: 6 } }], b: bundle.b })?.reason).toBe('over-unit-cap');
  });
});
