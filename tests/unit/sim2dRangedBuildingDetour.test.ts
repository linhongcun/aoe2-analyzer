import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { simulate } from '../../src/domain/simulator';
import type { GeneralGarrisonContext } from '../../src/domain/garrison/types';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import {
  runSim2d,
  SIM2D_UNIT_FRAME_STRIDE,
  SIM2D_UNIT_STATE,
  type Sim2dBuildingPlacement,
  type Sim2dBuildingSlotInput,
  type Sim2dHook,
  type Sim2dInput,
  type Sim2dOutcome,
  type Sim2dReplay,
} from '../../src/domain/sim2d';
import { computeCombatRadius } from '../../src/domain/sim2d/eligibility';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { computeRangedBuildingDetour, RANGED_DETOUR_CONSTANTS } from '../../src/domain/sim2d/rangedBuildingDetour';
import type { Sim2dRuntimeUnit, Sim2dSide } from '../../src/domain/sim2d/types';

const trees = treesRaw as unknown as Trees;
const gCtx: GeneralGarrisonContext = { core: CORE, trees };
const techByEn = Object.fromEntries(CORE.techs.map((t) => [t.en, t]));
const simCtx = { techs: CORE.techs, techByEn, trees };
function makeUnitFighter(uid: number, civ: string, age = 4, techIds: readonly number[] = []): Fighter {
  const u = CORE.unitById[uid]!;
  return fighterFrom(u, simulate(simCtx, u, civ, age, new Set(techIds), new Set()));
}
function makeBuilding(
  bid: number,
  civ: string,
  age = 4,
  placement: Sim2dBuildingPlacement = 'front',
  techIds: readonly number[] = [],
  garrison?: Array<{ unitId: number; count: number; entry: 'enter' | 'created' | 'deposit'; fighter?: Fighter }>,
): Sim2dBuildingSlotInput {
  const res = compileSim2dBuildingSlot(gCtx, { civ, age, buildingId: bid, placement, selectedTechIds: techIds, garrison });
  if (!res.ok || !res.slot) throw new Error(`compile building ${bid} failed: ${res.errors.join(';')}`);
  return res.slot;
}
const frontTc = makeBuilding(109, 'Britons', 4, 'front');
function mustOk(out: Sim2dOutcome): Extract<Sim2dOutcome, { status: 'ok' }> {
  if (out.status !== 'ok') throw new Error(`sim2d fallback: ${out.reason} ${out.message}`);
  return out;
}
function frameBase(rp: Sim2dReplay, frame: number, unitIdx: number): number {
  return (frame * rp.unitCount + unitIdx) * SIM2D_UNIT_FRAME_STRIDE;
}
function xy(rp: Sim2dReplay, frame: number, unitIdx: number): readonly [number, number, number] {
  const base = frameBase(rp, frame, unitIdx);
  return [rp.unitFrames[base]!, rp.unitFrames[base + 1]!, rp.unitFrames[base + 4]!];
}
function metaCombatRadius(meta: Sim2dReplay['units'][number]): number {
  return meta.entityKind === 'building' ? meta.outlineRadius : computeCombatRadius(meta.collisionRadius, meta.outlineRadius);
}
interface TraversalMetrics {
  readonly minY: number;
  readonly maxY: number;
  readonly maxAbsY: number;
  readonly maxStep: number;
  readonly minBuildingClearance: number;
  readonly lateralSignFlips: number;
}
function scanUnit(rp: Sim2dReplay, unitIdx: number): TraversalMetrics {
  const meta = rp.units[unitIdx]!;
  const buildingIdxs = rp.units.map((u, idx) => (u.entityKind === 'building' ? idx : -1)).filter((idx) => idx >= 0);
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxStep = 0;
  let minBuildingClearance = Number.POSITIVE_INFINITY;
  let lateralSignFlips = 0;
  let lastLatSign = 0;
  let prevX = 0;
  let prevY = 0;
  let prevState: number = SIM2D_UNIT_STATE.Unborn;
  for (let f = 0; f < rp.frameCount; f++) {
    const [x, y, state] = xy(rp, f, unitIdx);
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    if (f > 0 && prevState !== SIM2D_UNIT_STATE.Unborn) maxStep = Math.max(maxStep, Math.hypot(x - prevX, y - prevY));
    if (f > 0 && prevState !== SIM2D_UNIT_STATE.Unborn) {
      const dySign = Math.abs(y - prevY) > 1e-5 ? Math.sign(y - prevY) : 0;
      if (dySign !== 0 && lastLatSign !== 0 && dySign !== lastLatSign) lateralSignFlips++;
      if (dySign !== 0) lastLatSign = dySign;
    }
    for (const bIdx of buildingIdxs) {
      const bb = frameBase(rp, f, bIdx);
      if (rp.unitFrames[bb + 3]! <= 0) continue;
      const bx = rp.unitFrames[bb]!;
      const by = rp.unitFrames[bb + 1]!;
      const hardDist = metaCombatRadius(meta) + metaCombatRadius(rp.units[bIdx]!);
      minBuildingClearance = Math.min(minBuildingClearance, Math.hypot(x - bx, y - by) - hardDist);
    }
    prevX = x;
    prevY = y;
    prevState = state;
  }
  return { minY, maxY, maxAbsY: Math.max(Math.abs(minY), Math.abs(maxY)), maxStep, minBuildingClearance, lateralSignFlips };
}
function fieldIndices(rp: Sim2dReplay, side: Sim2dSide): number[] {
  return rp.units.map((u, idx) => (u.side === side && u.entityKind !== 'building' ? idx : -1)).filter((idx) => idx >= 0);
}
function expectCleanTraversal(rp: Sim2dReplay, indices: readonly number[], chokepoint = false): TraversalMetrics[] {
  const scans = indices.map((idx) => scanUnit(rp, idx));
  for (const [k, scan] of scans.entries()) {
    expect(scan.minBuildingClearance, `building penetration unit ${indices[k]}`).toBeGreaterThanOrEqual(-1e-2);
    expect(scan.maxStep, `teleport unit ${indices[k]}`).toBeLessThanOrEqual(0.75);
    if (chokepoint) {
      const maxY = Math.max(0, 2.0 - rp.units[indices[k]!]!.collisionRadius);
      expect(scan.maxAbsY, `choke wall unit ${indices[k]}`).toBeLessThanOrEqual(maxY + 1e-3);
    }
  }
  return scans;
}

