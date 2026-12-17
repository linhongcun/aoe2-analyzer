import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CIV = 'Italians';
const GENOESE_ID = 'italians-genoese-hussar-bbc';
const HC_ID = 'italians-pirotechnia-hc-hussar-bbc';
const GENOESE_TITLE = '精锐热那亚弩手＋翼骑兵＋折价手推炮';
const HC_TITLE = '烟火之术折价火枪手＋翼骑兵＋折价手推炮';
const GENOESE_WEAKNESS = '对纯重骑可用热那亚弩手，靠城堡补兵、翼骑掩护才能持续射击。敌骑配弓别硬接，手推炮按需拆防或压制攻城器。';
const HC_WEAKNESS = '强步兵护弓可试火枪。化学解锁，烟火之术须在城堡另研。城堡忙可用靶场补兵，没建城别套用满科技表现。';
const GENOESE_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const HC_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '435', '902'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireItaliansRoutes() {
  const italians = civFormationContent.find((entry) => entry.civ === CIV);
  const [genoese, handCannon] = legacyFormationRoutes(italians?.routes ?? []);
  if (!italians || !genoese || !handCannon) throw new Error('missing Italians formation routes');
  return { italians, genoese, handCannon };
}

async function requireItaliansViews() {
  const { italians } = requireItaliansRoutes();
  const views = await projectFormationRoutes(CIV, legacyFormationRoutes(italians.routes), catalog);
  if (views.length !== 2) throw new Error('missing Italians formation projections');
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
  expect(decoded.config.techs).toEqual([47]);
  expect(decoded.config.techs).not.toContain(902);
  expect(decoded.config.rows).toEqual(rows);
}

describe('Italians genoese and pirotechnia formation weakness updates', () => {
  it('locks the two-route order and every unchanged title, unit and formal field', () => {
    const { italians, genoese, handCannon } = requireItaliansRoutes();
    expect(italians.routes.map((route) => route.id)).toEqual([
      'italians-genoese-hussar-bbc',
      'italians-pirotechnia-hc-hussar-bbc',
      'italians-champion-hc-cavalier-genoese',
      'italians-pikeman-hussar-zero-gold',
      'italians-feudal-archers',
      'italians-castle-crossbowmen',
    ]);
    expect(genoese).toEqual({
      id: GENOESE_ID,
      title: GENOESE_TITLE,
      age: 4,
      units: { core: [868, 441, 36] },
      weakness: GENOESE_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '重骑持续压且有城堡，才让热那亚弩手接手反骑。翼骑绕后，有固定目标再配炮。步兵占主导才换火枪，纯弓不跟着硬换。',
      goldTier: 'balanced',
    });
    expect(handCannon).toEqual({
      id: HC_ID,
      title: HC_TITLE,
      age: 4,
      units: { core: [5, 441, 36] },
      weakness: HC_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2123,
      goldTier: 'balanced',
    });
    expect([GENOESE_WEAKNESS, HC_WEAKNESS].map((text) => text.length)).toEqual([51, 48]);
    const high = italians.routes[2]!;
    const low = italians.routes[3]!;
    expect([high.goldTier, high.techs, high.units]).toEqual([
      'high',
      undefined,
      {
        core: [],
        choices: [
          [567, 5],
          [283, 868],
        ],
      },
    ]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', undefined, { core: [358, 441] }]);
    expect(italians.routes.flatMap((route) => [route.candidate, route.techs, route.buildings])).toEqual(Array(18).fill(undefined));
    expect(italians.routes.map((route) => route.units.choices)).toEqual([
      undefined,
      undefined,
      [
        [567, 5],
        [283, 868],
      ],
      undefined,
      undefined,
      undefined,
    ]);
    expect(italians.routes.map(formationLineup)).toEqual([[868, 441, 36], [5, 441, 36], [567, 5], [358, 441], [4], [24]]);
  });

  it('projects the unchanged unit entities in order with no support entities', async () => {
    const [genoese, handCannon] = await requireItaliansViews();
    expect([genoese.unavailable, handCannon.unavailable]).toEqual([false, false]);
    expect(genoese.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 868, zh: '精锐热那亚弩手', href: '/unit/868?civ=Italians' },
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Italians' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Italians' },
    ]);
    expect(handCannon.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Italians' },
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Italians' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Italians' },
    ]);
    expect([genoese.choiceGroups, handCannon.choiceGroups, genoese.supportEntities, handCannon.supportEntities]).toEqual([[], [], [], []]);
    expect([genoese.actionHint, handCannon.actionHint]).toEqual([
      '按本文明与当前时代带入主力混编 PK 与持续生产。',
      '按本文明与当前时代带入主力混编 PK 与持续生产。',
    ]);
  });

  it('decodes unchanged mixed rows and pirotechnia only in the hand-cannon duel', async () => {
    const [genoese, handCannon] = await requireItaliansViews();
    expectMixed(genoese, GENOESE_TECHS, [
      { uid: '868', qty: '10' },
      { uid: '441', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expectMixed(handCannon, HC_TECHS, [
      { uid: '5', qty: '10' },
      { uid: '441', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expect(GENOESE_TECHS).not.toContain('902');
    expect(HC_TECHS).toContain('902');
  });

  it('decodes castle or archery first rows plus stable and siege rows, all gated only by chemistry', async () => {
    const [genoese, handCannon] = await requireItaliansViews();
    expectProduction(genoese, [
      { unit: 868, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expectProduction(handCannon, [
      { unit: 5, building: 87, count: '1' },
      { unit: 441, building: 101, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
  });
});
