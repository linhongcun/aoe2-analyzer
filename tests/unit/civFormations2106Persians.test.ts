import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const FIRST_ID = 'persian-savar-crossbow-bombard';
const CASTLE_ID = 'persians-castle-parthian-cav-archer';
const CANDIDATE_ID = 'persians-halberdier-crossbow-savar-hand-cannon';
const FIRST_WEAKNESS = '弩手帝王上限低且缺护腕，萨瓦尔与手推炮双金投入使长线黄金紧张';
const CASTLE_WEAKNESS = '缺护腕忌拖至帝王死磕骑射，遇成群城堡掷矛须补骑士或轻骑清场，帝王及时转萨瓦尔与免金弩';
const CANDIDATE_TITLE = '缺金时长戟兵护弩手守线，人口紧且有金用萨瓦尔配火枪手';
const CANDIDATE_WEAKNESS = formationWeaknessLock[CANDIDATE_ID];
const PERSIAN_FIRST_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '437'];
const PERSIAN_CANDIDATE_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '211', '212', '215', '219', '437', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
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

function requirePersians() {
  const entry = civFormationContent.find((item) => item.civ === 'Persians');
  const [first, castle, candidate] = legacyFormationRoutes(entry?.routes ?? []);
  if (!entry || !first || !castle || !candidate || entry.routes.length !== 4) throw new Error('missing Persians formation routes');
  return { entry, first, castle, candidate };
}

