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

const SAMURAI_ID = 'japanese-samurai-light-cavalry';
const HCA_ID = 'japanese-halberdier-hca-trebuchet';
const TOWER_ID = 'japanese-arbalester-tower';
const CANDIDATE_ID = 'japanese-champion-arbalester';
const CANDIDATE_TITLE = '兵营冠军剑士配靶场劲弩手';
const CANDIDATE_WEAKNESS = formationWeaknessLock[CANDIDATE_ID];
const SAMURAI_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '81', '82', '215', '435', '602'];
const HCA_DUEL_TECHS = ['39', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '435', '436', '437', '602'];
const TOWER_DUEL_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437'];
const CANDIDATE_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '437', '602', '875'];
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
  const [samurai, hca, tower, candidate] = legacyFormationRoutes(entry?.routes ?? []);
  if (!entry || !samurai || !hca || !tower || !candidate || entry.routes.length !== 6) throw new Error('missing Japanese formation routes');
  return { entry, samurai, hca, tower, candidate };
}

async function requireViews() {
  const { entry } = requireJapanese();
  const [samurai, hca, tower, candidate] = await projectFormationRoutes('Japanese', legacyFormationRoutes(entry.routes), catalog);
  if (
    !samurai?.duelHref ||
    !samurai.productionHref ||
    !hca?.duelHref ||
    !hca.productionHref ||
    !tower?.duelHref ||
    !tower.productionHref ||
    !candidate?.duelHref ||
    !candidate.productionHref
  ) {
    throw new Error('missing Japanese formation projection links');
  }
  return { samurai, hca, tower, candidate };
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

describe('Japanese champion-arbalester imperial formation candidate', () => {
  it('locks the four-route order, exact fields and candidate-only fourth route', () => {
    const { entry, samurai, hca, tower, candidate } = requireJapanese();
    expect(entry.routes.map((route) => route.id)).toEqual([
      'japanese-samurai-light-cavalry',
      'japanese-halberdier-hca-trebuchet',
      'japanese-arbalester-tower',
      'japanese-champion-arbalester',
      'japanese-feudal-men-at-arms',
      'japanese-castle-long-swordsmen',
    ]);
    expect(samurai).toEqual({
      id: SAMURAI_ID,
      title: '精锐日本武士＋轻型骑兵＋巨投',
      age: 4,
      units: { core: [560, 546, 331] },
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
      weakness: '纯野战研究费高达8815，成型速度明显慢于武士＋轻骑',

      playbook: 'imperial-main-force',
      when: '有枪线、已养骑射且有空间才升长戟配重骑射。巨投拆防另占城堡，不挤占日本武士。城堡忙时冠军配劲弩仍是候选。',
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
    expect(candidate).toEqual({
      id: CANDIDATE_ID,
      title: CANDIDATE_TITLE,
      age: 4,
      units: { core: [567, 492] },
      weakness: CANDIDATE_WEAKNESS,
      candidate: true,

      playbook: 'imperial-main-force',
      reviewIssue: 2109,
    });
    expect([CANDIDATE_TITLE, CANDIDATE_WEAKNESS].map((text) => text.length)).toEqual([12, 47]);
    expect([candidate.units.choices, candidate.techs, candidate.buildings]).toEqual([undefined, undefined, undefined]);
    expect(entry.routes.map((route) => route.candidate === true)).toEqual([false, false, false, true, false, false]);
    expectCanonicalDigest([samurai, hca, tower], 'c60638b21cce2c26bafe227a7a57639cbb94ad68a972f34747c748b21b211c07');
  });

  it('projects the candidate as a two-unit imperial mix without choices, towers or trebuchets', async () => {
    const { candidate } = await requireViews();
    expect([candidate.unavailable, candidate.candidate, candidate.ageLabel]).toEqual([false, true, '帝王时代']);
    expect(candidate.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    expect(candidate.coreUnits.map((item) => [item.id, item.zh, item.href])).toEqual([
      [567, '冠军剑士', '/unit/567?civ=Japanese'],
      [492, '劲弩手', '/unit/492?civ=Japanese'],
    ]);
    expect(candidate.choiceGroups).toEqual([]);
    expect(candidate.supportEntities).toEqual([]);
    const input = mixedInput(candidate);
    expect(input.a).toMatchObject({
      civ: 'Japanese',
      age: '4',
      techs: CANDIDATE_DUEL_TECHS,
      rows: [
        { uid: '567', qty: '10' },
        { uid: '492', qty: '10' },
      ],
    });
    expect(input.a.rows.map((row) => row.uid).filter((uid) => ['331', '484', '235'].includes(uid))).toEqual([]);
    expect(input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_TECHS, rows: FRANKS_ROWS });
    expect(candidate.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=567%3A12%3A1%2C492%3A87%3A1');
    expect(productionConfig(candidate)).toMatchObject({
      civ: 'Japanese',
      age: 4,
      techs: [],
      rows: [
        { unit: 567, building: 12, count: '1' },
        { unit: 492, building: 87, count: '1' },
      ],
    });
    expect(candidate.productionHref).not.toContain('331');
  });

  it('keeps the first three route combat and production projections unchanged', async () => {
    const { samurai, hca, tower } = await requireViews();
    expect(mixedInput(samurai).a).toMatchObject({
      civ: 'Japanese',
      age: '4',
      techs: SAMURAI_DUEL_TECHS,
      rows: [
        { uid: '560', qty: '10' },
        { uid: '546', qty: '10' },
      ],
    });
    expect(samurai.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=560%3A82%3A1%2C546%3A101%3A1%2C331%3A82%3A1');
    expect(mixedInput(hca).a).toMatchObject({
      civ: 'Japanese',
      age: '4',
      techs: HCA_DUEL_TECHS,
      rows: [
        { uid: '359', qty: '10' },
        { uid: '474', qty: '10' },
      ],
    });
    expect(hca.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C474%3A87%3A1%2C331%3A82%3A1');
    expect(mixedInput(tower).a).toMatchObject({
      civ: 'Japanese',
      age: '4',
      techs: TOWER_DUEL_TECHS,
      rows: [
        { uid: '492', qty: '10' },
        { uid: '546', qty: '10' },
      ],
    });
    expect(tower.supportEntities.map((item) => [item.kind, item.id])).toEqual([
      ['building', 235],
      ['tech', 484],
    ]);
    expect(tower.productionHref).toBe('/production?civ=Japanese&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C546%3A101%3A1');
  });
});
