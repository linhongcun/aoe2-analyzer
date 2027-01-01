import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { createRuntimeUnit, orderFieldRowsForFormation } from '../../src/domain/sim2d/formation';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE } from '../../src/domain/sim2d/index';
import { sortNeighborsMirrorOrder } from '../../src/domain/sim2d/kitePolicy';
import { batchRunSeed } from '../../src/domain/sim2d/rng';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSteeringScratch, runPhase5MoveAndSeparate, type KiteSideState } from '../../src/domain/sim2d/steering';
import { compareMirrorTie } from '../../src/domain/sim2d/targeting';
import type { Sim2dReplay, Sim2dRowInput, Sim2dRuntimeUnit } from '../../src/domain/sim2d/types';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildSim2dKiteSummary } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';
import { getRes, mustOk, resRow } from './helpers/sim2dFixtures';

const meanInitialX = (replay: Sim2dReplay, pred: (u: Sim2dReplay['units'][number]) => boolean) => {
  const xs = replay.units.flatMap((u, i) => (pred(u) ? [replay.unitFrames[i * SIM2D_UNIT_FRAME_STRIDE] ?? 0] : []));
  expect(xs.length).toBeGreaterThan(0);
  return xs.reduce((a, b) => a + b, 0) / xs.length;
};
const byUidRowStats = (summary: { rows: readonly { uid: number; alive: number; hp: number; damageDealt: number; shotsFired: number; shotsHit: number; strayHits: number }[] }) =>
  new Map(summary.rows.map((r) => [r.uid, { alive: r.alive, hp: r.hp, damageDealt: r.damageDealt, shotsFired: r.shotsFired, shotsHit: r.shotsHit, strayHits: r.strayHits }]));

