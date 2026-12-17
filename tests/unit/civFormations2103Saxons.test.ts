import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationEntityDomId } from '../../src/features/formations/logic/useFormationsReturn';
import { legacyFormationRoutes } from './legacyFormations';

const FIELD_ID = 'saxons-mounted-crossbow-field';
const GUARD_ID = 'saxons-arbalester-guard';
const RETAINER_ID = 'saxons-retainer-tower';
const TOWER_ID = 'saxons-arbalester-tower';
const GUARD_TITLE = '劲弩手配长戟兵挡重骑，遇长戟护弓且有金改配精锐瓦兰吉卫队';
const GUARD_WEAKNESS = '卫队耗金。研究盾墙后步兵成群才加甲。步兵按实控城镇中心和城堡总数每座减 5%，上限 20%';
const GUARD_DUEL_TECHS = ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const TOWER_DUEL_TECHS = ['39', '47', '67', '68', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const DEFAULT_SIDE: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
const catalog = { core: CORE, trees: treesJson as unknown as Trees };
const V02110_PROJECTIONS = {
  field: {
    duel: '/duel?a=2701.Saxons.4.f&b=569.Franks.4.f&m=r',
    production: '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=2701%3A87%3A1',
  },
  retainer: {
    duel: '/duel?a=2706.Saxons.4.f&b=569.Franks.4.f&m=r',
    production: '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=2706%3A82%3A1%2C331%3A82%3A1',
  },
  tower: {
    duel: '/duel?m=mix&rule=frontline-v3&data=DE-188329%7Caoe2techtree%3Ae56728e76b7d08301fba7b18d5f16bc8554c109a%7Cdat%3Ad0aefd92428e2215d6f4d9b1d544901e6f171e19183f9e0b88218de5153a337f%7Chalfon%3A7f96c37fc5f63c7141ec7d88e91c627beb375b28&ma=%7B%22civ%22%3A%22Saxons%22%2C%22age%22%3A%224%22%2C%22techs%22%3A%5B%2239%22%2C%2247%22%2C%2267%22%2C%2268%22%2C%2281%22%2C%2282%22%2C%22199%22%2C%22200%22%2C%22201%22%2C%22211%22%2C%22212%22%2C%22219%22%2C%22435%22%2C%22437%22%5D%2C%22rows%22%3A%5B%7B%22uid%22%3A%22492%22%2C%22qty%22%3A%2210%22%7D%2C%7B%22uid%22%3A%22441%22%2C%22qty%22%3A%2210%22%7D%5D%7D&mb=%7B%22civ%22%3A%22Franks%22%2C%22age%22%3A%224%22%2C%22techs%22%3A%5B%2239%22%2C%2267%22%2C%2268%22%2C%2274%22%2C%2275%22%2C%2276%22%2C%2277%22%2C%2280%22%2C%2281%22%2C%2282%22%2C%22215%22%2C%22602%22%5D%2C%22rows%22%3A%5B%7B%22uid%22%3A%22569%22%2C%22qty%22%3A%2210%22%7D%2C%7B%22uid%22%3A%22359%22%2C%22qty%22%3A%2210%22%7D%5D%7D',
    production: '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C441%3A101%3A1',
  },
} as const;

function requireSaxonsRoutes() {
  const saxons = civFormationContent.find((entry) => entry.civ === 'Saxons');
  const [field, guard, retainer, tower] = legacyFormationRoutes(saxons?.routes ?? []);
  if (!saxons || !field || !guard || !retainer || !tower) throw new Error('missing Saxons formation routes');
  return { saxons, field, guard, retainer, tower };
}

async function requireSaxonsViews() {
  const { saxons } = requireSaxonsRoutes();
  const [field, guard, retainer, tower] = await projectFormationRoutes('Saxons', legacyFormationRoutes(saxons.routes), catalog);
  if (
    !field?.duelHref ||
    !field.productionHref ||
    !guard?.duelHref ||
    !guard.productionHref ||
    !retainer?.duelHref ||
    !retainer.productionHref ||
    !tower?.duelHref ||
    !tower.productionHref
  ) {
    throw new Error('missing Saxons formation projection links');
  }
  return { field, guard, retainer, tower };
}

function hrefParams(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectSingleDuel(view: FormationRouteView, uid: number): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = hrefParams(view.duelHref);
  expect(params.get('m')).toBe('r');
  expect(parseSide(params.get('a'), DEFAULT_SIDE)).toEqual({ uid, civ: 'Saxons', age: 4, ageSet: true, techs: 'f' });
  expect(parseSide(params.get('b'), DEFAULT_SIDE)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = hrefParams(view.duelHref);
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Saxons');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_DUEL_TECHS, rows: FRANKS_ROWS });
}

function expectProduction(view: FormationRouteView, href: string, rowsText: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = hrefParams(href);
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Saxons', String(view.route.age), '', rowsText]);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Saxons', age: view.route.age, walk: 3, farm: 1, techs: [], rows });
}

