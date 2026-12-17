import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const CIV = 'Lithuanians';
const LEITIS_ID = 'lithuanians-leitis-skirmisher';
const HC_ID = 'lithuanians-winged-hussar-handcannon';
const HIGH_ID = 'lithuanians-leitis-handcannon';
const LOW_ID = 'lithuanians-halberdier-skirmisher-zero-gold';
const LEITIS_TITLE = '精锐烈堤司配精锐掷矛手或长戟兵';
const HC_TITLE = '波兰翼骑兵＋火枪手';
const HIGH_TITLE = '精锐烈堤司＋火枪手';
const LOW_TITLE = '塔盾长戟兵＋塔盾精锐掷矛手';
const LEITIS_WEAKNESS = '弓多留掷矛，纯重骑压线换长戟。烈堤司靠城堡补兵。每件驻守圣物只给骑士系和烈堤司加一攻，最多加四。攻城另补。';
const HC_WEAKNESS = '波兰翼骑兵不享圣物加攻，忌硬冲长戟护弓。两线不占城堡队列，但每补一名火枪手仍需 50 金，断金只能用存量火枪。';
const HIGH_WEAKNESS = formationWeaknessLock[HIGH_ID];
const LOW_WEAKNESS = formationWeaknessLock[LOW_ID];
const LEITIS_TECHS = ['39', '47', '67', '68', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437', '692'];
const HC_TECHS = ['39', '67', '68', '80', '81', '82', '211', '212', '219', '435'];
const LOW_TECHS = ['47', '67', '68', '74', '76', '199', '200', '201', '211', '212', '215', '219', '437', '602', '692'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireLithuaniansRoutes() {
  const lithuanians = civFormationContent.find((entry) => entry.civ === CIV);
  const [leitis, handCannon, high, low] = lithuanians?.routes ?? [];
  if (!lithuanians || !leitis || !handCannon || !high || !low || lithuanians.routes.length !== 6) throw new Error('missing Lithuanians formation routes');
  return { lithuanians, leitis, handCannon, high, low };
}

async function requireLithuaniansViews() {
  const { lithuanians } = requireLithuaniansRoutes();
  const views = await projectFormationRoutes(CIV, lithuanians.routes, catalog);
  if (views.length !== 6) throw new Error('missing Lithuanians formation projections');
  return views as [FormationRouteView, FormationRouteView, FormationRouteView, FormationRouteView, FormationRouteView, FormationRouteView];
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
  expect(decoded.input.a.relics).toBeUndefined();
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
  return decoded;
}

function expectProduction(view: FormationRouteView, techs: number[], rows: { unit: number; building: number; count: string }[]) {
  if (!view.productionHref) throw new Error(`missing production href for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual(techs);
  expect(decoded.config.rows).toEqual(rows);
}

describe('Lithuanians imperial gold-tier formations', () => {
  it('locks six-route order, exact copy, choices, unique-tech fields and default lineups', () => {
    const { lithuanians, leitis, handCannon, high, low } = requireLithuaniansRoutes();
    expect(lithuanians.routes.map((route) => route.id)).toEqual([
      LEITIS_ID,
      HC_ID,
      HIGH_ID,
      LOW_ID,
      'lithuanians-feudal-scouts',
      'lithuanians-castle-knights',
    ]);
    expect(leitis).toEqual({
      id: LEITIS_ID,
      title: LEITIS_TITLE,
      age: 4,
      units: { core: [1236], choices: [[6], [359]] },
      techs: [692],
      weakness: LEITIS_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '有城堡且敌高甲再让烈堤司替骑士。弓多用精矛，重骑能贴换长戟。按实驻圣物计攻击，不预设满加成。',
      goldTier: 'balanced',
    });
    expect(handCannon).toEqual({
      id: HC_ID,
      title: HC_TITLE,
      age: 4,
      units: { core: [1707, 5] },
      weakness: HC_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2129,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: HIGH_TITLE,
      age: 4,
      units: { core: [1236, 5] },
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '黄金充足且人口吃紧时启用，零木耗且比游侠线省金工；圣物不加波兰翼骑，开阔图可换重骑射。',
      reviewIssue: 2348,
      goldTier: 'high',
    });
    expect(low).toEqual({
      id: LOW_ID,
      title: LOW_TITLE,
      age: 4,
      units: { core: [359, 6] },
      techs: [692],
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '金矿枯竭或须零金撑线时启用，塔盾长戟挡骑、精锐掷矛反弓；有金后回均衡主路。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
    expect([LEITIS_TITLE, LEITIS_WEAKNESS, HC_WEAKNESS, HIGH_TITLE, HIGH_WEAKNESS, LOW_TITLE, LOW_WEAKNESS].map((text) => text.length)).toEqual([15, 53, 55, 9, 24, 13, 30]);
    expect(lithuanians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect([high.techs, high.buildings, high.choiceGoldTiers]).toEqual([undefined, undefined, undefined]);
    expect(lithuanians.routes.map(formationLineup)).toEqual([[1236, 6], [1707, 5], [1236, 5], [359, 6], [448], [38]]);
  });

  it('projects original leitis choices and all entity links with exact support ordering', async () => {
    const [leitis, handCannon, high, low] = await requireLithuaniansViews();
    expect([leitis.unavailable, handCannon.unavailable, high.unavailable, low.unavailable]).toEqual([false, false, false, false]);
    expect(leitis.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1236, zh: '精锐烈堤司', href: '/unit/1236?civ=Lithuanians' }]);
    expect(leitis.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Lithuanians' }],
      [{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Lithuanians' }],
    ]);
    expect(handCannon.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 1707, zh: '波兰翼骑兵', href: '/unit/1707?civ=Lithuanians' },
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Lithuanians' },
    ]);
    expect(high.coreUnits.map(({ id, zh }) => ({ id, zh }))).toEqual([
      { id: 1236, zh: '精锐烈堤司' },
      { id: 5, zh: '火枪手' },
    ]);
    expect(low.coreUnits.map(({ id, zh }) => ({ id, zh }))).toEqual([
      { id: 359, zh: '长戟兵' },
      { id: 6, zh: '精锐掷矛手' },
    ]);
    expect(leitis.supportEntities.map(({ kind, id, zh }) => ({ kind, id, zh }))).toEqual([{ kind: 'tech', id: 692, zh: '塔盾' }]);
    expect([handCannon.supportEntities, high.supportEntities]).toEqual([[], []]);
    expect(low.supportEntities.map(({ id }) => id)).toEqual([692]);
    expect(leitis.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(handCannon.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes all imperial mixed duels with zero preset relics', async () => {
    const [leitis, handCannon, high, low] = await requireLithuaniansViews();
    expectMixed(leitis, LEITIS_TECHS, [
      { uid: '1236', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectMixed(handCannon, HC_TECHS, [
      { uid: '1707', qty: '10' },
      { uid: '5', qty: '10' },
    ]);
    expectMixed(high, HC_TECHS, [
      { uid: '1236', qty: '10' },
      { uid: '5', qty: '10' },
    ]);
    expectMixed(low, LOW_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
  });

  it('decodes production defaults, empty leitis/low techs and chemistry-gated hand cannons', async () => {
    const [leitis, handCannon, high, low] = await requireLithuaniansViews();
    expectProduction(leitis, [], [
      { unit: 1236, building: 82, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
    expectProduction(handCannon, [47], [
      { unit: 1707, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ]);
    expectProduction(high, [47], [
      { unit: 1236, building: 82, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ]);
    expectProduction(low, [], [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
