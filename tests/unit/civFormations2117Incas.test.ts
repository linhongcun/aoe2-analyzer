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

const KAMAYUK_ID = 'incas-kamayuk-skirmisher';
const SLINGER_ID = 'incas-halberdier-slinger-zero-gold';
const CHAMPI_ID = 'incas-champi-candidate';
const SLINGER_TITLE = '折价长戟兵＋零金安第斯投石手';
const SLINGER_WEAKNESS = formationWeaknessLock[SLINGER_ID];
const KAMAYUK_DUEL_TECHS = ['67', '68', '74', '76', '199', '200', '211', '212', '215', '437', '516', '602'];
const SLINGER_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '516', '517', '602'];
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

function requireIncas() {
  const entry = civFormationContent.find((item) => item.civ === 'Incas');
  const [kamayuk, slinger, champi] = legacyFormationRoutes(entry?.routes ?? []);
  if (!entry || !kamayuk || !slinger || !champi || entry.routes.length !== 4) throw new Error('missing Incas formation routes');
  return { entry, kamayuk, slinger, champi };
}

async function requireViews() {
  const { entry } = requireIncas();
  const [kamayuk, slinger, champi] = await projectFormationRoutes('Incas', legacyFormationRoutes(entry.routes), catalog);
  if (!kamayuk?.duelHref || !kamayuk.productionHref || !slinger?.duelHref || !slinger.productionHref || !champi?.duelHref || !champi.productionHref) {
    throw new Error('missing Incas formation projection links');
  }
  return { kamayuk, slinger, champi };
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

describe('Incas zero-gold slinger weakness correction', () => {
  it('locks the three-route order, unchanged structure and exact 50-character final copy', () => {
    const { entry, kamayuk, slinger, champi } = requireIncas();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'incas-kamayuk-skirmisher',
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
    expect(slinger).toEqual({
      id: SLINGER_ID,
      title: SLINGER_TITLE,
      age: 4,
      units: { core: [359, 185] },
      techs: [516, 517],
      weakness: SLINGER_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '城堡产能吃紧转长戟护投石手打骑步。训练本来就免金，安第斯弹弓只另补攻击与近射。重投来先分开，有侧路与金才补蔷琵。',
      goldTier: 'low',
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
    expect(SLINGER_WEAKNESS).toHaveLength(50);
    expect([slinger.candidate, slinger.units.choices, slinger.buildings]).toEqual([undefined, undefined, undefined]);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, true, false]);
    expectCanonicalDigest([kamayuk, champi], '418c6473d264b5b11980e84fb7dd2cee142834e3685dff3833cc952287664960');
  });

  it('projects the corrected slinger route with both key technologies and unchanged default links', async () => {
    const { slinger } = await requireViews();
    expect([slinger.unavailable, slinger.candidate, slinger.ageLabel]).toEqual([false, false, '帝王时代']);
    expect(slinger.supportEntities.map((item) => [item.kind, item.id, item.zh, item.href])).toEqual([
      ['tech', 516, '安第斯弹弓', '/tech/516?civ=Incas'],
      ['tech', 517, '织物盾', '/tech/517?civ=Incas'],
    ]);
    const input = mixedInput(slinger);
    expect(input.a).toMatchObject({
      civ: 'Incas',
      age: '4',
      techs: SLINGER_DUEL_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '185', qty: '10' },
      ],
    });
    expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(slinger.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C185%3A87%3A1');
    expect(productionConfig(slinger)).toMatchObject({
      civ: 'Incas',
      age: 4,
      techs: [],
      rows: [
        { unit: 359, building: 12, count: '1' },
        { unit: 185, building: 87, count: '1' },
      ],
    });
    const calc = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Incas', age: 4, techs: [], rows: productionConfig(slinger).rows });
    expect(calc.lines[1]?.cost).toEqual({ Food: 35, Wood: 25 });
    expect(calc.lines[1]?.cost.Gold).toBeUndefined();
    expect(calc.lines[1]?.spend.Gold).toBe(0);
  });

  it('keeps the kamayuk and champi route projections unchanged', async () => {
    const { kamayuk, champi } = await requireViews();
    const input = mixedInput(kamayuk);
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
    expect(kamayuk.productionHref).toBe('/production?civ=Incas&age=3&walk=3&farm=1&techs=&rows=879%3A82%3A1%2C6%3A87%3A1');
    const params = new URL(`https://test.local${champi.duelHref}`).searchParams;
    expect([params.get('a'), params.get('b'), params.get('m')]).toEqual(['2554.Incas.4.f', '569.Franks.4.f', 'r']);
    expect(champi.productionHref).toBe('/production?civ=Incas&age=4&walk=3&farm=1&techs=&rows=2554%3A12%3A1');
    expect(champi.candidate).toBe(true);
  });
});
