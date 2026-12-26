/**
 * Consolidated map physical analysis (travel, breach, range coverage, forward drop, relic control),
 * multi-size spatial routes & ring topology, and 1v1/multi-size workbench URL/layout/viewModel tests
 * (#1866 / #1867 / #1951 / #1952).
 */
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';

import { loadCore, loadTrees, type Core } from '../../src/data';
import ecoJson from '../../data/game/eco.json';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { getIndexedMapAvailableSizes, getMapModelIndex, MAP_MODELS_INDEX_RAW, MODELED_BUILD_MAP_IDS } from '../../src/data/mapModelsIndex';
import { loadMapModel, resetMapModelsLoaderForTest } from '../../src/data/mapModelsLoader';
import { NATURAL_ANIMAL_FOOD } from '../../src/domain/naturalFoodConstants';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { decodeConstruction } from '../../src/domain/construction';
import {
  ARENA_BREACH_CANDIDATE_UNIT_IDS,
  calculateBreachLedger,
  detectDefenderWallCaveats,
  evaluateBreachOptions,
  evaluateRangeCoverage,
} from '../../src/domain/mapAnalysisCombat';
import {
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  dedupeDefenderCaveats,
  selectDisplayBreachRows,
  type BreachDisplayRow,
  type BreachRowKind,
  type DedupedDefenderCaveat,
} from '../../src/domain/mapAnalysisDisplay';
import { calculateForwardDropLedger, calculateRelicControlLedger } from '../../src/domain/mapAnalysisEco';
import { calculateScoutWallReachTime, calculateTravelTime, createMapAnalysisContext, MAP_GAME_SPEED_STANDARD } from '../../src/domain/mapAnalysisTravel';
import type { MapAnalysisContext } from '../../src/domain/mapAnalysisTypes';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import { knownDistanceFromTiles, type UnknownDistanceMetric } from '../../src/domain/mapModel';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  generateRingTopologySlots,
  getAvailableRolesForMatchSize,
  getAvailableRolesForModel,
  getSpatialRoute,
  getSpatialRoutes,
  hasRoleChoiceForMatchSize,
  hasRoleChoiceForModel,
  isMapMatchSize,
  isMapPlayerRole,
  MAP_MATCH_SIZES,
  MAP_RANKED_SIZE_SPECS,
  normalizeRoleForMatchSize,
  normalizeRoleForModel,
  resolveSpatialDistance,
} from '../../src/domain/mapSpatial';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { decodeSiegeWithTrim, SIEGE_MANGONEL_REASON } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';

