/**
 * Consolidated pure-domain regressions preserved from legacy v0.8–v0.30 acceptance tests:
 * duel trades/group fights/substitutes, realCost/uncountedText, pinyin search & CivPicker,
 * garrison general, route suggestions & cost discounts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { ECO } from '../../src/data/eco';
import { simulateBuild, WALK, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { civBonuses } from '../../src/domain/civBonus';
import { discountedCost, priceAge } from '../../src/domain/costDiscount';
import { countForBudget, duel, fighterFrom, groupFight } from '../../src/domain/duel';
import { calculateGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { defaultGatherEcoTechIds, gatherModel } from '../../src/domain/realCost';
import { suggestRoutes } from '../../src/domain/routeSuggestions';
import { norm, PY_RESERVE, pyMatch, score, search, TIER, type SearchItem } from '../../src/domain/search';
import { makeSimContext, presetUpTo, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import { formatTrade, tradeLosses } from '../../src/domain/trade';
import type { Trees } from '../../src/domain/types';
import { substituteIn, SUBSTITUTES } from '../../src/features/duel/logic/substitute';
import { ALL } from '../../src/shared/nav/sections';
import { civMatches } from '../../src/shared/ui/CivPicker';
import { uncountedText } from '../../src/shared/ui/RealCost';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = makeSimContext(core.techs, trees);
});

describe('Legacy v0.8–v0.30 pure domain regressions', () => {
  it('verifies duel trades/groupFight/substitutes, CivPicker/pinyin search, realCost, discounts & garrison', () => {
    // Duel groupFight + tradeLosses + countForBudget + Winged Hussar / Polish substitute (#107 / #124)
    const pal = core.unitById[569]!;
    const halb = core.unitById[359]!;
    const palTechs = presetUpTo(simTechs(ctx, pal, 'Franks'), 4, 'Franks');
    const halbTechs = presetUpTo(simTechs(ctx, halb, 'Japanese'), 4, 'Japanese');
    const fPal = fighterFrom(pal, simulate(ctx, pal, 'Franks', 4, palTechs, new Set()));
    const fHalb = fighterFrom(halb, simulate(ctx, halb, 'Japanese', 4, halbTechs, new Set()));
    const d1 = duel(fPal, fHalb);
    expect(d1.duration).toBeGreaterThan(0);
    const nPal = countForBudget(pal.cost, 3000)!;
    const nHalb = countForBudget(halb.cost, 3000)!;
    const gf = groupFight(fPal, nPal, fHalb, nHalb);
    expect(gf.status).not.toBe('error');
    if (gf.status !== 'error') {
      expect(gf.duration).toBeGreaterThan(0);
      const tr = tradeLosses({ na: nPal, nb: nHalb, aAlive: gf.aAlive, bAlive: gf.bAlive, costA: pal.cost, costB: halb.cost });
      expect(formatTrade(tr).label.length).toBeGreaterThan(0);
    }
    expect([Object.keys(SUBSTITUTES).length, substituteIn(core.unitById, 39, 'Poles'), substituteIn(core.unitById, 39, 'Berbers'), substituteIn(core.unitById, 39, 'Aztecs')]).toEqual([
      2, 2700, 39, null,
    ]);

    // Cost discounts & realCost gather model + uncountedText (#129 / v0.90–v0.110 / #317)
    const knight = core.unitById[38]!;
    expect(discountedCost(knight, 'Berbers', 3).cost.Gold).toBeLessThan(knight.cost.Gold!);
    expect(priceAge(knight.age, 3)).toBe(3);
    const gm = gatherModel(3, 'Franks', { techIds: defaultGatherEcoTechIds(3, 'Franks') });
    expect(gm.rate.farm).toBeGreaterThan(0);
    expect(uncountedText('Chinese', '中国', '折价').length).toBeGreaterThan(0);
    expect(civBonuses(civs.find((c) => c.en === 'Berbers')!).length).toBeGreaterThan(0);

    // Search pinyin, PY_RESERVE & CivPicker matching (#123 / v0.90–v0.110 / #297 / #315)
    const fr = civs.find((c) => c.en === 'Franks')!;
    expect([civMatches(fr, 'flk'), civMatches(fr, '法兰克'), civMatches(fr, 'zzznomatch')]).toEqual([true, true, false]);
    const si: SearchItem = { kind: 'civ', id: fr.en, zh: fr.zh, en: fr.en, href: `/civ/${fr.en}`, sub: '', py: fr.py, pyi: fr.pyi };
    expect([
      norm('  Franks '),
      PY_RESERVE > 0,
      pyMatch(si, 'flk'),
      score(si, '法兰克') >= TIER.exact,
      search([si], 'flk').length,
    ]).toEqual(['franks', true, true, true, 1]);
    expect(suggestRoutes('/civz', ALL.map((s) => ({ path: s.path, label: s.label }))).length).toBeGreaterThan(0);

    // Garrison general (#v0.270) & buildSim WALK baseline (#289)
    const gar = calculateGeneralGarrison(
      { core, trees },
      core.buildingById[109]!,
      { civ: 'Britons', age: 3, techs: [], rows: [{ unitId: 83, count: '5', entry: 'enter' }] },
    );
    expect([gar.errors, (gar.totalProjectiles ?? 0) > 0]).toEqual([[], true]);
    const ups = Object.fromEntries(core.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    expect(simulateBuild(buildOrders[0]!, 'Franks', ECO as unknown as EcoData, ups, { walkTiles: WALK.default }).steps.length).toBeGreaterThan(0);
  });
});
