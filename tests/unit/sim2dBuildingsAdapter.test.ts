import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CORE } from '../../src/data/core';
import treesRaw from '../../data/game/trees.json';
import type { Trees } from '../../src/domain/types';
import { fighterFrom, type Fighter } from '../../src/domain/duelFighter';
import { totalDamage } from '../../src/domain/damageCore';
import { damageByClass } from '../../src/domain/duelFighter';
import { simulate } from '../../src/domain/simulator';
import { calculateSiege } from '../../src/domain/siege';
import { GENERAL_GARRISON_DATA, type GeneralGarrisonContext, type GeneralGarrisonData } from '../../src/domain/garrison/types';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { runSim2d, SIM2D_DEFENSE_BUILDING_IDS, type Sim2dInput } from '../../src/domain/sim2d';

const trees = treesRaw as unknown as Trees;
const gCtx: GeneralGarrisonContext = { core: CORE, trees };
const techByEn = Object.fromEntries(CORE.techs.map((t) => [t.en, t]));
const simCtx = { techs: CORE.techs, techByEn, trees };

function makeUnitFighter(uid: number, civ: string, age: number, techIds: readonly number[] = []): Fighter {
  const u = CORE.unitById[uid]!;
  const stats = simulate(simCtx, u, civ, age, new Set(techIds), new Set());
  return fighterFrom(u, stats);
}

