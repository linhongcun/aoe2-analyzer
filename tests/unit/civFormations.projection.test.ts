import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import {
  formationLineup,
  projectFormationBundle,
  projectFormationRoute,
  projectFormationRoutes,
  type CivFormationRoute,
  type FormationRouteView,
} from '../../src/domain/civFormations';
import { countForBudget } from '../../src/domain/duel';
import { parseSide, type SideSpec } from '../../src/domain/duelState';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { mixedFighterError } from '../../src/domain/mixedFight';
import { calculateProduction, decodeProduction, DEFAULT_PRODUCTION, productionBuildings } from '../../src/domain/production';
import { makeSimContext, presetUpTo, simTechs, simulate } from '../../src/domain/simulator';
import type { Trees } from '../../src/domain/types';
import { isUnavail, resolve } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { formationEntityDomId } from '../../src/features/formations/logic/useFormationsReturn';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));
const DEFAULT_SIDE: SideSpec = { uid: 4, civ: 'Britons', age: 4, ageSet: true, techs: [] };
const FORBIDDEN_HREFS = ['#/construction', '#/team-plan', '#/matchup', '#/maps'] as const;
const TREBUCHET_ID = 331;

function requireRoute(civ: string, routeId: string): CivFormationRoute {
  const route = byCiv.get(civ)?.routes.find((item) => item.id === routeId);
  if (!route) throw new Error(`missing formation route ${civ}/${routeId}`);
  return route;
}

function decodeMixed(view: FormationRouteView) {
  if (!view.duelHref) throw new Error(`missing duelHref for ${view.route.id}`);
  const params = new URL(`https://test.local${view.duelHref}`).searchParams;
  expect(params.get('m'), view.route.id).toBe('mix');
  const decoded = decodeMixedDuel(params);
  expect([decoded.errors, decoded.sharedErrors, decoded.sideErrors.a, decoded.sideErrors.b], view.route.id).toEqual([[], [], [], []]);
  return decoded.input;
}

function decodeProd(view: FormationRouteView) {
  if (!view.productionHref) throw new Error(`missing productionHref for ${view.route.id}`);
  const decoded = decodeProduction(new URL(`https://test.local${view.productionHref}`).search);
  expect(decoded.errors, view.route.id).toEqual([]);
  return decoded.config;
}

