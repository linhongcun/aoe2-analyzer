import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoute, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';

const HUSSAR_ID = 'khmer-hussar-heavy-scorpion';
const ELEPHANT_ID = 'khmer-elephant-skirmisher';
const HALBERDIER_ID = 'khmer-halberdier-heavy-scorpion';
const HIGH_ID = 'khmer-elephant-heavy-scorpion';
const LOW_ID = 'khmer-halberdier-trash-zero-gold';
const HUSSAR_WEAKNESS = formationWeaknessLock[HUSSAR_ID];
const ELEPHANT_WEAKNESS = formationWeaknessLock[ELEPHANT_ID];
const HALBERDIER_TITLE = '守线 · 长戟兵＋重型弩炮';
const HALBERDIER_WEAKNESS = formationWeaknessLock[HALBERDIER_ID];
const HIGH_WEAKNESS = formationWeaknessLock[HIGH_ID];
const LOW_WEAKNESS = formationWeaknessLock[LOW_ID];
const HUSSAR_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '377', '435'];
const ELEPHANT_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '622'];
const HALBERDIER_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '377', '602'];
const HIGH_DUEL_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '377', '435', '622'];
const LOW_HUSSAR_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '80', '81', '82', '435', '602'];
const LOW_SKIRMISHER_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '199', '200', '201', '211', '212', '219', '602'];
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

function requireKhmer() {
  const entry = civFormationContent.find((item) => item.civ === 'Khmer');
  const [hussar, elephant, halberdier, high, low] = entry?.routes ?? [];
  if (!entry || !hussar || !elephant || !halberdier || !high || !low || entry.routes.length !== 7) throw new Error('missing Khmer formation routes');
  return { entry, hussar, elephant, halberdier, high, low };
}

