import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const HUSSAR_ID = 'gurjaras-hussar-elephant-archer';
const CHAKRAM_ID = 'gurjaras-camel-chakram';
const CANDIDATE_ID = 'gurjaras-camel-elephant-archer';
const CANDIDATE_TITLE = '重装骆驼兵替翼骑护卫精锐骑象射手';
const CANDIDATE_WEAKNESS = formationWeaknessLock[CANDIDATE_ID];
const ELEPHANT_DUEL_TECHS = ['39', '47', '67', '68', '80', '81', '82', '199', '200', '201', '211', '212', '435', '437', '836'];
const CHAKRAM_DUEL_TECHS = ['39', '67', '68', '74', '76', '77', '80', '81', '82', '435', '602', '836'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };
const simCtx = makeSimContext(CORE.techs, catalog.trees);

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

function requireGurjaras() {
  const entry = civFormationContent.find((item) => item.civ === 'Gurjaras');
  const [hussar, chakram, candidate] = legacyFormationRoutes(entry?.routes ?? []);
  if (!entry || !hussar || !chakram || !candidate || entry.routes.length !== 5) throw new Error('missing Gurjaras formation routes');
  return { entry, hussar, chakram, candidate };
}

async function requireViews() {
  const { entry } = requireGurjaras();
  const [hussar, chakram, candidate] = await projectFormationRoutes('Gurjaras', legacyFormationRoutes(entry.routes), catalog);
  if (!hussar?.duelHref || !hussar.productionHref || !chakram?.duelHref || !chakram.productionHref || !candidate?.duelHref || !candidate.productionHref) {
    throw new Error('missing Gurjaras formation projection links');
  }
  return { hussar, chakram, candidate };
}

function mixedInput(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const decoded = decodeMixedDuel(new URL(`https://test.local${view.duelHref}`).searchParams);
  expect(decoded.errors).toEqual([]);
  return decoded.input;
}

