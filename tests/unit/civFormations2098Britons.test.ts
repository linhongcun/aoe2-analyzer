import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CASTLE_WEAKNESS = '骑兵能绕到弩手身边时再补长枪兵。城堡能持续出兵、战线固定且需要射程时再考虑长弓兵';
const IMPERIAL_WEAKNESS = '弓群有余、经济够再升劲弩手。骑兵压力大时升长戟兵，拆固定防御可留城堡出巨投';
const catalog = { core: CORE, trees: treesJson as unknown as Trees };
const expectedRoutes = [
  {
    id: 'britons-archer-progression',
    title: '步弓系延续',
    age: 2,
    units: { core: [4] },
    weakness: '封建无射程优势，成群近战逼近时依赖阵地与拉扯操作',

    playbook: 'feudal-archers',
    when: '靶场效率高，先积步弓。斥候近身补矛，遇同射程掷矛别假定射程优势。',
  },
  {
    id: 'britons-castle-crossbow-pikeman',
    title: '弩手＋长枪兵',
    age: 3,
    units: { core: [24, 358] },
    weakness: CASTLE_WEAKNESS,

    playbook: 'castle-xbow-pike',
    when: '存弓先升弩，骑能贴才续长枪。对掷矛有侧路可补轻骑，战线固定且城堡有空才另开长弓。',
  },
  {
    id: 'britons-imperial-arbalester-halberdier',
    title: '劲弩手＋长戟兵',
    age: 4,
    units: { core: [492, 359] },
    weakness: IMPERIAL_WEAKNESS,

    playbook: 'imperial-main-force',
    when: '弩群保住、金够才升劲弩，骑能绕才升长戟。城堡要出长弓就少排巨投；没有固定防御目标就不另开攻城线。',
    priorTechs: [100, 197],
    goldTier: 'balanced',
  },
  {
    id: 'britons-champion-arbalester',
    title: '冠军剑士＋劲弩手',
    age: 4,
    units: { core: [567, 492] },
    weakness: '敌重骑压阵须退回长戟＋劲弩，双金续兵压力大',
    playbook: 'imperial-main-force',
    when: '遇高远甲步兵、近卫军、精锐鹰或掷矛海时启用，冠军满甲在前、劲弩后排输出。',
    reviewIssue: 2344,
    goldTier: 'high',
  },
  {
    id: 'britons-halberdier-skirmisher-zero-gold',
    title: '长戟兵＋精锐掷矛手',
    age: 4,
    units: { core: [359, 6] },
    techs: [3],
    weakness: '纯步兵缺机动切攻城器；免金仅指训练 0 金，升级与特科费另计',
    playbook: 'imperial-main-force',
    when: '断金后长戟在前挡骑、精锐掷矛反弓；研英皇侍卫后 9 射程，未研 8 射程且缺扳指。',
    reviewIssue: 2344,
    goldTier: 'low',
  },
] as const;

function requireBritonsRoutes() {
  const britons = civFormationContent.find((entry) => entry.civ === 'Britons');
  if (!britons) throw new Error('missing Britons formation content');
  const [feudal, castle, imperial] = legacyFormationRoutes(britons.routes);
  if (!feudal || !castle || !imperial) throw new Error('missing Britons formation routes');
  return { britons, feudal, castle, imperial };
}

async function requireBritonsViews() {
  const { britons } = requireBritonsRoutes();
  const [feudalView, castleView, imperialView] = await projectFormationRoutes('Britons', legacyFormationRoutes(britons.routes), catalog);
  if (
    !feudalView?.duelHref ||
    !feudalView.productionHref ||
    !castleView?.duelHref ||
    !castleView.productionHref ||
    !imperialView?.duelHref ||
    !imperialView.productionHref
  ) {
    throw new Error('missing Britons formation projection links');
  }
  return { feudalView, castleView, imperialView };
}

function paramsFromHref(view: FormationRouteView, kind: 'duel' | 'production'): URLSearchParams {
  const href = kind === 'duel' ? view.duelHref : view.productionHref;
  if (!href) throw new Error(`missing ${kind} href for ${view.route.id}`);
  return new URL(`https://test.local${href}`).searchParams;
}

function expectProduction(view: FormationRouteView, href: string, age: number, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Britons', age, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(41);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(331);
}

function expectMixedDuel(view: FormationRouteView, age: '3' | '4', techs: string[], rows: { uid: string; qty: string }[]): void {
  const params = paramsFromHref(view, 'duel');
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Britons');
  expect(decoded.input.a.age).toBe(age);
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('41');
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('331');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe(age);
}

