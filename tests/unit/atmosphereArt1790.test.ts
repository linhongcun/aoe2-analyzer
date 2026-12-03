import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import buildingsJson from '../../data/game/buildings.json';
import techsJson from '../../data/game/techs.json';
import unitsJson from '../../data/game/units.json';
import type { Building, Tech, Unit } from '../../src/domain/types';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { buildingAtmosphereArt, techAtmosphereArt, unitAtmosphereArt } from '../../src/shared/utils/atmosphereArt';

const units = unitsJson as Unit[];
const buildings = buildingsJson as Building[];
const techs = techsJson as Tech[];
const files = new Set([
  'unit-archer.webp',
  'unit-cavalry.webp',
  'unit-infantry.webp',
  'unit-siege.webp',
  'unit-naval.webp',
  'building-fortress.webp',
  'building-economy.webp',
  'tech-research.webp',
]);

describe('issue 1790 atmosphere art deterministic catalog mapping', () => {
  it('covers all 248 units with the exact deterministic census', () => {
    expect(units).toHaveLength(248);
    const counts = new Map<string, number>();
    for (const unit of units) {
      const mapped = unitAtmosphereArt(unit);
      expect(files.has(mapped.file)).toBe(true);
      expect(mapped).toMatchObject({ width: 1280, height: 720 });
      counts.set(mapped.file, (counts.get(mapped.file) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      'unit-naval.webp': 28,
      'unit-siege.webp': 25,
      'unit-cavalry.webp': 86,
      'unit-archer.webp': 29,
      'unit-infantry.webp': 76,
      'building-economy.webp': 3,
      'tech-research.webp': 1,
    });
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(248);
  });

  it('covers all 7 subforms through the complete projected Unit contract', () => {
    const owners = units.filter((u) => u.form);
    expect(owners).toHaveLength(7);
    for (const owner of owners) {
      const projected = projectSubformUnit(owner, owner.form!);
      expect(files.has(unitAtmosphereArt(projected).file)).toBe(true);
    }
    const dismount = owners.find((u) => u.id === 1225)!;
    expect(unitAtmosphereArt(dismount).file).toBe('unit-cavalry.webp');
    expect(unitAtmosphereArt(projectSubformUnit(dismount, dismount.form!)).file).toBe('unit-infantry.webp');
  });

  it('covers all 38 buildings and all 199 technologies', () => {
    expect(buildings).toHaveLength(38);
    const buildingCounts = new Map<string, number>();
    for (const building of buildings) {
      const mapped = buildingAtmosphereArt(building);
      expect(files.has(mapped.file)).toBe(true);
      buildingCounts.set(mapped.file, (buildingCounts.get(mapped.file) ?? 0) + 1);
    }
    expect(Object.fromEntries(buildingCounts)).toEqual({ 'building-fortress.webp': 20, 'building-economy.webp': 18 });
    expect(techs).toHaveLength(199);
    expect(techAtmosphereArt()).toEqual({ file: 'tech-research.webp', width: 1280, height: 720 });
  });

  it('keeps fixed representative samples and the module free of core-data dependencies', () => {
    const unit = (id: number) => units.find((u) => u.id === id)!;
    const building = (id: number) => buildings.find((b) => b.id === id)!;
    expect(unitAtmosphereArt(unit(8)).file).toBe('unit-archer.webp');
    expect(unitAtmosphereArt(unit(1252) ?? unit(1225)).file).toBeTruthy();
    expect(unitAtmosphereArt(unit(1225)).file).toBe('unit-cavalry.webp');
    expect(buildingAtmosphereArt(building(82)).file).toBe('building-fortress.webp');
    expect(buildingAtmosphereArt(building(84)).file).toBe('building-economy.webp');
    const source = readFileSync('src/shared/utils/atmosphereArt.ts', 'utf8');
    expect(source).not.toMatch(/src\/data\/core|data\/game\/|\.json['"]/);
    expect(source).not.toMatch(/from ['"]react/);
  });
});
