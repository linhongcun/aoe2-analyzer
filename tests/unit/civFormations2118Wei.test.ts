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

const HEAVY_SCORPION_ID = 'wei-heavy-cavalry-heavy-scorpion';
const LIMITED_GOLD_ID = 'wei-heavy-cavalry-elite-skirmisher';
const ZERO_GOLD_ID = 'wei-hussar-elite-skirmisher';
const XIANBEI_ID = 'wei-hussar-xianbei';
const HEAVY_SCORPION_WEAKNESS = '双金升级贵，配曹操须护住他保光环。重骑压线且金紧，可让长戟接替整排骑兵。弩炮仍耗金，更费木和人口，部分换防待验';
const LIMITED_GOLD_WEAKNESS = '单金前排持续战损难补，成型前怕强弓与重骑压迫';
const ZERO_GOLD_WEAKNESS = '免金残局输出有限，只能牵制控图，不能硬接满金主力';
const XIANBEI_WEAKNESS = '鲜卑充能多箭后期输出上限有限，帝王配曹操光环可大幅减损但严防暴毙，终局仍须转重骑与弩炮';
const HEAVY_SCORPION_A_TECHS = ['39', '47', '67', '68', '75', '81', '82', '435', '1062'];
const SKIRMISH_A_TECHS = ['39', '47', '67', '68', '75', '81', '82', '199', '200', '201', '211', '212', '219', '435', '437', '1062'];
const XIANBEI_A_TECHS = ['39', '67', '68', '81', '82', '199', '200', '211', '212', '435', '437'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_CASTLE_TECHS = ['39', '67', '68', '81', '82', '199', '200', '211', '212'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireWei() {
  const wei = civFormationContent.find((entry) => entry.civ === 'Wei');
  const [heavyScorpion, limitedGold, zeroGold, xianbei] = legacyFormationRoutes(wei?.routes ?? []);
  if (!wei || !heavyScorpion || !limitedGold || !zeroGold || !xianbei) throw new Error('missing Wei formation routes');
  return { wei, heavyScorpion, limitedGold, zeroGold, xianbei };
}

async function requireViews() {
  const { wei } = requireWei();
  const [heavyScorpion, limitedGold, zeroGold, xianbei] = await projectFormationRoutes('Wei', legacyFormationRoutes(wei.routes), catalog);
  if (
    !heavyScorpion?.duelHref ||
    !heavyScorpion.productionHref ||
    !limitedGold?.duelHref ||
    !limitedGold.productionHref ||
    !zeroGold?.duelHref ||
    !zeroGold.productionHref ||
    !xianbei?.duelHref ||
    !xianbei.productionHref
  ) {
    throw new Error('missing Wei formation projection links');
  }
  return { heavyScorpion, limitedGold, zeroGold, xianbei };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[], age: number): void {
  expect(view.productionHref).toBe(href);
  const params = paramsOf(href);
  expect(params.get('techs')).toBe('');
  const decoded = decodeProduction(`?${params.toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Wei', age, walk: 3, farm: 1, techs: [] });
  expect(decoded.config.rows).toEqual(rows);
}

function expectMixedDuel(
  view: FormationRouteView,
  techs: string[],
  rows: { uid: string; qty: string }[],
  opponentTechs: string[],
  opponentRows: { uid: string; qty: string }[],
): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Wei');
  expect(decoded.input.a.age).toBe(view.route.age === 3 ? '3' : '4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: decoded.input.a.age, techs: opponentTechs, rows: opponentRows });
}

describe('Wei heavy cavalry heavy scorpion weakness update', () => {
  it('locks four-route order, exact first-route copy and byte-identical unchanged second through fourth routes', () => {
    const { wei, heavyScorpion, limitedGold, zeroGold, xianbei } = requireWei();
    expect(wei.routes.map((route) => route.id)).toEqual([
      'wei-heavy-cavalry-heavy-scorpion',
      'wei-heavy-cavalry-elite-skirmisher',
      'wei-hussar-elite-skirmisher',
      'wei-hussar-xianbei',
      'wei-feudal-scouts',
    ]);
    expect(wei.routes.map((route) => route.age)).toEqual([4, 4, 4, 3, 2]);
    expect(wei.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(heavyScorpion.id).toBe(HEAVY_SCORPION_ID);
    expect(heavyScorpion.title).toBe('帝王正面输出');
    expect(heavyScorpion.age).toBe(4);
    expect(heavyScorpion.units).toEqual({ core: [1946, 542] });
    expect(heavyScorpion.weakness).toBe(HEAVY_SCORPION_WEAKNESS);
    expect(HEAVY_SCORPION_WEAKNESS).toHaveLength(55);
    expect(formationWeaknessLock[HEAVY_SCORPION_ID]).toBe(HEAVY_SCORPION_WEAKNESS);
    expect(formationWeaknessLock[XIANBEI_ID]).toBe(XIANBEI_WEAKNESS);
    expect('choices' in heavyScorpion.units).toBe(false);
    expect(JSON.stringify(limitedGold)).toBe(
      JSON.stringify({
        id: LIMITED_GOLD_ID,
        title: '帝王有限金拉锯',
        age: 4,
        units: { core: [1946, 6] },
        weakness: LIMITED_GOLD_WEAKNESS,
        playbook: 'imperial-main-force',
        reviewIssue: 2118,
        goldTier: 'balanced',
}),
    );
    expect(JSON.stringify(zeroGold)).toBe(
      JSON.stringify({
        id: ZERO_GOLD_ID,
        title: '帝王断金残局',
        age: 4,
        units: { core: [441, 6] },
        weakness: ZERO_GOLD_WEAKNESS,
        playbook: 'imperial-main-force',
        reviewIssue: 2118,
        goldTier: 'low',
}),
    );
    expect(JSON.stringify(xianbei)).toBe(
      JSON.stringify({
        id: XIANBEI_ID,
        title: '鲜卑过渡',
        age: 3,
        units: { core: [546, 1952] },
        weakness: XIANBEI_WEAKNESS,
        playbook: 'castle-ca',
        when: '轻骑掩护鲜卑，先给蓄力留空间。敌方不让拉扯就减鲜卑转黑光铠骑兵，预留弩炮木金，别把一次爆发算成长时输出。',
        next: '到帝王时代后，轻型骑兵可续升翼骑兵，鲜卑掠骑兵按战局减补；空间不足时改走更稳定的正面组合。',
      }),
    );
  });

  it('locks first-route entity links and exact mixed PK plus empty-tech production defaults', async () => {
    const { heavyScorpion } = await requireViews();
    expect([heavyScorpion.unavailable, heavyScorpion.ageLabel, heavyScorpion.candidate]).toEqual([false, '帝王时代', false]);
    expect(heavyScorpion.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 1946, zh: '重装黑光铠骑兵', href: '/unit/1946?civ=Wei' },
      { id: 542, zh: '重型弩炮', href: '/unit/542?civ=Wei' },
    ]);
    expect(heavyScorpion.choiceGroups).toEqual([]);
    expect(heavyScorpion.supportEntities).toEqual([]);
    expect(heavyScorpion.actionHint).toBe('按本文明与当前时代带入主力混编 PK 与持续生产。');
    expectMixedDuel(
      heavyScorpion,
      HEAVY_SCORPION_A_TECHS,
      [
        { uid: '1946', qty: '10' },
        { uid: '542', qty: '10' },
      ],
      FRANKS_IMPERIAL_TECHS,
      [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    );
    expectProduction(
      heavyScorpion,
      '/production?civ=Wei&age=4&walk=3&farm=1&techs=&rows=1946%3A101%3A1%2C542%3A49%3A1',
      [
        { unit: 1946, building: 101, count: '1' },
        { unit: 542, building: 49, count: '1' },
      ],
      4,
    );
  });

  it('keeps the second, third and castle-age fourth route projections byte-identical to their established defaults', async () => {
    const { limitedGold, zeroGold, xianbei } = await requireViews();
    expectMixedDuel(
      limitedGold,
      SKIRMISH_A_TECHS,
      [
        { uid: '1946', qty: '10' },
        { uid: '6', qty: '10' },
      ],
      FRANKS_IMPERIAL_TECHS,
      [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    );
    expectProduction(
      limitedGold,
      '/production?civ=Wei&age=4&walk=3&farm=1&techs=&rows=1946%3A101%3A1%2C6%3A87%3A1',
      [
        { unit: 1946, building: 101, count: '1' },
        { unit: 6, building: 87, count: '1' },
      ],
      4,
    );
    expectMixedDuel(
      zeroGold,
      SKIRMISH_A_TECHS,
      [
        { uid: '441', qty: '10' },
        { uid: '6', qty: '10' },
      ],
      FRANKS_IMPERIAL_TECHS,
      [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    );
    expectProduction(
      zeroGold,
      '/production?civ=Wei&age=4&walk=3&farm=1&techs=&rows=441%3A101%3A1%2C6%3A87%3A1',
      [
        { unit: 441, building: 101, count: '1' },
        { unit: 6, building: 87, count: '1' },
      ],
      4,
    );
    expectMixedDuel(
      xianbei,
      XIANBEI_A_TECHS,
      [
        { uid: '546', qty: '10' },
        { uid: '1952', qty: '10' },
      ],
      FRANKS_CASTLE_TECHS,
      [
        { uid: '38', qty: '10' },
        { uid: '24', qty: '10' },
      ],
    );
    expectProduction(
      xianbei,
      '/production?civ=Wei&age=3&walk=3&farm=1&techs=&rows=546%3A101%3A1%2C1952%3A87%3A1',
      [
        { unit: 546, building: 101, count: '1' },
        { unit: 1952, building: 87, count: '1' },
      ],
      3,
    );
  });
});
