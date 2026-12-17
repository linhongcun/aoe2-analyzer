import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { civs, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import {
  findFormationRoute,
  formationRoutesForAge,
  projectFormationRoute,
  projectFormationRoutes,
  resolveFormationPick,
  type CivFormationRoute,
  type FormationRouteView,
} from '../../src/domain/civFormations';
import {
  buildFormationsSearch,
  buildFormationsShareUrl,
  formationAnchor,
  isFormationAnchorHash,
  parseFormationAnchorId,
  parseFormationsQuery,
  resolveLegacyCivFormationRedirect,
} from '../../src/domain/formationRoute';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { decodeProduction } from '../../src/domain/production';
import type { Trees } from '../../src/domain/types';
import { matchesCivToolReturn } from '../../src/features/civs/components/useCivToolReturn';
import { describeFormationActions } from '../../src/features/formations/logic/formationActions';
import { feedbackUrl } from '../../src/shared/utils/feedback';
import { legacyFormationRoutes } from './legacyFormations';

let trees: Trees;

beforeAll(async () => {
  trees = await loadTrees();
});

function buildImportGraph(includeDynamicAndType: boolean): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const file of sourceFiles()) {
    for (const edge of parseImports(file)) {
      if (!edge.to) continue;
      if (!includeDynamicAndType && (edge.typeOnly || edge.dynamic)) continue;
      let list = adj.get(edge.from);
      if (!list) {
        list = [];
        adj.set(edge.from, list);
      }
      list.push(edge.to);
    }
  }
  return adj;
}

