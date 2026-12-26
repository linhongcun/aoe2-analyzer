/** 黑森林双专题（窄口封墙 + 薄林切林）与 1v1 非排位校准门禁单测（issue 2645）。 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import rawMapModels from '../../data/game/mapModels.json';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import {
  buildBfChokeMatrix56,
  computeBfChoke,
  encodeBfChokeQuery,
  isSingleUnrankedExploredChokeSample,
  parseBfChokeQuery,
} from '../../src/domain/strategyBlackForestChoke';
import {
  buildBfTreeCutMatrix56,
  computeTreeCutCoverageStats,
  deriveTreeCutUnitEntries,
  listTreeCutRoutesForCivAge,
} from '../../src/domain/strategyBlackForestTreeCut';
import { trees } from './helpers';

const bfModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Black Forest chokepoint & tree-cut domain engines (issue 2645)', () => {
  it('computes Celts wall costs, frontage, Cumans/Goths stone-wall ban, and preserves custom w=8 across sizes', () => {
    const m4 = bfModel('4v4');
    const c8 = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Celts', 4, m4, CORE, trees);
    expect(c8.stone.totalCostAmount).toBe(40);
    expect(c8.stone.totalSec).toBeCloseTo(48, 1);
    expect(c8.knightsFrontRow).toBe(16);
    expect(c8.knightsOverflow).toBe(4);
    expect(c8.siegeOnagerBlast).toBe(1.5);
    expect(c8.mangonelBlast).toBe(0.5);
    expect(c8.scorpionPassThrough).toBe(true);

    const c5 = computeBfChoke({ width: { value: 5, source: 'custom' }, wall: 'palisade', builders: 3 }, 'Celts', 4, bfModel('1v1'), CORE, trees);
    expect(c5.palisade.totalCostAmount).toBe(15);
    expect(c5.palisade.totalSec).toBeCloseTo(21, 1);
    expect(c5.knightsFrontRow).toBe(10);

    // Custom w=8 equal to 4v4 p50 survives encode/parse even when switching to 1v1 (p50=5)
    const enc = encodeBfChokeQuery({ width: { value: 8, source: 'custom' }, wall: 'stone', builders: 3 });
    expect(enc).toEqual({ w: '8', wsrc: 'custom', wall: undefined, b: undefined });
    const reParsed = parseBfChokeQuery(new URLSearchParams('w=8&wsrc=custom'), bfModel('1v1'));
    expect(reParsed.invalidFields).toEqual([]);
    expect(reParsed.state.width).toEqual({ value: 8, source: 'custom' });

    const badSrc = parseBfChokeQuery(new URLSearchParams('wsrc=custom'), m4);
    expect(badSrc.invalidFields.some((f) => f.param === 'w')).toBe(true);

    const goths = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Goths', 4, m4, CORE, trees);
    expect(goths.stone.usable).toBe(false);
    expect(goths.stone.totalSec).toBeNull();

    const matrix = buildBfChokeMatrix56(CORE, trees, 4, 3);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => !r.hasStoneWall).map((r) => r.civEn)).toEqual(['Cumans', 'Goths']);
    expect(matrix.filter((r) => r.hasSiegeOnager)).toHaveLength(15);
  });

  it('derives exact 7 tree-cut units (50/15/4/3/53/1/1), covers 56 civs in imp, and fails when 1120 tree attack is removed', () => {
    const entries = deriveTreeCutUnitEntries(CORE.units);
    expect(entries.map((e) => e.unit.id)).toEqual([550, 588, 1907, 1942, 331, 1120, 1122]);

    const castleCov = computeTreeCutCoverageStats(CORE, trees, 3);
    expect(castleCov.unionCivs).toEqual(['Khmer']);

    const impCov = computeTreeCutCoverageStats(CORE, trees, 4);
    expect(impCov.unionCivs).toHaveLength(56);
    expect(impCov.byUnitId[550]).toHaveLength(50);
    expect(impCov.byUnitId[588]).toHaveLength(15);
    expect(impCov.byUnitId[1907]).toHaveLength(4);
    expect(impCov.byUnitId[1942]).toHaveLength(3);
    expect(impCov.byUnitId[331]).toHaveLength(53);
    expect(impCov.byUnitId[1120]).toHaveLength(1);
    expect(impCov.byUnitId[1122]).toHaveLength(1);

    // Negative regression: strip ['树木', 100] from cloned 1120 -> 1120 drops out immediately
    const clonedUnits = structuredClone(CORE.units);
    const u1120 = clonedUnits.find((u) => u.id === 1120)!;
    u1120.atks = u1120.atks.filter(([kind]) => kind !== '树木');
    expect(deriveTreeCutUnitEntries(clonedUnits).map((e) => e.unit.id)).not.toContain(1120);

    // Spot-check real upgrade & unit costs with zero blocked / partial across all 56 civs
    const khmerCastle = listTreeCutRoutesForCivAge(CORE, trees, 'Khmer', 3);
    expect(khmerCastle).toHaveLength(1);
    expect(khmerCastle[0]!.unitId).toBe(1120);
    expect(khmerCastle[0]!.singleUnitCost).toEqual({ Food: 100, Gold: 80 });
    expect(khmerCastle[0]!.upgradeCost).toEqual({});

    const celtsImp = listTreeCutRoutesForCivAge(CORE, trees, 'Celts', 4).find((r) => r.unitId === 588)!;
    expect(celtsImp.upgradeCost).toEqual({ Food: 2250, Gold: 1500 });
    expect(celtsImp.singleUnitCost).toEqual({ Wood: 160, Gold: 135 });

    const matrix = buildBfTreeCutMatrix56(CORE, trees, 4);
    expect(matrix).toHaveLength(56);
    expect(matrix.every((r) => r.routeCount >= 1)).toBe(true);
  });

  it('triggers single unranked explored guard strictly on BF 1v1 and clears cleanly after calibration', () => {
    const m1 = bfModel('1v1');
    const cal1 = resolveMapCalibrationSummary(m1);
    expect(cal1.state).toBe('calibrated');
    expect(cal1.sampleMatchCount).toBeGreaterThanOrEqual(32);
    expect(isSingleUnrankedExploredChokeSample(cal1, m1)).toBe(false);

    // Synthetic single-match unranked explored fixture keeps the guard strictly active
    const singleFixture = structuredClone(m1);
    if (singleFixture.chokepointProfile) {
      singleFixture.chokepointProfile = {
        ...singleFixture.chokepointProfile,
        sampleMatchCount: 1,
        isMultiSeedCalibrated: false,
        revealMapBreakdown: { normalMatchCount: 0, exploredMatchCount: 1 },
      };
    }
    expect(isSingleUnrankedExploredChokeSample({
      sampleMatchCount: 1,
      manifestSummary: { leaderboardSources: ['unranked'] },
    }, singleFixture)).toBe(true);

    for (const sz of ['2v2', '3v3', '4v4'] as const) {
      const m = bfModel(sz);
      expect(isSingleUnrankedExploredChokeSample(resolveMapCalibrationSummary(m), m), sz).toBe(false);
    }

    // Null/missing manifestSummary never triggers the banner and never throws
    expect(isSingleUnrankedExploredChokeSample({ sampleMatchCount: 1, manifestSummary: null }, singleFixture)).toBe(false);

    // Simulated expansion to 30 rm_1v1 matches turns guard off automatically
    expect(isSingleUnrankedExploredChokeSample({
      sampleMatchCount: 30,
      manifestSummary: { leaderboardSources: ['rm_1v1'] },
    }, singleFixture)).toBe(false);
  });
});