import {
  buildMapAnalysisShareUrl,
  buildMapSandboxHref,
  buildMapShareUrlFromSearch,
  canonicalizeMapSearchParams,
  MAP_ANALYSIS_CANONICAL_KEYS,
  MAP_URL_CANONICAL_KEYS,
  parseMapAnalysisParams,
  serializeMapAnalysisParams,
} from '../../src/features/maps/mapAnalysisParams';
import { computeMultiTopologyLayout } from '../../src/features/maps/mapMultiTopologyLayout';
import {
  allowedPrimaryRoutesFor,
  buildSpatialRouteCards,
  defaultPrimaryRouteFor,
  getSpatialRoleCaveat,
  normalizePrimaryRouteId,
} from '../../src/features/maps/mapSpatialUi';
import { computeTopologyLayout, detectLabelOverlaps, TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyLayout';
import { getProvenanceBadgeMeta } from '../../src/features/maps/mapWorkbenchFormat';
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

const dist = (tiles: number) => knownDistanceFromTiles(tiles, { kind: 'rms_script_bound', summary: 'fixture' });
const unknownDist: UnknownDistanceMetric = {
  status: 'unknown',
  range: null,
  unit: 'tiles',
  reason: 'unmeasured',
  provenance: { kind: 'unknown', version: 'test', sourceRef: 'fixture', unit: 'tiles', conditions: '', summary: 'unmeasured' },
};

describe('Map analysis combat & economy ledgers (#1866)', () => {
  it('computes travel time, scout wall reach, breach ledger, range coverage, forward drop & relic control with fail-closed unknown distance', () => {
    expect([MAP_GAME_SPEED_STANDARD, ARENA_BREACH_CANDIDATE_UNIT_IDS.length > 0, SIEGE_MANGONEL_REASON.length > 0]).toEqual([1.7, true, true]);
    const arena = getMapPhysicalModel('arena')!;
    const travel = calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: 38, civ: 'Franks', age: 3, distance: dist(27) } });
    expect(travel.status).toBe('known');
    expect([travel.gameSeconds?.typical, travel.realSeconds?.typical]).toEqual([expect.closeTo(20, 2), expect.closeTo(20 / 1.7, 2)]);
    expect(calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: 38, civ: 'Franks', age: 3, distance: unknownDist } }).status).toBe('unknown');
    expect(calculateScoutWallReachTime(ctx, arena, { civ: 'Franks', age: 1, distanceOverride: dist(24) }).travel.status).toBe('known');

    // Breach ledger: Franks Castle Ram 1258 vs Age 2/3 Stone Wall 117, Cumans Feudal Ram, unavailable vs unsupported
    const ramA2 = calculateBreachLedger(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderAge: 2, targetBuildingId: 117, unitId: 1258, travelDistance: dist(24) });
    const ramA3 = calculateBreachLedger(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderAge: 3, targetBuildingId: 117, unitId: 1258, travelDistance: dist(24) });
    expect([ramA2.breachStatus, ramA3.breachStatus]).toEqual(['supported', 'supported']);
    expect(ramA3.totalSeconds!.typical).toBeGreaterThan(ramA2.totalSeconds!.typical);
    expect(calculateBreachLedger(ctx, { attackerCiv: 'Cumans', attackerAge: 2, defenderAge: 2, targetBuildingId: 117, unitId: 1258, travelDistance: dist(24) }).breachStatus).toBe('supported');
    expect(calculateBreachLedger(ctx, { attackerCiv: 'Franks', attackerAge: 2, defenderAge: 2, targetBuildingId: 117, unitId: 1258, travelDistance: dist(24) }).breachStatus).toBe('unavailable');
    expect(calculateBreachLedger(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderAge: 3, targetBuildingId: 117, unitId: 280, travelDistance: dist(24) }).breachStatus).toBe('unsupported');
    expect(evaluateBreachOptions(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderAge: 3, targetBuildingId: 117, travelDistance: dist(24) }).length).toBeGreaterThan(0);
    expect(detectDefenderWallCaveats(ctx, 117, 'Byzantines', 3).length).toBeGreaterThan(0);

    // Range coverage 3 states (outOfRange, seedDependent, covered) & unknown distance fail-closed
    const gDist = knownDistanceFromTiles({ min: 9, typical: 10, max: 11 }, { kind: 'rms_script_bound', summary: 'gold' });
    expect(evaluateRangeCoverage(ctx, { buildingId: 82, civ: 'Franks', age: 3, targetDistanceInsideWall: gDist })).toMatchObject({ status: 'outOfRange', effectiveRange: 8 });
    expect(evaluateRangeCoverage(ctx, { buildingId: 82, civ: 'Britons', age: 4, techIds: [199, 200, 201], targetDistanceInsideWall: gDist }).status).toBe('seedDependent');
    expect(evaluateRangeCoverage(ctx, { buildingId: 82, civ: 'Britons', age: 4, techIds: [199, 200, 201], targetDistanceInsideWall: gDist, wallThicknessTiles: 0 }).status).toBe('covered');
    expect(evaluateRangeCoverage(ctx, { buildingId: 82, civ: 'Franks', age: 3, targetDistanceInsideWall: unknownDist }).status).toBe('unknown');

    // Forward drop ledger: Franks discount vs Spanish faster build vs unknown distance fail-closed
    const frDrop = calculateForwardDropLedger(ctx, { civ: 'Franks', age: 3, buildingId: 82, builders: 8, travelDistance: dist(48), originalTask: 'wood', gatherWalkTiles: 3 });
    const spDrop = calculateForwardDropLedger(ctx, { civ: 'Spanish', age: 3, buildingId: 82, builders: 8, travelDistance: dist(48), originalTask: 'wood', gatherWalkTiles: 3 });
    expect([frDrop.status, spDrop.status]).toEqual(['ok', 'ok']);
    expect(frDrop.effectiveBuildingCost!.Stone).toBeLessThan(650);
    expect(spDrop.buildSeconds!).toBeLessThan(frDrop.buildSeconds!);
    expect(calculateForwardDropLedger(ctx, { civ: 'Franks', age: 3, buildingId: 82, builders: 8, travelDistance: unknownDist, originalTask: 'wood', gatherWalkTiles: 3 }).status).toBe('unknown_travel');

    // Relic control ledger: 3 relics x 10 min = 900g Franks vs bad relicData fail-closed
    const relFr = calculateRelicControlLedger(ctx, { relicData, civ: 'Franks', relicCount: 3, holdMinutes: 10, distances: { outboundToRelic: dist(20) }, investment: { Gold: 100 } });
    expect(relFr.status === 'valid' && relFr.income.resources.Gold.total).toBeCloseTo(900, 4);
    const invalidRelic = calculateRelicControlLedger(ctx, { relicData: {} as RelicIncomeData, civ: 'Franks', relicCount: 3, holdMinutes: 10, distances: { outboundToRelic: dist(20) } });
    expect(invalidRelic.status).toBe('invalid');

    // Display helpers & safe downstream links from domain/mapAnalysisDisplay
    const byzWall = evaluateBreachOptions(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderCiv: 'Byzantines', defenderAge: 3, targetBuildingId: 117, travelDistance: dist(24) });
    const byzGate = evaluateBreachOptions(ctx, { attackerCiv: 'Franks', attackerAge: 3, defenderCiv: 'Byzantines', defenderAge: 3, targetBuildingId: 487, travelDistance: dist(24) });
    const dedupSingle: readonly DedupedDefenderCaveat[] = dedupeDefenderCaveats(byzWall, core.buildingById);
    const dedupDoubled = dedupeDefenderCaveats([...byzWall, ...byzWall], core.buildingById);
    const dedupWallAndGate = dedupeDefenderCaveats([...byzWall, ...byzGate], core.buildingById);
    expect(dedupSingle.length).toBeGreaterThan(0);
    expect(dedupSingle[0]!.targetLabel).toBe('石墙');
    expect(dedupDoubled).toEqual(dedupSingle);
    expect(dedupWallAndGate.length).toBeGreaterThan(dedupSingle.length);

    const displayRows: readonly BreachDisplayRow[] = selectDisplayBreachRows(byzWall, byzGate, 3, core.unitById);
    const displayKinds: readonly BreachRowKind[] = displayRows.map((row) => row.kind);
    expect(displayKinds).toEqual(expect.arrayContaining(['supported', 'petard', 'mangonel_unsupported']));
    const supportedBreach = displayRows.find((row) => row.kind === 'supported')!;
    const unsupportedBreach = displayRows.find((row) => row.kind === 'mangonel_unsupported')!;
    expect(supportedBreach.gate?.targetBuildingId).toBe(487);

    const conLink = buildSafeConstructionLink(frDrop);
    expect(conLink?.startsWith('/construction?')).toBe(true);
    expect(decodeConstruction('?' + conLink!.split('?')[1]!).errors).toEqual([]);
    expect(buildSafeConstructionLink({ ...frDrop, constructionConfig: null })).toBeNull();

    const siegeLink = buildSafeSiegeLink(supportedBreach.wall);
    expect(siegeLink?.startsWith('/siege?')).toBe(true);
    const siegeDec = decodeSiegeWithTrim('?' + siegeLink!.split('?')[1]!, { units: core.units, buildings: core.buildings, techs: core.techs, trees });
    expect([siegeDec.trimmedTechs, siegeDec.trimmedArmor]).toEqual([[], []]);
    expect([buildSafeSiegeLink(unsupportedBreach.wall), buildSafeSiegeLink(null)]).toEqual([null, null]);

    const relicLink = buildSafeRelicLink(relFr);
    expect(relicLink?.startsWith('/relic-income?')).toBe(true);
    expect(decodeRelicIncome('?' + relicLink!.split('?')[1]!).errors).toEqual([]);
    expect([buildSafeRelicLink(invalidRelic), buildSafeRelicLink(null)]).toEqual([null, null]);

    expect(arena.mapId).toBe('arena');
  });
});

