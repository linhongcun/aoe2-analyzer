import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const teutons = civFormationContent.find((entry) => entry.civ === 'Teutons')!;
const bareNumberWithUnit = /\d\s*(?:食|木|金|名|个|条|箭|村民|火枪|骑兵|游侠)/u;

function routeOf(id: string): CivFormationRoute {
  const route = teutons.routes.find((candidate) => candidate.id === id);
  expect(route, `Teutons/${id}`).toBeTruthy();
  return route!;
}

function garrison(query: string) {
  const building = CORE.buildingById[235]!;
  const parsed = readGeneralGarrison(new URLSearchParams(query), building);
  expect(parsed.errors).toEqual([]);
  return calculateGeneralGarrison(catalog, building, parsed.config);
}

async function expectProjection(
  route: CivFormationRoute,
  coreUnits: readonly number[],
  lineup: readonly number[],
  productionRows: readonly (readonly [number, number])[],
  support: readonly (readonly [string, number, string])[] = [],
) {
  const view = (await projectFormationRoutes('Teutons', [route], catalog))[0]!;
  expect(view.unavailable).toBe(false);
  expect(view.coreUnits.map((unit) => unit.id)).toEqual(coreUnits);
  expect(view.supportEntities.map(({ kind, id, href }) => [kind, id, href] as const)).toEqual(support);

  const duelUrl = new URL(`https://test.local${view.duelHref}`);
  expect(duelUrl.searchParams.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(duelUrl.searchParams);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Teutons');
  expect(decoded.input.a.rows.map((row) => Number(row.uid))).toEqual(lineup);
  expect(decoded.input.a.rows.map((row) => Number(row.uid))).not.toContain(83);

  const productionUrl = new URL(`https://test.local${view.productionHref}`);
  const production = decodeProduction(productionUrl.search);
  expect(production.errors).toEqual([]);
  expect(production.config.rows.map((row) => [row.unit, row.building] as const)).toEqual(productionRows);
  expect(production.config.rows.map((row) => row.unit)).not.toContain(83);
  return view;
}

describe('Issue 1860 Teutons handcannon tower heavy cavalry strategy', () => {
  it('locks the fourth route skeleton and keeps the original three routes unchanged', async () => {
    expect(teutons.routes.map((route) => route.id)).toEqual([
      'teutons-paladin-skirmisher',
      'teutons-halberdier-handcannon',
      'teutons-elite-knight-skirmisher',
      'teutons-handcannon-tower-heavy-cavalry',
    ]);
    expect(teutons.routes.slice(0, 3)).toEqual([
      {
        id: 'teutons-paladin-skirmisher',
        title: '游侠＋精锐掷矛手',
        age: 4,
        units: { core: [569, 6] },
        weakness: '游侠耗金且掷矛射程有限，面对高机动骑射与无视护甲骑兵容易被动',
      },
      {
        id: 'teutons-halberdier-handcannon',
        title: '长戟兵＋火枪手',
        age: 4,
        units: { core: [359, 5] },
        weakness: '长戟与火枪推进缓慢，怕弓手、骑射手和投石车持续拉扯',
      },
      {
        id: 'teutons-elite-knight-skirmisher',
        title: '精锐条顿骑士＋精锐掷矛手',
        age: 4,
        units: { core: [554, 6] },
        weakness: '精锐条顿骑士移动慢且依赖城堡产能，怕被长射程弓手拉扯风筝',
      },
    ]);

    const route = routeOf('teutons-handcannon-tower-heavy-cavalry');
    expect(route).toEqual({
      id: 'teutons-handcannon-tower-heavy-cavalry',
      title: '守点补充 · 火枪驻塔＋已有重骑',
      age: 4,
      units: { core: [5], choices: [[283], [569]] },
      buildings: [235],
      weakness: '无轻骑且缺畜牧、双金负担重，满科技驻火枪低于弹丸上限；金紧或长戟护炮忌硬起游侠，改留塔外长戟、远程或手推炮',
    });
    expect(route).not.toHaveProperty('candidate');
    expect(route).not.toHaveProperty('techs');
    expect(route.units.core).not.toContain(83);
    expect(route.units.choices?.flat()).not.toContain(83);
    expect(route.title).toHaveLength(16);
    expect(route.weakness).toHaveLength(53);
    expect(route.title).not.toMatch(bareNumberWithUnit);
    expect(route.weakness).not.toMatch(bareNumberWithUnit);
  });

  it('projects all four routes without changing the original duel and production prefills', async () => {
    await expectProjection(routeOf('teutons-paladin-skirmisher'), [569, 6], [569, 6], [
      [569, 101],
      [6, 87],
    ]);
    await expectProjection(routeOf('teutons-halberdier-handcannon'), [359, 5], [359, 5], [
      [359, 12],
      [5, 87],
    ]);
    await expectProjection(routeOf('teutons-elite-knight-skirmisher'), [554, 6], [554, 6], [
      [554, 82],
      [6, 87],
    ]);

    const route = routeOf('teutons-handcannon-tower-heavy-cavalry');
    const view = await expectProjection(
      route,
      [5],
      [5, 283],
      [
        [5, 87],
        [283, 101],
      ],
      [['building', 235, '/building/235?civ=Teutons']],
    );
    expect(view.choiceGroups.map((group) => group.map((unit) => unit.id))).toEqual([[283], [569]]);
  });

  it('calculates Teutons keep capacity, fire thresholds and arrow-slot counterexample', () => {
    const fullTechs = '11,199,200,47,608';
    const empty = garrison(`gv=2&civ=Teutons&age=4&gtechs=${fullTechs}&army=`);
    expect(empty.errors).toEqual([]);
    expect(empty).toMatchObject({ capacity: 10, usedSlots: 0, baseProjectiles: 1, extraProjectiles: 0, totalProjectiles: 1, maxProjectiles: 9 });
    expect(empty.buildingPower).toBeCloseTo(7, 8);

    const tenHandcannons = garrison(`gv=2&civ=Teutons&age=4&gtechs=${fullTechs}&army=5:10:e`);
    expect(tenHandcannons.errors).toEqual([]);
    expect(tenHandcannons).toMatchObject({ capacity: 10, usedSlots: 10, baseProjectiles: 1, extraProjectiles: 7, totalProjectiles: 8, maxProjectiles: 9 });
    expect(tenHandcannons.garrisonPower).toBeCloseTo(49.27536, 4);
    expect(tenHandcannons.rows[0]).toMatchObject({ unitId: 5, canEnter: true });
    expect(tenHandcannons.rows[0]!.powerEach).toBeCloseTo(4.92754, 5);

    const mixed = garrison(`gv=2&civ=Teutons&age=4&gtechs=${fullTechs}&army=5:9:e,83:1:e`);
    expect(mixed.errors).toEqual([]);
    expect(mixed).toMatchObject({ capacity: 10, usedSlots: 10, baseProjectiles: 1, extraProjectiles: 6, totalProjectiles: 7, maxProjectiles: 9 });
    expect(mixed.garrisonPower).toBeCloseTo(48.34783, 4);
    expect(mixed.rows.map((row) => [row.unitId, row.canEnter])).toEqual([
      [5, true],
      [83, true],
    ]);

    const nineHandcannons = garrison(`gv=2&civ=Teutons&age=4&gtechs=${fullTechs}&army=5:9:e`);
    expect(nineHandcannons.errors).toEqual([]);
    expect(nineHandcannons).toMatchObject({ usedSlots: 9, baseProjectiles: 1, extraProjectiles: 6, totalProjectiles: 7, maxProjectiles: 9 });

    const withoutArrowSlits = garrison('gv=2&civ=Teutons&age=4&gtechs=11,199,200,47&army=5:10:e');
    expect(withoutArrowSlits.errors).toEqual([]);
    expect(withoutArrowSlits).toMatchObject({ capacity: 10, usedSlots: 10, baseProjectiles: 1, extraProjectiles: 8, totalProjectiles: 9, maxProjectiles: 9 });
    expect(withoutArrowSlits.buildingPower).toBeCloseTo(5.5, 8);
  });

  it('locks automatic effect 353 and cavalry or bombard cannon entry counterexamples', () => {
    const base = GENERAL_GARRISON_DATA.units['235']!;
    expect(base.capacity).toBe(5);
    expect(base.max).toBe(5);
    const automatic = GENERAL_GARRISON_DATA.civs.Teutons!.automatic.find((rule) => rule.id === 353);
    expect(automatic?.effects).toEqual(
      expect.arrayContaining([
        { op: 'add', stat: 'capacity', unit: 235, value: 5 },
        { op: 'add', stat: 'max', unit: 235, value: 4 },
      ]),
    );

    for (const unitId of [283, 569, 448, 36] as const) {
      const result = garrison(`gv=2&civ=Teutons&age=4&gtechs=11,199,200,47,608&army=${unitId}:1:e`);
      expect(result.rows[0]?.canEnter, `unit ${unitId}`).toBe(false);
      expect(result.errors.length, `unit ${unitId}`).toBeGreaterThan(0);
    }
  });

  it('locks the Teutons tech-tree boundary and pinned training or upgrade costs', () => {
    const unitIds = litTreeIds(trees, 'Teutons', 'u');
    expect(unitIds.has(448)).toBe(true);
    expect(unitIds.has(38)).toBe(true);
    expect(unitIds.has(283)).toBe(true);
    expect(unitIds.has(569)).toBe(true);
    expect(unitIds.has(546)).toBe(false);
    expect(unitIds.has(441)).toBe(false);

    const techIds = litTreeIds(trees, 'Teutons', 't');
    for (const techId of [39, 201, 437] as const) expect(techIds.has(techId)).toBe(false);
    for (const techId of [47, 199, 200, 608] as const) expect(techIds.has(techId)).toBe(true);
    for (const techId of [39, 201, 437] as const) expect(ARMY_RESEARCH.civs.Teutons!.disabled).toContain(techId);

    expect(CORE.unitById[5]!.cost).toMatchObject({ Food: 45, Gold: 50 });
    expect(CORE.unitById[283]!.cost).toMatchObject({ Food: 60, Gold: 75 });
    expect(CORE.unitById[569]!.cost).toMatchObject({ Food: 60, Gold: 75 });
    expect(ARMY_RESEARCH.nodes['209']?.cost).toEqual([
      [0, 300, 1],
      [3, 300, 1],
    ]);
    expect(ARMY_RESEARCH.nodes['265']?.cost).toEqual([
      [0, 1300, 1],
      [3, 750, 1],
    ]);
  });
});
