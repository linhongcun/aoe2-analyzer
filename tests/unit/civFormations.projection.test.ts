import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
import { renderProtectedCopy } from '../../src/features/formations/logic/formationCopyText';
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
      const stdRoutes = entry.routes.filter((r) => r.style !== 'fun');
      const views = await projectFormationRoutes(entry.civ, stdRoutes, catalog);
      expect(views, entry.civ).toHaveLength(stdRoutes.length);
      const civDomIds = new Set<string>();

      for (const view of views) {
        const tag = `${entry.civ}/${view.route.id}`;
        expect(view.unavailable, tag).toBe(false);
        expect(view.duelHref && view.productionHref, tag).toBeTruthy();

        for (const href of [view.duelHref!, view.productionHref!]) {
          expect(FORBIDDEN_HREFS.some((bad) => href.includes(bad)), tag).toBe(false);
          expect(href, tag).not.toContain('1260');
        }

        // Enforce exact entity projection completeness against route declaration (never silently skip missing entities)
        expect(view.coreUnits.map((item) => item.id), `${tag} coreUnits`).toEqual(view.route.units.core);
        expect(view.choiceGroups.map((group) => group.map((item) => item.id)), `${tag} choiceGroups`).toEqual(view.route.units.choices ?? []);
        const expectedSupports: [string, number][] = [
          ...(view.route.buildings ?? []).map((id): [string, number] => ['building', id]),
          ...(view.route.techs ?? []).map((id): [string, number] => ['tech', id]),
        ];
        expect(view.supportEntities.map((item) => [item.kind, item.id]), `${tag} supportEntities`).toEqual(expectedSupports);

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
          const expectedPreset = new Set<number>();
          for (const row of decoded.input.a.rows) {
            for (const tid of presetUpTo(simTechs(simCtx, CORE.unitById[Number(row.uid)]!, entry.civ), view.route.age, entry.civ)) {
              expectedPreset.add(tid);
            }
          }
          expect(decoded.input.a.techs, `${tag} mixed duel preset techs`).toEqual([...expectedPreset].sort((x, y) => x - y).map(String));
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

    expect(single + mixed).toBe(civFormationContent.reduce((sum, entry) => sum + entry.routes.filter((r) => r.style !== 'fun').length, 0));
    expect(single).toBeGreaterThan(0);
    expect(mixed).toBeGreaterThan(0);
    expect(choicePicksChecked).toBeGreaterThan(50);
  }, 30000);

  it('projects imperial bundle & gold tiers consistently across all 56 civs', async () => {
    for (const entry of civFormationContent) {
      const firstImperial = entry.routes.find((r) => r.age === 4 && r.candidate !== true && r.style !== 'fun')!;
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

    // Bulgarians Bagains (686) combat inclusion & melee-armor counterfactual (+5 ma on 473)
    const [bagainsView] = await projectFormationRoutes('Bulgarians', [requireRoute('Bulgarians', 'bulgarians-bagains-ths-siege')], catalog);
    const bagainsInput = decodeMixed(bagainsView!);
    expect(bagainsInput.a.techs).toContain('686');
    const bagainsWith = resolveMixedSide(simCtx, CORE, bagainsInput.a, 'a');
    const bagainsWithout = resolveMixedSide(simCtx, CORE, { ...bagainsInput.a, techs: bagainsInput.a.techs.filter((id) => id !== '686') }, 'a');
    expect([bagainsWith.rows[0]?.resolved?.S.ma, bagainsWithout.rows[0]?.resolved?.S.ma]).toEqual([9, 4]);

    // Combat & production unique-tech inclusion/exclusion boundaries across all audited civs
    interface TechBoundary {
      readonly civ: string;
      readonly id: string;
      readonly pick?: string;
      readonly include?: readonly string[];
      readonly exclude?: readonly string[];
      readonly prodTechs?: readonly number[];
      readonly prodExclude?: readonly number[];
    }
    const boundaries: readonly TechBoundary[] = [
      { civ: 'Armenians', id: 'armenians-composite-bowman-infantry', exclude: ['921'] },
      { civ: 'Armenians', id: 'armenians-composite-bowman-infantry', pick: '567', include: ['921'] },
      { civ: 'Bengalis', id: 'bengalis-elephant-elephant-archer', include: ['833'], exclude: ['834'], prodExclude: [833, 834] },
      { civ: 'Berbers', id: 'berbers-camel-genitour-zero-castle', exclude: ['579'] },
      { civ: 'Bulgarians', id: 'bulgarians-bagains-ths-siege', include: ['686'] },
      { civ: 'Burgundians', id: 'burgundians-flemish-militia-handcannon', prodTechs: [47], prodExclude: [755] },
      { civ: 'Burmese', id: 'burmese-champion-skirmisher', exclude: ['627'], prodExclude: [627] },
      { civ: 'Dravidians', id: 'dravidians-halberdier-elephant-archer', include: ['832'] },
      { civ: 'Goths', id: 'goths-huskarl-halberdier', exclude: ['16'], prodTechs: [16] },
      { civ: 'Hindustanis', id: 'hindustani-ghulam-escort', include: ['507'], prodTechs: [47] },
      { civ: 'Huns', id: 'huns-hussar-hca', exclude: ['483'], prodExclude: [483] },
      { civ: 'Italians', id: 'italians-pirotechnia-hc-hussar-bbc', prodTechs: [47], prodExclude: [902] },
      { civ: 'Khitans', id: 'khitans-liaodao-rocket-cart', include: ['377'] },
      { civ: 'Mapuche', id: 'mapuche-imperial-bolas-hold', exclude: ['93', '1379', '1380'] },
      { civ: 'Portuguese', id: 'portuguese-cavalier-gunpowder-bbc', exclude: ['573', '1003'], prodTechs: [47], prodExclude: [1003] },
      { civ: 'Romans', id: 'romans-halberdier-heavy-scorpion', exclude: ['884'], prodExclude: [884] },
      { civ: 'Romans', id: 'romans-legionary-centurion-push', include: ['884'], prodExclude: [884] },
      { civ: 'Saxons', id: 'saxons-arbalester-guard', exclude: ['1464'], prodExclude: [1464] },
      { civ: 'Shu', id: 'shu-crossbow-arbalester', exclude: ['1069', '1070'] },
      { civ: 'Shu', id: 'shu-arbalester-anti-cavalry', exclude: ['1070'], prodExclude: [1070] },
      { civ: 'Varangians', id: 'varangians-gothikon-vg-skirmisher', exclude: ['1474'] },
    ];
    for (const item of boundaries) {
      const route = requireRoute(item.civ, item.id);
      const view = item.pick
        ? await projectFormationRoute(item.civ, route, catalog, { pick: item.pick })
        : (await projectFormationRoutes(item.civ, [route], catalog))[0];
      expect(view, `${item.civ}/${item.id}`).toBeDefined();
      const duelTechs = decodeMixed(view!).a.techs;
      for (const tid of item.include ?? []) expect(duelTechs, `${item.civ}/${item.id} includes ${tid}`).toContain(tid);
      for (const tid of item.exclude ?? []) expect(duelTechs, `${item.civ}/${item.id} excludes ${tid}`).not.toContain(tid);
      const prodTechs = decodeProd(view!).techs;
      expect(prodTechs, `${item.civ}/${item.id} prod techs`).toEqual(item.prodTechs ?? []);
      for (const tid of item.prodExclude ?? []) expect(prodTechs, `${item.civ}/${item.id} prod excludes ${tid}`).not.toContain(tid);
    }
  });

  it('derives dynamic guidance for all 17 choice routes (35 groups) and 3 free-gold ctech routes (7 states)', async () => {
    const dynamicRoutes = civFormationContent.flatMap((c) => c.routes.filter((r) => r.choiceWeaknesses || r.costTechGuidance).map((r) => [c.civ, r] as const));
    expect(dynamicRoutes).toHaveLength(20);
    const choiceOnlyRoutes = dynamicRoutes.filter(([, r]) => r.choiceWeaknesses);
    const ctechRoutes = dynamicRoutes.filter(([, r]) => r.costTechGuidance);
    expect([choiceOnlyRoutes.length, ctechRoutes.length]).toEqual([17, 3]);
    expect(choiceOnlyRoutes.reduce((s, [, r]) => s + r.units.choices!.length, 0)).toBe(35);

    const keepStop = '保留已成形的主力。若资源或产能跟不上，优先补足眼前最需要的兵种，暂停其他生产。';
    for (const [civ, route] of choiceOnlyRoutes) {
      expect(route.keepOrStop, `${civ}/${route.id} keepOrStop`).toBe(keepStop);
      for (let i = 0; i < route.units.choices!.length; i += 1) {
        const pick = i === 0 ? undefined : route.units.choices![i]!.join('.');
        const bundle = await projectFormationBundle(civ, route, catalog, { pick });
        expect(bundle!.view.guidance.weakness, `${civ}/${route.id}[${i}] weakness`).toBe(route.choiceWeaknesses![i]);
        expect(bundle!.view.guidance.when, `${civ}/${route.id}[${i}] when`).toBe(route.choiceWhens![i]);
        expect(bundle!.view.guidance.weakness.length).toBeLessThanOrEqual(60);
        expect(bundle!.view.guidance.when.length).toBeLessThanOrEqual(90);
      }
    }

    // Franks balanced vs high must distinguish single/dual gold and avoid stale 「枪阵厚」 wording
    const frBal = (await projectFormationBundle('Franks', requireRoute('Franks', 'franks-paladin-skirmisher'), catalog))!;
    const frHigh = (await projectFormationBundle('Franks', requireRoute('Franks', 'franks-paladin-skirmisher'), catalog, { pick: '531' }))!;
    expect(frBal.view.guidance.weakness).toContain('只有主攻的游侠耗金');
    expect(frBal.view.guidance.weakness).not.toContain('双线耗金');
    expect(frHigh.view.guidance.weakness).toContain('双线耗金');
    expect(frBal.view.guidance.when).not.toContain('枪阵厚');
    expect(frHigh.view.guidance.when).not.toContain('枪阵厚');

    // Persians 488 (2 states) and Magyars 514 (4 states), plus invalid ctech fallback
    const persianRoute = requireRoute('Persians', 'persians-halberdier-crossbow-zero-gold');
    expect(persianRoute.title).toBe('长戟兵＋弩手');
    const pOff = (await projectFormationBundle('Persians', persianRoute, catalog))!;
    const pOn = (await projectFormationBundle('Persians', persianRoute, catalog, { batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, costTechIds: [488] } } }))!;
    expect([pOff.batch.evaluation.totals?.Gold, pOff.view.guidance.weakness]).toEqual([1575, persianRoute.costTechGuidance!.states[0]!.weaknessOff]);
    expect([pOn.batch.evaluation.totals?.Gold, pOn.view.guidance.weakness]).toEqual([0, persianRoute.costTechGuidance!.states[0]!.weaknessOn]);

    const magyarRoute = requireRoute('Magyars', 'magyars-huszar-trash-zero-gold');
    expect(magyarRoute.title).toBe('精锐马扎尔骠骑配精锐掷矛手或前排长戟兵');
    for (const [gi, pick] of [[0, undefined], [1, '359.871']] as const) {
      const st = magyarRoute.costTechGuidance!.states[gi]!;
      const mOff = (await projectFormationBundle('Magyars', magyarRoute, catalog, { pick }))!;
      const mOn = (await projectFormationBundle('Magyars', magyarRoute, catalog, { pick, batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, costTechIds: [514] } } }))!;
      const mBad = (await projectFormationBundle('Magyars', magyarRoute, catalog, { pick, batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, costTechIds: [488] } } }))!;
      expect([mOff.view.guidance.weakness, mOff.view.guidance.when]).toEqual([st.weaknessOff, st.whenOff]);
      expect([mOn.view.guidance.weakness, mOn.view.guidance.when]).toEqual([st.weaknessOn, st.whenOn]);
      expect([Boolean(mBad.batch.evaluation.linkError), mBad.view.guidance.weakness]).toEqual([true, st.weaknessOff]);
      expect(mOff.view.guidance.weakness).not.toContain('514');
    }

    // Malay 625 (1 state) default OFF, ON, and invalid ctech fallback
    const malayRoute = requireRoute('Malay', 'malay-two-handed-swordsman-sustain');
    const mlSt = malayRoute.costTechGuidance!.states[0]!;
    const mlOff = (await projectFormationBundle('Malay', malayRoute, catalog))!;
    const mlOn = (await projectFormationBundle('Malay', malayRoute, catalog, { batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, costTechIds: [625] } } }))!;
    const mlBad = (await projectFormationBundle('Malay', malayRoute, catalog, { batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, costTechIds: [488] } } }))!;
    expect([malayRoute.costTechGuidance!.techId, malayRoute.weakness, malayRoute.when]).toEqual([625, mlSt.weaknessOff, mlSt.whenOff]);
    expect([mlOff.batch.evaluation.totals?.Gold, mlOff.view.guidance.weakness, mlOff.view.guidance.when]).toEqual([1400, mlSt.weaknessOff, mlSt.whenOff]);
    expect([mlOn.batch.evaluation.totals?.Gold, mlOn.view.guidance.weakness, mlOn.view.guidance.when]).toEqual([0, mlSt.weaknessOn, mlSt.whenOn]);
    expect([Boolean(mlBad.batch.evaluation.linkError), mlBad.view.guidance.weakness, mlBad.view.guidance.when]).toEqual([true, mlSt.weaknessOff, mlSt.whenOff]);
    expect(renderToStaticMarkup(createElement('p', null, renderProtectedCopy(mlOff.view.guidance.weakness))).replace(/<[^>]+>/g, '')).toBe(mlSt.weaknessOff);

    // Remaining 58 non-category-A choices routes (57 pure shared + Magyars free-gold ctech route)
    const nonChoiceWeaknessRoutes = civFormationContent.flatMap((c) => c.routes.filter((r) => r.units.choices?.length && !r.choiceWeaknesses).map((r) => [c.civ, r] as const));
    expect(nonChoiceWeaknessRoutes).toHaveLength(58);
    const sharedChoices = nonChoiceWeaknessRoutes.filter(([, r]) => !r.costTechGuidance);
    expect(sharedChoices).toHaveLength(57);
    for (const [civ, route] of sharedChoices.slice(0, 10)) {
      const b1 = await projectFormationBundle(civ, route, catalog, { pick: route.units.choices![1]!.join('.') });
      expect(b1!.view.guidance.weakness, `${civ}/${route.id}`).toBe(route.weakness);
    }

    // Protected phrase helper preserves verbatim text while wrapping numeric/phrase spans
    const html = renderToStaticMarkup(createElement('p', null, renderProtectedCopy(pOff.view.guidance.weakness)));
    expect(html).toContain('<span class="num nw">50 木</span>');
    expect(html).toContain('<span class="num nw">0 金</span>');
    expect(html).toContain('<span class="nw">波斯步弓手</span>');
    expect(html.replace(/<[^>]+>/g, '')).toBe(pOff.view.guidance.weakness);
  });
});