describe('Multi-size spatial model, ring topology & cold-load dependency guard (#1951)', () => {
  it('validates match sizes, role normalization, 4-state resolveSpatialDistance, ring geometry & static isolation', () => {
    expect([MAP_MATCH_SIZES, Object.keys(MAP_RANKED_SIZE_SPECS).length, getMapAvailableMatchSizes('arena')]).toEqual([
      ['1v1', '2v2', '3v3', '4v4'],
      4,
      ['1v1', '2v2', '3v3', '4v4'],
    ]);
    expect([
      isMapMatchSize('4v4'),
      isMapMatchSize('5v5'),
      isMapPlayerRole('pocket'),
      defaultRoleForMatchSize('4v4'),
      hasRoleChoiceForMatchSize('2v2'),
      hasRoleChoiceForMatchSize('4v4'),
    ]).toEqual([true, false, true, 'flank', false, true]);
    expect([getAvailableRolesForMatchSize('3v3'), normalizeRoleForMatchSize('4v4', ' pocket ').role, normalizeRoleForMatchSize('1v1', 'pocket').role]).toEqual([
      ['flank', 'pocket'],
      'pocket',
      'solo',
    ]);

    const rFound = resolveSpatialDistance({ mapId: 'arena', routeId: 'solo_to_enemy_wall' });
    expect(rFound.status).toBe('found');
    expect(resolveSpatialDistance({ mapId: 'missing-map', routeId: 'solo_to_enemy_wall' }).status).toBe('missing_model');
    expect(resolveSpatialDistance({ mapId: 'arena', matchSize: '1v1', role: 'pocket', routeId: 'solo_to_enemy_wall' }).status).toBe('invalid_role');
    expect(resolveSpatialDistance({ mapId: 'arena', matchSize: '1v1', role: 'solo', routeId: 'flank_to_direct_enemy_wall' }).status).toBe('missing_route');

    const arena4v4 = getMapPhysicalModel('arena', '4v4')!;
    const routes4v4 = getSpatialRoutes(arena4v4, { role: 'pocket' });
    expect(routes4v4.length).toBeGreaterThan(0);
    const route = getSpatialRoute(arena4v4, routes4v4[0]!.routeId, 'pocket')!;
    const directTravel = calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: 38, civ: 'Franks', age: 3, distance: route.metric } });
    expect(directTravel.status).toBe('known');

    for (const [sz, count] of [
      ['1v1', 2],
      ['2v2', 4],
      ['3v3', 6],
      ['4v4', 8],
    ] as const) {
      const m = getMapPhysicalModel('arena', sz)!;
      expect(generateRingTopologySlots(m, { selfRole: defaultRoleForMatchSize(sz) }).slots).toHaveLength(count);
    }

    // Cold-load static dependency guard: mapSpatial / mapCalibrationSummary / mapMetricFormat / mapModels / validators / manifests / buildMapEnv must not pull CORE or ECO
    const seen = new Set<string>();
    const queue = [
      'src/domain/mapSpatial.ts',
      'src/domain/mapCalibrationSummary.ts',
      'src/domain/mapMetricFormat.ts',
      'src/data/mapModels.ts',
      'src/data/mapModelProfileValidators.ts',
      'src/data/mapReplayManifests.ts',
      'src/domain/buildMapEnv.ts',
      'src/features/maps/mapForestChokeTopologyLayout.ts',
      'src/features/maps/mapNomadFormat.ts',
      'src/features/maps/mapNomadTopologyLayout.ts',
      'src/features/maps/mapNomadProvenanceRows.ts',
      'src/features/maps/mapOpenTeamTopologyLayout.ts',
    ];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur) || !/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
      seen.add(cur);
      for (const edge of parseImports(resolve(cur)) as { typeOnly?: boolean; dynamic?: boolean; to?: string }[]) {
        if (!edge.typeOnly && !edge.dynamic && edge.to && !seen.has(edge.to)) queue.push(edge.to);
      }
    }
    expect([...seen].some((p) => p.includes('src/data/core') || p.includes('src/data/eco') || p.includes('eco.json'))).toBe(false);

    // Issue 1994: model-aware role normalization, 52 routes slot mapping & scattered_nomad ring topology
    expect([
      defaultRoleForModel(arena4v4),
      getAvailableRolesForModel(arena4v4),
      hasRoleChoiceForModel(arena4v4),
      normalizeRoleForModel(arena4v4, 'pocket').role,
    ]).toEqual(['flank', ['flank', 'pocket'], true, 'pocket']);

    const mkRoute = <R extends NonNullable<(typeof arena4v4)['spatialRoutes']>[number]>(
      routeId: R['routeId'],
      fromRole: R['fromRole'],
      toRole: R['toRole'],
      relationKind: R['relationKind'],
      endpointKind: R['endpointKind'],
      typical: number,
    ) => ({ routeId, fromRole, toRole, relationKind, endpointKind, labelZh: routeId, metric: dist(typical) });
    const nomad4 = structuredClone(arena4v4);
    nomad4.mapId = 'nomad';
    nomad4.topology.enclosedKind = 'water_separated';
    nomad4.startingAssets.townCenterCount = 0;
    nomad4.teamLayout = {
      ...nomad4.teamLayout,
      flanksPerTeam: 0,
      pocketsPerTeam: 0,
      availableRoles: ['solo'],
      defaultRole: 'solo',
      spawnLayoutKind: 'scattered_nomad',
    };
    nomad4.distances = Object.fromEntries(Object.keys(nomad4.distances).map((k) => [k, unknownDist])) as unknown as typeof nomad4.distances;
    delete nomad4.roleSiteDistances;
    delete nomad4.goldExposureStats;
    delete nomad4.elevationProfile;
    delete nomad4.enclosureProfile;
    nomad4.spatialRoutes = [
      mkRoute('solo_to_nearest_enemy_tc_drop', 'solo', 'solo', 'direct_enemy', 'tc_drop', 36),
      mkRoute('solo_to_nearest_ally_tc_drop', 'solo', 'solo', 'ally_adjacent', 'tc_drop', 40),
    ];
    const nomadTopo = generateRingTopologySlots(nomad4, { selfRole: 'flank' });
    expect([nomadTopo.selfRole, nomadTopo.slots.every((s) => s.role === 'solo'), nomadTopo.edges.map((e) => e.toSlotIndex)]).toEqual(['solo', true, [4, 1]]);
    expect(resolveMapWorkbenchCapabilities(nomad4, ['4v4'])).toMatchObject({
      viewMode: 'nomad',
      isSupportedViewMode: true,
      isScatteredNomad: true,
      supportsSandbox: true,
      supportsRoleChoice: false,
      hasMultiSeedCalibration: false,
    });

    const bf3 = structuredClone(getMapPhysicalModel('arena', '3v3')!);
    bf3.mapId = 'black-forest';
    bf3.topology.enclosedKind = 'forest_choke';
    bf3.spatialRoutes = [
      mkRoute('flank_to_ally_flank_choke', 'flank', 'flank', 'ally_opposite_side', 'choke_corridor', 60),
      mkRoute('flank_to_cross_enemy_choke', 'flank', 'flank', 'cross_enemy', 'choke_corridor', 90),
    ];
    expect(generateRingTopologySlots(bf3, { selfRole: 'flank' }).edges.map((e) => e.toSlotIndex)).toEqual([2, 3]);
    expect(resolveMapWorkbenchCapabilities(bf3, ['3v3'])).toMatchObject({
      viewMode: 'forest_choke',
      isForestChoke: true,
      isSupportedViewMode: true,
      supportsSandbox: true,
    });
    const arena4Pocket = structuredClone(arena4v4);
    arena4Pocket.spatialRoutes = [mkRoute('pocket_to_ally_pocket_gate', 'pocket', 'pocket', 'ally_adjacent', 'gate_only', 30)];
    expect(generateRingTopologySlots(arena4Pocket, { selfRole: 'pocket' }).edges[0]!.toSlotIndex).toBe(2);
    expect(resolveMapWorkbenchCapabilities(arena4v4, getMapAvailableMatchSizes('arena'))).toMatchObject({
      viewMode: 'closed_team',
      isSupportedViewMode: true,
      supportsSandbox: true,
      hasMultiSeedCalibration: true,
    });
  });
});

