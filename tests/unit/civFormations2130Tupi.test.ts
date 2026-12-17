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

const BLACKWOOD_ID = 'tupi-blackwood-halberdier';
const CHAMPI_ID = 'tupi-champi-slinger';
const BLACKWOOD_WEAKNESS = '黑檀木每批40木45金出2名占1人口。玩家曾用纯弓压制，能拉扯就留弓，敌骑贴身补长戟。攻城器暴露且侧路通再用蔷琵';
const CHAMPI_WEAKNESS = '蔷琵必须先安全接敌才能发挥对攻城器的作用';
const BLACKWOOD_A_TECHS = ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602'];
const CHAMPI_A_TECHS = ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602', '1392'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireTupi() {
  const tupi = civFormationContent.find((entry) => entry.civ === 'Tupi');
  const [blackwood, champi] = legacyFormationRoutes(tupi?.routes ?? []);
  if (!tupi || !blackwood || !champi) throw new Error('missing Tupi formation routes');
  return { tupi, blackwood, champi };
}

async function requireViews() {
  const { tupi } = requireTupi();
  const [blackwood, champi] = await projectFormationRoutes('Tupi', legacyFormationRoutes(tupi.routes), catalog);
  if (!blackwood?.duelHref || !blackwood.productionHref || !champi?.duelHref || !champi.productionHref) {
    throw new Error('missing Tupi formation projection links');
  }
  return { blackwood, champi };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Tupi');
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
  expect(decoded.config).toMatchObject({ civ: 'Tupi', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Tupi blackwood halberdier weakness update', () => {
  it('locks two-route order and every route field by field', () => {
    const { tupi, blackwood, champi } = requireTupi();
    expect(tupi.routes.map((route) => route.id)).toEqual([
      'tupi-blackwood-halberdier',
      'tupi-champi-slinger',
      'tupi-halberdier-onager-blackwood',
      'tupi-halberdier-slinger-skirmisher-zero-gold',
      'tupi-feudal-archers',
      'tupi-castle-crossbowmen',
    ]);
    expect(tupi.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = tupi.routes[2]!;
    const low = tupi.routes[3]!;
    expect([high.goldTier, high.units, high.techs, high.reviewIssue, high.batchRoleOverrides, high.choiceGoldTiers]).toEqual(['high', { core: [], choices: [[359, 550, 2581], [359, 550, 492], [2554, 2581]] }, [1393], 2355, { '550': 'siege-burst' }, undefined]);
    expect([low.goldTier, low.units, low.techs, low.reviewIssue, low.choiceGoldTiers]).toEqual(['low', { core: [359], choices: [[185], [6]] }, undefined, 2355, undefined]);
    expect(blackwood).toEqual({
      id: BLACKWOOD_ID,
      title: '精锐黑檀木步弓手＋长戟兵',
      age: 4,
      units: { core: [2581, 359] },
      techs: [1393],
      weakness: BLACKWOOD_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '城堡可续才升黑檀木，按批训练，重骑贴近补长戟。箭毒非训练门槛，敌攻城器露侧可走蔷琵，别用弓群贴投石车。',
      goldTier: 'balanced',
});
    expect(champi).toEqual({
      id: CHAMPI_ID,
      title: '精锐蔷琵战士＋投石手',
      age: 4,
      units: { core: [2554, 185] },
      techs: [1392],
      weakness: CHAMPI_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2130,
      goldTier: 'balanced',
});
    expect(BLACKWOOD_WEAKNESS).toHaveLength(56);
    expect(formationWeaknessLock[BLACKWOOD_ID]).toBe(BLACKWOOD_WEAKNESS);
  });

  it('locks formal presentation facts, entity order and blackwood paired-training source data', async () => {
    const { blackwood, champi } = await requireViews();
    for (const view of [blackwood, champi]) {
      expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
      expect(view.choiceGroups).toEqual([]);
      expect(view.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    }
    expect(blackwood.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([{ id: 1393, kind: 'tech', zh: '箭毒', href: '/tech/1393?civ=Tupi' }]);
    expect(champi.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([{ id: 1392, kind: 'tech', zh: '卡西克', href: '/tech/1392?civ=Tupi' }]);
    expect(blackwood.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2581, zh: '精锐黑檀木步弓手', href: '/unit/2581?civ=Tupi' },
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Tupi' },
    ]);
    expect(champi.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2554, zh: '精锐蔷琵战士', href: '/unit/2554?civ=Tupi' },
      { id: 185, zh: '投石手', href: '/unit/185?civ=Tupi' },
    ]);
    const blackwoodUnit = CORE.unitById[2581];
    expect([blackwoodUnit?.zh, blackwoodUnit?.trainCount]).toEqual(['精锐黑檀木步弓手', 2]);
    expect(blackwoodUnit?.cost).toMatchObject({ Wood: 40, Gold: 45 });
  });

  it('decodes the blackwood first card mixed duel and production rows exactly', async () => {
    const { blackwood } = await requireViews();
    expectMixedDuel(blackwood, BLACKWOOD_A_TECHS, [
      { uid: '2581', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    expectProduction(blackwood, '/production?civ=Tupi&age=4&walk=3&farm=1&techs=&rows=2581%3A82%3A1%2C359%3A12%3A1', [
      { unit: 2581, building: 82, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
  });

  it('keeps the unchanged champi neighbor projection exact', async () => {
    const { champi } = await requireViews();
    expectMixedDuel(champi, CHAMPI_A_TECHS, [
      { uid: '2554', qty: '10' },
      { uid: '185', qty: '10' },
    ]);
    expectProduction(champi, '/production?civ=Tupi&age=4&walk=3&farm=1&techs=&rows=2554%3A12%3A1%2C185%3A87%3A1', [
      { unit: 2554, building: 12, count: '1' },
      { unit: 185, building: 87, count: '1' },
    ]);
  });
});
