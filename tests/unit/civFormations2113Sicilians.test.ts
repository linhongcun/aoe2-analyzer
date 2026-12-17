import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import { makeSimContext } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { legacyFormationRoutes } from './legacyFormations';

const SERJEANT_ID = 'sicilians-serjeant-light-cavalry';
const DONJON_ID = 'sicilians-donjon-arbalester-light-cavalry';
const CAVALIER_ID = 'sicilians-cavalier-arbalester';
const SERJEANT_WEAKNESS = '前推衍生高度依赖石源，卫兵驻楼不增箭仅保基础齐射；怕高射程攻城拆楼与远程拉扯，且出巨投与研征招仍须城堡';
const DONJON_WEAKNESS = '前推耗石，村民久驻误工。轻骑难切长戟护炮和墙后巨投，斥候线止于轻骑。默认野战不含城楼，缺石可看骑士线';
const CAVALIER_TITLE = '缺石野战 · 重装骑士＋劲弩手';
const CAVALIER_WEAKNESS = '已有骑士线、劲弩和充足黄金，且已在城堡研究锁子甲时再考虑。两兵都耗金，仍怕强弓，野战不计城楼火力';
const FRANKS_IMPERIAL_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '602'];
const SERJEANT_A_TECHS = ['39', '67', '68', '74', '75', '76', '77', '80', '81', '82', '215', '435', '602'];
const ARCHER_A_TECHS = ['39', '47', '67', '68', '75', '80', '81', '82', '199', '200', '201', '211', '212', '435'];
const CAVALIER_A_TECHS = [...ARCHER_A_TECHS, '757'];
const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);

const BASELINE_SERJEANT: CivFormationRoute = {
  id: SERJEANT_ID,
  title: '精锐萨金特卫兵＋前线城楼＋轻骑兵＋巨投',
  age: 4,
  units: { core: [1661, 546, 331] },
  buildings: [1665],
  weakness: SERJEANT_WEAKNESS,

  playbook: 'imperial-main-force',
  when: '有前线石料才升卫兵、沿城楼续兵。轻骑找侧路，巨投另占城堡。缺石已有骑士与弩且锁子甲就绪，可转原单重装骑士加劲弩，别假设有翼骑。',
  goldTier: 'balanced',
};

function requireSicilians() {
  const sicilians = civFormationContent.find((entry) => entry.civ === 'Sicilians');
  const [serjeant, donjon, cavalier] = legacyFormationRoutes(sicilians?.routes ?? []);
  if (!sicilians || !serjeant || !donjon || !cavalier) throw new Error('missing Sicilians formation routes');
  return { sicilians, serjeant, donjon, cavalier };
}

async function requireViews() {
  const { sicilians } = requireSicilians();
  const [serjeant, donjon, cavalier] = await projectFormationRoutes('Sicilians', legacyFormationRoutes(sicilians.routes), catalog);
  if (!serjeant?.duelHref || !serjeant.productionHref || !donjon?.duelHref || !donjon.productionHref || !cavalier?.duelHref || !cavalier.productionHref) {
    throw new Error('missing Sicilians formation projection links');
  }
  return { serjeant, donjon, cavalier };
}

function decodeMixed(view: FormationRouteView) {
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m')).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b]).toEqual([[], [], [], []]);
  return decoded;
}

function expectProduction(view: FormationRouteView, href: string, rows: { unit: number; building: number; count: string }[]) {
  expect(view.productionHref).toBe(href);
  const decoded = decodeProduction(new URL(`https://test.local${href}`).search);
  expect(decoded.errors).toEqual([]);
  expect(decoded.config).toMatchObject({ civ: 'Sicilians', age: 4, walk: 3, farm: 1, techs: [], rows });
  expect(new URL(`https://test.local${href}`).searchParams.get('techs')).toBe('');
}

