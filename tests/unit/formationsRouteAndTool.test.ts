import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { civs } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import {
  allFunFormationEntries, findFormationRoute, formationRoutesFor, formationRoutesForAge,
  projectFormationBundle, resolveFormationPick,
  type CivFormationRoute,
} from '../../src/domain/civFormations';
import {
  parseFunFieldCountDraft, projectFunFormation, scaleFunFieldRows,
} from '../../src/domain/formationFunDuel';
import { encodeMixedDuelPendingB, mixedRawBuildingsDirty } from '../../src/domain/mixedDuelParams';
import { sanitizeMixedDuelBuildings } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import {
  buildFormationsSearch, buildFormationsShareUrl, formationAnchor,
  isFormationAnchorHash, parseFormationAnchorId, parseFormationsQuery, resolveLegacyCivFormationRedirect,
} from '../../src/domain/formationRoute';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import { matchesCivToolReturn } from '../../src/features/civs/components/useCivToolReturn';
import { describeBatchFormationActions } from '../../src/features/formations/logic/formationActions';
import { serializeTrialPopKey } from '../../src/domain/formationBatchRoute';
import * as civFormationsMod from '../../src/domain/civFormations';
import { projectFormationBundleCached } from '../../src/features/formations/logic/formationsLoader';
import { feedbackUrl } from '../../src/shared/utils/feedback';
import { buildStaticImportGraph, CORE_CATALOG, reachableFrom } from './helpers/coreContext';
import { legacyFormationRoutes } from './legacyFormations';

const AGE_DEF = { kind: 'default' } as const;
const PICK_DEF = { kind: 'default' } as const;
const BATCH_DEF = { kind: 'valid', values: { hasExplicitTotal: false } } as const;
const QUEUE_DEF = { kind: 'default' } as const;
const STEADY_DEF = { kind: 'valid', values: defaultFormationSteadyValues(false) } as const;

