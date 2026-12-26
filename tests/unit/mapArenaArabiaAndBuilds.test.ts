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
import { calculateBreachLedger, evaluateBreachOptions, evaluateRangeCoverage } from '../../src/domain/mapAnalysisCombat';
import { calculateForwardDropLedger, calculateRelicControlLedger } from '../../src/domain/mapAnalysisEco';
import { calculateTravelTime, createMapAnalysisContext } from '../../src/domain/mapAnalysisTravel';
import type { MapAnalysisContext } from '../../src/domain/mapAnalysisTypes';
import { decodeSiege, encodeSiege } from '../../src/domain/siege';
import { buildMapArenaTacticsModel } from '../../src/domain/mapArenaTactics';
import { resolveLivestockUnitFood } from '../../src/domain/mapHerdPresets';
import {
  getBuildingFootprint,
  projectMapToNaturalFoodConfig,
  resolveMapStartingAssets,
  resolveNaturalFoodUnitAmount,
  summarizeZoneResources,
} from '../../src/domain/mapModel';
import { validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { decodeSiegeWithTrim } from '../../src/domain/siege';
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
  });
});

describe('Arena 5-card tactics engine across 56 civs x 3 ages (#1868 / #1895)', () => {
  it('audits all 168 (56 civs x 3 ages) tactics models with zero bad links, 56/56 tree-cut & buildMapEnv', () => {
    const arena = getMapPhysicalModel('arena', '1v1')!;
    let totalCombos = 0;
    let treeCutCovered = 0;

    const siegeCat = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        totalCombos++;
        const wallThick = arena.topology.wallThicknessTiles;
        const coverage = evaluateRangeCoverage(ctx, {
          buildingId: 82,
          civ: c.en,
          age,
          techIds: [],
          targetDistanceInsideWall: arena.distances.mainGoldToWallTiles,
          wallThicknessTiles: wallThick,
          wallExternalSetbackTiles: 0,
          buildingFootprint: getBuildingFootprint(arena, 82),
        });
        const forwardDrop = calculateForwardDropLedger(ctx, {
          civ: c.en,
          age,
          buildingId: 82,
          builders: 3,
          travelDistance: arena.distances.ownTcToEnemyWallTiles,
          hasTownCenter: true,
          techIds: [],
          originalTask: 'wood',
          gatherWalkTiles: 3,
          gatherFarmTiles: 0,
          baselineBuilders: 1,
        });
        const breachInput = {
          attackerCiv: c.en,
          attackerAge: age,
          defenderCiv: 'Franks',
          defenderAge: age,
          count: 2,
          travelDistance: arena.distances.forwardWorkshopToEnemyWallTiles,
        } as const;
        const breachWall = evaluateBreachOptions(ctx, { ...breachInput, targetBuildingId: 117 });
        const breachGate = evaluateBreachOptions(ctx, { ...breachInput, targetBuildingId: 487 });
        const relicControl = calculateRelicControlLedger(ctx, {
          relicData,
          civ: c.en,
          age,
          opponentCiv: 'Franks',
          relicCount: 3,
          holdMinutes: 10,
          grandTrunkRoad: false,
          atheism: 'none',
          distances: {
            outboundToRelic: arena.distances.ownGateToRelicMedianTiles,
            returnToMonastery: arena.distances.ownGateToRelicMedianTiles,
            escortToRelic: arena.distances.ownGateToRelicMedianTiles,
          },
        });
        const escortId = relicControl.collection.escortUnit.unitId;
        const relicEscortNearest =
          escortId === null
            ? null
            : calculateTravelTime(ctx, {
                mode: 'one_way',
                outbound: { unitId: escortId, civ: c.en, age, distance: arena.distances.ownGateToRelicNearestTiles },
              });
        const relicEscortFarthest =
          escortId === null
            ? null
            : calculateTravelTime(ctx, {
                mode: 'one_way',
                outbound: { unitId: escortId, civ: c.en, age, distance: arena.distances.ownGateToRelicFarthestTiles },
              });
        const tactics = buildMapArenaTacticsModel({
          model: arena,
          analysisCtx: ctx,
          civ: c.en,
          opp: 'Franks',
          age,
          seed: 'typical',
          builders: 3,
          relics: 3,
          rmin: 10,
          goldpos: 'unknown',
          castleOffenseMainGoldCoverage: coverage,
          forwardDrop,
          breachWall,
          breachGate,
          relicControl,
          relicEscortNearest,
          relicEscortFarthest,
          zoneSummary: summarizeZoneResources(arena, { civ: c.en, herd: 'sheep' }),
          startingAssetsSelf: resolveMapStartingAssets(arena, c.en, { core, trees }),
          relicStatus: 'ready',
        });
        expect(tactics.wallBreach.wallHp, `${c.en}/a${age}`).toBeGreaterThan(0);
        if (age === 4 && tactics.backForestCut.options.length > 0) treeCutCovered++;
        if (tactics.castleDrop.constructionLink) {
          expect(decodeConstruction('?' + tactics.castleDrop.constructionLink.split('?')[1]!).errors, `${c.en}/a${age}`).toEqual([]);
        }
        if (c.en === 'Hindustanis') {
          expect(tactics.relicControl.civNotes.some((n) => n.includes('城堡时代') && n.includes('大干道'))).toBe(true);
        }
        expect(tactics.relicControl.boundaries.join('')).not.toContain('7 键协议');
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
