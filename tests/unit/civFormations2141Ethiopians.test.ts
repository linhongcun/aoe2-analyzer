import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const ARBALESTER_ID = 'ethiopians-arbalester-halberdier-bbc';
const SIEGE_ID = 'ethiopians-siege-onager-skirmisher';
const HIGH_ID = 'ethiopians-heavy-camel-siege-onager-skirmisher';
const LOW_ID = 'ethiopians-halberdier-skirmisher-zero-gold';
const WEAKNESS = '仅长枪升级免费，长戟须付费升级，正面护弓炮。重骑常绕侧可从马厩补重装骆驼追防，城堡研究龙脉后才少受骑乘单位3点伤害';
const SIEGE_WEAKNESS = '扭绞机重投链成本高且未成型怕骑兵拉扯；大半径溅射同步放大友伤，严禁混战贴脸盲砸';
const HIGH_WEAKNESS = formationWeaknessLock[HIGH_ID];
const LOW_WEAKNESS = formationWeaknessLock[LOW_ID];
const ETHIOPIANS_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '377', '437', '602'];
const HIGH_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '219', '377', '437', '574'];
const LOW_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireEthiopians() {
  const ethiopians = civFormationContent.find((entry) => entry.civ === 'Ethiopians');
  const [arbalester, siege, high, low] = ethiopians?.routes ?? [];
  if (!ethiopians || !arbalester || !siege || !high || !low || ethiopians.routes.length !== 6) throw new Error('missing Ethiopians formation routes');
  return { ethiopians, arbalester, siege, high, low };
}

async function requireViews() {
  const { ethiopians } = requireEthiopians();
  const [arbalester, siege, high, low] = await projectFormationRoutes('Ethiopians', ethiopians.routes, catalog);
  if (!arbalester?.duelHref || !arbalester.productionHref || !siege?.duelHref || !siege.productionHref || !high?.duelHref || !high.productionHref || !low?.duelHref || !low.productionHref) {
    throw new Error('missing Ethiopians formation projection links');
  }
  return { arbalester, siege, high, low };
}

function expectMixed(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(new URL(`https://test.local${view.duelHref}`).searchParams);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a).toMatchObject({ civ: 'Ethiopians', age: '4', techs, rows });
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: FRANKS_TECHS,
    rows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  });
}

function expectProduction(view: FormationRouteView, href: string, techs: number[], rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Ethiopians', age: 4, walk: 3, farm: 1, techs, rows });
}

