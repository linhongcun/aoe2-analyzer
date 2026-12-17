import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const TARGET_ID = 'jurchens-steppe-siege-field';
const TOWER_ID = 'jurchens-fire-lancer-tower';
const CASTLE_ID = 'jurchens-castle-steppe-siege';
const TITLE = '野战前排选草原枪或铁浮屠，火药按需补';
const WEAKNESS = '开阔地可单用草原枪。先保前排数量，阵地压制再补掷弹兵或重型火箭推车。四种兵都耗金，铁浮屠的近战盾不挡远程攻击。';
const BASELINE_TITLE = '草原枪／铁浮屠配火药';
const BASELINE_WEAKNESS = '草原枪、铁浮屠、掷弹兵与火箭推车均耗金须控金流；铁浮屠近战盾对远程零格挡忌顶强弓齐射';
const TOWER_WEAKNESS = '石料紧且城堡挤占塔料，收村驻塔会停工，出塔火矛缺钢甲，翼骑绕切攻城器受护卫与地形限制';
const CASTLE_WEAKNESS = '草原枪依赖窄口与巡逻叠兵且无骑士系，严禁开阔地遭长枪包抄或吃重投溅射，双金线须控金流';
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireJurchensRoutes() {
  const jurchens = civFormationContent.find((entry) => entry.civ === 'Jurchens');
  const [field, tower, castle] = legacyFormationRoutes(jurchens?.routes ?? []);
  if (!jurchens || !field || !tower || !castle) throw new Error('missing Jurchens formation routes');
  return { jurchens, field, tower, castle };
}

async function requireJurchensViews(routes?: CivFormationRoute[]) {
  const source = routes ?? legacyFormationRoutes(requireJurchensRoutes().jurchens.routes);
  const [fieldView, towerView, castleView] = await projectFormationRoutes('Jurchens', source, catalog);
  if (
    !fieldView?.duelHref ||
    !fieldView.productionHref ||
    !towerView?.duelHref ||
    !towerView.productionHref ||
    !castleView?.duelHref ||
    !castleView.productionHref
  ) {
    throw new Error('missing Jurchens formation projection links');
  }
  return { fieldView, towerView, castleView };
}

function entitySnapshot(entity: { id: number; kind: string; zh: string; href: string; unavailable?: boolean }) {
  return { id: entity.id, kind: entity.kind, zh: entity.zh, href: entity.href, unavailable: entity.unavailable };
}

