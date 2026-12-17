import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const CONQUISTADOR_ID = 'conquistador-hussar';
const PALADIN_ID = 'paladin-skirmisher';
const HANDCANNON_ID = 'handcannon-halberdier';
const HMC_ID = 'spanish-hmc-hussar';
const HIGH_ID = 'spanish-paladin-handcannon';
const LOW_ID = 'spanish-halberdier-skirmisher-zero-gold';
const CONQUISTADOR_WEAKNESS = '城堡能持续补兵、战场能拉扯时再延续征服者。翼骑也耗食物，食金或城堡产能吃紧时容易断兵。';
const PALADIN_WEAKNESS = '已有骑士线且敌弓多，可用游侠配掷矛。两线争食，游侠补员费金，别正面久战密集长戟或骆驼。';
const HANDCANNON_WEAKNESS = '遇纯重骑压线，升长戟护住火枪，火枪需先研化学。推进慢，提防弓手、骑射和范围攻城器。';
const HMC_WEAKNESS = '已有骑马弩研究再考虑延续，从零同时升两线花费高、成型慢。怕高远甲重骑贴身和骑射混编压制。';
const HIGH_WEAKNESS = formationWeaknessLock[HIGH_ID];
const LOW_WEAKNESS = formationWeaknessLock[LOW_ID];
const CONQUISTADOR_A_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '435'];
const ARCHER_CAVALRY_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const HANDCANNON_A_TECHS = ['67', '68', '74', '75', '76', '77', '211', '212', '215', '219', '602'];
const LOW_A_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireSpanish() {
  const spanish = civFormationContent.find((entry) => entry.civ === 'Spanish');
  const [conquistador, paladin, handcannon, hmc, high, low] = spanish?.routes ?? [];
  if (!spanish || !conquistador || !paladin || !handcannon || !hmc || !high || !low || spanish.routes.length !== 8) throw new Error('missing Spanish formation routes');
  return { spanish, conquistador, paladin, handcannon, hmc, high, low };
}

