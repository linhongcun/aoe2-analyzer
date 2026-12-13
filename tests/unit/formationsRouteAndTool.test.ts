import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports, ROOT, sourceFiles } from '../../scripts/check-layers.mjs';
import { civs, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { projectFormationRoutes, type CivFormationRoute, type FormationRouteView } from '../../src/domain/civFormations';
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
    expect(parseFormationsQuery('', civs)).toEqual({ kind: 'empty' });
    expect(parseFormationsQuery('?civ=', civs)).toEqual({ kind: 'invalid-civ', reason: 'blank', rawCiv: '' });
    expect(parseFormationsQuery('?civ=   ', civs)).toEqual({ kind: 'invalid-civ', reason: 'blank', rawCiv: '   ' });
    expect(parseFormationsQuery('?civ=Atlantis', civs)).toEqual({ kind: 'invalid-civ', reason: 'unknown', rawCiv: 'Atlantis' });
    expect(parseFormationsQuery('?route=britons-feudal-archer', civs)).toEqual({ kind: 'invalid-civ', reason: 'missing-with-route' });
    expect(parseFormationsQuery('?route=', civs)).toEqual({ kind: 'invalid-civ', reason: 'missing-with-route' });
    expect(parseFormationsQuery('?civ=Franks&civ=Britons', civs)).toEqual({ kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks' });
    expect(parseFormationsQuery('?civ=Franks&civ=Franks', civs)).toEqual({ kind: 'invalid-civ', reason: 'duplicate', rawCiv: 'Franks' });

    expect(parseFormationsQuery('?civ=armenians', civs)).toEqual({
      kind: 'civ',
      civ: 'Armenians',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Armenians',
      route: { kind: 'default' },
    });
    expect(parseFormationsQuery('?civ=armenians&route=', civs)).toEqual({
      kind: 'civ',
      civ: 'Armenians',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Armenians&route=',
      route: { kind: 'invalid', reason: 'blank' },
    });
    expect(parseFormationsQuery('?civ=armenians&route=a&route=b', civs)).toEqual({
      kind: 'civ',
      civ: 'Armenians',
      needsCanonicalize: true,
      canonicalSearch: '?civ=Armenians&route=a&route=b',
      route: { kind: 'invalid', reason: 'duplicate' },
    });
    expect(parseFormationsQuery('?civ=Armenians&route=armenians-composite-bowman-infantry', civs)).toEqual({
      kind: 'civ',
      civ: 'Armenians',
      needsCanonicalize: false,
      canonicalSearch: '?civ=Armenians&route=armenians-composite-bowman-infantry',
      route: { kind: 'explicit', routeId: 'armenians-composite-bowman-infantry' },
    });
  });

  it('builds share URLs for root and subpath deployments and formats feedback link', () => {
    expect(buildFormationsSearch({ civ: 'Armenians', route: 'armenians-composite-bowman-infantry' })).toBe(
      '?civ=Armenians&route=armenians-composite-bowman-infantry',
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
    for (const forbidden of [
      'src/domain/civFormations.ts',
      'src/data/civFormations.ts',
      'data/content/civ-formations.json',
      'src/domain/production.ts',
      'src/domain/mixedFight.ts',
      'src/domain/duelFighter.ts',
      'src/domain/simulator.ts',
      'src/data/core.ts',
    ]) {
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
  it('verifies all 126 live routes and exact 7 Trebuchet 331 exceptions with zero unexpected partial warnings', async () => {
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
      'china-chu-ko-nu',
      'china-fire-lancer-tower',
      'japanese-halberdier-hca-trebuchet',
      'japanese-samurai-light-cavalry',
      'magyars-huszar-hca',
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
    expect(partialActions.duelHref).toBeTruthy();
    expect(partialActions.duelMode).toBe('single');
    expect(partialActions.duelUnitIds).toEqual([4]);
    expect(partialActions.productionUnitIds).toEqual([4]);
    expect(partialActions.partialNotes.some((n) => n.includes('单位 PK 仅带入') && n.includes('非可用时代'))).toBe(true);
    expect(partialActions.partialNotes.some((n) => n.includes('持续生产仅带入') && n.includes('非可用时代'))).toBe(true);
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
    expect(view!.actionHint).toBe('默认带入「方案 1」主力，进页后可自由换兵与调量。');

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
});