function projectionSnapshot(view: FormationRouteView) {
  return {
    unavailable: view.unavailable,
    ageLabel: view.ageLabel,
    candidate: view.candidate,
    coreUnits: view.coreUnits.map(entitySnapshot),
    choiceGroups: view.choiceGroups.map((group) => group.map(entitySnapshot)),
    supportEntities: view.supportEntities.map(entitySnapshot),
    duelHref: view.duelHref,
    productionHref: view.productionHref,
    actionHint: view.actionHint,
  };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function decodedMixed(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const decoded = decodeMixedDuel(paramsOf(view.duelHref));
  expect(decoded.errors).toEqual([]);
  return decoded;
}

describe('Jurchens imperial field formation copy and projections', () => {
  it('locks three-route order, exact target copy, pure choice structure and unchanged neighboring structures', () => {
    const { jurchens, field, tower, castle } = requireJurchensRoutes();
    expect(jurchens.routes.map((route) => route.id)).toEqual([
      'jurchens-steppe-siege-field',
      'jurchens-fire-lancer-tower',
      'jurchens-iron-pagoda-fire-lancer-steppe',
      'jurchens-halberdier-trash-zero-gold',
      'jurchens-castle-steppe-siege',
      'jurchens-feudal-scouts',
    ]);
    expect(jurchens.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    const high = jurchens.routes[2]!;
    const low = jurchens.routes[3]!;
    expect([high.goldTier, high.techs, high.units, high.reviewIssue, high.choiceGoldTiers]).toEqual(['high', undefined, { core: [], choices: [[1910, 1372], [1903, 1372]] }, 2355, undefined]);
    expect([low.goldTier, low.techs, low.units, low.reviewIssue, low.choiceGoldTiers]).toEqual(['low', undefined, { core: [359], choices: [[441], [6]] }, 2355, undefined]);
    expect(field).toEqual({
      id: TARGET_ID,
      title: TITLE,
      age: 4,
      units: { core: [], choices: [[1372], [1910]] },
      weakness: WEAKNESS,

      playbook: 'imperial-main-force',
      when: '草原枪先升精锐；已有城堡可换铁浮屠，近战盾不挡箭。要压密集阵地才把掷弹兵或重推车接回来，默认两组均不带火药。',
      goldTier: 'balanced',
});
    expect([TITLE, WEAKNESS].map((text) => text.length)).toEqual([18, 55]);
    expect(tower).toEqual({
      id: TOWER_ID,
      title: '前线大型箭塔＋精锐火矛兵＋翼骑＋攻城器',
      age: 4,
      units: { core: [1903, 441] },
      buildings: [235],
      techs: [996],
      weakness: TOWER_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2100,
      goldTier: 'balanced',
});
    expect(castle).toEqual({
      id: CASTLE_ID,
      title: '城堡草原枪兵＋提前攻城技师火箭推车／弩炮',
      age: 3,
      units: { core: [1370], choices: [[1904], [279]] },
      techs: [377],
      weakness: CASTLE_WEAKNESS,

      playbook: 'castle-siege-support',
      when: '收窄接敌面再让草原枪护火箭推车，双金不足缩攻城。弩炮是互斥后排，攻城技师可提前研。步兵多另看掷弹兵，不预设无友伤。',
    });
  });

  it('projects pure-choice entity links, no required core row and only choice one as the default lineup', async () => {
    const { field } = requireJurchensRoutes();
    const { fieldView } = await requireJurchensViews();
    expect([fieldView.unavailable, fieldView.ageLabel, fieldView.candidate]).toEqual([false, '帝王时代', false]);
    expect(fieldView.coreUnits).toEqual([]);
    expect(fieldView.choiceGroups.map((group) => group.map(entitySnapshot))).toEqual([
      [{ id: 1372, kind: 'unit', zh: '精锐草原枪兵', href: '/unit/1372?civ=Jurchens', unavailable: false }],
      [{ id: 1910, kind: 'unit', zh: '精锐铁浮屠', href: '/unit/1910?civ=Jurchens', unavailable: false }],
    ]);
    expect(fieldView.supportEntities).toEqual([]);
    expect(formationLineup(field)).toEqual([1372]);
    expect(fieldView.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the default single-resource duel as elite steppe lancer against Frankish paladin', async () => {
    const { fieldView } = await requireJurchensViews();
    expect(fieldView.duelHref).toBe('/duel?a=1372.Jurchens.4.f&b=569.Franks.4.f&m=r');
    const params = paramsOf(fieldView.duelHref!);
    expect([params.get('m'), params.get('ma'), params.get('a'), params.get('b')]).toEqual(['r', null, '1372.Jurchens.4.f', '569.Franks.4.f']);
    const fallback: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 1372, civ: 'Jurchens', age: 4, ageSet: true, techs: 'f' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
    expect([...params.keys()].filter((key) => key === 'bud')).toEqual([]);
  });

  it('decodes production as one empty-tech imperial stable row for elite steppe lancer only', async () => {
    const { fieldView } = await requireJurchensViews();
    expect(fieldView.productionHref).toBe('/production?civ=Jurchens&age=4&walk=3&farm=1&techs=&rows=1372%3A101%3A1');
    const params = paramsOf(fieldView.productionHref!);
    expect([params.get('civ'), params.get('age'), params.get('techs'), params.get('rows')]).toEqual(['Jurchens', '4', '', '1372:101:1']);
    const decoded = decodeProduction(`?${params.toString()}`);
    expect(decoded.errors).toEqual([]);
    expect(decoded.config).toMatchObject({ civ: 'Jurchens', age: 4, walk: 3, farm: 1, techs: [] });
    expect(decoded.config.rows).toEqual([{ unit: 1372, building: 101, count: '1' }]);
    expect(decoded.config.rows.map((row) => row.unit).filter((id) => [1910, 1911, 1907].includes(id))).toEqual([]);
  });

  it('keeps all three default tool projections equivalent to the prior baseline and neighboring links intact', async () => {
    const { jurchens } = requireJurchensRoutes();
    const baselineRoutes: CivFormationRoute[] = [
      {
        id: TARGET_ID,
        title: BASELINE_TITLE,
        age: 4,
        units: { core: [], choices: [[1372], [1910]] },
        weakness: BASELINE_WEAKNESS,
        playbook: 'imperial-main-force',
        when: '草原枪先升精锐；已有城堡可换铁浮屠，近战盾不挡箭。要压密集阵地才把掷弹兵或重推车接回来，默认两组均不带火药。',
      },
      {
        id: TOWER_ID,
        title: '前线大型箭塔＋精锐火矛兵＋翼骑＋攻城器',
        age: 4,
        units: { core: [1903, 441] },
        buildings: [235],
        techs: [996],
        weakness: TOWER_WEAKNESS,
        playbook: 'imperial-main-force',
        reviewIssue: 2100,
      },
      {
        id: CASTLE_ID,
        title: '城堡草原枪兵＋提前攻城技师火箭推车／弩炮',
        age: 3,
        units: { core: [1370], choices: [[1904], [279]] },
        techs: [377],
        weakness: CASTLE_WEAKNESS,

        playbook: 'castle-siege-support',
        when: '收窄接敌面再让草原枪护火箭推车，双金不足缩攻城。弩炮是互斥后排，攻城技师可提前研。步兵多另看掷弹兵，不预设无友伤。',
      },
    ];
    const [current, baseline] = await Promise.all([requireJurchensViews(legacyFormationRoutes(jurchens.routes)), requireJurchensViews(baselineRoutes)]);
    const currentViews = [current.fieldView, current.towerView, current.castleView];
    const baselineViews = [baseline.fieldView, baseline.towerView, baseline.castleView];
    expect(currentViews.map(projectionSnapshot)).toEqual(baselineViews.map(projectionSnapshot));

    expect(current.towerView.coreUnits.map(entitySnapshot)).toEqual([
      { id: 1903, kind: 'unit', zh: '精锐火矛兵', href: '/unit/1903?civ=Jurchens', unavailable: false },
      { id: 441, kind: 'unit', zh: '翼骑兵', href: '/unit/441?civ=Jurchens', unavailable: false },
    ]);
    expect(current.towerView.supportEntities.map(entitySnapshot)).toEqual([
      { id: 235, kind: 'building', zh: '大型箭塔', href: '/building/235?civ=Jurchens', unavailable: false },
      { id: 996, kind: 'tech', zh: '强化堡垒', href: '/tech/996?civ=Jurchens', unavailable: false },
    ]);
    expect(current.towerView.productionHref).toBe('/production?civ=Jurchens&age=4&walk=3&farm=1&techs=&rows=1903%3A12%3A1%2C441%3A101%3A1');
    const towerDuel = decodedMixed(current.towerView);
    expect(towerDuel.input.a).toMatchObject({
      civ: 'Jurchens',
      age: '4',
      techs: ['39', '67', '68', '74', '75', '76', '80', '81', '82', '215', '435', '602', '875'],
      rows: [
        { uid: '1903', qty: '10' },
        { uid: '441', qty: '10' },
      ],
    });
    expect(towerDuel.input.b).toMatchObject({
      civ: 'Franks',
      age: '4',
      techs: FRANKS_IMPERIAL_TECHS,
      rows: [
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ],
    });

    expect(current.castleView.coreUnits.map(entitySnapshot)).toEqual([
      { id: 1370, kind: 'unit', zh: '草原枪兵', href: '/unit/1370?civ=Jurchens', unavailable: false },
    ]);
    expect(current.castleView.choiceGroups.map((group) => group.map(entitySnapshot))).toEqual([
      [{ id: 1904, kind: 'unit', zh: '火箭推车', href: '/unit/1904?civ=Jurchens', unavailable: false }],
      [{ id: 279, kind: 'unit', zh: '弩炮', href: '/unit/279?civ=Jurchens', unavailable: false }],
    ]);
    expect(current.castleView.supportEntities.map(entitySnapshot)).toEqual([
      { id: 377, kind: 'tech', zh: '攻城技师', href: '/tech/377?civ=Jurchens', unavailable: false },
    ]);
    expect(current.castleView.productionHref).toBe('/production?civ=Jurchens&age=3&walk=3&farm=1&techs=&rows=1370%3A101%3A1%2C1904%3A49%3A1');
    const castleDuel = decodedMixed(current.castleView);
    expect(castleDuel.input.a).toMatchObject({
      civ: 'Jurchens',
      age: '3',
      techs: ['39', '67', '68', '81', '82', '377', '435'],
      rows: [
        { uid: '1370', qty: '10' },
        { uid: '1904', qty: '10' },
      ],
    });
    expect(castleDuel.input.a.rows.map((row) => row.uid)).not.toContain('279');
  });
});
