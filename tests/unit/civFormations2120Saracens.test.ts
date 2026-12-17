import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const MAMELUKE_ID = 'saracens-hussar-mameluke';
const ZERO_CASTLE_ID = 'saracens-hussar-arbalester-zero-castle';
const MAMELUKE_TITLE = '精锐马穆鲁克配翼骑兵或精锐掷矛手';
const MAMELUKE_WEAKNESS = '有侧路用翼骑，长戟挡路可换掷矛压弓。无城堡难补马穆鲁克，遇重骑可另试重装骆驼配劲弩。';
const ZERO_CASTLE_TITLE = '零城堡满配翼骑兵＋劲弩手';
const ZERO_CASTLE_WEAKNESS = '缺长戟和重型骑士使前排上限偏低，纯零城堡路线正面怕双金强阵';
const MAMELUKE_A_TECHS = ['39', '67', '68', '75', '80', '81', '82', '435'];
const ZERO_CASTLE_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireSaracens() {
  const saracens = civFormationContent.find((entry) => entry.civ === 'Saracens');
  const [mameluke, zeroCastle] = legacyFormationRoutes(saracens?.routes ?? []);
  if (!saracens || !mameluke || !zeroCastle) throw new Error('missing Saracens formation routes');
  return { saracens, mameluke, zeroCastle };
}

async function requireViews() {
  const { saracens } = requireSaracens();
  const [mameluke, zeroCastle] = await projectFormationRoutes('Saracens', legacyFormationRoutes(saracens.routes), catalog);
  if (!mameluke?.duelHref || !mameluke.productionHref || !zeroCastle?.duelHref || !zeroCastle.productionHref) {
    throw new Error('missing Saracens formation projection links');
  }
  return { mameluke, zeroCastle };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Saracens');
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
  expect(decoded.config).toMatchObject({ civ: 'Saracens', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Saracens mameluke choice formation update', () => {
  it('locks two-route order and every route field by field', () => {
    const { saracens, mameluke, zeroCastle } = requireSaracens();
    expect(saracens.routes.map((route) => route.id)).toEqual([
      'saracens-hussar-mameluke',
      'saracens-hussar-arbalester-zero-castle',
      'saracens-mameluke-so-champion',
      'saracens-pikeman-trash-zero-gold',
      'saracens-feudal-archers',
      'saracens-castle-crossbowmen',
    ]);
    expect(saracens.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = saracens.routes[2]!;
    const low = saracens.routes[3]!;
    expect([high.goldTier, high.techs, high.units]).toEqual([
      'high',
      undefined,
      {
        core: [],
        choices: [
          [441, 588, 556],
          [567, 556],
        ],
      },
    ]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', undefined, { core: [358], choices: [[441], [6]] }]);
    expect(mameluke).toEqual({
      id: MAMELUKE_ID,
      title: MAMELUKE_TITLE,
      age: 4,
      units: { core: [556], choices: [[441], [6]] },
      weakness: MAMELUKE_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2120,
      goldTier: 'balanced',
    });
    expect(zeroCastle).toEqual({
      id: ZERO_CASTLE_ID,
      title: ZERO_CASTLE_TITLE,
      age: 4,
      units: { core: [441, 492] },
      weakness: ZERO_CASTLE_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '保留弩群升劲弩，翼骑走侧面，长戟挡路别硬切。既有马穆鲁克可用精矛替翼骑压弓，无城堡且骑多先留骆驼。',
      priorTechs: [100],
      goldTier: 'balanced',
    });
    expect([MAMELUKE_TITLE, MAMELUKE_WEAKNESS].map((text) => text.length)).toEqual([16, 42]);
    expect(formationWeaknessLock[MAMELUKE_ID]).toBe(MAMELUKE_WEAKNESS);
    expect('techs' in mameluke).toBe(false);
    expect('buildings' in mameluke).toBe(false);
    expect('candidate' in mameluke).toBe(false);
    expect(formationLineup(mameluke)).toEqual([556, 441]);
  });

  it('locks mameluke choice presentation, entity links and unchanged zero-castle links', async () => {
    const { mameluke, zeroCastle } = await requireViews();
    expect([mameluke.unavailable, zeroCastle.unavailable]).toEqual([false, false]);
    expect([mameluke.ageLabel, zeroCastle.ageLabel]).toEqual(['帝王时代', '帝王时代']);
    expect([mameluke.candidate, zeroCastle.candidate]).toEqual([false, false]);
    expect(mameluke.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 556, zh: '精锐马穆鲁克', href: '/unit/556?civ=Saracens' }]);
    expect(mameluke.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 441, zh: '翼骑兵', href: '/unit/441?civ=Saracens' }],
      [{ id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Saracens' }],
    ]);
    expect(mameluke.supportEntities).toEqual([]);
    expect(mameluke.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(zeroCastle.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Saracens' },
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Saracens' },
    ]);
    expect(zeroCastle.choiceGroups).toEqual([]);
    expect(zeroCastle.supportEntities).toEqual([]);
    expect(zeroCastle.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes the first card with mameluke before default hussar and no skirmisher substitution', async () => {
    const { mameluke } = await requireViews();
    expectMixedDuel(mameluke, MAMELUKE_A_TECHS, [
      { uid: '556', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    const decoded = decodeMixedDuel(paramsOf(mameluke.duelHref!));
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('6');
    expectProduction(mameluke, '/production?civ=Saracens&age=4&walk=3&farm=1&techs=&rows=556%3A82%3A1%2C441%3A101%3A1', [
      { unit: 556, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
  });

  it('keeps the zero-castle neighbor projection exact', async () => {
    const { zeroCastle } = await requireViews();
    expectMixedDuel(zeroCastle, ZERO_CASTLE_A_TECHS, [
      { uid: '441', qty: '10' },
      { uid: '492', qty: '10' },
    ]);
    expectProduction(zeroCastle, '/production?civ=Saracens&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C492%3A87%3A1', [
      { unit: 441, building: 101, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
  });
});
