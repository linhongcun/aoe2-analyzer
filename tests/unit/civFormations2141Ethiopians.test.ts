import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const WEAKNESS = '仅长枪升级免费，长戟须付费升级，正面护弓炮。重骑常绕侧可从马厩补重装骆驼追防，城堡研究龙脉后才少受骑乘单位3点伤害';
const SIEGE_WEAKNESS = '扭绞机重投链成本高且未成型怕骑兵拉扯；大半径溅射同步放大友伤，严禁混战贴脸盲砸';
const ETHIOPIANS_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '377', '437', '602'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

describe('Ethiopians arbalester-halberdier-bbc formation', () => {
  it('locks route order, exact weakness, entity links and unchanged default tool projections', async () => {
    const ethiopians = civFormationContent.find((entry) => entry.civ === 'Ethiopians');
    const [arbalester, siege] = legacyFormationRoutes(ethiopians?.routes ?? []);
    if (!ethiopians || !arbalester || !siege) throw new Error('missing Ethiopians formation routes');
    expect(ethiopians.routes.map((route) => route.id)).toEqual([
      'ethiopians-arbalester-halberdier-bbc',
      'ethiopians-siege-onager-skirmisher',
      'ethiopians-feudal-archers',
      'ethiopians-castle-crossbow-pikemen',
    ]);
    expect(arbalester).toMatchObject({
      id: 'ethiopians-arbalester-halberdier-bbc',
      title: '高射速劲弩手＋长戟兵＋扭绞机手推炮',
      age: 4,
      units: { core: [492, 359, 36] },
      weakness: WEAKNESS,

      playbook: 'imperial-main-force',
      when: '弩群有量先升劲弩，长枪升长戟须付费，化学后按需配炮。骑常绕后再用重装骆驼，龙脉未研不计减伤。',
    });
    expect(WEAKNESS).toHaveLength(57);
    expect(siege).toMatchObject({
      id: 'ethiopians-siege-onager-skirmisher',
      title: '窄口与反高远甲切大溅射重投，按需极速弯刀反制敌炮',
      age: 4,
      units: { core: [359, 588, 6] },
      weakness: SIEGE_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2141,
    });
    expect([arbalester.techs, arbalester.buildings, arbalester.candidate, siege.techs, siege.buildings, siege.candidate]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);

    const [view, siegeView] = await projectFormationRoutes('Ethiopians', legacyFormationRoutes(ethiopians.routes), catalog);
    if (!view?.duelHref || !view.productionHref || !siegeView) throw new Error('missing Ethiopians formation projection links');
    expect([view.unavailable, siegeView.unavailable]).toEqual([false, false]);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 492, zh: '劲弩手', href: '/unit/492?civ=Ethiopians' },
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Ethiopians' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Ethiopians' },
    ]);
    expect(view.supportEntities).toEqual([]);

    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a.civ).toBe('Ethiopians');
    expect(decodedDuel.input.a.age).toBe('4');
    expect(decodedDuel.input.a.techs).toEqual(ETHIOPIANS_TECHS);
    expect(decodedDuel.input.a.rows).toEqual([
      { uid: '492', qty: '10' },
      { uid: '359', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expect(decodedDuel.input.a.rows.map((row) => row.uid)).not.toContain('330');
    expect(decodedDuel.input.a.techs).not.toContain('574');
    expect(decodedDuel.input.a.techs).not.toContain('575');
    expect(decodedDuel.input.a.buildings).toBeUndefined();
    expect(decodedDuel.input.b.civ).toBe('Franks');
    expect(decodedDuel.input.b.age).toBe('4');
    expect(decodedDuel.input.b.techs).toEqual(FRANKS_TECHS);
    expect(decodedDuel.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);

    expect(view.productionHref).toBe('/production?civ=Ethiopians&age=4&walk=3&farm=1&techs=47&rows=492%3A87%3A1%2C359%3A12%3A1%2C36%3A49%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config.civ).toBe('Ethiopians');
    expect(decodedProd.config.age).toBe(4);
    expect(decodedProd.config.walk).toBe(3);
    expect(decodedProd.config.farm).toBe(1);
    expect(decodedProd.config.techs).toEqual([47]);
    expect(decodedProd.config.rows).toEqual([
      { unit: 492, building: 87, count: '1' },
      { unit: 359, building: 12, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expect(decodedProd.config.techs).not.toContain(574);
    expect(decodedProd.config.techs).not.toContain(575);
    expect(decodedProd.config.rows.map((row) => row.unit)).not.toContain(330);
  });
});
