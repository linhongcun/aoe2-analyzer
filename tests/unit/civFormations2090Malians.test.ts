import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationEntityDomId } from '../../src/features/formations/logic/useFormationsReturn';
import { legacyFormationRoutes } from './legacyFormations';

const ROUTE_ID = 'malians-light-cavalry-gbeto';
const SECOND_ROUTE_ID = 'malians-farimba-cav-champ-field';
const LOW_ROUTE_ID = 'malians-pikeman-light-cavalry-zero-gold';
const TITLE = '精锐飞刀女兵配轻型骑兵或冠军剑士';
const WEAKNESS = '轻骑怕长戟，适合侧袭。遇长戟护弓，步兵升级齐、有余金可换冠军守线，别追骑射。攻城器按需另补。';
const SECOND_TITLE = '死士骑兵／冠军剑士';
const SECOND_WEAKNESS = '死士马厩线需城堡研究且持续耗金，冠军线腿慢怕机动拉扯';
const FIRST_DUEL_TECHS = ['39', '67', '68', '74', '76', '77', '80', '81', '82', '215', '435', '577', '602'];
const SECOND_DUEL_TECHS = ['39', '67', '68', '80', '81', '82', '435', '577'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const SIEGE_UNIT_IDS = ['36', '331', '542', '588'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireMaliansRoutes() {
  const malians = civFormationContent.find((entry) => entry.civ === 'Malians');
  const [gbeto, farimba] = legacyFormationRoutes(malians?.routes ?? []);
  if (!malians || !gbeto || !farimba) throw new Error('missing Malians formation routes');
  return { malians, gbeto, farimba };
}

async function requireMaliansViews() {
  const { malians } = requireMaliansRoutes();
  const [gbetoView, farimbaView] = await projectFormationRoutes('Malians', legacyFormationRoutes(malians.routes), catalog);
  if (!gbetoView?.duelHref || !gbetoView.productionHref || !farimbaView?.duelHref || !farimbaView.productionHref) {
    throw new Error('missing Malians formation projection links');
  }
  return { gbetoView, farimbaView };
}

function expectMaliansDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Malians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
  expect(decoded.input.a.rows.map((row) => row.uid).filter((uid) => SIEGE_UNIT_IDS.includes(uid))).toEqual([]);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectMaliansProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Malians');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(567);
  expect(decoded.config.rows.map((row) => row.unit).filter((uid) => SIEGE_UNIT_IDS.includes(String(uid)))).toEqual([]);
}

describe('Malians gbeto formation partner choices', () => {
  it('locks route order, exact copy, choice structure, entity links and unique entity ids', async () => {
    const { malians, gbeto, farimba } = requireMaliansRoutes();
    expect(malians.routes.map((route) => route.id)).toEqual([
      'malians-light-cavalry-gbeto',
      'malians-farimba-cav-champ-field',
      'malians-pikeman-light-cavalry-zero-gold',
      'malians-feudal-men-at-arms',
      'malians-castle-long-swordsmen',
    ]);
    expect(gbeto).toEqual({
      id: ROUTE_ID,
      title: TITLE,
      age: 4,
      units: { core: [1015], choices: [[546], [567]] },
      weakness: WEAKNESS,

      playbook: 'imperial-main-force',
      when: '城堡能续才用飞刀女兵。能绕后选轻骑，已有剑士、正面需挡步兵才换冠军。死士强化骑兵，未研不算，双金吃紧停新线。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
});
    expect(WEAKNESS).toHaveLength(46);
    expect(farimba).toEqual({
      id: SECOND_ROUTE_ID,
      title: SECOND_TITLE,
      age: 4,
      units: { core: [], choices: [[283, 330], [567]] },
      weakness: SECOND_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2090,
      goldTier: 'high',
      choiceGoldTiers: ['high', 'balanced'],
});
    const low = malians.routes[2]!;
    expect([low.id, low.units, low.techs, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual([LOW_ROUTE_ID, { core: [358, 546] }, [577], 2358, 'low', undefined]);

    const { gbetoView, farimbaView } = await requireMaliansViews();
    expect([gbetoView.unavailable, farimbaView.unavailable]).toEqual([false, false]);
    expect([gbetoView.ageLabel, farimbaView.ageLabel]).toEqual(['帝王时代', '帝王时代']);
    expect([gbetoView.candidate, farimbaView.candidate]).toEqual([false, false]);
    expect(gbetoView.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(farimbaView.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(gbetoView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1015, zh: '精锐飞刀女兵', href: '/unit/1015?civ=Malians' }]);
    expect(gbetoView.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Malians' }],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Malians' }],
    ]);
    expect(farimbaView.coreUnits).toEqual([]);
    expect(farimbaView.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [
        { id: 283, zh: '重装骑士', href: '/unit/283?civ=Malians' },
        { id: 330, zh: '重装骆驼兵', href: '/unit/330?civ=Malians' },
      ],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Malians' }],
    ]);
    expect([gbetoView.supportEntities, farimbaView.supportEntities]).toEqual([[], []]);

    const firstEntities = [...gbetoView.coreUnits, ...gbetoView.choiceGroups.flat()];
    const firstDomIds = firstEntities.map((entity) => formationEntityDomId(ROUTE_ID, entity));
    expect(firstDomIds).toEqual([`formation-${ROUTE_ID}-unit-1015`, `formation-${ROUTE_ID}-unit-546`, `formation-${ROUTE_ID}-unit-567`]);
    expect(new Set(firstDomIds).size).toBe(firstDomIds.length);
    expect(firstDomIds.filter((id) => id === `formation-${ROUTE_ID}-unit-1015`)).toHaveLength(1);

    const secondEntities = [...farimbaView.coreUnits, ...farimbaView.choiceGroups.flat()];
    const secondDomIds = secondEntities.map((entity) => formationEntityDomId(SECOND_ROUTE_ID, entity));
    expect(secondDomIds).toEqual([`formation-${SECOND_ROUTE_ID}-unit-283`, `formation-${SECOND_ROUTE_ID}-unit-330`, `formation-${SECOND_ROUTE_ID}-unit-567`]);
    expect(new Set(secondDomIds).size).toBe(secondDomIds.length);
    expect(`formation-${SECOND_ROUTE_ID}-unit-567`).not.toBe(`formation-${ROUTE_ID}-unit-567`);
  });

  it('projects the reversed gbeto-first default lineup without champion or siege units', async () => {
    const { gbetoView } = await requireMaliansViews();
    expectMaliansDuel(gbetoView, FIRST_DUEL_TECHS, [
      { uid: '1015', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expectMaliansProduction(gbetoView, '/production?civ=Malians&age=4&walk=3&farm=1&techs=&rows=1015%3A82%3A1%2C546%3A101%3A1', [
      { unit: 1015, building: 82, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
  });

  it('keeps the second route structure and first-choice projection unchanged', async () => {
    const { farimbaView } = await requireMaliansViews();
    expectMaliansDuel(farimbaView, SECOND_DUEL_TECHS, [
      { uid: '283', qty: '10' },
      { uid: '330', qty: '10' },
    ]);
    expectMaliansProduction(farimbaView, '/production?civ=Malians&age=4&walk=3&farm=1&techs=&rows=283%3A101%3A1%2C330%3A101%3A1', [
      { unit: 283, building: 101, count: '1' },
      { unit: 330, building: 101, count: '1' },
    ]);
  });
});
