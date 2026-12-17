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

const SAMURAI_ID = 'japanese-samurai-light-cavalry';
const HCA_ID = 'japanese-halberdier-hca-trebuchet';
const TOWER_ID = 'japanese-arbalester-tower';
const HIGH_ID = 'japanese-champion-arbalester';
const LOW_ID = 'japanese-halberdier-skirmisher-zero-gold';
const HIGH_TITLE = '冠军剑士＋劲弩手／重装骑射手';
const HIGH_WEAKNESS = formationWeaknessLock[HIGH_ID];
const LOW_WEAKNESS = formationWeaknessLock[LOW_ID];
const SAMURAI_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '81', '82', '215', '435', '602'];
const HCA_DUEL_TECHS = ['39', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '435', '436', '437', '602'];
const TOWER_DUEL_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const HIGH_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602', '875'];
const HIGH_CAVALRY_DUEL_TECHS = ['39', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '435', '436', '437', '602', '875'];
const LOW_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602'];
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

function requireJapanese() {
  const entry = civFormationContent.find((item) => item.civ === 'Japanese');
  const [samurai, hca, tower, high, low] = entry?.routes ?? [];
  if (!entry || !samurai || !hca || !tower || !high || !low || entry.routes.length !== 7) throw new Error('missing Japanese formation routes');
  return { entry, samurai, hca, tower, high, low };
}

