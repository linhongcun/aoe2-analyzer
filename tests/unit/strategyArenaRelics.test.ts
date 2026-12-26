/** 竞技场圣物争夺引擎、分批交存、双回本、牧师战士实战例与 56 国矩阵测试（issue 2644）。 */
import { describe, expect, it } from 'vitest';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import {
  basePoolForSize,
  computeArenaRelicsLedger,
  computeCarrierSpeeds,
  computeWarriorPriestBenchmarks,
  createDefaultArenaRelicsState,
} from '../../src/domain/strategyArenaRelics';
import {
  buildArenaRelicsMatrix56,
  readConversionResistance,
  verifyRelicsBColumnExactSet,
} from '../../src/domain/strategyArenaMatrix';
import rawStrategies from '../../data/content/map-strategies.json';
import { trees } from './helpers';

const relicData = rawRelicIncome as unknown as RelicIncomeData;
const arenaModel = (size: '1v1' | '2v2' | '3v3' | '4v4') =>
  rawMapModels.maps.find((m) => m.mapId === 'arena' && m.matchSize === size) as unknown as MapPhysicalModel;

describe('strategyArenaRelics domain & 56-civ matrix (issue 2644)', () => {
  it('links relic pools 5/7/8/9, 1v1 split ratios, and zero-sum ledgers across durations', () => {
    expect((['1v1', '2v2', '3v3', '4v4'] as const).map((sz) => basePoolForSize(sz, arenaModel(sz)))).toEqual([5, 7, 8, 9]);
    const split = arenaModel('1v1').enclosureProfile!.relicSplit1v1!;
    expect([split.split32Ratio.count, split.split41Ratio.count, split.split50Ratio.count]).toEqual([27, 5, 0]);
    expect(arenaModel('4v4').enclosureProfile?.relicSplit1v1).toBeUndefined();

    const m1 = arenaModel('1v1');
    const st41 = { ...createDefaultArenaRelicsState('1v1', m1, 'Franks', 'Britons'), own: 4, minutes: 30 };
    const ledger = computeArenaRelicsLedger(st41, '1v1', 'Franks', 'Britons', 3, m1, CORE, trees, relicData);
    expect(ledger.netGoldPerMin).toBeCloseTo(90, 5);
    expect(ledger.milestoneRows.filter((r) => [10, 20, 30, 40].includes(r.minutes)).map((r) => r.netGold)).toEqual([900, 1800, 2700, 3600]);
    expect(ledger.insideGoldSharePct).toBeCloseTo(30.68, 1);
    expect(ledger.mineBlocksEq).toBeCloseTo(3.375, 2);

    // Perspective swap flips net sign
    const swapped = computeArenaRelicsLedger({ ...st41, own: 1 }, '1v1', 'Britons', 'Franks', 3, m1, CORE, trees, relicData);
    expect(swapped.netGoldPerMin).toBeCloseTo(-90, 5);

    // Armenian mirror adds only +1 total and pauses until gift owner chosen
    const armMirrorPending = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', m1, 'Armenians', 'Armenians'), gift: null },
      '1v1', 'Armenians', 'Armenians', 3, m1, CORE, trees, relicData,
    );
    expect(armMirrorPending.totalPool).toBe(6);
    expect(armMirrorPending.mirrorGiftPending).toBe(true);
    expect(armMirrorPending.netGoldAtSelected).toBeNull();

    const armMirrorSelf = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', m1, 'Armenians', 'Armenians'), own: 3, gift: 'self' },
      '1v1', 'Armenians', 'Armenians', 3, m1, CORE, trees, relicData,
    );
    expect([armMirrorSelf.self.totalRelics, armMirrorSelf.opp.totalRelics]).toEqual([4, 2]);
    expect(armMirrorSelf.netGoldPerMin).toBeCloseTo(60, 5);
  });

  it('computes dynamic gatherModel rates, staggered deposits, exact piecewise payback & carrying speeds', () => {
    const m1 = arenaModel('1v1');
    const sp = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', m1, 'Spanish', 'Britons'), own: 4, minutes: 30, ca: 1 },
      '1v1', 'Spanish', 'Britons', 3, m1, CORE, trees, relicData,
    );
    // Spanish missionary round-trip at 15.54 tiles: 15.54/1.1 + 15.54/0.9 ≈ 31.393939s
    expect(sp.self.roundTripSec).toBeCloseTo(31.393939, 3);
    expect(sp.self.endToEndAtSelectedGold!.one).toBeCloseTo(3443.03, 1);
    expect(sp.self.endToEndAtSelectedGold!.two).toBeCloseTo(3505.82, 1);
    expect(sp.self.endToEndAtSelectedGold!.delta).toBeCloseTo(62.79, 1);
    // Steady vs exact piecewise payback (4:1 default gold investment 100 / 200 / 100)
    expect(sp.self.steadyPaybackMin).toBeCloseTo(0.83, 2);
    expect(sp.self.endToEndPaybackMin).toBeCloseTo(2.14, 2);
    expect(sp.opp.steadyPaybackMin).toBeCloseTo(3.33, 2);
    expect(sp.opp.endToEndPaybackMin).toBeCloseTo(4.07, 2);
    expect(sp.goldMinerRatePerMin).toBeCloseTo(22.954819, 3);

    // 2 carriers payback
    const sp2 = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', m1, 'Spanish', 'Britons'), own: 4, minutes: 30, ca: 2 },
      '1v1', 'Spanish', 'Britons', 3, m1, CORE, trees, relicData,
    );
    expect(sp2.self.steadyPaybackMin).toBeCloseTo(1.67, 2);
    expect(sp2.self.endToEndPaybackMin).toBeCloseTo(2.45, 2);

    // Armenian warrior priest carrying speeds with Squires (215) + Fervor (252)
    const wpSpd = computeCarrierSpeeds(relicData, 1811, 'Armenians', 3, [215, 252]);
    expect(wpSpd.buildingId).toBe(1806);
    expect(wpSpd.carryingSpeed).toBeCloseTo(1.07525, 4);

    // Burgundians food rate (20/min/relic) & dynamic farmers
    const bg = computeArenaRelicsLedger(
      { ...createDefaultArenaRelicsState('1v1', m1, 'Burgundians', 'Britons'), own: 1, minutes: 30 },
      '1v1', 'Burgundians', 'Britons', 3, m1, CORE, trees, relicData,
    );
    expect(bg.self.foodPerMin).toBeCloseTo(20, 5);
    expect(bg.burgundianFarmRatePerMin).toBeCloseTo(31.8, 1);
    expect(bg.burgundianFarmersEq).toBeCloseTo(0.63, 2);
  });

  it('verifies warrior priest combat showcase口径 without mixing sim2d (112) and groupFight (96)', () => {
    const rows = computeWarriorPriestBenchmarks(CORE, trees);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get('wp-vs-scout')?.duelRemainingHp).toBe(30);
    expect(byId.get('wp-vs-scout-up')?.duelRemainingHp).toBe(3);
    expect(byId.get('wp-vs-lightcav')?.outcome).toBe('loss');
    expect(byId.get('wp-vs-lightcav')?.duelRemainingHp).toBe(5);
    expect(byId.get('wp-2v1-lightcav')?.sim2dRemainingHp).toBe(112);
    expect(byId.get('wp-2v1-lightcav')?.groupRemainingHp).toBe(96);
    expect(byId.get('wp-2v1-lightcav')?.summary).toContain('存活 2 人');
  });

  it('builds 56-civ relics matrix with exact B-column set and conversionResistance 3-field audit', () => {
    const rows = buildArenaRelicsMatrix56(CORE, trees, 3, relicData);
    expect(rows).toHaveLength(civs.length);
    expect(new Set(rows.map((r) => r.civEn)).size).toBe(56);
    expect(rows.filter((r) => r.flags.hasMonk)).toHaveLength(56);
    expect(rows.filter((r) => r.flags.hasMissionary)).toHaveLength(1);
    expect(rows.filter((r) => r.flags.hasWarriorPriest)).toHaveLength(1);
    expect(rows.filter((r) => r.flags.hasLightCav)).toHaveLength(49);

    const bHighlights = rawStrategies.maps[0]!.topics[0]!.highlights.filter((h) => h.column === 'B').map((h) => h.civ);
    expect(verifyRelicsBColumnExactSet(bHighlights).ok).toBe(true);
    expect(verifyRelicsBColumnExactSet(['Aztecs', 'Burgundians', 'Lithuanians', 'Hindustanis', 'Armenians', 'Franks']).ok).toBe(false);

    for (const id of [2550, 2588, 2552, 2554]) {
      expect(readConversionResistance(CORE.unitById[id])).toEqual({ chanceMod: 0, minTimeMod: 0, maxTimeMod: 0 });
    }
    expect(readConversionResistance(CORE.unitById[546])).toEqual({ chanceMod: 2, minTimeMod: 3, maxTimeMod: 1 });
  });
});
