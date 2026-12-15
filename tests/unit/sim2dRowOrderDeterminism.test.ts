import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { runSim2d, SIM2D_DEFAULT_SEED, SIM2D_UNIT_FRAME_STRIDE } from '../../src/domain/sim2d/index';
import { batchRunSeed } from '../../src/domain/sim2d/rng';
import { createRuntimeUnit, orderFieldRowsForFormation } from '../../src/domain/sim2d/formation';
import { sortNeighborsMirrorOrder } from '../../src/domain/sim2d/kitePolicy';
import { SpatialGrid } from '../../src/domain/sim2d/spatialGrid';
import { createSteeringScratch, runPhase5MoveAndSeparate, type KiteSideState } from '../../src/domain/sim2d/steering';
import { compareMirrorTie } from '../../src/domain/sim2d/targeting';
import type { Sim2dReplay, Sim2dRowInput, Sim2dRuntimeUnit } from '../../src/domain/sim2d/types';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildSim2dKiteSummary, buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../../src/features/duel/logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';

const byId = CORE.unitById;
const getRes = (uid: number, civ: string, age = 3, techs: number[] = []): Resolved => {
  const r = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
};

function meanInitialX(replay: Sim2dReplay, pred: (u: Sim2dReplay['units'][number]) => boolean): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < replay.units.length; i++) {
    if (!pred(replay.units[i]!)) continue;
    sum += replay.unitFrames[i * SIM2D_UNIT_FRAME_STRIDE] ?? 0;
    count++;
  }
  expect(count).toBeGreaterThan(0);
  return sum / count;
}

function byUidRowStats(summary: {
  rows: readonly { uid: number; alive: number; hp: number; damageDealt: number; shotsFired: number; shotsHit: number; strayHits: number }[];
}) {
  return new Map(
    summary.rows.map((r) => [
      r.uid,
      { alive: r.alive, hp: r.hp, damageDealt: r.damageDealt, shotsFired: r.shotsFired, shotsHit: r.shotsHit, strayHits: r.strayHits },
    ]),
  );
}

