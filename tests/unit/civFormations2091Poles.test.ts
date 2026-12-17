import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const TARGET_WEAKNESS = '剥甲协同正面强，但城堡产能受限；劲弩缺射手锁甲，遇长程拉扯或重投补手推炮';
const LOW_ID = 'poles-pikeman-winged-hussar-zero-gold';
const LOW_WEAKNESS = '纯近战零远程怕强弓；免金仅指训练 0 金，升级与特科费另计';
const TARGET_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '437', '602'];
const ARBALEST_DUEL_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '435', '437'];
const LOW_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '81', '82', '215', '435', '602'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const FORBIDDEN_TERMS = ['异教', '信念', '贸易', '商路', '队友', '团战', '同盟', '盟友', '团队', '2v2', '3v3', '4v4'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requirePolesRoutes() {
  const poles = civFormationContent.find((entry) => entry.civ === 'Poles');
  const [obuchWinged, arbalestWinged, discountKnights, obuchArbalest] = legacyFormationRoutes(poles?.routes ?? []);
  const zeroGold = poles?.routes.find((route) => route.id === LOW_ID);
  if (!poles || !obuchWinged || !arbalestWinged || !discountKnights || !obuchArbalest || !zeroGold) throw new Error('missing Poles formation routes');
  return { poles, obuchWinged, arbalestWinged, discountKnights, obuchArbalest, zeroGold };
}

async function requirePolesViews() {
  const { poles } = requirePolesRoutes();
  const [obuchWinged, arbalestWinged, discountKnights, obuchArbalest, zeroGold] = await projectFormationRoutes('Poles', poles.routes, catalog);
  if (!obuchWinged?.duelHref || !obuchWinged.productionHref || !arbalestWinged?.duelHref || !arbalestWinged.productionHref) {
    throw new Error('missing formal Poles formation projection links');
  }
  if (!discountKnights?.duelHref || !discountKnights.productionHref || !obuchArbalest?.duelHref || !obuchArbalest.productionHref || !zeroGold?.duelHref || !zeroGold.productionHref) {
    throw new Error('missing Poles formation projection links');
  }
  return { obuchWinged, arbalestWinged, discountKnights, obuchArbalest, zeroGold };
}

function expectPolesMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  const decoded = decodeMixedDuel(params);
  expect([params.get('m'), decoded.errors]).toEqual(['mix', []]);
  expect(decoded.input.a.civ).toBe('Poles');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectPolesProduction(view: FormationRouteView, href: string, age: number, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Poles');
  expect(decoded.config.age).toBe(age);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
}

describe('Poles imperial gold-tier formations', () => {
  it('locks six-route order and the original three formal routes field by field', () => {
    const { poles, obuchWinged, arbalestWinged, discountKnights, obuchArbalest, zeroGold } = requirePolesRoutes();
    expect(poles.routes.map((route) => route.id)).toEqual([
      'poles-obuch-winged-hussar',
      'poles-arbalest-winged-hussar',
      'poles-discount-knights',
      'poles-obuch-arbalest',
      LOW_ID,
      'poles-feudal-scouts',
    ]);
    expect(obuchWinged).toEqual({
      id: 'poles-obuch-winged-hussar',
      title: '精锐奥布奇＋波兰翼骑',
      age: 4,
      units: { core: [1703, 1707] },
      techs: [783],
      weakness: '战锤兵与翼骑兵同耗食物且护甲需分线升级，城堡产能不足时成型变慢',
      playbook: 'imperial-main-force',
      reviewIssue: 2091,
      goldTier: 'balanced',
    });
    expect(arbalestWinged).toEqual({
      id: 'poles-arbalest-winged-hussar',
      title: '劲弩手＋波兰翼骑',
      age: 4,
      units: { core: [492, 1707] },
      techs: [783],
      weakness: '劲弩无波兰专属加成且缺射手锁甲，翼骑也缺骑兵钢甲，正面硬拼需谨慎',
      playbook: 'imperial-main-force',
      when: '保已有弩群、需机动时转翼骑配劲弩。贵族特权不折翼骑；列克提克遗产另研。没弓基础先沿用骑士，别套游侠或长戟。',
      goldTier: 'balanced',
    });
    expect(discountKnights).toEqual({
      id: 'poles-discount-knights',
      title: '贵族特权骑士/重装骑士海＋支援',
      age: 3,
      units: { core: [38] },
      techs: [782],
      weakness: '折扣只省骑士黄金，波兰缺游侠长戟与骑兵钢甲，反骑与强弓仍会压制推进',
      playbook: 'castle-knights',
      when: '同厩改骑士，枪多留弓升弩，防骑补长枪。城堡贵族特权未研按原金价，不能以采石伴金担保不断兵。',
      next: '到帝王时代后，骑士线有规模且经济允许再考虑重装骑士，否则转低成本前排护后排。',
    });
    expect(obuchArbalest).toEqual({
      id: 'poles-obuch-arbalest',
      title: '精锐奥布奇战锤兵＋劲弩手',
      age: 4,
      units: { core: [1703, 492] },
      weakness: TARGET_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '黄金充裕需正面剥甲推进时启用，奥布奇在前、劲弩后排；需机动或金流不稳时退回翼骑主路。',
      reviewIssue: 2348,
      goldTier: 'high',
    });
    expect(zeroGold).toEqual({
      id: LOW_ID,
      title: '长枪兵＋列克提克波兰翼骑兵',
      age: 4,
      units: { core: [358, 1707] },
      techs: [783],
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '断金残局启用且严格长枪前置承伤；只要有采石伴生金或圣物，优先保 20 金奥布奇＋翼骑。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
  });

  it('locks the promoted high-tier weakness and entity links without support entities', async () => {
    const { obuchArbalest } = await requirePolesViews();
    expect(TARGET_WEAKNESS).toHaveLength(36);
    expect([TARGET_WEAKNESS.includes('/'), TARGET_WEAKNESS.includes('+')]).toEqual([false, false]);
    expect(FORBIDDEN_TERMS.filter((term) => TARGET_WEAKNESS.includes(term))).toEqual([]);
    expect([obuchArbalest.unavailable, obuchArbalest.ageLabel, obuchArbalest.candidate]).toEqual([false, '帝王时代', false]);
    expect(obuchArbalest.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 1703, zh: '精锐奥布奇战锤兵', href: '/unit/1703?civ=Poles' },
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Poles' },
    ]);
    expect([obuchArbalest.choiceGroups, obuchArbalest.supportEntities]).toEqual([[], []]);
    expect(obuchArbalest.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('projects the promoted high-tier route as an imperial mixed duel and empty-tech castle/archery production', async () => {
    const { obuchArbalest } = await requirePolesViews();
    expectPolesMixedDuel(obuchArbalest, TARGET_DUEL_TECHS, [
      { uid: '1703', qty: '10' },
      { uid: '492', qty: '10' },
    ]);
    expectPolesProduction(obuchArbalest, '/production?civ=Poles&age=4&walk=3&farm=1&techs=&rows=1703%3A82%3A1%2C492%3A87%3A1', 4, [
      { unit: 1703, building: 82, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
  });

  it('projects the zero-gold route in exact pikeman-first order with the Lechtic support link', async () => {
    const { zeroGold } = await requirePolesViews();
    expect([zeroGold.unavailable, zeroGold.ageLabel, zeroGold.candidate]).toEqual([false, '帝王时代', false]);
    expect(LOW_WEAKNESS).toHaveLength(29);
    expect(zeroGold.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 358, zh: '长枪兵', href: '/unit/358?civ=Poles' },
      { id: 1707, zh: '波兰翼骑兵', href: '/unit/1707?civ=Poles' },
    ]);
    expect(zeroGold.supportEntities.map(({ kind, id, zh, href }) => ({ kind, id, zh, href }))).toEqual([
      { kind: 'tech', id: 783, zh: '列克提克遗产', href: '/tech/783?civ=Poles' },
    ]);
    expectPolesMixedDuel(zeroGold, LOW_DUEL_TECHS, [
      { uid: '358', qty: '10' },
      { uid: '1707', qty: '10' },
    ]);
    expectPolesProduction(zeroGold, '/production?civ=Poles&age=4&walk=3&farm=1&techs=&rows=358%3A12%3A1%2C1707%3A101%3A1', 4, [
      { unit: 358, building: 12, count: '1' },
      { unit: 1707, building: 101, count: '1' },
    ]);
  });

  it('keeps the original arbalest winged-hussar mixed duel and production unchanged', async () => {
    const { arbalestWinged } = await requirePolesViews();
    expect([arbalestWinged.unavailable, arbalestWinged.ageLabel, arbalestWinged.candidate]).toEqual([false, '帝王时代', false]);
    expect(arbalestWinged.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Poles' },
      { id: 1707, zh: '波兰翼骑兵', href: '/unit/1707?civ=Poles' },
    ]);
    expect(arbalestWinged.supportEntities.map(({ id }) => id)).toEqual([783]);
    expectPolesMixedDuel(arbalestWinged, ARBALEST_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '1707', qty: '10' },
    ]);
    expectPolesProduction(arbalestWinged, '/production?civ=Poles&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C1707%3A101%3A1', 4, [
      { unit: 492, building: 87, count: '1' },
      { unit: 1707, building: 101, count: '1' },
    ]);
  });

  it('keeps the original discount-knights single duel and stable production unchanged', async () => {
    const { discountKnights } = await requirePolesViews();
    expect([discountKnights.unavailable, discountKnights.ageLabel, discountKnights.candidate]).toEqual([false, '城堡时代', false]);
    expect(discountKnights.supportEntities.map(({ id }) => id)).toEqual([782]);
    expect(discountKnights.duelHref).toBe('/duel?a=38.Poles.3.c&b=38.Franks.3.c&m=r');
    const params = new URL(`https://test.local${discountKnights.duelHref}`).searchParams;
    const fallback: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 38, civ: 'Poles', age: 3, ageSet: true, techs: 'c' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 38, civ: 'Franks', age: 3, ageSet: true, techs: 'c' });
    expect(params.get('m')).toBe('r');
    expectPolesProduction(discountKnights, '/production?civ=Poles&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1', 3, [{ unit: 38, building: 101, count: '1' }]);
  });
});
