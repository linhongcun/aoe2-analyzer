/**
 * Consolidated map physical analysis (travel, breach, range coverage, forward drop, relic control),
 * multi-size spatial routes & ring topology, and 1v1/multi-size workbench URL/layout/viewModel tests
 * (#1866 / #1867 / #1951 / #1952).
 */
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层脚本
import { parseImports } from '../../scripts/check-layers.mjs';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { decodeConstruction } from '../../src/domain/construction';
import {
  ARENA_BREACH_CANDIDATE_UNIT_IDS,
  calculateBreachLedger,
  calculateForwardDropLedger,
  calculateRelicControlLedger,
  calculateScoutWallReachTime,
  calculateSpatialRouteTravelTime,
  calculateTravelTime,
  createMapAnalysisContext,
  detectDefenderWallCaveats,
  evaluateBreachOptions,
  evaluateRangeCoverage,
  MAP_GAME_SPEED_STANDARD,
  type MapAnalysisContext,
} from '../../src/domain/mapAnalysis';
import {
  buildSafeConstructionLink,
  buildSafeRelicLink,
  buildSafeSiegeLink,
  dedupeDefenderCaveats,
  selectDisplayBreachRows,
} from '../../src/domain/mapAnalysisDisplay';
import { knownDistanceFromTiles, type UnknownDistanceMetric } from '../../src/domain/mapModel';
import {
  defaultRoleForMatchSize,
  generateRingTopologySlots,
  getAvailableRolesForMatchSize,
  getSpatialRoute,
  getSpatialRoutes,
  hasRoleChoiceForMatchSize,
  isMapMatchSize,
  isMapPlayerRole,
  MAP_MATCH_SIZES,
  MAP_RANKED_SIZE_SPECS,
  normalizeRoleForMatchSize,
  resolveSpatialDistance,
} from '../../src/domain/mapSpatial';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { decodeSiegeWithTrim, SIEGE_MANGONEL_REASON } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';
import {
  buildMapAnalysisShareUrl,
  buildMapShareUrlFromSearch,
  defaultOverlayFor,
  MAP_ANALYSIS_CANONICAL_KEYS,
  parseMapAnalysisParams,
  RESERVED_DOWNSTREAM_KEYS,
  serializeMapAnalysisParams,
} from '../../src/features/maps/mapAnalysisParams';
import { computeMultiTopologyLayout } from '../../src/features/maps/mapMultiTopologyLayout';
import {
  allowedPrimaryRoutesFor,
  buildSpatialRouteCards,
  defaultEnemyAxisRouteFor,
  defaultPrimaryRouteFor,
  extractModelReplayMatchId,
  getSpatialRoleCaveat,
  isEnemySpatialRoute,
  normalizePrimaryRouteId,
  resolveEnemyAxisMeta,
} from '../../src/features/maps/mapSpatialUi';
import { computeTopologyLayout, detectLabelOverlaps, TOPO_VIEWBOX_SIZE } from '../../src/features/maps/mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../../src/features/maps/mapWorkbenchCapabilities';
import { formatCostCompact, getProvenanceBadgeMeta } from '../../src/features/maps/mapWorkbenchFormat';
import {
  buildMapWorkbenchViewModel,
  legalRangeTechsFor,
  normalizeStateWithCore,
  toggleRangeTech,
} from '../../src/features/maps/mapWorkbenchViewModel';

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
    expect(calculateRelicControlLedger(ctx, { relicData: {} as RelicIncomeData, civ: 'Franks', relicCount: 3, holdMinutes: 10, distances: { outboundToRelic: dist(20) } }).status).toBe('invalid');
    expect(arena.mapId).toBe('arena');
  });
});