async function requireViews() {
  const { spanish } = requireSpanish();
  const [conquistador, paladin, handcannon, hmc, high, low] = await projectFormationRoutes('Spanish', spanish.routes, catalog);
  if (!conquistador?.duelHref || !conquistador.productionHref || !paladin?.duelHref || !paladin.productionHref || !handcannon?.duelHref || !handcannon.productionHref || !hmc?.duelHref || !hmc.productionHref || !high?.duelHref || !high.productionHref || !low?.duelHref || !low.productionHref) {
    throw new Error('missing Spanish formation projection links');
  }
  return { conquistador, paladin, handcannon, hmc, high, low };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Spanish');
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

function expectProduction(view: FormationRouteView, href: string, techs: number[], rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(`?${paramsOf(href).toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Spanish', age: 4, walk: 3, farm: 1, techs });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Spanish imperial gold-tier formations', () => {
  it('locks eight-route order and every imperial route field by field', () => {
    const { spanish, conquistador, paladin, handcannon, hmc, high, low } = requireSpanish();
    expect(spanish.routes.map((route) => route.id)).toEqual([
      CONQUISTADOR_ID,
      PALADIN_ID,
      HANDCANNON_ID,
      HMC_ID,
      HIGH_ID,
      LOW_ID,
      'spanish-feudal-scouts',
      'spanish-castle-knights',
    ]);
    expect(spanish.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(conquistador).toEqual({
      id: CONQUISTADOR_ID,
      title: '精锐西班牙征服者＋翼骑兵',
      age: 4,
      units: { core: [773, 441] },
      weakness: CONQUISTADOR_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2126,
      goldTier: 'balanced',
    });
    expect(paladin).toEqual({
      id: PALADIN_ID,
      title: '游侠＋精锐掷矛手',
      age: 4,
      units: { core: [569, 6] },
      weakness: PALADIN_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '骑士量够才点游侠，精矛防弓。若已有征服者、能拉扯就优先留原队，改用翼骑。敌枪阵密且有化学时另走火枪长戟。',
      goldTier: 'balanced',
    });
    expect(handcannon).toEqual({
      id: HANDCANNON_ID,
      title: '火枪手＋长戟兵',
      age: 4,
      units: { core: [5, 359] },
      weakness: HANDCANNON_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2126,
      goldTier: 'balanced',
    });
    expect(hmc).toEqual({
      id: HMC_ID,
      title: '重装骑马弩兵＋翼骑兵',
      age: 4,
      units: { core: [2701, 441] },
      weakness: HMC_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2126,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: '游侠＋火枪手',
      age: 4,
      units: { core: [569, 5] },
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '黄金充足且需零木耗推进时启用，铁匠铺免金降研费；多堡满人口或高微操拉扯可换精锐征服者。',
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
      when: '金矿枯竭或须零金撑线时启用，长戟挡骑、精锐掷矛反弓；纯重骑且无强弓可切长戟前置＋翼骑。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
    expect([CONQUISTADOR_WEAKNESS, PALADIN_WEAKNESS, HANDCANNON_WEAKNESS, HMC_WEAKNESS, HIGH_WEAKNESS, LOW_WEAKNESS].map((text) => text.length)).toEqual([43, 43, 41, 44, 28, 27]);
    expect([high.techs, high.buildings, high.choiceGoldTiers]).toEqual([undefined, undefined, undefined]);
  });

  it('locks all formal presentation facts, entity order and empty support/choice groups', async () => {
    const views = await requireViews();
    const ordered = [views.conquistador, views.paladin, views.handcannon, views.hmc, views.high, views.low];
    expect(ordered.map((view) => [view.unavailable, view.ageLabel, view.candidate])).toEqual([
      [false, '帝王时代', false],
      [false, '帝王时代', false],
      [false, '帝王时代', false],
      [false, '帝王时代', false],
      [false, '帝王时代', false],
      [false, '帝王时代', false],
    ]);
    expect(ordered.map((view) => view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [
        { id: 773, zh: '精锐西班牙征服者', href: '/unit/773?civ=Spanish' },
        { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Spanish' },
      ],
      [
        { id: 569, zh: '游侠', href: '/unit/569?civ=Spanish' },
        { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Spanish' },
      ],
      [
        { id: 5, zh: '火枪手', href: '/unit/5?civ=Spanish' },
        { id: 359, zh: '长戟兵', href: '/unit/359?civ=Spanish' },
      ],
      [
        { id: 2701, zh: '重装骑马弩兵', href: '/unit/2701?civ=Spanish' },
        { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Spanish' },
      ],
      [
        { id: 569, zh: '游侠', href: '/unit/569?civ=Spanish' },
        { id: 5, zh: '火枪手', href: '/unit/5?civ=Spanish' },
      ],
      [
        { id: 359, zh: '长戟兵', href: '/unit/359?civ=Spanish' },
        { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Spanish' },
      ],
    ]);
    for (const view of ordered) {
      expect(view.choiceGroups).toEqual([]);
      expect(view.supportEntities).toEqual([]);
      expect(view.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    }
  });

  it('decodes conquistador and paladin projections with empty production techs', async () => {
    const { conquistador, paladin } = await requireViews();
    expectMixedDuel(conquistador, CONQUISTADOR_A_TECHS, [
      { uid: '773', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expectProduction(conquistador, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=&rows=773%3A82%3A1%2C441%3A101%3A1', [], [
      { unit: 773, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
    expectMixedDuel(paladin, ARCHER_CAVALRY_A_TECHS, [
      { uid: '569', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(paladin, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=&rows=569%3A101%3A1%2C6%3A87%3A1', [], [
      { unit: 569, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });

  it('decodes handcannon chemistry production and mounted-crossbowman defaults exactly', async () => {
    const { handcannon, hmc } = await requireViews();
    expectMixedDuel(handcannon, HANDCANNON_A_TECHS, [
      { uid: '5', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    expectProduction(handcannon, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=47&rows=5%3A87%3A1%2C359%3A12%3A1', [47], [
      { unit: 5, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    expectMixedDuel(hmc, ARCHER_CAVALRY_A_TECHS, [
      { uid: '2701', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expectProduction(hmc, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=&rows=2701%3A87%3A1%2C441%3A101%3A1', [], [
      { unit: 2701, building: 87, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
  });

  it('decodes the new high-tier paladin/handcannon route with chemistry production and no support entities', async () => {
    const { high } = await requireViews();
    expectMixedDuel(high, CONQUISTADOR_A_TECHS, [
      { uid: '569', qty: '10' },
      { uid: '5', qty: '10' },
    ]);
    expectProduction(high, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=47&rows=569%3A101%3A1%2C5%3A87%3A1', [47], [
      { unit: 569, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ]);
  });

  it('decodes the new zero-gold halberdier/skirmisher route with empty production techs', async () => {
    const { low } = await requireViews();
    expectMixedDuel(low, LOW_A_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectProduction(low, '/production?civ=Spanish&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1', [], [
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