describe('Map workbench URL codecs, 2D topology layouts & pure physical contracts (#1867 / #1952 / Issue 1988)', () => {
  it('enforces canonical 6-key URL roundtrip, silent legacy cleanup, zero-overlap layouts & sandbox href', () => {
    expect(MAP_ANALYSIS_CANONICAL_KEYS).toEqual(['size', 'role', 'route', 'seed', 'herd']);
    expect(MAP_URL_CANONICAL_KEYS).toEqual(['map', ...MAP_ANALYSIS_CANONICAL_KEYS]);
    const arena1v1 = getMapPhysicalModel('arena', '1v1')!;
    const arena4v4 = getMapPhysicalModel('arena', '4v4')!;
    const parsedDef = parseMapAnalysisParams(new URLSearchParams('map=arena'));
    expect(serializeMapAnalysisParams('arena', parsedDef.state).toString()).toBe('map=arena');
    expect(buildMapAnalysisShareUrl('https://x.test/#/maps', 'arena', parsedDef.state)).toContain('/maps');
    expect(buildMapShareUrlFromSearch('https://x.test/#/maps', 'map=arena')).toContain('map=arena');
    expect(getProvenanceBadgeMeta('seed_measured').tone).toBe('good');
    expect(buildMapSandboxHref('arena', { size: '1v1', seed: 'max' })).toBe('/sandbox?map=arena&tier=max');
    expect(buildMapSandboxHref('arena', { size: '4v4', seed: 'typical' })).toBe('/sandbox?map=arena&src_map=arena&src_size=4v4');

    const legacy = canonicalizeMapSearchParams({
      params: new URLSearchParams('map=arena&size=3v3&role=pocket&seed=min&herd=cow&civ=Franks&goldpos=forward&unknown=1'),
      rawMap: 'arena',
      missing: false,
      selectedId: 'arena',
      selectedName: '竞技场',
      availableSizes: ['1v1', '2v2', '3v3', '4v4'],
      isOpenMap: false,
      hasHerdChoice: true,
    });
    expect(legacy.canonicalSearch).toBe('map=arena&size=3v3&role=pocket&seed=min&herd=cow');
    expect(legacy.needsClean).toBe(true);
    const searchNone = canonicalizeMapSearchParams({
      params: new URLSearchParams('map=arena&civ=Franks'),
      rawMap: 'arena',
      missing: false,
      selectedId: null,
      selectedName: null,
      availableSizes: [],
      isOpenMap: false,
      hasHerdChoice: false,
    });
    expect([searchNone.needsClean, searchNone.parsed, searchNone.canonicalSearch]).toEqual([false, null, 'map=arena&civ=Franks']);
    const bareDesktop = canonicalizeMapSearchParams({
      params: new URLSearchParams(),
      rawMap: null,
      missing: false,
      selectedId: 'arabia',
      selectedName: '阿拉伯半岛',
      availableSizes: ['1v1', '2v2', '3v3', '4v4'],
      isOpenMap: true,
      hasHerdChoice: true,
    });
    expect([bareDesktop.canonicalSearch, bareDesktop.parsed?.state.size, bareDesktop.parsed?.notices]).toEqual(['', '1v1', []]);
    const arabia4v4 = getMapPhysicalModel('arabia', '4v4')!;
    expect(resolveMapWorkbenchCapabilities(arabia4v4, getMapAvailableMatchSizes('arabia'))).toMatchObject({
      viewMode: 'open_team',
      isSupportedViewMode: true,
      supportsMultiSize: true,
      hasMultiSeedCalibration: true,
    });

    const parsed4v4 = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket'));
    expect(serializeMapAnalysisParams('arena', parsed4v4.state).toString()).toContain('size=4v4');
    expect([
      allowedPrimaryRoutesFor('4v4', 'pocket').includes('pocket_to_ally_pocket_wall'),
      allowedPrimaryRoutesFor('3v3', 'pocket').includes('pocket_to_ally_pocket_wall'),
      defaultPrimaryRouteFor('4v4', 'pocket') !== null,
      normalizePrimaryRouteId('4v4', 'pocket', 'bad') === defaultPrimaryRouteFor('4v4', 'pocket'),
      getSpatialRoleCaveat('4v4', 'pocket'),
      (getSpatialRoleCaveat('3v3', 'pocket') ?? '').length > 0,
      resolveMapCalibrationSummary(arena4v4).state,
    ]).toEqual([true, false, true, true, null, true, 'calibrated']);
    expect(buildSpatialRouteCards(arena4v4, 'pocket')).toHaveLength(7);
    expect(buildSpatialRouteCards(getMapPhysicalModel('arena', '3v3')!, 'pocket')).toHaveLength(6);
    expect(resolveMapWorkbenchCapabilities(arena4v4, getMapAvailableMatchSizes('arena')).viewMode).toBe('closed_team');
    const allyPocketLayout = computeMultiTopologyLayout({ model: arena4v4, role: 'pocket', activeRouteId: 'pocket_to_ally_pocket_wall', seed: 'typical' });
    expect(allyPocketLayout.activeTargetSlotIndex).toBe(2);
    expect(allyPocketLayout.slots.find((s) => s.slotIndex === 2)?.boundRouteId).toBe('pocket_to_ally_pocket_wall');
    expect(detectLabelOverlaps(allyPocketLayout.labelBoxes)).toEqual([]);

    expect(TOPO_VIEWBOX_SIZE).toBeGreaterThan(0);
    for (const seed of ['min', 'typical', 'max'] as const) {
      const topo = computeTopologyLayout({ model: arena1v1, seed });
      expect(detectLabelOverlaps(topo.labelBoxes)).toEqual([]);
    }
    for (const size of ['2v2', '3v3', '4v4'] as const) {
      const model = getMapPhysicalModel('arena', size)!;
      for (const role of getAvailableRolesForMatchSize(size)) {
        const routes = getSpatialRoutes(model, { role });
        expect(routes.length).toBeGreaterThan(0);
        for (const route of routes) {
          for (const seed of ['min', 'typical', 'max'] as const) {
            const multiTopo = computeMultiTopologyLayout({ model, role, activeRouteId: route.routeId, seed });
            expect(detectLabelOverlaps(multiTopo.labelBoxes), `${size}/${role}/${route.routeId}/${seed}`).toEqual([]);
          }
        }
      }
    }
  });
});