describe('Formation route URL protocol & legacy redirects', () => {
  it('parses formation anchors safely including malformed percent-encoding', () => {
    expect([isFormationAnchorHash('#formations'), isFormationAnchorHash('#formation-britons-feudal-archer'), isFormationAnchorHash('#techtree')]).toEqual([true, true, false]);
    expect(formationAnchor('abc')).toBe('formation-abc');
    expect([
      parseFormationAnchorId('#formations'),
      parseFormationAnchorId('#formation-britons-feudal-archer'),
      parseFormationAnchorId('#formation-'),
      parseFormationAnchorId('#formation-a%20b'),
      parseFormationAnchorId('#formation-%E0%A4%A'),
    ]).toEqual([null, 'britons-feudal-archer', '', 'a b', '%E0%A4%A']);
  });

  it.each<[string, string, string, ReturnType<typeof resolveLegacyCivFormationRedirect>]>([
    ['Armenians', '', '#formation-armenians-composite-bowman-infantry', { to: '/formations?civ=Armenians&route=armenians-composite-bowman-infantry', focusRouteId: 'armenians-composite-bowman-infantry' }],
    ['Britons', '?tab=techtree', '#formation-britons-feudal-archer', { to: '/formations?civ=Britons&route=britons-feudal-archer', focusRouteId: 'britons-feudal-archer' }],
    ['Britons', '', '#formation-', { to: '/formations?civ=Britons&route=' }],
    ['Britons', '', '#formation-%E0%A4%A', { to: '/formations?civ=Britons&route=%25E0%25A4%25A', focusRouteId: '%E0%A4%A' }],
    ['Armenians', '', '#formations', { to: '/formations?civ=Armenians' }],
    ['Armenians', '?tab=formations', '', { to: '/formations?civ=Armenians' }],
    ['Armenians', '?tab=formations', '#', { to: '/formations?civ=Armenians' }],
    ['Armenians', '?tab=formations', '#techtree', null],
    ['Armenians', '?tab=formations', '#history', null],
    ['Armenians', '?tab=formations', '#bonuses', null],
    ['Armenians', '?civList=q%3DFranks', '#techtree', null],
  ])('resolves legacy redirect (%s, %j, %j)', (civ, search, hash, expected) => {
    expect(resolveLegacyCivFormationRedirect(civ, search, hash)).toEqual(expected);
  });

  it.each<[string, unknown]>([
    ['', { kind: 'empty', age: AGE_DEF }],
    ['?age=3', { kind: 'empty', age: { kind: 'explicit', age: 3 } }],
    ['?age=1', { kind: 'invalid-age', age: { kind: 'invalid', reason: 'unknown' } }],
    ['?age=', { kind: 'invalid-age', age: { kind: 'invalid', reason: 'blank' } }],
    ['?age=2&age=3', { kind: 'invalid-age', age: { kind: 'invalid', reason: 'duplicate' } }],
    ['?civ=', { kind: 'invalid-civ', reason: 'blank', rawCiv: '', age: AGE_DEF }],
    ['?civ=   ', { kind: 'invalid-civ', reason: 'blank', rawCiv: '   ', age: AGE_DEF }],
    ['?civ=Atlantis', { kind: 'invalid-civ', reason: 'unknown', rawCiv: 'Atlantis', age: AGE_DEF }],
    ['?route=britons-feudal-archer', { kind: 'invalid-civ', reason: 'missing-with-route', age: AGE_DEF }],
    ['?route=', { kind: 'invalid-civ', reason: 'missing-with-route', age: AGE_DEF }],
    ['?pick=359', { kind: 'invalid-civ', reason: 'missing-with-pick', age: AGE_DEF }],
    ['?civ=Franks&civ=Britons', { kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks', age: AGE_DEF }],
    ['?civ=Franks&civ=Franks', { kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks', age: AGE_DEF }],
    ['?civ=armenians', { kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians', mode: { kind: 'default' }, funCategory: 'all', funCategoryInvalid: false, route: { kind: 'default' }, age: AGE_DEF, pick: PICK_DEF, batch: BATCH_DEF, queue: QUEUE_DEF, steady: STEADY_DEF }],
    ['?civ=armenians&route=&age=3&pick=359', { kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians&route=&age=3&pick=359', mode: { kind: 'default' }, funCategory: 'all', funCategoryInvalid: false, route: { kind: 'invalid', reason: 'blank' }, age: { kind: 'explicit', age: 3 }, pick: { kind: 'explicit', raw: '359' }, batch: BATCH_DEF, queue: QUEUE_DEF, steady: STEADY_DEF }],
    ['?civ=armenians&route=a&route=b', { kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians&route=a&route=b', mode: { kind: 'default' }, funCategory: 'all', funCategoryInvalid: false, route: { kind: 'invalid', reason: 'duplicate' }, age: AGE_DEF, pick: PICK_DEF, batch: BATCH_DEF, queue: QUEUE_DEF, steady: STEADY_DEF }],
    ['?civ=Armenians&route=armenians-composite-bowman-infantry', { kind: 'civ', civ: 'Armenians', needsCanonicalize: false, canonicalSearch: '?civ=Armenians&route=armenians-composite-bowman-infantry', mode: { kind: 'default' }, funCategory: 'all', funCategoryInvalid: false, route: { kind: 'explicit', routeId: 'armenians-composite-bowman-infantry' }, age: AGE_DEF, pick: PICK_DEF, batch: BATCH_DEF, queue: QUEUE_DEF, steady: STEADY_DEF }],
    ['?civ=Armenians&age=foo&pick=', { kind: 'civ', civ: 'Armenians', needsCanonicalize: false, canonicalSearch: '?civ=Armenians&age=foo&pick=', mode: { kind: 'default' }, funCategory: 'all', funCategoryInvalid: false, route: { kind: 'default' }, age: { kind: 'invalid', reason: 'unknown' }, pick: { kind: 'invalid', reason: 'blank' }, batch: BATCH_DEF, queue: QUEUE_DEF, steady: STEADY_DEF }],
  ])('parses /formations query %j', (search, expected) => {
    expect(parseFormationsQuery(search, civs)).toEqual(expected);
  });

  it('rejects duplicate pick query parameter', () => {
    expect(parseFormationsQuery('?civ=Armenians&pick=359&pick=567', civs)).toMatchObject({ kind: 'civ', pick: { kind: 'invalid', reason: 'duplicate' } });
  });

  it('handles implicit steady params on default Franks entry and rejects missing civ with all 6 keys (issue 2615)', () => {
    const barePace = parseFormationsQuery('?pace=2', civs);
    expect(barePace).toMatchObject({ kind: 'empty', age: AGE_DEF, steady: { kind: 'valid', values: { mode: 'pace', paceMinutes: 2 } } });
    const crossAge = parseFormationsQuery('?age=2&pace=2', civs);
    expect(crossAge).toEqual({ kind: 'empty', age: { kind: 'explicit', age: 2 }, needsCanonicalize: true, canonicalSearch: '?age=2' });
    const badSteady = parseFormationsQuery('?pace=9', civs);
    expect(badSteady).toMatchObject({ kind: 'empty', age: AGE_DEF, steady: { kind: 'invalid' } });
    for (const [q, reason] of [
      ['?route=franks-feudal-scouts', 'missing-with-route'],
      ['?pick=359', 'missing-with-pick'],
      ['?n=30', 'missing-with-batch'],
      ['?unlock=47', 'missing-with-batch'],
      ['?ctech=924', 'missing-with-batch'],
      ['?queue=569:101:2', 'missing-with-batch'],
    ] as const) {
      expect(parseFormationsQuery(q, civs)).toMatchObject({ kind: 'invalid-civ', reason });
    }
  });

  it('decodes the complete 1,726-case link matrix including 238 historical entries without silent correction', () => {
    const postPhaseOneRouteIds = new Set([
      'hindustani-ghulam-escort', 'malay-elite-elephant-arbalester', 'sicilians-cavalier-arbalester', 'saxons-arbalester-guard',
      'vietnamese-halberdier-rattan', 'poles-obuch-arbalest', 'bohemians-halberdier-arbalester-artillery', 'mapuche-imperial-bolas-hold',
      'japanese-champion-arbalester', 'shu-arbalester-anti-cavalry', 'wu-halberdier-arbalester', 'britons-castle-crossbow-pikeman',
      'britons-imperial-arbalester-halberdier', 'persians-halberdier-crossbow-savar-hand-cannon', 'burgundians-flemish-militia-handcannon',
      'cumans-halberdier-kipchak', 'khmer-halberdier-heavy-scorpion', 'gurjaras-camel-elephant-archer', 'slavs-halberdier-heavy-scorpion',
    ]);
    const entries = civFormationContent.flatMap((entry) => legacyFormationRoutes(entry.routes).map((route) => ({ civ: entry.civ, route })));
    expect(entries).toHaveLength(144);
    expect(entries.filter(({ route }) => !postPhaseOneRouteIds.has(route.id))).toHaveLength(126);
    const counts = { ageOnly: 0, open: 0, invalidRoute: 0, invalidAge: 0, invalidPick: 0, legacy: 0, total: 0 };
    const tally = (kind: keyof typeof counts, historical = false) => {
      if (kind !== 'legacy' && kind !== 'total') counts[kind] += 1;
      counts.total += 1;
      if (historical) counts.legacy += 1;
    };
    const civState = (search: string) => {
      const st = parseFormationsQuery(search, civs);
      if (st.kind !== 'civ') throw new Error(`expected civ state for ${search}, got ${st.kind}`);
      return st;
    };
    const ownedRoute = (civ: string, routeId: string) => civFormationContent.find((e) => e.civ === civ)?.routes.find((r) => r.id === routeId);

    const validateAgeOnly = (civ: string, search: string, age?: 2 | 3 | 4, historical = false) => {
      tally('ageOnly', historical);
      const st = civState(search);
      expect([st.civ, st.route, st.pick, st.age]).toEqual([civ, { kind: 'default' }, PICK_DEF, age === undefined ? AGE_DEF : { kind: 'explicit', age }]);
      expect(formationRoutesForAge(civ, age ?? 2).some((r) => r.candidate !== true)).toBe(true);
    };
    const validateOpen = (civ: string, routeId: string, search: string, pick?: string, expectedGroupIndex = 0, historical = false) => {
      tally('open', historical);
      const st = civState(search);
      expect([st.civ, st.route]).toEqual([civ, { kind: 'explicit', routeId }]);
      const route = ownedRoute(civ, routeId)!;
      expect(route, `${civ}/${routeId}`).toBeTruthy();
      const res = resolveFormationPick(route, pick ?? null);
      expect(res.ok, `${civ}/${routeId}/${pick ?? '默认'}`).toBe(true);
      if (!res.ok) throw new Error(`pick rejected for ${routeId}`);
      expect(res.groupIndex).toBe(expectedGroupIndex);
      expect(res.units).toEqual([...new Set([...route.units.core, ...(route.units.choices?.[res.groupIndex] ?? [])])]);
    };

    for (const civ of civs) {
      validateAgeOnly(civ.en, `?civ=${civ.en}`);
      for (const [search, hash] of [['?tab=formations', ''], ['', '#formations']] as const) {
        expect(resolveLegacyCivFormationRedirect(civ.en, search, hash)?.to).toBe(`/formations?civ=${civ.en}`);
        validateAgeOnly(civ.en, `?civ=${civ.en}`, undefined, true);
      }
      for (const age of [2, 3, 4] as const) validateAgeOnly(civ.en, `?civ=${civ.en}&age=${age}`, age);
    }
    for (const { civ, route } of entries) {
      expect(resolveLegacyCivFormationRedirect(civ, '', `#formation-${route.id}`)).toEqual({ to: `/formations?civ=${civ}&route=${route.id}`, focusRouteId: route.id });
      validateOpen(civ, route.id, `?civ=${civ}&route=${route.id}`, undefined, 0, !postPhaseOneRouteIds.has(route.id));
      validateOpen(civ, route.id, `?civ=${civ}&route=${route.id}`);
      validateOpen(civ, route.id, `?civ=${civ}&age=2&route=${route.id}`);

      const wrongCiv = civs.find((item) => item.en !== civ)!.en;
      expect(ownedRoute(civState(`?civ=${wrongCiv}&route=${route.id}`).civ, route.id)).toBeUndefined();
      tally('invalidRoute');
      expect(civState(`?civ=${civ}&route=${route.id}&age=2&age=3`).age).toEqual({ kind: 'invalid', reason: 'duplicate' });
      tally('invalidAge');
      expect(civState(`?civ=${civ}&route=${route.id}&route=${route.id}`).route).toEqual({ kind: 'invalid', reason: 'duplicate' });
      tally('invalidRoute');
      expect(civState(`?civ=${civ}&age=${route.age}&route=${route.id}&pick=`).pick).toEqual({ kind: 'invalid', reason: 'blank' });
      tally('invalidPick');
      if (!route.units.choices?.length) {
        expect(resolveFormationPick(route, String(route.units.core[0]))).toMatchObject({ ok: false, reason: 'no-choices' });
        tally('invalidPick');
        validateOpen(civ, route.id, `?civ=${civ}&age=${route.age}&route=${route.id}`);
      } else {
        for (const [groupIndex, group] of route.units.choices.entries()) {
          const pick = group.join('.');
          validateOpen(civ, route.id, `?civ=${civ}&age=${route.age}&route=${route.id}&pick=${pick}`, pick, groupIndex);
          expect(civState(`?civ=${civ}&age=${route.age}&route=${route.id}&pick=${pick}&pick=${pick}`).pick).toEqual({ kind: 'invalid', reason: 'duplicate' });
          tally('invalidPick');
        }
      }
    }
    for (const [civ, routeId, group] of [
      ['Georgians', 'georgians-monaspa-field', [441, 474]],
      ['Malians', 'malians-farimba-cav-champ-field', [283, 330]],
      ['Magyars', 'magyars-huszar-trash-zero-gold', [871, 6]],
      ['Magyars', 'magyars-huszar-trash-zero-gold', [359, 871]],
      ['Incas', 'incas-kamayuk-ranged-trebuchet', [881, 6, 331]],
      ['Incas', 'incas-kamayuk-ranged-trebuchet', [881, 185, 331]],
    ] as const) {
      const route = ownedRoute(civ, routeId)!;
      expect(route.units.choices).toContainEqual(group);
      expect(resolveFormationPick(route, [...group].reverse().join('.'))).toMatchObject({ ok: false, reason: 'not-found' });
      tally('invalidPick');
      expect(resolveFormationPick(route, String(group[0]))).toMatchObject({ ok: false, reason: 'partial' });
      tally('invalidPick');
    }
    expect(counts).toEqual({ ageOnly: 336, open: 617, invalidRoute: 288, invalidAge: 144, invalidPick: 341, legacy: 238, total: 1726 });
  });

  it('builds share URLs for root and subpath deployments, formats feedback link & matches civ tool return', () => {
    expect(buildFormationsSearch({ civ: 'Armenians', route: 'armenians-composite-bowman-infantry' })).toBe('?civ=Armenians&route=armenians-composite-bowman-infantry');
    expect(buildFormationsSearch({ civ: 'Armenians', age: 4, route: 'armenians-composite-bowman-infantry', pick: '567' })).toBe(
      '?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&pick=567',
    );
    expect(buildFormationsShareUrl('http://localhost:4173/#/formations?civ=Britons', { civ: 'Britons', route: 'britons-feudal-archer' })).toBe(
      'http://localhost:4173/#/formations?civ=Britons&route=britons-feudal-archer',
    );
    expect(buildFormationsShareUrl('https://linhongcun.github.io/aoe2-analyzer/#/formations?civ=Britons', { civ: 'Britons', route: 'britons-feudal-archer' })).toBe(
      'https://linhongcun.github.io/aoe2-analyzer/#/formations?civ=Britons&route=britons-feudal-archer',
    );
    const fbParams = new URL(feedbackUrl({ pathname: '/formations', search: '?civ=Armenians&route=armenians-composite-bowman-infantry', href: 'https://example.test/#/formations?civ=Armenians', ua: 'test-ua' })).searchParams;
    expect(fbParams.get('title')).toBe('页面 formations');
    expect(fbParams.get('body')).toContain('文明：Armenians');

    const snap = { sourceKey: 'k1', sourcePath: '/civ/Armenians', sourceSearch: '', sourceHash: '', sourceIdx: 2, civ: 'Armenians', targetTestId: 'civ-profile-tool-formations', destinationPath: '/formations', scrollY: 1800 };
    const loc = { civ: 'Armenians', key: 'k1', pathname: '/civ/Armenians', search: '', hash: '' };
    expect(matchesCivToolReturn(snap, loc, { idx: 3, pathname: '/formations' }, { key: 'k1', idx: 2 })).toBe(true);
    expect(matchesCivToolReturn(snap, loc, { idx: 4, pathname: '/formations' }, { key: 'k1', idx: 2 })).toBe(false);
    expect(matchesCivToolReturn(snap, loc, { idx: 3, pathname: '/compare' }, { key: 'k1', idx: 2 })).toBe(false);
  });
});

describe('Single dynamic chunk & zero heavy static dependency guards', () => {
  it('keeps CivDetailPage isolated and FormationsPage static runtime graph free of heavy calculators', () => {
    const civReachable = reachableFrom('src/app/CivDetailPage.tsx', buildStaticImportGraph(true));
    for (const p of ['src/domain/civFormations.ts', 'src/data/civFormations.ts', 'data/content/civ-formations.json']) expect(civReachable.has(p)).toBe(false);
    expect([...civReachable].filter((file) => file.startsWith('src/features/formations/'))).toEqual([]);

    const civStatic = reachableFrom('src/app/CivDetailPage.tsx', buildStaticImportGraph(false));
    for (const forbidden of [
      'data/game/page-metadata.json',
      'data/content/civ-formations.json',
      'src/data/core.ts',
      'src/features/civs/components/CivDetailShareCard.tsx',
    ]) {
      expect(civStatic.has(forbidden), `CivDetailPage 静态图不得直达 ${forbidden}`).toBe(false);
    }

    const formationsStatic = reachableFrom('src/features/formations/FormationsPage.tsx', buildStaticImportGraph(false));
    for (const forbidden of [
      'src/domain/civFormations.ts', 'src/data/civFormations.ts', 'data/content/civ-formations.json',
      'src/domain/formationEconomics.ts', 'src/domain/armyCost.ts',
      'src/data/armyResearch.ts', 'src/domain/duelBudget.ts', 'src/domain/duelFighter.ts', 'src/data/eco.ts',
      'data/game/eco.json', 'src/domain/production.ts', 'src/domain/mixedFight.ts', 'src/domain/simulator.ts', 'src/data/core.ts',
    ]) {
      expect(formationsStatic.has(forbidden), `FormationsPage 静态图不得直达 ${forbidden}`).toBe(false);
    }

    const runtimeConsumers = sourceFiles().flatMap((file: string) =>
      parseImports(file).filter((e: { typeOnly: boolean; to: string | null }) => !e.typeOnly && e.to === 'src/domain/civFormations.ts').map((e: { from: string }) => e.from),
    );
    expect(runtimeConsumers).toEqual([
      'src/features/duel/logic/mixedSteadyLoad.ts',
      'src/features/formations/logic/formationsLoader.ts',
      'src/features/production/useProductionFormationOrigin.ts',
      'src/features/strategy/useLazyCivFormations.ts',
    ]);
    for (const dynConsumer of ['src/features/duel/logic/mixedSteadyLoad.ts', 'src/features/production/useProductionFormationOrigin.ts', 'src/features/strategy/useLazyCivFormations.ts']) {
      expect(
        (parseImports(join(ROOT, dynConsumer)) as { typeOnly?: boolean; to?: string; dynamic?: boolean }[])
          .filter((e) => !e.typeOnly && e.to === 'src/domain/civFormations.ts')
          .every((e) => e.dynamic === true),
      ).toBe(true);
    }
    for (const forbidden of ['src/domain/civFormations.ts', 'src/data/civFormations.ts', 'data/content/civ-formations.json']) {
      expect(reachableFrom('src/features/production/Production.tsx', buildStaticImportGraph(false)).has(forbidden), `Production.tsx 静态图不得直达 ${forbidden}`).toBe(false);
      expect(reachableFrom('src/features/strategy/StrategyPage.tsx', buildStaticImportGraph(false)).has(forbidden), `StrategyPage.tsx 静态图不得直达 ${forbidden}`).toBe(false);
    }
    for (const edge of parseImports(join(ROOT, 'src/features/formations/logic/formationActions.ts'))) {
      if (edge.to === 'src/domain/civFormations.ts') expect(edge.typeOnly).toBe(true);
    }
  });
});

describe('Formation actions description, Trebuchet 331 exceptions, partial support & choice-1 fixture', () => {
  it('verifies all 325 live routes and exact 11 Trebuchet 331 exceptions with single-side PK links', async () => {
    const trebuchetRoutes: string[] = [];
    for (const entry of civFormationContent) {
      for (const route of entry.routes.filter((r) => r.style !== 'fun')) {
        let bundle = (await projectFormationBundle(entry.civ, route, CORE_CATALOG))!;
        const requiredUnlockIds = bundle.batch.evaluation.requiredUnlocks.map((u) => u.techId);
        if (requiredUnlockIds.length > 0) {
          bundle = (await projectFormationBundle(entry.civ, route, CORE_CATALOG, {
            batchQuery: { kind: 'valid', values: { total: 30, hasExplicitTotal: false, unlockTechIds: requiredUnlockIds } },
          }))!;
        }
        const desc = describeBatchFormationActions(bundle.batch);
        expect(bundle.batch.evaluation.pricingStatus, route.id).toBe('exact');
        expect(desc.duelHref, route.id).toBeTruthy();
        expect(desc.productionHref, route.id).toBeTruthy();
        expect(desc.partialNotes, route.id).toEqual([]);

        const duelParams = new URL(`https://test.local${desc.duelHref}`).searchParams;
        expect(duelParams.has('mb'), `${route.id} omits mb`).toBe(false);
        const decodedDuel = decodeMixedDuel(duelParams);
        expect([decodedDuel.errors, decodedDuel.bPending], route.id).toEqual([[], true]);

        const defaultUnits = [...new Set([...route.units.core, ...(route.units.choices?.[0] ?? [])])];
        if (defaultUnits.includes(331)) {
          trebuchetRoutes.push(route.id);
          expect(bundle.batch.duel.trebuchetExcluded, route.id).toBe(true);
          expect(desc.trebuchetNote, route.id).toBeTruthy();
          expect(bundle.batch.duel.aFieldRows.map((r) => r.unitId), route.id).not.toContain(331);
          expect(bundle.batch.production.rowSites.map((r) => r.unitId), route.id).toContain(331);
        } else {
          expect([bundle.batch.duel.trebuchetExcluded, desc.trebuchetNote], route.id).toEqual([false, null]);
        }
      }
    }
    expect(trebuchetRoutes.sort()).toEqual([
      'china-cavalier-chu-ko-nu', 'china-chu-ko-nu', 'china-fire-lancer-tower', 'incas-kamayuk-arbalester-trebuchet',
      'incas-kamayuk-ranged-trebuchet', 'japanese-halberdier-hca-trebuchet', 'japanese-samurai-light-cavalry',
      'magyars-huszar-hca', 'magyars-paladin-hca-trebuchet', 'saxons-retainer-tower', 'sicilians-serjeant-light-cavalry',
    ]);
  }, 30000);

  it('rejects unmodeled single-unit fixture, cross-age partial fixture & locks Armenians choice-1 fixture', async () => {
    const monkRoute: CivFormationRoute = { id: 'fixture-monk-only', title: '僧侣夹具', age: 3, units: { core: [125] }, weakness: '测试短板' };
    const monkActions = describeBatchFormationActions((await projectFormationBundle('Aztecs', monkRoute, CORE_CATALOG))!.batch);
    expect(monkActions.duelHref).toBeUndefined();
    expect(monkActions.duelBlockedReason).toContain('战斗模型不支持');
    expect(monkActions.productionHref).toBeTruthy();

    const partialRoute: CivFormationRoute = { id: 'fixture-partial-age', title: '部分时代可用夹具', age: 2, units: { core: [4, 569] }, weakness: '测试短板' };
    const partialBundle = (await projectFormationBundle('Franks', partialRoute, CORE_CATALOG))!;
    const partialActions = describeBatchFormationActions(partialBundle.batch);
    expect([partialBundle.view.unavailable, partialBundle.view.readiness.status, partialBundle.batch.evaluation.pricingStatus]).toEqual([true, 'unavailable', 'unavailable']);
    expect([partialActions.duelHref, partialActions.canOpenProductionModal, partialActions.productionHref]).toEqual([undefined, false, undefined]);

    const fixtureRoute: CivFormationRoute = { id: 'armenians-composite-bowman-infantry', title: '复合弓手配步兵', age: 4, units: { core: [1802], choices: [[359], [567]] }, weakness: '测试夹具短板' };
    const fixtureBundle = (await projectFormationBundle('Armenians', fixtureRoute, CORE_CATALOG))!;
    expect([fixtureBundle.view.unavailable, fixtureBundle.view.selectedGroupIndex]).toEqual([false, 0]);
    const decodedDuel = decodeMixedDuel(new URL(`https://test.local${fixtureBundle.batch.duel.href}`).searchParams);
    expect([decodedDuel.errors, decodedDuel.input.a.rows.map((r) => r.uid)]).toEqual([[], ['1802', '359']]);
    const decodedReadinessProd = decodeProduction(new URL(`https://test.local${fixtureBundle.view.readiness.productionHref}`).search);
    expect([decodedReadinessProd.errors, decodedReadinessProd.config.rows]).toEqual([[], [{ unit: 1802, building: 82, count: '1' }, { unit: 359, building: 12, count: '1' }]]);
    const decodedBatchProd = decodeProduction(new URL(`https://test.local${fixtureBundle.batch.production.href}`).search);
    expect([decodedBatchProd.errors, decodedBatchProd.config.rows.map(({ unit, building }) => ({ unit, building }))]).toEqual([[], [{ unit: 1802, building: 82 }, { unit: 359, building: 12 }]]);
    expect(decodedDuel.input.a.rows.map((r) => r.uid)).not.toContain('567');
    expect(decodedReadinessProd.config.rows.map((r) => r.unit)).not.toContain(567);
    expect(decodedBatchProd.config.rows.map((r) => r.unit)).not.toContain(567);
  });

  it('derives automatic continuation ledgers and preserves validated explicit assumptions', async () => {
    expect(civFormationContent.flatMap((entry) => entry.routes).filter((route) => Object.hasOwn(route, 'priorTechs'))).toHaveLength(17);
    const china = await projectFormationBundle('Chinese', findFormationRoute('Chinese', 'china-arbalest-zero-castle')!, CORE_CATALOG, { pick: '359' });
    expect(china?.view.readiness.continuation).toEqual({ priorLabels: ['弩手'], remainingCost: { Food: 773.5, Gold: 884 } });

    const vikingsRoute = findFormationRoute('Vikings', 'vikings-bogsveigar-arbalest-pikeman')!;
    const vikings = await projectFormationBundle('Vikings', vikingsRoute, CORE_CATALOG);
    expect(vikings?.view.readiness.continuation).toEqual({ priorLabels: ['弩手'], remainingCost: { Food: 610, Gold: 440 } });
    expect(vikings?.view.readiness.upgradeContinuationNote).toBe('若已完成弩手升级，还需 610 食物 440 黄金。');
    expect((await projectFormationBundle('Vikings', vikingsRoute, CORE_CATALOG, { pick: '567' }))?.view.readiness.continuation).toEqual({
      priorLabels: ['弩手', '长剑士'], remainingCost: { Food: 1300, Gold: 800 },
    });

    const spanish = await projectFormationBundle('Spanish', findFormationRoute('Spanish', 'paladin-skirmisher')!, CORE_CATALOG);
    expect(spanish?.view.readiness.continuation).toEqual({ priorLabels: ['重装骑士'], remainingCost: { Food: 1300, Wood: 230, Gold: 880 } });

    const saxonsRoute = findFormationRoute('Saxons', 'saxons-mounted-crossbow-field')!;
    expect((await projectFormationBundle('Saxons', saxonsRoute, CORE_CATALOG))?.view.readiness.continuation).toBeNull();
    expect((await projectFormationBundle('Saxons', saxonsRoute, CORE_CATALOG, { pick: '2704' }))?.view.readiness.continuation).toBeNull();
    expect((await projectFormationBundle('Saxons', saxonsRoute, CORE_CATALOG, { pick: '492' }))?.view.readiness.continuation).toEqual({
      priorLabels: ['弩手'], remainingCost: { Food: 450, Gold: 350 },
    });
  });

  it('issue 2621: shared/ui/supply 静态闭包零重依赖、loader trialPopQuery 透传与裸 ?n=30 锁', async () => {
    const graph = buildStaticImportGraph(false);
    const supplyReach = reachableFrom('src/shared/ui/supply/index.ts', graph);
    for (const forbidden of [
      'src/data/core.ts', 'src/data/eco.ts', 'data/game/eco.json', 'src/domain/production.ts',
      'src/domain/civFormations.ts', 'src/data/relicIncome.ts', 'src/domain/relicIncome.ts',
    ]) {
      expect(supplyReach.has(forbidden), `shared/ui/supply 不得静态引入 ${forbidden}`).toBe(false);
    }

    expect(parseFormationsQuery('?n=30', civs)).toMatchObject({ kind: 'invalid-civ', reason: 'missing-with-batch' });

    const frRoute = findFormationRoute('Franks', 'franks-paladin-skirmisher')!;
    const steadyQuery = { kind: 'valid' as const, values: defaultFormationSteadyValues(false) };
    const batchQuery = { kind: 'valid' as const, values: { hasExplicitTotal: false as const } };
    const queueQuery = { kind: 'default' as const };
    const req = async (trialPopQuery: Parameters<typeof serializeTrialPopKey>[0]) =>
      projectFormationBundleCached(
        civFormationsMod, 'Franks', frRoute, '', null,
        { batchKey: `v:auto|${serializeTrialPopKey(trialPopQuery)}`, queueKey: 'default', steadyKey: 'pace', relicKey: 'relic:none', batchQuery, queueQuery, steadyQuery, trialPopQuery },
        CORE_CATALOG,
      );
    const b30 = await req({ kind: 'valid', total: 30 });
    const bAbc = await req({ kind: 'invalid', raw: 'abc', reason: 'invalid-format' });
    const b201 = await req({ kind: 'invalid', raw: '201', reason: 'out-of-range' });
    const bAbs = await req({ kind: 'absent' });
    const b70 = await req({ kind: 'valid', total: 70 });
    const b30Again = await req({ kind: 'valid', total: 30 });
    expect(b30Again).toBe(b30);
    expect([b30.batch.evaluation.total, b30.batch.manualTrial?.status, b30.batch.manualTrial?.evaluation?.total]).toEqual([88, 'ready', 30]);
    expect([bAbc.batch.manualTrial?.status, b201.batch.manualTrial?.status, bAbs.batch.manualTrial, b70.batch.manualTrial?.evaluation?.total]).toEqual(['invalid-pop', 'invalid-pop', null, 70]);
  });

  it('issue 2635: dual-track URL conflict order, scale conservation, 201 block & 10/10 fun PK round-trip idempotency', async () => {
    expect(parseFormationsQuery('?mode=fun', civs)).toMatchObject({ kind: 'fun-collection', funCategory: 'all', funCategoryInvalid: false });
    expect(parseFormationsQuery('?mode=fun&funCategory=tower-push', civs)).toMatchObject({ kind: 'fun-collection', funCategory: 'tower-push', funCategoryInvalid: false });
    expect(parseFormationsQuery('?mode=fun&funCategory=bad', civs)).toMatchObject({ kind: 'fun-collection', funCategory: 'all', funCategoryInvalid: true });
    expect(parseFormationsQuery('?mode=bad', civs)).toMatchObject({ kind: 'invalid-mode' });
    expect(parseFormationsQuery('?mode=', civs)).toMatchObject({ kind: 'invalid-mode' });
    expect(parseFormationsQuery('?mode=fun&mode=fun', civs)).toMatchObject({ kind: 'invalid-mode' });
    // 显式常规路线冲突链接不提前剥离 age=3 与 pick
    const conflict = parseFormationsQuery('?civ=Bulgarians&mode=fun&route=bulgarians-krepost-konnik&age=3&pick=1255', civs);
    expect(conflict).toMatchObject({ kind: 'civ', civ: 'Bulgarians', mode: { kind: 'fun' }, age: { kind: 'explicit', age: 3 }, pick: { kind: 'explicit', raw: '1255' } });
    // formationRoutesFor 默认排除趣味，findFormationRoute 查全量
    expect((formationRoutesFor('Koreans') ?? []).some((r) => r.style === 'fun')).toBe(false);
    expect(findFormationRoute('Koreans', 'koreans-fun-fire-lancer-keep')?.style).toBe('fun');
    expect(await projectFormationBundle('Koreans', findFormationRoute('Koreans', 'koreans-fun-fire-lancer-keep')!, CORE_CATALOG)).toBeNull();
    // 最大余数缩放保证每行 >= 1 与总数守恒
    const bohemRows = [{ uid: 359, qty: 50 }, { uid: 1706, qty: 14 }, { uid: 1709, qty: 4 }];
    for (const target of [3, 4, 17, 68, 120, 200]) {
      const scaled = scaleFunFieldRows(bohemRows, target);
      expect(scaled.reduce((s, r) => s + r.qty, 0), `target=${target}`).toBe(target);
      expect(scaled.every((r) => r.qty >= 1)).toBe(true);
    }
    expect(parseFunFieldCountDraft('201', 1)).toMatchObject({ valid: false, overMax: true });
    expect(parseFunFieldCountDraft('2', 3)).toMatchObject({ valid: false, overMax: false });

    const expectedTechCounts: Record<string, number> = {
      Malians: 26, Koreans: 18, Saxons: 18, Sicilians: 19, Bulgarians: 18,
      Georgians: 18, Teutons: 16, Spanish: 15, Bohemians: 10, Byzantines: 15,
    };
    const entries = allFunFormationEntries();
    expect(entries).toHaveLength(10);
    for (const { civ, route } of entries) {
      const preview = await projectFunFormation(civ, route, CORE_CATALOG);
      expect(preview.aTechIds.length, civ).toBe(expectedTechCounts[civ]);
      expect(preview.overSim2dCap, civ).toBe(false);
      expect(preview.trainTotalError, civ).toBe(false);
      const q = new URL(`https://test.local${preview.duelHref}`).searchParams;
      expect(q.get('rule')).toBe(MIXED_RULE);
      expect(q.get('data')).toMatch(/^DE-188329-[a-f0-9]{8}$/);
      const decoded = decodeMixedDuel(q);
      expect(decoded.errors, civ).toEqual([]);
      expect(decoded.bPending, civ).toBe(true);
      expect(mixedRawBuildingsDirty(q), civ).toBe(false);
      const sanitized = sanitizeMixedDuelBuildings(CORE_CATALOG, decoded.input);
      expect(sanitized.changed, civ).toBe(false);
      const reEncoded = encodeMixedDuelPendingB({ rule: sanitized.input.rule, data: sanitized.input.data, a: sanitized.input.a }).toString();
      expect(reEncoded, civ).toBe(q.toString());
    }
  });

  it('issue 2635 R1 fixes: single-source scalePlan, hard invalid age on fun URLs, and funCategory typo preservation', async () => {
    // P1-2：高丽 201 / 109 与波希米亚 200 的 scalePlan 前后行与编码后的 ma.rows 严格一致
    const krRoute = findFormationRoute('Koreans', 'koreans-fun-fire-lancer-keep')!;
    const kr201 = await projectFunFormation('Koreans', krRoute, CORE_CATALOG, 201);
    expect(kr201.scalePlan.beforeFromRecommended).toBe(true);
    expect(kr201.scalePlan.beforeTotal).toBe(25);
    expect(kr201.scalePlan.beforeRows.map((r) => r.qty)).toEqual([25]);
    expect(kr201.scalePlan.afterTotal).toBe(108);
    expect(kr201.scalePlan.afterEntityTotal).toBe(120);
    expect(decodeMixedDuel(new URL(`https://test.local${kr201.scalePlan.duelHref}`).searchParams).input.a.rows).toEqual([{ uid: '1903', qty: '108' }]);

    const kr109 = await projectFunFormation('Koreans', krRoute, CORE_CATALOG, 109);
    expect(kr109.scalePlan.beforeFromRecommended).toBe(false);
    expect(kr109.scalePlan.beforeTotal).toBe(109);
    expect(kr109.scalePlan.beforeRows.map((r) => r.qty)).toEqual([109]);
    expect(kr109.scalePlan.afterTotal).toBe(108);
    expect(decodeMixedDuel(new URL(`https://test.local${kr109.scalePlan.duelHref}`).searchParams).input.a.rows).toEqual([{ uid: '1903', qty: '108' }]);

    const bhRoute = findFormationRoute('Bohemians', 'bohemians-fun-hussite-fortress')!;
    const bhBase = await projectFunFormation('Bohemians', bhRoute, CORE_CATALOG);
    expect(bhRoute.title).toBe('长戟战车榴弹炮移动堡垒');
    expect(bhBase.targetFieldTotal).toBe(68);
    expect(bhBase.fieldRows.map(({ uid, qty }) => ({ uid, qty }))).toEqual([{ uid: 359, qty: 50 }, { uid: 1706, qty: 14 }, { uid: 1709, qty: 4 }]);
    expect(bhBase.trainTotal?.total).toEqual({ Food: 1750, Wood: 3690, Gold: 2020 });
    expect(bhBase.includesChemistryAuto).toBe(true);
    expect(bhBase.hasBuildings).toBe(false);
    expect(bhBase.aTechIds).toEqual([67, 68, 74, 75, 76, 77, 215, 377, 602, 784]);
    const bhStd = findFormationRoute('Bohemians', 'bohemians-hussite-wagon-handcannon-houfnice')!;
    expect(bhStd.weakness).toBe('缺反骑前排，被纯重骑或波兰翼骑正面强冲易崩且贴脸混战榴弹炮友伤极重；战车受城堡产能约束且推进偏慢。');
    expect(bhStd.when).toBe('黄金充裕且对手以步兵、弓兵为主时启用，严格战车居前、火枪居中、榴弹炮殿后并防多线绕袭；资源吃紧或遇重骑、翼骑强冲先转长戟护炮。');

    const bh200 = await projectFunFormation('Bohemians', bhRoute, CORE_CATALOG, 200);
    expect(bh200.scalePlan.beforeTotal).toBe(200);
    expect(bh200.scalePlan.beforeRows.map((r) => r.qty)).toEqual([147, 41, 12]);
    expect(bh200.scalePlan.afterRows.map((r) => r.qty)).toEqual([88, 25, 7]);
    expect(bh200.scalePlan.afterTotal).toBe(120);
    expect(bh200.scalePlan.afterEntityTotal).toBe(120);
    const bhDecoded = decodeMixedDuel(new URL(`https://test.local${bh200.scalePlan.duelHref}`).searchParams).input.a.rows;
    expect(bhDecoded).toEqual(bh200.scalePlan.afterRows.map((r) => ({ uid: String(r.uid), qty: String(r.qty) })));

    // P1-4：坏 age 在趣味 URL 下保持 invalid（不得被静默剥除或误路由为未收录）
    expect(parseFormationsQuery('?civ=Koreans&mode=fun&age=bogus', civs)).toMatchObject({ kind: 'civ', civ: 'Koreans', mode: { kind: 'fun' }, age: { kind: 'invalid' } });
    expect(parseFormationsQuery('?civ=Koreans&mode=fun&age=4&age=3', civs)).toMatchObject({ kind: 'civ', civ: 'Koreans', mode: { kind: 'fun' }, age: { kind: 'invalid' } });

    // P2-1：funCategory=typo 保留在规范 URL 中以展示筛选恢复提示
    expect(parseFormationsQuery('?mode=fun&funCategory=typo', civs)).toMatchObject({
      kind: 'fun-collection', funCategory: 'all', funCategoryInvalid: true, needsCanonicalize: false, canonicalSearch: '?mode=fun&funCategory=typo',
    });
  });
});
