import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const FIRST_WEAKNESS = '罗马无重投和手推炮，重弩怕敌重投与火炮。可转罗马军配百夫长。未建城堡时，已有骑士线且有余金可补重装骑士';
const SECOND_WEAKNESS = '近战怕枪弓拉扯与分割，百夫长少时难压制。城堡队列忙时先查野战军，未研究就不计训练提速和冲锋';
const FIRST_DUEL_TECHS = ['47', '67', '68', '74', '75', '76', '215', '377', '883'];
const SECOND_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '80', '81', '82', '215', '435', '884'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FRANKS_ROWS = [
  { uid: '569', qty: '10' },
  { uid: '359', qty: '10' },
];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function expectRomansDuel(view: FormationRouteView, techs: string[], rows: { uid: string; qty: string }[]): void {
  if (!view.duelHref) throw new Error(`missing duel href for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect(decoded.errors).toEqual([]);
  expect(decoded.input.a.civ).toBe('Romans');
  expect(decoded.input.a.age).toBe('4');
  expect(decoded.input.a.techs).toEqual(techs);
  expect(decoded.input.a.rows).toEqual(rows);
  expect(decoded.input.a.rows.map((row) => row.uid)).not.toContain('283');
  expect(decoded.input.a.buildings).toBeUndefined();
  expect(decoded.input.b.civ).toBe('Franks');
  expect(decoded.input.b.age).toBe('4');
  expect(decoded.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
  expect(decoded.input.b.rows).toEqual(FRANKS_ROWS);
}

function expectRomansProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]): void {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config.civ).toBe('Romans');
  expect(decoded.config.age).toBe(4);
  expect(decoded.config.walk).toBe(3);
  expect(decoded.config.farm).toBe(1);
  expect(decoded.config.techs).toEqual([]);
  expect(decoded.config.rows).toEqual(rows);
  expect(decoded.config.rows.map((row) => row.unit)).not.toContain(283);
  expect(decoded.config.techs).not.toContain(884);
}

describe('Romans formation transition guidance', () => {
  it('locks route order, exact weaknesses, entity links and unchanged default tool projections', async () => {
    const romans = civFormationContent.find((entry) => entry.civ === 'Romans');
    const [scorpion, legionary] = legacyFormationRoutes(romans?.routes ?? []);
    if (!romans || !scorpion || !legionary) throw new Error('missing Romans formation routes');
    expect(romans.routes.map((route) => route.id)).toEqual([
      'romans-halberdier-heavy-scorpion',
      'romans-legionary-centurion-push',
      'romans-halberdier-trash-zero-gold',
      'romans-feudal-men-at-arms',
      'romans-castle-swordsman-scorpions',
    ]);
    expect(scorpion).toMatchObject({
      id: 'romans-halberdier-heavy-scorpion',
      title: '双倍甲长戟兵＋弩炮科技重型弩炮',
      age: 4,
      units: { core: [359, 542] },
      weakness: FIRST_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '保弩炮逐级升级，长戟挡骑。被重投和炮压时分散，已有骑士可补重骑；有城堡再考虑罗马军配百夫长。野战军未研不计提速。',
    });
    expect(FIRST_WEAKNESS).toHaveLength(51);
    expect(legionary).toMatchObject({
      id: 'romans-legionary-centurion-push',
      title: '罗马军＋精锐百夫长',
      age: 4,
      units: { core: [1793, 1792] },
      weakness: SECOND_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2142,
    });
    expect(SECOND_WEAKNESS).toHaveLength(45);
    expect([scorpion.techs, scorpion.buildings, scorpion.candidate, legionary.techs, legionary.buildings, legionary.candidate]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);

    const [scorpionView, legionaryView] = await projectFormationRoutes('Romans', legacyFormationRoutes(romans.routes), catalog);
    if (!scorpionView?.duelHref || !scorpionView.productionHref || !legionaryView?.duelHref || !legionaryView.productionHref) {
      throw new Error('missing Romans formation projection links');
    }
    expect([scorpionView.unavailable, legionaryView.unavailable]).toEqual([false, false]);
    expect([scorpionView.ageLabel, legionaryView.ageLabel]).toEqual(['帝王时代', '帝王时代']);
    expect([scorpionView.candidate, legionaryView.candidate]).toEqual([false, false]);
    expect(scorpionView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 359, zh: '长戟兵', href: '/unit/359?civ=Romans' },
      { id: 542, zh: '重型弩炮', href: '/unit/542?civ=Romans' },
    ]);
    expect(legionaryView.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 1793, zh: '罗马军', href: '/unit/1793?civ=Romans' },
      { id: 1792, zh: '精锐百夫长', href: '/unit/1792?civ=Romans' },
    ]);
    expect([scorpionView.supportEntities, legionaryView.supportEntities]).toEqual([[], []]);

    expectRomansDuel(scorpionView, FIRST_DUEL_TECHS, [
      { uid: '359', qty: '10' },
      { uid: '542', qty: '10' },
    ]);
    expectRomansDuel(legionaryView, SECOND_DUEL_TECHS, [
      { uid: '1793', qty: '10' },
      { uid: '1792', qty: '10' },
    ]);
    expect(decodeMixedDuel(new URL(`https://test.local${scorpionView.duelHref}`).searchParams).input.a.techs).not.toContain('884');
    expect(decodeMixedDuel(new URL(`https://test.local${legionaryView.duelHref}`).searchParams).input.a.techs).toContain('884');

    expectRomansProduction(scorpionView, '/production?civ=Romans&age=4&walk=3&farm=1&techs=&rows=359%3A12%3A1%2C542%3A49%3A1', [
      { unit: 359, building: 12, count: '1' },
      { unit: 542, building: 49, count: '1' },
    ]);
    expectRomansProduction(legionaryView, '/production?civ=Romans&age=4&walk=3&farm=1&techs=&rows=1793%3A12%3A1%2C1792%3A82%3A1', [
      { unit: 1793, building: 12, count: '1' },
      { unit: 1792, building: 82, count: '1' },
    ]);
  });
});