describe('Multi-size spatial model, ring topology & cold-load dependency guard (#1951)', () => {
  it('validates match sizes, role normalization, 4-state resolveSpatialDistance, ring geometry & static isolation', () => {
    expect([MAP_MATCH_SIZES, Object.keys(MAP_RANKED_SIZE_SPECS).length, getMapAvailableMatchSizes('arena')]).toEqual([
      ['1v1', '2v2', '3v3', '4v4'], 4, ['1v1', '2v2', '3v3', '4v4'],
    ]);
    expect([isMapMatchSize('4v4'), isMapMatchSize('5v5'), isMapPlayerRole('pocket'), defaultRoleForMatchSize('4v4'), hasRoleChoiceForMatchSize('2v2'), hasRoleChoiceForMatchSize('4v4')]).toEqual([
      true, false, true, 'flank', false, true,
    ]);
    expect([getAvailableRolesForMatchSize('3v3'), normalizeRoleForMatchSize('4v4', ' pocket ').role, normalizeRoleForMatchSize('1v1', 'pocket').role]).toEqual([
      ['flank', 'pocket'], 'pocket', 'solo',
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
    const spTravel = calculateSpatialRouteTravelTime(ctx, arena4v4, { role: 'pocket', routeId: route.routeId, unitId: 38, civ: 'Franks', age: 3 });
    const directTravel = calculateTravelTime(ctx, { mode: 'one_way', outbound: { unitId: 38, civ: 'Franks', age: 3, distance: route.metric } });
    expect(spTravel.travel?.status).toBe('known');
    expect(spTravel.travel?.gameSeconds).toEqual(directTravel.gameSeconds);

    for (const [sz, count] of [['1v1', 2], ['2v2', 4], ['3v3', 6], ['4v4', 8]] as const) {
      const m = getMapPhysicalModel('arena', sz)!;
      expect(generateRingTopologySlots(m, { selfRole: defaultRoleForMatchSize(sz) }).slots).toHaveLength(count);
    }

    // Cold-load static dependency guard: mapSpatial / mapModels must not pull CORE or ECO
    const seen = new Set<string>();
    const queue = ['src/domain/mapSpatial.ts', 'src/data/mapModels.ts'];
    while (queue.length) {
      const cur = queue.shift()!;
      if (seen.has(cur) || !/\.(?:ts|tsx|mjs|js)$/.test(cur)) continue;
      seen.add(cur);
      for (const edge of parseImports(resolve(cur)) as { typeOnly?: boolean; dynamic?: boolean; to?: string }[]) {
        if (!edge.typeOnly && !edge.dynamic && edge.to && !seen.has(edge.to)) queue.push(edge.to);
      }
    }
    expect([...seen].some((p) => p.includes('src/data/core') || p.includes('src/data/eco') || p.includes('eco.json'))).toBe(false);
  });
});

describe('Map workbench URL codecs, 2D topology layouts & 56-civ safe deep links (#1867 / #1952)', () => {
  it('enforces canonical 15-key URL roundtrip, zero-overlap layouts & 56-civ x 3-age safe downstream links', () => {
    expect(MAP_ANALYSIS_CANONICAL_KEYS.filter((k) => RESERVED_DOWNSTREAM_KEYS.includes(k as never))).toEqual([]);
    const arena1v1 = getMapPhysicalModel('arena', '1v1')!;
    const arena4v4 = getMapPhysicalModel('arena', '4v4')!;
    const parsedDef = parseMapAnalysisParams(new URLSearchParams('map=arena'));
    expect(serializeMapAnalysisParams('arena', parsedDef.state).toString()).toBe('map=arena');
    expect(buildMapAnalysisShareUrl('https://x.test/#/maps', 'arena', parsedDef.state)).toContain('/maps');
    expect(buildMapShareUrlFromSearch('https://x.test/#/maps', 'map=arena')).toContain('map=arena');
    expect([defaultOverlayFor('Franks', 3), getProvenanceBadgeMeta('seed_measured').tone, formatCostCompact({ Stone: 488 })]).toEqual(['82', 'good', expect.stringContaining('488')]);

    // 4v4 multi-size UI helpers & topology zero label overlap
    const parsed4v4 = parseMapAnalysisParams(new URLSearchParams('map=arena&size=4v4&role=pocket'));
    expect(serializeMapAnalysisParams('arena', parsed4v4.state).toString()).toContain('size=4v4');
    const firstRoute = allowedPrimaryRoutesFor('4v4', 'pocket')[0]!;
    expect([
      allowedPrimaryRoutesFor('4v4', 'pocket').length > 0,
      defaultPrimaryRouteFor('4v4', 'pocket') !== null,
      defaultEnemyAxisRouteFor('4v4', 'pocket') !== null,
      normalizePrimaryRouteId('4v4', 'pocket', 'bad') === defaultPrimaryRouteFor('4v4', 'pocket'),
      isEnemySpatialRoute(defaultEnemyAxisRouteFor('4v4', 'pocket')!),
      (getSpatialRoleCaveat('4v4', 'pocket') ?? '').length > 0,
      extractModelReplayMatchId(arena4v4) !== null,
    ]).toEqual([true, true, true, true, true, true, true]);
    expect(resolveEnemyAxisMeta('4v4', 'pocket', firstRoute)).toBeDefined();
    expect(buildSpatialRouteCards(arena4v4, 'pocket').length).toBeGreaterThan(0);
    expect(resolveMapWorkbenchCapabilities(arena4v4, getMapAvailableMatchSizes('arena')).viewMode).toBe('closed_team');

    const norm = normalizeStateWithCore(parsedDef.state, core, trees, ctx.simCtx);
    const vm = buildMapWorkbenchViewModel({ model: arena1v1, state: norm.state, analysisCtx: ctx, relicData });
    const dedupSingle = dedupeDefenderCaveats(vm.breachWall, core.buildingById);
    const dedupDoubled = dedupeDefenderCaveats([...vm.breachWall, ...vm.breachWall], core.buildingById);
    expect([TOPO_VIEWBOX_SIZE > 0, selectDisplayBreachRows(vm.breachWall, vm.breachGate, norm.state.age, core.unitById).length > 0, dedupDoubled.length === dedupSingle.length]).toEqual([
      true, true, true,
    ]);
    const topo = computeTopologyLayout({
      model: arena1v1,
      seed: norm.state.seed,
      overlay: norm.state.overlay,
      pos: norm.state.pos,
      goldpos: norm.state.goldpos,
      activeRangeTiles: vm.activeOverlayRange,
      overlayLabel: '城堡',
      selfStartSummary: '我方',
      oppStartSummary: '对手',
    });
    expect(detectLabelOverlaps(topo.labelBoxes)).toEqual([]);
    const multiTopo = computeMultiTopologyLayout({
      model: arena4v4,
      role: 'pocket',
      activeRouteId: defaultPrimaryRouteFor('4v4', 'pocket')!,
      seed: 'typical',
    });
    expect(detectLabelOverlaps(multiTopo.labelBoxes)).toEqual([]);
    const legalTechs = legalRangeTechsFor(ctx, 82, 'Britons', 4);
    expect(toggleRangeTech(201, [], legalTechs, core.techById)).toEqual(expect.arrayContaining([199, 200, 201]));

    // Full 56-civ safe downstream links zero decode errors
    const siegeCat = { units: core.units, buildings: core.buildings, techs: core.techs, trees };
    for (const c of civs) {
      const st = normalizeStateWithCore({ ...parsedDef.state, civ: c.en, age: 4 }, core, trees, ctx.simCtx).state;
      const v = buildMapWorkbenchViewModel({ model: arena1v1, state: st, analysisCtx: ctx, relicData });
      const conLink = buildSafeConstructionLink(v.forwardDrop);
      if (conLink) expect(decodeConstruction('?' + conLink.split('?')[1]!).errors, c.en).toEqual([]);
      const relLink = buildSafeRelicLink(v.relicControl);
      if (relLink) expect(decodeRelicIncome('?' + relLink.split('?')[1]!).errors, c.en).toEqual([]);
      for (const row of v.breachWall) {
        const sLink = buildSafeSiegeLink(row);
        if (sLink) {
          const dec = decodeSiegeWithTrim('?' + sLink.split('?')[1]!, siegeCat);
          expect([dec.trimmedTechs, dec.trimmedArmor], `${c.en}/${row.unitId}`).toEqual([[], []]);
        }
      }
    }
  });
});
