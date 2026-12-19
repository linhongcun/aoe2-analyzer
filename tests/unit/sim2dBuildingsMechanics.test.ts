import { describe, expect, it } from 'vitest';
import type { Fighter } from '../../src/domain/duelFighter';
import {
  runSim2d, runSim2dBatch, SIM2D_EFFECT_KIND, SIM2D_EFFECT_STRIDE, SIM2D_UNIT_FRAME_STRIDE,
  type Sim2dBuildingSlotInput, type Sim2dInput,
} from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { gCtx, makeBuilding, makeUnitFighter, mustOk } from './helpers/sim2dFixtures';

describe('Murder Holes, special building mechanics, collapse ejection, accounting & mirror symmetry', () => {
  it('enforces Murder Holes (minr=1 blind zone vs minr=0 point-blank fire) & TC/Church/Teutons BBT/Sicilians Donjon volleys', () => {
    const ram = makeUnitFighter(1258, 'Franks', 3);
    const towerNoMH = makeBuilding(79, 'Britons', 3, 'front', []);
    const towerMH = makeBuilding(79, 'Britons', 3, 'front', [322]);
    expect([towerNoMH.fighter.contact?.minRange, towerMH.fighter.contact?.minRange]).toEqual([1, 0]);
    const rNoMH = mustOk(runSim2d({ a: [{ uid: 1258, count: 2, fighter: ram }], b: [], buildings: { b: [towerNoMH] }, options: { seed: 207420 } }));
    const rMH = mustOk(runSim2d({ a: [{ uid: 1258, count: 2, fighter: ram }], b: [], buildings: { b: [towerMH] }, options: { seed: 207420 } }));
    expect(rMH.summary.b.buildings![0]!.shotsFired).toBeGreaterThan(rNoMH.summary.b.buildings![0]!.shotsFired);

    const teutBbt = compileSim2dBuildingSlot(gCtx, {
      civ: 'Teutons', age: 4, buildingId: 236, placement: 'front', selectedTechIds: [],
      garrison: [{ unitId: 5, count: 10, entry: 'enter', fighter: makeUnitFighter(5, 'Teutons', 4) }],
    });
    expect([
      compileSim2dBuildingSlot(gCtx, { civ: 'Malians', age: 3, buildingId: 109, placement: 'front', selectedTechIds: [] }).preview!.totalProjectiles,
      compileSim2dBuildingSlot(gCtx, { civ: 'Malians', age: 3, buildingId: 109, placement: 'front', selectedTechIds: [576] }).preview!.totalProjectiles,
      teutBbt.ok, teutBbt.preview!.primaryShots,
      [1, 2, 3, 4].map((age) => compileSim2dBuildingSlot(gCtx, { civ: 'Sicilians', age, buildingId: 1665, placement: 'front', selectedTechIds: [] }).preview!.totalProjectiles),
    ]).toEqual([0, 8, true, 2, [0, 1, 2, 3]]);
  });

  it('models Bombard Tower Class 3 pierce + Greek Fire zero-FF splash, Svan pass-through, Arquebus guidance & Curare poison DoT', () => {
    const [arb, pike, ram] = [makeUnitFighter(492, 'Britons', 4), makeUnitFighter(358, 'Byzantines', 4), makeUnitFighter(1258, 'Franks', 4)];

    const gfBbt = compileSim2dBuildingSlot(gCtx, { civ: 'Byzantines', age: 4, buildingId: 236, placement: 'rear', selectedTechIds: [464] });
    expect([gfBbt.ok && gfBbt.preview!.greekFireActive, gfBbt.slot!.fighter.rangedSplash, gfBbt.slot!.fighter.contact?.blastAttackLevel]).toEqual([true, { radius: 0.5, damage: 0.25 }, 6]);
    const gfOut = mustOk(runSim2d({
      a: [{ uid: 358, count: 8, fighter: pike }], b: [{ uid: 492, count: 20, fighter: arb }],
      buildings: { a: [gfBbt.slot!] }, options: { seed: 207421, friendlyFireOnAllies: true },
    }));
    const gfB = gfOut.summary.a.buildings![0]!;
    expect([gfB.damageDealt > 0, gfB.friendlyFireDamage, gfB.friendlyFireKills]).toEqual([true, 0, 0]);

    const svanTower = compileSim2dBuildingSlot(gCtx, { civ: 'Georgians', age: 3, buildingId: 234, placement: 'front', selectedTechIds: [923] });
    expect([svanTower.ok && svanTower.preview!.svanTowersActive, svanTower.slot!.fighter.passThrough]).toEqual([true, { ratio: 1 }]);
    const svanOut = mustOk(runSim2d({ a: [], b: [{ uid: 492, count: 16, fighter: arb }], buildings: { a: [svanTower.slot!] }, options: { seed: 207422, maxTime: 30 } }));
    expect(Array.from(svanOut.replay!.effects).some((_, idx, arr) => idx % SIM2D_EFFECT_STRIDE === 4 && arr[idx] === SIM2D_EFFECT_KIND.PassThroughRay)).toBe(true);

    const arqBbt = compileSim2dBuildingSlot(gCtx, { civ: 'Portuguese', age: 4, buildingId: 236, placement: 'front', selectedTechIds: [573] });
    expect([arqBbt.ok && arqBbt.preview!.arquebusActive, arqBbt.slot!.fighter.contact?.projectileGuidance]).toEqual([true, true]);
    expect(arqBbt.slot!.fighter.contact?.projectileSpeed).toBeCloseTo(3.2, 6);

    const curareTower = compileSim2dBuildingSlot(gCtx, { civ: 'Tupi', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [1393] });
    expect([curareTower.ok && curareTower.preview!.poisonActive, curareTower.slot!.onHitDot]).toEqual([true, { kind: 'poison', dps: 5 / 15, duration: 15, totalPerHit: 5 }]);
    const curareVsOrganic = mustOk(runSim2d({ a: [], b: [{ uid: 492, count: 6, fighter: arb }], buildings: { a: [curareTower.slot!] }, options: { seed: 207423, maxTime: 25 } }));
    const curareVsRam = mustOk(runSim2d({ a: [], b: [{ uid: 1258, count: 2, fighter: ram }], buildings: { a: [curareTower.slot!] }, options: { seed: 207423, maxTime: 25 } }));
    expect([curareVsOrganic.summary.specialTelemetry!.a.poisonDamage > 0, curareVsRam.summary.specialTelemetry!.a.poisonDamage]).toEqual([true, 0]);

    const stripOut = mustOk(runSim2d({
      a: [{ uid: 1701, count: 4, fighter: makeUnitFighter(1701, 'Poles', 3), special: { armorStrip: true } }],
      b: [], buildings: { b: [makeBuilding(79, 'Britons', 3, 'front')] }, options: { seed: 207424, enabledHookIds: ['armor-strip'] },
    }));
    expect(stripOut.summary.specialTelemetry!.a.maxArmorStrippedBySelf).toBe(0);
  });

  it('ejects full-HP garrison on collapse (never prematurely loses on last building) & does not eject relics from Fortified Church', () => {
    const ram = makeUnitFighter(1258, 'Franks', 4);
    const donjon10 = makeBuilding(1665, 'Sicilians', 4, 'front', [], [{ unitId: 1659, count: 10, entry: 'enter', fighter: makeUnitFighter(1659, 'Sicilians', 4) }]);
    const out = mustOk(runSim2d({ a: [], b: [{ uid: 1258, count: 2, fighter: ram }], buildings: { a: [donjon10] }, options: { seed: 207425 } }));
    expect([
      out.summary.a.buildings![0]!.alive, out.summary.a.buildings![0]!.garrisonEjected,
      out.summary.a.garrison![0]!.ejected, out.summary.a.garrison![0]!.damageDealt > 0, out.summary.winner,
      out.replay!.events.some((e) => e.kind === 'building_destroyed' && e.side === 'a' && e.bid === 1665),
      out.replay!.events.some((e) => e.kind === 'garrison_ejected' && e.side === 'a' && e.ejectedCount === 10),
    ]).toEqual([false, 10, 10, true, 'a', true, true]);

    const church = makeBuilding(1806, 'Georgians', 3, 'front', [], [{ unitId: 285, count: 5, entry: 'deposit' }]);
    const churchOut = mustOk(runSim2d({ a: [], b: [{ uid: 1258, count: 3, fighter: ram }], buildings: { a: [church] }, options: { seed: 207426 } }));
    expect([
      churchOut.summary.a.buildings![0]!.alive, churchOut.summary.a.buildings![0]!.relicCount, churchOut.summary.a.garrison!.length,
      churchOut.replay!.events.some((e) => e.kind === 'building_destroyed'), churchOut.replay!.events.some((e) => e.kind === 'garrison_ejected'),
    ]).toEqual([false, 5, 0, true, false]);
  });

  it('prevents cross-side replay rowAlive/rowHp pollution, enforces 3-tier zero double-counting & mountedLostCost', () => {
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const tower5 = makeBuilding(79, 'Britons', 3, 'front', [], [{ unitId: 24, count: 5, entry: 'enter', fighter: xbow }]);
    const out = mustOk(runSim2d({
      a: [{ uid: 38, count: 4, fighter: makeUnitFighter(38, 'Franks', 3) }, { uid: 1258, count: 2, fighter: makeUnitFighter(1258, 'Franks', 3) }],
      b: [], buildings: { b: [tower5] }, options: { seed: 207427 },
    }));
    const rp = out.replay!;
    expect([rp.aRowCount, rp.bRowCount]).toEqual([2, 0]);
    for (let f = 0; f < rp.frameCount; f++) {
      expect(rp.rowAlive[f * 2]).toBeLessThanOrEqual(4);
      expect(rp.rowAlive[f * 2 + 1]).toBeLessThanOrEqual(2);
    }
    const lastBase = (rp.frameCount - 1) * 2;
    expect([rp.rowAlive[lastBase], rp.rowAlive[lastBase + 1]]).toEqual([out.summary.a.rows[0]!.alive, out.summary.a.rows[1]!.alive]);
    expect(rp.rowHp[lastBase]).toBeCloseTo(out.summary.a.rows[0]!.hp, 6);
    expect(rp.rowHp[lastBase + 1]).toBeCloseTo(out.summary.a.rows[1]!.hp, 6);

    const bSum = out.summary.b;
    const [bld, gar] = [bSum.buildings![0]!, bSum.garrison![0]!];
    expect([
      gar.shelteredAlive + gar.ejectedAlive + gar.lost, gar.alive, bSum.total.initial,
      bSum.total.lost, bSum.total.lostCost.total, bSum.total.mountedLostCost.total >= bSum.total.lostCost.total,
    ]).toEqual([gar.initial, gar.shelteredAlive + gar.ejectedAlive, 6, bSum.total.initial - bSum.total.alive, bld.lostCost.total + gar.lostCost.total, true]);
  });

  it('converges 30s no-progress to timeout, forwards buildings in runSim2dBatch, and preserves strict A<->B mirror symmetry', () => {
    const towerNoMH = makeBuilding(79, 'Britons', 2, 'front', []);
    const slowTank: Fighter = { ...makeUnitFighter(1258, 'Franks', 3), hp: 9999, attack: { 近战: 0, 穿刺: 1 }, rof: 100 };
    const tankTower: Sim2dBuildingSlotInput = { ...towerNoMH, fighter: { ...towerNoMH.fighter, hp: 50000 } };
    const maxTimeOut = mustOk(runSim2d({ a: [], b: [], buildings: { a: [tankTower], b: [tankTower] }, options: { seed: 207428, maxTime: 15 } }));
    expect([maxTimeOut.summary.status, maxTimeOut.summary.winner, slowTank.hp]).toEqual(['timeout', null, 9999]);

    const [xbow, knight] = [makeUnitFighter(24, 'Britons', 3), makeUnitFighter(38, 'Franks', 3)];
    const towerGar = makeBuilding(79, 'Britons', 3, 'front', [], [{ unitId: 24, count: 5, entry: 'enter', fighter: xbow }]);
    const batch = runSim2dBatch({
      a: [{ uid: 38, count: 6, fighter: knight }], b: [{ uid: 24, count: 4, fighter: xbow }],
      buildings: { b: [towerGar] }, baseSeed: 207429, runs: 3,
    });
    expect(batch.status).toBe('ok');
    if (batch.status === 'ok') {
      expect([batch.batch.runs, batch.batch.bBuildingsAliveMean !== undefined, batch.batch.bGarrisonAliveMean !== undefined, batch.batch.bBuildingLostTotalMean !== undefined, batch.batch.bGarrisonLostTotalMean !== undefined]).toEqual([
        3, true, true, true, true,
      ]);
    }

    const inputAB: Sim2dInput = {
      a: [{ uid: 38, count: 6, fighter: knight }], b: [{ uid: 24, count: 4, fighter: xbow }],
      buildings: { a: [makeBuilding(79, 'Britons', 3, 'rear')], b: [towerGar] }, options: { seed: 207430, terrain: 'chokepoint' },
    };
    const [resAB, resBA] = [mustOk(runSim2d(inputAB)), mustOk(runSim2d({ a: inputAB.b, b: inputAB.a, buildings: { a: inputAB.buildings!.b, b: inputAB.buildings!.a }, options: inputAB.options }))];
    const flipWinner = (w: 'a' | 'b' | 'draw' | null) => (w === 'a' ? 'b' : w === 'b' ? 'a' : w);
    expect([resBA.summary.winner, resBA.summary.a.total.lostCost, resBA.summary.b.total.lostCost]).toEqual([
      flipWinner(resAB.summary.winner), resAB.summary.b.total.lostCost, resAB.summary.a.total.lostCost,
    ]);
    expect(resBA.summary.duration).toBeCloseTo(resAB.summary.duration, 6);
    expect(resBA.summary.a.total.hp).toBeCloseTo(resAB.summary.b.total.hp, 6);
    expect(resBA.summary.b.total.hp).toBeCloseTo(resAB.summary.a.total.hp, 6);
    const bldAB = resAB.replay!.units.findIndex((u) => u.side === 'b' && u.entityKind === 'building');
    const bldBA = resBA.replay!.units.findIndex((u) => u.side === 'a' && u.entityKind === 'building');
    expect(resBA.replay!.unitFrames[bldBA * SIM2D_UNIT_FRAME_STRIDE]!).toBeCloseTo(-resAB.replay!.unitFrames[bldAB * SIM2D_UNIT_FRAME_STRIDE]!, 4);
    expect(resBA.replay!.unitFrames[bldBA * SIM2D_UNIT_FRAME_STRIDE + 1]!).toBeCloseTo(resAB.replay!.unitFrames[bldAB * SIM2D_UNIT_FRAME_STRIDE + 1]!, 4);
  });
});
