import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { countForBudget } from '../../src/domain/duel';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const TOWERS_ID = 'monaspa-towers';
const FIELD_ID = 'georgians-monaspa-field';
const FIELD_TITLE = '野战莫纳斯帕／阿兹瑙里全骑乘骑射变体';
const TOWERS_WEAKNESS = '箭塔静态且可被绕开，石料与前线安全施工窗口限制推进速度';
const FIELD_WEAKNESS = '骑射缺扳指、锁甲。莫纳斯帕成群或占高地仍忌长戟。平地遇密集枪弓，能安全展开并控火防误伤才补重型投石车，否则转场';
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_TOWERS: CivFormationRoute = {
  id: TOWERS_ID,
  title: '精锐莫纳斯帕＋箭塔',
  age: 4,
  units: { core: [1805] },
  buildings: [235],
  techs: [923],
  weakness: TOWERS_WEAKNESS,

  playbook: 'imperial-main-force',
  reviewIssue: 2112,
  goldTier: 'balanced',
};

function requireGeorgians() {
  const georgians = civFormationContent.find((entry) => entry.civ === 'Georgians');
  const [towers, field] = legacyFormationRoutes(georgians?.routes ?? []);
  if (!georgians || !towers || !field) throw new Error('missing Georgians formation routes');
  return { georgians, towers, field };
}

async function requireViews() {
  const { georgians } = requireGeorgians();
  const [towers, field] = await projectFormationRoutes('Georgians', legacyFormationRoutes(georgians.routes), catalog);
  if (!towers?.duelHref || !towers.productionHref || !field?.duelHref || !field.productionHref) throw new Error('missing Georgians formation projection links');
  return { towers, field };
}

function entityFacts(view: FormationRouteView) {
  return {
    coreUnits: view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href })),
    choiceGroups: view.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href }))),
    supportEntities: view.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href })),
  };
}

function expectProduction(view: FormationRouteView, href: string) {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Georgians', age: 4, walk: 3, farm: 1, techs: [], rows: [{ unit: 1805, building: 82, count: '1' }] });
  expect(decoded.config.techs).not.toContain(588);
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Georgians monaspa field formation weakness', () => {
  it('locks exact two-route order, unchanged tower route and the field route with only its weakness rewritten', () => {
    const { georgians, towers, field } = requireGeorgians();
    expect(georgians.routes.map((route) => route.id)).toEqual([
      'monaspa-towers',
      'georgians-monaspa-field',
      'georgians-cavalry-so-ranged',
      'georgians-halberdier-hussar-zero-gold',
      'georgians-feudal-scouts',
      'georgians-castle-knights',
    ]);
    expect(georgians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = georgians.routes[2]!;
    const low = georgians.routes[3]!;
    expect([high.goldTier, high.techs, high.units]).toEqual([
      'high',
      [924],
      {
        core: [],
        choices: [
          [441, 588, 474],
          [1805, 588, 6],
        ],
      },
    ]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', [924], { core: [359, 441] }]);
    expect(towers).toEqual(BASELINE_TOWERS);
    expect(field).toEqual({
      id: FIELD_ID,
      title: FIELD_TITLE,
      age: 4,
      units: { core: [], choices: [[1805], [441, 474]] },
      buildings: [1806],
      techs: [924],
      weakness: FIELD_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '保住已有骑士，城堡能连续出兵、能集结时改莫纳斯帕。缺城堡别预支人口减免，翼骑配重骑射是另一整组，怕枪阵分割。',
      goldTier: 'balanced',
    });
    expect(FIELD_WEAKNESS).toHaveLength(55);
    expect(formationLineup(field)).toEqual([1805]);
  });

  it('locks all original choice groups and support links for both routes', async () => {
    const { towers, field } = await requireViews();
    expect(entityFacts(towers)).toEqual({
      coreUnits: [{ id: 1805, zh: '精锐莫纳斯帕', href: '/unit/1805?civ=Georgians' }],
      choiceGroups: [],
      supportEntities: [
        { id: 235, kind: 'building', zh: '大型箭塔', href: '/building/235?civ=Georgians' },
        { id: 923, kind: 'tech', zh: '斯万箭塔', href: '/tech/923?civ=Georgians' },
      ],
    });
    expect(entityFacts(field)).toEqual({
      coreUnits: [],
      choiceGroups: [
        [{ id: 1805, zh: '精锐莫纳斯帕', href: '/unit/1805?civ=Georgians' }],
        [
          { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Georgians' },
          { id: 474, zh: '重装骑射手', href: '/unit/474?civ=Georgians' },
        ],
      ],
      supportEntities: [
        { id: 1806, kind: 'building', zh: '强化教堂', href: '/building/1806?civ=Georgians' },
        { id: 924, kind: 'tech', zh: '阿兹瑙里骑兵', href: '/tech/924?civ=Georgians' },
      ],
    });
    expect([towers.unavailable, field.unavailable, towers.candidate, field.candidate]).toEqual([false, false, false, false]);
    expect(field.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the field default as an equal-resources monaspa duel with 28 monaspa against 22 paladins at budget 3000', async () => {
    const { field } = await requireViews();
    expect(field.duelHref).toBe('/duel?a=1805.Georgians.4.f&b=569.Franks.4.f&m=r');
    const params = new URL(`https://test.local${field.duelHref}`).searchParams;
    const fallback: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    expect(params.get('m')).toBe('r');
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 1805, civ: 'Georgians', age: 4, ageSet: true, techs: 'f' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
    expect([countForBudget(CORE.unitById[1805]!.cost, 3000), countForBudget(CORE.unitById[569]!.cost, 3000)]).toEqual([28, 22]);
  });

  it('decodes both production links as one empty-tech castle monaspa row without heavy onager or extra technology', async () => {
    const { towers, field } = await requireViews();
    const href = '/production?civ=Georgians&age=4&walk=3&farm=1&techs=&rows=1805%3A82%3A1';
    expectProduction(towers, href);
    expectProduction(field, href);
  });
});