describe('Issue 2074: sim2dBuildingAdapter, 9 defense buildings, siege parity & zero-building regression', () => {
  it('compiles all 9 defense buildings (empty & full garrison) with full armor classes & valid preview', () => {
    const cases: Array<{ bid: number; civ: string; age: number; garUid: number; garEntry: 'enter' | 'deposit'; garCount: number }> = [
      { bid: 79, civ: 'Britons', age: 2, garUid: 4, garEntry: 'enter', garCount: 5 },
      { bid: 234, civ: 'Britons', age: 3, garUid: 24, garEntry: 'enter', garCount: 5 },
      { bid: 235, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter', garCount: 5 },
      { bid: 82, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter', garCount: 20 },
      { bid: 109, civ: 'Britons', age: 3, garUid: 83, garEntry: 'enter', garCount: 15 },
      { bid: 236, civ: 'Turks', age: 4, garUid: 5, garEntry: 'enter', garCount: 5 },
      { bid: 1665, civ: 'Sicilians', age: 4, garUid: 1659, garEntry: 'enter', garCount: 10 },
      { bid: 1251, civ: 'Bulgarians', age: 4, garUid: 4, garEntry: 'enter', garCount: 20 },
      { bid: 1806, civ: 'Georgians', age: 3, garUid: 285, garEntry: 'deposit', garCount: 5 },
    ];
    expect(cases.map((c) => c.bid)).toEqual([...SIM2D_DEFENSE_BUILDING_IDS]);

    for (const c of cases) {
      const emptyRes = compileSim2dBuildingSlot(gCtx, {
        civ: c.civ,
        age: c.age,
        buildingId: c.bid,
        placement: 'front',
        selectedTechIds: [],
      });
      expect(emptyRes.ok, `empty ${c.bid}: ${emptyRes.errors.join(';')}`).toBe(true);
      const b = CORE.buildingById[c.bid]!;
      expect(emptyRes.slot!.fighter.hp).toBeGreaterThan(0);
      expect(emptyRes.slot!.fighter.armor['所有建筑']).toBe(b.barm);
      expect(emptyRes.slot!.fighter.armor['标准建筑']).toBe(0);
      expect(emptyRes.slot!.fighter.contact?.speed).toBe(0);
      expect(emptyRes.slot!.fighter.contact?.radiusX).toBe(b.collisionRadiusX);
      expect(emptyRes.slot!.fighter.contact?.outlineRadiusX).toBe(b.outlineRadiusX);
      expect(emptyRes.slot!.capacity).toBeGreaterThan(0);

      const fullRes = compileSim2dBuildingSlot(gCtx, {
        civ: c.civ,
        age: c.age,
        buildingId: c.bid,
        placement: 'middle',
        selectedTechIds: [],
        garrison: [
          {
            unitId: c.garUid,
            count: c.garCount,
            entry: c.garEntry,
            ...(c.garEntry === 'enter' ? { fighter: makeUnitFighter(c.garUid, c.civ, c.age) } : {}),
          },
        ],
      });
      expect(fullRes.ok, `full ${c.bid}: ${fullRes.errors.join(';')}`).toBe(true);
      expect(fullRes.preview!.usedSlots).toBe(c.garCount);
      if (c.garEntry === 'deposit') {
        expect(fullRes.slot!.relicCount).toBe(c.garCount);
        expect(fullRes.slot!.garrison).toBeUndefined();
        expect(fullRes.preview!.secondaryShots).toBeGreaterThan(0);
      } else {
        expect(fullRes.preview!.combatGarrisonCount).toBe(c.garCount);
        expect(fullRes.preview!.totalProjectiles).toBeGreaterThanOrEqual(emptyRes.preview!.totalProjectiles);
      }
    }
  });

  it('fails closed when explainGeneralGarrison returns totalProjectiles === null', () => {
    const brokenData: GeneralGarrisonData = {
      ...GENERAL_GARRISON_DATA,
      units: {
        ...GENERAL_GARRISON_DATA.units,
        '79': { ...GENERAL_GARRISON_DATA.units['79']!, max: Number.NaN },
      },
    };
    const res = compileSim2dBuildingSlot(
      gCtx,
      { civ: 'Britons', age: 2, buildingId: 79, placement: 'front', selectedTechIds: [] },
      brokenData,
    );
    expect(res.ok).toBe(false);
    expect(res.slot).toBeUndefined();
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('matches calculateSiege per-hit damage with exact 0 error across rams, trebs, BBC, infantry+arson & Citadels bdr=0.25', () => {
    const techCtx = { techs: CORE.techs, trees };
    const matrix: Array<{
      attUid: number;
      attCiv: string;
      attAge: 3 | 4;
      attTechs: number[];
      bid: number;
      defCiv: string;
      defAge: 3 | 4;
      defTechs: number[];
    }> = [
      { attUid: 1258, attCiv: 'Franks', attAge: 3, attTechs: [], bid: 82, defCiv: 'Britons', defAge: 3, defTechs: [] },
      { attUid: 1258, attCiv: 'Franks', attAge: 4, attTechs: [], bid: 82, defCiv: 'Spanish', defAge: 4, defTechs: [50, 51] },
      { attUid: 331, attCiv: 'Britons', attAge: 4, attTechs: [], bid: 82, defCiv: 'Persians', defAge: 4, defTechs: [7, 50, 51] },
      { attUid: 36, attCiv: 'Turks', attAge: 4, attTechs: [], bid: 236, defCiv: 'Turks', defAge: 4, defTechs: [50, 51] },
      { attUid: 1258, attCiv: 'Franks', attAge: 3, attTechs: [], bid: 79, defCiv: 'Spanish', defAge: 3, defTechs: [50] },
    ];

    for (const m of matrix) {
      const attUnit = CORE.unitById[m.attUid]!;
      const bld = CORE.buildingById[m.bid]!;
      const armorTechIds = m.defTechs.filter((id) => id === 50 || id === 51);
      const siegeRes = calculateSiege(attUnit, bld, 1, m.attCiv, armorTechIds, m.attTechs, techCtx, m.defAge, m.attAge, m.defCiv);
      if (!siegeRes.verified) throw new Error(`siege ${m.attUid} vs ${m.bid}: ${siegeRes.reason}`);

      const compiled = compileSim2dBuildingSlot(gCtx, {
        civ: m.defCiv,
        age: m.defAge,
        buildingId: m.bid,
        placement: 'front',
        selectedTechIds: m.defTechs,
      });
      expect(compiled.ok).toBe(true);
      const attFighter = makeUnitFighter(m.attUid, m.attCiv, m.attAge, m.attTechs);
      const sim2dHit = totalDamage(damageByClass(attFighter, compiled.slot!.fighter));
      if (m.defCiv === 'Persians' && m.defTechs.includes(7)) {
        expect(compiled.slot!.fighter.bonusDamageResistance).toBeCloseTo(0.25, 6);
        const noCitadels = compileSim2dBuildingSlot(gCtx, {
          civ: m.defCiv,
          age: m.defAge,
          buildingId: m.bid,
          placement: 'front',
          selectedTechIds: armorTechIds,
        });
        const noCitHit = totalDamage(damageByClass(attFighter, noCitadels.slot!.fighter));
        expect(noCitHit).toBe(siegeRes.damage);
        expect(sim2dHit).toBeLessThan(noCitHit);
      } else {
        expect(sim2dHit).toBe(siegeRes.damage);
      }
    }

    // Verify Infantry + Arson (602) adds exact +2 standard-building bonus damage on Watch Tower
    const champBase = makeUnitFighter(567, 'Franks', 4, []);
    const champArson = makeUnitFighter(567, 'Franks', 4, [602]);
    const watchTower = compileSim2dBuildingSlot(gCtx, { civ: 'Spanish', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [50] }).slot!;
    expect(totalDamage(damageByClass(champArson, watchTower.fighter)) - totalDamage(damageByClass(champBase, watchTower.fighter))).toBe(2);
  });

  it('preserves bitwise zero-regression when buildings are omitted vs empty', () => {
    const knight = makeUnitFighter(38, 'Franks', 3);
    const xbow = makeUnitFighter(24, 'Britons', 3);
    const baseInput: Sim2dInput = {
      a: [{ uid: 38, count: 10, fighter: knight }],
      b: [{ uid: 24, count: 15, fighter: xbow }],
      options: { seed: 207401, elevation: 'a', formation: 'staggered', terrain: 'chokepoint' },
    };
    const r1 = runSim2d(baseInput);
    const r2 = runSim2d({ ...baseInput, buildings: {} });
    expect(r1.status).toBe('ok');
    expect(r2.status).toBe('ok');
    if (r1.status !== 'ok' || r2.status !== 'ok') return;

    expect(r1.summary.a.buildings).toBeUndefined();
    expect(r1.summary.a.garrison).toBeUndefined();
    expect(r1.summary.b.buildings).toBeUndefined();
    expect(r1.summary.b.garrison).toBeUndefined();
    expect({ ...r1.summary, computeMs: 0 }).toEqual({ ...r2.summary, computeMs: 0 });
    expect(r1.replay?.frameCount).toBe(r2.replay?.frameCount);
    expect(Array.from(r1.replay!.unitFrames)).toEqual(Array.from(r2.replay!.unitFrames));
    expect(Array.from(r1.replay!.rowHp)).toEqual(Array.from(r2.replay!.rowHp));
  });

  it('enforces domain purity: zero React/CORE/DAT/garrison imports inside src/domain/sim2d and zero static CORE in adapter', () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...walk(full));
        else if (full.endsWith('.ts')) out.push(full);
      }
      return out;
    };
    const sim2dFiles = walk(join(process.cwd(), 'src/domain/sim2d'));
    const forbidden = [
      /from\s+['"]react['"]/,
      /from\s+['"][^'"]*data\/core/,
      /from\s+['"][^'"]*datEffects/,
      /from\s+['"][^'"]*garrison\//,
      /from\s+['"][^'"]*data\/game\/.*\.json/,
    ];
    for (const file of sim2dFiles) {
      const content = readFileSync(file, 'utf8');
      for (const rx of forbidden) {
        expect(rx.test(content), `Forbidden import ${rx} in ${file}`).toBe(false);
      }
    }
    const adapterContent = readFileSync(join(process.cwd(), 'src/domain/sim2dBuildingAdapter.ts'), 'utf8');
    expect(/from\s+['"][^'"]*data\/core/.test(adapterContent)).toBe(false);
    expect(/from\s+['"]react['"]/.test(adapterContent)).toBe(false);
  });
});
