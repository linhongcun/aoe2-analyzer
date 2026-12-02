import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { calculateGeneralGarrison, readGeneralGarrison, type GeneralGarrisonContext } from '../../src/domain/garrisonGeneral';
import { isSuppressedGarrisonUnit, unitAvailable } from '../../src/domain/garrison/snapshot';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { SECONDARY_GARRISON_PRIMARY, suppressedHerdableIds } from '../../src/domain/garrison/variants';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const garrisonConfig = (civ: string, age: number) => ({ civ, age, techs: [], rows: [] });
const sortedEntries = (map: ReadonlyMap<number, number>) => [...map.entries()].sort((a, b) => a[0] - b[0]);

describe('Issue 1604 independent building garrison calculations', () => {
  it('keeps secondary variant and herdable suppression rules aligned with the garrison domain', () => {
    expect(sortedEntries(SECONDARY_GARRISON_PRIMARY)).toEqual(
      [
        [759, 41],
        [761, 555],
        [886, 755],
        [887, 757],
        [1254, 1225],
        [1255, 1227],
        [1661, 1659],
        [1660, 1658],
        [1786, 93],
        [1787, 358],
        [1788, 359],
      ].sort((a, b) => a[0]! - b[0]!),
    );
    expect([...suppressedHerdableIds(GENERAL_GARRISON_DATA)].sort((a, b) => a - b)).toEqual([1596, 1598, 1600, 1963, 2085, 2087]);

    for (const [secondaryId] of sortedEntries(SECONDARY_GARRISON_PRIMARY)) {
      const allowedAges = new Set<number>();
      for (const civ of civs.map((entry) => entry.en)) {
        for (let age = 1; age <= 4; age++) {
          const config = garrisonConfig(civ, age);
          if (unitAvailable(ctx, secondaryId, config, GENERAL_GARRISON_DATA) && !isSuppressedGarrisonUnit(ctx, secondaryId, config, GENERAL_GARRISON_DATA)) allowedAges.add(age);
        }
      }
      expect([...allowedAges], `secondary ${secondaryId}`).toEqual(secondaryId === 1660 ? [2] : []);
    }

    const guarded = new Set([286, CUMAN_MERCENARY_KIPCHAK_ID, ...suppressedHerdableIds(GENERAL_GARRISON_DATA), ...SECONDARY_GARRISON_PRIMARY.keys()]);
    const allIds = new Set<number>([
      ...GENERAL_GARRISON_DATA.rosterIds,
      ...GENERAL_GARRISON_DATA.herdableIds,
      ...(GENERAL_GARRISON_DATA.specialOccupantIds ?? []),
      ...(GENERAL_GARRISON_DATA.relicIds ?? []),
      ...Object.keys(GENERAL_GARRISON_DATA.units).map(Number),
    ]);
    for (const id of allIds) {
      if (guarded.has(id)) continue;
      for (const civ of ['Franks', 'Britons', 'Bulgarians']) {
        for (let age = 1; age <= 4; age++) expect(isSuppressedGarrisonUnit(ctx, id, garrisonConfig(civ, age), GENERAL_GARRISON_DATA), `unguarded ${id}`).toBe(false);
      }
    }
    for (const id of [286, CUMAN_MERCENARY_KIPCHAK_ID]) {
      const config = garrisonConfig('Cumans', 4);
      expect(!unitAvailable(ctx, id, config, GENERAL_GARRISON_DATA) || isSuppressedGarrisonUnit(ctx, id, config, GENERAL_GARRISON_DATA)).toBe(true);
    }
  });

  it('calculates Bulgarian Krepost elite Konnik garrison projectiles', () => {
    const building = ctx.core.buildingById[1251]!;
    const parsed = readGeneralGarrison(new URLSearchParams('gv=2&civ=Bulgarians&age=4&gtechs=&army=1227%3A20%3Ae'), building);
    expect(parsed.errors).toEqual([]);
    expect(parsed.config.rows).toEqual([{ unitId: 1227, count: '20', entry: 'enter' }]);
    const calc = calculateGeneralGarrison(ctx, building, parsed.config);
    expect(calc.errors).toEqual([]);
    expect([calc.totalProjectiles, calc.maxProjectiles]).toEqual([5, 21]);

    const secondary = readGeneralGarrison(new URLSearchParams('gv=2&civ=Bulgarians&age=4&gtechs=&army=1255%3A20%3Ae'), building);
    expect(secondary.errors).toEqual([]);
    const secondaryCalc = calculateGeneralGarrison(ctx, building, secondary.config);
    expect(secondaryCalc.rows.every((row) => row.unitId !== 1255 || row.count === '0') || secondaryCalc.totalProjectiles === 0).toBe(true);
  });

  it('keeps representative garrison host calculations error-free', () => {
    const cases = [
      [235, 'gv=2&civ=Koreans&age=4&gtechs=&army=359%3A5%3Ae'],
      [1251, 'gv=2&civ=Bulgarians&age=4&gtechs=&army=1227%3A20%3Ae'],
      [1665, 'gv=2&civ=Sicilians&age=3&gtechs=&army=358%3A8%3Ae'],
      [1665, 'gv=2&civ=Sicilians&age=4&gtechs=&army=1658%3A5%3Ae'],
      [109, 'gv=2&civ=Franks&age=2&gtechs=&army=83%3A6%3Ae'],
      [235, 'gv=2&civ=Chinese&age=4&gtechs=&army=6%3A5%3Ae'],
    ] as const;
    for (const [buildingId, query] of cases) {
      const building = ctx.core.buildingById[buildingId]!;
      const parsed = readGeneralGarrison(new URLSearchParams(query), building);
      expect(parsed.errors, `${buildingId} ${query}`).toEqual([]);
      const calc = calculateGeneralGarrison(ctx, building, parsed.config);
      expect(calc.errors, `${buildingId} ${query}`).toEqual([]);
      expect(Number.isFinite(calc.totalProjectiles)).toBe(true);
      expect(calc.totalProjectiles).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(calc.capacity)).toBe(true);
      expect(calc.capacity).toBeGreaterThanOrEqual(0);
    }
  });
});
