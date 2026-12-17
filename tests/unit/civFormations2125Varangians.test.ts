import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { formationLineup, projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const CIV = 'Varangians';
const JARL_ID = 'varangians-jarl-hussar-siege';
const VG_ID = 'varangians-gothikon-vg-skirmisher';
const JARL_TITLE = '精锐首领＋高血翼骑兵（混合图可接养鱼场供金）';
const VG_TITLE = '哥瑟砍精锐瓦兰吉卫队＋精锐掷矛手';
const JARL_WEAKNESS = '无冠军劲弩火枪炮重投游侠与钻井采金；混合图靠养鱼场配圣物供金须另计续建伐木工，黄金容错极薄';
const VG_WEAKNESS = '重骑压线别让掷矛挤掉前排，每补一名卫队耗45金。定期投斧须在城堡研究哥瑟砍，默认混编未选这项科技';
const JARL_TECHS = ['39', '67', '68', '75', '80', '81', '82', '435'];
const VG_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '602', '875'];
const FRANKS_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireVarangiansRoutes() {
  const varangians = civFormationContent.find((entry) => entry.civ === CIV);
  const [jarl, guard] = legacyFormationRoutes(varangians?.routes ?? []);
  if (!varangians || !jarl || !guard) throw new Error('missing Varangians formation routes');
  return { varangians, jarl, guard };
}

async function requireVarangiansViews() {
  const { varangians } = requireVarangiansRoutes();
  const views = await projectFormationRoutes(CIV, legacyFormationRoutes(varangians.routes), catalog);
  if (views.length !== 2) throw new Error('missing Varangians formation projections');
  return views as [FormationRouteView, FormationRouteView];
}

function expectMixed(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]) {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe(CIV);
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
  return decoded;
}

function expectProduction(view: FormationRouteView, rows: { unit: number; building: number; count: string }[]) {
  if (!view.productionHref) throw new Error(`missing production href for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe(CIV);
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
}

describe('Varangians gothikon guard formation weakness update', () => {
  it('locks the two formal routes and keeps the fish-trap support route byte-exact', () => {
    const { varangians, jarl, guard } = requireVarangiansRoutes();
    expect(varangians.routes.map((route) => route.id)).toEqual([
      'varangians-jarl-hussar-siege',
      'varangians-gothikon-vg-skirmisher',
      'varangians-vg-cavalier',
      'varangians-halberdier-trash-zero-gold',
      'varangians-feudal-scouts',
      'varangians-castle-knights',
    ]);
    const high = varangians.routes[2]!;
    const low = varangians.routes[3]!;
    expect([high.goldTier, high.units, high.techs, high.reviewIssue, high.choiceGoldTiers]).toEqual(['high', { core: [2704, 283] }, [1473, 1474], 2355, undefined]);
    expect([low.goldTier, low.units, low.techs, low.reviewIssue, low.choiceGoldTiers]).toEqual(['low', { core: [359], choices: [[441], [6]] }, undefined, 2355, undefined]);
    expect(jarl).toEqual({
      id: JARL_ID,
      title: JARL_TITLE,
      age: 4,
      units: { core: [2709, 441] },
      buildings: [199],
      weakness: JARL_WEAKNESS,
      playbook: 'imperial-main-force',
      reviewIssue: 2125,
      goldTier: 'balanced',
});
    expect(guard).toEqual({
      id: VG_ID,
      title: VG_TITLE,
      age: 4,
      units: { core: [2704, 6] },
      techs: [1474],
      weakness: VG_WEAKNESS,
      playbook: 'imperial-main-force',
      when: '如有瓦兰吉卫队和兵营，升精锐挡骑，精矛压弓勿挤掉前排。哥瑟砍须另研，默认混编不含，纯陆地不预支鱼场或战斗金。',
      goldTier: 'balanced',
});
    expect(VG_WEAKNESS).toHaveLength(48);
    expect(VG_WEAKNESS).not.toContain('1473');
    expect(VG_WEAKNESS).not.toContain('文德尔传承');
    expect([jarl.candidate, jarl.techs, guard.candidate, guard.buildings, guard.units.choices]).toEqual(Array(5).fill(undefined));
    expect(guard.techs).toEqual([1474]);
    expect(varangians.routes.map(formationLineup)).toEqual([[2709, 441], [2704, 6], [2704, 283], [359, 441], [448], [38]]);
  });

  it('projects jarl support fish trap and unchanged unit links', async () => {
    const [jarl, guard] = await requireVarangiansViews();
    expect([jarl.unavailable, guard.unavailable]).toEqual([false, false]);
    expect(jarl.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2709, zh: '精锐首领', href: '/unit/2709?civ=Varangians' },
      { id: 441, zh: '翼骑兵', href: '/unit/441?civ=Varangians' },
    ]);
    expect(jarl.supportEntities).toEqual([{ id: 199, kind: 'building', zh: '养鱼场', href: '/building/199?civ=Varangians', unavailable: false }]);
    expect(guard.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2704, zh: '精锐瓦兰吉卫队', href: '/unit/2704?civ=Varangians' },
      { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Varangians' },
    ]);
    expect(guard.supportEntities).toEqual([{ id: 1474, kind: 'tech', zh: '哥瑟砍', href: '/tech/1474?civ=Varangians', unavailable: false }]);
  });

  it('decodes both mixed duels and keeps gothikon unchecked by default', async () => {
    const [jarl, guard] = await requireVarangiansViews();
    expectMixed(jarl, JARL_TECHS, [
      { uid: '2709', qty: '10' },
      { uid: '441', qty: '10' },
    ]);
    const decoded = expectMixed(guard, VG_TECHS, [
      { uid: '2704', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expect(decoded.input.a.techs).not.toContain('1474');
  });

  it('decodes empty-tech production rows for both routes', async () => {
    const [jarl, guard] = await requireVarangiansViews();
    expectProduction(jarl, [
      { unit: 2709, building: 82, count: '1' },
      { unit: 441, building: 101, count: '1' },
    ]);
    expectProduction(guard, [
      { unit: 2704, building: 12, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
  });
});
