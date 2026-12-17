import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const BOLAS_ID = 'mapuche-kona-bolas';
const SLINGER_ID = 'mapuche-kona-slinger';
const IMPERIAL_ID = 'mapuche-imperial-bolas-hold';
const IMPERIAL_TITLE = '精锐掷石绳骑兵配长戟兵或精锐科那';
const IMPERIAL_WEAKNESS = '长戟守点省金。科那缺骑甲，要留拉扯空间。布图马普另花食金研究，未研别算折扣。步兵压线可补投石手。';
const IMPERIAL_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '211', '212', '219', '602'];
const CASTLE_DUEL_TECHS = ['67', '68', '199', '200', '211', '212'];
const FRANKS_IMPERIAL_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_CASTLE_DUEL_TECHS = ['39', '67', '68', '81', '82', '199', '200', '211', '212'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireMapucheRoutes() {
  const mapuche = civFormationContent.find((entry) => entry.civ === 'Mapuche');
  const [konaBolas, konaSlinger, imperial] = legacyFormationRoutes(mapuche?.routes ?? []);
  if (!mapuche || !konaBolas || !konaSlinger || !imperial) throw new Error('missing Mapuche formation routes');
  return { mapuche, konaBolas, konaSlinger, imperial };
}

async function requireMapucheViews() {
  const { mapuche } = requireMapucheRoutes();
  const [konaBolas, konaSlinger, imperial] = await projectFormationRoutes('Mapuche', legacyFormationRoutes(mapuche.routes), catalog);
  if (
    !konaBolas?.duelHref ||
    !konaBolas.productionHref ||
    !konaSlinger?.duelHref ||
    !konaSlinger.productionHref ||
    !imperial?.duelHref ||
    !imperial.productionHref
  ) {
    throw new Error('missing Mapuche formation projection links');
  }
  return { konaBolas, konaSlinger, imperial };
}

function expectDuel(view: FormationRouteView, age: '3' | '4', techs: string[], rows: [string, string][], opponentTechs: string[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  const decoded = decodeMixedDuel(params);
  expect([params.get('m'), decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual(['mix', [], [], [], []]);
  expect(decoded.input.a.civ).toBe('Mapuche');
  expect(decoded.input.a.age).toBe(age);
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows.map((row) => [row.uid, row.qty])).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age, techs: opponentTechs });
}

function expectProduction(view: FormationRouteView, href: string, rowsText: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = new URL(`https://test.local${href}`).searchParams;
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Mapuche', String(view.route.age), '', rowsText]);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Mapuche', age: view.route.age, walk: 3, farm: 1, techs: [], rows });
}

