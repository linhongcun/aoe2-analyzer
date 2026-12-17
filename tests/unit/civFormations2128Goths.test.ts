import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CIV = 'Goths';
const ROUTE_ID = 'goths-huskarl-halberdier';
const TITLE = '精锐近卫军＋长戟兵／冠军剑士';
const WEAKNESS = '缺步兵钢甲。城堡可出近卫军，改从兵营出须先在城堡研究无政府。重骑多配长戟，遇强步兵护弓可多花金换冠军。拆防另加手推炮';
const DUEL_TECHS = ['67', '68', '74', '75', '76', '215'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireGothsRoute() {
  const goths = civFormationContent.find((entry) => entry.civ === CIV);
  const route = goths?.routes[0];
  if (!goths || !route || goths.routes.length !== 4) throw new Error('missing Goths formation route');
  return { goths, route };
}

async function requireGothsView() {
  const { goths } = requireGothsRoute();
  const views = await projectFormationRoutes(CIV, legacyFormationRoutes(goths.routes), catalog);
  const view = views[0];
  if (!view) throw new Error('missing Goths formation projection');
  return view;
}

function expectMixed(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(DUEL_TECHS);
  expect(decoded.input.a.techs).not.toContain('16');
  expect(decoded.input.a.rows).toEqual([
    { uid: '761', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('567');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
}

describe('Goths huskarl escort formation', () => {
  it('locks the single formal route, exact copy, choices and default lineup', () => {
    const { goths, route } = requireGothsRoute();
    expect(goths.routes.map((item) => item.id)).toEqual(['goths-huskarl-halberdier', 'goths-halberdier-skirmisher-zero-gold', 'goths-feudal-men-at-arms', 'goths-castle-long-swordsmen']);
    expect(route).toEqual({
      id: ROUTE_ID,
      title: TITLE,
      age: 4,
      units: { core: [761], choices: [[359], [567]] },
      techs: [16, 457],
      weakness: WEAKNESS,
      playbook: 'imperial-main-force',
      when: '从城堡版转兵营版先研无政府，精锐另升。长戟挡骑，敌剑士多、金够才换冠军。两兵若同营会排队，炮不在默认组。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
});
    expect([TITLE, WEAKNESS].map((text) => text.length)).toEqual([14, 58]);
    expect([route.candidate, route.techs, route.buildings]).toEqual([undefined, [16, 457], undefined]);
    const low = goths.routes[1]!;
    expect([low.id, low.units, low.techs, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual(['goths-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined, 2358, 'low', undefined]);
    expect(formationLineup(route)).toEqual([761, 359]);
  });

  it('projects one core huskarl and two infantry choices without bombard cannon support', async () => {
    const view = await requireGothsView();
    expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 761, zh: '精锐近卫军', href: '/unit/761?civ=Goths' }]);
    expect(view.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Goths' }],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Goths' }],
    ]);
    expect(view.supportEntities).toEqual([
      { id: 16, kind: 'tech', zh: '无政府', href: '/tech/16?civ=Goths', unavailable: false },
      { id: 457, kind: 'tech', zh: '井喷', href: '/tech/457?civ=Goths', unavailable: false },
    ]);
    expect(view.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes mixed PK without anarchy and production with barracks huskarls gated by anarchy', async () => {
    const view = await requireGothsView();
    expectMixed(view);
    if (!view.productionHref) throw new Error('missing Goths production href');
    const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decoded.errors).toEqual([]);
    expect(decoded.config.civ).toBe(CIV);
    expect(decoded.config.age).toBe(4);
    expect(decoded.config.walk).toBe(3);
    expect(decoded.config.farm).toBe(1);
    expect(decoded.config.techs).toEqual([16]);
    expect(decoded.config.rows).toEqual([
      { unit: 761, building: 12, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    expect(decoded.config.rows.map((row) => row.unit)).not.toContain(36);
  });
});
