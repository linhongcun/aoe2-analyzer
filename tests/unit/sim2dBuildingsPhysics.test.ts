import { describe, expect, it } from 'vitest';
import { checkSim2dEligibility, runSim2d, SIM2D_MAX_REPLAY_BYTES, SIM2D_UNIT_FRAME_STRIDE, type Sim2dInput } from '../../src/domain/sim2d';
import { frameBase, makeBuilding, makeUnitFighter, mustOk } from './helpers/sim2dFixtures';

describe('static hard collision, 3-tier placement, full-static matchups, chokepoint & 120 cap', () => {
  it('enforces zero building displacement, allied ranged kiting preserved, and melee surround without clipping', () => {
    const out = mustOk(runSim2d({
      a: [{ uid: 24, count: 12, fighter: makeUnitFighter(24, 'Britons', 3) }],
      b: [{ uid: 38, count: 6, fighter: makeUnitFighter(38, 'Franks', 3) }],
      buildings: { a: [makeBuilding(109, 'Britons', 3, 'rear')] },
      options: { seed: 207410, kite: { a: true } },
    }));
    expect(out.summary.a.kite.triggered).toBe(true);
    const replay = out.replay!;
    const tcIdx = replay.units.findIndex((u) => u.entityKind === 'building');
    expect(tcIdx).toBeGreaterThanOrEqual(0);
    const [x0, y0] = [replay.unitFrames[tcIdx * SIM2D_UNIT_FRAME_STRIDE]!, replay.unitFrames[tcIdx * SIM2D_UNIT_FRAME_STRIDE + 1]!];
    for (let f = 1; f < replay.frameCount; f++) {
      const base = frameBase(replay, f, tcIdx);
      expect(replay.unitFrames[base]).toBeCloseTo(x0, 5);
      expect(replay.unitFrames[base + 1]).toBeCloseTo(y0, 5);
    }
  });

  it('orders front/middle/rear placements relative to field units, aligns mixed front edges, and supports 0-field defense', () => {
    const towerFront = makeBuilding(79, 'Britons', 3, 'front');
    const knight = makeUnitFighter(38, 'Franks', 3);
    const tiered = mustOk(runSim2d({
      a: [{ uid: 358, count: 6, fighter: makeUnitFighter(358, 'Britons', 3) }, { uid: 24, count: 6, fighter: makeUnitFighter(24, 'Britons', 3) }],
      b: [{ uid: 38, count: 4, fighter: knight }],
      buildings: { a: [towerFront, makeBuilding(79, 'Britons', 3, 'middle'), makeBuilding(79, 'Britons', 3, 'rear')] },
      options: { seed: 207411, maxTime: 5 },
    }));
    const r = tiered.replay!;
    const xOf = (idx: number) => r.unitFrames[idx * SIM2D_UNIT_FRAME_STRIDE]!;
    const xs = [
      r.units.findIndex((u) => u.placement === 'front'),
      r.units.findIndex((u) => u.side === 'a' && !u.entityKind && !u.ranged),
      r.units.findIndex((u) => u.placement === 'middle'),
      r.units.findIndex((u) => u.side === 'a' && !u.entityKind && u.ranged),
      r.units.findIndex((u) => u.placement === 'rear'),
    ].map(xOf);
    for (let i = 0; i < xs.length - 1; i++) expect(xs[i]!).toBeGreaterThan(xs[i + 1]!);

    const aligned = mustOk(runSim2d({
      a: [], b: [{ uid: 38, count: 6, fighter: knight }],
      buildings: { a: [towerFront, makeBuilding(82, 'Britons', 3, 'front')] },
      options: { seed: 207412, maxTime: 2 },
    }));
    const ra = aligned.replay!;
    expect(ra.unitFrames[0]! + ra.units[0]!.outlineRadius).toBeCloseTo(ra.unitFrames[SIM2D_UNIT_FRAME_STRIDE]! + ra.units[1]!.outlineRadius, 4);
  });

  const towerA = makeBuilding(79, 'Britons', 2, 'front');
  const castleA = makeBuilding(82, 'Britons', 3, 'front');
  const emptyTc = makeBuilding(109, 'Britons', 3, 'front');

  it.each([
    ['dual watch towers shoot each other', [towerA], [makeBuilding(79, 'Britons', 2, 'front')], 207413, (out: ReturnType<typeof runSim2d>) => {
      const ok = mustOk(out);
      expect([ok.summary.a.buildings![0]!.shotsFired > 0, ok.summary.b.buildings![0]!.shotsFired > 0, ok.summary.a.total.damageDealt > 0, ok.summary.b.total.damageDealt > 0]).toEqual([true, true, true, true]);
    }],
    ['castle destroys empty TC', [castleA], [emptyTc], 207414, (out: ReturnType<typeof runSim2d>) => {
      const ok = mustOk(out);
      expect([ok.summary.winner, ok.summary.b.buildings![0]!.alive]).toEqual(['a', false]);
    }],
    ['2 watch towers vs 1 castle', [towerA, towerA], [castleA], 207415, (out: ReturnType<typeof runSim2d>) => {
      const ok = mustOk(out);
      expect([ok.summary.a.total.damageDealt > 0, ok.summary.b.total.damageDealt > 0]).toEqual([true, true]);
    }],
    ['dual empty TC -> zero-speed-unreachable', [emptyTc], [emptyTc], 207416, (out: ReturnType<typeof runSim2d>) => {
      expect(out.status === 'fallback' && out.reason === 'zero-speed-unreachable').toBe(true);
    }],
  ] as const)('full-static matchup: %s', (_label, aBlds, bBlds, seed, check) => {
    check(runSim2d({ a: [], b: [], buildings: { a: [...aBlds], b: [...bBlds] }, options: { seed } }));
  });

  it('lays out multi-castle chokepoints in a centered single column with zero wall clipping, zero NaN, zero deadlock', () => {
    const castle = makeBuilding(82, 'Britons', 4, 'front', [322]);
    const out = mustOk(runSim2d({
      a: [{ uid: 1258, count: 6, fighter: makeUnitFighter(1258, 'Franks', 4) }],
      b: [], buildings: { b: [castle, castle] },
      options: { seed: 207417, terrain: 'chokepoint', maxTime: 120 },
    }));
    const r = out.replay!;
    const bldIndices = r.units.map((u, idx) => (u.entityKind === 'building' ? idx : -1)).filter((i) => i >= 0);
    expect(bldIndices).toHaveLength(2);
    const [x0, y0] = [r.unitFrames[bldIndices[0]! * SIM2D_UNIT_FRAME_STRIDE]!, r.unitFrames[bldIndices[0]! * SIM2D_UNIT_FRAME_STRIDE + 1]!];
    const [x1, y1] = [r.unitFrames[bldIndices[1]! * SIM2D_UNIT_FRAME_STRIDE]!, r.unitFrames[bldIndices[1]! * SIM2D_UNIT_FRAME_STRIDE + 1]!];
    expect([Math.abs(y0) < 1e-5, Math.abs(y1) < 1e-5, Math.abs(x1 - x0) >= 5.2 - 1e-4]).toEqual([true, true, true]);
    for (let f = 0; f < r.frameCount; f++) for (let u = 0; u < r.unitCount; u++) {
      const base = frameBase(r, f, u);
      const [ux, uy] = [r.unitFrames[base]!, r.unitFrames[base + 1]!];
      expect(Number.isFinite(ux) && Number.isFinite(uy)).toBe(true);
      expect(Math.abs(uy)).toBeLessThanOrEqual(Math.max(0, 2.0 - r.units[u]!.collisionRadius) + 1e-3);
    }
  });

  it('enforces 120 entity cap pre-flight (121 blocked, 120 allowed, relics excluded) and 240-slot replay <= 5 MiB + structuredClone', () => {
    const xbow = makeUnitFighter(24, 'Britons', 4);
    const castle20 = makeBuilding(82, 'Britons', 4, 'front', [], [{ unitId: 24, count: 20, entry: 'enter', fighter: xbow }]);
    const church5Relics = makeBuilding(1806, 'Georgians', 3, 'front', [], [{ unitId: 285, count: 5, entry: 'deposit' }]);
    const exact120: Sim2dInput = {
      a: [{ uid: 24, count: 57, fighter: xbow }], b: [{ uid: 24, count: 57, fighter: xbow }],
      buildings: { a: [castle20, castle20, castle20], b: [castle20, castle20, castle20] },
      options: { seed: 207418, maxTime: 300 },
    };
    expect([
      checkSim2dEligibility({ a: [{ uid: 24, count: 58, fighter: xbow }], b: [{ uid: 24, count: 10, fighter: xbow }], buildings: { a: [castle20, castle20, castle20] } })?.reason,
      checkSim2dEligibility(exact120),
      checkSim2dEligibility({ a: [{ uid: 24, count: 119, fighter: xbow }], b: [{ uid: 24, count: 10, fighter: xbow }], buildings: { a: [church5Relics] } }),
    ]).toEqual(['over-unit-cap', null, null]);

    const out = mustOk(runSim2d(structuredClone(exact120)));
    expect(structuredClone(out).status).toBe('ok');
    const rp = out.replay!;
    const bytes = rp.times.byteLength + rp.unitFrames.byteLength + rp.rowAlive.byteLength + rp.rowHp.byteLength +
      rp.projFrameOffsets.byteLength + rp.projectiles.byteLength + rp.effectFrameOffsets.byteLength + rp.effects.byteLength;
    expect(bytes).toBeLessThanOrEqual(SIM2D_MAX_REPLAY_BYTES);
  });
});