describe('Sicilians donjon and cavalier-arbalester formations', () => {
  it('locks exact three-route order, zero candidates, unchanged serjeant route, rewritten donjon weakness and appended cavalier route field by field', () => {
    const { sicilians, serjeant, donjon, cavalier } = requireSicilians();
    expect(sicilians.routes.map((route) => route.id)).toEqual([
      'sicilians-serjeant-light-cavalry',
      'sicilians-donjon-arbalester-light-cavalry',
      'sicilians-cavalier-arbalester',
      'sicilians-halberdier-trash-zero-gold',
      'sicilians-feudal-serjeant-push',
      'sicilians-castle-knights',
    ]);
    expect(sicilians.routes.map((route) => route.candidate)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(serjeant).toEqual(BASELINE_SERJEANT);
    expect(donjon).toEqual({
      id: DONJON_ID,
      title: '前线城楼＋劲弩手＋轻型骑兵',
      age: 4,
      units: { core: [492, 546] },
      buildings: [1665],
      weakness: DONJON_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2113,
      goldTier: 'balanced',
});
    expect(cavalier).toEqual({
      id: CAVALIER_ID,
      title: CAVALIER_TITLE,
      age: 4,
      units: { core: [283, 492] },
      techs: [757],
      weakness: CAVALIER_WEAKNESS,

      playbook: 'imperial-main-force',
      reviewIssue: 2113,
      goldTier: 'high',
});
    expect([DONJON_WEAKNESS.length, CAVALIER_TITLE.length, CAVALIER_WEAKNESS.length]).toEqual([50, 15, 48]);
    expect('buildings' in cavalier).toBe(false);
    expect('candidate' in cavalier).toBe(false);
  });

  it('locks donjon and cavalier support entities plus exact unit detail links', async () => {
    const { serjeant, donjon, cavalier } = await requireViews();
    const facts = (view: FormationRouteView) => ({
      coreUnits: view.coreUnits.map(({ id, zh, href }) => ({ id, zh, href })),
      supportEntities: view.supportEntities.map(({ id, kind, zh, href }) => ({ id, kind, zh, href })),
    });
    expect(facts(serjeant)).toEqual({
      coreUnits: [
        { id: 1661, zh: '精锐萨金特卫兵', href: '/unit/1661?civ=Sicilians' },
        { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Sicilians' },
        { id: 331, zh: '巨型投石机', href: '/unit/331?civ=Sicilians' },
      ],
      supportEntities: [{ id: 1665, kind: 'building', zh: '城楼', href: '/building/1665?civ=Sicilians' }],
    });
    expect(facts(donjon)).toEqual({
      coreUnits: [
        { id: 492, zh: '劲弩手', href: '/unit/492?civ=Sicilians' },
        { id: 546, zh: '轻型骑兵', href: '/unit/546?civ=Sicilians' },
      ],
      supportEntities: [{ id: 1665, kind: 'building', zh: '城楼', href: '/building/1665?civ=Sicilians' }],
    });
    expect(facts(cavalier)).toEqual({
      coreUnits: [
        { id: 283, zh: '重装骑士', href: '/unit/283?civ=Sicilians' },
        { id: 492, zh: '劲弩手', href: '/unit/492?civ=Sicilians' },
      ],
      supportEntities: [{ id: 757, kind: 'tech', zh: '锁子甲', href: '/tech/757?civ=Sicilians' }],
    });
  });

  it('decodes all three mixed duels without defensive building configuration and keeps the trebuchet out of field combat', async () => {
    const { serjeant, donjon, cavalier } = await requireViews();
    const expectations = [
      [serjeant, SERJEANT_A_TECHS, ['1661', '546']],
      [donjon, ARCHER_A_TECHS, ['492', '546']],
      [cavalier, CAVALIER_A_TECHS, ['283', '492']],
    ] as const;
    for (const [view, techs, units] of expectations) {
      const decoded = decodeMixed(view);
      expect(decoded.input.a.civ).toBe('Sicilians');
      expect(decoded.input.a.age).toBe('4');
      expect(decoded.input.a.techs).toEqual(techs);
      expect(decoded.input.a.rows).toEqual(units.map((uid) => ({ uid, qty: '10' })));
      expect(decoded.input.a.buildings).toBeUndefined();
      expect(decoded.input.b.buildings).toBeUndefined();
      expect(decoded.input.b).toMatchObject({ civ: 'Franks', age: '4', techs: FRANKS_IMPERIAL_TECHS });
      expect(decoded.input.b.rows).toEqual([
        { uid: '569', qty: '10' },
        { uid: '359', qty: '10' },
      ]);
    }
    expect(decodeMixed(serjeant).input.a.rows.map((row) => row.uid)).not.toContain('331');
    expect(decodeMixed(cavalier).input.a.techs).toContain('757');
  });

  it('decodes all three continuous-production links with empty techs and exact rows including the trebuchet only in production', async () => {
    const { serjeant, donjon, cavalier } = await requireViews();
    expectProduction(serjeant, '/production?civ=Sicilians&age=4&walk=3&farm=1&techs=&rows=1661%3A1665%3A1%2C546%3A101%3A1%2C331%3A82%3A1', [
      { unit: 1661, building: 1665, count: '1' },
      { unit: 546, building: 101, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ]);
    expectProduction(donjon, '/production?civ=Sicilians&age=4&walk=3&farm=1&techs=&rows=492%3A87%3A1%2C546%3A101%3A1', [
      { unit: 492, building: 87, count: '1' },
      { unit: 546, building: 101, count: '1' },
    ]);
    expectProduction(cavalier, '/production?civ=Sicilians&age=4&walk=3&farm=1&techs=&rows=283%3A101%3A1%2C492%3A87%3A1', [
      { unit: 283, building: 101, count: '1' },
      { unit: 492, building: 87, count: '1' },
    ]);
  });

  it('isolates chainmail as the single cavalier armor variable from six eight to five six and back', () => {
    const rows = [
      { uid: '283', qty: '10' },
      { uid: '492', qty: '10' },
    ];
    const withChainmail = resolveMixedSide(simCtx, CORE, { civ: 'Sicilians', age: '4', techs: CAVALIER_A_TECHS, rows }, 'a');
    const withoutChainmail = resolveMixedSide(simCtx, CORE, { civ: 'Sicilians', age: '4', techs: ARCHER_A_TECHS, rows }, 'a');
    expect([withChainmail.rows[0]?.resolved?.S.ma, withChainmail.rows[0]?.resolved?.S.pa]).toEqual([6, 8]);
    expect([withoutChainmail.rows[0]?.resolved?.S.ma, withoutChainmail.rows[0]?.resolved?.S.pa]).toEqual([5, 6]);
    expect([withChainmail.rows[1]?.resolved?.S.ma, withChainmail.rows[1]?.resolved?.S.pa]).toEqual([2, 2]);
    expect([withoutChainmail.rows[1]?.resolved?.S.ma, withoutChainmail.rows[1]?.resolved?.S.pa]).toEqual([2, 2]);
  });
});
