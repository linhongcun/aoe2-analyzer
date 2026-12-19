import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  runSim2d, SIM2D_UNIT_FRAME_STRIDE, SIM2D_UNIT_STATE,
  type Sim2dBuildingPlacement, type Sim2dHook, type Sim2dInput, type Sim2dReplay,
} from '../../src/domain/sim2d';
import { computeCombatRadius } from '../../src/domain/sim2d/eligibility';
import { createRuntimeUnit } from '../../src/domain/sim2d/formation';
import { computeRangedBuildingDetour, RANGED_DETOUR_CONSTANTS } from '../../src/domain/sim2d/rangedBuildingDetour';
import type { Sim2dRuntimeUnit, Sim2dSide } from '../../src/domain/sim2d/types';
import { frameBase, makeBuilding, makeUnitFighter, mustOk, xy } from './helpers/sim2dFixtures';

const frontTc = makeBuilding(109, 'Britons', 4, 'front');
const metaCombatRadius = (meta: Sim2dReplay['units'][number]) =>
  meta.entityKind === 'building' ? meta.outlineRadius : computeCombatRadius(meta.collisionRadius, meta.outlineRadius);

interface TraversalMetrics {
  readonly minY: number; readonly maxY: number; readonly maxAbsY: number;
  readonly maxStep: number; readonly minBuildingClearance: number; readonly lateralSignFlips: number;
}

function scanUnit(rp: Sim2dReplay, unitIdx: number): TraversalMetrics {
  const meta = rp.units[unitIdx]!;
  const buildingIdxs = rp.units.map((u, idx) => (u.entityKind === 'building' ? idx : -1)).filter((idx) => idx >= 0);
  let [minY, maxY, maxStep, minBuildingClearance, lateralSignFlips, lastLatSign, prevX, prevY, prevState] = [
    Infinity, -Infinity, 0, Infinity, 0, 0, 0, 0, SIM2D_UNIT_STATE.Unborn as number,
  ];
  for (let f = 0; f < rp.frameCount; f++) {
    const [x, y, state] = xy(rp, f, unitIdx);
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    if (f > 0 && prevState !== SIM2D_UNIT_STATE.Unborn) {
      maxStep = Math.max(maxStep, Math.hypot(x - prevX, y - prevY));
      const dySign = Math.abs(y - prevY) > 1e-5 ? Math.sign(y - prevY) : 0;
      if (dySign !== 0 && lastLatSign !== 0 && dySign !== lastLatSign) lateralSignFlips++;
      if (dySign !== 0) lastLatSign = dySign;
    }
    for (const bIdx of buildingIdxs) {
      const bb = frameBase(rp, f, bIdx);
      if (rp.unitFrames[bb + 3]! <= 0) continue;
      minBuildingClearance = Math.min(minBuildingClearance, Math.hypot(x - rp.unitFrames[bb]!, y - rp.unitFrames[bb + 1]!) - metaCombatRadius(meta) - metaCombatRadius(rp.units[bIdx]!));
    }
    [prevX, prevY, prevState] = [x, y, state];
  }
  return { minY, maxY, maxAbsY: Math.max(Math.abs(minY), Math.abs(maxY)), maxStep, minBuildingClearance, lateralSignFlips };
}

const fieldIndices = (rp: Sim2dReplay, side: Sim2dSide) =>
  rp.units.map((u, idx) => (u.side === side && u.entityKind !== 'building' ? idx : -1)).filter((idx) => idx >= 0);

function expectCleanTraversal(rp: Sim2dReplay, indices: readonly number[], chokepoint = false): TraversalMetrics[] {
  return indices.map((idx) => {
    const scan = scanUnit(rp, idx);
    expect(scan.minBuildingClearance, `building penetration unit ${idx}`).toBeGreaterThanOrEqual(-1e-2);
    expect(scan.maxStep, `teleport unit ${idx}`).toBeLessThanOrEqual(0.75);
    if (chokepoint) expect(scan.maxAbsY, `choke wall unit ${idx}`).toBeLessThanOrEqual(Math.max(0, 2.0 - rp.units[idx]!.collisionRadius) + 1e-3);
    return scan;
  });
}

