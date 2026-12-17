import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const HOLD_WEAKNESS = '无劲弩、火枪、手推炮、重骑与游侠。重型投石车自动交战极易误伤前排约姆斯，须控火或拉距。重骑压线且城堡忙时兵营可暂补长戟';
const MOBILE_WEAKNESS = '重装骑马弩怕重骑、强弓和精锐掷矛，靠约姆斯护住前排。重骑压线且城堡忙时，可从兵营临时补长戟拦骑';
const HOLD_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '377', '437', '602', '1483'];
const MOBILE_DUEL_TECHS = ['39', '47', '67', '68', '74', '75', '76', '77', '199', '200', '201', '211', '212', '215', '219', '435', '437', '602', '1452'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const FORBIDDEN_TERMS = ['异教', '信念', '贸易', '商路', '队友', '团战', '同盟', '盟友', '团队', '2v2', '3v3', '4v4'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requireDanesRoutes() {
  const danes = civFormationContent.find((entry) => entry.civ === 'Danes');
  const [hold, mobile] = legacyFormationRoutes(danes?.routes ?? []);
  if (!danes || !hold || !mobile) throw new Error('missing Danes formation routes');
  return { danes, hold, mobile };
}

async function requireDanesViews() {
  const { danes } = requireDanesRoutes();
  const [holdView, mobileView] = await projectFormationRoutes('Danes', legacyFormationRoutes(danes.routes), catalog);
  if (!holdView?.duelHref || !holdView.productionHref || !mobileView?.duelHref || !mobileView.productionHref) {
    throw new Error('missing Danes formation projection links');
  }
  return { holdView, mobileView };
}

function expectDanesDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Danes');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('359');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectDanesProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Danes');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(359);
  expect(decoded.config.rows.map((row) => row.building)).not.toContain(12);
}

