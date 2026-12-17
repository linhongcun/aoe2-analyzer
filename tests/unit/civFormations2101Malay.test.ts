import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const ELEPHANT_ID = 'malay-battle-elephant-progression';
const MIXED_ID = 'malay-elite-elephant-arbalester';
const SWORDSMAN_ID = 'malay-two-handed-swordsman-sustain';
const TITLE_ARROW = String.fromCharCode(0x2192);
const ELEPHANT_TITLE = `城堡时代象兵${TITLE_ARROW}经济允许时精锐象兵`;
const MIXED_TITLE = '精锐象兵＋劲弩手';
const SWORDSMAN_TITLE = '缺金持续补兵：双手剑士';
const ELEPHANT_WEAKNESS = '象兵仍耗食金且缺血统与后两级骑兵护甲，长戟和僧侣阻断接近时须停推';
const MIXED_WEAKNESS = '有弓群且金足再升精锐象兵和劲弩手。用劲弩清长戟，仍要防僧侣招降';
const SWORDSMAN_WEAKNESS = '强征兵役要先花食金研究，之后双手剑士补兵免金，仍怕强弓和重骑。断金只能护住已有劲弩，新训仍耗金';
const SINGLE_HINT = '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。';
const MIXED_HINT = '按本文明与当前时代带入主力混编 PK 与持续生产。';
const MALAY_MIXED_TECHS = ['39', '47', '67', '68', '75', '81', '199', '200', '201', '211', '212', '219', '437'];
const FRANKS_MIXED_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_FIRST: CivFormationRoute = {
  id: ELEPHANT_ID,
  title: ELEPHANT_TITLE,
  age: 3,
  units: { core: [1132] },
  weakness: ELEPHANT_WEAKNESS,

  playbook: 'castle-main-force',
  when: '食金可续才开折价象，保留已有弓升弩清枪。遇僧侣和枪墙停补象，重骑来用长枪护弓。',
};
const BASELINE_LAST: CivFormationRoute = {
  id: SWORDSMAN_ID,
  title: SWORDSMAN_TITLE,
  age: 4,
  units: { core: [473] },
  techs: [625],
  weakness: '强征兵役需额外食金，双手剑士又怕强弓风筝与重骑冲击',

  playbook: 'imperial-main-force',
  reviewIssue: 2344,
  goldTier: 'low',
};

function requireMalayRoutes() {
  const malay = civFormationContent.find((entry) => entry.civ === 'Malay');
  const [elephant, mixed, swordsman] = legacyFormationRoutes(malay?.routes ?? []);
  if (!malay || !elephant || !mixed || !swordsman) throw new Error('missing Malay formation routes');
  return { malay, elephant, mixed, swordsman };
}

async function requireMalayViews() {
  const { malay } = requireMalayRoutes();
  const [elephant, mixed, swordsman] = await projectFormationRoutes('Malay', legacyFormationRoutes(malay.routes), catalog);
  if (!elephant?.duelHref || !elephant.productionHref || !mixed?.duelHref || !mixed.productionHref || !swordsman?.duelHref || !swordsman.productionHref) {
    throw new Error('missing Malay formation projection links');
  }
  return { elephant, mixed, swordsman };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function entityFacts(view: FormationRouteView) {
  return view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }));
}