describe('Civ formations runtime projection invariants (all 56 civs / 325 routes)', () => {
  it('projects every route into valid duel & production links with unique DOM ids and trebuchet exclusion', async () => {
    let single = 0;
    let mixed = 0;
    let choicePicksChecked = 0;

    for (const entry of civFormationContent) {
      const views = await projectFormationRoutes(entry.civ, entry.routes, catalog);
      expect(views, entry.civ).toHaveLength(entry.routes.length);
      const civDomIds = new Set<string>();

      for (const view of views) {
        const tag = `${entry.civ}/${view.route.id}`;
        expect(view.unavailable, tag).toBe(false);
        expect(view.duelHref && view.productionHref, tag).toBeTruthy();

        for (const href of [view.duelHref!, view.productionHref!]) {
          expect(FORBIDDEN_HREFS.some((bad) => href.includes(bad)), tag).toBe(false);
          expect(href, tag).not.toContain('1260');
        }

        for (const entity of [...view.coreUnits, ...view.choiceGroups.flat(), ...view.supportEntities]) {
          expect(entity.zh.length, `${tag} entity ${entity.id} zh`).toBeGreaterThan(0);
          expect(entity.href.endsWith(`?civ=${entry.civ}`), `${tag} entity ${entity.id} href`).toBe(true);
        }
        const routeDomIds = new Set(
          [...view.coreUnits, ...view.choiceGroups.flat(), ...view.supportEntities].map((entity) => formationEntityDomId(view.route.id, entity)),
        );
        for (const domId of routeDomIds) {
          expect(civDomIds.has(domId), `${tag} unique DOM id ${domId}`).toBe(false);
          civDomIds.add(domId);
        }

        const lineup = formationLineup(view.route);
        const duelUrl = new URL(`https://test.local${view.duelHref}`);
        if (duelUrl.searchParams.get('m') === 'mix') {
          mixed++;
          const decoded = decodeMixedDuel(duelUrl.searchParams);
          expect(decoded.errors, tag).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.a, 'a').errors, tag).toEqual([]);
          expect(resolveMixedSide(simCtx, CORE, decoded.input.b, 'b').errors, tag).toEqual([]);
          if (lineup.includes(TREBUCHET_ID)) {
            expect(decoded.input.a.rows.map((r) => Number(r.uid)), `${tag} trebuchet excluded from duel`).not.toContain(TREBUCHET_ID);
          }
        } else {
          single++;
          for (const key of ['a', 'b'] as const) {
            const side = parseSide(duelUrl.searchParams.get(key), DEFAULT_SIDE);
            const res = resolve(simCtx, CORE.unitById, side, side.uid);
            expect(isUnavail(res), `${tag} side ${key}`).toBe(false);
            if (!isUnavail(res)) expect(mixedFighterError(res.F), `${tag} fighter ${key}`).toBeNull();
          }
          if (lineup.includes(TREBUCHET_ID)) {
            expect(view.duelHref, `${tag} trebuchet excluded from single duel`).not.toContain('331');
          }
        }

        const prod = decodeProd(view);
        expect([prod.civ, prod.age], tag).toEqual([entry.civ, view.route.age]);
        for (const row of prod.rows) {
          expect(productionBuildings(catalog, prod, CORE.unitById[row.unit]!), `${tag} building for ${row.unit}`).toContain(row.building);
        }
        if (lineup.includes(TREBUCHET_ID)) {
          expect(prod.rows.map((r) => r.unit), `${tag} trebuchet kept in production`).toContain(TREBUCHET_ID);
        }

        if (view.route.units.choices?.length) {
          expect(view.actionHint, tag).toContain('方案 1');
          for (let i = 1; i < view.route.units.choices.length; i++) {
            const pick = view.route.units.choices[i]!.join('.');
            const alt = await projectFormationRoute(entry.civ, view.route, catalog, { pick });
            expect(alt?.unavailable, `${tag} pick=${pick}`).toBe(false);
            expect(alt?.actionHint, `${tag} pick=${pick}`).toContain(`方案 ${i + 1}`);
            expect(alt?.productionHref, `${tag} pick=${pick}`).toBeTruthy();
            expect(decodeProd(alt!).rows.map((r) => r.unit), `${tag} pick=${pick} units`).toEqual([
              ...new Set([...view.route.units.core, ...view.route.units.choices[i]!]),
            ]);
            choicePicksChecked++;
          }
        }
      }
    }

    expect(single + mixed).toBe(civFormationContent.reduce((sum, entry) => sum + entry.routes.length, 0));
    expect(single).toBeGreaterThan(0);
    expect(mixed).toBeGreaterThan(0);
    expect(choicePicksChecked).toBeGreaterThan(50);
  }, 30000);

  it('projects imperial bundle & gold tiers consistently across all 56 civs', async () => {
    for (const entry of civFormationContent) {
      const firstImperial = entry.routes.find((r) => r.age === 4 && r.candidate !== true)!;
      const bundle = await projectFormationBundle(entry.civ, firstImperial, catalog);
      expect(bundle, entry.civ).not.toBeNull();
      expect(bundle!.view.unavailable, entry.civ).toBe(false);
      expect(bundle!.batch.evaluation.quotedLines.length, entry.civ).toBeGreaterThan(0);
      expect(bundle!.batch.goldTiers, entry.civ).not.toBeNull();
      const available = bundle!.batch.goldTiers!.slots.filter((s) => s.status === 'available');
      expect(available.length, `${entry.civ} available gold tiers`).toBeGreaterThanOrEqual(2);
    }
  }, 30000);
});