describe('Danes formation castle-pressure guidance', () => {
  it('locks route order and unchanged formation structure', () => {
    const { danes, hold, mobile } = requireDanesRoutes();
    expect(danes.routes.map((route) => route.id)).toEqual([
      'danes-jomsviking-so-skirmisher',
      'danes-hmc-jomsviking-ram',
      'danes-halberdier-so-skirmisher',
      'danes-jomsviking-skirmisher',
      'danes-halberdier-skirmisher-zero-gold',
      'danes-feudal-men-at-arms',
      'danes-castle-long-swordsmen',
    ]);
    const [balancedMain, balancedParallel, low] = danes.routes.slice(2, 5) as [CivFormationRoute, CivFormationRoute, CivFormationRoute];
    expect([balancedMain.goldTier, balancedMain.units, balancedMain.techs, balancedMain.reviewIssue, balancedMain.choiceGoldTiers]).toEqual(['balanced', { core: [359, 588, 6] }, [1484, 1483], 2355, undefined]);
    expect([balancedParallel.goldTier, balancedParallel.units, balancedParallel.techs, balancedParallel.reviewIssue, balancedParallel.choiceGoldTiers]).toEqual(['balanced', { core: [2712, 6] }, [1484], 2355, undefined]);
    expect([low.goldTier, low.units, low.techs, low.reviewIssue, low.choiceGoldTiers]).toEqual(['low', { core: [359, 6] }, [1484], 2355, undefined]);
    expect(hold).toMatchObject({
      id: 'danes-jomsviking-so-skirmisher',
      title: '精锐约姆斯维京＋北方人之怒重型投石车＋精锐掷矛手',
      age: 4,

      playbook: 'imperial-main-force',
      when: '保留前期轻投，逐级升重投，约姆斯维京要城堡能续，精矛防弓。北方人之怒另研，近战贴住先停火，城堡忙可补长戟。',
    });
    expect(hold.units).toEqual({ core: [2712, 588, 6] });
    expect(mobile).toMatchObject({
      id: 'danes-hmc-jomsviking-ram',
      title: '全科满配重装骑马弩兵＋精锐约姆斯维京',
      age: 4,

      playbook: 'imperial-main-force',
      reviewIssue: 2144,
    });
    expect(mobile.units).toEqual({ core: [2701, 2712] });
    expect([hold.techs, hold.buildings, hold.candidate, mobile.techs, mobile.buildings, mobile.candidate]).toEqual([[1484, 1483], undefined, undefined, [1484], undefined, undefined]);
  });

  it('locks the final 59/47-character weakness copy', () => {
    const { hold, mobile } = requireDanesRoutes();
    expect(hold.weakness).toBe(HOLD_WEAKNESS);
    expect(mobile.weakness).toBe(MOBILE_WEAKNESS);
    expect(HOLD_WEAKNESS).toHaveLength(59);
    expect(MOBILE_WEAKNESS).toHaveLength(47);
    for (const text of [HOLD_WEAKNESS, MOBILE_WEAKNESS]) {
      expect([text.includes('/'), text.includes('+')]).toEqual([false, false]);
      expect(FORBIDDEN_TERMS.filter((term) => text.includes(term))).toEqual([]);
    }
  });

  it('projects entity links with no explicit support entities', async () => {
    const { holdView, mobileView } = await requireDanesViews();
    expect([holdView.unavailable, mobileView.unavailable]).toEqual([false, false]);
    expect([holdView.ageLabel, mobileView.ageLabel]).toEqual(['帝王时代', '帝王时代']);
    expect([holdView.candidate, mobileView.candidate]).toEqual([false, false]);
    expect(holdView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2712, zh: '精锐约姆斯维京', href: '/unit/2712?civ=Danes' },
      { id: 588, zh: '重型投石车', href: '/unit/588?civ=Danes' },
      { id: 6, zh: '精锐掷矛手', href: '/unit/6?civ=Danes' },
    ]);
    expect(mobileView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 2701, zh: '重装骑马弩兵', href: '/unit/2701?civ=Danes' },
      { id: 2712, zh: '精锐约姆斯维京', href: '/unit/2712?civ=Danes' },
    ]);
    expect(holdView.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([
      { id: 1484, kind: 'tech', zh: '哈马思克', href: '/tech/1484?civ=Danes' },
      { id: 1483, kind: 'tech', zh: '北方人之怒', href: '/tech/1483?civ=Danes' },
    ]);
    expect(mobileView.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href }))).toEqual([{ id: 1484, kind: 'tech', zh: '哈马思克', href: '/tech/1484?civ=Danes' }]);
  });

  it('keeps mixed duel projections on preset combat techs without adding halberdiers', async () => {
    const { holdView, mobileView } = await requireDanesViews();
    expectDanesDuel(holdView, HOLD_DUEL_TECHS, [
      { uid: '2712', qty: '10' },
      { uid: '588', qty: '10' },
      { uid: '6', qty: '10' },
    ]);
    expectDanesDuel(mobileView, MOBILE_DUEL_TECHS, [
      { uid: '2701', qty: '10' },
      { uid: '2712', qty: '10' },
    ]);
  });

  it('keeps production projections on existing military buildings without barracks halberdiers', async () => {
    const { holdView, mobileView } = await requireDanesViews();
    expectDanesProduction(holdView, '/production?civ=Danes&age=4&walk=3&farm=1&techs=&rows=2712%3A82%3A1%2C588%3A49%3A1%2C6%3A87%3A1', [
      { unit: 2712, building: 82, count: '1' },
      { unit: 588, building: 49, count: '1' },
      { unit: 6, building: 87, count: '1' },
    ]);
    expectDanesProduction(mobileView, '/production?civ=Danes&age=4&walk=3&farm=1&techs=&rows=2701%3A87%3A1%2C2712%3A82%3A1', [
      { unit: 2701, building: 87, count: '1' },
      { unit: 2712, building: 82, count: '1' },
    ]);
  });
});
