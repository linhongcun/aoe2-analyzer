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

const HANDCANNON_ID = 'bohemians-handcannon-halberdier';
const ARTILLERY_ID = 'bohemians-halberdier-arbalester-artillery';
const HANDCANNON_TITLE = '火枪手＋长戟兵＋手推炮';
const HANDCANNON_WEAKNESS = '火枪、长戟和密集阵地仍怕范围伤害，炮兵要主动处理共同威胁';
const ARTILLERY_TITLE = '长戟兵＋劲弩手＋手推炮／榴弹炮';
const ARTILLERY_WEAKNESS = '强弓压住火枪且已有弓线时再换劲弩。留出展开空间，少量配炮并控火。预填量不是配比，比较时核对炮种和行序';
const HANDCANNON_A_TECHS = ['67', '68', '74', '75', '76', '77', '211', '212', '215', '219', '377', '602', '784'];
const ARTILLERY_A_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '377', '602', '784'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireBohemians() {
  const bohemians = civFormationContent.find((entry) => entry.civ === 'Bohemians');
  const [handcannon, artillery] = legacyFormationRoutes(bohemians?.routes ?? []);
  if (!bohemians || !handcannon || !artillery) throw new Error('missing Bohemians formation routes');
  return { bohemians, handcannon, artillery };
}

async function requireViews() {
  const { bohemians } = requireBohemians();
  const [handcannon, artillery] = await projectFormationRoutes('Bohemians', legacyFormationRoutes(bohemians.routes), catalog);
  if (!handcannon?.duelHref || !handcannon.productionHref || !artillery?.duelHref || !artillery.productionHref) {
    throw new Error('missing Bohemians formation projection links');
  }
  return { handcannon, artillery };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = paramsOf(href);
  expect(params.get('techs')).toBe('47');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Bohemians', age: 4, walk: 3, farm: 1, techs: [47] });
  expect(decoded.config.rows).toEqual(rows);
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Bohemians');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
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

describe('Bohemians halberdier arbalester artillery formation addition', () => {
  it('locks two-route order, unchanged first route bytes and the appended formal route field by field', () => {
    const { bohemians, handcannon, artillery } = requireBohemians();
    expect(bohemians.routes.map((route) => route.id)).toEqual([
      'bohemians-handcannon-halberdier',
      'bohemians-halberdier-arbalester-artillery',
      'bohemians-feudal-archers',
      'bohemians-castle-crossbowmen',
    ]);
    expect(bohemians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined]);
    expect(JSON.stringify(handcannon)).toBe(
      JSON.stringify({
        id: HANDCANNON_ID,
        title: HANDCANNON_TITLE,
        age: 4,
        units: { core: [5, 359, 36] },
        weakness: HANDCANNON_WEAKNESS,

        playbook: 'imperial-main-force',
        when: '敌步兵多先化学接火枪，长戟保护，固定阵地再加炮。强弓能压火枪且存弓多时走原单弓炮组。炮种按实际升级，不重复计化学。',
        goldTier: 'balanced',
}),
    );
    expect(HANDCANNON_WEAKNESS).toHaveLength(28);
    expect(artillery).toEqual({
      id: ARTILLERY_ID,
      title: ARTILLERY_TITLE,
      age: 4,
      units: { core: [359, 492], choices: [[36], [1709]] },
      weakness: ARTILLERY_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2116,
      goldTier: 'balanced',
});
    expect([ARTILLERY_TITLE, ARTILLERY_WEAKNESS].map((text) => text.length)).toEqual([15, 50]);
    expect(formationWeaknessLock[ARTILLERY_ID]).toBe(ARTILLERY_WEAKNESS);
    expect('buildings' in artillery).toBe(false);
    expect('techs' in artillery).toBe(false);
    expect('candidate' in artillery).toBe(false);
  });

  it('locks appended-card entity links, choice order, formal presentation facts and shared unit independence', async () => {
    const { handcannon, artillery } = await requireViews();
    expect([handcannon.unavailable, artillery.unavailable]).toEqual([false, false]);
    expect([handcannon.candidate, artillery.candidate]).toEqual([false, false]);
    expect(artillery.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Bohemians' },
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Bohemians' },
    ]);
    expect(artillery.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 36, zh: '手推炮', href: '/unit/36?civ=Bohemians' }],
      [{ id: 1709, zh: '榴弹炮', href: '/unit/1709?civ=Bohemians' }],
    ]);
    expect(artillery.supportEntities).toEqual([]);
    expect(artillery.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(handcannon.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Bohemians' },
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Bohemians' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Bohemians' },
    ]);
  });

  it('keeps the original handcannon route projection exact with chemistry-enabled production', async () => {
    const { handcannon } = await requireViews();
    expect(handcannon.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    expectMixedDuel(handcannon, HANDCANNON_A_TECHS, [
      { uid: '5', qty: '10' },
      { uid: '359', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expectProduction(handcannon, '/production?civ=Bohemians&age=4&walk=3&farm=1&techs=47&rows=5%3A87%3A1%2C359%3A12%3A1%2C36%3A49%3A1', [
      { unit: 5, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
  });

  it('decodes the appended route as halberdiers, arbalesters and default bombards without the houfnice alternative', async () => {
    const { artillery } = await requireViews();
    expectMixedDuel(artillery, ARTILLERY_A_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '492', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    const decoded = decodeMixedDuel(paramsOf(artillery.duelHref!));
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('1709');
    expectProduction(artillery, '/production?civ=Bohemians&age=4&walk=3&farm=1&techs=47&rows=359%3A12%3A1%2C492%3A87%3A1%2C36%3A49%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 492, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
  });
});
