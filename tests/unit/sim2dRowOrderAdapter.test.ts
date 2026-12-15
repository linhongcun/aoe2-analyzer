import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import type { Sim2dEvent, Sim2dReplay, Sim2dRowInput, Sim2dSummary } from '../../src/domain/sim2d/types';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { buildSim2dKiteSummary, buildSim2dRowInput } from '../../src/features/duel/logic/sim2dAdapter';
import { buildReplayMarkersAndBanners } from '../../src/features/duel/logic/sim2dViewModelHelpers';
import type { Sim2dRowMeta } from '../../src/features/duel/logic/sim2dViewModel';
import { ctx } from './helpers';

const byId = CORE.unitById;
const getRes = (uid: number, civ: string, age = 3): Resolved => {
  const r = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs: [] }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable`);
  return r;
};

const xbow = buildSim2dRowInput(getRes(24, 'Britons'), 6);
const pike = buildSim2dRowInput(getRes(358, 'Britons'), 2);
const halb = buildSim2dRowInput(getRes(359, 'Japanese', 4), 4);
const champ = buildSim2dRowInput(getRes(567, 'Japanese', 4), 4);

function kiteFixture(rows: readonly Sim2dRowInput[], alive: readonly number[], events: readonly Sim2dEvent[], retreated = 12.34) {
  const side = {
    rows: alive.map((n) => ({ alive: n })),
    kite: { enabled: true, triggered: true, retreated, capHit: false, capHitAt: null },
  };
  const summary = {
    keyTimes: { firstFireAt: null, firstFireSide: null, meleeContactAt: null, disengagedAt: null },
    a: side,
    b: side,
  } as unknown as Sim2dSummary;
  const replay = { events } as Sim2dReplay;
  return buildSim2dKiteSummary(summary, rows, rows, replay).a;
}

describe('sim2d row-order kite adapter', () => {
  it('collects melee fronts across the whole side in both cross-class form orders', () => {
    for (const [rows, alive, clearedRow] of [
      [[xbow, pike], [6, 0], 1],
      [[pike, xbow], [0, 6], 0],
    ] as const) {
      const kite = kiteFixture(rows, alive, [
        { kind: 'row_depleted', side: 'a', rowIndex: clearedRow, t: 10.3 },
        { kind: 'kite_start', side: 'a', t: 10.3 },
      ]);
      expect(kite.hadMeleeFront).toBe(true);
      expect(kite.clearedFrontNames).toEqual([pike.fighter.name]);
      expect(kite.activatedAt).toBe(10.3);
      expect(kite.retreated).toBe(12.34);
    }
  });

  it('prefers kite_start, falls back to the latest cleared melee row, and handles sandwiched melee rows', () => {
    const rows = [halb, xbow, champ];
    const events: Sim2dEvent[] = [
      { kind: 'row_depleted', side: 'a', rowIndex: 0, t: 8.2 },
      { kind: 'row_depleted', side: 'a', rowIndex: 2, t: 9.7 },
      { kind: 'kite_start', side: 'a', t: 9.9 },
    ];
    const kite = kiteFixture(rows, [0, 6, 0], events);
    expect(kite.clearedFrontNames).toEqual([halb.fighter.name, champ.fighter.name]);
    expect(kite.activatedAt).toBe(9.9);

    const fallback = kiteFixture(rows, [0, 6, 0], events.filter((e) => e.kind !== 'kite_start'));
    expect(fallback.clearedFrontNames).toEqual([halb.fighter.name, champ.fighter.name]);
    expect(fallback.activatedAt).toBe(9.7);

    const reordered = kiteFixture([champ, halb, xbow], [0, 0, 6], events.filter((e) => e.kind !== 'kite_start'));
    expect(reordered.clearedFrontNames).toEqual([champ.fighter.name, halb.fighter.name]);
  });

  it('keeps pure ranged armies free of a synthetic melee front', () => {
    const kite = kiteFixture([xbow], [6], []);
    expect(kite.hadMeleeFront).toBe(false);
    expect(kite.clearedFrontNames).toEqual([]);
    expect(kite.activatedAt).toBeNull();
  });
});

function rowMeta(rowIndex: number, name: string, ranged: boolean): Sim2dRowMeta {
  return { side: 'a', rowIndex, uid: rowIndex + 1, name, initial: 2, maxHpTotal: 200, unitCostTotal: 50, unitWeightedCost: 50, ranged, rng: ranged ? 5 : 0, minRange: 0, clearedAt: null, hasDismount: false };
}

function markersFor(aRowMetas: readonly Sim2dRowMeta[], events: readonly Sim2dEvent[], aRowCount = aRowMetas.length) {
  const bRowMetas = [rowMeta(0, '敌方近战', false)];
  const frameCount = 401;
  const totalRows = aRowCount + bRowMetas.length;
  const replay: Sim2dReplay = {
    bounds: { minX: -10, maxX: 10, minY: -10, maxY: 10 },
    frameCount,
    unitCount: 0,
    aRowCount,
    bRowCount: bRowMetas.length,
    units: [],
    times: new Float64Array(Array.from({ length: frameCount }, (_, i) => i * 0.05)),
    unitFrames: new Float32Array(0),
    rowAlive: new Uint16Array(frameCount * totalRows),
    rowHp: new Float64Array(frameCount * totalRows),
    projFrameOffsets: new Uint32Array(frameCount + 1),
    projectiles: new Float32Array(0),
    effectFrameOffsets: new Uint32Array(frameCount + 1),
    effects: new Float32Array(0),
    events,
  };
  const sideShell = { rows: [], total: {}, kite: { enabled: false, triggered: false, retreated: 0, capHit: false, capHitAt: null }, buildings: [], garrison: [] };
  const summary = {
    duration: 20,
    keyTimes: { firstFireAt: null, firstFireSide: null, meleeContactAt: null, disengagedAt: null },
    a: sideShell,
    b: sideShell,
  } as unknown as Sim2dSummary;
  return buildReplayMarkersAndBanners({
    kind: 'mixed',
    summary,
    replay,
    aRowMetas,
    bRowMetas,
    fieldInitialTotal: 0,
    allMelee: false,
    opening: null,
    firstBlindFrame: null,
  });
}

describe('sim2d row-order replay cleared markers', () => {
  it('marks the melee row by its original form row when ranged is written first', () => {
    const out = markersFor([rowMeta(0, '弩手', true), rowMeta(1, '长枪兵', false)], [
      { kind: 'row_depleted', side: 'a', rowIndex: 1, t: 10.3 },
      { kind: 'row_depleted', side: 'a', rowIndex: 1, t: 10.4 },
    ]);
    expect(out.markers.filter((m) => m.kind === 'row-cleared').map((m) => m.label)).toEqual(['A2 前排清空 10.3s']);
    expect(out.clearedBannersAll).toHaveLength(1);
    expect(out.nonLastRowClearedTimes[0]).toBeCloseTo(10.3, 9);
  });

  it('does not report a last-rank ranged row, a single row, or an invalid row as front-cleared', () => {
    const metas = [rowMeta(0, '弩手', true), rowMeta(1, '长枪兵', false)];
    const rangedOnly = markersFor(metas, [{ kind: 'row_depleted', side: 'a', rowIndex: 0, t: 10.3 }]);
    expect(rangedOnly.markers.some((m) => m.kind === 'row-cleared')).toBe(false);
    const single = markersFor([rowMeta(0, '弩手', true)], [{ kind: 'row_depleted', side: 'a', rowIndex: 0, t: 10.3 }]);
    expect(single.markers.some((m) => m.kind === 'row-cleared')).toBe(false);
    const invalid = markersFor(metas, [{ kind: 'row_depleted', side: 'a', rowIndex: 9, t: 10.3 }]);
    expect(invalid.markers.some((m) => m.kind === 'row-cleared')).toBe(false);
  });

  it('allows both melee rows in a melee-ranged-melee sandwich and suppresses the last ranged rank', () => {
    const out = markersFor([rowMeta(0, '近战一', false), rowMeta(1, '远程', true), rowMeta(2, '近战二', false)], [
      { kind: 'row_depleted', side: 'a', rowIndex: 0, t: 8.2 },
      { kind: 'row_depleted', side: 'a', rowIndex: 2, t: 9.7 },
      { kind: 'row_depleted', side: 'a', rowIndex: 1, t: 10.3 },
    ]);
    expect(out.markers.filter((m) => m.kind === 'row-cleared').map((m) => m.label)).toEqual(['A1 前排清空 8.2s', 'A3 前排清空 9.7s']);
    expect(out.nonLastRowClearedTimes[0]).toBeCloseTo(8.2, 9);
    expect(out.nonLastRowClearedTimes[1]).toBeCloseTo(9.7, 9);
  });
});
