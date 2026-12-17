import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';

const CELTS_FIRST_WEAKNESS = '无手推炮且缺护腕、扳指，阵地怕敌炮点名；重投混近战极易误伤清光己方长戟前排，须手动控火';
const catalog = { core: CORE, trees: treesJson as unknown as Trees };
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));

describe('Celts halberdier siege formation choices', () => {
  it('locks Celts route order, choice grouping, first-option projection & decoded default lineup', async () => {
    const celts = byCiv.get('Celts');
    expect(celts).toBeDefined();
    if (!celts) throw new Error('missing Celts formations');
    expect(celts.routes.map((route) => route.id)).toEqual([
      'celts-halberdier-siege-deathball',
      'celts-woad-raider-skirmisher',
      'celts-champion-siege-push',
      'celts-halberdier-skirmisher-zero-gold',
      'celts-feudal-men-at-arms',
      'celts-castle-pikeman-mangonel',
    ]);
    expect(celts.routes.map((route) => [route.age, route.candidate === true])).toEqual([
      [4, false],
      [4, false],
      [4, false],
      [4, false],
      [2, false],
      [3, false],
    ]);
    const first = celts.routes[0]!;
    const second = celts.routes[1]!;
    const high = celts.routes[2]!;
    const low = celts.routes[3]!;
    expect(first.units).toEqual({ core: [359], choices: [[588], [542]] });
    expect(formationLineup(first)).toEqual([359, 588]);
    expect(formationLineup(first)).not.toContain(542);
    expect(second.units).toEqual({ core: [534, 6] });
    expect(first.weakness).toBe(CELTS_FIRST_WEAKNESS);
    expect([high.goldTier, high.techs, high.units]).toEqual([
      'high',
      [5],
      {
        core: [],
        choices: [
          [567, 588, 542],
          [567, 548, 588],
        ],
      },
    ]);
    expect([low.goldTier, low.techs, low.units]).toEqual(['low', undefined, { core: [359, 6] }]);

    const [view] = await projectFormationRoutes('Celts', [first], catalog);
    expect(view).toBeDefined();
    if (!view) throw new Error('missing Celts projected formation');
    expect(view.unavailable).toBe(false);
    expect(view.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
    expect(view.coreUnits.map((item) => item.id)).toEqual([359]);
    expect(view.choiceGroups.map((group) => group.map((item) => item.id))).toEqual([[588], [542]]);
    expect(view.duelHref).toBeTruthy();
    expect(view.productionHref).toBeTruthy();
    if (!view.duelHref || !view.productionHref) throw new Error('missing Celts formation action href');

    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    expect(duelParams.get('m')).toBe('mix');
    const decodedDuel = decodeMixedDuel(duelParams);
    expect(decodedDuel.errors).toEqual([]);
    expect(decodedDuel.input.a).toMatchObject({ civ: 'Celts', age: '4' });
    expect(decodedDuel.input.a.rows).toEqual([
      { uid: '359', qty: '10' },
      { uid: '588', qty: '10' },
    ]);
    expect(decodedDuel.input.a.rows.map((row) => row.uid)).not.toContain('542');

    const productionSearch = new URL(`https://test.local${view.productionHref}`).search;
    expect(decodeURIComponent(productionSearch)).toBe('?civ=Celts&age=4&walk=3&farm=1&techs=&rows=359:12:1,588:49:1');
    const decodedProduction = decodeProduction(productionSearch);
    expect(decodedProduction.errors).toEqual([]);
    expect(decodedProduction.config).toMatchObject({ civ: 'Celts', age: 4, walk: 3, farm: 1, techs: [] });
    expect(decodedProduction.config.rows).toEqual([
      { unit: 359, building: 12, count: '1' },
      { unit: 588, building: 49, count: '1' },
    ]);
    expect(decodedProduction.config.rows.map((row) => row.unit)).not.toContain(542);
  });
});
