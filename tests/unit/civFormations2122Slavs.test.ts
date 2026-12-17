import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CIV = 'Slavs';
const FIRST_ID = 'slavs-boyar-heavy-scorpion';
const SECOND_ID = 'slavs-druzhina-infantry-hussar-siege';
const THIRD_ID = 'slavs-halberdier-heavy-scorpion';
const FIRST_TITLE = '精锐贵族铁骑＋重型弩炮／精锐掷矛手';
const SECOND_TITLE = '皇家卫队步兵＋满甲翼骑兵＋折价重型投石车';
const THIRD_TITLE = '长戟兵＋折价重型弩炮';
const FIRST_WEAKNESS = '贵族铁骑怕长戟和骑射，弩炮要护住阵型。换精锐掷矛手能省后排黄金，但会失去弩炮的穿透火力';
const SECOND_WEAKNESS = '皇家卫队与征招依赖城堡；贴身步兵极易吃满己方重投友伤致自爆，须分线或手动控火';
const THIRD_WEAKNESS = '已有弩炮时可用长戟拦骑，省下前排黄金但机动性下降。折价弩炮仍耗木金';
const FIRST_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '377', '435'];
const SECOND_TECHS = ['39', '47', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '377', '435', '602', '875'];
const THIRD_TECHS = ['47', '67', '68', '74', '75', '76', '77', '215', '377', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireSlavsRoutes() {
  const slavs = civFormationContent.find((entry) => entry.civ === CIV);
  const [first, second, third] = legacyFormationRoutes(slavs?.routes ?? []);
  if (!slavs || !first || !second || !third) throw new Error('missing Slavs formation routes');
  return { slavs, first, second, third };
}

async function requireSlavsViews() {
  const { slavs } = requireSlavsRoutes();
  const views = await projectFormationRoutes(CIV, legacyFormationRoutes(slavs.routes), catalog);
  if (views.length !== 3) throw new Error('missing Slavs formation projections');
  return views as [FormationRouteView, FormationRouteView, FormationRouteView];
}

function decodedMixed(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  return decoded;
}

function expectMixed(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]) {
  const decoded = decodedMixed(view);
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

describe('Slavs boyar, druzhina and halberdier-scorpion formations', () => {
  it('locks the three-route order, exact formal fields and default lineups', () => {
    const { slavs, first, second, third } = requireSlavsRoutes();
    expect(slavs.routes.map((route) => route.id)).toEqual([
      'slavs-boyar-heavy-scorpion',
      'slavs-druzhina-infantry-hussar-siege',
      'slavs-halberdier-heavy-scorpion',
      'slavs-halberdier-trash-zero-gold',
      'slavs-feudal-scouts',
      'slavs-castle-knight-scorpions',
    ]);
    expect(first).toEqual({
      id: FIRST_ID,
      title: FIRST_TITLE,
      age: 4,
      units: { core: [878], choices: [[542], [6]] },
      weakness: FIRST_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2122,
      goldTier: 'high',
      choiceGoldTiers: ['high', 'balanced'],
});
    expect(second).toEqual({
      id: SECOND_ID,
      title: SECOND_TITLE,
      age: 4,
      units: { core: [567, 441, 588] },
      techs: [513],
      weakness: SECOND_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2122,
      goldTier: 'high',
});
    expect(third).toEqual({
      id: THIRD_ID,
      title: THIRD_TITLE,
      age: 4,
      units: { core: [359, 542] },
      techs: [513],
      weakness: THIRD_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '已有弩炮先升重弩，骑能直冲改长戟守线。需要机动且城堡可续才换贵族铁骑。弩炮有折扣仍耗木金，怕远程压阵。',
      goldTier: 'balanced',
});
    expect([FIRST_TITLE, FIRST_WEAKNESS, THIRD_TITLE, THIRD_WEAKNESS].map((text) => text.length)).toEqual([17, 43, 10, 33]);
    expect(slavs.routes.flatMap((route) => [route.candidate, route.techs, route.buildings])).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      [513],
      undefined,
      undefined,
      [513],
      undefined,
      undefined,
      [513],
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(slavs.routes.map(formationLineup)).toEqual([[878, 542], [567, 441, 588], [359, 542], [359, 441], [448], [38, 279]]);
  });

  it('projects first-card core and two choice groups with only choice one as default', async () => {
    const [first, , third] = await requireSlavsViews();
    expect([first.unavailable, first.ageLabel, first.candidate]).toEqual([false, '帝王时代', false]);
    expect(first.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 878, zh: '精锐贵族铁骑', href: '/unit/878?civ=Slavs' }]);
    expect(first.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 542, zh: '重型弩炮', href: '/unit/542?civ=Slavs' }],
      [{ id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Slavs' }],
    ]);
    expect(first.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(third.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Slavs' },
      { id: 542, zh: '重型弩炮', href: '/unit/542?civ=Slavs' },
    ]);
    expect(third.choiceGroups).toEqual([]);
    expect(third.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    expect([first.supportEntities, third.supportEntities]).toEqual([
      [],
      [{ id: 513, kind: 'tech', zh: '皇家卫队', href: '/tech/513?civ=Slavs', unavailable: false }],
    ]);
  });

  it('decodes all three imperial mixed duels and production links with empty production techs', async () => {
    const [first, second, third] = await requireSlavsViews();
    expectMixed(first, FIRST_TECHS, [
      { uid: '878', qty: '10' },
      { uid: '542', qty: '10' },
    ]);
    expectMixed(second, SECOND_TECHS, [
      { uid: '567', qty: '10' },
      { uid: '441', qty: '10' },
      { uid: '588', qty: '10' },
    ]);
    expectMixed(third, THIRD_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '542', qty: '10' },
    ]);
    expectProduction(first, [
      { unit: 878, building: 82, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
    expectProduction(second, [
      { unit: 567, building: 12, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 588, building: 49, count: '1' },
    ]);
    expectProduction(third, [
      { unit: 359, building: 12, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
  });
});
