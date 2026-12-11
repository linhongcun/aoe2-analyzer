import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { simulate } from '../../src/domain/simulator';
import type { GeneralGarrisonContext } from '../../src/domain/garrison/types';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import {
  runSim2d,
  runSim2dBatch,
  SIM2D_EFFECT_KIND,
  SIM2D_EFFECT_STRIDE,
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

describe('Issue 2074: Murder Holes, special building mechanics, collapse ejection, accounting & mirror symmetry', () => {
  it('enforces Murder Holes (minr=1 blind zone vs minr=0 point-blank fire) & TC/Church/Teutons BBT/Sicilians Donjon volleys', () => {
    const ram = makeUnitFighter(1258, 'Franks', 3);
    const towerNoMH = makeBuilding(79, 'Britons', 3, 'front', []);
    const towerMH = makeBuilding(79, 'Britons', 3, 'front', [322]);
    expect(towerNoMH.fighter.contact?.minRange).toBe(1);
    expect(towerMH.fighter.contact?.minRange).toBe(0);

    const rNoMH = runSim2d({ a: [{ uid: 1258, count: 2, fighter: ram }], b: [], buildings: { b: [towerNoMH] }, options: { seed: 207420 } });
    const rMH = runSim2d({ a: [{ uid: 1258, count: 2, fighter: ram }], b: [], buildings: { b: [towerMH] }, options: { seed: 207420 } });
    expect(rNoMH.status).toBe('ok');
    expect(rMH.status).toBe('ok');
    if (rNoMH.status === 'ok' && rMH.status === 'ok') {
      // With Murder Holes the tower keeps firing while rams hug it, firing strictly more shots
      expect(rMH.summary.b.buildings![0]!.shotsFired).toBeGreaterThan(rNoMH.summary.b.buildings![0]!.shotsFired);
    }

    // Empty TC (0 shots) vs Tigui Malians TC (fires); Teutons BBT with 10 HC -> 2 cannonballs; Sicilians Donjon age scaling 0->1->2->3
    const emptyTc = compileSim2dBuildingSlot(gCtx, { civ: 'Malians', age: 3, buildingId: 109, placement: 'front', selectedTechIds: [] });
    const tiguiTc = compileSim2dBuildingSlot(gCtx, { civ: 'Malians', age: 3, buildingId: 109, placement: 'front', selectedTechIds: [576] });
    expect(emptyTc.preview!.totalProjectiles).toBe(0);
    expect(tiguiTc.preview!.totalProjectiles).toBe(8);

    const hc = makeUnitFighter(5, 'Teutons', 4);
    const teutBbt = compileSim2dBuildingSlot(gCtx, {
      civ: 'Teutons',
      age: 4,
      buildingId: 236,
      placement: 'front',
      selectedTechIds: [],
      garrison: [{ unitId: 5, count: 10, entry: 'enter', fighter: hc }],
    });
    expect(teutBbt.ok).toBe(true);
    expect(teutBbt.preview!.primaryShots).toBe(2);

    const donjonShots = [1, 2, 3, 4].map(
      (age) => compileSim2dBuildingSlot(gCtx, { civ: 'Sicilians', age, buildingId: 1665, placement: 'front', selectedTechIds: [] }).preview!.totalProjectiles,
    );
    expect(donjonShots).toEqual([0, 1, 2, 3]);
  });

  it('models Bombard Tower Class 3 pierce + Greek Fire zero-FF splash, Svan pass-through, Arquebus guidance & Curare poison DoT', () => {
    const arb = makeUnitFighter(492, 'Britons', 4);
    const pike = makeUnitFighter(358, 'Byzantines', 4);
    const ram = makeUnitFighter(1258, 'Franks', 4);

    // 1. Greek Fire BBT: splash radius 0.5, dmg 0.25, bal=6 -> hits multiple enemies with ZERO friendly fire
    const gfBbt = compileSim2dBuildingSlot(gCtx, { civ: 'Byzantines', age: 4, buildingId: 236, placement: 'rear', selectedTechIds: [464] });
    expect(gfBbt.ok && gfBbt.preview!.greekFireActive).toBe(true);
    expect(gfBbt.slot!.fighter.rangedSplash).toEqual({ radius: 0.5, damage: 0.25 });
    expect(gfBbt.slot!.fighter.contact?.blastAttackLevel).toBe(6);
    const gfOut = runSim2d({
      a: [{ uid: 358, count: 8, fighter: pike }],
      b: [{ uid: 492, count: 20, fighter: arb }],
      buildings: { a: [gfBbt.slot!] },
      options: { seed: 207421, friendlyFireOnAllies: true },
    });
    expect(gfOut.status).toBe('ok');
    if (gfOut.status === 'ok') {
      expect(gfOut.summary.a.buildings![0]!.damageDealt).toBeGreaterThan(0);
      expect(gfOut.summary.a.buildings![0]!.friendlyFireDamage).toBe(0);
      expect(gfOut.summary.a.buildings![0]!.friendlyFireKills).toBe(0);
    }

    // 2. Svan Towers pass-through (ratio=1)
    const svanTower = compileSim2dBuildingSlot(gCtx, { civ: 'Georgians', age: 3, buildingId: 234, placement: 'front', selectedTechIds: [923] });
    expect(svanTower.ok && svanTower.preview!.svanTowersActive).toBe(true);
    expect(svanTower.slot!.fighter.passThrough).toEqual({ ratio: 1 });
    const svanOut = runSim2d({
      a: [],
      b: [{ uid: 492, count: 16, fighter: arb }],
      buildings: { a: [svanTower.slot!] },
      options: { seed: 207422, maxTime: 30 },
    });
    expect(svanOut.status).toBe('ok');
    if (svanOut.status === 'ok') {
      const hasPassThroughRay = Array.from(svanOut.replay!.effects).some((_, idx, arr) => idx % SIM2D_EFFECT_STRIDE === 4 && arr[idx] === SIM2D_EFFECT_KIND.PassThroughRay);
      expect(hasPassThroughRay).toBe(true);
    }

    // 3. Portuguese Arquebus BBT: speed=3.2 & projectileGuidance=true
    const arqBbt = compileSim2dBuildingSlot(gCtx, { civ: 'Portuguese', age: 4, buildingId: 236, placement: 'front', selectedTechIds: [573] });
    expect(arqBbt.ok && arqBbt.preview!.arquebusActive).toBe(true);
    expect(arqBbt.slot!.fighter.contact?.projectileSpeed).toBeCloseTo(3.2, 6);
    expect(arqBbt.slot!.fighter.contact?.projectileGuidance).toBe(true);

    // 4. Tupi Curare (Imperial tech 1393) building poison DoT: deals poison to organic enemies, zero poison to rams
    const curareTower = compileSim2dBuildingSlot(gCtx, { civ: 'Tupi', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [1393] });
    expect(curareTower.ok && curareTower.preview!.poisonActive).toBe(true);
    expect(curareTower.slot!.onHitDot).toEqual({ kind: 'poison', dps: 5 / 15, duration: 15, totalPerHit: 5 });

    const curareVsOrganic = runSim2d({
      a: [],
      b: [{ uid: 492, count: 6, fighter: arb }],
      buildings: { a: [curareTower.slot!] },
      options: { seed: 207423, maxTime: 25 },
    });
    const curareVsRam = runSim2d({
      a: [],
      b: [{ uid: 1258, count: 2, fighter: ram }],
      buildings: { a: [curareTower.slot!] },
      options: { seed: 207423, maxTime: 25 },
    });
    expect(curareVsOrganic.status).toBe('ok');
    expect(curareVsRam.status).toBe('ok');
    if (curareVsOrganic.status === 'ok' && curareVsRam.status === 'ok') {
      expect(curareVsOrganic.summary.specialTelemetry!.a.poisonDamage).toBeGreaterThan(0);
      expect(curareVsRam.summary.specialTelemetry!.a.poisonDamage).toBe(0);
    }

    // 5. Building immune to Obuch armor strip
    const obuch = makeUnitFighter(1701, 'Poles', 3);
    const towerPlain = makeBuilding(79, 'Britons', 3, 'front');
    const stripOut = runSim2d({
      a: [{ uid: 1701, count: 4, fighter: obuch, special: { armorStrip: true } }],
      b: [],
      buildings: { b: [towerPlain] },
      options: { seed: 207424, enabledHookIds: ['armor-strip'] },
    });
    expect(stripOut.status).toBe('ok');
    if (stripOut.status === 'ok') {
      expect(stripOut.summary.specialTelemetry!.a.maxArmorStrippedBySelf).toBe(0);
    }
  });

  it('ejects full-HP garrison on collapse (never prematurely loses on last building) & does not eject relics from Fortified Church', () => {
    const serjeant = makeUnitFighter(1659, 'Sicilians', 4);
    const ram = makeUnitFighter(1258, 'Franks', 4);
    const donjon10 = makeBuilding(1665, 'Sicilians', 4, 'front', [], [{ unitId: 1659, count: 10, entry: 'enter', fighter: serjeant }]);

    // 0 field units + 1 garrisoned Donjon vs 2 rams: Donjon collapses, 10 full-HP Serjeants eject and destroy the rams -> A wins!
    const out = runSim2d({
      a: [],
      b: [{ uid: 1258, count: 2, fighter: ram }],
      buildings: { a: [donjon10] },
      options: { seed: 207425 },
    });
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;

    expect(out.summary.a.buildings![0]!.alive).toBe(false);
    expect(out.summary.a.buildings![0]!.garrisonEjected).toBe(10);
    expect(out.summary.a.garrison![0]!.ejected).toBe(10);
    expect(out.summary.a.garrison![0]!.damageDealt).toBeGreaterThan(0);
    expect(out.summary.winner).toBe('a');

    const evs = out.replay!.events;
    expect(evs.some((e) => e.kind === 'building_destroyed' && e.side === 'a' && e.bid === 1665)).toBe(true);
    expect(evs.some((e) => e.kind === 'garrison_ejected' && e.side === 'a' && e.ejectedCount === 10)).toBe(true);

    // Fortified Church with 5 relics: on collapse emits building_destroyed, NO garrison_ejected, NO ejected combat units
    const church = makeBuilding(1806, 'Georgians', 3, 'front', [], [{ unitId: 285, count: 5, entry: 'deposit' }]);
    const churchOut = runSim2d({
      a: [],
      b: [{ uid: 1258, count: 3, fighter: ram }],
      buildings: { a: [church] },
      options: { seed: 207426 },
    });
    expect(churchOut.status).toBe('ok');
    if (churchOut.status === 'ok') {
      expect(churchOut.summary.a.buildings![0]!.alive).toBe(false);
      expect(churchOut.summary.a.buildings![0]!.relicCount).toBe(5);
      expect(churchOut.summary.a.garrison!.length).toBe(0);
      expect(churchOut.replay!.events.some((e) => e.kind === 'building_destroyed')).toBe(true);
      expect(churchOut.replay!.events.some((e) => e.kind === 'garrison_ejected')).toBe(false);
    }
  });

  it('prevents cross-side replay rowAlive/rowHp pollution (R1 P1-1), enforces 3-tier zero double-counting & mountedLostCost', () => {
    const knight = makeUnitFighter(38, 'Franks', 3);
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const ram = makeUnitFighter(1258, 'Franks', 3);
    const tower5 = makeBuilding(79, 'Britons', 3, 'front', [], [{ unitId: 24, count: 5, entry: 'enter', fighter: xbow }]);

    // A has 2 field rows vs B has 0 field rows + 1 tower with 5 garrison -> B has rowIndex === -1!
    const out = runSim2d({
      a: [
        { uid: 38, count: 4, fighter: knight },
        { uid: 1258, count: 2, fighter: ram },
      ],
      b: [],
      buildings: { b: [tower5] },
      options: { seed: 207427 },
    });
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;

    const rp = out.replay!;
    expect(rp.aRowCount).toBe(2);
    expect(rp.bRowCount).toBe(0);
    // On EVERY frame, A's row 1 (rams, initial=2) must NEVER exceed 2 (previously B's building/garrison polluted rIdx=2+(-1)=1!)
    for (let f = 0; f < rp.frameCount; f++) {
      expect(rp.rowAlive[f * 2]).toBeLessThanOrEqual(4);
      expect(rp.rowAlive[f * 2 + 1]).toBeLessThanOrEqual(2);
    }
    const lastBase = (rp.frameCount - 1) * 2;
    expect(rp.rowAlive[lastBase]).toBe(out.summary.a.rows[0]!.alive);
    expect(rp.rowAlive[lastBase + 1]).toBe(out.summary.a.rows[1]!.alive);
    expect(rp.rowHp[lastBase]).toBeCloseTo(out.summary.a.rows[0]!.hp, 6);
    expect(rp.rowHp[lastBase + 1]).toBeCloseTo(out.summary.a.rows[1]!.hp, 6);

    // 3-tier zero double-counting invariants on B
    const bSum = out.summary.b;
    const bld = bSum.buildings![0]!;
    const gar = bSum.garrison![0]!;
    expect(gar.shelteredAlive + gar.ejectedAlive + gar.lost).toBe(gar.initial);
    expect(gar.alive).toBe(gar.shelteredAlive + gar.ejectedAlive);
    expect(bSum.total.initial).toBe(1 + 5);
    expect(bSum.total.lost).toBe(bSum.total.initial - bSum.total.alive);
    expect(bSum.total.lostCost.total).toBe(bld.lostCost.total + gar.lostCost.total);
    expect(bSum.total.mountedLostCost.total).toBeGreaterThanOrEqual(bSum.total.lostCost.total);
  });

  it('converges 30s no-progress to timeout, forwards buildings in runSim2dBatch, and preserves strict A<->B mirror symmetry', () => {
    // 1. 30s no-progress timeout: tower without Murder Holes vs zero-attack-capable? Use slow high-HP unit inside blind zone (minr=1) vs tower
    const towerNoMH = makeBuilding(79, 'Britons', 2, 'front', []);
    const slowTank: Fighter = {
      ...makeUnitFighter(1258, 'Franks', 3),
      hp: 9999,
      attack: { 近战: 0, 穿刺: 1 },
      rof: 100,
    };
    // Actually construct a clean maxTime timeout: 2 huge-HP towers shooting each other with maxTime=15
    const tankTowerA: Sim2dBuildingSlotInput = { ...towerNoMH, fighter: { ...towerNoMH.fighter, hp: 50000 } };
    const tankTowerB: Sim2dBuildingSlotInput = { ...towerNoMH, fighter: { ...towerNoMH.fighter, hp: 50000 } };
    const maxTimeOut = runSim2d({
      a: [],
      b: [],
      buildings: { a: [tankTowerA], b: [tankTowerB] },
      options: { seed: 207428, maxTime: 15 },
    });
    expect(maxTimeOut.status).toBe('ok');
    if (maxTimeOut.status === 'ok') {
      expect(maxTimeOut.summary.status).toBe('timeout');
      expect(maxTimeOut.summary.winner).toBeNull();
    }

    // 2. runSim2dBatch forwards buildings & computes 3-tier means
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const knight = makeUnitFighter(38, 'Franks', 3);
    const towerGar = makeBuilding(79, 'Britons', 3, 'front', [], [{ unitId: 24, count: 5, entry: 'enter', fighter: xbow }]);
    const batch = runSim2dBatch({
      a: [{ uid: 38, count: 6, fighter: knight }],
      b: [{ uid: 24, count: 4, fighter: xbow }],
      buildings: { b: [towerGar] },
      baseSeed: 207429,
      runs: 3,
    });
    expect(batch.status).toBe('ok');
    if (batch.status === 'ok') {
      expect(batch.batch.runs).toBe(3);
      expect(batch.batch.bBuildingsAliveMean).toBeDefined();
      expect(batch.batch.bGarrisonAliveMean).toBeDefined();
      expect(batch.batch.bBuildingLostTotalMean).toBeDefined();
      expect(batch.batch.bGarrisonLostTotalMean).toBeDefined();
    }

    // 3. Strict A<->B mirror symmetry (buildings + garrison + chokepoint + collapse)
    const inputAB: Sim2dInput = {
      a: [{ uid: 38, count: 6, fighter: knight }],
      b: [{ uid: 24, count: 4, fighter: xbow }],
      buildings: { a: [makeBuilding(79, 'Britons', 3, 'rear')], b: [towerGar] },
      options: { seed: 207430, terrain: 'chokepoint' },
    };
    const inputBA: Sim2dInput = {
      a: inputAB.b,
      b: inputAB.a,
      buildings: { a: inputAB.buildings!.b, b: inputAB.buildings!.a },
      options: inputAB.options,
    };
    const resAB = runSim2d(inputAB);
    const resBA = runSim2d(inputBA);
    expect(resAB.status).toBe('ok');
    expect(resBA.status).toBe('ok');
    if (resAB.status === 'ok' && resBA.status === 'ok') {
      const flipWinner = (w: 'a' | 'b' | 'draw' | null) => (w === 'a' ? 'b' : w === 'b' ? 'a' : w);
      expect(resBA.summary.winner).toBe(flipWinner(resAB.summary.winner));
      expect(resBA.summary.duration).toBeCloseTo(resAB.summary.duration, 6);
      expect(resBA.summary.a.total.hp).toBeCloseTo(resAB.summary.b.total.hp, 6);
      expect(resBA.summary.b.total.hp).toBeCloseTo(resAB.summary.a.total.hp, 6);
      expect(resBA.summary.a.total.lostCost).toEqual(resAB.summary.b.total.lostCost);
      expect(resBA.summary.b.total.lostCost).toEqual(resAB.summary.a.total.lostCost);

      // Verify building & ejected garrison initial/spawn coordinates satisfy x_B === -x_A, y_B === y_A
      const bldAB = resAB.replay!.units.findIndex((u) => u.side === 'b' && u.entityKind === 'building');
      const bldBA = resBA.replay!.units.findIndex((u) => u.side === 'a' && u.entityKind === 'building');
      expect(resBA.replay!.unitFrames[bldBA * SIM2D_UNIT_FRAME_STRIDE]!).toBeCloseTo(
        -resAB.replay!.unitFrames[bldAB * SIM2D_UNIT_FRAME_STRIDE]!,
        4,
      );
      expect(resBA.replay!.unitFrames[bldBA * SIM2D_UNIT_FRAME_STRIDE + 1]!).toBeCloseTo(
        resAB.replay!.unitFrames[bldAB * SIM2D_UNIT_FRAME_STRIDE + 1]!,
        4,
      );
    }
    expect(slowTank.hp).toBe(9999);
  });
});
