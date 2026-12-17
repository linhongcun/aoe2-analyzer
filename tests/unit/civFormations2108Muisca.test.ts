import { createHash } from 'node:crypto';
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

const GUARD_SLINGER_ID = 'muisca-temple-guard-slinger';
const TARGET_ID = 'muisca-arbalester-temple-champi';
const SKIRMISHER_ID = 'muisca-arbalester-skirmisher';
const CHAMPI_ID = 'muisca-champi-barracks';
const TARGET_TITLE = '劲弩手配精锐神庙护卫或精锐蔷琵战士';
const TARGET_WEAKNESS = formationWeaknessLock[TARGET_ID];
const TARGET_DUEL_TECHS = ['47', '67', '68', '74', '76', '77', '199', '200', '201', '211', '212', '215', '437', '1365'];
const SKIRMISHER_DUEL_TECHS = ['47', '199', '200', '201', '211', '212', '437', '1365'];
const CASTLE_DUEL_TECHS = ['67', '68', '74', '76', '199', '200', '211', '212', '215', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_IMPERIAL_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .filter(([key]) => !['playbook', 'when', 'keepOrStop', 'next', 'civNote', 'priorTechs', 'reviewIssue', 'goldTier', 'choiceGoldTiers', 'goldTierGaps', 'batchRoleOverrides'].includes(key))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function expectCanonicalDigest(value: unknown, expected: string): void {
  expect(
    createHash('sha256')
      .update(JSON.stringify(canonical(value)))
      .digest('hex'),
  ).toBe(expected);
}

function requireMuisca() {
  const entry = civFormationContent.find((item) => item.civ === 'Muisca');
  const [guardSlinger, target, skirmisher, champi] = legacyFormationRoutes(entry?.routes ?? []);
  if (!entry || !guardSlinger || !target || !skirmisher || !champi || entry.routes.length !== 6) throw new Error('missing Muisca formation routes');
  return { entry, guardSlinger, target, skirmisher, champi };
}

async function requireViews() {
  const { entry } = requireMuisca();
  const [guardSlinger, target, skirmisher, champi] = await projectFormationRoutes('Muisca', legacyFormationRoutes(entry.routes), catalog);
  if (
    !guardSlinger?.duelHref ||
    !guardSlinger.productionHref ||
    !target?.duelHref ||
    !target.productionHref ||
    !skirmisher?.duelHref ||
    !skirmisher.productionHref ||
    !champi?.duelHref ||
    !champi.productionHref
  ) {
    throw new Error('missing Muisca formation projection links');
  }
  return { guardSlinger, target, skirmisher, champi };
}

function mixedInput(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const decoded = decodeMixedDuel(new URL(`https://test.local${view.duelHref}`).searchParams);
  expect(decoded.errors).toEqual([]);
  return decoded.input;
}

function productionRows(view: FormationRouteView) {
  if (!view.productionHref) throw new Error(`missing production href for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors).toEqual([]);
  return decoded.config.rows;
}

describe('Muisca arbalester front-line choice clarification', () => {
  it('locks the four-route order, exact fields and unchanged routes', () => {
    const { entry, guardSlinger, target, skirmisher, champi } = requireMuisca();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'muisca-temple-guard-slinger',
      'muisca-arbalester-temple-champi',
      'muisca-arbalester-skirmisher',
      'muisca-champi-barracks',
      'muisca-skirmisher-slinger-pikeman-zero-gold',
      'muisca-feudal-champi-infantry',
    ]);
    expect(guardSlinger).toEqual({
      id: GUARD_SLINGER_ID,
      title: '神庙护卫＋投石手',
      age: 3,
      units: { core: [2586, 185] },
      weakness: '两种单位共用食物，数量成型前怕高攻步兵与机动骑兵切割',

      playbook: 'castle-main-force',
      when: '神庙护卫挡骑，投石手打步兵。两线抢食时减后排。可沿用已有蔷琵升战士绕弓，已积弓则续弩，别同时铺开。',
    });
    expect(target).toEqual({
      id: TARGET_ID,
      title: TARGET_TITLE,
      age: 4,
      units: { core: [492], choices: [[2587], [2554]] },
      weakness: TARGET_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '有弓才接劲弩，敌重骑护弓让神庙护卫在前。能绕弓炮时才用蔷琵替护卫，敌重骑封侧就收回。别按满远防算劲弩。',
      goldTier: 'high',
});
    expect(skirmisher).toEqual({
      id: SKIRMISHER_ID,
      title: '劲弩手＋精锐掷矛手',
      age: 4,
      units: { core: [492, 6] },
      weakness: '缺射手锁甲且射程上限不足，零城堡靶场线正面怕枪弓与重骑',

      playbook: 'imperial-main-force',
      reviewIssue: 2108,
      goldTier: 'balanced',
});
    expect(champi).toEqual({
      id: CHAMPI_ID,
      title: '精锐蔷琵战士',
      age: 4,
      units: { core: [2554] },
      weakness: '纯蔷琵怕重骑、冠军海、火枪与重装骑射，遇硬前排须及时换路',

      playbook: 'imperial-main-force',
      reviewIssue: 2108,
      goldTier: 'balanced',
});
    expect([TARGET_TITLE, TARGET_WEAKNESS].map((text) => text.length)).toEqual([17, 55]);
    expect([target.candidate, target.techs, target.buildings]).toEqual([undefined, undefined, undefined]);
    for (const route of entry.routes) expect(route.candidate).toBeUndefined();
    expectCanonicalDigest([guardSlinger, skirmisher, champi], '0374564d0e05a760f12b14d6c7912623899d3611c188f2f9412363552842ae93');
  });

  it('projects the second route from arbalester plus elite temple guard by default', async () => {
    const { target } = await requireViews();
    expect(target.unavailable).toBe(false);
    expect(target.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(target.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([[492, '劲弩手', '/unit/492?civ=Muisca']]);
    expect(target.choiceGroups.map((group) => group.map((item) => [item.id, item.zh, item.href]))).toEqual([
      [[2587, '精锐神庙护卫', '/unit/2587?civ=Muisca']],
      [[2554, '精锐蔷琵战士', '/unit/2554?civ=Muisca']],
    ]);
    expect(target.supportEntities).toEqual([]);
    const input = mixedInput(target);
    expect(input.a).toMatchObject({
      civ: 'Muisca',
      age: '4',
      techs: TARGET_DUEL_TECHS,
      rows: [
        { uid: '492', qty: '10' },
        { uid: '2587', qty: '10' },
      ],
    });
    expect(input.a.rows.map((row) => row.uid)).not.toContain('2554');
    expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS, rows: FRANKS_IMPERIAL_ROWS });
    expect(target.productionHref).toBe('/production?civ=Muisca&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C2587%3A12%3A1');
    expect(productionRows(target)).toEqual([
      { unit: 492, building: 87, count: '1' },
      { unit: 2587, building: 12, count: '1' },
    ]);
  });

  it('keeps the other three route projections unchanged', async () => {
    const { guardSlinger, skirmisher, champi } = await requireViews();
    const castleInput = mixedInput(guardSlinger);
    expect(castleInput.a).toMatchObject({
      civ: 'Muisca',
      age: '3',
      techs: CASTLE_DUEL_TECHS,
      rows: [
        { uid: '2586', qty: '10' },
        { uid: '185', qty: '10' },
      ],
    });
    expect(castleInput.b.rows).toEqual([
      { uid: '38', qty: '10' },
      { uid: '24', qty: '10' },
    ]);
    expect(guardSlinger.productionHref).toBe('/production?civ=Muisca&age=3&walk=3&farm=1&techs=&rows=2586%3A12%3A1%2C185%3A87%3A1');

    const skirmisherInput = mixedInput(skirmisher);
    expect(skirmisherInput.a).toMatchObject({
      civ: 'Muisca',
      age: '4',
      techs: SKIRMISHER_DUEL_TECHS,
      rows: [
        { uid: '492', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    });
    expect(skirmisher.productionHref).toBe('/production?civ=Muisca&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C6%3A87%3A1');

    const params = new URL(`https://test.local${champi.duelHref}`).searchParams;
    expect([params.get('a'), params.get('b'), params.get('m')]).toEqual(['2554.Muisca.4.f', '569.Franks.4.f', 'r']);
    expect(champi.productionHref).toBe('/production?civ=Muisca&age=4&walk=3&farm=1&techs=&rows=2554%3A12%3A1');
    expect(productionRows(champi)).toEqual([{ unit: 2554, building: 12, count: '1' }]);
  });
});
