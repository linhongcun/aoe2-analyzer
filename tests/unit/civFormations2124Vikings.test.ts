import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CIV = 'Vikings';
const BERSERK_ID = 'vikings-berserk-skirmisher-siege';
const TARGET_ID = 'vikings-bogsveigar-arbalest-pikeman';
const BERSERK_TITLE = '酋长精锐狂战士＋精锐掷矛手';
const TARGET_TITLE = '博格斯维加尔劲弩手＋酋长护卫（长枪兵／冠军剑士）';
const BERSERK_WEAKNESS = '维京无长戟兵、火枪手、手推炮、重型投石车、重装骑马弩、翼骑、游侠与骑射';
const TARGET_WEAKNESS = '劲弩缺扳指，长枪不能升长戟。对纯重骑或缺金时用长枪。重骑混弓时，已研酋长且能供双金再考虑冠军。酋长也强化长枪';
const BERSERK_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '463', '602'];
const TARGET_TECHS = ['47', '49', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '463', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireVikingsRoutes() {
  const vikings = civFormationContent.find((entry) => entry.civ === CIV);
  const [berserk, target] = legacyFormationRoutes(vikings?.routes ?? []);
  if (!vikings || !berserk || !target) throw new Error('missing Vikings formation routes');
  return { vikings, berserk, target };
}

async function requireVikingsViews() {
  const { vikings } = requireVikingsRoutes();
  const views = await projectFormationRoutes(CIV, legacyFormationRoutes(vikings.routes), catalog);
  if (views.length !== 2) throw new Error('missing Vikings formation projections');
  return views as [FormationRouteView, FormationRouteView];
}

function expectMixed(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectProduction(view: FormationRouteView, rows: { unit: number; building: number; count: string }[]) {
  if (!view.productionHref) throw new Error(`missing production href for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
}

describe('Vikings bogsveigar arbalest escort formation', () => {
  it('locks the two formal routes, unchanged berserk card and exact target fields', () => {
    const { vikings, berserk, target } = requireVikingsRoutes();
    expect(vikings.routes.map((route) => route.id)).toEqual([
      'vikings-berserk-skirmisher-siege',
      'vikings-bogsveigar-arbalest-pikeman',
      'vikings-pikeman-skirmisher-zero-gold',
      'vikings-feudal-men-at-arms',
      'vikings-castle-crossbow-pikemen',
    ]);
    expect(berserk).toEqual({
      id: BERSERK_ID,
      title: BERSERK_TITLE,
      age: 4,
      units: { core: [694, 6] },
      weakness: BERSERK_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2124,
      goldTier: 'balanced',
});
    expect(target).toEqual({
      id: TARGET_ID,
      title: TARGET_TITLE,
      age: 4,
      units: { core: [492], choices: [[358], [567]] },
      weakness: TARGET_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '有弩群先升劲弩，现成长枪防骑。敌步兵压线且有剑士积累和双金才换冠军，博格斯维加尔与酋长在城堡分开研。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
});
    expect([TARGET_TITLE, TARGET_WEAKNESS].map((text) => text.length)).toEqual([24, 54]);
    expect(vikings.routes.flatMap((route) => [route.candidate, route.techs, route.buildings])).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [463],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(vikings.routes.map(formationLineup)).toEqual([[694, 6], [492, 358], [358, 6], [75], [24, 358]]);
    const low = vikings.routes[2]!;
    expect([low.id, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual(['vikings-pikeman-skirmisher-zero-gold', 2358, 'low', undefined]);
  });

  it('projects target core and two escort choices with only pikeman as the default', async () => {
    const [, target] = await requireVikingsViews();
    expect([target.unavailable, target.ageLabel, target.candidate]).toEqual([false, '帝王时代', false]);
    expect(target.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 492, zh: '劲弩手', href: '/unit/492?civ=Vikings' }]);
    expect(target.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 358, zh: '长枪兵', href: '/unit/358?civ=Vikings' }],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Vikings' }],
    ]);
    expect(target.supportEntities).toEqual([]);
    expect(target.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes both imperial mixed duels and empty-tech production links', async () => {
    const [berserk, target] = await requireVikingsViews();
    expectMixed(berserk, BERSERK_TECHS, [
      { uid: '694', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectMixed(target, TARGET_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '358', qty: '10' },
    ]);
    expectProduction(berserk, [
      { unit: 694, building: 82, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
    expectProduction(target, [
      { unit: 492, building: 87, count: '1' },
      { unit: 358, building: 12, count: '1' },
    ]);
  });
});
