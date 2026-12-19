import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { totalDamage } from '../../src/domain/damageCore';
import { damageByClass } from '../../src/domain/duelFighter';
import { GENERAL_GARRISON_DATA, type GeneralGarrisonData } from '../../src/domain/garrison/types';
import { calculateSiege } from '../../src/domain/siege';
import { runSim2d, SIM2D_DEFENSE_BUILDING_IDS, type Sim2dInput } from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { gCtx, makeUnitFighter, mustOk, TREES } from './helpers/sim2dFixtures';

const DEFENSE_CASES = [
  { bid: 79, civ: 'Britons', age: 2, garUid: 4, garEntry: 'enter' as const, garCount: 5 },
  { bid: 234, civ: 'Britons', age: 3, garUid: 24, garEntry: 'enter' as const, garCount: 5 },
  { bid: 235, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter' as const, garCount: 5 },
  { bid: 82, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter' as const, garCount: 20 },
  { bid: 109, civ: 'Britons', age: 3, garUid: 83, garEntry: 'enter' as const, garCount: 15 },
  { bid: 236, civ: 'Turks', age: 4, garUid: 5, garEntry: 'enter' as const, garCount: 5 },
  { bid: 1665, civ: 'Sicilians', age: 4, garUid: 1659, garEntry: 'enter' as const, garCount: 10 },
  { bid: 1251, civ: 'Bulgarians', age: 4, garUid: 4, garEntry: 'enter' as const, garCount: 20 },
  { bid: 1806, civ: 'Georgians', age: 3, garUid: 285, garEntry: 'deposit' as const, garCount: 5 },
] as const;

const SIEGE_MATRIX = [
  { attUid: 1258, attCiv: 'Franks', attAge: 3 as const, attTechs: [] as number[], bid: 82, defCiv: 'Britons', defAge: 3 as const, defTechs: [] as number[] },
  { attUid: 1258, attCiv: 'Franks', attAge: 4 as const, attTechs: [] as number[], bid: 82, defCiv: 'Spanish', defAge: 4 as const, defTechs: [50, 51] },
  { attUid: 331, attCiv: 'Britons', attAge: 4 as const, attTechs: [] as number[], bid: 82, defCiv: 'Persians', defAge: 4 as const, defTechs: [7, 50, 51] },
  { attUid: 36, attCiv: 'Turks', attAge: 4 as const, attTechs: [] as number[], bid: 236, defCiv: 'Turks', defAge: 4 as const, defTechs: [50, 51] },
  { attUid: 1258, attCiv: 'Franks', attAge: 3 as const, attTechs: [] as number[], bid: 79, defCiv: 'Spanish', defAge: 3 as const, defTechs: [50] },
] as const;

describe('sim2dBuildingAdapter, 9 defense buildings, siege parity & zero-building regression', () => {
  it('covers all SIM2D_DEFENSE_BUILDING_IDS', () => {
    expect(DEFENSE_CASES.map((c) => c.bid)).toEqual([...SIM2D_DEFENSE_BUILDING_IDS]);
  });

  it.each(DEFENSE_CASES)('compiles defense building $bid ($civ age $age) empty & full garrison', (c) => {
    const emptyRes = compileSim2dBuildingSlot(gCtx, { civ: c.civ, age: c.age, buildingId: c.bid, placement: 'front', selectedTechIds: [] });
    expect(emptyRes.ok, `empty ${c.bid}: ${emptyRes.errors.join(';')}`).toBe(true);
    const b = CORE.buildingById[c.bid]!;
    expect([
      emptyRes.slot!.fighter.hp > 0, emptyRes.slot!.fighter.armor['所有建筑'], emptyRes.slot!.fighter.armor['标准建筑'],
      emptyRes.slot!.fighter.contact?.speed, emptyRes.slot!.fighter.contact?.radiusX, emptyRes.slot!.fighter.contact?.outlineRadiusX,
      emptyRes.slot!.capacity > 0,
    ]).toEqual([true, b.barm, 0, 0, b.collisionRadiusX, b.outlineRadiusX, true]);

    const fullRes = compileSim2dBuildingSlot(gCtx, {
      civ: c.civ, age: c.age, buildingId: c.bid, placement: 'middle', selectedTechIds: [],
      garrison: [{ unitId: c.garUid, count: c.garCount, entry: c.garEntry, ...(c.garEntry === 'enter' ? { fighter: makeUnitFighter(c.garUid, c.civ, c.age) } : {}) }],
    });
    expect([fullRes.ok, fullRes.preview!.usedSlots], `full ${c.bid}: ${fullRes.errors.join(';')}`).toEqual([true, c.garCount]);
    if (c.garEntry === 'deposit') {
      expect([fullRes.slot!.relicCount, fullRes.slot!.garrison, fullRes.preview!.secondaryShots > 0]).toEqual([c.garCount, undefined, true]);
    } else {
      expect([fullRes.preview!.combatGarrisonCount, fullRes.preview!.totalProjectiles >= emptyRes.preview!.totalProjectiles]).toEqual([c.garCount, true]);
    }
  });

  it('fails closed when explainGeneralGarrison returns totalProjectiles === null', () => {
    const brokenData: GeneralGarrisonData = {
      ...GENERAL_GARRISON_DATA,
      units: { ...GENERAL_GARRISON_DATA.units, '79': { ...GENERAL_GARRISON_DATA.units['79']!, max: Number.NaN } },
    };
    const res = compileSim2dBuildingSlot(gCtx, { civ: 'Britons', age: 2, buildingId: 79, placement: 'front', selectedTechIds: [] }, brokenData);
    expect([res.ok, res.slot, res.errors.length > 0]).toEqual([false, undefined, true]);
  });

  it.each(SIEGE_MATRIX)('matches calculateSiege per-hit damage: $attCiv($attUid) vs $defCiv($bid)', (m) => {
    const armorTechIds = m.defTechs.filter((id) => id === 50 || id === 51);
    const siegeRes = calculateSiege(CORE.unitById[m.attUid]!, CORE.buildingById[m.bid]!, 1, m.attCiv, armorTechIds, m.attTechs, { techs: CORE.techs, trees: TREES }, m.defAge, m.attAge, m.defCiv);
    if (!siegeRes.verified) throw new Error(`siege ${m.attUid} vs ${m.bid}: ${siegeRes.reason}`);

    const compiled = compileSim2dBuildingSlot(gCtx, { civ: m.defCiv, age: m.defAge, buildingId: m.bid, placement: 'front', selectedTechIds: m.defTechs });
    expect(compiled.ok).toBe(true);
    const attFighter = makeUnitFighter(m.attUid, m.attCiv, m.attAge, m.attTechs);
    const sim2dHit = totalDamage(damageByClass(attFighter, compiled.slot!.fighter));
    if (m.defCiv === 'Persians' && m.defTechs.includes(7)) {
      expect(compiled.slot!.fighter.bonusDamageResistance).toBeCloseTo(0.25, 6);
      const noCit = compileSim2dBuildingSlot(gCtx, { civ: m.defCiv, age: m.defAge, buildingId: m.bid, placement: 'front', selectedTechIds: armorTechIds });
      const noCitHit = totalDamage(damageByClass(attFighter, noCit.slot!.fighter));
      expect([noCitHit, sim2dHit < noCitHit]).toEqual([siegeRes.damage, true]);
    } else {
      expect(sim2dHit).toBe(siegeRes.damage);
    }
  });

  it('adds exact +2 Arson bonus damage, preserves zero-building parity & enforces domain purity', () => {
    const watchTower = compileSim2dBuildingSlot(gCtx, { civ: 'Spanish', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [50] }).slot!;
    expect(totalDamage(damageByClass(makeUnitFighter(567, 'Franks', 4, [602]), watchTower.fighter)) - totalDamage(damageByClass(makeUnitFighter(567, 'Franks', 4, []), watchTower.fighter))).toBe(2);

    const baseInput: Sim2dInput = {
      a: [{ uid: 38, count: 10, fighter: makeUnitFighter(38, 'Franks', 3) }],
      b: [{ uid: 24, count: 15, fighter: makeUnitFighter(24, 'Britons', 3) }],
      options: { seed: 207401, elevation: 'a', formation: 'staggered', terrain: 'chokepoint' },
    };
    const [r1, r2] = [mustOk(runSim2d(baseInput)), mustOk(runSim2d({ ...baseInput, buildings: {} }))];
    expect([r1.summary.a.buildings, r1.summary.a.garrison, r1.summary.b.buildings, r1.summary.b.garrison]).toEqual([undefined, undefined, undefined, undefined]);
    expect({ ...r1.summary, computeMs: 0 }).toEqual({ ...r2.summary, computeMs: 0 });
    expect([r1.replay?.frameCount, Array.from(r1.replay!.unitFrames), Array.from(r1.replay!.rowHp)]).toEqual([
      r2.replay?.frameCount, Array.from(r2.replay!.unitFrames), Array.from(r2.replay!.rowHp),
    ]);

    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith('.ts') ? [full] : [];
      });
    const forbidden = [/from\s+['"]react['"]/, /from\s+['"][^'"]*data\/core/, /from\s+['"][^'"]*datEffects/, /from\s+['"][^'"]*garrison\//, /from\s+['"][^'"]*data\/game\/.*\.json/];
    for (const file of walk(join(process.cwd(), 'src/domain/sim2d'))) {
      const content = readFileSync(file, 'utf8');
      for (const rx of forbidden) expect(rx.test(content), `Forbidden import ${rx} in ${file}`).toBe(false);
    }
    const adapterContent = readFileSync(join(process.cwd(), 'src/domain/sim2dBuildingAdapter.ts'), 'utf8');
    expect([/from\s+['"][^'"]*data\/core/.test(adapterContent), /from\s+['"]react['"]/.test(adapterContent)]).toEqual([false, false]);
  });
});