async function requireViews() {
  const { entry } = requireJapanese();
  const [samurai, hca, tower, high, low] = await projectFormationRoutes('Japanese', entry.routes, catalog);
  if (!samurai?.duelHref || !samurai.productionHref || !hca?.duelHref || !hca.productionHref || !tower?.duelHref || !tower.productionHref || !high?.duelHref || !high.productionHref || !low?.duelHref || !low.productionHref) {
    throw new Error('missing Japanese formation projection links');
  }
  return { samurai, hca, tower, high, low };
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

function expectMixedBaseline(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const input = mixedInput(view);
  expect(input.a).toMatchObject({ civ: 'Japanese', age: '4', techs, rows });
  expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
}

describe('Japanese imperial gold-tier formations', () => {
  it('locks route order, exact fields and promoted high-tier same-tier choices', () => {
    const { entry, samurai, hca, tower, high, low } = requireJapanese();
    expect(entry.routes.map((route) => route.id)).toEqual([
      SAMURAI_ID,
      HCA_ID,
      TOWER_ID,
      HIGH_ID,
      LOW_ID,
      'japanese-feudal-men-at-arms',
      'japanese-castle-long-swordsmen',
    ]);
    expect(samurai).toEqual({
      id: SAMURAI_ID,
      title: '精锐日本武士＋轻型骑兵＋巨投',
      age: 4,
      units: { core: [560, 546, 331] },
      techs: [59],
      weakness: '缺轮作使后期食物线偏弱，轻骑封顶且精锐武士与巨投争城堡队列',
      playbook: 'imperial-main-force',
      reviewIssue: 2109,
      goldTier: 'balanced',
    });
    expect(hca).toEqual({
      id: HCA_ID,
      title: '长戟兵＋重装骑射手＋弹射器巨型投石机',
      age: 4,
      units: { core: [359, 474, 331] },
      techs: [59],
      weakness: '纯野战研究费高达8815，成型速度明显慢于武士＋轻骑',
      playbook: 'imperial-main-force',
      when: '有枪线、已养骑射且有空间才升长戟配重骑射。巨投拆防另占城堡，不挤占日本武士。城堡忙时冠军双选走高金档。',
      goldTier: 'balanced',
    });
    expect(tower).toEqual({
      id: TOWER_ID,
      title: '射箭孔大型箭塔＋劲弩手＋轻型骑兵',
      age: 4,
      units: { core: [492, 546] },
      buildings: [235],
      techs: [484],
      weakness: '缺建筑学、加热射击与轮作；轻骑封顶，重骑射不可驻塔，枪兵封侧路时难清攻城器，拆防须另配巨投',
      playbook: 'imperial-main-force',
      reviewIssue: 2109,
      goldTier: 'balanced',
    });
    expect(high).toEqual({
      id: HIGH_ID,
      title: HIGH_TITLE,
      age: 4,
      units: { core: [567], choices: [[492], [474]] },
      weakness: HIGH_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '首选冠军＋劲弩清步兵、精锐鹰与掷矛海；抗拉扯或满编上限切重装骑射手，金弱回均衡主路。',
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
      when: '金矿枯竭或须零金撑线时启用，长戟挡骑、精锐掷矛反弓；有金后回均衡主路。',
      reviewIssue: 2348,
      goldTier: 'low',
    });
    expect([HIGH_TITLE, HIGH_WEAKNESS, LOW_WEAKNESS].map((text) => text.length)).toEqual([14, 34, 27]);
    expect([high.choiceGoldTiers, high.techs, high.buildings, high.candidate]).toEqual([undefined, undefined, undefined, undefined]);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, false, false, false, false, false]);
    expectCanonicalDigest([samurai, hca, tower], '55ca072f3303d397f66005d1503583b459fb88dada16de9108635177e1bac48c');
  });

  it('projects the promoted high-tier route as same-tier two-choice mixes without support entities', async () => {
    const { high } = await requireViews();
    expect([high.unavailable, high.candidate, high.ageLabel]).toEqual([false, false, '帝王时代']);
    expect(high.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(high.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([[567, '冠军剑士', '/unit/567?civ=Japanese']]);
    expect(high.choiceGroups.map((group) => group.map((item) => [item.id, item.zh, item.href]))).toEqual([
      [[492, '劲弩手', '/unit/492?civ=Japanese']],
      [[474, '重装骑射手', '/unit/474?civ=Japanese']],
    ]);
    expect(high.supportEntities).toEqual([]);
    expectMixedBaseline(high, HIGH_DUEL_TECHS, [
      { uid: '567', qty: '10' },
      { uid: '492', qty: '10' },
    ]);
    expect(high.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=567%3A12%3A1%2C492%3A87%3A1');
    expect(productionConfig(high)).toMatchObject({
      civ: 'Japanese',
      age: 4,
      techs: [],
      rows: [
        { unit: 567, building: 12, count: '1' },
        { unit: 492, building: 87, count: '1' },
      ],
    });

    const route = high.route;
    const second = await projectFormationRoute('Japanese', route, catalog, { pick: '474' });
    expect(second?.actionHint).toBe('当前带入「方案 2」主力，进页后可自由换兵与调量。');
    expectMixedBaseline(second!, HIGH_CAVALRY_DUEL_TECHS, [
      { uid: '567', qty: '10' },
      { uid: '474', qty: '10' },
    ]);
    expect(second?.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=567%3A12%3A1%2C474%3A87%3A1');
  });

  it('projects the zero-gold route as a full-technology halberdier/skirmisher mix', async () => {
    const { low } = await requireViews();
    expect([low.unavailable, low.candidate, low.ageLabel]).toEqual([false, false, '帝王时代']);
    expect(low.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([
      [359, '长戟兵', '/unit/359?civ=Japanese'],
      [6, '精锐掷矛手', '/unit/6?civ=Japanese'],
    ]);
    expect([low.choiceGroups, low.supportEntities]).toEqual([[], []]);
    expectMixedBaseline(low, LOW_DUEL_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expect(low.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C6%3A87%3A1');
    expect(productionConfig(low).rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });

  it('keeps the first three route combat and production projections unchanged', async () => {
    const { samurai, hca, tower } = await requireViews();
    expect(samurai.supportEntities.map((item) => [item.kind, item.id])).toEqual([['tech', 59]]);
    expectMixedBaseline(samurai, SAMURAI_DUEL_TECHS, [
      { uid: '560', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expect(samurai.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=560%3A82%3A1%2C546%3A101%3A1%2C331%3A82%3A1');
    expect(hca.supportEntities.map((item) => [item.kind, item.id])).toEqual([['tech', 59]]);
    expectMixedBaseline(hca, HCA_DUEL_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '474', qty: '10' },
    ]);
    expect(hca.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C474%3A87%3A1%2C331%3A82%3A1');
    expectMixedBaseline(tower, TOWER_DUEL_TECHS, [
      { uid: '492', qty: '10' },
      { uid: '546', qty: '10' },
    ]);
    expect(tower.supportEntities.map((item) => [item.kind, item.id])).toEqual([
      ['building', 235],
      ['tech', 484],
    ]);
    expect(tower.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C546%3A101%3A1');
  });
});