function expectSingleDuel(view: FormationRouteView, a: string, b: string): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = paramsOf(view.duelHref);
  expect([params.get('m'), params.get('bud')]).toEqual(['r', null]);
  expect([params.get('a'), params.get('b')]).toEqual([a, b]);
  const def = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] as number[] };
  expect(parseSide(params.get('a'), def)).toEqual({
    uid: Number(a.split('.')[0]),
    civ: 'Malay',
    age: view.route.age,
    ageSet: true,
    techs: view.route.age === 4 ? 'f' : 'c',
  });
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Malay', age: view.route.age, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Malay elephant-to-arbalester formation transition', () => {
  it('locks the three-route order, exact fields and unchanged baseline route structure', () => {
    const { malay, elephant, mixed, swordsman } = requireMalayRoutes();
    expect(malay.routes).toHaveLength(5);
    expect(malay.routes.map((route) => route.id)).toEqual([
      'malay-battle-elephant-progression',
      'malay-elite-elephant-arbalester',
      'malay-two-handed-swordsman-sustain',
      'malay-elephant-skirmisher-halb-arb',
      'malay-feudal-archers',
    ]);
    expect(malay.routes.map((route) => route.title)).toEqual([ELEPHANT_TITLE, MIXED_TITLE, SWORDSMAN_TITLE, '折价精锐象兵＋精锐掷矛手／长戟兵＋劲弩手', '封建步弓压制']);
    expect(malay.routes.map((route) => route.age)).toEqual([3, 4, 4, 4, 2]);
    expect(malay.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, false]);
    expect(malay.routes.map((route) => route.units)).toEqual([
      { core: [1132] },
      { core: [1134, 492] },
      { core: [473] },
      { core: [], choices: [[1134, 6], [359, 492]] },
      { core: [4] },
    ]);
    expect(malay.routes.map((route) => route.weakness)).toEqual([
      ELEPHANT_WEAKNESS,
      MIXED_WEAKNESS,
      SWORDSMAN_WEAKNESS,
      '象兵缺血统与后两级骑甲，怕长戟围杀与僧侣招降；拆防按需补手推炮',
      '怕斥候近身与掷矛手反制，木金断供时难以维持弓群',
    ]);
    expect([MIXED_TITLE, MIXED_WEAKNESS, SWORDSMAN_WEAKNESS].map((text) => text.length)).toEqual([8, 31, 47]);
    for (const route of malay.routes) expect([route.buildings, route.candidate]).toEqual([undefined, undefined]);
    expect(malay.routes.map((route) => route.techs)).toEqual([undefined, undefined, [625], undefined, undefined]);

    expect(elephant).toEqual(BASELINE_FIRST);
    expect(mixed).toEqual({
      id: MIXED_ID,
      title: MIXED_TITLE,
      age: 4,
      units: { core: [1134, 492] },
      weakness: MIXED_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '有存弓、折价象和金流才双升，劲弩先清枪，僧侣出现收象。缺金转双手剑前先研强征兵役，未研仍耗金，新训弓始终用金。',
      goldTier: 'high',
    });
    const { weakness: currentWeakness, ...currentRest } = swordsman;
    const { weakness: baselineWeakness, ...baselineRest } = BASELINE_LAST;
    expect(currentWeakness).not.toBe(baselineWeakness);
    expect(currentRest).toEqual(baselineRest);
  });

  it('projects all four unit links with Malay context, imperial labels and exact action hints', async () => {
    const { elephant, mixed, swordsman } = await requireMalayViews();
    expect([elephant.unavailable, mixed.unavailable, swordsman.unavailable]).toEqual([false, false, false]);
    expect([elephant.ageLabel, mixed.ageLabel, swordsman.ageLabel]).toEqual(['城堡时代', '帝王时代', '帝王时代']);
    expect([elephant.candidate, mixed.candidate, swordsman.candidate]).toEqual([false, false, false]);
    expect([elephant.actionHint, mixed.actionHint, swordsman.actionHint]).toEqual([SINGLE_HINT, MIXED_HINT, SINGLE_HINT]);
    expect(entityFacts(elephant)).toEqual([{ id: 1132, zh: '象兵', href: '/unit/1132?civ=Malay' }]);
    expect(entityFacts(mixed)).toEqual([
      { id: 1134, zh: '精锐象兵', href: '/unit/1134?civ=Malay' },
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Malay' },
    ]);
    expect(entityFacts(swordsman)).toEqual([{ id: 473, zh: '双手剑士', href: '/unit/473?civ=Malay' }]);
    expect([elephant.choiceGroups, mixed.choiceGroups, swordsman.choiceGroups]).toEqual([[], [], []]);
    expect([elephant.supportEntities, mixed.supportEntities]).toEqual([[], []]);
    expect(swordsman.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 625, kind: 'tech', zh: '强征兵役', href: '/tech/625?civ=Malay' },
    ]);
  });

  it('decodes the Castle elephant single-resource duel and production defaults', async () => {
    const { elephant } = await requireMalayViews();
    expectSingleDuel(elephant, '1132.Malay.3.c', '38.Franks.3.c');
    expectProduction(elephant, '/production?civ=Malay&age=3&walk=3&farm=1&techs=&rows=1132%3A101%3A1', [{ unit: 1132, building: 101, count: '1' }]);
  });

  it('decodes the imperial elephant-arbalester mixed duel and production defaults', async () => {
    const { mixed } = await requireMalayViews();
    if (!mixed.duelHref) throw new Error('missing Malay mixed duel href');
    const params = paramsOf(mixed.duelHref);
    const decoded = decodeMixedDuel(params);
    expect([params.get('m'), params.get('rule'), decoded.errors]).toEqual(['mix', 'frontline-v3', []]);
    expect(params.get('data')).toContain('DE-188329');
    expect(decoded.input.a).toMatchObject({
      civ: 'Malay',
      age: '4',
      techs: MALAY_MIXED_TECHS,
      rows: [
        { uid: '1134', qty: '10' },
        { uid: '492', qty: '10' },
      ],
    });
    expect(decoded.input.a.buildings).toBeUndefined();
    expect(decoded.input.b).toMatchObject({
      civ: 'Franks',
      age: '4',
      techs: FRANKS_MIXED_TECHS,
      rows: [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    });
    expectProduction(mixed, '/production?civ=Malay&age=4&walk=3&farm=1&techs=&rows=1134%3A101%3A1%2C492%3A87%3A1', [
      { unit: 1134, building: 101, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
  });

  it('decodes the swordsman single-resource duel and production defaults without arbalester or forced levy', async () => {
    const { swordsman } = await requireMalayViews();
    expectSingleDuel(swordsman, '473.Malay.4.f', '569.Franks.4.f');
    if (!swordsman.productionHref) throw new Error('missing Malay swordsman production href');
    expect(swordsman.productionHref).not.toContain('492');
    expect(swordsman.productionHref).not.toContain('625');
    expectProduction(swordsman, '/production?civ=Malay&age=4&walk=3&farm=1&techs=&rows=473%3A12%3A1', [{ unit: 473, building: 12, count: '1' }]);
  });

  it('keeps the original two-route tool projections equivalent', async () => {
    const { elephant, swordsman } = await requireMalayViews();
    const [baselineFirst, baselineLast] = await projectFormationRoutes('Malay', [BASELINE_FIRST, BASELINE_LAST], catalog);
    if (!baselineFirst || !baselineLast) throw new Error('missing Malay baseline projections');
    for (const [current, baseline] of [
      [elephant, baselineFirst],
      [swordsman, baselineLast],
    ] as const) {
      expect(current.duelHref).toBe(baseline.duelHref);
      expect(current.productionHref).toBe(baseline.productionHref);
    }
  });
});
