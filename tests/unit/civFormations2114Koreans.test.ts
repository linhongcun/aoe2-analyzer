import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const WAR_WAGON_ID = 'koreans-war-wagon-halberdier';
const FIRE_LANCER_ID = 'koreans-fire-lancer-garrison';
const WAR_WAGON_TITLE = '精锐高丽战车／折扣劲弩手＋长戟兵';
const WAR_WAGON_WEAKNESS = '战车出手慢，须靠长戟掩护。遇步兵护弓且城堡忙，靶场可补劲弩，省木但成群更费金。推进按需另补攻城器。';
const FIRE_LANCER_WEAKNESS = '驻军占人口且箭塔耗石，前线施工被骚扰时投入难以回收';
const KOREANS_A_TECHS = ['39', '47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireKoreans() {
  const koreans = civFormationContent.find((entry) => entry.civ === 'Koreans');
  const [warWagon, fireLancer] = legacyFormationRoutes(koreans?.routes ?? []);
  if (!koreans || !warWagon || !fireLancer) throw new Error('missing Koreans formation routes');
  return { koreans, warWagon, fireLancer };
}

async function requireViews() {
  const { koreans } = requireKoreans();
  const [warWagon, fireLancer] = await projectFormationRoutes('Koreans', legacyFormationRoutes(koreans.routes), catalog);
  if (!warWagon?.duelHref || !warWagon.productionHref || !fireLancer?.duelHref || !fireLancer.productionHref) {
    throw new Error('missing Koreans formation projection links');
  }
  return { warWagon, fireLancer };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = paramsOf(href);
  expect(params.get('techs')).toBe('');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Koreans', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Koreans war wagon formation weakness update', () => {
  it('locks two-route order, exact first-route copy, unchanged second route bytes and zero structural drift', () => {
    const { koreans, warWagon, fireLancer } = requireKoreans();
    expect(koreans.routes.map((route) => route.id)).toEqual([
      'koreans-war-wagon-halberdier',
      'koreans-fire-lancer-garrison',
      'koreans-fire-lancer-wagon-arbalester',
      'koreans-halberdier-skirmisher-zero-gold',
      'koreans-feudal-archers',
      'koreans-castle-crossbowmen',
    ]);
    expect(koreans.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = koreans.routes[2]!;
    const low = koreans.routes[3]!;
    expect([high.goldTier, high.techs, high.units]).toEqual(['high', undefined, { core: [1903], choices: [[829], [492]] }]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', undefined, { core: [359, 6] }]);
    expect(warWagon.id).toBe(WAR_WAGON_ID);
    expect(warWagon.title).toBe(WAR_WAGON_TITLE);
    expect(warWagon.age).toBe(4);
    expect(warWagon.units).toEqual({ core: [359], choices: [[829], [492]] });
    expect(warWagon.weakness).toBe(WAR_WAGON_WEAKNESS);
    expect(WAR_WAGON_WEAKNESS).toHaveLength(49);
    expect(formationWeaknessLock[WAR_WAGON_ID]).toBe(WAR_WAGON_WEAKNESS);
    expect('buildings' in warWagon).toBe(false);
    expect('techs' in warWagon).toBe(false);
    expect(JSON.stringify(fireLancer)).toBe(
      JSON.stringify({
        id: FIRE_LANCER_ID,
        title: '前线箭塔＋驻扎精锐火矛兵＋攻城器',
        age: 4,
        units: { core: [1903] },
        buildings: [235],
        techs: [486],
        weakness: FIRE_LANCER_WEAKNESS,

        playbook: 'imperial-main-force',
        reviewIssue: 2114,
        goldTier: 'balanced',
      }),
    );
  });

  it('locks first-card entity links, choice defaults and mixed projection facts', async () => {
    const { warWagon } = await requireViews();
    expect([warWagon.unavailable, warWagon.ageLabel, warWagon.candidate]).toEqual([false, '帝王时代', false]);
    expect(warWagon.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Koreans' }]);
    expect(warWagon.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 829, zh: '精锐高丽战车', href: '/unit/829?civ=Koreans' }],
      [{ id: 492, zh: '劲弩手', href: '/unit/492?civ=Koreans' }],
    ]);
    expect(warWagon.supportEntities).toEqual([]);
    expect(warWagon.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the first card as ten halberdiers plus ten elite war wagons with empty-tech production', async () => {
    const { warWagon } = await requireViews();
    const decoded = decodeMixedDuel(paramsOf(warWagon.duelHref!));
    expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
    expect(decoded.input.a.civ).toBe('Koreans');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(KOREANS_A_TECHS);
    expect(decoded.input.a.rows).toEqual([
      { uid: '359', qty: '10' },
      { uid: '829', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('492');
    expect(decoded.input.b).toMatchObject({
      civ: 'Franks',
      age: '4',
      techs: FRANKS_IMPERIAL_TECHS,
      rows: [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    });
    expectProduction(warWagon, '/production?civ=Koreans&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C829%3A82%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 829, building: 82, count: '1' },
    ]);
  });

  it('keeps the fire-lancer garrison route projection byte-identical to its established defaults', async () => {
    const { fireLancer } = await requireViews();
    expect(fireLancer.duelHref).toBe('/duel?a=1903.Koreans.4.f&b=569.Franks.4.f&m=r');
    const params = paramsOf(fireLancer.duelHref!);
    expect([params.get('m'), params.get('a'), params.get('b')]).toEqual(['r', '1903.Koreans.4.f', '569.Franks.4.f']);
    const fallback: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 1903, civ: 'Koreans', age: 4, ageSet: true, techs: 'f' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
    expect(fireLancer.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1903, zh: '精锐火矛兵', href: '/unit/1903?civ=Koreans' }]);
    expect(fireLancer.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 235, kind: 'building', zh: '大型箭塔', href: '/building/235?civ=Koreans' },
      { id: 486, kind: 'tech', zh: '邑城', href: '/tech/486?civ=Koreans' },
    ]);
    expectProduction(fireLancer, '/production?civ=Koreans&age=4&walk=3&farm=1&techs=&rows=1903%3A12%3A1', [{ unit: 1903, building: 12, count: '1' }]);
  });
});
