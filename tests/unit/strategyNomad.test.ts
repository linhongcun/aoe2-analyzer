/** 游牧双专题（抢海渔业账 + 近邻前置拍堡）与农田等价单测（issue 2645）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import rawMapModels from '../../data/game/mapModels.json';
import { calibratedFarmRate } from '../../src/domain/buildSimPhysics';
import { fishingShipUnitRates } from '../../src/domain/productionSupplyGather';
import { civs } from '../../src/data';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  buildNomadDockMatrix56,
  computeDarkAgeDeepFishRates,
  computeFirstRingFarmRatePerMin,
  computeNomadDock,
  createDefaultNomadDockState,
  encodeNomadDockQuery,
  parseNomadDockQuery,
} from '../../src/domain/strategyNomadDock';
import {
  buildNomadCloseMatrix56,
  classifyNomadGap,
  computeNomadClose,
  createDefaultNomadCloseState,
  parseNomadCloseQuery,
} from '../../src/domain/strategyNomadCloseNeighbor';
import { trees } from './helpers';

const nomadModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'nomad' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Nomad dock-boom & close-neighbor domain engines (issue 2645)', () => {
  it('matches calibratedFarmRate within 1e-12 without importing buildSimPhysics in production', () => {
    const farmBase = ECO.villager.tasks.farm!;
    const expected = calibratedFarmRate({
      workRate: farmBase.workRate,
      carry: ECO.villager.carry,
      speed: ECO.villager.speed,
      nearTiles: 1,
    }) * 60;
    const actual = computeFirstRingFarmRatePerMin();
    expect(Math.abs(actual - expected)).toBeLessThan(1e-12);
    expect(actual).toBeCloseTo(22.228047, 5);

    // 56-civ equivalence against fishingShipUnitRates (zero productionSupplyGather import in prod)
    for (const c of civs) {
      const a = computeDarkAgeDeepFishRates(c.en, 3.71);
      const b = fishingShipUnitRates(c.en, 1, { fishSource: 'deep', fishWalk: 3.71, fishTechs: [] });
      expect(Math.abs(a.foodPerShipPerMin - b.foodPerShipPerMin), c.en).toBeLessThan(1e-12);
      expect(Math.abs(a.goldPerShipPerMin - b.goldPerShipPerMin), c.en).toBeLessThan(1e-12);
    }
  });

  it('computes 4-boat 3.71-tile payback 16.83449 min and isolates Varangians gold byproduct', () => {
    const m1 = nomadModel('1v1');
    const res = computeNomadDock(createDefaultNomadDockState(m1), 'Spanish', 'Italians', m1, CORE, trees);
    expect(res.totalWoodInvest).toBe(450);
    expect(res.baseShipFoodPerMin).toBeCloseTo(21.63296, 4);
    expect(res.fullFleetFoodPerMin).toBeCloseTo(86.53186, 4);
    expect(res.selectedMinutePoint?.shipSeconds).toBe(2000);
    expect(res.selectedMinutePoint?.extraFishFood).toBeCloseTo(721.1, 1);
    expect(res.paybackMinutes).toBeCloseTo(16.83449, 4);

    // Civ comparisons
    const varang = res.compareCivRows.find((r) => r.civEn === 'Varangians')!;
    expect(varang.goldPerShipPerMin).toBeCloseTo(2.16546, 4);
    const mali = res.compareCivRows.find((r) => r.civEn === 'Malians')!;
    expect(mali.dockWood).toBe(127.5);
    const ita = res.compareCivRows.find((r) => r.civEn === 'Italians')!;
    expect(ita.boatWood).toBe(64);
    const vik = res.compareCivRows.find((r) => r.civEn === 'Vikings')!;
    expect([vik.dockWood, vik.boatWood]).toEqual([150, 75]);

    // Custom fdist=3.21 equal to 4v4 P50 survives re-parse as custom
    const enc = encodeNomadDockQuery({ boats: 4, fishTier: 'nearest1', fishDist: { value: 3.21, source: 'custom' }, minutes: 10 });
    expect(enc).toMatchObject({ fdist: '3.21', fsrc: 'custom' });
    const parsed = parseNomadDockQuery(new URLSearchParams('fdist=3.21&fsrc=custom'), nomadModel('1v1'));
    expect(parsed.invalidFields).toEqual([]);
    expect(parsed.state.fishDist).toEqual({ value: 3.21, source: 'custom' });

    const matrix = buildNomadDockMatrix56(CORE, trees);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => r.hasDemoRaft)).toHaveLength(50);

    // R1 P1-1: missing model in sample mode MUST NOT fall back to 1v1 3.71 tiles
    const missing = computeNomadDock(createDefaultNomadDockState(null), 'Spanish', 'Italians', null, CORE, trees);
    expect(missing.fishDistReady).toBe(false);
    expect(missing.effectiveFishDist).toBeNull();
    expect(missing.paybackMinutes).toBeNull();
    expect(missing.baseShipFoodPerMin).toBeNull();
    expect(missing.fullFleetFoodPerMin).toBeNull();
    expect(missing.timeline).toEqual([]);
    expect(missing.selectedMinutePoint).toBeNull();
    expect(missing.compareCivRows.every((r) => r.foodPerShipPerMin === null && r.goldPerShipPerMin === null)).toBe(true);

    // Custom fish distance continues computing independently even when model is null
    const customOnly = computeNomadDock(
      { boats: 4, fishTier: 'nearest1', fishDist: { value: 3, source: 'custom' }, minutes: 10 },
      'Spanish',
      'Italians',
      null,
      CORE,
      trees,
    );
    expect(customOnly.fishDistReady).toBe(true);
    expect(customOnly.paybackMinutes).toBeCloseTo(16.42361, 4);
    expect(customOnly.fullFleetFoodPerMin).toBeCloseTo(88.94, 1);
  });

  it('classifies <18/<25 gap buckets, computes Sicilians donjon 1665, and verifies castle siege against TC 109', () => {
    expect(classifyNomadGap(17.99)).toEqual({ bucket: 'under18', entersUnder18: true, entersUnder25: true });
    expect(classifyNomadGap(18)).toEqual({ bucket: 'under25', entersUnder18: false, entersUnder25: true });
    expect(classifyNomadGap(25)).toEqual({ bucket: 'beyond25', entersUnder18: false, entersUnder25: false });

    const m1 = nomadModel('1v1');
    const sp = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Spanish', 'Franks', 3, m1, CORE, trees);
    expect(sp.selfTower.seconds).toBeCloseTo(18.46, 2);
    expect(sp.oppTower.seconds).toBeCloseTo(24.0, 2);
    expect(sp.selfCastle?.seconds).toBeCloseTo(46.15, 2);
    expect(sp.selfCastle?.stoneCost).toBe(650);
    expect(sp.oppCastle?.seconds).toBeCloseTo(60.0, 2);
    expect(sp.oppCastle?.stoneCost).toBe(552.5);
    expect(sp.siegeExample?.unitId).toBe(1258);
    expect(sp.siegeExample?.seconds).toBeCloseTo(75.0, 1);

    const sic = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Sicilians', 'Franks', 3, m1, CORE, trees);
    expect(sic.selfTower.usable).toBe(false);
    expect(sic.selfDonjon?.buildingId).toBe(1665);
    expect(sic.selfDonjon?.seconds).toBeCloseTo(25.0, 2);
    expect(sic.selfCastle?.seconds).toBeCloseTo(40.0, 2);

    const ben = computeNomadClose(createDefaultNomadCloseState(m1, 3), 'Bengalis', 'Franks', 3, m1, CORE, trees);
    expect(ben.siegeExample?.unitId).toBe(1744);
    expect(ben.siegeExample?.seconds).toBeCloseTo(78.0, 1);

    const feudalBad = parseNomadCloseQuery(new URLSearchParams('bldg=castle'), m1, 2);
    expect(feudalBad.invalidFields.some((f) => f.param === 'bldg')).toBe(true);

    const matrix = buildNomadCloseMatrix56(CORE, trees, 3, 8);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => !r.towerUsable).map((r) => r.civEn)).toEqual(['Sicilians']);
    expect(matrix.filter((r) => r.hasBatteringRam)).toHaveLength(52);
  });
});
