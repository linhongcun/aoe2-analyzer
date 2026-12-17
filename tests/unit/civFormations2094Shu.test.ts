import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, projectFormationWithEnemy, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationEntityDomId } from '../../src/features/formations/logic/useFormationsReturn';
import { legacyFormationRoutes } from './legacyFormations';

const ROUTE_ID = 'shu-crossbow-arbalester';
const ANTI_CAVALRY_ROUTE_ID = 'shu-arbalester-anti-cavalry';
const TITLE = '已有步弓转劲弩（可配警戒箭塔＋轻型骑兵）';
const CANDIDATE_TITLE = '已有步弓升劲弩，长戟兵或精锐白毦兵护弓';
const WEAKNESS = '无步弓不强转。轻骑追击，警戒箭塔守点。缺铸铁、鼓风炉和血统。弩箭匣占城堡研究，不享弓科折扣，在此强化劲弩、不强化塔。';
const CANDIDATE_WEAKNESS = '重骑压线，先用兵营长戟护弓。城堡有空且金够再换白毦。盘蛇阵须在城堡研究，长戟与白毦靠近同类或彼此才加生命。';
const FIRST_DUEL_TECHS = ['39', '47', '67', '80', '81', '82', '199', '200', '201', '211', '212', '219', '437'];
const CANDIDATE_DUEL_TECHS = ['47', '67', '74', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireShu() {
  const shu = civFormationContent.find((entry) => entry.civ === 'Shu');
  const legacy = legacyFormationRoutes(shu?.routes ?? []);
  const arbalester = legacy.find((route) => route.id === ROUTE_ID);
  const antiCavalry = legacy.find((route) => route.id === ANTI_CAVALRY_ROUTE_ID);
  if (!shu || !arbalester || !antiCavalry) throw new Error('missing Shu formation routes');
  return { shu, arbalester, antiCavalry };
}

async function requireShuViews() {
  const { shu } = requireShu();
  const views = await projectFormationRoutes('Shu', legacyFormationRoutes(shu.routes), catalog);
  const arbalesterView = views.find((view) => view.route.id === ROUTE_ID);
  const antiCavalryView = views.find((view) => view.route.id === ANTI_CAVALRY_ROUTE_ID);
  if (!arbalesterView?.duelHref || !arbalesterView.productionHref || !antiCavalryView?.duelHref || !antiCavalryView.productionHref) {
    throw new Error('missing Shu formation projection links');
  }
  return { arbalesterView, antiCavalryView };
}

function expectShuDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Shu');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.techs).not.toContain('1070');
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_DUEL_TECHS, rows: FRANKS_ROWS });
}

function expectShuProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Shu', age: 4, walk: 3, farm: 1, techs: [], rows });
}

