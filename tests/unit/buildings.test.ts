import { describe, expect, it } from 'vitest';
import raw from '../../data/game/buildings.json';
import { buildingDlc, buildingType } from '../../src/domain/buildings';
import { buildLinker, linkify } from '../../src/domain/linker';
import type { Building } from '../../src/domain/types';
import validateBuildings from '../../src/content/schema/compiled/buildings.mjs';
import { techs, units } from './helpers';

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
    expect(pairs(82)).toEqual([[26, 0], [21, 0], [11, 8], [4, 8], [3, 11], [31, 8]]);
    expect([byId(117).ma, byId(117).pa, byId(117).barm]).toEqual([8, 10, 16]);
    expect(pairs(117)).toEqual([[21, 0], [11, 16], [4, 8], [3, 10], [13, 0], [22, 0], [31, 8]]);
    expect(pairs(70)).toContainEqual([4, -2]);
    expect(pairs(276)).toContainEqual([0, 0]);
  });
  it('validates optional armour rows in the compiled building schema', () => {
    const legacyBuilding = { ...raw[0] } as Record<string, unknown>;
    delete legacyBuilding.armours;
    expect(validateBuildings([legacyBuilding])).toBe(true);
    expect(validateBuildings([{ ...legacyBuilding, armours: [{ classId: 3, amount: 0 }] }])).toBe(true);
    for (const classId of [-1, 0.5, true])
      expect(validateBuildings([{ ...legacyBuilding, armours: [{ classId, amount: 0 }] }])).toBe(false);
    expect(validateBuildings([{ ...legacyBuilding, armours: [{ classId: 3 }] }])).toBe(false);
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
});
