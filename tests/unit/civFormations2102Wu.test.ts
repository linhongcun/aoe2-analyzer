import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const RANGED_ID = 'wu-ranged-by-opponent';
const FRONTLINE_ID = 'wu-jian-heiguang-frontline';
const HALB_ARB_ID = 'wu-halberdier-arbalester';
const RANGED_WEAKNESS = '吴缺射手锁甲和扳指，劲弩正面怕满配强弓，精锐掷矛又依赖敌弓成群';
const FRONTLINE_WEAKNESS = '重装黑光铠骑兵耗金且怕长戟阵；剑士低血变身扣远甲畏强弓齐射，仅作低成本过渡前排';
const HALB_ARB_TITLE = '长戟兵护劲弩手抗纯骑';
const HALB_ARB_WEAKNESS = '已有劲弩遇纯骑，补长戟守线。敌骑有弓手掩护时别照搬，弓手成群再考虑精锐掷矛手。';
const MIXED_WU_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '602'];
const FRANKS_MIXED_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_WU_ROUTES: CivFormationRoute[] = [
  {
    id: RANGED_ID,
    title: '劲弩反步／掷矛反弓',
    age: 4,
    units: { core: [], choices: [[492], [6]] },
    weakness: RANGED_WEAKNESS,

    playbook: 'imperial-main-force',
    when: '存弓升劲弩打步兵；弓压重可整组改精矛。已有劲弩对纯骑可选原单长戟护弓，敌骑有弓掩护时不能照搬。',
    goldTier: 'balanced',
    choiceGoldTiers: ['balanced', 'low'],
  },
  {
    id: FRONTLINE_ID,
    title: '剑士／重装黑光铠骑兵',
    age: 4,
    units: { core: [], choices: [[1974], [1946]] },
    weakness: FRONTLINE_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2102,
    goldTier: 'balanced',
  },
];

function requireWu() {
  const wu = civFormationContent.find((entry) => entry.civ === 'Wu');
  const [ranged, frontline, halbArb] = legacyFormationRoutes(wu?.routes ?? []);
  if (!wu || !ranged || !frontline || !halbArb) throw new Error('missing Wu formation routes');
  return { wu, ranged, frontline, halbArb };
}

async function requireWuViews() {
  const { wu } = requireWu();
  const [ranged, frontline, halbArb] = await projectFormationRoutes('Wu', legacyFormationRoutes(wu.routes), catalog);
  if (!ranged?.duelHref || !ranged.productionHref || !frontline?.duelHref || !frontline.productionHref || !halbArb?.duelHref || !halbArb.productionHref) {
    throw new Error('missing Wu formation projection links');
  }
  return { ranged, frontline, halbArb };
}

function expectSingleDuel(view: FormationRouteView, a: string): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('r');
  expect(params.get('a')).toBe(a);
  expect(params.get('b')).toBe('569.Franks.4.f');
}

function expectWuProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Wu', age: 4, walk: 3, farm: 1, techs: [], rows });
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

function projectionFacts(view: FormationRouteView) {
  return {
    ageLabel: view.ageLabel,
    candidate: view.candidate,
    coreUnits: view.coreUnits,
    choiceGroups: view.choiceGroups,
    supportEntities: view.supportEntities,
    unavailable: view.unavailable,
    duelHref: view.duelHref,
    productionHref: view.productionHref,
    actionHint: view.actionHint,
  };
}

