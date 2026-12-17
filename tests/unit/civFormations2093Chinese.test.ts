import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const TARGET_ID = 'china-chu-ko-nu';
const SECOND_ID = 'china-fire-lancer-tower';
const THIRD_ID = 'china-arbalest-zero-castle';
const TARGET_TITLE = '精锐诸葛弩＋轻骑兵＋巨型投石机';
const SECOND_TITLE = '前线大型箭塔＋驻扎精锐火矛兵＋轻型骑兵＋巨投';
const THIRD_TITLE = '靶场满配劲弩';
const TARGET_WEAKNESS = '遇长戟护弓，留轻骑侧袭，补长戟守线，金足可换冠军。野战精锐火矛兵争木金。巨投少量拆防，PK 不带，生产另占一座城堡。';
const BASELINE_WEAKNESS = '诸葛弩与巨投争城堡产能与木金，无手推炮与攻城技师难远程清炮，轻骑前排忌硬撞长戟护卫强弓阵';
const SECOND_WEAKNESS = '中国没有手推炮和攻城技师，反制敌方火炮需要轻骑接近，受护卫与接敌条件限制';
const THIRD_WEAKNESS = '劲弩手单轮对高远甲重骑输出弱于精锐诸葛弩，且缺少手推炮与攻城技师';
const CHINESE_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const TARGET_PRODUCTION_HREF = '/production?civ=Chinese&age=4&walk=3&farm=1&techs=&rows=559%3A82%3A1%2C546%3A101%3A1%2C331%3A82%3A1';
const INFANTRY_IDS = ['359', '567', '1903'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireChineseRoutes() {
  const chinese = civFormationContent.find((entry) => entry.civ === 'Chinese');
  const [chuKoNu, fireLancer, arbalest] = legacyFormationRoutes(chinese?.routes ?? []);
  if (!chinese || !chuKoNu || !fireLancer || !arbalest) throw new Error('missing Chinese formation routes');
  return { chinese, chuKoNu, fireLancer, arbalest };
}

async function requireChuKoNuView() {
  const { chinese } = requireChineseRoutes();
  const [view] = await projectFormationRoutes('Chinese', legacyFormationRoutes(chinese.routes), catalog);
  if (!view?.duelHref || !view.productionHref) throw new Error('missing Chinese Chu Ko Nu projection links');
  return view;
}

function expectNoConditionalInfantry(rowIds: (string | number)[]): void {
  for (const id of INFANTRY_IDS) expect(rowIds.map(String)).not.toContain(id);
}

function expectTargetDuel(view: FormationRouteView): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  const decoded = decodeMixedDuel(params);
  expect(params.get('m')).toBe('mix');
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Chinese');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(CHINESE_DUEL_TECHS);
  expect(decoded.input.a.rows).toEqual([
    { uid: '559', qty: '10' },
    { uid: '546', qty: '10' },
  ]);
  const rowIds = decoded.input.a.rows.map((row) => row.uid);
  expect(rowIds).not.toContain('331');
  expectNoConditionalInfantry(rowIds);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual([
    { uid: '569', qty: '10' },
    { uid: '359', qty: '10' },
  ]);
}