describe('sim2d cross-class row-order determinism', () => {
  const [xbow, pike, knight] = [resRow(24, 'Britons', 6, [], 3), resRow(358, 'Britons', 2, [], 3), resRow(38, 'Franks', 3, [], 3)];

  it('matches default seed 188329, kite summary, and replay row-cleared markers across [Xbow, Pike] vs [Pike, Xbow]', () => {
    const [r1, r2] = [
      mustOk(runSim2d({ a: [xbow, pike], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } })),
      mustOk(runSim2d({ a: [pike, xbow], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } })),
    ];
    const [k1, k2] = [buildSim2dKiteSummary(r1.summary, [xbow, pike], [knight], r1.replay), buildSim2dKiteSummary(r2.summary, [pike, xbow], [knight], r2.replay)];
    const [vm1, vm2] = [
      buildSim2dReplayViewModel({ kind: 'mixed', summary: r1.summary, replay: r1.replay!, aRows: [xbow, pike], bRows: [knight], aCivZh: '不列颠', bCivZh: '法兰克' }),
      buildSim2dReplayViewModel({ kind: 'mixed', summary: r2.summary, replay: r2.replay!, aRows: [pike, xbow], bRows: [knight], aCivZh: '不列颠', bCivZh: '法兰克' }),
    ];
    const [m1, m2] = [vm1.markers.filter((m) => m.kind === 'row-cleared'), vm2.markers.filter((m) => m.kind === 'row-cleared')];
    expect([
      r1.summary.winner, r2.summary.winner, r1.summary.duration, r2.summary.duration,
      r1.summary.a.total.alive, r2.summary.a.total.alive, r1.summary.a.total.hp, r2.summary.a.total.hp,
      byUidRowStats(r1.summary.a), byUidRowStats(r1.summary.b),
      k1.a.hadMeleeFront, k2.a.hadMeleeFront, k1.a.clearedFrontNames, k2.a.clearedFrontNames, k1.a.activatedAt,
      m1.length, m2.length, m1[0]!.label.includes('A2 前排清空'), m2[0]!.label.includes('A1 前排清空'),
      r1.replay!.events.find((e) => e.kind === 'row_depleted' && e.side === 'a')?.rowIndex,
      r2.replay!.events.find((e) => e.kind === 'row_depleted' && e.side === 'a')?.rowIndex,
    ]).toEqual([
      'a', 'a', 33.95, 33.95, 4, 4, 120, 120, byUidRowStats(r2.summary.a), byUidRowStats(r2.summary.b),
      true, true, ['长枪兵'], ['长枪兵'], k2.a.activatedAt, 1, 1, true, true, 1, 0,
    ]);
    expect(r1.summary.a.kite.retreated).toBeCloseTo(r2.summary.a.kite.retreated, 9);
  });

  it.each([
    [0, 20],
    [20, 40],
    [40, 60],
    [60, 80],
    [80, 100],
  ] as const)('achieves 0/20 winner flips across batchRunSeed(188329, k in [%i, %i))', (start, end) => {
    let flips = 0;
    for (let k = start; k < end; k++) {
      const seed = batchRunSeed(SIM2D_DEFAULT_SEED, k);
      const [b1, b2] = [
        mustOk(runSim2d({ a: [xbow, pike], b: [knight], options: { seed, kite: { a: true, b: false }, recordReplay: false } })),
        mustOk(runSim2d({ a: [pike, xbow], b: [knight], options: { seed, kite: { a: true, b: false }, recordReplay: false } })),
      ];
      if (b1.summary.winner !== b2.summary.winner) flips++;
      expect([b1.summary.winner, b1.summary.duration, b1.summary.a.total.alive, byUidRowStats(b1.summary.a), byUidRowStats(b1.summary.b)]).toEqual([
        b2.summary.winner, b2.summary.duration, b2.summary.a.total.alive, byUidRowStats(b2.summary.a), byUidRowStats(b2.summary.b),
      ]);
      expect(b1.summary.a.total.hp).toBeCloseTo(b2.summary.a.total.hp, 9);
      expect(b1.summary.a.kite.retreated).toBeCloseTo(b2.summary.a.kite.retreated, 9);
    }
    expect(flips).toBe(0);
  });

  it('preserves 3-row cross-class permutations, 5-layer buildings, Konnik dismount, A<->B mirror, and same-class swap', () => {
    const [m1, m2, r1, r2] = [resRow(358, 'Britons', 2, [], 3), resRow(77, 'Britons', 2, [], 3), resRow(24, 'Britons', 5, [], 3), resRow(6, 'Britons', 3, [], 3)];
    for (const perms of [[[r1, m1, m2], [m1, r1, m2], [m1, m2, r1]], [[r1, r2, m1], [r1, m1, r2], [m1, r1, r2]]] as const) {
      const runs = perms.map((a) => mustOk(runSim2d({ a, b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } })));
      const k0 = buildSim2dKiteSummary(runs[0]!.summary, perms[0]!, [knight], runs[0]!.replay);
      for (const [i, res] of runs.entries()) {
        const ki = buildSim2dKiteSummary(res.summary, perms[i]!, [knight], res.replay);
        expect([res.summary.winner, res.summary.duration, byUidRowStats(res.summary.a), ki.a.hadMeleeFront, ki.a.clearedFrontNames, ki.a.activatedAt]).toEqual([
          runs[0]!.summary.winner, runs[0]!.summary.duration, byUidRowStats(runs[0]!.summary.a), k0.a.hadMeleeFront, k0.a.clearedFrontNames, k0.a.activatedAt,
        ]);
        expect(res.summary.a.kite.retreated).toBeCloseTo(runs[0]!.summary.a.kite.retreated, 9);
      }
    }

    const bViewA = resolveMixedSide(ctx, CORE, {
      civ: 'Britons', age: '3', techs: [], rows: [{ uid: '24', qty: '6' }, { uid: '358', qty: '2' }],
      buildings: [{ bid: '109', pos: 'middle', garrison: [] }, { bid: '79', pos: 'front', garrison: [{ uid: '24', qty: '3' }] }, { bid: '82', pos: 'rear', garrison: [] }],
    }, 'a');
    const bViewB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '10' }] }, 'b');
    const bldBundle = buildMixedSimBuildings(bViewA, bViewB);
    expect(bldBundle?.a).toHaveLength(3);
    const k10 = resRow(38, 'Franks', 10, [], 3);
    const [rb1, rb2] = [
      mustOk(runSim2d({ a: [xbow, pike], b: [k10], buildings: bldBundle, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } })),
      mustOk(runSim2d({ a: [pike, xbow], b: [k10], buildings: bldBundle, options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } })),
    ];
    expect([rb1.summary.winner, rb1.summary.duration, byUidRowStats(rb1.summary.a), rb1.summary.a.buildings, rb1.summary.a.garrison]).toEqual([
      rb2.summary.winner, rb2.summary.duration, byUidRowStats(rb2.summary.a), rb2.summary.a.buildings, rb2.summary.a.garrison,
    ]);
    for (const res of [rb1, rb2]) {
      const rp = res.replay!;
      const isA = (u: Sim2dReplay['units'][number]) => u.side === 'a';
      const bX = (p: 'front' | 'middle' | 'rear') => meanInitialX(rp, (u) => isA(u) && u.entityKind === 'building' && u.placement === p);
      const xs = [bX('front'), meanInitialX(rp, (u) => isA(u) && u.rowIndex >= 0 && !u.ranged), bX('middle'), meanInitialX(rp, (u) => isA(u) && u.rowIndex >= 0 && u.ranged), bX('rear')];
      for (let i = 0; i < xs.length - 1; i++) expect(xs[i]!).toBeGreaterThan(xs[i + 1]!);
    }

    const [konnikRes, caRes, foeRes] = [getRes(1225, 'Bulgarians', [], 3), getRes(39, 'Bulgarians', [], 3), getRes(38, 'Franks', [], 3)];
    const [sp1, sp2] = [
      buildSim2dSpecialBundle(ctx, [{ resolved: caRes, count: 4 }, { resolved: konnikRes, count: 3 }], [{ resolved: foeRes, count: 6 }]),
      buildSim2dSpecialBundle(ctx, [{ resolved: konnikRes, count: 3 }, { resolved: caRes, count: 4 }], [{ resolved: foeRes, count: 6 }]),
    ];
    const [rk1, rk2] = [
      mustOk(runSim2d({ a: sp1.a, b: sp1.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: sp1.enabledHookIds, recordReplay: false } })),
      mustOk(runSim2d({ a: sp2.a, b: sp2.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: sp2.enabledHookIds, recordReplay: false } })),
    ];
    expect([rk1.summary.winner, rk1.summary.duration, byUidRowStats(rk1.summary.a), rk1.summary.specialTelemetry?.a.rows[1]!.dismountCount, rk1.summary.specialTelemetry?.a.rows[0]!.dismountCount]).toEqual([
      rk2.summary.winner, rk2.summary.duration, byUidRowStats(rk2.summary.a), rk2.summary.specialTelemetry?.a.rows[0]!.dismountCount, 0,
    ]);
    expect(rk1.summary.specialTelemetry?.a.rows[1]!.dismountDamage).toBeCloseTo(rk2.summary.specialTelemetry?.a.rows[0]!.dismountDamage ?? 0, 9);

    const mir = mustOk(runSim2d({ a: [xbow, pike], b: [pike, xbow], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } }));
    const mirKite = mustOk(runSim2d({ a: [xbow, pike], b: [pike, xbow], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: true }, recordReplay: false } }));
    expect([mir.summary.status, Math.abs(mir.summary.a.total.hp - mir.summary.b.total.hp) < 1e-9, Math.abs(mirKite.summary.a.total.hp - mirKite.summary.b.total.hp) < 1e-9, Math.abs(mirKite.summary.a.kite.retreated - mirKite.summary.b.kite.retreated) < 1e-9]).toEqual([
      'draw', true, true, true,
    ]);

    for (const [u1, u2] of [[resRow(359, 'Japanese', 6, [], 4), resRow(567, 'Japanese', 6, [], 4)], [resRow(492, 'Britons', 6, [], 4), resRow(6, 'Britons', 6, [], 4)]] as const) {
      const [s1, s2] = [mustOk(runSim2d({ a: [u1, u2], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } })), mustOk(runSim2d({ a: [u2, u1], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } }))];
      const [i1, i2] = [s1.replay!.units.findIndex((u) => u.side === 'a' && u.uid === u1.uid), s2.replay!.units.findIndex((u) => u.side === 'a' && u.uid === u1.uid)];
      expect(s1.replay!.unitFrames[i1 * SIM2D_UNIT_FRAME_STRIDE]!).toBeGreaterThan(s2.replay!.unitFrames[i2 * SIM2D_UNIT_FRAME_STRIDE]!);
    }
  });

  it('uses formation rank in field ordering, mirror ties, neighbor order, and exact-overlap separation', () => {
    expect([orderFieldRowsForFormation([xbow, pike]).all.map((r) => r.rowIndex), orderFieldRowsForFormation([pike, xbow]).all.map((r) => r.rowIndex)]).toEqual([[1, 0], [0, 1]]);
    const makeUnit = (id: number, rowIndex: number, formationRowIndex: number, r: Sim2dRowInput, uid: number): Sim2dRuntimeUnit =>
      createRuntimeUnit({ id, side: 'a', rowIndex, formationRowIndex, slotInRow: 0, uid, fighter: r.fighter, x: 0, y: 0, facing: 0, battleSeed: 1, isDynamicSpawn: false });
    const [fPikeB, bXbowF, fPikeF, bXbowB] = [makeUnit(0, 1, 0, pike, 358), makeUnit(1, 0, 1, xbow, 24), makeUnit(0, 0, 0, pike, 358), makeUnit(1, 1, 1, xbow, 24)];
    expect([compareMirrorTie(fPikeB, bXbowF) < 0, compareMirrorTie(fPikeB, bXbowF)]).toEqual([true, compareMirrorTie(fPikeF, bXbowB)]);

    const [o1, o2] = [[1, 0], [1, 0]];
    sortNeighborsMirrorOrder(o1, [fPikeB, bXbowF], 'a');
    sortNeighborsMirrorOrder(o2, [fPikeF, bXbowB], 'a');
    expect([o1, o2]).toEqual([[0, 1], [0, 1]]);

    const kiteState = (): KiteSideState => ({ enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false });
    const separate = (pRow: number, xRow: number) => {
      const units = [makeUnit(0, pRow, 0, pike, 358), makeUnit(1, xRow, 1, xbow, 24)];
      runPhase5MoveAndSeparate(units, new SpatialGrid(4, units.length), createSteeringScratch(units.length), kiteState(), kiteState(), 1, 0.02, 0, () => undefined);
      return new Map(units.map((u) => [u.uid, { x: u.x, y: u.y }]));
    };
    const [rangedFirst, meleeFirst] = [separate(1, 0), separate(0, 1)];
    for (const uid of [358, 24]) {
      expect(rangedFirst.get(uid)!.x).toBeCloseTo(meleeFirst.get(uid)!.x, 12);
      expect(rangedFirst.get(uid)!.y).toBeCloseTo(meleeFirst.get(uid)!.y, 12);
    }
    expect([rangedFirst.get(358)!.y < 0, rangedFirst.get(24)!.y > 0]).toEqual([true, true]);
  });
});
