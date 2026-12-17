import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, projectFormationWithEnemy, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const KAMAYUK_ID = 'incas-kamayuk-skirmisher';
const BALANCED_ID = 'incas-kamayuk-ranged-trebuchet';
const HIGH_ID = 'incas-kamayuk-arbalester-trebuchet';
const LOW_ID = 'incas-halberdier-slinger-zero-gold';
const CHAMPI_ID = 'incas-champi-candidate';
const LOW_TITLE = '折价长戟兵＋精锐掷矛／零金投石手';
const LOW_WEAKNESS = '无马厩轻骑缺机动切攻城；免金仅指训练 0 金，升级与特科费另计';
const BALANCED_WEAKNESS = '巨投与枪兵长争城堡队列，远程搭档需按敌情切换';
const HIGH_WEAKNESS = '缺骑兵机动，枪兵长依赖城堡产能，双金续兵压力大';
const KAMAYUK_DUEL_TECHS = ['67', '68', '74', '76', '199', '200', '211', '212', '215', '437', '516', '602'];
const LOW_SKIRMISHER_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '516', '602'];
const LOW_SLINGER_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '516', '517', '602'];
const RANGED_DUEL_TECHS = LOW_SLINGER_TECHS;
const HIGH_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '517', '602'];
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

function requireIncas() {
  const entry = civFormationContent.find((item) => item.civ === 'Incas');
  const find = (id: string): CivFormationRoute => {
    const route = entry?.routes.find((item) => item.id === id);
    if (!route) throw new Error(`missing Incas formation route ${id}`);
    return route;
  };
  if (!entry) throw new Error('missing Incas formation content');
  return {
    entry,
    kamayuk: find(KAMAYUK_ID),
    balanced: find(BALANCED_ID),
    high: find(HIGH_ID),
    low: find(LOW_ID),
    champi: find(CHAMPI_ID),
  };
}