describe('Britons archer progression formations', () => {
  it('locks exact order, ids, titles, ages, units and formal-route shape', () => {
    const { britons, feudal, castle, imperial } = requireBritonsRoutes();
    expect(britons.routes).toEqual(expectedRoutes);
    expect(britons.routes.map((route) => route.id)).toEqual([
      'britons-archer-progression',
      'britons-castle-crossbow-pikeman',
      'britons-imperial-arbalester-halberdier',
      'britons-champion-arbalester',
      'britons-halberdier-skirmisher-zero-gold',
    ]);
    expect(britons.routes.map((route) => route.title)).toEqual(['步弓系延续', '弩手＋长枪兵', '劲弩手＋长戟兵', '冠军剑士＋劲弩手', '长戟兵＋精锐掷矛手']);
    expect(britons.routes.map((route) => route.age)).toEqual([2, 3, 4, 4, 4]);
    expect([feudal.candidate, castle.candidate, imperial.candidate]).toEqual([undefined, undefined, undefined]);
    expect([feudal.units.choices, castle.units.choices, imperial.units.choices]).toEqual([undefined, undefined, undefined]);
    expect([feudal.buildings, feudal.techs, castle.buildings, castle.techs, imperial.buildings, imperial.techs]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect([feudal.units, castle.units, imperial.units]).toEqual([{ core: [4] }, { core: [24, 358] }, { core: [492, 359] }]);
    expect(britons.routes.slice(3).map((route) => [route.units, route.techs])).toEqual([
      [{ core: [567, 492] }, undefined],
      [{ core: [359, 6] }, [3]],
    ]);
    expect([feudal.weakness, castle.weakness, imperial.weakness]).toEqual([
      '封建无射程优势，成群近战逼近时依赖阵地与拉扯操作',
      CASTLE_WEAKNESS,
      IMPERIAL_WEAKNESS,
    ]);
    expect([CASTLE_WEAKNESS, IMPERIAL_WEAKNESS].map((text) => text.length)).toEqual([40, 37]);
  });

  it('projects all unit detail links, age labels, formal badges and action hints', async () => {
    const { feudalView, castleView, imperialView } = await requireBritonsViews();
    expect([feudalView.unavailable, castleView.unavailable, imperialView.unavailable]).toEqual([false, false, false]);
    expect([feudalView.ageLabel, castleView.ageLabel, imperialView.ageLabel]).toEqual(['封建时代', '城堡时代', '帝王时代']);
    expect([feudalView.candidate, castleView.candidate, imperialView.candidate]).toEqual([false, false, false]);
    expect(feudalView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 4, zh: '步弓手', href: '/unit/4?civ=Britons' }]);
    expect(castleView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 24, zh: '弩手', href: '/unit/24?civ=Britons' },
      { id: 358, zh: '长枪兵', href: '/unit/358?civ=Britons' },
    ]);
    expect(imperialView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Britons' },
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Britons' },
    ]);
    expect([feudalView.supportEntities, castleView.supportEntities, imperialView.supportEntities]).toEqual([[], [], []]);
    expect([feudalView.actionHint, castleView.actionHint, imperialView.actionHint]).toEqual([
      '按本文明与当前时代带入主力单兵等资源 PK 与持续生产。',
      '按本文明与当前时代带入主力混编 PK 与持续生产。',
      '按本文明与当前时代带入主力混编 PK 与持续生产。',
    ]);
  });

  it('keeps the feudal single-unit duel and production projection byte-exact', async () => {
    const { feudalView } = await requireBritonsViews();
    expect(feudalView.duelHref).toBe('/duel?a=4.Britons.2.c&b=4.Franks.2.c&m=r');
    expect(feudalView.duelHref).not.toContain('bud=');
    const params = paramsFromHref(feudalView, 'duel');
    const fallback = { uid: 4, civ: 'Britons', age: 2, ageSet: true, techs: [] as number[] };
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 4, civ: 'Britons', age: 2, ageSet: true, techs: 'c' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 4, civ: 'Franks', age: 2, ageSet: true, techs: 'c' });
    expectProduction(feudalView, '/production?civ=Britons&age=2&walk=3&farm=1&techs=&rows=4%3A87%3A1', 2, [{ unit: 4, building: 87, count: '1' }]);
  });

  it('decodes the castle mixed duel and production projection in bow-then-pikeman order', async () => {
    const { castleView } = await requireBritonsViews();
    expectMixedDuel(
      castleView,
      '3',
      ['3', '67', '68', '74', '76', '199', '200', '211', '212', '215', '602'],
      [
        { uid: '24', qty: '10' },
        { uid: '358', qty: '10' },
      ],
    );
    expectProduction(castleView, '/production?civ=Britons&age=3&walk=3&farm=1&techs=&rows=24%3A87%3A1%2C358%3A12%3A1', 3, [
      { unit: 24, building: 87, count: '1' },
      { unit: 358, building: 12, count: '1' },
    ]);
  });

  it('decodes the imperial mixed duel and production projection in arbalester-then-halberdier order', async () => {
    const { imperialView } = await requireBritonsViews();
    expectMixedDuel(
      imperialView,
      '4',
      ['3', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602'],
      [
        { uid: '492', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    );
    expectProduction(imperialView, '/production?civ=Britons&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C359%3A12%3A1', 4, [
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
  });

  it('decodes the new high and zero-gold imperial tiers in strict row order with the Yeomen support entity', async () => {
    const { britons } = requireBritonsRoutes();
    const high = britons.routes.find((route) => route.id === 'britons-champion-arbalester')!;
    const low = britons.routes.find((route) => route.id === 'britons-halberdier-skirmisher-zero-gold')!;
    const [highView, lowView] = await projectFormationRoutes('Britons', [high, low], catalog);
    expectMixedDuel(
      highView!,
      '4',
      ['3', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602', '875'],
      [
        { uid: '567', qty: '10' },
        { uid: '492', qty: '10' },
      ],
    );
    expectProduction(highView!, '/production?civ=Britons&age=4&walk=3&farm=1&techs=&rows=567%3A12%3A1%2C492%3A87%3A1', 4, [
      { unit: 567, building: 12, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);

    expectMixedDuel(
      lowView!,
      '4',
      ['3', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602'],
      [
        { uid: '359', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    );
    expect(lowView!.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 3, kind: 'tech', zh: '英皇侍卫', href: '/tech/3?civ=Britons' },
    ]);
    expectProduction(lowView!, '/production?civ=Britons&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1', 4, [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