const scenarioInput = (pos: Sim2dBuildingPlacement, count: number, uid = 36, civ = 'Turks'): Sim2dInput => ({
  a: [{ uid, count, fighter: makeUnitFighter(uid, civ, 4) }], b: [],
  buildings: { a: [makeBuilding(82, 'Turks', 4, pos)], b: [frontTc] }, options: { seed: 188329 },
});

const doubleCastleInput = (uid: number, civ: string): Sim2dInput => {
  const castle = makeBuilding(82, civ, 4, 'front');
  return { a: [{ uid, count: 1, fighter: makeUnitFighter(uid, civ, 4) }], b: [], buildings: { a: [castle, castle], b: [frontTc] }, options: { seed: 188329, maxTime: 30 } };
};

function expectMirrorRun(ab: Sim2dInput): void {
  const [r1, r2] = [mustOk(runSim2d(ab)), mustOk(runSim2d({ ...ab, a: ab.b, b: ab.a, ...(ab.buildings ? { buildings: { a: ab.buildings.b ?? [], b: ab.buildings.a ?? [] } } : {}) }))];
  const [p, q] = [r1.replay!, r2.replay!];
  const flipWinner = r1.summary.winner === 'a' ? 'b' : r1.summary.winner === 'b' ? 'a' : r1.summary.winner;
  expect([q.frameCount, q.unitCount, r2.summary.duration, r2.summary.winner]).toEqual([p.frameCount, p.unitCount, r1.summary.duration, flipWinner]);
  const used = new Set<number>();
  for (let i = 0; i < p.unitCount; i++) {
    const ma = p.units[i]!;
    const [x0a, y0a] = xy(p, 0, i);
    const match = q.units.findIndex((mb, j) => {
      if (used.has(j) || mb.side !== (ma.side === 'a' ? 'b' : 'a') || mb.uid !== ma.uid || (mb.entityKind ?? 'field') !== (ma.entityKind ?? 'field')) return false;
      const [x0b, y0b] = xy(q, 0, j);
      return Object.is(x0b, -x0a) && Object.is(y0b, y0a);
    });
    expect(match, `mirror entity ${i}/${ma.uid}`).toBeGreaterThanOrEqual(0);
    used.add(match);
    for (let f = 0; f < p.frameCount; f++) {
      const [[xa, ya], [xb, yb]] = [xy(p, f, i), xy(q, f, match)];
      expect(Object.is(xb, -xa) || xb === -xa, `mirror x u${i} f${f}`).toBe(true);
      expect(Object.is(yb, ya) || yb === ya, `mirror y u${i} f${f}`).toBe(true);
    }
  }
}

