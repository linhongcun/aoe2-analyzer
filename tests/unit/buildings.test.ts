import { describe, expect, it } from 'vitest';
import raw from '../../data/game/buildings.json';
import { buildingDlc, buildingType } from '../../src/domain/buildings';
import { buildLinker, linkify } from '../../src/domain/linker';
import type { Building } from '../../src/domain/types';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { techById, techs, trees, units } from './helpers';

const bs = (raw as unknown as Omit<Building, 'dlc' | 'type'>[]).map((b) => ({ ...b, dlc: buildingDlc(b), type: buildingType(b.en) })) as Building[];
const by = (en: string) => bs.find((b) => b.en === en)!;

describe('buildings data', () => {
  it('38 buildings, every one available to at least one civ', () => {
    expect(bs.length).toBe(38);
    bs.forEach((b) => expect(b.civs.length, b.en).toBeGreaterThan(0));
  });
  it('exports complete source-ordered armour rows from the fixed building source', () => {
    expect(bs.every((b) => Array.isArray(b.armours))).toBe(true);
    const rows = bs.flatMap((b) => b.armours ?? []);
    expect(rows).toHaveLength(210);
    const byId = (id: number) => bs.find((b) => b.id === id)!;
    const pairs = (id: number) => (byId(id).armours ?? []).map(({ classId, amount }) => [classId, amount]);
    expect([byId(82).ma, byId(82).pa, byId(82).barm]).toEqual([8, 11, 8]);
    expect(pairs(82)).toEqual([
      [26, 0],
      [21, 0],
      [11, 8],
      [4, 8],
      [3, 11],
      [31, 8],
    ]);
    expect([byId(117).ma, byId(117).pa, byId(117).barm]).toEqual([8, 10, 16]);
    expect(pairs(117)).toEqual([
      [21, 0],
      [11, 16],
      [4, 8],
      [3, 10],
      [13, 0],
      [22, 0],
      [31, 8],
    ]);
    expect(pairs(70)).toContainEqual([4, -2]);
    expect(pairs(276)).toContainEqual([0, 0]);
  });
  it('validates optional armour rows in the build-time building schema', () => {
    const legacyBuilding = { ...raw[0] } as Record<string, unknown>;
    delete legacyBuilding.armours;
    expect(validateDocument('data/game/buildings.json', [legacyBuilding]).valid).toBe(true);
    expect(validateDocument('data/game/buildings.json', [{ ...legacyBuilding, armours: [{ classId: 3, amount: 0 }] }]).valid).toBe(true);
    for (const classId of [-1, 0.5, true])
      expect(validateDocument('data/game/buildings.json', [{ ...legacyBuilding, armours: [{ classId, amount: 0 }] }]).valid).toBe(false);
    expect(validateDocument('data/game/buildings.json', [{ ...legacyBuilding, armours: [{ classId: 3 }] }]).valid).toBe(false);
  });
  it('exports 9 core land defense building .dat physics & projectile fields and validates schema dependentRequired', () => {
    const byId = (id: number) => bs.find((b) => b.id === id)!;
    const expected: Record<
      number,
      {
        col: number;
        out: number;
        p0?: [number, number];
        p1?: { id: number; speed: number; atks: [number, number][] };
        blastDamage: number;
        blastAttackLevel: number;
      }
    > = {
      79: { col: 0.5, out: 0.75, p0: [504, 7], p1: { id: 505, speed: 7, atks: [[16, 5], [3, 5], [13, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 3 },
      234: { col: 0.5, out: 0.75, p0: [504, 7], p1: { id: 505, speed: 7, atks: [[16, 5], [3, 5], [13, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 3 },
      235: { col: 0.5, out: 0.75, p0: [504, 7], p1: { id: 505, speed: 7, atks: [[16, 5], [3, 5], [13, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
      82: { col: 2, out: 2, p0: [746, 7], p1: { id: 746, speed: 7, atks: [[16, 11], [3, 11], [13, 11], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
      109: { col: 2, out: 2, p1: { id: 54, speed: 8, atks: [[11, 5], [16, 5], [3, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
      236: { col: 0.5, out: 0.75, p0: [506, 3], blastDamage: 0.25, blastAttackLevel: 6 },
      1665: { col: 1, out: 1, p0: [504, 7], p1: { id: 505, speed: 7, atks: [[16, 5], [3, 5], [13, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
      1251: { col: 1.5, out: 1.6, p0: [786, 7], p1: { id: 786, speed: 7, atks: [[16, 10], [3, 10], [13, 10], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
      1806: { col: 1.5, out: 1.6, p1: { id: 1548, speed: 8, atks: [[11, 0], [16, 5], [3, 5], [30, 1]] }, blastDamage: 1, blastAttackLevel: 0 },
    };
    for (const [idStr, exp] of Object.entries(expected)) {
      const b = byId(Number(idStr));
      expect([b.collisionRadiusX, b.collisionRadiusY, b.outlineRadiusX, b.outlineRadiusY], idStr).toEqual([exp.col, exp.col, exp.out, exp.out]);
      expect([b.acc, b.accuracyDispersion, b.attackDelaySeconds, b.blastDamage, b.blastAttackLevel], idStr).toEqual([
        100,
        0,
        0,
        exp.blastDamage,
        exp.blastAttackLevel,
      ]);
      if (exp.p0) {
        expect([b.projectileId, b.projectileSpeed], idStr).toEqual(exp.p0);
      } else {
        expect(b.projectileId, idStr).toBeUndefined();
        expect(b.projectileSpeed, idStr).toBeUndefined();
      }
      if (exp.p1) {
        expect([b.secondaryProjectile?.id, b.secondaryProjectile?.speed], idStr).toEqual([exp.p1.id, exp.p1.speed]);
        expect(b.secondaryProjectile?.atks.map((r) => [r.classId, r.amount]), idStr).toEqual(exp.p1.atks);
      } else {
        expect(b.secondaryProjectile, idStr).toBeUndefined();
      }
    }
    expect(byId(236).atks?.map((r) => [r.classId, r.amount])).toEqual([
      [16, 40],
      [3, 120],
      [30, 1],
    ]);

    // Schema dependentRequired & secondaryProjectile negative cases
    const base = { ...raw.find((b) => b.id === 79)! } as Record<string, unknown>;
    expect(validateDocument('data/game/buildings.json', [base]).valid).toBe(true);
    for (const dropKey of ['collisionRadiusX', 'collisionRadiusY', 'outlineRadiusX', 'outlineRadiusY', 'projectileId', 'projectileSpeed']) {
      const broken = { ...base };
      delete broken[dropKey];
      expect(validateDocument('data/game/buildings.json', [broken]).valid, dropKey).toBe(false);
    }
    expect(validateDocument('data/game/buildings.json', [{ ...base, secondaryProjectile: { id: 505, speed: 7, atks: [] } }]).valid).toBe(false);
    expect(validateDocument('data/game/buildings.json', [{ ...base, secondaryProjectile: { id: 505, speed: 0, atks: [{ classId: 3, amount: 5 }] } }]).valid).toBe(false);
  });
  it('includes civ-specific buildings', () => {
    for (const n of [
      'Krepost',
      'Donjon',
      'Folwark',
      'Feitoria',
      'Caravanserai',
      'Harbor',
      'Mule Cart',
      'Settlement',
      'Fortified Church',
      'Wonder',
      'Gate',
      'House',
    ])
      expect(by(n), n).toBeTruthy();
  });
  it('Castle stats and contents', () => {
    const c = by('Castle');
    expect([c.hp, c.pa, c.pop]).toEqual([4800, 11, 20]);
    expect(c.civs.length).toBe(56);
    expect(c.units).toContain(units.find((u) => u.en === 'Trebuchet (Packed)')!.id);
  });
  it('availability is per tree data', () => {
    expect(by('Krepost').civs).toEqual(['Bulgarians']);
    expect(by('Feitoria').civs).toEqual(['Portuguese']);
    expect(by('Bombard Tower').civs.length).toBeLessThan(56);
  });
  it('farm availability is the complete pinned 55-civ set and pasture stays Khitans-only', () => {
    expect(by('Farm').civs).toEqual([
      'Armenians',
      'Aztecs',
      'Bengalis',
      'Berbers',
      'Bohemians',
      'Britons',
      'Bulgarians',
      'Burgundians',
      'Burmese',
      'Byzantines',
      'Celts',
      'Chinese',
      'Cumans',
      'Danes',
      'Dravidians',
      'Ethiopians',
      'Franks',
      'Georgians',
      'Goths',
      'Gurjaras',
      'Hindustanis',
      'Huns',
      'Incas',
      'Italians',
      'Japanese',
      'Jurchens',
      'Khmer',
      'Koreans',
      'Lithuanians',
      'Magyars',
      'Malay',
      'Malians',
      'Mapuche',
      'Mayans',
      'Mongols',
      'Muisca',
      'Persians',
      'Poles',
      'Portuguese',
      'Romans',
      'Saracens',
      'Saxons',
      'Shu',
      'Sicilians',
      'Slavs',
      'Spanish',
      'Tatars',
      'Teutons',
      'Tupi',
      'Turks',
      'Varangians',
      'Vietnamese',
      'Vikings',
      'Wei',
      'Wu',
    ]);
    expect(by('Pasture').civs).toEqual(['Khitans']);
  });
  it('DLC tags only where reliable', () => {
    expect(by('Krepost').dlc).toBe(5);
    expect(by('Feitoria').dlc).toBe(3);
    expect(by('Caravanserai').dlc).toBe(8);
    expect(by('Castle').dlc).toBe(0);
    expect(by('Bombard Tower').dlc).toBe(0);
  });
  it('type classification', () => {
    expect([by('Stable').type, by('Mill').type, by('Keep').type, by('University').type]).toEqual(['military', 'economy', 'defense', 'other']);
  });
  it('auto-linker links building names', () => {
    const L = buildLinker(units, techs, bs);
    const s = linkify('在马厩训练', L).find((x) => x.text === '马厩');
    expect(s?.href).toBe('building/101');
  });
  it('all 38 buildings match 56 civ tree u/t grid unions and every tech ID resolves in techs.json (#1917)', () => {
    expect(Object.keys(trees.t)).toHaveLength(56);
    const treeUnits = new Map<number, Set<number>>();
    const treeTechs = new Map<number, Set<number>>();
    for (const buildingsInCiv of Object.values(trees.t)) {
      for (const [buildingId, , , cells] of buildingsInCiv) {
        for (const [, , kind, nodeId] of cells) {
          if (kind === 'u') {
            if (!treeUnits.has(buildingId)) treeUnits.set(buildingId, new Set());
            treeUnits.get(buildingId)!.add(nodeId);
          } else if (kind === 't') {
            if (!treeTechs.has(buildingId)) treeTechs.set(buildingId, new Set());
            treeTechs.get(buildingId)!.add(nodeId);
          }
        }
      }
    }
    const buildingIds = new Set(bs.map((b) => b.id));
    for (const id of [...treeUnits.keys(), ...treeTechs.keys()]) expect(buildingIds.has(id), `building ${id}`).toBe(true);

    let totalTechPairs = 0;
    for (const b of bs) {
      const expectedUnits = [...(treeUnits.get(b.id) ?? [])].sort((a, c) => a - c);
      const expectedTechs = [...(treeTechs.get(b.id) ?? [])].sort((a, c) => a - c);
      expect(b.units, `${b.id} ${b.en} units`).toEqual(expectedUnits);
      expect(b.techs, `${b.id} ${b.en} techs`).toEqual(expectedTechs);
      for (const tid of b.techs) expect(techById[tid], `building ${b.id} tech ${tid}`).toBeTruthy();
      totalTechPairs += b.techs.length;
    }
    expect(totalTechPairs).toBe(230);
  });
  it('locks Dock/Blacksmith/Fish Trap/Harbor/Castle unit-tech separation regressions (#1917)', () => {
    const byId = (id: number) => bs.find((b) => b.id === id)!;
    const dock = byId(45);
    expect(dock.techs).toEqual([34, 35, 65, 906]);
    expect(dock.techs).not.toContain(199);
    expect(dock.techs).not.toContain(1189);
    expect(dock.units).toHaveLength(28);
    expect(dock.units).toContain(21);

    const blacksmith = byId(103);
    expect(blacksmith.techs).toHaveLength(15);
    expect(blacksmith.techs).toContain(199);

    const fishTrap = byId(199);
    expect(fishTrap).toBeTruthy();
    expect(fishTrap.techs).toEqual([]);

    const harbor = byId(1189);
    expect(harbor).toBeTruthy();
    expect(harbor.techs).toEqual([]);

    const castle = byId(82);
    const sharedIds = [11, 440, 692, 755, 757, 1007];
    expect(castle.units.filter((id) => castle.techs.includes(id))).toEqual(sharedIds);
  });
});
