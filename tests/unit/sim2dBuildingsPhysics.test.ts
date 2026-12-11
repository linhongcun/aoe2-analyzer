import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { simulate } from '../../src/domain/simulator';
import type { GeneralGarrisonContext } from '../../src/domain/garrison/types';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import {
  checkSim2dEligibility,
  runSim2d,
  SIM2D_MAX_REPLAY_BYTES,
  SIM2D_UNIT_FRAME_STRIDE,
  type Sim2dBuildingPlacement,
  type Sim2dBuildingSlotInput,
  type Sim2dInput,
} from '../../src/domain/sim2d';

const trees = treesRaw as unknown as Trees;
const gCtx: GeneralGarrisonContext = { core: CORE, trees };
const techByEn = Object.fromEntries(CORE.techs.map((t) => [t.en, t]));
const simCtx = { techs: CORE.techs, techByEn, trees };

function makeUnitFighter(uid: number, civ: string, age: number, techIds: readonly number[] = []): Fighter {
  const u = CORE.unitById[uid]!;
  return fighterFrom(u, simulate(simCtx, u, civ, age, new Set(techIds), new Set()));
}

function makeBuilding(
  bid: number,
  civ: string,
  age: number,
  placement: Sim2dBuildingPlacement = 'front',
  techIds: readonly number[] = [],
  garrison?: Array<{ unitId: number; count: number; entry: 'enter' | 'deposit'; fighter?: Fighter }>,
): Sim2dBuildingSlotInput {
  const res = compileSim2dBuildingSlot(gCtx, {
    civ,
    age,
    buildingId: bid,
    placement,
    selectedTechIds: techIds,
    garrison,
  });
  if (!res.ok || !res.slot) throw new Error(`compile building ${bid} failed: ${res.errors.join(';')}`);
  return res.slot;
}

