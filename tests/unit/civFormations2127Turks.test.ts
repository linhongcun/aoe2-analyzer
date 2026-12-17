import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { formationWeaknessLock } from './civFormationsWeaknessLocks';
import { legacyFormationRoutes } from './legacyFormations';

const HANDCANNON_ID = 'turks-hussar-handcannon';
const SIPAHI_ID = 'turks-sipahi-cav-archer-field';
const EXISTING_ID = 'turks-existing-line-choice';
const HANDCANNON_WEAKNESS = '游侠配掷矛，金足可换重装骆驼护火枪，每名多60金。纯重骑须重估前排数量。遇长戟护弓，有退路可用已有西帕希骑射';
const SIPAHI_WEAKNESS = '骑射成型依赖前期靶场、马厩科技与城堡研究西帕希骑兵';
const EXISTING_WEAKNESS = '只适合延续已有火枪或骑射残编，从零双铺会因科技和黄金投入过高而拖延';
const HANDCANNON_A_TECHS = ['10', '39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '435'];
const SIPAHI_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '219', '435', '436', '437', '491'];
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const DEFAULT_SIDE: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireTurks() {
  const turks = civFormationContent.find((entry) => entry.civ === 'Turks');
  const [handcannon, sipahi, existing] = legacyFormationRoutes(turks?.routes ?? []);
  if (!turks || !handcannon || !sipahi || !existing) throw new Error('missing Turks formation routes');
  return { turks, handcannon, sipahi, existing };
}

async function requireViews() {
  const { turks } = requireTurks();
  const [handcannon, sipahi, existing] = await projectFormationRoutes('Turks', legacyFormationRoutes(turks.routes), catalog);
  if (!handcannon?.duelHref || !handcannon.productionHref || !sipahi?.duelHref || !sipahi.productionHref || !existing?.duelHref || !existing.productionHref) {
    throw new Error('missing Turks formation projection links');
  }
  return { handcannon, sipahi, existing };
}

function paramsOf(href: string): URLSearchParams {
  return new URL(`https://test.local${href}`).searchParams;
}

function expectMixedDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  const decoded = decodeMixedDuel(paramsOf(view.duelHref!));
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  expect(decoded.input.a.civ).toBe('Turks');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b).toMatchObject({
    civ: 'Franks',
    age: '4',
    techs: FRANKS_IMPERIAL_TECHS,
    rows: [
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ],
  });
}

function expectProduction(view: FormationRouteView, href: string, techs: number[], rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(`?${paramsOf(href).toString()}`);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Turks', age: 4, walk: 3, farm: 1, techs });
  expect(decoded.config.rows).toEqual(rows);
}