function scenarioInput(pos: Sim2dBuildingPlacement, count: number, uid = 36, civ = 'Turks'): Sim2dInput {
  const fighter = makeUnitFighter(uid, civ, 4);
  const castle = makeBuilding(82, 'Turks', 4, pos);
  return { a: [{ uid, count, fighter }], b: [], buildings: { a: [castle], b: [frontTc] }, options: { seed: 188329 } };
}

function mirrorInput(input: Sim2dInput): Sim2dInput {
  return { ...input, a: input.b, b: input.a, ...(input.buildings ? { buildings: { a: input.buildings.b ?? [], b: input.buildings.a ?? [] } } : {}) };
}

function expectMirrorRun(ab: Sim2dInput): void {
  const r1 = mustOk(runSim2d(ab));
  const r2 = mustOk(runSim2d(mirrorInput(ab)));
  const p = r1.replay!;
  const q = r2.replay!;
  expect(q.frameCount).toBe(p.frameCount);
  expect(q.unitCount).toBe(p.unitCount);
  expect(r2.summary.duration).toBe(r1.summary.duration);
  const flipWinner = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
  expect(r2.summary.winner).toBe(flipWinner);
  const used = new Set<number>();
  for (let i = 0; i < p.unitCount; i++) {
    const ma = p.units[i]!;
    const kindA = ma.entityKind ?? 'field';
    const [x0a, y0a] = xy(p, 0, i);
    let match = -1;
    for (let j = 0; j < q.unitCount; j++) {
      if (used.has(j)) continue;
      const mb = q.units[j]!;
      if (mb.side !== (ma.side === 'a' ? 'b' : 'a') || mb.uid !== ma.uid || (mb.entityKind ?? 'field') !== kindA) continue;
      const [x0b, y0b] = xy(q, 0, j);
      if (Object.is(x0b, -x0a) && Object.is(y0b, y0a)) {
        match = j;
        break;
      }
    }
    expect(match, `mirror entity ${i}/${ma.uid}`).toBeGreaterThanOrEqual(0);
    used.add(match);
    for (let f = 0; f < p.frameCount; f++) {
      const [xa, ya] = xy(p, f, i);
      const [xb, yb] = xy(q, f, match);
      expect(Object.is(xb, -xa) || xb === -xa, `mirror x u${i} f${f}`).toBe(true);
      expect(Object.is(yb, ya) || yb === ya, `mirror y u${i} f${f}`).toBe(true);
    }
  }
}

