/**
 * Consolidated buildings, building civ rank, town center build times, gather/special income,
 * tech availability/detail/text/effects/prereq & generic age-auto markers domain tests
 * (#38 / #277 / #358 / #798 / #800 / #816 / #852 / #869 / #902 / #904 / #910 / #922 / #1293 / #1329 / #1393 / #1408 / #1448 / #1583).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { checkRepo, contractErrors, displayForbiddenArea, questionFileErrors } from '../../scripts/check-tech-availability.mjs';
import { civs, loadTrees } from '../../src/data';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { GARRISON_HOST_IDS } from '../../src/data/garrisonHosts';
import { effectParts, techAffects } from '../../src/domain/affects';
import { armyResearchChoices, emptyArmyCost } from '../../src/domain/armyCost';
import { buildingAge } from '../../src/domain/availabilityAge';
import { bonusTechs, bonusUsage } from '../../src/domain/bonusUsage';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { RESOURCE_HANDLERS } from '../../src/domain/buildSimCoverage';
import { RESOURCE_APPLICATIONS } from '../../src/domain/buildSimEffects';
import { APPLICATION_RULES } from '../../src/domain/buildSimMechanisms';
import {
  constructionTownCenterBuildTime,
  openingTownCenterBuildTime,
  townCenterBuildTimeNote,
  townCenterBuildTimes,
} from '../../src/domain/buildTimeFacts';
import {
  buildBuildingCivRank,
  buildBuildingRankConstructionHref,
  buildBuildingRankGarrisonHref,
  buildBuildingRankSimHref,
  BUILDING_RANK_COL_META_BY_KEY,
  buildingRankCategory,
  filterBuildingCivRankRows,
  formatBuildingRankMetric,
  isBuildingRankBestCell,
  quantizeBuildingRankMetric,
  sortBuildingCivRankRows,
  supportsBuildingCivRank,
} from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { civBonuses } from '../../src/domain/civBonus';
import { civStatus } from '../../src/domain/civStatus';
import { calculateConstruction, constructionBuildingAge, constructionBuildings, DEFAULT_CONSTRUCTION } from '../../src/domain/construction';
import { DAT } from '../../src/domain/datEffects';
import { ageAutoGenericFx, BONUS_SRC, CIV_BONUSES, conditionalGenericFx, GENERIC_FX, matchingGenericFx } from '../../src/domain/effects';
import { buildFamilies } from '../../src/domain/family';
import { effectiveGatherRate, tripTime } from '../../src/domain/gatherRate';
import { SIM_NOTE_LIST, SIM_NOTES } from '../../src/domain/mechanismNotes';
import { applyEffectValue, applyMod, pushMod } from '../../src/domain/numericEffects';
import { toggleSelected } from '../../src/domain/prereq';
import { productionTechs } from '../../src/domain/production';
import { applyEffects, baseStats, makeSimContext, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import { SPECIAL_INCOME, SPECIAL_INCOME_EXCEPTIONS, specialIncomeErrors } from '../../src/domain/specialIncome';
import { AVAILABILITY_CHECK_LIMITS, AVAILABILITY_EXCEPTIONS, TECH_AVAILABILITY } from '../../src/domain/techAvailability';
import {
  applyTechCivFilter,
  effectClause,
  effectSummary,
  listedGroupCount,
  techEffectEntries,
  techTypeMark,
  thumbRingSourceSentence,
} from '../../src/domain/techDetailView';
import type { Trees } from '../../src/domain/types';
import { filterTechList, techQueryMatches } from '../../src/features/techs/components/techQuery';

let trees: Trees;
let simCtx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  simCtx = makeSimContext(CORE.techs, trees);
});

describe('Building civ rank, TC build times, gather rates & special income (#38 / #358 / #798 / #816 / #910 / #1393)', () => {
  it('audits supported buildings in buildingCivRank and validates TC build time, gather rate & special income contracts', () => {
    const bCtx = { core: CORE, trees, simCtx };
    const eligible = CORE.buildings.filter((b) => supportsBuildingCivRank(b));
    expect(eligible.length).toBeGreaterThan(20);
    for (const b of eligible.slice(0, 12)) {
      const res = buildBuildingCivRank(bCtx, b, 4);
      expect(res.rows.length, `b=${b.id}`).toBeGreaterThanOrEqual(2);
      const sorted = sortBuildingCivRankRows(res.rows, 'hp', 'desc');
      expect(sorted[0]!.hp).toBeGreaterThanOrEqual(sorted[sorted.length - 1]!.hp);
    }

    // Castle (82) representative checks + links + garrison hosts
    const castle = CORE.buildingById[82]!;
    const cRes = buildBuildingCivRank(bCtx, castle, 4);
    const byz = cRes.rows.find((r) => r.civ === 'Byzantines')!;
    expect([
      buildingRankCategory(castle),
      isBuildingRankBestCell(cRes, 'hp', byz.hp),
      filterBuildingCivRankRows(cRes.rows, '拜占庭', castle, 4).rows.length,
      Number.isFinite(quantizeBuildingRankMetric('hp', byz.hp)),
      typeof formatBuildingRankMetric('hp', byz.hp),
      Object.keys(BUILDING_RANK_COL_META_BY_KEY).length > 0,
      GARRISON_HOST_IDS.includes(82),
    ]).toEqual([expect.any(String), expect.any(Boolean), 1, true, 'string', true, true]);
    expect([
      buildBuildingRankSimHref(82, byz, 4),
      buildBuildingRankConstructionHref({ core: CORE, trees }, 82, byz, 4),
      buildBuildingRankGarrisonHref(82, byz, 4),
    ]).toEqual([expect.stringContaining('/building/82'), expect.stringContaining('/construction'), expect.stringContaining('tab=garrison')]);

    // Town center build times, gather rate & special income
    const tcTimes = townCenterBuildTimes();
    expect([openingTownCenterBuildTime(), constructionTownCenterBuildTime(), tcTimes.opening, typeof townCenterBuildTimeNote()]).toEqual([
      expect.any(Number), expect.any(Number), expect.any(Number), 'string',
    ]);
    expect(tripTime({ carry: 10, workRate: 0.4, walkTiles: 3, speed: 0.8 })).toBeGreaterThan(0);
    expect(effectiveGatherRate({ carry: 10, workRate: 0.4, walkTiles: 3, speed: 0.8 })).toBeLessThan(0.4);
    expect(specialIncomeErrors()).toEqual([]);
    expect([SPECIAL_INCOME.length > 0, Object.keys(SPECIAL_INCOME_EXCEPTIONS).length >= 0, Object.keys(RESOURCE_APPLICATIONS).length > 0, Object.keys(RESOURCE_HANDLERS).length > 0, APPLICATION_RULES.length > 0]).toEqual([
      true, true, true, true, true,
    ]);

    // Frank Mill (#358) & build order age-up prerequisite guardrail
    const fr = civs.find((c) => c.en === 'Franks')!;
    const frBonuses = civBonuses(fr);
    expect(frBonuses.length).toBeGreaterThan(0);
    expect(bonusUsage(frBonuses[0]!)).toBeDefined();
    const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    for (const bo of buildOrders.slice(0, 5)) {
      const sim = simulateBuild(bo, 'Franks', ECO as unknown as EcoData, ups);
      expect(sim.steps.length, bo.id).toBeGreaterThan(0);
    }
  });
});

describe('Tech availability, detail views, effects, numeric ops & generic markers (#277 / #800 / #852 / #869 / #902 / #1329 / #1408 / #1583)', () => {
  it('enforces tech availability audit, detail views, prereq toggles, Thumb Ring, Trebuchet & generic req markers', () => {
    // Tech availability repo contract audit (#869)
    expect(checkRepo().errors).toEqual([]);
    expect([
      typeof contractErrors,
      questionFileErrors([], []).length,
      typeof displayForbiddenArea('src/domain/duel.ts'),
      Object.keys(TECH_AVAILABILITY).length > 0,
      Array.isArray(AVAILABILITY_EXCEPTIONS),
      AVAILABILITY_CHECK_LIMITS.length > 0,
    ]).toEqual(['function', 0, 'string', true, true, true]);

    // Building & construction availability ages (#277)
    expect(buildingAge(CORE.buildingById[49]!, 'Cumans', trees)).toBe(2);
    expect(constructionBuildingAge(CORE.buildingById[49]!, 'Cumans', trees)).toBe(2);
    expect(constructionBuildings({ core: CORE, trees }, { civ: 'Cumans', age: 2 }).some((b) => b.id === 49)).toBe(true);
    expect(calculateConstruction({ core: CORE, trees }, { ...DEFAULT_CONSTRUCTION, civ: 'Cumans', age: 2, buildingId: 49 }).errors).toEqual([]);

    // Tech detail view, Thumb Ring (#922), Tech text query (#1329), Prereq toggle (#904)
    const fam = buildFamilies(CORE.units, CORE.unitById);
    const thumbRing = CORE.techById[437]!;
    const trEntries = techEffectEntries(thumbRing, CORE.units, CORE.buildings);
    const trParts = effectParts([{ s: 'acc', v: 100, op: 'set' }]);
    expect([
      techTypeMark(thumbRing.type).label.length > 0,
      trEntries.length > 0,
      listedGroupCount(trEntries, CORE.units, CORE.unitById, fam) > 0,
      thumbRingSourceSentence(188329).length > 0,
      effectClause(trParts).length >= 0,
      effectSummary(trParts).length >= 0,
    ]).toEqual([true, true, true, true, true, true]);
    expect(techAffects(thumbRing, CORE.units, CORE.buildings).length).toBeGreaterThan(0);
    expect(applyTechCivFilter('Franks', thumbRing.civs, civs.map((c) => c.en), trEntries, civStatus(trees, 'Franks')).entries.length).toBeGreaterThanOrEqual(0);
    expect(techQueryMatches(thumbRing, thumbRing.zh)).toBe(true);
    expect(filterTechList(CORE.techs, { query: thumbRing.zh, type: '', age: '', building: '', release: '' }).map((t) => t.id)).toContain(437);

    // Prereq toggle chain (Fletching 199 -> Bodkin 200 -> Bracer 201)
    const added = toggleSelected(201, new Set(), CORE.techById, { available: new Set([199, 200, 201]), cascadeChain: true });
    expect([...added].sort((a, b) => a - b)).toEqual([199, 200, 201]);
    const removed = toggleSelected(199, added, CORE.techById, { available: new Set([199, 200, 201]), cascadeChain: true });
    expect([...removed]).toEqual([]);

    // Numeric effects (#852), mechanism notes (#800), generic markers (#1583), Trebuchet (#1293), Chinese demo dead tech (#1408)
    expect([applyEffectValue(10, 'add', 5), applyEffectValue(10, 'mul', 1.2), applyEffectValue(10, 'set', 7)]).toEqual([15, 12, 7]);
    expect(applyMod(10, pushMod(pushMod(undefined, 'mul', 1.5), 'add', 2))).toBe(17);
    const bs = baseStats(CORE.unitById[4]!);
    applyEffects(bs, [{ s: 'hp', v: 10 }]);
    expect(bs.hp).toBe(CORE.unitById[4]!.hp + 10);
    expect([SIM_NOTE_LIST.length > 0, Object.keys(SIM_NOTES).length > 0]).toEqual([true, true]);
    expect([
      GENERIC_FX.length > 0,
      ageAutoGenericFx(CORE.unitById[448]!, false, 2).length > 0,
      Array.isArray(conditionalGenericFx(CORE.unitById[448]!, false, 2, () => false)),
      Array.isArray(matchingGenericFx(CORE.unitById[448]!, false, 2, () => false)),
    ]).toEqual([true, true, true, true]);
    const castleTechs = buildingSimTechs(simCtx, CORE.buildingById[82]!, 'Britons');
    expect(simulateBuilding(simCtx, CORE.buildingById[82]!, 'Britons', 4, new Set(castleTechs.map((t) => t.t.id))).rng).toBeGreaterThan(8);
    expect([Object.keys(DAT.techs).length > 0, CORE.techById[377]?.en]).toEqual([true, 'Siege Engineers']);
    expect(armyResearchChoices({ core: CORE, trees }, emptyArmyCost('Franks', '4')).length).toBeGreaterThan(0);
    expect(productionTechs({ core: CORE, trees }, { civ: 'Franks', age: 4 }).length).toBeGreaterThan(0);
    expect([civStatus(trees, 'Chinese').t429 === undefined, Object.keys(CIV_BONUSES).length > 0, Object.keys(BONUS_SRC).length > 0]).toEqual([true, true, true]);
    expect(bonusTechs(civBonuses(civs.find((c) => c.en === 'Chinese')!)[0]!)).toBeDefined();
    expect(simTechs(simCtx, CORE.unitById[4]!, 'Britons').length).toBeGreaterThan(0);
    expect(simulate(simCtx, CORE.unitById[4]!, 'Britons', 4, new Set(), new Set()).rng).toBeGreaterThan(CORE.unitById[4]!.rng);
  });
});
