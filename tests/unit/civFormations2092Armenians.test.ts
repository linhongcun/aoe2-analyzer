import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const TARGET_ID = 'armenians-composite-bowman-infantry';
const SECOND_ID = 'armenians-fereters-champion-skirmisher';
const TARGET_TITLE = '精锐复合弓箭手＋长戟兵／费雷特斯冠军剑士';
const TARGET_WEAKNESS = '复合弓射程仅7，怕强弓，难打高抗攻城器。金紧或抗重骑用长戟，金足可换冠军。城堡研究费雷特斯给冠军加血，长戟不受益';
const SECOND_WEAKNESS = '冠军配掷矛腿短且怕被高机动作战拉扯，正面强攻高输出混编时容错较低';
const ARMENIANS_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireArmeniansRoutes() {
  const armenians = civFormationContent.find((entry) => entry.civ === 'Armenians');
  const [composite, championSkirmisher] = legacyFormationRoutes(armenians?.routes ?? []);
  if (!armenians || !composite || !championSkirmisher) throw new Error('missing Armenians formation routes');
  return { armenians, composite, championSkirmisher };
}

async function requireCompositeView() {
  const { armenians } = requireArmeniansRoutes();
  const [view] = await projectFormationRoutes('Armenians', legacyFormationRoutes(armenians.routes), catalog);
  if (!view?.duelHref || !view.productionHref) throw new Error('missing Armenians composite bowman projection links');
  return view;
}

describe('Armenians composite bowman formation choice structure', () => {
  it('locks route order, exact copy, choice structure, and the independent champion-skirmisher route', () => {
    const { armenians, composite, championSkirmisher } = requireArmeniansRoutes();
    expect(armenians.routes.map((route) => route.id)).toEqual([
      'armenians-composite-bowman-infantry',
      'armenians-fereters-champion-skirmisher',
      'armenians-halberdier-skirmisher-zero-gold',
      'armenians-feudal-men-at-arms',
      'armenians-castle-long-swordsmen',
    ]);
    expect(composite).toMatchObject({
      id: TARGET_ID,
      title: TARGET_TITLE,
      age: 4,
      playbook: 'imperial-main-force',
      when: '先保普通复合弓，城堡腾队列升精锐。骑压或已升枪选长戟，接步兵且冠军链已成再换冠军，费雷特斯只加后者。怕强弓和攻城器。',
    });
    expect(composite.units).toEqual({ core: [1802], choices: [[359], [567]] });
    expect(composite.weakness).toBe(TARGET_WEAKNESS);
    expect(TARGET_WEAKNESS).toHaveLength(56);
    expect([composite.candidate, composite.buildings, composite.techs]).toEqual([undefined, undefined, undefined]);
    expect(championSkirmisher).toEqual({
      id: SECOND_ID,
      title: '费雷特斯冠军剑士＋精锐掷矛手',
      age: 4,
      units: { core: [567, 6] },
      weakness: SECOND_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2092,
      goldTier: 'balanced',
});
  });

  it('projects unit entities in core then choice order with Armenian civ links and no support pivots', async () => {
    const view = await requireCompositeView();
    expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1802, zh: '精锐复合弓箭手', href: '/unit/1802?civ=Armenians' }]);
    expect(view.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 359, zh: '长戟兵', href: '/unit/359?civ=Armenians' }],
      [{ id: 567, zh: '冠军剑士', href: '/unit/567?civ=Armenians' }],
    ]);
    expect([...view.coreUnits, ...view.choiceGroups.flat()].map((entity) => entity.id)).toEqual([1802, 359, 567]);
    expect(view.supportEntities).toEqual([]);
    expect(view.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes default mixed duel and production links with choice 1 only, excluding champion and Fereters', async () => {
    const view = await requireCompositeView();
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a.civ).toBe('Armenians');
    expect(decodedDuel.input.a.age).toBe('4');
    expect(decodedDuel.input.a.techs).toEqual(ARMENIANS_DUEL_TECHS);
    expect(decodedDuel.input.a.techs).not.toContain('921');
    expect(decodedDuel.input.a.rows.map((row) => [row.uid, row.qty])).toEqual([
      ['1802', '10'],
      ['359', '10'],
    ]);
    expect(decodedDuel.input.a.rows.map((row) => row.uid)).not.toContain('567');

    expect(view.productionHref).toBe('/production?civ=Armenians&age=4&walk=3&farm=1&techs=&rows=1802%3A82%3A1%2C359%3A12%3A1');
    const productionParams = new URL(`https://test.local${view.productionHref}`).searchParams;
    expect([productionParams.get('civ'), productionParams.get('age'), productionParams.get('techs'), productionParams.get('rows')]).toEqual([
      'Armenians',
      '4',
      '',
      '1802:82:1,359:12:1',
    ]);
    const decodedProduction = decodeProduction(`?${productionParams.toString()}`);
    expect(decodedProduction.errors).toEqual([]);
    expect(decodedProduction.config.rows).toEqual([
      { unit: 1802, building: 82, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    expect(decodedProduction.config.rows.map((row) => row.unit)).not.toContain(567);
  });

  it('keeps the v0.211.0 default tool projection exactly equivalent', async () => {
    const { composite } = requireArmeniansRoutes();
    const legacyRoute: CivFormationRoute = { ...composite, units: { core: [1802, 359] } };
    const [[currentView], [legacyView]] = await Promise.all([
      projectFormationRoutes('Armenians', [composite], catalog),
      projectFormationRoutes('Armenians', [legacyRoute], catalog),
    ]);
    expect([currentView?.duelHref, currentView?.productionHref]).toEqual([legacyView?.duelHref, legacyView?.productionHref]);
  });
});
