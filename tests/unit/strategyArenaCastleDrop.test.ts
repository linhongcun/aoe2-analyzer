/** 竞技场隔墙前置拍堡与破墙攻防引擎及 56 国矩阵测试（issue 2644）。 */
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  computeArenaCastleDropLedger,
  createDefaultArenaCastleDropState,
} from '../../src/domain/strategyArenaCastleDrop';
import { calculateTravelTime as travelLegacy, createMapAnalysisContext as ctxLegacy } from '../../src/domain/mapAnalysisTravel';
import { calculateTravelTime as travelCore, createMapAnalysisContext as ctxCore } from '../../src/domain/mapTravelCore';
import { buildArenaCastleDropMatrix56 } from '../../src/domain/strategyArenaMatrix';
import { trees } from './helpers';

const arenaModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'arena' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('strategyArenaCastleDrop domain & 56-civ matrix (issue 2644)', () => {
  it('computes Spanish/Sicilians/Franks forward castle drop, farm/none tasks, and stone share', () => {
    const m1 = arenaModel('1v1');
    const sp = computeArenaCastleDropLedger(
      createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3),
      '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees,
    );
    expect(sp.forwardDrop.status).toBe('ok');
    expect(sp.forwardDrop.buildSeconds).toBeCloseTo(46.1538, 2);
    expect(sp.totalTierSeconds).toBeCloseTo(128.18, 1);
    expect(sp.forwardDrop.totalVillagerSeconds?.typical).toBeCloseTo(1025.43, 1);
    expect(sp.forwardDrop.totalForgone?.typical).toBeCloseTo(309.41, 1);
    expect(sp.stoneSharePct).toBeCloseTo(37.14, 1);

    const sic = computeArenaCastleDropLedger(
      createDefaultArenaCastleDropState(CORE, trees, 'Sicilians', 3),
      '1v1', 'Sicilians', 'Teutons', 3, m1, CORE, trees,
    );
    expect(sic.forwardDrop.buildSeconds).toBeCloseTo(40, 2);

    const fr = computeArenaCastleDropLedger(
      createDefaultArenaCastleDropState(CORE, trees, 'Franks', 3),
      '1v1', 'Franks', 'Teutons', 3, m1, CORE, trees,
    );
    expect(fr.forwardDrop.buildSeconds).toBeCloseTo(60, 2);
    expect(fr.forwardDrop.effectiveBuildingCost?.Stone).toBeCloseTo(552.5, 1);

    // farm and none task both return ok
    for (const task of ['farm', 'none'] as const) {
      const res = computeArenaCastleDropLedger(
        { ...createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3), task },
        '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees,
      );
      expect(res.forwardDrop.status, task).toBe('ok');
    }
  });

  it('evaluates range coverage with wall thickness counted once (rt=none / [199] / [199,200])', () => {
    const m1 = arenaModel('1v1');
    const base = createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3);
    const none = computeArenaCastleDropLedger({ ...base, rt: [] }, '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees);
    expect(none.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(0, 2);
    expect(none.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(-0.5, 2);
    expect(none.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(-1.03, 2);

    const fletch = computeArenaCastleDropLedger({ ...base, rt: [199] }, '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees);
    expect(fletch.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(1, 2);
    expect(fletch.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(0.5, 2);
    expect(fletch.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(-0.03, 2);

    const bodkin = computeArenaCastleDropLedger({ ...base, rt: [199, 200] }, '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.min).toBeCloseTo(2, 2);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.typical).toBeCloseTo(1.5, 2);
    expect(bodkin.rangeCoverage.marginByDistanceTier?.max).toBeCloseTo(0.97, 2);
  });

  it('drops travel/total for 2v2-4v4 when forwardWorkshopToEnemyWallTiles is unknown and isolates unsupported siege', () => {
    const m1 = arenaModel('1v1');
    const m4 = arenaModel('4v4');
    const base = createDefaultArenaCastleDropState(CORE, trees, 'Spanish', 3);

    const r1 = computeArenaCastleDropLedger(base, '1v1', 'Spanish', 'Byzantines', 3, m1, CORE, trees);
    expect(r1.workshopTravelUnknown).toBe(false);
    expect(r1.breachWall.breachSeconds).toBe(65);
    expect(r1.breachWall.totalSeconds?.typical).toBe(95);
    expect(r1.breachGate.breachSeconds).toBe(100);
    expect(r1.breachGate.totalSeconds?.typical).toBe(130);
    expect(r1.defenderCaveats.length).toBeGreaterThan(0);

    const r4 = computeArenaCastleDropLedger(base, '4v4', 'Spanish', 'Byzantines', 3, m4, CORE, trees);
    expect(r4.workshopTravelUnknown).toBe(true);
    expect(r4.breachWall.breachSeconds).toBe(65);
    expect(r4.breachWall.totalSeconds).toBeNull();

    for (const su of [440, 280] as const) {
      const unsup = computeArenaCastleDropLedger({ ...base, su }, '1v1', 'Spanish', 'Teutons', 3, m1, CORE, trees);
      expect(unsup.breachWall.breachStatus).toBe('unsupported');
      expect(unsup.breachWall.breachSeconds).toBeNull();
    }
  });

  it('builds 56-civ castle-drop matrix with exact castle/ram/redemption counts', () => {
    const rows = buildArenaCastleDropMatrix56(CORE, trees, 3, 8);
    expect(rows).toHaveLength(civs.length);
    expect(new Set(rows.map((r) => r.civEn)).size).toBe(56);
    expect(rows.filter((r) => r.flags.hasCastle)).toHaveLength(56);
    expect(rows.filter((r) => r.flags.hasBatteringRam)).toHaveLength(52);
    expect(rows.filter((r) => r.flags.hasRedemption)).toHaveLength(31);
  });

  it('keeps mapTravelCore and mapAnalysisTravel travel calculation in exact parity', () => {
    const m1 = arenaModel('1v1');
    const dist = m1.distances.ownTcToEnemyWallTiles;
    const r1 = travelLegacy(ctxLegacy(CORE, trees), { mode: 'one_way', outbound: { unitId: 83, civ: 'Spanish', age: 3, distance: dist, techIds: [213, 249] } });
    const r2 = travelCore(ctxCore(CORE, trees), { mode: 'one_way', outbound: { unitId: 83, civ: 'Spanish', age: 3, distance: dist, techIds: [213, 249] } });
    expect(r2).toEqual(r1);
  });
});