describe('mapModels 16 档懒加载与轻量索引护栏（issue 2624）', () => {
  function staticClosure(roots: readonly string[]): Set<string> {
    const visited = new Set<string>();
    const queue = [...roots];
    while (queue.length) {
      const rel = queue.shift()!;
      if (visited.has(rel)) continue;
      visited.add(rel);
      if (!/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(rel)) continue;
      for (const edge of parseImports(resolve(rel))) {
        if (edge.to && !edge.dynamic && !edge.typeOnly && !visited.has(edge.to)) queue.push(edge.to);
      }
    }
    return visited;
  }

  it('地图与沙盘入口静态闭包零完整 mapModels/buildSim/steadyState/eco/construction/datEffects', () => {
    const closure = staticClosure([
      'src/features/maps/Maps.tsx',
      'src/features/maps/components/MapQuickPreview.tsx',
      'src/features/maps/components/MapDetailView.tsx',
      'src/features/maps/components/MapPhysicalWorkbench.tsx',
      'src/features/builds/custom/CustomBuildLoader.tsx',
      'src/features/builds/SandboxScienceFooter.tsx',
      'src/domain/mapZoneSummary.ts',
      'src/domain/mapCalibrationSummary.ts',
    ]);
    for (const forbidden of [
      'src/data/mapModels.ts',
      'data/game/mapModels.json',
      'src/domain/buildSim.ts',
      'src/domain/customBuildPlanner/steadyState.ts',
      'data/game/eco.json',
      'data/game/construction.json',
      'src/domain/datEffects.ts',
    ]) {
      expect(closure.has(forbidden), forbidden).toBe(false);
    }
  });

  it('NATURAL_ANIMAL_FOOD 与固定 eco.json 对账一致，紧凑索引 < 2,560 B 且全 16 档字段对齐', () => {
    const eco = ecoJson as { animals: { sheep: { food: number }; boar: { food: number }; deer: { food: number } }; civSupply: { gurjaraMill: { livestock: { cow: { food: number } } } } };
    expect(NATURAL_ANIMAL_FOOD.sheep).toBe(eco.animals.sheep.food);
    expect(NATURAL_ANIMAL_FOOD.cow).toBe(eco.civSupply.gurjaraMill.livestock.cow.food);
    expect(NATURAL_ANIMAL_FOOD.boar).toBe(eco.animals.boar.food);
    expect(NATURAL_ANIMAL_FOOD.deer).toBe(eco.animals.deer.food);

    expect(Buffer.byteLength(JSON.stringify(MAP_MODELS_INDEX_RAW), 'utf8')).toBeLessThan(2560);
    expect(MAP_MODELS_INDEX_RAW.r).toHaveLength(40);
    expect([...MODELED_BUILD_MAP_IDS]).toEqual(['arena', 'arabia']);
    for (const mapId of ['arena', 'arabia', 'nomad', 'black-forest'] as const) {
      expect(getIndexedMapAvailableSizes(mapId)).toEqual(['1v1', '2v2', '3v3', '4v4']);
      for (const size of ['1v1', '2v2', '3v3', '4v4'] as const) {
        const idx = getMapModelIndex(mapId, size)!;
        const model = getMapPhysicalModel(mapId, size)!;
        const cal = resolveMapCalibrationSummary(model);
        expect(idx.state).toBe(cal.state);
        expect(idx.sampleMatchCount).toBe(cal.sampleMatchCount);
        expect(idx.enclosedKind).toBe(model.topology.enclosedKind);
        expect([...idx.availableRoles]).toEqual([...model.teamLayout.availableRoles]);
        expect(idx.defaultRole).toBe(model.teamLayout.defaultRole);
        expect(idx.leaderboardSources).toEqual(cal.leaderboardSources);
        expect(idx.revealMapBreakdown).toEqual(cal.revealMapBreakdown);
      }
    }
  });

  it('loadMapModel 并发去重并支持显式 model 入参的 resolveSpatialDistance', async () => {
    resetMapModelsLoaderForTest();
    const [a, b] = await Promise.all([loadMapModel('arena', '1v1'), loadMapModel('arena', '1v1')]);
    expect(a).toBe(b);
    const hit = resolveSpatialDistance({ mapId: 'arena', matchSize: '1v1', routeId: 'solo_to_enemy_wall', model: a });
    expect(hit.status).toBe('found');
    await expect(loadMapModel('unknown-map', '1v1')).rejects.toThrow();
  });
});
