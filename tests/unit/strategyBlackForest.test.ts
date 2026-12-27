/** 黑森林双专题（窄口封墙 + 薄林切林）纯单方 DE 188329 实算单测（issue 2666）。 */
import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import dataSources from '../../data/sources/data_sources.json';
import rawMapModels from '../../data/game/mapModels.json';
import { resolveMapCalibrationSummary } from '../../src/domain/mapCalibrationSummary';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { buildCalibrationMeta } from '../../src/features/strategy/strategyFormatHelpers';
import {
  buildBfChokeMatrix56,
  buildBfChokeRowEvidence,
  buildStrategyMixedDuelPendingBHref,
  computeBfChoke,
  encodeBfChokeQuery,
  isSingleUnrankedExploredChokeSample,
  parseBfChokeQuery,
} from '../../src/domain/strategyBlackForestChoke';
import {
  buildBfTreeCutMatrix56,
  buildBfTreeCutRowEvidence,
  computeTreeCutCoverageStats,
  deriveTreeCutUnitEntries,
  listTreeCutRoutesForCivAge,
  parseBfTreeCutQuery,
} from '../../src/domain/strategyBlackForestTreeCut';
import { trees } from './helpers';

const bfModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'black-forest' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('Black Forest chokepoint & tree-cut pure single-civ engines (issue 2666)', () => {
  it('fixes bombardCannonBlast, applies Mayans team -50% wall cost, checks Sicilians 4.00s, and round-trips 168 PendingB links', () => {
    const m4 = bfModel('4v4');
    const celt = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Celts', 4, m4, CORE, trees);
    expect(celt.stone.totalCostAmount).toBe(40);
    expect(celt.stone.totalSec).toBeCloseTo(48, 2);
    expect(celt.knightsFrontRow).toBe(16);
    expect(celt.knightsOverflow).toBe(4);
    expect(celt.siegeOnagerBlast).toBe(1.5);
    expect(celt.onagerBlast).toBe(1.25);
    expect(celt.bombardCannonBlast).toBeNull(); // Celts have no BBC 36
    expect(celt.scorpionPassThrough).toBe(true);

    const turk = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Turks', 4, m4, CORE, trees);
    expect(turk.bombardCannonBlast).toBe(0.5);
    const boh = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Bohemians', 4, m4, CORE, trees);
    expect(boh.houfniceBlast).toBe(0.7);
    const kor = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Koreans', 4, m4, CORE, trees);
    expect(kor.heavyRocketCartBlast).toBe(1.25);

    // Mayans team wall -50%
    const may = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Mayans', 4, m4, CORE, trees);
    expect(may.teamWallDiscountApplied).toBe(true);
    expect(may.palisade.unitResourceAmount).toBe(1.5);
    expect(may.stone.unitResourceAmount).toBe(2.5);

    // Sicilians 3-vil stone 4.00s / palisade 2.80s
    const sic = computeBfChoke({ width: { value: 8, source: 'sample_default' }, wall: 'stone', builders: 3 }, 'Sicilians', 4, m4, CORE, trees);
    expect(sic.stone.secPerTile).toBeCloseTo(4.0, 2);
    expect(sic.palisade.secPerTile).toBeCloseTo(2.8, 2);

    // Custom width survival
    expect(encodeBfChokeQuery({ width: { value: 8, source: 'custom' }, wall: 'stone', builders: 3 })).toEqual({ w: '8', wsrc: 'custom', wall: undefined, b: undefined });
    expect(parseBfChokeQuery(new URLSearchParams('w=8&wsrc=custom'), bfModel('1v1')).state.width).toEqual({ value: 8, source: 'custom' });
    expect(parseBfChokeQuery(new URLSearchParams('wsrc=custom'), m4).invalidFields.some((f) => f.param === 'w')).toBe(true);

    // 56x3 = 168 PendingB mixed duel links round-trip with zero errors, bPending=true, tf=c, no mb
    let count = 0;
    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        const href = buildStrategyMixedDuelPendingBHref(
          { rule: MIXED_RULE, terrain: 'chokepoint', a: { civ: c.en, age: String(age) as '2' | '3' | '4', techs: [], rows: [{ uid: '93', qty: '5' }] } },
          dataSources,
        );
        const sp = new URLSearchParams(href.split('?')[1]);
        expect(sp.has('mb'), `${c.en}@${age} no mb`).toBe(false);
        expect(sp.get('tf'), `${c.en}@${age} tf=c`).toBe('c');
        const dec = decodeMixedDuel(sp);
        expect(dec.errors, `${c.en}@${age}`).toEqual([]);
        expect(dec.bPending, `${c.en}@${age}`).toBe(true);
        count += 1;
      }
    }
    expect(count).toBe(168);

    const matrix = buildBfChokeMatrix56(CORE, trees, 4, 3);
    expect(matrix).toHaveLength(56);
    expect(matrix.filter((r) => !r.hasStoneWall).map((r) => r.civEn)).toEqual(['Cumans', 'Goths']);
    expect(matrix.every((r) => buildBfChokeRowEvidence(r).dataBasis.length > 10)).toBe(true);
    // R1 P1-3: fixed 3-vil baseline for Armenians
    const armChoke = matrix.find((r) => r.civEn === 'Armenians')!;
    expect(armChoke.wallSecPerTile).toBeCloseTo(6.0, 2);
    expect(buildBfChokeRowEvidence(armChoke).dataBasis).toContain('6.00 秒');

    // R1 P1-1 & P2-1: unknown keys rejected & Goths/Cumans explicit wall=stone rejected
    expect(parseBfChokeQuery(new URLSearchParams('bogus=1&miners=10'), m4).invalidFields.map((f) => f.param)).toEqual(['bogus', 'miners']);
    for (const noStone of ['Goths', 'Cumans']) {
      const badStone = parseBfChokeQuery(new URLSearchParams('wall=stone'), m4, { core: CORE, trees, civ: noStone, age: 4 });
      expect(badStone.invalidFields.some((f) => f.param === 'wall'), noStone).toBe(true);
    }
  });

  it('derives exact 7 tree-cut units, real upgrade times, and covers 56/56 civs in C breakthrough including Danes', () => {
    const entries = deriveTreeCutUnitEntries(CORE.units);
    expect(entries.map((e) => e.unit.id)).toEqual([550, 588, 1907, 1942, 331, 1120, 1122]);

    expect(computeTreeCutCoverageStats(CORE, trees, 3).unionCivs).toEqual(['Khmer']);
    const impCov = computeTreeCutCoverageStats(CORE, trees, 4);
    expect(impCov.unionCivs).toHaveLength(56);
    expect(impCov.byUnitId[550]).toHaveLength(50);
    expect(impCov.byUnitId[588]).toHaveLength(15);
    expect(impCov.byUnitId[1907]).toHaveLength(4);
    expect(impCov.byUnitId[1942]).toHaveLength(3);
    expect(impCov.byUnitId[331]).toHaveLength(53);

    // Upgrade cost & time checks (Jurchens 37.5s, Celts 187.5s, Bulgarians, Danes, Wei)
    const jur = listTreeCutRoutesForCivAge(CORE, trees, 'Jurchens', 4).find((r) => r.unitId === 1907)!;
    expect(jur.upgradeCost).toEqual({ Wood: 200, Gold: 600 });
    expect(jur.upgradeBaseTimeSec).toBe(75);
    expect(jur.upgradeTimeSec).toBeCloseTo(37.5, 1);

    const bul = listTreeCutRoutesForCivAge(CORE, trees, 'Bulgarians', 4).find((r) => r.unitId === 588)!;
    expect(bul.upgradeCost).toEqual({ Food: 1125, Gold: 1500 });

    const dan = listTreeCutRoutesForCivAge(CORE, trees, 'Danes', 4).find((r) => r.unitId === 588)!;
    expect(dan.upgradeCost).toEqual({ Food: 2250, Gold: 510 });

    const wei = listTreeCutRoutesForCivAge(CORE, trees, 'Wei', 4).find((r) => r.unitId === 1942)!;
    expect(wei.upgradeCost).toEqual({});
    expect(wei.singleUnitCost).toEqual({ Wood: 131, Gold: 157.5 });

    const cel = listTreeCutRoutesForCivAge(CORE, trees, 'Celts', 4).find((r) => r.unitId === 588)!;
    expect(cel.upgradeTimeSec).toBeCloseTo(187.5, 1);

    // R1 P2-2: C column breakthrough covers ALL 56/56 civs including Danes via Knight/Light Cav fallback
    const matrix = buildBfTreeCutMatrix56(CORE, trees, 4);
    expect(matrix).toHaveLength(56);
    expect(matrix.every((r) => r.routeCount >= 1)).toBe(true);
    expect(matrix.every((r) => r.breakthroughUnits.length >= 1)).toBe(true);
    const danesRow = matrix.find((r) => r.civEn === 'Danes')!;
    expect(danesRow.breakthroughUnits).toEqual(expect.arrayContaining(['骑士', '轻型骑兵']));
    expect(matrix.every((r) => buildBfTreeCutRowEvidence(r).dataBasis.length > 10)).toBe(true);

    // R1 P1-1 & P1-3: unknown key rejected & empty castle route distinguishes N/A cost vs free upgrade
    expect(parseBfTreeCutQuery(new URLSearchParams('bogus=1'), CORE, trees, 'Khmer', 3).invalidFields.map((f) => f.param)).toEqual(['bogus']);
    const castleMatrix = buildBfTreeCutMatrix56(CORE, trees, 3);
    const armCastle = castleMatrix.find((r) => r.civEn === 'Armenians')!;
    expect(armCastle.routeCount).toBe(0);
    const armEv = buildBfTreeCutRowEvidence(armCastle).dataBasis;
    expect(armEv).toContain('当前时代无可用切林路线（费用不适用）');
    expect(armEv).not.toContain('无需升级');
    const khmCastle = castleMatrix.find((r) => r.civEn === 'Khmer')!;
    expect(buildBfTreeCutRowEvidence(khmCastle).dataBasis).toContain('无需升级');
  });

  it('preserves calibrated BF 1v1 unranked source guard and reveal breakdown', () => {
    const m1 = bfModel('1v1');
    const cal1 = resolveMapCalibrationSummary(m1);
    expect(cal1.state).toBe('calibrated');
    expect(isSingleUnrankedExploredChokeSample(cal1, m1)).toBe(false);
    const meta1 = buildCalibrationMeta('黑森林', '1v1', m1, '主隘口与通道分布');
    expect(meta1.metaLine).toContain('非排位标准 2 人局');
    expect(meta1.warningLines.join(' ')).toContain('常规视野 26 局 / 探索视野 6 局');
  });
});
