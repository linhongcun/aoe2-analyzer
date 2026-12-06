import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes } from '../../src/domain/civFormations';
import { duel, fighterFrom } from '../../src/domain/duel';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { SECONDARY_GARRISON_PRIMARY } from '../../src/domain/garrison/variants';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFight } from '../../src/domain/mixedFight';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const sicilians = civFormationContent.find((entry) => entry.civ === 'Sicilians')!;

function fullUnitSim(unitId: number, civ: string, age = 4) {
  const unit = CORE.unitById[unitId]!;
  const selected = presetUpTo(simTechs(simCtx, unit, civ), age, civ);
  return simulate(simCtx, unit, civ, age, selected, new Set());
}

function resourceSpend(result: ReturnType<typeof calculateProduction>) {
  return Object.fromEntries(result.resources.map((item) => [item.key, item.spend]));
}

describe('Sicilians Donjon main formation route (1931)', () => {
  it('locks Sicilians main route exact fields, copy limits, zero digits and untouched route 2', () => {
    expect(sicilians.routes).toHaveLength(2);
    const [mainRoute, secondRoute] = sicilians.routes;
    expect(mainRoute).toEqual({
      id: 'sicilians-serjeant-light-cavalry',
      title: '精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投',
      age: 4,
      units: { core: [1661, 546, 331] },
      buildings: [1665],
      weakness: '前推衍生高度依赖石源，卫兵驻楼不增箭仅保基础齐射；怕高射程攻城拆楼与远程拉扯，且出巨投与研征招仍须城堡',
    });
    expect(mainRoute!.title).toHaveLength(19);
    expect(mainRoute!.weakness).toHaveLength(51);
    expect(mainRoute!.title.length).toBeLessThanOrEqual(60);
    expect(mainRoute!.weakness.length).toBeLessThanOrEqual(60);
    expect(mainRoute!.title).not.toMatch(/\d/);
    expect(mainRoute!.weakness).not.toMatch(/\d/);
    expect(mainRoute).not.toHaveProperty('techs');
    expect(mainRoute).not.toHaveProperty('candidate');

    expect(secondRoute).toEqual({
      id: 'sicilians-donjon-arbalester-light-cavalry',
      title: '前线城楼＋劲弩手＋轻型骑兵',
      age: 4,
      units: { core: [492, 546] },
      buildings: [1665],
      weakness: '持续前推须有石源，村民久留塔内会损工时；遇长戟严密护炮或墙后巨投时轻骑难直切，且西西里止于轻型骑兵',
    });
  });

  it('projects Donjon support, mixed duel Donjon Serjeant label and separated three-line production', async () => {
    const mainRoute = sicilians.routes[0]!;
    const view = (await projectFormationRoutes('Sicilians', [mainRoute], catalog))[0]!;
    expect(view.unavailable).toBe(false);
    expect(view.coreUnits.map((unit) => unit.id)).toEqual([1661, 546, 331]);
    expect(view.supportEntities.map(({ kind, id, href }) => ({ kind, id, href }))).toEqual([
      { kind: 'building', id: 1665, href: '/building/1665?civ=Sicilians' },
    ]);

    const duelUrl = new URL(`https://test.local${view.duelHref}`);
    expect(duelUrl.searchParams.get('m')).toBe('mix');
    const decodedDuel = decodeMixedDuel(duelUrl.searchParams);
    expect(decodedDuel.errors).toEqual([]);
    expect(decodedDuel.input.a.civ).toBe('Sicilians');
    expect(decodedDuel.input.a.age).toBe('4');
    expect(decodedDuel.input.a.rows.map((row) => Number(row.uid))).toEqual([1661, 546]);

    const duelUnits = CORE.units.filter((unit) => unit.civs.length && !isDuelExcludedUnit(unit.id));
    expect(unitOptionLabel({ core: CORE }, CORE.unitById[1661]!, duelUnits)).toBe('精锐萨金特卫兵（城楼）');
    expect(unitOptionLabel({ core: CORE }, CORE.unitById[1659]!, duelUnits)).toBe('精锐萨金特卫兵（城堡）');

    const prodUrl = new URL(`https://test.local${view.productionHref}`);
    const decodedProd = decodeProduction(prodUrl.search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config.civ).toBe('Sicilians');
    expect(decodedProd.config.age).toBe(4);
    expect(decodedProd.config.techs).toEqual([]);
    expect(decodedProd.config.rows.map((row) => [row.unit, row.building] as const)).toEqual([
      [1661, 1665],
      [546, 101],
      [331, 82],
    ]);
  });

  it('computes three-line production rates with and without Conscription and confirms 1661/1659 combat equivalence', () => {
    const baseRows = [
      { unit: 1661, building: 1665, count: '1' },
      { unit: 546, building: 101, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ];
    const noConscription = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 4,
      techs: [],
      rows: baseRows,
    });
    expect(noConscription.errors).toEqual([]);
    expect(noConscription.lines[0]!.seconds).toBeCloseTo(12, 6);
    expect(noConscription.lines[0]!.perMinute).toBeCloseTo(5, 6);
    expect(noConscription.lines[0]!.spend.Food).toBeCloseTo(275, 4);
    expect(noConscription.lines[0]!.spend.Gold).toBeCloseTo(125, 4);
    const noConSpend = resourceSpend(noConscription);
    expect(noConSpend.Food).toBeCloseTo(435, 4);
    expect(noConSpend.Wood).toBeCloseTo(240, 4);
    expect(noConSpend.Gold).toBeCloseTo(365, 4);

    const withConscription = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 4,
      techs: [315],
      rows: baseRows,
    });
    expect(withConscription.errors).toEqual([]);
    expect(withConscription.lines[0]!.seconds).toBeCloseTo(12 / 1.33, 4);
    expect(withConscription.lines[0]!.perMinute).toBeCloseTo(6.65, 4);
    expect(withConscription.lines[0]!.spend.Food).toBeCloseTo(365.75, 4);
    expect(withConscription.lines[0]!.spend.Gold).toBeCloseTo(166.25, 4);
    const conSpend = resourceSpend(withConscription);
    expect(conSpend.Food).toBeCloseTo(578.55, 4);
    expect(conSpend.Wood).toBeCloseTo(319.2, 4);
    expect(conSpend.Gold).toBeCloseTo(485.45, 4);
    expect(withConscription.total).toBe(67);

    const withImperialEco = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 4,
      techs: [13, 14, 55, 182, 202, 203, 213, 249, 278, 279, 315],
      rows: baseRows,
    });
    expect(withImperialEco.errors).toEqual([]);
    expect(withImperialEco.total).toBe(51);

    const donjonStats = fullUnitSim(1661, 'Sicilians', 4);
    const castleStats = fullUnitSim(1659, 'Sicilians', 4);
    expect(donjonStats).toEqual(castleStats);
    const champStats = fullUnitSim(567, 'Japanese', 4);
    const fightDonjon = duel(fighterFrom(CORE.unitById[1661]!, donjonStats), fighterFrom(CORE.unitById[567]!, champStats));
    const fightCastle = duel(fighterFrom(CORE.unitById[1659]!, castleStats), fighterFrom(CORE.unitById[567]!, champStats));
    expect(fightDonjon).toEqual(fightCastle);

    const sideA1661 = resolveMixedSide(
      simCtx,
      CORE,
      {
        civ: 'Sicilians',
        age: '4',
        techs: ['67', '74', '68', '76', '75', '77', '215'],
        rows: [
          { uid: '1661', qty: '25' },
          { uid: '546', qty: '25' },
        ],
      },
      'a',
    );
    const sideA1659 = resolveMixedSide(
      simCtx,
      CORE,
      {
        civ: 'Sicilians',
        age: '4',
        techs: ['67', '74', '68', '76', '75', '77', '215'],
        rows: [
          { uid: '1659', qty: '25' },
          { uid: '546', qty: '25' },
        ],
      },
      'a',
    );
    const sideB = resolveMixedSide(
      simCtx,
      CORE,
      {
        civ: 'Franks',
        age: '4',
        techs: ['67', '74', '68', '76', '75', '77', '215'],
        rows: [{ uid: '359', qty: '40' }],
      },
      'b',
    );
    expect(sideA1661.errors).toEqual([]);
    expect(sideA1659.errors).toEqual([]);
    expect(sideB.errors).toEqual([]);
    const res1661 = mixedFight(sideA1661.army!, sideB.army!);
    const res1659 = mixedFight(sideA1659.army!, sideB.army!);
    expect(res1661.status).not.toBe('error');
    expect(res1659.status).not.toBe('error');
    if (res1661.status !== 'error' && res1659.status !== 'error') {
      const omitUid = <T extends { uid: number }>({ uid, ...rest }: T) => {
        void uid;
        return rest;
      };
      const stripUid = (res: typeof res1661) => ({
        ...res,
        a: { ...res.a, rows: res.a.rows.map(omitUid) },
        b: { ...res.b, rows: res.b.rows.map(omitUid) },
      });
      expect(stripUid(res1661)).toEqual(stripUid(res1659));
    }
  });

  it('locks DE 188329 mechanics: 1660 auto train time, 753 dual research sites, zero garrison extra arrows and healing rate', () => {
    const feudalDonjon = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 2,
      techs: [],
      rows: [{ unit: 1660, building: 1665, count: '1' }],
    });
    const castleDonjon = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 3,
      techs: [],
      rows: [{ unit: 1660, building: 1665, count: '1' }],
    });
    expect(feudalDonjon.errors).toEqual([]);
    expect(feudalDonjon.lines[0]!.seconds).toBeCloseTo(16, 6);
    expect(castleDonjon.errors).toEqual([]);
    expect(castleDonjon.lines[0]!.seconds).toBeCloseTo(12, 6);
    expect(castleDonjon.lines[0]!.applied).toContain('城堡时代自动训练时间修正');

    const evidence = JSON.parse(readFileSync('data/evidence/sicilians197-source.json', 'utf8')) as {
      techClosure: Record<
        string,
        {
          id: number;
          effect: number;
          researchLocations: { location: number; time: number }[];
          commands: { Type: number; A: number; B: number }[];
        }
      >;
    };
    const eliteSerjeantTech = evidence.techClosure['753'];
    expect(eliteSerjeantTech).toBeDefined();
    expect(eliteSerjeantTech!.effect).toBe(789);
    expect(eliteSerjeantTech!.researchLocations).toEqual([
      { location: 82, time: 45 },
      { location: 1665, time: 45 },
    ]);
    expect(eliteSerjeantTech!.commands.map((cmd) => [cmd.A, cmd.B])).toEqual([
      [1658, 1659],
      [1660, 1661],
    ]);

    expect(SECONDARY_GARRISON_PRIMARY.get(1661)).toBe(1659);
    const donjon = CORE.buildingById[1665]!;
    const parsed = readGeneralGarrison(new URLSearchParams('gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=1659:10:e'), donjon);
    expect(parsed.errors).toEqual([]);
    const garrison = calculateGeneralGarrison(catalog, donjon, parsed.config);
    expect(garrison.errors).toEqual([]);
    expect(garrison).toMatchObject({
      baseProjectiles: 3,
      extraProjectiles: 0,
      totalProjectiles: 3,
      maxProjectiles: 12,
      garrisonPower: 0,
    });
    expect(garrison.rows[0]).toMatchObject({ unitId: 1659, canEnter: true, powerEach: 0, powerTotal: 0 });

    const baseHeal = calculateGarrisonHealing(catalog, {
      ...DEFAULT_HEALING_CONFIG,
      buildingId: 1665,
      civ: 'Sicilians',
      age: 4,
      unitId: 1659,
      entry: 'enter',
      techs: [],
      currentHp: '25',
      targetHp: '85',
    });
    expect(baseHeal.errors).toEqual([]);
    expect(baseHeal.status).toBe('valid');
    expect(baseHeal.maxHp).toBe(85);
    expect(baseHeal.hpPerSecond).toBeCloseTo(0.1, 6);
    expect(baseHeal.hpPerMinute).toBeCloseTo(6, 5);

    const herbalHeal = calculateGarrisonHealing(catalog, {
      ...DEFAULT_HEALING_CONFIG,
      buildingId: 1665,
      civ: 'Sicilians',
      age: 4,
      unitId: 1659,
      entry: 'enter',
      techs: [441],
      currentHp: '25',
      targetHp: '85',
    });
    expect(herbalHeal.errors).toEqual([]);
    expect(herbalHeal.status).toBe('valid');
    expect(herbalHeal.hpPerSecond).toBeCloseTo(0.6, 5);
    expect(herbalHeal.hpPerMinute).toBeCloseTo(36, 4);
  });
});