describe('Turks hussar handcannon weakness update', () => {
  it('locks three-route order and every route field by field', () => {
    const { turks, handcannon, sipahi, existing } = requireTurks();
    expect(turks.routes.map((route) => route.id)).toEqual([
      'turks-hussar-handcannon',
      'turks-sipahi-cav-archer-field',
      'turks-existing-line-choice',
      'turks-heavy-camel-handcannon-bbc',
      'turks-feudal-scouts',
      'turks-castle-lightcav-cavalry-archers',
    ]);
    expect(turks.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(handcannon).toEqual({
      id: HANDCANNON_ID,
      title: '翼骑兵＋火枪手＋手推炮',
      age: 4,
      units: { core: [441, 5, 36] },
      weakness: HANDCANNON_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '已有火枪留住，翼骑挡侧，手推炮按推进开。游侠配掷矛且金够才换重装骆驼；长戟护弓时有退路才用已有西帕希骑射。',
      goldTier: 'balanced',
    });
    expect(sipahi).toEqual({
      id: SIPAHI_ID,
      title: '西帕希重装骑射手＋翼骑兵',
      age: 4,
      units: { core: [474, 441] },
      weakness: SIPAHI_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2127,
      goldTier: 'balanced',
    });
    expect(existing).toEqual({
      id: EXISTING_ID,
      title: '已有基础的选择：重装骑射手或精锐苏丹亲兵',
      age: 4,
      units: { core: [], choices: [[474], [557]] },
      weakness: EXISTING_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2127,
      goldTier: 'balanced',
    });
    expect(turks.routes.find((route) => route.id === 'turks-heavy-camel-handcannon-bbc')).toEqual({
      id: 'turks-heavy-camel-handcannon-bbc',
      title: '重装骆驼兵＋火枪手＋手推炮',
      age: 4,
      units: { core: [330, 5, 36] },
      weakness: '双金高耗；近战接敌须手控手推炮点后排，防自动友伤',
      playbook: 'imperial-main-force',
      when: '对重骑＋掷矛且金足窗口启用，严格重装骆驼在前承伤；开阔地已走西帕希可平行升档。',
      reviewIssue: 2344,
      goldTier: 'high',
    });
    expect(HANDCANNON_WEAKNESS).toHaveLength(54);
    expect(formationWeaknessLock[HANDCANNON_ID]).toBe(HANDCANNON_WEAKNESS);
  });

  it('locks formal presentation facts and the pure-choice third card entity order', async () => {
    const { handcannon, sipahi, existing } = await requireViews();
    for (const view of [handcannon, sipahi, existing]) expect([view.unavailable, view.ageLabel, view.candidate]).toEqual([false, '帝王时代', false]);
    expect(handcannon.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Turks' },
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Turks' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Turks' },
    ]);
    expect(sipahi.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 474, zh: '重装骑射手', href: '/unit/474?civ=Turks' },
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Turks' },
    ]);
    expect(existing.coreUnits).toEqual([]);
    expect(existing.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 474, zh: '重装骑射手', href: '/unit/474?civ=Turks' }],
      [{ id: 557, zh: '精锐苏丹亲兵', href: '/unit/557?civ=Turks' }],
    ]);
    expect([handcannon.supportEntities, sipahi.supportEntities, existing.supportEntities]).toEqual([[], [], []]);
    expect(existing.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes the first card mixed duel and chemistry production exactly', async () => {
    const { handcannon } = await requireViews();
    expectMixedDuel(handcannon, HANDCANNON_A_TECHS, [
      { uid: '441', qty: '10' },
      { uid: '5', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expectProduction(
      handcannon,
      '/production?civ=Turks&age=4&walk=3&farm=1&techs=47&rows=441%3A101%3A1%2C5%3A87%3A1%2C36%3A49%3A1',
      [47],
      [
        { unit: 441, building: 101, count: '1' },
        { unit: 5, building: 87, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ],
    );
  });

  it('keeps the unchanged sipahi neighbor projection exact', async () => {
    const { sipahi } = await requireViews();
    expectMixedDuel(sipahi, SIPAHI_A_TECHS, [
      { uid: '474', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    expectProduction(
      sipahi,
      '/production?civ=Turks&age=4&walk=3&farm=1&techs=&rows=474%3A87%3A1%2C441%3A101%3A1',
      [],
      [
        { unit: 474, building: 87, count: '1' },
        { unit: 441, building: 101, count: '1' },
      ],
    );
  });

  it('keeps the third card as a default heavy-cavalry-archer single-unit projection without janissaries', async () => {
    const { existing } = await requireViews();
    const params = paramsOf(existing.duelHref!);
    expect(params.get('m')).toBe('r');
    expect(parseSide(params.get('a'), DEFAULT_SIDE)).toEqual({ uid: 474, civ: 'Turks', age: 4, ageSet: true, techs: 'f' });
    expect(parseSide(params.get('b'), DEFAULT_SIDE)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
    expect(existing.duelHref).not.toContain('557');
    expect(existing.productionHref).not.toContain('557');
    expectProduction(existing, '/production?civ=Turks&age=4&walk=3&farm=1&techs=&rows=474%3A87%3A1', [], [{ unit: 474, building: 87, count: '1' }]);
  });

  it('decodes the new heavy-camel high tier in strict row order with chemistry production', async () => {
    const { turks } = requireTurks();
    const route = turks.routes.find((item) => item.id === 'turks-heavy-camel-handcannon-bbc')!;
    const [view] = await projectFormationRoutes('Turks', [route], catalog);
    if (!view?.duelHref || !view.productionHref) throw new Error('missing Turks high-tier projection links');
    expectMixedDuel(view, HANDCANNON_A_TECHS, [
      { uid: '330', qty: '10' },
      { uid: '5', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expectProduction(
      view,
      '/production?civ=Turks&age=4&walk=3&farm=1&techs=47&rows=330%3A101%3A1%2C5%3A87%3A1%2C36%3A49%3A1',
      [47],
      [
        { unit: 330, building: 101, count: '1' },
        { unit: 5, building: 87, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ],
    );
  });
});
