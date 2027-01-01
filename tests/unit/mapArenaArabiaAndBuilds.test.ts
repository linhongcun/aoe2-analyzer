/**
 * Consolidated Arena 1v1 physical calibration & cow-herd planner integration (#1908),
 * and Arabia 1v1 open map schema/relocation/layout/viewModel tests (#1958).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import mapModelsRaw from '../../data/game/mapModels.json';
import { validateDocument } from '../../scripts/content-schema.mjs';
import { loadCore, loadTrees, type Core } from '../../src/data';
import { ECO } from '../../src/data/eco';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { extractMapGoldRelocateDistances, resolveBuildMapEnv } from '../../src/domain/buildMapEnv';
import { calculateBreachLedger } from '../../src/domain/mapAnalysisCombat';
import { createMapAnalysisContext } from '../../src/domain/mapAnalysisTravel';
import type { MapAnalysisContext } from '../../src/domain/mapAnalysisTypes';
import { decodeSiege, encodeSiege } from '../../src/domain/siege';
import { resolveLivestockUnitFood } from '../../src/domain/mapHerdPresets';
import {
  projectMapToNaturalFoodConfig,
  resolveNaturalFoodUnitAmount,
  summarizeZoneResources,
} from '../../src/domain/mapModel';
import type { EcoData } from '../../src/domain/buildSim';
import type { Trees } from '../../src/domain/types';
import { reconcileDraftForCivAge, rulesForCustomBuild } from '../../src/features/builds/custom/customBuildCatalog';
import {
  cloneCustomBuildDraft,
  decodeCustomBuildQuery,
  DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery,
} from '../../src/features/builds/custom/customBuildCodec';
import { decodeCustomBuildHerd, encodeCustomBuildHerd, resolveTopBarHerd, supportsMapHerdChoice } from '../../src/features/builds/custom/customBuildHerdCodec';
import { goalFromDraft, planDraft } from '../../src/features/builds/custom/plannerAdapter';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../../src/features/maps/mapAnalysisParams';
import { computeOpenTopologyLayout } from '../../src/features/maps/mapOpenTopologyLayout';
import { detectLabelOverlaps } from '../../src/features/maps/mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';

let core: Core;
let trees: Trees;
let ctx: Required<MapAnalysisContext>;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = createMapAnalysisContext(core, trees);
});

describe('Arena 1v1 calibration, livestock presets & custom-build herd integration (#1908)', () => {
  it('derives sheep/cow food strictly from eco.json, fails closed on missing data & integrates herd into planner/codecs', () => {
    expect([resolveLivestockUnitFood(ECO, 'sheep'), resolveLivestockUnitFood(ECO, 'cow')]).toEqual([100, 150]);
    expect(() => resolveLivestockUnitFood({ animals: {}, civSupply: undefined } as never, 'cow')).toThrow();
    expect([resolveNaturalFoodUnitAmount('eco.animals.sheep.food'), resolveNaturalFoodUnitAmount('eco.civSupply.gurjaraMill.livestock.cow.food')]).toEqual([
      100, 150,
    ]);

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
    expect(decodeCustomBuildQuery(new URLSearchParams('mode=custom&map=arena&herd=horse'), rulesFor)).toMatchObject({
      shouldCleanHerd: true,
      draft: { herd: 'sheep' },
    });

    const plannerCtx = { core, trees, eco: ECO as unknown as EcoData };
    const makeBengaliArenaDraft = (herd: 'sheep' | 'cow') =>
      reconcileDraftForCivAge(
        { core, trees },
        {
          ...cloneCustomBuildDraft(DEFAULT_CUSTOM_BUILD_DRAFT),
          civ: 'Bengalis',
          mapId: 'arena',
          tier: 'typical',
          herd,
          targetAge: 3,
          buildings: [{ buildingId: 82, count: 1 }],
          militaryProduction: [{ unitId: 1759, buildingId: 82, count: 1 }],
        },
      ).draft;
    const sheepDraft = makeBengaliArenaDraft('sheep');
    const cowDraft = makeBengaliArenaDraft('cow');
    const plannedCow = planDraft(plannerCtx, cowDraft);
    expect(plannedCow.status).toBe('feasible');
    const goal = goalFromDraft(cowDraft);
    expect(goal).toBeDefined();

    // 8 羊与 7 牛单方案自由推演均可行且产出矿源毛实采轨迹
    const plannedSheep = planDraft(plannerCtx, sheepDraft);
    expect(plannedSheep.status).toBe('feasible');
    expect(plannedSheep.timeline?.mineralExtraction).toBeDefined();
    expect(plannedCow.timeline?.mineralExtraction).toBeDefined();
    expect(resolveBuildMapEnv('arena', 'typical').kind).toBe('modeled');
    expect(resolveBuildMapEnv('invalid-map', 'typical').kind).toBe('unknown');
    expect(resolveBuildMapEnv('', 'typical').kind).toBe('generic');
  });
});

describe('Arabia 1v1–4v4 open map physical model, relocation distances & open workbench (#1958 / Issue 1996)', () => {
  it('validates Arabia 1v1–4v4 Schema v2, measured bounds, extractMapGoldRelocateDistances & open topology zero overlap', () => {
    expect(validateDocument('data/game/mapModels.json', mapModelsRaw).valid).toBe(true);
    const maps = (mapModelsRaw as { maps: { mapId: string; matchSize?: string }[] }).maps;
    expect([maps[0]!.mapId, maps[4]!.mapId, maps[4]!.matchSize, maps[7]!.mapId, maps[7]!.matchSize]).toEqual(['arena', 'arabia', '1v1', 'arabia', '4v4']);

    const arabia = getMapPhysicalModel('arabia', '1v1')!;
    const arabia4v4 = getMapPhysicalModel('arabia', '4v4')!;
    const arena = getMapPhysicalModel('arena', '1v1')!;
    expect(resolveMapWorkbenchCapabilities(arabia, getMapAvailableMatchSizes('arabia')).viewMode).toBe('open_1v1');
    expect(resolveMapWorkbenchCapabilities(arabia4v4, getMapAvailableMatchSizes('arabia')).viewMode).toBe('open_team');
    expect(extractMapGoldRelocateDistances(null)).toBeNull();
    const expectedSecMin = arabia.distances.secondaryGoldFromTcTiles?.status === 'known' ? arabia.distances.secondaryGoldFromTcTiles.range.min : -1;
    expect(extractMapGoldRelocateDistances(arabia, 'min')).toMatchObject({
      mapId: 'arabia',
      enclosedKind: 'open',
      tier: 'min',
      secondaryGoldFromTcTiles: expectedSecMin,
      secondarySourceBasis: 'straight_line_lower_bound',
    });
    expect(extractMapGoldRelocateDistances(arena, 'typical')?.enclosedKind).toBe('mixed_wall_forest');

    // Open map URL codec keeps physical 6 keys across 1v1 & 2v2–4v4; open topology zero label overlap under real default labels
    const parsed = parseMapAnalysisParams(new URLSearchParams('map=arabia&civ=Franks&age=3&goldpos=forward&seed=max&herd=cow'), { isOpenMap: true });
    expect(serializeMapAnalysisParams('arabia', parsed.state, { isOpenMap: true }).toString()).toBe('map=arabia&seed=max&herd=cow');
    const parsed4v4 = parseMapAnalysisParams(new URLSearchParams('map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc&seed=max'), {
      isOpenMap: true,
    });
    expect(serializeMapAnalysisParams('arabia', parsed4v4.state, { isOpenMap: true }).toString()).toBe(
      'map=arabia&size=4v4&role=pocket&route=pocket_to_ally_pocket_tc&seed=max',
    );
    expect(summarizeZoneResources(arabia, { herd: parsed.state.herd }).inside.gold.totalTiles).toBeGreaterThan(0);
    for (const seed of ['min', 'typical', 'max'] as const) {
      expect(detectLabelOverlaps(computeOpenTopologyLayout({ model: arabia, seed }).labelBoxes)).toEqual([]);
    }
    expect(computeOpenTopologyLayout({ model: arabia, seed: 'typical' }).labelBoxes.some((b) => b.text.includes('己侧标准：1 TC · 3 农 · 1 斥候'))).toBe(true);
  });

  it('propagates attackerAge in breach ledger and keeps non-calculable units unsupported (issue 2613)', () => {
    const arena = getMapPhysicalModel('arena', '1v1')!;
    const travelDistance = arena.distances.forwardWorkshopToEnemyWallTiles;
    const siegeCat = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    const burg = calculateBreachLedger(ctx, {
      unitId: 1699,
      attackerCiv: 'Burgundians',
      attackerAge: 4,
      defenderCiv: '',
      defenderAge: 3,
      targetBuildingId: 117,
      count: 1,
      travelDistance,
    });
    expect(burg.breachStatus).toBe('supported');
    expect(burg.siegeConfig?.aage).toBe(4);
    expect(burg.siegeResult?.verified && [burg.siegeResult.damage, burg.siegeResult.hits, burg.siegeResult.gameSeconds]).toEqual([3, 600, 1198]);
    expect(decodeSiege('?' + encodeSiege(burg.siegeConfig!), siegeCat).aage).toBe(4);

    const inca3 = calculateBreachLedger(ctx, {
      unitId: 83,
      attackerCiv: 'Incas',
      attackerAge: 3,
      attackerTechIds: [67],
      defenderCiv: '',
      defenderAge: 2,
      targetBuildingId: 72,
      count: 1,
      travelDistance,
    });
    expect(inca3.breachStatus).toBe('supported');
    expect(inca3.appliedSiegeTechIds).toEqual([67]);
    expect(inca3.siegeResult?.verified && [inca3.siegeResult.damage, inca3.siegeResult.hits, inca3.siegeResult.gameSeconds]).toEqual([5, 50, 98]);
    expect(decodeSiege('?' + encodeSiege(inca3.siegeConfig!), siegeCat)).toMatchObject({ aage: 3, techs: [67] });

    const inca2 = calculateBreachLedger(ctx, {
      unitId: 83,
      attackerCiv: 'Incas',
      attackerAge: 2,
      attackerTechIds: [67],
      defenderCiv: '',
      defenderAge: 2,
      targetBuildingId: 72,
      count: 1,
      travelDistance,
    });
    expect(inca2.breachStatus).toBe('supported');
    expect(inca2.appliedSiegeTechIds).toEqual([]);
    expect(inca2.siegeResult?.verified && [inca2.siegeResult.damage, inca2.siegeResult.hits, inca2.siegeResult.gameSeconds]).toEqual([4, 63, 124]);

    for (const unsupportedId of [440, 1904, 1907]) {
      const res = calculateBreachLedger(ctx, {
        unitId: unsupportedId,
        attackerCiv: 'Turks',
        attackerAge: 4,
        defenderCiv: '',
        defenderAge: 4,
        targetBuildingId: 117,
        count: 1,
        travelDistance,
      });
      if (res.breachStatus !== 'unavailable') expect(res.breachStatus).toBe('unsupported');
    }
  });
});
