import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const PALADIN_ID = 'burgundians-paladin-handcannon-bbc';
const HALBERDIER_ID = 'burgundians-halberdier-handcannon-bbc';
const FLEMISH_ID = 'burgundians-flemish-militia-handcannon';
const PALADIN_WEAKNESS = '勃艮第缺血统、扳指、帕提亚、射手锁甲、软甲、攻城技师与重冲/重投/劲弩，手推炮射程12偏短';
const HALBERDIER_WEAKNESS = '长戟怕远射，金紧或抗重骑仍可留。遇斥候步兵混编或长戟护弓且金足可试弗拉芒民兵。火枪手推炮耗金，炮量按需调';
const FLEMISH_TITLE = '对步骑混编或长戟护弓 · 弗拉芒民兵＋火枪手';
const FLEMISH_WEAKNESS = '遇斥候步兵混编或长戟护弓且金足时用民兵护火枪，每名35食25金兵营直训无需革命。别靠民兵硬接纯弓';
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const PALADIN_A_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212'];
const INFANTRY_A_TECHS = ['67', '68', '74', '75', '76', '77', '211', '212', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_PALADIN: CivFormationRoute = {
  id: PALADIN_ID,
  title: '游侠＋火枪手＋手推炮',
  age: 4,
  units: { core: [569, 5, 36] },
  weakness: PALADIN_WEAKNESS,

  playbook: 'imperial-main-force',
  reviewIssue: 2107,
  goldTier: 'high',
};

function requireBurgundians() {
  const burgundians = civFormationContent.find((entry) => entry.civ === 'Burgundians');
  const [paladin, halberdier, flemish] = legacyFormationRoutes(burgundians?.routes ?? []);
  if (!burgundians || !paladin || !halberdier || !flemish) throw new Error('missing Burgundians formation routes');
  return { burgundians, paladin, halberdier, flemish };
}

async function requireViews() {
  const { burgundians } = requireBurgundians();
  const [paladin, halberdier, flemish] = await projectFormationRoutes('Burgundians', legacyFormationRoutes(burgundians.routes), catalog);
  if (!paladin?.duelHref || !paladin.productionHref || !halberdier?.duelHref || !halberdier.productionHref || !flemish?.duelHref || !flemish.productionHref) {
    throw new Error('missing Burgundians formation projection links');
  }
  return { paladin, halberdier, flemish };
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
  expect(decoded.config).toMatchObject({ civ: 'Burgundians', age: 4, walk: 3, farm: 1, techs: [47], rows });
  expect(decoded.config.techs).not.toContain(755);
}

describe('Burgundians flemish militia handcannon formation', () => {
  it('locks exact three-route order, zero candidates, unchanged first route, rewritten second weakness and appended third route field by field', () => {
    const { burgundians, paladin, halberdier, flemish } = requireBurgundians();
    expect(burgundians.routes.map((route) => route.id)).toEqual([
      'burgundians-paladin-handcannon-bbc',
      'burgundians-halberdier-handcannon-bbc',
      'burgundians-flemish-militia-handcannon',
      'burgundians-halberdier-trash-zero-gold',
      'burgundians-feudal-scouts',
      'burgundians-castle-knights',
    ]);
    expect(burgundians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(paladin).toEqual(BASELINE_PALADIN);
    expect(halberdier).toEqual({
      id: HALBERDIER_ID,
      title: '长戟兵＋火枪手＋手推炮',
      age: 4,
      units: { core: [359, 5, 36] },
      weakness: HALBERDIER_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '骑士尚少、敌骑能贴时先让兵营出长戟。火枪清枪，炮只按推进补。长戟护弓可试弗拉芒民兵替长戟，纯弓不照搬，毋须革命。',
      goldTier: 'balanced',
});
    expect(flemish).toEqual({
      id: FLEMISH_ID,
      title: FLEMISH_TITLE,
      age: 4,
      units: { core: [1699, 5] },
      weakness: FLEMISH_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2107,
      goldTier: 'high',
});
    expect([HALBERDIER_WEAKNESS.length, FLEMISH_TITLE.length, FLEMISH_WEAKNESS.length]).toEqual([52, 22, 48]);
    expect('choices' in flemish.units).toBe(false);
    expect('buildings' in flemish).toBe(false);
    expect('techs' in flemish).toBe(false);
    expect('candidate' in flemish).toBe(false);
  });

  it('locks appended-route unit detail links, formal presentation facts and mixed action hint', async () => {
    const { flemish } = await requireViews();
    expect([flemish.unavailable, flemish.ageLabel, flemish.candidate]).toEqual([false, '帝王时代', false]);
    expect(flemish.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 1699, zh: '弗拉芒民兵', href: '/unit/1699?civ=Burgundians' },
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Burgundians' },
    ]);
    expect(flemish.choiceGroups).toEqual([]);
    expect(flemish.supportEntities).toEqual([]);
    expect(flemish.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
  });

  it('decodes all three imperial mixed duels with exact rows and without defensive buildings', async () => {
    const { paladin, halberdier, flemish } = await requireViews();
    const expectations = [
      [paladin, PALADIN_A_TECHS, ['569', '5', '36']],
      [halberdier, INFANTRY_A_TECHS, ['359', '5', '36']],
      [flemish, INFANTRY_A_TECHS, ['1699', '5']],
    ] as const;
    for (const [view, techs, units] of expectations) {
      const decoded = decodeMixed(view);
      expect(decoded.input.a.civ).toBe('Burgundians');
      expect(decoded.input.a.age).toBe('4');
      expect(decoded.input.a.techs).toEqual(techs);
      expect(decoded.input.a.rows).toEqual(units.map((uid) => ({ uid, qty: '10' })));
      expect(decoded.input.a.buildings).toBeUndefined();
      expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
      expect(decoded.input.b.rows).toEqual([
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ]);
      expect(decoded.input.b.buildings).toBeUndefined();
    }
  });

  it('decodes all three continuous-production links as imperial chemistry rows without flemish revolution', async () => {
    const { paladin, halberdier, flemish } = await requireViews();
    expectProduction(paladin, '/production?civ=Burgundians&age=4&walk=3&farm=1&techs=47&rows=569%3A101%3A1%2C5%3A87%3A1%2C36%3A49%3A1', [
      { unit: 569, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expectProduction(halberdier, '/production?civ=Burgundians&age=4&walk=3&farm=1&techs=47&rows=359%3A12%3A1%2C5%3A87%3A1%2C36%3A49%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 5, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expectProduction(flemish, '/production?civ=Burgundians&age=4&walk=3&farm=1&techs=47&rows=1699%3A12%3A1%2C5%3A87%3A1', [
      { unit: 1699, building: 12, count: '1' },
      { unit: 5, building: 87, count: '1' },
    ]);
  });
});
