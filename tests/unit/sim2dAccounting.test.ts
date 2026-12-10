import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { Fighter } from '../../src/domain/duelFighter';
import { runSim2d, SIM2D_SIDE_SPECIAL_STRIDE } from '../../src/domain/sim2d/index';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { ctx } from './helpers';
import { expectOk, makeSynth, mustResolve, runMatch, SIM2D_SECONDARY_CASES, SIM2D_STATS_SCENARIOS, specItem } from './sim2dFixtures';

const byId = CORE.unitById;

describe('sim2d statistics accounting regression', () => {
  const expectShotInvariant = (rows: readonly { shotsFired: number; shotsHit: number; strayHits: number }[]) => {
    for (const row of rows) {
      expect(row.strayHits).toBeGreaterThanOrEqual(0);
      expect(row.shotsHit).toBeGreaterThanOrEqual(row.strayHits);
      expect(row.shotsFired).toBeGreaterThanOrEqual(row.shotsHit);
    }
  };

  it('keeps benchmark effective damage non-negative, hp-conserved and telemetry bounded', () => {
    const byIdResult = new Map<string, ReturnType<typeof expectOk>>();
    for (const scenario of SIM2D_STATS_SCENARIOS) {
      const ok = expectOk(runMatch(scenario.a, scenario.b).res);
      byIdResult.set(scenario.id, ok);
      const summary = ok.summary;
      for (const side of ['a', 'b'] as const) {
        expect(summary[side].total.damageDealt, `${scenario.id} ${side} total`).toBeGreaterThanOrEqual(0);
        for (const row of summary[side].rows) expect(row.damageDealt, `${scenario.id} ${side} row`).toBeGreaterThanOrEqual(0);
        expectShotInvariant(summary[side].rows);
        const telemetry = summary.specialTelemetry;
        if (telemetry) {
          expect(telemetry[side].secondaryDamage).toBeGreaterThanOrEqual(0);
          expect(telemetry[side].secondaryDamage).toBeLessThanOrEqual(summary[side].total.damageDealt + 1e-6);
          expect(telemetry[side].dismountDamage).toBeGreaterThanOrEqual(0);
          expect(telemetry[side].dismountDamage).toBeLessThanOrEqual(summary[side].total.damageDealt + 1e-6);
        }
      }
      expect(Math.abs(summary.a.total.damageDealt - (summary.b.total.maxHpTotal - summary.b.total.hp)), scenario.id).toBeLessThan(1e-6);
      if ('damageA' in scenario) expect(summary.a.total.damageDealt, scenario.id).toBe(scenario.damageA);

      const telemetry = summary.specialTelemetry;
      const frames = ok.replay?.sideSpecialFrames;
      if (telemetry && frames) {
        const stride = SIM2D_SIDE_SPECIAL_STRIDE;
        const base = (ok.replay!.frameCount - 1) * 2 * stride;
        expect(Math.abs(frames[base + 7]! - telemetry.a.secondaryDamage), scenario.id).toBeLessThan(1e-4);
        expect(Math.abs(frames[base + stride + 7]! - telemetry.b.secondaryDamage), scenario.id).toBeLessThan(1e-4);
      }
    }

    // issue 2023+2024 合流后阵型与远程分火生效，风琴炮/胡斯派战车仍严格遵守 issue 2026 主副弹丸 1+5 记账
    const organ = byIdResult.get('organ-briton')!.summary.a.rows[0]!;
    expect([organ.shotsFired, organ.shotsHit, organ.strayHits]).toEqual([426, 170, 112]);
    expect(organ.shotsFired % 6).toBe(0);
    const hussite = byIdResult.get('hussite-briton')!.summary.a.rows[0]!;
    expect([hussite.shotsFired, hussite.shotsHit]).toEqual([1350, 763]);
    expect(hussite.shotsFired % 6).toBe(0);
  });

  it('covers every dynamic secondary projectile family plus pass-through and ranged splash rows', () => {
    for (const testCase of SIM2D_SECONDARY_CASES) {
      const { bundle, res } = runMatch([testCase.a], [testCase.b], { recordReplay: false });
      const ok = expectOk(res);
      if (testCase.secondary) expect(bundle.a[0]!.special?.secondaryProjectile, testCase.id).toBeDefined();
      expectShotInvariant(ok.summary.a.rows);
      expectShotInvariant(ok.summary.b.rows);
    }
  });

  it('keeps imperial skirmisher secondary projectile rows inside the same accounting invariant', () => {
    const base = buildSim2dSpecialBundle(
      ctx,
      [{ resolved: mustResolve({ uid: 1155, civ: 'Vietnamese', age: 4, techs: 'f' }), count: 8 }],
      [{ resolved: mustResolve({ uid: 492, civ: 'Britons', age: 4, techs: 'f' }), count: 8 }],
    );
    const secondary = byId[1155]!.secondaryProjectile!;
    const attacks = Object.fromEntries(secondary.atks);
    const row = {
      ...base.a[0]!,
      special: { ...base.a[0]!.special, secondaryProjectile: { mode: 'secondary-entity' as const, count: 1, speed: secondary.speed, attacks } },
    };
    const ok = expectOk(runSim2d({ a: [row], b: base.b, options: { seed: 188329, recordReplay: false, enabledHookIds: ['secondary-projectile'] } }));
    expectShotInvariant(ok.summary.a.rows);
    expect(ok.summary.specialTelemetry!.a.secondaryHits).toBeGreaterThan(0);
    expect(ok.summary.specialTelemetry!.a.secondaryDamage).toBeLessThanOrEqual(ok.summary.a.total.damageDealt + 1e-6);
  });

  it('keeps statistical mirror symmetry for damage, shots and secondary telemetry', () => {
    const forward = expectOk(runMatch([specItem(1003, 'Portuguese', 8)], [specItem(492, 'Britons', 12)], { recordReplay: false }).res);
    const swapped = expectOk(runMatch([specItem(492, 'Britons', 12)], [specItem(1003, 'Portuguese', 8)], { recordReplay: false }).res);
    for (const key of ['damageDealt', 'shotsFired', 'shotsHit', 'strayHits'] as const) {
      expect(forward.summary.a.rows[0]![key]).toBeCloseTo(swapped.summary.b.rows[0]![key], 6);
      expect(forward.summary.b.rows[0]![key]).toBeCloseTo(swapped.summary.a.rows[0]![key], 6);
    }
    expect(forward.summary.specialTelemetry!.a.secondaryDamage).toBeCloseTo(swapped.summary.specialTelemetry!.b.secondaryDamage, 6);
    expect(forward.summary.specialTelemetry!.b.secondaryDamage).toBeCloseTo(swapped.summary.specialTelemetry!.a.secondaryDamage, 6);
  });

  it('aligns dismount damage with clamped effective enemy damage on overkill hits', () => {
    const melee = (name: string, hp: number, attack: number, rof: number): Fighter => makeSynth({ name, hp, attack: { 近战: attack }, rof, cost: {} });
    const hits: { damage: number; appliedDamage: number }[] = [];
    const ok = expectOk(
      runSim2d(
        {
          a: [
            {
              uid: 1225,
              count: 1,
              fighter: melee('Mounted', 20, 1, 2),
              special: { dismount: { uid: 1252, fighter: melee('Dismounted', 200, 50, 2), collisionRadius: 0.2, outlineRadius: 0.2 } },
            },
          ],
          b: [{ uid: 567, count: 1, fighter: melee('Target', 30, 20, 100) }],
          options: { seed: 188329, recordReplay: false, enabledHookIds: ['dismount'] },
        },
        {
          hooks: [
            {
              id: 'dismount-overkill-probe',
              onHit: (_c, a, _t, h) => a.spawnKind === 'dismount' && hits.push({ damage: h.damage, appliedDamage: h.appliedDamage }),
            },
          ],
        },
      ),
    );
    expect(hits.length > 0 && hits.some((h) => h.damage > h.appliedDamage) && hits.every((h) => h.appliedDamage >= 0)).toBe(true);
    expect(ok.summary.specialTelemetry!.a.dismountDamage).toBeGreaterThan(0);
    expect(ok.summary.specialTelemetry!.a.dismountDamage).toBeLessThanOrEqual(ok.summary.a.total.damageDealt + 1e-6);
  });
});