describe('Ethiopians imperial gold-tier formations', () => {
  it('locks six-route order, exact route fields and unique-tech backfills', () => {
    const { ethiopians, arbalester, siege, high, low } = requireEthiopians();
    expect(ethiopians.routes.map((route) => route.id)).toEqual([
      ARBALESTER_ID,
      SIEGE_ID,
      HIGH_ID,
      LOW_ID,
      'ethiopians-feudal-archers',
      'ethiopians-castle-crossbow-pikemen',
    ]);
    expect(arbalester).toEqual({
      id: ARBALESTER_ID,
      title: '高射速劲弩手＋长戟兵＋扭绞机手推炮',
      age: 4,
      units: { core: [492, 359, 36] },
      techs: [575],
      weakness: WEAKNESS,
      playbook: 'imperial-main-force',
      when: '弩群有量先升劲弩，长枪升长戟须付费，化学后按需配炮。骑常绕后再用重装骆驼，龙脉未研不计减伤。',
      priorTechs: [100],
      goldTier: 'balanced',
    });
    expect(siege).toEqual({
      id: SIEGE_ID,
      title: '窄口与反高远甲切大溅射重投，按需极速弯刀反制敌炮',
      age: 4,
      units: { core: [359, 588, 6] },
      techs: [575],
      weakness: SIEGE_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2141,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: '龙脉重装骆驼＋扭绞机重投＋精锐掷矛手',
      age: 4,
      units: { core: [330, 588, 6] },
      techs: [574, 575],
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '窄口或高远甲阵地决战启用，严格重装骆驼前排、重投居中、精锐掷矛殿后；混战贴脸须手控避友伤。',
      reviewIssue: 2348,
      goldTier: 'high',
    });
    expect(low).toEqual({
      id: LOW_ID,
      title: '长戟兵＋精锐掷矛手',
      age: 4,
      units: { core: [359, 6] },
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '金矿枯竭或须零金撑线时启用，长戟挡骑、满科精锐掷矛反弓；有金后回均衡主路。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
    expect([WEAKNESS, SIEGE_WEAKNESS, HIGH_WEAKNESS, LOW_WEAKNESS].map((text) => text.length)).toEqual([57, 39, 31, 37]);
    expect([high.batchRoleOverrides, high.choiceGoldTiers, low.techs]).toEqual([undefined, undefined, undefined]);
    expect(ethiopians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
  });

  it('keeps the original arbalester/halberdier/bbc projection unchanged while exposing torsion support', async () => {
    const { arbalester } = await requireViews();
    expect([arbalester.unavailable, arbalester.candidate]).toEqual([false, false]);
    expect(arbalester.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Ethiopians' },
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Ethiopians' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Ethiopians' },
    ]);
    expect(arbalester.supportEntities.map(({ kind, id, zh }) => ({ kind, id, zh }))).toEqual([{ kind: 'tech', id: 575, zh: '扭绞机' }]);
    expectMixed(arbalester, ETHIOPIANS_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '359', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expectProduction(arbalester, '/production?civ=Ethiopians&age=4&walk=3&farm=1&techs=47&rows=492%3A87%3A1%2C359%3A12%3A1%2C36%3A49%3A1', [47], [
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
  });

  it('keeps the original siege-onager/skirmisher row order and exposes torsion support', async () => {
    const { siege } = await requireViews();
    expect([siege.unavailable, siege.candidate]).toEqual([false, false]);
    expect(siege.coreUnits.map(({ id }) => id)).toEqual([359, 588, 6]);
    expect(siege.supportEntities.map(({ id }) => id)).toEqual([575]);
    expectMixed(siege, ETHIOPIANS_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '588', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(siege, '/production?civ=Ethiopians&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C588%3A49%3A1%2C6%3A87%3A1', [], [
      { unit: 359, building: 12, count: '1' },
      { unit: 588, building: 49, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });

  it('projects the high-tier camel/onager/skirmisher route in strict melee-siege-ranged order', async () => {
    const { high } = await requireViews();
    expect([high.unavailable, high.candidate]).toEqual([false, false]);
    expect(high.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 330, zh: '重装骆驼兵', href: '/unit/330?civ=Ethiopians' },
      { id: 588, zh: '重型投石车', href: '/unit/588?civ=Ethiopians' },
      { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Ethiopians' },
    ]);
    expect(high.supportEntities.map(({ kind, id, zh }) => ({ kind, id, zh }))).toEqual([
      { kind: 'tech', id: 574, zh: '龙脉' },
      { kind: 'tech', id: 575, zh: '扭绞机' },
    ]);
    expectMixed(high, HIGH_TECHS, [
      { uid: '330', qty: '10' },
      { uid: '588', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(high, '/production?civ=Ethiopians&age=4&walk=3&farm=1&techs=&rows=330%3A101%3A1%2C588%3A49%3A1%2C6%3A87%3A1', [], [
      { unit: 330, building: 101, count: '1' },
      { unit: 588, building: 49, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });

  it('projects the zero-gold halberdier/skirmisher route without support entities', async () => {
    const { low } = await requireViews();
    expect([low.unavailable, low.candidate]).toEqual([false, false]);
    expect(low.supportEntities).toEqual([]);
    expectMixed(low, LOW_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(low, '/production?civ=Ethiopians&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1', [], [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
