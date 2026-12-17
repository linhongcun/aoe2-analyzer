import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const HUSSAR_ID = 'cumans-hussar-kipchak';
const PALADIN_ID = 'cumans-paladin-skirmisher';
const HALBERDIER_ID = 'cumans-halberdier-kipchak';
const HUSSAR_WEAKNESS = '开阔地用翼骑转场，退路受限可换长戟守点。钦察受城堡产量限制，缺城堡可用靶场重装骑射过渡，仍缺护腕';
const PALADIN_WEAKNESS = '库曼缺护腕且无全部石墙、城门与高级箭塔';
const HALBERDIER_TITLE = '守点 · 长戟兵＋精锐钦察';
const HALBERDIER_WEAKNESS = '重骑压线时长戟能就地拦截，但转场慢。钦察仍要城堡和木金，缺石墙和高级箭塔，别让后排失去退路';
const HUSSAR_A_TECHS = ['47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '436', '437', '689'];
const PALADIN_A_TECHS = ['47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '437'];
const HALBERDIER_A_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '211', '212', '215', '219', '435', '436', '437', '602'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireCumans() {
  const cumans = civFormationContent.find((entry) => entry.civ === 'Cumans');
  const [hussar, paladin, halberdier] = legacyFormationRoutes(cumans?.routes ?? []);
  if (!cumans || !hussar || !paladin || !halberdier) throw new Error('missing Cumans formation routes');
  return { cumans, hussar, paladin, halberdier };
}

async function requireViews() {
  const { cumans } = requireCumans();
  const [hussar, paladin, halberdier] = await projectFormationRoutes('Cumans', legacyFormationRoutes(cumans.routes), catalog);
  if (!hussar?.duelHref || !hussar.productionHref || !paladin?.duelHref || !paladin.productionHref || !halberdier?.duelHref || !halberdier.productionHref) {
    throw new Error('missing Cumans formation projection links');
  }
  return { hussar, paladin, halberdier };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Cumans');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: FRANKS_IMPERIAL_TECHS,
    rows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  });
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = paramsOf(href);
  expect(params.get('techs')).toBe('');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Cumans', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Cumans kipchak formation update and hold-point addition', () => {
  it('locks three-route order and every route field by field', () => {
    const { cumans, hussar, paladin, halberdier } = requireCumans();
    expect(cumans.routes.map((route) => route.id)).toEqual([
      'cumans-hussar-kipchak',
      'cumans-paladin-skirmisher',
      'cumans-halberdier-kipchak',
      'cumans-paladin-kipchak-so',
      'cumans-halberdier-trash-zero-gold',
      'cumans-feudal-scouts',
      'cumans-castle-knights',
    ]);
    expect(cumans.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = cumans.routes[3]!;
    const low = cumans.routes[4]!;
    expect([high.goldTier, high.techs, high.units]).toEqual([
      'high',
      undefined,
      {
        core: [],
        choices: [
          [569, 1233],
          [569, 588, 1233],
        ],
      },
    ]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', undefined, { core: [359], choices: [[441], [6]] }]);
    expect(hussar).toEqual({
      id: HUSSAR_ID,
      title: '高速翼骑兵＋精锐钦察',
      age: 4,
      units: { core: [441, 1233] },
      weakness: HUSSAR_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '城堡和退路俱有才用钦察接替原后排，翼骑转场。重骑封退路改长戟，缺城堡先沿靶场骑射，别按满护腕算射程。',
      goldTier: 'balanced',
    });
    expect(paladin).toEqual({
      id: PALADIN_ID,
      title: '高速游侠＋精锐掷矛手',
      age: 4,
      units: { core: [569, 6] },
      weakness: PALADIN_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2131,
      goldTier: 'balanced',
    });
    expect(halberdier).toEqual({
      id: HALBERDIER_ID,
      title: HALBERDIER_TITLE,
      age: 4,
      units: { core: [359, 1233] },
      weakness: HALBERDIER_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2131,
      goldTier: 'balanced',
    });
    expect([HUSSAR_WEAKNESS, HALBERDIER_TITLE, HALBERDIER_WEAKNESS].map((text) => text.length)).toEqual([48, 13, 45]);
    expect(formationWeaknessLock[HUSSAR_ID]).toBe(HUSSAR_WEAKNESS);
    expect(formationWeaknessLock[HALBERDIER_ID]).toBe(HALBERDIER_WEAKNESS);
    expect('choices' in halberdier.units).toBe(false);
    expect('techs' in halberdier).toBe(false);
    expect('buildings' in halberdier).toBe(false);
    expect('candidate' in halberdier).toBe(false);
  });

  it('locks formal presentation facts, entity order and reusable kipchak unit 1233 without limited-unit leakage', async () => {
    const { hussar, paladin, halberdier } = await requireViews();
    for (const view of [hussar, paladin, halberdier]) {
      expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
      expect(view.choiceGroups).toEqual([]);
      expect(view.supportEntities).toEqual([]);
      expect(view.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
      expect(view.duelHref).not.toContain('1260');
      expect(view.productionHref).not.toContain('1260');
    }
    expect(hussar.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Cumans' },
      { id: 1233, zh: '精锐钦察', href: '/unit/1233?civ=Cumans' },
    ]);
    expect(paladin.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 569, zh: '游侠', href: '/unit/569?civ=Cumans' },
      { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Cumans' },
    ]);
    expect(halberdier.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Cumans' },
      { id: 1233, zh: '精锐钦察', href: '/unit/1233?civ=Cumans' },
    ]);
    expect(CORE.unitById[1233]?.zh).toBe('精锐钦察');
  });

  it('decodes the updated hussar kipchak first card exactly', async () => {
    const { hussar } = await requireViews();
    expectMixedDuel(hussar, HUSSAR_A_TECHS, [
      { uid: '441', qty: '10' },
      { uid: '1233', qty: '10' },
    ]);
    expectProduction(hussar, '/production?civ=Cumans&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C1233%3A82%3A1', [
      { unit: 441, building: 101, count: '1' },
      { unit: 1233, building: 82, count: '1' },
    ]);
  });

  it('keeps the unchanged paladin skirmisher neighbor projection exact', async () => {
    const { paladin } = await requireViews();
    expectMixedDuel(paladin, PALADIN_A_TECHS, [
      { uid: '569', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(paladin, '/production?civ=Cumans&age=4&walk=3&farm=1&techs=&rows=569%3A101%3A1%2C6%3A87%3A1', [
      { unit: 569, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });

  it('decodes the appended halberdier kipchak hold-point card exactly', async () => {
    const { halberdier } = await requireViews();
    expectMixedDuel(halberdier, HALBERDIER_A_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '1233', qty: '10' },
    ]);
    expectProduction(halberdier, '/production?civ=Cumans&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C1233%3A82%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 1233, building: 82, count: '1' },
    ]);
  });
});