function synthFighter(ranged: boolean, speed: number): Fighter {
  return {
    name: ranged ? 'SynthRanged' : 'SynthBuilding',
    hp: 100,
    rof: 2,
    acc: 1,
    rng: ranged ? 8 : 0,
    ranged,
    attack: ranged ? { 穿刺: 5 } : { 近战: 1 },
    armor: { 近战: 0, 穿刺: 0 },
    cost: {},
    contact: { speed, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
  };
}

function runtimeEntity(
  id: number,
  side: Sim2dSide,
  x: number,
  y: number,
  kind: 'field' | 'building',
  radius: number,
  rowIndex = -1,
  buildingIndex?: number,
): Sim2dRuntimeUnit {
  return createRuntimeUnit({
    id,
    side,
    rowIndex,
    slotInRow: 0,
    uid: id + 100,
    fighter: synthFighter(kind === 'field', kind === 'field' ? 1 : 0),
    x,
    y,
    facing: side === 'a' ? 0 : Math.PI,
    battleSeed: 1,
    isDynamicSpawn: false,
    entityKind: kind,
    ...(buildingIndex !== undefined ? { buildingIndex } : {}),
    collisionRadius: radius,
    outlineRadius: radius,
    combatRadiusOverride: radius,
  });
}

function castleCivFor(bid: number): string {
  return bid === 1665 ? 'Sicilians' : bid === 1251 ? 'Bulgarians' : bid === 1806 ? 'Georgians' : bid === 236 ? 'Turks' : 'Britons';
}

describe('Issue 2150 ranged building detour: pure geometry contracts', () => {
  it('freezes constants, exact raw-direction fast paths, input-order independence and 0-ULP mirror vectors', () => {
    expect(RANGED_DETOUR_CONSTANTS).toEqual({ BLOCK_PAD: 0.02, CLUSTER_PAD: 0.02, DETOUR_PAD: 0.03, TIE_EPS: 1e-6, MAX_DETOUR_ANGLE: Math.PI * 0.72 });
    const mkSet = () => ({
      ua: runtimeEntity(0, 'a', -5, 0, 'field', 0.5),
      ta: runtimeEntity(1, 'b', 5, 0, 'building', 2, -1, 0),
      ba: runtimeEntity(2, 'a', -1, 0, 'building', 2, -1, 0),
      ub: runtimeEntity(0, 'b', 5, 0, 'field', 0.5),
      tb: runtimeEntity(1, 'a', -5, 0, 'building', 2, -1, 0),
      bb: runtimeEntity(2, 'b', 1, 0, 'building', 2, -1, 0),
    });
    const s = mkSet();
    const outA = computeRangedBuildingDetour(s.ua, s.ta, 1, 0, 8, 2, [s.ba]);
    const outB = computeRangedBuildingDetour(s.ub, s.tb, -1, 0, 8, 2, [s.bb]);
    expect(outA).not.toEqual([1, 0]);
    expect(outB[0]).toBe(-outA[0]);
    expect(outB[1]).toBe(outA[1]);
    const legalTarget = runtimeEntity(3, 'b', 5, 0, 'building', 0.5, -1, 1);
    const beyondStop = runtimeEntity(4, 'a', 3.2, 0, 'building', 2, -1, 0);
    const legal = computeRangedBuildingDetour(s.ua, legalTarget, 1, 0, 10, 6.3, [beyondStop]);
    expect(legal[0]).toBe(1);
    expect(legal[1]).toBe(0);
    const behind = runtimeEntity(5, 'a', -7, 0, 'building', 2, -1, 0);
    const rear = computeRangedBuildingDetour(s.ua, legalTarget, 1, 0, 10, 2, [behind]);
    expect(rear[0]).toBe(1);
    expect(rear[1]).toBe(0);
    const uVertical = runtimeEntity(6, 'a', 0, 0, 'field', 0.5);
    const targetVertical = runtimeEntity(7, 'b', 0, 20, 'building', 0.5, -1, 2);
    const left = runtimeEntity(8, 'a', -2.515, 3, 'building', 2, 0, 1);
    const right = runtimeEntity(9, 'a', 2.515, 3, 'building', 2, 2, 2);
    const order1 = computeRangedBuildingDetour(uVertical, targetVertical, 0, 1, 20, 0, [left, right]);
    const order2 = computeRangedBuildingDetour(uVertical, targetVertical, 0, 1, 20, 0, [right, left]);
    expect(order2).toEqual(order1);
    expect(order1).not.toEqual([0, 1]);
  });
});

describe('Issue 2150 AC-1: single ranged units, full defensive-building matrix, mixed rows and garrison ejection', () => {
  it('makes the original front-castle single Bombard Cannon fire and win without clipping, teleport or NaN', () => {
    const out = mustOk(runSim2d(scenarioInput('front', 1)));
    expect(out.summary.status).toBe('win');
    expect(out.summary.winner).toBe('a');
    expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    expect(out.summary.a.rows[0]!.damageDealt).toBeGreaterThan(0);
    expect(out.summary.keyTimes.firstFireAt).not.toBeNull();
    const rp = out.replay!;
    const scans = expectCleanTraversal(rp, fieldIndices(rp, 'a'));
    expect(scans[0]!.maxAbsY).toBeGreaterThan(1.5);
  });

  it('covers all 9 land defensive buildings with both Arbalester and Bombard Cannon', () => {
    const arb = makeUnitFighter(492, 'Britons', 4);
    const cannon = makeUnitFighter(36, 'Turks', 4);
    for (const bid of [79, 234, 235, 82, 109, 236, 1665, 1251, 1806] as const) {
      const civ = castleCivFor(bid);
      const building = makeBuilding(bid, civ, 4, 'front');
      for (const [uid, fighter] of [
        [492, arb],
        [36, cannon],
      ] as const) {
        const input: Sim2dInput = {
          a: [{ uid, count: 1, fighter }],
          b: [],
          buildings: { a: [building], b: [frontTc] },
          options: { seed: 188329, maxTime: 25 },
        };
        const out = mustOk(runSim2d(input));
        expect(out.summary.a.rows[0]!.shotsFired, `${bid}/${uid}`).toBeGreaterThan(0);
        expect(out.summary.a.rows[0]!.damageDealt, `${bid}/${uid}`).toBeGreaterThan(0);
        expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
      }
    }
  });

  it('keeps mixed melee+ranged rows participating around a middle castle', () => {
    const pike = makeUnitFighter(358, 'Byzantines', 4);
    const arb = makeUnitFighter(492, 'Britons', 4);
    const castle = makeBuilding(82, 'Britons', 4, 'middle');
    const out = mustOk(
      runSim2d({
        a: [
          { uid: 358, count: 1, fighter: pike },
          { uid: 492, count: 1, fighter: arb },
        ],
        b: [],
        buildings: { a: [castle], b: [frontTc] },
        options: { seed: 188329, maxTime: 35 },
      }),
    );
    expect(out.summary.a.rows[0]!.damageDealt).toBeGreaterThan(0);
    expect(out.summary.a.rows[1]!.shotsFired).toBeGreaterThan(0);
    expect(out.summary.a.rows[1]!.damageDealt).toBeGreaterThan(0);
    expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
  });

  it('ejected ranged garrison detours around the surviving front castle before firing', () => {
    const arb = makeUnitFighter(492, 'Britons', 4);
    const castle = makeBuilding(82, 'Britons', 4, 'front');
    const tower = makeBuilding(79, 'Britons', 4, 'middle', [], [{ unitId: 492, count: 3, entry: 'enter', fighter: arb }]);
    const tcBase = makeBuilding(109, 'Britons', 4, 'front');
    const hpTc = { ...tcBase, fighter: { ...tcBase.fighter, hp: 20000 } };
    const garrisonShots: Array<readonly [number, number, number]> = [];
    let collapseQueued = false;
    const hook: Sim2dHook = {
      id: 'ranged-detour-collapse-probe',
      onBeforeTick(ctx) {
        if (collapseQueued || ctx.time < 0) return;
        collapseQueued = true;
        const victim = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building' && u.uid === 79)!;
        const attacker = ctx.units.find((u) => u.side === 'b')!;
        ctx.queueDotDamage?.({
          attackerId: attacker.id,
          attackerSide: 'b',
          attackerRowIndex: attacker.rowIndex,
          victimId: victim.id,
          damage: victim.hp,
          kind: 'poison',
        });
      },
      onProjectileSpawn(ctx, attacker) {
        if (attacker.entityKind === 'garrison') garrisonShots.push([ctx.time, attacker.x, attacker.y]);
      },
    };
    const out = mustOk(runSim2d({ a: [], b: [], buildings: { a: [castle, tower], b: [hpTc] }, options: { seed: 188329, maxTime: 40 } }, { hooks: [hook] }));
    const garrison = out.summary.a.garrison![0]!;
    expect(garrison.ejected).toBe(3);
    expect(garrison.shotsFired).toBeGreaterThan(0);
    expect(garrison.damageDealt).toBeGreaterThan(0);
    expect(garrisonShots.length).toBeGreaterThan(0);
    const rp = out.replay!;
    const castleIdx = rp.units.findIndex((u) => u.side === 'a' && u.entityKind === 'building' && u.bid === 82);
    const castleFrontX = rp.unitFrames[castleIdx * SIM2D_UNIT_FRAME_STRIDE]! + rp.units[castleIdx]!.outlineRadius;
    expect(Math.max(...garrisonShots.map((s) => s[1]))).toBeGreaterThan(castleFrontX);
    expectCleanTraversal(rp, fieldIndices(rp, 'a'));
  });

  it('keeps a firing castle in the obstacle set throughout active windup ticks', () => {
    const arb = makeUnitFighter(492, 'Britons', 4);
    const ramBase = makeUnitFighter(1258, 'Franks', 4);
    const ram = { ...ramBase, hp: 20000 };
    const castleBase = makeBuilding(82, 'Britons', 4, 'front');
    const castle = { ...castleBase, fighter: { ...castleBase.fighter, contact: { ...castleBase.fighter.contact!, attackDelaySeconds: 1.5 } } };
    let windupPrior = false;
    let sawWindup = false;
    let minPostWindupClearance = Number.POSITIVE_INFINITY;
    const hook: Sim2dHook = {
      id: 'ranged-detour-windup-probe',
      onBeforeTick(ctx) {
        const building = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!;
        const unit = ctx.units.find((u) => u.side === 'a' && u.entityKind !== 'building')!;
        const clearance = Math.hypot(unit.x - building.x, unit.y - building.y) - unit.combatRadius - building.combatRadius;
        if (windupPrior) minPostWindupClearance = Math.min(minPostWindupClearance, clearance);
        windupPrior = building.windupEndAt !== null && ctx.time < building.windupEndAt;
        sawWindup ||= windupPrior;
      },
    };
    const input: Sim2dInput = {
      a: [{ uid: 492, count: 1, fighter: arb }],
      b: [{ uid: 1258, count: 1, fighter: ram }],
      buildings: { a: [castle], b: [] },
      options: { seed: 188329, maxTime: 12 },
    };
    const out = mustOk(runSim2d(input, { hooks: [hook] }));
    expect(sawWindup).toBe(true);
    expect(minPostWindupClearance).toBeGreaterThanOrEqual(-1e-6);
    expect(out.summary.a.buildings![0]!.shotsFired).toBeGreaterThan(0);
    expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
  });
});

describe('Issue 2150 AC-2: odd-row and multi-unit formations all join combat', () => {
  it('makes center units in 3-cannon, 3-arbalester and 5-unit formations detour and fire', () => {
    for (const [uid, civ, count] of [
      [36, 'Turks', 3],
      [492, 'Britons', 3],
      [36, 'Turks', 5],
    ] as const) {
      const shotsByUnit = new Map<number, number>();
      const countShots: Sim2dHook = {
        id: 'count-field-shots',
        onProjectileSpawn(_ctx, attacker) {
          if (attacker.entityKind !== 'building') shotsByUnit.set(attacker.id, (shotsByUnit.get(attacker.id) ?? 0) + 1);
        },
      };
      const out = mustOk(runSim2d(scenarioInput('front', count, uid, civ), { hooks: [countShots] }));
      if (uid === 36) {
        expect(out.summary.status).toBe('win');
        expect(out.summary.winner).toBe('a');
      }
      expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
      const rp = out.replay!;
      const scans = expectCleanTraversal(rp, fieldIndices(rp, 'a'));
      expect(Math.max(...scans.map((s) => s.maxAbsY)), `${uid}x${count}`).toBeGreaterThan(1.5);
      const centerIdx = fieldIndices(rp, 'a').find((idx) => Math.abs(xy(rp, 0, idx)[1]) < 1e-4);
      expect(centerIdx).not.toBeUndefined();
      const centerScan = scanUnit(rp, centerIdx!);
      expect(centerScan.maxAbsY).toBeGreaterThan(1.0);
      for (const idx of fieldIndices(rp, 'a')) expect(shotsByUnit.get(idx) ?? 0, `unit ${idx} fired`).toBeGreaterThan(0);
    }
  });

  it('teardown with 3 cannons is significantly faster than the 2-cannon control', () => {
    const two = mustOk(runSim2d(scenarioInput('front', 2)));
    const three = mustOk(runSim2d(scenarioInput('front', 3)));
    expect(two.summary.status).toBe('win');
    expect(three.summary.status).toBe('win');
    expect(three.summary.duration).toBeLessThan(two.summary.duration - 8);
  });
});

describe('Issue 2150 AC-3: bitwise determinism and strict mirror invariance', () => {
  it('repeats identical configuration and seed bit-for-bit', () => {
    const input = scenarioInput('front', 3);
    const r1 = mustOk(runSim2d(input));
    const r2 = mustOk(runSim2d(input));
    expect({ ...r2.summary, computeMs: 0 }).toEqual({ ...r1.summary, computeMs: 0 });
    expect(Array.from(r2.replay!.times)).toEqual(Array.from(r1.replay!.times));
    expect(Array.from(r2.replay!.unitFrames)).toEqual(Array.from(r1.replay!.unitFrames));
    expect(Array.from(r2.replay!.projectiles)).toEqual(Array.from(r1.replay!.projectiles));
    expect(Array.from(r2.replay!.rowHp)).toEqual(Array.from(r1.replay!.rowHp));
  });

  it('satisfies exact (x_B,y_B)=(-x_A,+y_A) mirror identity for single, odd-row, double-building and narrow-tower cases', () => {
    expectMirrorRun({ ...scenarioInput('front', 1), options: { seed: 188329, maxTime: 30 } });
    expectMirrorRun({ ...scenarioInput('front', 3), options: { seed: 188329, maxTime: 30 } });
    const wagon = makeUnitFighter(827, 'Koreans', 4);
    const castle = makeBuilding(82, 'Koreans', 4, 'front');
    expectMirrorRun({
      a: [{ uid: 827, count: 1, fighter: wagon }],
      b: [],
      buildings: { a: [castle, castle], b: [frontTc] },
      options: { seed: 188329, maxTime: 30 },
    });
    const narrow = scenarioInput('front', 1, 492, 'Britons');
    expectMirrorRun({
      ...narrow,
      buildings: { a: [makeBuilding(79, 'Britons', 4, 'front')], b: [frontTc] },
      options: { seed: 188329, terrain: 'chokepoint', maxTime: 30 },
    });
  });
});

describe('Issue 2150 AC-4: open double-castle gap and chokepoint pass/block boundaries', () => {
  function doubleCastleInput(uid: number, civ: string): Sim2dInput {
    const fighter = makeUnitFighter(uid, civ, 4);
    const castle = makeBuilding(82, civ, 4, 'front');
    return { a: [{ uid, count: 1, fighter }], b: [], buildings: { a: [castle, castle], b: [frontTc] }, options: { seed: 188329, maxTime: 30 } };
  }

  it('lets Bombard Cannon and Arbalester pass straight through the legal 1.2-tile gap', () => {
    for (const [uid, civ] of [
      [36, 'Turks'],
      [492, 'Britons'],
    ] as const) {
      const out = mustOk(runSim2d(doubleCastleInput(uid, civ)));
      expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
      const scans = expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
      expect(scans[0]!.maxAbsY).toBeLessThan(1e-5);
      expect(scans[0]!.lateralSignFlips).toBe(0);
    }
  });

  it('merges the double-castle cluster for a large War Wagon and detours outside once', () => {
    const out = mustOk(runSim2d(doubleCastleInput(827, 'Koreans')));
    expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    const scans = expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
    expect(scans[0]!.maxAbsY).toBeGreaterThan(4.0);
    expect(scans[0]!.lateralSignFlips).toBeLessThanOrEqual(1);
  });

  it('passes watch-tower and exact-tangent Donjon chokepoints without wall-band oscillation or wall violation', () => {
    for (const [bid, civ, uid, unitCiv, count] of [
      [79, 'Britons', 492, 'Britons', 1],
      [79, 'Britons', 36, 'Turks', 1],
      [79, 'Britons', 36, 'Turks', 3],
      [1665, 'Sicilians', 36, 'Turks', 1],
    ] as const) {
      const fighter = makeUnitFighter(uid, unitCiv, 4);
      const tower = makeBuilding(bid, civ, 4, 'front');
      const out = mustOk(
        runSim2d({
          a: [{ uid, count, fighter }],
          b: [],
          buildings: { a: [tower], b: [frontTc] },
          options: { seed: 188329, terrain: 'chokepoint', maxTime: 30 },
        }),
      );
      expect(out.summary.a.rows[0]!.shotsFired, `${bid}/${uid}/${count}`).toBeGreaterThan(0);
      const scans = expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'), true);
      for (const scan of scans) expect(scan.lateralSignFlips).toBeLessThanOrEqual(1);
    }
  });

  it('treats centered Castle, TC and Krepost chokepoints as true blockage with bounded 30s timeout', () => {
    for (const [bid, civ, uid, unitCiv] of [
      [82, 'Britons', 492, 'Britons'],
      [82, 'Britons', 36, 'Turks'],
      [109, 'Britons', 36, 'Turks'],
      [1251, 'Bulgarians', 36, 'Turks'],
    ] as const) {
      const fighter = makeUnitFighter(uid, unitCiv, 4);
      const blocker = makeBuilding(bid, civ, 4, 'front');
      const out = mustOk(
        runSim2d({
          a: [{ uid, count: 1, fighter }],
          b: [],
          buildings: { a: [blocker], b: [frontTc] },
          options: { seed: 188329, terrain: 'chokepoint' },
        }),
      );
      expect(out.summary.status, `${bid}/${uid}`).toBe('timeout');
      expect(out.summary.duration).toBeCloseTo(30, 3);
      expect(out.summary.a.rows[0]!.shotsFired).toBe(0);
      expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'), true);
    }
  });
});

describe('Issue 2150 AC-5: no-building zero drift and regression boundaries', () => {
  it('keeps zero-building battles bit-identical whether buildings are omitted or explicitly empty', () => {
    const arb = makeUnitFighter(492, 'Britons', 4);
    const pike = makeUnitFighter(358, 'Japanese', 4);
    const a = [{ uid: 492, count: 3, fighter: arb }];
    const b = [{ uid: 358, count: 4, fighter: pike }];
    const omitted = mustOk(runSim2d({ a, b, options: { seed: 188329 } }));
    const empty = mustOk(runSim2d({ a, b, buildings: { a: [], b: [] }, options: { seed: 188329 } }));
    expect({ ...empty.summary, computeMs: 0 }).toEqual({ ...omitted.summary, computeMs: 0 });
    expect(Array.from(empty.replay!.unitFrames)).toEqual(Array.from(omitted.replay!.unitFrames));
  });

  it('keeps rear placement straight and preserves melee flanking, minRange behavior and kite retreat', () => {
    const rear = mustOk(runSim2d(scenarioInput('rear', 1)));
    expect(rear.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    const rearScan = scanUnit(rear.replay!, fieldIndices(rear.replay!, 'a')[0]!);
    expect(rearScan.maxAbsY).toBeLessThan(1e-5);
    const ram = makeUnitFighter(1258, 'Franks', 4);
    const castle = makeBuilding(82, 'Franks', 4, 'front');
    const melee = mustOk(
      runSim2d({ a: [{ uid: 1258, count: 2, fighter: ram }], b: [], buildings: { a: [castle], b: [frontTc] }, options: { seed: 188329, maxTime: 60 } }),
    );
    expect(melee.summary.keyTimes.meleeContactAt).not.toBeNull();
    expect(melee.summary.a.rows[0]!.damageDealt).toBeGreaterThan(0);
    const cannon = makeUnitFighter(36, 'Turks', 4);
    const knight = makeUnitFighter(38, 'Franks', 4);
    const blind = mustOk(
      runSim2d({ a: [{ uid: 36, count: 1, fighter: cannon }], b: [{ uid: 38, count: 1, fighter: knight }], options: { seed: 188329, maxTime: 30 } }),
    );
    expect(blind.summary.keyTimes.firstFireAt).not.toBeNull();
    expect(blind.summary.b.total.damageDealt).toBeGreaterThan(0);
    const arb = makeUnitFighter(492, 'Britons', 4);
    const volleyTower = makeBuilding(79, 'Britons', 4, 'front', [], [{ unitId: 492, count: 3, entry: 'enter', fighter: arb }]);
    expect(volleyTower.primaryShots + (volleyTower.secondary?.count ?? 0)).toBe(4);
    const volley = mustOk(runSim2d({ a: [], b: [], buildings: { a: [volleyTower], b: [frontTc] }, options: { seed: 188329, maxTime: 8 } }));
    expect(volley.summary.a.buildings![0]!.shotsFired).toBeGreaterThan(0);
    expect(volley.summary.a.buildings![0]!.damageDealt).toBeGreaterThan(0);
    const kite = mustOk(
      runSim2d({
        a: [{ uid: 492, count: 4, fighter: arb }],
        b: [{ uid: 38, count: 2, fighter: knight }],
        buildings: { a: [castle], b: [frontTc] },
        options: { seed: 188329, maxTime: 40, kite: { a: true } },
      }),
    );
    expect(kite.summary.a.kite.triggered).toBe(true);
    expectCleanTraversal(kite.replay!, fieldIndices(kite.replay!, 'a'));
    const seen = new Set<string>();
    const queue = ['src/domain/sim2d/worker.ts'];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur) || !/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
      seen.add(cur);
      for (const edge of parseImports(resolvePath(cur), readFileSync(cur, 'utf8')) as { typeOnly?: boolean; dynamic?: boolean; to?: string }[]) {
        if (!edge.typeOnly && !edge.dynamic && edge.to && !seen.has(edge.to)) queue.push(edge.to);
      }
    }
    expect([...seen].some((p) => p.includes('effects.json') || p.includes('datEffects'))).toBe(false);
  });
});
