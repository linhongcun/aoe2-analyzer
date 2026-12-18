import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { findFormationRoute, projectFormationBundle, type FormationCatalog } from '../../src/domain/civFormations';
import { buildFormalLineupOptions, IMPERIAL_GOLD_TIER_ORDER } from '../../src/domain/formationGoldTiers';
import type { FormationBatchQuery } from '../../src/domain/formationRoute';

const trees = await loadTrees();
const catalog: FormationCatalog = { core: CORE, trees };

const batch = (values: Partial<Extract<FormationBatchQuery, { kind: 'valid' }>['values']> = {}): FormationBatchQuery => ({
  kind: 'valid',
  values: { total: 30, hasExplicitTotal: false, ...values },
});

async function project(civ: string, routeId: string, batchQuery?: FormationBatchQuery) {
  const route = findFormationRoute(civ, routeId);
  expect(route, `${civ}/${routeId}`).toBeTruthy();
  const bundle = await projectFormationBundle(civ, route!, catalog, { batchQuery });
  expect(bundle?.batch).toBeTruthy();
  return bundle!;
}

describe('全时代「换搭配」展开与 unlock-required/estimate 兵量不足优先回退', () => {
  it('buildFormalLineupOptions：帝王 90 组多搭配、城堡 2 国、封建 0 国且跨档 choices 严格不串档', () => {
    let imperialMultiGroups = 0;
    const castleMultiCivs: string[] = [];
    const feudalMultiCivs: string[] = [];

    for (const entry of civFormationContent) {
      for (const tierId of IMPERIAL_GOLD_TIER_ORDER) {
        const opts = buildFormalLineupOptions({
          routes: entry.routes,
          age: 4,
          tierId,
          activeRouteId: '',
          activePick: '',
          catalog,
        });
        if (opts.length >= 2) imperialMultiGroups += 1;
        for (const opt of opts) expect(opt.tier).toBe(tierId);
      }

      const castleOpts = buildFormalLineupOptions({
        routes: entry.routes,
        age: 3,
        tierId: null,
        activeRouteId: '',
        activePick: '',
        catalog,
      });
      if (castleOpts.length >= 2) castleMultiCivs.push(entry.civ);

      const feudalOpts = buildFormalLineupOptions({
        routes: entry.routes,
        age: 2,
        tierId: null,
        activeRouteId: '',
        activePick: '',
        catalog,
      });
      if (feudalOpts.length >= 2) feudalMultiCivs.push(entry.civ);
    }

    expect(imperialMultiGroups).toBe(90);
    expect(castleMultiCivs.sort()).toEqual(['Jurchens', 'Mapuche']);
    expect(feudalMultiCivs).toEqual([]);

    const franksEntry = civFormationContent.find((e) => e.civ === 'Franks')!;
    const franksBalanced = buildFormalLineupOptions({
      routes: franksEntry.routes,
      age: 4,
      tierId: 'balanced',
      activeRouteId: 'franks-paladin-skirmisher',
      activePick: '',
      catalog,
    });
    const franksHigh = buildFormalLineupOptions({
      routes: franksEntry.routes,
      age: 4,
      tierId: 'high',
      activeRouteId: 'franks-paladin-skirmisher',
      activePick: '531',
      catalog,
    });
    expect(franksBalanced.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '' && o.active)).toBe(true);
    expect(franksBalanced.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '531')).toBe(false);
    expect(franksHigh.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '531' && o.active)).toBe(true);
    expect(franksHigh.some((o) => o.routeId === 'franks-paladin-skirmisher' && o.pick === '')).toBe(false);
  });

  it('currentN < targetMinTotal 时，即使处于 unlock-required 或 estimate 态也优先返回 fallbackTotal', async () => {
    const persiansLocked = await project('Persians', 'persians-savar-handcannon', batch({ total: 2, hasExplicitTotal: true }));
    expect(persiansLocked.batch.evaluation.pricingStatus).toBe('unlock-required');
    const persiansBalanced = persiansLocked.batch.goldTiers!.slots[1];
    expect(persiansBalanced.status).toBe('available');
    if (persiansBalanced.status === 'available') {
      expect(persiansBalanced.fallbackTotal).toBe(30);
      expect(persiansBalanced.goldDelta).toBeNull();
    }

    const mapucheEst = await project('Mapuche', 'mapuche-imperial-bolas-hold', batch({ total: 2, hasExplicitTotal: true, costTechIds: [1380] }));
    expect(mapucheEst.batch.evaluation.pricingStatus).toBe('estimate');
    const mapucheSlotsWith3 = mapucheEst.batch.goldTiers!.slots.filter(
      (s) => s.status === 'available' && !s.active && s.quote.minTotal > 2,
    );
    for (const slot of mapucheSlotsWith3) {
      if (slot.status === 'available') {
        expect(slot.fallbackTotal).toBe(30);
        expect(slot.goldDelta).toBeNull();
      }
    }
  });
});
