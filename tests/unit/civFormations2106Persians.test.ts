import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const FIRST_ID = 'persian-savar-crossbow-bombard';
const CASTLE_ID = 'persians-castle-parthian-cav-archer';
const HIGH_ID = 'persians-savar-handcannon';
const LOW_ID = 'persians-halberdier-crossbow-zero-gold';
const FIRST_WEAKNESS = '弩手帝王上限低且缺护腕，萨瓦尔与手推炮双金投入使长线黄金紧张';
const CASTLE_WEAKNESS = '缺护腕忌拖至帝王死磕骑射，遇成群城堡掷矛须补骑士或轻骑清场，帝王及时转萨瓦尔与免金弩';
const HIGH_WEAKNESS = '双金高耗，火枪须先研化学；忌硬冲密集长戟';
const LOW_WEAKNESS = '打高远甲刮痧且木负荷高；免金仅指训练 0 金，升级与特科费另计';
const PERSIAN_FIRST_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '211', '212', '219', '435', '437'];
const PERSIAN_HIGH_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '435'];
const PERSIAN_LOW_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '211', '212', '215', '219', '437', '602'];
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
        .filter(
          ([key]) =>
            ![
              'playbook',
              'when',
              'keepOrStop',
              'next',
              'civNote',
              'priorTechs',
              'reviewIssue',
              'goldTier',
              'choiceGoldTiers',
              'goldTierGaps',
              'batchRoleOverrides',
            ].includes(key),
        )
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
  const find = (id: string): CivFormationRoute => {
    const route = entry?.routes.find((item) => item.id === id);
    if (!route) throw new Error(`missing Persians formation route ${id}`);
    return route;
  };
  if (!entry) throw new Error('missing Persians formation content');
  return { entry, first: find(FIRST_ID), castle: find(CASTLE_ID), high: find(HIGH_ID), low: find(LOW_ID) };
}

async function requireViews() {
  const { first, castle, high, low } = requirePersians();
  const views = await projectFormationRoutes('Persians', [first, castle, high, low], catalog);
  const [firstView, castleView, highView, lowView] = views;
  if (
    !firstView?.duelHref ||
    !firstView.productionHref ||
    !castleView?.duelHref ||
    !castleView.productionHref ||
    !highView?.duelHref ||
    !highView.productionHref ||
    !lowView?.duelHref ||
    !lowView.productionHref
  ) {
    throw new Error('missing Persians formation projection links');
  }
  return { first: firstView, castle: castleView, high: highView, low: lowView };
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

describe('Persians orthogonal imperial gold tiers', () => {
  it('locks the five-route order, exact formal tier fields and the unchanged castle transition', () => {
    const { entry, first, castle, high, low } = requirePersians();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'persian-savar-crossbow-bombard',
      'persians-castle-parthian-cav-archer',
      'persians-savar-handcannon',
      'persians-halberdier-crossbow-zero-gold',
      'persians-feudal-scouts',
    ]);
    expect(entry.routes.some((route) => route.id === 'persians-halberdier-crossbow-savar-hand-cannon')).toBe(false);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, false]);
    expect(first).toEqual({
      id: FIRST_ID,
      title: '萨瓦尔＋弩手＋手推炮',
      age: 4,
      units: { core: [1813, 24, 36] },
      techs: [488],
      weakness: FIRST_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '骑射止于过渡，有骑士积累再升萨瓦尔，接弩和化学炮。波斯步弓手只让弩免金、增加木耗，炮与重骑仍耗金，木线失守不硬转。',
      reviewIssue: 2344,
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
    expect(high).toEqual({
      id: HIGH_ID,
      title: '萨瓦尔＋火枪手',
      age: 4,
      units: { core: [1813, 5] },
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '黄金充足且需零木耗双兵推进时启用，萨瓦尔在前吸收伤害、火枪手反步兵；金弱回均衡免金弩。',
      reviewIssue: 2344,
      goldTier: 'high',
    });
    expect(low).toEqual({
      id: LOW_ID,
      title: '长戟兵＋免金弩手',
      age: 4,
      units: { core: [359, 24] },
      techs: [488],
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '先研波斯步弓手让弩手 50 木 0 金，再以长戟挡骑、弩手输出；无城堡或未研特科不能当免金路。',
      reviewIssue: 2344,
      goldTier: 'low',
    });
    expect([HIGH_WEAKNESS, LOW_WEAKNESS].map((text) => text.length)).toEqual([20, 31]);
    expect(formationWeaknessLock[HIGH_ID]).toBe(HIGH_WEAKNESS);
    expect(formationWeaknessLock[LOW_ID]).toBe(LOW_WEAKNESS);
    expectCanonicalDigest([castle], 'fa3357bd4bac3e81147e9e75a65cedfcc523ae933ebff0d3b0e8419448246eed');
  });

  it('projects the balanced original and new high/low formal tiers with exact rows, tech gates and support entities', async () => {
    const { first, castle, high, low } = await requireViews();
    for (const view of [first, castle, high, low]) expect([view.unavailable, view.candidate]).toEqual([false, false]);
    expect([first.ageLabel, castle.ageLabel, high.ageLabel, low.ageLabel]).toEqual(['帝王时代', '城堡时代', '帝王时代', '帝王时代']);
    expect(first.supportEntities.map((item) => [item.kind, item.id, item.zh, item.href])).toEqual([['tech', 488, '波斯步弓手', '/tech/488?civ=Persians']]);
    expect(high.supportEntities).toEqual([]);
    expect(low.supportEntities.map((item) => [item.kind, item.id, item.zh, item.href])).toEqual([['tech', 488, '波斯步弓手', '/tech/488?civ=Persians']]);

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

    const highInput = mixedInput(high);
    expect(highInput.a).toMatchObject({
      civ: 'Persians',
      age: '4',
      techs: PERSIAN_HIGH_TECHS,
      rows: [
        { uid: '1813', qty: '10' },
        { uid: '5', qty: '10' },
      ],
    });
    expect(highInput.a.rows.map((row) => row.uid)).not.toContain('36');
    expect(high.productionHref).toBe('/production?civ=Persians&age=4&walk=3&farm=1&techs=47&rows=1813%3A101%3A1%2C5%3A87%3A1');
    expect(productionConfig(high)).toMatchObject({
      civ: 'Persians',
      age: 4,
      techs: [47],
      rows: [
        { unit: 1813, building: 101, count: '1' },
        { unit: 5, building: 87, count: '1' },
      ],
    });

    const lowInput = mixedInput(low);
    expect(lowInput.a).toMatchObject({
      civ: 'Persians',
      age: '4',
      techs: PERSIAN_LOW_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '24', qty: '10' },
      ],
    });
    expect(lowInput.a.techs).not.toContain('488');
    expect(lowInput.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(low.productionHref).toBe('/production?civ=Persians&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C24%3A87%3A1');
    expect(productionConfig(low)).toMatchObject({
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