function reachableFrom(entry: string, adj: Map<string, string[]>): Set<string> {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    for (const next of adj.get(cur) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

describe('Formation route URL protocol & legacy redirects', () => {
  it('parses formation anchors safely including malformed percent-encoding', () => {
    expect(isFormationAnchorHash('#formations')).toBe(true);
    expect(isFormationAnchorHash('#formation-britons-feudal-archer')).toBe(true);
    expect(isFormationAnchorHash('#techtree')).toBe(false);
    expect(formationAnchor('abc')).toBe('formation-abc');
    expect(parseFormationAnchorId('#formations')).toBeNull();
    expect(parseFormationAnchorId('#formation-britons-feudal-archer')).toBe('britons-feudal-archer');
    expect(parseFormationAnchorId('#formation-')).toBe('');
    expect(parseFormationAnchorId('#formation-a%20b')).toBe('a b');
    // Malformed percent-encoding must not throw URIError
    expect(parseFormationAnchorId('#formation-%E0%A4%A')).toBe('%E0%A4%A');
  });

  it('resolves legacy civ formation redirects by priority and preserves non-formation anchors', () => {
    expect(resolveLegacyCivFormationRedirect('Armenians', '', '#formation-armenians-composite-bowman-infantry')).toEqual({
      to: '/formations?civ=Armenians&route=armenians-composite-bowman-infantry',
      focusRouteId: 'armenians-composite-bowman-infantry',
    });
    expect(resolveLegacyCivFormationRedirect('Britons', '?tab=techtree', '#formation-britons-feudal-archer')).toEqual({
      to: '/formations?civ=Britons&route=britons-feudal-archer',
      focusRouteId: 'britons-feudal-archer',
    });
    expect(resolveLegacyCivFormationRedirect('Britons', '', '#formation-')).toEqual({
      to: '/formations?civ=Britons&route=',
    });
    expect(resolveLegacyCivFormationRedirect('Britons', '', '#formation-%E0%A4%A')).toEqual({
      to: '/formations?civ=Britons&route=%25E0%25A4%25A',
      focusRouteId: '%E0%A4%A',
    });
    expect(resolveLegacyCivFormationRedirect('Armenians', '', '#formations')).toEqual({
      to: '/formations?civ=Armenians',
    });
    expect(resolveLegacyCivFormationRedirect('Armenians', '?tab=formations', '')).toEqual({
      to: '/formations?civ=Armenians',
    });
    expect(resolveLegacyCivFormationRedirect('Armenians', '?tab=formations', '#')).toEqual({
      to: '/formations?civ=Armenians',
    });
    expect(resolveLegacyCivFormationRedirect('Armenians', '?tab=formations', '#techtree')).toBeNull();
    expect(resolveLegacyCivFormationRedirect('Armenians', '?tab=formations', '#history')).toBeNull();
    expect(resolveLegacyCivFormationRedirect('Armenians', '?tab=formations', '#bonuses')).toBeNull();
    expect(resolveLegacyCivFormationRedirect('Armenians', '?civList=q%3DFranks', '#techtree')).toBeNull();
  });

  it('parses /formations query states including canonicalization and error boundaries', () => {
    const ageDefault = { kind: 'default' } as const;
    const pickDefault = { kind: 'default' } as const;
    const enemyNone = { kind: 'none' } as const;
    const actionDefault = { kind: 'valid', values: { tight: false, field: false } } as const;
    const batchDefault = {
      kind: 'valid',
      values: { total: 30, hasExplicitTotal: false },
    } as const;
    const queueDefault = { kind: 'default' } as const;
    expect(parseFormationsQuery('', civs)).toEqual({ kind: 'empty', age: ageDefault });
    expect(parseFormationsQuery('?age=3', civs)).toEqual({ kind: 'empty', age: { kind: 'explicit', age: 3 } });
    expect(parseFormationsQuery('?age=1', civs)).toEqual({ kind: 'invalid-age', age: { kind: 'invalid', reason: 'unknown' } });
    expect(parseFormationsQuery('?age=', civs)).toEqual({ kind: 'invalid-age', age: { kind: 'invalid', reason: 'blank' } });
    expect(parseFormationsQuery('?age=2&age=3', civs)).toEqual({ kind: 'invalid-age', age: { kind: 'invalid', reason: 'duplicate' } });
    expect(parseFormationsQuery('?civ=', civs)).toEqual({ kind: 'invalid-civ', reason: 'blank', rawCiv: '', age: ageDefault });
    expect(parseFormationsQuery('?civ=   ', civs)).toEqual({ kind: 'invalid-civ', reason: 'blank', rawCiv: '   ', age: ageDefault });
    expect(parseFormationsQuery('?civ=Atlantis', civs)).toEqual({ kind: 'invalid-civ', reason: 'unknown', rawCiv: 'Atlantis', age: ageDefault });
    expect(parseFormationsQuery('?route=britons-feudal-archer', civs)).toEqual({ kind: 'invalid-civ', reason: 'missing-with-route', age: ageDefault });
    expect(parseFormationsQuery('?route=', civs)).toEqual({ kind: 'invalid-civ', reason: 'missing-with-route', age: ageDefault });
    expect(parseFormationsQuery('?pick=359', civs)).toEqual({ kind: 'invalid-civ', reason: 'missing-with-pick', age: ageDefault });
    expect(parseFormationsQuery('?civ=Franks&civ=Britons', civs)).toEqual({ kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks', age: ageDefault });
    expect(parseFormationsQuery('?civ=Franks&civ=Franks', civs)).toEqual({ kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks', age: ageDefault });

    expect(parseFormationsQuery('?civ=armenians', civs)).toEqual({
      kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians',
      route: { kind: 'default' }, age: ageDefault, pick: pickDefault, enemy: enemyNone, action: actionDefault, batch: batchDefault, queue: queueDefault,
    });
    expect(parseFormationsQuery('?civ=armenians&route=&age=3&pick=359', civs)).toEqual({
      kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians&route=&age=3&pick=359',
      route: { kind: 'invalid', reason: 'blank' }, age: { kind: 'explicit', age: 3 }, pick: { kind: 'explicit', raw: '359' }, enemy: enemyNone, action: actionDefault, batch: batchDefault, queue: queueDefault,
    });
    expect(parseFormationsQuery('?civ=armenians&route=a&route=b', civs)).toEqual({
      kind: 'civ', civ: 'Armenians', needsCanonicalize: true, canonicalSearch: '?civ=Armenians&route=a&route=b',
      route: { kind: 'invalid', reason: 'duplicate' }, age: ageDefault, pick: pickDefault, enemy: enemyNone, action: actionDefault, batch: batchDefault, queue: queueDefault,
    });
    expect(parseFormationsQuery('?civ=Armenians&route=armenians-composite-bowman-infantry', civs)).toEqual({
      kind: 'civ', civ: 'Armenians', needsCanonicalize: false, canonicalSearch: '?civ=Armenians&route=armenians-composite-bowman-infantry',
      route: { kind: 'explicit', routeId: 'armenians-composite-bowman-infantry' }, age: ageDefault, pick: pickDefault, enemy: enemyNone, action: actionDefault, batch: batchDefault, queue: queueDefault,
    });
    expect(parseFormationsQuery('?civ=Armenians&age=foo&pick=', civs)).toEqual({
      kind: 'civ', civ: 'Armenians', needsCanonicalize: false, canonicalSearch: '?civ=Armenians&age=foo&pick=',
      route: { kind: 'default' }, age: { kind: 'invalid', reason: 'unknown' }, pick: { kind: 'invalid', reason: 'blank' }, enemy: enemyNone, action: actionDefault, batch: batchDefault, queue: queueDefault,
    });
    expect(parseFormationsQuery('?civ=Armenians&pick=359&pick=567', civs)?.kind).toBe('civ');
    expect(parseFormationsQuery('?civ=Armenians&pick=359&pick=567', civs)).toMatchObject({ pick: { kind: 'invalid', reason: 'duplicate' } });
  });

  it('decodes the complete 1,724-case link matrix including 238 historical entries without silent correction', () => {
    const postPhaseOneRouteIds = new Set([
      'hindustani-ghulam-escort',
      'malay-elite-elephant-arbalester',
      'sicilians-cavalier-arbalester',
      'saxons-arbalester-guard',
      'vietnamese-halberdier-rattan',
      'poles-obuch-arbalest',
      'bohemians-halberdier-arbalester-artillery',
      'mapuche-imperial-bolas-hold',
      'japanese-champion-arbalester',
      'shu-arbalester-anti-cavalry',
      'wu-halberdier-arbalester',
      'britons-castle-crossbow-pikeman',
      'britons-imperial-arbalester-halberdier',
      'persians-halberdier-crossbow-savar-hand-cannon',
      'burgundians-flemish-militia-handcannon',
      'cumans-halberdier-kipchak',
      'khmer-halberdier-heavy-scorpion',
      'gurjaras-camel-elephant-archer',
      'slavs-halberdier-heavy-scorpion',
    ]);

    const entries = civFormationContent.flatMap((entry) => legacyFormationRoutes(entry.routes).map((route) => ({ civ: entry.civ, route })));
    expect(entries).toHaveLength(144);
    expect(entries.filter(({ route }) => !postPhaseOneRouteIds.has(route.id))).toHaveLength(126);
    const counts: Record<'ageOnly' | 'open' | 'invalidRoute' | 'invalidAge' | 'invalidPick' | 'legacy' | 'total', number> = {
      ageOnly: 0,
      open: 0,
      invalidRoute: 0,
      invalidAge: 0,
      invalidPick: 0,
      legacy: 0,
      total: 0,
    };
    const tally = (kind: keyof typeof counts, historical = false) => {
      if (kind !== 'legacy' && kind !== 'total') counts[kind] += 1;
      counts.total += 1;
      if (historical) counts.legacy += 1;
    };
    const civState = (search: string) => {
      const state = parseFormationsQuery(search, civs);
      if (state.kind !== 'civ') throw new Error(`expected civ state for ${search}, got ${state.kind}`);
      return state;
    };
    const ownedRoute = (civ: string, routeId: string) => civFormationContent.find((entry) => entry.civ === civ)?.routes.find((route) => route.id === routeId);

    const validateAgeOnly = (civ: string, search: string, age?: 2 | 3 | 4, historical = false) => {
      tally('ageOnly', historical);
      const state = civState(search);
      expect(state.civ).toBe(civ);
      expect(state.route).toEqual({ kind: 'default' });
      expect(state.pick).toEqual({ kind: 'default' });
      if (age === undefined) expect(state.age).toEqual({ kind: 'default' });
      else expect(state.age).toEqual({ kind: 'explicit', age });
      expect(formationRoutesForAge(civ, age ?? 2).some((route) => route.candidate !== true)).toBe(true);
    };

    const validateOpen = (civ: string, routeId: string, search: string, pick?: string, expectedGroupIndex = 0, historical = false) => {
      tally('open', historical);
      const state = civState(search);
      expect(state.civ).toBe(civ);
      expect(state.route).toEqual({ kind: 'explicit', routeId });
      const route = ownedRoute(civ, routeId);
      expect(route, `${civ}/${routeId}`).toBeTruthy();
      const resolution = resolveFormationPick(route!, pick ?? null);
      expect(resolution.ok, `${civ}/${routeId}/${pick ?? '默认'}`).toBe(true);
      if (!resolution.ok) throw new Error(`pick rejected for ${routeId}`);
      expect(resolution.groupIndex).toBe(expectedGroupIndex);
      const group = route!.units.choices?.[resolution.groupIndex] ?? [];
      expect(resolution.units).toEqual([...new Set([...route!.units.core, ...group])]);
    };

    for (const civ of civs) {
      validateAgeOnly(civ.en, `?civ=${civ.en}`);
      for (const [search, hash] of [
        ['?tab=formations', ''],
        ['', '#formations'],
      ] as const) {
        const redirect = resolveLegacyCivFormationRedirect(civ.en, search, hash);
        expect(redirect?.to).toBe(`/formations?civ=${civ.en}`);
        validateAgeOnly(civ.en, `?civ=${civ.en}`, undefined, true);
      }
      for (const age of [2, 3, 4] as const) validateAgeOnly(civ.en, `?civ=${civ.en}&age=${age}`, age);
    }

    for (const { civ, route } of entries) {
      const redirect = resolveLegacyCivFormationRedirect(civ, '', `#formation-${route.id}`);
      expect(redirect).toEqual({ to: `/formations?civ=${civ}&route=${route.id}`, focusRouteId: route.id });
      validateOpen(civ, route.id, `?civ=${civ}&route=${route.id}`, undefined, 0, !postPhaseOneRouteIds.has(route.id));
      validateOpen(civ, route.id, `?civ=${civ}&route=${route.id}`);
      validateOpen(civ, route.id, `?civ=${civ}&age=2&route=${route.id}`);

      const wrongCiv = civs.find((item) => item.en !== civ)!.en;
      const wrongState = civState(`?civ=${wrongCiv}&route=${route.id}`);
      expect(ownedRoute(wrongState.civ, route.id)).toBeUndefined();
      tally('invalidRoute');

      const duplicateAge = civState(`?civ=${civ}&route=${route.id}&age=2&age=3`);
      expect(duplicateAge.age).toEqual({ kind: 'invalid', reason: 'duplicate' });
      tally('invalidAge');

      const duplicateRoute = civState(`?civ=${civ}&route=${route.id}&route=${route.id}`);
      expect(duplicateRoute.route).toEqual({ kind: 'invalid', reason: 'duplicate' });
      tally('invalidRoute');

      const blankPick = civState(`?civ=${civ}&age=${route.age}&route=${route.id}&pick=`);
      expect(blankPick.pick).toEqual({ kind: 'invalid', reason: 'blank' });
      tally('invalidPick');

      if (!route.units.choices?.length) {
        const corePick = String(route.units.core[0]);
        expect(resolveFormationPick(route, corePick)).toMatchObject({ ok: false, reason: 'no-choices' });
        tally('invalidPick');
      }
    }

    for (const { civ, route } of entries) {
      if (!route.units.choices?.length) {
        validateOpen(civ, route.id, `?civ=${civ}&age=${route.age}&route=${route.id}`);
      } else {
        for (const [groupIndex, group] of route.units.choices.entries()) {
          const pick = group.join('.');
          validateOpen(civ, route.id, `?civ=${civ}&age=${route.age}&route=${route.id}&pick=${pick}`, pick, groupIndex);
        }
      }
    }

    for (const { route } of entries) {
      for (const group of route.units.choices ?? []) {
        const pick = group.join('.');
        const repeated = civState(`?civ=${entries.find((entry) => entry.route === route)!.civ}&age=${route.age}&route=${route.id}&pick=${pick}&pick=${pick}`);
        expect(repeated.pick).toEqual({ kind: 'invalid', reason: 'duplicate' });
        tally('invalidPick');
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

    expect(counts).toEqual({ ageOnly: 336, open: 616, invalidRoute: 288, invalidAge: 144, invalidPick: 340, legacy: 238, total: 1724 });
  });

  it('builds share URLs for root and subpath deployments and formats feedback link', () => {
    expect(buildFormationsSearch({ civ: 'Armenians', route: 'armenians-composite-bowman-infantry' })).toBe(
      '?civ=Armenians&route=armenians-composite-bowman-infantry',
    );
    expect(buildFormationsSearch({ civ: 'Armenians', age: 4, route: 'armenians-composite-bowman-infantry', pick: '567' })).toBe(
      '?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&pick=567',
    );
    expect(buildFormationsShareUrl('http://localhost:4173/#/formations?civ=Britons', { civ: 'Britons', route: 'britons-feudal-archer' })).toBe(
      'http://localhost:4173/#/formations?civ=Britons&route=britons-feudal-archer',
    );
    expect(
      buildFormationsShareUrl('https://linhongcun.github.io/aoe2-analyzer/#/formations?civ=Britons', {
        civ: 'Britons',
        route: 'britons-feudal-archer',
      }),
    ).toBe('https://linhongcun.github.io/aoe2-analyzer/#/formations?civ=Britons&route=britons-feudal-archer');

    const fb = feedbackUrl({
      pathname: '/formations',
      search: '?civ=Armenians&route=armenians-composite-bowman-infantry',
      href: 'https://example.test/#/formations?civ=Armenians',
      ua: 'test-ua',
    });
    const fbParams = new URL(fb).searchParams;
    expect(fbParams.get('title')).toBe('页面 formations');
    expect(fbParams.get('body')).toContain('文明：Armenians');
  });

  it('matches civ neutral tool return across replace tab switches in /formations', () => {
    const snap = {
      sourceKey: 'k1',
      sourcePath: '/civ/Armenians',
      sourceSearch: '',
      sourceHash: '#more',
      sourceIdx: 2,
      civ: 'Armenians',
      targetTestId: 'civ-tool-formations',
      destinationPath: '/formations',
      scrollY: 1800,
    };
    expect(
      matchesCivToolReturn(
        snap,
        { civ: 'Armenians', key: 'k1', pathname: '/civ/Armenians', search: '', hash: '#more' },
        { idx: 3, pathname: '/formations' },
        { key: 'k1', idx: 2 },
      ),
    ).toBe(true);
    expect(
      matchesCivToolReturn(
        snap,
        { civ: 'Armenians', key: 'k1', pathname: '/civ/Armenians', search: '', hash: '#more' },
        { idx: 4, pathname: '/formations' },
        { key: 'k1', idx: 2 },
      ),
    ).toBe(false);
    expect(
      matchesCivToolReturn(
        snap,
        { civ: 'Armenians', key: 'k1', pathname: '/civ/Armenians', search: '', hash: '#more' },
        { idx: 3, pathname: '/compare' },
        { key: 'k1', idx: 2 },
      ),
    ).toBe(false);
  });
});

describe('Single dynamic chunk & zero heavy static dependency guards', () => {
  it('keeps CivDetailPage completely isolated from civFormations and features/formations', () => {
    const fullGraph = buildImportGraph(true);
    const civReachable = reachableFrom('src/app/CivDetailPage.tsx', fullGraph);
    expect(civReachable.has('src/domain/civFormations.ts')).toBe(false);
    expect(civReachable.has('src/data/civFormations.ts')).toBe(false);
    expect(civReachable.has('data/content/civ-formations.json')).toBe(false);
    expect([...civReachable].filter((file) => file.startsWith('src/features/formations/'))).toEqual([]);
  });

  it('keeps FormationsPage static runtime graph free of civFormations and heavy calculators', () => {
    const staticGraph = buildImportGraph(false);
    const formationsStatic = reachableFrom('src/features/formations/FormationsPage.tsx', staticGraph);
    const forbiddenList = [
      'src/domain/civFormations.ts', 'src/data/civFormations.ts', 'data/content/civ-formations.json',
      'src/domain/formationCounters.ts', 'src/domain/formationCounterDerive.ts', 'src/domain/formationDirectedProjector.ts',
      'src/data/civFormationCounters.ts', 'data/content/civ-formation-counters.json', 'src/domain/formationEconomics.ts',
      'src/domain/armyCost.ts', 'src/data/armyResearch.ts', 'src/domain/duelBudget.ts', 'src/domain/duelFighter.ts',
      'src/data/eco.ts', 'data/game/eco.json', 'src/domain/production.ts', 'src/domain/mixedFight.ts',
      'src/domain/simulator.ts', 'src/data/core.ts',
    ];
    for (const forbidden of forbiddenList) {
      expect(formationsStatic.has(forbidden), `FormationsPage 静态图不得直达 ${forbidden}`).toBe(false);
    }

    // Only formationsLoader.ts may runtime-import src/domain/civFormations.ts
    const runtimeConsumers: string[] = [];
    for (const file of sourceFiles()) {
      for (const edge of parseImports(file)) {
        if (!edge.typeOnly && edge.to === 'src/domain/civFormations.ts') {
          runtimeConsumers.push(edge.from);
        }
      }
    }
    expect(runtimeConsumers).toEqual(['src/features/formations/logic/formationsLoader.ts']);
    // Ensure formationActions.ts imports civFormations only as type
    const actionEdges = parseImports(join(ROOT, 'src/features/formations/logic/formationActions.ts'));
    for (const edge of actionEdges) {
      if (edge.to === 'src/domain/civFormations.ts') expect(edge.typeOnly).toBe(true);
    }
  });
});

describe('Formation actions description, Trebuchet 331 exceptions, partial support & choice-1 fixture', () => {
  it('verifies all live routes and exact 7 Trebuchet 331 exceptions with zero unexpected partial warnings', async () => {
    const catalog = { core: CORE, trees };
    const trebuchetRoutes: string[] = [];
    for (const entry of civFormationContent) {
      const views = await projectFormationRoutes(entry.civ, entry.routes, catalog);
      for (const view of views) {
        const desc = describeFormationActions(entry.civ, view, catalog);
        expect(desc.duelHref, view.route.id).toBe(view.duelHref);
        expect(desc.productionHref, view.route.id).toBe(view.productionHref);
        expect(desc.partialNotes, view.route.id).toEqual([]);
        const defaultUnits = [...new Set([...view.route.units.core, ...(view.route.units.choices?.[0] ?? [])])];
        if (defaultUnits.includes(331)) {
          trebuchetRoutes.push(view.route.id);
          expect(desc.trebuchetNote, view.route.id).toBe('巨型投石机只带入生产，不参与本次 PK。');
          expect(desc.duelUnitIds, view.route.id).not.toContain(331);
          expect(desc.productionUnitIds, view.route.id).toContain(331);
        } else {
          expect(desc.trebuchetNote, view.route.id).toBeNull();
        }
      }
    }
    expect(trebuchetRoutes.sort()).toEqual([
      'china-cavalier-chu-ko-nu',
      'china-chu-ko-nu',
      'china-fire-lancer-tower',
      'incas-kamayuk-arbalester-trebuchet',
      'incas-kamayuk-ranged-trebuchet',
      'japanese-halberdier-hca-trebuchet',
      'japanese-samurai-light-cavalry',
      'magyars-huszar-hca',
      'magyars-paladin-hca-trebuchet',
      'saxons-retainer-tower',
      'sicilians-serjeant-light-cavalry',
    ]);
  }, 30000);

  it('rejects unmodeled single-unit m=1, bare /duel, bare /production and reports partial-support reasons', async () => {
    const catalog = { core: CORE, trees };

    // Single-unit unmodeled route (Monk 125 -> projectFormationRoutes emits m=1)
    const monkRoute: CivFormationRoute = {
      id: 'fixture-monk-only',
      title: '僧侣夹具',
      age: 3,
      units: { core: [125] },
      weakness: '测试短板',
    };
    const [monkView] = await projectFormationRoutes('Aztecs', [monkRoute], catalog);
    expect(monkView!.duelHref).toContain('&m=1');
    const monkActions = describeFormationActions('Aztecs', monkView!, catalog);
    expect(monkActions.duelHref).toBeUndefined();
    expect(monkActions.duelMode).toBeNull();
    expect(monkActions.productionHref).toBe(monkView!.productionHref);
    expect(monkActions.partialNotes.some((n) => n.includes('单位 PK 暂不可测算') && n.includes('战斗模型不支持'))).toBe(true);

    // Bare /duel and bare /production (no rows=)
    const bareView: FormationRouteView = {
      ...monkView!,
      duelHref: '/duel',
      productionHref: '/production?civ=Aztecs&age=3',
    };
    const bareActions = describeFormationActions('Aztecs', bareView, catalog);
    expect(bareActions.duelHref).toBeUndefined();
    expect(bareActions.productionHref).toBeUndefined();
    expect(bareActions.partialNotes.some((n) => n.includes('持续生产暂不可测算') && n.includes('无对应训练建筑'))).toBe(true);

    // Partial support: one available Feudal unit (4 Archer) + one Imperial-only unit (569 Paladin)
    const partialRoute: CivFormationRoute = {
      id: 'fixture-partial-age',
      title: '部分时代可用夹具',
      age: 2,
      units: { core: [4, 569] },
      weakness: '测试短板',
    };
    const [partialView] = await projectFormationRoutes('Franks', [partialRoute], catalog);
    const partialActions = describeFormationActions('Franks', partialView!, catalog);
    expect(partialView!.unavailable).toBe(true);
    expect(partialView!.readiness.status).toBe('unavailable');
    expect(partialActions.duelHref).toBeUndefined();
    expect(partialActions.productionHref).toBeUndefined();
    expect(partialActions.duelMode).toBeNull();
    expect(partialActions.duelUnitIds).toEqual([]);
    expect(partialActions.productionUnitIds).toEqual([]);
  });

  it('locks Armenians choice-1 default projection fixture (1802 + 359, excluding 567)', async () => {
    const catalog = { core: CORE, trees };
    const fixtureRoute: CivFormationRoute = {
      id: 'armenians-composite-bowman-infantry',
      title: '复合弓手配步兵',
      age: 4,
      units: { core: [1802], choices: [[359], [567]] },
      weakness: '测试夹具短板',
    };
    const [view] = await projectFormationRoutes('Armenians', [fixtureRoute], catalog);
    expect(view!.unavailable).toBe(false);
    expect(view!.actionHint).toBe('当前带入「方案 1」主力，进页后可自由换兵与调量。');

    const duelParams = new URL(`https://test.local${view!.duelHref}`).searchParams;
    const decodedDuel = decodeMixedDuel(duelParams);
    expect(decodedDuel.errors).toEqual([]);
    expect(decodedDuel.input.a.rows).toEqual([
      { uid: '1802', qty: '10' },
      { uid: '359', qty: '10' },
    ]);

    const decodedProd = decodeProduction(new URL(`https://test.local${view!.productionHref}`).search);
    expect(decodedProd.errors).toEqual([]);
    expect(decodedProd.config.rows).toEqual([
      { unit: 1802, building: 82, count: '1' },
      { unit: 359, building: 12, count: '1' },
    ]);
    expect(decodedDuel.input.a.rows.map((r) => r.uid)).not.toContain('567');
    expect(decodedProd.config.rows.map((r) => r.unit)).not.toContain(567);
  });

  it('derives automatic continuation ledgers and preserves validated explicit assumptions', async () => {
    const catalog = { core: CORE, trees };
    const annotated = civFormationContent.flatMap((entry) => entry.routes).filter((route) => Object.hasOwn(route, 'priorTechs'));
    expect(annotated).toHaveLength(17);

    const chinaRoute = findFormationRoute('Chinese', 'china-arbalest-zero-castle')!;
    expect((await projectFormationRoute('Chinese', chinaRoute, catalog, { pick: '359' }))?.readiness.continuation).toEqual({
      priorLabels: ['弩手'],
      remainingCost: { Food: 773.5, Gold: 884 },
    });

    const vikingsRoute = findFormationRoute('Vikings', 'vikings-bogsveigar-arbalest-pikeman')!;
    const vikings = await projectFormationRoute('Vikings', vikingsRoute, catalog);
    expect(vikings?.readiness.continuation).toEqual({ priorLabels: ['弩手'], remainingCost: { Food: 610, Gold: 440 } });
    expect(vikings?.readiness.upgradeContinuationNote).toBe('若已完成弩手升级，还需 610 食物 440 黄金。');
    expect((await projectFormationRoute('Vikings', vikingsRoute, catalog, { pick: '567' }))?.readiness.continuation).toEqual({
      priorLabels: ['弩手', '长剑士'],
      remainingCost: { Food: 1300, Gold: 800 },
    });

    const spanishRoute = findFormationRoute('Spanish', 'paladin-skirmisher')!;
    const spanish = await projectFormationRoute('Spanish', spanishRoute, catalog);
    expect(spanish?.readiness.continuation).toEqual({ priorLabels: ['重装骑士'], remainingCost: { Food: 1300, Wood: 230, Gold: 880 } });

    const saxonsRoute = findFormationRoute('Saxons', 'saxons-mounted-crossbow-field')!;
    expect((await projectFormationRoute('Saxons', saxonsRoute, catalog))?.readiness.continuation).toBeNull();
    expect((await projectFormationRoute('Saxons', saxonsRoute, catalog, { pick: '2704' }))?.readiness.continuation).toBeNull();
    expect((await projectFormationRoute('Saxons', saxonsRoute, catalog, { pick: '492' }))?.readiness.continuation).toEqual({
      priorLabels: ['弩手'],
      remainingCost: { Food: 450, Gold: 350 },
    });
  });
});