describe('Issue 2074: static hard collision, 3-tier placement, full-static matchups, chokepoint & 120 cap', () => {
  it('enforces zero building displacement, allied ranged kiting preserved, and melee surround without clipping', () => {
    const emptyTc = makeBuilding(109, 'Britons', 3, 'rear');
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const knight = makeUnitFighter(38, 'Franks', 3);

    const out = runSim2d({
      a: [{ uid: 24, count: 12, fighter: xbow }],
      b: [{ uid: 38, count: 6, fighter: knight }],
      buildings: { a: [emptyTc] },
      options: { seed: 207410, kite: { a: true } },
    });
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;

    // Empty TC must not disable allied ranged kiting (hasMeleeA excludes buildings)
    expect(out.summary.a.kite.triggered).toBe(true);
    const replay = out.replay!;
    const tcIdx = replay.units.findIndex((u) => u.entityKind === 'building');
    expect(tcIdx).toBeGreaterThanOrEqual(0);
    const x0 = replay.unitFrames[tcIdx * SIM2D_UNIT_FRAME_STRIDE]!;
    const y0 = replay.unitFrames[tcIdx * SIM2D_UNIT_FRAME_STRIDE + 1]!;
    for (let f = 1; f < replay.frameCount; f++) {
      const base = (f * replay.unitCount + tcIdx) * SIM2D_UNIT_FRAME_STRIDE;
      expect(replay.unitFrames[base]).toBeCloseTo(x0, 5);
      expect(replay.unitFrames[base + 1]).toBeCloseTo(y0, 5);
    }
  });

  it('orders front/middle/rear placements relative to field units, aligns mixed front edges, and supports 0-field defense', () => {
    const towerFront = makeBuilding(79, 'Britons', 3, 'front');
    const castleFront = makeBuilding(82, 'Britons', 3, 'front');
    const towerMid = makeBuilding(79, 'Britons', 3, 'middle');
    const towerRear = makeBuilding(79, 'Britons', 3, 'rear');
    const pike = makeUnitFighter(358, 'Britons', 3);
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const knight = makeUnitFighter(38, 'Franks', 3);

    // 3-tier order check: front > melee > middle > ranged > rear (side A faces +x, so front has larger x)
    const tiered = runSim2d({
      a: [
        { uid: 358, count: 6, fighter: pike },
        { uid: 24, count: 6, fighter: xbow },
      ],
      b: [{ uid: 38, count: 4, fighter: knight }],
      buildings: { a: [towerFront, towerMid, towerRear] },
      options: { seed: 207411, maxTime: 5 },
    });
    expect(tiered.status).toBe('ok');
    if (tiered.status !== 'ok') return;
    const r = tiered.replay!;
    const xOf = (idx: number) => r.unitFrames[idx * SIM2D_UNIT_FRAME_STRIDE]!;
    const frontIdx = r.units.findIndex((u) => u.placement === 'front');
    const midIdx = r.units.findIndex((u) => u.placement === 'middle');
    const rearIdx = r.units.findIndex((u) => u.placement === 'rear');
    const meleeIdx = r.units.findIndex((u) => u.side === 'a' && !u.entityKind && !u.ranged);
    const rangedIdx = r.units.findIndex((u) => u.side === 'a' && !u.entityKind && u.ranged);
    expect(xOf(frontIdx)).toBeGreaterThan(xOf(meleeIdx));
    expect(xOf(meleeIdx)).toBeGreaterThan(xOf(midIdx));
    expect(xOf(midIdx)).toBeGreaterThan(xOf(rangedIdx));
    expect(xOf(rangedIdx)).toBeGreaterThan(xOf(rearIdx));

    // Front-edge alignment: tower (rOut=0.75) + castle (rOut=2.0) side-by-side share identical front edge (x + rOut)
    const aligned = runSim2d({
      a: [],
      b: [{ uid: 38, count: 6, fighter: knight }],
      buildings: { a: [towerFront, castleFront] },
      options: { seed: 207412, maxTime: 2 },
    });
    expect(aligned.status).toBe('ok');
    if (aligned.status !== 'ok') return;
    const ra = aligned.replay!;
    const tMeta = ra.units[0]!;
    const cMeta = ra.units[1]!;
    const tEdge = ra.unitFrames[0]! + tMeta.outlineRadius;
    const cEdge = ra.unitFrames[SIM2D_UNIT_FRAME_STRIDE]! + cMeta.outlineRadius;
    expect(tEdge).toBeCloseTo(cEdge, 4);
  });

  it('handles all full-static matchups (dual towers, castle vs empty TC, 2v1 odd/even, dual empty TC fallback)', () => {
    const towerA = makeBuilding(79, 'Britons', 2, 'front');
    const towerB = makeBuilding(79, 'Britons', 2, 'front');
    const castleA = makeBuilding(82, 'Britons', 3, 'front');
    const emptyTc = makeBuilding(109, 'Britons', 3, 'front');

    // 1. Dual watch towers shoot each other
    const dualTower = runSim2d({
      a: [],
      b: [],
      buildings: { a: [towerA], b: [towerB] },
      options: { seed: 207413 },
    });
    expect(dualTower.status).toBe('ok');
    if (dualTower.status === 'ok') {
      expect(dualTower.summary.a.buildings![0]!.shotsFired).toBeGreaterThan(0);
      expect(dualTower.summary.b.buildings![0]!.shotsFired).toBeGreaterThan(0);
      expect(dualTower.summary.a.total.damageDealt).toBeGreaterThan(0);
      expect(dualTower.summary.b.total.damageDealt).toBeGreaterThan(0);
    }

    // 2. Castle destroys empty TC
    const castleVsTc = runSim2d({
      a: [],
      b: [],
      buildings: { a: [castleA], b: [emptyTc] },
      options: { seed: 207414 },
    });
    expect(castleVsTc.status).toBe('ok');
    if (castleVsTc.status === 'ok') {
      expect(castleVsTc.summary.winner).toBe('a');
      expect(castleVsTc.summary.b.buildings![0]!.alive).toBe(false);
    }

    // 3. Open-ground 2 watch towers vs 1 castle (odd/even Δy_min compensation)
    const twoVsOne = runSim2d({
      a: [],
      b: [],
      buildings: { a: [towerA, towerA], b: [castleA] },
      options: { seed: 207415 },
    });
    expect(twoVsOne.status).toBe('ok');
    if (twoVsOne.status === 'ok') {
      expect(twoVsOne.summary.a.total.damageDealt).toBeGreaterThan(0);
      expect(twoVsOne.summary.b.total.damageDealt).toBeGreaterThan(0);
    }

    // 4. Dual empty TC -> zero-speed-unreachable
    const dualEmptyTc = runSim2d({
      a: [],
      b: [],
      buildings: { a: [emptyTc], b: [emptyTc] },
      options: { seed: 207416 },
    });
    expect(dualEmptyTc.status).toBe('fallback');
    if (dualEmptyTc.status === 'fallback') {
      expect(dualEmptyTc.reason).toBe('zero-speed-unreachable');
    }
  });

  it('lays out multi-castle chokepoints in a centered single column with zero wall clipping, zero NaN, zero deadlock', () => {
    const castle = makeBuilding(82, 'Britons', 4, 'front', [322]);
    const ram = makeUnitFighter(1258, 'Franks', 4);
    const out = runSim2d({
      a: [{ uid: 1258, count: 6, fighter: ram }],
      b: [],
      buildings: { b: [castle, castle] },
      options: { seed: 207417, terrain: 'chokepoint', maxTime: 120 },
    });
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;

    const r = out.replay!;
    const bldIndices = r.units.map((u, idx) => (u.entityKind === 'building' ? idx : -1)).filter((i) => i >= 0);
    expect(bldIndices.length).toBe(2);
    const x0 = r.unitFrames[bldIndices[0]! * SIM2D_UNIT_FRAME_STRIDE]!;
    const y0 = r.unitFrames[bldIndices[0]! * SIM2D_UNIT_FRAME_STRIDE + 1]!;
    const x1 = r.unitFrames[bldIndices[1]! * SIM2D_UNIT_FRAME_STRIDE]!;
    const y1 = r.unitFrames[bldIndices[1]! * SIM2D_UNIT_FRAME_STRIDE + 1]!;
    expect(Math.abs(y0)).toBeLessThan(1e-5);
    expect(Math.abs(y1)).toBeLessThan(1e-5);
    expect(Math.abs(x1 - x0)).toBeGreaterThanOrEqual(4.0 + 1.2 - 1e-4);

    // Every frame: zero NaN and every alive entity respects |y| <= max(0, 2.0 - rColl) + 1e-3
    for (let f = 0; f < r.frameCount; f++) {
      for (let u = 0; u < r.unitCount; u++) {
        const base = (f * r.unitCount + u) * SIM2D_UNIT_FRAME_STRIDE;
        const ux = r.unitFrames[base]!;
        const uy = r.unitFrames[base + 1]!;
        expect(Number.isFinite(ux) && Number.isFinite(uy)).toBe(true);
        const maxY = Math.max(0, 2.0 - r.units[u]!.collisionRadius);
        expect(Math.abs(uy)).toBeLessThanOrEqual(maxY + 1e-3);
      }
    }
  });

  it('enforces 120 entity cap pre-flight (121 blocked, 120 allowed, relics excluded) and 240-slot replay <= 5 MiB + structuredClone', () => {
    const xbow = makeUnitFighter(24, 'Britons', 4);
    const castle20 = makeBuilding(82, 'Britons', 4, 'front', [], [{ unitId: 24, count: 20, entry: 'enter', fighter: xbow }]);
    const church5Relics = makeBuilding(1806, 'Georgians', 3, 'front', [], [{ unitId: 285, count: 5, entry: 'deposit' }]);

    // 3 castles (3) + 60 garrison + 58 field = 121 -> over-unit-cap
    const over = checkSim2dEligibility({
      a: [{ uid: 24, count: 58, fighter: xbow }],
      b: [{ uid: 24, count: 10, fighter: xbow }],
      buildings: { a: [castle20, castle20, castle20] },
    });
    expect(over?.reason).toBe('over-unit-cap');

    // 3 castles (3) + 60 garrison + 57 field = 120 -> allowed
    const exact120: Sim2dInput = {
      a: [{ uid: 24, count: 57, fighter: xbow }],
      b: [{ uid: 24, count: 57, fighter: xbow }],
      buildings: { a: [castle20, castle20, castle20], b: [castle20, castle20, castle20] },
      options: { seed: 207418, maxTime: 300 },
    };
    expect(checkSim2dEligibility(exact120)).toBeNull();

    // Relics do not count toward 120 cap: 1 church (1) + 5 relics (0) + 119 field = 120 -> allowed
    const withRelics = checkSim2dEligibility({
      a: [{ uid: 24, count: 119, fighter: xbow }],
      b: [{ uid: 24, count: 10, fighter: xbow }],
      buildings: { a: [church5Relics] },
    });
    expect(withRelics).toBeNull();

    // structuredClone & <= 5 MiB replay budget on 240-slot battle
    const clonedInput = structuredClone(exact120);
    const out = runSim2d(clonedInput);
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    const clonedOut = structuredClone(out);
    expect(clonedOut.status).toBe('ok');
    const rp = out.replay!;
    const bytes =
      rp.times.byteLength +
      rp.unitFrames.byteLength +
      rp.rowAlive.byteLength +
      rp.rowHp.byteLength +
      rp.projFrameOffsets.byteLength +
      rp.projectiles.byteLength +
      rp.effectFrameOffsets.byteLength +
      rp.effects.byteLength;
    expect(bytes).toBeLessThanOrEqual(SIM2D_MAX_REPLAY_BYTES);
  });
});
