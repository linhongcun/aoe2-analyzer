import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const LIGHT_CAV_ID = 'vietnamese-light-cav-rattan';
const HALBERDIER_ID = 'vietnamese-halberdier-rattan';
const ELEPHANT_ID = 'vietnamese-elephant-skirmisher';
const DEFENSIVE_ID = 'vietnamese-defensive-tower';
const LIGHT_CAV_TITLE = '转场 · 轻骑＋精锐藤弓兵';
const HALBERDIER_TITLE = '守线 · 长戟兵＋精锐藤弓兵';
const HALBERDIER_WEAKNESS = '骑兵封路时换长戟守线。藤弓等量时训练用金相同，仍需城堡和木金。长戟另需食木、兵营升级和人口。';
const ACTION_HINT = '按本文明与当前时代带入主力混编 PK 与持续生产。';
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const LIGHT_CAV_TECHS = ['39', '47', '67', '68', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const HALBERDIER_TECHS = ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const ELEPHANT_TECHS = ['39', '47', '67', '68', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437', '628'];
const DEFENSIVE_TECHS = ['39', '67', '68', '74', '76', '77', '80', '81', '82', '215', '435', '602'];
const BASELINE_ROUTES: CivFormationRoute[] = [
  {
    id: LIGHT_CAV_ID,
    title: '机动主路 · 轻骑＋藤弓',
    age: 4,
    units: { core: [546, 1131] },
    weakness: '侧翼封死、退路可能被骑兵截断时，机动优势难发挥',

    playbook: 'imperial-main-force',
    when: '已有藤弓和城堡先升精锐，用轻骑转场。重骑封路才按候选换枪守，城堡断产就沿原弩线。免费征招不免单位开支。',
    goldTier: 'balanced',
  },
  {
    id: ELEPHANT_ID,
    title: '正面主路 · 象兵＋帝王掷矛手',
    age: 4,
    units: { core: [1132, 1155] },
    weakness: '象兵怕成群长戟与僧侣牵制，通道狭窄或支援不足时推进容易停滞',

    playbook: 'imperial-main-force',
    reviewIssue: 2097,
    goldTier: 'balanced',
  },
  {
    id: DEFENSIVE_ID,
    title: '守点补充 · 火矛驻塔',
    age: 4,
    units: { core: [1903, 546] },
    buildings: [235],
    weakness: '缺建筑学与鼓风炉，塔外近战和清炮能力弱，火矛驻塔只适合守点',

    playbook: 'imperial-main-force',
    reviewIssue: 2097,
    goldTier: 'balanced',
  },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireVietnameseRoutes() {
  const vietnamese = civFormationContent.find((entry) => entry.civ === 'Vietnamese');
  const [lightCav, halberdier, elephant, defensive] = legacyFormationRoutes(vietnamese?.routes ?? []);
  if (!vietnamese || !lightCav || !halberdier || !elephant || !defensive) throw new Error('missing Vietnamese formation routes');
  return { vietnamese, lightCav, halberdier, elephant, defensive };
}

async function requireVietnameseViews() {
  const { vietnamese } = requireVietnameseRoutes();
  const [lightCav, halberdier, elephant, defensive] = await projectFormationRoutes('Vietnamese', legacyFormationRoutes(vietnamese.routes), catalog);
  if (!lightCav?.duelHref || !lightCav.productionHref || !halberdier?.duelHref || !halberdier.productionHref) {
    throw new Error('missing Vietnamese rattan formation projection links');
  }
  if (!elephant?.duelHref || !elephant.productionHref || !defensive?.duelHref || !defensive.productionHref) {
    throw new Error('missing Vietnamese formation projection links');
  }
  return { lightCav, halberdier, elephant, defensive };
}

function entityFacts(view: FormationRouteView) {
  return view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }));
}

function expectVietnameseDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  const decoded = decodeMixedDuel(params);
  expect([params.get('m'), params.get('rule'), decoded.errors]).toEqual(['mix', 'frontline-v3', []]);
  expect(params.get('data')).toContain('DE-188329');
  expect(decoded.input.a.civ).toBe('Vietnamese');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectVietnameseProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Vietnamese');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Vietnamese halberdier-rattan candidate formation', () => {
  it('locks the four-route order and every route field by field', () => {
    const { vietnamese, lightCav, halberdier, elephant, defensive } = requireVietnameseRoutes();
    expect(vietnamese.routes.map((route) => route.id)).toEqual([
      'vietnamese-light-cav-rattan',
      'vietnamese-halberdier-rattan',
      'vietnamese-elephant-skirmisher',
      'vietnamese-defensive-tower',
      'vietnamese-elephant-rattan-arbalester',
      'vietnamese-halberdier-imperial-skirmisher-zero-gold',
      'vietnamese-feudal-archers',
      'vietnamese-castle-crossbowmen',
    ]);
    expect(lightCav).toEqual({ ...BASELINE_ROUTES[0]!, title: LIGHT_CAV_TITLE });
    expect(halberdier).toEqual({
      id: HALBERDIER_ID,
      title: HALBERDIER_TITLE,
      age: 4,
      units: { core: [359, 1131] },
      techs: [629],
      weakness: HALBERDIER_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2352,
      goldTier: 'balanced',
    });
    expect(elephant).toEqual(BASELINE_ROUTES[1]!);
    expect(defensive).toEqual(BASELINE_ROUTES[2]!);
    const high = vietnamese.routes[4]!;
    const low = vietnamese.routes[5]!;
    expect([high.goldTier, high.techs, high.units]).toEqual(['high', [628], { core: [1134], choices: [[1131], [492]] }]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', [629], { core: [359, 1155] }]);
    expect(vietnamese.routes.map((route) => route.age)).toEqual([4, 4, 4, 4, 4, 4, 2, 3]);
    expect(vietnamese.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, false, false, false, false]);
    expect(HALBERDIER_WEAKNESS).toHaveLength(46);
    expect([HALBERDIER_WEAKNESS.includes('/'), HALBERDIER_WEAKNESS.includes('+')]).toEqual([false, false]);
  });

  it('projects entity links, imperial labels, candidate state and action hints', async () => {
    const { lightCav, halberdier, elephant, defensive } = await requireVietnameseViews();
    expect([lightCav.unavailable, halberdier.unavailable, elephant.unavailable, defensive.unavailable]).toEqual([false, false, false, false]);
    expect([lightCav.ageLabel, halberdier.ageLabel, elephant.ageLabel, defensive.ageLabel]).toEqual(['帝王时代', '帝王时代', '帝王时代', '帝王时代']);
    expect([lightCav.candidate, halberdier.candidate, elephant.candidate, defensive.candidate]).toEqual([false, false, false, false]);
    expect([lightCav.actionHint, halberdier.actionHint, elephant.actionHint, defensive.actionHint]).toEqual([
      ACTION_HINT,
      ACTION_HINT,
      ACTION_HINT,
      ACTION_HINT,
    ]);
    expect(entityFacts(lightCav)).toEqual([
      { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Vietnamese' },
      { id: 1131, zh: '精锐藤弓兵', href: '/unit/1131?civ=Vietnamese' },
    ]);
    expect(entityFacts(halberdier)).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Vietnamese' },
      { id: 1131, zh: '精锐藤弓兵', href: '/unit/1131?civ=Vietnamese' },
    ]);
    expect(entityFacts(elephant)).toEqual([
      { id: 1132, zh: '象兵', href: '/unit/1132?civ=Vietnamese' },
      { id: 1155, zh: '帝王掷矛手', href: '/unit/1155?civ=Vietnamese' },
    ]);
    expect(entityFacts(defensive)).toEqual([
      { id: 1903, zh: '精锐火矛兵', href: '/unit/1903?civ=Vietnamese' },
      { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Vietnamese' },
    ]);
    expect([lightCav.choiceGroups, halberdier.choiceGroups, elephant.choiceGroups, defensive.choiceGroups]).toEqual([[], [], [], []]);
    expect([lightCav.supportEntities, elephant.supportEntities]).toEqual([[], []]);
    expect(halberdier.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 629, kind: 'tech', zh: '纸币', href: '/tech/629?civ=Vietnamese' },
    ]);
    expect(defensive.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 235, kind: 'building', zh: '大型箭塔', href: '/building/235?civ=Vietnamese' },
    ]);
  });

  it('decodes light-cavalry and halberdier mixed duels with rattan fixed in the second row', async () => {
    const { lightCav, halberdier } = await requireVietnameseViews();
    expectVietnameseDuel(lightCav, LIGHT_CAV_TECHS, [
      { uid: '546', qty: '10' },
      { uid: '1131', qty: '10' },
    ]);
    expectVietnameseDuel(halberdier, HALBERDIER_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '1131', qty: '10' },
    ]);
  });

  it('decodes production with only the first-row building changing from stable to barracks', async () => {
    const { lightCav, halberdier } = await requireVietnameseViews();
    expectVietnameseProduction(lightCav, '/production?civ=Vietnamese&age=4&walk=3&farm=1&techs=&rows=546%3A101%3A1%2C1131%3A82%3A1', [
      { unit: 546, building: 101, count: '1' },
      { unit: 1131, building: 82, count: '1' },
    ]);
    expectVietnameseProduction(halberdier, '/production?civ=Vietnamese&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C1131%3A82%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 1131, building: 82, count: '1' },
    ]);
  });

  it('keeps elephant and defensive tower routes plus all baseline projection links unchanged', async () => {
    const { lightCav, halberdier, elephant, defensive } = await requireVietnameseViews();
    const baselineViews = await projectFormationRoutes('Vietnamese', BASELINE_ROUTES, catalog);
    const [baselineLightCav, baselineElephant, baselineDefensive] = baselineViews;
    if (!baselineLightCav || !baselineElephant || !baselineDefensive) throw new Error('missing Vietnamese baseline projections');
    for (const [current, baseline] of [
      [lightCav, baselineLightCav],
      [elephant, baselineElephant],
      [defensive, baselineDefensive],
    ] as const) {
      expect(current.duelHref).toBe(baseline.duelHref);
      expect(current.productionHref).toBe(baseline.productionHref);
    }
    expect(halberdier.duelHref).not.toBe(lightCav.duelHref);
    expect(halberdier.productionHref).not.toBe(lightCav.productionHref);
    expectVietnameseDuel(elephant, ELEPHANT_TECHS, [
      { uid: '1132', qty: '10' },
      { uid: '1155', qty: '10' },
    ]);
    expectVietnameseProduction(elephant, '/production?civ=Vietnamese&age=4&walk=3&farm=1&techs=&rows=1132%3A101%3A1%2C1155%3A87%3A1', [
      { unit: 1132, building: 101, count: '1' },
      { unit: 1155, building: 87, count: '1' },
    ]);
    expectVietnameseDuel(defensive, DEFENSIVE_TECHS, [
      { uid: '1903', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expectVietnameseProduction(defensive, '/production?civ=Vietnamese&age=4&walk=3&farm=1&techs=&rows=1903%3A12%3A1%2C546%3A101%3A1', [
      { unit: 1903, building: 12, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
  });
});