describe('Saxons arbalester guard formation conversion', () => {
  it('locks exact eight-route order, Imperial ages, zero remaining candidates, and the three pre-existing route records', () => {
    const { saxons, guard } = requireSaxonsRoutes();
    expect(saxons.routes.map((route) => route.id)).toEqual([
      'saxons-mounted-crossbow-field',
      'saxons-halberdier-onager-arbalester',
      'saxons-arbalester-guard',
      'saxons-retainer-tower',
      'saxons-arbalester-tower',
      'saxons-halberdier-skirmisher-zero-gold',
      'saxons-feudal-archers',
      'saxons-castle-crossbowmen',
    ]);
    expect(saxons.routes.map((route) => route.age)).toEqual([4, 4, 4, 4, 4, 4, 2, 3]);
    expect(saxons.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = saxons.routes[1]!;
    const low = saxons.routes[5]!;
    expect([high.goldTier, high.units, high.techs, high.reviewIssue, high.batchRoleOverrides, high.choiceGoldTiers]).toEqual(['high', { core: [359, 550, 492] }, [1464], 2355, { '550': 'siege-burst' }, undefined]);
    expect([low.goldTier, low.units, low.techs, low.reviewIssue, low.choiceGoldTiers]).toEqual(['low', { core: [359, 6] }, [1464], 2355, undefined]);
    expect(legacyFormationRoutes(saxons.routes).filter((route) => route.id !== GUARD_ID)).toEqual([
      {
        id: FIELD_ID,
        title: '满配重装骑马弩兵／精锐瓦兰吉卫队或劲弩手',
        age: 4,
        units: { core: [], choices: [[2701], [2704], [492]] },
        weakness: '撒克逊无手推炮，缺鼓风炉与骑兵钢甲',

        playbook: 'imperial-main-force',
        when: '沿存弓升劲弩。重装骑马弩、精锐瓦兰吉卫队和劲弩三选一。需护弓可查原单候选，不预支盾墙或满额实控建筑折扣。',
        goldTier: 'balanced',
      },
      {
        id: RETAINER_ID,
        title: '前线箭塔（后期大型箭塔）＋精锐扈从＋巨投',
        age: 4,
        units: { core: [2706, 331] },
        buildings: [235],
        techs: [1464],
        weakness: '前线箭塔投入受石料、安全施工窗口和城堡产能限制',

        playbook: 'imperial-main-force',
        reviewIssue: 2103,
        goldTier: 'balanced',
      },
      {
        id: TOWER_ID,
        title: '大型箭塔＋劲弩手＋翼骑兵',
        age: 4,
        units: { core: [492, 441] },
        buildings: [235],
        weakness: '无手推炮，缺鼓风炉与骑兵钢甲；枪兵封侧路时翼骑难切入，拆防仍须预留城堡队列出巨投',

        playbook: 'imperial-main-force',
        reviewIssue: 2103,
        goldTier: 'balanced',
      },
    ]);
    expect(guard).toEqual({
      id: GUARD_ID,
      title: GUARD_TITLE,
      age: 4,
      units: { core: [], choices: [[359, 492], [2704, 492]] },
      techs: [1464],
      weakness: GUARD_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '重骑压线先用长戟护劲弩；黄金充足且敌长戟或超远程拉扯时，切精锐瓦兰吉卫队前置突破。',
      reviewIssue: 2355,
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
    });
    expect([GUARD_TITLE.length, GUARD_WEAKNESS.length]).toEqual([28, 45]);
  });

  it('projects candidate entities in panel order with Saxons entity links and route-scoped DOM ids', async () => {
    const { field, guard, retainer, tower } = await requireSaxonsViews();
    expect([field.unavailable, guard.unavailable, retainer.unavailable, tower.unavailable]).toEqual([false, false, false, false]);
    expect([field.ageLabel, guard.ageLabel, retainer.ageLabel, tower.ageLabel]).toEqual(['帝王时代', '帝王时代', '帝王时代', '帝王时代']);
    expect([field.candidate, guard.candidate, retainer.candidate, tower.candidate]).toEqual([false, false, false, false]);
    expect(guard.coreUnits).toEqual([]);
    expect(guard.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [
        { id: 359, zh: '长戟兵', href: '/unit/359?civ=Saxons' },
        { id: 492, zh: '劲弩手', href: '/unit/492?civ=Saxons' },
      ],
      [
        { id: 2704, zh: '精锐瓦兰吉卫队', href: '/unit/2704?civ=Saxons' },
        { id: 492, zh: '劲弩手', href: '/unit/492?civ=Saxons' },
      ],
    ]);
    expect(guard.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1464, kind: 'tech', zh: '盾墙', href: '/tech/1464?civ=Saxons' },
    ]);
    expect(guard.supportEntities[0] && `#${guard.supportEntities[0].href}`).toBe('#/tech/1464?civ=Saxons');
    for (const entity of [...guard.coreUnits, ...guard.choiceGroups.flat(), ...guard.supportEntities]) expect(entity.href.endsWith('?civ=Saxons')).toBe(true);
    expect(guard.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(formationEntityDomId(FIELD_ID, { kind: 'unit', id: 492 })).toBe(`formation-${FIELD_ID}-unit-492`);
    expect(formationEntityDomId(GUARD_ID, { kind: 'unit', id: 492 })).toBe(`formation-${GUARD_ID}-unit-492`);
    expect(formationEntityDomId(GUARD_ID, { kind: 'unit', id: 2704 })).toBe(`formation-${GUARD_ID}-unit-2704`);
    expect(formationEntityDomId(TOWER_ID, { kind: 'unit', id: 492 })).toBe(`formation-${TOWER_ID}-unit-492`);
    expect(
      new Set([
        formationEntityDomId(FIELD_ID, { kind: 'unit', id: 492 }),
        formationEntityDomId(GUARD_ID, { kind: 'unit', id: 492 }),
        formationEntityDomId(GUARD_ID, { kind: 'unit', id: 2704 }),
        formationEntityDomId(TOWER_ID, { kind: 'unit', id: 492 }),
      ]).size,
    ).toBe(4);
  });

  it('decodes the first mounted-crossbow single-resource duel and exact production default', async () => {
    const { field } = await requireSaxonsViews();
    expectSingleDuel(field, 2701);
    expectProduction(field, '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=2701%3A87%3A1', '2701:87:1', [{ unit: 2701, building: 87, count: '1' }]);
  });

  it('decodes the converted guard as Halberdier plus Arbalester without Varangian or Shield Wall in either tool', async () => {
    const { guard } = await requireSaxonsViews();
    expectMixedDuel(guard, GUARD_DUEL_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '492', qty: '10' },
    ]);
    const decoded = decodeMixedDuel(hrefParams(guard.duelHref!));
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('2704');
    expect(decoded.input.a.techs).not.toContain('1464');
    expectProduction(guard, '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C492%3A87%3A1', '359:12:1,492:87:1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
    const production = decodeProduction(new URL(`https://test.local${guard.productionHref}`).search);
    expect(production.config.rows.map((row) => row.unit)).not.toContain(2704);
    expect(production.config.techs).not.toContain(1464);
  });

  it('decodes the retainer tower route as a 2706-only duel while preserving the trebuchet production row', async () => {
    const { retainer } = await requireSaxonsViews();
    expectSingleDuel(retainer, 2706);
    expect(retainer.duelHref).not.toContain('331');
    expectProduction(retainer, '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=2706%3A82%3A1%2C331%3A82%3A1', '2706:82:1,331:82:1', [
      { unit: 2706, building: 82, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);
  });

  it('decodes the arbalester tower mixed duel and exact production default', async () => {
    const { tower } = await requireSaxonsViews();
    expectMixedDuel(tower, TOWER_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expectProduction(tower, '/production?civ=Saxons&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C441%3A101%3A1', '492:87:1,441:101:1', [
      { unit: 492, building: 87, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
  });

  it('keeps the three pre-existing route projections byte-identical to the established defaults', async () => {
    const { field, retainer, tower } = await requireSaxonsViews();
    for (const [view, expected] of [
      [field, V02110_PROJECTIONS.field],
      [retainer, V02110_PROJECTIONS.retainer],
      [tower, V02110_PROJECTIONS.tower],
    ] as const) {
      expect(view.duelHref).toBe(expected.duel);
      expect(view.productionHref).toBe(expected.production);
    }
  });
});
