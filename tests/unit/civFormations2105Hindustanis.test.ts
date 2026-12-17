import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const HANDCANNON_ID = 'hindustani-handcannon-hussar';
const CAMEL_GHULAM_ID = 'hindustani-camel-ghulam-field';
const ESCORT_ID = 'hindustani-ghulam-escort';
const ESCORT_TITLE = '精锐古拉姆配火枪手或帝王骆驼兵';
const ESCORT_WEAKNESS = '城堡要能补兵，两路都耗双金。长戟护弓时配火枪，重骑护弓时换帝王骆驼，遇冠军护弓别硬接。';
const HANDCANNON_WEAKNESS = '火枪与翼骑同耗食物受经济与金流制约；翼骑前排怕强步兵＋劲弩混编正面绞杀，火枪射速慢须防崩线';
const CAMEL_GHULAM_WEAKNESS = '精锐古拉姆依赖城堡产能且缺步兵钢甲，忌与冠军剑士等强近战步兵硬拼';
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const HANDCANNON_A_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '377', '435', '507'];
const ESCORT_A_TECHS = ['67', '68', '74', '75', '76', '211', '212', '215', '219', '507', '602'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

const BASELINE_ROUTES: CivFormationRoute[] = [
  {
    id: HANDCANNON_ID,
    title: '火枪手＋翼骑兵＋手推炮',
    age: 4,
    units: { core: [5, 441, 36] },
    techs: [507],
    weakness: HANDCANNON_WEAKNESS,

    playbook: 'imperial-main-force',
    when: '骑压减轻再从骆驼转翼骑掩护火枪，炮按需。遇长戟护弓有城堡可试古拉姆配火枪，换重骑护弓才改帝王骆驼，双金吃紧就停新线。',
    goldTier: 'balanced',
  },
  {
    id: CAMEL_GHULAM_ID,
    title: '帝王骆驼兵／精锐古拉姆',
    age: 4,
    units: { core: [], choices: [[207], [1749]] },
    weakness: CAMEL_GHULAM_WEAKNESS,

    playbook: 'imperial-main-force',
    reviewIssue: 2105,
    goldTier: 'balanced',
  },
];

function requireHindustanis() {
  const hindustanis = civFormationContent.find((entry) => entry.civ === 'Hindustanis');
  const [handcannon, camelGhulam, escort] = legacyFormationRoutes(hindustanis?.routes ?? []);
  if (!hindustanis || !handcannon || !camelGhulam || !escort) throw new Error('missing Hindustanis formation routes');
  return { hindustanis, handcannon, camelGhulam, escort };
}

async function requireViews() {
  const { hindustanis } = requireHindustanis();
  const [handcannon, camelGhulam, escort] = await projectFormationRoutes('Hindustanis', legacyFormationRoutes(hindustanis.routes), catalog);
  if (
    !handcannon?.duelHref ||
    !handcannon.productionHref ||
    !camelGhulam?.duelHref ||
    !camelGhulam.productionHref ||
    !escort?.duelHref ||
    !escort.productionHref
  ) {
    throw new Error('missing Hindustanis formation projection links');
  }
  return { handcannon, camelGhulam, escort };
}

function decodeMixed(view: FormationRouteView) {
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  return decoded;
}

function expectProduction(view: FormationRouteView, href: string, techs: number[], rows: { unit: number; building: number; count: string }[]) {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Hindustanis', age: 4, walk: 3, farm: 1, techs, rows });
}

describe('Hindustanis ghulam escort formation', () => {
  it('locks exact three-route order, zero candidates, full deep equality of the first two routes and the appended route field by field', () => {
    const { hindustanis, handcannon, camelGhulam, escort } = requireHindustanis();
    expect(hindustanis.routes.map((route) => route.id)).toEqual([
      'hindustani-handcannon-hussar',
      'hindustani-camel-ghulam-field',
      'hindustani-ghulam-escort',
      'hindustanis-pikeman-trash-zero-gold',
      'hindustanis-feudal-scouts',
      'hindustanis-castle-camels',
    ]);
    expect(hindustanis.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(handcannon).toEqual(BASELINE_ROUTES[0]);
    expect(camelGhulam).toEqual(BASELINE_ROUTES[1]);
    expect(escort).toEqual({
      id: ESCORT_ID,
      title: ESCORT_TITLE,
      age: 4,
      units: { core: [1749], choices: [[5], [207]] },
      weakness: ESCORT_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2105,
      goldTier: 'high',
});
    expect([ESCORT_TITLE.length, ESCORT_WEAKNESS.length]).toEqual([15, 43]);
    expect('candidate' in escort).toBe(false);
    expect('buildings' in escort).toBe(false);
    expect('techs' in escort).toBe(false);
    const low = hindustanis.routes[3]!;
    expect([low.id, low.units, low.techs, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual(['hindustanis-pikeman-trash-zero-gold', { core: [358], choices: [[441], [6]] }, undefined, 2358, 'low', undefined]);
  });

  it('locks appended-route unit detail links and mixed-choice presentation facts', async () => {
    const { escort } = await requireViews();
    expect([escort.unavailable, escort.ageLabel, escort.candidate]).toEqual([false, '帝王时代', false]);
    expect(escort.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([{ id: 1749, zh: '精锐古拉姆', href: '/unit/1749?civ=Hindustanis' }]);
    expect(escort.choiceGroups.map((group) => group.map(({ id, zh, href }) => ({ id, zh, href })))).toEqual([
      [{ id: 5, zh: '火枪手', href: '/unit/5?civ=Hindustanis' }],
      [{ id: 207, zh: '帝王骆驼兵', href: '/unit/207?civ=Hindustanis' }],
    ]);
    expect(escort.supportEntities).toEqual([]);
    const hrefs = [...escort.coreUnits, ...escort.choiceGroups.flat()].map((entity) => entity.href);
    expect(hrefs).toEqual(['/unit/1749?civ=Hindustanis', '/unit/5?civ=Hindustanis', '/unit/207?civ=Hindustanis']);
    expect(hrefs.every((href) => href.includes('?civ=Hindustanis'))).toBe(true);
    expect(escort.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');
  });

  it('decodes route one as handcannon,hussar and bombard-cannon mixed duel plus chemistry production', async () => {
    const { handcannon } = await requireViews();
    expect(handcannon.supportEntities).toEqual([{ id: 507, kind: 'tech', zh: '印度火铳', href: '/tech/507?civ=Hindustanis', unavailable: false }]);
    const decoded = decodeMixed(handcannon);
    expect(decoded.input.a.civ).toBe('Hindustanis');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(HANDCANNON_A_TECHS);
    expect(decoded.input.a.rows).toEqual([
      { uid: '5', qty: '10' },
      { uid: '441', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    expectProduction(
      handcannon,
      '/production?civ=Hindustanis&age=4&walk=3&farm=1&techs=47&rows=5%3A87%3A1%2C441%3A101%3A1%2C36%3A49%3A1',
      [47],
      [
        { unit: 5, building: 87, count: '1' },
        { unit: 441, building: 101, count: '1' },
        { unit: 36, building: 49, count: '1' },
      ],
    );
  });

  it('decodes route two as imperial camel equal-resources duel and one empty-tech stable row', async () => {
    const { camelGhulam } = await requireViews();
    expect(camelGhulam.duelHref).toBe('/duel?a=207.Hindustanis.4.f&b=569.Franks.4.f&m=r');
    const params = new URL(`https://test.local${camelGhulam.duelHref}`).searchParams;
    const fallback: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
    expect(params.get('m')).toBe('r');
    expect(parseSide(params.get('a'), fallback)).toEqual({ uid: 207, civ: 'Hindustanis', age: 4, ageSet: true, techs: 'f' });
    expect(parseSide(params.get('b'), fallback)).toEqual({ uid: 569, civ: 'Franks', age: 4, ageSet: true, techs: 'f' });
    expectProduction(camelGhulam, '/production?civ=Hindustanis&age=4&walk=3&farm=1&techs=&rows=207%3A101%3A1', [], [{ unit: 207, building: 101, count: '1' }]);
    expect(new URL(`https://test.local${camelGhulam.productionHref}`).searchParams.get('techs')).toBe('');
  });

  it('decodes route three as ghulam plus handcannon mixed duel without first-route units or the alternative camel', async () => {
    const { escort } = await requireViews();
    const decoded = decodeMixed(escort);
    expect(decoded.input.a.civ).toBe('Hindustanis');
    expect(decoded.input.a.age).toBe('4');
    expect(decoded.input.a.techs).toEqual(ESCORT_A_TECHS);
    expect(decoded.input.a.techs).toContain('507');
    expect(decoded.input.a.rows).toEqual([
      { uid: '1749', qty: '10' },
      { uid: '5', qty: '10' },
    ]);
    expect(decoded.input.a.rows.map((row) => [row.uid, row.qty])).toEqual([
      ['1749', '10'],
      ['5', '10'],
    ]);
    for (const excluded of ['36', '441', '207']) expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain(excluded);
    expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
    expect(decoded.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
    expectProduction(
      escort,
      '/production?civ=Hindustanis&age=4&walk=3&farm=1&techs=47&rows=1749%3A82%3A1%2C5%3A87%3A1',
      [47],
      [
        { unit: 1749, building: 82, count: '1' },
        { unit: 5, building: 87, count: '1' },
      ],
    );
  });
});
