import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const PALADIN_ID = 'franks-paladin-skirmisher';
const MOUNTED_CROSSBOW_ID = 'franks-heavy-mounted-crossbow-light-cav';
const AXEMAN_ID = 'franks-throwing-axeman-light-cav';
const PALADIN_TITLE = '游侠配精锐掷矛手或精锐掷斧兵';
const PALADIN_WEAKNESS = '对方远程多用掷矛。遇冠军护弓，已升骑士线、金足且城堡能补兵，可用游侠护掷斧。双线耗金，忌硬冲长戟。';
const MOUNTED_CROSSBOW_WEAKNESS = '骑马弩持续占用木材与黄金，轻骑占用食物';
const AXEMAN_WEAKNESS = '掷斧与轻骑共同消耗食物，掷斧另需黄金';
const PALADIN_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212'];
const JAPANESE_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '81', '82', '215', '435', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_ROUTES: CivFormationRoute[] = [
  {
    id: MOUNTED_CROSSBOW_ID,
    title: '重装骑马弩＋轻骑',
    age: 4,
    units: { core: [2701, 546] },
    techs: [1496],
    weakness: MOUNTED_CROSSBOW_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2344,
    goldTier: 'balanced',
  },
  {
    id: AXEMAN_ID,
    title: '精锐掷斧＋轻骑',
    age: 4,
    units: { core: [531, 546] },
    weakness: AXEMAN_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2096,
    goldTier: 'balanced',
  },
];

function requireFranks() {
  const franks = civFormationContent.find((entry) => entry.civ === 'Franks');
  const [paladin, mountedCrossbow, axeman] = legacyFormationRoutes(franks?.routes ?? []);
  if (!franks || !paladin || !mountedCrossbow || !axeman) throw new Error('missing Franks formation routes');
  return { franks, paladin, mountedCrossbow, axeman };
}

async function requireViews() {
  const { franks } = requireFranks();
  const [paladin, mountedCrossbow, axeman] = await projectFormationRoutes('Franks', legacyFormationRoutes(franks.routes), catalog);
  if (
    !paladin?.duelHref ||
    !paladin.productionHref ||
    !mountedCrossbow?.duelHref ||
    !mountedCrossbow.productionHref ||
    !axeman?.duelHref ||
    !axeman.productionHref
  ) {
    throw new Error('missing Franks formation projection links');
  }
  return { paladin, mountedCrossbow, axeman };
}

function decodeMixed(view: FormationRouteView) {
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  return decoded;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]) {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Franks', age: 4, walk: 3, farm: 1, techs: [], rows });
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Franks paladin skirmisher or throwing axeman formation', () => {
  it('locks exact three-route order, zero candidates, unchanged latter routes and the first route field by field', () => {
    const { franks, paladin, mountedCrossbow, axeman } = requireFranks();
    expect(franks.routes.map((route) => route.id)).toEqual([
      'franks-paladin-skirmisher',
      'franks-heavy-mounted-crossbow-light-cav',
      'franks-throwing-axeman-light-cav',
      'franks-halberdier-light-cavalry-zero-gold',
      'franks-feudal-scouts',
      'franks-castle-knights',
    ]);
    expect(franks.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(paladin).toEqual({
      id: PALADIN_ID,
      title: PALADIN_TITLE,
      age: 4,
      units: { core: [569], choices: [[6], [531]] },
      weakness: PALADIN_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '有足够骑士与储金才点游侠，精矛压敌弓。枪阵厚且能承受双金和城堡队列再用掷斧替精矛，别两组叠加。',
      goldTier: 'balanced',
      choiceGoldTiers: ['balanced', 'high'],
    });
    expect(mountedCrossbow).toEqual(BASELINE_ROUTES[0]);
    expect(axeman).toEqual(BASELINE_ROUTES[1]);
    expect(franks.routes.find((route) => route.id === 'franks-halberdier-light-cavalry-zero-gold')).toEqual({
      id: 'franks-halberdier-light-cavalry-zero-gold',
      title: '长戟兵＋轻型骑兵',
      age: 4,
      units: { core: [359, 546] },
      weakness: '纯近战零远程，怕强弓与强步兵；免金仅指训练 0 金，升级费另计',
      playbook: 'imperial-main-force',
      when: '断金后长戟在前承伤、轻骑绕切攻城器；仍有圣物或市场金时优先保 25 金掷斧＋轻骑。',
      reviewIssue: 2344,
      goldTier: 'low',
    });
    expect([PALADIN_TITLE.length, PALADIN_WEAKNESS.length]).toEqual([14, 49]);
    expect('buildings' in paladin).toBe(false);
    expect('techs' in paladin).toBe(false);
    expect('candidate' in paladin).toBe(false);
  });

  it('locks first-card entity links, choice order, first-choice default projection and zero support entities', async () => {
    const { paladin } = await requireViews();
    expect([paladin.unavailable, paladin.ageLabel, paladin.candidate]).toEqual([false, '帝王时代', false]);
    expect(paladin.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 569, zh: '游侠', href: '/unit/569?civ=Franks' }]);
    expect(paladin.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Franks' }],
      [{ id: 531, zh: '精锐掷斧兵', href: '/unit/531?civ=Franks' }],
    ]);
    expect(paladin.supportEntities).toEqual([]);
    expect(paladin.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the first-card default mixed duel as ten paladins plus ten elite skirmishers against Japanese cavalry and halberdiers', async () => {
    const { paladin } = await requireViews();
    const decoded = decodeMixed(paladin);
    expect(decoded.input.a.civ).toBe('Franks');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(PALADIN_A_TECHS);
    expect(decoded.input.a.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('531');
    expect(decoded.input.a.buildings).toBeUndefined();
    expect(decoded.input.b).toMatchObject({ civ: 'Japanese', age: '4', techs: JAPANESE_IMPERIAL_TECHS });
    expect(decoded.input.b.rows).toEqual([
      { uid: '283', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('decodes all three continuous-production links with empty techs and exact buildings', async () => {
    const { paladin, mountedCrossbow, axeman } = await requireViews();
    expectProduction(paladin, '/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=569%3A101%3A1%2C6%3A87%3A1', [
      { unit: 569, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
    expectProduction(mountedCrossbow, '/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=2701%3A87%3A1%2C546%3A101%3A1', [
      { unit: 2701, building: 87, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
    expectProduction(axeman, '/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=531%3A82%3A1%2C546%3A101%3A1', [
      { unit: 531, building: 82, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
  });

  it('keeps the unchanged latter route mixed projections aligned with their exact structures', async () => {
    const { mountedCrossbow, axeman } = await requireViews();
    expect(decodeMixed(mountedCrossbow).input.a.rows).toEqual([
      { uid: '2701', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expect(decodeMixed(axeman).input.a.rows).toEqual([
      { uid: '531', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
  });

  it('exposes the mounted-crossbow unique tech and projects the new zero-gold low tier in strict row order', async () => {
    const { franks } = requireFranks();
    const low = franks.routes.find((route) => route.id === 'franks-halberdier-light-cavalry-zero-gold')!;
    const [mountedCrossbowView, lowView] = await projectFormationRoutes('Franks', [BASELINE_ROUTES[0]!, low], catalog);
    expect(mountedCrossbowView?.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1496, kind: 'tech', zh: '王家敕令骑兵', href: '/tech/1496?civ=Franks' },
    ]);

    const decoded = decodeMixed(lowView!);
    expect(decoded.input.a.rows).toEqual([
      { uid: '359', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expectProduction(lowView!, '/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C546%3A101%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
  });
});