async function requireViews() {
  const { entry } = requireKhmer();
  const [hussar, elephant, halberdier, high, low] = await projectFormationRoutes('Khmer', entry.routes, catalog);
  if (!hussar?.duelHref || !hussar.productionHref || !elephant?.duelHref || !elephant.productionHref || !halberdier?.duelHref || !halberdier.productionHref || !high?.duelHref || !high.productionHref || !low?.duelHref || !low.productionHref) {
    throw new Error('missing Khmer formation projection links');
  }
  return { hussar, elephant, halberdier, high, low };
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

function expectFranksBaseline(view: FormationRouteView): void {
  expect(mixedInput(view).b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
}

describe('Khmer imperial gold-tier formations', () => {
  it('locks seven-route order, formal status and exact changed copy', () => {
    const { entry, hussar, elephant, halberdier, high, low } = requireKhmer();
    expect(entry.routes.map((route) => route.id)).toEqual([
      HUSSAR_ID,
      ELEPHANT_ID,
      HALBERDIER_ID,
      HIGH_ID,
      LOW_ID,
      'khmer-feudal-scouts',
      'khmer-castle-knights',
    ]);
    expect(hussar).toEqual({
      id: HUSSAR_ID,
      title: '翼骑兵＋重型弩炮',
      age: 4,
      units: { core: [441, 542] },
      techs: [623],
      weakness: HUSSAR_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '有弩炮积累先升重弩炮，能绕侧用翼骑。被重骑直冲改长戟。双箭弩另研，缺站位时先停补攻城器。',
      goldTier: 'balanced',
    });
    expect(elephant).toEqual({
      id: ELEPHANT_ID,
      title: '精锐象兵＋精锐掷矛手',
      age: 4,
      units: { core: [1134, 6] },
      techs: [622],
      weakness: ELEPHANT_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2110,
      goldTier: 'balanced',
    });
    expect(halberdier).toEqual({
      id: HALBERDIER_ID,
      title: HALBERDIER_TITLE,
      age: 4,
      units: { core: [359, 542] },
      techs: [623],
      weakness: HALBERDIER_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2110,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: '精锐象兵＋重型弩炮',
      age: 4,
      units: { core: [1134, 542] },
      techs: [622, 623],
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '黄金充裕满编决战时启用，象兵在前践踏承伤、双箭重弩后排穿透；金流不稳或城堡产能不足回均衡主路。',
      reviewIssue: 2348,
      goldTier: 'high',
    });
    expect(low).toEqual({
      id: LOW_ID,
      title: '长戟兵＋翼骑兵／精锐掷矛手',
      age: 4,
      units: { core: [359], choices: [[441], [6]] },
      weakness: LOW_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '断金残局首选长戟前置＋翼骑省木，遇步弓或远程压线切精锐掷矛；严禁翼骑前置倒序。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
    expect([ELEPHANT_WEAKNESS, HALBERDIER_TITLE, HALBERDIER_WEAKNESS, HIGH_WEAKNESS, LOW_WEAKNESS].map((text) => text.length)).toEqual([41, 13, 32, 31, 31]);
    expect(entry.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
    expect([low.choiceGoldTiers, low.techs, low.buildings]).toEqual([undefined, undefined, undefined]);
    expectCanonicalDigest([hussar], '074342f815d33f4e44fa71546b382f448d5fef1764ed99bae1f6f7a6c21f8e83');
  });

  it('projects all three original imperial mixes in route order with exact production rows', async () => {
    const { hussar, elephant, halberdier } = await requireViews();
    expect([hussar.unavailable, elephant.unavailable, halberdier.unavailable]).toEqual([false, false, false]);
    expect([hussar.candidate, elephant.candidate, halberdier.candidate]).toEqual([false, false, false]);
    expect([hussar.supportEntities.map((item) => item.id), elephant.supportEntities.map((item) => item.id), halberdier.supportEntities.map((item) => item.id)]).toEqual([[623], [622], [623]]);
    const inputs = [mixedInput(hussar), mixedInput(elephant), mixedInput(halberdier)];
    expect(inputs.map((input) => input.a.rows)).toEqual([
      [
        { uid: '441', qty: '10' },
        { uid: '542', qty: '10' },
      ],
      [
        { uid: '1134', qty: '10' },
        { uid: '6', qty: '10' },
      ],
      [
        { uid: '359', qty: '10' },
        { uid: '542', qty: '10' },
      ],
    ]);
    expect(inputs.map((input) => input.a.techs)).toEqual([HUSSAR_DUEL_TECHS, ELEPHANT_DUEL_TECHS, HALBERDIER_DUEL_TECHS]);
    for (const input of inputs) {
      expect(input.a.civ).toBe('Khmer');
      expect(input.a.age).toBe('4');
      expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    }
    expect(halberdier.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([
      [359, '长戟兵', '/unit/359?civ=Khmer'],
      [542, '重型弩炮', '/unit/542?civ=Khmer'],
    ]);
    expect([hussar.productionHref, elephant.productionHref, halberdier.productionHref]).toEqual([
      '/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C542%3A49%3A1',
      '/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=1134%3A101%3A1%2C6%3A87%3A1',
      '/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C542%3A49%3A1',
    ]);
    expect(productionConfig(hussar).rows).toEqual([
      { unit: 441, building: 101, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
    expect(productionConfig(elephant).rows).toEqual([
      { unit: 1134, building: 101, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
    expect(productionConfig(halberdier).rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
    for (const view of [hussar, elephant, halberdier]) expect(productionConfig(view).techs).toEqual([]);
  });

  it('projects the high-gold elephant/heavy-scorpion route with both unique-tech support links', async () => {
    const { high } = await requireViews();
    expect([high.unavailable, high.candidate]).toEqual([false, false]);
    expect(high.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([
      [1134, '精锐象兵', '/unit/1134?civ=Khmer'],
      [542, '重型弩炮', '/unit/542?civ=Khmer'],
    ]);
    expect(high.supportEntities.map((item) => [item.kind, item.id, item.zh])).toEqual([
      ['tech', 622, '獠牙剑'],
      ['tech', 623, '双箭弩'],
    ]);
    const input = mixedInput(high);
    expect(input.a).toMatchObject({
      civ: 'Khmer',
      age: '4',
      techs: HIGH_DUEL_TECHS,
      rows: [
        { uid: '1134', qty: '10' },
        { uid: '542', qty: '10' },
      ],
    });
    expectFranksBaseline(high);
    expect(high.productionHref).toBe('/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=1134%3A101%3A1%2C542%3A49%3A1');
    expect(productionConfig(high).rows).toEqual([
      { unit: 1134, building: 101, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
  });

  it('projects the zero-gold route in exact halberdier-first order for both same-tier choices', async () => {
    const { low } = await requireViews();
    expect([low.unavailable, low.candidate]).toEqual([false, false]);
    expect(low.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(low.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([[359, '长戟兵', '/unit/359?civ=Khmer']]);
    expect(low.choiceGroups.map((group) => group.map((item) => [item.id, item.zh, item.href]))).toEqual([
      [[441, '翼骑兵', '/unit/441?civ=Khmer']],
      [[6, '精锐掷矛手', '/unit/6?civ=Khmer']],
    ]);
    const first = mixedInput(low);
    expect(first.a).toMatchObject({
      civ: 'Khmer',
      age: '4',
      techs: LOW_HUSSAR_DUEL_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '441', qty: '10' },
      ],
    });
    expectFranksBaseline(low);
    expect(low.productionHref).toBe('/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C441%3A101%3A1');
    expect(productionConfig(low).rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);

    const second = await projectFormationRoute('Khmer', low.route, catalog, { pick: '6' });
    expect(second?.actionHint).toBe('当前带入「方案 2」主力，进页后可自由换兵与调量。');
    const secondInput = mixedInput(second!);
    expect(secondInput.a).toMatchObject({
      civ: 'Khmer',
      age: '4',
      techs: LOW_SKIRMISHER_DUEL_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '6', qty: '10' },
      ],
    });
    expectFranksBaseline(second!);
    expect(second?.productionHref).toBe('/production?civ=Khmer&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1');
    expect(productionConfig(second!).rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