async function projectRoutes(routes: readonly CivFormationRoute[]) {
  const views = await projectFormationRoutes('Incas', routes, catalog);
  for (const view of views) if (!view.duelHref || !view.productionHref) throw new Error(`missing Incas projection links for ${view.route.id}`);
  return views;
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

function expectFranksBenchmark(input: ReturnType<typeof mixedInput>): void {
  expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
}

describe('Incas imperial gold tiers and zero-gold partner choices', () => {
  it('locks the six-route order, exact formal tier structures and the unchanged candidate', () => {
    const { entry, kamayuk, balanced, high, low, champi } = requireIncas();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'incas-kamayuk-skirmisher',
      'incas-kamayuk-ranged-trebuchet',
      'incas-kamayuk-arbalester-trebuchet',
      'incas-halberdier-slinger-zero-gold',
      'incas-champi-candidate',
      'incas-feudal-archers',
    ]);
    expect(kamayuk).toEqual({
      id: KAMAYUK_ID,
      title: '印加枪兵长＋按弓兵压力加入精锐掷矛手',
      age: 3,
      units: { core: [879, 6] },
      weakness: '枪兵长必须穿过护卫完成接敌，阵型被弓手或枪炮手拉开时输出大减',

      playbook: 'castle-main-force',
      when: '城堡持续出枪兵长，弓多才加精矛。未有城堡时留弩配长枪守线。若对手放风筝，停追收阵。',
    });
    expect(balanced).toEqual({
      id: BALANCED_ID,
      title: '精锐印加枪兵长＋掷矛／投石手＋巨型投石机',
      age: 4,
      units: {
        core: [],
        choices: [
          [881, 6, 331],
          [881, 185, 331],
        ],
      },
      techs: [516, 517],
      weakness: BALANCED_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '枪兵长在前承伤，按敌弓或步兵压力选精锐掷矛或零金投石手，巨投少量拆防。',
      reviewIssue: 2344,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: '精锐印加枪兵长＋劲弩手＋巨型投石机',
      age: 4,
      units: { core: [881, 492, 331] },
      techs: [517],
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '金足推进时精锐印加枪兵长在前、劲弩输出、巨投拆防；敌强骑机动或城堡不足退回均衡。',
      reviewIssue: 2344,
      goldTier: 'high',
    });
    expect(low).toEqual({
      id: LOW_ID,
      title: LOW_TITLE,
      age: 4,
      units: { core: [359], choices: [[6], [185]] },
      techs: [516, 517],
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '默认折价长戟＋安第斯精锐掷矛，反步兵切零金投石手；织物盾与安第斯弹弓另研。',
      goldTier: 'low',
      reviewIssue: 2344,
    });
    expect(champi).toEqual({
      id: CHAMPI_ID,
      title: '精锐蔷琵战士',
      age: 4,
      units: { core: [2554] },
      weakness: '织物盾仍不能保证安全接近，蔷琵怕强弓风筝与重骑拦截',
      candidate: true,

      playbook: 'imperial-main-force',
      reviewIssue: 2117,
    });
    expect(LOW_WEAKNESS).toHaveLength(31);
    expect(formationWeaknessLock[LOW_ID]).toBe(LOW_WEAKNESS);
    expect(formationWeaknessLock[BALANCED_ID]).toBe(BALANCED_WEAKNESS);
    expect(formationWeaknessLock[HIGH_ID]).toBe(HIGH_WEAKNESS);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, true, false]);
    expectCanonicalDigest([kamayuk, champi], '418c6473d264b5b11980e84fb7dd2cee142834e3685dff3833cc952287664960');
  });

  it('projects the upgraded zero-gold route with skirmisher default, slinger second pick and exact support entities', async () => {
    const { low } = requireIncas();
    const [view] = await projectRoutes([low]);
    expect([view!.unavailable, view!.candidate, view!.ageLabel]).toEqual([false, false, '帝王时代']);
    expect(view!.supportEntities.map((item) => [item.kind, item.id, item.zh, item.href])).toEqual([
      ['tech', 516, '安第斯弹弓', '/tech/516?civ=Incas'],
      ['tech', 517, '织物盾', '/tech/517?civ=Incas'],
    ]);
    expect(view!.choiceGroups.map((group) => group.map((item) => item.id))).toEqual([[6], [185]]);
    expect(view!.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');

    const input = mixedInput(view!);
    expect(input.a).toMatchObject({
      civ: 'Incas',
      age: '4',
      techs: LOW_SKIRMISHER_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    });
    expectFranksBenchmark(input);
    expect(view!.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1');
    expect(productionConfig(view!)).toMatchObject({
      civ: 'Incas',
      age: 4,
      techs: [],
      rows: [
        { unit: 359, building: 12, count: '1' },
        { unit: 6, building: 87, count: '1' },
      ],
    });

    const slingerPick = await projectFormationWithEnemy('Incas', low, catalog, { pick: '185' });
    const slingerInput = mixedInput(slingerPick!.view);
    expect(slingerInput.a).toMatchObject({
      civ: 'Incas',
      age: '4',
      techs: LOW_SLINGER_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '185', qty: '10' },
      ],
    });
    expect(slingerPick!.view.actionHint).toBe('当前带入「方案 2」主力，进页后可自由换兵与调量。');
    expect(slingerPick!.view.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C185%3A87%3A1');
    const calc = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Incas', age: 4, techs: [], rows: productionConfig(slingerPick!.view).rows });
    expect(calc.lines[1]?.cost).toEqual({ Food: 35, Wood: 25 });
    expect(calc.lines[1]?.cost.Gold).toBeUndefined();
    expect(calc.lines[1]?.spend.Gold).toBe(0);
  });

  it('projects the balanced and high kamayuk trebuchet tiers in strict frontline-ranged-siege order', async () => {
    const { balanced, high } = requireIncas();
    const [balancedView, highView] = await projectRoutes([balanced, high]);
    const balancedInput = mixedInput(balancedView!);
    expect(balancedInput.a).toMatchObject({
      civ: 'Incas',
      age: '4',
      techs: RANGED_DUEL_TECHS,
      rows: [
        { uid: '881', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    });
    expect(balancedInput.a.rows.map((row) => row.uid)).not.toContain('331');
    expect(balancedView!.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=881%3A82%3A1%2C6%3A87%3A1%2C331%3A82%3A1');
    expect(productionConfig(balancedView!).rows).toEqual([
      { unit: 881, building: 82, count: '1' },
      { unit: 6, building: 87, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);

    const second = await projectFormationWithEnemy('Incas', balanced, catalog, { pick: '881.185.331' });
    const secondInput = mixedInput(second!.view);
    expect(secondInput.a.rows).toEqual([
      { uid: '881', qty: '10' },
      { uid: '185', qty: '10' },
    ]);
    expect(second!.view.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=881%3A82%3A1%2C185%3A87%3A1%2C331%3A82%3A1');

    const highInput = mixedInput(highView!);
    expect(highInput.a).toMatchObject({
      civ: 'Incas',
      age: '4',
      techs: HIGH_DUEL_TECHS,
      rows: [
        { uid: '881', qty: '10' },
        { uid: '492', qty: '10' },
      ],
    });
    expect(highInput.a.rows.map((row) => row.uid)).not.toContain('331');
    expect(highView!.supportEntities.map((item) => [item.kind, item.id])).toEqual([['tech', 517]]);
    expect(highView!.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=881%3A82%3A1%2C492%3A87%3A1%2C331%3A82%3A1');
    expect(productionConfig(highView!).rows).toEqual([
      { unit: 881, building: 82, count: '1' },
      { unit: 492, building: 87, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);
  });

  it('keeps the castle kamayuk and champi candidate projections unchanged', async () => {
    const { kamayuk, champi } = requireIncas();
    const [kamayukView, champiView] = await projectRoutes([kamayuk, champi]);
    const input = mixedInput(kamayukView!);
    expect(input.a).toMatchObject({
      civ: 'Incas',
      age: '3',
      techs: KAMAYUK_DUEL_TECHS,
      rows: [
        { uid: '879', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    });
    expect(input.b.rows).toEqual([
      { uid: '38', qty: '10' },
      { uid: '24', qty: '10' },
    ]);
    expect(kamayukView!.productionHref).toBe('/production?civ=Incas&age=3&walk=3&farm=1&techs=&rows=879%3A82%3A1%2C6%3A87%3A1');
    const params = new URL(`https://test.local${champiView!.duelHref}`).searchParams;
    expect([params.get('a'), params.get('b'), params.get('m')]).toEqual(['2554.Incas.4.f', '569.Franks.4.f', 'r']);
    expect(champiView!.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=2554%3A12%3A1');
    expect(champiView!.candidate).toBe(true);
  });
});