describe('Wu halberdier-arbalester anti-cavalry formation', () => {
  it('locks exact route order, formal status, untouched first two routes and the appended route field by field', () => {
    const { wu, ranged, frontline, halbArb } = requireWu();
    expect(wu.routes.map((route) => route.id)).toEqual([
      'wu-ranged-by-opponent',
      'wu-jian-heiguang-frontline',
      'wu-halberdier-arbalester',
      'wu-halberdier-onager-ranged',
      'wu-feudal-archers',
      'wu-castle-crossbowmen',
    ]);
    expect(wu.routes.map((route) => route.age)).toEqual([4, 4, 4, 4, 2, 3]);
    expect(wu.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(ranged).toEqual(BASELINE_WU_ROUTES[0]);
    expect(frontline).toEqual(BASELINE_WU_ROUTES[1]);
    expect(halbArb).toEqual({
      id: HALB_ARB_ID,
      title: HALB_ARB_TITLE,
      age: 4,
      units: { core: [359, 492] },
      weakness: HALB_ARB_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2102,
      goldTier: 'balanced',
});
    expect([HALB_ARB_TITLE.length, HALB_ARB_WEAKNESS.length]).toEqual([10, 39]);
    expect('choices' in halbArb.units).toBe(false);
    expect('buildings' in halbArb).toBe(false);
    expect('techs' in halbArb).toBe(false);
  });

  it('locks appended-route unit detail links, formal presentation facts and mixed action hint', async () => {
    const { ranged, frontline, halbArb } = await requireWuViews();
    expect([ranged.unavailable, frontline.unavailable, halbArb.unavailable]).toEqual([false, false, false]);
    expect([ranged.ageLabel, frontline.ageLabel, halbArb.ageLabel]).toEqual(['帝王时代', '帝王时代', '帝王时代']);
    expect([ranged.candidate, frontline.candidate, halbArb.candidate]).toEqual([false, false, false]);
    expect(halbArb.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Wu' },
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Wu' },
    ]);
    expect(halbArb.coreUnits.every(({ href }) => href.includes('?civ=Wu'))).toBe(true);
    expect(halbArb.choiceGroups).toEqual([]);
    expect(halbArb.supportEntities).toEqual([]);
    expect(halbArb.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes the first choice-only route as arbalester equal-cost duel and archery-range production', async () => {
    const { ranged } = await requireWuViews();
    expectSingleDuel(ranged, '492.Wu.4.f');
    expectWuProduction(ranged, '/production?civ=Wu&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1', [{ unit: 492, building: 87, count: '1' }]);
  });

  it('decodes the second choice-only route as swordsman equal-cost duel and barracks production', async () => {
    const { frontline } = await requireWuViews();
    expectSingleDuel(frontline, '1974.Wu.4.f');
    expectWuProduction(frontline, '/production?civ=Wu&age=4&walk=3&farm=1&techs=&rows=1974%3A12%3A1', [{ unit: 1974, building: 12, count: '1' }]);
  });

  it('decodes the appended route as ten halberdiers plus ten arbalesters without copying sample battle counts', async () => {
    const { halbArb } = await requireWuViews();
    if (!halbArb.duelHref) throw new Error('missing Wu halberdier-arbalester duel href');
    const params = new URL(`https://test.local${halbArb.duelHref}`).searchParams;
    expect(params.get('m')).toBe('mix');
    const decoded = decodeMixedDuel(params);
    expect(decoded.errors).toEqual([]);
    expect(decoded.input.a.civ).toBe('Wu');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(MIXED_WU_TECHS);
    expect(decoded.input.a.rows).toEqual([
      { uid: '359', qty: '10' },
      { uid: '492', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => [row.uid, row.qty])).toEqual([
      ['359', '10'],
      ['492', '10'],
    ]);
    expect(decoded.input.b.civ).toBe('Franks');
    expect(decoded.input.b.age).toBe('4');
    expect(decoded.input.b.techs).toEqual(FRANKS_MIXED_TECHS);
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    expect(decoded.input.b.rows.map((row) => [row.uid, row.qty])).toEqual([
      ['569', '10'],
      ['359', '10'],
    ]);
    const allRows = [...decoded.input.a.rows, ...decoded.input.b.rows];
    expect(allRows.map((row) => row.qty)).toEqual(['10', '10', '10', '10']);
    expect(allRows.filter((row) => ['33', '28', '29'].includes(row.qty))).toEqual([]);
    expect(allRows.filter((row) => ['33', '28', '29'].includes(row.uid))).toEqual([]);
    expectWuProduction(halbArb, '/production?civ=Wu&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C492%3A87%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
  });

  it('keeps the original two Wu default tool projections equivalent to the established two-route baseline', async () => {
    const current = await requireWuViews();
    const baseline = await projectFormationRoutes('Wu', BASELINE_WU_ROUTES, catalog);
    const [baselineRanged, baselineFrontline] = baseline;
    if (!baselineRanged || !baselineFrontline) throw new Error('missing Wu baseline projections');
    expect(projectionFacts(current.ranged)).toEqual(projectionFacts(baselineRanged));
    expect(projectionFacts(current.frontline)).toEqual(projectionFacts(baselineFrontline));
    expect(current.ranged.duelHref).toBe('/duel?a=492.Wu.4.f&b=569.Franks.4.f&m=r');
    expect(current.frontline.duelHref).toBe('/duel?a=1974.Wu.4.f&b=569.Franks.4.f&m=r');
    expect([current.ranged.productionHref, current.frontline.productionHref]).toEqual([
      '/production?civ=Wu&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1',
      '/production?civ=Wu&age=4&walk=3&farm=1&techs=&rows=1974%3A12%3A1',
    ]);
  });
});