describe('Representative civ domain & projection regressions', () => {
  it('verifies early Castle unlocks: Jurchens Siege Engineers (377) & Persians Parthian Tactics (436)', async () => {
    for (const uid of [1904, 279] as const) {
      const sel = presetUpTo(simTechs(simCtx, CORE.unitById[uid]!, 'Jurchens'), 3, 'Jurchens');
      expect([sel.has(377), simulate(simCtx, CORE.unitById[uid]!, 'Jurchens', 3, sel, new Set()).rng]).toEqual([true, 8]);
    }
    const [jurchenView] = await projectFormationRoutes('Jurchens', [requireRoute('Jurchens', 'jurchens-castle-steppe-siege')], catalog);
    const jInput = decodeMixed(jurchenView!);
    expect([jInput.a.age, jInput.a.rows.map((r) => Number(r.uid)), jInput.a.techs.includes('377')]).toEqual(['3', [1370, 1904], true]);

    const [persianCastle] = await projectFormationRoutes('Persians', [requireRoute('Persians', 'persians-castle-parthian-cav-archer')], catalog);
    const pSide = parseSide(new URL(`https://test.local${persianCastle!.duelHref}`).searchParams.get('a'), DEFAULT_SIDE);
    const pRes = resolve(simCtx, CORE.unitById, pSide, pSide.uid);
    expect(isUnavail(pRes)).toBe(false);
    if (!isUnavail(pRes)) expect([pRes.age, pRes.sel.has(436), pRes.S.hp, pRes.S.ma, pRes.S.pa]).toEqual([3, true, 70, 3, 4]);
  });

  it('isolates Gurjaras Frontier Guards armor swing & Kshatriyas food-only discount', async () => {
    const [view] = await projectFormationRoutes('Gurjaras', [requireRoute('Gurjaras', 'gurjaras-camel-elephant-archer')], catalog);
    const input = decodeMixed(view!);
    expect(input.a.techs).toContain('836');
    expect(input.a.techs).not.toContain('835');

    const selected = new Set(input.a.techs.map(Number));
    const withoutGuards = new Set([...selected].filter((id) => id !== 836));
    const sim = (uid: number, sel: Set<number>) => simulate(simCtx, CORE.unitById[uid]!, 'Gurjaras', 4, sel, new Set());
    expect([sim(330, selected).ma, sim(330, withoutGuards).ma]).toEqual([7, 3]);
    expect([sim(875, selected).ma, sim(875, withoutGuards).ma]).toEqual([6, 2]);

    const rows = decodeProd(view!).rows;
    const base = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Gurjaras', age: 4, techs: [], rows });
    const discounted = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Gurjaras', age: 4, techs: [835], rows });
    expect(base.lines.map((line) => line.cost)).toEqual([{ Food: 55, Gold: 60 }, { Food: 70, Gold: 80 }]);
    expect(discounted.lines.map((line) => line.cost)).toEqual([{ Food: 41, Gold: 60 }, { Food: 52.5, Gold: 80 }]);
    expect(discounted.lines.map((line) => line.applied)).toEqual([
      ['本文明团队训练加成', '刹帝利'],
      ['本文明团队训练加成', '刹帝利'],
    ]);
  });

  it('keeps Persians Kamandaran manual-only and Incas zero-gold Slinger exact', async () => {
    const [persianLow, persianHigh] = await projectFormationRoutes(
      'Persians',
      [requireRoute('Persians', 'persians-halberdier-crossbow-zero-gold'), requireRoute('Persians', 'persians-savar-handcannon')],
      catalog,
    );
    expect(decodeMixed(persianLow!).a.techs).not.toContain('488');
    expect(decodeProd(persianLow!).techs).toEqual([]);
    expect(decodeProd(persianHigh!).techs).toEqual([47]);

    const pRows = decodeProd(persianLow!).rows;
    const pBase = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Persians', age: 4, techs: [], rows: pRows });
    const pKam = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Persians', age: 4, techs: [488], rows: pRows });
    expect(pBase.lines[1]?.cost).toEqual({ Gold: 45, Wood: 25 });
    expect(pKam.lines[1]?.cost).toEqual({ Gold: 0, Wood: 50 });
    expect(pKam.lines[1]?.spend.Gold).toBe(0);
    expect(pKam.lines[1]?.applied).toContain('波斯步弓手');

    const slingerBundle = await projectFormationBundle('Incas', requireRoute('Incas', 'incas-halberdier-slinger-zero-gold'), catalog, { pick: '185' });
    const incasCalc = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Incas', age: 4, techs: [], rows: decodeProd(slingerBundle!.view).rows });
    expect(incasCalc.lines[1]?.cost).toEqual({ Food: 35, Wood: 25 });
    expect(incasCalc.lines[1]?.spend.Gold).toBe(0);
  });

  it('preserves Sicilians Chainmail isolation, Georgians budget duel & unique-tech projection boundaries', async () => {
    // Sicilians Chainmail (757) armor swing on Cavalier (283) without affecting Arbalester (492)
    const [serjeantView, cavalierView] = await projectFormationRoutes(
      'Sicilians',
      [requireRoute('Sicilians', 'sicilians-serjeant-light-cavalry'), requireRoute('Sicilians', 'sicilians-cavalier-arbalester')],
      catalog,
    );
    const cavInput = decodeMixed(cavalierView!);
    expect(cavInput.a.techs).toContain('757');
    const withoutChain = cavInput.a.techs.filter((id) => id !== '757');
    const withCm = resolveMixedSide(simCtx, CORE, cavInput.a, 'a');
    const noCm = resolveMixedSide(simCtx, CORE, { ...cavInput.a, techs: withoutChain }, 'a');
    expect([withCm.rows[0]?.resolved?.S.ma, withCm.rows[0]?.resolved?.S.pa]).toEqual([6, 8]);
    expect([noCm.rows[0]?.resolved?.S.ma, noCm.rows[0]?.resolved?.S.pa]).toEqual([5, 6]);
    expect([withCm.rows[1]?.resolved?.S.ma, noCm.rows[1]?.resolved?.S.ma]).toEqual([2, 2]);
    expect(decodeProd(serjeantView!).rows[0]).toEqual({ unit: 1661, building: 1665, count: '1' });

    // Georgians equal-resource single duel budget: 28 Monaspa vs 22 Paladins at 3000
    const [geoField] = await projectFormationRoutes('Georgians', [requireRoute('Georgians', 'georgians-monaspa-field')], catalog);
    expect(geoField!.duelHref).toBe('/duel?a=1805.Georgians.4.f&b=569.Franks.4.f&m=r');
    expect([countForBudget(CORE.unitById[1805]!.cost, 3000), countForBudget(CORE.unitById[569]!.cost, 3000)]).toEqual([28, 22]);

    // Magyars Corvinian Army cost premise + Recurve Bow included + frontline pick order
    expect(CORE.unitById[871]?.cost).toMatchObject({ Food: 35, Gold: 45 });
    const [magView] = await projectFormationRoutes('Magyars', [requireRoute('Magyars', 'magyars-huszar-hca')], catalog);
    expect(decodeMixed(magView!).a.techs).toContain('515');
    const magLow = await projectFormationBundle('Magyars', requireRoute('Magyars', 'magyars-huszar-trash-zero-gold'), catalog, { pick: '359.871' });
    expect(decodeMixed(magLow!.view).a.rows.map((r) => r.uid)).toEqual(['359', '871']);

    // Unique-tech preselection & exclusion boundaries across Bengalis / Burmese / Dravidians / Huns / Saxons / Shu
    const boundaries = [
      { civ: 'Bengalis', id: 'bengalis-elephant-elephant-archer', include: ['833'], exclude: ['834'] },
      { civ: 'Burmese', id: 'burmese-champion-skirmisher', include: [], exclude: ['627'] },
      { civ: 'Dravidians', id: 'dravidians-halberdier-elephant-archer', include: ['832'], exclude: [] },
      { civ: 'Huns', id: 'huns-hussar-hca', include: [], exclude: ['483'] },
      { civ: 'Saxons', id: 'saxons-arbalester-guard', include: [], exclude: ['1464'] },
      { civ: 'Shu', id: 'shu-arbalester-anti-cavalry', include: [], exclude: ['1070'] },
    ] as const;
    for (const item of boundaries) {
      const [view] = await projectFormationRoutes(item.civ, [requireRoute(item.civ, item.id)], catalog);
      const duelTechs = decodeMixed(view!).a.techs;
      for (const tid of item.include) expect(duelTechs, `${item.civ}/${item.id} includes ${tid}`).toContain(tid);
      for (const tid of item.exclude) expect(duelTechs, `${item.civ}/${item.id} excludes ${tid}`).not.toContain(tid);
      expect(decodeProd(view!).techs, `${item.civ}/${item.id} empty prod techs`).toEqual([]);
    }
  });
});