async function requireViews() {
  const { entry } = requirePersians();
  const [first, castle, candidate] = await projectFormationRoutes('Persians', legacyFormationRoutes(entry.routes), catalog);
  if (!first?.duelHref || !first.productionHref || !castle?.duelHref || !castle.productionHref || !candidate?.duelHref || !candidate.productionHref) {
    throw new Error('missing Persians formation projection links');
  }
  return { first, castle, candidate };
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

describe('Persians conditional imperial formation candidate', () => {
  it('locks the three-route order, exact fields and unchanged original routes', () => {
    const { entry, first, castle, candidate } = requirePersians();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'persian-savar-crossbow-bombard',
      'persians-castle-parthian-cav-archer',
      'persians-halberdier-crossbow-savar-hand-cannon',
      'persians-feudal-scouts',
    ]);
    expect(first).toEqual({
      id: FIRST_ID,
      title: '萨瓦尔＋弩手＋手推炮',
      age: 4,
      units: { core: [1813, 24, 36] },
      weakness: FIRST_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '骑射止于过渡，有骑士积累再升萨瓦尔，接弩和化学炮。波斯步弓手只让弩免金、增加木耗，炮与重骑仍耗金，木线失守不硬转。',
      goldTier: 'balanced',
});
    expect(castle).toEqual({
      id: CASTLE_ID,
      title: '提前帕提亚骑射手（帝王转萨瓦尔＋免金弩）',
      age: 3,
      units: { core: [39] },
      techs: [436],
      weakness: CASTLE_WEAKNESS,

      playbook: 'castle-ca',
      when: '有退路先用骑射，帕提亚战术能早研但会停靶场。掷矛集中且侧路通再用骑士或轻骑，升帝别继续挤占转型金。',
    });
    expect(candidate).toEqual({
      id: CANDIDATE_ID,
      title: CANDIDATE_TITLE,
      age: 4,
      units: {
        core: [],
        choices: [
          [359, 24],
          [1813, 5],
        ],
      },
      techs: [488],
      weakness: CANDIDATE_WEAKNESS,
      candidate: true,

      playbook: 'imperial-main-force',
      reviewIssue: 2106,
    });
    expect([CANDIDATE_TITLE, CANDIDATE_WEAKNESS].map((text) => text.length)).toEqual([26, 51]);
    expect(candidate.buildings).toBeUndefined();
    expect(candidate.units.choices?.flat()).not.toContain(36);
    expect((candidate.units.choices?.[0] ?? []).filter((id) => candidate.units.choices?.[1]?.includes(id))).toEqual([]);
    expectCanonicalDigest([first, castle], 'ed891d1f77226e89db10fdf2277c69f35dccfad2f924bf5c8de23d26bc85c412');
  });

  it('projects the original routes without regression and the candidate from the complete first choice only', async () => {
    const { first, castle, candidate } = await requireViews();
    expect([first.unavailable, castle.unavailable, candidate.unavailable]).toEqual([false, false, false]);
    expect([first.candidate, castle.candidate, candidate.candidate]).toEqual([false, false, true]);
    expect(candidate.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(candidate.supportEntities.map((item) => [item.kind, item.id, item.zh, item.href])).toEqual([['tech', 488, '波斯步弓手', '/tech/488?civ=Persians']]);
    expect(candidate.choiceGroups.map((group) => group.map((item) => item.id))).toEqual([
      [359, 24],
      [1813, 5],
    ]);

    const firstInput = mixedInput(first);
    expect(firstInput.a).toMatchObject({
      civ: 'Persians',
      age: '4',
      techs: PERSIAN_FIRST_TECHS,
      rows: [
        { uid: '1813', qty: '10' },
        { uid: '24', qty: '10' },
        { uid: '36', qty: '10' },
      ],
    });
    expect(firstInput.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(first.productionHref).toBe('/production?civ=Persians&age=4&walk=3&farm=1&techs=47&rows=1813%3A101%3A1%2C24%3A87%3A1%2C36%3A49%3A1');
    expect(productionConfig(first).rows).toEqual([
      { unit: 1813, building: 101, count: '1' },
      { unit: 24, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expect(productionConfig(first).techs).toEqual([47]);

    expect(new URL(`https://test.local${castle.duelHref}`).searchParams.get('a')).toBe('39.Persians.3.c');
    expect(new URL(`https://test.local${castle.duelHref}`).searchParams.get('b')).toBe('38.Franks.3.c');
    expect(castle.productionHref).toBe('/production?civ=Persians&age=3&walk=3&farm=1&techs=&rows=39%3A87%3A1');

    const candidateInput = mixedInput(candidate);
    expect(candidateInput.a).toMatchObject({
      civ: 'Persians',
      age: '4',
      techs: PERSIAN_CANDIDATE_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '24', qty: '10' },
      ],
    });
    expect(candidateInput.a.techs).not.toContain('488');
    expect(candidateInput.a.rows.map((row) => row.uid).filter((uid) => ['1813', '5', '36'].includes(uid))).toEqual([]);
    expect(candidateInput.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(candidate.productionHref).toBe('/production?civ=Persians&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C24%3A87%3A1');
    expect(productionConfig(candidate)).toMatchObject({
      civ: 'Persians',
      age: 4,
      techs: [],
      rows: [
        { unit: 359, building: 12, count: '1' },
        { unit: 24, building: 87, count: '1' },
      ],
    });
  });

  it('keeps Kamandaran as a manual production-only cost pivot', () => {
    const rows = [
      { unit: 359, building: 12, count: '1' },
      { unit: 24, building: 87, count: '1' },
    ];
    const base = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Persians', age: 4, techs: [], rows });
    const kamandaran = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Persians', age: 4, techs: [488], rows });
    expect(base.lines[1]?.cost).toEqual({ Gold: 45, Wood: 25 });
    expect(base.lines[1]?.spend.Wood).toBeCloseTo(55.55555555555556, 8);
    expect(base.lines[1]?.spend.Gold).toBeCloseTo(100, 8);
    expect(kamandaran.lines[1]?.cost).toEqual({ Gold: 0, Wood: 50 });
    expect(kamandaran.lines[1]?.spend.Wood).toBeCloseTo(111.11111111111111, 8);
    expect(kamandaran.lines[1]?.spend.Gold).toBe(0);
    expect(kamandaran.lines[1]?.applied).toContain('波斯步弓手');
    expect(kamandaran.lines[0]?.cost).toEqual(base.lines[0]?.cost);
  });
});
