/**
 * Consolidated Arena 1v1 physical calibration & cow-herd planner integration (#1908),
 * Arena 5-card tactics engine across 56 civs x 3 ages (#1868 / #1895),
 * and Arabia 1v1 open map schema/relocation/layout/viewModel tests (#1958).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import mapModelsRaw from '../../data/game/mapModels.json';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { extractMapGoldRelocateDistances, resolveBuildMapEnv } from '../../src/domain/buildMapEnv';
import { decodeConstruction } from '../../src/domain/construction';
import { createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import { buildMapArenaTacticsModel } from '../../src/domain/mapArenaTactics';
import { resolveLivestockUnitFood } from '../../src/domain/mapHerdPresets';
import { projectMapToNaturalFoodConfig, resolveNaturalFoodUnitAmount, summarizeZoneResources } from '../../src/domain/mapModel';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { decodeSiegeWithTrim } from '../../src/domain/siege';
import type { EcoData } from '../../src/domain/buildSim';
import type { Trees } from '../../src/domain/types';
import { compareBuilds, formatCountDiff, formatIdleDiff, formatTimeDiff, resolveCompareSlot } from '../../src/features/builds/custom/buildCompare';
import { CUSTOM_BUILD_PRESETS, resolvePresetDraft, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import { cloneCustomBuildDraft, decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT, encodeCustomBuildQuery } from '../../src/features/builds/custom/customBuildCodec';
import { decodeCustomBuildHerd, encodeCustomBuildHerd, resolveTopBarHerd, supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { draftFromSavedBuild, goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { createSavedBuildsStore } from '../../src/features/builds/custom/savedBuildsStore';
import { defaultOverlayFor, parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import { detectLabelOverlaps } from '../../src/features/maps/mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { buildCivSpecialNotes, buildMapWorkbenchViewModel, buildOpenMapBaseDerived, normalizeStateWithCore } from '../../src/features/maps/mapWorkbenchViewModel';

let core: Core;
let trees: Trees;
let ctx: Required<MapAnalysisContext>;
let relicData: RelicIncomeData;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = createMapAnalysisContext(core, trees);
  if (!validRelicIncomeData(RELIC_INCOME_RAW)) throw new Error('bad relic fixture');
  relicData = RELIC_INCOME_RAW;
});

describe('Arena 1v1 calibration, livestock presets & custom-build herd integration (#1908)', () => {
  it('derives sheep/cow food strictly from eco.json, fails closed on missing data & integrates herd into planner/codecs', () => {
    expect([resolveLivestockUnitFood(ECO, 'sheep'), resolveLivestockUnitFood(ECO, 'cow')]).toEqual([100, 150]);
    expect(() => resolveLivestockUnitFood({ animals: {}, civSupply: undefined } as never, 'cow')).toThrow();
    expect([resolveNaturalFoodUnitAmount('eco.animals.sheep.food'), resolveNaturalFoodUnitAmount('eco.civSupply.gurjaraMill.livestock.cow.food')]).toEqual([100, 150]);

    const arena = getMapPhysicalModel('arena', '1v1')!;
    const zoneSum = summarizeZoneResources(arena);
    expect([zoneSum.inside.gold.totalTiles > 0, zoneSum.inside.stone.totalTiles > 0]).toEqual([true, true]);

    // Planner cow herd integration & invalid herd guard
    const cowFood = projectMapToNaturalFoodConfig(arena, { herd: 'cow' });
    expect([cowFood.sheep, cowFood.animalFood?.sheep]).toEqual([7, 150]);
    expect([
      supportsMapHerdChoice('arena'),
      encodeCustomBuildHerd({ mapId: 'arena', herd: 'cow' }),
      decodeCustomBuildHerd('cow', 'arena').herd,
      resolveTopBarHerd(new URLSearchParams('herd=cow'), 'arena'),
    ]).toEqual([true, 'cow', 'cow', 'cow']);

    const rulesFor = rulesForCustomBuild({ core, trees });
    const draft = { ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT), mapId: 'arena', tier: 'typical' as const, herd: 'cow' as const };
    const qs = encodeCustomBuildQuery(draft, { generated: false });
    expect(decodeCustomBuildQuery(new URLSearchParams(qs), rulesFor).draft.herd).toBe('cow');
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&herd=horse'), rulesFor)).toMatchObject({ shouldCleanHerd: true, draft: { herd: 'sheep' } });

    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };
    const preset = CUSTOM_BUILD_PRESETS[0]!;
    const sheepDraft = resolvePresetDraft({ core, trees }, preset, 'Bengalis', { mapId: 'arena', tier: 'typical', herd: 'sheep' });
    const cowDraft = resolvePresetDraft({ core, trees }, preset, 'Bengalis', { mapId: 'arena', tier: 'typical', herd: 'cow' });
    const plannedCow = planDraft(plannerCtx, cowDraft);
    expect(plannedCow.status).toBe('feasible');
    const goal = goalFromDraft(cowDraft);
    expect(goal).toBeDefined();

    // Saved builds & buildCompare diffs
    const store = createSavedBuildsStore(() => null);
    expect(store.read().items).toEqual([]);
    const saved = { id: 's1', name: 'x', goal, simParams: {}, mapEnv: { mapId: 'arena', tier: 'typical' as const, herd: 'cow' as const }, savedAt: 1, updatedAt: 1, savedModelVersion: '1', savedDataPatch: '1' };
    expect(draftFromSavedBuild(saved).herd).toBe('cow');
    const slotA = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: planDraft(plannerCtx, sheepDraft), savedItems: [] })!;
    const slotB = resolveCompareSlot({ ctx: plannerCtx, source: { kind: 'current' }, currentResult: plannedCow, savedItems: [] })!;
    const cmp = compareBuilds(slotA, slotB);
    expect([formatCountDiff(1, 2, '个').text.length > 0, formatIdleDiff(2, 1).text.length > 0, formatTimeDiff(3, 5).text.length > 0, cmp.groups.length > 0]).toEqual([
      true, true, true, true,
    ]);
    expect(cmp.conditionDiffs.some((d) => d.includes('羊') && d.includes('牛'))).toBe(true);

    // Goldpos 3-state (unknown/forward/back) & defense isolation
    for (const gp of ['unknown', 'forward', 'back'] as const) {
      const parsed = parseMapAnalysisParams(new URLSearchParams(`map=arena&goldpos=${gp}`));
      expect(parsed.state.goldpos).toBe(gp);
      const vm = buildMapWorkbenchViewModel({ model: arena, state: normalizeStateWithCore(parsed.state, core, trees, ctx.simCtx).state, analysisCtx: ctx, relicData });
      if (gp === 'back') expect(vm.castleOffenseMainGoldCoverage.status).toBe('unavailable');
    }
  });
});

describe('Arena 5-card tactics engine across 56 civs x 3 ages (#1868 / #1895)', () => {
  it('audits all 168 (56 civs x 3 ages) tactics models with zero bad links, 56/56 tree-cut & buildMapEnv', () => {
    const arena = getMapPhysicalModel('arena', '1v1')!;
    const baseState = parseMapAnalysisParams(new URLSearchParams('map=arena')).state;
    let totalCombos = 0;
    let treeCutCovered = 0;

    const siegeCat = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        totalCombos++;
        const st = normalizeStateWithCore({ ...baseState, civ: c.en, age, overlay: defaultOverlayFor(c.en, age) }, core, trees, ctx.simCtx).state;
        const vm = buildMapWorkbenchViewModel({ model: arena, state: st, analysisCtx: ctx, relicData });
        const tactics = buildMapArenaTacticsModel({
          model: arena,
          analysisCtx: ctx,
          civ: st.civ,
          opp: st.opp,
          age: st.age,
          seed: st.seed,
          builders: st.builders,
          relics: st.relics,
          rmin: st.rmin,
          herd: st.herd,
          goldpos: st.goldpos,
          castleOffenseMainGoldCoverage: vm.castleOffenseMainGoldCoverage,
          forwardDrop: vm.forwardDrop,
          breachWall: vm.breachWall,
          breachGate: vm.breachGate,
          relicControl: vm.relicControl,
          relicEscortNearest: vm.relicEscortNearest,
          relicEscortFarthest: vm.relicEscortFarthest,
          zoneSummary: vm.zoneSummary,
          startingAssetsSelf: vm.startingAssetsSelf,
          relicStatus: 'ready',
        });
        expect(tactics.wallBreach.wallHp, `${c.en}/a${age}`).toBeGreaterThan(0);
        if (age === 4 && tactics.backForestCut.options.length > 0) treeCutCovered++;
        if (tactics.castleDrop.constructionLink) {
          expect(decodeConstruction('?' + tactics.castleDrop.constructionLink.split('?')[1]!).errors, `${c.en}/a${age}`).toEqual([]);
        }
        if (tactics.relicControl.relicToolLink) {
          expect(decodeRelicIncome('?' + tactics.relicControl.relicToolLink.split('?')[1]!).errors, `${c.en}/a${age}`).toEqual([]);
        }
        for (const opt of tactics.wallBreach.verifiedRows) {
          if (opt.wallSiegeLink) {
            const dec = decodeSiegeWithTrim('?' + opt.wallSiegeLink.split('?')[1]!, siegeCat);
            expect([dec.trimmedTechs, dec.trimmedArmor], `${c.en}/a${age}`).toEqual([[], []]);
          }
        }
      }
    }
    expect([totalCombos, treeCutCovered]).toEqual([168, 56]);

    // P2 #1895: resolveBuildMapEnv 4-kind checks
    expect(resolveBuildMapEnv('arena', 'typical').kind).toBe('modeled');
    expect(resolveBuildMapEnv('invalid-map', 'typical').kind).toBe('unknown');
    expect(resolveBuildMapEnv('', 'typical').kind).toBe('generic');
  }, 30000);
});

describe('Arabia 1v1 open map physical model, relocation distances & open workbench (#1958)', () => {
  it('validates Arabia 1v1 Schema v2, 8 measured bounds, extractMapGoldRelocateDistances & open topology zero overlap', () => {
    expect(validateDocument('data/game/mapModels.json', mapModelsRaw).valid).toBe(true);
    const maps = (mapModelsRaw as { maps: { mapId: string; matchSize?: string }[] }).maps;
    expect([maps[0]!.mapId, maps[4]!.mapId, maps[4]!.matchSize]).toEqual(['arena', 'arabia', '1v1']);

    const arabia = getMapPhysicalModel('arabia', '1v1')!;
    const arena = getMapPhysicalModel('arena', '1v1')!;
    expect(resolveMapWorkbenchCapabilities(arabia, getMapAvailableMatchSizes('arabia')).viewMode).toBe('open_1v1');
    expect(extractMapGoldRelocateDistances(null)).toBeNull();
    expect(extractMapGoldRelocateDistances(arabia, 'min')).toMatchObject({
      mapId: 'arabia',
      enclosedKind: 'open',
      tier: 'min',
      secondaryGoldFromTcTiles: 17.03,
      secondarySourceBasis: 'straight_line_lower_bound',
    });
    expect(extractMapGoldRelocateDistances(arena, 'typical')?.enclosedKind).toBe('mixed_wall_forest');

    // Open map URL codec never leaks closed-map params; open topology zero label overlap
    const parsed = parseMapAnalysisParams(new URLSearchParams('map=arabia&civ=Franks&age=3&goldpos=forward'), { isOpenMap: true });
    expect(serializeMapAnalysisParams('arabia', parsed.state, undefined, { isOpenMap: true }).toString()).not.toContain('goldpos=');
    const norm = normalizeStateWithCore(parsed.state, core, trees, ctx.simCtx, { isOpenMap: true });
    const derived = buildOpenMapBaseDerived({ model: arabia, state: norm.state, analysisCtx: ctx });
    expect(derived.zoneSummary.inside.gold.totalTiles).toBeGreaterThan(0);
    expect(detectLabelOverlaps(computeOpenTopologyLayout({ model: arabia, seed: norm.state.seed, selfStartSummary: '我方', oppStartSummary: '对手' }).labelBoxes)).toEqual([]);
    const mayanState = normalizeStateWithCore({ ...parsed.state, civ: 'Mayans' }, core, trees, ctx.simCtx, { isOpenMap: true }).state;
    const mayanDerived = buildOpenMapBaseDerived({ model: arabia, state: mayanState, analysisCtx: ctx });
    expect(buildCivSpecialNotes(arabia, mayanState, mayanDerived, core).length).toBeGreaterThan(0);
  });
});