describe('Mapuche imperial Bolas Rider hold formation', () => {
  it('locks exact three-route order, unchanged Castle routes, imperial choice structure, and 48-character weakness', () => {
    const { mapuche, konaBolas, konaSlinger, imperial } = requireMapucheRoutes();
    expect(mapuche.routes.map((route) => route.id)).toEqual([
      'mapuche-kona-bolas',
      'mapuche-kona-slinger',
      'mapuche-imperial-bolas-hold',
      'mapuche-halberdier-skirmisher-zero-gold',
      'mapuche-feudal-archers',
    ]);
    expect(mapuche.routes.map((route) => route.age)).toEqual([3, 3, 4, 4, 2]);
    expect(mapuche.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(mapuche.routes.map((route) => [route.buildings, route.techs])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
      [undefined, [1379, 1380]],
      [undefined, [1379]],
      [undefined, undefined],
    ]);
    expect(konaBolas).toEqual({
      id: BOLAS_ID,
      title: '科那＋掷石绳骑兵',
      age: 3,
      units: { core: [2566, 2569] },
      weakness: '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠掷石绳骑拉扯',

      playbook: 'castle-main-force',
      when: '城堡能续、两路金够再出科那配掷石绳。缺城堡先保弩，步兵压线可让靶场改投石手。缺骑甲，别以科那硬顶枪。',
    });
    expect(konaSlinger).toEqual({
      id: SLINGER_ID,
      title: '科那＋投石手',
      age: 3,
      units: { core: [2566, 185] },
      weakness: '科那缺血统与全部骑甲，开伤员增伤仍忌正面硬拼长矛、重骑与冠军，须靠投石手掩护拉扯',

      playbook: 'castle-main-force',
      reviewIssue: 2099,
    });
    expect(imperial).toEqual({
      id: IMPERIAL_ID,
      title: IMPERIAL_TITLE,
      age: 4,
      units: { core: [2571], choices: [[359], [2568]] },
      techs: [1379, 1380],
      weakness: IMPERIAL_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '升精锐掷石绳，守点选长戟，保机动且城堡有空再换精锐科那。布图马普占城堡队列，不折长戟，缺骑甲别正撞枪。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
});
    expect(IMPERIAL_WEAKNESS).toHaveLength(48);
  });

  it('projects imperial entities in core then choice order with Mapuche links and no support pivots', async () => {
    const { imperial } = await requireMapucheViews();
    expect([imperial.unavailable, imperial.ageLabel, imperial.candidate]).toEqual([false, '帝王时代', false]);
    expect(imperial.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 2571, zh: '精锐掷石绳骑兵', href: '/unit/2571?civ=Mapuche' }]);
    expect(imperial.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Mapuche' }],
      [{ id: 2568, zh: '精锐科那', href: '/unit/2568?civ=Mapuche' }],
    ]);
    expect(imperial.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1379, kind: 'tech', zh: '突袭', href: '/tech/1379?civ=Mapuche' },
      { id: 1380, kind: 'tech', zh: '布图马普', href: '/tech/1380?civ=Mapuche' },
    ]);
    expect(imperial.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes imperial mixed duel with default Halberdier only and without Malon or Butalmapu', async () => {
    const { imperial } = await requireMapucheViews();
    expectDuel(
      imperial,
      '4',
      IMPERIAL_DUEL_TECHS,
      [
        ['2571', '10'],
        ['359', '10'],
      ],
      FRANKS_IMPERIAL_DUEL_TECHS,
    );
    const params = new URL(`https://test.local${imperial.duelHref}`).searchParams;
    const decoded = decodeMixedDuel(params);
    expect(decoded.input.a.techs).toHaveLength(13);
    expect(decoded.input.a.techs).not.toContain('93');
    expect(decoded.input.a.techs).not.toContain('1379');
    expect(decoded.input.a.techs).not.toContain('1380');
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('2568');
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('decodes imperial production with one archery range and one barracks, excluding Elite Kona and settlements', async () => {
    const { imperial } = await requireMapucheViews();
    expectProduction(imperial, '/production?civ=Mapuche&age=4&walk=3&farm=1&techs=&rows=2571%3A87%3A1%2C359%3A12%3A1', '2571:87:1,359:12:1', [
      { unit: 2571, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    const decoded = decodeProduction(new URL(`https://test.local${imperial.productionHref}`).search);
    expect(decoded.config.rows.map((row) => row.unit)).not.toContain(2568);
    expect(decoded.config.rows.map((row) => row.building)).not.toContain(109);
  });

  it('keeps both Castle route projections equivalent to the v0.211.0 defaults', async () => {
    const { konaBolas, konaSlinger } = await requireMapucheViews();
    expectDuel(
      konaBolas,
      '3',
      CASTLE_DUEL_TECHS,
      [
        ['2566', '10'],
        ['2569', '10'],
      ],
      FRANKS_CASTLE_DUEL_TECHS,
    );
    expectProduction(konaBolas, '/production?civ=Mapuche&age=3&walk=3&farm=1&techs=&rows=2566%3A82%3A1%2C2569%3A87%3A1', '2566:82:1,2569:87:1', [
      { unit: 2566, building: 82, count: '1' },
      { unit: 2569, building: 87, count: '1' },
    ]);
    expectDuel(
      konaSlinger,
      '3',
      CASTLE_DUEL_TECHS,
      [
        ['2566', '10'],
        ['185', '10'],
      ],
      FRANKS_CASTLE_DUEL_TECHS,
    );
    expectProduction(konaSlinger, '/production?civ=Mapuche&age=3&walk=3&farm=1&techs=&rows=2566%3A82%3A1%2C185%3A87%3A1', '2566:82:1,185:87:1', [
      { unit: 2566, building: 82, count: '1' },
      { unit: 185, building: 87, count: '1' },
    ]);
  });
});
