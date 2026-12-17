import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { legacyFormationRoutes } from './legacyFormations';

const FIRST_WEAKNESS = '葡萄牙无翼骑兵、游侠、重装骑马弩、重冲、重投、重弩炮、重骑射与骆驼系';
const TARGET_WEAKNESS = '耗金高。封闭图窄口步弓密集、城堡有余力且能付升级费，可换精锐风琴炮代火枪，多弹齐射无溅射，留炮拆防。默认PK未选火绳枪';
const PORTUGUESE_DUEL_TECHS = ['39', '67', '68', '75', '80', '81', '82', '211', '212', '219', '377', '435'];
const FRANKS_DUEL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const FORBIDDEN_TERMS = ['异教', '信念', '贸易', '商路', '队友', '团战', '同盟', '盟友', '团队', '2v2', '3v3', '4v4'];
const catalog = { core: CORE, trees: treesJson as unknown as Trees };

function requirePortugueseRoutes() {
  const portuguese = civFormationContent.find((entry) => entry.civ === 'Portuguese');
  const [arbalest, cavalier] = legacyFormationRoutes(portuguese?.routes ?? []);
  if (!portuguese || !arbalest || !cavalier) throw new Error('missing Portuguese formation routes');
  return { portuguese, arbalest, cavalier };
}

async function requireCavalierView() {
  const { portuguese } = requirePortugueseRoutes();
  const [, view] = await projectFormationRoutes('Portuguese', legacyFormationRoutes(portuguese.routes), catalog);
  if (!view?.duelHref || !view.productionHref) throw new Error('missing Portuguese cavalier formation projection links');
  return view;
}

describe('Portuguese cavalier gunpowder bombard cannon formation', () => {
  it('locks route order and the unchanged arbalest route structure', () => {
    const { portuguese, arbalest, cavalier } = requirePortugueseRoutes();
    expect(portuguese.routes.map((route) => route.id)).toEqual([
      'portuguese-arbalest-halberdier-bbc',
      'portuguese-cavalier-gunpowder-bbc',
      'portuguese-halberdier-skirmisher-zero-gold',
      'portuguese-feudal-archers',
      'portuguese-castle-crossbowmen',
    ]);
    expect(arbalest).toEqual({
      id: 'portuguese-arbalest-halberdier-bbc',
      title: '折价劲弩手＋长戟兵＋火绳枪手推炮',
      age: 4,
      units: { core: [492, 359, 36] },
      techs: [573],
      weakness: FIRST_WEAKNESS,

      playbook: 'imperial-main-force',
      when: '有弩群先升劲弩，长戟护住后排，拆阵加炮。另一路已有重骑火枪，窄口密弓且有城堡余量可用精锐风琴炮替火枪，保留手推炮。',
      priorTechs: [100],
      goldTier: 'balanced',
});
    expect(cavalier.id).toBe('portuguese-cavalier-gunpowder-bbc');
    expect(cavalier.title).toBe('折价重装骑士＋火绳枪火枪手＋火绳枪手推炮');
    expect(cavalier.age).toBe(4);
    expect(cavalier.units).toEqual({ core: [283, 5, 36] });
    expect([cavalier.techs, cavalier.buildings, cavalier.candidate]).toEqual([[573], undefined, undefined]);
    const low = portuguese.routes[2]!;
    expect([low.id, low.units, low.techs, low.reviewIssue, low.goldTier, low.choiceGoldTiers]).toEqual(['portuguese-halberdier-skirmisher-zero-gold', { core: [359, 6] }, undefined, 2358, 'low', undefined]);
  });

  it('locks the 59-character final weakness copy', () => {
    const { cavalier } = requirePortugueseRoutes();
    expect(cavalier.weakness).toBe(TARGET_WEAKNESS);
    expect(TARGET_WEAKNESS).toHaveLength(59);
    expect([TARGET_WEAKNESS.includes('/'), TARGET_WEAKNESS.includes('+')]).toEqual([false, false]);
    expect(FORBIDDEN_TERMS.filter((term) => TARGET_WEAKNESS.includes(term))).toEqual([]);
  });

  it('projects Portuguese entity links with no explicit support entities', async () => {
    const view = await requireCavalierView();
    expect(view.unavailable).toBe(false);
    expect(view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href }))).toEqual([
      { id: 283, zh: '重装骑士', href: '/unit/283?civ=Portuguese' },
      { id: 5, zh: '火枪手', href: '/unit/5?civ=Portuguese' },
      { id: 36, zh: '手推炮', href: '/unit/36?civ=Portuguese' },
    ]);
    expect(view.supportEntities).toEqual([{ id: 573, kind: 'tech', zh: '火绳枪', href: '/tech/573?civ=Portuguese', unavailable: false }]);
  });

  it('keeps the default mixed duel projection free of Arquebus and Organ Gun', async () => {
    const view = await requireCavalierView();
    const duelParams = new URL(`https://test.local${view.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect([duelParams.get('m'), decodedDuel.errors]).toEqual(['mix', []]);
    expect(decodedDuel.input.a.civ).toBe('Portuguese');
    expect(decodedDuel.input.a.age).toBe('4');
    expect(decodedDuel.input.a.techs).toEqual(PORTUGUESE_DUEL_TECHS);
    expect(decodedDuel.input.a.rows).toEqual([
      { uid: '283', qty: '10' },
      { uid: '5', qty: '10' },
      { uid: '36', qty: '10' },
    ]);
    expect(decodedDuel.input.a.techs).not.toContain('573');
    expect(decodedDuel.input.a.techs).not.toContain('1003');
    expect(decodedDuel.input.a.rows.map((row) => row.uid)).not.toContain('1003');
    expect(decodedDuel.input.a.buildings).toBeUndefined();
    expect(decodedDuel.input.b.civ).toBe('Franks');
    expect(decodedDuel.input.b.age).toBe('4');
    expect(decodedDuel.input.b.techs).toEqual(FRANKS_DUEL_TECHS);
    expect(decodedDuel.input.b.rows).toEqual([
      { uid: '569', qty: '10' },
      { uid: '359', qty: '10' },
    ]);
  });

  it('keeps the chemistry-only stable, archery range and siege workshop production projection', async () => {
    const view = await requireCavalierView();
    expect(view.productionHref).toBe('/production?civ=Portuguese&age=4&walk=3&farm=1&techs=47&rows=283%3A101%3A1%2C5%3A87%3A1%2C36%3A49%3A1');
    const decodedProd = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config.civ).toBe('Portuguese');
    expect(decodedProd.config.age).toBe(4);
    expect(decodedProd.config.walk).toBe(3);
    expect(decodedProd.config.farm).toBe(1);
    expect(decodedProd.config.techs).toEqual([47]);
    expect(decodedProd.config.rows).toEqual([
      { unit: 283, building: 101, count: '1' },
      { unit: 5, building: 87, count: '1' },
      { unit: 36, building: 49, count: '1' },
    ]);
    expect(decodedProd.config.techs).not.toContain(1003);
    expect(decodedProd.config.rows.map((row) => row.unit)).not.toContain(1003);
  });
});