describe('sim2d cross-class row-order determinism', () => {
  const xbow = buildSim2dRowInput(getRes(24, 'Britons', 3, []), 6);
  const pike = buildSim2dRowInput(getRes(358, 'Britons', 3, []), 2);
  const knight = buildSim2dRowInput(getRes(38, 'Franks', 3, []), 3);

  it('matches default seed 188329, kite summary, and replay row-cleared markers across [Xbow, Pike] vs [Pike, Xbow]', () => {
    const r1 = runSim2d({ a: [xbow, pike], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } });
    const r2 = runSim2d({ a: [pike, xbow], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } });
    expect(r1.status).toBe('ok');
    expect(r2.status).toBe('ok');
    if (r1.status !== 'ok' || r2.status !== 'ok') return;

    expect(r1.summary.winner).toBe('a');
    expect(r2.summary.winner).toBe('a');
    expect(r1.summary.duration).toBe(35.55);
    expect(r2.summary.duration).toBe(35.55);
    expect(r1.summary.a.total.alive).toBe(4);
    expect(r2.summary.a.total.alive).toBe(4);
    expect(r1.summary.a.total.hp).toBe(80);
    expect(r2.summary.a.total.hp).toBe(80);
    expect(byUidRowStats(r1.summary.a)).toEqual(byUidRowStats(r2.summary.a));
    expect(byUidRowStats(r1.summary.b)).toEqual(byUidRowStats(r2.summary.b));
    expect(r1.summary.a.kite.retreated).toBeCloseTo(r2.summary.a.kite.retreated, 9);

    const k1 = buildSim2dKiteSummary(r1.summary, [xbow, pike], [knight], r1.replay);
    const k2 = buildSim2dKiteSummary(r2.summary, [pike, xbow], [knight], r2.replay);
    expect(k1.a.hadMeleeFront).toBe(true);
    expect(k2.a.hadMeleeFront).toBe(true);
    expect(k1.a.clearedFrontNames).toEqual(['长枪兵']);
    expect(k2.a.clearedFrontNames).toEqual(['长枪兵']);
    expect(k1.a.activatedAt).toBe(k2.a.activatedAt);

    const vm1 = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: r1.summary,
      replay: r1.replay!,
      aRows: [xbow, pike],
      bRows: [knight],
      aCivZh: '不列颠',
      bCivZh: '法兰克',
    });
    const vm2 = buildSim2dReplayViewModel({
      kind: 'mixed',
      summary: r2.summary,
      replay: r2.replay!,
      aRows: [pike, xbow],
      bRows: [knight],
      aCivZh: '不列颠',
      bCivZh: '法兰克',
    });
    const m1 = vm1.markers.filter((m) => m.kind === 'row-cleared');
    const m2 = vm2.markers.filter((m) => m.kind === 'row-cleared');
    expect(m1).toHaveLength(1);
    expect(m2).toHaveLength(1);
    expect(m1[0]!.label).toContain('A2 前排清空');
    expect(m2[0]!.label).toContain('A1 前排清空');
    expect(r1.replay!.events.find((e) => e.kind === 'row_depleted' && e.side === 'a')?.rowIndex).toBe(1);
    expect(r2.replay!.events.find((e) => e.kind === 'row_depleted' && e.side === 'a')?.rowIndex).toBe(0);
  });

  it('achieves 0/100 winner flips across batchRunSeed(188329, k=0..99)', () => {
    let flips = 0;
    for (let k = 0; k < 100; k++) {
      const seed = batchRunSeed(SIM2D_DEFAULT_SEED, k);
      const r1 = runSim2d({ a: [xbow, pike], b: [knight], options: { seed, kite: { a: true, b: false }, recordReplay: false } });
      const r2 = runSim2d({ a: [pike, xbow], b: [knight], options: { seed, kite: { a: true, b: false }, recordReplay: false } });
      expect(r1.status).toBe('ok');
      expect(r2.status).toBe('ok');
      if (r1.status !== 'ok' || r2.status !== 'ok') continue;
      if (r1.summary.winner !== r2.summary.winner) flips++;
      expect(r1.summary.winner).toBe(r2.summary.winner);
      expect(r1.summary.duration).toBe(r2.summary.duration);
      expect(r1.summary.a.total.alive).toBe(r2.summary.a.total.alive);
      expect(r1.summary.a.total.hp).toBeCloseTo(r2.summary.a.total.hp, 9);
      expect(byUidRowStats(r1.summary.a)).toEqual(byUidRowStats(r2.summary.a));
      expect(byUidRowStats(r1.summary.b)).toEqual(byUidRowStats(r2.summary.b));
      expect(r1.summary.a.kite.retreated).toBeCloseTo(r2.summary.a.kite.retreated, 9);
    }
    expect(flips).toBe(0);
  });

  it('preserves 3-row cross-class permutations, 5-layer buildings, Konnik 1225 dismount, A<->B mirror, and same-class swap', () => {
    const m1 = buildSim2dRowInput(getRes(358, 'Britons', 3, []), 2);
    const m2 = buildSim2dRowInput(getRes(77, 'Britons', 3, []), 2);
    const r1 = buildSim2dRowInput(getRes(24, 'Britons', 3, []), 5);
    const r2 = buildSim2dRowInput(getRes(6, 'Britons', 3, []), 3);

    // 2 melee + 1 ranged: 3 permutations
    const perms2M = [
      [r1, m1, m2],
      [m1, r1, m2],
      [m1, m2, r1],
    ];
    const res2M = perms2M.map((a) => runSim2d({ a, b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } }));
    for (const [i, res] of res2M.entries()) {
      expect(res.status).toBe('ok');
      if (res.status !== 'ok' || res2M[0]!.status !== 'ok') continue;
      expect(res.summary.winner).toBe(res2M[0]!.summary.winner);
      expect(res.summary.duration).toBe(res2M[0]!.summary.duration);
      expect(byUidRowStats(res.summary.a)).toEqual(byUidRowStats(res2M[0]!.summary.a));
      expect(res.summary.a.kite.retreated).toBeCloseTo(res2M[0]!.summary.a.kite.retreated, 9);
      const kite = buildSim2dKiteSummary(res.summary, perms2M[i]!, [knight], res.replay);
      const kite0 = buildSim2dKiteSummary(res2M[0]!.summary, perms2M[0]!, [knight], res2M[0]!.replay);
      expect(kite.a.hadMeleeFront).toBe(kite0.a.hadMeleeFront);
      expect(kite.a.clearedFrontNames).toEqual(kite0.a.clearedFrontNames);
      expect(kite.a.activatedAt).toBe(kite0.a.activatedAt);
    }
    if (res2M[1]!.status === 'ok') {
      const kMid = buildSim2dKiteSummary(res2M[1]!.summary, perms2M[1]!, [knight], res2M[1]!.replay);
      expect(kMid.a.hadMeleeFront).toBe(true);
    }

    // 1 melee + 2 ranged: 3 permutations
    const perms2R = [
      [r1, r2, m1],
      [r1, m1, r2],
      [m1, r1, r2],
    ];
    const res2R = perms2R.map((a) => runSim2d({ a, b: [knight], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: false }, recordReplay: true } }));
    for (const [i, res] of res2R.entries()) {
      expect(res.status).toBe('ok');
      if (res.status !== 'ok' || res2R[0]!.status !== 'ok') continue;
      expect(res.summary.winner).toBe(res2R[0]!.summary.winner);
      expect(res.summary.duration).toBe(res2R[0]!.summary.duration);
      expect(byUidRowStats(res.summary.a)).toEqual(byUidRowStats(res2R[0]!.summary.a));
      expect(res.summary.a.kite.retreated).toBeCloseTo(res2R[0]!.summary.a.kite.retreated, 9);
      const kite = buildSim2dKiteSummary(res.summary, perms2R[i]!, [knight], res.replay);
      const kite0 = buildSim2dKiteSummary(res2R[0]!.summary, perms2R[0]!, [knight], res2R[0]!.replay);
      expect(kite.a.hadMeleeFront).toBe(kite0.a.hadMeleeFront);
      expect(kite.a.clearedFrontNames).toEqual(kite0.a.clearedFrontNames);
      expect(kite.a.activatedAt).toBe(kite0.a.activatedAt);
    }

    // 5-layer buildings + [Xbow, Pike] vs [Pike, Xbow]
    const bSideInput = {
      civ: 'Britons',
      age: '3',
      techs: [] as string[],
      rows: [
        { uid: '24', qty: '6' },
        { uid: '358', qty: '2' },
      ],
      buildings: [
        { bid: '109', pos: 'middle' as const, garrison: [] },
        { bid: '79', pos: 'front' as const, garrison: [{ uid: '24', qty: '3' }] },
        { bid: '82', pos: 'rear' as const, garrison: [] },
      ],
    };
    const bViewA = resolveMixedSide(ctx, CORE, bSideInput, 'a');
    const bViewB = resolveMixedSide(ctx, CORE, { civ: 'Franks', age: '3', techs: [], rows: [{ uid: '38', qty: '10' }] }, 'b');
    const bldBundle = buildMixedSimBuildings(bViewA, bViewB);
    expect(bldBundle?.a).toHaveLength(3);
    const rb1 = runSim2d({
      a: [xbow, pike],
      b: [buildSim2dRowInput(getRes(38, 'Franks', 3, []), 10)],
      buildings: bldBundle,
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true },
    });
    const rb2 = runSim2d({
      a: [pike, xbow],
      b: [buildSim2dRowInput(getRes(38, 'Franks', 3, []), 10)],
      buildings: bldBundle,
      options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true },
    });
    expect(rb1.status).toBe('ok');
    expect(rb2.status).toBe('ok');
    if (rb1.status === 'ok' && rb2.status === 'ok') {
      expect(rb1.summary.winner).toBe(rb2.summary.winner);
      expect(rb1.summary.duration).toBe(rb2.summary.duration);
      expect(byUidRowStats(rb1.summary.a)).toEqual(byUidRowStats(rb2.summary.a));
      expect(rb1.summary.a.buildings).toEqual(rb2.summary.a.buildings);
      expect(rb1.summary.a.garrison).toEqual(rb2.summary.a.garrison);
      for (const res of [rb1, rb2]) {
        const replay = res.replay!;
        const isA = (u: Sim2dReplay['units'][number]) => u.side === 'a';
        const buildingAt = (placement: 'front' | 'middle' | 'rear') =>
          meanInitialX(replay, (u) => isA(u) && u.entityKind === 'building' && u.placement === placement);
        const frontX = buildingAt('front');
        const meleeX = meanInitialX(replay, (u) => isA(u) && u.rowIndex >= 0 && !u.ranged);
        const middleX = buildingAt('middle');
        const rangedX = meanInitialX(replay, (u) => isA(u) && u.rowIndex >= 0 && u.ranged);
        const rearX = buildingAt('rear');
        expect(frontX).toBeGreaterThan(meleeX);
        expect(meleeX).toBeGreaterThan(middleX);
        expect(middleX).toBeGreaterThan(rangedX);
        expect(rangedX).toBeGreaterThan(rearX);
      }
    }

    // Konnik 1225 dismount + Cav Archer cross-class swap
    const konnikRes = getRes(1225, 'Bulgarians', 3, []);
    const caRes = getRes(39, 'Bulgarians', 3, []);
    const foeRes = getRes(38, 'Franks', 3, []);
    const sp1 = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: caRes, count: 4 },
        { resolved: konnikRes, count: 3 },
      ],
      [{ resolved: foeRes, count: 6 }],
    );
    const sp2 = buildSim2dSpecialBundle(
      ctx,
      [
        { resolved: konnikRes, count: 3 },
        { resolved: caRes, count: 4 },
      ],
      [{ resolved: foeRes, count: 6 }],
    );
    const rk1 = runSim2d({ a: sp1.a, b: sp1.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: sp1.enabledHookIds, recordReplay: false } });
    const rk2 = runSim2d({ a: sp2.a, b: sp2.b, options: { seed: SIM2D_DEFAULT_SEED, enabledHookIds: sp2.enabledHookIds, recordReplay: false } });
    expect(rk1.status).toBe('ok');
    expect(rk2.status).toBe('ok');
    if (rk1.status === 'ok' && rk2.status === 'ok') {
      expect(rk1.summary.winner).toBe(rk2.summary.winner);
      expect(rk1.summary.duration).toBe(rk2.summary.duration);
      expect(byUidRowStats(rk1.summary.a)).toEqual(byUidRowStats(rk2.summary.a));
      expect(rk1.summary.specialTelemetry?.a.rows[1]!.dismountCount).toBe(rk2.summary.specialTelemetry?.a.rows[0]!.dismountCount);
      expect(rk1.summary.specialTelemetry?.a.rows[1]!.dismountDamage).toBeCloseTo(rk2.summary.specialTelemetry?.a.rows[0]!.dismountDamage ?? 0, 9);
      expect(rk1.summary.specialTelemetry?.a.rows[0]!.dismountCount).toBe(0);
    }

    // Strict A<->B cross-class mirror symmetry, stationary and with both sides kiting
    const mir = runSim2d({ a: [xbow, pike], b: [pike, xbow], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: false } });
    expect(mir.status).toBe('ok');
    if (mir.status === 'ok') {
      expect(mir.summary.status).toBe('draw');
      expect(Math.abs(mir.summary.a.total.hp - mir.summary.b.total.hp)).toBeLessThan(1e-9);
    }
    const mirKite = runSim2d({ a: [xbow, pike], b: [pike, xbow], options: { seed: SIM2D_DEFAULT_SEED, kite: { a: true, b: true }, recordReplay: false } });
    expect(mirKite.status).toBe('ok');
    if (mirKite.status === 'ok') {
      expect(Math.abs(mirKite.summary.a.total.hp - mirKite.summary.b.total.hp)).toBeLessThan(1e-9);
      expect(Math.abs(mirKite.summary.a.kite.retreated - mirKite.summary.b.kite.retreated)).toBeLessThan(1e-9);
    }

    // Same-class swap preserves genuine formation difference
    const halb = buildSim2dRowInput(getRes(359, 'Japanese', 4, []), 6);
    const champ = buildSim2dRowInput(getRes(567, 'Japanese', 4, []), 6);
    const sc1 = runSim2d({ a: [halb, champ], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    const sc2 = runSim2d({ a: [champ, halb], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(sc1.status).toBe('ok');
    expect(sc2.status).toBe('ok');
    if (sc1.status === 'ok' && sc2.status === 'ok') {
      const idxHalb1 = sc1.replay!.units.findIndex((u) => u.side === 'a' && u.uid === 359);
      const idxHalb2 = sc2.replay!.units.findIndex((u) => u.side === 'a' && u.uid === 359);
      expect(sc1.replay!.unitFrames[idxHalb1 * SIM2D_UNIT_FRAME_STRIDE]!).toBeGreaterThan(sc2.replay!.unitFrames[idxHalb2 * SIM2D_UNIT_FRAME_STRIDE]!);
    }

    const arb = buildSim2dRowInput(getRes(492, 'Britons', 4, []), 6);
    const eskirm = buildSim2dRowInput(getRes(6, 'Britons', 4, []), 6);
    const sr1 = runSim2d({ a: [arb, eskirm], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    const sr2 = runSim2d({ a: [eskirm, arb], b: [knight], options: { seed: SIM2D_DEFAULT_SEED, recordReplay: true } });
    expect(sr1.status).toBe('ok');
    expect(sr2.status).toBe('ok');
    if (sr1.status === 'ok' && sr2.status === 'ok') {
      const idxArb1 = sr1.replay!.units.findIndex((u) => u.side === 'a' && u.uid === 492);
      const idxArb2 = sr2.replay!.units.findIndex((u) => u.side === 'a' && u.uid === 492);
      expect(sr1.replay!.unitFrames[idxArb1 * SIM2D_UNIT_FRAME_STRIDE]!).toBeGreaterThan(sr2.replay!.unitFrames[idxArb2 * SIM2D_UNIT_FRAME_STRIDE]!);
    }
  });

  it('uses formation rank in field ordering, mirror ties, neighbor order, and exact-overlap separation', () => {
    expect(orderFieldRowsForFormation([xbow, pike]).all.map((r) => r.rowIndex)).toEqual([1, 0]);
    expect(orderFieldRowsForFormation([pike, xbow]).all.map((r) => r.rowIndex)).toEqual([0, 1]);

    const makeUnit = (id: number, rowIndex: number, formationRowIndex: number, row: Sim2dRowInput, uid: number): Sim2dRuntimeUnit =>
      createRuntimeUnit({
        id,
        side: 'a',
        rowIndex,
        formationRowIndex,
        slotInRow: 0,
        uid,
        fighter: row.fighter,
        x: 0,
        y: 0,
        facing: 0,
        battleSeed: 1,
        isDynamicSpawn: false,
      });

    const frontPikeFromBackFormRow = makeUnit(0, 1, 0, pike, 358);
    const backXbowFromFrontFormRow = makeUnit(1, 0, 1, xbow, 24);
    const frontPikeFromFrontFormRow = makeUnit(0, 0, 0, pike, 358);
    const backXbowFromBackFormRow = makeUnit(1, 1, 1, xbow, 24);
    expect(compareMirrorTie(frontPikeFromBackFormRow, backXbowFromFrontFormRow)).toBeLessThan(0);
    expect(compareMirrorTie(frontPikeFromBackFormRow, backXbowFromFrontFormRow)).toBe(compareMirrorTie(frontPikeFromFrontFormRow, backXbowFromBackFormRow));

    const neighborUnits = [frontPikeFromBackFormRow, backXbowFromFrontFormRow];
    const neighborOrder = [1, 0];
    sortNeighborsMirrorOrder(neighborOrder, neighborUnits, 'a');
    expect(neighborOrder).toEqual([0, 1]);
    const swappedNeighborUnits = [frontPikeFromFrontFormRow, backXbowFromBackFormRow];
    const swappedNeighborOrder = [1, 0];
    sortNeighborsMirrorOrder(swappedNeighborOrder, swappedNeighborUnits, 'a');
    expect(swappedNeighborOrder).toEqual(neighborOrder);

    const kiteState = (): KiteSideState => ({ enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null, activeRetreatThisTick: false });
    const separate = (pikeRowIndex: number, xbowRowIndex: number) => {
      const units = [makeUnit(0, pikeRowIndex, 0, pike, 358), makeUnit(1, xbowRowIndex, 1, xbow, 24)];
      const scratch = createSteeringScratch(units.length);
      runPhase5MoveAndSeparate(units, new SpatialGrid(4, units.length), scratch, kiteState(), kiteState(), 1, 0.02, 0, () => undefined);
      return new Map(units.map((u) => [u.uid, { x: u.x, y: u.y }]));
    };
    const rangedFirst = separate(1, 0);
    const meleeFirst = separate(0, 1);
    for (const uid of [358, 24]) {
      expect(rangedFirst.get(uid)!.x).toBeCloseTo(meleeFirst.get(uid)!.x, 12);
      expect(rangedFirst.get(uid)!.y).toBeCloseTo(meleeFirst.get(uid)!.y, 12);
    }
    expect(rangedFirst.get(358)!.y).toBeLessThan(0);
    expect(rangedFirst.get(24)!.y).toBeGreaterThan(0);
  });
});
