import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const ROUTE_ID = 'magyars-huszar-hca';
const TITLE = '城堡＋精锐马扎尔骠骑＋重装骑射手＋巨投';
const WEAKNESS = '有退路用骠骑，研究科维尼安军队后才从35食45金改为80食。重骑压线补兵营长戟，巨投占城堡又要机动可先用马厩翼骑';
const MAGYARS_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '436', '437', '515'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireMagyars() {
  const magyars = civFormationContent.find((entry) => entry.civ === 'Magyars');
  const [route] = legacyFormationRoutes(magyars?.routes ?? []);
  if (!magyars || !route) throw new Error('missing Magyars formation route');
  return { magyars, route };
}

async function requireView(): Promise<FormationRouteView> {
  const { magyars } = requireMagyars();
  const [view] = await projectFormationRoutes('Magyars', legacyFormationRoutes(magyars.routes), catalog);
  if (!view?.duelHref || !view.productionHref) throw new Error('missing Magyars formation projection links');
  return view;
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

describe('Magyars huszar heavy-cavalry-archer formation weakness update', () => {
  it('locks the single formal card field by field with only the weakness changed', () => {
    const { magyars, route } = requireMagyars();
    expect(magyars.routes).toHaveLength(3);
    expect(route).toEqual({
      id: ROUTE_ID,
      title: TITLE,
      age: 4,
      units: { core: [871, 474, 331] },
      buildings: [82],
      techs: [514, 515],
      weakness: WEAKNESS,

      playbook: 'imperial-main-force',
      when: '重骑射保量，有退路让骠骑绕后，重骑贴身改长戟。科维尼安未研仍耗金，反曲弓另研。巨投占城堡时可用马厩翼骑。',
      goldTier: 'balanced',
});
    expect(WEAKNESS).toHaveLength(56);
    expect(formationWeaknessLock[ROUTE_ID]).toBe(WEAKNESS);
    expect('choices' in route.units).toBe(false);
    expect('candidate' in route).toBe(false);
  });

  it('locks single-card presentation facts, entity links and castle/unique-tech support order', async () => {
    const view = await requireView();
    expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 871, zh: '精锐马扎尔骠骑', href: '/unit/871?civ=Magyars' },
      { id: 474, zh: '重装骑射手', href: '/unit/474?civ=Magyars' },
      { id: 331, zh: '巨型投石机', href: '/unit/331?civ=Magyars' },
    ]);
    expect(view.choiceGroups).toEqual([]);
    expect(view.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 82, kind: 'building', zh: '城堡', href: '/building/82?civ=Magyars' },
      { id: 514, kind: 'tech', zh: '科维尼安军队', href: '/tech/514?civ=Magyars' },
      { id: 515, kind: 'tech', zh: '反曲弓', href: '/tech/515?civ=Magyars' },
    ]);
    expect(view.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes mixed PK without the trebuchet and production with all three rows in exact order', async () => {
    const view = await requireView();
    const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
    expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
    expect(decoded.input.a.civ).toBe('Magyars');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(MAGYARS_A_TECHS);
    expect(decoded.input.a.techs).toContain('515');
    expect(decoded.input.a.rows).toEqual([
      { uid: '871', qty: '10' },
      { uid: '474', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
    expect(decoded.input.a.buildings).toBeUndefined();
    expect(decoded.input.b).toMatchObject({
      civ: 'Franks',
      age: '4',
      techs: FRANKS_IMPERIAL_TECHS,
      rows: [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    });

    expect(view.productionHref).toBe('/production?civ=Magyars&age=4&walk=3&farm=1&techs=&rows=871%3A82%3A1%2C474%3A87%3A1%2C331%3A82%3A1');
    const params = paramsOf(view.productionHref!);
    expect([params.get('civ'), params.get('age'), params.get('walk'), params.get('farm'), params.get('techs'), params.get('rows')]).toEqual([
      'Magyars',
      '4',
      '3',
      '1',
      '',
      '871:82:1,474:87:1,331:82:1',
    ]);
    const production = decodeProduction(`?${params.toString()}`);
    expect(production.errors).toEqual([]);
    expect(production.config).toMatchObject({ civ: 'Magyars', age: 4, walk: 3, farm: 1, techs: [] });
    expect(production.config.rows).toEqual([
      { unit: 871, building: 82, count: '1' },
      { unit: 474, building: 87, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);
  });

  it('keeps huszar cost data aligned with the Corvinian Army premise exposed in the copy', () => {
    const huszar = CORE.unitById[871];
    const corvinian = CORE.techById[514];
    const recurveBow = CORE.techById[515];
    expect([huszar?.zh, corvinian?.zh, recurveBow?.zh]).toEqual(['精锐马扎尔骠骑', '科维尼安军队', '反曲弓']);
    expect(huszar?.cost).toMatchObject({ Food: 35, Gold: 45 });
  });
});