describe('Shu arbalester formation anti-cavalry promotion', () => {
  it('locks route order, exact copy, candidate state, units, support entities and independent entity ids', async () => {
    const { shu, arbalester, antiCavalry } = requireShu();
    expect(shu.routes).toHaveLength(5);
    expect(shu.routes.map((route) => route.id)).toEqual([
      'shu-arbalester-anti-cavalry',
      'shu-crossbow-arbalester',
      'shu-halberdier-skirmisher-zero-gold',
      'shu-feudal-archers',
      'shu-castle-crossbowmen',
    ]);
    expect(arbalester).toEqual({
      id: ROUTE_ID,
      title: TITLE,
      age: 4,
      units: { core: [492, 546] },
      buildings: [234],
      techs: [1069],
      weakness: WEAKNESS,

      playbook: 'imperial-main-force',
      when: '有弓量才续劲弩，轻骑侧切。重骑直冲时可参考长戟或白毦变体。弩箭匣强化弓线，盘蛇阵要符合编队条件，塔不算默认火力。',
      priorTechs: [100],
      goldTier: 'balanced',
      reviewIssue: 2344,
    });
    expect(antiCavalry).toEqual({
      id: ANTI_CAVALRY_ROUTE_ID,
      title: CANDIDATE_TITLE,
      age: 4,
      units: { core: [492], choices: [[359], [1961]] },
      techs: [1070],
      weakness: CANDIDATE_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2344,
      when: '长戟护弓作均衡主推，金足且重骑压线换精锐白毦；盘蛇阵须先研并保持同类聚拢。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
    });
    expect('candidate' in antiCavalry).toBe(false);
    expect(shu.routes.find((route) => route.id === 'shu-halberdier-skirmisher-zero-gold')).toEqual({
      id: 'shu-halberdier-skirmisher-zero-gold',
      title: '盘蛇长戟兵＋精锐掷矛手',
      age: 4,
      units: { core: [359, 6] },
      techs: [1070],
      weakness: '纯步兵缺机动切攻城且无弩炮线；免金仅指训练 0 金，升级与特科费另计',
      playbook: 'imperial-main-force',
      when: '断金后用盘蛇长戟挡骑、精锐掷矛反弓，保持同类聚拢吃生命加成；有金回劲弩主线。',
      reviewIssue: 2344,
      goldTier: 'low',
    });
    expect([WEAKNESS, CANDIDATE_WEAKNESS].map((text) => text.length)).toEqual([58, 53]);

    const { arbalesterView, antiCavalryView } = await requireShuViews();
    expect([arbalesterView.unavailable, antiCavalryView.unavailable]).toEqual([false, false]);
    expect([arbalesterView.ageLabel, antiCavalryView.ageLabel]).toEqual(['帝王时代', '帝王时代']);
    expect([arbalesterView.candidate, antiCavalryView.candidate]).toEqual([false, false]);
    expect(arbalesterView.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    expect(antiCavalryView.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(arbalesterView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Shu' },
      { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Shu' },
    ]);
    expect(arbalesterView.choiceGroups).toEqual([]);
    expect(arbalesterView.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 234, kind: 'building', zh: '警戒箭塔', href: '/building/234?civ=Shu' },
      { id: 1069, kind: 'tech', zh: '弩箭匣', href: '/tech/1069?civ=Shu' },
    ]);
    expect(antiCavalryView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 492, zh: '劲弩手', href: '/unit/492?civ=Shu' }]);
    expect(antiCavalryView.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Shu' }],
      [{ id: 1961, zh: '精锐白毦兵', href: '/unit/1961?civ=Shu' }],
    ]);
    expect(antiCavalryView.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1070, kind: 'tech', zh: '盘蛇阵', href: '/tech/1070?civ=Shu' },
    ]);

    const firstEntities = [...arbalesterView.coreUnits, ...arbalesterView.supportEntities];
    const secondEntities = [...antiCavalryView.coreUnits, ...antiCavalryView.choiceGroups.flat(), ...antiCavalryView.supportEntities];
    const firstIds = firstEntities.map((entity) => formationEntityDomId(ROUTE_ID, entity));
    const secondIds = secondEntities.map((entity) => formationEntityDomId(ANTI_CAVALRY_ROUTE_ID, entity));
    expect(firstIds).toEqual([
      `formation-${ROUTE_ID}-unit-492`,
      `formation-${ROUTE_ID}-unit-546`,
      `formation-${ROUTE_ID}-building-234`,
      `formation-${ROUTE_ID}-tech-1069`,
    ]);
    expect(secondIds).toEqual([
      `formation-${ANTI_CAVALRY_ROUTE_ID}-unit-492`,
      `formation-${ANTI_CAVALRY_ROUTE_ID}-unit-359`,
      `formation-${ANTI_CAVALRY_ROUTE_ID}-unit-1961`,
      `formation-${ANTI_CAVALRY_ROUTE_ID}-tech-1070`,
    ]);
    expect(new Set([...firstIds, ...secondIds]).size).toBe(firstIds.length + secondIds.length);
    expect(`formation-${ROUTE_ID}-unit-492`).not.toBe(`formation-${ANTI_CAVALRY_ROUTE_ID}-unit-492`);
  });

  it('keeps the existing arbalester and light-cavalry projection identical to the established baseline', async () => {
    const { arbalesterView } = await requireShuViews();
    expectShuDuel(arbalesterView, FIRST_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    const params = new URL(`https://test.local${arbalesterView.duelHref!}`).searchParams;
    const decoded = decodeMixedDuel(params);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('234');
    expect(decoded.input.a.techs).not.toContain('1069');
    expectShuProduction(arbalesterView, '/production?civ=Shu&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C546%3A101%3A1', [
      { unit: 492, building: 87, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
  });

  it('projects the promoted default as arbalester plus halberdier without white-feather or coiled-serpent extras', async () => {
    const { antiCavalryView } = await requireShuViews();
    expectShuDuel(antiCavalryView, CANDIDATE_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    const params = new URL(`https://test.local${antiCavalryView.duelHref!}`).searchParams;
    const decoded = decodeMixedDuel(params);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('1961');
    expect(decoded.input.a.techs).not.toContain('1070');
    expectShuProduction(antiCavalryView, '/production?civ=Shu&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C359%3A12%3A1', [
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    const production = decodeProduction(new URL(`https://test.local${antiCavalryView.productionHref!}`).search);
    expect(production.config.rows.map((row) => row.unit)).not.toContain(1961);
    expect(production.config.techs).not.toContain(1070);
  });

  it('projects the promoted white-feather high pick and the new zero-gold low tier exactly', async () => {
    const { shu, antiCavalry } = requireShu();
    const low = shu.routes.find((route) => route.id === 'shu-halberdier-skirmisher-zero-gold')!;
    const highPick = await projectFormationWithEnemy('Shu', antiCavalry, catalog, { pick: '1961' });
    expectShuDuel(highPick!.view, CANDIDATE_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '1961', qty: '10' },
    ]);
    expectShuProduction(highPick!.view, '/production?civ=Shu&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C1961%3A82%3A1', [
      { unit: 492, building: 87, count: '1' },
      { unit: 1961, building: 82, count: '1' },
    ]);

    const [lowView] = await projectFormationRoutes('Shu', [low], catalog);
    expectShuDuel(lowView!, CANDIDATE_DUEL_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expect(lowView!.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1070, kind: 'tech', zh: '盘蛇阵', href: '/tech/1070?civ=Shu' },
    ]);
    expectShuProduction(lowView!, '/production?civ=Shu&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
