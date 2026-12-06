import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { CORE } from '../../src/data/core';
import { civFormationContent } from '../../src/data/civFormations';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import { makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));
const bareNumberWithUnit = /\d\s*(?:食|木|金|名|个|条|箭|村民|劲弩|骑兵|弩手|诸葛弩|火矛)/u;

function routeOf(civ: string, id: string): CivFormationRoute {
  const route = byCiv.get(civ)?.routes.find((candidate) => candidate.id === id);
  expect(route, `${civ}/${id}`).toBeTruthy();
  return route!;
}

async function expectProjection(civ: string, route: CivFormationRoute, core: number[], productionRows: readonly (readonly [number, number])[]) {
  const view = (await projectFormationRoutes(civ, [route], catalog))[0]!;
  expect(view.unavailable).toBe(false);
  expect(view.coreUnits.map((unit) => unit.id)).toEqual(core);
  expect(view.supportEntities.map(({ kind, id, href }) => ({ kind, id, href }))).toEqual([{ kind: 'building', id: 235, href: `/building/235?civ=${civ}` }]);

  const duelUrl = new URL(`https://test.local${view.duelHref}`);
  expect(duelUrl.searchParams.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(duelUrl.searchParams);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(civ);
  expect(decoded.input.a.rows.map((row) => Number(row.uid))).toEqual(core.filter((id) => id !== 331));

  const productionUrl = new URL(`https://test.local${view.productionHref}`);
  const production = decodeProduction(productionUrl.search);
  expect(production.errors).toEqual([]);
  expect(production.config.rows.map((row) => [row.unit, row.building] as const)).toEqual(productionRows);
}

function garrison(query: string) {
  const building = CORE.buildingById[235]!;
  const parsed = readGeneralGarrison(new URLSearchParams(query), building);
  expect(parsed.errors).toEqual([]);
  const result = calculateGeneralGarrison(catalog, building, parsed.config);
  expect(result.errors).toEqual([]);
  return result;
}

function fullStats(civ: string, unitId: number) {
  const unit = CORE.unitById[unitId]!;
  const selected = presetUpTo(simTechs(simCtx, unit, civ), 4, civ);
  return simulate(simCtx, unit, civ, 4, selected, new Set());
}

describe('Issue 1859 China and Jurchens tower rotation strategy', () => {
  it('locks china-chu-ko-nu optional keep support without changing default army projections', async () => {
    const china = byCiv.get('Chinese')!;
    expect(china.routes.map((route) => route.id)).toEqual(['china-chu-ko-nu', 'china-fire-lancer-tower', 'china-arbalest-zero-castle']);
    const route = routeOf('Chinese', 'china-chu-ko-nu');
    expect(route).toEqual({
      id: 'china-chu-ko-nu',
      title: '精锐诸葛弩＋轻骑兵＋巨型投石机',
      age: 4,
      units: { core: [559, 546, 331] },
      buildings: [235],
      weakness: '诸葛弩与巨投争城堡队列与木金，可选补大型箭塔耗石；切受保护攻城器与抗长弓受护卫限制',
    });
    expect(route.weakness.length).toBeLessThanOrEqual(60);
    expect(route.weakness).not.toMatch(bareNumberWithUnit);
    await expectProjection(
      'Chinese',
      route,
      [559, 546, 331],
      [
        [559, 82],
        [546, 101],
        [331, 82],
      ],
    );
  });

  it('locks jurchens-fire-lancer-tower without villager or crossbow production pollution', async () => {
    const jurchens = byCiv.get('Jurchens')!;
    expect(jurchens.routes.map((route) => route.id)).toEqual(['jurchens-steppe-siege-field', 'jurchens-fire-lancer-tower', 'jurchens-castle-steppe-siege']);
    const route = routeOf('Jurchens', 'jurchens-fire-lancer-tower');
    expect(route).toEqual({
      id: 'jurchens-fire-lancer-tower',
      title: '前线大型箭塔＋精锐火矛兵＋翼骑＋攻城器',
      age: 4,
      units: { core: [1903, 441] },
      buildings: [235],
      weakness: '石料紧且城堡挤占塔料，收村驻塔会停工，出塔火矛缺钢甲，翼骑绕切攻城器受护卫与地形限制',
    });
    expect(route.units.core).not.toContain(83);
    expect(route.units.core).not.toContain(24);
    expect(route.weakness.length).toBeLessThanOrEqual(60);
    expect(route.weakness).not.toMatch(bareNumberWithUnit);
    await expectProjection(
      'Jurchens',
      route,
      [1903, 441],
      [
        [1903, 12],
        [441, 101],
      ],
    );
  });

  it('keeps every other civilization and non-target route byte-for-byte equivalent under canonical serialization', () => {
    const knownModifiedRoutes = new Set([
      'china-chu-ko-nu',
      'jurchens-fire-lancer-tower',
      'teutons-handcannon-tower-heavy-cavalry',
      'incas-halberdier-slinger-zero-gold',
      'bengalis-light-cav-ratha',
      'bengalis-elephant-elephant-archer',
      'persians-castle-parthian-cav-archer',
      'jurchens-castle-steppe-siege',
      'berbers-hussar-genitour-zero-gold',
      'georgians-monaspa-field',
      'varangians-jarl-hussar-siege',
      'sicilians-serjeant-light-cavalry',
    ]);
    const stripped = civFormationContent.map((entry) => ({
      ...entry,
      routes: entry.routes.filter((route) => !knownModifiedRoutes.has(route.id)),
    }));
    const canonical = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, item]) => [key, canonical(item)]),
        );
      }
      return value;
    };
    const hash = createHash('sha256')
      .update(JSON.stringify(canonical(stripped)))
      .digest('hex');
    expect(hash).toBe('3e137acfe7bc19e6a88cd03794807ea66c987b544923d021e8e4c6da661004db');
  });

  it('calculates the four tower garrison configurations and fixed fire-lancer contribution', () => {
    const china = garrison('gv=2&civ=Chinese&age=4&gtechs=437,199,200,201,47,608&army=559:4:e');
    expect(china).toMatchObject({ capacity: 5, usedSlots: 4, baseProjectiles: 1, extraProjectiles: 4, totalProjectiles: 5, maxProjectiles: 5 });
    expect(china.rows[0]).toMatchObject({ unitId: 559, canEnter: true });
    expect(china.rows[0]!.powerEach).toBeCloseTo(8.85, 5);
    expect(china.garrisonPower).toBeCloseTo(35.4, 4);

    const jurchenTechs = '199,200,201,47,608';
    for (const unitId of [83, 24, 1903] as const) {
      const result = garrison(`gv=2&civ=Jurchens&age=4&gtechs=${jurchenTechs}&army=${unitId}:5:e`);
      expect(result).toMatchObject({
        capacity: 5,
        usedSlots: 5,
        baseProjectiles: 1,
        extraProjectiles: 3,
        totalProjectiles: 4,
        maxProjectiles: 5,
        garrisonPower: 22.5,
      });
      expect(result.rows[0]).toMatchObject({ unitId, canEnter: true, powerEach: 4.5, powerTotal: 22.5 });
    }

    const fireLancer = GENERAL_GARRISON_DATA.units[1903]!;
    expect(fireLancer.attack).toBe(0);
    expect(fireLancer.firepower).toBeCloseTo(-4.5, 8);
    expect(fireLancer.reload).toBeCloseTo(2, 8);
  });

  it('locks cavalry siege attack boundary, Jurchens armor boundary and crossbow spear bonus', () => {
    for (const [civ, unitId] of [
      ['Chinese', 546],
      ['Jurchens', 441],
    ] as const) {
      const unit = CORE.unitById[unitId]!;
      const stats = fullStats(civ, unitId);
      expect(unit.cost.Food).toBe(80);
      expect(stats.spd).toBeCloseTo(1.65, 8);
      expect(stats.bonus['攻城武器'] ?? 0).toBe(0);
    }
    expect(CORE.unitById[441]!.id).not.toBe(1707);
    expect(CORE.unitById[1707]!.zh).toBe('波兰翼骑兵');

    const fireLancer = fullStats('Jurchens', 1903);
    expect([fireLancer.ma, fireLancer.pa]).toEqual([4, 4]);
    expect(fireLancer.bonus['冲车'] ?? 0).toBe(0);
    expect(fullStats('Jurchens', 24).bonus['长矛兵']).toBe(3);
  });
});