const detourFighter = (ranged: boolean, speed: number): Fighter => ({
  name: ranged ? 'SynthRanged' : 'SynthBuilding', hp: 100, rof: 2, acc: 1, rng: ranged ? 8 : 0, ranged,
  attack: ranged ? { 穿刺: 5 } : { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, cost: {},
  contact: { speed, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
});

const runtimeEntity = (id: number, side: Sim2dSide, x: number, y: number, kind: 'field' | 'building', radius: number, rowIndex = -1, buildingIndex?: number): Sim2dRuntimeUnit =>
  createRuntimeUnit({
    id, side, rowIndex, slotInRow: 0, uid: id + 100, fighter: detourFighter(kind === 'field', kind === 'field' ? 1 : 0),
    x, y, facing: side === 'a' ? 0 : Math.PI, battleSeed: 1, isDynamicSpawn: false, entityKind: kind,
    ...(buildingIndex !== undefined ? { buildingIndex } : {}), collisionRadius: radius, outlineRadius: radius, combatRadiusOverride: radius,
  });

const castleCivFor = (bid: number) => (bid === 1665 ? 'Sicilians' : bid === 1251 ? 'Bulgarians' : bid === 1806 ? 'Georgians' : bid === 236 ? 'Turks' : 'Britons');

describe('ranged building detour: pure geometry contracts', () => {
  it('freezes constants, exact raw-direction fast paths, input-order independence and 0-ULP mirror vectors', () => {
    expect(RANGED_DETOUR_CONSTANTS).toEqual({ BLOCK_PAD: 0.02, CLUSTER_PAD: 0.02, DETOUR_PAD: 0.03, TIE_EPS: 1e-6, MAX_DETOUR_ANGLE: Math.PI * 0.72 });
    const [ua, ta, ba] = [runtimeEntity(0, 'a', -5, 0, 'field', 0.5), runtimeEntity(1, 'b', 5, 0, 'building', 2, -1, 0), runtimeEntity(2, 'a', -1, 0, 'building', 2, -1, 0)];
    const [ub, tb, bb] = [runtimeEntity(0, 'b', 5, 0, 'field', 0.5), runtimeEntity(1, 'a', -5, 0, 'building', 2, -1, 0), runtimeEntity(2, 'b', 1, 0, 'building', 2, -1, 0)];
    const [outA, outB] = [computeRangedBuildingDetour(ua, ta, 1, 0, 8, 2, [ba]), computeRangedBuildingDetour(ub, tb, -1, 0, 8, 2, [bb])];
    expect(outA).not.toEqual([1, 0]);
    expect([outB[0], outB[1]]).toEqual([-outA[0], outA[1]]);

    const legalTarget = runtimeEntity(3, 'b', 5, 0, 'building', 0.5, -1, 1);
    expect([
      computeRangedBuildingDetour(ua, legalTarget, 1, 0, 10, 6.3, [runtimeEntity(4, 'a', 3.2, 0, 'building', 2, -1, 0)]),
      computeRangedBuildingDetour(ua, legalTarget, 1, 0, 10, 2, [runtimeEntity(5, 'a', -7, 0, 'building', 2, -1, 0)]),
    ]).toEqual([[1, 0], [1, 0]]);

    const [uV, tV, left, right] = [
      runtimeEntity(6, 'a', 0, 0, 'field', 0.5), runtimeEntity(7, 'b', 0, 20, 'building', 0.5, -1, 2),
      runtimeEntity(8, 'a', -2.515, 3, 'building', 2, 0, 1), runtimeEntity(9, 'a', 2.515, 3, 'building', 2, 2, 2),
    ];
    const order1 = computeRangedBuildingDetour(uV, tV, 0, 1, 20, 0, [left, right]);
    expect(computeRangedBuildingDetour(uV, tV, 0, 1, 20, 0, [right, left])).toEqual(order1);
    expect(order1).not.toEqual([0, 1]);
  });
});

describe('AC-1: single ranged units, full defensive-building matrix, mixed rows and garrison ejection', () => {
  it('makes front-castle single Bombard Cannon fire and win without clipping, teleport or NaN', () => {
    const out = mustOk(runSim2d(scenarioInput('front', 1)));
    expect([out.summary.status, out.summary.winner, out.summary.a.rows[0]!.shotsFired > 0, out.summary.a.rows[0]!.damageDealt > 0, out.summary.keyTimes.firstFireAt !== null]).toEqual([
      'win', 'a', true, true, true,
    ]);
    expect(expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'))[0]!.maxAbsY).toBeGreaterThan(1.5);
  });

  const arb = makeUnitFighter(492, 'Britons', 4);
  const cannon = makeUnitFighter(36, 'Turks', 4);

  it.each([79, 234, 235, 82, 109, 236, 1665, 1251, 1806] as const)('detours around defensive building %i for Arbalester & Bombard Cannon', (bid) => {
    const building = makeBuilding(bid, castleCivFor(bid), 4, 'front');
    for (const [uid, fighter] of [[492, arb], [36, cannon]] as const) {
      const out = mustOk(runSim2d({ a: [{ uid, count: 1, fighter }], b: [], buildings: { a: [building], b: [frontTc] }, options: { seed: 188329, maxTime: 25 } }));
      expect([out.summary.a.rows[0]!.shotsFired > 0, out.summary.a.rows[0]!.damageDealt > 0], `${bid}/${uid}`).toEqual([true, true]);
      expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
    }
  });

  it('keeps mixed melee+ranged rows participating around a middle castle', () => {
    const out = mustOk(runSim2d({
      a: [{ uid: 358, count: 1, fighter: makeUnitFighter(358, 'Byzantines', 4) }, { uid: 492, count: 1, fighter: arb }],
      b: [], buildings: { a: [makeBuilding(82, 'Britons', 4, 'middle')], b: [frontTc] }, options: { seed: 188329, maxTime: 35 },
    }));
    expect([out.summary.a.rows[0]!.damageDealt > 0, out.summary.a.rows[1]!.shotsFired > 0, out.summary.a.rows[1]!.damageDealt > 0]).toEqual([true, true, true]);
    expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
  });

  it('ejected ranged garrison detours around the surviving front castle before firing', () => {
    const castle = makeBuilding(82, 'Britons', 4, 'front');
    const tower = makeBuilding(79, 'Britons', 4, 'middle', [], [{ unitId: 492, count: 3, entry: 'enter', fighter: arb }]);
    const hpTc = { ...frontTc, fighter: { ...frontTc.fighter, hp: 20000 } };
    const garrisonShots: Array<readonly [number, number, number]> = [];
    let collapseQueued = false;
    const hook: Sim2dHook = {
      id: 'ranged-detour-collapse-probe',
      onBeforeTick(ctx) {
        if (collapseQueued || ctx.time < 0) return;
        collapseQueued = true;
        const victim = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building' && u.uid === 79)!;
        const attacker = ctx.units.find((u) => u.side === 'b')!;
        ctx.queueDotDamage?.({ attackerId: attacker.id, attackerSide: 'b', attackerRowIndex: attacker.rowIndex, victimId: victim.id, damage: victim.hp, kind: 'poison' });
      },
      onProjectileSpawn(ctx, attacker) { if (attacker.entityKind === 'garrison') garrisonShots.push([ctx.time, attacker.x, attacker.y]); },
    };
    const out = mustOk(runSim2d({ a: [], b: [], buildings: { a: [castle, tower], b: [hpTc] }, options: { seed: 188329, maxTime: 40 } }, { hooks: [hook] }));
    const g = out.summary.a.garrison![0]!;
    const rp = out.replay!;
    const castleIdx = rp.units.findIndex((u) => u.side === 'a' && u.entityKind === 'building' && u.bid === 82);
    const castleFrontX = rp.unitFrames[castleIdx * SIM2D_UNIT_FRAME_STRIDE]! + rp.units[castleIdx]!.outlineRadius;
    expect([g.ejected, g.shotsFired > 0, g.damageDealt > 0, garrisonShots.length > 0, Math.max(...garrisonShots.map((s) => s[1])) > castleFrontX]).toEqual([3, true, true, true, true]);
    expectCleanTraversal(rp, fieldIndices(rp, 'a'));
  });

  it('keeps a firing castle in the obstacle set throughout active windup ticks', () => {
    const castleBase = makeBuilding(82, 'Britons', 4, 'front');
    const castle = { ...castleBase, fighter: { ...castleBase.fighter, contact: { ...castleBase.fighter.contact!, attackDelaySeconds: 1.5 } } };
    let [windupPrior, sawWindup, minPostWindupClearance] = [false, false, Infinity];
    const hook: Sim2dHook = {
      id: 'ranged-detour-windup-probe',
      onBeforeTick(ctx) {
        const building = ctx.units.find((u) => u.side === 'a' && u.entityKind === 'building')!;
        const unit = ctx.units.find((u) => u.side === 'a' && u.entityKind !== 'building')!;
        if (windupPrior) minPostWindupClearance = Math.min(minPostWindupClearance, Math.hypot(unit.x - building.x, unit.y - building.y) - unit.combatRadius - building.combatRadius);
        windupPrior = building.windupEndAt !== null && ctx.time < building.windupEndAt;
        sawWindup ||= windupPrior;
      },
    };
    const out = mustOk(runSim2d({
      a: [{ uid: 492, count: 1, fighter: arb }], b: [{ uid: 1258, count: 1, fighter: { ...makeUnitFighter(1258, 'Franks', 4), hp: 20000 } }],
      buildings: { a: [castle], b: [] }, options: { seed: 188329, maxTime: 12 },
    }, { hooks: [hook] }));
    expect([sawWindup, minPostWindupClearance >= -1e-6, out.summary.a.buildings![0]!.shotsFired > 0, out.summary.a.rows[0]!.shotsFired > 0]).toEqual([true, true, true, true]);
    expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'));
  });
});

describe('AC-2 & AC-3: odd-row formations, determinism & strict mirror invariance', () => {
  it.each([
    [36, 'Turks', 3],
    [492, 'Britons', 3],
    [36, 'Turks', 5],
  ] as const)('center unit detours and fires: uid=%i civ=%s count=%i', (uid, civ, count) => {
    const shotsByUnit = new Map<number, number>();
    const out = mustOk(runSim2d(scenarioInput('front', count, uid, civ), {
      hooks: [{ id: 'count-field-shots', onProjectileSpawn(_ctx, atk) { if (atk.entityKind !== 'building') shotsByUnit.set(atk.id, (shotsByUnit.get(atk.id) ?? 0) + 1); } }],
    }));
    if (uid === 36) expect([out.summary.status, out.summary.winner]).toEqual(['win', 'a']);
    expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    const rp = out.replay!;
    const indices = fieldIndices(rp, 'a');
    expect(Math.max(...expectCleanTraversal(rp, indices).map((s) => s.maxAbsY)), `${uid}x${count}`).toBeGreaterThan(1.5);
    const centerIdx = indices.find((idx) => Math.abs(xy(rp, 0, idx)[1]) < 1e-4);
    expect(centerIdx).not.toBeUndefined();
    expect(scanUnit(rp, centerIdx!).maxAbsY).toBeGreaterThan(1.0);
    for (const idx of indices) expect(shotsByUnit.get(idx) ?? 0, `unit ${idx} fired`).toBeGreaterThan(0);
  });

  it('3-cannon teardown beats 2-cannon control & identical seed repeats bit-for-bit', () => {
    const [two, three, three2] = [mustOk(runSim2d(scenarioInput('front', 2))), mustOk(runSim2d(scenarioInput('front', 3))), mustOk(runSim2d(scenarioInput('front', 3)))];
    expect([two.summary.status, three.summary.status, three.summary.duration < two.summary.duration - 8]).toEqual(['win', 'win', true]);
    expect({ ...three2.summary, computeMs: 0 }).toEqual({ ...three.summary, computeMs: 0 });
    expect([Array.from(three2.replay!.times), Array.from(three2.replay!.unitFrames), Array.from(three2.replay!.projectiles), Array.from(three2.replay!.rowHp)]).toEqual([
      Array.from(three.replay!.times), Array.from(three.replay!.unitFrames), Array.from(three.replay!.projectiles), Array.from(three.replay!.rowHp),
    ]);
  });

  it.each([
    ['single front cannon', () => ({ ...scenarioInput('front', 1), options: { seed: 188329, maxTime: 30 } })],
    ['odd-row 3 cannons', () => ({ ...scenarioInput('front', 3), options: { seed: 188329, maxTime: 30 } })],
    ['double-castle war wagon', () => doubleCastleInput(827, 'Koreans')],
    ['chokepoint watch tower', () => ({ ...scenarioInput('front', 1, 492, 'Britons'), buildings: { a: [makeBuilding(79, 'Britons', 4, 'front')], b: [frontTc] }, options: { seed: 188329, terrain: 'chokepoint' as const, maxTime: 30 } })],
  ] as const)('exact mirror identity: %s', (_label, mkInput) => {
    expectMirrorRun(mkInput());
  });
});

describe('AC-4 & AC-5: double-castle gap, chokepoint boundaries & zero-building regression', () => {
  it.each([
    [36, 'Turks'],
    [492, 'Britons'],
  ] as const)('passes straight through legal 1.2-tile double-castle gap: uid=%i %s', (uid, civ) => {
    const out = mustOk(runSim2d(doubleCastleInput(uid, civ)));
    const scan = expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'))[0]!;
    expect([out.summary.a.rows[0]!.shotsFired > 0, scan.maxAbsY < 1e-5, scan.lateralSignFlips]).toEqual([true, true, 0]);
  });

  it('merges double-castle cluster for War Wagon and detours outside once', () => {
    const out = mustOk(runSim2d(doubleCastleInput(827, 'Koreans')));
    const scan = expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'))[0]!;
    expect([out.summary.a.rows[0]!.shotsFired > 0, scan.maxAbsY > 4.0, scan.lateralSignFlips <= 1]).toEqual([true, true, true]);
  });

  it.each([
    [79, 'Britons', 492, 'Britons', 1],
    [79, 'Britons', 36, 'Turks', 1],
    [79, 'Britons', 36, 'Turks', 3],
    [1665, 'Sicilians', 36, 'Turks', 1],
  ] as const)('passes watch-tower/Donjon chokepoint cleanly: bid=%i uid=%i x%i', (bid, civ, uid, unitCiv, count) => {
    const out = mustOk(runSim2d({
      a: [{ uid, count, fighter: makeUnitFighter(uid, unitCiv, 4) }], b: [],
      buildings: { a: [makeBuilding(bid, civ, 4, 'front')], b: [frontTc] }, options: { seed: 188329, terrain: 'chokepoint', maxTime: 30 },
    }));
    expect(out.summary.a.rows[0]!.shotsFired).toBeGreaterThan(0);
    for (const scan of expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'), true)) expect(scan.lateralSignFlips).toBeLessThanOrEqual(1);
  });

  it.each([
    [82, 'Britons', 492, 'Britons'],
    [82, 'Britons', 36, 'Turks'],
    [109, 'Britons', 36, 'Turks'],
    [1251, 'Bulgarians', 36, 'Turks'],
  ] as const)('blocks centered Castle/TC/Krepost chokepoint with 30s timeout: bid=%i uid=%i', (bid, civ, uid, unitCiv) => {
    const out = mustOk(runSim2d({
      a: [{ uid, count: 1, fighter: makeUnitFighter(uid, unitCiv, 4) }], b: [],
      buildings: { a: [makeBuilding(bid, civ, 4, 'front')], b: [frontTc] }, options: { seed: 188329, terrain: 'chokepoint' },
    }));
    expect([out.summary.status, out.summary.a.rows[0]!.shotsFired]).toEqual(['timeout', 0]);
    expect(out.summary.duration).toBeCloseTo(30, 3);
    expectCleanTraversal(out.replay!, fieldIndices(out.replay!, 'a'), true);
  });

  it('keeps zero-building bit-identical, rear straight, melee/minRange/volley/kite & worker isolation intact', () => {
    const [arb, pike, cannon, knight, castle] = [
      makeUnitFighter(492, 'Britons', 4), makeUnitFighter(358, 'Japanese', 4), makeUnitFighter(36, 'Turks', 4),
      makeUnitFighter(38, 'Franks', 4), makeBuilding(82, 'Franks', 4, 'front'),
    ];
    const [a, b] = [[{ uid: 492, count: 3, fighter: arb }], [{ uid: 358, count: 4, fighter: pike }]];
    const [omitted, empty] = [mustOk(runSim2d({ a, b, options: { seed: 188329 } })), mustOk(runSim2d({ a, b, buildings: { a: [], b: [] }, options: { seed: 188329 } }))];
    expect({ ...empty.summary, computeMs: 0 }).toEqual({ ...omitted.summary, computeMs: 0 });
    expect(Array.from(empty.replay!.unitFrames)).toEqual(Array.from(omitted.replay!.unitFrames));

    const rear = mustOk(runSim2d(scenarioInput('rear', 1)));
    const melee = mustOk(runSim2d({ a: [{ uid: 1258, count: 2, fighter: makeUnitFighter(1258, 'Franks', 4) }], b: [], buildings: { a: [castle], b: [frontTc] }, options: { seed: 188329, maxTime: 60 } }));
    const blind = mustOk(runSim2d({ a: [{ uid: 36, count: 1, fighter: cannon }], b: [{ uid: 38, count: 1, fighter: knight }], options: { seed: 188329, maxTime: 30 } }));
    const volleyTower = makeBuilding(79, 'Britons', 4, 'front', [], [{ unitId: 492, count: 3, entry: 'enter', fighter: arb }]);
    const volley = mustOk(runSim2d({ a: [], b: [], buildings: { a: [volleyTower], b: [frontTc] }, options: { seed: 188329, maxTime: 8 } }));
    const kite = mustOk(runSim2d({ a: [{ uid: 492, count: 4, fighter: arb }], b: [{ uid: 38, count: 2, fighter: knight }], buildings: { a: [castle], b: [frontTc] }, options: { seed: 188329, maxTime: 40, kite: { a: true } } }));
    expect([
      rear.summary.a.rows[0]!.shotsFired > 0, scanUnit(rear.replay!, fieldIndices(rear.replay!, 'a')[0]!).maxAbsY < 1e-5,
      melee.summary.keyTimes.meleeContactAt !== null, melee.summary.a.rows[0]!.damageDealt > 0,
      blind.summary.keyTimes.firstFireAt !== null, blind.summary.b.total.damageDealt > 0,
      volleyTower.primaryShots + (volleyTower.secondary?.count ?? 0),
      volley.summary.a.buildings![0]!.shotsFired > 0, volley.summary.a.buildings![0]!.damageDealt > 0,
      kite.summary.a.kite.triggered,
    ]).toEqual([true, true, true, true, true, true, 4, true, true, true]);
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