function expectTargetProduction(view: FormationRouteView): void {
  expect(view.productionHref).toBe(TARGET_PRODUCTION_HREF);
  const params = new URL(`https://test.local${TARGET_PRODUCTION_HREF}`).searchParams;
  expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Chinese', '4', '', '559:82:1,546:101:1,331:82:1']);
  const decoded = decodeProduction(new URL(`https://test.local${TARGET_PRODUCTION_HREF}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Chinese');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual([
    { unit: 559, building: 82, count: '1' },
    { unit: 546, building: 101, count: '1' },
    { unit: 331, building: 82, count: '1' },
  ]);
  expectNoConditionalInfantry(decoded.config.rows.map((row) => row.unit));
}

describe('Chinese Chu Ko Nu formation frontline guidance', () => {
  it('locks three-route order, exact 58-character copy, target structure, and independent neighboring routes', () => {
    const { chinese, chuKoNu, fireLancer, arbalest } = requireChineseRoutes();
    expect(chinese.routes.map((route) => route.id)).toEqual([
      'china-chu-ko-nu',
      'china-fire-lancer-tower',
      'china-arbalest-zero-castle',
      'china-cavalier-chu-ko-nu',
      'china-halberdier-skirmisher-zero-gold',
      'chinese-feudal-archers',
      'chinese-castle-crossbowmen',
    ]);
    expect(chuKoNu).toEqual({
      id: TARGET_ID,
      title: TARGET_TITLE,
      age: 4,
      units: { core: [559, 546, 331] },
      buildings: [235],
      weakness: TARGET_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2093,
      goldTier: 'balanced',
    });
    expect(TARGET_WEAKNESS).toHaveLength(58);
    expect(chuKoNu.candidate).toBeUndefined();
    expect(fireLancer).toEqual({
      id: SECOND_ID,
      title: SECOND_TITLE,
      age: 4,
      units: { core: [1903, 546, 331] },
      buildings: [235],
      weakness: SECOND_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2093,
      goldTier: 'balanced',
    });
    expect(arbalest).toEqual({
      id: THIRD_ID,
      title: THIRD_TITLE,
      age: 4,
      units: { core: [492], choices: [[546], [359]] },
      weakness: THIRD_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '保留靶场弩群，重骑能直冲选长戟，开阔需要追击才换轻骑。城堡供给足再转诸葛弩，不能把火箭术当诸葛弩增益。',
      priorTechs: [100],
      goldTier: 'balanced',
    });
    expect(chinese.routes.find((route) => route.id === 'china-cavalier-chu-ko-nu')).toEqual({
      id: 'china-cavalier-chu-ko-nu',
      title: '重装骑士＋精锐诸葛弩＋巨型投石机',
      age: 4,
      units: { core: [283, 559, 331] },
      weakness: '双金高耗，缺游侠、软甲与攻城技师；火箭术不强化诸葛弩',
      playbook: 'imperial-main-force',
      when: '黄金充足且需骑兵前排与巨投推进时启用；敌长戟密集先保诸葛弩阵型，金流不稳退回轻骑主路。',
      reviewIssue: 2344,
      goldTier: 'high',
    });
    expect(chinese.routes.find((route) => route.id === 'china-halberdier-skirmisher-zero-gold')).toEqual({
      id: 'china-halberdier-skirmisher-zero-gold',
      title: '长戟兵＋精锐掷矛手',
      age: 4,
      units: { core: [359, 6] },
      weakness: '纯步兵缺机动切攻城器；免金仅指训练 0 金，升级费另计',
      playbook: 'imperial-main-force',
      when: '金矿枯竭或须零金撑线时启用，长戟在前挡骑、精锐掷矛反弓；有金后回均衡主力。',
      reviewIssue: 2344,
      goldTier: 'low',
    });
  });

  it('projects core unit entity links with Chinese civ context and keeps the tower support pivot', async () => {
    const view = await requireChuKoNuView();
    expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 559, zh: '精锐诸葛弩', href: '/unit/559?civ=Chinese' },
      { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Chinese' },
      { id: 331, zh: '巨型投石机', href: '/unit/331?civ=Chinese' },
    ]);
    expect(view.choiceGroups).toEqual([]);
    expect(view.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 235, kind: 'building', zh: '大型箭塔', href: '/building/235?civ=Chinese' },
    ]);
    expect(view.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes mixed duel with only Chu Ko Nu and light cavalry, filtering trebuchet and conditional infantry', async () => {
    expectTargetDuel(await requireChuKoNuView());
  });

  it('decodes production with castle, stable, castle rows and no conditional infantry or extra techs', async () => {
    expectTargetProduction(await requireChuKoNuView());
  });

  it('keeps the v0.211.0 default tool projection exactly equivalent', async () => {
    const { chuKoNu } = requireChineseRoutes();
    const baselineRoute: CivFormationRoute = { ...chuKoNu, weakness: BASELINE_WEAKNESS };
    const [[currentView], [baselineView]] = await Promise.all([
      projectFormationRoutes('Chinese', [chuKoNu], catalog),
      projectFormationRoutes('Chinese', [baselineRoute], catalog),
    ]);
    expect([currentView?.duelHref, currentView?.productionHref]).toEqual([baselineView?.duelHref, baselineView?.productionHref]);
    expect(currentView?.route.weakness).toBe(TARGET_WEAKNESS);
    expect(baselineView?.route.weakness).toBe(BASELINE_WEAKNESS);
  });

  it('projects the new high and zero-gold tiers in strict frontline and production row order', async () => {
    const { chinese } = requireChineseRoutes();
    const high = chinese.routes.find((route) => route.id === 'china-cavalier-chu-ko-nu')!;
    const low = chinese.routes.find((route) => route.id === 'china-halberdier-skirmisher-zero-gold')!;
    const [highView, lowView] = await projectFormationRoutes('Chinese', [high, low], catalog);

    const highDuel = decodeMixedDuel(new URL(`https://test.local${highView?.duelHref}`).searchParams);
    expect(highDuel.errors).toEqual([]);
    expect(highDuel.input.a.rows).toEqual([
      { uid: '283', qty: '10' },
      { uid: '559', qty: '10' },
    ]);
    expect(highDuel.input.a.rows.map((row) => row.uid)).not.toContain('331');
    expect(decodeProduction(new URL(`https://test.local${highView?.productionHref}`).search).config.rows).toEqual([
      { unit: 283, building: 101, count: '1' },
      { unit: 559, building: 82, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);

    const lowDuel = decodeMixedDuel(new URL(`https://test.local${lowView?.duelHref}`).searchParams);
    expect(lowDuel.errors).toEqual([]);
    expect(lowDuel.input.a.rows).toEqual([
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expect(decodeProduction(new URL(`https://test.local${lowView?.productionHref}`).search).config.rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
