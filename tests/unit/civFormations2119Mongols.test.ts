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

const MANGUDAI_ID = 'mongols-mangudai-steppe-siege';
const ZERO_CASTLE_ID = 'mongols-hca-zero-castle';
const MANGUDAI_TITLE = '精锐蒙古突骑＋翼骑兵／精锐草原枪兵＋操练攻城器';
const ZERO_CASTLE_TITLE = '重装骑射手＋精锐草原枪兵／翼骑兵';
const MANGUDAI_WEAKNESS = '突骑耗金、占城堡队列，缺射手锁甲。能拉扯就保突骑，拆防再补重冲或重投。操练须在城堡研究，默认测算不带攻城器';
const ZERO_CASTLE_WEAKNESS = '枪弓堵路难展开时，有重装骑射和余金可用草原枪护卫。没建城堡不能研究征招和操练，拆防可补移速较慢的普通重冲';
const MONGOLS_A_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '435', '436', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const SIEGE_UNIT_IDS = ['35', '36', '279', '542', '548', '588', '331', '1709'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireMongols() {
  const mongols = civFormationContent.find((entry) => entry.civ === 'Mongols');
  const [mangudai, zeroCastle] = legacyFormationRoutes(mongols?.routes ?? []);
  if (!mongols || !mangudai || !zeroCastle) throw new Error('missing Mongols formation routes');
  return { mongols, mangudai, zeroCastle };
}

async function requireViews() {
  const { mongols } = requireMongols();
  const [mangudai, zeroCastle] = await projectFormationRoutes('Mongols', legacyFormationRoutes(mongols.routes), catalog);
  if (!mangudai?.duelHref || !mangudai.productionHref || !zeroCastle?.duelHref || !zeroCastle.productionHref) {
    throw new Error('missing Mongols formation projection links');
  }
  return { mangudai, zeroCastle };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const params = paramsOf(href);
  expect(params.get('techs')).toBe('');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Mongols', age: 4, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => String(row.unit)).filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
}

function expectMixedDuel(view: FormationRouteView, rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Mongols');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(MONGOLS_A_TECHS);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid).filter((id) => SIEGE_UNIT_IDS.includes(id))).toEqual([]);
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

describe('Mongols formation weakness updates', () => {
  it('locks two-route order and exact current fields while preserving titles, ages, unit groups and formal status', () => {
    const { mongols, mangudai, zeroCastle } = requireMongols();
    expect(mongols.routes.map((route) => route.id)).toEqual([
      'mongols-mangudai-steppe-siege',
      'mongols-hca-zero-castle',
      'mongols-pikeman-hussar-zero-gold',
      'mongols-feudal-scouts',
      'mongols-castle-cavalry-archers',
    ]);
    expect(mongols.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(mangudai).toEqual({
      id: MANGUDAI_ID,
      title: MANGUDAI_TITLE,
      age: 4,
      units: { core: [561], choices: [[441], [1372]] },
      weakness: MANGUDAI_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '已有突骑和退路就留，翼骑掩护，能续双金才换精锐草原枪。缺城堡可沿用重骑射。重冲或重投按需，操练另研。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
});
    expect(zeroCastle).toEqual({
      id: ZERO_CASTLE_ID,
      title: ZERO_CASTLE_TITLE,
      age: 4,
      units: { core: [474], choices: [[1372], [441]] },
      weakness: ZERO_CASTLE_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2119,
      goldTier: 'high',
      choiceGoldTiers: ['high', 'balanced'],
});
    expect([MANGUDAI_WEAKNESS, ZERO_CASTLE_WEAKNESS].map((text) => text.length)).toEqual([53, 52]);
    expect(formationWeaknessLock[MANGUDAI_ID]).toBe(MANGUDAI_WEAKNESS);
    expect(formationWeaknessLock[ZERO_CASTLE_ID]).toBe(ZERO_CASTLE_WEAKNESS);
    expect('buildings' in mangudai).toBe(false);
    expect('techs' in mangudai).toBe(false);
    expect('buildings' in zeroCastle).toBe(false);
    expect('techs' in zeroCastle).toBe(false);
    const low = mongols.routes[2]!;
    expect([low.id, low.units, low.techs, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual(['mongols-pikeman-hussar-zero-gold', { core: [358], choices: [[441], [6]] }, undefined, 2358, 'low', undefined]);
  });

  it('locks inverted choice order and independent entity links for shared hussar and steppe-lancer units', async () => {
    const { mangudai, zeroCastle } = await requireViews();
    for (const view of [mangudai, zeroCastle]) {
      expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
      expect(view.supportEntities).toEqual([]);
      expect(view.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    }
    expect(mangudai.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 561, zh: '精锐蒙古突骑', href: '/unit/561?civ=Mongols' }]);
    expect(mangudai.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 441, zh: '翼骑兵', href: '/unit/441?civ=Mongols' }],
      [{ id: 1372, zh: '精锐草原枪兵', href: '/unit/1372?civ=Mongols' }],
    ]);
    expect(zeroCastle.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 474, zh: '重装骑射手', href: '/unit/474?civ=Mongols' }]);
    expect(zeroCastle.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 1372, zh: '精锐草原枪兵', href: '/unit/1372?civ=Mongols' }],
      [{ id: 441, zh: '翼骑兵', href: '/unit/441?civ=Mongols' }],
    ]);
  });

  it('decodes both default mixed PK and empty-tech production projections without preloaded siege', async () => {
    const { mangudai, zeroCastle } = await requireViews();
    expectMixedDuel(mangudai, [
      { uid: '561', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expectProduction(mangudai, '/production?civ=Mongols&age=4&walk=3&farm=1&techs=&rows=561%3A82%3A1%2C441%3A101%3A1', [
      { unit: 561, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
    expectMixedDuel(zeroCastle, [
      { uid: '474', qty: '10' },
      { uid: '1372', qty: '10' },
    ]);
    expectProduction(zeroCastle, '/production?civ=Mongols&age=4&walk=3&farm=1&techs=&rows=474%3A87%3A1%2C1372%3A101%3A1', [
      { unit: 474, building: 87, count: '1' },
      { unit: 1372, building: 101, count: '1' },
    ]);
  });
});