function productionConfig(view: FormationRouteView) {
  if (!view.productionHref) throw new Error(`missing production href for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors).toEqual([]);
  return decoded.config;
}

describe('Gurjaras camel elephant-archer imperial formation candidate', () => {
  it('locks the three-route order, exact fields and candidate-only third route', () => {
    const { entry, hussar, chakram, candidate } = requireGurjaras();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'gurjaras-hussar-elephant-archer',
      'gurjaras-camel-chakram',
      'gurjaras-camel-elephant-archer',
      'gurjaras-feudal-camel-scout',
      'gurjaras-castle-camels',
    ]);
    expect(hussar).toEqual({
      id: HUSSAR_ID,
      title: '刹帝利折价翼骑兵＋边防部队精锐骑象射手',
      age: 4,
      units: { core: [441, 875] },
      techs: [835, 836],
      weakness: '无长枪兵与长戟兵，无骑士、冠军、劲弩、象兵、重投与冲车系，缺鼓风炉、射手锁甲、帕提亚、护卫、软甲、攻城技师、双人锯与行会',

      playbook: 'imperial-main-force',
      when: '敌步兵为主、有食金可用骑象射手，翼骑负责机动。骆驼存量可留守，重骑穿线才考虑候选替换。刹帝利减食、边防加近甲，分开算。',
      goldTier: 'balanced',
});
    expect(chakram).toEqual({
      id: CHAKRAM_ID,
      title: '重装骆驼兵＋精锐飞轮刃投掷手',
      age: 4,
      units: { core: [330, 1743] },
      techs: [835, 836],
      weakness: '飞轮刃射程和射手护甲有限，遇到满配强弓阵需要前排掩护与接近角度',

      playbook: 'imperial-main-force',
      reviewIssue: 2121,
      goldTier: 'high',
});
    expect(candidate).toEqual({
      id: CANDIDATE_ID,
      title: CANDIDATE_TITLE,
      age: 4,
      units: { core: [330, 875] },
      techs: [835, 836],
      weakness: CANDIDATE_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2363,
      goldTier: 'high',
    });
    expect([CANDIDATE_TITLE, CANDIDATE_WEAKNESS].map((text) => text.length)).toEqual([16, 48]);
    expect([candidate.units.choices, candidate.techs, candidate.buildings]).toEqual([undefined, [835, 836], undefined]);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, false]);
    expect(entry.goldTierGaps).toEqual({
      low: {
        kind: 'natural-gap',
        reason: '缺长枪兵、长戟兵、鼓风炉和射手锁甲。断金后仅剩折价翼骑兵多线袭扰，难以组成正面免金阵容。',
      },
    });
    expectCanonicalDigest([hussar, chakram], 'afcba2ccd0f21fa08647c0069836016c531f42a4dab4a81d00103703c442b642');
  });

  it('projects the camel elephant-archer mix with frontier guards but without Kshatriyas preselected', async () => {
    const { candidate } = await requireViews();
    expect([candidate.unavailable, candidate.candidate, candidate.ageLabel]).toEqual([false, false, '帝王时代']);
    expect(candidate.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([
      [330, '重装骆驼兵', '/unit/330?civ=Gurjaras'],
      [875, '精锐骑象射手', '/unit/875?civ=Gurjaras'],
    ]);
    expect(candidate.choiceGroups).toEqual([]);
    expect(candidate.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 835, kind: 'tech', zh: '刹帝利', href: '/tech/835?civ=Gurjaras' },
      { id: 836, kind: 'tech', zh: '边防部队', href: '/tech/836?civ=Gurjaras' },
    ]);
    const input = mixedInput(candidate);
    expect(input.a).toMatchObject({
      civ: 'Gurjaras',
      age: '4',
      techs: ELEPHANT_DUEL_TECHS,
      rows: [
        { uid: '330', qty: '10' },
        { uid: '875', qty: '10' },
      ],
    });
    expect(input.a.techs).toContain('836');
    expect(input.a.techs).not.toContain('835');
    expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(candidate.productionHref).toBe('/production?civ=Gurjaras&age=4&walk=3&farm=1&techs=&rows=330%3A101%3A1%2C875%3A87%3A1');
    expect(productionConfig(candidate)).toMatchObject({
      civ: 'Gurjaras',
      age: 4,
      techs: [],
      rows: [
        { unit: 330, building: 101, count: '1' },
        { unit: 875, building: 87, count: '1' },
      ],
    });
  });

  it('locks the frontier-guards melee-armor swing and Kshatriyas food-only discount', async () => {
    const { candidate } = await requireViews();
    const input = mixedInput(candidate);
    const selected = new Set(input.a.techs.map(Number));
    const withoutGuards = new Set([...selected].filter((id) => id !== 836));
    const stats = (uid: number, sel: Set<number>) => simulate(simCtx, CORE.unitById[uid]!, 'Gurjaras', 4, sel, new Set());
    expect([stats(330, selected).ma, stats(330, withoutGuards).ma]).toEqual([7, 3]);
    expect([stats(875, selected).ma, stats(875, withoutGuards).ma]).toEqual([6, 2]);

    const rows = productionConfig(candidate).rows;
    const base = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Gurjaras', age: 4, techs: [], rows });
    const discounted = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Gurjaras', age: 4, techs: [835], rows });
    expect(base.lines.map((line) => line.cost)).toEqual([
      { Food: 55, Gold: 60 },
      { Food: 70, Gold: 80 },
    ]);
    expect(discounted.lines.map((line) => line.cost)).toEqual([
      { Food: 41, Gold: 60 },
      { Food: 52.5, Gold: 80 },
    ]);
    expect(discounted.lines.map((line) => line.applied)).toEqual([
      ['本文明团队训练加成', '刹帝利'],
      ['本文明团队训练加成', '刹帝利'],
    ]);
  });

  it('keeps the original hussar elephant-archer and camel-chakram projections unchanged', async () => {
    const { hussar, chakram } = await requireViews();
    expect(mixedInput(hussar).a).toMatchObject({
      civ: 'Gurjaras',
      age: '4',
      techs: ELEPHANT_DUEL_TECHS,
      rows: [
        { uid: '441', qty: '10' },
        { uid: '875', qty: '10' },
      ],
    });
    expect(hussar.productionHref).toBe('/production?civ=Gurjaras&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C875%3A87%3A1');
    expect(mixedInput(chakram).a).toMatchObject({
      civ: 'Gurjaras',
      age: '4',
      techs: CHAKRAM_DUEL_TECHS,
      rows: [
        { uid: '330', qty: '10' },
        { uid: '1743', qty: '10' },
      ],
    });
    expect(chakram.productionHref).toBe('/production?civ=Gurjaras&age=4&walk=3&farm=1&techs=&rows=330%3A101%3A1%2C1743%3A82%3A1');
    expect(productionConfig(hussar).techs).toEqual([]);
    expect(productionConfig(chakram).techs).toEqual([]);
  });
});
